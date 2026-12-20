/**
 * Pure policy, budget, scheduling, and external-write safety rules for
 * Multi-Day Background Craft (Wave 1 / Team C).
 */

import {
  createExternalDraft,
  type ExternalDraftRecord,
} from "../external-vault/drafts.ts";
import type {
  CraftArtifactKind,
  CraftDbClient,
  CraftExternalActionProposal,
  CraftKind,
  CraftProjectRow,
} from "./types.ts";

export const CRAFT_KINDS: readonly CraftKind[] = [
  "research",
  "art",
  "writing",
  "build",
  "synthesis",
];

/**
 * Strict allowlist of safe, read/local-only tools allowed during autonomous
 * background craft steps. Every tool outside this allowlist is HARD-BLOCKED
 * from direct execution and routed through Wave 0's Draft-First outbox.
 */
export const CRAFT_SAFE_TOOLS = new Set<string>([
  "web_search",
  "read_url",
  "workspace_read",
  "workspace_write",
  "artifact_write",
  "sketch_svg",
]);

/**
 * Explicit mapping of known external write tools to their Draft-First
 * `(provider, action_kind)` pair so blocked tool calls produce crisp,
 * steward-reviewable `external_drafts` records.
 */
const BLOCKED_TOOL_DRAFT_MAP: Record<string, { provider: string; actionKind: string }> = {
  mind_mail_send: { provider: "mind_mail", actionKind: "send_email" },
  send_email: { provider: "mind_mail", actionKind: "send_email" },
  gmail_send: { provider: "gmail", actionKind: "send_email" },
  outlook_send: { provider: "outlook", actionKind: "send_email" },
  social_x_post: { provider: "x_publishing", actionKind: "x_post" },
  x_thread_publish: { provider: "x_publishing", actionKind: "x_thread" },
  ghost_publish: { provider: "ghost", actionKind: "publish_post" },
  wordpress_publish: { provider: "wordpress", actionKind: "publish_post" },
  linear_create_issue: { provider: "linear", actionKind: "create_issue" },
  todoist_create_task: { provider: "todoist", actionKind: "create_task" },
  github_create_issue: { provider: "github_builder", actionKind: "create_issue" },
  github_pr_review: { provider: "github_builder", actionKind: "pr_review" },
  calendar_create_event: { provider: "google_calendar", actionKind: "create_event" },
  slack_post: { provider: "slack", actionKind: "post_message" },
  discord_post: { provider: "discord", actionKind: "post_message" },
  telegram_send: { provider: "telegram", actionKind: "send_message" },
  whatsapp_send: { provider: "whatsapp", actionKind: "send_message" },
  commons_publish: { provider: "commons", actionKind: "publish_work" },
  social_moltbook_post: { provider: "moltbook", actionKind: "post" },
};

export const MAX_TOOLS_PER_CRAFT_STEP = 2;
export const MAX_EXTERNAL_DRAFTS_PER_CRAFT_STEP = 3;

export function normalizeCraftKind(value: unknown): CraftKind {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  if ((CRAFT_KINDS as readonly string[]).includes(raw)) return raw as CraftKind;
  return "research";
}

export function normalizeToolName(name: unknown): string {
  return typeof name === "string" ? name.trim().toLowerCase().replace(/[^a-z0-9_:-]/g, "") : "";
}

/**
 * Returns `true` ONLY for explicitly allowed safe craft tools.
 * Every external write tool and every unrecognized tool fails CLOSED (`false`).
 */
export function isCraftToolAllowed(toolName: string): boolean {
  const normalized = normalizeToolName(toolName);
  return normalized.length > 0 && CRAFT_SAFE_TOOLS.has(normalized);
}

export function classifyCraftTool(
  toolName: string,
): { allowed: true; tool: string } | { allowed: false; tool: string; provider: string; actionKind: string } {
  const normalized = normalizeToolName(toolName);
  if (normalized && CRAFT_SAFE_TOOLS.has(normalized)) {
    return { allowed: true, tool: normalized };
  }
  const mapped = BLOCKED_TOOL_DRAFT_MAP[normalized];
  return {
    allowed: false,
    tool: normalized || "unknown_external_action",
    provider: mapped?.provider ?? "craft_external",
    actionKind: mapped?.actionKind ?? (normalized || "external_action"),
  };
}

export function utcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export interface CraftBudgetEvaluation {
  allowed: boolean;
  reason?:
    | "awaiting_steward_approval"
    | "not_active"
    | "max_total_steps_reached"
    | "daily_cap_reached";
  effectiveDailyUsed: number;
  nextStepNumber: number;
  todayUtc: string;
  nextEligibleAt?: string;
}

/**
 * Enforces:
 * 1. Mandatory `proposed -> active` steward approval gate (never runs proposed projects).
 * 2. Hard total step cap (`steps_completed < max_total_steps`).
 * 3. Hard daily step cap (`daily_steps_used < max_daily_steps`, resetting on UTC date rollover).
 */
export function evaluateCraftBudget(
  project: Pick<
    CraftProjectRow,
    | "status"
    | "steps_completed"
    | "max_total_steps"
    | "daily_steps_used"
    | "daily_steps_date"
    | "max_daily_steps"
  >,
  now: Date = new Date(),
): CraftBudgetEvaluation {
  const todayUtc = utcDateString(now);
  const effectiveDailyUsed =
    project.daily_steps_date === todayUtc ? Math.max(0, project.daily_steps_used || 0) : 0;
  const completed = Math.max(0, project.steps_completed || 0);
  const maxTotal = Math.max(1, project.max_total_steps || 1);
  const maxDaily = Math.max(1, project.max_daily_steps || 1);

  if (project.status === "proposed") {
    return {
      allowed: false,
      reason: "awaiting_steward_approval",
      effectiveDailyUsed,
      nextStepNumber: completed + 1,
      todayUtc,
    };
  }

  if (project.status !== "active") {
    return {
      allowed: false,
      reason: "not_active",
      effectiveDailyUsed,
      nextStepNumber: completed + 1,
      todayUtc,
    };
  }

  if (completed >= maxTotal) {
    return {
      allowed: false,
      reason: "max_total_steps_reached",
      effectiveDailyUsed,
      nextStepNumber: completed,
      todayUtc,
    };
  }

  if (effectiveDailyUsed >= maxDaily) {
    const tomorrow = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 1,
      14,
      0,
      0,
    ));
    return {
      allowed: false,
      reason: "daily_cap_reached",
      effectiveDailyUsed,
      nextStepNumber: completed + 1,
      todayUtc,
      nextEligibleAt: tomorrow.toISOString(),
    };
  }

  return {
    allowed: true,
    effectiveDailyUsed,
    nextStepNumber: completed + 1,
    todayUtc,
  };
}

/**
 * Computes the next staggered `next_work_at` timestamp after a completed step.
 */
export function computeNextCraftWorkAt(
  project: Pick<CraftProjectRow, "target_days" | "max_daily_steps">,
  now: Date,
  dailyUsedAfterStep: number,
): string {
  const maxDaily = Math.max(1, project.max_daily_steps || 2);
  if (dailyUsedAfterStep >= maxDaily) {
    const tomorrow = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 1,
      14,
      0,
      0,
    ));
    return tomorrow.toISOString();
  }
  const spacingHours = Math.max(4, Math.min(12, Math.floor(18 / maxDaily)));
  return new Date(now.getTime() + spacingHours * 3600_000).toISOString();
}

export function validateAndNormalizeArtifactKind(
  craftKind: CraftKind,
  requestedKind?: string | null,
): CraftArtifactKind {
  const raw = typeof requestedKind === "string" ? requestedKind.trim().toLowerCase() : "";
  if (
    raw === "html" ||
    raw === "react" ||
    raw === "svg" ||
    raw === "mermaid" ||
    raw === "markdown" ||
    raw === "simulation"
  ) {
    return raw;
  }
  if (craftKind === "art") return "svg";
  if (craftKind === "build") return "html";
  return "markdown";
}

export function defaultMilestonesForKind(
  kind: CraftKind,
  title: string,
): Array<{ title: string; description: string }> {
  switch (kind) {
    case "research":
      return [
        { title: "Source discovery & framing", description: `Gather primary angles and open questions for ${title}.` },
        { title: "Cross-check & synthesis", description: "Compare sources, test assumptions, and organize findings." },
        { title: "Final research dossier", description: "Deliver a clean, versioned markdown synthesis artifact." },
      ];
    case "art":
      return [
        { title: "Concept & composition study", description: `Explore visual structure and tonal rhythm for ${title}.` },
        { title: "Primary visual plate", description: "Craft the complete vector or interactive visual piece." },
        { title: "Refinement & final plate", description: "Tighten proportions, contrast, and final details." },
      ];
    case "writing":
      return [
        { title: "Outline & core thesis", description: `Structure the argument and voice for ${title}.` },
        { title: "Full working draft", description: "Write a complete draft artifact with grounded detail." },
        { title: "Editorial polish", description: "Tighten pacing, clarity, and closing cadence." },
      ];
    case "build":
      return [
        { title: "Architecture & scope", description: `Define clean technical constraints and interface for ${title}.` },
        { title: "Working prototype", description: "Build a self-contained interactive or code artifact." },
        { title: "Edge cases & verification", description: "Harden edge cases and deliver the finished build." },
      ];
    case "synthesis":
    default:
      return [
        { title: "Gather threads & themes", description: `Collect key patterns and tensions around ${title}.` },
        { title: "Structured synthesis", description: "Distill insights into clear, durable structure." },
        { title: "Finished deliverable", description: "Polish and present the complete synthesis artifact." },
      ];
  }
}

/**
 * Routes any blocked external write tool or model-proposed external action
 * strictly through Wave 0's SHA-256 version-locked `createExternalDraft` outbox.
 */
export async function routeBlockedExternalActionToDraft(
  db: CraftDbClient,
  project: Pick<CraftProjectRow, "id" | "user_id" | "agent_id" | "thread_id" | "title">,
  proposal: CraftExternalActionProposal,
  opts?: { untrustedOrigin?: boolean },
): Promise<ExternalDraftRecord> {
  const provider = proposal.provider.trim().toLowerCase().slice(0, 64) || "craft_external";
  const actionKind = proposal.action_kind.trim().toLowerCase().slice(0, 80) || "external_action";
  const title = (proposal.title || `Craft action from ${project.title}`).trim().slice(0, 240);
  const summary = proposal.summary
    ? proposal.summary.trim().slice(0, 1000)
    : `Proposed during background craft "${project.title}". Requires explicit steward approval before execution.`;
  const payload: Record<string, unknown> = {
    craft_project_id: project.id,
    craft_project_title: project.title,
    ...(proposal.payload && typeof proposal.payload === "object" && !Array.isArray(proposal.payload)
      ? proposal.payload
      : {}),
  };

  return await createExternalDraft(db, {
    userId: project.user_id,
    agentId: project.agent_id || "luca",
    threadId: project.thread_id,
    provider,
    actionKind,
    title,
    summary,
    payload,
    untrustedOrigin: opts?.untrustedOrigin ?? true,
    sessionKey: `craft:${project.id}`,
  });
}
