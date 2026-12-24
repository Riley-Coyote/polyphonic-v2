/**
 * bridge-slack (Wave 2 — Team E)
 *
 * Thin ACK-first Slack Events API webhook adapter:
 * - Verifies `X-Slack-Signature` + `X-Slack-Request-Timestamp` (5-min replay guard)
 *   on exact raw bytes via `verifySlackSignature`.
 * - Handles `url_verification` challenge synchronously.
 * - Ignores bot echoes (`bot_id`, `bot_message`, message edit/delete subtypes).
 * - Deduplicates by `event_id` in `public.messaging_event_receipts`.
 * - Returns immediate `200 OK` (`< 1s`) and posts threaded replies asynchronously
 *   via `chat.postMessage` inside `EdgeRuntime.waitUntil(...)`, resolving tokens
 *   from `private.messaging_channel_credentials`, Wave 0 `ExternalVaultStore`
 *   (`slack` OAuth), or `SLACK_BOT_TOKEN`.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { readRequestBytesBounded } from "../_shared/url-guard.ts";
import {
  chunkMessageText,
  createBridgeMemoryEncoder,
  createBridgeQuotaChecker,
  processInboundMessagingEvent,
  recordEventReceipt,
  resolveActiveChannelLink,
  resolvePlatformBotToken,
  scheduleBackgroundWork,
  verifySlackSignature,
  type MessagingBridgeDbClient,
  type MessagingInboundAttachment,
  type NormalizedInboundMessage,
} from "../_shared/messaging-bridge/index.ts";

interface SlackFile {
  id?: string;
  name?: string;
  mimetype?: string;
  size?: number;
  url_private_download?: string;
  url_private?: string;
  original_w?: number;
  original_h?: number;
}

interface SlackEvent {
  type?: string;
  subtype?: string;
  bot_id?: string;
  user?: string;
  text?: string;
  channel?: string;
  channel_type?: "im" | "mpim" | "channel" | "group";
  ts?: string;
  thread_ts?: string;
  files?: SlackFile[];
}

interface SlackEventEnvelope {
  type?: string;
  challenge?: string;
  team_id?: string;
  event_id?: string;
  event_time?: number;
  event?: SlackEvent;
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

const SLACK_FETCH_TIMEOUT_MS = 15_000;

function isAllowedSlackFileUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "files.slack.com" || host.endsWith(".slack.com");
  } catch {
    return false;
  }
}

async function downloadSlackFile(botToken: string, fileUrl: string): Promise<Uint8Array | null> {
  if (!botToken || !isAllowedSlackFileUrl(fileUrl)) return null;
  let currentUrl = fileUrl;
  for (let hop = 0; hop < 3; hop += 1) {
    const resp = await fetch(currentUrl, {
      headers: { Authorization: `Bearer ${botToken}` },
      redirect: "manual",
      signal: AbortSignal.timeout(SLACK_FETCH_TIMEOUT_MS),
    });
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get("location");
      await resp.body?.cancel().catch(() => undefined);
      if (!loc) return null;
      const nextUrl = new URL(loc, currentUrl).toString();
      if (!isAllowedSlackFileUrl(nextUrl)) return null;
      currentUrl = nextUrl;
      continue;
    }
    if (!resp.ok) return null;
    const bytes = new Uint8Array(await resp.arrayBuffer());
    return bytes.byteLength > 0 && bytes.byteLength <= 20 * 1024 * 1024 ? bytes : null;
  }
  return null;
}

async function postSlackThreadReply(opts: {
  botToken: string;
  channel: string;
  threadTs: string;
  text: string;
}): Promise<void> {
  const chunks = chunkMessageText(opts.text, 3500);
  for (const chunk of chunks) {
    const resp = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.botToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        channel: opts.channel,
        thread_ts: opts.threadTs,
        text: chunk,
        unfurl_links: false,
        unfurl_media: false,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(SLACK_FETCH_TIMEOUT_MS),
    });
    if (!resp.ok) {
      console.warn("[bridge-slack] chat.postMessage HTTP error:", resp.status);
      break;
    }
    const payload = (await resp.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!payload?.ok) {
      console.warn("[bridge-slack] chat.postMessage API error:", payload?.error ?? "unknown");
      break;
    }
  }
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { ok: false, error: "Method not allowed" }, 405);
    }

    const signingSecret = (Deno.env.get("SLACK_SIGNING_SECRET") ?? "").trim();
    if (!signingSecret) {
      return json(req, { ok: false, error: "Slack bridge not configured" }, 503);
    }

    // Read raw request bytes ONCE with a 1 MiB cap before signature verification
    const bodyRead = await readRequestBytesBounded(req, 1024 * 1024);
    if (!bodyRead.ok) {
      return json(req, { ok: false, error: bodyRead.error }, bodyRead.status);
    }
    const rawBody = bodyRead.bytes;
    const verification = await verifySlackSignature({
      signingSecret,
      signatureHeader: req.headers.get("X-Slack-Signature"),
      timestampHeader: req.headers.get("X-Slack-Request-Timestamp"),
      rawBody,
    });
    if (!verification.valid) {
      return json(req, { ok: false, error: "Invalid Slack signature", reason: verification.reason }, 401);
    }

    let envelope: SlackEventEnvelope;
    try {
      envelope = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)) as SlackEventEnvelope;
    } catch {
      return json(req, { ok: false, error: "Malformed JSON payload" }, 400);
    }

    // Synchronous Slack URL verification handshake
    if (envelope.type === "url_verification") {
      return json(req, { challenge: envelope.challenge ?? "" }, 200);
    }

    if (envelope.type !== "event_callback" || !envelope.event) {
      return json(req, { ok: true, ignored: true });
    }

    const ev = envelope.event;
    // Ignore bot echoes and non-user message subtypes (allow only plain messages & file_share)
    const allowedSubtype = !ev.subtype || ev.subtype === "file_share";
    if (
      ev.bot_id ||
      !allowedSubtype ||
      !ev.user ||
      !ev.channel
    ) {
      return json(req, { ok: true, ignored: true });
    }

    if (ev.type !== "message" && ev.type !== "app_mention") {
      return json(req, { ok: true, ignored: true });
    }

    const text = (ev.text ?? "").trim();
    const hasSupportedFiles = Array.isArray(ev.files) && ev.files.some((f) => {
      const m = (f.mimetype ?? "").toLowerCase();
      return Boolean(f.url_private_download || f.url_private) && (m.startsWith("image/") || m.startsWith("audio/"));
    });
    if (!text && !hasSupportedFiles) {
      return json(req, { ok: true, ignored: true });
    }

    const isGroup = ev.channel_type !== "im";
    const configuredBotUserId = (Deno.env.get("SLACK_BOT_USER_ID") ?? "").trim();
    const explicitBotMention = Boolean(configuredBotUserId && text.includes(`<@${configuredBotUserId}>`));
    const isMentioned = !isGroup || ev.type === "app_mention" || explicitBotMention;

    // Ignore unmentioned group `message` events BEFORE recording a canonical receipt so
    // an unmentioned `message` can never block a companion `app_mention` delivery.
    if (isGroup && !isMentioned) {
      return json(req, { ok: true, ignored: true });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { ok: false, error: "Server configuration incomplete" }, 500);
    }

    // Deduplicate canonically on `(channel, ts)` when present so Slack's dual
    // `app_mention` + `message` events for the same mention produce exactly ONE reply.
    const eventId = (ev.ts ? `${ev.channel.trim()}:${ev.ts.trim()}` : (envelope.event_id ?? `${ev.channel.trim()}:${Date.now()}`)).trim();
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = admin as unknown as MessagingBridgeDbClient;

    const receipt = await recordEventReceipt(db, "slack", eventId);
    if (receipt.deduplicated) {
      return json(req, { ok: true, deduplicated: true });
    }
    if (!receipt.accepted) {
      return json(req, { ok: false, error: "Failed to record event receipt" }, 503);
    }

    const threadTs = (ev.thread_ts || ev.ts || String(Date.now() / 1000)).trim();
    const channelId = ev.channel.trim();
    const externalAccountId = ev.user.trim();
    const teamId = envelope.team_id?.trim() || null;

    scheduleBackgroundWork(async () => {
      const existingLink = await resolveActiveChannelLink(db, {
        platform: "slack",
        externalAccountId,
        externalWorkspaceId: teamId,
        externalChannelId: channelId,
      });
      const activeOrPausedLink =
        existingLink && (existingLink.status === "active" || existingLink.status === "paused")
          ? existingLink
          : null;
      const botToken = await resolvePlatformBotToken(db, activeOrPausedLink, "SLACK_BOT_TOKEN");

      const attachments: MessagingInboundAttachment[] = [];
      if (Array.isArray(ev.files) && botToken) {
        for (const file of ev.files) {
          const mime = (file.mimetype ?? "").toLowerCase();
          const url = file.url_private_download || file.url_private || "";
          if (!url) continue;
          if (mime.startsWith("image/") || mime.startsWith("audio/")) {
            attachments.push({
              kind: mime.startsWith("audio/") ? "voice_note" : "image",
              filename: file.name || `slack-file-${file.id ?? eventId}`,
              mimeType: mime,
              byteSize: file.size ?? null,
              width: file.original_w ?? null,
              height: file.original_h ?? null,
              downloadBytes: () => downloadSlackFile(botToken, url),
            });
          }
        }
      }

      const normalized: NormalizedInboundMessage = {
        platform: "slack",
        externalEventId: eventId,
        externalAccountId,
        externalWorkspaceId: teamId,
        externalChannelId: channelId,
        externalThreadId: `${channelId}:${threadTs}`,
        externalUsername: externalAccountId,
        text: (ev.text ?? "").trim(),
        isGroup,
        isMentioned,
        timestampMs: typeof envelope.event_time === "number" ? envelope.event_time * 1000 : Date.now(),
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
          let token = botToken;
          if (!token) {
            const freshLink = await resolveActiveChannelLink(db, {
              platform: "slack",
              externalAccountId,
              externalWorkspaceId: teamId,
              externalChannelId: channelId,
            });
            token = await resolvePlatformBotToken(
              db,
              freshLink && freshLink.status === "active" ? freshLink : null,
              "SLACK_BOT_TOKEN",
            );
          }
          if (!token) {
            console.warn("[bridge-slack] No Slack bot token configured; skipping outbound reply");
            return;
          }
          await postSlackThreadReply({
            botToken: token,
            channel: channelId,
            threadTs,
            text: reply.text,
          });
        },
      });
    });

    // Immediate < 1s ACK so Slack never triggers retries
    return json(req, { ok: true, queued: true }, 200);
  } catch (err) {
    console.error("[bridge-slack] unexpected error:", err);
    return json(req, { ok: false, error: "Internal server error" }, 500);
  }
});
