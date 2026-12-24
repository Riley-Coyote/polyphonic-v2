import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { isAnonymousUser } from "../_shared/secret-compare.ts";

// 10-character code from a 31-symbol alphabet (no 0/O/1/I/L), ~8e14 combinations,
// so a 15-minute code cannot be guessed by brute force. Shown as XXXXX-XXXXX.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTH = 10;
function generateCode(): string {
  const MAX = Math.floor(256 / CODE_ALPHABET.length) * CODE_ALPHABET.length;
  let out = "";
  const buf = new Uint8Array(1);
  while (out.length < CODE_LENGTH) {
    crypto.getRandomValues(buf);
    if (buf[0] < MAX) out += CODE_ALPHABET[buf[0] % CODE_ALPHABET.length];
  }
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

function normalizeCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (raw.length !== CODE_LENGTH) return null;
  for (const ch of raw) if (!CODE_ALPHABET.includes(ch)) return null;
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

function generateDeviceToken(): string {
  // 32 random bytes → URL-safe base64 (≈43 chars)
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const corsHeaders = getCorsHeaders(req);

  try {
    const url = new URL(req.url);
    let bodyJson: any = null;
    if (req.method === "POST") {
      bodyJson = await req.clone().json().catch(() => null);
    }
    const action = url.searchParams.get("action") || bodyJson?.action || "issue";

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    if (action === "issue") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader?.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const token = authHeader.replace("Bearer ", "");
      const { data: userData, error: userErr } = await userClient.auth.getUser(token);
      if (userErr || !userData?.user?.id) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (isAnonymousUser(userData.user)) {
        return new Response(JSON.stringify({ error: "Sign in with an account to pair a device." }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const userId = userData.user.id;
      const admin = createClient(supabaseUrl, serviceKey);
      const { data: activeCodeRows } = await admin
        .from("openclaw_pairing_codes")
        .select("code")
        .eq("user_id", userId)
        .is("consumed_device_id", null)
        .gt("expires_at", new Date().toISOString())
        .limit(5);
      if ((activeCodeRows?.length ?? 0) >= 5) {
        return new Response(
          JSON.stringify({ error: "Too many active pairing codes. Wait for an existing code to expire." }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const expires = new Date(Date.now() + 15 * 60_000).toISOString();
      const MAX_ATTEMPTS = 5;
      let code = "";
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        code = generateCode();
        const { error } = await admin.from("openclaw_pairing_codes").insert({
          code,
          user_id: userId,
          expires_at: expires,
        });
        if (!error) {
          lastErr = null;
          break;
        }
        // Postgres unique_violation = 23505. Only retry on PK collision.
        const pgCode = (error as { code?: string }).code;
        if (pgCode !== "23505") {
          lastErr = error;
          break;
        }
        lastErr = error;
      }
      if (lastErr) throw lastErr;
      return new Response(
        JSON.stringify({ code, expires_at: expires, ttl_seconds: 15 * 60 }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (action === "claim") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body.code !== "string" || typeof body.device_name !== "string") {
        return new Response(JSON.stringify({ error: "code and device_name required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const claimCode = normalizeCode(body.code);
      if (!claimCode) {
        return new Response(JSON.stringify({ error: "Invalid or used code" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const admin = createClient(supabaseUrl, serviceKey);

      const nowIso = new Date().toISOString();
      const { data: row, error: lookupErr } = await admin
        .from("openclaw_pairing_codes")
        .select("code, user_id, expires_at, consumed_device_id")
        .eq("code", claimCode)
        .is("consumed_device_id", null)
        .gt("expires_at", nowIso)
        .maybeSingle();
      if (lookupErr) throw lookupErr;
      if (!row) {
        return new Response(JSON.stringify({ error: "Invalid, expired, or used code" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Insert pending device row, then atomically claim the pairing code with
      // `WHERE consumed_device_id IS NULL AND expires_at > now()`. If another
      // concurrent caller won the race, delete this orphan device and reject.
      const { data: device, error: devErr } = await admin
        .from("openclaw_devices")
        .insert({
          user_id: row.user_id,
          name: body.device_name.slice(0, 80),
          platform: typeof body.platform === "string" ? body.platform.slice(0, 40) : null,
          bridge_version:
            typeof body.bridge_version === "string" ? body.bridge_version.slice(0, 40) : null,
          status: "offline",
          last_seen_at: nowIso,
        })
        .select("id, user_id")
        .single();
      if (devErr) throw devErr;

      const { data: claimed, error: claimErr } = await admin
        .from("openclaw_pairing_codes")
        .update({ consumed_device_id: device.id, consumed_at: nowIso })
        .eq("code", row.code)
        .is("consumed_device_id", null)
        .gt("expires_at", nowIso)
        .select("code")
        .maybeSingle();
      if (claimErr || !claimed) {
        await admin.from("openclaw_devices").delete().eq("id", device.id);
        return new Response(JSON.stringify({ error: "Invalid, expired, or used code" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Generate the secret token, hash with the device id, persist hash only.
      const deviceToken = generateDeviceToken();
      const tokenHash = await sha256Hex(`${device.id}:${deviceToken}`);
      const { error: hashErr } = await admin
        .from("openclaw_devices")
        .update({ device_token_hash: tokenHash, status: "online" })
        .eq("id", device.id);
      if (hashErr) throw hashErr;

      return new Response(
        JSON.stringify({
          device_id: device.id,
          user_id: device.user_id,
          device_token: deviceToken, // shown ONCE, bridge stores in OS keychain
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("openclaw-pair error", err);
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
