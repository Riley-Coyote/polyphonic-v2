/**
 * mind-email-inbound (Wave 1 — Team A)
 *
 * Receives HMAC-SHA256 signed inbound emails from the Cloudflare Email Routing
 * worker (`workers/mind-mail`). Verifies the signature on raw request bytes
 * with a 5-minute replay guard + DB nonce table before delegating to the
 * Mind Mail security & ingestion pipeline.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { MnemosEngine } from "../_shared/mnemos/engine.ts";
import { dispatchProactiveEngagement } from "../_shared/proactive-engagement.ts";
import {
  generateMindMailDraftWithOpenRouter,
  processInboundMindEmail,
  type InboundWebhookPayload,
  type MindMailDbClient,
} from "../_shared/mind-mail/pipeline.ts";
import { verifyHmac } from "../_shared/mind-mail/security.ts";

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

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const webhookSecret = Deno.env.get("MIND_MAIL_WEBHOOK_SECRET") ?? "";
    if (!supabaseUrl || !serviceRoleKey || !webhookSecret) {
      return json(req, { error: "Mind Mail inbound webhook is not configured" }, 503);
    }

    // Read raw request bytes ONCE with a hard 2 MiB cap so oversized payloads
    // cannot exhaust isolate memory before HMAC verification.
    const MAX_INBOUND_BYTES = 2 * 1024 * 1024;
    const contentLength = Number(req.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_INBOUND_BYTES) {
      return json(req, { error: "Inbound email payload too large" }, 413);
    }
    const reader = req.body?.getReader();
    let rawBytes: Uint8Array;
    if (reader) {
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > MAX_INBOUND_BYTES) {
          await reader.cancel().catch(() => {});
          return json(req, { error: "Inbound email payload too large" }, 413);
        }
        chunks.push(value);
      }
      rawBytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        rawBytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else {
      rawBytes = new Uint8Array(await req.arrayBuffer());
      if (rawBytes.byteLength > MAX_INBOUND_BYTES) {
        return json(req, { error: "Inbound email payload too large" }, 413);
      }
    }
    const verification = await verifyHmac({
      secret: webhookSecret,
      rawBody: rawBytes,
      signatureHeader: req.headers.get("X-Mind-Mail-Signature"),
      timestampHeader: req.headers.get("X-Mind-Mail-Timestamp"),
    });

    if (!verification.valid || !verification.nonceHash) {
      return json(
        req,
        { error: "Invalid webhook signature", reason: verification.reason ?? "unauthorized" },
        401,
      );
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Enforce one-time webhook nonce within the 5-minute replay window.
    const { data: nonceAccepted, error: nonceErr } = await admin.rpc(
      "mind_mail_record_webhook_nonce",
      { p_nonce_hash: verification.nonceHash, p_ttl_seconds: 600 },
    );
    if (nonceErr) {
      console.error("[mind-email-inbound] nonce guard failed:", nonceErr);
      return json(req, { error: "Replay verification unavailable" }, 503);
    }
    if (nonceAccepted !== true) {
      return json(req, { error: "Duplicate or replayed webhook payload" }, 409);
    }

    let payload: InboundWebhookPayload;
    try {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
      payload = JSON.parse(decoded) as InboundWebhookPayload;
    } catch {
      return json(req, { error: "Malformed JSON payload" }, 400);
    }

    if (!payload || typeof payload.envelope_from !== "string" || typeof payload.envelope_to !== "string") {
      return json(req, { error: "envelope_from and envelope_to are required" }, 400);
    }

    const db = admin as unknown as MindMailDbClient;
    const result = await processInboundMindEmail(
      {
        db,
        supabaseUrl,
        serviceRoleKey,
        encodeMemory: async ({ userId, agentId, content, tags, sourceContext }) => {
          const { data: decryptedKey } = await admin.rpc("decrypt_user_api_key", {
            p_user_id: userId,
          });
          const apiKey = typeof decryptedKey === "string" ? decryptedKey.trim() : undefined;
          const engine = new MnemosEngine(admin, userId, agentId);
          const encoded = await engine.encode(content, {
            engram_type: "episodic",
            tags,
            source_context: sourceContext,
            api_key: apiKey,
          });
          return encoded.engram?.id ?? null;
        },
        generateDraftReply: async (promptInput) =>
          await generateMindMailDraftWithOpenRouter(db, promptInput),
        notifyDraftReady: async ({ userId, agentId, mailboxEmail, from, subject, threadId, draftMessageId }) => {
          await dispatchProactiveEngagement(admin, supabaseUrl, serviceRoleKey, {
            userId,
            agentId,
            source: "mind_mail_draft",
            severity: "notable",
            title: `Draft reply ready · ${mailboxEmail}`,
            summary: `Drafted a reply to ${from} on “${subject}”. Review and approve before sending.`,
            rationale: "Mind Mail always prepares replies as drafts for your review.",
            content: {
              mailbox_email: mailboxEmail,
              from,
              subject,
              thread_id: threadId,
              draft_message_id: draftMessageId,
            },
          });
        },
      },
      payload,
    );

    return json(req, result, 200);
  } catch (err) {
    console.error("[mind-email-inbound] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
