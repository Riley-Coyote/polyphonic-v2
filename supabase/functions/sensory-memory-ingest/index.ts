/**
 * sensory-memory-ingest (Wave 1 — Team B)
 *
 * Service-role-only multimodal sensory memory ingestion endpoint.
 * Consumed asynchronously by `chat-multi` (via `continuity/write.ts`),
 * Mind Mail, Messaging Bridges, Figma context, and Apple Shortcuts Quick Capture.
 *
 * Security & privacy invariants:
 * - Service-role bearer auth verified with constant-time comparison.
 * - Validates payload via Wave 0 `validateSensoryIngestRequest()`.
 * - Hard-skips cleanly when `isMacMemoryMode()` is true (`skip_reason: 'mac_memory_mode'`).
 * - Hard-skips cleanly for `account-credit-chat` (`skip_reason: 'credit_chat_isolated'`).
 * - Validates SVG payloads via `assertSafeSvg` before persistence/encoding.
 * - Uses only the owner's BYOK OpenRouter key (honest metadata fallback when absent).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { ingestSensoryMemory } from "../_shared/sensory-memory/encoding.ts";
import type { SensorySupabaseClient } from "../_shared/sensory-memory/types.ts";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { ok: false, error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { ok: false, error: "Server configuration incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!timingSafeEqual(authHeader, `Bearer ${serviceRoleKey}`)) {
      return json(req, { ok: false, error: "Forbidden" }, 403);
    }

    const body = await req.json().catch(() => null);
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const result = await ingestSensoryMemory(admin as unknown as SensorySupabaseClient, body);
    const status = result.ok ? 200 : result.skip_reason === "unsupported_media" ? 422 : 400;
    return json(req, result, status);
  } catch (err) {
    console.error("[sensory-memory-ingest] unexpected error:", err);
    return json(req, { ok: false, error: "Internal server error" }, 500);
  }
});
