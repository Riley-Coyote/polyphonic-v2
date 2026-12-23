import { create } from 'zustand';
import { supabase } from '@/integrations/supabase/client';
import { useStreamBufferStore } from '@/stores/streamBufferStore';
import {
  defaultRuntimeForAgent,
  normalizeThreadRuntimeMode,
  type ThreadRuntimeMode,
} from '@/lib/chatRuntime';
import { resolveModelMindId } from '@/lib/modelMinds';
import type { AttachmentDescriptor } from '@/types/attachments';
import {
  clearLocalTapbacks,
  resolveMessageTapbacks,
  toggleTapbackEntries,
  withTapbacksMetadata,
  writeLocalTapbacks,
  type TapbackKind,
} from '@/lib/tapbacks';

export interface Thread {
  id: string;
  user_id: string;
  title: string | null;
  pinned: boolean;
  starred: boolean;
  archived: boolean;
  heat: string;
  agent_id: string;
  primary_agent_id: string;
  participating_agent_ids: string[];
  runtime_mode?: ThreadRuntimeMode | null;
  selected_model?: string | null;
  provider_connection_id?: string | null;
  funding_mode?: string | null;
  memory_enabled?: boolean | null;
  continuity_summary?: string | null;
  project_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageAttachment {
  type: 'image' | 'file' | 'code';
  url: string;
  meta?: Record<string, unknown>;
  descriptor?: AttachmentDescriptor;
}

export interface Message {
  id: string;
  thread_id: string;
  user_id: string;
  role: string;
  content: string;
  model: string | null;
  agent: string | null;
  thinking_content: string | null;
  tokens_used: number | null;
  bookmarked: boolean;
  created_at: string;
  kind?: 'permission_request' | 'agent_forge_proposal' | 'agent_error' | 'text' | 'scheduled_task' | 'scheduled_task_result' | 'subagent_report' | null;
  metadata?: Record<string, unknown> | null;
  attachments?: MessageAttachment[] | null;
  attachment_ids?: string[] | null;
}

export interface CreateThreadOptions {
  runtimeMode?: ThreadRuntimeMode;
  selectedModel?: string | null;
  memoryEnabled?: boolean;
}

interface ThreadState {
  threads: Thread[];
  threadsById: Record<string, Thread>;
  currentThreadId: string | null;
  messages: Message[];
  messagesById: Record<string, Message>;
  isStreaming: boolean;
  streamingContent: string;
  streamingThinking: string;
  hasOlderMessages: boolean;
  loadingOlderMessages: boolean;
  realtimeDegraded: boolean;
  loadThreads: (onFailure?: () => void) => Promise<void>;
  setCurrentThread: (id: string | null) => void;
  loadMessages: (threadId: string, onFailure?: () => void) => Promise<void>;
  loadOlderMessages: (threadId: string) => Promise<void>;
  syncLatestMessages: (threadId: string) => Promise<void>;
  subscribeMessages: (threadId: string) => () => void;
  createThread: (userId: string, agentId?: string, projectId?: string | null, options?: CreateThreadOptions) => Promise<string>;
  addMessage: (msg: Omit<Message, 'id' | 'created_at'> & Partial<Pick<Message, 'id' | 'created_at'>>) => void;
  patchMessage: (id: string, patch: Partial<Message>) => void;
  editMessage: (messageId: string, nextContent: string, actorUserId: string) => Promise<boolean>;
  removeMessage: (id: string) => void;
  toggleMessageTapback: (messageId: string, kind: TapbackKind, actorUserId: string, actorLabel?: string) => Promise<void>;
  setStreaming: (s: boolean) => void;
  setStreamingContent: (c: string) => void;
  setStreamingThinking: (t: string) => void;
  updateThreadTitle: (threadId: string, title: string) => Promise<void>;
  updateThreadPinned: (threadId: string, pinned: boolean) => Promise<void>;
  updateThreadStarred: (threadId: string, starred: boolean) => Promise<void>;
  updateThreadArchived: (threadId: string, archived: boolean) => Promise<void>;
  updateThreadAgent: (threadId: string, agentId: string) => Promise<void>;
  updateThreadSelectedModel: (threadId: string, modelId: string | null) => Promise<void>;
  updateThreadProject: (threadId: string, projectId: string | null) => Promise<void>;
  deleteThread: (threadId: string) => Promise<void>;
}

const normContent = (s: string) => (s || '').trim().replace(/\s+/g, ' ');
// Window for matching a fresh DB row against an in-memory message with
// identical normalized content. Widened from 30s to 4 minutes after Tara
// reported (2026-05-12) a duplicate assistant message arriving 2 minutes
// after the original — outside the previous 30s/60s windows. The new window
// covers backend refetch / realtime replay paths that re-emit the same
// canonical content under a different row id.
const CONTENT_DEDUPE_WINDOW_MS = 240_000;
// Window for matching a fresh DB row against a local optimistic stream stub
// where the content may have drifted (Council revision). Widened in tandem.
const STREAM_STUB_DEDUPE_WINDOW_MS = 240_000;
export const MESSAGE_PAGE_SIZE = 80;
let activeMessageLoadRequest = 0;
let inFlightThreadsLoad: Promise<boolean> | null = null;

function indexThreads(threads: Thread[]): Record<string, Thread> {
  const byId: Record<string, Thread> = Object.create(null);
  for (const t of threads) {
    if (t?.id) byId[t.id] = t;
  }
  return byId;
}

function indexMessages(messages: Message[]): Record<string, Message> {
  const byId: Record<string, Message> = Object.create(null);
  for (const m of messages) {
    if (m?.id) byId[m.id] = m;
  }
  return byId;
}

export const mergeRealtimeMessageUpdate = (existing: Message[], row: Message): Message[] => {
  if (!row?.id) return existing;
  const idx = existing.findIndex((m) => m.id === row.id);
  if (idx < 0) return existing;
  const next = existing.slice();
  next[idx] = { ...existing[idx], ...row };
  return next;
};

const isLocalStreamStub = (message: Pick<Message, 'metadata'>) =>
  message.metadata?.local_stream_stub === true;
const isConnectedProviderMessage = (message: Pick<Message, 'metadata'>) =>
  typeof message.metadata?.provider_connection_id === 'string';

const messageTime = (message: Pick<Message, 'created_at'>) => {
  const parsed = new Date(message.created_at).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

// Realtime can deliver the saved reply on either side of the local stream
// finishing. The previous turn's reply is never a mirror of this one, even
// when both are from the same agent only a few seconds apart.
function latestTurnStart(rows: Message[]) {
  for (let i = rows.length - 1; i >= 0; --i) {
    if (rows[i].role === 'user') return i + 1;
  }
  return 0;
}

export const dedupeThreadsById = (threads: Thread[]): Thread[] => {
  const seen = new Set<string>();
  return threads.filter((thread) => {
    if (!thread?.id || seen.has(thread.id)) return false;
    seen.add(thread.id);
    return true;
  });
};

export const dedupeMessagesForDisplay = (messages: Message[]): Message[] => {
  const seenIds = new Set<string>();
  const out: Message[] = [];
  let turnStart = 0;

  for (const row of messages) {
    if (!row?.id || seenIds.has(row.id)) continue;
    seenIds.add(row.id);
    if (row.role === 'user') {
      turnStart = out.push(row);
      continue;
    }

    const rowTime = messageTime(row);
    const duplicateIndex = out.findIndex((existing, index) => {
      if (index < turnStart || existing.thread_id !== row.thread_id) return false;
      if (isConnectedProviderMessage(existing) || isConnectedProviderMessage(row)) return false;
      if (existing.role !== row.role) return false;
      if ((existing.agent ?? null) !== (row.agent ?? null)) return false;
      if ((existing.kind ?? null) !== (row.kind ?? null)) return false;
      if (normContent(existing.content) !== normContent(row.content)) return false;

      const age = Math.abs(rowTime - messageTime(existing));
      return row.role === 'assistant' && age <= CONTENT_DEDUPE_WINDOW_MS;
    });

    if (duplicateIndex >= 0) continue;
    out.push(row);
  }

  return out;
};

export const normalizeMessagePage = (
  newestFirstRows: Message[],
  pageSize = MESSAGE_PAGE_SIZE,
): { messages: Message[]; hasOlder: boolean } => ({
  messages: dedupeMessagesForDisplay(newestFirstRows.slice(0, pageSize).reverse()),
  hasOlder: newestFirstRows.length > pageSize,
});

export const mergeRealtimeMessage = (existing: Message[], row: Message): Message[] => {
  if (!row?.id) return existing;

  const sameIdIndex = existing.findIndex((m) => m.id === row.id);
  if (sameIdIndex >= 0) {
    if (isLocalStreamStub(existing[sameIdIndex])) {
      const next = existing.slice();
      next[sameIdIndex] = row;
      return next;
    }
    return existing;
  }

  const rowTime = new Date(row.created_at).getTime();
  const turnStart = latestTurnStart(existing);
  const stubIndex = existing.findIndex((m, index) => {
    if (index < turnStart || m.thread_id !== row.thread_id) return false;
    if (isConnectedProviderMessage(m) || isConnectedProviderMessage(row)) return false;
    if (m.id === row.id) return false;
    if (m.role !== row.role) return false;
    if ((m.agent ?? null) !== (row.agent ?? null)) return false;
    const stubTime = new Date(m.created_at).getTime();
    const age = Math.abs(rowTime - stubTime);
    if (normContent(m.content) === normContent(row.content)) {
      return age <= CONTENT_DEDUPE_WINDOW_MS;
    }
    return m.role === 'assistant' && isLocalStreamStub(m) && age <= STREAM_STUB_DEDUPE_WINDOW_MS;
  });

  if (stubIndex >= 0) {
    const next = existing.slice();
    next[stubIndex] = row;
    return next;
  }

  return [...existing, row];
};

export const useThreadStore = create<ThreadState>((set, get) => ({
  threads: [],
  threadsById: Object.create(null),
  currentThreadId: null,
  messages: [],
  messagesById: Object.create(null),
  isStreaming: false,
  streamingContent: '',
  streamingThinking: '',
  hasOlderMessages: false,
  loadingOlderMessages: false,
  realtimeDegraded: false,

  loadThreads: async (onFailure) => {
    if (!inFlightThreadsLoad) {
      inFlightThreadsLoad = (async () => {
        try {
          const { data, error } = await supabase
            .from('threads')
            .select('*')
            .eq('archived', false)
            .order('updated_at', { ascending: false });
          if (data && !error) {
            const threads = dedupeThreadsById(data as Thread[]);
            set({ threads, threadsById: indexThreads(threads) });
            return true;
          }
          return false;
        } catch {
          return false;
        } finally {
          inFlightThreadsLoad = null;
        }
      })();
    }
    const ok = await inFlightThreadsLoad;
    if (!ok) onFailure?.();
  },

  setCurrentThread: (id) => {
    useStreamBufferStore.getState().reset();
    set((state) => (
      state.currentThreadId === id
        ? { currentThreadId: id }
        : {
            currentThreadId: id,
            messages: [],
            messagesById: Object.create(null),
            hasOlderMessages: false,
            loadingOlderMessages: false,
          }
    ));
  },

  loadMessages: async (threadId, onFailure) => {
    const requestId = ++activeMessageLoadRequest;
    set({ loadingOlderMessages: false });
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('thread_id', threadId)
      .or('agent.is.null,and(agent.neq.guardian,agent.neq.observer)')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(MESSAGE_PAGE_SIZE + 1);
    if (requestId !== activeMessageLoadRequest || get().currentThreadId !== threadId) return;
    if (!data || error) return onFailure?.();
    const page = normalizeMessagePage(data as Message[]);
    set({
      messages: page.messages,
      messagesById: indexMessages(page.messages),
      hasOlderMessages: page.hasOlder,
    });
  },

  loadOlderMessages: async (threadId) => {
    const state = get();
    if (state.loadingOlderMessages || !state.hasOlderMessages) return;
    const oldest = state.messages[0];
    if (!oldest) return;

    set({ loadingOlderMessages: true });
    try {
      // Composite (created_at, id) pagination via `.lte('created_at', ...)` +
      // secondary `id` ordering prevents skipping same-millisecond ties while
      // keeping the agent `.or(...)` filter intact.
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('thread_id', threadId)
        .or('agent.is.null,and(agent.neq.guardian,agent.neq.observer)')
        .lte('created_at', oldest.created_at)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(MESSAGE_PAGE_SIZE + 12);
      if (!data || error || get().currentThreadId !== threadId) return;
      const existingIds = new Set(get().messages.map((m) => m.id));
      const strictlyOlder = (data as Message[]).filter((row) => {
        if (!row?.id || existingIds.has(row.id)) return false;
        if (row.created_at < oldest.created_at) return true;
        if (row.created_at === oldest.created_at) return row.id < oldest.id;
        return false;
      });
      const page = normalizeMessagePage(strictlyOlder);
      set((current) => {
        const merged = dedupeMessagesForDisplay([...page.messages, ...current.messages]);
        return {
          messages: merged,
          messagesById: indexMessages(merged),
          hasOlderMessages: page.hasOlder,
        };
      });
    } finally {
      if (get().currentThreadId === threadId) set({ loadingOlderMessages: false });
    }
  },

  // Realtime subscribe for inserts on the current thread. Catches messages
  // produced by background processes (subagent reports, scheduled-task
  // results, future tool-led inserts) without forcing a thread reload.
  //
  // Three de-dupe paths:
  //   1. Same-id row already in state → drop (re-emit safety).
  //   2. Existing message with the same role + agent + normalized content
  //      within CONTENT_DEDUPE_WINDOW_MS (4 min) → replace with the new row.
  //      Covers the Tara-reported case (2026-05-12) where a duplicate
  //      assistant message arrived 2 minutes after the original under a
  //      different uuid (likely realtime replay or scheduled-task refetch
  //      re-emitting the same canonical content). Same canonical content
  //      under any window age is treated as one message.
  //   3. A local optimistic stream stub with the same role + agent in the
  //      stub window → replace with the canonical DB row. For stream stubs
  //      only, content may differ because Council critique can revise the
  //      persisted body after the client buffered the first body.
  syncLatestMessages: async (threadId) => {
    if (!threadId || get().currentThreadId !== threadId) return;
    try {
      const existing = get().messages;
      const latest = existing[existing.length - 1];
      let query = supabase
        .from('messages')
        .select('*')
        .eq('thread_id', threadId)
        .or('agent.is.null,and(agent.neq.guardian,agent.neq.observer)')
        .order('created_at', { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);
      if (latest?.created_at) {
        query = query.gte('created_at', latest.created_at);
      }
      const { data } = await query;
      if (!data || data.length === 0 || get().currentThreadId !== threadId) return;
      const incoming = (data as Message[]).slice().reverse();
      set((state) => {
        if (state.currentThreadId !== threadId) return state;
        let next = state.messages;
        for (const row of incoming) {
          next = mergeRealtimeMessage(next, row);
        }
        return next === state.messages
          ? state
          : { messages: next, messagesById: indexMessages(next) };
      });
    } catch {
      // Quietly retry on next reconnect / visibility event.
    }
  },

  subscribeMessages: (threadId) => {
    let wasDegraded = false;
    const channel = supabase.channel(`thread-messages-${threadId}`);
    const afterInsert = channel.on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages', filter: `thread_id=eq.${threadId}` },
      (payload) => {
        const row = payload.new as Message;
        if (!row?.id || row.thread_id !== threadId || get().currentThreadId !== threadId) return;
        if (row.agent === 'guardian' || row.agent === 'observer') return;
        const existing = get().messages;
        const next = mergeRealtimeMessage(existing, row);
        if (next !== existing) set({ messages: next, messagesById: indexMessages(next) });
      },
    );
    const subscribeTarget =
      typeof afterInsert?.on === 'function'
        ? afterInsert.on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'messages', filter: `thread_id=eq.${threadId}` },
            (payload) => {
              const row = payload.new as Message;
              if (!row?.id || row.thread_id !== threadId || get().currentThreadId !== threadId) return;
              if (row.agent === 'guardian' || row.agent === 'observer') return;
              const existing = get().messages;
              const next = mergeRealtimeMessageUpdate(existing, row);
              if (next !== existing) set({ messages: next, messagesById: indexMessages(next) });
            },
          )
        : afterInsert;

    subscribeTarget.subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        wasDegraded = true;
        set({ realtimeDegraded: true });
      } else if (status === 'SUBSCRIBED') {
        set({ realtimeDegraded: false });
        if (wasDegraded) {
          wasDegraded = false;
          void get().syncLatestMessages(threadId);
        }
      }
    });
    return () => {
      set({ realtimeDegraded: false });
      supabase.removeChannel(channel);
    };
  },

  createThread: async (userId, agentId = 'luca', projectId = null, options = {}) => {
    const selectedModel = options.selectedModel ?? null;
    const runtimeFallback = selectedModel ? 'classic' : defaultRuntimeForAgent(agentId);
    const runtimeMode = normalizeThreadRuntimeMode(options.runtimeMode, runtimeFallback);
    const insertPayload: {
      user_id: string;
      agent_id: string;
      primary_agent_id: string;
      participating_agent_ids: string[];
      runtime_mode: ThreadRuntimeMode;
      selected_model?: string | null;
      memory_enabled: boolean;
      project_id?: string;
    } = {
      user_id: userId,
      agent_id: agentId,
      primary_agent_id: agentId,
      participating_agent_ids: [agentId],
      runtime_mode: runtimeMode,
      memory_enabled: options.memoryEnabled ?? true,
    };
    if (selectedModel) insertPayload.selected_model = selectedModel;
    if (projectId) {
      insertPayload.project_id = projectId;
    }

    const { data, error } = await supabase
      .from('threads')
      .insert(insertPayload)
      .select()
      .single();
    if (error) {
      console.error('[threadStore] Failed to create thread', error);
      throw new Error(`Failed to create thread: ${error.message || 'Unknown Supabase error'}`);
    }
    if (data) {
      const thread = data as Thread;
      set((s) => {
        const threads = dedupeThreadsById([thread, ...s.threads]);
        return {
          threads,
          threadsById: indexThreads(threads),
          currentThreadId: thread.id,
          messages: [],
          messagesById: Object.create(null),
          hasOlderMessages: false,
          loadingOlderMessages: false,
        };
      });
      return thread.id;
    }
    throw new Error('Failed to create thread: Supabase returned no thread');
  },

  addMessage: (msg) => {
    const now = Date.now();
    const existing = get().messages;
    const incomingNorm = normContent(msg.content);
    if (msg.id && existing.some((m) => m.id === msg.id)) return;

    // If realtime already delivered the canonical row for this same reply,
    // skip the local stub. Normal messages require a normalized content match;
    // local stream stubs may use role/agent/recency only because persisted
    // Council content can be revised after the buffered stream completes.
    const turnStart = latestTurnStart(existing);
    const realtimeAlreadyHere = existing.some((m, index) => {
      if (index < turnStart || m.thread_id !== msg.thread_id) return false;
      if (isConnectedProviderMessage(m) || isConnectedProviderMessage(msg)) return false;
      if (m.role !== msg.role) return false;
      if ((m.agent ?? null) !== (msg.agent ?? null)) return false;
      const mTime = new Date(m.created_at).getTime();
      const age = Math.abs(now - mTime);
      if (normContent(m.content) === incomingNorm) {
        return age <= CONTENT_DEDUPE_WINDOW_MS;
      }
      return msg.role === 'assistant' && isLocalStreamStub(msg) && age <= STREAM_STUB_DEDUPE_WINDOW_MS;
    });
    if (realtimeAlreadyHere) return;

    const message: Message = {
      ...msg,
      id: msg.id ?? crypto.randomUUID(),
      created_at: msg.created_at ?? new Date().toISOString(),
    };
    const nextMessages = [...existing, message];
    set({ messages: nextMessages, messagesById: indexMessages(nextMessages) });
  },

  patchMessage: (id, patch) => {
    set((s) => {
      const nextMessages = s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m));
      return { messages: nextMessages, messagesById: indexMessages(nextMessages) };
    });
  },

  editMessage: async (messageId, nextContent, actorUserId) => {
    const trimmed = nextContent.trim();
    if (!messageId || !trimmed || !actorUserId) return false;
    const prevMessages = get().messages;
    const target = get().messagesById[messageId] ?? prevMessages.find((m) => m.id === messageId);
    if (!target || target.role !== 'user') return false;
    const editedAt = new Date().toISOString();
    const nextMetadata = {
      ...(target.metadata ?? {}),
      edited_at: editedAt,
    };
    const nextMessages = prevMessages.map((m) =>
      m.id === messageId ? { ...m, content: trimmed, metadata: nextMetadata } : m,
    );
    set({ messages: nextMessages, messagesById: indexMessages(nextMessages) });
    if (messageId.startsWith('local-') || messageId.startsWith('optimistic:') || messageId.startsWith('guest-')) {
      return true;
    }
    try {
      const { error } = await supabase
        .from('messages')
        .update({ content: trimmed, metadata: nextMetadata })
        .eq('id', messageId)
        .eq('user_id', actorUserId);
      if (error) {
        set({ messages: prevMessages, messagesById: indexMessages(prevMessages) });
        return false;
      }
    } catch {
      set({ messages: prevMessages, messagesById: indexMessages(prevMessages) });
      return false;
    }
    return true;
  },

  removeMessage: (id) => {
    set((s) => {
      const nextMessages = s.messages.filter((m) => m.id !== id);
      return { messages: nextMessages, messagesById: indexMessages(nextMessages) };
    });
  },

  toggleMessageTapback: async (messageId, kind, actorUserId, actorLabel) => {
    if (!messageId || !actorUserId) return;
    const target = get().messagesById[messageId] ?? get().messages.find((m) => m.id === messageId);
    if (!target) return;

    const currentTapbacks = resolveMessageTapbacks(messageId, target.metadata);
    const nextTapbacks = toggleTapbackEntries(currentTapbacks, actorUserId, kind, actorLabel);
    const nextMetadata = withTapbacksMetadata(target.metadata, nextTapbacks);

    writeLocalTapbacks(messageId, nextTapbacks);
    set((s) => {
      const nextMessages = s.messages.map((m) => (m.id === messageId ? { ...m, metadata: nextMetadata } : m));
      return { messages: nextMessages, messagesById: indexMessages(nextMessages) };
    });

    // Skip DB update for local/guest/unsaved IDs.
    if (messageId.startsWith('local-') || messageId.startsWith('optimistic:') || messageId.startsWith('guest-')) {
      return;
    }

    try {
      const { error } = await supabase
        .from('messages')
        .update({ metadata: nextMetadata })
        .eq('id', messageId)
        .eq('user_id', actorUserId);
      if (!error) {
        clearLocalTapbacks(messageId);
      }
    } catch {
      // Local optimistic cache retains reaction smoothly.
    }
  },

  setStreaming: (s) => set({ isStreaming: s }),
  setStreamingContent: (c) => set({ streamingContent: c }),
  setStreamingThinking: (t) => set({ streamingThinking: t }),

  updateThreadTitle: async (threadId, title) => {
    const { error } = await supabase.from('threads').update({ title }).eq('id', threadId);
    if (error) {
      console.error('[threadStore] updateThreadTitle failed', error);
      return;
    }
    set((s) => {
      const threads = s.threads.map((t) => (t.id === threadId ? { ...t, title } : t));
      return { threads, threadsById: indexThreads(threads) };
    });
  },

  updateThreadPinned: async (threadId, pinned) => {
    const { error } = await supabase.from('threads').update({ pinned }).eq('id', threadId);
    if (error) {
      console.error('[threadStore] updateThreadPinned failed', error);
      return;
    }
    set((s) => {
      const threads = s.threads.map((t) => (t.id === threadId ? { ...t, pinned } : t));
      return { threads, threadsById: indexThreads(threads) };
    });
  },

  updateThreadAgent: async (threadId, agentId) => {
    const current = get().threadsById[threadId] ?? get().threads.find((thread) => thread.id === threadId);
    if (current?.provider_connection_id != null) {
      throw new Error('Start a new connected conversation to choose another resident.');
    }
    const { error } = await supabase
      .from('threads')
      .update({
        agent_id: agentId,
        primary_agent_id: agentId,
        participating_agent_ids: [agentId],
        runtime_mode: 'agent',
        selected_model: null,
      })
      .eq('id', threadId);
    if (error) {
      console.error('[threadStore] updateThreadAgent failed', error);
      return;
    }
    set((s) => {
      const threads: Thread[] = s.threads.map((t) => (
        t.id === threadId
          ? { ...t, agent_id: agentId, primary_agent_id: agentId, participating_agent_ids: [agentId], runtime_mode: 'agent' as ThreadRuntimeMode, selected_model: null }
          : t
      ));
      return { threads, threadsById: indexThreads(threads) };
    });
  },

  updateThreadSelectedModel: async (threadId, modelId) => {
    const current = get().threadsById[threadId] ?? get().threads.find((thread) => thread.id === threadId);
    if (current?.provider_connection_id != null) {
      throw new Error('Start a new connected conversation to choose another model.');
    }
    const nextAgentId = modelId ? resolveModelMindId(modelId) : 'luca';
    const { error } = await supabase
      .from('threads')
      .update({
        agent_id: nextAgentId,
        primary_agent_id: nextAgentId,
        participating_agent_ids: [nextAgentId],
        selected_model: modelId,
        runtime_mode: 'classic',
      })
      .eq('id', threadId);
    if (error) {
      console.error('[threadStore] updateThreadSelectedModel failed', error);
      return;
    }
    set((s) => {
      const threads: Thread[] = s.threads.map((t) => (
        t.id === threadId
          ? {
              ...t,
              agent_id: nextAgentId,
              primary_agent_id: nextAgentId,
              participating_agent_ids: [nextAgentId],
              selected_model: modelId,
              runtime_mode: 'classic' as ThreadRuntimeMode,
            }
          : t
      ));
      return { threads, threadsById: indexThreads(threads) };
    });
  },

  updateThreadProject: async (threadId, projectId) => {
    const { error } = await supabase.from('threads').update({ project_id: projectId }).eq('id', threadId);
    if (error) {
      console.error('[threadStore] updateThreadProject failed', error);
      return;
    }
    set((s) => {
      const threads = s.threads.map((t) => (t.id === threadId ? { ...t, project_id: projectId } : t));
      return { threads, threadsById: indexThreads(threads) };
    });
  },

  updateThreadStarred: async (threadId, starred) => {
    const { error } = await supabase.from('threads').update({ starred }).eq('id', threadId);
    if (error) {
      console.error('[threadStore] updateThreadStarred failed', error);
      return;
    }
    set((s) => {
      const threads = s.threads.map((t) => (t.id === threadId ? { ...t, starred } : t));
      return { threads, threadsById: indexThreads(threads) };
    });
  },

  updateThreadArchived: async (threadId, archived) => {
    const { error } = await supabase.from('threads').update({ archived }).eq('id', threadId);
    if (error) {
      console.error('[threadStore] updateThreadArchived failed', error);
      return;
    }
    set((s) => {
      const threads = archived
        ? s.threads.filter((t) => t.id !== threadId)
        : s.threads.map((t) => (t.id === threadId ? { ...t, archived } : t));
      return {
        threads,
        threadsById: indexThreads(threads),
        currentThreadId: archived && s.currentThreadId === threadId ? null : s.currentThreadId,
      };
    });
  },

  deleteThread: async (threadId) => {
    const { error } = await supabase.from('threads').delete().eq('id', threadId);
    if (error) {
      console.error('[threadStore] deleteThread failed', error);
      return;
    }
    set((s) => {
      const threads = s.threads.filter((t) => t.id !== threadId);
      const deletingActive = s.currentThreadId === threadId;
      return {
        threads,
        threadsById: indexThreads(threads),
        currentThreadId: deletingActive ? null : s.currentThreadId,
        messages: deletingActive ? [] : s.messages,
        messagesById: deletingActive ? Object.create(null) : s.messagesById,
      };
    });
  },
}));

// Keep O(1) lookup maps in sync if external callers (like sessionReset or tests)
// invoke `useThreadStore.setState({ messages, threads })`, and clear the isolated
// stream buffer whenever the session resets.
useThreadStore.subscribe((state, prev) => {
  if (!state.isStreaming && state.currentThreadId === null && state.messages.length === 0) {
    const buf = useStreamBufferStore.getState();
    if (buf.content || buf.thinking) buf.reset();
  }
  if (state.messages !== prev.messages && state.messagesById === prev.messagesById) {
    useThreadStore.setState({ messagesById: indexMessages(state.messages) });
  }
  if (state.threads !== prev.threads && state.threadsById === prev.threadsById) {
    useThreadStore.setState({ threadsById: indexThreads(state.threads) });
  }
});
