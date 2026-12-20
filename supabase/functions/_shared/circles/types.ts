/**
 * Shared types for Recurring Multi-Mind Circles (Wave 1 / Team C).
 * Zero Deno-only imports so these modules run cleanly in both Deno Edge Functions
 * and Vitest unit tests.
 */

export type CircleStudioPresetId =
  | "creative_studio"
  | "editorial_desk"
  | "research_salon"
  | "critique_table"
  | "custom";

export type CircleSessionStatus = "open" | "wrapped";

export type CirclePinnedKind =
  | "html"
  | "react"
  | "svg"
  | "mermaid"
  | "markdown"
  | "simulation"
  | "note";

export interface CircleProfileRow {
  room_id: string;
  charter: string;
  studio_preset: CircleStudioPresetId | null;
  cadence_expr: string | null;
  cadence_enabled: boolean;
  next_session_at: string | null;
  current_session_id: string | null;
  max_cadence_turns: number;
  lease_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface CircleCastRoleRow {
  id: string;
  room_id: string;
  owner_user_id: string;
  agent_id: string;
  studio_role: string;
  stance_note: string;
  speaking_order: number;
  created_at: string;
  updated_at: string;
}

export interface CircleSessionRow {
  id: string;
  room_id: string;
  session_number: number;
  title: string;
  agenda: string;
  status: CircleSessionStatus;
  summary: string | null;
  open_threads: string[];
  decisions: string[];
  started_by_user_id: string | null;
  wrapped_by_user_id: string | null;
  started_at: string;
  wrapped_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CirclePeerImpressionRow {
  id: string;
  room_id: string;
  observer_owner_user_id: string;
  observer_agent_id: string;
  subject_owner_user_id: string;
  subject_agent_id: string;
  impression: string;
  last_session_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CirclePinnedArtifactRow {
  id: string;
  room_id: string;
  session_id: string | null;
  artifact_id: string | null;
  source_message_id: string | null;
  pinned_by_user_id: string | null;
  title: string;
  kind: CirclePinnedKind;
  excerpt: string | null;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface CircleRoomMessageLite {
  id: string;
  room_id: string;
  role: "user" | "assistant" | "system";
  sender_user_id?: string | null;
  sender_agent_owner_user_id?: string | null;
  sender_agent_id?: string | null;
  content: string;
  state: "visible" | "deleted";
  created_at: string;
}

export interface CircleRoomAgentLite {
  room_id: string;
  owner_user_id: string;
  agent_id: string;
  display_name: string;
  state: "active" | "removed";
}

export interface CircleRoomMemberLite {
  room_id: string;
  user_id: string;
  state: "invited" | "active" | "left" | "removed";
  display_snapshot?: { display_name?: string | null; handle?: string | null } | null;
}

export interface CirclePromptContext {
  roomId: string;
  observerOwnerUserId: string;
  observerAgentId: string;
  profile: CircleProfileRow;
  castRole: CircleCastRoleRow | null;
  fellowCast: Array<{
    owner_user_id: string;
    agent_id: string;
    display_name: string;
    studio_role: string;
  }>;
  recentWrappedSessions: CircleSessionRow[];
  peerImpressions: CirclePeerImpressionRow[];
  pinnedArtifacts: CirclePinnedArtifactRow[];
}

export interface CircleQueryResult {
  data: unknown;
  error: unknown;
}

export interface CircleQuery extends PromiseLike<CircleQueryResult> {
  select(columns?: string): CircleQuery;
  insert(value: Record<string, unknown> | Record<string, unknown>[]): CircleQuery;
  upsert(value: Record<string, unknown> | Record<string, unknown>[], opts?: { onConflict?: string }): CircleQuery;
  update(value: Record<string, unknown>): CircleQuery;
  delete(): CircleQuery;
  eq(column: string, value: unknown): CircleQuery;
  in(column: string, values: unknown[]): CircleQuery;
  gte(column: string, value: unknown): CircleQuery;
  order(column: string, opts?: { ascending?: boolean }): CircleQuery;
  limit(count: number): CircleQuery;
  maybeSingle(): CircleQuery;
  single(): CircleQuery;
}

export interface CircleDbClient {
  from(table: string): CircleQuery;
  rpc?: (fn: string, params?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
}
