import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  FileCode2,
  Maximize2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Tag,
  X,
} from 'lucide-react';
import { DrawerCloseBtn } from '@/components/ui/luca';
import { useNotebookData } from '@/components/memory/notebook/useNotebookData';
import {
  CANNOT_DRAW,
  DRAWING,
  MindFrame,
  coloursOf,
  lightOf,
  type MindState,
} from '@/components/memory/mind/mindFrame';
import { supabase } from '@/integrations/supabase/client';
import { drawingFirstLine } from '@/lib/mnemos/drawingShape';
import { nothingToDraw, pulseForFrame, type FeedHoldings } from '@/lib/mnemos/mindFeed';
import { plural } from '@/lib/mnemos/words';
import { extractThreadCreations } from '@/lib/threadCreations';
import { getChatModelLabel } from '@/lib/chatRuntime';
import { isModelMindId, resolveModelMindId } from '@/lib/modelMinds';
import { selectByThread, useAgentConsultStore } from '@/stores/agentConsultStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useArtifactStore } from '@/stores/artifactStore';
import { useAuthStore } from '@/stores/authStore';
import { useCognitiveStore } from '@/stores/cognitiveStore';
import {
  dispatchInsertPrompt,
  dispatchJumpToMessage,
  useCompanionShelfStore,
  type CompanionShelfTab,
} from '@/stores/companionShelfStore';
import { useDrawerStore } from '@/stores/drawerStore';
import {
  burstFromTraceRow,
  useLiveMindStore,
  type LiveMindBurst,
  type RawContinuityTraceRow,
} from '@/stores/liveMindStore';
import { useMemoryCandidatesStore } from '@/stores/memoryCandidatesStore';
import { useMemoryStore, type Engram } from '@/stores/memoryStore';
import { useSubAgentStore } from '@/stores/subAgentStore';
import { useThreadStore } from '@/stores/threadStore';
import './live-mind-drawer.css';

const FRESH_WINDOW_MS = 12_000;
const EMPTY_SAVED_MESSAGES: ReadonlyArray<{ id: string; role: 'user' | 'assistant'; excerpt: string; savedAt: string }> =
  Object.freeze([]);

function formatAgeShort(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diff = Math.max(0, nowMs - ts);
  if (diff < 12_000) return 'just now';
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return 'moments ago';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

function formatResonance(val: number | null): string | null {
  if (val === null || !Number.isFinite(val)) return null;
  if (val >= 0 && val <= 1) return `${Math.round(val * 100)}%`;
  return val >= 10 ? val.toFixed(0) : val.toFixed(2);
}

function friendlyWriteLabel(name: string): string | null {
  const key = name.toLowerCase();
  if (key === 'mnemos_encode' || key === 'encode_memory') return 'Kept a new memory';
  if (key === 'hypomnema_append' || key === 'hypomnema_update') return 'Updated journal note';
  if (key === 'functional_memory_extract') return 'Updated reliable fact';
  if (key === 'belief_check' || key === 'belief_update') return 'Checked standing beliefs';
  if (key === 'observer_watch') return 'Observer noted';
  if (key === 'skills_distill') return 'Refined skills';
  if (
    key === 'thread_agent_metadata' ||
    key === 'hypomnema_gate' ||
    key === 'continuity_trace'
  ) {
    return null;
  }
  return name.replace(/_/g, ' ');
}

function friendlyAgentLabel(raw: string | null | undefined, customNameById?: Map<string, string>): string {
  if (!raw) return 'Companion';
  const clean = raw.trim();
  if (!clean) return 'Companion';
  const lower = clean.toLowerCase();
  if (lower === 'luca') return 'Luca';
  if (lower === 'anima') return 'Anima';
  if (lower === 'vektor') return 'Vektor';
  if (lower.startsWith('model:')) return getChatModelLabel(clean.slice('model:'.length));
  if (clean.includes('/')) return getChatModelLabel(clean);
  const custom = customNameById?.get(clean) ?? customNameById?.get(lower);
  if (custom) return custom;
  if (isModelMindId(clean)) {
    const words = clean
      .slice('model-'.length)
      .split('-')
      .filter(Boolean)
      .map((part) => {
        if (part === 'gpt') return 'GPT';
        if (part === 'glm') return 'GLM';
        if (part === 'r1') return 'R1';
        return part.charAt(0).toUpperCase() + part.slice(1);
      });
    if (words.length > 0) return words.join(' ');
  }
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function useThemeLookKey(): string {
  const [key, setKey] = useState('');
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const read = () => {
      const root = document.documentElement;
      return [
        root.className,
        root.dataset.theme ?? '',
        root.dataset.lucaTheme ?? '',
        root.style.getPropertyValue('--mn-surface'),
      ].join('|');
    };
    setKey(read());
    const obs = new MutationObserver(() => setKey(read()));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'data-luca-theme', 'style'],
    });
    return () => obs.disconnect();
  }, []);
  return key;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

const SHELF_TABS: Array<{ id: CompanionShelfTab; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'state', label: 'State' },
  { id: 'creations', label: 'Creations' },
  { id: 'saved', label: 'Saved' },
];

export default function LiveMindDrawer() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const openDrawer = useDrawerStore((s) => s.open);
  const closeDrawer = useDrawerStore((s) => s.close);
  const drawerPayload = useDrawerStore((s) => s.payload);

  const activeThreadId = useThreadStore((s) => s.currentThreadId);
  const customAgents = useAgentSettingsStore((s) => s.agents);
  const customNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of customAgents) {
      map.set(a.id, a.name);
      map.set(a.id.toLowerCase(), a.name);
    }
    return map;
  }, [customAgents]);
  const threads = useThreadStore((s) => s.threads);
  const messages = useThreadStore((s) => s.messages);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const messagesCount = messages.length;

  const activeContext = useLiveMindStore((s) => s.activeContext);
  const payloadThreadId =
    typeof drawerPayload?.threadId === 'string' && drawerPayload.threadId
      ? drawerPayload.threadId
      : null;
  const payloadAgentId =
    typeof drawerPayload?.agentId === 'string' && drawerPayload.agentId
      ? drawerPayload.agentId
      : null;
  const replayMessageId =
    typeof drawerPayload?.messageId === 'string' && drawerPayload.messageId
      ? drawerPayload.messageId
      : null;

  // In live chat mode, ALWAYS track the active thread & active composer target
  // rather than freezing whatever stale agent/thread was in drawerPayload when
  // the panel was first opened. Only pin to drawerPayload when replaying a
  // specific historical message trace.
  const threadId = replayMessageId
    ? payloadThreadId ?? activeThreadId
    : activeContext
      ? activeThreadId ?? activeContext.threadId ?? null
      : activeThreadId ?? payloadThreadId ?? null;

  const activeThread = useMemo(
    () => threads.find((t) => t.id === threadId) ?? null,
    [threads, threadId],
  );
  const threadAgentId = useMemo(() => {
    if (!activeThread) return null;
    if (activeThread.runtime_mode === 'classic' && activeThread.selected_model) {
      return resolveModelMindId(activeThread.selected_model);
    }
    return activeThread.primary_agent_id || activeThread.agent_id || null;
  }, [activeThread]);

  const baseAgentId = replayMessageId
    ? payloadAgentId || threadAgentId || activeContext?.agentId || 'luca'
    : activeContext?.agentId || threadAgentId || payloadAgentId || 'luca';

  const threadParticipants = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    const add = (raw: string | null | undefined) => {
      const clean = typeof raw === 'string' ? raw.trim() : '';
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      ordered.push(clean);
    };
    add(baseAgentId);
    if (Array.isArray(activeThread?.participating_agent_ids)) {
      for (const participant of activeThread.participating_agent_ids) {
        add(participant);
      }
    }
    return ordered;
  }, [baseAgentId, activeThread?.participating_agent_ids]);

  const [pinnedAgentOverride, setPinnedAgentOverride] = useState<string | null>(null);
  const [mindMenuOpen, setMindMenuOpen] = useState(false);
  const identityWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPinnedAgentOverride(null);
    setMindMenuOpen(false);
  }, [threadId, baseAgentId]);

  useEffect(() => {
    if (!mindMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (identityWrapRef.current && !identityWrapRef.current.contains(e.target as Node)) {
        setMindMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMindMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [mindMenuOpen]);

  const agentId =
    pinnedAgentOverride && threadParticipants.includes(pinnedAgentOverride)
      ? pinnedAgentOverride
      : baseAgentId;

  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const resolveLabelForAgent = useCallback(
    (targetAgentId: string): string => {
      if (!replayMessageId && activeContext?.agentId === targetAgentId && activeContext.agentName?.trim()) {
        return activeContext.agentName.trim();
      }
      if (
        activeThread?.runtime_mode === 'classic' &&
        activeThread.selected_model &&
        resolveModelMindId(activeThread.selected_model) === targetAgentId
      ) {
        return getChatModelLabel(activeThread.selected_model);
      }
      const fromScope = availableAgents.find((a) => a.id === targetAgentId)?.name;
      if (fromScope?.trim()) return fromScope.trim();
      return friendlyAgentLabel(targetAgentId, customNameById);
    },
    [replayMessageId, activeContext, activeThread, availableAgents, customNameById],
  );
  const resolvedAgentName = useMemo(
    () => resolveLabelForAgent(agentId),
    [resolveLabelForAgent, agentId],
  );

  // Unified shelf state: 4 quiet tabs + optional/collapsible upper Mind stage
  const activeTab = useCompanionShelfStore((s) => s.activeTab);
  const setActiveTab = useCompanionShelfStore((s) => s.setActiveTab);
  const topStage = useCompanionShelfStore((s) => s.topStage);
  const toggleTopStage = useCompanionShelfStore((s) => s.toggleTopStage);
  const setTopStage = useCompanionShelfStore((s) => s.setTopStage);
  const savedPrompts = useCompanionShelfStore((s) => s.savedPrompts);
  const addSavedPrompt = useCompanionShelfStore((s) => s.addSavedPrompt);
  const removeSavedPrompt = useCompanionShelfStore((s) => s.removeSavedPrompt);
  const savedMessages = useCompanionShelfStore(
    (s) => (threadId ? s.savedMessagesByThread[threadId] : undefined) ?? EMPTY_SAVED_MESSAGES,
  );
  const toggleSaveMessage = useCompanionShelfStore((s) => s.toggleSaveMessage);
  const removeSavedMessage = useCompanionShelfStore((s) => s.removeSavedMessage);
  const marginNote = useCompanionShelfStore((s) => (threadId ? s.marginNoteByThread[threadId] ?? '' : ''));
  const setMarginNote = useCompanionShelfStore((s) => s.setMarginNote);

  const mindVisible = topStage === 'mind';

  // If opened specifically to replay a Continuity Trace message, make sure Live + Mind are in view.
  useEffect(() => {
    if (replayMessageId) {
      setActiveTab('live');
      setTopStage('mind');
    }
  }, [replayMessageId, setActiveTab, setTopStage]);

  const { bundle, loading, correctMemory, forgetMemory } = useNotebookData({
    agentId,
    agentName: resolvedAgentName,
    lightweight: true,
  });
  const displayName =
    resolvedAgentName ||
    bundle.life.identity.agentName ||
    bundle.life.identity.name ||
    'Companion';

  // Live recall, subagents, companion consultations, pending memory keeps
  const latestBurst = useLiveMindStore((s) => s.latestBurst);
  const recentBursts = useLiveMindStore((s) => s.recentBursts);
  const waveSeq = useLiveMindStore((s) => s.waveSeq);
  const pushBurst = useLiveMindStore((s) => s.pushBurst);
  const replayCurrent = useLiveMindStore((s) => s.replayCurrent);

  const subAgentsRecord = useSubAgentStore((s) => s.agents);
  const consults = useAgentConsultStore(selectByThread(threadId));
  const pendingCandidates = useMemoryCandidatesStore((s) => s.items);
  const loadCandidates = useMemoryCandidatesStore((s) => s.load);
  const commitCandidate = useMemoryCandidatesStore((s) => s.commit);
  const rejectCandidate = useMemoryCandidatesStore((s) => s.reject);

  // Inner weather / state store — strictly scoped so one mind's climate never
  // flashes inside another mind's State tab while switching targets.
  const rawEmotionalWeather = useCognitiveStore((s) => s.emotionalWeather);
  const rawBeliefs = useCognitiveStore((s) => s.beliefs);
  const rawThoughts = useCognitiveStore((s) => s.thoughts);
  const cognitiveScope = useCognitiveStore((s) => s.scope);
  const loadCognitive = useCognitiveStore((s) => s.load);
  const cognitiveMatchesAgent = Boolean(
    user?.id && cognitiveScope?.userId === user.id && cognitiveScope?.agentId === agentId,
  );
  const emotionalWeather = cognitiveMatchesAgent ? rawEmotionalWeather : null;
  const beliefs = cognitiveMatchesAgent ? rawBeliefs : [];
  const thoughts = cognitiveMatchesAgent ? rawThoughts : [];

  // Thread artifacts store
  const threadArtifacts = useArtifactStore((s) => (threadId ? s.byThread[threadId] : undefined));
  const loadArtifactsForThread = useArtifactStore((s) => s.loadForThread);
  const setCurrentArtifact = useArtifactStore((s) => s.setCurrent);

  // Hydrate pending memory candidates quietly for Live tab
  useEffect(() => {
    if (!user?.id) return;
    void loadCandidates(user.id, agentId);
  }, [user?.id, agentId, loadCandidates]);

  // Hydrate cognitive inner weather when State tab is opened
  useEffect(() => {
    if (activeTab !== 'state' || !user?.id) return;
    if (cognitiveScope?.userId === user.id && cognitiveScope?.agentId === agentId) return;
    void loadCognitive(user.id, agentId);
  }, [activeTab, user?.id, agentId, cognitiveScope, loadCognitive]);

  // Hydrate thread artifacts when Creations tab is opened
  useEffect(() => {
    if (activeTab !== 'creations' || !threadId) return;
    void loadArtifactsForThread(threadId);
  }, [activeTab, threadId, loadArtifactsForThread]);

  const threadSubAgents = useMemo(() => {
    if (!threadId) return [];
    const list = Object.values(subAgentsRecord);
    return list
      .filter((sa) => sa.threadId === threadId)
      .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
      .slice(0, 6);
  }, [subAgentsRecord, threadId]);

  const agentCandidates = useMemo(
    () =>
      pendingCandidates
        .filter((c) => (c.agent_id || 'luca') === agentId && c.status === 'pending')
        .slice(0, 3),
    [pendingCandidates, agentId],
  );

  const threadMessages = useMemo(
    () => (threadId ? messages.filter((m) => m.thread_id === threadId) : []),
    [messages, threadId],
  );

  const creations = useMemo(
    () => extractThreadCreations(threadMessages, threadArtifacts ?? []),
    [threadMessages, threadArtifacts],
  );
  const creationsTotal =
    creations.visuals.length + creations.artifacts.length + creations.sources.length;
  const savedTotal = savedMessages.length + savedPrompts.length;

  const [expandedConsultId, setExpandedConsultId] = useState<string | null>(null);
  const [candidateBusyId, setCandidateBusyId] = useState<string | null>(null);
  const [addingPrompt, setAddingPrompt] = useState(false);
  const [draftPromptTitle, setDraftPromptTitle] = useState('');
  const [draftPromptBody, setDraftPromptBody] = useState('');
  const [insertedPromptId, setInsertedPromptId] = useState<string | null>(null);

  const hostRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<MindFrame | null>(null);
  const [mindState, setMindState] = useState<MindState>({ kind: 'drawing' });
  const [labelsVisible, setLabelsVisible] = useState(false);
  const [showMetrics, setShowMetrics] = useState(false);
  const [hoveredMindId, setHoveredMindId] = useState<string | null>(null);
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [regionsVersion, setRegionsVersion] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Choreographed reveal state: memories fade in one by one right after each synapse strikes.
  const [revealedCount, setRevealedCount] = useState(0);
  const [ignitingIndex, setIgnitingIndex] = useState(-1);
  const [writesVisible, setWritesVisible] = useState(false);

  const lookKey = useThemeLookKey();
  const reducedMotion = useReducedMotion();

  const memories = bundle.memories.memories;
  const byId = useMemo(
    () => new Map(memories.map((m) => [m.id, m] as const)),
    [memories],
  );
  const emptyReason = useMemo(() => {
    if (loading && memories.length === 0) return null;
    return nothingToDraw(bundle);
  }, [bundle, loading, memories.length]);

  const idsRef = useRef<string[]>([]);
  idsRef.current = useMemo(() => memories.map((m) => m.id), [memories]);

  const pulseRef = useRef(bundle.pulse);
  pulseRef.current = bundle.pulse;
  const readPulse = useCallback(async (since: string | null) => {
    const filtered = pulseForFrame(pulseRef.current, since);
    return {
      now: filtered.at ?? new Date().toISOString(),
      events: filtered.events.map((ev, index) => ({
        key: ev.id ?? `${ev.at}:${ev.kind}:${ev.ids.join(',')}:${index}`,
        at: ev.at,
        kind: ev.kind,
        ids: ev.ids,
      })),
    };
  }, []);

  const holdingsRef = useRef<FeedHoldings | null>(null);
  holdingsRef.current = {
    life: bundle.life,
    memories: bundle.memories,
    pulse: readPulse,
  };

  useEffect(() => {
    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setNowMs(Date.now());
    };
    const id = window.setInterval(tick, 4000);
    const onVisibility = () => {
      if (!document.hidden) setNowMs(Date.now());
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Inline memory editing & one-step let-go confirmation right inside the drawer.
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [confirmForgetId, setConfirmForgetId] = useState<string | null>(null);
  const [forgetBusyId, setForgetBusyId] = useState<string | null>(null);

  // Turn-by-turn recall history & freshly kept memories for this thread + mind.
  const [threadTraces, setThreadTraces] = useState<LiveMindBurst[]>([]);
  const traceRequestRef = useRef(0);
  const [selectedTraceIndex, setSelectedTraceIndex] = useState<number | null>(null);
  const [scrubSeq, setScrubSeq] = useState(0);
  const [sessionKept, setSessionKept] = useState<
    Array<{ id: string; agentId: string; threadId: string | null; excerpt: string; at: string }>
  >([]);

  // Clear transient selections cleanly whenever switching mind or thread.
  useEffect(() => {
    traceRequestRef.current += 1;
    setPickedId(null);
    setHoveredMindId(null);
    setHoveredRowId(null);
    setExpandedConsultId(null);
    setEditingMemoryId(null);
    setEditDraft('');
    setConfirmForgetId(null);
    setThreadTraces([]);
    setSelectedTraceIndex(null);
  }, [agentId, threadId]);

  useEffect(() => {
    setEditingMemoryId(null);
    setConfirmForgetId(null);
  }, [pickedId]);

  // Snap back to live latest turn whenever a new reply starts streaming.
  useEffect(() => {
    if (isStreaming) {
      setSelectedTraceIndex(null);
    }
  }, [isStreaming]);

  const animatedBurstRef = useRef<string>('');
  const wasStreamingRef = useRef<boolean>(false);

  // Load recent turn traces for the requested message or active thread (powers
  // both the calm initial recall readout and turn-by-turn recall scrubbing).
  const fetchLatestTrace = useCallback(
    async (opts: { animate?: boolean; kind?: 'recall' | 'replay' } = {}) => {
      if (!user?.id) return;
      // On an empty new chat (no thread yet and no replay message), keep the
      // panel calm instead of pulling traces from unrelated past threads.
      if (!replayMessageId && !threadId) return;
      const requestId = ++traceRequestRef.current;
      try {
        let query = supabase
          .from('continuity_turn_traces')
          .select(
            'id,agent_id,thread_id,assistant_message_id,context_summary,write_summary,created_at,updated_at',
          )
          .eq('user_id', user.id);

        if (replayMessageId) {
          query = query.eq('assistant_message_id', replayMessageId);
        } else if (threadId) {
          query = query.eq('thread_id', threadId).eq('agent_id', agentId);
        }

        const { data, error } = await query
          .order('created_at', { ascending: false })
          .limit(replayMessageId ? 1 : 12);

        if (requestId !== traceRequestRef.current) return;
        if (error || !Array.isArray(data) || data.length === 0) return;

        const chronological: LiveMindBurst[] = [];
        for (let i = data.length - 1; i >= 0; i -= 1) {
          const parsed = burstFromTraceRow(data[i] as RawContinuityTraceRow, {
            kind: i === 0 ? (opts.kind ?? (replayMessageId ? 'replay' : 'recall')) : 'recall',
            animate: i === 0 ? (opts.animate ?? Boolean(replayMessageId)) : false,
          });
          if (parsed) chronological.push(parsed);
        }

        if (!replayMessageId) {
          setThreadTraces(chronological);
        }
        const newest = chronological[chronological.length - 1];
        if (newest) {
          pushBurst(newest);
        }
      } catch {
        // Silent read path — keep monitor calm.
      }
    },
    [user?.id, replayMessageId, threadId, agentId, pushBurst],
  );

  // Initial calm load when switching threads or opening the drawer: animate
  // only when explicitly replaying a message trace, never flashing static history.
  useEffect(() => {
    void fetchLatestTrace({
      animate: Boolean(replayMessageId),
      kind: replayMessageId ? 'replay' : 'recall',
    });
  }, [fetchLatestTrace, replayMessageId]);

  // After a live turn finishes streaming, fetch the finalized trace once (for
  // recall + async memory writes). Never poll on an interval during streaming:
  // SSE + Realtime already deliver live recall cleanly without re-firing loops.
  useEffect(() => {
    if (!user?.id || replayMessageId || !threadId) {
      wasStreamingRef.current = isStreaming;
      return;
    }
    const justFinished = wasStreamingRef.current && !isStreaming;
    wasStreamingRef.current = isStreaming;
    if (isStreaming || !justFinished) return;

    const afterDone = window.setTimeout(() => {
      void fetchLatestTrace({ animate: true, kind: 'recall' });
    }, 650);
    const afterWrites = window.setTimeout(() => {
      void fetchLatestTrace({ animate: false, kind: 'recall' });
    }, 3800);
    return () => {
      window.clearTimeout(afterDone);
      window.clearTimeout(afterWrites);
    };
  }, [user?.id, threadId, isStreaming, messagesCount, replayMessageId, fetchLatestTrace]);

  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`live-mind-${user.id}-${agentId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'continuity_turn_traces',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          const row = payload.new as RawContinuityTraceRow | undefined;
          if (!row?.id) return;
          const rowAgent = (row.agent_id || 'luca').trim() || 'luca';
          if (rowAgent !== agentId) return;
          if (threadId && row.thread_id && row.thread_id !== threadId) return;
          const burst = burstFromTraceRow(row, { kind: 'recall', animate: true });
          if (burst) {
            pushBurst(burst);
            if (!replayMessageId) {
              setThreadTraces((prev) => {
                const idx = prev.findIndex((t) => t.key.startsWith(`trace:${row.id}:`));
                if (idx >= 0) {
                  const next = prev.slice();
                  next[idx] = { ...burst, animate: false };
                  return next;
                }
                return [...prev, { ...burst, animate: false }].slice(-12);
              });
            }
          }
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'engrams',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          const row = payload.new as Partial<Engram> & {
            id?: string;
            agent_id?: string | null;
            content?: string | null;
            created_at?: string | null;
          };
          if (!row?.id) return;
          if ((row.agent_id || 'luca') !== agentId) return;

          const nowIso = row.created_at || new Date().toISOString();
          const text = typeof row.content === 'string' ? row.content : '';

          // Upsert immediately into memoryStore when scoped to this agent so a
          // brand-new 0-memory mind awakens live into a 1-memory constellation
          // and young minds bloom new cells in real time.
          const memState = useMemoryStore.getState();
          if (memState.loadedKey === `${user.id}:${agentId}` && text) {
            memState.upsertEngram({
              id: row.id,
              user_id: user.id,
              agent_id: agentId,
              content: text,
              engram_type: row.engram_type ?? 'episodic',
              strength: typeof row.strength === 'number' ? row.strength : 0.75,
              stability: typeof row.stability === 'number' ? row.stability : 1,
              accessibility: typeof row.accessibility === 'number' ? row.accessibility : 0.9,
              emotional_valence: typeof row.emotional_valence === 'number' ? row.emotional_valence : 0,
              emotional_arousal: typeof row.emotional_arousal === 'number' ? row.emotional_arousal : 0.3,
              surprise_score: typeof row.surprise_score === 'number' ? row.surprise_score : 0.4,
              source_context: (row.source_context && typeof row.source_context === 'object' ? row.source_context : {}) as Record<string, unknown>,
              tags: Array.isArray(row.tags) ? row.tags : [],
              state: row.state ?? 'active',
              last_accessed_at: row.last_accessed_at || nowIso,
              access_count: typeof row.access_count === 'number' ? row.access_count : 1,
              created_at: nowIso,
              updated_at: row.updated_at || nowIso,
              content_integrity_status: row.content_integrity_status ?? 'valid',
              content_integrity_reason: row.content_integrity_reason ?? null,
              content_hidden_at: row.content_hidden_at ?? null,
            });
          }

          if (text) {
            setSessionKept((prev) => {
              const filtered = prev.filter((item) => item.id !== row.id);
              return [
                {
                  id: row.id as string,
                  agentId,
                  threadId: threadId ?? null,
                  excerpt: drawingFirstLine(text),
                  at: nowIso,
                },
                ...filtered,
              ].slice(0, 6);
            });
          }

          // Prompt the live Mind engine to bloom the new cell on young minds right away.
          window.requestAnimationFrame(() => {
            frameRef.current?.refreshMemories();
            frameRef.current?.fireBurst({
              key: `kept:${row.id}`,
              kind: 'kept',
              ids: [row.id as string],
              focus: false,
            });
          });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, agentId, threadId, replayMessageId, pushBurst]);

  // Mount the compact WebGL2 MindFrame ONLY when the upper Mind stage is open
  // and the active agent's memories have loaded with at least one awake cell.
  const canMountMind = mindVisible && !loading && memories.length > 0 && !emptyReason;
  const labelsVisibleRef = useRef(labelsVisible);
  labelsVisibleRef.current = labelsVisible;

  useEffect(() => {
    const el = hostRef.current;
    if (!el || !canMountMind) return;

    setMindState({ kind: 'drawing' });
    const initialLight = lightOf(coloursOf(el));

    const made = new MindFrame(el, {
      holdings: () => holdingsRef.current,
      light: initialLight,
      ids: () => idsRef.current,
      onState: setMindState,
      onPick: (id) => setPickedId(id),
      onLetGo: () => setPickedId(null),
      onHover: setHoveredMindId,
      compact: true,
      labelsVisible: labelsVisibleRef.current,
      onRegionsReady: () => setRegionsVersion((v) => v + 1),
      shown: true,
    });

    frameRef.current = made;
    return () => {
      made.destroy();
      if (frameRef.current === made) frameRef.current = null;
    };
  }, [agentId, canMountMind]);

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    frameRef.current?.setLight(lightOf(coloursOf(el)));
  }, [lookKey]);

  useEffect(() => {
    frameRef.current?.setLabelsVisible(labelsVisible);
  }, [labelsVisible]);

  useEffect(() => {
    frameRef.current?.pick(pickedId);
  }, [pickedId]);

  // Match the burst strictly to BOTH the active mind AND active thread so a
  // brand-new chat never inherits recalled memories from a different conversation.
  // When scrubbed to an earlier turn in `threadTraces`, display that turn cleanly.
  const scrubbedBurst = useMemo<LiveMindBurst | null>(() => {
    if (selectedTraceIndex === null || replayMessageId) return null;
    const hit = threadTraces[selectedTraceIndex];
    if (!hit || hit.agentId !== agentId || (hit.threadId && hit.threadId !== threadId)) return null;
    return { ...hit, animate: true };
  }, [selectedTraceIndex, replayMessageId, threadTraces, agentId, threadId]);

  const burstForAgent = useMemo<LiveMindBurst | null>(() => {
    if (scrubbedBurst) return scrubbedBurst;
    const pool: LiveMindBurst[] = [];
    if (latestBurst) pool.push(latestBurst);
    for (const b of recentBursts) {
      if (b.key !== latestBurst?.key) pool.push(b);
    }

    if (replayMessageId) {
      return pool.find((b) => b.messageId === replayMessageId) ?? null;
    }
    if (!threadId) {
      return null;
    }
    return (
      pool.find(
        (b) =>
          b.kind !== 'kept' &&
          b.agentId === agentId &&
          (b.threadId === threadId || b.threadId === null),
      ) ?? null
    );
  }, [scrubbedBurst, latestBurst, recentBursts, replayMessageId, threadId, agentId]);

  // Newly formed ("Just kept") memories for this mind & thread, shown with a
  // warm-gold spark right in the Live feed so young minds show what they chose
  // to remember immediately after a turn.
  const keptMemories = useMemo(() => {
    const byMemId = new Map<string, { id: string; excerpt: string; at: string }>();
    for (const item of sessionKept) {
      if (item.agentId !== agentId) continue;
      if (threadId && item.threadId && item.threadId !== threadId) continue;
      const liveMem = byId.get(item.id);
      byMemId.set(item.id, {
        id: item.id,
        excerpt: liveMem ? drawingFirstLine(liveMem.content) : item.excerpt,
        at: item.at,
      });
    }
    for (const b of recentBursts) {
      if (b.kind !== 'kept' || b.agentId !== agentId) continue;
      if (threadId && b.threadId && b.threadId !== threadId) continue;
      for (const it of b.items) {
        if (byMemId.has(it.id)) continue;
        const liveMem = byId.get(it.id);
        if (!liveMem && !it.excerpt) continue;
        byMemId.set(it.id, {
          id: it.id,
          excerpt: liveMem ? drawingFirstLine(liveMem.content) : it.excerpt,
          at: b.at,
        });
      }
    }
    return [...byMemId.values()].slice(0, 5);
  }, [sessionKept, recentBursts, agentId, threadId, byId]);

  const effectiveWaveSeq = scrubbedBurst ? scrubSeq : waveSeq;

  const enrichedItems = useMemo(() => {
    if (!burstForAgent) return [];
    return burstForAgent.items.map((item) => {
      const reg =
        mindVisible && mindState.kind === 'drawn'
          ? frameRef.current?.regionOfMemory(item.id) ?? null
          : null;
      const mem = byId.get(item.id);
      return {
        ...item,
        excerpt: item.excerpt || (mem ? drawingFirstLine(mem.content) : ''),
        region: reg,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [burstForAgent, mindVisible, mindState.kind, regionsVersion, byId]);

  // Choreographed Synapse -> Typography reveal:
  // - Static historical traces (`animate === false`) reveal immediately with
  //   zero collapse/reflicker.
  // - Live arriving turns & explicit user replays animate once per unique
  //   `(burstKey, waveSeq)` and never re-wipe already revealed rows.
  // - Camera focusing runs only on explicit Replay, never yanking the camera
  //   during live turns.
  const burstKey = burstForAgent?.key ?? '';
  const burstKind = burstForAgent?.kind ?? 'recall';
  const burstShouldAnimate = Boolean(burstForAgent?.animate);
  const burstItemIdsKey = useMemo(
    () => (burstForAgent ? burstForAgent.items.map((i) => i.id).join(',') : ''),
    [burstForAgent],
  );
  const burstItemIds = useMemo(
    () => (burstItemIdsKey ? burstItemIdsKey.split(',') : []),
    [burstItemIdsKey],
  );

  useEffect(() => {
    if (burstItemIds.length === 0) {
      setRevealedCount(0);
      setIgnitingIndex(-1);
      setWritesVisible(false);
      return;
    }

    const animToken = `${burstKey}:${effectiveWaveSeq}`;
    const alreadyAnimated = animatedBurstRef.current === animToken;
    const shouldFocusCamera = burstKind === 'replay';

    // Static history load, reduced motion, unavailable canvas, or already-animated
    // wave: show every recalled memory cleanly right away without flickering.
    if (
      !burstShouldAnimate ||
      alreadyAnimated ||
      reducedMotion ||
      (canMountMind && mindState.kind === 'cannot')
    ) {
      setRevealedCount(burstItemIds.length);
      setIgnitingIndex(-1);
      setWritesVisible(true);
      if (burstShouldAnimate && !alreadyAnimated && canMountMind && mindState.kind === 'drawn') {
        animatedBurstRef.current = animToken;
        frameRef.current?.fireBurst({
          key: animToken,
          kind: burstKind === 'kept' ? 'kept' : 'recall',
          ids: burstItemIds,
          focus: shouldFocusCamera,
        });
      }
      return;
    }

    if (canMountMind && mindState.kind !== 'drawn') {
      return;
    }

    animatedBurstRef.current = animToken;
    const timers: number[] = [];
    const total = burstItemIds.length;
    const stepMs = canMountMind
      ? total <= 5
        ? 300
        : Math.max(170, Math.round(1500 / total))
      : 100;

    setRevealedCount(0);
    setIgnitingIndex(-1);
    setWritesVisible(false);

    burstItemIds.forEach((id, idx) => {
      const fireAt = 60 + idx * stepMs;
      const revealAt = fireAt + (canMountMind ? 130 : 50);

      timers.push(
        window.setTimeout(() => {
          setIgnitingIndex(idx);
          if (canMountMind) {
            frameRef.current?.fireBurst({
              key: `${animToken}:${idx}`,
              kind: burstKind === 'kept' ? 'kept' : 'recall',
              ids: [id],
              focus: shouldFocusCamera && idx === 0,
            });
          }
        }, fireAt),
      );

      timers.push(
        window.setTimeout(() => {
          setRevealedCount((prev) => Math.max(prev, idx + 1));
        }, revealAt),
      );
    });

    const settleAt = 60 + total * stepMs + 340;
    timers.push(
      window.setTimeout(() => {
        setIgnitingIndex(-1);
        setWritesVisible(true);
      }, settleAt),
    );

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [
    burstKey,
    burstKind,
    burstShouldAnimate,
    burstItemIds,
    effectiveWaveSeq,
    canMountMind,
    mindState.kind,
    reducedMotion,
  ]);

  const activeClusters = useMemo(() => {
    const map = new Map<number, { k: number; name: string; count: number }>();
    for (const item of enrichedItems) {
      if (!item.region?.name) continue;
      const existing = map.get(item.region.k);
      if (existing) existing.count += 1;
      else map.set(item.region.k, { k: item.region.k, name: item.region.name, count: 1 });
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [enrichedItems]);

  const maxStrength = useMemo(() => {
    let best = 0;
    for (const item of enrichedItems) {
      const v = item.activation ?? item.score ?? 0;
      if (v > best) best = v;
    }
    return best || 1;
  }, [enrichedItems]);

  const friendlyWrites = useMemo(() => {
    if (!burstForAgent) return [];
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const w of burstForAgent.writes) {
      const label = friendlyWriteLabel(w.name);
      if (!label || seen.has(label)) continue;
      seen.add(label);
      labels.push(label);
    }
    return labels;
  }, [burstForAgent]);

  const hasLiveWork =
    threadSubAgents.some((sa) => sa.state === 'active' || sa.state === 'queued') ||
    consults.some((c) => c.status === 'pending') ||
    agentCandidates.length > 0;
  const burstAgeMs = burstForAgent ? Math.max(0, nowMs - Date.parse(burstForAgent.at)) : Infinity;
  const isFresh = isStreaming || ignitingIndex >= 0 || hasLiveWork || burstAgeMs < FRESH_WINDOW_MS;

  const hoveredMindMemory = hoveredMindId ? byId.get(hoveredMindId) : undefined;
  const pickedMemory = pickedId ? byId.get(pickedId) : undefined;
  const hasRowFocus = hoveredRowId !== null;

  const metricsSummary = isStreaming
    ? `Listening as ${displayName} thinks…`
    : burstForAgent && enrichedItems.length > 0
      ? `${burstForAgent.kind === 'replay' ? 'Replayed' : 'Recalled'} ${plural(enrichedItems.length, 'memory', 'memories')}`
      : 'Quiet';

  const latestAssistantMsg = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant' && messages[i].content?.trim()) {
        return messages[i];
      }
    }
    return null;
  }, [messages]);
  const latestSaved = Boolean(
    latestAssistantMsg && savedMessages.some((m) => m.id === latestAssistantMsg.id),
  );

  const climateMetrics = useMemo(() => {
    if (!emotionalWeather) return [];
    const entries = [
      { label: 'Curiosity', value: emotionalWeather.curiosity },
      { label: 'Warmth', value: emotionalWeather.warmth },
      { label: 'Clarity', value: emotionalWeather.clarity },
      { label: 'Creative flow', value: emotionalWeather.creative_flow },
      { label: 'Restlessness', value: emotionalWeather.restlessness },
    ];
    return entries.filter((e) => typeof e.value === 'number' && Number.isFinite(e.value));
  }, [emotionalWeather]);

  const handleKeepCandidate = async (id: string, content: string) => {
    setCandidateBusyId(id);
    try {
      const committed = await commitCandidate(id);
      if (!committed) {
        toast.error('Couldn’t keep that memory', { description: 'Please try again.' });
        return;
      }
      const nowIso = new Date().toISOString();
      setSessionKept((prev) => [
        { id, agentId, threadId: threadId ?? null, excerpt: drawingFirstLine(content), at: nowIso },
        ...prev.filter((item) => item.id !== id),
      ].slice(0, 6));
      // Fire warm golden memory-birth celebration in top watch-crystal lens + living Mind!
      pushBurst({
        key: `kept:${id}`,
        kind: 'kept',
        agentId,
        threadId: threadId ?? null,
        messageId: null,
        at: nowIso,
        items: [
          {
            id,
            excerpt: content.slice(0, 160),
            activation: 1,
            score: 1,
            tags: [],
            timestamp: nowIso,
          },
        ],
        writes: [{ name: 'mnemos_encode', status: 'written_after_turn' }],
        animate: true,
      });
      window.requestAnimationFrame(() => frameRef.current?.refreshMemories());
    } catch {
      // Keep calm on transient network failure.
    } finally {
      setCandidateBusyId(null);
    }
  };

  const handleFadeCandidate = async (id: string) => {
    setCandidateBusyId(id);
    try {
      await rejectCandidate(id);
    } catch {
      // Ignore silently.
    } finally {
      setCandidateBusyId(null);
    }
  };

  const handleAddPromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftPromptBody.trim()) return;
    addSavedPrompt(draftPromptTitle, draftPromptBody);
    setDraftPromptTitle('');
    setDraftPromptBody('');
    setAddingPrompt(false);
  };

  const handleUsePrompt = (id: string, body: string) => {
    dispatchInsertPrompt(body);
    setInsertedPromptId(id);
    window.setTimeout(() => {
      setInsertedPromptId((cur) => (cur === id ? null : cur));
    }, 1100);
  };

  const handleStartEditMemory = useCallback(
    (id: string) => {
      const mem = byId.get(id);
      if (!mem) return;
      setConfirmForgetId(null);
      setEditingMemoryId(id);
      setEditDraft(mem.content);
    },
    [byId],
  );

  const handleSaveEditMemory = useCallback(async () => {
    if (!editingMemoryId || editSaving) return;
    const mem = byId.get(editingMemoryId);
    const trimmed = editDraft.trim();
    if (!mem || !trimmed || trimmed === mem.content.trim()) {
      setEditingMemoryId(null);
      return;
    }
    setEditSaving(true);
    try {
      await correctMemory(mem.id, trimmed, mem.content);
      setSessionKept((prev) =>
        prev.map((item) =>
          item.id === mem.id ? { ...item, excerpt: drawingFirstLine(trimmed) } : item,
        ),
      );
      setEditingMemoryId(null);
      window.requestAnimationFrame(() => frameRef.current?.refreshMemories());
    } catch {
      // Toast is already surfaced by useNotebookData.
    } finally {
      setEditSaving(false);
    }
  }, [editingMemoryId, editSaving, editDraft, byId, correctMemory]);

  const handleConfirmForgetMemory = useCallback(
    async (id: string) => {
      if (forgetBusyId) return;
      setForgetBusyId(id);
      try {
        await forgetMemory(id);
        setConfirmForgetId(null);
        setEditingMemoryId((cur) => (cur === id ? null : cur));
        setPickedId((cur) => (cur === id ? null : cur));
        setSessionKept((prev) => prev.filter((item) => item.id !== id));
        window.requestAnimationFrame(() => frameRef.current?.refreshMemories());
      } catch {
        // Toast is already surfaced by useNotebookData.
      } finally {
        setForgetBusyId(null);
      }
    },
    [forgetBusyId, forgetMemory],
  );

  const handleScrubTurn = useCallback(
    (nextIdx: number) => {
      if (threadTraces.length === 0) return;
      const clamped = Math.max(0, Math.min(threadTraces.length - 1, nextIdx));
      setPickedId(null);
      setSelectedTraceIndex(clamped === threadTraces.length - 1 ? null : clamped);
      setScrubSeq((s) => s + 1);
    },
    [threadTraces.length],
  );

  const activeTurnNumber =
    threadTraces.length > 0
      ? (selectedTraceIndex ?? threadTraces.length - 1) + 1
      : 0;
  const isScrubbingPast =
    selectedTraceIndex !== null && selectedTraceIndex < threadTraces.length - 1;

  const isBrandNewMind =
    !loading &&
    memories.length === 0 &&
    bundle.life.memory.states.archived === 0;

  return (
    <div
      className="poly-live-mind-drawer"
      data-testid="live-mind-drawer"
      data-agent-id={agentId}
      data-metrics={showMetrics ? 'true' : 'false'}
      data-mind-stage={topStage}
      data-active-tab={activeTab}
    >
      {mindVisible ? (
        <div className="poly-live-mind-viewport" data-testid="live-mind-viewport">
          <div className="poly-live-mind-floating-top">
            <div
              ref={identityWrapRef}
              className={`poly-live-mind-identity${threadParticipants.length > 1 ? ' poly-live-mind-identity--interactive' : ''}`}
              data-testid="live-mind-identity"
            >
              {threadParticipants.length > 1 ? (
                <>
                  <button
                    type="button"
                    className="poly-live-mind-identity-btn"
                    aria-expanded={mindMenuOpen}
                    aria-haspopup="menu"
                    data-testid="live-mind-switcher-btn"
                    onClick={() => setMindMenuOpen((open) => !open)}
                  >
                    <span
                      aria-hidden="true"
                      className="poly-live-mind-dot"
                      data-fresh={isFresh ? 'true' : undefined}
                    />
                    <span className="poly-live-mind-identity-name">{displayName}</span>
                    {showMetrics && !loading ? (
                      <span className="poly-live-mind-identity-meta">
                        · {memories.length === 0 ? 'new' : plural(memories.length, 'memory', 'memories')}
                      </span>
                    ) : null}
                    <ChevronDown size={11.5} strokeWidth={1.8} className="poly-live-mind-identity-chev" aria-hidden="true" />
                  </button>
                  {mindMenuOpen ? (
                    <div className="poly-live-mind-identity-menu" role="menu" data-testid="live-mind-switcher-menu">
                      {threadParticipants.map((pid) => {
                        const label = resolveLabelForAgent(pid);
                        const selected = pid === agentId;
                        return (
                          <button
                            key={pid}
                            type="button"
                            role="menuitemradio"
                            aria-checked={selected}
                            data-active={selected ? 'true' : undefined}
                            className="poly-live-mind-identity-opt"
                            onClick={() => {
                              setPinnedAgentOverride(pid === baseAgentId ? null : pid);
                              setMindMenuOpen(false);
                            }}
                          >
                            <span>{label}</span>
                            {selected ? <Check size={12} strokeWidth={2} aria-hidden="true" /> : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  <span
                    aria-hidden="true"
                    className="poly-live-mind-dot"
                    data-fresh={isFresh ? 'true' : undefined}
                  />
                  <span className="poly-live-mind-identity-name">{displayName}</span>
                  {showMetrics && !loading ? (
                    <span className="poly-live-mind-identity-meta">
                      · {memories.length === 0 ? 'new' : plural(memories.length, 'memory', 'memories')}
                    </span>
                  ) : null}
                </>
              )}
            </div>
            <div className="poly-live-mind-head-actions">
              <button
                type="button"
                className="poly-live-mind-icon-btn"
                aria-label="Hide mind graph"
                title="Hide mind graph"
                data-testid="live-mind-stage-toggle"
                onClick={toggleTopStage}
              >
                <ChevronUp size={14} strokeWidth={1.7} />
              </button>
              <button
                type="button"
                className="poly-live-mind-icon-btn"
                aria-label="Replay recall sequence"
                title="Replay recall sequence"
                disabled={!burstForAgent || enrichedItems.length === 0}
                data-testid="live-mind-replay"
                onClick={() => {
                  setActiveTab('live');
                  setPickedId(null);
                  if (scrubbedBurst) {
                    setScrubSeq((s) => s + 1);
                  } else {
                    replayCurrent({ agentId, threadId });
                  }
                }}
              >
                <RotateCcw size={13.5} strokeWidth={1.65} />
              </button>
              <button
                type="button"
                className="poly-live-mind-icon-btn"
                aria-label={labelsVisible ? 'Hide cluster names' : 'Show cluster names'}
                title={labelsVisible ? 'Hide cluster names' : 'Show cluster names'}
                aria-pressed={labelsVisible}
                disabled={!canMountMind}
                data-active={labelsVisible && canMountMind ? 'true' : undefined}
                data-testid="live-mind-labels-toggle"
                onClick={() => setLabelsVisible((v) => !v)}
              >
                <Tag size={13.5} strokeWidth={1.65} />
              </button>
              <button
                type="button"
                className="poly-live-mind-icon-btn"
                aria-label={showMetrics ? 'Hide readout details' : 'Show readout details'}
                title={showMetrics ? 'Hide readout details' : 'Show readout details'}
                aria-pressed={showMetrics}
                data-active={showMetrics ? 'true' : undefined}
                data-testid="live-mind-metrics-toggle"
                onClick={() => setShowMetrics((v) => !v)}
              >
                <SlidersHorizontal size={13.5} strokeWidth={1.65} />
              </button>
              <button
                type="button"
                className="poly-live-mind-icon-btn"
                aria-label={`Open ${displayName}’s full mind`}
                title={`Open ${displayName}’s full mind`}
                data-testid="live-mind-expand"
                onClick={() => {
                  useAgentScopeStore.getState().setActiveAgent(agentId);
                  closeDrawer();
                  navigate('/memory?room=mind');
                }}
              >
                <Maximize2 size={13.5} strokeWidth={1.65} />
              </button>
              <DrawerCloseBtn onClick={closeDrawer} />
            </div>
          </div>

          {canMountMind ? (
            <>
              <div className="poly-live-mind-host" ref={hostRef} />
              {mindState.kind === 'drawing' ? (
                <p className="poly-live-mind-status-overlay" role="status">
                  {DRAWING}
                </p>
              ) : mindState.kind === 'cannot' ? (
                <p className="poly-live-mind-status-overlay">{CANNOT_DRAW}</p>
              ) : null}
            </>
          ) : isBrandNewMind ? (
            <div
              className="poly-live-mind-nascent"
              data-testid="live-mind-nascent"
              data-streaming={isStreaming ? 'true' : undefined}
            >
              <div className="poly-live-mind-nascent-seed" aria-hidden="true">
                <span className="poly-live-mind-nascent-halo" />
                <span className="poly-live-mind-nascent-core" />
              </div>
              <div className="poly-live-mind-nascent-copy">
                <p className="poly-live-mind-nascent-title">A new mind</p>
                <p className="poly-live-mind-nascent-sub">
                  {isStreaming
                    ? `Listening for ${displayName}’s first memories…`
                    : `Memories take shape here as you talk with ${displayName}.`}
                </p>
              </div>
            </div>
          ) : (
            <p className="poly-live-mind-status-overlay">
              {loading ? DRAWING : emptyReason ? emptyReason(displayName) : DRAWING}
            </p>
          )}

          {hoveredMindMemory && !pickedMemory && hoveredRowId !== hoveredMindMemory.id ? (
            <div className="poly-live-mind-hover-pill" aria-live="polite">
              {drawingFirstLine(hoveredMindMemory.content)}
            </div>
          ) : null}

          {pickedMemory ? (
            <div className="poly-live-mind-picked-bar" data-testid="live-mind-picked-bar">
              {editingMemoryId === pickedMemory.id ? (
                <div className="poly-live-mind-inline-edit" data-testid="live-mind-inline-editor">
                  <textarea
                    className="poly-live-mind-inline-textarea"
                    rows={2}
                    autoFocus
                    aria-label="Edit memory wording"
                    value={editDraft}
                    disabled={editSaving}
                    onChange={(e) => setEditDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingMemoryId(null);
                      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        void handleSaveEditMemory();
                      }
                    }}
                  />
                  <div className="poly-live-mind-inline-footer">
                    <button
                      type="button"
                      className="poly-live-mind-picked-btn"
                      disabled={editSaving}
                      onClick={() => setEditingMemoryId(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="poly-live-mind-picked-btn poly-live-mind-picked-btn--save"
                      disabled={editSaving || !editDraft.trim()}
                      onClick={() => void handleSaveEditMemory()}
                    >
                      {editSaving ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </div>
              ) : confirmForgetId === pickedMemory.id ? (
                <div className="poly-live-mind-inline-confirm" data-testid="live-mind-inline-forget-confirm">
                  <span>Release this memory?</span>
                  <span className="poly-live-mind-picked-actions">
                    <button
                      type="button"
                      className="poly-live-mind-picked-btn poly-live-mind-picked-btn--danger"
                      disabled={forgetBusyId === pickedMemory.id}
                      onClick={() => void handleConfirmForgetMemory(pickedMemory.id)}
                    >
                      {forgetBusyId === pickedMemory.id ? 'Releasing…' : 'Let go'}
                    </button>
                    <button
                      type="button"
                      className="poly-live-mind-picked-btn"
                      disabled={forgetBusyId === pickedMemory.id}
                      onClick={() => setConfirmForgetId(null)}
                    >
                      Cancel
                    </button>
                  </span>
                </div>
              ) : (
                <div className="poly-live-mind-picked-row">
                  <span className="poly-live-mind-picked-copy">
                    {drawingFirstLine(pickedMemory.content)}
                  </span>
                  <span className="poly-live-mind-picked-actions">
                    <button
                      type="button"
                      className="poly-live-mind-picked-btn"
                      data-testid="live-mind-picked-edit"
                      onClick={() => handleStartEditMemory(pickedMemory.id)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="poly-live-mind-picked-btn poly-live-mind-picked-btn--danger"
                      data-testid="live-mind-picked-forget"
                      onClick={() => {
                        setEditingMemoryId(null);
                        setConfirmForgetId(pickedMemory.id);
                      }}
                    >
                      Let go
                    </button>
                    <button
                      type="button"
                      className="poly-live-mind-picked-btn"
                      onClick={() => {
                        const targetId = pickedMemory.id;
                        useAgentScopeStore.getState().setActiveAgent(agentId);
                        closeDrawer();
                        navigate(`/memory?room=mind&id=${encodeURIComponent(targetId)}`);
                      }}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="poly-live-mind-picked-btn"
                      aria-label="Clear selected memory"
                      onClick={() => setPickedId(null)}
                    >
                      <X size={12} strokeWidth={1.8} />
                    </button>
                  </span>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="poly-live-mind-collapsed-bar">
          <button
            type="button"
            className="poly-live-mind-reveal-btn"
            data-testid="live-mind-stage-toggle"
            onClick={toggleTopStage}
          >
            <span
              aria-hidden="true"
              className="poly-live-mind-dot"
              data-fresh={isFresh ? 'true' : undefined}
            />
            <span>Show mind · {displayName}</span>
            <ChevronDown size={13} strokeWidth={1.7} aria-hidden="true" />
          </button>
          <div className="poly-live-mind-head-actions poly-live-mind-head-actions--always">
            <button
              type="button"
              className="poly-live-mind-icon-btn"
              aria-label={showMetrics ? 'Hide readout details' : 'Show readout details'}
              title={showMetrics ? 'Hide readout details' : 'Show readout details'}
              aria-pressed={showMetrics}
              data-active={showMetrics ? 'true' : undefined}
              data-testid="live-mind-metrics-toggle"
              onClick={() => setShowMetrics((v) => !v)}
            >
              <SlidersHorizontal size={13.5} strokeWidth={1.65} />
            </button>
            <DrawerCloseBtn onClick={closeDrawer} />
          </div>
        </div>
      )}

      {/* Framed multifunctional companion tray — hugs content when Mind is open, fills height when Mind is collapsed */}
      <div
        className={`poly-live-mind-tray-wrap${mindVisible ? '' : ' poly-live-mind-tray-wrap--full'}`}
      >
        <div className="poly-live-mind-readout" data-testid="live-mind-readout">
          <nav className="poly-shelf-tabs" aria-label="Companion panel sections" role="tablist">
            {SHELF_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              const badgeCount =
                tab.id === 'creations'
                  ? creationsTotal
                  : tab.id === 'saved'
                    ? savedTotal
                    : 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-active={selected ? 'true' : undefined}
                  data-testid={`shelf-tab-${tab.id}`}
                  className="poly-shelf-tab"
                  onClick={() => setActiveTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'live' && hasLiveWork ? (
                    <span className="poly-shelf-tab-ember" aria-hidden="true" />
                  ) : null}
                  {badgeCount > 0 ? (
                    <span className="poly-shelf-tab-count">{badgeCount}</span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {/* ── TAB 1: LIVE (Subagents, Companion Talks, Pending Keeps, Choreographed Recall) ── */}
          {activeTab === 'live' ? (
            <div className="poly-shelf-pane" data-testid="shelf-pane-live">
              {threadSubAgents.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Subagents">
                  <div className="poly-shelf-label">Subagents</div>
                  <div className="poly-shelf-rows">
                    {threadSubAgents.map((sa) => (
                      <div
                        key={sa.id}
                        className="poly-shelf-live-row"
                        data-running={sa.state === 'active' || sa.state === 'queued' ? 'true' : undefined}
                      >
                        <span className="poly-live-mind-spark poly-live-mind-spark--live" aria-hidden="true" />
                        <span className="poly-shelf-live-copy">
                          <span className="poly-shelf-live-text">{sa.task}</span>
                          <span className="poly-shelf-live-sub">
                            {sa.state === 'active'
                              ? sa.progress > 0
                                ? `Working · ${Math.round(sa.progress)}%`
                                : 'Working…'
                              : sa.state === 'queued'
                                ? 'Queued'
                                : sa.state === 'complete'
                                  ? 'Finished'
                                  : 'Stopped'}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {consults.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Peer consultations">
                  <div className="poly-shelf-label">Peer talks</div>
                  <div className="poly-shelf-rows">
                    {consults.slice(0, 4).map((c) => {
                      const open = expandedConsultId === c.id;
                      return (
                        <div key={c.id} className="poly-shelf-consult" data-open={open ? 'true' : undefined}>
                          <button
                            type="button"
                            className="poly-shelf-consult-btn"
                            onClick={() => setExpandedConsultId(open ? null : c.id)}
                          >
                            <span
                              className="poly-live-mind-spark"
                              data-pending={c.status === 'pending' ? 'true' : undefined}
                              aria-hidden="true"
                            />
                            <span className="poly-shelf-consult-head">
                              <span className="poly-shelf-consult-pair">
                                {friendlyAgentLabel(c.from_agent, customNameById)} ↔ {friendlyAgentLabel(c.to_agent, customNameById)}
                              </span>
                              <span className="poly-shelf-consult-q">{c.question}</span>
                            </span>
                          </button>
                          {open && c.response ? (
                            <p className="poly-shelf-consult-reply">{c.response}</p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {agentCandidates.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Considering keeping">
                  <div className="poly-shelf-label">Considering keeping</div>
                  <div className="poly-shelf-rows">
                    {agentCandidates.map((cand) => {
                      const busy = candidateBusyId === cand.id;
                      return (
                        <div key={cand.id} className="poly-shelf-candidate">
                          <span className="poly-live-mind-spark poly-live-mind-spark--gold" aria-hidden="true" />
                          <div className="poly-shelf-candidate-body">
                            <p className="poly-shelf-candidate-text">{cand.content}</p>
                            <div className="poly-shelf-candidate-actions">
                              <button
                                type="button"
                                className="poly-shelf-action-link poly-shelf-action-link--keep"
                                disabled={busy}
                                onClick={() => void handleKeepCandidate(cand.id, cand.content)}
                              >
                                Keep
                              </button>
                              <button
                                type="button"
                                className="poly-shelf-action-link"
                                disabled={busy}
                                onClick={() => void handleFadeCandidate(cand.id)}
                              >
                                Let fade
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {showMetrics ? (
                <div className="poly-live-mind-metrics-head" data-testid="live-mind-metrics-head">
                  <div className="poly-live-mind-summary-row">
                    <p className="poly-live-mind-summary">{metricsSummary}</p>
                    {burstForAgent ? (
                      <span className="poly-live-mind-summary-age">
                        {formatAgeShort(burstForAgent.at, nowMs)}
                      </span>
                    ) : null}
                  </div>
                  {activeClusters.length > 0 ? (
                    <div className="poly-live-mind-clusters" data-testid="live-mind-clusters">
                      {activeClusters.map((cluster) => (
                        <button
                          key={cluster.k}
                          type="button"
                          className="poly-live-mind-cluster-chip"
                          onMouseEnter={() => frameRef.current?.hoverRegion(cluster.k)}
                          onMouseLeave={() => frameRef.current?.hoverRegion(-1)}
                          onClick={() => {
                            setPickedId(null);
                            frameRef.current?.flyToRegion(cluster.k);
                          }}
                        >
                          <span>{cluster.name}</span>
                          <span className="poly-live-mind-cluster-count">{cluster.count}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {keptMemories.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Just kept" data-testid="live-mind-kept-section">
                  <div className="poly-shelf-label">Just kept</div>
                  <div className="poly-live-mind-list">
                    {keptMemories.map((km) => {
                      const active = pickedId === km.id;
                      const editable = byId.has(km.id);
                      return (
                        <div
                          key={`kept:${km.id}`}
                          className="poly-live-mind-thought"
                          data-revealed="true"
                          data-active={active ? 'true' : undefined}
                          onMouseEnter={() => {
                            setHoveredRowId(km.id);
                            frameRef.current?.hoverMemory(km.id);
                          }}
                          onMouseLeave={() => {
                            setHoveredRowId((cur) => (cur === km.id ? null : cur));
                            frameRef.current?.hoverMemory(null);
                          }}
                        >
                          <button
                            type="button"
                            className="poly-live-mind-thought-btn"
                            onClick={() => setPickedId(active ? null : km.id)}
                          >
                            <span className="poly-live-mind-spark poly-live-mind-spark--gold" aria-hidden="true" />
                            <span className="poly-live-mind-thought-body">
                              <span className="poly-live-mind-thought-text">{km.excerpt}</span>
                            </span>
                          </button>
                          {active && editable ? (
                            <div className="poly-live-mind-thought-whisper" data-visible="true">
                              <span>Kept {formatAgeShort(km.at, nowMs)}</span>
                              <span className="poly-live-mind-whisper-actions">
                                <button
                                  type="button"
                                  className="poly-live-mind-whisper-open"
                                  onClick={() => handleStartEditMemory(km.id)}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="poly-live-mind-whisper-open poly-live-mind-whisper-open--danger"
                                  onClick={() => {
                                    setEditingMemoryId(null);
                                    setConfirmForgetId(km.id);
                                  }}
                                >
                                  Let go
                                </button>
                                <button
                                  type="button"
                                  className="poly-live-mind-whisper-open"
                                  onClick={() => {
                                    useAgentScopeStore.getState().setActiveAgent(agentId);
                                    closeDrawer();
                                    navigate(`/memory?room=mind&id=${encodeURIComponent(km.id)}`);
                                  }}
                                >
                                  <span>Open</span>
                                  <ArrowUpRight size={11} strokeWidth={1.8} aria-hidden="true" />
                                </button>
                              </span>
                            </div>
                          ) : null}
                          {!mindVisible && editingMemoryId === km.id ? (
                            <div className="poly-live-mind-inline-edit poly-live-mind-inline-edit--row">
                              <textarea
                                className="poly-live-mind-inline-textarea"
                                rows={2}
                                autoFocus
                                aria-label="Edit memory wording"
                                value={editDraft}
                                disabled={editSaving}
                                onChange={(e) => setEditDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setEditingMemoryId(null);
                                  } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleSaveEditMemory();
                                  }
                                }}
                              />
                              <div className="poly-live-mind-inline-footer">
                                <button
                                  type="button"
                                  className="poly-live-mind-picked-btn"
                                  disabled={editSaving}
                                  onClick={() => setEditingMemoryId(null)}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  className="poly-live-mind-picked-btn poly-live-mind-picked-btn--save"
                                  disabled={editSaving || !editDraft.trim()}
                                  onClick={() => void handleSaveEditMemory()}
                                >
                                  {editSaving ? 'Saving…' : 'Save'}
                                </button>
                              </div>
                            </div>
                          ) : !mindVisible && confirmForgetId === km.id ? (
                            <div className="poly-live-mind-inline-confirm poly-live-mind-inline-confirm--row">
                              <span>Release this memory?</span>
                              <span className="poly-live-mind-picked-actions">
                                <button
                                  type="button"
                                  className="poly-live-mind-picked-btn poly-live-mind-picked-btn--danger"
                                  disabled={forgetBusyId === km.id}
                                  onClick={() => void handleConfirmForgetMemory(km.id)}
                                >
                                  {forgetBusyId === km.id ? 'Releasing…' : 'Let go'}
                                </button>
                                <button
                                  type="button"
                                  className="poly-live-mind-picked-btn"
                                  disabled={forgetBusyId === km.id}
                                  onClick={() => setConfirmForgetId(null)}
                                >
                                  Cancel
                                </button>
                              </span>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {threadTraces.length > 1 && !replayMessageId ? (
                <div className="poly-live-mind-scrubber" data-testid="live-mind-turn-scrubber">
                  <div className="poly-live-mind-scrubber-nav">
                    <button
                      type="button"
                      className="poly-live-mind-scrubber-btn"
                      aria-label="Previous turn recall"
                      disabled={activeTurnNumber <= 1}
                      data-testid="live-mind-turn-prev"
                      onClick={() => handleScrubTurn(activeTurnNumber - 2)}
                    >
                      <ChevronLeft size={13} strokeWidth={1.8} />
                    </button>
                    <span className="poly-live-mind-scrubber-label">
                      Turn {activeTurnNumber} of {threadTraces.length}
                    </span>
                    <button
                      type="button"
                      className="poly-live-mind-scrubber-btn"
                      aria-label="Next turn recall"
                      disabled={activeTurnNumber >= threadTraces.length}
                      data-testid="live-mind-turn-next"
                      onClick={() => handleScrubTurn(activeTurnNumber)}
                    >
                      <ChevronRight size={13} strokeWidth={1.8} />
                    </button>
                  </div>
                  {isScrubbingPast ? (
                    <button
                      type="button"
                      className="poly-live-mind-scrubber-latest"
                      data-testid="live-mind-turn-latest"
                      onClick={() => handleScrubTurn(threadTraces.length - 1)}
                    >
                      Latest
                    </button>
                  ) : null}
                </div>
              ) : null}

              {enrichedItems.length > 0 ? (
                <div
                  className="poly-live-mind-list"
                  data-testid="live-mind-list"
                  data-has-hover={hasRowFocus ? 'true' : undefined}
                >
                  {enrichedItems.map((item, idx) => {
                    const revealed = idx < revealedCount;
                    const igniting = idx === ignitingIndex;
                    const active = pickedId === item.id;
                    const hovered = hoveredRowId === item.id;
                    const editable = byId.has(item.id);
                    const rawVal = item.activation ?? item.score;
                    const resonanceLabel = formatResonance(rawVal);
                    const ratio =
                      rawVal !== null ? Math.max(0.14, Math.min(1, rawVal / maxStrength)) : 0.45;
                    const revealDetail = showMetrics || hovered || active;
                    const editingHere = !mindVisible && editingMemoryId === item.id;
                    const confirmingHere = !mindVisible && confirmForgetId === item.id;

                    return (
                      <div
                        key={`${burstKey}:${item.id}`}
                        className="poly-live-mind-thought"
                        data-revealed={revealed ? 'true' : 'false'}
                        data-igniting={igniting ? 'true' : undefined}
                        data-active={active ? 'true' : undefined}
                        data-hovered={hovered ? 'true' : undefined}
                        onMouseEnter={() => {
                          setHoveredRowId(item.id);
                          frameRef.current?.hoverMemory(item.id);
                        }}
                        onMouseLeave={() => {
                          setHoveredRowId((cur) => (cur === item.id ? null : cur));
                          frameRef.current?.hoverMemory(null);
                        }}
                      >
                        <button
                          type="button"
                          className="poly-live-mind-thought-btn"
                          onFocus={() => {
                            setHoveredRowId(item.id);
                            frameRef.current?.hoverMemory(item.id);
                          }}
                          onBlur={() => {
                            setHoveredRowId((cur) => (cur === item.id ? null : cur));
                            frameRef.current?.hoverMemory(null);
                          }}
                          onClick={() => setPickedId(active ? null : item.id)}
                        >
                          <span className="poly-live-mind-spark" aria-hidden="true" />
                          <span className="poly-live-mind-thought-body">
                            <span className="poly-live-mind-thought-text">
                              {item.excerpt || 'Memory awakened during this turn'}
                            </span>
                          </span>
                        </button>
                        <div
                          className="poly-live-mind-thought-whisper"
                          data-visible={revealDetail ? 'true' : 'false'}
                        >
                          {item.region?.name ? (
                            <span className="poly-live-mind-whisper-region">{item.region.name}</span>
                          ) : null}
                          {showMetrics ? (
                            <span className="poly-live-mind-bar-track" aria-hidden="true">
                              <span
                                className="poly-live-mind-bar-fill"
                                style={{ width: `${Math.round(ratio * 100)}%` }}
                              />
                            </span>
                          ) : null}
                          {resonanceLabel ? (
                            <span className="poly-live-mind-whisper-score">
                              {item.region?.name && !showMetrics ? ' · ' : ''}
                              {resonanceLabel}
                            </span>
                          ) : null}
                          {active ? (
                            <span className="poly-live-mind-whisper-actions">
                              {editable ? (
                                <>
                                  <button
                                    type="button"
                                    className="poly-live-mind-whisper-open"
                                    data-testid="live-mind-row-edit"
                                    onClick={() => handleStartEditMemory(item.id)}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    className="poly-live-mind-whisper-open poly-live-mind-whisper-open--danger"
                                    data-testid="live-mind-row-forget"
                                    onClick={() => {
                                      setEditingMemoryId(null);
                                      setConfirmForgetId(item.id);
                                    }}
                                  >
                                    Let go
                                  </button>
                                </>
                              ) : null}
                              <button
                                type="button"
                                className="poly-live-mind-whisper-open"
                                onClick={() => {
                                  useAgentScopeStore.getState().setActiveAgent(agentId);
                                  closeDrawer();
                                  navigate(`/memory?room=mind&id=${encodeURIComponent(item.id)}`);
                                }}
                              >
                                <span>Open</span>
                                <ArrowUpRight size={11} strokeWidth={1.8} aria-hidden="true" />
                              </button>
                            </span>
                          ) : null}
                        </div>
                        {editingHere ? (
                          <div className="poly-live-mind-inline-edit poly-live-mind-inline-edit--row">
                            <textarea
                              className="poly-live-mind-inline-textarea"
                              rows={2}
                              autoFocus
                              aria-label="Edit memory wording"
                              value={editDraft}
                              disabled={editSaving}
                              onChange={(e) => setEditDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingMemoryId(null);
                                } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSaveEditMemory();
                                }
                              }}
                            />
                            <div className="poly-live-mind-inline-footer">
                              <button
                                type="button"
                                className="poly-live-mind-picked-btn"
                                disabled={editSaving}
                                onClick={() => setEditingMemoryId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="poly-live-mind-picked-btn poly-live-mind-picked-btn--save"
                                disabled={editSaving || !editDraft.trim()}
                                onClick={() => void handleSaveEditMemory()}
                              >
                                {editSaving ? 'Saving…' : 'Save'}
                              </button>
                            </div>
                          </div>
                        ) : confirmingHere ? (
                          <div className="poly-live-mind-inline-confirm poly-live-mind-inline-confirm--row">
                            <span>Release this memory?</span>
                            <span className="poly-live-mind-picked-actions">
                              <button
                                type="button"
                                className="poly-live-mind-picked-btn poly-live-mind-picked-btn--danger"
                                disabled={forgetBusyId === item.id}
                                onClick={() => void handleConfirmForgetMemory(item.id)}
                              >
                                {forgetBusyId === item.id ? 'Releasing…' : 'Let go'}
                              </button>
                              <button
                                type="button"
                                className="poly-live-mind-picked-btn"
                                disabled={forgetBusyId === item.id}
                                onClick={() => setConfirmForgetId(null)}
                              >
                                Cancel
                              </button>
                            </span>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : keptMemories.length === 0 && threadSubAgents.length === 0 && consults.length === 0 && agentCandidates.length === 0 ? (
                <p className="poly-shelf-quiet">
                  {isStreaming
                    ? 'Listening…'
                    : `Subagents, companion talks, and recalled memories surface here as you speak with ${displayName}.`}
                </p>
              ) : null}

              {friendlyWrites.length > 0 ? (
                <div
                  className="poly-live-mind-writes"
                  data-testid="live-mind-writes"
                  data-visible={writesVisible || showMetrics ? 'true' : 'false'}
                >
                  <span className="poly-live-mind-writes-dot" aria-hidden="true" />
                  <span>{friendlyWrites.join(' · ')}</span>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* ── TAB 2: STATE (Inner weather, standing beliefs, spontaneous thoughts) ── */}
          {activeTab === 'state' ? (
            <div className="poly-shelf-pane" data-testid="shelf-pane-state">
              {emotionalWeather?.mood_summary ? (
                <p className="poly-shelf-mood">{emotionalWeather.mood_summary}</p>
              ) : null}

              {climateMetrics.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Inner climate">
                  <div className="poly-shelf-label">Inner climate</div>
                  <div className="poly-shelf-climate">
                    {climateMetrics.map((m) => {
                      const pct = Math.round(Math.max(0, Math.min(1, m.value)) * 100);
                      return (
                        <div key={m.label} className="poly-shelf-climate-row">
                          <span className="poly-shelf-climate-name">{m.label}</span>
                          <span className="poly-shelf-climate-track" aria-hidden="true">
                            <span
                              className="poly-shelf-climate-fill"
                              style={{ width: `${Math.max(6, pct)}%` }}
                            />
                          </span>
                          <span className="poly-shelf-climate-pct">{pct}%</span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {beliefs.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Standing beliefs">
                  <div className="poly-shelf-label">Holding steady</div>
                  <div className="poly-shelf-prose-list">
                    {beliefs.slice(0, 3).map((b, idx) => (
                      <p key={b.id ?? idx} className="poly-shelf-prose-line">
                        {b.text}
                      </p>
                    ))}
                  </div>
                </section>
              ) : null}

              {thoughts.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Recent thoughts">
                  <div className="poly-shelf-label">Recent thoughts</div>
                  <div className="poly-shelf-prose-list">
                    {thoughts.slice(0, 3).map((th) => (
                      <p key={th.id} className="poly-shelf-prose-line">
                        {th.content}
                      </p>
                    ))}
                  </div>
                </section>
              ) : null}

              {!emotionalWeather && beliefs.length === 0 && thoughts.length === 0 ? (
                <p className="poly-shelf-quiet">
                  {displayName}’s inner climate and standing thoughts settle here as conversations deepen.
                </p>
              ) : null}

              <button
                type="button"
                className="poly-shelf-footer-link"
                onClick={() => openDrawer('observer', { threadId: threadId ?? undefined })}
              >
                <span>Open Observer notes</span>
                <ArrowUpRight size={12} strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {/* ── TAB 3: CREATIONS (Generated visuals, code/doc artifacts, cited web sources) ── */}
          {activeTab === 'creations' ? (
            <div className="poly-shelf-pane" data-testid="shelf-pane-creations">
              {creations.visuals.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Visual creations">
                  <div className="poly-shelf-label">Visuals</div>
                  <div className="poly-shelf-visual-grid">
                    {creations.visuals.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className="poly-shelf-visual-tile"
                        title={v.alt}
                        onClick={() => dispatchJumpToMessage(v.messageId)}
                      >
                        {v.kind === 'video' ? (
                          <video src={v.url} muted playsInline className="poly-shelf-visual-media" />
                        ) : (
                          <img src={v.url} alt={v.alt} loading="lazy" className="poly-shelf-visual-media" />
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}

              {creations.artifacts.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Artifacts">
                  <div className="poly-shelf-label">Artifacts</div>
                  <div className="poly-shelf-rows">
                    {creations.artifacts.map((art) => (
                      <button
                        key={art.id}
                        type="button"
                        className="poly-shelf-link-row"
                        onClick={() => setCurrentArtifact(art)}
                      >
                        <FileCode2 size={13} strokeWidth={1.65} className="poly-shelf-row-icon" aria-hidden="true" />
                        <span className="poly-shelf-link-title">{art.title || 'Untitled artifact'}</span>
                        <span className="poly-shelf-link-meta">{art.kind}</span>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}

              {creations.sources.length > 0 ? (
                <section className="poly-shelf-group" aria-label="Sources">
                  <div className="poly-shelf-label">Sources</div>
                  <div className="poly-shelf-rows">
                    {creations.sources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="poly-shelf-link-row"
                      >
                        <ExternalLink size={12.5} strokeWidth={1.65} className="poly-shelf-row-icon" aria-hidden="true" />
                        <span className="poly-shelf-link-title">{src.title}</span>
                        <span className="poly-shelf-link-meta">{src.host}</span>
                      </a>
                    ))}
                  </div>
                </section>
              ) : null}

              {creationsTotal === 0 ? (
                <p className="poly-shelf-quiet">
                  Images, artifacts, attachments, and cited web sources from this thread gather here automatically.
                </p>
              ) : null}
            </div>
          ) : null}

          {/* ── TAB 4: SAVED (Bookmarked replies, reusable prompts, thread margin note) ── */}
          {activeTab === 'saved' ? (
            <div className="poly-shelf-pane" data-testid="shelf-pane-saved">
              <section className="poly-shelf-group" aria-label="Saved prompts">
                <div className="poly-shelf-head-row">
                  <span className="poly-shelf-label">Saved prompts</span>
                  <button
                    type="button"
                    className="poly-shelf-inline-btn"
                    data-testid="shelf-add-prompt-btn"
                    onClick={() => setAddingPrompt((v) => !v)}
                  >
                    {addingPrompt ? (
                      <>
                        <X size={11.5} strokeWidth={1.8} aria-hidden="true" />
                        <span>Cancel</span>
                      </>
                    ) : (
                      <>
                        <Plus size={11.5} strokeWidth={1.8} aria-hidden="true" />
                        <span>New</span>
                      </>
                    )}
                  </button>
                </div>

                {addingPrompt ? (
                  <form className="poly-shelf-prompt-form" onSubmit={handleAddPromptSubmit}>
                    <input
                      type="text"
                      className="poly-shelf-input"
                      placeholder="Short name (optional)"
                      value={draftPromptTitle}
                      onChange={(e) => setDraftPromptTitle(e.target.value)}
                    />
                    <textarea
                      className="poly-shelf-textarea"
                      rows={3}
                      placeholder="Prompt text to drop into the composer…"
                      value={draftPromptBody}
                      onChange={(e) => setDraftPromptBody(e.target.value)}
                      required
                    />
                    <div className="poly-shelf-form-actions">
                      <button type="submit" className="poly-shelf-save-btn">
                        Save prompt
                      </button>
                    </div>
                  </form>
                ) : null}

                {savedPrompts.length > 0 ? (
                  <div className="poly-shelf-rows">
                    {savedPrompts.map((p) => {
                      const justInserted = insertedPromptId === p.id;
                      return (
                        <div key={p.id} className="poly-shelf-saved-row">
                          <button
                            type="button"
                            className="poly-shelf-saved-main"
                            title="Drop into composer"
                            onClick={() => handleUsePrompt(p.id, p.body)}
                          >
                            <span className="poly-shelf-saved-title">{p.title}</span>
                            {p.body !== p.title ? (
                              <span className="poly-shelf-saved-sub">{p.body}</span>
                            ) : null}
                          </button>
                          {justInserted ? (
                            <span className="poly-shelf-inserted" aria-label="Inserted">
                              <Check size={12} strokeWidth={2} />
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="poly-shelf-remove-btn"
                              aria-label={`Remove ${p.title}`}
                              onClick={() => removeSavedPrompt(p.id)}
                            >
                              <X size={12} strokeWidth={1.7} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : !addingPrompt ? (
                  <p className="poly-shelf-quiet-sm">
                    Save your favorite starters or instructions for one-click reuse.
                  </p>
                ) : null}
              </section>

              <section className="poly-shelf-group" aria-label="Saved messages">
                <div className="poly-shelf-head-row">
                  <span className="poly-shelf-label">Saved moments</span>
                  {threadId && latestAssistantMsg ? (
                    <button
                      type="button"
                      className="poly-shelf-inline-btn"
                      data-testid="shelf-save-latest-btn"
                      onClick={() =>
                        toggleSaveMessage(threadId, {
                          id: latestAssistantMsg.id,
                          role: 'assistant',
                          excerpt: drawingFirstLine(latestAssistantMsg.content || ''),
                        })
                      }
                    >
                      <Bookmark size={11} strokeWidth={1.8} aria-hidden="true" />
                      <span>{latestSaved ? 'Saved' : 'Save latest'}</span>
                    </button>
                  ) : null}
                </div>

                {savedMessages.length > 0 ? (
                  <div className="poly-shelf-rows">
                    {savedMessages.map((m) => (
                      <div key={m.id} className="poly-shelf-saved-row">
                        <button
                          type="button"
                          className="poly-shelf-saved-main"
                          onClick={() => dispatchJumpToMessage(m.id)}
                        >
                          <span className="poly-shelf-saved-sub poly-shelf-saved-sub--bright">
                            {m.excerpt}
                          </span>
                        </button>
                        {threadId ? (
                          <button
                            type="button"
                            className="poly-shelf-remove-btn"
                            aria-label="Remove saved message"
                            onClick={() => removeSavedMessage(threadId, m.id)}
                          >
                            <X size={12} strokeWidth={1.7} />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="poly-shelf-quiet-sm">
                    Bookmark standout replies to jump straight back to them anytime.
                  </p>
                )}
              </section>

              {threadId ? (
                <section className="poly-shelf-group" aria-label="Thread margin note">
                  <div className="poly-shelf-label">Margin note</div>
                  <textarea
                    className="poly-shelf-margin"
                    data-testid="shelf-margin-note"
                    rows={3}
                    placeholder="Jot an open question, decision, or next step for this thread…"
                    value={marginNote}
                    onChange={(e) => setMarginNote(threadId, e.target.value)}
                  />
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
