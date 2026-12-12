import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { ValidationError, wrapHandler } from "../_shared/errors.ts";
import {
  jsonResponse,
  loadActiveMember,
  readJson,
  requireAuthedContext,
  requireString,
} from "../_shared/group-rooms.ts";

const ALLOWED_TAPBACK_KINDS = new Set([
  "heart",
  "thumbs_up",
  "thumbs_down",
  "haha",
  "exclaim",
  "question",
]);

interface StoredTapback {
  kind: string;
  actorId: string;
  actorLabel?: string;
  at: string;
}

function normalizeTapbacks(raw: unknown): StoredTapback[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredTapback[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const kind = typeof record.kind === "string" ? record.kind : "";
    const actorId = typeof record.actorId === "string"
      ? record.actorId
      : typeof record.actor_id === "string"
        ? record.actor_id
        : "";
    if (!ALLOWED_TAPBACK_KINDS.has(kind) || !actorId) continue;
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
    const kind = requireString(body.kind, "kind");
    if (!ALLOWED_TAPBACK_KINDS.has(kind)) {
      throw new ValidationError("Unsupported tapback reaction.");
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
    if (message.state === "deleted") {
      throw new ValidationError("Cannot react to a deleted message.");
    }

    const currentMetadata = (message.metadata && typeof message.metadata === "object"
      ? message.metadata
      : {}) as Record<string, unknown>;
    const currentTapbacks = normalizeTapbacks(currentMetadata.tapbacks);
    const existing = currentTapbacks.find((entry) => entry.actorId === ctx.userId);
    const withoutActor = currentTapbacks.filter((entry) => entry.actorId !== ctx.userId);
    const nextTapbacks = existing && existing.kind === kind
      ? withoutActor
      : [
          ...withoutActor,
          {
            kind,
            actorId: ctx.userId,
            actorLabel,
            at: new Date().toISOString(),
          },
        ];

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
