import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Circle, Maximize2, RotateCcw, Sparkles, Tag } from 'lucide-react';
import { DrawerCloseBtn, DrawerHeader, DrawerTitle } from '@/components/ui/luca';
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
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useAuthStore } from '@/stores/authStore';
import { useDrawerStore } from '@/stores/drawerStore';
import {
  burstFromTraceRow,
  useLiveMindStore,
  type RawContinuityTraceRow,
} from '@/stores/liveMindStore';
import { useThreadStore } from '@/stores/threadStore';
import './live-mind-drawer.css';

const FRESH_WINDOW_MS = 12_000;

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

function friendlyWriteLabel(name: string): string | null {
  const key = name.toLowerCase();
  if (key === 'mnemos_encode' || key === 'encode_memory') return 'Kept new memory';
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

export default function LiveMindDrawer() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const closeDrawer = useDrawerStore((s) => s.close);
  const drawerPayload = useDrawerStore((s) => s.payload);

  const activeThreadId = useThreadStore((s) => s.currentThreadId);
  const threads = useThreadStore((s) => s.threads);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const messagesCount = useThreadStore((s) => s.messages.length);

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

  const { bundle, loading } = useNotebookData({
    agentId,
    agentName: resolvedAgentName,
  });
  const displayName =
    bundle.life.identity.agentName ||
    bundle.life.identity.name ||
    resolvedAgentName;

  const latestBurst = useLiveMindStore((s) => s.latestBurst);
  const waveSeq = useLiveMindStore((s) => s.waveSeq);
  const pushBurst = useLiveMindStore((s) => s.pushBurst);
  const replayCurrent = useLiveMindStore((s) => s.replayCurrent);
  const companionMarkMode = useLiveMindStore((s) => s.companionMarkMode);
  const toggleCompanionMarkMode = useLiveMindStore((s) => s.toggleCompanionMarkMode);

  const hostRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<MindFrame | null>(null);
  const [mindState, setMindState] = useState<MindState>({ kind: 'drawing' });
  const [labelsVisible, setLabelsVisible] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [regionsVersion, setRegionsVersion] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lookKey = useThemeLookKey();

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

  // Keep relative timestamps & fresh pulse indicator current.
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

  // Hydrate initial trace on mount or thread/replay change.
  useEffect(() => {
    void fetchLatestTrace({ animate: true, kind: replayMessageId ? 'replay' : 'recall' });
  }, [fetchLatestTrace, replayMessageId]);

  // Live polling while a turn is actively streaming + right after completion so
  // recalls and post-turn memory writes fire immediately even without DB Realtime.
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

  // Real-time listener on newly written memories + live trace rows.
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

  // Mount the real compact WebGL2 MindFrame once data is available.
  const canMountMind = memories.length > 0 && !emptyReason;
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
      onHover: setHoveredId,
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

  // Keep lighting synced seamlessly across dark/light toggles.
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

  // Ignite real GPU phosphor wave whenever a new live burst or replay arrives.
  const burstForAgent =
    latestBurst && latestBurst.agentId === agentId ? latestBurst : null;

  useEffect(() => {
    if (!burstForAgent || !burstForAgent.animate || burstForAgent.items.length === 0) return;
    frameRef.current?.fireBurst({
      key: `${burstForAgent.key}:${waveSeq}`,
      kind: burstForAgent.kind === 'kept' ? 'kept' : 'recall',
      ids: burstForAgent.items.map((it) => it.id),
      focus: true,
    });
  }, [burstForAgent, waveSeq]);

  // Map every recalled memory to its real named region inside the Mind engine.
  const enrichedItems = useMemo(() => {
    if (!burstForAgent) return [];
    return burstForAgent.items.map((item) => {
      const reg =
        mindState.kind === 'drawn'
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
  }, [burstForAgent, mindState.kind, regionsVersion, byId]);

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

  const burstAgeMs = burstForAgent ? Math.max(0, nowMs - Date.parse(burstForAgent.at)) : Infinity;
  const isFresh = isStreaming || burstAgeMs < FRESH_WINDOW_MS;

  const hoveredMemory = hoveredId ? byId.get(hoveredId) : undefined;
  const pickedMemory = pickedId ? byId.get(pickedId) : undefined;

  const summaryText = isStreaming
    ? `Listening as ${displayName} thinks…`
    : burstForAgent && enrichedItems.length > 0
      ? `${burstForAgent.kind === 'replay' ? 'Replayed' : 'Recalled'} ${plural(enrichedItems.length, 'memory', 'memories')}`
      : `Resting · waiting for next turn`;

  return (
    <div className="poly-live-mind-drawer" data-testid="live-mind-drawer">
      <DrawerHeader>
        <div className="poly-live-mind-head-left">
          <span
            aria-hidden="true"
            className="poly-live-mind-dot"
            data-fresh={isFresh ? 'true' : undefined}
          />
          <DrawerTitle>{displayName}’s mind</DrawerTitle>
        </div>
        <div className="poly-live-mind-head-actions">
          <button
            type="button"
            className="poly-live-mind-icon-btn"
            aria-label="Replay firing wave"
            title="Replay firing wave"
            disabled={!burstForAgent || enrichedItems.length === 0}
            data-testid="live-mind-replay"
            onClick={() => {
              setPickedId(null);
              replayCurrent();
            }}
          >
            <RotateCcw size={14} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            className="poly-live-mind-icon-btn"
            aria-label={labelsVisible ? 'Hide region names' : 'Show region names'}
            title={labelsVisible ? 'Hide region names' : 'Show region names'}
            aria-pressed={labelsVisible}
            data-active={labelsVisible ? 'true' : undefined}
            data-testid="live-mind-labels-toggle"
            onClick={() => setLabelsVisible((v) => !v)}
          >
            <Tag size={14} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            className="poly-live-mind-icon-btn"
            aria-label={
              companionMarkMode === 'dust'
                ? 'Switch top mark to fluid ink emblem'
                : 'Switch top mark to live mind field'
            }
            title={
              companionMarkMode === 'dust'
                ? 'Top mark: live mind field (click for fluid emblem)'
                : 'Top mark: fluid emblem (click for live mind field)'
            }
            data-active={companionMarkMode === 'dust' ? 'true' : undefined}
            data-testid="live-mind-mark-toggle"
            onClick={toggleCompanionMarkMode}
          >
            {companionMarkMode === 'dust' ? (
              <Sparkles size={14} strokeWidth={1.7} />
            ) : (
              <Circle size={14} strokeWidth={1.7} />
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
            <Maximize2 size={14} strokeWidth={1.7} />
          </button>
          <DrawerCloseBtn onClick={closeDrawer} />
        </div>
      </DrawerHeader>

      <div className="poly-live-mind-viewport" data-testid="live-mind-viewport">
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

        {hoveredMemory && !pickedMemory ? (
          <div className="poly-live-mind-hover-pill" aria-live="polite">
            {drawingFirstLine(hoveredMemory.content)}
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
              Whole mind
            </button>
          </div>
        ) : null}
      </div>

      <div className="poly-live-mind-readout" data-testid="live-mind-readout">
        <div className="poly-live-mind-summary-row">
          <p className="poly-live-mind-summary">{summaryText}</p>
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

        {enrichedItems.length > 0 ? (
          <div className="poly-live-mind-list" data-testid="live-mind-list">
            {enrichedItems.map((item) => {
              const rawVal = item.activation ?? item.score;
              const ratio =
                rawVal !== null ? Math.max(0.14, Math.min(1, rawVal / maxStrength)) : 0.45;
              const active = pickedId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="poly-live-mind-item"
                  data-active={active ? 'true' : undefined}
                  onMouseEnter={() => {
                    setHoveredId(item.id);
                    frameRef.current?.hoverMemory(item.id);
                  }}
                  onMouseLeave={() => {
                    setHoveredId(null);
                    frameRef.current?.hoverMemory(null);
                  }}
                  onClick={() => setPickedId(active ? null : item.id)}
                >
                  <span className="poly-live-mind-item-excerpt">
                    {item.excerpt || 'Memory recalled during this turn'}
                  </span>
                  <span className="poly-live-mind-item-meta">
                    {item.region?.name ? (
                      <span className="poly-live-mind-item-region">{item.region.name}</span>
                    ) : null}
                    <span className="poly-live-mind-bar-track" aria-hidden="true">
                      <span
                        className="poly-live-mind-bar-fill"
                        style={{ width: `${Math.round(ratio * 100)}%` }}
                      />
                    </span>
                    {rawVal !== null ? (
                      <span className="poly-live-mind-item-score">
                        {rawVal >= 10 ? rawVal.toFixed(0) : rawVal.toFixed(2)}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="poly-live-mind-empty">
            Send a message in this thread to watch {displayName}’s recalled memories and linked
            clusters light up in real time, or open Trace on any earlier reply to replay its
            firing pattern.
          </p>
        )}

        {friendlyWrites.length > 0 ? (
          <div className="poly-live-mind-writes" data-testid="live-mind-writes">
            {friendlyWrites.map((label, idx) => (
              <span key={label}>
                {label}
                {idx < friendlyWrites.length - 1 ? ' ·' : ''}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
