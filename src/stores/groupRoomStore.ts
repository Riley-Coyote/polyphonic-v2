import { create } from 'zustand';
import { supabase } from '@/integrations/supabase/client';
import {
  calculateRoomUnreadCount,
  calculateRoomUnreadSummary,
  extractGroupMentionKeys,
  isQueuedGroupAgentJob,
  makeGroupModelAgentId,
  normalizeGroupReplyMode,
  resolveEffectiveReplyMode,
  type GroupAgentJob,
  type GroupAttachment,
  type GroupMemoryCandidate,
  type GroupMessage,
  type GroupReplyMode,
  type GroupRoom,
  type GroupRoomAgent,
  type GroupRoomBundle,
  type GroupRoomMember,
  type RoomUnreadSummary,
} from '@/lib/groupRooms';
import { getChatModelLabel } from '@/lib/chatRuntime';
import { resolveModelMindId } from '@/lib/modelMinds';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useAuthStore } from '@/stores/authStore';
import { isCanonicalAttachment, type AttachmentDescriptor } from '@/types/attachments';
import {
  clearLocalTapbacks,
  resolveMessageTapbacks,
  toggleTapbackEntries,
  withTapbacksMetadata,
  writeLocalTapbacks,
  type TapbackKind,
} from '@/lib/tapbacks';
import {
  clearLocalReplyLink,
  rememberLocalReplyLink,
  type QuotedReplyRef,
} from '@/lib/quotedReplies';
import {
  clearLocalMessageEdit,
  readLocalMessageEdit,
  rememberLocalMessageEdit,
} from '@/lib/editedMessages';

export interface GroupRoundtableState {
  enabled: boolean;
  running: boolean;
  paused: boolean;
  maxTurns: number;
  currentTurn: number;
}

const DEFAULT_ROUNDTABLE_MAX_TURNS = 3;
const GROUP_MESSAGE_PAGE_SIZE = 100;
const ROUNDTABLE_PREFS_KEY = 'polyphonic:groupRoundtable:v1';
const roundtableRunGeneration = new Map<string, number>();
let groupReactFunctionUnavailable = false;

function isNotFoundInvokeError(error: unknown): boolean {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response && context.status === 404) return true;
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /\b404\b|not found/i.test(message);
}

function loadRoundtablePrefs(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(ROUNDTABLE_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function saveRoundtablePref(roomId: string, enabled: boolean): void {
  try {
    const current = loadRoundtablePrefs();
    current[roomId] = enabled;
    localStorage.setItem(ROUNDTABLE_PREFS_KEY, JSON.stringify(current));
  } catch {
    // Non-critical preference cache.
  }
}

function defaultRoundtableState(roomId: string): GroupRoundtableState {
  const prefs = loadRoundtablePrefs();
  return {
    enabled: Boolean(prefs[roomId]),
    running: false,
    paused: false,
    maxTurns: DEFAULT_ROUNDTABLE_MAX_TURNS,
    currentTurn: 0,
  };
}

type Db = typeof supabase & Record<string, any>;

interface GroupRoomState {
  rooms: GroupRoom[];
  membersByRoom: Record<string, GroupRoomMember[]>;
  agentsByRoom: Record<string, GroupRoomAgent[]>;
  messagesByRoom: Record<string, GroupMessage[]>;
  hasOlderByRoom: Record<string, boolean>;
  loadingOlderRoomId: string | null;
  jobsByRoom: Record<string, GroupAgentJob[]>;
  memoryByRoom: Record<string, GroupMemoryCandidate[]>;
  roundtableByRoom: Record<string, GroupRoundtableState>;
  replyModeByRoom: Record<string, GroupReplyMode>;
  loadingRooms: boolean;
  loadingRoomId: string | null;
  creatingRoom: boolean;
  error: string | null;
  inviteUrl: string | null;
  inviteUrlByRoom: Record<string, string | null>;
  realtimeDegraded: boolean;
  loadRooms: (userId: string) => Promise<void>;
  loadRoom: (roomId: string) => Promise<GroupRoomBundle>;
  loadOlderMessages: (roomId: string) => Promise<number>;
  syncLatestRoomMessages: (roomId: string) => Promise<void>;
  subscribeRoom: (roomId: string) => () => void;
  subscribeAllRooms: (userId: string) => () => void;
  createRoom: (
    title: string,
    options?: { agentIds?: string[]; replyMode?: GroupReplyMode },
  ) => Promise<GroupRoom | null>;
  renameRoom: (roomId: string, title: string, description?: string | null) => Promise<GroupRoom | null>;
  setReplyMode: (roomId: string, mode: GroupReplyMode) => Promise<void>;
  inviteRoom: (roomId: string, inviteeHandle?: string) => Promise<string | null>;
  acceptInvite: (token: string) => Promise<string | null>;
  addAgent: (roomId: string, agentId: string, mentionPolicy: GroupRoomAgent['mention_policy'], displayName?: string) => Promise<void>;
  addModel: (roomId: string, modelId: string, mentionPolicy?: GroupRoomAgent['mention_policy']) => Promise<void>;
  removeAgent: (roomId: string, agentId: string, ownerUserId: string) => Promise<void>;
  sendMessage: (
    roomId: string,
    content: string,
    attachments?: AttachmentDescriptor[],
    options?: { summonTargets?: string[]; senderUserId?: string; replyTo?: QuotedReplyRef | null },
  ) => Promise<GroupMessage | null>;
  requestAgent: (
    job: GroupAgentJob,
    options?: { roundtableTurn?: number; allowAssistantTrigger?: boolean; retry?: boolean },
  ) => Promise<GroupMessage | null>;
  retryAgentJob: (job: GroupAgentJob) => Promise<GroupMessage | null>;
  setRoundtableEnabled: (roomId: string, enabled: boolean) => void;
  pauseRoundtable: (roomId: string) => void;
  toggleTapback: (
    roomId: string,
    messageId: string,
    kind: TapbackKind,
    actorUserId: string,
    actorLabel?: string,
  ) => Promise<void>;
  editMessage: (roomId: string, messageId: string, nextContent: string) => Promise<boolean>;
  deleteMessage: (roomId: string, messageId: string) => Promise<void>;
  updateMember: (roomId: string, action: string, input?: Record<string, unknown>) => Promise<void>;
  createMemoryCandidate: (roomId: string, messageId: string, content: string, visibility: 'private' | 'room') => Promise<void>;
  reviewMemoryCandidate: (roomId: string, candidateId: string, action: 'approve' | 'reject') => Promise<void>;
  roomUnreadCount: (roomId: string, userId: string) => number;
  roomUnreadSummary: (roomId: string, userId: string) => RoomUnreadSummary;
  totalUnmutedUnreadCount: (userId: string) => number;
  clearError: () => void;
}

const db = supabase as Db;

function setError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object') {
    const obj = error as { message?: unknown; error?: unknown; details?: unknown };
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
    if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
    if (typeof obj.details === 'string' && obj.details.trim()) return obj.details.trim();
  }
  if (typeof error === 'string' && error.trim()) return error.trim();
  return 'Something went wrong';
}

async function readInvokeError(error: unknown, fallback = 'Request failed'): Promise<string> {
  const base = setError(error) || fallback;
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const text = await context.clone().text();
      if (!text) return base;
      const parsed = JSON.parse(text) as { error?: unknown; message?: unknown; code?: unknown };
      const detail = typeof parsed.error === 'string'
        ? parsed.error
        : typeof parsed.message === 'string'
          ? parsed.message
          : '';
      if (context.status === 404 && /function|not found/i.test(detail)) {
        return 'Group room backend is not deployed yet. The app can render Groups, but Supabase does not have the group-room edge functions.';
      }
      return detail || base;
    } catch {
      return base;
    }
  }
  return base;
}

function sortRooms(rooms: GroupRoom[]): GroupRoom[] {
  return [...rooms].sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
}

function getClientMessageId(message: GroupMessage): string | null {
  const raw = message.metadata?.client_message_id;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function isOptimisticMessage(message: GroupMessage): boolean {
  return message.id.startsWith('optimistic:');
}

function sortMessages(messages: GroupMessage[]): GroupMessage[] {
  const byId = new Map<string, GroupMessage>();
  const persistedClientIds = new Set<string>();
  for (const raw of messages) {
    const message = normalizeMessage(raw);
    const cid = getClientMessageId(message);
    if (cid && !isOptimisticMessage(message)) persistedClientIds.add(cid);
    byId.set(message.id, message);
  }
  const deduped: GroupMessage[] = [];
  for (const message of byId.values()) {
    const cid = getClientMessageId(message);
    if (isOptimisticMessage(message) && cid && persistedClientIds.has(cid)) continue;
    deduped.push(message);
  }
  return deduped.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

function upsertGroupMessage(items: GroupMessage[], incomingRaw: GroupMessage): GroupMessage[] {
  const incoming = normalizeMessage(incomingRaw);
  const existingById = items.findIndex((item) => item.id === incoming.id);
  if (existingById >= 0) {
    return items.map((item, index) => (index === existingById ? incoming : item));
  }

  const incomingCid = getClientMessageId(incoming);
  if (incomingCid) {
    const byClient = items.findIndex((item) => getClientMessageId(item) === incomingCid);
    if (byClient >= 0) {
      if (isOptimisticMessage(incoming) && !isOptimisticMessage(items[byClient])) {
        return items;
      }
      return items.map((item, index) => (index === byClient ? incoming : item));
    }
  }

  if (!isOptimisticMessage(incoming) && incoming.role === 'user') {
    const normalizedText = incoming.content.trim();
    const optimisticMatch = items.findIndex(
      (item) =>
        isOptimisticMessage(item) &&
        item.role === 'user' &&
        (!item.sender_user_id || item.sender_user_id === incoming.sender_user_id) &&
        item.content.trim() === normalizedText,
    );
    if (optimisticMatch >= 0) {
      const preservedCid = getClientMessageId(items[optimisticMatch]);
      const reconciled = preservedCid && !incomingCid
        ? { ...incoming, metadata: { ...(incoming.metadata ?? {}), client_message_id: preservedCid } }
        : incoming;
      return items.map((item, index) => (index === optimisticMatch ? reconciled : item));
    }
  }

  return [...items, incoming];
}

function sortJobs(jobs: GroupAgentJob[]): GroupAgentJob[] {
  const byId = new Map<string, GroupAgentJob>();
  for (const job of jobs) byId.set(job.id, job);
  return [...byId.values()].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

function normalizeMessage(message: GroupMessage): GroupMessage {
  const baseMetadata = message.metadata ?? {};
  const localEdit =
    message.state === 'visible' && !baseMetadata.edited_at
      ? readLocalMessageEdit(message.id)
      : null;
  return {
    ...message,
    content: localEdit ? localEdit.content : message.content,
    attachments: Array.isArray(message.attachments) ? message.attachments : [],
    metadata: localEdit ? { ...baseMetadata, edited_at: localEdit.editedAt } : baseMetadata,
  };
}

// Older file links are created when someone opens the file (see
// openLegacyGroupAttachment), so no long-lived link is handed out on load.
async function signMessageAttachments(messages: GroupMessage[]): Promise<GroupMessage[]> {
  return messages.map(normalizeMessage);
}

function upsertById<T extends { id: string }>(items: T[], row: T): T[] {
  const found = items.some((item) => item.id === row.id);
  return found ? items.map((item) => (item.id === row.id ? row : item)) : [...items, row];
}

export const useGroupRoomStore = create<GroupRoomState>((set, get) => ({
  rooms: [],
  membersByRoom: {},
  agentsByRoom: {},
  messagesByRoom: {},
  hasOlderByRoom: {},
  loadingOlderRoomId: null,
  jobsByRoom: {},
  memoryByRoom: {},
  roundtableByRoom: {},
  replyModeByRoom: {},
  loadingRooms: false,
  loadingRoomId: null,
  creatingRoom: false,
  error: null,
  inviteUrl: null,
  inviteUrlByRoom: {},
  realtimeDegraded: false,

  loadRooms: async (userId) => {
    set({ loadingRooms: true, error: null });
    try {
      const { data: memberships, error: memberError } = await db
        .from('group_room_members')
        .select('*')
        .eq('user_id', userId)
        .eq('state', 'active')
        .order('updated_at', { ascending: false });
      if (memberError) throw memberError;
      const roomIds = [...new Set(((memberships ?? []) as GroupRoomMember[]).map((member) => member.room_id))];
      if (!roomIds.length) {
        set({ rooms: [], loadingRooms: false });
        return;
      }

      const [{ data: rooms, error: roomsError }, { data: messages, error: messagesError }] = await Promise.all([
        db.from('group_rooms').select('*').in('id', roomIds).order('updated_at', { ascending: false }),
        db.from('group_messages').select('*').in('room_id', roomIds).order('created_at', { ascending: false }).limit(250),
      ]);
      if (roomsError) throw roomsError;
      if (messagesError) throw messagesError;

      const groupedMessages: Record<string, GroupMessage[]> = {};
      for (const message of ((messages ?? []) as GroupMessage[])) {
        (groupedMessages[message.room_id] ??= []).push(message);
      }
      const messagesByRoom: Record<string, GroupMessage[]> = {};
      for (const [roomId, roomMsgs] of Object.entries(groupedMessages)) {
        messagesByRoom[roomId] = sortMessages(roomMsgs);
      }
      const membersByRoom = { ...get().membersByRoom };
      for (const member of (memberships ?? []) as GroupRoomMember[]) {
        membersByRoom[member.room_id] = upsertById(membersByRoom[member.room_id] ?? [], member);
      }

      set({
        rooms: sortRooms((rooms ?? []) as GroupRoom[]),
        membersByRoom,
        messagesByRoom: { ...get().messagesByRoom, ...messagesByRoom },
        loadingRooms: false,
      });
    } catch (error) {
      set({ error: setError(error), loadingRooms: false });
    }
  },

  loadRoom: async (roomId) => {
    set({ loadingRoomId: roomId, error: null });
    try {
      const [roomRes, membersRes, agentsRes, messagesRes, jobsRes, memoryRes] = await Promise.all([
        db.from('group_rooms').select('*').eq('id', roomId).maybeSingle(),
        db.from('group_room_members').select('*').eq('room_id', roomId).order('joined_at', { ascending: true }),
        db.from('group_room_agents').select('*').eq('room_id', roomId).order('added_at', { ascending: true }),
        db
          .from('group_messages')
          .select('*')
          .eq('room_id', roomId)
          .order('created_at', { ascending: false })
          .limit(GROUP_MESSAGE_PAGE_SIZE + 1),
        db.from('group_agent_jobs').select('*').eq('room_id', roomId).order('created_at', { ascending: false }).limit(120),
        db.from('group_memory_candidates').select('*').eq('room_id', roomId).order('created_at', { ascending: false }).limit(100),
      ]);
      for (const result of [roomRes, membersRes, agentsRes, messagesRes, jobsRes, memoryRes]) {
        if (result.error) throw result.error;
      }
      const rawMessages = ((messagesRes.data ?? []) as GroupMessage[]).map(normalizeMessage);
      const hasOlder = rawMessages.length > GROUP_MESSAGE_PAGE_SIZE;
      const latestPage = (hasOlder ? rawMessages.slice(0, GROUP_MESSAGE_PAGE_SIZE) : rawMessages).reverse();
      const messages = sortMessages(await signMessageAttachments(latestPage));
      const bundle: GroupRoomBundle = {
        room: (roomRes.data ?? null) as GroupRoom | null,
        members: (membersRes.data ?? []) as GroupRoomMember[],
        agents: (agentsRes.data ?? []) as GroupRoomAgent[],
        messages,
        jobs: sortJobs((jobsRes.data ?? []) as GroupAgentJob[]),
        memoryCandidates: (memoryRes.data ?? []) as GroupMemoryCandidate[],
      };
      set((state) => {
        const pendingOptimistic = (state.messagesByRoom[roomId] ?? []).filter(isOptimisticMessage);
        const mergedMessages = pendingOptimistic.length
          ? sortMessages([...bundle.messages, ...pendingOptimistic])
          : bundle.messages;
        const serverReplyMode = bundle.room?.reply_mode;
        const prevRt = state.roundtableByRoom[roomId] ?? defaultRoundtableState(roomId);
        const syncedRt = serverReplyMode
          ? { ...prevRt, enabled: serverReplyMode === 'roundtable' }
          : prevRt;
        return {
          rooms: bundle.room ? sortRooms(upsertById(state.rooms, bundle.room)) : state.rooms,
          membersByRoom: { ...state.membersByRoom, [roomId]: bundle.members },
          agentsByRoom: { ...state.agentsByRoom, [roomId]: bundle.agents },
          messagesByRoom: { ...state.messagesByRoom, [roomId]: mergedMessages },
          hasOlderByRoom: { ...state.hasOlderByRoom, [roomId]: hasOlder },
          jobsByRoom: { ...state.jobsByRoom, [roomId]: bundle.jobs },
          memoryByRoom: { ...state.memoryByRoom, [roomId]: bundle.memoryCandidates },
          roundtableByRoom: { ...state.roundtableByRoom, [roomId]: syncedRt },
          replyModeByRoom: serverReplyMode
            ? { ...state.replyModeByRoom, [roomId]: normalizeGroupReplyMode(serverReplyMode) }
            : state.replyModeByRoom,
          loadingRoomId: null,
        };
      });
      return bundle;
    } catch (error) {
      set({ error: setError(error), loadingRoomId: null });
      return { room: null, members: [], agents: [], messages: [], jobs: [], memoryCandidates: [] };
    }
  },

  loadOlderMessages: async (roomId) => {
    const state = get();
    if (!roomId || state.loadingOlderRoomId === roomId || !state.hasOlderByRoom[roomId]) return 0;
    const existing = state.messagesByRoom[roomId] ?? [];
    const oldest = existing.find((m) => !isOptimisticMessage(m));
    if (!oldest) return 0;

    set({ loadingOlderRoomId: roomId, error: null });
    try {
      const { data, error } = await db
        .from('group_messages')
        .select('*')
        .eq('room_id', roomId)
        .lt('created_at', oldest.created_at)
        .order('created_at', { ascending: false })
        .limit(GROUP_MESSAGE_PAGE_SIZE + 1);
      if (error) throw error;
      const raw = ((data ?? []) as GroupMessage[]).map(normalizeMessage);
      const hasOlder = raw.length > GROUP_MESSAGE_PAGE_SIZE;
      const olderPage = (hasOlder ? raw.slice(0, GROUP_MESSAGE_PAGE_SIZE) : raw).reverse();
      const signed = await signMessageAttachments(olderPage);
      set((current) => ({
        messagesByRoom: {
          ...current.messagesByRoom,
          [roomId]: sortMessages([...signed, ...(current.messagesByRoom[roomId] ?? [])]),
        },
        hasOlderByRoom: {
          ...current.hasOlderByRoom,
          [roomId]: hasOlder,
        },
        loadingOlderRoomId: null,
      }));
      return signed.length;
    } catch (error) {
      set({ error: setError(error), loadingOlderRoomId: null });
      return 0;
    }
  },

  syncLatestRoomMessages: async (roomId) => {
    if (!roomId) return;
    try {
      const existing = get().messagesByRoom[roomId] ?? [];
      const newestPersisted = [...existing].reverse().find((m) => !isOptimisticMessage(m));
      let query = db
        .from('group_messages')
        .select('*')
        .eq('room_id', roomId)
        .order('created_at', { ascending: false })
        .limit(GROUP_MESSAGE_PAGE_SIZE);
      if (newestPersisted) {
        query = query.gte('created_at', newestPersisted.created_at);
      }
      const { data, error } = await query;
      if (error || !data || data.length === 0) return;
      const incoming = ((data as GroupMessage[]).map(normalizeMessage)).reverse();
      const signed = await signMessageAttachments(incoming);
      set((state) => {
        let next = state.messagesByRoom[roomId] ?? [];
        for (const msg of signed) {
          next = upsertGroupMessage(next, msg);
        }
        return {
          messagesByRoom: {
            ...state.messagesByRoom,
            [roomId]: sortMessages(next),
          },
        };
      });
    } catch {
      // Quietly retry on next reconnect / visibility event.
    }
  },

  subscribeRoom: (roomId) => {
    let wasDegraded = false;
    const channel = supabase
      .channel(`group-room:${roomId}:${Date.now()}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'group_rooms', filter: `id=eq.${roomId}` }, (payload) => {
        const updatedRoom = payload.new as GroupRoom;
        if (!updatedRoom?.id) return;
        set((state) => {
          const prevRt = state.roundtableByRoom[roomId] ?? defaultRoundtableState(roomId);
          return {
            rooms: sortRooms(upsertById(state.rooms, updatedRoom)),
            replyModeByRoom: updatedRoom.reply_mode
              ? { ...state.replyModeByRoom, [roomId]: normalizeGroupReplyMode(updatedRoom.reply_mode) }
              : state.replyModeByRoom,
            roundtableByRoom: updatedRoom.reply_mode
              ? {
                  ...state.roundtableByRoom,
                  [roomId]: { ...prevRt, enabled: updatedRoom.reply_mode === 'roundtable' },
                }
              : state.roundtableByRoom,
          };
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_messages', filter: `room_id=eq.${roomId}` }, async (payload) => {
        if (payload.eventType === 'DELETE') return;
        const [message] = await signMessageAttachments([payload.new as GroupMessage]);
        set((state) => ({
          messagesByRoom: {
            ...state.messagesByRoom,
            [roomId]: sortMessages(upsertGroupMessage(state.messagesByRoom[roomId] ?? [], message)),
          },
        }));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_room_members', filter: `room_id=eq.${roomId}` }, (payload) => {
        if (payload.eventType === 'DELETE') return;
        const member = payload.new as GroupRoomMember;
        set((state) => ({
          membersByRoom: {
            ...state.membersByRoom,
            [roomId]: upsertById(state.membersByRoom[roomId] ?? [], member),
          },
        }));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_room_agents', filter: `room_id=eq.${roomId}` }, (payload) => {
        if (payload.eventType === 'DELETE') return;
        const agent = payload.new as GroupRoomAgent;
        set((state) => ({
          agentsByRoom: {
            ...state.agentsByRoom,
            [roomId]: upsertById(state.agentsByRoom[roomId] ?? [], agent),
          },
        }));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_agent_jobs', filter: `room_id=eq.${roomId}` }, (payload) => {
        if (payload.eventType === 'DELETE') return;
        const job = payload.new as GroupAgentJob;
        set((state) => ({
          jobsByRoom: {
            ...state.jobsByRoom,
            [roomId]: sortJobs(upsertById(state.jobsByRoom[roomId] ?? [], job)),
          },
        }));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_memory_candidates', filter: `room_id=eq.${roomId}` }, (payload) => {
        if (payload.eventType === 'DELETE') return;
        const candidate = payload.new as GroupMemoryCandidate;
        set((state) => ({
          memoryByRoom: {
            ...state.memoryByRoom,
            [roomId]: upsertById(state.memoryByRoom[roomId] ?? [], candidate),
          },
        }));
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          wasDegraded = true;
          set({ realtimeDegraded: true });
        } else if (status === 'SUBSCRIBED') {
          set({ realtimeDegraded: false });
          if (wasDegraded) {
            wasDegraded = false;
            void get().syncLatestRoomMessages(roomId);
          }
        }
      });
    return () => {
      set({ realtimeDegraded: false });
      void supabase.removeChannel(channel);
    };
  },

  subscribeAllRooms: (userId) => {
    if (!userId) return () => undefined;
    const channel = supabase
      .channel(`group-rooms-rail:${userId}:${Date.now()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, (payload) => {
        const incoming = payload.new as GroupMessage | null;
        if (!incoming?.id || !incoming?.room_id) return;
        const knownRooms = get().rooms;
        if (!knownRooms.some((r) => r.id === incoming.room_id)) return;
        const normalized = normalizeMessage(incoming);
        set((state) => ({
          messagesByRoom: {
            ...state.messagesByRoom,
            [incoming.room_id]: sortMessages(upsertGroupMessage(state.messagesByRoom[incoming.room_id] ?? [], normalized)),
          },
          rooms: sortRooms(
            state.rooms.map((r) =>
              r.id === incoming.room_id ? { ...r, updated_at: incoming.created_at || r.updated_at } : r,
            ),
          ),
        }));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'group_room_members', filter: `user_id=eq.${userId}` }, (payload) => {
        const updated = payload.new as GroupRoomMember | null;
        if (!updated?.id || !updated?.room_id) return;
        set((state) => ({
          membersByRoom: {
            ...state.membersByRoom,
            [updated.room_id]: upsertById(state.membersByRoom[updated.room_id] ?? [], updated),
          },
        }));
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  },

  createRoom: async (title, options) => {
    set({ creatingRoom: true, error: null });
    const body: Record<string, unknown> = { title };
    if (options?.agentIds?.length) body.agent_ids = options.agentIds;
    if (options?.replyMode) body.reply_mode = options.replyMode;
    const { data, error } = await supabase.functions.invoke('group-room-create', { body });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not create room.'), creatingRoom: false });
      return null;
    }
    const room = data?.room as GroupRoom | undefined;
    const member = data?.member as GroupRoomMember | undefined;
    const agents = Array.isArray(data?.agents) ? (data.agents as GroupRoomAgent[]) : [];
    if (room) {
      set((state) => ({
        rooms: sortRooms(upsertById(state.rooms, room)),
        membersByRoom: member
          ? { ...state.membersByRoom, [room.id]: upsertById(state.membersByRoom[room.id] ?? [], member) }
          : state.membersByRoom,
        agentsByRoom: agents.length
          ? { ...state.agentsByRoom, [room.id]: agents }
          : state.agentsByRoom,
        roundtableByRoom: {
          ...state.roundtableByRoom,
          [room.id]: {
            ...defaultRoundtableState(room.id),
            enabled: room.reply_mode === 'roundtable',
          },
        },
        creatingRoom: false,
      }));
    } else {
      set({ creatingRoom: false });
    }
    return room ?? null;
  },

  renameRoom: async (roomId, title, description) => {
    const cleanTitle = title.trim().slice(0, 80);
    if (!roomId || !cleanTitle) return null;
    const { data, error } = await supabase.functions.invoke('group-room-member-update', {
      body: {
        room_id: roomId,
        action: 'rename_room',
        title: cleanTitle,
        ...(description !== undefined ? { description } : {}),
      },
    });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not rename room.') });
      return null;
    }
    const updated = data?.room as GroupRoom | undefined;
    if (updated) {
      set((state) => ({
        error: null,
        rooms: sortRooms(upsertById(state.rooms, updated)),
      }));
      return updated;
    }
    return null;
  },

  setReplyMode: async (roomId, mode) => {
    if (!roomId) return;
    const normalized = normalizeGroupReplyMode(mode);
    const isRoundtable = normalized === 'roundtable';
    saveRoundtablePref(roomId, isRoundtable);
    if (!isRoundtable) {
      roundtableRunGeneration.set(roomId, (roundtableRunGeneration.get(roomId) ?? 0) + 1);
    }
    set((state) => {
      const prevRt = state.roundtableByRoom[roomId] ?? defaultRoundtableState(roomId);
      return {
        rooms: state.rooms.map((r) => (r.id === roomId ? { ...r, reply_mode: normalized } : r)),
        replyModeByRoom: {
          ...state.replyModeByRoom,
          [roomId]: normalized,
        },
        roundtableByRoom: {
          ...state.roundtableByRoom,
          [roomId]: {
            ...prevRt,
            enabled: isRoundtable,
            running: isRoundtable ? prevRt.running : false,
            paused: false,
            currentTurn: isRoundtable ? prevRt.currentTurn : 0,
          },
        },
      };
    });
    try {
      const { data, error } = await supabase.functions.invoke('group-room-member-update', {
        body: { room_id: roomId, action: 'set_reply_mode', reply_mode: normalized },
      });
      if (!error && data?.room) {
        const updated = data.room as GroupRoom;
        set((state) => ({
          rooms: sortRooms(upsertById(state.rooms, updated)),
        }));
      }
    } catch {
      // Keep optimistic local preference cleanly if backend predates set_reply_mode.
    }
  },

  inviteRoom: async (roomId, inviteeHandle) => {
    const { data, error } = await supabase.functions.invoke('group-room-invite', {
      body: { room_id: roomId, invitee_handle: inviteeHandle || undefined },
    });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not create invite.') });
      return null;
    }
    const url = typeof data?.invite_url === 'string' ? data.invite_url : null;
    set((state) => ({
      inviteUrl: url,
      inviteUrlByRoom: { ...state.inviteUrlByRoom, [roomId]: url },
    }));
    return url;
  },

  acceptInvite: async (token) => {
    const { data, error } = await supabase.functions.invoke('group-room-accept-invite', { body: { token } });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not accept invite.') });
      return null;
    }
    return typeof data?.room_id === 'string' ? data.room_id : null;
  },

  addAgent: async (roomId, agentId, mentionPolicy, displayName) => {
    const { data, error } = await supabase.functions.invoke('group-room-agent-save', {
      body: {
        room_id: roomId,
        agent_id: agentId,
        mention_policy: mentionPolicy,
        ...(displayName ? { display_name: displayName } : {}),
      },
    });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not add participant.') });
      return;
    }
    const saved = data?.agent as GroupRoomAgent | undefined;
    if (saved) {
      set((state) => ({
        agentsByRoom: {
          ...state.agentsByRoom,
          [roomId]: upsertById(state.agentsByRoom[roomId] ?? [], saved),
        },
      }));
    }
  },

  addModel: async (roomId, modelId, mentionPolicy = 'members') => {
    const participantId = makeGroupModelAgentId(modelId);
    const mindId = resolveModelMindId(modelId);
    const existingMind = useAgentSettingsStore.getState().agents.find((a) => a.id === mindId);
    const displayName = existingMind?.name || getChatModelLabel(modelId);
    const userId = useAuthStore.getState().user?.id;
    if (userId) {
      void useAgentSettingsStore.getState().ensureModelMind(userId, modelId);
    }
    await get().addAgent(roomId, participantId, mentionPolicy, displayName);
  },

  removeAgent: async (roomId, agentId, ownerUserId) => {
    const { data, error } = await supabase.functions.invoke('group-room-agent-save', {
      body: { room_id: roomId, agent_id: agentId, owner_user_id: ownerUserId, action: 'remove' },
    });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not remove participant.') });
      return;
    }
    const removed = data?.agent as GroupRoomAgent | undefined;
    set((state) => ({
      agentsByRoom: {
        ...state.agentsByRoom,
        [roomId]: removed
          ? upsertById(state.agentsByRoom[roomId] ?? [], removed)
          : (state.agentsByRoom[roomId] ?? []).map((item) =>
              item.agent_id === agentId && item.owner_user_id === ownerUserId
                ? { ...item, state: 'removed' as const, removed_at: new Date().toISOString() }
                : item,
            ),
      },
    }));
  },

  setRoundtableEnabled: (roomId, enabled) => {
    const nextMode: GroupReplyMode = enabled ? 'roundtable' : 'auto';
    void get().setReplyMode(roomId, nextMode);
  },

  pauseRoundtable: (roomId) => {
    roundtableRunGeneration.set(roomId, (roundtableRunGeneration.get(roomId) ?? 0) + 1);
    set((state) => {
      const prev = state.roundtableByRoom[roomId] ?? defaultRoundtableState(roomId);
      return {
        roundtableByRoom: {
          ...state.roundtableByRoom,
          [roomId]: {
            ...prev,
            running: false,
            paused: true,
          },
        },
      };
    });
  },

  sendMessage: async (roomId, content, attachments = [], options) => {
    // Any new human message supersedes an in-progress roundtable loop.
    const nextGen = (roundtableRunGeneration.get(roomId) ?? 0) + 1;
    roundtableRunGeneration.set(roomId, nextGen);
    set((state) => {
      const prev = state.roundtableByRoom[roomId];
      if (!prev?.running) return state;
      return {
        roundtableByRoom: {
          ...state.roundtableByRoom,
          [roomId]: { ...prev, running: false, paused: false, currentTurn: 0 },
        },
      };
    });

    let optimisticId: string | null = null;
    try {
      if (attachments.some((attachment) => attachment.status !== 'ready')) {
        throw new Error('Every attachment must finish processing before sending.');
      }
      const attachmentIds = attachments.map((attachment) => attachment.id);
      const clientMessageId = crypto.randomUUID();
      const summonTargets = options?.summonTargets?.length ? options.summonTargets : undefined;
      const replyTo = options?.replyTo ?? null;
      const nowIso = new Date().toISOString();
      optimisticId = `optimistic:${clientMessageId}`;
      const optimisticMessage: GroupMessage = {
        id: optimisticId,
        room_id: roomId,
        sender_user_id: options?.senderUserId ?? null,
        sender_agent_owner_user_id: null,
        sender_agent_id: null,
        role: 'user',
        content,
        attachments,
        attachment_ids: attachmentIds,
        metadata: {
          client_message_id: clientMessageId,
          sender_kind: 'human',
          optimistic: true,
          ...(replyTo ? { reply_preview: replyTo } : {}),
        },
        reply_to_id: replyTo?.id ?? null,
        state: 'visible',
        deleted_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      set((state) => ({
        error: null,
        messagesByRoom: {
          ...state.messagesByRoom,
          [roomId]: sortMessages(upsertGroupMessage(state.messagesByRoom[roomId] ?? [], optimisticMessage)),
        },
      }));

      const currentRoom = get().rooms.find((r) => r.id === roomId);
      const currentRt = get().roundtableByRoom[roomId] ?? defaultRoundtableState(roomId);
      const currentMembers = (get().membersByRoom[roomId] ?? []).filter((m) => m.state === 'active');
      const localMode = get().replyModeByRoom[roomId];
      const requestedReplyMode: GroupReplyMode =
        localMode
          ? normalizeGroupReplyMode(localMode)
          : currentRoom?.reply_mode
            ? normalizeGroupReplyMode(currentRoom.reply_mode)
            : (currentRt.enabled ? 'roundtable' : 'auto');

      const { data, error } = await supabase.functions.invoke('group-message-send', {
        body: {
          room_id: roomId,
          content,
          attachment_ids: attachmentIds,
          client_message_id: clientMessageId,
          reply_mode: requestedReplyMode,
          ...(summonTargets ? { summon_targets: summonTargets } : {}),
          ...(replyTo ? { reply_to_id: replyTo.id, reply_preview: replyTo } : {}),
        },
      });
      if (error) throw new Error(await readInvokeError(error, 'Could not send message.'));
      const message = data?.message as GroupMessage | undefined;
      const jobs = (data?.jobs ?? []) as GroupAgentJob[];
      const autoJoined = (data?.auto_joined_agents ?? []) as GroupRoomAgent[];
      const serverEffectiveMode = typeof data?.effective_reply_mode === 'string'
        ? data.effective_reply_mode
        : null;
      if (message) {
        const [signedRaw] = await signMessageAttachments([message]);
        let signed = signedRaw;
        if (replyTo) {
          if (signed.reply_to_id) {
            clearLocalReplyLink(signed.id);
          } else {
            // Retain quoted reply link smoothly if the deployed function predates reply_to_id.
            rememberLocalReplyLink(signed.id, replyTo);
            signed = {
              ...signed,
              reply_to_id: replyTo.id,
              metadata: {
                ...(signed.metadata ?? {}),
                reply_preview: replyTo,
              },
            };
          }
        }
        set((state) => {
          let nextAgents = state.agentsByRoom[roomId] ?? [];
          for (const joined of autoJoined) nextAgents = upsertById(nextAgents, joined);
          const bumpedRooms = sortRooms(
            state.rooms.map((r) =>
              r.id === roomId ? { ...r, updated_at: signed.created_at || nowIso } : r,
            ),
          );
          return {
            rooms: bumpedRooms,
            agentsByRoom: autoJoined.length
              ? { ...state.agentsByRoom, [roomId]: nextAgents }
              : state.agentsByRoom,
            messagesByRoom: {
              ...state.messagesByRoom,
              [roomId]: sortMessages(upsertGroupMessage(state.messagesByRoom[roomId] ?? [], signed)),
            },
            jobsByRoom: {
              ...state.jobsByRoom,
              [roomId]: sortJobs([...(state.jobsByRoom[roomId] ?? []), ...jobs]),
            },
          };
        });
      }

      const queuedJobs = jobs.filter(isQueuedGroupAgentJob);
      const effectiveMode = resolveEffectiveReplyMode(
        currentRoom?.reply_mode,
        Math.max(1, currentMembers.length),
        currentRt.enabled,
      );

      // Run queued jobs sequentially in the background so each seated model or
      // companion sees the prior reply before answering. When Roundtable mode is
      // active for the room, follow with up to maxTurns bounded exchanges between
      // the other seated models/companions.
      void (async () => {
        let lastAssistantMessage: GroupMessage | null = null;
        let lastSpeakerKey: string | null = null;

        let jobsToRun = queuedJobs;
        // Graceful fallback if deployed group-message-send predates natural reply_mode:
        // when natural mode is active and no explicit @mentions were typed, ask seated minds in order.
        if (
          !serverEffectiveMode
          && jobsToRun.length === 0
          && effectiveMode === 'natural'
          && message
          && extractGroupMentionKeys(content).length === 0
          && (!summonTargets || summonTargets.length === 0)
        ) {
          const seated = (get().agentsByRoom[roomId] ?? []).filter(
            (a) =>
              a.state === 'active'
              && a.mention_policy !== 'blocked'
              && (a.mention_policy === 'members' || a.owner_user_id === message.sender_user_id),
          );
          jobsToRun = seated.slice(0, 6).map((agent) => ({
            id: crypto.randomUUID(),
            room_id: roomId,
            trigger_message_id: message.id,
            requester_user_id: message.sender_user_id,
            agent_owner_user_id: agent.owner_user_id,
            agent_id: agent.agent_id,
            request_kind: 'manual' as const,
            status: 'queued' as const,
            idempotency_key: `room:${roomId}:message:${message.id}:agent:${agent.owner_user_id}:${agent.agent_id}`,
            error: null,
            response_message_id: null,
            started_at: null,
            completed_at: null,
            metadata: { auto_reply_mode: 'natural' },
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }));
        }

        for (const job of jobsToRun) {
          if (roundtableRunGeneration.get(roomId) !== nextGen) return;
          const reply = await get().requestAgent(job);
          if (reply) {
            lastAssistantMessage = reply;
            lastSpeakerKey = `${job.agent_owner_user_id}:${job.agent_id}`;
          }
        }

        if (roundtableRunGeneration.get(roomId) !== nextGen) return;
        const rtState = get().roundtableByRoom[roomId] ?? defaultRoundtableState(roomId);
        const liveRoom = get().rooms.find((r) => r.id === roomId);
        const roundtableActive = rtState.enabled || liveRoom?.reply_mode === 'roundtable';
        if (!roundtableActive || !message) return;

        const seated = (get().agentsByRoom[roomId] ?? []).filter(
          (a) => a.state === 'active' && a.mention_policy !== 'blocked',
        );
        if (seated.length < 2) return;

        // If nobody was tagged specifically while Roundtable is on, open the
        // floor with the first seated participant answering the user message.
        if (!lastAssistantMessage) {
          const opener = seated[0];
          const openerReply = await get().requestAgent({
            id: crypto.randomUUID(),
            room_id: roomId,
            trigger_message_id: message.id,
            requester_user_id: message.sender_user_id,
            agent_owner_user_id: opener.owner_user_id,
            agent_id: opener.agent_id,
            request_kind: 'manual',
            status: 'queued',
            idempotency_key: `rt-open:${roomId}:${message.id}:${opener.agent_id}`,
            error: null,
            response_message_id: null,
            started_at: null,
            completed_at: null,
            metadata: {},
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
          if (!openerReply || roundtableRunGeneration.get(roomId) !== nextGen) return;
          lastAssistantMessage = openerReply;
          lastSpeakerKey = `${opener.owner_user_id}:${opener.agent_id}`;
        }

        const maxTurns = Math.min(4, Math.max(1, rtState.maxTurns || DEFAULT_ROUNDTABLE_MAX_TURNS));
        set((state) => ({
          roundtableByRoom: {
            ...state.roundtableByRoom,
            [roomId]: {
              ...(state.roundtableByRoom[roomId] ?? rtState),
              running: true,
              paused: false,
              currentTurn: 0,
            },
          },
        }));

        let cursorIdx = seated.findIndex((a) => `${a.owner_user_id}:${a.agent_id}` === lastSpeakerKey);
        for (let turn = 1; turn <= maxTurns; turn += 1) {
          if (roundtableRunGeneration.get(roomId) !== nextGen) break;
          const liveRt = get().roundtableByRoom[roomId];
          if (!liveRt?.enabled || liveRt.paused || !lastAssistantMessage) break;

          // Pick the next seated participant who isn't the speaker who just spoke.
          let candidate: GroupRoomAgent | null = null;
          for (let offset = 1; offset <= seated.length; offset += 1) {
            const idx = (Math.max(cursorIdx, 0) + offset) % seated.length;
            const nextAgent = seated[idx];
            if (`${nextAgent.owner_user_id}:${nextAgent.agent_id}` !== lastSpeakerKey) {
              candidate = nextAgent;
              cursorIdx = idx;
              break;
            }
          }
          if (!candidate) break;

          set((state) => ({
            roundtableByRoom: {
              ...state.roundtableByRoom,
              [roomId]: {
                ...(state.roundtableByRoom[roomId] ?? rtState),
                running: true,
                paused: false,
                currentTurn: turn,
              },
            },
          }));

          const rtReply = await get().requestAgent(
            {
              id: crypto.randomUUID(),
              room_id: roomId,
              trigger_message_id: lastAssistantMessage.id,
              requester_user_id: message.sender_user_id,
              agent_owner_user_id: candidate.owner_user_id,
              agent_id: candidate.agent_id,
              request_kind: 'manual',
              status: 'queued',
              idempotency_key: `rt:${turn}:${roomId}:${lastAssistantMessage.id}:${candidate.agent_id}`,
              error: null,
              response_message_id: null,
              started_at: null,
              completed_at: null,
              metadata: { roundtable_turn: turn },
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { roundtableTurn: turn, allowAssistantTrigger: true },
          );
          if (!rtReply || roundtableRunGeneration.get(roomId) !== nextGen) break;
          lastAssistantMessage = rtReply;
          lastSpeakerKey = `${candidate.owner_user_id}:${candidate.agent_id}`;
        }

        if (roundtableRunGeneration.get(roomId) === nextGen) {
          set((state) => ({
            roundtableByRoom: {
              ...state.roundtableByRoom,
              [roomId]: {
                ...(state.roundtableByRoom[roomId] ?? rtState),
                running: false,
                currentTurn: 0,
              },
            },
          }));
        }
      })();

      return message ?? null;
    } catch (error) {
      set((state) => ({
        error: setError(error),
        messagesByRoom: optimisticId
          ? {
              ...state.messagesByRoom,
              [roomId]: (state.messagesByRoom[roomId] ?? []).filter((item) => item.id !== optimisticId),
            }
          : state.messagesByRoom,
      }));
      return null;
    }
  },

  requestAgent: async (job, options) => {
    const runningOptimistic: GroupAgentJob = {
      ...job,
      status: 'running',
      error: null,
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    set((state) => ({
      jobsByRoom: {
        ...state.jobsByRoom,
        [job.room_id]: sortJobs([...(state.jobsByRoom[job.room_id] ?? []), runningOptimistic]),
      },
    }));

    const { data, error } = await supabase.functions.invoke('group-agent-request', {
      body: {
        room_id: job.room_id,
        agent_owner_user_id: job.agent_owner_user_id,
        agent_id: job.agent_id,
        trigger_message_id: job.trigger_message_id,
        client_request_id: job.id,
        ...(options?.retry ? { retry: true } : {}),
        ...(options?.roundtableTurn ? { roundtable_turn: options.roundtableTurn } : {}),
        ...(options?.allowAssistantTrigger ? { allow_assistant_trigger: true } : {}),
      },
    });
    if (error) {
      const errorMessage = await readInvokeError(error, 'Participant request failed.');
      const failedOptimistic: GroupAgentJob = {
        ...runningOptimistic,
        status: 'failed',
        error: errorMessage,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      set((state) => ({
        error: errorMessage,
        jobsByRoom: {
          ...state.jobsByRoom,
          [job.room_id]: sortJobs([...(state.jobsByRoom[job.room_id] ?? []), failedOptimistic]),
        },
      }));
      return null;
    }

    const updatedJob = data?.job as GroupAgentJob | undefined;
    const replyMessage = data?.message as GroupMessage | undefined;

    if (replyMessage) {
      const [signed] = await signMessageAttachments([replyMessage]);
      set((state) => {
        const currentJobs = (state.jobsByRoom[job.room_id] ?? []).filter(
          (item) => !(item.id === job.id && updatedJob && updatedJob.id !== job.id),
        );
        return {
          rooms: sortRooms(
            state.rooms.map((r) =>
              r.id === job.room_id ? { ...r, updated_at: signed.created_at || r.updated_at } : r,
            ),
          ),
          messagesByRoom: {
            ...state.messagesByRoom,
            [job.room_id]: sortMessages(upsertGroupMessage(state.messagesByRoom[job.room_id] ?? [], signed)),
          },
          jobsByRoom: updatedJob
            ? { ...state.jobsByRoom, [job.room_id]: sortJobs([...currentJobs, updatedJob]) }
            : state.jobsByRoom,
        };
      });
      return signed;
    }

    if (updatedJob) {
      set((state) => {
        const currentJobs = (state.jobsByRoom[job.room_id] ?? []).filter(
          (item) => !(item.id === job.id && updatedJob.id !== job.id),
        );
        return {
          jobsByRoom: {
            ...state.jobsByRoom,
            [job.room_id]: sortJobs([...currentJobs, updatedJob]),
          },
        };
      });
    }
    return null;
  },

  retryAgentJob: async (job) => {
    const rawTurn = typeof job.metadata?.roundtable_turn === 'number'
      ? job.metadata.roundtable_turn
      : undefined;
    return get().requestAgent(job, {
      retry: true,
      ...(rawTurn ? { roundtableTurn: rawTurn, allowAssistantTrigger: true } : {}),
    });
  },

  toggleTapback: async (roomId, messageId, kind, actorUserId, actorLabel) => {
    if (!roomId || !messageId || !actorUserId) return;
    const roomMessages = get().messagesByRoom[roomId] ?? [];
    const target = roomMessages.find((item) => item.id === messageId);
    if (!target || target.state === 'deleted') return;

    const currentTapbacks = resolveMessageTapbacks(messageId, target.metadata);
    const nextTapbacks = toggleTapbackEntries(currentTapbacks, actorUserId, kind, actorLabel);
    const nextMetadata = withTapbacksMetadata(target.metadata, nextTapbacks);

    // Instant zero-latency update + local cache so reactions persist across
    // refreshes even before the group-message-react function is deployed.
    writeLocalTapbacks(messageId, nextTapbacks);
    set((state) => ({
      messagesByRoom: {
        ...state.messagesByRoom,
        [roomId]: (state.messagesByRoom[roomId] ?? []).map((item) =>
          item.id === messageId ? { ...item, metadata: nextMetadata } : item,
        ),
      },
    }));

    if (messageId.startsWith('optimistic:') || groupReactFunctionUnavailable) return;

    try {
      const { data, error } = await supabase.functions.invoke('group-message-react', {
        body: { room_id: roomId, message_id: messageId, kind },
      });
      if (error) {
        if (isNotFoundInvokeError(error)) groupReactFunctionUnavailable = true;
        // Keep optimistic + local fallback quietly when function is not yet deployed.
        return;
      }
      const updated = data?.message as GroupMessage | undefined;
      if (updated) {
        clearLocalTapbacks(messageId);
        const [signed] = await signMessageAttachments([updated]);
        set((state) => ({
          messagesByRoom: {
            ...state.messagesByRoom,
            [roomId]: sortMessages(upsertGroupMessage(state.messagesByRoom[roomId] ?? [], signed)),
          },
        }));
      }
    } catch (err) {
      if (isNotFoundInvokeError(err)) groupReactFunctionUnavailable = true;
      // Keep local optimistic reaction seamlessly.
    }
  },

  editMessage: async (roomId, messageId, nextContent) => {
    const trimmed = nextContent.trim();
    if (!roomId || !messageId || !trimmed) return false;
    const target = (get().messagesByRoom[roomId] ?? []).find((m) => m.id === messageId);
    if (!target || target.state !== 'visible') return false;
    const editedAt = new Date().toISOString();
    const optimistic: GroupMessage = {
      ...target,
      content: trimmed,
      metadata: {
        ...(target.metadata ?? {}),
        edited_at: editedAt,
      },
    };
    rememberLocalMessageEdit(messageId, trimmed, editedAt);
    set((state) => ({
      messagesByRoom: {
        ...state.messagesByRoom,
        [roomId]: sortMessages(upsertGroupMessage(state.messagesByRoom[roomId] ?? [], optimistic)),
      },
    }));

    if (messageId.startsWith('optimistic:')) return true;
    try {
      const { data, error } = await supabase.functions.invoke('group-room-member-update', {
        body: { room_id: roomId, action: 'edit_message', message_id: messageId, content: trimmed },
      });
      if (!error && data?.message) {
        clearLocalMessageEdit(messageId);
        const [signed] = await signMessageAttachments([data.message as GroupMessage]);
        set((state) => ({
          messagesByRoom: {
            ...state.messagesByRoom,
            [roomId]: sortMessages(upsertGroupMessage(state.messagesByRoom[roomId] ?? [], signed)),
          },
        }));
      }
      return true;
    } catch {
      // Retain optimistic + local edit fallback cleanly.
      return true;
    }
  },

  deleteMessage: async (roomId, messageId) => {
    const { data, error } = await supabase.functions.invoke('group-message-delete', {
      body: { room_id: roomId, message_id: messageId },
    });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not delete message.') });
      return;
    }
    const deleted = data?.message as GroupMessage | undefined;
    if (deleted) {
      set((state) => ({
        messagesByRoom: {
          ...state.messagesByRoom,
          [roomId]: sortMessages(upsertGroupMessage(state.messagesByRoom[roomId] ?? [], deleted)),
        },
      }));
    }
  },

  updateMember: async (roomId, action, input = {}) => {
    const { data, error } = await supabase.functions.invoke('group-room-member-update', {
      body: { room_id: roomId, action, ...input },
    });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not update room membership.') });
      return;
    }
    const updatedMember = data?.member as GroupRoomMember | undefined;
    const updatedRoom = data?.room as GroupRoom | undefined;
    set((state) => ({
      rooms: action === 'leave'
        ? state.rooms.filter((r) => r.id !== roomId)
        : updatedRoom
          ? sortRooms(upsertById(state.rooms, updatedRoom))
          : state.rooms,
      membersByRoom: updatedMember
        ? {
            ...state.membersByRoom,
            [roomId]: upsertById(state.membersByRoom[roomId] ?? [], updatedMember),
          }
        : state.membersByRoom,
    }));
  },

  createMemoryCandidate: async (roomId, messageId, content, visibility) => {
    const { data, error } = await supabase.functions.invoke('group-memory-action', {
      body: { room_id: roomId, action: 'create', source_message_id: messageId, content, visibility },
    });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not create memory candidate.') });
      return;
    }
    const candidate = data?.candidate as GroupMemoryCandidate | undefined;
    if (candidate) {
      set((state) => ({
        memoryByRoom: {
          ...state.memoryByRoom,
          [roomId]: upsertById(state.memoryByRoom[roomId] ?? [], candidate),
        },
      }));
    }
  },

  reviewMemoryCandidate: async (roomId, candidateId, action) => {
    const { data, error } = await supabase.functions.invoke('group-memory-action', {
      body: { room_id: roomId, action, candidate_id: candidateId },
    });
    if (error) {
      set({ error: await readInvokeError(error, 'Could not review memory candidate.') });
      return;
    }
    const candidate = data?.candidate as GroupMemoryCandidate | undefined;
    if (candidate) {
      set((state) => ({
        memoryByRoom: {
          ...state.memoryByRoom,
          [roomId]: upsertById(state.memoryByRoom[roomId] ?? [], candidate),
        },
      }));
    }
  },

  roomUnreadCount: (roomId, userId) => {
    const member = get().membersByRoom[roomId]?.find((item) => item.user_id === userId);
    return calculateRoomUnreadCount(member, get().messagesByRoom[roomId] ?? []);
  },
  roomUnreadSummary: (roomId, userId) => {
    const member = get().membersByRoom[roomId]?.find((item) => item.user_id === userId);
    return calculateRoomUnreadSummary(member, get().messagesByRoom[roomId] ?? []);
  },
  totalUnmutedUnreadCount: (userId) => {
    if (!userId) return 0;
    const state = get();
    let total = 0;
    for (const room of state.rooms) {
      const member = state.membersByRoom[room.id]?.find((item) => item.user_id === userId);
      const summary = calculateRoomUnreadSummary(member, state.messagesByRoom[room.id] ?? []);
      if (!summary.muted) {
        total += summary.unreadCount;
      } else if (summary.hasUnreadMention) {
        total += 1;
      }
    }
    return total;
  },
  clearError: () => set({ error: null }),
}));
