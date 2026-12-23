import type { AttachmentDescriptor } from '@/types/attachments';
import { getChatModelLabel } from '@/lib/chatRuntime';

export const GROUP_MODEL_PREFIX = 'model:';

export function isGroupModelAgentId(agentId: string | null | undefined): boolean {
  return typeof agentId === 'string' && agentId.trim().toLowerCase().startsWith(GROUP_MODEL_PREFIX);
}

export function extractGroupModelId(agentId: string | null | undefined): string | null {
  if (!isGroupModelAgentId(agentId)) return null;
  const rest = String(agentId).trim().slice(GROUP_MODEL_PREFIX.length).trim();
  return rest || null;
}

export function makeGroupModelAgentId(modelId: string): string {
  return `${GROUP_MODEL_PREFIX}${modelId.trim()}`;
}

export type GroupMessageRole = 'user' | 'assistant' | 'system';
export type GroupMemberRole = 'owner' | 'admin' | 'member';
export type GroupMemberState = 'invited' | 'active' | 'left' | 'removed';
export type GroupAgentMentionPolicy = 'owner' | 'members' | 'blocked';
export type GroupAgentJobStatus = 'queued' | 'running' | 'complete' | 'failed' | 'canceled';
export type GroupMemoryVisibility = 'private' | 'room';
export type GroupMemoryStatus = 'pending' | 'approved' | 'rejected';
export type GroupReplyMode = 'auto' | 'natural' | 'roundtable' | 'mentions';
export type EffectiveGroupReplyMode = Exclude<GroupReplyMode, 'auto'>;

export function normalizeGroupReplyMode(value: unknown): GroupReplyMode {
  return value === 'natural' || value === 'roundtable' || value === 'mentions' || value === 'auto'
    ? value
    : 'auto';
}

/**
 * Resolve the effective reply behavior for a group room.
 * - 'auto': solo rooms default to natural replies; multi-human rooms default to mentions-only
 *   so seated minds never talk over friends unless tagged.
 * - Explicit overrides ('natural' | 'roundtable' | 'mentions') always win.
 */
export function resolveEffectiveReplyMode(
  roomMode: GroupReplyMode | null | undefined,
  activeHumanCount: number,
  roundtableOverride = false,
): EffectiveGroupReplyMode {
  const mode = normalizeGroupReplyMode(roomMode);
  if (mode === 'roundtable') return 'roundtable';
  if (mode === 'natural') return 'natural';
  if (mode === 'mentions') return 'mentions';
  if (roundtableOverride) return 'roundtable';
  return activeHumanCount <= 1 ? 'natural' : 'mentions';
}

export interface LegacyGroupAttachment {
  bucket: 'group-attachments';
  path: string;
  name: string;
  size?: number | null;
  content_type?: string | null;
  signedUrl?: string | null;
}

export type GroupAttachment = LegacyGroupAttachment | AttachmentDescriptor;

export interface GroupRoom {
  id: string;
  owner_user_id: string | null;
  title: string;
  description: string | null;
  visibility: 'invite_only';
  state: 'active' | 'archived';
  history_policy: 'join_forward';
  reply_mode?: GroupReplyMode;
  created_at: string;
  updated_at: string;
}

export interface GroupRoomMember {
  id: string;
  room_id: string;
  user_id: string;
  role: GroupMemberRole;
  state: GroupMemberState;
  joined_at: string;
  left_at: string | null;
  last_read_message_id: string | null;
  muted: boolean;
  can_see_history_before_join: boolean;
  display_snapshot: {
    display_name?: string | null;
    avatar_url?: string | null;
    handle?: string | null;
  } | null;
  notification_prefs: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface GroupRoomAgent {
  id: string;
  room_id: string;
  owner_user_id: string;
  agent_id: string;
  display_name: string;
  avatar_color: string | null;
  mention_policy: GroupAgentMentionPolicy;
  state: 'active' | 'removed';
  added_by_user_id: string | null;
  added_at: string;
  removed_at: string | null;
  updated_at: string;
}

export interface GroupMessage {
  id: string;
  room_id: string;
  sender_user_id: string | null;
  sender_agent_owner_user_id: string | null;
  sender_agent_id: string | null;
  role: GroupMessageRole;
  content: string;
  attachments: GroupAttachment[];
  attachment_ids?: string[];
  metadata: Record<string, unknown> | null;
  reply_to_id: string | null;
  state: 'visible' | 'deleted';
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GroupAgentJob {
  id: string;
  room_id: string;
  trigger_message_id: string | null;
  requester_user_id: string | null;
  agent_owner_user_id: string | null;
  agent_id: string;
  request_kind: 'mention' | 'manual' | 'owner_invite';
  status: GroupAgentJobStatus;
  idempotency_key: string;
  error: string | null;
  response_message_id: string | null;
  started_at: string | null;
  completed_at: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface GroupMemoryCandidate {
  id: string;
  room_id: string;
  source_message_id: string | null;
  user_id: string | null;
  agent_id: string | null;
  visibility: GroupMemoryVisibility;
  status: GroupMemoryStatus;
  content: string;
  created_by_user_id: string | null;
  reviewed_by_user_id: string | null;
  reviewed_at: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface GroupRoomBundle {
  room: GroupRoom | null;
  members: GroupRoomMember[];
  agents: GroupRoomAgent[];
  messages: GroupMessage[];
  jobs: GroupAgentJob[];
  memoryCandidates: GroupMemoryCandidate[];
}

export function normalizeGroupMentionKey(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/^@/, '')
    .replace(/^model:/, '')
    .replace(/[^a-z0-9.\s_-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .replace(/\.+$/g, '');
}

export function extractGroupMentionKeys(content: string): string[] {
  const keys = new Set<string>();
  const re = /(^|[\s([{])@([a-zA-Z0-9][a-zA-Z0-9._-]{1,62})(?=$|[\s,?!;:)\]])/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(content)) !== null) {
    const raw = (match[2] ?? '').replace(/\.+$/, '');
    const key = normalizeGroupMentionKey(raw);
    if (key) keys.add(key);
  }
  return [...keys];
}

export function groupAgentMentionKey(agent: Pick<GroupRoomAgent, 'agent_id' | 'display_name'>): string {
  if (isGroupModelAgentId(agent.agent_id)) {
    const modelId = extractGroupModelId(agent.agent_id) || agent.agent_id;
    const label = agent.display_name?.trim() || getChatModelLabel(modelId);
    return normalizeGroupMentionKey(label) || normalizeGroupMentionKey(modelId.split('/').pop() || modelId);
  }
  return normalizeGroupMentionKey(agent.agent_id) || normalizeGroupMentionKey(agent.display_name);
}

export function groupParticipantDisplayLabel(
  agent: GroupRoomAgent,
  owner?: GroupRoomMember | null,
  duplicateInRoom = false,
): string {
  if (isGroupModelAgentId(agent.agent_id)) {
    const modelId = extractGroupModelId(agent.agent_id);
    const label = agent.display_name?.trim() || (modelId ? getChatModelLabel(modelId) : agent.agent_id);
    return duplicateInRoom && owner ? `${label} · ${groupMemberDisplayName(owner)}` : label;
  }
  return groupAgentDisplayLabel(agent, owner);
}

export function groupMemberDisplayName(member: GroupRoomMember | null | undefined): string {
  const snapshotName = member?.display_snapshot?.display_name?.trim();
  if (snapshotName) return snapshotName;
  const handle = member?.display_snapshot?.handle?.trim();
  if (handle) return `@${handle}`;
  if (member?.state === 'left' || member?.state === 'removed') return 'Former member';
  return 'Member';
}

export function groupAgentDisplayLabel(agent: GroupRoomAgent, owner?: GroupRoomMember | null): string {
  return `${agent.display_name} · ${groupMemberDisplayName(owner)}`;
}

export function canGroupMemberSeeMessage(member: GroupRoomMember | null | undefined, message: Pick<GroupMessage, 'created_at'>): boolean {
  if (!member || member.state !== 'active') return false;
  if (member.can_see_history_before_join) return true;
  return new Date(member.joined_at).getTime() <= new Date(message.created_at).getTime();
}

export function calculateRoomUnreadCount(
  member: GroupRoomMember | null | undefined,
  messages: GroupMessage[],
): number {
  if (!member || member.state !== 'active') return 0;
  const visible = messages.filter((message) => message.state === 'visible' && canGroupMemberSeeMessage(member, message));
  if (!member.last_read_message_id) return visible.length;
  const lastRead = visible.find((message) => message.id === member.last_read_message_id);
  const lastReadMs = lastRead ? new Date(lastRead.created_at).getTime() : 0;
  return visible.filter((message) => new Date(message.created_at).getTime() > lastReadMs).length;
}

export interface RoomUnreadSummary {
  unreadCount: number;
  muted: boolean;
  hasUnreadMention: boolean;
}

export function memberMentionKeys(member: GroupRoomMember | null | undefined): Set<string> {
  const keys = new Set<string>();
  if (!member) return keys;
  const handle = member.display_snapshot?.handle?.trim();
  if (handle) {
    const k = normalizeGroupMentionKey(handle);
    if (k) keys.add(k);
  }
  const name = member.display_snapshot?.display_name?.trim();
  if (name) {
    const k = normalizeGroupMentionKey(name);
    if (k) keys.add(k);
    const firstWord = name.split(/\s+/)[0];
    if (firstWord && firstWord.length >= 2) {
      const fk = normalizeGroupMentionKey(firstWord);
      if (fk) keys.add(fk);
    }
  }
  return keys;
}

export function calculateRoomUnreadSummary(
  member: GroupRoomMember | null | undefined,
  messages: GroupMessage[],
): RoomUnreadSummary {
  if (!member || member.state !== 'active') {
    return { unreadCount: 0, muted: false, hasUnreadMention: false };
  }
  const visible = messages.filter(
    (message) => message.state === 'visible' && message.role !== 'system' && canGroupMemberSeeMessage(member, message),
  );
  const lastRead = member.last_read_message_id
    ? visible.find((message) => message.id === member.last_read_message_id)
    : null;
  const lastReadMs = lastRead ? new Date(lastRead.created_at).getTime() : 0;
  const unreadFromOthers = visible.filter((message) => {
    if (message.sender_user_id === member.user_id) return false;
    if (!lastRead) return !member.last_read_message_id;
    return new Date(message.created_at).getTime() > lastReadMs;
  });
  const selfKeys = memberMentionKeys(member);
  const hasUnreadMention = selfKeys.size > 0 && unreadFromOthers.some((message) => {
    const mentioned = extractGroupMentionKeys(message.content || '');
    return mentioned.some((k) => k === 'everyone' || selfKeys.has(k));
  });
  return {
    unreadCount: unreadFromOthers.length,
    muted: Boolean(member.muted),
    hasUnreadMention,
  };
}

const STALE_QUEUED_JOB_MS = 120_000;

export function isQueuedGroupAgentJob(job: GroupAgentJob): boolean {
  return job.status === 'queued';
}

export function isRunningGroupAgentJob(job: GroupAgentJob): boolean {
  return job.status === 'running';
}

export function isStaleQueuedGroupAgentJob(job: GroupAgentJob, nowMs = Date.now()): boolean {
  if (job.status !== 'queued') return false;
  const ts = Date.parse(job.updated_at || job.created_at);
  return Number.isFinite(ts) && nowMs - ts > STALE_QUEUED_JOB_MS;
}

export function shouldShowGroupJobUnderMessage(
  job: GroupAgentJob,
  messageId: string,
  nowMs = Date.now(),
): boolean {
  if (job.trigger_message_id !== messageId) return false;
  if (job.status === 'complete' || job.status === 'canceled') return false;
  if (isStaleQueuedGroupAgentJob(job, nowMs)) return false;
  return true;
}
