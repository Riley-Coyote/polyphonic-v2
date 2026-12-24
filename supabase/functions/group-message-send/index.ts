import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { ValidationError, wrapHandler } from "../_shared/errors.ts";
import {
  extractMentionKeys,
  insertSystemMessage,
  jsonResponse,
  loadActiveMember,
  makeAgentHandle,
  normalizeMentionKey,
  notifyRoomMembers,
  readJson,
  requireAuthedContext,
  requireString,
  type GroupAgentRow,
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
import {
  descriptorFromRow,
  MAX_ATTACHMENTS_PER_TURN,
  resolveAttachmentRows,
} from "../_shared/attachments.ts";

const MAX_MENTION_JOBS_PER_MESSAGE = 6;
type GroupReplyMode = "auto" | "natural" | "roundtable" | "mentions";

function normalizeReplyMode(value: unknown): GroupReplyMode | null {
  return value === "auto" || value === "natural" || value === "roundtable" || value === "mentions"
    ? value
    : null;
}

function sanitizeAttachments(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === "object")
    .slice(0, 8)
    .map((item) => {
      const row = item as Record<string, unknown>;
      return {
        bucket: row.bucket === "group-attachments" ? "group-attachments" : null,
        path: typeof row.path === "string" ? row.path : "",
        name: typeof row.name === "string" ? row.name.slice(0, 160) : "attachment",
        size: typeof row.size === "number" ? row.size : null,
        content_type: typeof row.content_type === "string" ? row.content_type : null,
      };
    })
    .filter((item) => item.bucket && item.path);
}

function canRequesterSummon(agent: GroupAgentRow, requesterUserId: string): { allowed: boolean; error?: string } {
  if (agent.mention_policy === "blocked") return { allowed: false, error: "This participant is not accepting group summons." };
  if (agent.mention_policy === "owner" && agent.owner_user_id !== requesterUserId) {
    return { allowed: false, error: "Only the owner can summon this participant." };
  }
  return { allowed: true };
}

function escapeRegExp(source: string): string {
  return source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasExactDisplayMention(content: string, displayName: string): boolean {
  const clean = displayName.trim();
  if (!clean) return false;
  const re = new RegExp(`(^|[\\s(\\[{])@${escapeRegExp(clean)}(?=$|[\\s,?!;:)\\]]|\\.(?!\\d))`, "i");
  return re.test(content);
}

function shortAliasesForParticipant(agent: GroupAgentRow): string[] {
  const aliases = new Set<string>();
  aliases.add(makeAgentHandle(agent));
  aliases.add(normalizeMentionKey(agent.display_name));
  aliases.add(normalizeMentionKey(agent.display_name).replace(/\./g, ""));
  if (isModelParticipantId(agent.agent_id)) {
    const modelId = extractModelIdFromParticipant(agent.agent_id) || "";
    const [lab, slug] = modelId.split("/");
    if (slug) {
      aliases.add(normalizeMentionKey(slug));
      aliases.add(normalizeMentionKey(slug).replace(/\./g, ""));
    }
    const lowerName = agent.display_name.toLowerCase();
    if (lowerName.startsWith("gpt")) aliases.add("gpt");
    else if (lowerName.startsWith("claude")) {
      aliases.add("claude");
      if (lowerName.includes("opus")) aliases.add("opus");
      if (lowerName.includes("sonnet")) aliases.add("sonnet");
      if (lowerName.includes("fable")) aliases.add("fable");
      if (lowerName.includes("haiku")) aliases.add("haiku");
    } else if (lowerName.startsWith("gemini")) aliases.add("gemini");
    else if (lowerName.startsWith("grok")) aliases.add("grok");
    else if (lowerName.startsWith("kimi")) aliases.add("kimi");
    else if (lowerName.startsWith("deepseek")) aliases.add("deepseek");
    else if (lowerName.startsWith("qwen")) aliases.add("qwen");
    else if (lowerName.startsWith("glm")) aliases.add("glm");
    else if (lowerName.startsWith("mistral")) aliases.add("mistral");
    else if (lowerName.startsWith("minimax")) aliases.add("minimax");
    else if (lab === "meta" || lab === "meta-llama") aliases.add("llama");
  } else {
    aliases.add(agent.agent_id.toLowerCase());
  }
  return [...aliases].filter(Boolean);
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
    const content = typeof body.content === "string" ? body.content.trim() : "";
    const legacyAttachments = sanitizeAttachments(body.attachments);
    const attachmentIds = Array.isArray(body.attachment_ids)
      ? [...new Set(body.attachment_ids.filter((value): value is string => typeof value === "string" && value.length > 0))]
      : [];
    const requestedSummonTargets = Array.isArray(body.summon_targets)
      ? body.summon_targets
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .map((v) => v.trim())
          .slice(0, MAX_MENTION_JOBS_PER_MESSAGE)
      : [];
    if (attachmentIds.length > MAX_ATTACHMENTS_PER_TURN) throw new ValidationError(`A message can include at most ${MAX_ATTACHMENTS_PER_TURN} attachments.`);
    if (!content && attachmentIds.length === 0 && legacyAttachments.length === 0) throw new ValidationError("Message content or attachment is required.");
    const clientMessageId = typeof body.client_message_id === "string" && body.client_message_id.trim()
      ? body.client_message_id.trim().slice(0, 120)
      : crypto.randomUUID();
    const rawReplyToId = typeof body.reply_to_id === "string" && body.reply_to_id.trim()
      ? body.reply_to_id.trim()
      : null;

    const [, attachmentRows, replyLookupRes, existingRes] = await Promise.all([
      loadActiveMember(ctx.admin, roomId, ctx.userId),
      resolveAttachmentRows(ctx.admin, ctx.userId, attachmentIds),
      rawReplyToId
        ? ctx.admin
            .from("group_messages")
            .select("id")
            .eq("room_id", roomId)
            .eq("id", rawReplyToId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      ctx.admin
        .from("group_messages")
        .select("*")
        .eq("room_id", roomId)
        .eq("sender_user_id", ctx.userId)
        .eq("metadata->>client_message_id", clientMessageId)
        .maybeSingle(),
    ]);

    for (const row of attachmentRows) {
      if (row.status !== "ready") throw new ValidationError(`${row.original_name} is not ready.`);
      if (row.room_id && row.room_id !== roomId) throw new ValidationError("An attachment belongs to another room.");
      if (row.user_id !== ctx.userId) throw new ValidationError("Only the uploader can send an attachment.");
    }
    const attachments = attachmentRows.length
      ? attachmentRows.map((row) => descriptorFromRow(row))
      : legacyAttachments;

    const verifiedReplyToId = replyLookupRes.data?.id ? String(replyLookupRes.data.id) : null;
    const rawPreview = body.reply_preview && typeof body.reply_preview === "object"
      ? (body.reply_preview as Record<string, unknown>)
      : null;
    const replyPreview = verifiedReplyToId && rawPreview
      ? {
          id: verifiedReplyToId,
          author: typeof rawPreview.author === "string" ? rawPreview.author.trim().slice(0, 80) : "Message",
          excerpt: typeof rawPreview.excerpt === "string" ? rawPreview.excerpt.trim().slice(0, 180) : "Message",
        }
      : null;

    const existing = existingRes.data;
    if (existing) return jsonResponse({ message: existing, duplicate: true, mentions: [], jobs: [] }, corsHeaders);

    const { data: message, error: messageError } = await ctx.admin
      .from("group_messages")
      .insert({
        room_id: roomId,
        sender_user_id: ctx.userId,
        role: "user",
        content,
        attachments,
        attachment_ids: attachmentIds,
        reply_to_id: verifiedReplyToId,
        metadata: {
          client_message_id: clientMessageId,
          sender_kind: "human",
          ...(replyPreview ? { reply_preview: replyPreview } : {}),
        },
      })
      .select("*")
      .single();
    if (messageError) throw messageError;

    // Keep room activity fresh while fetching room reply mode, active members, and agents in parallel.
    const [, { data: roomRow }, { data: activeMembersRaw }, { data: agentsRaw, error: agentsError }] = await Promise.all([
      ctx.admin
        .from("group_rooms")
        .update({ updated_at: message.created_at || new Date().toISOString() })
        .eq("id", roomId)
        .then(() => {}, () => {}),
      ctx.admin.from("group_rooms").select("id, reply_mode").eq("id", roomId).maybeSingle(),
      ctx.admin.from("group_room_members").select("user_id").eq("room_id", roomId).eq("state", "active"),
      ctx.admin
        .from("group_room_agents")
        .select("*")
        .eq("room_id", roomId)
        .eq("state", "active")
        .order("added_at", { ascending: true }),
    ]);
    if (agentsError) throw agentsError;
    const activeAgents: GroupAgentRow[] = [...((agentsRaw ?? []) as GroupAgentRow[])];
    const activeHumanCount = Math.max(1, (activeMembersRaw ?? []).length);
    const storedReplyMode: GroupReplyMode =
      normalizeReplyMode((roomRow as { reply_mode?: unknown } | null)?.reply_mode)
      ?? normalizeReplyMode(body.reply_mode)
      ?? "auto";
    const effectiveReplyMode: Exclude<GroupReplyMode, "auto"> = storedReplyMode === "auto"
      ? (activeHumanCount <= 1 ? "natural" : "mentions")
      : storedReplyMode;

    const autoJoinedAgents: GroupAgentRow[] = [];
    const ensureSeatedParticipant = async (targetRaw: string): Promise<GroupAgentRow | null> => {
      const cleaned = targetRaw.trim();
      if (!cleaned) return null;
      const existingDirect = activeAgents.find(
        (a) => a.agent_id.toLowerCase() === cleaned.toLowerCase() || makeAgentHandle(a) === normalizeMentionKey(cleaned),
      );
      if (existingDirect) return existingDirect;

      let canonicalAgentId: string | null = null;
      let displayName = "";
      let avatarColor: string | null = null;
      let isModel = false;

      if (isModelParticipantId(cleaned)) {
        const extracted = extractModelIdFromParticipant(cleaned);
        if (extracted) {
          canonicalAgentId = makeModelParticipantId(extracted);
          displayName = getFriendlyModelLabel(extracted);
          avatarColor = labAvatarColorForModel(extracted);
          isModel = true;
        }
      } else if (isBuiltInCompanion(cleaned)) {
        const key = cleaned.toLowerCase() as "luca" | "anima" | "vektor";
        canonicalAgentId = key;
        displayName = key.charAt(0).toUpperCase() + key.slice(1);
        avatarColor = key === "luca" ? "blue" : key === "anima" ? "violet" : "ochre";
      } else {
        const resolvedModel = resolveModelReference(cleaned);
        if (resolvedModel) {
          canonicalAgentId = makeModelParticipantId(resolvedModel.modelId);
          displayName = resolvedModel.label;
          avatarColor = labAvatarColorForModel(resolvedModel.modelId);
          isModel = true;
        }
      }

      if (!canonicalAgentId) return null;
      const alreadySeated = activeAgents.find((a) => a.agent_id === canonicalAgentId);
      if (alreadySeated) return alreadySeated;

      const { data: seated, error: seatError } = await ctx.admin
        .from("group_room_agents")
        .upsert({
          room_id: roomId,
          owner_user_id: ctx.userId,
          agent_id: canonicalAgentId,
          display_name: displayName,
          avatar_color: avatarColor,
          mention_policy: "members",
          state: "active",
          removed_at: null,
          added_by_user_id: ctx.userId,
          added_at: new Date(Date.now() - 1000).toISOString(),
        }, { onConflict: "room_id,owner_user_id,agent_id" })
        .select("*")
        .single();
      if (seatError || !seated) return null;
      const row = seated as GroupAgentRow;
      activeAgents.push(row);
      autoJoinedAgents.push(row);
      await insertSystemMessage(
        ctx.admin,
        roomId,
        isModel ? `${row.display_name} joined the room.` : `${row.display_name} joined as a companion.`,
        {
          event: "agent_added",
          auto_joined_from_mention: true,
          participant_kind: isModel ? "model" : "agent",
          actor_user_id: ctx.userId,
          agent_owner_user_id: ctx.userId,
          agent_id: canonicalAgentId,
        },
      ).catch(() => {});
      return row;
    };

    // Auto-seat any explicitly summoned unseated models/companions from the composer `@` menu.
    const matchedAgents: GroupAgentRow[] = [];
    const matchedSet = new Set<string>();
    const pushMatched = (agent: GroupAgentRow) => {
      const k = `${agent.owner_user_id}:${agent.agent_id}`;
      if (matchedSet.has(k) || matchedAgents.length >= MAX_MENTION_JOBS_PER_MESSAGE) return;
      matchedSet.add(k);
      matchedAgents.push(agent);
    };

    for (const target of requestedSummonTargets) {
      const seated = await ensureSeatedParticipant(target);
      if (seated) pushMatched(seated);
    }

    // Build lookup index for active participants (only map short aliases when unambiguous).
    const aliasCounts = new Map<string, number>();
    const aliasesByAgent = new Map<GroupAgentRow, string[]>();
    for (const agent of activeAgents) {
      const aliases = shortAliasesForParticipant(agent);
      aliasesByAgent.set(agent, aliases);
      for (const alias of aliases) {
        aliasCounts.set(alias, (aliasCounts.get(alias) ?? 0) + 1);
      }
    }

    const agentByKey = new Map<string, GroupAgentRow>();
    for (const agent of activeAgents) {
      const exactKeys = [makeAgentHandle(agent), agent.agent_id.toLowerCase(), normalizeMentionKey(agent.display_name)];
      for (const k of exactKeys) {
        if (k) agentByKey.set(k, agent);
      }
      for (const alias of aliasesByAgent.get(agent) ?? []) {
        if ((aliasCounts.get(alias) ?? 0) === 1 && !agentByKey.has(alias)) {
          agentByKey.set(alias, agent);
        }
      }
    }

    // Match multi-word display names (e.g. `@GPT-6.3 Astra`, `@Claude Opus 5.5`) first.
    const multiWordSeated = activeAgents
      .filter((a) => a.display_name.includes(" "))
      .sort((a, b) => b.display_name.length - a.display_name.length);
    for (const agent of multiWordSeated) {
      if (hasExactDisplayMention(content, agent.display_name)) {
        pushMatched(agent);
      }
    }

    const mentionKeys = extractMentionKeys(content);
    const mentionsEveryone = mentionKeys.some((k) => k === "everyone" || k === "all" || k === "room");

    if (mentionsEveryone) {
      for (const agent of activeAgents) {
        if (canRequesterSummon(agent, ctx.userId).allowed) {
          pushMatched(agent);
        }
      }
    } else {
      for (const key of mentionKeys) {
        const direct = agentByKey.get(key) ?? agentByKey.get(key.replace(/\./g, ""));
        if (direct) {
          pushMatched(direct);
          continue;
        }
        // Quick-summon: if the person typed `@gemini` / `@grok` / `@gpt` / `@anima`
        // for a frontier model or built-in companion not yet in the room, seat them automatically!
        if (isBuiltInCompanion(key) || resolveModelReference(key)) {
          const seated = await ensureSeatedParticipant(key);
          if (seated) pushMatched(seated);
        }
      }
    }

    const hadExplicitAgentTarget = matchedAgents.length > 0;
    let triggeredByRoomMode = false;

    // When no mind was explicitly @mentioned, honor the room's reply mode:
    // - "natural"    -> all summonable seated minds respond naturally in sequence
    // - "roundtable" -> first summonable seated mind opens; client follows with bounded roundtable turns
    // - "mentions"   -> stay quiet until explicitly tagged
    if (!hadExplicitAgentTarget && activeAgents.length > 0) {
      if (effectiveReplyMode === "natural") {
        for (const agent of activeAgents) {
          if (canRequesterSummon(agent, ctx.userId).allowed) {
            pushMatched(agent);
          }
        }
        triggeredByRoomMode = matchedAgents.length > 0;
      } else if (effectiveReplyMode === "roundtable") {
        const opener = activeAgents.find((agent) => canRequesterSummon(agent, ctx.userId).allowed);
        if (opener) {
          pushMatched(opener);
          triggeredByRoomMode = true;
        }
      }
    }

    const mentionRows = triggeredByRoomMode
      ? []
      : matchedAgents.map((agent) => ({
          room_id: roomId,
          message_id: message.id,
          target_kind: "agent",
          target_agent_owner_user_id: agent.owner_user_id,
          target_agent_id: agent.agent_id,
        }));

    // Insert mentions and supersede stale queued jobs from earlier turns concurrently.
    const supersededAt = new Date().toISOString();
    const [mentionRes] = await Promise.all([
      mentionRows.length
        ? ctx.admin.from("group_message_mentions").insert(mentionRows)
        : Promise.resolve({ error: null }),
      ctx.admin
        .from("group_agent_jobs")
        .update({
          status: "canceled",
          completed_at: supersededAt,
          error: null,
        })
        .eq("room_id", roomId)
        .eq("status", "queued")
        .then(() => {}, () => {}),
    ]);
    if (mentionRes.error) throw mentionRes.error;

    // Bulk upsert all matched agent jobs in one round-trip (eliminating N+1 upsert loop).
    let jobs: unknown[] = [];
    if (matchedAgents.length > 0) {
      const jobRows = matchedAgents.map((agent, idx) => {
        const policy = canRequesterSummon(agent, ctx.userId);
        const idempotencyKey = `room:${roomId}:message:${message.id}:agent:${agent.owner_user_id}:${agent.agent_id}`;
        return {
          room_id: roomId,
          trigger_message_id: message.id,
          requester_user_id: ctx.userId,
          agent_owner_user_id: agent.owner_user_id,
          agent_id: agent.agent_id,
          request_kind: triggeredByRoomMode ? "manual" : "mention",
          status: policy.allowed ? "queued" : "failed",
          idempotency_key: idempotencyKey,
          error: policy.error ?? null,
          metadata: {
            mention_policy: agent.mention_policy,
            trigger_content_preview: content.slice(0, 240),
            mention_order: idx,
            ...(triggeredByRoomMode ? { auto_reply_mode: effectiveReplyMode } : {}),
          },
        };
      });
      const { data: upsertedJobs, error: jobError } = await ctx.admin
        .from("group_agent_jobs")
        .upsert(jobRows, { onConflict: "idempotency_key" })
        .select("*");
      if (jobError) throw jobError;
      jobs = ((upsertedJobs ?? []) as Array<{ metadata?: { mention_order?: number } }>).sort(
        (a, b) => Number(a.metadata?.mention_order ?? 0) - Number(b.metadata?.mention_order ?? 0),
      );
    }

    // Dispatch room notifications in background so message send stays snappy.
    const notifyTask = notifyRoomMembers(ctx.admin, roomId, ctx.userId, {
      type: mentionRows.length ? "group_mention" : "group_message",
      title: mentionRows.length ? "Mention in a group room" : "New group room message",
      summary: content.slice(0, 180) || "Attachment shared.",
      content: { message_id: message.id, mentioned_agents: mentionRows.map((row) => row.target_agent_id) },
      includeActor: false,
      critical: mentionRows.length > 0,
    }).catch((err) => console.warn("[group-message-send] notifyRoomMembers failed:", err));
    const edgeRuntime = (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (typeof edgeRuntime?.waitUntil === "function") {
      edgeRuntime.waitUntil(notifyTask);
    }

    return jsonResponse(
      {
        message,
        mentions: mentionRows,
        jobs,
        auto_joined_agents: autoJoinedAgents,
        effective_reply_mode: effectiveReplyMode,
      },
      corsHeaders,
    );
  })(req);
});
