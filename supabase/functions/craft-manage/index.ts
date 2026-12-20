/**
 * craft-manage (Wave 1 / Team C)
 *
 * Authenticated user JWT endpoint for managing Multi-Day Background Craft projects.
 *
 * Actions:
 *   - `list`         : list user's craft projects with milestones, recent logs, artifacts, and linked drafts
 *   - `get`          : get full detail for a single user-owned craft project
 *   - `propose`      : create a new craft project in `status = 'proposed'`
 *   - `approve`      : steward confirmation `proposed -> active` (creates thread if needed)
 *   - `pause`        : `active | awaiting_feedback -> paused`
 *   - `resume`       : `paused | awaiting_feedback | budget_paused -> active`
 *   - `steer`        : append steward steering note (and optionally update brief/caps/notifications; auto-resumes `awaiting_feedback`)
 *   - `cancel`       : cancel an open craft project
 *   - `run_step_now` : execute ONE bounded step immediately on an `active` project (never bypasses `proposed -> active`)
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { checkAndIncrement } from "../_shared/dailyQuota.ts";
import { assertUuid, ExternalVaultError } from "../_shared/external-vault/cipher.ts";
import { dispatchProactiveEngagement } from "../_shared/proactive-engagement.ts";
import { executeCraftStep } from "../_shared/craft/engine.ts";
import {
  defaultMilestonesForKind,
  normalizeCraftKind,
} from "../_shared/craft/policy.ts";
import { createCraftSafeToolExecutor } from "../_shared/craft/runtime-tools.ts";
import type {
  CraftDbClient,
  CraftProjectRow,
  CraftWorkingState,
} from "../_shared/craft/types.ts";

const MAX_OPEN_PROJECTS = 25;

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

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeAgentId(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  return raw ? raw.slice(0, 80) : "luca";
}

function asWorkingState(raw: unknown): CraftWorkingState {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return { ...(raw as CraftWorkingState) };
  }
  return {};
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(req, { error: "Sign in required" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !userData.user || userData.user.is_anonymous === true) {
      return json(req, { error: "Sign in required" }, 401);
    }
    const userId = userData.user.id;

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = admin as unknown as CraftDbClient;

    if (action === "list") {
      let query = admin
        .from("craft_projects")
        .select("*")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false });

      if (typeof body?.agent_id === "string" && body.agent_id.trim()) {
        query = query.eq("agent_id", body.agent_id.trim());
      }
      if (typeof body?.status === "string" && body.status.trim()) {
        query = query.eq("status", body.status.trim());
      }
      if (typeof body?.project_id === "string" && body.project_id.trim()) {
        query = query.eq("project_id", assertUuid(body.project_id.trim()));
      }

      const rawLimit = clampInt(body?.limit, 1, 50, 30);
      const { data: projectsData, error: listErr } = await query.limit(rawLimit);
      if (listErr) return json(req, { error: "Could not load craft projects" }, 503);

      const projects = (projectsData ?? []) as CraftProjectRow[];
      const projectIds = projects.map((p) => p.id);

      if (projectIds.length === 0) {
        return json(req, {
          ok: true,
          projects: [],
          milestonesByProject: {},
          logsByProject: {},
          artifactsByProject: {},
          draftsByProject: {},
        });
      }

      const [milestonesRes, logsRes, draftsRes] = await Promise.all([
        admin
          .from("craft_milestones")
          .select("*")
          .eq("user_id", userId)
          .in("craft_project_id", projectIds)
          .order("milestone_index", { ascending: true }),
        admin
          .from("craft_work_logs")
          .select("*")
          .eq("user_id", userId)
          .in("craft_project_id", projectIds)
          .order("created_at", { ascending: false })
          .limit(120),
        admin
          .from("external_drafts")
          .select("*")
          .eq("user_id", userId)
          .eq("status", "pending")
          .not("payload->>craft_project_id", "is", null)
          .order("created_at", { ascending: false })
          .limit(60),
      ]);

      const milestonesByProject: Record<string, unknown[]> = {};
      const artifactIdToProjects = new Map<string, string[]>();
      for (const m of (milestonesRes.data ?? []) as Array<{ craft_project_id: string; artifact_id?: string | null }>) {
        if (!milestonesByProject[m.craft_project_id]) milestonesByProject[m.craft_project_id] = [];
        milestonesByProject[m.craft_project_id].push(m);
        if (m.artifact_id) {
          const list = artifactIdToProjects.get(m.artifact_id) ?? [];
          list.push(m.craft_project_id);
          artifactIdToProjects.set(m.artifact_id, list);
        }
      }

      const logsByProject: Record<string, unknown[]> = {};
      for (const log of (logsRes.data ?? []) as Array<{ craft_project_id: string; artifact_id?: string | null }>) {
        if (!logsByProject[log.craft_project_id]) logsByProject[log.craft_project_id] = [];
        if (logsByProject[log.craft_project_id].length < 12) {
          logsByProject[log.craft_project_id].push(log);
        }
        if (log.artifact_id) {
          const list = artifactIdToProjects.get(log.artifact_id) ?? [];
          if (!list.includes(log.craft_project_id)) list.push(log.craft_project_id);
          artifactIdToProjects.set(log.artifact_id, list);
        }
      }

      for (const proj of projects) {
        const state = asWorkingState(proj.working_state);
        const ids = Array.isArray(state.delivered_artifact_ids) ? state.delivered_artifact_ids : [];
        for (const aid of ids) {
          if (typeof aid === "string") {
            const list = artifactIdToProjects.get(aid) ?? [];
            if (!list.includes(proj.id)) list.push(proj.id);
            artifactIdToProjects.set(aid, list);
          }
        }
      }

      const artifactsByProject: Record<string, unknown[]> = {};
      const allArtifactIds = [...artifactIdToProjects.keys()];
      if (allArtifactIds.length > 0) {
        const { data: artRows } = await admin
          .from("artifacts")
          .select("id, title, kind, version, created_at, content")
          .eq("user_id", userId)
          .in("id", allArtifactIds)
          .order("created_at", { ascending: false });
        for (const art of (artRows ?? []) as Array<{ id: string }>) {
          for (const pid of artifactIdToProjects.get(art.id) ?? []) {
            if (!artifactsByProject[pid]) artifactsByProject[pid] = [];
            artifactsByProject[pid].push(art);
          }
        }
      }

      const draftsByProject: Record<string, unknown[]> = {};
      const projectIdSet = new Set(projectIds);
      for (const draft of (draftsRes.data ?? []) as Array<{ payload?: Record<string, unknown> }>) {
        const pid = typeof draft.payload?.craft_project_id === "string" ? draft.payload.craft_project_id : null;
        if (pid && projectIdSet.has(pid)) {
          if (!draftsByProject[pid]) draftsByProject[pid] = [];
          draftsByProject[pid].push(draft);
        }
      }

      return json(req, {
        ok: true,
        projects,
        milestonesByProject,
        logsByProject,
        artifactsByProject,
        draftsByProject,
      });
    }

    if (action === "propose") {
      const title = typeof body?.title === "string" ? body.title.trim().slice(0, 240) : "";
      const brief = typeof body?.brief === "string" ? body.brief.trim().slice(0, 8000) : "";
      if (!title || !brief) {
        return json(req, { error: "title and brief are required" }, 400);
      }

      const { data: openRows } = await admin
        .from("craft_projects")
        .select("id")
        .eq("user_id", userId)
        .in("status", ["proposed", "active", "paused", "awaiting_feedback", "budget_paused"])
        .limit(MAX_OPEN_PROJECTS + 1);
      if (Array.isArray(openRows) && openRows.length >= MAX_OPEN_PROJECTS) {
        return json(req, { error: `You can keep up to ${MAX_OPEN_PROJECTS} open craft projects at a time.` }, 409);
      }

      const kind = normalizeCraftKind(body?.kind);
      const agentId = normalizeAgentId(body?.agent_id);
      const targetDays = clampInt(body?.target_days, 1, 30, 3);
      const maxDailySteps = clampInt(body?.max_daily_steps, 1, 8, 2);
      const maxTotalSteps = clampInt(body?.max_total_steps, 1, 120, 16);
      const notifyOnMilestone = body?.notify_on_milestone === true;
      const notifyOnComplete = body?.notify_on_complete !== false;
      const threadId = typeof body?.thread_id === "string" && body.thread_id.trim()
        ? assertUuid(body.thread_id.trim())
        : null;
      const projectId = typeof body?.project_id === "string" && body.project_id.trim()
        ? assertUuid(body.project_id.trim())
        : null;

      // Verify ownership of caller-supplied thread_id / project_id before service-role insert
      if (threadId) {
        const { data: ownedThread, error: threadErr } = await admin
          .from("threads")
          .select("id")
          .eq("id", threadId)
          .eq("user_id", userId)
          .maybeSingle();
        if (threadErr) return json(req, { error: "Could not verify thread ownership" }, 503);
        if (!ownedThread) return json(req, { error: "Thread not found or not owned by you" }, 403);
      }
      if (projectId) {
        const { data: ownedProject, error: projErr } = await admin
          .from("projects")
          .select("id")
          .eq("id", projectId)
          .eq("user_id", userId)
          .maybeSingle();
        if (projErr) return json(req, { error: "Could not verify project ownership" }, 503);
        if (!ownedProject) return json(req, { error: "Project not found or not owned by you" }, 403);
      }

      const { data: inserted, error: insertErr } = await admin
        .from("craft_projects")
        .insert({
          user_id: userId,
          agent_id: agentId,
          thread_id: threadId,
          project_id: projectId,
          title,
          brief,
          kind,
          status: "proposed",
          target_days: targetDays,
          max_daily_steps: maxDailySteps,
          max_total_steps: maxTotalSteps,
          steps_completed: 0,
          daily_steps_used: 0,
          current_milestone_index: 0,
          working_state: {},
          next_work_at: null,
          notify_on_milestone: notifyOnMilestone,
          notify_on_complete: notifyOnComplete,
        })
        .select("*")
        .single();

      if (insertErr || !inserted) {
        return json(req, { error: "Could not create craft proposal" }, 500);
      }

      const rawMilestones = Array.isArray(body?.milestones) ? body.milestones : [];
      const cleanedMilestones = rawMilestones
        .map((m) => {
          if (typeof m === "string" && m.trim()) {
            return { title: m.trim().slice(0, 240), description: "" };
          }
          if (m && typeof m === "object" && typeof (m as { title?: unknown }).title === "string") {
            const t = (m as { title: string }).title.trim();
            if (!t) return null;
            return {
              title: t.slice(0, 240),
              description: typeof (m as { description?: unknown }).description === "string"
                ? (m as { description: string }).description.trim().slice(0, 1000)
                : "",
            };
          }
          return null;
        })
        .filter((m): m is { title: string; description: string } => Boolean(m))
        .slice(0, 8);

      const milestonesToCreate = cleanedMilestones.length > 0
        ? cleanedMilestones
        : defaultMilestonesForKind(kind, title);

      const { data: milestones } = await admin
        .from("craft_milestones")
        .insert(
          milestonesToCreate.map((m, idx) => ({
            craft_project_id: inserted.id,
            user_id: userId,
            milestone_index: idx,
            title: m.title,
            description: m.description || null,
            status: "pending",
          })),
        )
        .select("*")
        .order("milestone_index", { ascending: true });

      await admin.from("craft_work_logs").insert({
        craft_project_id: inserted.id,
        user_id: userId,
        agent_id: agentId,
        step_number: 0,
        milestone_index: 0,
        action_kind: "propose",
        summary: `Created craft proposal "${title}" awaiting steward confirmation.`,
        tools_used: [],
        status: "completed",
      });

      return json(req, { ok: true, project: inserted, milestones: milestones ?? [] }, 201);
    }

    const rawProjectId = typeof body?.craft_project_id === "string"
      ? body.craft_project_id.trim()
      : typeof body?.id === "string"
        ? body.id.trim()
        : "";
    if (!rawProjectId) {
      return json(req, { error: "craft_project_id is required" }, 400);
    }
    const craftProjectId = assertUuid(rawProjectId);

    const { data: existing, error: fetchErr } = await admin
      .from("craft_projects")
      .select("*")
      .eq("id", craftProjectId)
      .eq("user_id", userId)
      .maybeSingle();

    if (fetchErr) return json(req, { error: "Could not load craft project" }, 503);
    if (!existing) return json(req, { error: "Craft project not found" }, 404);
    const project = existing as CraftProjectRow;

    if (action === "get") {
      const [milestonesRes, logsRes, draftsRes] = await Promise.all([
        admin
          .from("craft_milestones")
          .select("*")
          .eq("craft_project_id", craftProjectId)
          .eq("user_id", userId)
          .order("milestone_index", { ascending: true }),
        admin
          .from("craft_work_logs")
          .select("*")
          .eq("craft_project_id", craftProjectId)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(40),
        admin
          .from("external_drafts")
          .select("*")
          .eq("user_id", userId)
          .eq("payload->>craft_project_id", craftProjectId)
          .order("created_at", { ascending: false })
          .limit(30),
      ]);

      const state = asWorkingState(project.working_state);
      const artifactIds = new Set<string>(
        Array.isArray(state.delivered_artifact_ids)
          ? state.delivered_artifact_ids.filter((id): id is string => typeof id === "string")
          : [],
      );
      for (const m of (milestonesRes.data ?? []) as Array<{ artifact_id?: string | null }>) {
        if (m.artifact_id) artifactIds.add(m.artifact_id);
      }
      for (const l of (logsRes.data ?? []) as Array<{ artifact_id?: string | null }>) {
        if (l.artifact_id) artifactIds.add(l.artifact_id);
      }

      const artifacts = artifactIds.size > 0
        ? ((await admin
          .from("artifacts")
          .select("id, title, kind, version, parent_artifact_id, content, created_at")
          .eq("user_id", userId)
          .in("id", [...artifactIds])
          .order("created_at", { ascending: false })).data ?? [])
        : [];

      const externalDrafts = ((draftsRes.data ?? []) as Array<{ payload?: Record<string, unknown> }>)
        .filter((d) => d.payload?.craft_project_id === craftProjectId);

      return json(req, {
        ok: true,
        project,
        milestones: milestonesRes.data ?? [],
        logs: logsRes.data ?? [],
        artifacts,
        external_drafts: externalDrafts,
      });
    }

    const nowIso = new Date().toISOString();

    if (action === "approve") {
      if (project.status !== "proposed") {
        return json(req, { error: `Only proposed craft projects can be approved (currently ${project.status}).` }, 409);
      }

      // Claim the proposed -> active transition atomically BEFORE creating any backing thread
      // so concurrent approve calls cannot orphan threads.
      const { data: transitioned, error: updErr } = await admin
        .from("craft_projects")
        .update({
          status: "active",
          next_work_at: nowIso,
          lease_until: null,
          updated_at: nowIso,
        })
        .eq("id", craftProjectId)
        .eq("user_id", userId)
        .eq("status", "proposed")
        .select("*")
        .maybeSingle();
      if (updErr) return json(req, { error: "Could not approve craft project" }, 500);
      if (!transitioned) return json(req, { error: "Craft project was already approved or changed concurrently." }, 409);

      let updated = transitioned as CraftProjectRow;
      if (!updated.thread_id) {
        const effectiveAgentId = project.agent_id || "luca";
        const { data: thread } = await admin
          .from("threads")
          .insert({
            user_id: userId,
            agent_id: effectiveAgentId,
            primary_agent_id: effectiveAgentId,
            participating_agent_ids: [effectiveAgentId],
            project_id: project.project_id ?? null,
            title: `Craft: ${project.title}`.slice(0, 140),
          })
          .select("id")
          .single();
        if (thread?.id) {
          const { data: withThread } = await admin
            .from("craft_projects")
            .update({ thread_id: thread.id, updated_at: nowIso })
            .eq("id", craftProjectId)
            .eq("user_id", userId)
            .select("*")
            .maybeSingle();
          if (withThread) updated = withThread as CraftProjectRow;
        }
      }

      await admin
        .from("craft_milestones")
        .update({ status: "in_progress", updated_at: nowIso })
        .eq("craft_project_id", craftProjectId)
        .eq("user_id", userId)
        .eq("milestone_index", project.current_milestone_index)
        .eq("status", "pending");

      await admin.from("craft_work_logs").insert({
        craft_project_id: craftProjectId,
        user_id: userId,
        agent_id: project.agent_id,
        step_number: project.steps_completed,
        milestone_index: project.current_milestone_index,
        action_kind: "approve",
        summary: `Steward approved "${project.title}" for bounded multi-day craft.`,
        tools_used: [],
        status: "completed",
      });

      return json(req, { ok: true, project: updated });
    }

    if (action === "pause") {
      if (!["active", "awaiting_feedback"].includes(project.status)) {
        return json(req, { error: `Cannot pause a craft project in status ${project.status}.` }, 409);
      }
      const { data: updated, error: updErr } = await admin
        .from("craft_projects")
        .update({
          status: "paused",
          next_work_at: null,
          lease_until: null,
          updated_at: nowIso,
        })
        .eq("id", craftProjectId)
        .eq("user_id", userId)
        .select("*")
        .single();
      if (updErr || !updated) return json(req, { error: "Could not pause craft project" }, 500);

      await admin.from("craft_work_logs").insert({
        craft_project_id: craftProjectId,
        user_id: userId,
        agent_id: project.agent_id,
        step_number: project.steps_completed,
        milestone_index: project.current_milestone_index,
        action_kind: "pause",
        summary: "Paused by steward.",
        tools_used: [],
        status: "completed",
      });

      return json(req, { ok: true, project: updated });
    }

    if (action === "resume") {
      if (!["paused", "awaiting_feedback", "budget_paused"].includes(project.status)) {
        return json(req, { error: `Cannot resume a craft project in status ${project.status}.` }, 409);
      }
      const extraSteps = project.status === "budget_paused"
        ? clampInt(body?.extra_steps, 2, 40, 6)
        : 0;
      const nextMaxTotal = Math.min(120, project.max_total_steps + extraSteps);
      if (nextMaxTotal <= project.steps_completed) {
        return json(
          req,
          { error: "This craft project has reached the maximum 120-step ceiling." },
          409,
        );
      }

      const { data: updated, error: updErr } = await admin
        .from("craft_projects")
        .update({
          status: "active",
          max_total_steps: nextMaxTotal,
          next_work_at: nowIso,
          lease_until: null,
          updated_at: nowIso,
        })
        .eq("id", craftProjectId)
        .eq("user_id", userId)
        .select("*")
        .single();
      if (updErr || !updated) return json(req, { error: "Could not resume craft project" }, 500);

      await admin.from("craft_work_logs").insert({
        craft_project_id: craftProjectId,
        user_id: userId,
        agent_id: project.agent_id,
        step_number: project.steps_completed,
        milestone_index: project.current_milestone_index,
        action_kind: "resume",
        summary: extraSteps > 0
          ? `Resumed by steward (+${extraSteps} steps added; budget now ${nextMaxTotal}).`
          : "Resumed by steward.",
        tools_used: [],
        status: "completed",
      });

      return json(req, { ok: true, project: updated });
    }

    if (action === "steer") {
      if (["completed", "cancelled"].includes(project.status)) {
        return json(req, { error: `Cannot steer a ${project.status} craft project.` }, 409);
      }

      const note = typeof body?.note === "string" ? body.note.trim().slice(0, 2000) : "";
      const nextBrief = typeof body?.brief === "string" && body.brief.trim()
        ? body.brief.trim().slice(0, 8000)
        : project.brief;
      const state = asWorkingState(project.working_state);
      const notes = Array.isArray(state.steering_notes) ? [...state.steering_notes] : [];
      if (note) {
        notes.push({ note, at: nowIso });
        state.steering_notes = notes.slice(-20);
      }
      state.feedback_question = null;

      const patch: Record<string, unknown> = {
        brief: nextBrief,
        working_state: state,
        updated_at: nowIso,
      };
      if (typeof body?.notify_on_milestone === "boolean") {
        patch.notify_on_milestone = body.notify_on_milestone;
      }
      if (typeof body?.notify_on_complete === "boolean") {
        patch.notify_on_complete = body.notify_on_complete;
      }
      if (body?.max_daily_steps !== undefined) {
        patch.max_daily_steps = clampInt(body.max_daily_steps, 1, 8, project.max_daily_steps);
      }
      if (body?.max_total_steps !== undefined) {
        patch.max_total_steps = clampInt(body.max_total_steps, Math.max(1, project.steps_completed), 120, project.max_total_steps);
      }
      if (project.status === "awaiting_feedback") {
        patch.status = "active";
        patch.next_work_at = nowIso;
      }

      const { data: updated, error: updErr } = await admin
        .from("craft_projects")
        .update(patch)
        .eq("id", craftProjectId)
        .eq("user_id", userId)
        .select("*")
        .single();
      if (updErr || !updated) return json(req, { error: "Could not save steering update" }, 500);

      await admin.from("craft_work_logs").insert({
        craft_project_id: craftProjectId,
        user_id: userId,
        agent_id: project.agent_id,
        step_number: project.steps_completed,
        milestone_index: project.current_milestone_index,
        action_kind: "steer",
        summary: note || "Updated craft brief and settings.",
        tools_used: [],
        status: "completed",
      });

      return json(req, { ok: true, project: updated });
    }

    if (action === "cancel") {
      if (project.status === "cancelled") {
        return json(req, { ok: true, project });
      }
      const { data: updated, error: updErr } = await admin
        .from("craft_projects")
        .update({
          status: "cancelled",
          next_work_at: null,
          lease_until: null,
          updated_at: nowIso,
        })
        .eq("id", craftProjectId)
        .eq("user_id", userId)
        .select("*")
        .single();
      if (updErr || !updated) return json(req, { error: "Could not cancel craft project" }, 500);

      await admin.from("craft_work_logs").insert({
        craft_project_id: craftProjectId,
        user_id: userId,
        agent_id: project.agent_id,
        step_number: project.steps_completed,
        milestone_index: project.current_milestone_index,
        action_kind: "cancel",
        summary: "Cancelled by steward.",
        tools_used: [],
        status: "completed",
      });

      return json(req, { ok: true, project: updated });
    }

    if (action === "run_step_now") {
      if (project.status === "proposed") {
        return json(req, { error: "Approve this craft proposal before running a step." }, 409);
      }
      if (project.status !== "active") {
        return json(req, { error: `Craft project must be active to run a step (currently ${project.status}).` }, 409);
      }

      if (project.lease_until && Date.parse(project.lease_until) > Date.now()) {
        return json(req, { error: "A step is already running for this craft project." }, 409);
      }

      const leaseIso = new Date(Date.now() + 15 * 60_000).toISOString();
      const { data: leased } = await admin
        .from("craft_projects")
        .update({ lease_until: leaseIso, updated_at: nowIso })
        .eq("id", craftProjectId)
        .eq("user_id", userId)
        .eq("status", "active")
        .or(`lease_until.is.null,lease_until.lte.${nowIso}`)
        .select("*")
        .maybeSingle();

      if (!leased) {
        return json(req, { error: "Could not acquire step lease; try again shortly." }, 409);
      }

      const safeToolExecutor = createCraftSafeToolExecutor(supabaseUrl, serviceRoleKey);
      let outcome;
      try {
        outcome = await executeCraftStep(leased as CraftProjectRow, {
          db,
          trigger: "manual",
          checkDailyQuota: async (uid) => {
            await checkAndIncrement(uid, "byok-chat-message", 500);
          },
          executeSafeTool: safeToolExecutor,
          dispatchNotification: (payload) =>
            dispatchProactiveEngagement(admin, supabaseUrl, serviceRoleKey, payload),
        });
      } catch (stepErr) {
        await admin
          .from("craft_projects")
          .update({ lease_until: null, updated_at: new Date().toISOString() })
          .eq("id", craftProjectId)
          .eq("user_id", userId);
        throw stepErr;
      }

      const { data: refreshed } = await admin
        .from("craft_projects")
        .select("*")
        .eq("id", craftProjectId)
        .eq("user_id", userId)
        .maybeSingle();

      return json(req, {
        ok: outcome.ok,
        outcome,
        project: refreshed ?? project,
      }, outcome.ok || outcome.skipped ? 200 : 500);
    }

    return json(req, { error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[craft-manage] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
