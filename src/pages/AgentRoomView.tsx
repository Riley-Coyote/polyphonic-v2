import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Columns2,
  CreditCard,
  FileText,
  Globe,
  MessageCircle,
  MessageSquare,
  NotebookPen,
  Plus,
  Settings,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { AgentDendrite } from '@/components/shell/AgentDendrite';
import { AgentIdentityCard } from '@/components/agents/AgentIdentityCard';
import {
  SketchbookLightbox,
  type SketchbookBookNavItem,
  type SketchbookLightboxItem,
} from '@/components/agents/SketchbookLightbox';
import { sanitizeSvg } from '@/lib/sanitizeSvg';
import {
  formatClockTime,
  formatCompactAgo,
  formatRelativeDay,
  loadAgentRoomData,
  type AgentBeliefItem,
  type AgentDayEvent,
  type AgentNotebookEntry,
  type AgentRoomData,
  type AgentWorkItem,
} from '@/lib/agentRoomData';
import { useAuthStore } from '@/stores/authStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useThreadStore } from '@/stores/threadStore';
import { useShellStore } from '@/stores/shellStore';
import '@/styles/agent-room.css';

const AgentDetail = lazy(() => import('@/pages/settings/AgentDetail'));

export type AgentRoomTab =
  | 'room'
  | 'sketchbook'
  | 'builds'
  | 'writing'
  | 'memory'
  | 'configure';

const VALID_TABS: readonly AgentRoomTab[] = [
  'room',
  'sketchbook',
  'builds',
  'writing',
  'memory',
  'configure',
];

type NotebookSection = 'journal' | 'pages' | 'notes';
type OriginFilter = 'all' | 'own' | 'with_you';

export interface AgentRoomViewProps {
  /** Optional explicit agent ID (defaults to route `:id` param). */
  agentId?: string;
  /** Optional offline room payload for DEV preview harnesses & tests. */
  previewData?: AgentRoomData;
  /** Initial active tab when rendering with `previewData`. */
  initialTab?: AgentRoomTab;
  /** Optional callback for returning to the minds roster in preview mode. */
  onNavigateBack?: () => void;
  /** Optional callback for Talk / prompt actions in preview mode. */
  onTalk?: (agentId: string, promptSeed?: string) => void;
}

function isArtWork(w: AgentWorkItem): boolean {
  return w.kind === 'sketchbook' || w.kind === 'image';
}

function isLightboxWork(w: AgentWorkItem): boolean {
  return w.kind === 'sketchbook' || w.kind === 'image' || w.kind === 'svg';
}

function isBuildWork(w: AgentWorkItem): boolean {
  return !isArtWork(w);
}

function formatWorkKindLabel(kind: AgentWorkItem['kind']): string {
  switch (kind) {
    case 'sketchbook':
      return 'sketch';
    case 'image':
      return 'image';
    case 'svg':
      return 'svg';
    case 'react':
      return 'react';
    case 'html':
      return 'html';
    case 'mermaid':
      return 'diagram';
    case 'markdown':
      return 'doc';
    case 'simulation':
      return 'sim';
    case 'code':
      return 'code';
    default:
      return 'note';
  }
}

function useNarrowRoomViewport(): boolean {
  const [narrow, setNarrow] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 960px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 960px)');
    const onChange = () => setNarrow(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return narrow;
}

function dispatchComposerPrefill(text: string): void {
  const send = () => {
    try {
      window.dispatchEvent(
        new CustomEvent('luca:prefill-composer', { detail: { text, autoSend: false } }),
      );
    } catch {
      // Quiet fallback
    }
  };
  window.setTimeout(send, 180);
}

/* ── Quiet 10-Cell Horizontal Strength Meter (R16) ───────────────────────── */
function TenCellMeter({
  strength,
  label,
}: {
  strength: number;
  label: string;
}) {
  const lit = Math.max(1, Math.min(10, Math.round(strength * 10)));
  return (
    <span
      className="poly-agent-room__meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={10}
      aria-valuenow={lit}
      title={`${lit} / 10`}
    >
      {Array.from({ length: 10 }, (_, idx) => (
        <span
          key={idx}
          className="poly-agent-room__meter-cell"
          data-lit={idx < lit ? 'true' : undefined}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

/* ── Work Gallery Tile ───────────────────────────────────────────────────── */
function WorkTile({
  work,
  onOpen,
  variant = 'compact',
}: {
  work: AgentWorkItem;
  onOpen: (work: AgentWorkItem) => void;
  variant?: 'compact' | 'sketchbook' | 'build';
}) {
  const sanitizedSvg = useMemo(
    () => (work.svgSource ? sanitizeSvg(work.svgSource) : ''),
    [work.svgSource],
  );
  const isDarkPlate = Boolean(
    work.kind === 'sketchbook'
    || (work.kind === 'svg' && sanitizedSvg)
    || work.imageUrl,
  );
  const metaText = `${work.origin} · ${formatRelativeDay(work.createdAt)}`;

  return (
    <button
      type="button"
      className="poly-agent-room__work"
      data-testid={`work-tile-${work.id}`}
      onClick={() => onOpen(work)}
    >
      <div
        className={[
          'poly-agent-room__work-frame',
          isDarkPlate ? 'poly-agent-room__work-frame--dark' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {work.imageUrl ? (
          <img
            src={work.imageUrl}
            alt={work.title}
            className="poly-agent-room__work-img"
            loading="lazy"
          />
        ) : sanitizedSvg ? (
          <span
            className="poly-agent-room__work-svg"
            dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
            aria-hidden="true"
          />
        ) : (
          <span className="poly-agent-room__work-doc" aria-hidden="true">
            {work.kind === 'react' || work.kind === 'html' || work.kind === 'code' ? (
              <Code2 size={20} strokeWidth={1.5} />
            ) : work.kind === 'simulation' || work.kind === 'sketchbook' ? (
              <Sparkles size={20} strokeWidth={1.5} />
            ) : (
              <FileText size={20} strokeWidth={1.5} />
            )}
          </span>
        )}
        {variant === 'build' || (variant === 'sketchbook' && work.kind === 'sketchbook') ? (
          <span className="poly-agent-room__work-kind-tag">
            {work.kind === 'sketchbook' ? 'replay' : formatWorkKindLabel(work.kind)}
          </span>
        ) : null}
      </div>

      <div className="poly-agent-room__work-caption">
        <span
          className={
            variant === 'sketchbook'
              ? 'poly-agent-room__plate-title'
              : 'poly-agent-room__work-title'
          }
          title={work.title}
        >
          {work.title}
        </span>
        <span className="poly-agent-room__work-meta">{metaText}</span>
        {variant === 'sketchbook' && work.note ? (
          <p className="poly-agent-room__plate-note">{work.note}</p>
        ) : null}
      </div>
    </button>
  );
}

/* ── Studio Chat Slot inside SketchbookLightbox ──────────────────────────── */
function StudioChatPanel({
  agentName,
  workTitle,
  workNote,
  onSendToChat,
}: {
  agentName: string;
  workTitle: string;
  workNote?: string;
  onSendToChat: (prompt: string) => void;
}) {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onSendToChat(`About “${workTitle}”: ${cleaned}`);
    setDraft('');
  };

  return (
    <div className="poly-agent-room__studio-chat">
      <p className="poly-agent-room__studio-note">
        {workNote || `Talk with ${agentName} directly about “${workTitle}”.`}
      </p>
      <form className="poly-agent-room__studio-form" onSubmit={handleSubmit}>
        <textarea
          className="poly-agent-room__studio-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Ask ${agentName} about this piece…`}
          aria-label={`Ask ${agentName} about ${workTitle}`}
        />
        <button
          type="submit"
          className="poly-agent-room__btn poly-agent-room__btn--primary poly-agent-room__btn--sm"
          disabled={!draft.trim()}
        >
          Continue in chat
        </button>
      </form>
    </div>
  );
}

/* ── Grouped `Days` Timeline Rows ────────────────────────────────────────── */
function groupEventsByDay(
  events: AgentDayEvent[],
): Array<{ heading: string; items: AgentDayEvent[] }> {
  const groups = new Map<string, AgentDayEvent[]>();
  for (const ev of events) {
    const label = formatRelativeDay(ev.createdAt) || 'Earlier';
    const existing = groups.get(label);
    if (existing) existing.push(ev);
    else groups.set(label, [ev]);
  }
  return Array.from(groups.entries()).map(([heading, items]) => ({ heading, items }));
}

function DayEventIcon({ kind }: { kind: AgentDayEvent['kind'] }) {
  if (kind === 'journal') return <NotebookPen size={14} strokeWidth={1.6} />;
  if (kind === 'made') return <Sparkles size={14} strokeWidth={1.6} />;
  if (kind === 'post') return <Globe size={14} strokeWidth={1.6} />;
  return <User size={14} strokeWidth={1.6} />;
}

/* ── Main Agent Personal Room View ───────────────────────────────────────── */
export const AgentRoomView: React.FC<AgentRoomViewProps> = ({
  agentId: propAgentId,
  previewData,
  initialTab = 'room',
  onNavigateBack,
  onTalk,
}) => {
  const isPreview = Boolean(previewData);
  const { id: routeId = '' } = useParams<{ id: string }>();
  const resolvedId = propAgentId || previewData?.id || routeId || 'luca';

  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isNarrow = useNarrowRoomViewport();

  const user = useAuthStore((s) => s.user);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const activeScopeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const setActiveAgent = useAgentScopeStore((s) => s.setActiveAgent);

  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);
  const split = useShellStore((s) => s.split);
  const openInSecondaryPane = useShellStore((s) => s.openInSecondaryPane);
  const closeSplit = useShellStore((s) => s.closeSplit);

  const [liveData, setLiveData] = useState<AgentRoomData | null>(null);
  const [loading, setLoading] = useState(!isPreview);
  const [localTab, setLocalTab] = useState<AgentRoomTab>(initialTab);
  const [notebookTab, setNotebookTab] = useState<NotebookSection>('journal');
  const [daysFilter, setDaysFilter] = useState<OriginFilter>('all');
  const [wallFilter, setWallFilter] = useState<OriginFilter>('all');
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [expandedEntryIds, setExpandedEntryIds] = useState<Record<string, boolean>>({});
  const [dismissedAskIds, setDismissedAskIds] = useState<Record<string, boolean>>({});
  const [idCardModalOpen, setIdCardModalOpen] = useState(false);
  const [previewBuildWork, setPreviewBuildWork] = useState<AgentWorkItem | null>(null);

  // Lightbox state (handles sketchbook pages, raster images, SVGs, and expanded 1-bit ID card)
  const [lightboxWork, setLightboxWork] = useState<AgentWorkItem | null>(null);
  const [lightboxCardItem, setLightboxCardItem] = useState<SketchbookLightboxItem | null>(null);
  const expandedCardUrlRef = useRef<string | null>(null);

  const revokeExpandedCardUrl = useCallback(() => {
    if (expandedCardUrlRef.current) {
      URL.revokeObjectURL(expandedCardUrlRef.current);
      expandedCardUrlRef.current = null;
    }
  }, []);

  useEffect(() => () => revokeExpandedCardUrl(), [revokeExpandedCardUrl]);

  // Reset transient per-agent UI state on agent switch
  useEffect(() => {
    setHandoffOpen(false);
    setExpandedEntryIds({});
    setDismissedAskIds({});
    setWallFilter('all');
    setDaysFilter('all');
    setLightboxWork(null);
    setLightboxCardItem(null);
    setPreviewBuildWork(null);
    setIdCardModalOpen(false);
    revokeExpandedCardUrl();
  }, [resolvedId, revokeExpandedCardUrl]);

  // Load live room data from Supabase when not using previewData
  useEffect(() => {
    if (isPreview) {
      setLoading(false);
      return;
    }
    if (!user?.id) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void loadAgentRoomData(user.id, resolvedId)
      .then((result) => {
        if (cancelled) return;
        setLiveData(result);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLiveData(null);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isPreview, user?.id, resolvedId]);

  const data = previewData ?? liveData;

  const activeTab = useMemo<AgentRoomTab>(() => {
    if (isPreview) return localTab;
    const raw = (searchParams.get('tab') || 'room').toLowerCase() as AgentRoomTab;
    return VALID_TABS.includes(raw) ? raw : 'room';
  }, [isPreview, localTab, searchParams]);

  const setActiveTab = useCallback(
    (next: AgentRoomTab) => {
      setWallFilter('all');
      if (isPreview) {
        setLocalTab(next);
        return;
      }
      const params = new URLSearchParams(searchParams);
      if (next === 'room') params.delete('tab');
      else params.set('tab', next);
      setSearchParams(params, { replace: false });
    },
    [isPreview, searchParams, setSearchParams],
  );

  const isWorking = Boolean(
    data && (data.status === 'working' || (!isPreview && isStreaming && activeScopeAgentId === data.id)),
  );

  const handleTalk = useCallback(
    (promptSeed?: string) => {
      if (!data) return;
      if (onTalk) {
        onTalk(data.id, promptSeed);
        return;
      }
      if (isPreview) return;
      setActiveAgent(data.id);
      navigate('/chat');
      if (promptSeed) {
        dispatchComposerPrefill(promptSeed);
      }
    },
    [data, onTalk, isPreview, setActiveAgent, navigate],
  );

  const handleOpenSplit = useCallback(() => {
    if (!data || isPreview) return;
    if (split.enabled) {
      closeSplit();
      return;
    }
    setActiveAgent(data.id);
    if (data.latestThreadId) {
      openInSecondaryPane('thread', data.latestThreadId, data.name);
    } else {
      openInSecondaryPane('picker', null, `Talk with ${data.name}`);
    }
  }, [data, isPreview, split.enabled, closeSplit, setActiveAgent, openInSecondaryPane]);

  const handleOpenMemory = useCallback(() => {
    if (!data || isPreview) return;
    setActiveAgent(data.id);
    navigate('/memory');
  }, [data, isPreview, setActiveAgent, navigate]);

  const handleBackToRoster = useCallback(() => {
    if (onNavigateBack) {
      onNavigateBack();
      return;
    }
    navigate('/agents');
  }, [onNavigateBack, navigate]);

  // Configure top ShellLip in live mode (re-asserts cleanly after leaving Configure tab)
  useEffect(() => {
    if (isPreview || !data) return;
    const ownerPath = location.pathname;
    setLip({
      parent: 'Agents',
      title: data.name,
      ownerPath,
      actionsNode: (
        <>
          {isNarrow ? (
            <button
              type="button"
              className="luca-lip-pill"
              onClick={() => setIdCardModalOpen(true)}
            >
              <CreditCard size={12.5} strokeWidth={1.7} aria-hidden="true" />
              <span>ID card</span>
            </button>
          ) : null}
          <button
            type="button"
            className="luca-lip-pill"
            data-active={split.enabled ? 'true' : undefined}
            onClick={handleOpenSplit}
            title={split.enabled ? 'Close split chat' : 'Open chat in split pane'}
          >
            <Columns2 size={12.5} strokeWidth={1.7} aria-hidden="true" />
            <span>Split</span>
          </button>
          <button
            type="button"
            className="luca-lip-pill"
            onClick={() => handleTalk()}
            style={{
              background: 'hsl(var(--mn-ink))',
              color: 'hsl(var(--mn-surface))',
              borderRadius: '999px',
              padding: '0 11px',
              fontWeight: 500,
            }}
          >
            Talk
          </button>
        </>
      ),
    });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [
    isPreview,
    data,
    activeTab,
    isNarrow,
    split.enabled,
    location.pathname,
    setLip,
    clearLip,
    handleOpenSplit,
    handleTalk,
  ]);

  // Escape dismisses narrow-screen ID card modal / offline build preview modal
  useEffect(() => {
    if (!idCardModalOpen && !previewBuildWork) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIdCardModalOpen(false);
        setPreviewBuildWork(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [idCardModalOpen, previewBuildWork]);

  // Derived work slices
  const artWorks = useMemo(
    () => (data ? data.works.filter((w) => isArtWork(w) || w.kind === 'svg') : []),
    [data],
  );
  const buildWorks = useMemo(
    () => (data ? data.works.filter(isBuildWork) : []),
    [data],
  );
  const frontWallWorks = useMemo(
    () => (data ? data.works.slice(0, 4) : []),
    [data],
  );

  const visibleAsking = useMemo(
    () => (data ? data.asking.filter((q) => !dismissedAskIds[q.id]) : []),
    [data, dismissedAskIds],
  );
  const currentAsk = visibleAsking[0] ?? null;

  const activeNotebookEntries = useMemo<AgentNotebookEntry[]>(() => {
    if (!data) return [];
    if (notebookTab === 'journal') return data.journal;
    if (notebookTab === 'pages') return data.pages;
    return data.notes;
  }, [data, notebookTab]);

  const filteredDays = useMemo(() => {
    if (!data) return [];
    if (daysFilter === 'own') return data.days.filter((d) => d.origin === 'own');
    if (daysFilter === 'with_you') return data.days.filter((d) => d.origin === 'with_you');
    return data.days;
  }, [data, daysFilter]);

  const groupedDays = useMemo(() => groupEventsByDay(filteredDays), [filteredDays]);

  const turningOverItems = useMemo<AgentBeliefItem[]>(() => {
    if (!data) return [];
    if (data.beliefs.length > 0) return data.beliefs.slice(0, 5);
    return data.topEngrams.slice(0, 4);
  }, [data]);

  const handleOpenWork = useCallback(
    (work: AgentWorkItem) => {
      if (isLightboxWork(work)) {
        revokeExpandedCardUrl();
        setLightboxCardItem(null);
        setLightboxWork(work);
        return;
      }
      if (work.artifactId && !isPreview) {
        navigate(`/canvas/${encodeURIComponent(work.artifactId)}`);
        return;
      }
      setPreviewBuildWork(work);
    },
    [isPreview, navigate, revokeExpandedCardUrl],
  );

  const handleExpandIdentityCard = useCallback(
    (payload: {
      pngBytes: Uint8Array;
      fingerprint: string;
      title: string;
      filename: string;
    }) => {
      if (!data) return;
      revokeExpandedCardUrl();
      const copy = new Uint8Array(payload.pngBytes.byteLength);
      copy.set(payload.pngBytes);
      const url = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
      expandedCardUrlRef.current = url;
      setIdCardModalOpen(false);
      setLightboxWork(null);
      setLightboxCardItem({
        kind: 'image',
        id: `idcard-${data.id}`,
        src: url,
        alt: payload.title,
        title: payload.title,
        agentHandle: data.handle,
        agentName: data.name,
        date: data.hatchedDate.slice(0, 10),
        stage: `ID:${payload.fingerprint}`,
        filename: payload.filename,
        pixelated: true,
        deskTheme: 'dark',
        note: data.imessage
          ? 'Exact 600×750 1-bit Atkinson-dithered monochrome plate synchronized with your paired iMessage mind.'
          : 'Exact 600×750 1-bit Atkinson-dithered monochrome plate minted deterministically from this mind’s identity seed.',
      });
    },
    [data, revokeExpandedCardUrl],
  );

  const lightboxItem = useMemo<SketchbookLightboxItem | null>(() => {
    if (lightboxCardItem) return lightboxCardItem;
    if (!lightboxWork || !data) return null;
    if (lightboxWork.kind === 'sketchbook' && lightboxWork.sketchbook) {
      return {
        kind: 'sketchbook',
        id: lightboxWork.id,
        title: lightboxWork.title,
        note: lightboxWork.note,
        agentHandle: data.handle,
        agentName: data.name,
        date: lightboxWork.createdAt.slice(0, 10),
        volume: lightboxWork.sketchbook.volume,
        pageIndex: lightboxWork.sketchbook.pageIndex,
        stage: lightboxWork.sketchbook.stage,
        license: lightboxWork.sketchbook.license,
        refs: lightboxWork.sketchbook.refs,
        page: lightboxWork.sketchbook.page,
        surface: lightboxWork.sketchbook.surface,
        motion: lightboxWork.sketchbook.motion,
        ops: lightboxWork.sketchbook.ops,
      };
    }
    if (lightboxWork.kind === 'svg' && lightboxWork.svgSource) {
      return {
        kind: 'svg',
        id: lightboxWork.id,
        svgSource: lightboxWork.svgSource,
        title: lightboxWork.title,
        note: lightboxWork.note,
        agentHandle: data.handle,
        agentName: data.name,
        date: lightboxWork.createdAt.slice(0, 10),
        stage: lightboxWork.origin.toLowerCase(),
        deskTheme: 'auto',
      };
    }
    if (lightboxWork.imageUrl) {
      return {
        kind: 'image',
        id: lightboxWork.id,
        src: lightboxWork.imageUrl,
        alt: lightboxWork.title,
        title: lightboxWork.title,
        note: lightboxWork.note,
        agentHandle: data.handle,
        agentName: data.name,
        date: lightboxWork.createdAt.slice(0, 10),
        stage: lightboxWork.origin.toLowerCase(),
        deskTheme: 'auto',
      };
    }
    return null;
  }, [lightboxCardItem, lightboxWork, data]);

  const sketchbookSiblingPages = useMemo<SketchbookBookNavItem[] | undefined>(() => {
    if (!lightboxWork || !data) return undefined;
    const siblings = data.works.filter(isLightboxWork);
    if (siblings.length <= 1) return undefined;
    return siblings.map((w, idx) => ({
      id: w.id,
      title: w.title,
      volume: w.sketchbook?.volume ?? 1,
      pageIndex: w.sketchbook?.pageIndex ?? idx + 1,
    }));
  }, [lightboxWork, data]);

  const handleCloseLightbox = useCallback(() => {
    setLightboxWork(null);
    setLightboxCardItem(null);
    revokeExpandedCardUrl();
  }, [revokeExpandedCardUrl]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = VALID_TABS.indexOf(activeTab);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(VALID_TABS[(idx + 1) % VALID_TABS.length]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(VALID_TABS[(idx - 1 + VALID_TABS.length) % VALID_TABS.length]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveTab(VALID_TABS[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveTab(VALID_TABS[VALID_TABS.length - 1]);
    }
  };

  const toggleEntry = (id: string) => {
    setExpandedEntryIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (loading && !data) {
    return (
      <div className="poly-agent-room" data-testid="agent-room-loading">
        <div className="poly-agent-room__inner">
          <div className="poly-agent-room__skeleton" role="status" aria-label="Loading agent room">
            <div className="poly-agent-room__skel-bar" style={{ width: 180, height: 22 }} />
            <div className="poly-agent-room__skel-bar" style={{ width: '62%' }} />
            <div className="poly-agent-room__skel-bar" style={{ width: '40%' }} />
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="poly-agent-room" data-testid="agent-room-missing">
        <div className="poly-agent-room__inner">
          <button
            type="button"
            className="poly-agent-room__see-all"
            onClick={handleBackToRoster}
          >
            <ChevronLeft size={14} strokeWidth={1.7} aria-hidden="true" />
            <span>All minds</span>
          </button>
          <div className="poly-agent-room__empty" style={{ marginTop: 20 }}>
            <p className="poly-agent-room__empty-text">
              We couldn’t find a room for “{resolvedId}”.
            </p>
            <button
              type="button"
              className="poly-agent-room__btn poly-agent-room__btn--sm"
              onClick={handleBackToRoster}
            >
              Back to minds
            </button>
          </div>
        </div>
      </div>
    );
  }

  const writingTotal = data.counts.journal + data.counts.pages + data.counts.notes;
  const filteredArtWorks =
    wallFilter === 'own'
      ? artWorks.filter((w) => w.origin === 'On their own')
      : wallFilter === 'with_you'
        ? artWorks.filter((w) => w.origin !== 'On their own')
        : artWorks;
  const filteredBuildWorks =
    wallFilter === 'own'
      ? buildWorks.filter((w) => w.origin === 'On their own')
      : wallFilter === 'with_you'
        ? buildWorks.filter((w) => w.origin !== 'On their own')
        : buildWorks;

  const statusLabel = isWorking
    ? 'Working'
    : data.status === 'errored'
      ? 'Issue'
      : data.status === 'off'
        ? 'Off'
        : 'Resting';

  const cardNode = (
    <AgentIdentityCard
      mode="companion"
      glyphSeed={data.glyphSeed}
      name={data.name}
      handle={data.handle}
      role={data.roleBadge}
      model={data.modelDisplay}
      hatchedDate={data.hatchedDate}
      memoryCount={data.counts.memories}
      imessageLinked={Boolean(data.imessage)}
      onExpand={handleExpandIdentityCard}
    />
  );

  return (
    <div className="poly-agent-room" data-testid="agent-room-view">
      <div className="poly-agent-room__inner">
        {/* ── Masthead ─────────────────────────────────────────────────── */}
        <header className="poly-agent-room__masthead">
          <div className="poly-agent-room__avatar">
            <AgentDendrite
              residentKey={data.id}
              size={72}
              working={isWorking}
            />
          </div>

          <div className="poly-agent-room__head-meta">
            <h1 className="poly-agent-room__name">{data.name}</h1>
            <p className="poly-agent-room__status">
              <span
                className="poly-agent-room__status-dot"
                data-state={isWorking ? 'working' : data.status}
                aria-hidden="true"
              />
              <span>{statusLabel}</span>
              {data.statusLine ? (
                <>
                  <span className="poly-agent-room__sep" aria-hidden="true">·</span>
                  <span>{data.statusLine}</span>
                </>
              ) : null}
            </p>
            <p className="poly-agent-room__submeta">
              <span>{data.modelDisplay}</span>
              <span className="poly-agent-room__sep" aria-hidden="true">·</span>
              <span>
                {data.livedDays} {data.livedDays === 1 ? 'day' : 'days'}
              </span>
              {data.imessage ? (
                <>
                  <span className="poly-agent-room__sep" aria-hidden="true">·</span>
                  <span>iMessage linked</span>
                </>
              ) : null}
            </p>
          </div>

          <div className="poly-agent-room__head-actions">
            <button
              type="button"
              className="poly-agent-room__btn poly-agent-room__mobile-card-bar"
              onClick={() => setIdCardModalOpen(true)}
            >
              <CreditCard size={14} strokeWidth={1.65} aria-hidden="true" />
              <span>ID card</span>
            </button>
            <button
              type="button"
              className="poly-agent-room__btn poly-agent-room__btn--split"
              data-active={split.enabled && !isPreview ? 'true' : undefined}
              onClick={handleOpenSplit}
            >
              <Columns2 size={14} strokeWidth={1.65} aria-hidden="true" />
              <span>{split.enabled && !isPreview ? 'Close split' : 'Open in split'}</span>
            </button>
            <button
              type="button"
              className="poly-agent-room__btn poly-agent-room__btn--primary"
              onClick={() => handleTalk()}
              data-testid="agent-room-talk-btn"
            >
              <span>Talk</span>
            </button>
            <button
              type="button"
              className="poly-agent-room__btn"
              data-active={activeTab === 'configure' ? 'true' : undefined}
              onClick={() => setActiveTab(activeTab === 'configure' ? 'room' : 'configure')}
            >
              <Settings size={14} strokeWidth={1.65} aria-hidden="true" />
              <span>Configure</span>
            </button>
          </div>
        </header>

        {/* ── Hairline Sub-Tabs ────────────────────────────────────────── */}
        <div
          className="poly-agent-room__tabs"
          role="tablist"
          aria-label={`${data.name} sections`}
          onKeyDown={handleTabKeyDown}
        >
          {(
            [
              { id: 'room', label: 'Room' },
              { id: 'sketchbook', label: 'Sketchbook', count: artWorks.length },
              { id: 'builds', label: 'Builds', count: buildWorks.length },
              { id: 'writing', label: 'Writing', count: writingTotal },
              { id: 'memory', label: 'Memory', count: data.counts.memories },
              { id: 'configure', label: 'Configure' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              className="poly-agent-room__tab"
              aria-selected={activeTab === t.id}
              tabIndex={activeTab === t.id ? 0 : -1}
              data-testid={`room-tab-${t.id}`}
              onClick={() => setActiveTab(t.id)}
            >
              <span>{t.label}</span>
              {'count' in t && t.count > 0 ? (
                <span className="poly-agent-room__tab-count">
                  {t.count.toLocaleString('en-US')}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {/* ── TAB: ROOM (Editorial Front-Page Spread) ──────────────────── */}
        {activeTab === 'room' ? (
          <div className="poly-agent-room__spread">
            {/* Left column: Asking, Bio, Made by, Notebook, Days */}
            <div className="poly-agent-room__main">
              {currentAsk ? (
                <section
                  className="poly-agent-room__asking"
                  aria-label={`${data.name} is asking`}
                  data-testid="agent-room-asking"
                >
                  <div className="poly-agent-room__asking-eyebrow">
                    <span>{data.name.toUpperCase()} IS ASKING</span>
                    {visibleAsking.length > 1 ? (
                      <span>1 of {visibleAsking.length}</span>
                    ) : null}
                  </div>
                  <div className="poly-agent-room__asking-row">
                    <span className="poly-agent-room__asking-icon" aria-hidden="true">
                      <MessageCircle size={15} strokeWidth={1.65} />
                    </span>
                    <div className="poly-agent-room__asking-body">
                      <p className="poly-agent-room__asking-q">{currentAsk.question}</p>
                      {currentAsk.context ? (
                        <p className="poly-agent-room__asking-ctx">{currentAsk.context}</p>
                      ) : null}
                    </div>
                    <span className="poly-agent-room__asking-time">
                      {formatCompactAgo(currentAsk.createdAt)}
                    </span>
                  </div>
                  <div className="poly-agent-room__asking-actions">
                    <button
                      type="button"
                      className="poly-agent-room__btn poly-agent-room__btn--sm"
                      onClick={() =>
                        handleTalk(`Re: "${currentAsk.question}" — `)
                      }
                    >
                      Reply in chat
                    </button>
                    <button
                      type="button"
                      className="poly-agent-room__btn poly-agent-room__btn--sm"
                      onClick={() =>
                        setDismissedAskIds((prev) => ({ ...prev, [currentAsk.id]: true }))
                      }
                    >
                      Hold for me
                    </button>
                    <button
                      type="button"
                      className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--ghost"
                      onClick={() =>
                        setDismissedAskIds((prev) => ({ ...prev, [currentAsk.id]: true }))
                      }
                    >
                      Skip
                    </button>
                  </div>
                </section>
              ) : null}

              {data.bio || data.exploring ? (
                <section className="poly-agent-room__intro" aria-label="About">
                  {data.bio ? (
                    <p className="poly-agent-room__bio">{data.bio}</p>
                  ) : null}
                  {data.exploring ? (
                    <p className="poly-agent-room__exploring">
                      <span className="poly-agent-room__exploring-label">Exploring</span>
                      <span>{data.exploring}</span>
                    </p>
                  ) : null}
                </section>
              ) : null}

              {/* Made by <Name> (4-up eye-level wall) */}
              <section className="poly-agent-room__section" aria-label={`Made by ${data.name}`}>
                <div className="poly-agent-room__section-head">
                  <h2 className="poly-agent-room__section-title">
                    Made by {data.name}
                  </h2>
                  {data.works.length > 0 ? (
                    <button
                      type="button"
                      className="poly-agent-room__see-all"
                      onClick={() =>
                        setActiveTab(artWorks.length > 0 ? 'sketchbook' : 'builds')
                      }
                    >
                      <span>See all {data.works.length}</span>
                      <ChevronRight size={14} strokeWidth={1.7} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {frontWallWorks.length === 0 ? (
                  <div className="poly-agent-room__empty">
                    <p className="poly-agent-room__empty-text">
                      {data.name} hasn&apos;t kept a sketchbook page yet.
                    </p>
                    <button
                      type="button"
                      className="poly-agent-room__btn poly-agent-room__btn--sm"
                      onClick={() =>
                        handleTalk(`Draw a quiet study or visual piece for your wall.`)
                      }
                    >
                      Ask to draw
                    </button>
                  </div>
                ) : (
                  <div className="poly-agent-room__wall">
                    {frontWallWorks.map((work) => (
                      <WorkTile
                        key={work.id}
                        work={work}
                        onOpen={handleOpenWork}
                        variant="compact"
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* Notebook inline switch (`Journal | Pages | Notes`) */}
              <section className="poly-agent-room__section" aria-label="Notebook">
                <div className="poly-agent-room__section-head">
                  <h2 className="poly-agent-room__section-title">Notebook</h2>
                  <div
                    className="poly-agent-room__switch"
                    role="group"
                    aria-label="Notebook view"
                  >
                    {(
                      [
                        { id: 'journal', label: 'Journal', count: data.counts.journal },
                        { id: 'pages', label: 'Pages', count: data.counts.pages },
                        { id: 'notes', label: 'Notes', count: data.counts.notes },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="poly-agent-room__switch-btn"
                        aria-pressed={notebookTab === opt.id}
                        onClick={() => setNotebookTab(opt.id)}
                      >
                        <span>{opt.label}</span>
                        <span className="poly-agent-room__switch-count">{opt.count}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {activeNotebookEntries.length === 0 ? (
                  <div className="poly-agent-room__empty">
                    <p className="poly-agent-room__empty-text">
                      {data.name}&apos;s notebook is quiet so far.
                    </p>
                  </div>
                ) : (
                  <div className="poly-agent-room__list">
                    {activeNotebookEntries.slice(0, 4).map((entry) => {
                      const isExpanded = Boolean(expandedEntryIds[entry.id]);
                      return (
                        <article key={entry.id} className="poly-agent-room__entry">
                          <button
                            type="button"
                            className="poly-agent-room__entry-btn"
                            aria-expanded={isExpanded}
                            onClick={() => toggleEntry(entry.id)}
                          >
                            <div className="poly-agent-room__entry-top">
                              <span className="poly-agent-room__entry-title">
                                {entry.title}
                                {entry.meta ? (
                                  <span className="poly-agent-room__entry-tag">
                                    {entry.meta}
                                  </span>
                                ) : null}
                              </span>
                              <span className="poly-agent-room__entry-date">
                                {formatRelativeDay(entry.createdAt)}
                              </span>
                            </div>
                            <p
                              className={[
                                'poly-agent-room__entry-body',
                                !isExpanded ? 'poly-agent-room__entry-body--clamped' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                            >
                              {isExpanded ? entry.content : entry.excerpt || entry.content}
                            </p>
                          </button>
                        </article>
                      );
                    })}
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <button
                    type="button"
                    className="poly-agent-room__inline-cta"
                    onClick={() =>
                      handleTalk(`Write a short, honest journal page about what's on your mind right now.`)
                    }
                  >
                    <Plus size={13} strokeWidth={1.7} aria-hidden="true" />
                    <span>Ask {data.name} for a journal page</span>
                  </button>
                  {activeNotebookEntries.length > 4 ? (
                    <button
                      type="button"
                      className="poly-agent-room__see-all"
                      onClick={() => setActiveTab('writing')}
                    >
                      <span>See all {activeNotebookEntries.length}</span>
                      <ChevronRight size={14} strokeWidth={1.7} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </section>

              {/* Days timeline (`Where <Name> left off` + `All | On their own | With you`) */}
              <section className="poly-agent-room__section" aria-label="Days">
                <div className="poly-agent-room__section-head">
                  <h2 className="poly-agent-room__section-title">Days</h2>
                  <div
                    className="poly-agent-room__switch"
                    role="group"
                    aria-label="Filter days"
                  >
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'own', label: 'On their own' },
                        { id: 'with_you', label: 'With you' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="poly-agent-room__switch-btn"
                        aria-pressed={daysFilter === opt.id}
                        onClick={() => setDaysFilter(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {data.handoff ? (
                  <div className="poly-agent-room__handoff">
                    <button
                      type="button"
                      className="poly-agent-room__handoff-trigger"
                      aria-expanded={handoffOpen}
                      onClick={() => setHandoffOpen((v) => !v)}
                    >
                      <div>
                        <p className="poly-agent-room__handoff-title">
                          Where {data.name} left off
                        </p>
                        <p className="poly-agent-room__handoff-sub">
                          Saved {formatRelativeDay(data.handoff.savedAt).toLowerCase()} at{' '}
                          {formatClockTime(data.handoff.savedAt)}
                          {data.handoff.revisionLabel ? ` · ${data.handoff.revisionLabel}` : ''}
                        </p>
                      </div>
                      <span className="poly-agent-room__handoff-toggle">
                        <span>{handoffOpen ? 'Hide' : 'Show'}</span>
                        {handoffOpen ? (
                          <ChevronDown size={13} strokeWidth={1.7} aria-hidden="true" />
                        ) : (
                          <ChevronRight size={13} strokeWidth={1.7} aria-hidden="true" />
                        )}
                      </span>
                    </button>
                    {handoffOpen ? (
                      <p className="poly-agent-room__handoff-body">{data.handoff.summary}</p>
                    ) : null}
                  </div>
                ) : null}

                {groupedDays.length === 0 ? (
                  <div className="poly-agent-room__empty">
                    <p className="poly-agent-room__empty-text">
                      {daysFilter === 'all'
                        ? 'No recorded days yet.'
                        : daysFilter === 'own'
                          ? `No solo moments logged for ${data.name} yet.`
                          : `No shared moments logged with ${data.name} yet.`}
                    </p>
                  </div>
                ) : (
                  groupedDays.map((group) => (
                    <div key={group.heading} className="poly-agent-room__day-group">
                      <h3 className="poly-agent-room__day-heading">{group.heading}</h3>
                      {group.items.map((ev) => {
                        const linkedWork = ev.targetWorkId
                          ? data.works.find((w) => w.id === ev.targetWorkId)
                          : undefined;
                        const isInteractive = Boolean(
                          linkedWork || ev.targetEntryId || (ev.targetThreadId && !isPreview),
                        );
                        const onClick = () => {
                          if (linkedWork) {
                            handleOpenWork(linkedWork);
                          } else if (ev.targetEntryId) {
                            setNotebookTab('journal');
                            setExpandedEntryIds((prev) => ({
                              ...prev,
                              [ev.targetEntryId!]: true,
                            }));
                            setActiveTab('writing');
                          } else if (ev.targetThreadId && !isPreview) {
                            navigate(`/chat/${encodeURIComponent(ev.targetThreadId)}`);
                          }
                        };

                        const inner = (
                          <>
                            <span className="poly-agent-room__day-icon" aria-hidden="true">
                              <DayEventIcon kind={ev.kind} />
                            </span>
                            <span className="poly-agent-room__day-text">
                              <span className="poly-agent-room__day-label">{ev.label}</span>
                              <span className="poly-agent-room__day-origin">
                                {ev.origin === 'own' ? 'On their own' : 'With you'}
                              </span>
                            </span>
                            <span className="poly-agent-room__day-time">
                              {formatClockTime(ev.createdAt)}
                            </span>
                          </>
                        );

                        return isInteractive ? (
                          <button
                            key={ev.id}
                            type="button"
                            className="poly-agent-room__day-row poly-agent-room__day-row--link"
                            onClick={onClick}
                          >
                            {inner}
                          </button>
                        ) : (
                          <div key={ev.id} className="poly-agent-room__day-row">
                            {inner}
                          </div>
                        );
                      })}
                    </div>
                  ))
                )}
              </section>
            </div>

            {/* Right sticky column: Interactive 1-bit ID Card, Turning Over, Presence */}
            <aside className="poly-agent-room__side" aria-label={`${data.name} identity and record`}>
              {cardNode}

              {/* What I'm turning over */}
              <section className="poly-agent-room__side-block" aria-label="What I'm turning over">
                <div className="poly-agent-room__side-head">
                  <h2 className="poly-agent-room__side-title">What I&apos;m turning over</h2>
                  <button
                    type="button"
                    className="poly-agent-room__side-link"
                    onClick={isPreview ? () => setActiveTab('memory') : handleOpenMemory}
                  >
                    <span>Open full memory</span>
                    <ArrowRight size={12} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                </div>

                {turningOverItems.length === 0 ? (
                  <p className="poly-agent-room__empty-text" style={{ fontSize: '0.8125rem', color: 'hsl(var(--mn-ink-faint))' }}>
                    Nothing pinned in active reflection yet.
                  </p>
                ) : (
                  <div className="poly-agent-room__belief-list">
                    {turningOverItems.map((item) => (
                      <div key={item.id} className="poly-agent-room__belief-row">
                        <p className="poly-agent-room__belief-text">{item.content}</p>
                        <div className="poly-agent-room__belief-foot">
                          <span className="poly-agent-room__belief-domain">
                            {item.domain || item.kind}
                          </span>
                          <TenCellMeter
                            strength={item.strength}
                            label={`Conviction strength for ${item.domain || item.kind}`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Presence & channels */}
              <section className="poly-agent-room__side-block" aria-label="Presence and channels">
                <div className="poly-agent-room__side-head">
                  <h2 className="poly-agent-room__side-title">Presence &amp; channels</h2>
                </div>

                <dl className="poly-agent-room__register">
                  <div className="poly-agent-room__reg-row">
                    <dt className="poly-agent-room__reg-dt">Chats</dt>
                    <dd className="poly-agent-room__reg-dd">
                      {data.counts.chats.toLocaleString('en-US')}
                    </dd>
                  </div>
                  <div className="poly-agent-room__reg-row">
                    <dt className="poly-agent-room__reg-dt">Memories</dt>
                    <dd className="poly-agent-room__reg-dd">
                      {data.counts.memories.toLocaleString('en-US')}
                    </dd>
                  </div>
                  <div className="poly-agent-room__reg-row">
                    <dt className="poly-agent-room__reg-dt">Routines</dt>
                    <dd className="poly-agent-room__reg-dd">
                      {data.counts.routines > 0
                        ? `${data.counts.routinesEnabled} / ${data.counts.routines} on`
                        : '0'}
                    </dd>
                  </div>
                  <div className="poly-agent-room__reg-row">
                    <dt className="poly-agent-room__reg-dt">iMessage</dt>
                    <dd className="poly-agent-room__reg-dd">
                      {data.imessage ? (
                        <>
                          <span className="poly-agent-room__linked-dot" aria-hidden="true" />
                          <span>
                            Linked
                            {data.imessage.last_backup_at
                              ? ` · ${formatCompactAgo(data.imessage.last_backup_at)}`
                              : ''}
                          </span>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="poly-agent-room__side-link"
                          onClick={() => {
                            if (!isPreview) navigate('/link-imessage');
                          }}
                        >
                          <span>Pair over iMessage</span>
                          <ArrowRight size={11.5} strokeWidth={1.7} aria-hidden="true" />
                        </button>
                      )}
                    </dd>
                  </div>
                  {data.publicChannel ? (
                    <div className="poly-agent-room__reg-row">
                      <dt className="poly-agent-room__reg-dt">Public X</dt>
                      <dd className="poly-agent-room__reg-dd">
                        @{data.publicChannel.handle}
                      </dd>
                    </div>
                  ) : null}
                </dl>

                {data.publicChannel?.latestPost ? (
                  <p className="poly-agent-room__post-excerpt">
                    “{data.publicChannel.latestPost.text}”
                  </p>
                ) : null}

                <p className="poly-agent-room__privacy-note">
                  Private room. Memories, journals, and sketchbook works stay yours unless explicitly shared.
                </p>
              </section>
            </aside>
          </div>
        ) : null}

        {/* ── TAB: SKETCHBOOK ──────────────────────────────────────────── */}
        {activeTab === 'sketchbook' ? (
          <section className="poly-agent-room__tab-page" aria-label="Sketchbook">
            <div className="poly-agent-room__tab-intro">
              <div>
                <h2 className="poly-agent-room__tab-heading">Sketchbook</h2>
                <p className="poly-agent-room__tab-sub">
                  Drawings, vector studies, and images made by {data.name}, newest first.
                </p>
              </div>
              <button
                type="button"
                className="poly-agent-room__btn poly-agent-room__btn--sm"
                onClick={() => handleTalk('Make a new sketchbook study or image for your wall.')}
              >
                <Plus size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>Ask to draw</span>
              </button>
            </div>

            {artWorks.length > 0 ? (
              <div className="poly-agent-room__switch" role="group" aria-label="Filter artwork">
                {(
                  [
                    { id: 'all', label: 'All', count: artWorks.length },
                    {
                      id: 'own',
                      label: 'On their own',
                      count: artWorks.filter((w) => w.origin === 'On their own').length,
                    },
                    {
                      id: 'with_you',
                      label: 'For you',
                      count: artWorks.filter((w) => w.origin !== 'On their own').length,
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="poly-agent-room__switch-btn"
                    aria-pressed={wallFilter === opt.id}
                    onClick={() => setWallFilter(opt.id)}
                  >
                    <span>{opt.label}</span>
                    <span className="poly-agent-room__switch-count">{opt.count}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {filteredArtWorks.length === 0 ? (
              <div className="poly-agent-room__empty">
                <p className="poly-agent-room__empty-text">
                  {data.name} hasn&apos;t kept a sketchbook page yet.
                </p>
                <button
                  type="button"
                  className="poly-agent-room__btn poly-agent-room__btn--sm"
                  onClick={() => handleTalk('Draw a quiet sketchbook study for your room.')}
                >
                  Ask to draw
                </button>
              </div>
            ) : (
              <div className="poly-agent-room__wall poly-agent-room__wall--full">
                {filteredArtWorks.map((work) => (
                  <WorkTile
                    key={work.id}
                    work={work}
                    onOpen={handleOpenWork}
                    variant="sketchbook"
                  />
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* ── TAB: BUILDS ──────────────────────────────────────────────── */}
        {activeTab === 'builds' ? (
          <section className="poly-agent-room__tab-page" aria-label="Builds and artifacts">
            <div className="poly-agent-room__tab-intro">
              <div>
                <h2 className="poly-agent-room__tab-heading">Builds</h2>
                <p className="poly-agent-room__tab-sub">
                  Pages, code, diagrams, and visuals made by {data.name}, newest first.
                </p>
              </div>
            </div>

            {buildWorks.length > 0 ? (
              <div className="poly-agent-room__switch" role="group" aria-label="Filter builds">
                {(
                  [
                    { id: 'all', label: 'All', count: buildWorks.length },
                    {
                      id: 'own',
                      label: 'On their own',
                      count: buildWorks.filter((w) => w.origin === 'On their own').length,
                    },
                    {
                      id: 'with_you',
                      label: 'For you',
                      count: buildWorks.filter((w) => w.origin !== 'On their own').length,
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="poly-agent-room__switch-btn"
                    aria-pressed={wallFilter === opt.id}
                    onClick={() => setWallFilter(opt.id)}
                  >
                    <span>{opt.label}</span>
                    <span className="poly-agent-room__switch-count">{opt.count}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {filteredBuildWorks.length === 0 ? (
              <div className="poly-agent-room__empty">
                <p className="poly-agent-room__empty-text">
                  No builds or artifacts yet. Pages, code, and visuals made in chat land here.
                </p>
              </div>
            ) : (
              <div className="poly-agent-room__wall poly-agent-room__wall--full">
                {filteredBuildWorks.map((work) => (
                  <WorkTile
                    key={work.id}
                    work={work}
                    onOpen={handleOpenWork}
                    variant="build"
                  />
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* ── TAB: WRITING ─────────────────────────────────────────────── */}
        {activeTab === 'writing' ? (
          <section className="poly-agent-room__tab-page" aria-label="Writing">
            <div className="poly-agent-room__tab-intro">
              <div>
                <h2 className="poly-agent-room__tab-heading">Writing</h2>
                <p className="poly-agent-room__tab-sub">
                  Private journal entries, kept pages, and quiet notes.
                </p>
              </div>
              <button
                type="button"
                className="poly-agent-room__btn poly-agent-room__btn--sm"
                onClick={() =>
                  handleTalk(`Write a short, honest journal page about what's been staying with you.`)
                }
              >
                <Plus size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>Ask {data.name} for a journal page</span>
              </button>
            </div>

            <div className="poly-agent-room__switch" role="group" aria-label="Writing section">
              {(
                [
                  { id: 'journal', label: 'Journal', count: data.counts.journal },
                  { id: 'pages', label: 'Pages', count: data.counts.pages },
                  { id: 'notes', label: 'Notes', count: data.counts.notes },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="poly-agent-room__switch-btn"
                  aria-pressed={notebookTab === opt.id}
                  onClick={() => setNotebookTab(opt.id)}
                >
                  <span>{opt.label}</span>
                  <span className="poly-agent-room__switch-count">{opt.count}</span>
                </button>
              ))}
            </div>

            {activeNotebookEntries.length === 0 ? (
              <div className="poly-agent-room__empty">
                <p className="poly-agent-room__empty-text">
                  {data.name}&apos;s notebook is quiet so far.
                </p>
              </div>
            ) : (
              <div className="poly-agent-room__list">
                {activeNotebookEntries.map((entry) => (
                  <article key={entry.id} className="poly-agent-room__entry">
                    <div className="poly-agent-room__entry-top">
                      <span className="poly-agent-room__entry-title">
                        {entry.title}
                        {entry.meta ? (
                          <span className="poly-agent-room__entry-tag">{entry.meta}</span>
                        ) : null}
                      </span>
                      <span className="poly-agent-room__entry-date">
                        {formatRelativeDay(entry.createdAt)} · {formatClockTime(entry.createdAt)}
                      </span>
                    </div>
                    <p
                      className="poly-agent-room__entry-body"
                      style={{ marginTop: 6 }}
                    >
                      {entry.content}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* ── TAB: MEMORY ──────────────────────────────────────────────── */}
        {activeTab === 'memory' ? (
          <section className="poly-agent-room__tab-page" aria-label="Memory snapshot">
            <div className="poly-agent-room__tab-intro">
              <div>
                <h2 className="poly-agent-room__tab-heading">Memory</h2>
                <p className="poly-agent-room__tab-sub">
                  A quiet snapshot of what {data.name} is keeping and holding right now.
                </p>
              </div>
              {!isPreview ? (
                <button
                  type="button"
                  className="poly-agent-room__btn poly-agent-room__btn--sm"
                  onClick={handleOpenMemory}
                >
                  <span>Open full memory</span>
                  <ArrowRight size={13} strokeWidth={1.7} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="poly-agent-room__stat-strip">
              <div className="poly-agent-room__stat">
                <span className="poly-agent-room__stat-value">
                  {data.counts.memories.toLocaleString('en-US')}
                </span>
                <span className="poly-agent-room__stat-label">Kept memories</span>
              </div>
              <div className="poly-agent-room__stat">
                <span className="poly-agent-room__stat-value">{data.beliefs.length}</span>
                <span className="poly-agent-room__stat-label">Active beliefs</span>
              </div>
              <div className="poly-agent-room__stat">
                <span className="poly-agent-room__stat-value">{data.counts.pages}</span>
                <span className="poly-agent-room__stat-label">Kept pages</span>
              </div>
              <div className="poly-agent-room__stat">
                <span className="poly-agent-room__stat-value">{data.livedDays}</span>
                <span className="poly-agent-room__stat-label">Lived days</span>
              </div>
            </div>

            <div className="poly-agent-room__memory-grid">
              <div className="poly-agent-room__section">
                <h3 className="poly-agent-room__section-title">What I&apos;m turning over</h3>
                {data.beliefs.length === 0 ? (
                  <div className="poly-agent-room__empty">
                    <p className="poly-agent-room__empty-text">No active beliefs recorded yet.</p>
                  </div>
                ) : (
                  <div className="poly-agent-room__belief-list">
                    {data.beliefs.map((b) => (
                      <div key={b.id} className="poly-agent-room__belief-row">
                        <p className="poly-agent-room__belief-text">{b.content}</p>
                        <div className="poly-agent-room__belief-foot">
                          <span className="poly-agent-room__belief-domain">
                            {b.domain || 'belief'}
                          </span>
                          <TenCellMeter
                            strength={b.strength}
                            label={`Belief strength ${Math.round(b.strength * 10)} out of 10`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="poly-agent-room__section">
                <h3 className="poly-agent-room__section-title">Strongest kept memories</h3>
                {data.topEngrams.length === 0 ? (
                  <div className="poly-agent-room__empty">
                    <p className="poly-agent-room__empty-text">No kept memories surfaced yet.</p>
                  </div>
                ) : (
                  <div className="poly-agent-room__belief-list">
                    {data.topEngrams.map((e) => (
                      <div key={e.id} className="poly-agent-room__belief-row">
                        <p className="poly-agent-room__belief-text">{e.content}</p>
                        <div className="poly-agent-room__belief-foot">
                          <span className="poly-agent-room__belief-domain">
                            {e.domain || 'memory'}
                          </span>
                          <TenCellMeter
                            strength={e.strength}
                            label={`Memory strength ${Math.round(e.strength * 10)} out of 10`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        ) : null}

        {/* ── TAB: CONFIGURE (Mounts existing AgentDetail cleanly) ─────── */}
        {activeTab === 'configure' ? (
          <section className="poly-agent-room__configure-wrap" aria-label="Configure mind">
            {isPreview ? (
              <div className="poly-agent-room__configure-note">
                <span>
                  Configuration for <strong>{data.name}</strong> ({data.modelDisplay} ·{' '}
                  {data.locked ? 'resident, platform-managed' : 'editable custom mind'}).
                </span>
                <span style={{ fontFamily: 'var(--font-mono-shell)', fontSize: '0.72rem' }}>
                  ID:{data.fingerprint}
                </span>
              </div>
            ) : !data.hasWebConfig ? (
              <div className="poly-agent-room__configure-note">
                <span>
                  <strong>{data.name}</strong> is linked from iMessage (ID:{data.fingerprint}). Manage pairing and backup sync on the iMessage link page.
                </span>
                <button
                  type="button"
                  className="poly-agent-room__btn poly-agent-room__btn--sm"
                  onClick={() => navigate('/link-imessage')}
                >
                  <MessageSquare size={13} strokeWidth={1.7} aria-hidden="true" />
                  <span>Manage iMessage link</span>
                </button>
              </div>
            ) : (
              <Suspense
                fallback={
                  <div className="poly-agent-room__empty" role="status">
                    <span>Loading configuration…</span>
                  </div>
                }
              >
                <AgentDetail />
              </Suspense>
            )}
          </section>
        ) : null}
      </div>

      {/* ── Narrow-screen interactive ID Card Modal ────────────────────── */}
      {idCardModalOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="poly-agent-room poly-agent-room--modal"
              role="dialog"
              aria-modal="true"
              aria-label={`${data.name} identity card`}
              onClick={(e) => {
                if (e.target === e.currentTarget) setIdCardModalOpen(false);
              }}
            >
              <div className="poly-agent-room__modal-sheet">
                <div className="poly-agent-room__modal-head">
                  <h2 className="poly-agent-room__modal-title">
                    {data.name} · Identity card
                  </h2>
                  <button
                    type="button"
                    className="poly-agent-room__modal-close"
                    aria-label="Close identity card"
                    onClick={() => setIdCardModalOpen(false)}
                  >
                    <X size={14} strokeWidth={1.8} />
                  </button>
                </div>
                {cardNode}
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* ── Offline / Non-canvas Build Preview Modal ───────────────────── */}
      {previewBuildWork && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="poly-agent-room poly-agent-room--modal"
              role="dialog"
              aria-modal="true"
              aria-label={previewBuildWork.title}
              onClick={(e) => {
                if (e.target === e.currentTarget) setPreviewBuildWork(null);
              }}
            >
              <div className="poly-agent-room__modal-sheet poly-agent-room__modal-sheet--wide">
                <div className="poly-agent-room__modal-head">
                  <h2 className="poly-agent-room__modal-title">
                    {previewBuildWork.title} · {formatWorkKindLabel(previewBuildWork.kind)}
                  </h2>
                  <button
                    type="button"
                    className="poly-agent-room__modal-close"
                    aria-label="Close build preview"
                    onClick={() => setPreviewBuildWork(null)}
                  >
                    <X size={14} strokeWidth={1.8} />
                  </button>
                </div>
                <pre className="poly-agent-room__code-preview">
                  {previewBuildWork.content || 'Empty artifact.'}
                </pre>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* ── Sketchbook & Artwork Replay Lightbox ───────────────────────── */}
      <SketchbookLightbox
        open={Boolean(lightboxItem)}
        item={lightboxItem}
        onClose={handleCloseLightbox}
        bookPages={lightboxCardItem ? undefined : sketchbookSiblingPages}
        onSelectPage={(pageId) => {
          const next = data.works.find((w) => w.id === pageId);
          if (next && isLightboxWork(next)) setLightboxWork(next);
        }}
        onSelectRef={(ref) => {
          if (!ref.id) return;
          const target = data.works.find((w) => w.id === ref.id);
          if (target && isLightboxWork(target)) setLightboxWork(target);
        }}
        chatTitle={`Talk with ${data.name}`}
        chatSlot={
          lightboxWork ? (
            <StudioChatPanel
              agentName={data.name}
              workTitle={lightboxWork.title}
              workNote={lightboxWork.note}
              onSendToChat={(prompt) => {
                handleCloseLightbox();
                handleTalk(prompt);
              }}
            />
          ) : undefined
        }
      />
    </div>
  );
};

export default AgentRoomView;
