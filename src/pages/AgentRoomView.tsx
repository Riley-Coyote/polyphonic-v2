import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  CreditCard,
  Globe,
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
  'writing',
  'sketchbook',
  'builds',
  'memory',
  'configure',
];

const TAB_BAR_TABS: readonly AgentRoomTab[] = [
  'room',
  'writing',
  'sketchbook',
  'builds',
  'memory',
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

/* ── Subtle Deterministic Skylight Atmosphere (cool muted HSL triples) ───── */
const NAMED_ROOM_TINTS: Record<string, string> = {
  luca: '216 34% 58%',
  atlas: '220 24% 56%',
  anima: '332 14% 58%',
  heron: '204 24% 54%',
};

const FALLBACK_ROOM_TINTS = [
  '214 26% 56%',
  '228 20% 58%',
  '200 22% 54%',
  '252 16% 58%',
  '336 13% 56%',
];

function roomTintForId(id: string): string {
  const key = id.trim().toLowerCase();
  if (NAMED_ROOM_TINTS[key]) return NAMED_ROOM_TINTS[key];
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return FALLBACK_ROOM_TINTS[Math.abs(hash) % FALLBACK_ROOM_TINTS.length];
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

function isCodeLikeWork(w: AgentWorkItem): boolean {
  return (
    w.kind === 'react'
    || w.kind === 'html'
    || w.kind === 'code'
    || w.kind === 'mermaid'
    || w.kind === 'simulation'
  );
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
      return 'page';
    case 'simulation':
      return 'sim';
    case 'code':
      return 'code';
    default:
      return 'note';
  }
}

function extractDocPreview(
  content: string | undefined,
  fallbackTitle: string,
): { heading: string; body: string; isVerse: boolean } {
  const rawLines = (content || '').replace(/\r\n/g, '\n').split('\n');
  let heading = fallbackTitle;
  const bodyLines: string[] = [];
  let headingConsumed = false;

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (bodyLines.length > 0 && bodyLines[bodyLines.length - 1] !== '') {
        bodyLines.push('');
      }
      continue;
    }
    if (!headingConsumed && trimmed.startsWith('#')) {
      const stripped = trimmed.replace(/^#{1,6}\s+/, '').trim();
      if (stripped) heading = stripped;
      headingConsumed = true;
      continue;
    }
    headingConsumed = true;
    const cleaned = trimmed
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*]\s+\[[ xX]\]\s+/, '· ')
      .replace(/^[-*]\s+/, '— ')
      .replace(/^\d+\.\s+/, '')
      .replace(/[*_`]/g, '');
    if (cleaned) bodyLines.push(cleaned);
    if (bodyLines.length >= 9) break;
  }

  const nonEmpty = bodyLines.filter(Boolean);
  const isVerse =
    nonEmpty.length >= 2
    && nonEmpty.every((line) => line.length <= 44 && !line.startsWith('— ') && !line.startsWith('· '));

  return {
    heading,
    body: bodyLines.join('\n').trim() || fallbackTitle,
    isVerse,
  };
}

function extractCodePreview(content: string | undefined): string {
  const lines = (content || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line, idx, arr) => line.trim() !== '' || (idx > 0 && arr[idx - 1].trim() !== ''))
    .slice(0, 10);
  return lines.join('\n').trim();
}

function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

function useNarrowRoomViewport(): boolean {
  const [narrow, setNarrow] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 860px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 860px)');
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

/* ── Whisper Ink Rule (replaces telemetry cell meters) ───────────────────── */
function StrengthHairline({
  strength,
  label,
}: {
  strength: number;
  label: string;
}) {
  const clamped = Math.max(0.15, Math.min(1, strength));
  const widthPx = Math.round(12 + clamped * 28);
  const rounded = Math.round(clamped * 10);
  return (
    <span
      className="poly-agent-room__hairline"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={10}
      aria-valuenow={rounded}
      style={{ width: widthPx }}
    />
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
  variant?: 'featured' | 'compact' | 'single' | 'sketchbook' | 'build';
}) {
  const sanitizedSvg = useMemo(
    () => (work.svgSource ? sanitizeSvg(work.svgSource) : ''),
    [work.svgSource],
  );
  const hasVisualPlate = Boolean(work.imageUrl || sanitizedSvg);
  const isCodeTile = !hasVisualPlate && isCodeLikeWork(work);
  const docPreview = useMemo(
    () => (!hasVisualPlate && !isCodeTile ? extractDocPreview(work.content, work.title) : null),
    [hasVisualPlate, isCodeTile, work.content, work.title],
  );
  const codePreview = useMemo(
    () => (isCodeTile ? extractCodePreview(work.content) : ''),
    [isCodeTile, work.content],
  );

  const metaText = `${work.origin} · ${formatRelativeDay(work.createdAt)}`;
  const useEditorialTitle =
    variant === 'featured' || variant === 'single' || variant === 'sketchbook';
  const showNote =
    (variant === 'featured' || variant === 'single' || variant === 'sketchbook') && Boolean(work.note);

  return (
    <button
      type="button"
      className={[
        'poly-agent-room__work',
        variant === 'featured' ? 'poly-agent-room__work--featured' : '',
        variant === 'single' ? 'poly-agent-room__work--single' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid={`work-tile-${work.id}`}
      onClick={() => onOpen(work)}
    >
      <div
        className={[
          'poly-agent-room__work-frame',
          hasVisualPlate ? 'poly-agent-room__work-frame--dark' : '',
          docPreview ? 'poly-agent-room__work-frame--folio' : '',
          isCodeTile ? 'poly-agent-room__work-frame--code' : '',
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
        ) : isCodeTile ? (
          <span className="poly-agent-room__code-tile" aria-hidden="true">
            <span className="poly-agent-room__code-tile-lang">
              {formatWorkKindLabel(work.kind)}
            </span>
            <span className="poly-agent-room__code-tile-body">
              {codePreview || work.title}
            </span>
          </span>
        ) : docPreview ? (
          <span
            className={[
              'poly-agent-room__sheet-preview',
              docPreview.isVerse ? 'poly-agent-room__sheet-preview--verse' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-hidden="true"
          >
            <span className="poly-agent-room__sheet-head t-own">
              {docPreview.heading}
            </span>
            <span className="poly-agent-room__sheet-rule" />
            <span
              className={[
                'poly-agent-room__sheet-lines',
                docPreview.isVerse ? 't-own' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {docPreview.body}
            </span>
          </span>
        ) : null}

        {variant === 'build' || (variant === 'sketchbook' && work.kind === 'sketchbook') ? (
          <span className="poly-agent-room__work-kind-tag">
            {work.kind === 'sketchbook' ? 'replay' : formatWorkKindLabel(work.kind)}
          </span>
        ) : null}
      </div>

      <div className="poly-agent-room__work-caption">
        <span
          className={
            useEditorialTitle
              ? 'poly-agent-room__plate-title t-own'
              : 'poly-agent-room__work-title'
          }
          title={work.title}
        >
          {work.title}
        </span>
        <span className="poly-agent-room__work-meta">{metaText}</span>
        {showNote ? (
          <p className="poly-agent-room__plate-note t-own">{work.note}</p>
        ) : null}
      </div>
    </button>
  );
}

/* ── Open Printed Notebook Leaf ──────────────────────────────────────────── */
function NotebookLeaf({
  entry,
  section,
  full = false,
  onRespond,
}: {
  entry: AgentNotebookEntry;
  section: NotebookSection;
  full?: boolean;
  onRespond: (entry: AgentNotebookEntry) => void;
}) {
  const paragraphs = useMemo(() => splitParagraphs(entry.content), [entry.content]);
  const isEditorialProse = section !== 'notes';
  const dateLabel = `${formatRelativeDay(entry.createdAt)} · ${formatClockTime(entry.createdAt)}`;

  return (
    <article
      className={[
        'poly-agent-room__leaf',
        full ? 'poly-agent-room__leaf--full' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="poly-agent-room__leaf-margin">
        <span className="poly-agent-room__leaf-date">{dateLabel}</span>
        {entry.meta ? (
          <span className="poly-agent-room__leaf-mood t-own">{entry.meta}</span>
        ) : null}
      </div>

      <h3 className="poly-agent-room__leaf-title t-own">{entry.title}</h3>

      <div
        className={[
          'poly-agent-room__leaf-body',
          isEditorialProse ? 'poly-agent-room__leaf-body--editorial t-own' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {paragraphs.length > 0 ? (
          paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)
        ) : (
          <p>{entry.content}</p>
        )}
      </div>

      <footer className="poly-agent-room__leaf-foot">
        <button
          type="button"
          className="poly-agent-room__leaf-action"
          onClick={() => onRespond(entry)}
        >
          <span>Respond to this page</span>
          <ArrowRight size={13} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </footer>
    </article>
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

/* ── Grouped Recent Days Rows ────────────────────────────────────────────── */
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
  if (kind === 'journal') return <NotebookPen size={13.5} strokeWidth={1.5} />;
  if (kind === 'made') return <Sparkles size={13.5} strokeWidth={1.5} />;
  if (kind === 'post') return <Globe size={13.5} strokeWidth={1.5} />;
  return <User size={13.5} strokeWidth={1.5} />;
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
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [daysFilter, setDaysFilter] = useState<OriginFilter>('all');
  const [wallFilter, setWallFilter] = useState<OriginFilter>('all');
  const [handoffOpen, setHandoffOpen] = useState(false);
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
    setSelectedEntryId(null);
    setNotebookTab('journal');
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

  const handleSelectNotebookSection = useCallback((section: NotebookSection) => {
    setNotebookTab(section);
    setSelectedEntryId(null);
  }, []);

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

  const handleRespondToEntry = useCallback(
    (entry: AgentNotebookEntry) => {
      handleTalk(`About your notebook page “${entry.title}”: `);
    },
    [handleTalk],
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
      title: data.name,
      ownerPath,
      actionsNode: isNarrow ? (
        <button
          type="button"
          className="luca-lip-pill"
          onClick={() => setIdCardModalOpen(true)}
        >
          <CreditCard size={12.5} strokeWidth={1.7} aria-hidden="true" />
          <span>ID card</span>
        </button>
      ) : undefined,
    });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [isPreview, data, activeTab, isNarrow, location.pathname, setLip, clearLip]);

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
    () => (data ? data.works.slice(0, 3) : []),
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

  const openNotebookEntry = useMemo<AgentNotebookEntry | null>(() => {
    if (activeNotebookEntries.length === 0) return null;
    if (selectedEntryId) {
      const found = activeNotebookEntries.find((e) => e.id === selectedEntryId);
      if (found) return found;
    }
    return activeNotebookEntries[0];
  }, [activeNotebookEntries, selectedEntryId]);

  const otherNotebookEntries = useMemo<AgentNotebookEntry[]>(() => {
    if (!openNotebookEntry) return [];
    return activeNotebookEntries.filter((e) => e.id !== openNotebookEntry.id).slice(0, 4);
  }, [activeNotebookEntries, openNotebookEntry]);

  const filteredDays = useMemo(() => {
    if (!data) return [];
    if (daysFilter === 'own') return data.days.filter((d) => d.origin === 'own');
    if (daysFilter === 'with_you') return data.days.filter((d) => d.origin === 'with_you');
    return data.days;
  }, [data, daysFilter]);

  const groupedDays = useMemo(
    () => groupEventsByDay(filteredDays.slice(0, 5)),
    [filteredDays],
  );

  const turningOverItems = useMemo<AgentBeliefItem[]>(() => {
    if (!data) return [];
    if (data.beliefs.length > 0) return data.beliefs.slice(0, 4);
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
    const idx = Math.max(0, TAB_BAR_TABS.indexOf(activeTab));
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(TAB_BAR_TABS[(idx + 1) % TAB_BAR_TABS.length]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(TAB_BAR_TABS[(idx - 1 + TAB_BAR_TABS.length) % TAB_BAR_TABS.length]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveTab(TAB_BAR_TABS[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveTab(TAB_BAR_TABS[TAB_BAR_TABS.length - 1]);
    }
  };

  const openLinkedNotebookEntry = useCallback(
    (entryId: string) => {
      if (!data) return;
      if (data.pages.some((e) => e.id === entryId)) setNotebookTab('pages');
      else if (data.notes.some((e) => e.id === entryId)) setNotebookTab('notes');
      else setNotebookTab('journal');
      setSelectedEntryId(entryId);
      setActiveTab('writing');
    },
    [data, setActiveTab],
  );

  if (loading && !data) {
    return (
      <div className="poly-agent-room" data-testid="agent-room-loading">
        <div className="poly-agent-room__inner">
          <div className="poly-agent-room__skeleton" role="status" aria-label="Loading agent room">
            <div className="poly-agent-room__skel-bar" style={{ width: 180, height: 26 }} />
            <div className="poly-agent-room__skel-bar" style={{ width: '58%' }} />
            <div className="poly-agent-room__skel-bar" style={{ width: '38%' }} />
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
            <span>All agents</span>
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
              Back to agents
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

  const daysLabel = `${data.livedDays} ${data.livedDays === 1 ? 'day' : 'days'}`;
  const roomStyle = {
    '--room-tint': roomTintForId(data.id),
  } as React.CSSProperties;

  const notebookSections = [
    { id: 'journal', label: 'Journal', count: data.counts.journal },
    { id: 'pages', label: 'Pages', count: data.counts.pages },
    { id: 'notes', label: 'Notes', count: data.counts.notes },
  ] as const;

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
    <div className="poly-agent-room" style={roomStyle} data-testid="agent-room-view">
      <div className="poly-agent-room__inner">
        {/* ── Opening Studio Spread ────────────────────────────────────── */}
        <header className="poly-agent-room__hero">
          <div className="poly-agent-room__hero-copy">
            <div className="poly-agent-room__presence">
              <span className="poly-agent-room__avatar">
                <AgentDendrite
                  residentKey={data.id}
                  size={40}
                  working={isWorking}
                />
              </span>
              <span className="poly-agent-room__presence-text">
                {isWorking || data.status === 'errored' ? (
                  <span
                    className="poly-agent-room__status-dot"
                    data-state={isWorking ? 'working' : data.status}
                    aria-hidden="true"
                  />
                ) : null}
                <span>{statusLabel}</span>
                <span className="poly-agent-room__dot-sep" aria-hidden="true">·</span>
                <span>{daysLabel}</span>
              </span>
            </div>

            <h1 className="poly-agent-room__name t-own">{data.name}</h1>

            {data.bio ? (
              <p className="poly-agent-room__bio">{data.bio}</p>
            ) : null}

            {data.exploring ? (
              <p className="poly-agent-room__exploring t-own">
                <span className="poly-agent-room__exploring-cue">Lately</span>
                <span className="poly-agent-room__dot-sep poly-agent-room__exploring-sep" aria-hidden="true">·</span>
                <span>{data.exploring}</span>
              </p>
            ) : null}

            <div className="poly-agent-room__hero-actions">
              <button
                type="button"
                className="poly-agent-room__btn poly-agent-room__btn--pill poly-agent-room__btn--primary"
                onClick={() => handleTalk()}
                data-testid="agent-room-talk-btn"
              >
                <span>Talk</span>
              </button>
              <button
                type="button"
                className="poly-agent-room__btn poly-agent-room__btn--pill poly-agent-room__btn--split"
                data-active={split.enabled && !isPreview ? 'true' : undefined}
                onClick={handleOpenSplit}
              >
                <Columns2 size={13.5} strokeWidth={1.6} aria-hidden="true" />
                <span>{split.enabled && !isPreview ? 'Close split' : 'Split'}</span>
              </button>
              <button
                type="button"
                className="poly-agent-room__btn poly-agent-room__btn--pill poly-agent-room__mobile-card-bar"
                onClick={() => setIdCardModalOpen(true)}
              >
                <CreditCard size={13.5} strokeWidth={1.6} aria-hidden="true" />
                <span>ID card</span>
              </button>
              <button
                type="button"
                className="poly-agent-room__btn poly-agent-room__btn--icon poly-agent-room__btn--ghost"
                data-active={activeTab === 'configure' ? 'true' : undefined}
                aria-label="Configure"
                title="Configure"
                onClick={() => setActiveTab(activeTab === 'configure' ? 'room' : 'configure')}
              >
                <Settings size={15} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </div>

            <p className="poly-agent-room__whisper">
              <span>{data.modelDisplay}</span>
              <span className="poly-agent-room__dot-sep" aria-hidden="true">·</span>
              <span>{data.imessage ? 'iMessage linked' : 'Private room'}</span>
            </p>
          </div>

          <aside
            className="poly-agent-room__hero-card"
            aria-label={`${data.name} identity card`}
          >
            {cardNode}
          </aside>
        </header>

        {/* ── Feather-Light Sub-Tabs ───────────────────────────────────── */}
        <nav
          className="poly-agent-room__tabs"
          role="tablist"
          aria-label={`${data.name} sections`}
          onKeyDown={handleTabKeyDown}
        >
          {(
            [
              { id: 'room', label: 'Room' },
              { id: 'writing', label: 'Notebook', count: writingTotal },
              { id: 'sketchbook', label: 'Sketchbook', count: artWorks.length },
              { id: 'builds', label: 'Builds', count: buildWorks.length },
              { id: 'memory', label: 'Memory', count: data.counts.memories },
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
        </nav>

        {/* ── TAB: ROOM (Serene Single-Axis Editorial Chapters) ────────── */}
        {activeTab === 'room' ? (
          <div className="poly-agent-room__chapters">
            {currentAsk ? (
              <section
                className="poly-agent-room__asking"
                aria-label={`${data.name} left a question`}
                data-testid="agent-room-asking"
              >
                <div className="poly-agent-room__asking-eyebrow">
                  <span>
                    {data.name} left a question
                    {currentAsk.context ? ` · ${currentAsk.context}` : ''}
                    {visibleAsking.length > 1 ? ` · 1 of ${visibleAsking.length}` : ''}
                  </span>
                  <span className="poly-agent-room__asking-time">
                    {formatCompactAgo(currentAsk.createdAt)}
                  </span>
                </div>
                <p className="poly-agent-room__asking-q t-own">{currentAsk.question}</p>
                <div className="poly-agent-room__asking-actions">
                  <button
                    type="button"
                    className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill"
                    onClick={() => handleTalk(`Re: "${currentAsk.question}" — `)}
                  >
                    Reply
                  </button>
                  <button
                    type="button"
                    className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill poly-agent-room__btn--ghost"
                    onClick={() =>
                      setDismissedAskIds((prev) => ({ ...prev, [currentAsk.id]: true }))
                    }
                  >
                    Hold for later
                  </button>
                  <button
                    type="button"
                    className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill poly-agent-room__btn--ghost"
                    onClick={() =>
                      setDismissedAskIds((prev) => ({ ...prev, [currentAsk.id]: true }))
                    }
                  >
                    Dismiss
                  </button>
                </div>
              </section>
            ) : null}

            {/* Chapter I — On the wall */}
            <section className="poly-agent-room__chapter" aria-label="On the wall">
              <div className="poly-agent-room__section-head">
                <h2 className="poly-agent-room__section-title">On the wall</h2>
                {data.works.length > 0 ? (
                  <button
                    type="button"
                    className="poly-agent-room__see-all"
                    onClick={() =>
                      setActiveTab(artWorks.length > 0 ? 'sketchbook' : 'builds')
                    }
                  >
                    <span>See all {data.works.length}</span>
                    <ArrowRight size={13} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {frontWallWorks.length === 0 ? (
                <div className="poly-agent-room__empty">
                  <p className="poly-agent-room__empty-text">Nothing on the wall yet.</p>
                  <button
                    type="button"
                    className="poly-agent-room__see-all"
                    onClick={() =>
                      handleTalk('Draw a quiet study or visual piece for your wall.')
                    }
                  >
                    <span>Ask to draw</span>
                    <ArrowRight size={13} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                </div>
              ) : frontWallWorks.length === 1 ? (
                <div className="poly-agent-room__gallery poly-agent-room__gallery--single">
                  <WorkTile
                    work={frontWallWorks[0]}
                    onOpen={handleOpenWork}
                    variant="single"
                  />
                </div>
              ) : frontWallWorks.length === 2 ? (
                <div className="poly-agent-room__gallery poly-agent-room__gallery--pair">
                  {frontWallWorks.map((work) => (
                    <WorkTile
                      key={work.id}
                      work={work}
                      onOpen={handleOpenWork}
                      variant="featured"
                    />
                  ))}
                </div>
              ) : (
                <div className="poly-agent-room__gallery poly-agent-room__gallery--triptych">
                  <div className="poly-agent-room__gallery-lead">
                    <WorkTile
                      work={frontWallWorks[0]}
                      onOpen={handleOpenWork}
                      variant="featured"
                    />
                  </div>
                  <div className="poly-agent-room__gallery-stack">
                    {frontWallWorks.slice(1, 3).map((work) => (
                      <WorkTile
                        key={work.id}
                        work={work}
                        onOpen={handleOpenWork}
                        variant="compact"
                      />
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Chapter II — Notebook (open desk centerpiece) */}
            <section className="poly-agent-room__chapter" aria-label="Notebook">
              <div className="poly-agent-room__section-head poly-agent-room__section-head--notebook">
                <h2 className="poly-agent-room__section-title poly-agent-room__nb-title">
                  Notebook
                </h2>
                <div
                  className="poly-agent-room__switch poly-agent-room__nb-switch"
                  role="group"
                  aria-label="Notebook view"
                >
                  {notebookSections.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className="poly-agent-room__switch-btn"
                      aria-pressed={notebookTab === opt.id}
                      onClick={() => handleSelectNotebookSection(opt.id)}
                    >
                      <span>{opt.label}</span>
                      {opt.count > 0 ? (
                        <span className="poly-agent-room__switch-count">{opt.count}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
                {writingTotal > 0 ? (
                  <button
                    type="button"
                    className="poly-agent-room__see-all poly-agent-room__nb-open"
                    onClick={() => setActiveTab('writing')}
                  >
                    <span>Open notebook</span>
                    <ArrowRight size={13} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {!openNotebookEntry ? (
                <div className="poly-agent-room__empty">
                  <p className="poly-agent-room__empty-text">
                    {data.name}&apos;s notebook is quiet so far.
                  </p>
                </div>
              ) : (
                <div className="poly-agent-room__desk">
                  <NotebookLeaf
                    entry={openNotebookEntry}
                    section={notebookTab}
                    onRespond={handleRespondToEntry}
                  />

                  {otherNotebookEntries.length > 0 ? (
                    <div
                      className="poly-agent-room__leaf-index"
                      role="list"
                      aria-label={`More ${notebookTab} entries`}
                    >
                      {otherNotebookEntries.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          role="listitem"
                          className="poly-agent-room__index-row"
                          onClick={() => setSelectedEntryId(entry.id)}
                        >
                          <span className="poly-agent-room__index-left">
                            <span className="poly-agent-room__index-title t-own">
                              {entry.title}
                            </span>
                            {entry.meta ? (
                              <span className="poly-agent-room__index-mood t-own">
                                {entry.meta}
                              </span>
                            ) : null}
                          </span>
                          <span className="poly-agent-room__index-date">
                            {formatRelativeDay(entry.createdAt)}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}

              <button
                type="button"
                className="poly-agent-room__inline-cta"
                onClick={() =>
                  handleTalk(`Write a short, honest journal page about what's on your mind right now.`)
                }
              >
                <Plus size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>Ask {data.name} to write a page</span>
              </button>
            </section>

            {/* Chapter III — Turning over (quiet 2-column marginalia) */}
            {turningOverItems.length > 0 ? (
              <section className="poly-agent-room__chapter" aria-label="Turning over">
                <div className="poly-agent-room__section-head">
                  <h2 className="poly-agent-room__section-title">Turning over</h2>
                  <button
                    type="button"
                    className="poly-agent-room__see-all"
                    onClick={isPreview ? () => setActiveTab('memory') : handleOpenMemory}
                  >
                    <span>Open memory</span>
                    <ArrowRight size={13} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                </div>

                <div className="poly-agent-room__marginalia">
                  {turningOverItems.map((item) => {
                    const domain = (item.domain || item.kind).toLowerCase();
                    return (
                      <div key={item.id} className="poly-agent-room__margin-item">
                        <p className="poly-agent-room__margin-text">{item.content}</p>
                        <div className="poly-agent-room__margin-foot">
                          <span className="poly-agent-room__margin-domain">{domain}</span>
                          <StrengthHairline
                            strength={item.strength}
                            label={`Weight for ${domain}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Chapter IV — Recent days */}
            <section className="poly-agent-room__chapter" aria-label="Recent days">
              <div className="poly-agent-room__section-head">
                <h2 className="poly-agent-room__section-title">Recent days</h2>
                <div
                  className="poly-agent-room__switch"
                  role="group"
                  aria-label="Filter recent days"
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
                      <span>{handoffOpen ? 'Hide' : 'Read'}</span>
                      {handoffOpen ? (
                        <ChevronDown size={13} strokeWidth={1.6} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={13} strokeWidth={1.6} aria-hidden="true" />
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
                <div className="poly-agent-room__days-list">
                  {groupedDays.map((group) => (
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
                            openLinkedNotebookEntry(ev.targetEntryId);
                          } else if (ev.targetThreadId && !isPreview) {
                            navigate(`/chat/${encodeURIComponent(ev.targetThreadId)}`);
                          }
                        };

                        const inner = (
                          <>
                            <span className="poly-agent-room__day-icon" aria-hidden="true">
                              <DayEventIcon kind={ev.kind} />
                            </span>
                            <span className="poly-agent-room__day-label">{ev.label}</span>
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
                  ))}
                </div>
              )}
            </section>

            {/* Quiet Book Colophon */}
            <footer className="poly-agent-room__colophon" aria-label="Room summary">
              {data.publicChannel?.latestPost ? (
                <p className="poly-agent-room__epigraph t-own">
                  “{data.publicChannel.latestPost.text}”
                  <span className="poly-agent-room__epigraph-handle">
                    — @{data.publicChannel.handle}
                  </span>
                </p>
              ) : null}

              <p className="poly-agent-room__colophon-line">
                <span>
                  {data.counts.chats.toLocaleString('en-US')}{' '}
                  {data.counts.chats === 1 ? 'chat' : 'chats'}
                </span>
                <span className="poly-agent-room__dot-sep" aria-hidden="true">·</span>
                <span>
                  {data.counts.memories.toLocaleString('en-US')}{' '}
                  {data.counts.memories === 1 ? 'memory' : 'memories'}
                </span>
                {data.counts.routines > 0 ? (
                  <>
                    <span className="poly-agent-room__dot-sep" aria-hidden="true">·</span>
                    <span>
                      {data.counts.routinesEnabled}{' '}
                      {data.counts.routinesEnabled === 1 ? 'active routine' : 'active routines'}
                    </span>
                  </>
                ) : null}
                <span className="poly-agent-room__dot-sep" aria-hidden="true">·</span>
                {data.imessage ? (
                  <span>
                    iMessage linked
                    {data.imessage.last_backup_at
                      ? ` (${formatCompactAgo(data.imessage.last_backup_at)})`
                      : ''}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="poly-agent-room__colophon-link"
                    onClick={() => {
                      if (!isPreview) navigate('/link-imessage');
                    }}
                  >
                    <span>Pair over iMessage</span>
                    <ArrowRight size={11.5} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                )}
              </p>

              <p className="poly-agent-room__privacy-note">
                Private room. Everything here stays yours unless shared.
              </p>
            </footer>
          </div>
        ) : null}

        {/* ── TAB: NOTEBOOK (Two-Pane Reading Room, id: `writing`) ─────── */}
        {activeTab === 'writing' ? (
          <section className="poly-agent-room__tab-page" aria-label="Notebook">
            {activeNotebookEntries.length === 0 ? (
              <>
                <div className="poly-agent-room__tab-intro">
                  <div>
                    <h2 className="poly-agent-room__tab-heading t-own">Notebook</h2>
                    <p className="poly-agent-room__tab-sub">
                      Journal entries, kept pages, and quiet notes.
                    </p>
                  </div>
                  <div className="poly-agent-room__switch" role="group" aria-label="Notebook section">
                    {notebookSections.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="poly-agent-room__switch-btn"
                        aria-pressed={notebookTab === opt.id}
                        onClick={() => handleSelectNotebookSection(opt.id)}
                      >
                        <span>{opt.label}</span>
                        {opt.count > 0 ? (
                          <span className="poly-agent-room__switch-count">{opt.count}</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="poly-agent-room__empty">
                  <p className="poly-agent-room__empty-text">
                    {data.name} hasn&apos;t left anything under {notebookTab} yet.
                  </p>
                  <button
                    type="button"
                    className="poly-agent-room__see-all"
                    onClick={() =>
                      handleTalk(`Write a short, honest journal page about what's been staying with you.`)
                    }
                  >
                    <span>Ask to write a page</span>
                    <ArrowRight size={13} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                </div>
              </>
            ) : (
              <div className="poly-agent-room__reader">
                <aside className="poly-agent-room__reader-rail" aria-label="Notebook contents">
                  <div
                    className="poly-agent-room__switch poly-agent-room__switch--rail"
                    role="group"
                    aria-label="Notebook section"
                  >
                    {notebookSections.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="poly-agent-room__switch-btn"
                        aria-pressed={notebookTab === opt.id}
                        onClick={() => handleSelectNotebookSection(opt.id)}
                      >
                        <span>{opt.label}</span>
                        {opt.count > 0 ? (
                          <span className="poly-agent-room__switch-count">{opt.count}</span>
                        ) : null}
                      </button>
                    ))}
                  </div>

                  <div className="poly-agent-room__reader-list" role="listbox" aria-label="Entries">
                    {activeNotebookEntries.map((entry) => {
                      const isActive = openNotebookEntry?.id === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className="poly-agent-room__reader-item"
                          onClick={() => setSelectedEntryId(entry.id)}
                        >
                          <span className="poly-agent-room__reader-title t-own">
                            {entry.title}
                          </span>
                          <span className="poly-agent-room__reader-meta">
                            <span>{formatRelativeDay(entry.createdAt)}</span>
                            {entry.meta ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="poly-agent-room__reader-mood t-own">
                                  {entry.meta}
                                </span>
                              </>
                            ) : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    className="poly-agent-room__inline-cta"
                    onClick={() =>
                      handleTalk(`Write a short, honest journal page about what's been staying with you.`)
                    }
                  >
                    <Plus size={13} strokeWidth={1.6} aria-hidden="true" />
                    <span>Ask for a page</span>
                  </button>
                </aside>

                <div className="poly-agent-room__reader-stage">
                  {openNotebookEntry ? (
                    <NotebookLeaf
                      entry={openNotebookEntry}
                      section={notebookTab}
                      full
                      onRespond={handleRespondToEntry}
                    />
                  ) : null}
                </div>
              </div>
            )}
          </section>
        ) : null}

        {/* ── TAB: SKETCHBOOK ──────────────────────────────────────────── */}
        {activeTab === 'sketchbook' ? (
          <section className="poly-agent-room__tab-page" aria-label="Sketchbook">
            <div className="poly-agent-room__tab-intro">
              <div>
                <h2 className="poly-agent-room__tab-heading t-own">Sketchbook</h2>
                <p className="poly-agent-room__tab-sub">
                  Drawings, visual studies, and images kept by {data.name}.
                </p>
              </div>
              <button
                type="button"
                className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill"
                onClick={() => handleTalk('Make a new sketchbook study or image for your wall.')}
              >
                <Plus size={13} strokeWidth={1.7} aria-hidden="true" />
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
                  className="poly-agent-room__see-all"
                  onClick={() => handleTalk('Draw a quiet sketchbook study for your room.')}
                >
                  <span>Ask to draw</span>
                  <ArrowRight size={13} strokeWidth={1.6} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="poly-agent-room__wall-full">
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
                <h2 className="poly-agent-room__tab-heading t-own">Builds</h2>
                <p className="poly-agent-room__tab-sub">
                  Pages, code, diagrams, and visuals made by {data.name}.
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
                  No builds yet. Pages, code, and visuals made in chat land here.
                </p>
              </div>
            ) : (
              <div className="poly-agent-room__wall-full">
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

        {/* ── TAB: MEMORY ──────────────────────────────────────────────── */}
        {activeTab === 'memory' ? (
          <section className="poly-agent-room__tab-page" aria-label="Memory snapshot">
            <div className="poly-agent-room__tab-intro">
              <div>
                <h2 className="poly-agent-room__tab-heading t-own">Memory</h2>
                <p className="poly-agent-room__tab-sub">
                  A quiet snapshot of what {data.name} is keeping and turning over.
                </p>
              </div>
              {!isPreview ? (
                <button
                  type="button"
                  className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill"
                  onClick={handleOpenMemory}
                >
                  <span>Open full memory</span>
                  <ArrowRight size={13} strokeWidth={1.6} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="poly-agent-room__stat-strip">
              <div className="poly-agent-room__stat">
                <span className="poly-agent-room__stat-value t-own">
                  {data.counts.memories.toLocaleString('en-US')}
                </span>
                <span className="poly-agent-room__stat-label">Kept memories</span>
              </div>
              <div className="poly-agent-room__stat">
                <span className="poly-agent-room__stat-value t-own">{data.beliefs.length}</span>
                <span className="poly-agent-room__stat-label">Held thoughts</span>
              </div>
              <div className="poly-agent-room__stat">
                <span className="poly-agent-room__stat-value t-own">{data.counts.pages}</span>
                <span className="poly-agent-room__stat-label">Kept pages</span>
              </div>
              <div className="poly-agent-room__stat">
                <span className="poly-agent-room__stat-value t-own">{data.livedDays}</span>
                <span className="poly-agent-room__stat-label">Days lived</span>
              </div>
            </div>

            <div className="poly-agent-room__memory-grid">
              <div className="poly-agent-room__memory-col">
                <h3 className="poly-agent-room__section-title">Turning over</h3>
                {data.beliefs.length === 0 ? (
                  <div className="poly-agent-room__empty">
                    <p className="poly-agent-room__empty-text">Nothing held in active reflection yet.</p>
                  </div>
                ) : (
                  <div className="poly-agent-room__marginalia poly-agent-room__marginalia--single">
                    {data.beliefs.map((b) => {
                      const domain = (b.domain || 'belief').toLowerCase();
                      return (
                        <div key={b.id} className="poly-agent-room__margin-item">
                          <p className="poly-agent-room__margin-text">{b.content}</p>
                          <div className="poly-agent-room__margin-foot">
                            <span className="poly-agent-room__margin-domain">{domain}</span>
                            <StrengthHairline
                              strength={b.strength}
                              label={`Weight ${Math.round(b.strength * 10)} out of 10`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="poly-agent-room__memory-col">
                <h3 className="poly-agent-room__section-title">Strongest kept memories</h3>
                {data.topEngrams.length === 0 ? (
                  <div className="poly-agent-room__empty">
                    <p className="poly-agent-room__empty-text">No kept memories surfaced yet.</p>
                  </div>
                ) : (
                  <div className="poly-agent-room__marginalia poly-agent-room__marginalia--single">
                    {data.topEngrams.map((e) => {
                      const domain = (e.domain || 'memory').toLowerCase();
                      return (
                        <div key={e.id} className="poly-agent-room__margin-item">
                          <p className="poly-agent-room__margin-text">{e.content}</p>
                          <div className="poly-agent-room__margin-foot">
                            <span className="poly-agent-room__margin-domain">{domain}</span>
                            <StrengthHairline
                              strength={e.strength}
                              label={`Weight ${Math.round(e.strength * 10)} out of 10`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        ) : null}

        {/* ── TAB: CONFIGURE (Mounts existing AgentDetail cleanly) ─────── */}
        {activeTab === 'configure' ? (
          <section className="poly-agent-room__configure-wrap" aria-label="Configure agent">
            {isPreview ? (
              <div className="poly-agent-room__configure-note">
                <span>
                  Settings for <strong>{data.name}</strong> ({data.modelDisplay} ·{' '}
                  {data.locked ? 'resident' : 'editable'}).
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
                  className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill"
                  onClick={() => navigate('/link-imessage')}
                >
                  <MessageSquare size={13} strokeWidth={1.6} aria-hidden="true" />
                  <span>Manage iMessage link</span>
                </button>
              </div>
            ) : (
              <Suspense
                fallback={
                  <div className="poly-agent-room__empty" role="status">
                    <span>Loading settings…</span>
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
                  <h2 className="poly-agent-room__modal-title t-own">
                    {data.name}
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
                  <h2 className="poly-agent-room__modal-title t-own">
                    {previewBuildWork.title}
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
                {isCodeLikeWork(previewBuildWork) ? (
                  <pre className="poly-agent-room__code-preview">
                    {previewBuildWork.content || 'Empty artifact.'}
                  </pre>
                ) : (
                  <div className="poly-agent-room__doc-modal t-own">
                    {splitParagraphs(
                      (previewBuildWork.content || 'Empty page.').replace(/^#{1,6}\s+.*\n+/, ''),
                    ).map((paragraph, idx) => (
                      <p key={idx}>{paragraph}</p>
                    ))}
                  </div>
                )}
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
