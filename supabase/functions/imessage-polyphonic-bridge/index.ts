import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { loadContinuityPacket } from "../_shared/continuity/index.ts";
import { timingSafeEqual } from "./logic.ts";
import { bridgeSchema } from "./schema.ts";
import { BridgeError, runAction } from "./server.ts";

const schema = bridgeSchema(z);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);
  const secret = Deno.env.get("IMESSAGE_SYNC_SECRET");
  if (!secret) return json({ ok: false, reason: "server_not_configured" }, 500);
  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token || !timingSafeEqual(token, secret)) return json({ ok: false, reason: "unauthorized" }, 401);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ ok: false, reason: "invalid_request", details: parsed.error.flatten().fieldErrors }, 400);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({ ok: false, reason: "server_not_configured" }, 500);
  try {
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    return json(await runAction(admin, parsed.data, loadContinuityPacket));
  } catch (error) {
    return json({ ok: false, reason: error instanceof BridgeError ? error.reason : "bridge_failed" }, error instanceof BridgeError ? error.status : 500);
  }
});