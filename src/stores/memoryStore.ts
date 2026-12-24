import { create } from 'zustand';
import { supabase } from '@/integrations/supabase/client';

const ENGRAM_STATES = ['active', 'consolidating', 'dormant', 'archived'] as const;
const ENGRAM_TYPES = ['episodic', 'semantic', 'procedural', 'belief'] as const;

export const ENGRAM_PAGE_SIZE = 500;
export const ENGRAM_MAX_ROWS = 5000;
export const CONNECTION_PAGE_SIZE = 1000;
export const CONNECTION_MAX_ROWS = 10000;
const LOAD_ALL_CACHE_TTL_MS = 60_000;
const AGENT_SNAPSHOT_TTL_MS = 3 * 60_000;
const AGENT_SNAPSHOT_MAX = 4;

interface AgentMemorySnapshot {
  engrams: Engram[];
  connections: Connection[];
  beliefs: Belief[];
  memories: Memory[];
  loadedAt: number;
}

const agentSnapshotCache = new Map<string, AgentMemorySnapshot>();

function saveAgentSnapshot(key: string, snap: AgentMemorySnapshot) {
  if (agentSnapshotCache.has(key)) {
    agentSnapshotCache.delete(key);
  }
  agentSnapshotCache.set(key, snap);
  while (agentSnapshotCache.size > AGENT_SNAPSHOT_MAX) {
    const oldest = agentSnapshotCache.keys().next().value;
    if (oldest) agentSnapshotCache.delete(oldest);
    else break;
  }
}

function syncCurrentSnapshot(state: Pick<MemoryState, 'loadedKey' | 'loadedAt' | 'engrams' | 'connections' | 'beliefs' | 'memories'>) {
  if (!state.loadedKey) return;
  saveAgentSnapshot(state.loadedKey, {
    engrams: state.engrams,
    connections: state.connections,
    beliefs: state.beliefs,
    memories: state.memories,
    loadedAt: state.loadedAt || Date.now(),
  });
}

export function isReadableEngram(
  engram: Pick<Engram, 'state' | 'content_hidden_at' | 'content_integrity_status'>,
): boolean {
  return (
    engram.state !== 'archived' &&
    !engram.content_hidden_at &&
    engram.content_integrity_status !== 'rejected'
  );
}

type MemoryLoadLayer = 'memories' | 'engrams' | 'connections' | 'beliefs';

export const ENGRAM_UI_SELECT = [
  'id',
  'user_id',
  'agent_id',
  'content',
  'engram_type',
  'strength',
  'stability',
  'accessibility',
  'emotional_valence',
  'emotional_arousal',
  'surprise_score',
  'source_context',
  'tags',
  'state',
  'last_accessed_at',
  'access_count',
  'created_at',
  'updated_at',
  'content_integrity_status',
  'content_integrity_reason',
  'content_hidden_at',
].join(',');

export interface Engram {
  id: string;
  user_id: string;
  agent_id: string;
  content: string;
  engram_type: 'episodic' | 'semantic' | 'procedural' | 'belief';
  strength: number;
  stability: number;
  accessibility: number;
  emotional_valence: number;
  emotional_arousal: number;
  surprise_score: number;
  source_context: Record<string, unknown>;
  tags: string[];
  state: 'active' | 'consolidating' | 'dormant' | 'archived';
  last_accessed_at: string;
  access_count: number;
  created_at: string;
  updated_at: string;
  content_integrity_status?: 'valid' | 'suspect' | 'rejected';
  content_integrity_reason?: string | null;
  content_hidden_at?: string | null;
}

export interface Connection {
  id: string;
  user_id: string;
  agent_id: string;
  source_id: string;
  target_id: string;
  connection_type: string;
  weight: number;
  created_at: string;
}

export interface Belief {
  id: string;
  user_id: string;
  agent_id: string;
  content: string;
  confidence: number;
  confidence_tier?: string;
  supporting_engram_ids: string[];
  contradicting_engram_ids: string[];
  tags?: string[];
  domain?: string;
  created_at: string;
  updated_at?: string;
  content_integrity_status?: 'valid' | 'suspect' | 'rejected';
  content_integrity_reason?: string | null;
  content_hidden_at?: string | null;
}

export interface Memory {
  id: string;
  content: string;
  memory_type: string;
  confidence: number;
  confidence_source: string | null;
  emotional_valence: number | null;
  emotional_intensity: number | null;
  detail_level: string | null;
  narrative_thread: string | null;
  tags: string[] | null;
  summary: string | null;
  staleness_risk: string | null;
  estimated_date: string | null;
  needs_confirmation: boolean | null;
  is_deleted: boolean | null;
  is_pinned?: boolean | null;
  created_at: string;
  updated_at: string;
  content_integrity_status?: 'valid' | 'suspect' | 'rejected';
  content_integrity_reason?: string | null;
  content_hidden_at?: string | null;
}

interface MemoryFilters {
  engram_type: string | null;
  state: string | null;
  sort: 'recency' | 'strength' | 'stability' | 'access_count';
  search: string;
}

function countActiveEngrams(engrams: readonly Engram[]): number {
  let count = 0;
  for (const e of engrams) {
    if (e.state !== 'archived' && e.content_integrity_status !== 'rejected') {
      count += 1;
    }
  }
  return count;
}

interface MemoryState {
  engrams: Engram[];
  activeEngramCount: number;
  connections: Connection[];
  beliefs: Belief[];
  memories: Memory[];
  selectedEngram: Engram | null;
  filters: MemoryFilters;
  loading: boolean;
  loadErrors: Partial<Record<MemoryLoadLayer, string>>;
  setSelectedEngram: (engram: Engram | null) => void;
  setFilters: (filters: Partial<MemoryFilters>) => void;
  setMemories: (memories: Memory[]) => void;
  clearLoadErrors: () => void;
  loadEngrams: (userId: string, agentId?: string) => Promise<void>;
  loadConnections: (userId: string, agentId?: string) => Promise<void>;
  loadBeliefs: (userId: string, agentId?: string) => Promise<void>;
  loadMemories: (userId: string, agentId?: string) => Promise<void>;
  loadAll: (userId: string, agentId?: string, force?: boolean) => Promise<void>;
  loadedKey: string | null;
  loadedAt: number;
  upsertEngram: (e: Engram) => void;
  removeEngram: (id: string) => void;
  /** Apply a mutation to its originating scope without inserting it into the active mind. */
  upsertEngramInScope: (scopeKey: string, e: Engram) => void;
  removeEngramInScope: (scopeKey: string, id: string) => void;
  upsertConnection: (c: Connection) => void;
  removeConnection: (id: string) => void;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function tagsOrEmpty(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === 'string') : [];
}

function isEngramState(value: unknown): value is Engram['state'] {
  return typeof value === 'string' && (ENGRAM_STATES as readonly string[]).includes(value);
}

function isEngramType(value: unknown): value is Engram['engram_type'] {
  return typeof value === 'string' && (ENGRAM_TYPES as readonly string[]).includes(value);
}

export function normalizeEngramRow(row: Record<string, unknown>): Engram {
  const now = new Date().toISOString();

  return {
    id: String(row.id ?? ''),
    user_id: String(row.user_id ?? ''),
    agent_id: String(row.agent_id ?? 'luca'),
    content: String(row.content ?? ''),
    engram_type: isEngramType(row.engram_type) ? row.engram_type : 'episodic',
    strength: numberOr(row.strength, 0),
    stability: numberOr(row.stability, 0),
    accessibility: numberOr(row.accessibility, 0),
    emotional_valence: numberOr(row.emotional_valence, 0),
    emotional_arousal: numberOr(row.emotional_arousal, 0),
    surprise_score: numberOr(row.surprise_score, 0),
    source_context: (row.source_context && typeof row.source_context === 'object' && !Array.isArray(row.source_context))
      ? row.source_context as Record<string, unknown>
      : {},
    tags: tagsOrEmpty(row.tags),
    state: isEngramState(row.state) ? row.state : 'active',
    last_accessed_at: stringOr(row.last_accessed_at, stringOr(row.created_at, now)),
    access_count: numberOr(row.access_count, 0),
    created_at: stringOr(row.created_at, now),
    updated_at: stringOr(row.updated_at, stringOr(row.created_at, now)),
    content_integrity_status: row.content_integrity_status === 'suspect' || row.content_integrity_status === 'rejected' ? row.content_integrity_status : 'valid',
    content_integrity_reason: typeof row.content_integrity_reason === 'string' ? row.content_integrity_reason : null,
    content_hidden_at: typeof row.content_hidden_at === 'string' ? row.content_hidden_at : null,
  };
}

function formatLoadError(error: { message?: string; code?: string; details?: string; hint?: string } | null): string {
  if (!error) return 'Unknown load failure.';
  return [error.message, error.code, error.details, error.hint].filter(Boolean).join(' ');
}

const inflightLoadAll = new Map<string, Promise<void>>();
// Only the most recently requested user+agent scope may commit to the shared
// store. Older requests still finish (and can be reused), but never overwrite
// the mind the person switched to while their network request was in flight.
let latestLoadAllKey: string | null = null;

/** Prevent pending reads from repopulating account data after logout. */
export function invalidateMemoryLoads(): void {
  latestLoadAllKey = null;
  agentSnapshotCache.clear();
}

export const useMemoryStore = create<MemoryState>((set, get) => {
  const setLoadError = (layer: MemoryLoadLayer, error: { message?: string; code?: string; details?: string; hint?: string } | null) => {
    const message = formatLoadError(error);
    console.warn(`[memoryStore] ${layer} load failed: ${message}`);
    set((state) => ({ loadErrors: { ...state.loadErrors, [layer]: message } }));
  };

  const clearLoadError = (layer: MemoryLoadLayer) => {
    set((state) => {
      if (!state.loadErrors[layer]) return {};
      const next = { ...state.loadErrors };
      delete next[layer];
      return { loadErrors: next };
    });
  };

  const fetchMemoriesRows = async (userId: string, agentId: string) => {
    const { data, error } = await supabase
      .from('memories')
      .select('*')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (error) return { ok: false as const, error };
    return {
      ok: true as const,
      rows: ((data ?? []) as Memory[]).filter((memory) =>
        !memory.content_hidden_at && memory.content_integrity_status !== 'rejected'
      ),
    };
  };

  const fetchEngramsRows = async (userId: string, agentId: string) => {
    const collected: Engram[] = [];
    const seen = new Set<string>();
    const appendBatch = (batch: Array<Record<string, unknown>>) => {
      for (const row of batch) {
        const engram = normalizeEngramRow(row);
        if (!engram.id || seen.has(engram.id)) continue;
        seen.add(engram.id);
        // Keep active, consolidating (readable), and dormant ("gone quiet") rows;
        // exclude only archived, hidden, and rejected records.
        if (isReadableEngram(engram)) {
          collected.push(engram);
        }
      }
    };

    const firstTo = Math.min(ENGRAM_PAGE_SIZE, ENGRAM_MAX_ROWS) - 1;
    const first = await supabase
      .from('engrams')
      .select(ENGRAM_UI_SELECT)
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .order('created_at', { ascending: false })
      .range(0, firstTo);

    if (first.error) return { ok: false as const, error: first.error };
    const firstBatch = (first.data ?? []) as unknown as Array<Record<string, unknown>>;
    appendBatch(firstBatch);
    if (firstBatch.length < ENGRAM_PAGE_SIZE) {
      return { ok: true as const, rows: collected };
    }

    // Fetch page 2 before fanning out so small/medium archives never issue
    // speculative empty requests, then parallelize remaining pages in waves of 3
    // without forcing a full-table COUNT(*) scan.
    const secondTo = Math.min(ENGRAM_PAGE_SIZE * 2, ENGRAM_MAX_ROWS) - 1;
    if (ENGRAM_PAGE_SIZE < ENGRAM_MAX_ROWS) {
      const second = await supabase
        .from('engrams')
        .select(ENGRAM_UI_SELECT)
        .eq('user_id', userId)
        .eq('agent_id', agentId)
        .order('created_at', { ascending: false })
        .range(ENGRAM_PAGE_SIZE, secondTo);
      if (second.error) return { ok: false as const, error: second.error };
      const secondBatch = (second.data ?? []) as unknown as Array<Record<string, unknown>>;
      appendBatch(secondBatch);
      if (secondBatch.length < ENGRAM_PAGE_SIZE) {
        return { ok: true as const, rows: collected };
      }
    }

    const WAVE_SIZE = 3;
    for (let waveStart = ENGRAM_PAGE_SIZE * 2; waveStart < ENGRAM_MAX_ROWS; waveStart += ENGRAM_PAGE_SIZE * WAVE_SIZE) {
      const offsets: number[] = [];
      for (let i = 0; i < WAVE_SIZE; i += 1) {
        const from = waveStart + i * ENGRAM_PAGE_SIZE;
        if (from >= ENGRAM_MAX_ROWS) break;
        offsets.push(from);
      }
      const pages = await Promise.all(
        offsets.map((from) =>
          supabase
            .from('engrams')
            .select(ENGRAM_UI_SELECT)
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .range(from, Math.min(from + ENGRAM_PAGE_SIZE, ENGRAM_MAX_ROWS) - 1),
        ),
      );
      let reachedEnd = false;
      for (const page of pages) {
        if (page.error) return { ok: false as const, error: page.error };
        const batch = (page.data ?? []) as unknown as Array<Record<string, unknown>>;
        appendBatch(batch);
        if (batch.length < ENGRAM_PAGE_SIZE) {
          reachedEnd = true;
        }
      }
      if (reachedEnd) break;
    }

    return { ok: true as const, rows: collected };
  };

  const fetchConnectionsRows = async (userId: string, agentId: string) => {
    const collected: Connection[] = [];
    const seen = new Set<string>();
    const appendBatch = (batch: Connection[]) => {
      for (const conn of batch) {
        const key = conn.id || `${conn.source_id}:${conn.target_id}:${conn.connection_type}`;
        if (seen.has(key)) continue;
        seen.add(key);
        collected.push(conn);
      }
    };

    const firstTo = Math.min(CONNECTION_PAGE_SIZE, CONNECTION_MAX_ROWS) - 1;
    const first = await supabase
      .from('connections')
      .select('*')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .order('created_at', { ascending: false })
      .range(0, firstTo);

    if (first.error) return { ok: false as const, error: first.error };
    const firstBatch = (first.data ?? []) as Connection[];
    appendBatch(firstBatch);
    if (firstBatch.length < CONNECTION_PAGE_SIZE) {
      return { ok: true as const, rows: collected };
    }

    const secondTo = Math.min(CONNECTION_PAGE_SIZE * 2, CONNECTION_MAX_ROWS) - 1;
    if (CONNECTION_PAGE_SIZE < CONNECTION_MAX_ROWS) {
      const second = await supabase
        .from('connections')
        .select('*')
        .eq('user_id', userId)
        .eq('agent_id', agentId)
        .order('created_at', { ascending: false })
        .range(CONNECTION_PAGE_SIZE, secondTo);
      if (second.error) return { ok: false as const, error: second.error };
      const secondBatch = (second.data ?? []) as Connection[];
      appendBatch(secondBatch);
      if (secondBatch.length < CONNECTION_PAGE_SIZE) {
        return { ok: true as const, rows: collected };
      }
    }

    const WAVE_SIZE = 3;
    for (let waveStart = CONNECTION_PAGE_SIZE * 2; waveStart < CONNECTION_MAX_ROWS; waveStart += CONNECTION_PAGE_SIZE * WAVE_SIZE) {
      const offsets: number[] = [];
      for (let i = 0; i < WAVE_SIZE; i += 1) {
        const from = waveStart + i * CONNECTION_PAGE_SIZE;
        if (from >= CONNECTION_MAX_ROWS) break;
        offsets.push(from);
      }
      const pages = await Promise.all(
        offsets.map((from) =>
          supabase
            .from('connections')
            .select('*')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .range(from, Math.min(from + CONNECTION_PAGE_SIZE, CONNECTION_MAX_ROWS) - 1),
        ),
      );
      let reachedEnd = false;
      for (const page of pages) {
        if (page.error) return { ok: false as const, error: page.error };
        const batch = (page.data ?? []) as Connection[];
        appendBatch(batch);
        if (batch.length < CONNECTION_PAGE_SIZE) {
          reachedEnd = true;
        }
      }
      if (reachedEnd) break;
    }

    return { ok: true as const, rows: collected };
  };

  const fetchBeliefsRows = async (userId: string, agentId: string) => {
    const { data, error } = await supabase
      .from('beliefs')
      .select('*')
      .eq('user_id', userId)
      .eq('agent_id', agentId)
      .order('confidence', { ascending: false })
      .limit(1000);
    if (error) return { ok: false as const, error };
    return {
      ok: true as const,
      rows: ((data ?? []) as Belief[]).filter((belief) =>
        !belief.content_hidden_at && belief.content_integrity_status !== 'rejected'
      ),
    };
  };

  return ({
  engrams: [],
  activeEngramCount: 0,
  connections: [],
  beliefs: [],
  memories: [],
  selectedEngram: null,
  loading: false,
  loadErrors: {},
  loadedKey: null,
  loadedAt: 0,
  filters: { engram_type: null, state: null, sort: 'recency', search: '' },

  setSelectedEngram: (engram) => set({ selectedEngram: engram }),
  setFilters: (partial) => set({ filters: { ...get().filters, ...partial } }),
  setMemories: (memories) => set({ memories }),
  clearLoadErrors: () => set({ loadErrors: {} }),

  loadMemories: async (userId, agentId = 'luca') => {
    const res = await fetchMemoriesRows(userId, agentId);
    if (!res.ok) {
      setLoadError('memories', res.error);
      return;
    }
    clearLoadError('memories');
    set({ memories: res.rows });
  },

  loadEngrams: async (userId, agentId = 'luca') => {
    const res = await fetchEngramsRows(userId, agentId);
    if (!res.ok) {
      setLoadError('engrams', res.error);
      return;
    }
    clearLoadError('engrams');
    set({ engrams: res.rows, activeEngramCount: countActiveEngrams(res.rows) });
  },

  loadConnections: async (userId, agentId = 'luca') => {
    const res = await fetchConnectionsRows(userId, agentId);
    if (!res.ok) {
      setLoadError('connections', res.error);
      return;
    }
    clearLoadError('connections');
    set({ connections: res.rows });
  },

  loadBeliefs: async (userId, agentId = 'luca') => {
    const res = await fetchBeliefsRows(userId, agentId);
    if (!res.ok) {
      setLoadError('beliefs', res.error);
      return;
    }
    clearLoadError('beliefs');
    set({ beliefs: res.rows });
  },

  loadAll: async (userId, agentId = 'luca', force = false) => {
    const key = `${userId}:${agentId}`;
    latestLoadAllKey = key;
    const state = get();
    if (
      !force &&
      state.loadedKey === key &&
      Date.now() - state.loadedAt < LOAD_ALL_CACHE_TTL_MS
    ) {
      return;
    }

    // Instant switch between recently viewed minds (e.g. flipping Luca <-> Astra
    // in the right drawer) without re-downloading thousands of engrams & links.
    if (!force && state.loadedKey !== key) {
      const cached = agentSnapshotCache.get(key);
      if (cached && Date.now() - cached.loadedAt < AGENT_SNAPSHOT_TTL_MS) {
        // Touch LRU order
        saveAgentSnapshot(key, cached);
        set({
          engrams: cached.engrams,
          activeEngramCount: countActiveEngrams(cached.engrams),
          connections: cached.connections,
          beliefs: cached.beliefs,
          memories: cached.memories,
          loading: false,
          loadErrors: {},
          loadedKey: key,
          loadedAt: cached.loadedAt,
        });
        return;
      }
    }

    const existing = inflightLoadAll.get(key);
    if (existing && !force) return existing;

    const job = (async () => {
      // Clear stale rows immediately when switching agents so one mind never flashes in another's frame.
      if (get().loadedKey && get().loadedKey !== key) {
        set({
          engrams: [],
          activeEngramCount: 0,
          connections: [],
          beliefs: [],
          memories: [],
          loading: true,
          // The cleared rows no longer belong to the previous mind, so a quick
          // switch back must reload or restore it instead of trusting the cache.
          loadedKey: null,
          loadedAt: 0,
        });
      } else {
        set({ loading: true });
      }
      try {
        const [memRes, engRes, connRes, belRes] = await Promise.all([
          fetchMemoriesRows(userId, agentId),
          fetchEngramsRows(userId, agentId),
          fetchConnectionsRows(userId, agentId),
          fetchBeliefsRows(userId, agentId),
        ]);

        if (latestLoadAllKey !== key) {
          // Superseded: never commit, but do not leave the view loading when
          // the newer request was served without a network read of its own.
          if (!latestLoadAllKey || !inflightLoadAll.has(latestLoadAllKey)) set({ loading: false });
          return;
        }

        // Commit engrams & connections in a single atomic state update so The Mind
        // never mounts with loaded engrams and zero connections.
        const nextErrors: Partial<Record<MemoryLoadLayer, string>> = { ...get().loadErrors };
        const patch: Partial<MemoryState> = {};

        if (memRes.ok) {
          delete nextErrors.memories;
          patch.memories = memRes.rows;
        } else {
          const msg = formatLoadError(memRes.error);
          console.warn(`[memoryStore] memories load failed: ${msg}`);
          nextErrors.memories = msg;
        }
        if (engRes.ok) {
          delete nextErrors.engrams;
          patch.engrams = engRes.rows;
          patch.activeEngramCount = countActiveEngrams(engRes.rows);
        } else {
          const msg = formatLoadError(engRes.error);
          console.warn(`[memoryStore] engrams load failed: ${msg}`);
          nextErrors.engrams = msg;
        }
        if (connRes.ok) {
          delete nextErrors.connections;
          patch.connections = connRes.rows;
        } else {
          const msg = formatLoadError(connRes.error);
          console.warn(`[memoryStore] connections load failed: ${msg}`);
          nextErrors.connections = msg;
        }
        if (belRes.ok) {
          delete nextErrors.beliefs;
          patch.beliefs = belRes.rows;
        } else {
          const msg = formatLoadError(belRes.error);
          console.warn(`[memoryStore] beliefs load failed: ${msg}`);
          nextErrors.beliefs = msg;
        }

        const now = Date.now();
        set({
          ...patch,
          loadErrors: nextErrors,
          loading: false,
          loadedKey: key,
          loadedAt: now,
        });

        // Cache clean snapshots for fast multi-mind switching.
        if (engRes.ok && connRes.ok) {
          const latest = get();
          if (latest.loadedKey === key) {
            syncCurrentSnapshot(latest);
          }
        }
      } catch (err) {
        if (latestLoadAllKey === key) set({ loading: false });
        throw err;
      }
    })();

    inflightLoadAll.set(key, job);
    try {
      await job;
    } finally {
      if (inflightLoadAll.get(key) === job) inflightLoadAll.delete(key);
    }
  },

  upsertEngram: (e) => {
    const list = get().engrams;
    const i = list.findIndex((x) => x.id === e.id);
    const next = i === -1 ? [e, ...list] : list.slice();
    if (i !== -1) next[i] = { ...next[i], ...e };
    set({ engrams: next, activeEngramCount: countActiveEngrams(next) });
    syncCurrentSnapshot(get());
  },
  removeEngram: (id) => {
    const next = get().engrams.filter((e) => e.id !== id);
    set({ engrams: next, activeEngramCount: countActiveEngrams(next) });
    syncCurrentSnapshot(get());
  },
  upsertEngramInScope: (scopeKey, e) => {
    if (!scopeKey) return;
    if (get().loadedKey === scopeKey) {
      get().upsertEngram(e);
      return;
    }
    const cached = agentSnapshotCache.get(scopeKey);
    if (!cached) return;
    const list = cached.engrams;
    const index = list.findIndex((item) => item.id === e.id);
    const engrams = index === -1
      ? [e, ...list]
      : list.map((item, i) => (i === index ? { ...item, ...e } : item));
    saveAgentSnapshot(scopeKey, { ...cached, engrams });
  },
  removeEngramInScope: (scopeKey, id) => {
    if (!scopeKey) return;
    if (get().loadedKey === scopeKey) {
      get().removeEngram(id);
      return;
    }
    const cached = agentSnapshotCache.get(scopeKey);
    if (!cached) return;
    saveAgentSnapshot(scopeKey, {
      ...cached,
      engrams: cached.engrams.filter((e) => e.id !== id),
    });
  },
  upsertConnection: (c) => {
    const list = get().connections;
    const i = list.findIndex((x) => x.id === c.id);
    if (i === -1) set({ connections: [c, ...list] });
    else {
      const next = list.slice();
      next[i] = { ...next[i], ...c };
      set({ connections: next });
    }
    syncCurrentSnapshot(get());
  },
  removeConnection: (id) => {
    set({ connections: get().connections.filter((c) => c.id !== id) });
    syncCurrentSnapshot(get());
  },
  });
});
