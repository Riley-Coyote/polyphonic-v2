/**
 * bridge-whatsapp (Wave 2 — Team E)
 *
 * Thin ACK-first Meta WhatsApp Cloud API webhook adapter:
 * - GET: timing-safe `hub.verify_token` challenge verification (`verifyWhatsappChallenge`).
 * - POST: verifies `X-Hub-Signature-256` on exact raw bytes via `verifyWhatsappSignature`.
 * - Deduplicates by `message.id` in `public.messaging_event_receipts`.
 * - Enforces Meta's 24-hour customer-service window before sending free-form replies.
 * - Immediately returns `200 OK` (`< 1s`) and delivers async Meta Cloud API replies
 *   + inbound photo/voice sensory ingest inside `EdgeRuntime.waitUntil(...)`.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { readRequestBytesBounded } from "../_shared/url-guard.ts";
import {
  chunkMessageText,
  createBridgeMemoryEncoder,
  createBridgeQuotaChecker,
  isWithinWhatsappCustomerServiceWindow,
  processInboundMessagingEvent,
  recordEventReceipt,
  resolveActiveChannelLink,
  resolvePlatformBotToken,
  scheduleBackgroundWork,
  verifyWhatsappChallenge,
  verifyWhatsappSignature,
  type MessagingBridgeDbClient,
  type MessagingInboundAttachment,
  type NormalizedInboundMessage,
} from "../_shared/messaging-bridge/index.ts";

interface WhatsAppMediaRef {
  id?: string;
  mime_type?: string;
  caption?: string;
  voice?: boolean;
}

interface WhatsAppMessage {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: WhatsAppMediaRef;
  audio?: WhatsAppMediaRef;
}

interface WhatsAppChangeValue {
  metadata?: {
    phone_number_id?: string;
    display_phone_number?: string;
  };
  contacts?: Array<{
    wa_id?: string;
    profile?: { name?: string };
  }>;
  messages?: WhatsAppMessage[];
}

interface WhatsAppWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: WhatsAppChangeValue;
    }>;
  }>;
}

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

const WHATSAPP_FETCH_TIMEOUT_MS = 15_000;

function isAllowedMetaMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith(".fbsbx.com") ||
      host.endsWith(".facebook.com") ||
      host.endsWith(".whatsapp.net") ||
      host.endsWith(".fbcdn.net")
    );
  } catch {
    return false;
  }
}

async function downloadWhatsAppMedia(accessToken: string, mediaId: string): Promise<Uint8Array | null> {
  if (!accessToken || !mediaId) return null;
  const metaResp = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(mediaId)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(WHATSAPP_FETCH_TIMEOUT_MS),
    },
  );
  if (!metaResp.ok) return null;
  const meta = (await metaResp.json().catch(() => null)) as { url?: string; file_size?: number } | null;
  if (!meta?.url || !isAllowedMetaMediaUrl(meta.url)) return null;
  if (typeof meta.file_size === "number" && meta.file_size > 20 * 1024 * 1024) return null;

  let currentUrl = meta.url;
  for (let hop = 0; hop < 3; hop += 1) {
    const mediaResp = await fetch(currentUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      redirect: "manual",
      signal: AbortSignal.timeout(WHATSAPP_FETCH_TIMEOUT_MS),
    });
    if (mediaResp.status >= 300 && mediaResp.status < 400) {
      const loc = mediaResp.headers.get("location");
      await mediaResp.body?.cancel().catch(() => undefined);
      if (!loc) return null;
      const nextUrl = new URL(loc, currentUrl).toString();
      if (!isAllowedMetaMediaUrl(nextUrl)) return null;
      currentUrl = nextUrl;
      continue;
    }
    if (!mediaResp.ok) return null;
    const bytes = new Uint8Array(await mediaResp.arrayBuffer());
    return bytes.byteLength > 0 && bytes.byteLength <= 20 * 1024 * 1024 ? bytes : null;
  }
  return null;
}

async function sendWhatsAppReply(opts: {
  accessToken: string;
  phoneNumberId: string;
  to: string;
  text: string;
  replyToMessageId?: string;
}): Promise<void> {
  const chunks = chunkMessageText(opts.text, 4000);
  for (let i = 0; i < chunks.length; i += 1) {
    const payload: Record<string, unknown> = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: opts.to,
      type: "text",
      text: {
        preview_url: false,
        body: chunks[i],
      },
    };
    if (i === 0 && opts.replyToMessageId) {
      payload.context = { message_id: opts.replyToMessageId };
    }
    const resp = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(opts.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${opts.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(WHATSAPP_FETCH_TIMEOUT_MS),
      },
    );
    if (!resp.ok) {
      console.warn("[bridge-whatsapp] Graph send failed:", resp.status);
      break;
    }
  }
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    // 1. GET webhook hub verification challenge (timing-safe verify_token)
    if (req.method === "GET") {
      const verifyToken = (Deno.env.get("WHATSAPP_VERIFY_TOKEN") ?? "").trim();
      const url = new URL(req.url);
      const check = verifyWhatsappChallenge({
        mode: url.searchParams.get("hub.mode"),
        token: url.searchParams.get("hub.verify_token"),
        challenge: url.searchParams.get("hub.challenge"),
        expectedVerifyToken: verifyToken,
      });
      if (!check.valid || !check.challenge) {
        return json(req, { ok: false, error: "Forbidden", reason: check.reason }, 403);
      }
      return new Response(check.challenge, {
        status: 200,
        headers: {
          ...getCorsHeaders(req),
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    if (req.method !== "POST") {
      return json(req, { ok: false, error: "Method not allowed" }, 405);
    }

    const appSecret = (Deno.env.get("WHATSAPP_APP_SECRET") ?? "").trim();
    if (!appSecret) {
      return json(req, { ok: false, error: "WhatsApp bridge not configured" }, 503);
    }

    // Read raw request bytes ONCE with a 1 MiB cap before HMAC verification
    const bodyRead = await readRequestBytesBounded(req, 1024 * 1024);
    if (!bodyRead.ok) {
      return json(req, { ok: false, error: bodyRead.error }, bodyRead.status);
    }
    const rawBody = bodyRead.bytes;
    const verification = await verifyWhatsappSignature({
      appSecret,
      signatureHeader: req.headers.get("X-Hub-Signature-256"),
      rawBody,
    });
    if (!verification.valid) {
      return json(req, { ok: false, error: "Invalid WhatsApp signature", reason: verification.reason }, 401);
    }

    let payload: WhatsAppWebhookPayload;
    try {
      payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)) as WhatsAppWebhookPayload;
    } catch {
      return json(req, { ok: false, error: "Malformed JSON payload" }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { ok: false, error: "Server configuration incomplete" }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = admin as unknown as MessagingBridgeDbClient;

    const queuedMessages: Array<{
      message: WhatsAppMessage;
      phoneNumberId: string;
      contactName: string | null;
      messageTimestampMs: number;
    }> = [];
    let receiptErrorCount = 0;

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (!value || !Array.isArray(value.messages) || value.messages.length === 0) continue;
        const phoneNumberId =
          value.metadata?.phone_number_id?.trim() ||
          (Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "").trim();
        const contacts = value.contacts ?? [];

        for (const msg of value.messages) {
          const msgId = (msg.id ?? "").trim();
          const from = (msg.from ?? "").trim();
          if (!msgId || !from) continue;

          // Ignore reactions, stickers, and unsupported payloads without text or photo/audio media
          const hasText = Boolean((msg.text?.body ?? msg.image?.caption ?? "").trim());
          const hasMedia = Boolean(msg.image?.id || msg.audio?.id);
          if (!hasText && !hasMedia) continue;

          const receipt = await recordEventReceipt(db, "whatsapp", msgId);
          if (receipt.deduplicated) continue;
          if (!receipt.accepted) {
            receiptErrorCount += 1;
            continue;
          }

          const rawTs = (msg.timestamp ?? "").trim();
          const messageTimestampMs = rawTs === ""
            ? Date.now()
            : /^\d{9,11}$/.test(rawTs)
              ? Number.parseInt(rawTs, 10) * 1000
              : 0;
          const contactName =
            contacts.find((c) => c.wa_id === from)?.profile?.name?.trim() || null;

          queuedMessages.push({
            message: msg,
            phoneNumberId,
            contactName,
            messageTimestampMs,
          });
        }
      }
    }

    if (queuedMessages.length === 0 && receiptErrorCount > 0) {
      return json(req, { ok: false, error: "Failed to record event receipt" }, 503);
    }

    if (queuedMessages.length > 0) {
      scheduleBackgroundWork(async () => {
        for (const item of queuedMessages) {
          const { message: msg, phoneNumberId, contactName, messageTimestampMs } = item;
          const msgId = (msg.id ?? "").trim();
          const from = (msg.from ?? "").trim();

          // Enforce 24-hour customer-service window before processing/replying
          if (!isWithinWhatsappCustomerServiceWindow(messageTimestampMs)) {
            console.warn("[bridge-whatsapp] skipping message outside 24h window:", msgId);
            continue;
          }

          const existingLink = await resolveActiveChannelLink(db, {
            platform: "whatsapp",
            externalAccountId: from,
            externalWorkspaceId: phoneNumberId || null,
            externalChannelId: from,
          });
          const activeOrPausedLink =
            existingLink && (existingLink.status === "active" || existingLink.status === "paused")
              ? existingLink
              : null;
          const accessToken = await resolvePlatformBotToken(db, activeOrPausedLink, "WHATSAPP_ACCESS_TOKEN");

          const attachments: MessagingInboundAttachment[] = [];
          if (msg.image?.id && accessToken) {
            const mediaId = msg.image.id;
            attachments.push({
              kind: "image",
              filename: `whatsapp-image-${msgId}.jpg`,
              mimeType: msg.image.mime_type || "image/jpeg",
              caption: msg.image.caption ?? null,
              downloadBytes: () => downloadWhatsAppMedia(accessToken, mediaId),
            });
          }
          if (msg.audio?.id && accessToken) {
            const mediaId = msg.audio.id;
            attachments.push({
              kind: msg.audio.voice === false ? "audio_clip" : "voice_note",
              filename: `whatsapp-audio-${msgId}.ogg`,
              mimeType: msg.audio.mime_type || "audio/ogg",
              downloadBytes: () => downloadWhatsAppMedia(accessToken, mediaId),
            });
          }

          const text = (msg.text?.body ?? msg.image?.caption ?? "").trim();
          const normalized: NormalizedInboundMessage = {
            platform: "whatsapp",
            externalEventId: msgId,
            externalAccountId: from,
            externalWorkspaceId: phoneNumberId || null,
            externalChannelId: from,
            externalThreadId: `wa:${from}`,
            externalUsername: contactName ?? from,
            text,
            isGroup: false,
            isMentioned: true,
            timestampMs: messageTimestampMs,
            attachments,
          };

          await processInboundMessagingEvent(normalized, {
            db,
            supabaseUrl,
            serviceRoleKey,
            receiptAlreadyRecorded: true,
            checkQuotaFn: createBridgeQuotaChecker(),
            encodeMemoryFn: createBridgeMemoryEncoder(db),
            sendReply: async (reply) => {
              // Re-check 24h window immediately prior to outbound Meta API call
              if (!isWithinWhatsappCustomerServiceWindow(messageTimestampMs)) {
                return;
              }
              let token = accessToken;
              if (!token) {
                const freshLink = await resolveActiveChannelLink(db, {
                  platform: "whatsapp",
                  externalAccountId: from,
                  externalWorkspaceId: phoneNumberId || null,
                  externalChannelId: from,
                });
                token = await resolvePlatformBotToken(
                  db,
                  freshLink && freshLink.status === "active" ? freshLink : null,
                  "WHATSAPP_ACCESS_TOKEN",
                );
              }
              if (!token || !phoneNumberId) {
                console.warn("[bridge-whatsapp] WHATSAPP_ACCESS_TOKEN or phone_number_id missing");
                return;
              }
              await sendWhatsAppReply({
                accessToken: token,
                phoneNumberId,
                to: from,
                text: reply.text,
                replyToMessageId: msgId,
              });
            },
          });
        }
      });
    }

    // Immediate < 1s ACK to Meta Cloud API
    return json(req, { ok: true, queued: queuedMessages.length }, 200);
  } catch (err) {
    console.error("[bridge-whatsapp] unexpected error:", err);
    return json(req, { ok: false, error: "Internal server error" }, 500);
  }
});
