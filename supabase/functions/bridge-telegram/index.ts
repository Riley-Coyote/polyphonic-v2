/**
 * bridge-telegram (Wave 2 — Team E)
 *
 * Thin ACK-first Telegram Bot API webhook adapter:
 * - Verifies `X-Telegram-Bot-Api-Secret-Token` via `verifyTelegramSecret`.
 * - Deduplicates by `update_id` in `public.messaging_event_receipts`.
 * - Returns immediate `200 OK` (`< 1s`) and runs pairing / scoped continuity /
 *   photo & voice sensory ingest / async `sendMessage` inside `EdgeRuntime.waitUntil(...)`.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import {
  chunkMessageText,
  createBridgeMemoryEncoder,
  createBridgeQuotaChecker,
  processInboundMessagingEvent,
  recordEventReceipt,
  resolvePlatformBotToken,
  scheduleBackgroundWork,
  verifyTelegramSecret,
  type MessagingBridgeDbClient,
  type MessagingChannelLinkRow,
  type MessagingInboundAttachment,
  type NormalizedInboundMessage,
} from "../_shared/messaging-bridge/index.ts";

interface TelegramPhotoSize {
  file_id?: string;
  file_size?: number;
  width?: number;
  height?: number;
}

interface TelegramVoice {
  file_id?: string;
  file_size?: number;
  duration?: number;
  mime_type?: string;
}

interface TelegramAudio {
  file_id?: string;
  file_size?: number;
  duration?: number;
  mime_type?: string;
  file_name?: string;
}

interface TelegramEntity {
  type?: string;
  offset?: number;
  length?: number;
}

interface TelegramMessage {
  message_id?: number;
  date?: number;
  text?: string;
  caption?: string;
  from?: {
    id?: number;
    is_bot?: boolean;
    username?: string;
    first_name?: string;
    last_name?: string;
  };
  chat?: {
    id?: number;
    type?: "private" | "group" | "supergroup" | "channel";
    title?: string;
  };
  reply_to_message?: {
    from?: { is_bot?: boolean; username?: string };
  };
  entities?: TelegramEntity[];
  caption_entities?: TelegramEntity[];
  photo?: TelegramPhotoSize[];
  voice?: TelegramVoice;
  audio?: TelegramAudio;
}

interface TelegramUpdate {
  update_id?: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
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

function detectTelegramMention(msg: TelegramMessage, text: string, botUsername: string): boolean {
  const cleanBot = botUsername.replace(/^@/, "").trim().toLowerCase();
  if (msg.reply_to_message?.from?.is_bot) {
    if (!cleanBot || (msg.reply_to_message.from.username ?? "").toLowerCase() === cleanBot) {
      return true;
    }
  }
  const entities = [...(msg.entities ?? []), ...(msg.caption_entities ?? [])];
  for (const ent of entities) {
    if (ent.type === "bot_command") return true;
    if (ent.type === "mention" && typeof ent.offset === "number" && typeof ent.length === "number") {
      const mention = text.slice(ent.offset, ent.offset + ent.length).replace(/^@/, "").toLowerCase();
      if (!cleanBot || mention === cleanBot) return true;
    }
  }
  if (cleanBot && text.toLowerCase().includes(`@${cleanBot}`)) {
    return true;
  }
  return false;
}

async function downloadTelegramFile(botToken: string, fileId: string): Promise<Uint8Array | null> {
  if (!botToken || !fileId) return null;
  const metaResp = await fetch(
    `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getFile?file_id=${encodeURIComponent(fileId)}`,
  );
  if (!metaResp.ok) return null;
  const meta = (await metaResp.json().catch(() => null)) as
    | { ok?: boolean; result?: { file_path?: string; file_size?: number } }
    | null;
  const filePath = meta?.result?.file_path ?? "";
  if (!meta?.ok || !filePath || filePath.includes("..") || filePath.startsWith("/")) {
    return null;
  }
  if (typeof meta.result?.file_size === "number" && meta.result.file_size > 20 * 1024 * 1024) {
    return null;
  }
  const fileResp = await fetch(
    `https://api.telegram.org/file/bot${encodeURIComponent(botToken)}/${filePath}`,
  );
  if (!fileResp.ok) return null;
  return new Uint8Array(await fileResp.arrayBuffer());
}

async function sendTelegramReply(opts: {
  botToken: string;
  chatId: string;
  text: string;
  replyToMessageId?: number;
}): Promise<void> {
  const chunks = chunkMessageText(opts.text, 4000);
  for (let i = 0; i < chunks.length; i += 1) {
    const payload: Record<string, unknown> = {
      chat_id: opts.chatId,
      text: chunks[i],
      disable_web_page_preview: true,
    };
    if (i === 0 && opts.replyToMessageId) {
      payload.reply_to_message_id = opts.replyToMessageId;
    }
    const resp = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(opts.botToken)}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    if (!resp.ok) {
      console.warn("[bridge-telegram] sendMessage failed:", resp.status);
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

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const webhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
    if (!supabaseUrl || !serviceRoleKey || !webhookSecret) {
      return json(req, { ok: false, error: "Telegram bridge not configured" }, 503);
    }

    const auth = verifyTelegramSecret(req.headers, webhookSecret);
    if (!auth.valid) {
      return json(req, { ok: false, error: "Unauthorized", reason: auth.reason }, 401);
    }

    const update = (await req.json().catch(() => null)) as TelegramUpdate | null;
    if (!update || typeof update.update_id !== "number") {
      return json(req, { ok: false, error: "Invalid Telegram update payload" }, 400);
    }

    const msg = update.message ?? update.edited_message;
    if (!msg || !msg.from || msg.from.is_bot || !msg.chat || msg.chat.id === undefined) {
      return json(req, { ok: true, ignored: true });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = admin as unknown as MessagingBridgeDbClient;

    const externalEventId = String(update.update_id);
    const receipt = await recordEventReceipt(db, "telegram", externalEventId);
    if (receipt.deduplicated) {
      return json(req, { ok: true, deduplicated: true });
    }
    if (!receipt.accepted) {
      return json(req, { ok: false, error: "Failed to record event receipt" }, 503);
    }

    const chatId = String(msg.chat.id);
    const accountId = String(msg.from.id ?? msg.chat.id);
    const isGroup = msg.chat.type === "group" || msg.chat.type === "supergroup";
    const text = (msg.text ?? msg.caption ?? "").trim();
    const botUsername = Deno.env.get("TELEGRAM_BOT_USERNAME") ?? "";
    const isMentioned = !isGroup || detectTelegramMention(msg, text, botUsername);
    const displayUser = msg.from.username
      ? `@${msg.from.username}`
      : [msg.from.first_name, msg.from.last_name].filter(Boolean).join(" ").trim() || null;

    scheduleBackgroundWork(async () => {
      // Resolve bot token (per-link encrypted credential if linked, else TELEGRAM_BOT_TOKEN)
      const { data: linkRows } = await db
        .from("messaging_channel_links")
        .select("*")
        .eq("platform", "telegram")
        .eq("external_account_id", accountId)
        .limit(1);
      const existingLink = Array.isArray(linkRows) ? (linkRows[0] as MessagingChannelLinkRow | undefined) ?? null : null;
      const botToken = await resolvePlatformBotToken(db, existingLink, "TELEGRAM_BOT_TOKEN");

      const attachments: MessagingInboundAttachment[] = [];
      if (Array.isArray(msg.photo) && msg.photo.length > 0 && botToken) {
        const largest = msg.photo[msg.photo.length - 1];
        if (largest?.file_id) {
          const fid = largest.file_id;
          attachments.push({
            kind: "image",
            filename: `telegram-photo-${update.update_id}.jpg`,
            mimeType: "image/jpeg",
            byteSize: largest.file_size ?? null,
            width: largest.width ?? null,
            height: largest.height ?? null,
            caption: msg.caption ?? null,
            downloadBytes: () => downloadTelegramFile(botToken, fid),
          });
        }
      }
      if (msg.voice?.file_id && botToken) {
        const fid = msg.voice.file_id;
        attachments.push({
          kind: "voice_note",
          filename: `telegram-voice-${update.update_id}.ogg`,
          mimeType: msg.voice.mime_type || "audio/ogg",
          byteSize: msg.voice.file_size ?? null,
          durationSeconds: msg.voice.duration ?? null,
          caption: msg.caption ?? null,
          downloadBytes: () => downloadTelegramFile(botToken, fid),
        });
      }
      if (msg.audio?.file_id && botToken) {
        const fid = msg.audio.file_id;
        attachments.push({
          kind: "audio_clip",
          filename: msg.audio.file_name || `telegram-audio-${update.update_id}.mp3`,
          mimeType: msg.audio.mime_type || "audio/mpeg",
          byteSize: msg.audio.file_size ?? null,
          durationSeconds: msg.audio.duration ?? null,
          caption: msg.caption ?? null,
          downloadBytes: () => downloadTelegramFile(botToken, fid),
        });
      }

      const normalized: NormalizedInboundMessage = {
        platform: "telegram",
        externalEventId,
        externalAccountId: accountId,
        externalChannelId: chatId,
        externalThreadId: chatId,
        externalUsername: displayUser,
        text,
        isGroup,
        isMentioned,
        timestampMs: typeof msg.date === "number" ? msg.date * 1000 : Date.now(),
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
            const { data: freshRows } = await db
              .from("messaging_channel_links")
              .select("*")
              .eq("platform", "telegram")
              .eq("external_account_id", accountId)
              .eq("status", "active")
              .limit(1);
            const freshLink = Array.isArray(freshRows)
              ? (freshRows[0] as MessagingChannelLinkRow | undefined) ?? null
              : null;
            token = await resolvePlatformBotToken(db, freshLink, "TELEGRAM_BOT_TOKEN");
          }
          if (!token) {
            console.warn("[bridge-telegram] TELEGRAM_BOT_TOKEN not configured; skipping outbound reply");
            return;
          }
          await sendTelegramReply({
            botToken: token,
            chatId,
            text: reply.text,
            replyToMessageId: isGroup ? msg.message_id : undefined,
          });
        },
      });
    });

    return json(req, { ok: true, queued: true });
  } catch (err) {
    console.error("[bridge-telegram] unexpected error:", err);
    return json(req, { ok: false, error: "Internal server error" }, 500);
  }
});
