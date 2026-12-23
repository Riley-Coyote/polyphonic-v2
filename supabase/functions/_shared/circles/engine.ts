/**
 * Recurring Multi-Mind Circles Backend Engine (Wave 1 / Team C).
 *
 * Handles:
 * 1. `loadCirclePromptBlock`: loads Circle Charter, mind's studio_role + stance_note,
 *    last 3 wrapped session summaries, room-scoped peer impressions, and pinned studio
 *    board for injection into `group-agent-request`.
 * 2. `wrapCircleSession`: wraps an active session strictly from room-visible
 *    `group_messages` (NEVER reads private owner memory tables!), persists summary,
 *    decisions, open_threads, and updates room-scoped `circle_peer_impressions`.
 * 3. `openScheduledCircleSession`: used by `circle-cadence-tick` to open due
 *    recurring sessions (BYOK-gated, bounded by `max_cadence_turns`).
 */

import { assertCompleteAutonomousContent } from "../autonomous-generation.ts";
import {
  chargeOwnerCredits,
  resolveOwnerInferenceBackend,
  type ResolvedInferenceBackend,
} from "../credit-runtime.ts";
import { findCirclePreset } from "./presets.ts";
import {
  buildCirclePromptBlock,
  clampCadenceTurns,
  computeNextCircleSessionAt,
  filterRoomVisibleMessagesForWrap,
} from "./prompt.ts";
import type {
  CircleCastRoleRow,
  CircleDbClient,
  CirclePeerImpressionRow,
  CirclePinnedArtifactRow,
  CircleProfileRow,
  CircleRoomAgentLite,
  CircleRoomMemberLite,
  CircleRoomMessageLite,
  CircleSessionRow,
} from "./types.ts";

export const DEFAULT_CIRCLE_WRAP_MODEL = "anthropic/claude-sonnet-4.6";

export interface CircleWrapSynthesis {
  summary: string;
  decisions: string[];
  open_threads: string[];
  peer_impressions: Array<{
    observer_owner_user_id: string;
    observer_agent_id: string;
    subject_owner_user_id: string;
    subject_agent_id: string;
    impression: string;
  }>;
}

export interface WrapCircleSessionDeps {
  db: CircleDbClient;
  now?: Date;
  req?: Request;
  resolveApiKey?: (userId: string) => Promise<string | null>;
  callWrapModel?: (params: {
    apiKey: string;
    systemPrompt: string;
    userPrompt: string;
  }) => Promise<CircleWrapSynthesis>;
  insertSystemMessage?: (roomId: string, content: string, metadata?: Record<string, unknown>) => Promise<void>;
}

/**
 * Loads circle context for `group-agent-request` and returns a formatted prompt
 * section, or `""` when the room is not configured as a Circle.
 */
export async function loadCirclePromptBlock(
  db: CircleDbClient,
  roomId: string,
  observerOwnerUserId: string,
  observerAgentId: string,
): Promise<string> {
  const { data: profileData, error: profileErr } = await db
    .from("circle_profiles")
    .select("*")
    .eq("room_id", roomId)
    .maybeSingle();

  if (profileErr || !profileData) return "";
  const profile = profileData as CircleProfileRow;

  const [rolesRes, agentsRes, sessionsRes, impressionsRes, pinnedRes] = await Promise.all([
    db
      .from("circle_cast_roles")
      .select("*")
      .eq("room_id", roomId)
      .order("speaking_order", { ascending: true }),
    db
      .from("group_room_agents")
      .select("room_id, owner_user_id, agent_id, display_name, state")
      .eq("room_id", roomId)
      .eq("state", "active"),
    db
      .from("circle_sessions")
      .select("*")
      .eq("room_id", roomId)
      .eq("status", "wrapped")
      .order("session_number", { ascending: false })
      .limit(3),
    // STRICTLY room_id-scoped + observer-scoped query
    db
      .from("circle_peer_impressions")
      .select("*")
      .eq("room_id", roomId)
      .eq("observer_owner_user_id", observerOwnerUserId)
      .eq("observer_agent_id", observerAgentId)
      .order("updated_at", { ascending: false })
      .limit(12),
    db
      .from("circle_pinned_artifacts")
      .select("*")
      .eq("room_id", roomId)
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  const roles = (Array.isArray(rolesRes.data) ? rolesRes.data : []) as CircleCastRoleRow[];
  const activeAgents = (Array.isArray(agentsRes.data) ? agentsRes.data : []) as CircleRoomAgentLite[];
  const roleByKey = new Map<string, CircleCastRoleRow>();
  for (const r of roles) {
    roleByKey.set(`${r.owner_user_id}:${r.agent_id}`, r);
  }

  const castRole = roleByKey.get(`${observerOwnerUserId}:${observerAgentId}`) ?? null;
  const fellowCast = activeAgents.map((a) => ({
    owner_user_id: a.owner_user_id,
    agent_id: a.agent_id,
    display_name: a.display_name || a.agent_id,
    studio_role: roleByKey.get(`${a.owner_user_id}:${a.agent_id}`)?.studio_role ?? "",
  }));

  return buildCirclePromptBlock({
    roomId,
    observerOwnerUserId,
    observerAgentId,
    profile,
    castRole,
    fellowCast,
    recentWrappedSessions: (Array.isArray(sessionsRes.data) ? sessionsRes.data : []) as CircleSessionRow[],
    peerImpressions: (Array.isArray(impressionsRes.data) ? impressionsRes.data : []) as CirclePeerImpressionRow[],
    pinnedArtifacts: (Array.isArray(pinnedRes.data) ? pinnedRes.data : []) as CirclePinnedArtifactRow[],
  });
}

function castKey(ownerUserId: string, agentId: string): string {
  return `${ownerUserId}:${agentId}`;
}

function buildSpeakerDirectory(
  members: readonly CircleRoomMemberLite[],
  agents: readonly CircleRoomAgentLite[],
): (msg: CircleRoomMessageLite) => string {
  const memberMap = new Map<string, string>();
  for (const m of members) {
    const label = m.display_snapshot?.display_name?.trim() ||
      (m.display_snapshot?.handle ? `@${m.display_snapshot.handle}` : "Member");
    memberMap.set(m.user_id, label);
  }
  const agentMap = new Map<string, string>();
  for (const a of agents) {
    agentMap.set(castKey(a.owner_user_id, a.agent_id), a.display_name || a.agent_id);
  }

  return (msg) => {
    if (msg.role === "assistant" && msg.sender_agent_owner_user_id && msg.sender_agent_id) {
      return agentMap.get(castKey(msg.sender_agent_owner_user_id, msg.sender_agent_id)) ?? msg.sender_agent_id;
    }
    if (msg.sender_user_id) {
      return memberMap.get(msg.sender_user_id) ?? "Member";
    }
    return "Participant";
  };
}

function buildDeterministicFallbackWrap(
  session: CircleSessionRow,
  visibleMessages: readonly CircleRoomMessageLite[],
  labelOf: (msg: CircleRoomMessageLite) => string,
): CircleWrapSynthesis {
  if (visibleMessages.length === 0) {
    return {
      summary: `Session #${session.session_number} (${session.title}) wrapped with no recorded room turns yet.`,
      decisions: [],
      open_threads: session.agenda.trim() ? [session.agenda.trim()] : [],
      peer_impressions: [],
    };
  }
  const speakerNames = [...new Set(visibleMessages.map((m) => labelOf(m)))];
  const latestExcerpt = visibleMessages[visibleMessages.length - 1].content.trim().slice(0, 180);
  const summary = `Session #${session.session_number} (${session.title}) included ${visibleMessages.length} visible room turn${visibleMessages.length === 1 ? "" : "s"} from ${speakerNames.join(", ")}. Latest room note: ${latestExcerpt}${/[.!?]$/.test(latestExcerpt) ? "" : "."}`;
  return {
    summary,
    decisions: [],
    open_threads: session.agenda.trim() ? [session.agenda.trim()] : [],
    peer_impressions: [],
  };
}

function extractWrapJson(raw: string): Record<string, unknown> {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error("Wrap model returned invalid JSON");
  }
}

async function defaultCallWrapModel(params: {
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<CircleWrapSynthesis> {
  const headers = {
    Authorization: `Bearer ${params.apiKey}`,
    "Content-Type": "application/json",
    "HTTP-Referer": "https://polyphonic.chat",
    "X-Title": "Polyphonic Circle Session Wrap",
  };
  const makeBody = (withResponseFormat: boolean) =>
    JSON.stringify({
      model: DEFAULT_CIRCLE_WRAP_MODEL,
      temperature: 0.35,
      max_tokens: 1800,
      ...(withResponseFormat ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
    });

  let resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers,
    body: makeBody(true),
    signal: AbortSignal.timeout(55_000),
  });

  if (!resp.ok && [400, 404, 422].includes(resp.status)) {
    resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers,
      body: makeBody(false),
      signal: AbortSignal.timeout(55_000),
    });
  }

  if (!resp.ok) {
    throw new Error(`OpenRouter wrap call failed (${resp.status})`);
  }

  const payload = await resp.json();
  const choice = payload?.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw new Error("Wrap model output was truncated (finish_reason=length)");
  }
  const raw = choice?.message?.content;
  if (typeof raw !== "string" || !raw.trim()) {
    throw new Error("Wrap model returned empty content");
  }
  const parsed = extractWrapJson(raw);
  return {
    summary: typeof parsed.summary === "string" ? parsed.summary : "",
    decisions: Array.isArray(parsed.decisions)
      ? parsed.decisions.filter((d): d is string => typeof d === "string" && d.trim().length > 0).slice(0, 8)
      : [],
    open_threads: Array.isArray(parsed.open_threads)
      ? parsed.open_threads.filter((t): t is string => typeof t === "string" && t.trim().length > 0).slice(0, 8)
      : [],
    peer_impressions: Array.isArray(parsed.peer_impressions)
      ? (parsed.peer_impressions as CircleWrapSynthesis["peer_impressions"])
      : [],
  };
}

/**
 * Wraps an open circle session strictly from room-visible `group_messages`.
 * NEVER reads private owner memory tables (`memories`, `engrams`, `hypomnema_entry`,
 * `messages`, `psychological_profile`, or `agent_identity`).
 */
export async function wrapCircleSession(
  input: {
    roomId: string;
    sessionId: string;
    wrappedByUserId: string;
    /** Optional lower bound (e.g. join-forward member.joined_at) so wrap never summarizes pre-join history. */
    visibleSince?: string | null;
  },
  deps: WrapCircleSessionDeps,
): Promise<{
  session: CircleSessionRow;
  peerImpressionsUpdated: CirclePeerImpressionRow[];
  visibleTurnCount: number;
}> {
  const now = deps.now ?? new Date();
  const nowIso = now.toISOString();
  const db = deps.db;

  const { data: sessionData, error: sessionErr } = await db
    .from("circle_sessions")
    .select("*")
    .eq("id", input.sessionId)
    .eq("room_id", input.roomId)
    .maybeSingle();

  if (sessionErr || !sessionData) {
    throw new Error("Circle session not found in this room.");
  }
  const session = sessionData as CircleSessionRow;
  if (session.status === "wrapped") {
    throw new Error("This circle session is already wrapped.");
  }

  const effectiveStartMs = Math.max(
    Number.isFinite(Date.parse(session.started_at)) ? Date.parse(session.started_at) : 0,
    input.visibleSince && Number.isFinite(Date.parse(input.visibleSince)) ? Date.parse(input.visibleSince) : 0,
  );
  const effectiveSinceIso = new Date(effectiveStartMs).toISOString();

  // PRIVACY BOUNDARY: strictly query ONLY room-visible group tables for input.roomId.
  const [profileRes, messagesRes, agentsRes, membersRes, rolesRes] = await Promise.all([
    db.from("circle_profiles").select("*").eq("room_id", input.roomId).maybeSingle(),
    db
      .from("group_messages")
      .select("id, room_id, role, sender_user_id, sender_agent_owner_user_id, sender_agent_id, content, state, created_at")
      .eq("room_id", input.roomId)
      .eq("state", "visible")
      .gte("created_at", effectiveSinceIso)
      .order("created_at", { ascending: true })
      .limit(100),
    db
      .from("group_room_agents")
      .select("room_id, owner_user_id, agent_id, display_name, state")
      .eq("room_id", input.roomId)
      .eq("state", "active"),
    db
      .from("group_room_members")
      .select("room_id, user_id, state, display_snapshot")
      .eq("room_id", input.roomId)
      .eq("state", "active"),
    db
      .from("circle_cast_roles")
      .select("*")
      .eq("room_id", input.roomId),
  ]);

  const profile = profileRes.data as CircleProfileRow | null;
  const rawMessages = (Array.isArray(messagesRes.data) ? messagesRes.data : []) as CircleRoomMessageLite[];
  const visibleMessages = filterRoomVisibleMessagesForWrap(
    rawMessages,
    input.roomId,
    effectiveSinceIso,
    80,
  );
  const activeAgents = (Array.isArray(agentsRes.data) ? agentsRes.data : []) as CircleRoomAgentLite[];
  const activeMembers = (Array.isArray(membersRes.data) ? membersRes.data : []) as CircleRoomMemberLite[];
  const castRoles = (Array.isArray(rolesRes.data) ? rolesRes.data : []) as CircleCastRoleRow[];

  const labelOf = buildSpeakerDirectory(activeMembers, activeAgents);
  const activeAgentKeys = new Set(activeAgents.map((a) => castKey(a.owner_user_id, a.agent_id)));

  // Resolve BYOK key OR paid Polyphonic account-credit backend for wrap synthesis
  // (falls back cleanly to deterministic room-only summary if neither is available).
  let apiKey: string | null = null;
  let resolvedCreditBackend: ResolvedInferenceBackend | null = null;

  if (deps.resolveApiKey) {
    apiKey = await deps.resolveApiKey(input.wrappedByUserId);
  } else if (typeof db.rpc === "function") {
    const maybeAdmin = db as unknown as { auth?: { admin?: { getUserById?: unknown } } };
    if (typeof maybeAdmin?.auth?.admin?.getUserById === "function") {
      try {
        const backend = await resolveOwnerInferenceBackend(db as any, {
          ownerUserId: input.wrappedByUserId,
          modelId: DEFAULT_CIRCLE_WRAP_MODEL,
          req: deps.req,
          participantLabel: "Circle wrap",
          isOwnerSelf: true,
        });
        if (backend.ok) {
          apiKey = backend.apiKey;
          resolvedCreditBackend = backend;
        }
      } catch (err) {
        console.warn("[circles] inference backend resolution failed; falling back to BYOK lookup:", err);
      }
    }
    if (!apiKey) {
      apiKey = await db
        .rpc("decrypt_user_api_key", { p_user_id: input.wrappedByUserId })
        .then(
          ({ data }) => (typeof data === "string" && data.trim() ? data.trim() : null),
          () => null,
        );
    }
  }

  let synthesis: CircleWrapSynthesis;
  let usedLlmSynthesis = false;

  if (apiKey && visibleMessages.length > 0) {
    const roleMap = new Map(castRoles.map((r) => [castKey(r.owner_user_id, r.agent_id), r]));
    const castDescriptor = activeAgents.map((a) => {
      const r = roleMap.get(castKey(a.owner_user_id, a.agent_id));
      return {
        owner_user_id: a.owner_user_id,
        agent_id: a.agent_id,
        display_name: a.display_name || a.agent_id,
        studio_role: r?.studio_role || "",
      };
    });

    const transcriptText = visibleMessages
      .map((m) => `${labelOf(m)}: ${m.content.slice(0, 1400)}`)
      .join("\n");

    const systemPrompt = [
      "You are wrapping a Recurring Multi-Mind Circle session.",
      "STRICT PRIVACY RULE: Base the summary, decisions, open threads, and peer impressions EXCLUSIVELY on the room-visible transcript below. Never invent or infer private owner information outside this room.",
      "Every summary and peer impression MUST be complete prose ending in punctuation.",
      "For `peer_impressions`, write concise 1-sentence working impressions between active cast members who interacted in this session (never self-impressions; use exact `observer_owner_user_id`, `observer_agent_id`, `subject_owner_user_id`, `subject_agent_id` from the cast list).",
      'Return strictly one JSON object: { "summary": string, "decisions": string[], "open_threads": string[], "peer_impressions": [{ "observer_owner_user_id": string, "observer_agent_id": string, "subject_owner_user_id": string, "subject_agent_id": string, "impression": string }] }',
    ].join("\n\n");

    const userPrompt = [
      `Session #${session.session_number}: ${session.title}`,
      session.agenda ? `Agenda: ${session.agenda}` : "",
      profile?.charter ? `Charter: ${profile.charter.slice(0, 1200)}` : "",
      `Active cast JSON:\n${JSON.stringify(castDescriptor)}`,
      `Room-visible transcript:\n${transcriptText}`,
    ].filter(Boolean).join("\n\n");

    try {
      const callFn = deps.callWrapModel ?? defaultCallWrapModel;
      const modelOut = await callFn({ apiKey, systemPrompt, userPrompt });
      const validatedSummary = assertCompleteAutonomousContent(modelOut.summary, 16);
      synthesis = {
        summary: validatedSummary,
        decisions: (modelOut.decisions ?? []).map((d) => d.trim().slice(0, 300)).filter(Boolean).slice(0, 8),
        open_threads: (modelOut.open_threads ?? []).map((t) => t.trim().slice(0, 300)).filter(Boolean).slice(0, 8),
        peer_impressions: Array.isArray(modelOut.peer_impressions) ? modelOut.peer_impressions : [],
      };
      usedLlmSynthesis = true;
    } catch (err) {
      console.warn("[circles] wrap model failed; using deterministic room-only summary:", err);
      synthesis = buildDeterministicFallbackWrap(session, visibleMessages, labelOf);
    }
  } else {
    synthesis = buildDeterministicFallbackWrap(session, visibleMessages, labelOf);
  }

  // Persist wrapped session atomically (only if still 'open' so concurrent wraps cannot double-post)
  const { data: updatedSession, error: updateErr } = await db
    .from("circle_sessions")
    .update({
      status: "wrapped",
      summary: synthesis.summary,
      decisions: synthesis.decisions,
      open_threads: synthesis.open_threads,
      wrapped_by_user_id: input.wrappedByUserId,
      wrapped_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", session.id)
    .eq("room_id", input.roomId)
    .eq("status", "open")
    .select("*")
    .maybeSingle();

  if (updateErr) {
    throw new Error("Could not save wrapped circle session.");
  }
  if (!updatedSession) {
    throw new Error("This circle session was already wrapped.");
  }

  // Charge account credits idempotently only after LLM wrap synthesis AND atomic DB save succeed.
  if (
    usedLlmSynthesis
    && resolvedCreditBackend?.billingSource === "account_credits"
    && resolvedCreditBackend.environment
    && resolvedCreditBackend.creditCost > 0
  ) {
    await chargeOwnerCredits(db as any, {
      ownerUserId: input.wrappedByUserId,
      environment: resolvedCreditBackend.environment,
      turnId: `circle-wrap:${session.id}`,
      cost: resolvedCreditBackend.creditCost,
      breakdown: {
        source: "circle_wrap",
        room_id: input.roomId,
        session_id: session.id,
        model: DEFAULT_CIRCLE_WRAP_MODEL,
      },
    }).catch((err) => {
      console.warn("[circles] credit charge after wrap failed:", err);
    });
  }

  // Clear current_session_id if it points to this wrapped session
  if (profile && profile.current_session_id === session.id) {
    await db
      .from("circle_profiles")
      .update({ current_session_id: null, updated_at: nowIso })
      .eq("room_id", input.roomId);
  }

  // Upsert room-scoped peer impressions (strictly validating active cast + non-self + complete text)
  const updatedImpressions: CirclePeerImpressionRow[] = [];
  for (const rawImp of synthesis.peer_impressions.slice(0, 12)) {
    if (!rawImp || typeof rawImp !== "object") continue;
    const obsOwner = typeof rawImp.observer_owner_user_id === "string" ? rawImp.observer_owner_user_id.trim() : "";
    const obsAgent = typeof rawImp.observer_agent_id === "string" ? rawImp.observer_agent_id.trim() : "";
    const subOwner = typeof rawImp.subject_owner_user_id === "string" ? rawImp.subject_owner_user_id.trim() : "";
    const subAgent = typeof rawImp.subject_agent_id === "string" ? rawImp.subject_agent_id.trim() : "";
    if (!obsOwner || !obsAgent || !subOwner || !subAgent) continue;
    if (obsOwner === subOwner && obsAgent === subAgent) continue;
    if (!activeAgentKeys.has(castKey(obsOwner, obsAgent)) || !activeAgentKeys.has(castKey(subOwner, subAgent))) {
      continue;
    }

    let validatedImpression: string;
    try {
      validatedImpression = assertCompleteAutonomousContent(String(rawImp.impression ?? ""), 12).slice(0, 1600);
    } catch {
      continue;
    }

    const { data: savedImp } = await db
      .from("circle_peer_impressions")
      .upsert(
        {
          room_id: input.roomId,
          observer_owner_user_id: obsOwner,
          observer_agent_id: obsAgent,
          subject_owner_user_id: subOwner,
          subject_agent_id: subAgent,
          impression: validatedImpression,
          last_session_id: session.id,
          updated_at: nowIso,
        },
        { onConflict: "room_id,observer_owner_user_id,observer_agent_id,subject_owner_user_id,subject_agent_id" },
      )
      .select("*")
      .maybeSingle();

    if (savedImp) updatedImpressions.push(savedImp as CirclePeerImpressionRow);
  }

  if (deps.insertSystemMessage) {
    await deps.insertSystemMessage(
      input.roomId,
      `Session #${session.session_number} (${session.title}) wrapped. ${synthesis.summary.slice(0, 220)}`,
      { circle_session_id: session.id, event: "circle_session_wrapped" },
    );
  }

  return {
    session: updatedSession as CircleSessionRow,
    peerImpressionsUpdated: updatedImpressions,
    visibleTurnCount: visibleMessages.length,
  };
}

export interface OpenScheduledSessionDeps {
  db: CircleDbClient;
  now?: Date;
  hasOwnerByokKey?: (ownerUserId: string) => Promise<boolean>;
  hasOwnerInferenceAccess?: (ownerUserId: string) => Promise<boolean | { ok: boolean; reason?: string }>;
  insertSystemMessage: (roomId: string, content: string, metadata?: Record<string, unknown>) => Promise<void>;
  notifyRoom: (
    roomId: string,
    ownerUserId: string,
    entry: { type: string; title: string; summary: string; content: Record<string, unknown> },
  ) => Promise<void>;
}

export interface ScheduledCircleTickResult {
  roomId: string;
  opened: boolean;
  skipped?: boolean;
  reason?: string;
  sessionId?: string;
  sessionNumber?: number;
  maxCadenceTurns?: number;
  nextSessionAt?: string;
}

/**
 * Opens a due recurring session for a claimed `circle_profiles` row.
 * BYOK-gated on room owner; strictly bounded by `max_cadence_turns`.
 */
export async function openScheduledCircleSession(
  profile: CircleProfileRow,
  deps: OpenScheduledSessionDeps,
): Promise<ScheduledCircleTickResult> {
  const now = deps.now ?? new Date();
  const nowIso = now.toISOString();
  const db = deps.db;
  const nextSessionAt = computeNextCircleSessionAt(profile.cadence_expr, now).toISOString();

  // Verify room is active and has an owner
  const { data: roomData } = await db
    .from("group_rooms")
    .select("id, owner_user_id, title, state")
    .eq("id", profile.room_id)
    .maybeSingle();
  const room = roomData as { id: string; owner_user_id: string | null; title: string; state: string } | null;

  if (!room || room.state !== "active" || !room.owner_user_id) {
    await db
      .from("circle_profiles")
      .update({ cadence_enabled: false, lease_until: null, updated_at: nowIso })
      .eq("room_id", profile.room_id);
    return { roomId: profile.room_id, opened: false, skipped: true, reason: "room_inactive" };
  }

  // Inference access gate (supports both BYOK keys and paid Polyphonic account credits)
  let canInfer = false;
  let deniedReason = "missing_api_key";
  if (deps.hasOwnerInferenceAccess) {
    const access = await deps.hasOwnerInferenceAccess(room.owner_user_id);
    if (typeof access === "boolean") {
      canInfer = access;
    } else {
      canInfer = Boolean(access?.ok);
      if (access?.reason) deniedReason = access.reason;
    }
  } else if (deps.hasOwnerByokKey) {
    canInfer = await deps.hasOwnerByokKey(room.owner_user_id);
  }
  if (!canInfer) {
    await db
      .from("circle_profiles")
      .update({ next_session_at: nextSessionAt, lease_until: null, updated_at: nowIso })
      .eq("room_id", profile.room_id);
    return { roomId: profile.room_id, opened: false, skipped: true, reason: deniedReason, nextSessionAt };
  }

  // Do not stack a duplicate open session
  const { data: existingOpen } = await db
    .from("circle_sessions")
    .select("id, session_number")
    .eq("room_id", profile.room_id)
    .eq("status", "open")
    .limit(1)
    .maybeSingle();

  if (existingOpen) {
    await db
      .from("circle_profiles")
      .update({
        current_session_id: (existingOpen as { id: string }).id,
        next_session_at: nextSessionAt,
        lease_until: null,
        updated_at: nowIso,
      })
      .eq("room_id", profile.room_id);
    return {
      roomId: profile.room_id,
      opened: false,
      skipped: true,
      reason: "session_already_open",
      sessionId: (existingOpen as { id: string }).id,
      nextSessionAt,
    };
  }

  // Compute next session number + carry open threads from last wrapped session
  const { data: latestSessions } = await db
    .from("circle_sessions")
    .select("session_number, open_threads")
    .eq("room_id", profile.room_id)
    .order("session_number", { ascending: false })
    .limit(1);

  const lastRow = Array.isArray(latestSessions) && latestSessions.length > 0
    ? (latestSessions[0] as { session_number: number; open_threads?: string[] })
    : null;
  const nextNumber = (lastRow?.session_number ?? 0) + 1;
  const preset = findCirclePreset(profile.studio_preset);
  const carryThreads = Array.isArray(lastRow?.open_threads)
    ? lastRow!.open_threads.filter((t): t is string => typeof t === "string" && t.trim().length > 0).slice(0, 3)
    : [];

  const agenda = carryThreads.length > 0
    ? `Pick up open threads from Session #${nextNumber - 1}: ${carryThreads.join(" · ")}`
    : preset?.defaultOpeningAgenda ??
      (profile.charter.trim()
        ? `Check in against the circle charter: ${profile.charter.trim().slice(0, 220)}`
        : "Open the scheduled studio check-in and decide the sharpest focus for this session.");

  const maxTurns = clampCadenceTurns(profile.max_cadence_turns, 4);
  const title = `Session ${nextNumber}`;

  const { data: created, error: createErr } = await db
    .from("circle_sessions")
    .insert({
      room_id: profile.room_id,
      session_number: nextNumber,
      title,
      agenda,
      status: "open",
      started_by_user_id: room.owner_user_id,
      started_at: nowIso,
    })
    .select("*")
    .single();

  if (createErr || !created) {
    await db
      .from("circle_profiles")
      .update({ lease_until: null, updated_at: nowIso })
      .eq("room_id", profile.room_id);
    throw new Error("Could not open scheduled circle session");
  }

  const session = created as CircleSessionRow;
  await db
    .from("circle_profiles")
    .update({
      current_session_id: session.id,
      next_session_at: nextSessionAt,
      lease_until: null,
      updated_at: nowIso,
    })
    .eq("room_id", profile.room_id);

  await deps.insertSystemMessage(
    profile.room_id,
    `Scheduled ${title} opened (max ${maxTurns} cadence turns). Agenda: ${agenda}`,
    {
      circle_session_id: session.id,
      session_number: nextNumber,
      max_cadence_turns: maxTurns,
      event: "circle_cadence_session_opened",
    },
  );

  await deps.notifyRoom(profile.room_id, room.owner_user_id, {
    type: "circle_session_opened",
    title: `${room.title} · ${title}`,
    summary: agenda.slice(0, 200),
    content: {
      circle_session_id: session.id,
      session_number: nextNumber,
      max_cadence_turns: maxTurns,
    },
  });

  return {
    roomId: profile.room_id,
    opened: true,
    sessionId: session.id,
    sessionNumber: nextNumber,
    maxCadenceTurns: maxTurns,
    nextSessionAt,
  };
}
