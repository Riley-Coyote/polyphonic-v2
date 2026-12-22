import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { ValidationError, wrapHandler } from "../_shared/errors.ts";
import {
  insertSystemMessage,
  jsonResponse,
  loadProfileSnapshot,
  optionalString,
  readJson,
  requireAuthedContext,
} from "../_shared/group-rooms.ts";
import {
  extractModelIdFromParticipant,
  getFriendlyModelLabel,
  isBuiltInCompanion,
  isModelParticipantId,
  labAvatarColorForModel,
} from "../_shared/consult-targets.ts";
import { ensureModelMindConfig } from "../_shared/model-minds.ts";

const BUILT_IN_COMPANION_META: Record<"luca" | "anima" | "vektor", { name: string; color: string }> = {
  luca: { name: "Luca", color: "blue" },
  anima: { name: "Anima", color: "violet" },
  vektor: { name: "Vektor", color: "ochre" },
};

function normalizeReplyMode(value: unknown): "auto" | "natural" | "roundtable" | "mentions" {
  return value === "natural" || value === "roundtable" || value === "mentions" ? value : "auto";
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
    const title = optionalString(body.title) || "New group room";
    const description = optionalString(body.description);
    const replyMode = normalizeReplyMode(body.reply_mode);
    const agentIds = Array.isArray(body.agent_ids)
      ? [...new Set(body.agent_ids.filter((id): id is string => typeof id === "string" && id.trim()).map((id) => id.trim()))]
      : [];

    const snapshot = await loadProfileSnapshot(ctx.admin, ctx.userId);
    const { data: room, error: roomError } = await ctx.admin
      .from("group_rooms")
      .insert({
        owner_user_id: ctx.userId,
        title: title.slice(0, 120),
        description,
        visibility: "invite_only",
        history_policy: "join_forward",
        reply_mode: replyMode,
      })
      .select("*")
      .single();
    if (roomError) throw roomError;

    const { data: member, error: memberError } = await ctx.admin
      .from("group_room_members")
      .insert({
        room_id: room.id,
        user_id: ctx.userId,
        role: "owner",
        state: "active",
        joined_at: new Date().toISOString(),
        can_see_history_before_join: true,
        display_snapshot: snapshot,
      })
      .select("*")
      .single();
    if (memberError) throw memberError;

    let agents: unknown[] = [];
    if (agentIds.length) {
      const modelParticipantIds = agentIds.filter((id) => isModelParticipantId(id));
      const companionIds = agentIds.filter((id) => !isModelParticipantId(id));
      const rows: Array<Record<string, unknown>> = [];

      if (companionIds.length) {
        const { data: configs, error: configsError } = await ctx.admin
          .from("agent_configs")
          .select("id, name, avatar_color")
          .eq("user_id", ctx.userId)
          .eq("pending", false)
          .in("id", companionIds);
        if (configsError) throw configsError;
        const matchedIds = new Set<string>();
        for (const agent of (configs ?? []) as Array<{ id: string; name?: string | null; avatar_color?: string | null }>) {
          matchedIds.add(agent.id.toLowerCase());
          rows.push({
            room_id: room.id,
            owner_user_id: ctx.userId,
            agent_id: agent.id,
            display_name: agent.name || agent.id,
            avatar_color: agent.avatar_color ?? null,
            mention_policy: "members",
            state: "active",
            added_by_user_id: ctx.userId,
          });
        }
        for (const rawId of companionIds) {
          const lower = rawId.toLowerCase();
          if (matchedIds.has(lower) || !isBuiltInCompanion(lower)) continue;
          const key = lower as "luca" | "anima" | "vektor";
          rows.push({
            room_id: room.id,
            owner_user_id: ctx.userId,
            agent_id: key,
            display_name: BUILT_IN_COMPANION_META[key].name,
            avatar_color: BUILT_IN_COMPANION_META[key].color,
            mention_policy: "members",
            state: "active",
            added_by_user_id: ctx.userId,
          });
        }
      }

      for (const participantId of modelParticipantIds) {
        const modelId = extractModelIdFromParticipant(participantId);
        if (!modelId) continue;
        const mind = await ensureModelMindConfig(ctx.admin, ctx.userId, modelId);
        rows.push({
          room_id: room.id,
          owner_user_id: ctx.userId,
          agent_id: participantId,
          display_name: mind.name || getFriendlyModelLabel(modelId),
          avatar_color: mind.avatar_color || labAvatarColorForModel(modelId),
          mention_policy: "members",
          state: "active",
          added_by_user_id: ctx.userId,
        });
      }

      if (rows.length) {
        const { data: inserted, error: insertAgentsError } = await ctx.admin
          .from("group_room_agents")
          .insert(rows)
          .select("*");
        if (insertAgentsError) throw insertAgentsError;
        agents = inserted ?? [];
      }
    }

    await insertSystemMessage(ctx.admin, room.id, "Room created.", {
      event: "room_created",
      actor_user_id: ctx.userId,
    });

    return jsonResponse({ room, member, agents }, corsHeaders);
  })(req);
});
