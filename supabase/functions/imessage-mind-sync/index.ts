import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { backupBytesProblem } from "./validate.ts";

const MAX_BYTES = 52_428_800;
const BUCKET = "mnemos-minds";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const Meta = z.object({
  agent_id: z.string().regex(/^[a-z0-9][a-z0-9_-]{2,47}$/),
  person_id: z.string().max(200).nullish(),
  display_name: z.string().min(1).max(200).optional(),
  person_name: z.string().max(200).nullish(),
  glyph_seed: z.string().min(1).max(500),
  phone_sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  supabase_user_id: z.string().uuid().nullish(),
  encrypted: z.boolean().default(true),
  backup_sha256: z.string().max(128).nullish(),
  backup_size_bytes: z.number().int().nonnegative().nullish(),
  mnemos_version: z.string().max(50).nullish(),
  mnemos_schema_version: z.number().int().nullish(),
  memory_count: z.number().int().nonnegative().nullish(),
  last_backup_at: z.string().datetime({ offset: true }).nullish(),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = Deno.env.get("IMESSAGE_SYNC_SECRET");
  if (!secret) return json({ error: "Server not configured" }, 500);
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!timingSafeEqual(token, secret)) return json({ error: "Unauthorized" }, 401);

  let raw: unknown;
  try {
    const b64 = req.headers.get("x-mind-metadata") ?? "";
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return json({ error: "Invalid x-mind-metadata header" }, 400);
  }
  const parsed = Meta.safeParse(raw);
  if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
  const m = parsed.data;

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES) return json({ error: "Body too large" }, 413);
  const body = new Uint8Array(await req.arrayBuffer());
  if (body.byteLength === 0) return json({ error: "Empty body" }, 400);
  if (body.byteLength > MAX_BYTES) return json({ error: "Body too large" }, 413);

  const problem = backupBytesProblem(body, m);
  if (problem) return json({ error: problem }, 400);
  // For an unencrypted backup the checksum describes the uploaded bytes themselves.
  if (!m.encrypted && typeof m.backup_sha256 === "string" && /^[a-f0-9]{64}$/i.test(m.backup_sha256)) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
    const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
    if (hex !== m.backup_sha256.toLowerCase()) return json({ error: "Backup checksum does not match" }, 400);
  }

  const objectPath = `minds/${m.agent_id}/${m.agent_id}.${m.encrypted ? "db.enc" : "db"}`;
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { error: upErr } = await supabase.storage.from(BUCKET).upload(objectPath, body, {
    upsert: true,
    contentType: m.encrypted ? "application/octet-stream" : "application/vnd.sqlite3",
  });
  if (upErr) {
    console.error("upload failed", upErr.message);
    return json({ error: "Upload failed" }, 500);
  }

  const { error: dbErr } = await supabase.from("imessage_minds").upsert(
    {
      ...m,
      storage_bucket: BUCKET,
      storage_object_path: objectPath,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "agent_id" },
  );
  if (dbErr) {
    console.error("upsert failed", dbErr.message);
    return json({ error: "Metadata save failed" }, 500);
  }

  return json({ ok: true, objectPath });
});
