import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { chargeOwnerCredits, resolveOwnerInferenceBackend } from "../_shared/credit-runtime.ts";
import { checkAndIncrement } from "../_shared/dailyQuota.ts";
import { ForbiddenError, ValidationError, wrapHandler } from "../_shared/errors.ts";
import { withModelRetry } from "../_shared/modelRetry.ts";
import { normalizeModelId } from "../_shared/models.ts";
import {
  OPENROUTER_CHAT_COMPLETIONS_URL,
  jsonResponse,
  loadActiveMember,
  notifyRoomMembers,
  optionalString,
  readJson,
  requireAuthedContext,
  requireString,
  type ActiveMember,
  type GroupAgentRow,
} from "../_shared/group-rooms.ts";
import {
  extractModelIdFromParticipant,
  getFriendlyModelLabel,
  isBuiltInCompanion,
  isModelParticipantId,
} from "../_shared/consult-targets.ts";
import { LUCA_SOUL } from "../_shared/agents/luca-soul.ts";
import { ANIMA_SOUL } from "../_shared/agents/anima-soul.ts";
import { VEKTOR_SOUL } from "../_shared/agents/vektor-soul.ts";
import { buildModelAttachmentContent, persistPdfAnnotations } from "../_shared/attachments.ts";
import { ensureModelMindConfig } from "../_shared/model-minds.ts";
import { loadHypomnema } from "../_shared/hypomnema/read.ts";
import { encodeMnemosExchange } from "../_shared/continuity/write.ts";
import { buildLivingInkPrompt } from "../_shared/living-ink.ts";
import { loadCirclePromptBlock } from "../_shared/circles/engine.ts";
import type { CircleDbClient } from "../_shared/circles/types.ts";

const MAX_ROUNDTABLE_TURN = 4;

interface GroupMessageRow {
  id: string;
  room_id: string;
  sender_user_id?: string | null;
  sender_agent_owner_user_id?: string | null;
  sender_agent_id?: string | null;
  role: "user" | "assistant" | "system";
  content: string;
  attachments?: unknown[];
  attachment_ids?: string[];
  metadata?: Record<string, unknown>;
  state: "visible" | "deleted";
  created_at: string;
}

function canRequesterSummon(agent: GroupAgentRow, requesterUserId: string): { allowed: boolean; error?: string } {
  if (agent.mention_policy === "blocked") return { allowed: false, error: "This participant is not accepting group summons." };
  if (agent.mention_policy === "owner" && agent.owner_user_id !== requesterUserId) {
    return { allowed: false, error: "Only the owner can summon this participant." };
  }
  return { allowed: true };
}

function readAssistantText(payload: unknown): string {
  const choice = (payload as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) return String((part as { text?: unknown }).text ?? "");
        return "";
      })
      .join("")
      .trim();
  }
  return "";
}

function visibleMessagesQuery(admin: any, roomId: string, member: ActiveMember) {
  let query = admin
    .from("group_messages")
    .select("*")
    .eq("room_id", roomId)
    .eq("state", "visible")
    .order("created_at", { ascending: false })
    .limit(42);
  if (!member.can_see_history_before_join) {
    query = query.gte("created_at", member.joined_at);
  }
  return query;
}

function speakerLabel(
  message: GroupMessageRow,
  membersByUser: Map<string, ActiveMember>,
  agentsByOwnerAndId: Map<string, GroupAgentRow>,
): string {
  if (message.role === "system") return "Room";
  if (message.role === "assistant") {
    const key = `${message.sender_agent_owner_user_id}:${message.sender_agent_id}`;
    const agent = agentsByOwnerAndId.get(key);
    if (isModelParticipantId(message.sender_agent_id)) {
      const modelId = extractModelIdFromParticipant(message.sender_agent_id || "");
      return agent?.display_name || (modelId ? getFriendlyModelLabel(modelId) : message.sender_agent_id || "Model");
    }
    const owner = message.sender_agent_owner_user_id
      ? membersByUser.get(message.sender_agent_owner_user_id)
      : null;
    const ownerName = typeof owner?.display_snapshot?.display_name === "string"
      ? owner.display_snapshot.display_name
      : "former owner";
    return `${agent?.display_name || message.sender_agent_id || "Agent"} · ${ownerName}`;
  }
  if (!message.sender_user_id) return "Former member";
  const member = membersByUser.get(message.sender_user_id);
  return typeof member?.display_snapshot?.display_name === "string" ? member.display_snapshot.display_name : "Member";
}

async function failJob(
  admin: any,
  jobId: string,
  message: string,
  metadata: Record<string, unknown> = {},
  existingMetadata?: Record<string, unknown> | null,
) {
  let baseMetadata: Record<string, unknown> = existingMetadata && typeof existingMetadata === "object"
    ? { ...existingMetadata }
    : {};
  if (!existingMetadata) {
    const { data: current } = await admin
      .from("group_agent_jobs")
      .select("metadata")
      .eq("id", jobId)
      .maybeSingle();
    if (current?.metadata && typeof current.metadata === "object") {
      baseMetadata = { ...(current.metadata as Record<string, unknown>) };
    }
  }
  delete baseMetadata.reserved_credits;
  const { data, error } = await admin
    .from("group_agent_jobs")
    .update({
      status: "failed",
      error: message,
      completed_at: new Date().toISOString(),
      metadata: {
        ...baseMetadata,
        ...metadata,
      },
    })
    .eq("id", jobId)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

function builtInSoulFor(agentId: string): { prompt: string; defaultModel: string } {
  const key = agentId.toLowerCase();
  if (key === "anima") return { prompt: ANIMA_SOUL, defaultModel: "anthropic/claude-opus-5.5" };
  if (key === "vektor") return { prompt: VEKTOR_SOUL, defaultModel: "openai/gpt-6.3-astra" };
  return { prompt: LUCA_SOUL, defaultModel: "anthropic/claude-opus-5.5" };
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
    const agentOwnerUserId = requireString(body.agent_owner_user_id, "agent_owner_user_id");
    const agentId = requireString(body.agent_id, "agent_id");
    const triggerMessageId = optionalString(body.trigger_message_id);
    const prompt = optionalString(body.prompt);
    const clientRequestId = optionalString(body.client_request_id) || crypto.randomUUID();
    const rawRoundtableTurn = typeof body.roundtable_turn === "number" ? Math.floor(body.roundtable_turn) : 0;
    const isRoundtableTurn = body.allow_assistant_trigger === true
      && rawRoundtableTurn >= 1
      && rawRoundtableTurn <= MAX_ROUNDTABLE_TURN;
    const idempotencyKey = triggerMessageId
      ? (isRoundtableTurn
        ? `room:${roomId}:rt:${rawRoundtableTurn}:message:${triggerMessageId}:agent:${agentOwnerUserId}:${agentId}`
        : `room:${roomId}:message:${triggerMessageId}:agent:${agentOwnerUserId}:${agentId}`)
      : `room:${roomId}:manual:${ctx.userId}:${agentOwnerUserId}:${agentId}:${clientRequestId}`;

    // Batch independent pre-flight reads (membership, seated agent, trigger message, existing job).
    const [member, agentRes, triggerRes, existingJobRes] = await Promise.all([
      loadActiveMember(ctx.admin, roomId, ctx.userId),
      ctx.admin
        .from("group_room_agents")
        .select("*")
        .eq("room_id", roomId)
        .eq("owner_user_id", agentOwnerUserId)
        .eq("agent_id", agentId)
        .eq("state", "active")
        .maybeSingle(),
      triggerMessageId
        ? ctx.admin
            .from("group_messages")
            .select("*")
            .eq("room_id", roomId)
            .eq("id", triggerMessageId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      ctx.admin
        .from("group_agent_jobs")
        .select("*")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle(),
    ]);

    const { data: agent, error: agentError } = agentRes;
    if (agentError) throw agentError;
    if (!agent) throw new ForbiddenError("That participant is not active in this room.");

    const policy = canRequesterSummon(agent as GroupAgentRow, ctx.userId);
    if (!policy.allowed) throw new ForbiddenError(policy.error || "That participant cannot be summoned here.");

    let triggerMessage: GroupMessageRow | null = null;
    if (triggerMessageId) {
      const { data, error } = triggerRes;
      if (error) throw error;
      if (!data || data.state !== "visible") throw new ValidationError("Trigger message was not found.");
      if (
        !member.can_see_history_before_join
        && new Date(data.created_at).getTime() < new Date(member.joined_at).getTime()
      ) {
        throw new ValidationError("Trigger message was not found.");
      }
      triggerMessage = data as GroupMessageRow;
      if (triggerMessage.role !== "user") {
        if (!isRoundtableTurn || triggerMessage.role !== "assistant") {
          throw new ValidationError("Agents only respond to human messages unless Roundtable mode is active.");
        }
        // Prevent a model/companion from replying directly to its own message.
        if (
          triggerMessage.sender_agent_id === agentId
          && triggerMessage.sender_agent_owner_user_id === agentOwnerUserId
        ) {
          throw new ValidationError("A participant cannot trigger a roundtable reply to itself.");
        }
      }
      if (!isRoundtableTurn && new Date(triggerMessage.created_at).getTime() + 5_000 < new Date(agent.added_at).getTime()) {
        throw new ValidationError("That mention is from before the participant joined this room.");
      }
    } else if (!prompt) {
      throw new ValidationError("trigger_message_id or prompt is required.");
    }

    const { data: existingJob, error: existingJobError } = existingJobRes;
    if (existingJobError) throw existingJobError;
    // Deduplicate in-flight and completed turns, while allowing failed or canceled
    // jobs to be retried cleanly (e.g. after transient upstream hiccups or adding credits).
    if (existingJob && ["running", "complete"].includes(existingJob.status)) {
      return jsonResponse({ job: existingJob, duplicate: true }, corsHeaders);
    }

    const baseJobMetadata = existingJob?.metadata && typeof existingJob.metadata === "object"
      ? { ...(existingJob.metadata as Record<string, unknown>) }
      : {};
    delete baseJobMetadata.reserved_credits;
    const claimedMetadata: Record<string, unknown> = {
      ...baseJobMetadata,
      mention_policy: agent.mention_policy,
      client_request_id: clientRequestId,
      ...(body.retry === true ? { retried: true } : {}),
      ...(isRoundtableTurn ? { roundtable_turn: rawRoundtableTurn } : {}),
    };

    let job: any;
    if (existingJob) {
      // Atomic conditional claim prevents concurrent requests from both entering "running".
      const { data: claimedJob, error: claimError } = await ctx.admin
        .from("group_agent_jobs")
        .update({
          requester_user_id: ctx.userId,
          status: "running",
          started_at: new Date().toISOString(),
          completed_at: null,
          error: null,
          metadata: claimedMetadata,
        })
        .eq("id", existingJob.id)
        .in("status", ["queued", "failed", "canceled"])
        .select("*")
        .maybeSingle();
      if (claimError) throw claimError;
      if (!claimedJob) {
        const { data: latestJob } = await ctx.admin
          .from("group_agent_jobs")
          .select("*")
          .eq("id", existingJob.id)
          .maybeSingle();
        return jsonResponse({ job: latestJob ?? existingJob, duplicate: true }, corsHeaders);
      }
      job = claimedJob;
    } else {
      const { data: insertedJob, error: insertError } = await ctx.admin
        .from("group_agent_jobs")
        .insert({
          room_id: roomId,
          trigger_message_id: triggerMessageId,
          requester_user_id: ctx.userId,
          agent_owner_user_id: agentOwnerUserId,
          agent_id: agentId,
          request_kind: isRoundtableTurn ? "manual" : triggerMessageId ? "mention" : "manual",
          status: "running",
          idempotency_key: idempotencyKey,
          started_at: new Date().toISOString(),
          completed_at: null,
          error: null,
          metadata: claimedMetadata,
        })
        .select("*")
        .single();
      if (insertError) {
        if ((insertError as { code?: string }).code === "23505") {
          const { data: racedJob } = await ctx.admin
            .from("group_agent_jobs")
            .select("*")
            .eq("idempotency_key", idempotencyKey)
            .maybeSingle();
          return jsonResponse({ job: racedJob, duplicate: true }, corsHeaders);
        }
        throw insertError;
      }
      job = insertedJob;
    }

    try {
      const isDirectModel = isModelParticipantId(agentId);
      const directModelId = isDirectModel ? extractModelIdFromParticipant(agentId) : null;

      let resolvedModel = "anthropic/claude-opus-5.5";
      let standingPrompt = "";
      let memoryAgentId = agentId;

      if (isDirectModel) {
        if (!directModelId) {
          const failed = await failJob(ctx.admin, job.id, "That model identifier is invalid.", { reason: "invalid_model" }, job.metadata);
          return jsonResponse({ job: failed }, corsHeaders);
        }
        resolvedModel = normalizeModelId(directModelId) || directModelId;
        const mind = await ensureModelMindConfig(ctx.admin, agentOwnerUserId, resolvedModel);
        memoryAgentId = mind.id;
        standingPrompt = mind.prompt || "";
      } else {
        const { data: config, error: configError } = await ctx.admin
          .from("agent_configs")
          .select("id, name, model, prompt, pending")
          .eq("user_id", agentOwnerUserId)
          .eq("id", agentId)
          .maybeSingle();
        if (configError) throw configError;

        if (config && !config.pending) {
          resolvedModel = normalizeModelId(config.model) || "anthropic/claude-opus-5.5";
          standingPrompt = config.prompt || "";
        } else if (isBuiltInCompanion(agentId)) {
          const builtIn = builtInSoulFor(agentId);
          resolvedModel = normalizeModelId(builtIn.defaultModel) || builtIn.defaultModel;
          standingPrompt = builtIn.prompt;
        } else {
          const failed = await failJob(ctx.admin, job.id, "The companion is disabled or no longer exists.", { reason: "agent_disabled" }, job.metadata);
          return jsonResponse({ job: failed }, corsHeaders);
        }
      }

      const backend = await resolveOwnerInferenceBackend(ctx.admin, {
        ownerUserId: agentOwnerUserId,
        modelId: resolvedModel,
        req,
        participantLabel: agent.display_name || agentId,
        isOwnerSelf: agentOwnerUserId === ctx.userId,
      });
      if (!backend.ok) {
        const failed = await failJob(ctx.admin, job.id, backend.message, {
          reason: backend.reason,
          ...(typeof backend.creditsRequired === "number" ? { credits_required: backend.creditsRequired } : {}),
          ...(typeof backend.balance === "number" ? { balance: backend.balance } : {}),
        }, job.metadata);
        await notifyRoomMembers(ctx.admin, roomId, ctx.userId, {
          type: "group_agent_failed",
          title: "Reply failed",
          summary: backend.message,
          content: { job_id: job.id, agent_id: agentId, agent_owner_user_id: agentOwnerUserId, reason: backend.reason },
          includeActor: true,
          critical: true,
        });
        return jsonResponse({ job: failed }, corsHeaders);
      }

      // Guard against concurrent credit overspend across multiple tabs/members by
      // reserving credits against other currently running jobs for the same owner
      // BEFORE issuing the upstream OpenRouter call.
      if (backend.billingSource === "account_credits" && backend.creditCost > 0) {
        const recentCutoff = new Date(Date.now() - 120_000).toISOString();
        const { data: inFlightJobs } = await ctx.admin
          .from("group_agent_jobs")
          .select("id, metadata")
          .eq("agent_owner_user_id", agentOwnerUserId)
          .eq("status", "running")
          .neq("id", job.id)
          .gte("started_at", recentCutoff);
        let inFlightReserved = 0;
        for (const row of (inFlightJobs ?? []) as Array<{ metadata?: Record<string, unknown> | null }>) {
          const reserved = Number(row?.metadata?.reserved_credits ?? 0);
          if (Number.isFinite(reserved) && reserved > 0) inFlightReserved += reserved;
        }
        if (
          typeof backend.remainingBalance === "number"
          && backend.remainingBalance - inFlightReserved < backend.creditCost
        ) {
          const available = Math.max(0, backend.remainingBalance - inFlightReserved);
          const isOwnerSelf = agentOwnerUserId === ctx.userId;
          const msg = isOwnerSelf
            ? `${agent.display_name} needs ${backend.creditCost} credit${backend.creditCost === 1 ? "" : "s"} (${available} available while other replies finish). Add credits or connect an OpenRouter key in Settings.`
            : `${agent.display_name}'s owner does not have enough available credits for concurrent replies right now.`;
          const failed = await failJob(ctx.admin, job.id, msg, {
            reason: "insufficient_credits",
            credits_required: backend.creditCost,
            balance: available,
          }, job.metadata);
          return jsonResponse({ job: failed }, corsHeaders);
        }
        job.metadata = { ...(job.metadata ?? {}), reserved_credits: backend.creditCost };
        await ctx.admin
          .from("group_agent_jobs")
          .update({ metadata: job.metadata })
          .eq("id", job.id);
      }
      const apiKey = backend.apiKey;

      try {
        await checkAndIncrement(agentOwnerUserId, "byok-chat-message", 500);
      } catch (quotaError) {
        const message = quotaError instanceof Error ? quotaError.message : "The owner has reached today's quota.";
        const failed = await failJob(ctx.admin, job.id, message, { reason: "quota_exceeded" }, job.metadata);
        await notifyRoomMembers(ctx.admin, roomId, ctx.userId, {
          type: "group_agent_failed",
          title: "Reply failed",
          summary: `${agent.display_name} could not reply because the owner's daily quota was reached.`,
          content: { job_id: job.id, agent_id: agentId, agent_owner_user_id: agentOwnerUserId },
          includeActor: true,
          critical: true,
        });
        return jsonResponse({ job: failed }, corsHeaders);
      }

      const triggerAttachmentIds = Array.isArray(triggerMessage?.attachment_ids) ? triggerMessage!.attachment_ids! : [];
      const [
        { data: members },
        { data: agents },
        { data: transcriptDesc, error: transcriptError },
        { data: ownerMemSettings },
        circlePromptBlock,
        attachmentBundle,
      ] = await Promise.all([
        ctx.admin.from("group_room_members").select("*").eq("room_id", roomId),
        ctx.admin.from("group_room_agents").select("*").eq("room_id", roomId),
        visibleMessagesQuery(ctx.admin, roomId, member),
        ctx.admin
          .from("memory_settings")
          .select("memory_location")
          .eq("user_id", agentOwnerUserId)
          .maybeSingle(),
        loadCirclePromptBlock(
          ctx.admin as unknown as CircleDbClient,
          roomId,
          agentOwnerUserId,
          agentId,
        ).catch((err) => {
          console.warn("[group-agent-request] circle context load failed:", err);
          return "";
        }),
        buildModelAttachmentContent(
          ctx.admin,
          ctx.userId,
          triggerAttachmentIds,
          resolvedModel,
          apiKey,
        ),
      ]);
      if (transcriptError) throw transcriptError;

      const membersByUser = new Map<string, ActiveMember>();
      for (const roomMember of (members ?? []) as ActiveMember[]) membersByUser.set(roomMember.user_id, roomMember);
      const agentsByOwnerAndId = new Map<string, GroupAgentRow>();
      for (const roomAgent of (agents ?? []) as GroupAgentRow[]) {
        agentsByOwnerAndId.set(`${roomAgent.owner_user_id}:${roomAgent.agent_id}`, roomAgent);
      }

      const activeParticipantNames = ((agents ?? []) as GroupAgentRow[])
        .filter((row) => row.state === "active")
        .map((row) => row.display_name || row.agent_id);

      const transcript = ((transcriptDesc ?? []) as GroupMessageRow[]).reverse();
      const transcriptBlock = transcript
        .map((message) => {
          const label = speakerLabel(message, membersByUser, agentsByOwnerAndId);
          const attachmentCount = Array.isArray(message.attachments) ? message.attachments.length : 0;
          const attachmentNote = attachmentCount ? ` [${attachmentCount} attachment${attachmentCount === 1 ? "" : "s"}]` : "";
          const text = message.state === "deleted" ? "[deleted]" : message.content;
          return `${label}: ${text}${attachmentNote}`;
        })
        .join("\n");

      const activeHumans = ((members ?? []) as ActiveMember[]).filter((m) => m.state === "active");
      const isSoloOwnerRoom = activeHumans.length === 1 && activeHumans[0]?.user_id === agentOwnerUserId;
      // Respect Mac-memory privacy: never read or write cloud memory when the owner
      // stores their Mnemos archive locally on their Mac.
      const ownerUsesMacMemory = (ownerMemSettings as { memory_location?: string } | null)?.memory_location === "mac";
      const soloCloudMemoryAllowed = isSoloOwnerRoom && !ownerUsesMacMemory;
      // Only solo owner multi-model rooms read/write private per-mind memory so
      // multi-human rooms strictly preserve privacy boundaries.
      let ownMindContinuityBlock = "";
      if (soloCloudMemoryAllowed && memoryAgentId) {
        const hyp = await loadHypomnema(ctx.admin, agentOwnerUserId, memoryAgentId).catch(() => ({ block: "" }));
        if (hyp.block?.trim()) {
          ownMindContinuityBlock = `\nYour own prior reflections (written in your own voice — use quietly only when genuinely helpful):\n${hyp.block}`;
        }
      }

      const roundtableGuidance = isRoundtableTurn
        ? "Roundtable mode is active: you are reacting directly to the previous model or companion in this multi-model room. Engage with their specific point — build on it, challenge a blind spot, or offer a contrasting angle — in a crisp, natural, concise reply without repeating what is already settled."
        : "Be concise, natural, and conversational. Add your genuine perspective without repeating other voices in the room.";

      const groupLivingInkNote = buildLivingInkPrompt({ isGroupRoom: true });
      const systemPrompt = isDirectModel
        ? [
            `You are ${agent.display_name}, participating directly as a frontier model in a Polyphonic group room.`,
            activeParticipantNames.length > 1
              ? `Other AI participants seated in this room: ${activeParticipantNames.filter((n) => n !== agent.display_name).join(", ")}.`
              : "",
            "Speak naturally as yourself with no invented companion persona. Do not impersonate any other person, model, or companion.",
            isSoloOwnerRoom
              ? "Focus on the room conversation. Keep any personal continuity subtle and natural."
              : "Use only the room transcript visible here. Do not claim access to external browsing, workspace files, or private memory.",
            roundtableGuidance,
            `\n${groupLivingInkNote}`,
            circlePromptBlock,
            standingPrompt ? `\nYour standing instructions:\n${standingPrompt}` : "",
            ownMindContinuityBlock,
          ].filter(Boolean).join("\n")
        : [
            `You are ${agent.display_name}, participating in a Polyphonic group room.`,
            `Your owner is ${agentOwnerUserId}.`,
            activeParticipantNames.length > 1
              ? `Other AI participants seated in this room: ${activeParticipantNames.filter((n) => n !== agent.display_name).join(", ")}.`
              : "",
            "Reply only as yourself. Do not impersonate the owner or any other member or model.",
            isSoloOwnerRoom
              ? "Focus on the room conversation while keeping your own lived continuity grounded and natural."
              : "Use only the room transcript visible to the requester and the current trigger. Do not reveal private owner memory as room facts.",
            "If private owner memory influences tone, keep it implicit and never cite it as evidence.",
            "High-risk tools are unavailable in group rooms: browser, workspace, social posting, local runtime, and external actions are blocked.",
            roundtableGuidance,
            `\n${groupLivingInkNote}`,
            circlePromptBlock,
            standingPrompt ? `\nYour standing companion instructions:\n${standingPrompt}` : "",
            ownMindContinuityBlock,
          ].filter(Boolean).join("\n");

      const triggerText = triggerMessage
        ? (triggerMessage.role === "assistant"
          ? `Roundtable turn ${rawRoundtableTurn}: respond to ${speakerLabel(triggerMessage, membersByUser, agentsByOwnerAndId)}'s message:\n${triggerMessage.content}`
          : `The trigger was this message:\n${speakerLabel(triggerMessage, membersByUser, agentsByOwnerAndId)}: ${triggerMessage.content}`)
        : `The requester asks:\n${prompt}`;
      const userText = `Room transcript:\n${transcriptBlock || "(No visible prior messages.)"}\n\n${triggerText}${attachmentBundle.promptContext}\n\nRespond in the room now.`;
      const messages: Array<Record<string, unknown>> = [{ role: "system", content: systemPrompt }];
      if (attachmentBundle.cachedAnnotations.length) {
        messages.push({
          role: "assistant",
          content: "Previously parsed attachment material is available for reuse.",
          annotations: attachmentBundle.cachedAnnotations,
        });
      }
      messages.push({
        role: "user",
        content: attachmentBundle.parts.length
          ? [{ type: "text", text: userText }, ...attachmentBundle.parts]
          : userText,
      });

      const response = await withModelRetry(() => fetch(OPENROUTER_CHAT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "https://polyphonic.chat",
          "X-Title": "Polyphonic Group Rooms",
        },
        body: JSON.stringify({
          model: resolvedModel,
          messages,
          temperature: 0.7,
          max_tokens: 1200,
        }),
        signal: AbortSignal.timeout(60_000),
      }));

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        const failed = await failJob(ctx.admin, job.id, `OpenRouter error ${response.status}: ${text.slice(0, 300)}`, {
          reason: "upstream_error",
          status: response.status,
        }, job.metadata);
        return jsonResponse({ job: failed }, corsHeaders);
      }

      const payload = await response.json();
      const responseAnnotations = Array.isArray(payload?.choices?.[0]?.message?.annotations)
        ? payload.choices[0].message.annotations
        : [];
      await persistPdfAnnotations(ctx.admin, ctx.userId, triggerAttachmentIds, responseAnnotations)
        .catch((error) => console.warn("[group-agent-request] could not persist PDF annotations", error));
      const assistantText = readAssistantText(payload);
      if (!assistantText) {
        const failed = await failJob(ctx.admin, job.id, "The model returned an empty reply.", { reason: "empty_reply" }, job.metadata);
        return jsonResponse({ job: failed }, corsHeaders);
      }

      const willChargeCredits =
        backend.billingSource === "account_credits" && Boolean(backend.environment) && backend.creditCost > 0;

      // Insert the assistant message first so we never debit credits if message persistence fails.
      const { data: assistantMessage, error: assistantError } = await ctx.admin
        .from("group_messages")
        .insert({
          room_id: roomId,
          role: "assistant",
          sender_agent_owner_user_id: agentOwnerUserId,
          sender_agent_id: agentId,
          content: assistantText,
          metadata: {
            provenance: {
              owner_user_id: agentOwnerUserId,
              agent_id: agentId,
              participant_kind: isDirectModel ? "model" : "agent",
              requested_by_user_id: ctx.userId,
              trigger_message_id: triggerMessageId,
              group_agent_job_id: job.id,
              ...(isRoundtableTurn ? { roundtable_turn: rawRoundtableTurn } : {}),
            },
            privacy: {
              room_transcript_only: !isSoloOwnerRoom,
              private_memory_not_disclosed_as_room_fact: true,
              high_risk_tools_blocked: true,
            },
            model: resolvedModel,
            model_mind_id: memoryAgentId,
            target_kind: isDirectModel ? "model" : "agent",
            display_name: agent.display_name,
            billing_source: backend.billingSource,
            ...(willChargeCredits ? { credits_charged: backend.creditCost } : {}),
          },
        })
        .select("*")
        .single();
      if (assistantError) throw assistantError;

      let creditsCharged = 0;
      let remainingCredits: number | null = backend.remainingBalance;
      if (willChargeCredits && backend.environment) {
        const debit = await chargeOwnerCredits(ctx.admin, {
          ownerUserId: agentOwnerUserId,
          environment: backend.environment,
          turnId: `group-job:${job.id}`,
          cost: backend.creditCost,
          breakdown: {
            source: "group_room",
            room_id: roomId,
            agent_id: agentId,
            model: resolvedModel,
            job_id: job.id,
          },
        });
        if (!debit.ok) {
          await ctx.admin.from("group_messages").delete().eq("id", assistantMessage.id).then(() => {}, () => {});
          const failed = await failJob(
            ctx.admin,
            job.id,
            `${agent.display_name} could not complete because your credit balance ran low. Add credits or connect an OpenRouter key in Settings.`,
            { reason: "insufficient_credits", credits_required: backend.creditCost },
            job.metadata,
          );
          return jsonResponse({ job: failed }, corsHeaders);
        }
        creditsCharged = debit.charged;
        remainingCredits = debit.remainingBalance;
      }

      // Belt-and-suspenders activity bump alongside DB trigger.
      await ctx.admin
        .from("group_rooms")
        .update({ updated_at: assistantMessage.created_at || new Date().toISOString() })
        .eq("id", roomId)
        .then(() => {}, () => {});

      // In solo multi-model rooms, let each mind encode this exchange into its
      // OWN Mnemos graph and write its reflection in its OWN model handwriting.
      if (soloCloudMemoryAllowed && memoryAgentId) {
        const triggerInputText = triggerMessage?.content || prompt || "";
        const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
        const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
        const mindWritePromise = (async () => {
          await encodeMnemosExchange(
            ctx.admin,
            agentOwnerUserId,
            memoryAgentId,
            triggerInputText,
            assistantText,
            apiKey,
            [],
            assistantMessage.id,
            null,
            resolvedModel,
          ).catch(() => {});
          if (supabaseUrl && serviceRole && triggerInputText.trim()) {
            await fetch(`${supabaseUrl}/functions/v1/hypomnema-gate`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${serviceRole}`,
              },
              body: JSON.stringify({
                user_id: agentOwnerUserId,
                user_message: triggerInputText,
                agent_response: assistantText,
                recent_turns: [],
                chain_write: [{
                  agent_id: memoryAgentId,
                  thread_id: null,
                  source_message_id: assistantMessage.id,
                  density: "primary",
                  primary_in_thread: true,
                  author_model: resolvedModel,
                }],
              }),
            }).catch(() => {});
          }
        })();
        const er = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
        if (er?.waitUntil) er.waitUntil(mindWritePromise);
        else void mindWritePromise;
      }

      const completedBaseMeta = { ...(job.metadata ?? {}) } as Record<string, unknown>;
      delete completedBaseMeta.reserved_credits;
      const { data: completed, error: completedError } = await ctx.admin
        .from("group_agent_jobs")
        .update({
          status: "complete",
          response_message_id: assistantMessage.id,
          completed_at: new Date().toISOString(),
          error: null,
          metadata: {
            ...completedBaseMeta,
            billing_source: backend.billingSource,
            ...(creditsCharged > 0 ? { credits_charged: creditsCharged } : {}),
            ...(remainingCredits !== null ? { remaining_credits: remainingCredits } : {}),
          },
        })
        .eq("id", job.id)
        .select("*")
        .single();
      if (completedError) throw completedError;

      await notifyRoomMembers(ctx.admin, roomId, ctx.userId, {
        type: "group_agent_replied",
        title: `${agent.display_name} replied`,
        summary: assistantText.slice(0, 180),
        content: { job_id: job.id, message_id: assistantMessage.id, agent_id: agentId, agent_owner_user_id: agentOwnerUserId },
        includeActor: false,
      });

      return jsonResponse({ job: completed, message: assistantMessage }, corsHeaders);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Reply failed.";
      const failed = await failJob(ctx.admin, job.id, message, { reason: "runtime_error" }, job.metadata);
      await notifyRoomMembers(ctx.admin, roomId, ctx.userId, {
        type: "group_agent_failed",
        title: "Reply failed",
        summary: `${agent.display_name} could not reply.`,
        content: { job_id: job.id, agent_id: agentId, agent_owner_user_id: agentOwnerUserId, error: message },
        includeActor: true,
        critical: true,
      });
      return jsonResponse({ job: failed }, corsHeaders);
    }
  })(req);
});
