/**
 * circle-session-manage (Wave 1 / Team C)
 *
 * Authenticated user JWT + strict active room membership endpoint for
 * Recurring Multi-Mind Circles extending `group_rooms`.
 *
 * Actions:
 *   - `get_circle`       : load circle profile, cast roles, sessions, room-scoped peer impressions, pinned artifacts, and presets
 *   - `configure_circle` : update charter, studio_preset, cadence_expr, cadence_enabled, max_cadence_turns (room manager)
 *   - `save_cast_role`   : set studio_role, stance_note, speaking_order for an active seated agent in this room
 *   - `start_session`    : open the next numbered circle session
 *   - `wrap_session`     : wrap an open session strictly from room-visible turns + update room-scoped peer impressions
 *   - `pin_artifact`     : pin a user-owned artifact, room-visible message, or studio note onto the Studio Board
 *   - `unpin_artifact`   : remove a pinned artifact from the Studio Board
 */

import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { AppError, ForbiddenError, ValidationError, wrapHandler } from "../_shared/errors.ts";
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
import { wrapCircleSession } from "../_shared/circles/engine.ts";
import {
  CIRCLE_STUDIO_PRESETS,
  findCirclePreset,
  normalizeStudioPresetId,
} from "../_shared/circles/presets.ts";
import {
  clampCadenceTurns,
  computeNextCircleSessionAt,
} from "../_shared/circles/prompt.ts";
import type { CircleDbClient, CirclePinnedKind } from "../_shared/circles/types.ts";

const VALID_PINNED_KINDS = new Set<CirclePinnedKind>([
  "html",
  "react",
  "svg",
  "mermaid",
  "markdown",
  "simulation",
  "note",
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUuid(value: unknown, field: string): string {
  const raw = requireString(value, field);
  if (!UUID_RE.test(raw)) {
    throw new ValidationError(`Invalid ${field} UUID`);
  }
  return raw.toLowerCase();
}

function normalizePinnedKind(value: unknown, fallback: CirclePinnedKind = "note"): CirclePinnedKind {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  return VALID_PINNED_KINDS.has(raw as CirclePinnedKind) ? (raw as CirclePinnedKind) : fallback;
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
    const action = requireString(body.action, "action");
    const roomId = requireUuid(body.room_id, "room_id");

    // Strict active room membership check before any read or write
    const member = await loadActiveMember(ctx.admin, roomId, ctx.userId);
    const isManager = member.role === "owner" || member.role === "admin";
    const db = ctx.admin as unknown as CircleDbClient;

    if (action === "get_circle") {
      const [profileRes, rolesRes, sessionsRes, impressionsRes, pinnedRes] = await Promise.all([
        ctx.admin.from("circle_profiles").select("*").eq("room_id", roomId).maybeSingle(),
        ctx.admin
          .from("circle_cast_roles")
          .select("*")
          .eq("room_id", roomId)
          .order("speaking_order", { ascending: true }),
        ctx.admin
          .from("circle_sessions")
          .select("*")
          .eq("room_id", roomId)
          .order("session_number", { ascending: false })
          .limit(30),
        ctx.admin
          .from("circle_peer_impressions")
          .select("*")
          .eq("room_id", roomId)
          .order("updated_at", { ascending: false })
          .limit(40),
        ctx.admin
          .from("circle_pinned_artifacts")
          .select("*")
          .eq("room_id", roomId)
          .order("created_at", { ascending: false })
          .limit(30),
      ]);

      return jsonResponse(
        {
          ok: true,
          profile: profileRes.data ?? null,
          cast_roles: rolesRes.data ?? [],
          sessions: sessionsRes.data ?? [],
          peer_impressions: impressionsRes.data ?? [],
          pinned_artifacts: pinnedRes.data ?? [],
          presets: CIRCLE_STUDIO_PRESETS,
        },
        corsHeaders,
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();

    if (action === "configure_circle") {
      await requireRoomManager(ctx.admin, roomId, ctx.userId);

      const { data: existingProfile } = await ctx.admin
        .from("circle_profiles")
        .select("*")
        .eq("room_id", roomId)
        .maybeSingle();

      const requestedPreset = body.studio_preset !== undefined
        ? normalizeStudioPresetId(body.studio_preset)
        : (existingProfile?.studio_preset ?? null);
      const presetDef = findCirclePreset(requestedPreset);

      const charter = typeof body.charter === "string"
        ? body.charter.trim().slice(0, 4000)
        : typeof existingProfile?.charter === "string" && existingProfile.charter.trim()
          ? existingProfile.charter
          : (presetDef?.charter ?? "");

      const cadenceExpr = body.cadence_expr !== undefined
        ? (optionalString(body.cadence_expr)?.slice(0, 120) ?? null)
        : (existingProfile?.cadence_expr ?? presetDef?.defaultCadenceExpr ?? null);

      const cadenceEnabled = typeof body.cadence_enabled === "boolean"
        ? body.cadence_enabled
        : Boolean(existingProfile?.cadence_enabled ?? false);

      const maxCadenceTurns = body.max_cadence_turns !== undefined
        ? clampCadenceTurns(body.max_cadence_turns, presetDef?.defaultMaxCadenceTurns ?? 4)
        : clampCadenceTurns(existingProfile?.max_cadence_turns, presetDef?.defaultMaxCadenceTurns ?? 4);

      const cadenceChanged =
        cadenceExpr !== (existingProfile?.cadence_expr ?? null) ||
        !existingProfile?.cadence_enabled;

      const nextSessionAt = cadenceEnabled
        ? (typeof body.next_session_at === "string" && Number.isFinite(Date.parse(body.next_session_at))
          ? new Date(body.next_session_at).toISOString()
          : (!cadenceChanged && existingProfile?.next_session_at && Date.parse(existingProfile.next_session_at) > now.getTime()
            ? existingProfile.next_session_at
            : computeNextCircleSessionAt(cadenceExpr, now).toISOString()))
        : null;

      const { data: savedProfile, error: saveErr } = await ctx.admin
        .from("circle_profiles")
        .upsert(
          {
            room_id: roomId,
            charter,
            studio_preset: requestedPreset,
            cadence_expr: cadenceExpr,
            cadence_enabled: cadenceEnabled,
            next_session_at: nextSessionAt,
            max_cadence_turns: maxCadenceTurns,
            updated_at: nowIso,
          },
          { onConflict: "room_id" },
        )
        .select("*")
        .single();

      if (saveErr || !savedProfile) throw saveErr ?? new Error("Could not save circle profile");

      // Optionally seed preset cast roles for currently active seated agents
      let seededRoles: unknown[] = [];
      if (body.apply_preset_roles === true && presetDef && presetDef.roles.length > 0) {
        const { data: roomAgents } = await ctx.admin
          .from("group_room_agents")
          .select("owner_user_id, agent_id, added_at")
          .eq("room_id", roomId)
          .eq("state", "active")
          .order("added_at", { ascending: true });

        const rows = ((roomAgents ?? []) as Array<{ owner_user_id: string; agent_id: string }>)
          .map((agent, idx) => {
            const template = presetDef.roles[idx % presetDef.roles.length];
            return {
              room_id: roomId,
              owner_user_id: agent.owner_user_id,
              agent_id: agent.agent_id,
              studio_role: template.studio_role,
              stance_note: template.stance_note,
              speaking_order: idx + 1,
              updated_at: nowIso,
            };
          });

        if (rows.length > 0) {
          const { data: upserted } = await ctx.admin
            .from("circle_cast_roles")
            .upsert(rows, { onConflict: "room_id,owner_user_id,agent_id" })
            .select("*");
          seededRoles = upserted ?? [];
        }
      }

      return jsonResponse({ ok: true, profile: savedProfile, cast_roles: seededRoles }, corsHeaders);
    }

    if (action === "save_cast_role") {
      const ownerUserId = requireUuid(body.owner_user_id, "owner_user_id");
      const agentId = requireString(body.agent_id, "agent_id").slice(0, 120);
      if (!isManager && ownerUserId !== ctx.userId) {
        throw new ForbiddenError("Only room admins or the agent's owner can edit this cast role.");
      }

      const { data: activeAgent, error: agentErr } = await ctx.admin
        .from("group_room_agents")
        .select("id")
        .eq("room_id", roomId)
        .eq("owner_user_id", ownerUserId)
        .eq("agent_id", agentId)
        .eq("state", "active")
        .maybeSingle();
      if (agentErr) throw agentErr;
      if (!activeAgent) {
        throw new ValidationError("That participant is not currently seated in this room.");
      }

      const studioRole = typeof body.studio_role === "string" ? body.studio_role.trim().slice(0, 160) : "";
      const stanceNote = typeof body.stance_note === "string" ? body.stance_note.trim().slice(0, 1200) : "";
      const speakingOrder = typeof body.speaking_order === "number" && Number.isFinite(body.speaking_order)
        ? Math.max(0, Math.min(99, Math.round(body.speaking_order)))
        : 0;

      // Ensure a circle_profiles row exists so group-agent-request activates Circle mode
      await ctx.admin
        .from("circle_profiles")
        .upsert({ room_id: roomId, updated_at: nowIso }, { onConflict: "room_id", ignoreDuplicates: true });

      const { data: savedRole, error: roleErr } = await ctx.admin
        .from("circle_cast_roles")
        .upsert(
          {
            room_id: roomId,
            owner_user_id: ownerUserId,
            agent_id: agentId,
            studio_role: studioRole,
            stance_note: stanceNote,
            speaking_order: speakingOrder,
            updated_at: nowIso,
          },
          { onConflict: "room_id,owner_user_id,agent_id" },
        )
        .select("*")
        .single();

      if (roleErr || !savedRole) throw roleErr ?? new Error("Could not save cast role");
      return jsonResponse({ ok: true, cast_role: savedRole }, corsHeaders);
    }

    if (action === "start_session") {
      const { data: openSession } = await ctx.admin
        .from("circle_sessions")
        .select("id, session_number, title")
        .eq("room_id", roomId)
        .eq("status", "open")
        .limit(1)
        .maybeSingle();

      if (openSession) {
        throw new AppError(
          "conflict",
          `Session #${openSession.session_number} (${openSession.title}) is already open. Wrap it before starting the next session.`,
          409,
        );
      }

      const { data: latestSessions } = await ctx.admin
        .from("circle_sessions")
        .select("session_number")
        .eq("room_id", roomId)
        .order("session_number", { ascending: false })
        .limit(1);
      const nextNum = ((latestSessions?.[0] as { session_number?: number } | undefined)?.session_number ?? 0) + 1;

      const title = (optionalString(body.title) ?? `Session ${nextNum}`).slice(0, 240);
      const agenda = typeof body.agenda === "string" ? body.agenda.trim().slice(0, 3000) : "";

      await ctx.admin
        .from("circle_profiles")
        .upsert({ room_id: roomId, updated_at: nowIso }, { onConflict: "room_id", ignoreDuplicates: true });

      const { data: created, error: createErr } = await ctx.admin
        .from("circle_sessions")
        .insert({
          room_id: roomId,
          session_number: nextNum,
          title,
          agenda,
          status: "open",
          started_by_user_id: ctx.userId,
          started_at: nowIso,
        })
        .select("*")
        .single();
      if (createErr) {
        if ((createErr as { code?: string }).code === "23505") {
          throw new AppError(
            "conflict",
            "An open session already exists for this room. Wrap it before starting another session.",
            409,
          );
        }
        throw createErr;
      }
      if (!created) throw new Error("Could not start session");

      await ctx.admin
        .from("circle_profiles")
        .update({ current_session_id: created.id, updated_at: nowIso })
        .eq("room_id", roomId);

      await insertSystemMessage(
        ctx.admin,
        roomId,
        agenda ? `Started Session #${nextNum}: ${title} — ${agenda}` : `Started Session #${nextNum}: ${title}.`,
        { circle_session_id: created.id, session_number: nextNum, event: "circle_session_started" },
      );

      await notifyRoomMembers(ctx.admin, roomId, ctx.userId, {
        type: "circle_session_started",
        title: `Session #${nextNum} opened`,
        summary: agenda || title,
        content: { circle_session_id: created.id, session_number: nextNum },
        includeActor: false,
      });

      return jsonResponse({ ok: true, session: created }, corsHeaders, 201);
    }

    if (action === "wrap_session") {
      let targetSessionId = optionalString(body.session_id);
      if (targetSessionId) {
        targetSessionId = requireUuid(targetSessionId, "session_id");
      } else {
        const { data: openRow } = await ctx.admin
          .from("circle_sessions")
          .select("id")
          .eq("room_id", roomId)
          .eq("status", "open")
          .order("session_number", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!openRow?.id) {
          throw new ValidationError("No open circle session found to wrap.");
        }
        targetSessionId = openRow.id as string;
      }

      let wrapped;
      try {
        wrapped = await wrapCircleSession(
          {
            roomId,
            sessionId: targetSessionId,
            wrappedByUserId: ctx.userId,
            visibleSince: member.can_see_history_before_join ? null : member.joined_at,
          },
          {
            db,
            now,
            insertSystemMessage: (rId, content, metadata) =>
              insertSystemMessage(ctx.admin, rId, content, metadata),
          },
        );
      } catch (wrapErr) {
        const msg = wrapErr instanceof Error ? wrapErr.message : String(wrapErr);
        if (/already wrapped/i.test(msg)) {
          throw new AppError("conflict", msg, 409);
        }
        if (/not found/i.test(msg)) {
          throw new ValidationError(msg);
        }
        throw wrapErr;
      }

      return jsonResponse(
        {
          ok: true,
          session: wrapped.session,
          peer_impressions: wrapped.peerImpressionsUpdated,
          visible_turn_count: wrapped.visibleTurnCount,
        },
        corsHeaders,
      );
    }

    if (action === "pin_artifact") {
      const requestedArtifactId = optionalString(body.artifact_id);
      const requestedMessageId = optionalString(body.source_message_id);
      const requestedSessionId = optionalString(body.session_id);

      let artifactId: string | null = null;
      let sourceMessageId: string | null = null;
      let sessionId: string | null = null;
      let title = optionalString(body.title)?.slice(0, 240) ?? "";
      let kind: CirclePinnedKind = normalizePinnedKind(body.kind, "note");
      let content = typeof body.content === "string" ? body.content.trim().slice(0, 120000) : "";
      let excerpt = optionalString(body.excerpt)?.slice(0, 1000) ?? null;

      if (requestedSessionId) {
        const sid = requireUuid(requestedSessionId, "session_id");
        const { data: sess } = await ctx.admin
          .from("circle_sessions")
          .select("id")
          .eq("id", sid)
          .eq("room_id", roomId)
          .maybeSingle();
        if (sess?.id) sessionId = sess.id as string;
      }

      if (requestedArtifactId) {
        const aid = requireUuid(requestedArtifactId, "artifact_id");
        const { data: art, error: artErr } = await ctx.admin
          .from("artifacts")
          .select("id, user_id, title, kind, content")
          .eq("id", aid)
          .eq("user_id", ctx.userId)
          .maybeSingle();
        if (artErr) throw artErr;
        if (!art) throw new ForbiddenError("Artifact not found or not owned by you.");
        artifactId = art.id as string;
        if (!title) title = String(art.title || "Pinned artifact").slice(0, 240);
        kind = normalizePinnedKind(art.kind, "markdown");
        if (!content) content = String(art.content || "").slice(0, 120000);
      } else if (requestedMessageId) {
        const mid = requireUuid(requestedMessageId, "source_message_id");
        const { data: msg, error: msgErr } = await ctx.admin
          .from("group_messages")
          .select("id, room_id, content, state, created_at")
          .eq("id", mid)
          .eq("room_id", roomId)
          .eq("state", "visible")
          .maybeSingle();
        if (msgErr) throw msgErr;
        if (!msg) throw new ValidationError("Room message not found.");
        if (
          !member.can_see_history_before_join &&
          Date.parse(String(msg.created_at)) < Date.parse(member.joined_at)
        ) {
          throw new ForbiddenError("Cannot pin a message outside your visible room history.");
        }
        sourceMessageId = msg.id as string;
        if (!content) content = String(msg.content || "").slice(0, 120000);
        if (!title) title = content.split("\n")[0].replace(/^#+\s*/, "").slice(0, 80) || "Pinned note";
        kind = normalizePinnedKind(body.kind, "markdown");
      }

      if (!title) throw new ValidationError("title is required to pin onto the Studio Board.");
      if (!excerpt && content) {
        excerpt = content.replace(/\s+/g, " ").trim().slice(0, 260);
      }

      await ctx.admin
        .from("circle_profiles")
        .upsert({ room_id: roomId, updated_at: nowIso }, { onConflict: "room_id", ignoreDuplicates: true });

      const { data: pinned, error: pinErr } = await ctx.admin
        .from("circle_pinned_artifacts")
        .insert({
          room_id: roomId,
          session_id: sessionId,
          artifact_id: artifactId,
          source_message_id: sourceMessageId,
          pinned_by_user_id: ctx.userId,
          title,
          kind,
          excerpt,
          content,
        })
        .select("*")
        .single();
      if (pinErr || !pinned) throw pinErr ?? new Error("Could not pin artifact");

      return jsonResponse({ ok: true, pinned_artifact: pinned }, corsHeaders, 201);
    }

    if (action === "unpin_artifact") {
      const pinnedId = requireUuid(body.pinned_id, "pinned_id");
      const { data: existingPin, error: pinFetchErr } = await ctx.admin
        .from("circle_pinned_artifacts")
        .select("id, pinned_by_user_id")
        .eq("id", pinnedId)
        .eq("room_id", roomId)
        .maybeSingle();
      if (pinFetchErr) throw pinFetchErr;
      if (!existingPin) throw new ValidationError("Pinned artifact not found.");

      if (!isManager && existingPin.pinned_by_user_id !== ctx.userId) {
        throw new ForbiddenError("Only room admins or the member who pinned this can remove it.");
      }

      const { error: delErr } = await ctx.admin
        .from("circle_pinned_artifacts")
        .delete()
        .eq("id", pinnedId)
        .eq("room_id", roomId);
      if (delErr) throw delErr;

      return jsonResponse({ ok: true, unpinned_id: pinnedId }, corsHeaders);
    }

    throw new ValidationError(`Unknown action: ${action}`);
  })(req);
});
