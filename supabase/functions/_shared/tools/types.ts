/**
 * Tool & Draft-Executor Plugin Seam Types (Wave 0).
 *
 * Wave 1 and Wave 2 teams ONLY edit their own `slots/teamX.ts` file to register
 * new planner tools and `external_drafts` executors — never colliding on
 * `anima-tool-execute/index.ts` or `ext-draft-action/index.ts`.
 */

import type { DraftExecutor } from "../external-vault/drafts.ts";

export interface ToolFunctionSchema {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ToolSupabaseLike {
  // Structural client accepted by both Supabase JS clients and unit-test mocks.
  from: (table: string) => unknown;
  rpc?: (fn: string, params?: Record<string, unknown>) => unknown;
}

export interface ToolPluginExecutionContext {
  supabase: ToolSupabaseLike;
  supabaseUrl: string;
  serviceRoleKey: string;
  userId: string | null;
  agentId: string;
  threadId: string | null;
  sourceMessageId: string | null;
  callerModel: string | null;
  signal: AbortSignal;
}

export interface ToolPluginEnableContext {
  supabase: ToolSupabaseLike;
  userId: string | null;
  agentId: string;
}

export interface ToolPluginDefinition {
  name: string;
  aliases?: string[];
  schema: ToolFunctionSchema;
  /** Single bullet line added to the tool planner's Available tools list. */
  promptLine: string;
  /** Optional guidance rule appended to the tool planner's Rules list. */
  promptRule?: string;
  /** Optional custom execution timeout in ms (default 35_000). */
  timeoutMs?: number;
  /** Optional per-user/agent availability gate. */
  isEnabled?: (ctx: ToolPluginEnableContext) => boolean | Promise<boolean>;
  execute: (
    args: Record<string, unknown>,
    ctx: ToolPluginExecutionContext,
  ) => Promise<unknown>;
}

export interface ToolPluginSlot {
  team: string;
  tools: ToolPluginDefinition[];
  /**
   * Keyed as `<provider>:<action_kind>` (lowercase), e.g. `"linear:create_issue"`
   * or `"x_publishing:x_thread"`. Consumed by `ext-draft-action`.
   */
  draftExecutors?: Record<string, DraftExecutor>;
}
