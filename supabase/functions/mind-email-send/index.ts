/**
 * mind-email-send (Wave 1 — Team A)
 *
 * Service-role outbound dispatch chokepoint for Personal Mind Email.
 * Enforces SHA-256 `approved_version_hash` verification, `X-Polyphonic-Hop <= 4`,
 * `daily_send_cap`, and `suppressed_emails` checks before forwarding to
 * `workers/mind-mail` `POST /v1/send`.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { assertUuid, ExternalVaultError } from "../_shared/external-vault/cipher.ts";
import { requireServiceRole } from "../_shared/serviceRoleGuard.ts";
import {
  dispatchMindMailSend,
  type MindMailDbClient,
} from "../_shared/mind-mail/pipeline.ts";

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

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const authErr = requireServiceRole(req, getCorsHeaders(req));
    if (authErr) return authErr;

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const rawUserId = typeof body?.user_id === "string" ? body.user_id.trim() : "";
    const rawMessageId = typeof body?.message_id === "string" ? body.message_id.trim() : "";
    const versionHash = typeof body?.approved_version_hash === "string"
      ? body.approved_version_hash.trim()
      : "";

    if (!rawUserId || !rawMessageId || !versionHash) {
      return json(
        req,
        { error: "user_id, message_id, and approved_version_hash are required" },
        400,
      );
    }

    const userId = assertUuid(rawUserId);
    const messageId = assertUuid(rawMessageId);

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const outcome = await dispatchMindMailSend(
      {
        db: admin as unknown as MindMailDbClient,
        workerUrl: Deno.env.get("MIND_MAIL_WORKER_URL") ?? "",
        sendSecret: Deno.env.get("MIND_MAIL_SEND_SECRET") ?? "",
      },
      {
        userId,
        messageId,
        expectedVersionHash: versionHash,
        autoSubmitted: typeof body?.auto_submitted === "string" ? body.auto_submitted : null,
      },
    );

    return json(
      req,
      {
        ok: outcome.ok,
        code: outcome.code,
        error: outcome.error,
        message: outcome.message,
        delivery: outcome.delivery,
      },
      outcome.status,
    );
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[mind-email-send] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
