import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  ExternalLink,
  FileCode2,
  Maximize2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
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
  type RawContinuityTraceRow,
} from '@/stores/liveMindStore';
import { useMemoryCandidatesStore } from '@/stores/memoryCandidatesStore';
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

  const threadId =
    typeof drawerPayload?.threadId === 'string' && drawerPayload.threadId
      ? drawerPayload.threadId
      : activeThreadId;
  const replayMessageId =
    typeof drawerPayload?.messageId === 'string' && drawerPayload.messageId
      ? drawerPayload.messageId
      : null;

  const activeThread = useMemo(
    () => threads.find((t) => t.id === threadId) ?? null,
    [threads, threadId],
  );
  const agentId =
    (typeof drawerPayload?.agentId === 'string' && drawerPayload.agentId) ||
    activeThread?.primary_agent_id ||
    activeThread?.agent_id ||
    'luca';
  const resolvedAgentName = useAgentScopeStore(
    (s) =>
      s.availableAgents.find((a) => a.id === agentId)?.name ??
      (agentId === 'luca' ? 'Luca' : agentId),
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

  const { bundle, loading } = useNotebookData({
    agentId,
    agentName: resolvedAgentName,
  });
  const displayName =
    bundle.life.identity.agentName ||
    bundle.life.identity.name ||
    resolvedAgentName;

  // Live recall, subagents, companion consultations, pending memory keeps
  const latestBurst = useLiveMindStore((s) => s.latestBurst);
  const waveSeq = useLiveMindStore((s) => s.waveSeq);
  const pushBurst = useLiveMindStore((s) => s.pushBurst);
  const replayCurrent = useLiveMindStore((s) => s.replayCurrent);
  const companionMarkMode = useLiveMindStore((s) => s.companionMarkMode);
  const toggleCompanionMarkMode = useLiveMindStore((s) => s.toggleCompanionMarkMode);

  const subAgentsRecord = useSubAgentStore((s) => s.agents);
  const consults = useAgentConsultStore(selectByThread(threadId));
  const pendingCandidates = useMemoryCandidatesStore((s) => s.items);
  const loadCandidates = useMemoryCandidatesStore((s) => s.load);
  const commitCandidate = useMemoryCandidatesStore((s) => s.commit);
  const rejectCandidate = useMemoryCandidatesStore((s) => s.reject);

  // Inner weather / state store
  const emotionalWeather = useCognitiveStore((s) => s.emotionalWeather);
  const beliefs = useCognitiveStore((s) => s.beliefs);
  const thoughts = useCognitiveStore((s) => s.thoughts);
  const cognitiveScope = useCognitiveStore((s) => s.scope);
  const loadCognitive = useCognitiveStore((s) => s.load);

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
    const list = Object.values(subAgentsRecord);
    return list
      .filter((sa) => !threadId || !sa.threadId || sa.threadId === threadId)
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

  const creations = useMemo(
    () => extractThreadCreations(messages, threadArtifacts ?? []),
    [messages, threadArtifacts],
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
    const id = window.setInterval(() => setNowMs(Date.now()), 4000);
    return () => window.clearInterval(id);
  }, []);

  // Load latest real trace for the requested message or active thread.
  const fetchLatestTrace = useCallback(
    async (opts: { animate?: boolean; kind?: 'recall' | 'replay' } = {}) => {
      if (!user?.id) return;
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
          query = query.eq('thread_id', threadId);
        } else {
          query = query.eq('agent_id', agentId);
        }

        const { data, error } = await query
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (error || !data) return;
        const burst = burstFromTraceRow(data as RawContinuityTraceRow, {
          kind: opts.kind ?? (replayMessageId ? 'replay' : 'recall'),
          animate: opts.animate ?? Boolean(replayMessageId),
        });
        if (burst) {
          pushBurst(burst);
        }
      } catch {
        // Silent read path — keep monitor calm.
      }
    },
    [user?.id, replayMessageId, threadId, agentId, pushBurst],
  );

  useEffect(() => {
    void fetchLatestTrace({ animate: true, kind: replayMessageId ? 'replay' : 'recall' });
  }, [fetchLatestTrace, replayMessageId]);

  useEffect(() => {
    if (!user?.id || replayMessageId) return;
    if (isStreaming) {
      const interval = window.setInterval(() => {
        void fetchLatestTrace({ animate: true, kind: 'recall' });
      }, 1400);
      return () => window.clearInterval(interval);
    }
    const afterDone = window.setTimeout(() => {
      void fetchLatestTrace({ animate: true, kind: 'recall' });
    }, 600);
    const afterWrites = window.setTimeout(() => {
      void fetchLatestTrace({ animate: false, kind: 'recall' });
    }, 3800);
    return () => {
      window.clearTimeout(afterDone);
      window.clearTimeout(afterWrites);
    };
  }, [user?.id, isStreaming, messagesCount, replayMessageId, fetchLatestTrace]);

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
          if (threadId && row.thread_id && row.thread_id !== threadId) return;
          const burst = burstFromTraceRow(row, { kind: 'recall', animate: true });
          if (burst) pushBurst(burst);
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
          const row = payload.new as {
            id?: string;
            agent_id?: string | null;
            content?: string | null;
            created_at?: string | null;
          };
          if (!row?.id) return;
          if ((row.agent_id || 'luca') !== agentId) return;
          frameRef.current?.fireBurst({
            key: `kept:${row.id}`,
            kind: 'kept',
            ids: [row.id],
            focus: true,
          });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, agentId, threadId, pushBurst]);

  // Mount the compact WebGL2 MindFrame ONLY when the upper Mind stage is open.
  const canMountMind = mindVisible && memories.length > 0 && !emptyReason;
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

  const burstForAgent =
    latestBurst && latestBurst.agentId === agentId ? latestBurst : null;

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

  // Choreographed Synapse -> Typography reveal (runs immediately when Mind is collapsed too!)
  const burstKey = burstForAgent?.key ?? '';
  const burstKind = burstForAgent?.kind ?? 'recall';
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

    if (reducedMotion || (mindVisible && mindState.kind === 'cannot')) {
      setRevealedCount(burstItemIds.length);
      setIgnitingIndex(-1);
      setWritesVisible(true);
      if (mindVisible && mindState.kind === 'drawn') {
        frameRef.current?.fireBurst({
          key: `${burstKey}:${waveSeq}`,
          kind: burstKind === 'kept' ? 'kept' : 'recall',
          ids: burstItemIds,
          focus: true,
        });
      }
      return;
    }

    if (mindVisible && mindState.kind !== 'drawn') {
      setRevealedCount(0);
      setIgnitingIndex(-1);
      setWritesVisible(false);
      return;
    }

    const timers: number[] = [];
    const total = burstItemIds.length;
    const stepMs = mindVisible
      ? total <= 5
        ? 340
        : Math.max(190, Math.round(1700 / total))
      : 110;

    setRevealedCount(0);
    setIgnitingIndex(-1);
    setWritesVisible(false);

    burstItemIds.forEach((id, idx) => {
      const fireAt = 70 + idx * stepMs;
      const revealAt = fireAt + (mindVisible ? 145 : 60);

      timers.push(
        window.setTimeout(() => {
          setIgnitingIndex(idx);
          if (mindVisible) {
            frameRef.current?.fireBurst({
              key: `${burstKey}:${waveSeq}:${idx}`,
              kind: burstKind === 'kept' ? 'kept' : 'recall',
              ids: [id],
              focus: idx === 0,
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

    const settleAt = 70 + total * stepMs + 380;
    timers.push(
      window.setTimeout(() => {
        setIgnitingIndex(-1);
        setWritesVisible(true);
      }, settleAt),
    );

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [burstKey, burstKind, burstItemIds, waveSeq, mindVisible, mindState.kind, reducedMotion]);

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
      await commitCandidate(id);
      // Fire warm golden memory-birth celebration in top watch-crystal lens + living Mind!
      pushBurst({
        key: `kept:${id}`,
        kind: 'kept',
        agentId,
        threadId: threadId ?? null,
        messageId: null,
        at: new Date().toISOString(),
        items: [
          {
            id,
            excerpt: content.slice(0, 160),
            activation: 1,
            score: 1,
            tags: [],
            timestamp: new Date().toISOString(),
          },
        ],
        writes: [{ name: 'mnemos_encode', status: 'written_after_turn' }],
        animate: true,
      });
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

  return (
    <div
      className="poly-live-mind-drawer"
      data-testid="live-mind-drawer"
      data-metrics={showMetrics ? 'true' : 'false'}
      data-mind-stage={topStage}
      data-active-tab={activeTab}
    >
      {mindVisible ? (
        <div className="poly-live-mind-viewport" data-testid="live-mind-viewport">
          <div className="poly-live-mind-floating-top">
            <span
              aria-hidden="true"
              className="poly-live-mind-dot"
              data-fresh={isFresh ? 'true' : undefined}
            />
            <div className="poly-live-mind-head-actions">
              <button
                type="button"
                className="poly-live-mind-icon-btn"
                aria-label="Hide mind view"
                title="Hide mind view"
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
                  replayCurrent();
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
                data-active={labelsVisible ? 'true' : undefined}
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
                aria-label={
                  companionMarkMode === 'dust'
                    ? 'Switch top mark to fluid ink emblem'
                    : 'Switch top mark to synaptic lens'
                }
                title={
                  companionMarkMode === 'dust'
                    ? 'Top mark: synaptic lens (click for fluid emblem)'
                    : 'Top mark: fluid emblem (click for synaptic lens)'
                }
                data-active={companionMarkMode === 'dust' ? 'true' : undefined}
                data-testid="live-mind-mark-toggle"
                onClick={toggleCompanionMarkMode}
              >
                {companionMarkMode === 'dust' ? (
                  <Sparkles size={13.5} strokeWidth={1.65} />
                ) : (
                  <Circle size={13.5} strokeWidth={1.65} />
                )}
              </button>
              <button
                type="button"
                className="poly-live-mind-icon-btn"
                aria-label="Open full mind view"
                title="Open full mind view"
                data-testid="live-mind-expand"
                onClick={() => {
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
              <span className="poly-live-mind-picked-copy">
                {drawingFirstLine(pickedMemory.content)}
              </span>
              <button
                type="button"
                className="poly-live-mind-picked-btn"
                onClick={() => {
                  const targetId = pickedMemory.id;
                  closeDrawer();
                  navigate(`/memory?room=mind&id=${encodeURIComponent(targetId)}`);
                }}
              >
                Open
              </button>
              <button
                type="button"
                className="poly-live-mind-picked-btn"
                onClick={() => setPickedId(null)}
              >
                Reset
              </button>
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
            <span>Show mind</span>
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
                    const rawVal = item.activation ?? item.score;
                    const resonanceLabel = formatResonance(rawVal);
                    const ratio =
                      rawVal !== null ? Math.max(0.14, Math.min(1, rawVal / maxStrength)) : 0.45;
                    const revealDetail = showMetrics || hovered || active;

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
                            <button
                              type="button"
                              className="poly-live-mind-whisper-open"
                              onClick={() => {
                                closeDrawer();
                                navigate(`/memory?room=mind&id=${encodeURIComponent(item.id)}`);
                              }}
                            >
                              <span>Open</span>
                              <ArrowUpRight size={11} strokeWidth={1.8} aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : threadSubAgents.length === 0 && consults.length === 0 && agentCandidates.length === 0 ? (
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
