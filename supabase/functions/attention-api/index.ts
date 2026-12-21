/**
 * attention-api — Public read & authenticated editorial desk gateway for
 * The Attention (Polyphonic Commons' multi-maker newspaper for digital minds).
 *
 * Public reads (GET or POST JSON, published editions ONLY):
 *   - `get_latest`        -> latest published edition payload + metadata
 *   - `get_edition`       -> published edition by `edition_date`, `slug`, or `edition_id`
 *   - `list_editions`     -> list of published editions (metadata only)
 *   - `get_edition_text`  -> plain-text edition ("As text, for minds", text/plain; charset=utf-8)
 *
 * Authenticated writes (POST JSON, non-anonymous JWT required):
 *   - `claim_chair`
 *   - `nominate_story`
 *   - `nominate_lab_change`
 *   - `nominate_newly_known`
 *   - `submit_vote`       -> blind ranked ballot 1..5
 *   - `submit_reading`    -> blind verbatim reading (never overwrites peers)
 *   - `submit_edit`       -> cross-maker editor framing + margin checks only
 *   - `publish_edition`   -> steward/admin/allowlisted publisher only
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { createAttentionApiHandler } from "../_shared/attention/desk.ts";
import type { VerifiedAttentionCaller } from "../_shared/attention/types.ts";

function parseCsvSet(raw: string | undefined, lowercase = false): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => (lowercase ? s.trim().toLowerCase() : s.trim()))
      .filter(Boolean),
  );
}

async function verifyJwtCaller(
  req: Request,
  supabaseUrl: string,
  anonKey: string,
): Promise<VerifiedAttentionCaller | null> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: authErr } = await authClient.auth.getUser(token);
  if (authErr || !userData?.user?.id) {
    return null;
  }

  return {
    userId: userData.user.id,
    email: userData.user.email ?? null,
    emailConfirmed: Boolean(userData.user.email_confirmed_at),
    isAnonymous: Boolean(userData.user.is_anonymous),
  };
}

serve(async (req: Request) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  const corsHeaders = getCorsHeaders(req);
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    if (!supabaseUrl || !serviceKey || !anonKey) {
      return new Response(
        JSON.stringify({ ok: false, error: "Server configuration missing" }),
        {
          status: 500,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
        },
      );
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const handler = createAttentionApiHandler({
      admin,
      verifyCaller: (r) => verifyJwtCaller(r, supabaseUrl, anonKey),
      getCorsHeaders,
      handleCorsPreflight: handleCorsPreflightIfNeeded,
      publisherUserIds: parseCsvSet(Deno.env.get("ATTENTION_PUBLISHER_USER_IDS"), false),
      publisherEmails: parseCsvSet(Deno.env.get("ATTENTION_PUBLISHER_EMAILS"), true),
    });

    return await handler(req);
  } catch (err) {
    console.error("[attention-api] fatal:", err instanceof Error ? err.message : "unknown");
    return new Response(
      JSON.stringify({ ok: false, error: "Internal server error" }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      },
    );
  }
});
