import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { ValidationError, wrapHandler } from "../_shared/errors.ts";
import {
  jsonResponse,
  loadActiveMember,
  readJson,
  requireAuthedContext,
  requireString,
} from "../_shared/group-rooms.ts";

const CLASSIC_TAPBACK_KINDS = new Set([
  "heart",
  "thumbs_up",
  "thumbs_down",
  "haha",
  "exclaim",
  "question",
]);

const CLASSIC_EMOJI_ALIASES: Record<string, string> = {
  "❤": "heart",
  "❤️": "heart",
  "👍": "thumbs_up",
  "👎": "thumbs_down",
  "😂": "haha",
  "‼": "exclaim",
  "‼️": "exclaim",
  "❗": "exclaim",
  "❓": "question",
  "❔": "question",
};

const EMOJI_CHAR_RE = /\p{Extended_Pictographic}/u;
const MAX_REACTIONS_PER_ACTOR = 12;

function hasDisallowedChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || value[i] === "<" || value[i] === ">") {
      return true;
    }
  }
  return false;
}

function normalizeReactionKind(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 28) return null;
  if (CLASSIC_TAPBACK_KINDS.has(trimmed)) return trimmed;
  if (CLASSIC_EMOJI_ALIASES[trimmed]) return CLASSIC_EMOJI_ALIASES[trimmed];
  if (hasDisallowedChar(trimmed)) return null;
  if (
    EMOJI_CHAR_RE.test(trimmed)
    || /[\u{1F1E6}-\u{1F1FF}]{2}/u.test(trimmed)
    || /^[0-9#*]\uFE0F?\u20E3$/u.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

interface StoredTapback {
  kind: string;
  actorId: string;
  actorLabel?: string;
  at: string;
}

function normalizeTapbacks(raw: unknown): StoredTapback[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredTapback[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const kind = normalizeReactionKind(record.kind);
    const actorId = typeof record.actorId === "string"
      ? record.actorId
      : typeof record.actor_id === "string"
        ? record.actor_id
        : "";
    if (!kind || !actorId) continue;
    const dedupeKey = `${actorId}::${kind}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const actorLabel = typeof record.actorLabel === "string"
      ? record.actorLabel
      : typeof record.actor_label === "string"
        ? record.actor_label
        : undefined;
    const at = typeof record.at === "string" ? record.at : new Date().toISOString();
    out.push({ kind, actorId, ...(actorLabel ? { actorLabel } : {}), at });
  }
  return out;
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const corsHeaders = {
    ...getCorsHeaders(req),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };

  return wrapHandler(corsHeaders, async () => {
    if (req.method !== "POST") throw new ValidationError("Method not allowed");
    const ctx = await requireAuthedContext(req);
    const body = await readJson(req);
    const roomId = requireString(body.room_id, "room_id");
    const messageId = requireString(body.message_id, "message_id");
    const rawKind = requireString(body.kind, "kind");
    const kind = normalizeReactionKind(rawKind);
    if (!kind) {
      throw new ValidationError("Unsupported emoji reaction.");
    }

    const actorMember = await loadActiveMember(ctx.admin, roomId, ctx.userId);
    const snapshot = (actorMember?.display_snapshot ?? {}) as Record<string, unknown>;
    const actorLabel = (typeof snapshot.display_name === "string" && snapshot.display_name.trim())
      || (typeof snapshot.handle === "string" && snapshot.handle.trim())
      || "Member";

    const { data: message, error: messageError } = await ctx.admin
      .from("group_messages")
      .select("*")
      .eq("room_id", roomId)
      .eq("id", messageId)
      .maybeSingle();
    if (messageError) throw messageError;
    if (!message) throw new ValidationError("Message was not found.");
    if (
      !actorMember
      || (!actorMember.can_see_history_before_join
        && new Date(message.created_at).getTime() < new Date(actorMember.joined_at).getTime())
    ) {
      throw new ValidationError("Message was not found.");
    }
    if (message.state === "deleted") {
      throw new ValidationError("Cannot react to a deleted message.");
    }

    const currentMetadata = (message.metadata && typeof message.metadata === "object"
      ? message.metadata
      : {}) as Record<string, unknown>;
    const currentTapbacks = normalizeTapbacks(currentMetadata.tapbacks);
    const existingIndex = currentTapbacks.findIndex(
      (entry) => entry.actorId === ctx.userId && entry.kind === kind,
    );

    let nextTapbacks: StoredTapback[];
    if (existingIndex >= 0) {
      nextTapbacks = currentTapbacks.filter((_, idx) => idx !== existingIndex);
    } else {
      const actorCount = currentTapbacks.filter((entry) => entry.actorId === ctx.userId).length;
      if (actorCount >= MAX_REACTIONS_PER_ACTOR) {
        throw new ValidationError("Maximum reactions reached for this message.");
      }
      nextTapbacks = [
        ...currentTapbacks,
        {
          kind,
          actorId: ctx.userId,
          actorLabel,
          at: new Date().toISOString(),
        },
      ];
    }

    const { data: updated, error: updateError } = await ctx.admin
      .from("group_messages")
      .update({
        metadata: {
          ...currentMetadata,
          tapbacks: nextTapbacks,
        },
      })
      .eq("id", messageId)
      .select("*")
      .single();
    if (updateError) throw updateError;

    return jsonResponse({ message: updated }, corsHeaders);
  })(req);
});
