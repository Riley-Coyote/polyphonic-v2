import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { ValidationError, wrapHandler } from "../_shared/errors.ts";
import {
  insertSystemMessage,
  jsonResponse,
  loadActiveMember,
  notifyRoomMembers,
  optionalString,
  readJson,
  requireAuthedContext,
  requireRoomManager,
  requireString,
} from "../_shared/group-rooms.ts";
import {
  extractModelIdFromParticipant,
  getFriendlyModelLabel,
  isBuiltInCompanion,
  isModelParticipantId,
  labAvatarColorForModel,
  makeModelParticipantId,
  resolveModelReference,
} from "../_shared/consult-targets.ts";
import { ensureModelMindConfig } from "../_shared/model-minds.ts";

type MentionPolicy = "owner" | "members" | "blocked";

function normalizeMentionPolicy(value: unknown, fallback: MentionPolicy = "owner"): MentionPolicy {
  return value === "members" || value === "blocked" || value === "owner" ? value : fallback;
}

const BUILT_IN_META: Record<"luca" | "anima" | "vektor", { name: string; color: string }> = {
  luca: { name: "Luca", color: "blue" },
  anima: { name: "Anima", color: "violet" },
  vektor: { name: "Vektor", color: "ochre" },
};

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
    const rawAgentId = requireString(body.agent_id, "agent_id");
    const action = optionalString(body.action) || "upsert";
    await loadActiveMember(ctx.admin, roomId, ctx.userId);

    if (action === "remove") {
      let query = ctx.admin
        .from("group_room_agents")
        .select("*")
        .eq("room_id", roomId)
        .eq("agent_id", rawAgentId);
      const requestedOwner = optionalString(body.owner_user_id);
      query = query.eq("owner_user_id", requestedOwner || ctx.userId);
      const { data: existing, error: existingError } = await query.maybeSingle();
      if (existingError) throw existingError;
      if (!existing) throw new ValidationError("Participant is not in this room.");
      if (existing.owner_user_id !== ctx.userId) {
        await requireRoomManager(ctx.admin, roomId, ctx.userId);
      }
      const { data: agent, error } = await ctx.admin
        .from("group_room_agents")
        .update({ state: "removed", removed_at: new Date().toISOString() })
        .eq("id", existing.id)
        .select("*")
        .single();
      if (error) throw error;
      await insertSystemMessage(ctx.admin, roomId, `${existing.display_name || rawAgentId} left the room.`, {
        event: "agent_removed",
        actor_user_id: ctx.userId,
        agent_owner_user_id: existing.owner_user_id,
        agent_id: rawAgentId,
      });
      return jsonResponse({ agent }, corsHeaders);
    }

    const ownerUserId = typeof body.owner_user_id === "string" && body.owner_user_id ? body.owner_user_id : ctx.userId;
    if (ownerUserId !== ctx.userId) {
      throw new ValidationError("Models and agents can only be added under your own account.");
    }

    let canonicalAgentId = rawAgentId;
    let displayName = optionalString(body.display_name) || "";
    let avatarColor: string | null = null;
    let participantKind: "model" | "agent" = "agent";

    if (isModelParticipantId(rawAgentId)) {
      const extracted = extractModelIdFromParticipant(rawAgentId);
      const resolved = extracted ? { modelId: extracted, label: getFriendlyModelLabel(extracted) } : resolveModelReference(rawAgentId);
      if (!resolved) {
        throw new ValidationError("That model identifier is not valid.");
      }
      const mind = await ensureModelMindConfig(ctx.admin, ownerUserId, resolved.modelId);
      canonicalAgentId = makeModelParticipantId(resolved.modelId);
      displayName = displayName || mind.name || resolved.label;
      avatarColor = mind.avatar_color || labAvatarColorForModel(resolved.modelId);
      participantKind = "model";
    } else {
      const { data: config, error: configError } = await ctx.admin
        .from("agent_configs")
        .select("id, name, avatar_color, pending")
        .eq("user_id", ownerUserId)
        .eq("id", rawAgentId)
        .maybeSingle();
      if (configError) throw configError;

      if (config && !config.pending) {
        canonicalAgentId = config.id;
        displayName = displayName || config.name || config.id;
        avatarColor = config.avatar_color ?? null;
      } else if (isBuiltInCompanion(rawAgentId)) {
        const key = rawAgentId.toLowerCase() as "luca" | "anima" | "vektor";
        canonicalAgentId = key;
        displayName = displayName || BUILT_IN_META[key].name;
        avatarColor = BUILT_IN_META[key].color;
      } else {
        throw new ValidationError("That agent is not available.");
      }
    }

    const mentionPolicy = normalizeMentionPolicy(
      body.mention_policy,
      participantKind === "model" ? "members" : "owner",
    );
    const { data: agent, error } = await ctx.admin
      .from("group_room_agents")
      .upsert({
        room_id: roomId,
        owner_user_id: ownerUserId,
        agent_id: canonicalAgentId,
        display_name: displayName,
        avatar_color: avatarColor,
        mention_policy: mentionPolicy,
        state: "active",
        removed_at: null,
        added_by_user_id: ctx.userId,
      }, { onConflict: "room_id,owner_user_id,agent_id" })
      .select("*")
      .single();
    if (error) throw error;

    await insertSystemMessage(
      ctx.admin,
      roomId,
      participantKind === "model"
        ? `${agent.display_name} joined the room.`
        : `${agent.display_name} joined as a companion.`,
      {
        event: "agent_added",
        participant_kind: participantKind,
        actor_user_id: ctx.userId,
        agent_owner_user_id: ownerUserId,
        agent_id: canonicalAgentId,
        mention_policy: mentionPolicy,
      },
    );
    await notifyRoomMembers(ctx.admin, roomId, ctx.userId, {
      type: "group_agent_added",
      title: participantKind === "model" ? "Model added to room" : "Companion added to room",
      summary: `${agent.display_name} can now participate in the room.`,
      content: { agent_id: canonicalAgentId, agent_owner_user_id: ownerUserId, mention_policy: mentionPolicy },
      includeActor: false,
    });

    return jsonResponse({ agent }, corsHeaders);
  })(req);
});
