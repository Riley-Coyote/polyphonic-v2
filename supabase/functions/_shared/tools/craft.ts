/**
 * Team C Tool Plugin: `propose_craft_project`
 *
 * Allows a companion to propose a bounded Multi-Day Background Craft project.
 * Security invariant: ALWAYS creates the project with `status = 'proposed'`
 * and `next_work_at = NULL`, so ZERO multi-day background tokens are spent
 * until the steward explicitly reviews and approves it in the Craft Workshop.
 */

import {
  CRAFT_KINDS,
  defaultMilestonesForKind,
  normalizeCraftKind,
} from "../craft/policy.ts";
import type { CraftDbClient } from "../craft/types.ts";
import type { ToolPluginDefinition } from "./types.ts";

const MAX_OPEN_CRAFT_PROJECTS_PER_USER = 20;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalUuid(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed.toLowerCase() : null;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export const proposeCraftProjectTool: ToolPluginDefinition = {
  name: "propose_craft_project",
  aliases: ["craft_propose", "propose_background_craft"],
  schema: {
    type: "function",
    function: {
      name: "propose_craft_project",
      description:
        "Propose a bounded multi-day background craft project (research dossier, art study, writing draft, prototype build, or synthesis). Always enters 'proposed' status for explicit steward confirmation before any background steps run.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Concise project title (max 240 chars).",
          },
          brief: {
            type: "string",
            description: "Clear description of the goal, scope, and finished deliverable.",
          },
          kind: {
            type: "string",
            enum: [...CRAFT_KINDS],
            description: "Craft discipline: research, art, writing, build, or synthesis.",
          },
          target_days: {
            type: "integer",
            description: "Planned number of days (1-14, default 3).",
          },
          max_daily_steps: {
            type: "integer",
            description: "Maximum background working steps per UTC day (1-4, default 2).",
          },
          max_total_steps: {
            type: "integer",
            description: "Hard total step budget across the whole project (2-40, default 12).",
          },
          notify_on_milestone: {
            type: "boolean",
            description: "Whether to nudge the steward when each milestone completes (default false).",
          },
          milestones: {
            type: "array",
            description: "Optional ordered list of 2-6 milestones.",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                description: { type: "string" },
              },
              required: ["title"],
            },
          },
        },
        required: ["title", "brief", "kind"],
      },
    },
  },
  promptLine:
    "- propose_craft_project: Propose a bounded multi-day background craft project (enters 'proposed' status awaiting steward approval before spending tokens).",
  promptRule:
    "Use propose_craft_project only when work genuinely benefits from multi-day quiet background craft; never promise background execution has already started before the steward approves the proposal.",
  execute: async (args, ctx) => {
    if (!ctx.userId) {
      return { error: "Missing authenticated user context" };
    }

    const title = typeof args.title === "string" ? args.title.trim().slice(0, 240) : "";
    const brief = typeof args.brief === "string" ? args.brief.trim().slice(0, 8000) : "";
    if (!title || !brief) {
      return { error: "Both title and brief are required to propose a craft project." };
    }

    const db = ctx.supabase as unknown as CraftDbClient;
    const kind = normalizeCraftKind(args.kind);
    const targetDays = clampInt(args.target_days, 1, 14, 3);
    const maxDailySteps = clampInt(args.max_daily_steps, 1, 4, 2);
    const maxTotalSteps = clampInt(args.max_total_steps, 2, 40, Math.min(16, targetDays * maxDailySteps * 2));
    const notifyOnMilestone = args.notify_on_milestone === true;

    const { data: existingRows, error: countErr } = await db
      .from("craft_projects")
      .select("id")
      .eq("user_id", ctx.userId)
      .in("status", ["proposed", "active", "paused", "awaiting_feedback", "budget_paused"])
      .limit(MAX_OPEN_CRAFT_PROJECTS_PER_USER + 1);

    if (countErr) {
      return { error: "Could not check open craft project count." };
    }
    if (Array.isArray(existingRows) && existingRows.length >= MAX_OPEN_CRAFT_PROJECTS_PER_USER) {
      return {
        error: `Craft workshop limit reached (${MAX_OPEN_CRAFT_PROJECTS_PER_USER} open projects). Pause, complete, or cancel an existing project first.`,
      };
    }

    const { data: inserted, error: insertErr } = await db
      .from("craft_projects")
      .insert({
        user_id: ctx.userId,
        agent_id: ctx.agentId || "luca",
        thread_id: optionalUuid(ctx.threadId),
        title,
        brief,
        kind,
        // Hard-coded 'proposed' — steward confirmation is mandatory before background spend.
        status: "proposed",
        target_days: targetDays,
        max_daily_steps: maxDailySteps,
        max_total_steps: maxTotalSteps,
        steps_completed: 0,
        daily_steps_used: 0,
        current_milestone_index: 0,
        working_state: { proposed_from_message_id: ctx.sourceMessageId ?? null },
        next_work_at: null,
        notify_on_milestone: notifyOnMilestone,
        notify_on_complete: true,
      })
      .select("*")
      .single();

    if (insertErr || !inserted) {
      return { error: "Failed to save craft project proposal." };
    }

    const project = inserted as { id: string };
    const rawMilestones = Array.isArray(args.milestones) ? args.milestones : [];
    const cleanedMilestones = rawMilestones
      .filter((m): m is { title: string; description?: string } =>
        Boolean(m && typeof m === "object" && typeof (m as { title?: unknown }).title === "string" && (m as { title: string }).title.trim())
      )
      .slice(0, 8)
      .map((m) => ({
        title: m.title.trim().slice(0, 240),
        description: typeof m.description === "string" ? m.description.trim().slice(0, 1000) : "",
      }));

    const milestonesToInsert = cleanedMilestones.length > 0
      ? cleanedMilestones
      : defaultMilestonesForKind(kind, title);

    await db.from("craft_milestones").insert(
      milestonesToInsert.map((m, idx) => ({
        craft_project_id: project.id,
        user_id: ctx.userId,
        milestone_index: idx,
        title: m.title,
        description: m.description || null,
        status: "pending",
      })),
    );

    await db.from("craft_work_logs").insert({
      craft_project_id: project.id,
      user_id: ctx.userId,
      agent_id: ctx.agentId || "luca",
      step_number: 0,
      milestone_index: 0,
      action_kind: "propose",
      summary: `Proposed multi-day ${kind} project "${title}" (${targetDays}d, ${maxDailySteps}/day, max ${maxTotalSteps} steps). Awaiting steward approval.`,
      tools_used: [],
      status: "completed",
      metadata: { source_message_id: ctx.sourceMessageId ?? null },
    });

    return {
      ok: true,
      craft_project_id: project.id,
      status: "proposed",
      title,
      kind,
      target_days: targetDays,
      max_daily_steps: maxDailySteps,
      max_total_steps: maxTotalSteps,
      milestones_count: milestonesToInsert.length,
      note:
        "Craft project proposal saved in 'proposed' state. No background steps or tokens will run until the steward explicitly approves it in the Craft Workshop.",
    };
  },
};
