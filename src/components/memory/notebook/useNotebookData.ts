import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { toast } from 'sonner';
import type { MacStatus } from '@/lib/mnemosMacBridge';

async function getSupabase() {
  const mod = await import('@/integrations/supabase/client');
  return mod.supabase;
}

async function loadMacStatus(userId: string): Promise<MacStatus | null> {
  const mod = await import('@/lib/mnemosMacBridge');
  return mod.getMacStatus(userId);
}
import {
  adaptCloudNotebook,
  afterLetGo,
  computeMemoriesVersion,
  type CloudActivityLogRow,
  type CloudBeliefReviewRow,
  type CloudBeliefRow,
  type CloudConnectionRow,
  type CloudCuriosityQuestionRow,
  type CloudDigestRow,
  type CloudEngramRow,
  type CloudGroupMemoryCandidateRow,
  type CloudHypomnemaRow,
  type CloudJournalRow,
  type CloudLegacyMemoryRow,
  type CloudMemoryEventRow,
  type CloudMemorySettingsRow,
  type CloudObserverNoteRow,
  type CloudSofteningProposalRow,
  type CloudTurnTraceRow,
  type NotebookBundle,
  type NotebookCloudSettings,
} from '@/lib/mnemos';
import { useAuthStore } from '@/stores/authStore';
import { useMemoryStore } from '@/stores/memoryStore';
import { useCognitiveStore } from '@/stores/cognitiveStore';
import { useMemoryCandidatesStore } from '@/stores/memoryCandidatesStore';

interface CloudThoughtStreamRow {
  id: string;
  content: string;
  type?: string | null;
  source?: string | null;
  trigger?: string | null;
  created_at?: string | null;
  content_hidden_at?: string | null;
  content_integrity_status?: string | null;
}

function mapThoughtMood(type?: string | null): string {
  switch ((type ?? '').toLowerCase()) {
    case 'wander':
      return 'wandering';
    case 'reflect':
    case 'reflection':
      return 'reflective';
    case 'dream':
      return 'dreaming';
    case 'observe':
    case 'observation':
      return 'observing';
    default:
      return 'thinking';
  }
}

export function mergeJournalAndThoughtStream(
  journals: CloudJournalRow[],
  thoughts: CloudThoughtStreamRow[],
): CloudJournalRow[] {
  if (thoughts.length === 0) return journals;
  const seenText = new Set(
    journals
      .map((j) => j.content.replace(/\s+/g, ' ').trim().toLowerCase())
      .filter(Boolean),
  );
  const extras: CloudJournalRow[] = [];
  for (const row of thoughts) {
    if (!row.id || !row.content) continue;
    if (row.content_hidden_at || row.content_integrity_status === 'rejected') continue;
    const normalized = row.content.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!normalized || seenText.has(normalized)) continue;
    seenText.add(normalized);
    extras.push({
      id: `thought:${row.id}`,
      content: row.content,
      mood: mapThoughtMood(row.type),
      trigger_type: 'autonomous_thought',
      source_context: row.source ? { source: row.source } : undefined,
      created_at: row.created_at ?? null,
      content_hidden_at: row.content_hidden_at ?? null,
      content_integrity_status: row.content_integrity_status ?? null,
    });
  }
  if (extras.length === 0) return journals;
  const decorated = [...journals, ...extras].map((entry) => ({
    entry,
    ts: Date.parse(entry.created_at ?? '') || 0,
  }));
  decorated.sort((a, b) => b.ts - a.ts);
  return decorated.map((item) => item.entry);
}

interface ExtraCloudTables {
  archivedCount: number;
  softening: CloudSofteningProposalRow[];
  curiosity: CloudCuriosityQuestionRow[];
  beliefReviews: CloudBeliefReviewRow[];
  observerNotes: CloudObserverNoteRow[];
  hypomnema: CloudHypomnemaRow[];
  digests: CloudDigestRow[];
  groupCandidates: CloudGroupMemoryCandidateRow[];
  turnTraces: CloudTurnTraceRow[];
  memoryEvents: CloudMemoryEventRow[];
  settings: CloudMemorySettingsRow | null;
  macStatus: MacStatus | null;
  importCount: number | null;
  journalExtras: CloudJournalRow[] | null;
  thoughtStream: CloudThoughtStreamRow[];
  fetchedAt: number;
}

const EMPTY_EXTRAS: ExtraCloudTables = {
  archivedCount: 0,
  softening: [],
  curiosity: [],
  beliefReviews: [],
  observerNotes: [],
  hypomnema: [],
  digests: [],
  groupCandidates: [],
  turnTraces: [],
  memoryEvents: [],
  settings: null,
  macStatus: null,
  importCount: null,
  journalExtras: null,
  thoughtStream: [],
  fetchedAt: 0,
};

interface NotebookExtrasStore {
  byKey: Record<string, ExtraCloudTables>;
  loadingKey: string | null;
  localArchivedIds: Record<string, true>;
  localEdits: Record<string, { content: string; corrected: string }>;
  fetchExtras: (userId: string, agentId: string, force?: boolean) => Promise<void>;
  setSettings: (userId: string, agentId: string, patch: Partial<CloudMemorySettingsRow>) => void;
  markLocalEdit: (id: string, content: string, corrected: string) => void;
  clearLocalEdit: (id: string) => void;
  markLocalArchived: (id: string) => void;
  clearLocalArchived: (id: string) => void;
}

const inflight = new Map<string, Promise<void>>();
const inflightControllers = new Map<string, AbortController>();
let activeExtrasKey: string | null = null;
const CACHE_TTL_MS = 30_000;

// Deduplicate simultaneous `loadCognitive` & `loadCandidates` calls when
// `MemoryRail` and `MnemosNotebookShell` both mount `useNotebookData()`.
const inflightCognitive = new Map<string, Promise<void>>();
const cognitiveFetchedAt = new Map<string, number>();
const inflightCandidates = new Map<string, Promise<void>>();
const candidatesFetchedAt = new Map<string, number>();

// Shared last-adapted NotebookBundle cache so `MemoryRail` and
// `MnemosNotebookShell` never run `adaptCloudNotebook` twice for identical inputs.
interface SharedBundleCacheEntry {
  deps: readonly unknown[];
  bundle: NotebookBundle;
}
const sharedBundleCache = new Map<string, SharedBundleCacheEntry>();

function getOrComputeSharedBundle(
  cacheKeyStr: string,
  deps: readonly unknown[],
  compute: () => NotebookBundle,
): NotebookBundle {
  const prev = sharedBundleCache.get(cacheKeyStr);
  if (
    prev &&
    prev.deps.length === deps.length &&
    prev.deps.every((val, idx) => Object.is(val, deps[idx]))
  ) {
    return prev.bundle;
  }
  const bundle = compute();
  if (sharedBundleCache.size > 6) {
    const oldest = sharedBundleCache.keys().next().value;
    if (oldest !== undefined) sharedBundleCache.delete(oldest);
  }
  sharedBundleCache.set(cacheKeyStr, { deps, bundle });
  return bundle;
}

function withSignal<T>(builder: T, signal: AbortSignal): T {
  const candidate = builder as { abortSignal?: (s: AbortSignal) => T } | null;
  if (candidate && typeof candidate.abortSignal === 'function') {
    return candidate.abortSignal(signal);
  }
  return builder;
}

const cacheKey = (userId: string, agentId: string) => `${userId}:${agentId}`;

export const useNotebookExtrasStore = create<NotebookExtrasStore>((set, get) => ({
  byKey: {},
  loadingKey: null,
  localArchivedIds: {},
  localEdits: {},

  fetchExtras: async (userId, agentId, force = false) => {
    const key = cacheKey(userId, agentId);
    const existing = get().byKey[key];
    if (!force && existing && Date.now() - existing.fetchedAt < CACHE_TTL_MS) {
      return;
    }
    const pending = inflight.get(key);
    if (pending && !force) return pending;

    // Abort superseded agent loads when switching minds rapidly.
    if (activeExtrasKey && activeExtrasKey !== key) {
      inflightControllers.get(activeExtrasKey)?.abort();
      inflightControllers.delete(activeExtrasKey);
    }
    if (force) {
      inflightControllers.get(key)?.abort();
    }
    const controller = new AbortController();
    inflightControllers.set(key, controller);
    activeExtrasKey = key;
    const { signal } = controller;

    const job = (async () => {
      set({ loadingKey: key });
      const supabase = await getSupabase();
      if (signal.aborted) return;
      const results = await Promise.allSettled([
        withSignal(
          supabase
            .from('engrams')
            .select('id', { count: 'estimated', head: true })
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .eq('state', 'archived'),
          signal,
        ),
        withSignal(
          supabase
            .from('mnemos_softening_proposals')
            .select('id, engram_id, original_content, proposed_content, reason, status, model, created_at, updated_at, accepted_at, applied_at')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .limit(120),
          signal,
        ),
        withSignal(
          supabase
            .from('curiosity_questions')
            .select('id, question, context, status, created_at, content_hidden_at, content_integrity_status')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .limit(120),
          signal,
        ),
        withSignal(
          supabase
            .from('mnemos_belief_review_queue')
            .select('id, content, confidence, held_reason, held_at, created_at')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .limit(80),
          signal,
        ),
        withSignal(
          supabase
            .from('observer_notes')
            .select('id, content, kind, pinned, created_at')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .limit(120),
          signal,
        ),
        withSignal(
          supabase
            .from('hypomnema_entry')
            .select('id, content, active, foundational, superseded_by, tags, meta, created_at, last_revised')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .limit(80),
          signal,
        ),
        withSignal(
          supabase
            .from('mnemos_digests')
            .select('id, digest_date, generated_at, finalized_at, engram_count, reviewed_count, status, summary, created_at')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('generated_at', { ascending: false })
            .limit(60),
          signal,
        ),
        withSignal(
          supabase
            .from('group_memory_candidates')
            .select('id, room_id, agent_id, content, status, created_at, metadata')
            .eq('user_id', userId)
            .eq('status', 'approved')
            .order('created_at', { ascending: false })
            .limit(120),
          signal,
        ),
        withSignal(
          supabase
            .from('continuity_turn_traces')
            .select('id, created_at, context_summary, write_summary')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .limit(80),
          signal,
        ),
        withSignal(
          supabase
            .from('memory_events')
            .select('id, type, content, created_at')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .limit(100),
          signal,
        ),
        withSignal(
          supabase
            .from('memory_settings')
            .select('memory_location, mnemos_enabled, consolidation_enabled, dream_frequency, decay_rate, softening_enabled, softening_dry_run, last_consolidated_at')
            .eq('user_id', userId)
            .maybeSingle(),
          signal,
        ),
        loadMacStatus(userId),
        withSignal(
          supabase
            .from('chat_imports')
            .select('id', { count: 'estimated', head: true })
            .eq('user_id', userId),
          signal,
        ),
        withSignal(
          supabase
            .from('journal_entries')
            .select('id, content, mood, trigger_type, source_context, created_at, content_hidden_at, content_integrity_status')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .limit(120),
          signal,
        ),
        withSignal(
          supabase
            .from('thought_stream')
            .select('id, content, type, source, trigger, created_at, content_hidden_at, content_integrity_status')
            .eq('user_id', userId)
            .eq('agent_id', agentId)
            .order('created_at', { ascending: false })
            .limit(80),
          signal,
        ),
      ]);
      if (signal.aborted) return;

      const dataOf = <T,>(idx: number, fallback: T): T => {
        const res = results[idx];
        if (res.status !== 'fulfilled') return fallback;
        const val = res.value as { data?: T | null; error?: unknown } | null;
        if (!val || val.error || val.data == null) return fallback;
        return val.data;
      };

      const countOf = (idx: number): number | null => {
        const res = results[idx];
        if (res.status !== 'fulfilled') return null;
        const val = res.value as { count?: number | null; error?: unknown } | null;
        if (!val || val.error || typeof val.count !== 'number') return null;
        return val.count;
      };

      const macRes = results[11];
      const macStatus: MacStatus | null =
        macRes.status === 'fulfilled' ? (macRes.value as MacStatus | null) : null;

      const prev = get().byKey[key] ?? EMPTY_EXTRAS;
      const next: ExtraCloudTables = {
        archivedCount: countOf(0) ?? prev.archivedCount,
        softening: dataOf<CloudSofteningProposalRow[]>(1, prev.softening),
        curiosity: dataOf<CloudCuriosityQuestionRow[]>(2, prev.curiosity),
        beliefReviews: dataOf<CloudBeliefReviewRow[]>(3, prev.beliefReviews),
        observerNotes: dataOf<CloudObserverNoteRow[]>(4, prev.observerNotes),
        hypomnema: dataOf<CloudHypomnemaRow[]>(5, prev.hypomnema),
        digests: dataOf<CloudDigestRow[]>(6, prev.digests),
        groupCandidates: dataOf<CloudGroupMemoryCandidateRow[]>(7, prev.groupCandidates),
        turnTraces: dataOf<CloudTurnTraceRow[]>(8, prev.turnTraces),
        memoryEvents: dataOf<CloudMemoryEventRow[]>(9, prev.memoryEvents),
        settings: dataOf<CloudMemorySettingsRow | null>(10, prev.settings),
        macStatus,
        importCount: countOf(12) ?? prev.importCount,
        journalExtras: dataOf<CloudJournalRow[] | null>(13, prev.journalExtras),
        thoughtStream: dataOf<CloudThoughtStreamRow[]>(14, prev.thoughtStream),
        fetchedAt: Date.now(),
      };

      set((state) => ({
        byKey: { ...state.byKey, [key]: next },
        loadingKey: state.loadingKey === key ? null : state.loadingKey,
      }));
    })();

    inflight.set(key, job);
    try {
      await job;
    } finally {
      if (inflight.get(key) === job) inflight.delete(key);
      if (inflightControllers.get(key) === controller) {
        inflightControllers.delete(key);
      }
      if (signal.aborted) {
        set((state) => (state.loadingKey === key ? { loadingKey: null } : state));
      }
    }
  },

  setSettings: (userId, agentId, patch) => {
    const key = cacheKey(userId, agentId);
    set((state) => {
      const prev = state.byKey[key] ?? EMPTY_EXTRAS;
      return {
        byKey: {
          ...state.byKey,
          [key]: {
            ...prev,
            settings: { ...(prev.settings ?? {}), ...patch },
          },
        },
      };
    });
  },

  markLocalEdit: (id, content, corrected) =>
    set((s) => ({
      localEdits: { ...s.localEdits, [id]: { content, corrected } },
    })),

  clearLocalEdit: (id) =>
    set((s) => {
      const next = { ...s.localEdits };
      delete next[id];
      return { localEdits: next };
    }),

  markLocalArchived: (id) =>
    set((s) => ({
      localArchivedIds: { ...s.localArchivedIds, [id]: true },
    })),

  clearLocalArchived: (id) =>
    set((s) => {
      const next = { ...s.localArchivedIds };
      delete next[id];
      return { localArchivedIds: next };
    }),
}));

export interface UseNotebookDataOptions {
  agentId: string;
  agentName: string;
  /** Optional pre-built bundle (e.g. offline DEV preview harness). Bypasses Supabase. */
  overrideBundle?: NotebookBundle;
  /** Skip network fetches (useful when rendering static rails or previews). */
  skipFetch?: boolean;
  /**
   * Lightweight graph-only mode (used by the right-hand Live Mind drawer and
   * full-screen expansion portal): loads only the core memory graph & links
   * instead of fetching 15 extra notebook tables (digests, journals, imports,
   * softening proposals, belief queues, Mac bridge status).
   */
  lightweight?: boolean;
}

export interface UseNotebookDataResult {
  bundle: NotebookBundle;
  loading: boolean;
  loadErrorSummary: string | null;
  importCount: number | null;
  isMacMode: boolean;
  refresh: () => Promise<void>;
  correctMemory: (id: string, nextContent: string, prevContent: string) => Promise<void>;
  forgetMemory: (id: string) => Promise<void>;
  updateCloudSettings: (patch: Partial<NotebookCloudSettings>) => Promise<void>;
}

/**
 * Loads live Cloud Supabase tables + existing memory/cognitive stores for the
 * active agent and adapts them into a canonical `NotebookBundle`.
 *
 * Also supports an `overrideBundle` for offline previews with local optimistic
 * edits and archives, never touching `mnemosMacBridge.ts`'s pairing contract.
 */
export function useNotebookData({
  agentId,
  agentName,
  overrideBundle,
  skipFetch = false,
  lightweight = false,
}: UseNotebookDataOptions): UseNotebookDataResult {
  const user = useAuthStore((s) => s.user);
  const userId = user?.id ?? null;

  // Local optimistic clone when running in overrideBundle (preview) mode
  const [previewBundle, setPreviewBundle] = useState<NotebookBundle | null>(
    overrideBundle ?? null,
  );
  const prevOverrideRef = useRef<NotebookBundle | undefined>(overrideBundle);
  if (overrideBundle !== prevOverrideRef.current) {
    prevOverrideRef.current = overrideBundle;
    setPreviewBundle(overrideBundle ?? null);
  }

  const engrams = useMemoryStore((s) => s.engrams);
  const connections = useMemoryStore((s) => s.connections);
  const beliefs = useMemoryStore((s) => s.beliefs);
  const legacyMemories = useMemoryStore((s) => s.memories);
  const memLoading = useMemoryStore((s) => s.loading);
  const memLoadedKey = useMemoryStore((s) => s.loadedKey);
  const loadErrors = useMemoryStore((s) => s.loadErrors);
  const loadAllMemory = useMemoryStore((s) => s.loadAll);
  const upsertEngramInScope = useMemoryStore((s) => s.upsertEngramInScope);
  const removeEngramInScope = useMemoryStore((s) => s.removeEngramInScope);

  const journalEntries = useCognitiveStore((s) => s.journalEntries);
  const activityLog = useCognitiveStore((s) => s.activityLog);
  const cognitiveScope = useCognitiveStore((s) => s.scope);
  const loadCognitive = useCognitiveStore((s) => s.load);

  const candidates = useMemoryCandidatesStore((s) => s.items);
  const loadCandidates = useMemoryCandidatesStore((s) => s.load);

  const key = userId ? cacheKey(userId, agentId) : '';
  const memoryMatchesAgent = Boolean(userId && memLoadedKey === key);
  const cognitiveMatchesAgent = Boolean(
    userId && cognitiveScope?.userId === userId && cognitiveScope?.agentId === agentId,
  );
  const extras = useNotebookExtrasStore((s) =>
    key ? s.byKey[key] ?? EMPTY_EXTRAS : EMPTY_EXTRAS,
  );
  const extrasLoading = useNotebookExtrasStore((s) => s.loadingKey === key && key !== '');
  const localArchivedIds = useNotebookExtrasStore((s) => s.localArchivedIds);
  const localEdits = useNotebookExtrasStore((s) => s.localEdits);
  const fetchExtras = useNotebookExtrasStore((s) => s.fetchExtras);
  const setSettings = useNotebookExtrasStore((s) => s.setSettings);
  const markLocalEdit = useNotebookExtrasStore((s) => s.markLocalEdit);
  const clearLocalEdit = useNotebookExtrasStore((s) => s.clearLocalEdit);
  const markLocalArchived = useNotebookExtrasStore((s) => s.markLocalArchived);
  const clearLocalArchived = useNotebookExtrasStore((s) => s.clearLocalArchived);

  useEffect(() => {
    if (overrideBundle || skipFetch || !userId) return;
    void loadAllMemory(userId, agentId);
    if (lightweight) return;
    const scopeKey = cacheKey(userId, agentId);
    const now = Date.now();
    const cogFresh = now - (cognitiveFetchedAt.get(scopeKey) ?? 0) < CACHE_TTL_MS;
    if (!cogFresh && !inflightCognitive.has(scopeKey)) {
      const p = Promise.resolve(loadCognitive(userId, agentId)).finally(() => {
        if (inflightCognitive.get(scopeKey) === p) inflightCognitive.delete(scopeKey);
        cognitiveFetchedAt.set(scopeKey, Date.now());
      });
      inflightCognitive.set(scopeKey, p);
    }
    const candFresh = now - (candidatesFetchedAt.get(scopeKey) ?? 0) < CACHE_TTL_MS;
    if (!candFresh && !inflightCandidates.has(scopeKey)) {
      const p = Promise.resolve(loadCandidates(userId, agentId)).finally(() => {
        if (inflightCandidates.get(scopeKey) === p) inflightCandidates.delete(scopeKey);
        candidatesFetchedAt.set(scopeKey, Date.now());
      });
      inflightCandidates.set(scopeKey, p);
    }
    void fetchExtras(userId, agentId, false);
  }, [
    agentId,
    fetchExtras,
    lightweight,
    loadAllMemory,
    loadCandidates,
    loadCognitive,
    overrideBundle,
    skipFetch,
    userId,
  ]);

  const refresh = useCallback(async () => {
    if (overrideBundle || !userId) return;
    if (lightweight) {
      await loadAllMemory(userId, agentId, true);
      return;
    }
    const scopeKey = cacheKey(userId, agentId);
    cognitiveFetchedAt.delete(scopeKey);
    candidatesFetchedAt.delete(scopeKey);
    await Promise.all([
      loadAllMemory(userId, agentId, true),
      loadCognitive(userId, agentId).finally(() => cognitiveFetchedAt.set(scopeKey, Date.now())),
      loadCandidates(userId, agentId).finally(() => candidatesFetchedAt.set(scopeKey, Date.now())),
      fetchExtras(userId, agentId, true),
    ]);
  }, [
    agentId,
    fetchExtras,
    lightweight,
    loadAllMemory,
    loadCandidates,
    loadCognitive,
    overrideBundle,
    userId,
  ]);

  const personLabel =
    (user?.user_metadata?.full_name as string | undefined)?.trim() ||
    (user?.user_metadata?.name as string | undefined)?.trim() ||
    null;

  const cloudBundle = useMemo<NotebookBundle>(() => {
    const scopedEngrams = memoryMatchesAgent ? engrams : [];
    const scopedConnections = memoryMatchesAgent ? connections : [];
    const scopedBeliefs = memoryMatchesAgent ? beliefs : [];
    const scopedLegacyMemories = memoryMatchesAgent ? legacyMemories : [];
    const scopedJournalEntries = cognitiveMatchesAgent ? journalEntries : [];
    const scopedActivityLog = cognitiveMatchesAgent ? activityLog : [];
    const bundleDeps: readonly unknown[] = [
      agentId,
      agentName,
      userId,
      personLabel,
      scopedEngrams,
      scopedConnections,
      scopedBeliefs,
      scopedLegacyMemories,
      scopedJournalEntries,
      scopedActivityLog,
      candidates,
      extras,
      localArchivedIds,
      localEdits,
    ];
    return getOrComputeSharedBundle(`${userId ?? 'anon'}:${agentId}`, bundleDeps, () => {
    const scopedCandidatesCount = candidates.filter(
      (c) => (c.agent_id || 'luca') === agentId && c.status === 'pending',
    ).length;

    const rawEngrams: CloudEngramRow[] = scopedEngrams
      .filter((e) => !localArchivedIds[e.id])
      .map((e) => {
        const edit = localEdits[e.id];
        return {
          id: e.id,
          content: edit ? edit.content : e.content,
          engram_type: e.engram_type,
          strength: e.strength,
          stability: e.stability,
          accessibility: e.accessibility,
          access_count: e.access_count,
          state: e.state,
          tags: e.tags,
          source_context: edit
            ? { ...(e.source_context ?? {}), corrected_at: edit.corrected }
            : e.source_context,
          created_at: e.created_at,
          last_accessed_at: e.last_accessed_at,
          updated_at: edit ? edit.corrected : e.updated_at,
          content_hidden_at: e.content_hidden_at ?? null,
          content_integrity_status: e.content_integrity_status ?? null,
        };
      });

    const localArchivedCount = scopedEngrams.filter((e) => localArchivedIds[e.id]).length;

    const rawConnections: CloudConnectionRow[] = scopedConnections.map((c) => ({
      id: c.id,
      source_id: c.source_id,
      target_id: c.target_id,
      connection_type: c.connection_type,
      weight: c.weight,
      created_at: c.created_at,
      formed_by: (c as unknown as { formed_by?: string | null }).formed_by ?? null,
    }));

    const rawBeliefs: CloudBeliefRow[] = scopedBeliefs.map((b) => {
      const loose = b as unknown as Record<string, unknown>;
      return {
        id: b.id,
        content: b.content,
        confidence: b.confidence,
        created_at: b.created_at,
        updated_at: b.updated_at ?? null,
        last_revised: typeof loose.last_revised === 'string' ? loose.last_revised : null,
        revision_history: loose.revision_history,
        supporting_engram_ids: b.supporting_engram_ids,
        contradicting_engram_ids: b.contradicting_engram_ids,
        superseded_by: typeof loose.superseded_by === 'string' ? loose.superseded_by : null,
        active: typeof loose.active === 'boolean' ? loose.active : true,
        domain: b.domain ?? null,
        content_hidden_at: b.content_hidden_at ?? null,
        content_integrity_status: b.content_integrity_status ?? null,
      };
    });

    const baseJournal: CloudJournalRow[] =
      extras.journalExtras && extras.journalExtras.length >= scopedJournalEntries.length
        ? extras.journalExtras
        : scopedJournalEntries.map((j) => ({
            id: j.id,
            content: j.content,
            mood: j.mood,
            trigger_type: j.trigger_type,
            created_at: j.created_at,
            content_hidden_at: j.content_hidden_at ?? null,
            content_integrity_status: j.content_integrity_status ?? null,
          }));
    const rawJournal = mergeJournalAndThoughtStream(baseJournal, extras.thoughtStream);

    const rawActivity: CloudActivityLogRow[] = scopedActivityLog.map((a) => ({
      id: a.id,
      activity_type: a.activity_type,
      title: a.title,
      summary: a.summary,
      content: a.content,
      created_at: a.created_at,
      content_hidden_at: a.content_hidden_at ?? null,
      content_integrity_status: a.content_integrity_status ?? null,
    }));

    const rawLegacy: CloudLegacyMemoryRow[] = scopedLegacyMemories.map((m) => ({
      id: m.id,
      content: m.content,
      memory_type: m.memory_type,
      pinned: (m as unknown as { pinned?: boolean | null }).pinned ?? m.is_pinned ?? false,
      is_pinned: m.is_pinned ?? false,
      is_deleted: m.is_deleted ?? false,
      tags: m.tags,
      summary: m.summary,
      created_at: m.created_at,
      content_hidden_at: m.content_hidden_at ?? null,
      content_integrity_status: m.content_integrity_status ?? null,
    }));

    const adapted = adaptCloudNotebook({
      identity: {
        agentId,
        agentName,
        name: agentName,
        person: personLabel,
        personId: userId ?? 'owner',
        store:
          extras.settings?.memory_location === 'mac'
            ? 'My Mac (paired Mnemos bridge)'
            : 'Polyphonic cloud',
      },
      engrams: rawEngrams,
      connections: rawConnections,
      beliefs: rawBeliefs,
      journal_entries: rawJournal,
      mnemos_softening_proposals: extras.softening,
      curiosity_questions: extras.curiosity,
      mnemos_belief_review_queue: extras.beliefReviews,
      observer_notes: extras.observerNotes,
      hypomnema_entry: extras.hypomnema,
      mnemos_digests: extras.digests,
      entity_activity_log: rawActivity,
      memory_settings: extras.settings,
      memories: rawLegacy,
      group_memory_candidates: extras.groupCandidates,
      continuity_turn_traces: extras.turnTraces,
      memory_events: extras.memoryEvents,
      pendingCandidatesCount: scopedCandidatesCount,
      macStatus: extras.macStatus,
    });

    const totalArchived = extras.archivedCount + localArchivedCount;
    if (totalArchived > adapted.life.memory.states.archived) {
      return {
        ...adapted,
        life: {
          ...adapted.life,
          memory: {
            ...adapted.life.memory,
            states: {
              ...adapted.life.memory.states,
              archived: totalArchived,
            },
          },
        },
      };
    }

    return adapted;
    });
  }, [
    activityLog,
    agentId,
    agentName,
    beliefs,
    candidates,
    cognitiveMatchesAgent,
    connections,
    engrams,
    extras,
    journalEntries,
    legacyMemories,
    localArchivedIds,
    localEdits,
    memoryMatchesAgent,
    personLabel,
    userId,
  ]);

  const bundle = previewBundle ?? cloudBundle;

  const correctMemory = useCallback(
    async (id: string, nextContent: string, prevContent: string) => {
      const trimmed = nextContent.trim();
      if (!trimmed || trimmed === prevContent.trim()) return;
      const nowIso = new Date().toISOString();
      const scopeKey = userId ? cacheKey(userId, agentId) : '';

      if (previewBundle) {
        setPreviewBundle((cur) => {
          if (!cur) return cur;
          const nextMemories = cur.memories.memories.map((m) =>
            m.id === id ? { ...m, content: trimmed, corrected: nowIso } : m,
          );
          return {
            ...cur,
            memories: {
              ...cur.memories,
              memories: nextMemories,
              version: computeMemoriesVersion(nextMemories, cur.memories.recalledLog),
            },
          };
        });
        toast.success('Memory corrected (preview)', {
          description: 'Your previous wording stays saved in the edit note.',
        });
        return;
      }

      const prevEngram = engrams.find((e) => e.id === id);
      markLocalEdit(id, trimmed, nowIso);
      if (prevEngram) {
        upsertEngramInScope(scopeKey, { ...prevEngram, content: trimmed, updated_at: nowIso });
      }

      try {
        const supabase = await getSupabase();
        const { data, error } = await supabase.functions.invoke('mnemos-digest-action', {
          body: {
            engram_id: id,
            action: 'edit',
            patch: {
              content: trimmed,
              review_note: `Previous wording: ${prevContent}`,
            },
          },
        });
        if (error || (data && (data as { error?: string }).error)) {
          throw new Error(
            (data as { error?: string } | null)?.error ||
              error?.message ||
              'Could not save correction.',
          );
        }
        toast.success('Memory corrected', {
          description: 'Your previous wording stays saved in the edit note.',
        });
      } catch (err) {
        clearLocalEdit(id);
        if (prevEngram) upsertEngramInScope(scopeKey, prevEngram);
        toast.error("Couldn't save that correction", {
          description: err instanceof Error ? err.message : 'Please try again.',
        });
        throw err;
      }
    },
    [agentId, clearLocalEdit, engrams, markLocalEdit, previewBundle, upsertEngramInScope, userId],
  );

  const forgetMemory = useCallback(
    async (id: string) => {
      if (previewBundle) {
        const target = previewBundle.memories.memories.find((m) => m.id === id);
        if (!target) return;
        const snapshot = previewBundle;
        const nextMemories = previewBundle.memories.memories.filter((m) => m.id !== id);
        setPreviewBundle({
          ...previewBundle,
          life: {
            ...previewBundle.life,
            memory: afterLetGo(previewBundle.life.memory, target.state),
          },
          memories: {
            ...previewBundle.memories,
            memories: nextMemories,
            version: computeMemoriesVersion(nextMemories, previewBundle.memories.recalledLog),
          },
        });
        toast('Memory let go (preview)', {
          action: {
            label: 'Undo',
            onClick: () => setPreviewBundle(snapshot),
          },
        });
        return;
      }

      const prevEngram = engrams.find((e) => e.id === id);
      const scopeKey = userId ? cacheKey(userId, agentId) : '';
      markLocalArchived(id);

      try {
        const supabase = await getSupabase();
        const { data, error } = await supabase.functions.invoke('mnemos-digest-action', {
          body: {
            engram_id: id,
            action: 'reject',
          },
        });
        if (error || (data && (data as { error?: string }).error)) {
          throw new Error(
            (data as { error?: string } | null)?.error ||
              error?.message ||
              'Could not archive memory.',
          );
        }
        removeEngramInScope(scopeKey, id);
        if (userId && !lightweight) {
          void fetchExtras(userId, agentId, true);
        }
        toast.success('Memory let go', {
          description: "Moved to the archive; it won't return in recall.",
        });
      } catch (err) {
        clearLocalArchived(id);
        if (prevEngram) upsertEngramInScope(scopeKey, prevEngram);
        toast.error("Couldn't let that memory go", {
          description: err instanceof Error ? err.message : 'Please try again.',
        });
        throw err;
      }
    },
    [
      agentId,
      clearLocalArchived,
      engrams,
      fetchExtras,
      lightweight,
      markLocalArchived,
      previewBundle,
      removeEngramInScope,
      upsertEngramInScope,
      userId,
    ],
  );

  const updateCloudSettings = useCallback(
    async (patch: Partial<NotebookCloudSettings>) => {
      if (previewBundle) {
        setPreviewBundle((cur) =>
          cur && cur.cloudSettings
            ? { ...cur, cloudSettings: { ...cur.cloudSettings, ...patch } }
            : cur,
        );
        return;
      }
      if (!userId) return;

      const dbPatch: Partial<CloudMemorySettingsRow> = {};
      if (patch.mnemosEnabled !== undefined) dbPatch.mnemos_enabled = patch.mnemosEnabled;
      if (patch.consolidationEnabled !== undefined) {
        dbPatch.consolidation_enabled = patch.consolidationEnabled;
      }
      if (patch.dreamFrequency !== undefined) dbPatch.dream_frequency = patch.dreamFrequency;
      if (patch.decayRate !== undefined) dbPatch.decay_rate = patch.decayRate;
      if (patch.softeningEnabled !== undefined) dbPatch.softening_enabled = patch.softeningEnabled;
      if (patch.softeningDryRun !== undefined) dbPatch.softening_dry_run = patch.softeningDryRun;
      if (patch.memoryLocation !== undefined) dbPatch.memory_location = patch.memoryLocation;

      const prev = extras.settings;
      setSettings(userId, agentId, dbPatch);

      const supabase = await getSupabase();
      const { error } = await supabase
        .from('memory_settings')
        .upsert({ user_id: userId, ...dbPatch }, { onConflict: 'user_id' });
      if (error) {
        if (prev) setSettings(userId, agentId, prev);
        toast.error("Couldn't save memory setting", { description: error.message });
      }
    },
    [agentId, extras.settings, previewBundle, setSettings, userId],
  );

  const loadErrorEntries = Object.keys(loadErrors);
  const loadErrorSummary =
    !previewBundle && loadErrorEntries.length > 0
      ? `Some memory layers couldn't be reached just now (${loadErrorEntries.join(', ')}).`
      : null;

  const isMacMode = bundle.cloudSettings?.memoryLocation === 'mac' || bundle.source === 'mac';

  return {
    bundle,
    loading: previewBundle
      ? false
      : !skipFetch &&
        Boolean(userId) &&
        (!memoryMatchesAgent || memLoading || (!lightweight && extrasLoading && extras.fetchedAt === 0)),
    loadErrorSummary,
    importCount: previewBundle ? null : extras.importCount,
    isMacMode,
    refresh,
    correctMemory,
    forgetMemory,
    updateCloudSettings,
  };
}
