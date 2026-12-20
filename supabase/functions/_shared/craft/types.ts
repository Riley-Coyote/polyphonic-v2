/**
 * Shared types for Multi-Day Background Craft (Wave 1 / Team C).
 * Zero Deno-only imports so these modules run cleanly in both Deno Edge Functions
 * and Vitest unit tests.
 */

import type { DraftDbClient, ExternalDraftRecord } from "../external-vault/drafts.ts";
import type { MemoryLocationClient } from "../memory-location.ts";
import type { TaintDbClient } from "../untrusted-input.ts";

export type CraftKind = "research" | "art" | "writing" | "build" | "synthesis";

export type CraftStatus =
  | "proposed"
  | "active"
  | "paused"
  | "awaiting_feedback"
  | "completed"
  | "cancelled"
  | "budget_paused";

export type CraftMilestoneStatus = "pending" | "in_progress" | "completed" | "skipped";

export type CraftWorkLogStatus =
  | "completed"
  | "skipped"
  | "awaiting_feedback"
  | "budget_paused"
  | "error";

export type CraftArtifactKind =
  | "html"
  | "react"
  | "svg"
  | "mermaid"
  | "markdown"
  | "simulation";

export interface CraftSteeringNote {
  note: string;
  at: string;
}

export interface CraftWorkingState {
  notes?: string;
  steering_notes?: CraftSteeringNote[];
  latest_artifact_id?: string | null;
  latest_artifact_version?: number;
  delivered_artifact_ids?: string[];
  feedback_question?: string | null;
  pending_notification?: {
    severity: "notable" | "important";
    title: string;
    summary: string;
    reason: string;
    queued_at: string;
  } | null;
  [key: string]: unknown;
}

export interface CraftProjectRow {
  id: string;
  user_id: string;
  agent_id: string;
  thread_id: string | null;
  project_id: string | null;
  title: string;
  brief: string;
  kind: CraftKind;
  status: CraftStatus;
  target_days: number;
  max_daily_steps: number;
  max_total_steps: number;
  steps_completed: number;
  daily_steps_used: number;
  daily_steps_date: string | null;
  current_milestone_index: number;
  working_state: CraftWorkingState;
  next_work_at: string | null;
  notify_on_milestone: boolean;
  notify_on_complete: boolean;
  lease_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface CraftMilestoneRow {
  id: string;
  craft_project_id: string;
  user_id: string;
  milestone_index: number;
  title: string;
  description: string | null;
  status: CraftMilestoneStatus;
  artifact_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CraftWorkLogRow {
  id: string;
  craft_project_id: string;
  user_id: string;
  agent_id: string;
  step_number: number;
  milestone_index: number;
  action_kind: string;
  summary: string;
  tools_used: string[];
  artifact_id: string | null;
  external_draft_id: string | null;
  status: CraftWorkLogStatus;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface CraftToolRequest {
  tool: string;
  args?: Record<string, unknown>;
}

export interface CraftExternalActionProposal {
  provider: string;
  action_kind: string;
  title: string;
  summary?: string | null;
  payload?: Record<string, unknown>;
}

export interface CraftModelStepPlan {
  step_summary: string;
  tool_requests?: CraftToolRequest[];
  artifact?: {
    kind?: string;
    title?: string;
    content: string;
  } | null;
  proposed_external_actions?: CraftExternalActionProposal[];
  milestone_completed?: boolean;
  needs_feedback?: boolean;
  feedback_question?: string | null;
  project_completed?: boolean;
  working_notes?: string;
}

export interface CraftQueryResult {
  data: unknown;
  error: unknown;
}

export interface CraftQuery extends PromiseLike<CraftQueryResult> {
  select(columns?: string): CraftQuery;
  insert(value: Record<string, unknown> | Record<string, unknown>[]): CraftQuery;
  update(value: Record<string, unknown>): CraftQuery;
  delete(): CraftQuery;
  eq(column: string, value: unknown): CraftQuery;
  in(column: string, values: unknown[]): CraftQuery;
  gt(column: string, value: unknown): CraftQuery;
  gte(column: string, value: unknown): CraftQuery;
  lte(column: string, value: unknown): CraftQuery;
  not?: (column: string, operator: string, value: unknown) => CraftQuery;
  or?: (filters: string) => CraftQuery;
  order(column: string, opts?: { ascending?: boolean }): CraftQuery;
  limit(count: number): CraftQuery;
  maybeSingle(): CraftQuery;
  single(): CraftQuery;
}

export interface CraftDbClient extends DraftDbClient, TaintDbClient, MemoryLocationClient {
  from(table: string): CraftQuery;
  rpc?: (fn: string, params?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
}

export interface CraftStepOutcome {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  projectId: string;
  status: CraftStatus;
  stepNumber: number;
  summary?: string;
  artifactId?: string | null;
  artifactVersion?: number | null;
  toolsUsed?: string[];
  blockedExternalTools?: string[];
  routedExternalDrafts?: ExternalDraftRecord[];
  cloudMemorySkipped?: boolean;
  notificationSent?: boolean;
  notificationDeferredQuietHours?: boolean;
  error?: string;
}
