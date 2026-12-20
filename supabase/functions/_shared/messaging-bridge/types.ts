/**
 * Shared types for Wave 2 — Team E Everyday Messaging Bridges
 * (Telegram, Discord, Slack, WhatsApp).
 */

import type { MemoryLocationClient } from "../memory-location.ts";
import type { TaintDbClient } from "../untrusted-input.ts";

export type MessagingPlatform = "telegram" | "discord" | "slack" | "whatsapp";

export const MESSAGING_PLATFORMS: readonly MessagingPlatform[] = [
  "telegram",
  "discord",
  "slack",
  "whatsapp",
];

export type MessagingLinkStatus = "pending_pair" | "active" | "paused" | "revoked";

export interface MessagingChannelLinkRow {
  id: string;
  user_id: string;
  agent_id: string;
  platform: MessagingPlatform;
  external_account_id: string;
  external_workspace_id: string | null;
  external_channel_id: string | null;
  external_username: string | null;
  status: MessagingLinkStatus;
  dm_only: boolean;
  allow_group_mentions: boolean;
  proactive_delivery_enabled: boolean;
  quiet_hours_respected: boolean;
  created_at: string;
  updated_at: string;
}

export interface MessagingPairCodeRow {
  code_hash?: string;
  user_id: string;
  agent_id: string;
  platform: MessagingPlatform;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
}

export interface MessagingInboundAttachment {
  kind: "image" | "voice_note" | "audio_clip";
  filename: string;
  mimeType: string;
  byteSize?: number | null;
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
  caption?: string | null;
  /** Pre-loaded bytes (e.g. from test fixtures) or fetched via `downloadBytes`. */
  bytes?: Uint8Array;
  downloadBytes?: () => Promise<Uint8Array | null>;
}

export interface NormalizedInboundMessage {
  platform: MessagingPlatform;
  externalEventId: string;
  externalAccountId: string;
  externalWorkspaceId?: string | null;
  externalChannelId?: string | null;
  externalThreadId: string;
  externalUsername?: string | null;
  text: string;
  isGroup: boolean;
  isMentioned: boolean;
  /** Unix epoch milliseconds of the inbound user message (required for WhatsApp 24h window). */
  timestampMs: number;
  attachments?: MessagingInboundAttachment[];
  platformMeta?: Record<string, unknown>;
}

export interface MessagingDeliveryReply {
  text: string;
  ephemeral?: boolean;
  inReplyToId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface MessagingQueryResult {
  data: unknown;
  error: unknown;
  count?: number | null;
}

export interface MessagingQuery extends PromiseLike<MessagingQueryResult> {
  select(columns?: string, options?: { count?: "exact" | "estimated"; head?: boolean }): MessagingQuery;
  insert(value: Record<string, unknown> | Record<string, unknown>[]): MessagingQuery;
  update(value: Record<string, unknown>): MessagingQuery;
  upsert?(value: Record<string, unknown>, options?: { onConflict?: string }): MessagingQuery;
  delete(): MessagingQuery;
  eq(column: string, value: unknown): MessagingQuery;
  neq(column: string, value: unknown): MessagingQuery;
  is(column: string, value: unknown): MessagingQuery;
  in(column: string, values: unknown[]): MessagingQuery;
  or?(filters: string): MessagingQuery;
  gt(column: string, value: unknown): MessagingQuery;
  gte(column: string, value: unknown): MessagingQuery;
  lt?(column: string, value: unknown): MessagingQuery;
  order(column: string, options?: { ascending?: boolean }): MessagingQuery;
  limit(count: number): MessagingQuery;
  maybeSingle(): MessagingQuery;
  single(): MessagingQuery;
}

export interface MessagingStorageBucket {
  upload(
    path: string,
    body: Uint8Array | Blob | ArrayBuffer,
    options?: { contentType?: string; upsert?: boolean },
  ): Promise<{ data: unknown; error: unknown }>;
}

export interface MessagingBridgeDbClient extends MemoryLocationClient, TaintDbClient {
  from(table: string): MessagingQuery;
  rpc(
    fn: string,
    params?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }>;
  storage?: {
    from(bucket: string): MessagingStorageBucket;
  };
}

export type MessagingRuntimeStatus =
  | "deduplicated"
  | "paired"
  | "pair_invalid"
  | "unlinked_prompted"
  | "unlinked_ignored"
  | "paused"
  | "policy_blocked"
  | "ignored"
  | "whatsapp_window_expired"
  | "missing_api_key"
  | "quota_exceeded"
  | "replied"
  | "error";

export interface MessagingRuntimeOutcome {
  ok: boolean;
  status: MessagingRuntimeStatus;
  reason?: string;
  linkId?: string;
  threadId?: string;
  replySent?: boolean;
  replyText?: string;
  macMode?: boolean;
  taintRecorded?: boolean;
  sensoryIngestedCount?: number;
}
