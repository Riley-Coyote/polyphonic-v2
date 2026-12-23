import { create } from 'zustand';
import type { DustAnchorRect, DustLiveSnapshot } from '@/components/shell/mindDustEngine';

export type CompanionMarkMode = 'dust' | 'orb';

const MARK_MODE_STORAGE_KEY = 'polyphonic:companion-mark-mode';

function readInitialMarkMode(): CompanionMarkMode {
  if (typeof window === 'undefined') return 'orb';
  try {
    const raw = window.localStorage.getItem(MARK_MODE_STORAGE_KEY);
    if (raw === 'orb' || raw === 'dust') return raw;
  } catch {
    // Ignore storage read errors in restricted contexts.
  }
  return 'orb';
}

export interface ExpandedMindSession {
  agentId: string;
  agentName: string;
  originRect: DustAnchorRect;
  snapshot: DustLiveSnapshot;
  phase: 'opening' | 'open' | 'closing';
}

export interface LiveMindItem {
  id: string;
  excerpt: string;
  activation: number | null;
  score: number | null;
  tags: string[];
  timestamp: string | null;
}

export interface LiveMindWrite {
  name: string;
  status: string;
  reason?: string | null;
}

export interface ActiveMindContext {
  agentId: string;
  agentName: string;
  threadId: string | null;
}

export interface LiveMindBurst {
  /** Deduplication key (e.g. trace id + update time, or engram id). */
  key: string;
  kind: 'recall' | 'kept' | 'replay';
  agentId: string;
  threadId: string | null;
  messageId: string | null;
  at: string;
  items: LiveMindItem[];
  writes: LiveMindWrite[];
  /** True when the burst arrived live or was explicitly replayed (triggers GPU wave). */
  animate: boolean;
}

interface RawTraceItem {
  id?: string | null;
  excerpt?: string | null;
  activation?: number | null;
  score?: number | null;
  timestamp?: string | null;
  metadata?: Record<string, unknown> | null;
}

interface RawTraceLayer {
  key?: string;
  items?: RawTraceItem[];
}

export interface RawContinuityTraceRow {
  id: string;
  agent_id?: string | null;
  thread_id?: string | null;
  assistant_message_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  context_summary?: {
    layers?: RawTraceLayer[];
  } | null;
  write_summary?: {
    operations?: Array<{
      name?: string;
      status?: string;
      reason?: string | null;
    }>;
  } | null;
}

function normalizeTags(metadata: Record<string, unknown> | null | undefined): string[] {
  if (!metadata) return [];
  const raw = metadata.tags ?? metadata.labels;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .slice(0, 3);
}

/** Converts a real `continuity_turn_traces` database row into a LiveMindBurst. */
export function burstFromTraceRow(
  row: RawContinuityTraceRow,
  opts: { kind?: 'recall' | 'replay'; animate?: boolean } = {},
): LiveMindBurst | null {
  const layers = row.context_summary?.layers ?? [];
  const recallLayer = layers.find((l) => l.key === 'mnemos_recall');
  const rawItems = Array.isArray(recallLayer?.items) ? recallLayer.items : [];

  const seen = new Set<string>();
  const items: LiveMindItem[] = [];
  for (const raw of rawItems) {
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    items.push({
      id,
      excerpt: typeof raw.excerpt === 'string' ? raw.excerpt.trim() : '',
      activation: typeof raw.activation === 'number' && Number.isFinite(raw.activation) ? raw.activation : null,
      score: typeof raw.score === 'number' && Number.isFinite(raw.score) ? raw.score : null,
      tags: normalizeTags(raw.metadata),
      timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : null,
    });
  }

  items.sort((a, b) => {
    const av = a.activation ?? a.score ?? 0;
    const bv = b.activation ?? b.score ?? 0;
    return bv - av;
  });

  const writes: LiveMindWrite[] = (row.write_summary?.operations ?? [])
    .filter((op) => typeof op?.name === 'string' && op.status === 'written_after_turn')
    .map((op) => ({
      name: op.name as string,
      status: op.status as string,
      reason: op.reason ?? null,
    }));

  if (items.length === 0 && writes.length === 0) return null;

  const at = row.updated_at || row.created_at || new Date().toISOString();
  return {
    key: `trace:${row.id}:${items.length}:${writes.length}`,
    kind: opts.kind ?? 'recall',
    agentId: (row.agent_id || 'luca').trim() || 'luca',
    threadId: row.thread_id ?? null,
    messageId: row.assistant_message_id ?? null,
    at,
    items,
    writes,
    animate: opts.animate ?? true,
  };
}

interface LiveMindState {
  /** Live chat target currently in focus (companion or Model-Mind + active thread). */
  activeContext: ActiveMindContext | null;
  latestBurst: LiveMindBurst | null;
  recentBursts: LiveMindBurst[];
  /** Incremented whenever a burst should ignite a wave on the live Mind canvas. */
  waveSeq: number;
  /** Whether top-of-chat shows the glistening live Mind dust field or the fluid ink orb. */
  companionMarkMode: CompanionMarkMode;
  /** Active full-viewport Mind expansion morph session from top-of-chat. */
  expandedMind: ExpandedMindSession | null;
  setActiveContext: (ctx: ActiveMindContext | null) => void;
  pushBurst: (burst: LiveMindBurst) => void;
  replayCurrent: (scope?: { agentId?: string; threadId?: string | null }) => void;
  setCompanionMarkMode: (mode: CompanionMarkMode) => void;
  toggleCompanionMarkMode: () => void;
  openExpandedMind: (
    params: Omit<ExpandedMindSession, 'phase'>,
  ) => void;
  setExpandedPhase: (phase: ExpandedMindSession['phase']) => void;
  requestCloseExpandedMind: (latestRect?: DustAnchorRect | null) => void;
  finishCloseExpandedMind: () => void;
  clear: () => void;
  reset: () => void;
}

const MAX_RECENT = 16;
const SSE_TRACE_MERGE_WINDOW_MS = 45_000;

function itemSignature(items: readonly LiveMindItem[]): string {
  return items.map((i) => i.id).join(',');
}

function sameWriteList(a: readonly LiveMindWrite[], b: readonly LiveMindWrite[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].name !== b[i].name || a[i].status !== b[i].status) return false;
  }
  return true;
}

function matchesScope(
  burst: LiveMindBurst,
  scope?: { agentId?: string; threadId?: string | null },
): boolean {
  if (!scope) return true;
  if (scope.agentId && burst.agentId !== scope.agentId) return false;
  if (scope.threadId && burst.threadId && burst.threadId !== scope.threadId) return false;
  return true;
}

export const useLiveMindStore = create<LiveMindState>((set) => ({
  activeContext: null,
  latestBurst: null,
  recentBursts: [],
  waveSeq: 0,
  companionMarkMode: readInitialMarkMode(),
  expandedMind: null,
  setActiveContext: (ctx) =>
    set((state) => {
      const cur = state.activeContext;
      if (
        cur === ctx ||
        (cur &&
          ctx &&
          cur.agentId === ctx.agentId &&
          cur.agentName === ctx.agentName &&
          cur.threadId === ctx.threadId)
      ) {
        return state;
      }
      return { activeContext: ctx };
    }),
  pushBurst: (burst) =>
    set((state) => {
      const existingByKey = state.recentBursts.find((b) => b.key === burst.key);
      if (existingByKey) {
        // Already seen this exact burst key. Never re-trigger waveSeq from
        // polling or realtime echoes — only explicit `replayCurrent()` or a
        // brand-new `replay` burst replays an existing trace.
        if (burst.kind !== 'replay') {
          const writesUnchanged = sameWriteList(existingByKey.writes, burst.writes);
          const msgUnchanged = existingByKey.messageId === burst.messageId;
          if (writesUnchanged && msgUnchanged) {
            return state;
          }
          const updated: LiveMindBurst = {
            ...existingByKey,
            writes: burst.writes.length >= existingByKey.writes.length ? burst.writes : existingByKey.writes,
            messageId: burst.messageId ?? existingByKey.messageId,
            at: burst.at || existingByKey.at,
            animate: false,
          };
          return {
            latestBurst: state.latestBurst?.key === updated.key ? updated : state.latestBurst,
            recentBursts: state.recentBursts.map((b) => (b.key === updated.key ? updated : b)),
          };
        }
      }

      // If a DB `trace:` burst arrives shortly after a live `sse:` recall burst
      // for the exact same turn (same agent, thread, and recalled memory IDs),
      // upgrade the record in place with `messageId` + `writes` without
      // re-triggering a second animation wave or wiping revealed rows.
      const incomingSig = itemSignature(burst.items);
      if (burst.kind === 'recall' && burst.key.startsWith('trace:') && incomingSig) {
        const incomingTs = Date.parse(burst.at) || Date.now();
        const match = state.recentBursts.find((prev) => {
          if (prev.agentId !== burst.agentId) return false;
          if ((prev.threadId ?? null) !== (burst.threadId ?? null)) return false;
          if (itemSignature(prev.items) !== incomingSig) return false;
          const prevTs = Date.parse(prev.at) || 0;
          return Math.abs(incomingTs - prevTs) <= SSE_TRACE_MERGE_WINDOW_MS;
        });
        if (match) {
          const merged: LiveMindBurst = {
            ...match,
            key: burst.key,
            messageId: burst.messageId ?? match.messageId,
            writes: burst.writes.length >= match.writes.length ? burst.writes : match.writes,
            at: burst.at || match.at,
            animate: false,
          };
          const filtered = state.recentBursts.filter((b) => b.key !== match.key && b.key !== burst.key);
          return {
            latestBurst: state.latestBurst?.key === match.key ? merged : state.latestBurst,
            recentBursts: [merged, ...filtered].slice(0, MAX_RECENT),
          };
        }
      }

      const filtered = state.recentBursts.filter((b) => b.key !== burst.key);
      return {
        latestBurst: burst,
        recentBursts: [burst, ...filtered].slice(0, MAX_RECENT),
        waveSeq: burst.animate ? state.waveSeq + 1 : state.waveSeq,
      };
    }),
  replayCurrent: (scope) =>
    set((state) => {
      const target =
        (state.latestBurst && matchesScope(state.latestBurst, scope) ? state.latestBurst : null) ??
        state.recentBursts.find((b) => matchesScope(b, scope)) ??
        null;
      if (!target) return state;
      const replayed: LiveMindBurst = {
        ...target,
        kind: 'replay',
        animate: true,
      };
      const filtered = state.recentBursts.filter((b) => b.key !== target.key);
      return {
        latestBurst: replayed,
        recentBursts: [replayed, ...filtered].slice(0, MAX_RECENT),
        waveSeq: state.waveSeq + 1,
      };
    }),
  setCompanionMarkMode: (mode) => {
    try {
      window.localStorage.setItem(MARK_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage write errors.
    }
    set({ companionMarkMode: mode });
  },
  toggleCompanionMarkMode: () =>
    set((state) => {
      const next: CompanionMarkMode = state.companionMarkMode === 'dust' ? 'orb' : 'dust';
      try {
        window.localStorage.setItem(MARK_MODE_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors.
      }
      return { companionMarkMode: next };
    }),
  openExpandedMind: (params) =>
    set({
      expandedMind: {
        ...params,
        phase: 'opening',
      },
    }),
  setExpandedPhase: (phase) =>
    set((state) =>
      state.expandedMind ? { expandedMind: { ...state.expandedMind, phase } } : state,
    ),
  requestCloseExpandedMind: (latestRect) =>
    set((state) => {
      if (!state.expandedMind || state.expandedMind.phase === 'closing') return state;
      return {
        expandedMind: {
          ...state.expandedMind,
          originRect: latestRect ?? state.expandedMind.originRect,
          phase: 'closing',
        },
      };
    }),
  finishCloseExpandedMind: () => set({ expandedMind: null }),
  clear: () =>
    set({
      activeContext: null,
      latestBurst: null,
      recentBursts: [],
      waveSeq: 0,
      expandedMind: null,
    }),
  reset: () =>
    set({
      activeContext: null,
      latestBurst: null,
      recentBursts: [],
      waveSeq: 0,
      expandedMind: null,
    }),
}));
