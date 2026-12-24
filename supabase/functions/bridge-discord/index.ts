/**
 * bridge-discord (Wave 2 — Team E)
 *
 * Thin ACK-first Discord Interactions webhook adapter:
 * - Verifies `X-Signature-Ed25519` + `X-Signature-Timestamp` on exact raw bytes
 *   via Web Crypto `verifyEd25519` with 5-minute replay protection.
 * - Synchronously answers Ping (`type: 1`) with `{ type: 1 }`.
 * - Deduplicates by interaction `id` in `public.messaging_event_receipts`.
 * - Immediately returns `{ type: 5 }` (Deferred Channel Message) in `< 1s`
 *   (ephemeral for `/pair` so codes never leak in channels!) and delivers the
 *   response asynchronously via Discord's interaction follow-up webhook inside
 *   `EdgeRuntime.waitUntil(...)`.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { readRequestBytesBounded } from "../_shared/url-guard.ts";
import {
  chunkMessageText,
  createBridgeMemoryEncoder,
  createBridgeQuotaChecker,
  extractPairCommand,
  processInboundMessagingEvent,
  recordEventReceipt,
  scheduleBackgroundWork,
  verifyEd25519,
  type MessagingBridgeDbClient,
  type MessagingInboundAttachment,
  type NormalizedInboundMessage,
} from "../_shared/messaging-bridge/index.ts";

interface DiscordOption {
  name?: string;
  type?: number;
  value?: string | number | boolean;
  options?: DiscordOption[];
}

interface DiscordResolvedAttachment {
  id?: string;
  filename?: string;
  content_type?: string;
  size?: number;
  url?: string;
  width?: number | null;
  height?: number | null;
}

interface DiscordInteraction {
  id?: string;
  application_id?: string;
  type?: number;
  token?: string;
  guild_id?: string;
  channel_id?: string;
  member?: {
    user?: { id?: string; username?: string; global_name?: string };
  };
  user?: { id?: string; username?: string; global_name?: string };
  data?: {
    name?: string;
    custom_id?: string;
    options?: DiscordOption[];
    resolved?: {
      attachments?: Record<string, DiscordResolvedAttachment>;
    };
  };
}

const DISCORD_ALLOWED_CDN_HOSTS = new Set([
  "cdn.discordapp.com",
  "media.discordapp.net",
]);
const DISCORD_ATTACHMENT_OPTION_TYPE = 11;
const DISCORD_FETCH_TIMEOUT_MS = 15_000;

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

function extractDiscordCommandText(interaction: DiscordInteraction): string {
  const commandName = (interaction.data?.name ?? "").trim().toLowerCase();
  const options = interaction.data?.options ?? [];

  const flattenValues = (opts: DiscordOption[]): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const opt of opts) {
      // Skip Discord ATTACHMENT options (type 11) so raw attachment snowflakes
      // never pollute the user's message text.
      if (
        opt.type !== DISCORD_ATTACHMENT_OPTION_TYPE &&
        opt.name &&
        (typeof opt.value === "string" || typeof opt.value === "number")
      ) {
        out[opt.name.toLowerCase()] = String(opt.value).trim();
      }
      if (Array.isArray(opt.options)) {
        Object.assign(out, flattenValues(opt.options));
      }
    }
    return out;
  };

  const values = flattenValues(options);
  if (commandName === "pair") {
    const code = values.code ?? values.token ?? Object.values(values)[0] ?? "";
    return code ? `/pair ${code}` : "/pair";
  }

  const body =
    values.message ??
    values.prompt ??
    values.text ??
    values.question ??
    Object.values(values).join(" ");
  return body.trim();
}

async function downloadDiscordAttachment(url: string): Promise<Uint8Array | null> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !DISCORD_ALLOWED_CDN_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    const resp = await fetch(parsed.toString(), {
      redirect: "error",
      signal: AbortSignal.timeout(DISCORD_FETCH_TIMEOUT_MS),
    });
    if (!resp.ok) return null;
    const buf = new Uint8Array(await resp.arrayBuffer());
    return buf.byteLength > 0 && buf.byteLength <= 20 * 1024 * 1024 ? buf : null;
  } catch {
    return null;
  }
}

async function deliverDiscordFollowup(opts: {
  applicationId: string;
  interactionToken: string;
  text: string;
  ephemeral?: boolean;
}): Promise<void> {
  const chunks = chunkMessageText(opts.text, 1950);
  const baseUrl = `https://discord.com/api/v10/webhooks/${encodeURIComponent(opts.applicationId)}/${encodeURIComponent(opts.interactionToken)}`;

  // Edit the deferred @original message for chunk 0
  const patchResp = await fetch(`${baseUrl}/messages/@original`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: chunks[0] }),
    redirect: "error",
    signal: AbortSignal.timeout(DISCORD_FETCH_TIMEOUT_MS),
  });

  if (!patchResp.ok) {
    // Fallback to POST follow-up if @original cannot be patched
    await fetch(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: chunks[0],
        flags: opts.ephemeral ? 64 : undefined,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(DISCORD_FETCH_TIMEOUT_MS),
    }).catch(() => undefined);
  }

  for (let i = 1; i < chunks.length; i += 1) {
    await fetch(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: chunks[i],
        flags: opts.ephemeral ? 64 : undefined,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(DISCORD_FETCH_TIMEOUT_MS),
    }).catch(() => undefined);
  }
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const discordPublicKey = (Deno.env.get("DISCORD_PUBLIC_KEY") ?? "").trim();
    if (!discordPublicKey) {
      return json(req, { error: "Discord bridge not configured" }, 503);
    }

    // Read raw request bytes ONCE with a 1 MiB cap before Ed25519 signature verification
    const bodyRead = await readRequestBytesBounded(req, 1024 * 1024);
    if (!bodyRead.ok) {
      return json(req, { error: bodyRead.error }, bodyRead.status);
    }
    const rawBody = bodyRead.bytes;
    const verification = await verifyEd25519({
      publicKeyHex: discordPublicKey,
      signatureHex: req.headers.get("X-Signature-Ed25519"),
      timestamp: req.headers.get("X-Signature-Timestamp"),
      rawBody,
    });
    if (!verification.valid) {
      return json(req, { error: "Invalid request signature", reason: verification.reason }, 401);
    }

    let interaction: DiscordInteraction;
    try {
      interaction = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody)) as DiscordInteraction;
    } catch {
      return json(req, { error: "Malformed JSON payload" }, 400);
    }

    // Discord endpoint Ping check (type: 1 -> PONG { type: 1 })
    if (interaction.type === 1) {
      return json(req, { type: 1 }, 200);
    }
    if (interaction.type === 4) {
      return json(req, { type: 8, data: { choices: [] } }, 200);
    }
    if (interaction.type !== 2 && interaction.type !== 3) {
      return json(req, {
        type: 4,
        data: { content: "Unsupported Discord interaction type.", flags: 64 },
      }, 200);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const interactionId = (interaction.id ?? "").trim();
    const applicationId = (interaction.application_id ?? "").trim();
    const interactionToken = (interaction.token ?? "").trim();
    const actor = interaction.member?.user ?? interaction.user;
    const externalAccountId = (actor?.id ?? "").trim();

    if (!interactionId || !applicationId || !interactionToken || !externalAccountId) {
      return json(req, {
        type: 4,
        data: { content: "Unable to identify this Discord interaction.", flags: 64 },
      });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = admin as unknown as MessagingBridgeDbClient;

    const receipt = await recordEventReceipt(db, "discord", interactionId);
    if (receipt.deduplicated) {
      // Return immediate ephemeral notice instead of Type 5 deferred spinner with no background task
      return json(req, {
        type: 4,
        data: { content: "Already processing this request.", flags: 64 },
      }, 200);
    }
    if (!receipt.accepted) {
      return json(req, {
        type: 4,
        data: { content: "Temporary deduplication error — please retry in a moment.", flags: 64 },
      });
    }

    const text = extractDiscordCommandText(interaction);
    const isPairingAttempt = Boolean(extractPairCommand(text)) || (interaction.data?.name ?? "").toLowerCase() === "pair";
    const isGroup = Boolean(interaction.guild_id);
    const username = actor?.global_name || actor?.username || null;

    const attachments: MessagingInboundAttachment[] = [];
    const resolvedAttachments = interaction.data?.resolved?.attachments ?? {};
    for (const att of Object.values(resolvedAttachments)) {
      const mime = (att.content_type ?? "").toLowerCase();
      const url = att.url ?? "";
      if (!url) continue;
      if (mime.startsWith("image/") || mime.startsWith("audio/")) {
        attachments.push({
          kind: mime.startsWith("audio/") ? "voice_note" : "image",
          filename: att.filename || `discord-media-${att.id ?? interactionId}`,
          mimeType: mime,
          byteSize: att.size ?? null,
          width: att.width ?? null,
          height: att.height ?? null,
          downloadBytes: () => downloadDiscordAttachment(url),
        });
      }
    }

    scheduleBackgroundWork(async () => {
      let replied = false;
      try {
        const normalized: NormalizedInboundMessage = {
          platform: "discord",
          externalEventId: interactionId,
          externalAccountId,
          externalWorkspaceId: interaction.guild_id ?? null,
          externalChannelId: interaction.channel_id ?? null,
          externalThreadId: interaction.channel_id ?? `dm:${externalAccountId}`,
          externalUsername: username,
          text,
          isGroup,
          // Slash commands are explicit direct invocations
          isMentioned: true,
          timestampMs: Date.now(),
          attachments,
        };

        const outcome = await processInboundMessagingEvent(normalized, {
          db,
          supabaseUrl,
          serviceRoleKey,
          receiptAlreadyRecorded: true,
          checkQuotaFn: createBridgeQuotaChecker(),
          encodeMemoryFn: createBridgeMemoryEncoder(db),
          sendReply: async (reply) => {
            replied = true;
            await deliverDiscordFollowup({
              applicationId,
              interactionToken,
              text: reply.text,
              ephemeral: isPairingAttempt || reply.ephemeral,
            });
          },
        });

        // Discord deferred interactions ALWAYS require a follow-up patch so the spinner resolves cleanly
        if (!replied && !outcome.replySent) {
          const fallbackMessage = outcome.status === "policy_blocked"
            ? "Group channel replies are currently disabled for this link. Enable group mentions in Polyphonic -> Messaging channels, or message me in a DM."
            : outcome.status === "ignored"
              ? "Include a message or supported image/audio attachment with your command."
              : "This Discord interaction couldn’t be completed right now.";
          await deliverDiscordFollowup({
            applicationId,
            interactionToken,
            text: fallbackMessage,
            ephemeral: true,
          });
        }
      } catch (bgErr) {
        console.error("[bridge-discord] background handler error:", bgErr);
        if (!replied) {
          await deliverDiscordFollowup({
            applicationId,
            interactionToken,
            text: "Something went wrong while preparing a reply. Please try again in a moment.",
            ephemeral: true,
          }).catch(() => undefined);
        }
      }
    });

    // Immediate < 1s Discord Deferred Channel Message ACK (Type 5)
    // Pairing commands stay ephemeral (flags: 64) so codes are never exposed publicly
    return json(
      req,
      isPairingAttempt ? { type: 5, data: { flags: 64 } } : { type: 5 },
      200,
    );
  } catch (err) {
    console.error("[bridge-discord] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
