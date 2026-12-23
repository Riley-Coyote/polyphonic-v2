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
  ExternalLink,
  Globe,
  MessageSquare,
  NotebookPen,
  Plus,
  Settings,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { AgentOrb } from '@/components/shell/AgentOrb';
import { SkeletonBar, SkeletonReveal } from '@/components/shell/LoadingLanguage';
import { AgentIdentityCard } from '@/components/agents/AgentIdentityCard';
import {
  SketchbookLightbox,
  type SketchbookBookNavItem,
  type SketchbookLightboxItem,
} from '@/components/agents/SketchbookLightbox';
import { svgToSafeDataUrl } from '@/lib/sanitizeSvg';
import { formatClockTime } from '@/lib/formatTime';
import {
  formatCompactAgo,
  formatRelativeDay,
  loadAgentRoomData,
  type AgentBeliefItem,
  type AgentDayEvent,
  type AgentNotebookEntry,
  type AgentRoomData,
  type AgentWorkItem,
} from '@/lib/agentRoomData';
import { SegTrack } from '@/components/ui/luca/SegTrack';
import { useAuthStore } from '@/stores/authStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useThreadStore } from '@/stores/threadStore';
import { useShellStore } from '@/stores/shellStore';
import { useSlidingMark } from '@/hooks/useSlidingMark';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { queueChatPrefill } from '@/lib/imessageHub';
import { FEATURE_AGENT_ROOM_TABS } from '@/features/registry';
import '@/styles/agent-room.css';

const AgentDetail = lazy(() => import('@/pages/settings/AgentDetail'));

export type BuiltinAgentRoomTab =
  | 'room'
  | 'gallery'
  | 'sketchbook'
  | 'builds'
  | 'writing'
  | 'memory'
  | 'configure';

export type AgentRoomTab = BuiltinAgentRoomTab | (string & {});

const VALID_BUILTIN_TABS: readonly string[] = [
  'room',
  'gallery',
  'sketchbook',
  'builds',
  'writing',
  'memory',
  'configure',
];

const TAB_BAR_TABS: readonly string[] = [
  'room',
  'gallery',
  'writing',
  'memory',
  ...FEATURE_AGENT_ROOM_TABS.map((t) => t.id),
];

type GalleryKindFilter = 'all' | 'sketchbook' | 'builds';
type NotebookSection = 'journal' | 'pages' | 'notes';
type OriginFilter = 'all' | 'own' | 'with_you';

export interface AgentRoomViewProps {
  /** Optional explicit agent ID (defaults to route `:id` param). */
  agentId?: string;
  /** Optional offline room payload for DEV preview harnesses & tests. */
  previewData?: AgentRoomData;
  /** Initial active tab when rendering with `previewData`. */
  initialTab?: AgentRoomTab;
  /** Optional callback for returning to the agents roster in preview mode. */
  onNavigateBack?: () => void;
  /** Optional callback for Talk / prompt actions in preview mode. */
  onTalk?: (agentId: string, promptSeed?: string) => void;
}

function parseHexLuminance(hex: string): number | null {
  const clean = hex.trim().replace(/^#/, '');
  const expanded = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.length === 6
      ? clean
      : null;
  if (!expanded || !/^[0-9a-fA-F]{6}$/.test(expanded)) return null;
  const r = parseInt(expanded.slice(0, 2), 16);
  const g = parseInt(expanded.slice(2, 4), 16);
  const b = parseInt(expanded.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Keep nocturnal/darkroom SVG art plates anchored to the dark lightbox desk. */
function isDarkBackdropSvg(svg: string): boolean {
  const head = svg.slice(0, 600);
  const bgMatch =
    head.match(/<rect\b[^>]*\bfill=["'](#[0-9a-fA-F]{3,6})["']/i)
    ?? head.match(/<stop\b[^>]*\bstop-color=["'](#[0-9a-fA-F]{3,6})["']/i);
  if (!bgMatch) return false;
  const lum = parseHexLuminance(bgMatch[1]);
  return lum !== null && lum < 56;
}

function isArtWork(w: AgentWorkItem): boolean {
  return w.kind === 'sketchbook' || w.kind === 'image';
}

function isVisualGalleryWork(w: AgentWorkItem): boolean {
  return isArtWork(w) || w.kind === 'svg';
}

function isBuildWork(w: AgentWorkItem): boolean {
  return !isVisualGalleryWork(w);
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
      return 'Sketch';
    case 'image':
      return 'Image';
    case 'svg':
      return 'Study';
    case 'react':
      return 'Interactive';
    case 'html':
      return 'Page';
    case 'mermaid':
      return 'Diagram';
    case 'markdown':
      return 'Note';
    case 'simulation':
      return 'Simulation';
    case 'code':
      return 'Code';
    default:
      return 'Note';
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
    if (bodyLines.length >= 10) break;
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
    .slice(0, 11);
  return lines.join('\n').trim();
}

function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
}

function cleanDocModalBody(content: string | undefined): string {
  return (content || 'Empty page.')
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+.*\n+/, '')
    .replace(/^[-*]\s+\[[ xX]\]\s+/gm, '· ')
    .replace(/^[-*]\s+/gm, '— ')
    .replace(/\*\*(.+?)\*\*/g, '$1');
}

/* ── Proportional belief strength rule (hidden if scores are absent or identical) ── */
function hasDistinctStrengths(items: readonly AgentBeliefItem[]): boolean {
  const valid = items.filter((item) => Number.isFinite(item.strength) && item.strength > 0);
  if (valid.length === 0) return false;
  if (valid.length === 1) return true;
  return new Set(valid.map((item) => Math.round(Math.max(0, Math.min(1, item.strength)) * 100))).size > 1;
}

function StrengthHairline({
  strength,
  label,
  show = true,
}: {
  strength: number;
  label: string;
  show?: boolean;
}) {
  if (!show || !Number.isFinite(strength) || strength <= 0) return null;
  const clamped = Math.max(0, Math.min(1, strength));
  const pct = Math.round(clamped * 100);
  return (
    <span
      className="poly-agent-room__hairline"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      title={`${pct}%`}
    >
      <span className="poly-agent-room__hairline-fill" style={{ width: `${pct}%` }} />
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
  variant?: 'compact' | 'gallery';
}) {
  const sanitizedSvgUrl = useMemo(
    () => (work.svgSource ? svgToSafeDataUrl(work.svgSource) : ''),
    [work.svgSource],
  );
  const hasVisualPlate = Boolean(work.imageUrl || sanitizedSvgUrl);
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
  const hoverCue = work.kind === 'sketchbook' ? 'Replay' : hasVisualPlate ? 'View' : 'Read';

  return (
    <button
      type="button"
      className={[
        'poly-agent-room__work',
        variant === 'gallery' ? 'poly-agent-room__work--gallery' : '',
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
        ) : sanitizedSvgUrl ? (
          <span className="poly-agent-room__work-svg" aria-hidden="true">
            <img src={sanitizedSvgUrl} alt="" loading="lazy" decoding="async" />
          </span>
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

        {variant === 'gallery' ? (
          <span className="poly-agent-room__work-cue" aria-hidden="true">
            {hoverCue}
          </span>
        ) : null}
      </div>

      <div className="poly-agent-room__work-caption">
        <span
          className={
            variant === 'gallery'
              ? 'poly-agent-room__gallery-title t-own'
              : 'poly-agent-room__work-title t-own'
          }
          title={work.title}
        >
          {work.title}
        </span>
        <span className="poly-agent-room__work-meta">
          {variant === 'gallery'
            ? `${formatWorkKindLabel(work.kind)} · ${metaText}`
            : metaText}
        </span>
        {variant === 'gallery' && work.note ? (
          <p className="poly-agent-room__gallery-note t-own">{work.note}</p>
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
          <ArrowRight size={12.5} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </footer>
    </article>
  );
}

/* ── Full-Focus Artifact Stage (pages, verse, code, diagrams with ← / →) ─── */
function ArtifactFocusStage({
  work,
  agentName,
  index,
  total,
  canOpenCanvas,
  onClose,
  onPrev,
  onNext,
  onOpenCanvas,
  onTalkAbout,
}: {
  work: AgentWorkItem;
  agentName: string;
  index: number;
  total: number;
  canOpenCanvas: boolean;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onOpenCanvas?: () => void;
  onTalkAbout: () => void;
}) {
  const isCode = isCodeLikeWork(work);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cleaned = useMemo(() => (isCode ? '' : cleanDocModalBody(work.content)), [isCode, work.content]);
  const docMeta = useMemo(
    () => (isCode ? null : extractDocPreview(work.content, work.title)),
    [isCode, work.content, work.title],
  );
  const paragraphs = useMemo(() => (isCode ? [] : splitParagraphs(cleaned)), [isCode, cleaned]);

  useDialogFocus({
    active: true,
    containerRef: stageRef,
    onEscape: onClose,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'ArrowRight' && onNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onPrev, onNext]);

  return createPortal(
    <div
      ref={stageRef}
      tabIndex={-1}
      className="poly-agent-room poly-agent-room--focus"
      role="dialog"
      aria-modal="true"
      aria-labelledby="poly-focus-stage-title"
      data-testid="artifact-focus-stage"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header className="poly-agent-room__focus-bar">
        <div className="poly-agent-room__focus-meta">
          <span>{agentName}</span>
          <span className="poly-agent-room__dot-sep" aria-hidden="true">·</span>
          <span>{formatWorkKindLabel(work.kind)}</span>
          <span className="poly-agent-room__dot-sep" aria-hidden="true">·</span>
          <span>{formatRelativeDay(work.createdAt)}</span>
          {total > 1 ? (
            <>
              <span className="poly-agent-room__dot-sep" aria-hidden="true">·</span>
              <span className="poly-agent-room__focus-count">
                {index + 1} / {total}
              </span>
            </>
          ) : null}
        </div>

        <div className="poly-agent-room__focus-actions">
          {canOpenCanvas && onOpenCanvas ? (
            <button
              type="button"
              className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill"
              onClick={onOpenCanvas}
            >
              <ExternalLink size={12} strokeWidth={1.65} aria-hidden="true" />
              <span>Open in canvas</span>
            </button>
          ) : null}
          <button
            type="button"
            className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill"
            onClick={onTalkAbout}
          >
            <span>Talk about this</span>
          </button>
          <button
            type="button"
            className="poly-agent-room__modal-close"
            aria-label="Close focus view"
            onClick={onClose}
          >
            <X size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div
        className="poly-agent-room__focus-center"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {onPrev ? (
          <button
            type="button"
            className="poly-agent-room__focus-nav poly-agent-room__focus-nav--prev"
            aria-label="Previous piece"
            onClick={onPrev}
          >
            <ChevronLeft size={18} strokeWidth={1.6} aria-hidden="true" />
          </button>
        ) : null}

        <div
          className={[
            'poly-agent-room__focus-card',
            isCode ? 'poly-agent-room__focus-card--code' : '',
            docMeta?.isVerse ? 'poly-agent-room__focus-card--verse' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <p className="poly-agent-room__focus-origin">{work.origin}</p>
          <h2 id="poly-focus-stage-title" className="poly-agent-room__focus-title t-own">{work.title}</h2>
          <div className="poly-agent-room__focus-rule" />

          {isCode ? (
            <pre className="poly-agent-room__focus-code">
              {work.content || 'Empty artifact.'}
            </pre>
          ) : (
            <div
              className={[
                'poly-agent-room__focus-prose t-own',
                docMeta?.isVerse ? 'poly-agent-room__focus-prose--verse' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {paragraphs.map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              ))}
            </div>
          )}
        </div>

        {onNext ? (
          <button
            type="button"
            className="poly-agent-room__focus-nav poly-agent-room__focus-nav--next"
            aria-label="Next piece"
            onClick={onNext}
          >
            <ChevronRight size={18} strokeWidth={1.6} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {work.note ? (
        <p className="poly-agent-room__focus-note t-own">{work.note}</p>
      ) : null}
    </div>,
    document.body,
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
          className="poly-agent-room__btn poly-agent-room__btn--primary poly-agent-room__btn--sm poly-agent-room__btn--pill"
          disabled={!draft.trim()}
        >
          Continue in chat
        </button>
      </form>
    </div>
  );
}

/* ── Grouped Days Timeline Rows ──────────────────────────────────────────── */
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
  if (kind === 'journal') return <NotebookPen size={13.5} strokeWidth={1.55} />;
  if (kind === 'made') return <Sparkles size={13.5} strokeWidth={1.55} />;
  if (kind === 'post') return <Globe size={13.5} strokeWidth={1.55} />;
  return <User size={13.5} strokeWidth={1.55} />;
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [localTab, setLocalTab] = useState<AgentRoomTab>(initialTab);
  const [galleryKind, setGalleryKind] = useState<GalleryKindFilter>(() =>
    initialTab === 'sketchbook' ? 'sketchbook' : initialTab === 'builds' ? 'builds' : 'all',
  );
  const [galleryOrigin, setGalleryOrigin] = useState<OriginFilter>('all');
  const [notebookTab, setNotebookTab] = useState<NotebookSection>('journal');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [daysFilter, setDaysFilter] = useState<OriginFilter>('all');
  const [showAllDays, setShowAllDays] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [dismissedAskIds, setDismissedAskIds] = useState<Record<string, boolean>>({});
  const [idCardModalOpen, setIdCardModalOpen] = useState(false);
  const idCardDialogRef = useRef<HTMLDivElement | null>(null);
  const [focusWork, setFocusWork] = useState<AgentWorkItem | null>(null);

  // Lightbox state (handles sketchbook replays, images, SVGs, and expanded 1-bit ID card)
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

  // Reset transient per-agent UI state when switching agents
  useEffect(() => {
    setHandoffOpen(false);
    setSelectedEntryId(null);
    setNotebookTab('journal');
    setDismissedAskIds({});
    setGalleryOrigin('all');
    setDaysFilter('all');
    setShowAllDays(false);
    setLoadError(null);
    setLightboxWork(null);
    setLightboxCardItem(null);
    setFocusWork(null);
    setIdCardModalOpen(false);
    revokeExpandedCardUrl();
  }, [resolvedId, revokeExpandedCardUrl]);

  // Sync gallery kind filter if navigated directly via `?tab=sketchbook` or `?tab=builds`
  useEffect(() => {
    const raw = isPreview
      ? initialTab
      : (searchParams.get('tab') || 'room').toLowerCase();
    if (raw === 'sketchbook') setGalleryKind('sketchbook');
    else if (raw === 'builds') setGalleryKind('builds');
  }, [isPreview, initialTab, searchParams]);

  // Load live room data from Supabase when not using previewData
  useEffect(() => {
    if (isPreview) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    if (!user?.id) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void loadAgentRoomData(user.id, resolvedId)
      .then((result) => {
        if (cancelled) return;
        setLiveData(result);
        setLoadError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLiveData(null);
        setLoadError(err instanceof Error && err.message ? err.message : 'Unable to reach your room data right now.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isPreview, user?.id, resolvedId, reloadToken]);

  const data = previewData ?? liveData;

  const rawTab = useMemo<AgentRoomTab>(() => {
    if (isPreview) return localTab;
    const raw = (searchParams.get('tab') || 'room').toLowerCase();
    if (VALID_BUILTIN_TABS.includes(raw)) {
      return raw;
    }
    const matchedPlugin = FEATURE_AGENT_ROOM_TABS.find((t) => t.id.toLowerCase() === raw);
    return matchedPlugin ? matchedPlugin.id : 'room';
  }, [isPreview, localTab, searchParams]);

  const activeTab: string =
    rawTab === 'sketchbook' || rawTab === 'builds' ? 'gallery' : rawTab;

  const setActiveTab = useCallback(
    (next: string, kindOverride?: GalleryKindFilter) => {
      if (next === 'gallery') {
        setGalleryKind(kindOverride ?? 'all');
        setGalleryOrigin('all');
      }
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
      if (promptSeed) {
        // Persist in session prefill queue so ChatView consumes it deterministically
        // on mount regardless of lazy chunk load time.
        queueChatPrefill(promptSeed);
      }
      navigate('/chat');
    },
    [data, onTalk, isPreview, setActiveAgent, navigate],
  );

  const handleResolveCuriosityAsk = useCallback(
    (askId: string, action: 'defer' | 'dismiss') => {
      setDismissedAskIds((prev) => ({ ...prev, [askId]: true }));
      if (isPreview || !user?.id) return;
      const nextStatus = action === 'dismiss' ? 'dismissed' : 'skipped';
      void import('@/integrations/supabase/client')
        .then(({ supabase }) =>
          supabase
            .from('curiosity_questions')
            .update({ status: nextStatus })
            .eq('id', askId)
            .eq('user_id', user.id),
        )
        .catch(() => {
          // Quiet fallback when offline; local state stays dismissed for this session.
        });
    },
    [isPreview, user?.id],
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

  // Configure top ShellLip in live mode (ID card button stays in the masthead
  // at <=960px so there is never a duplicate ID card trigger at 768-960px).
  useEffect(() => {
    if (isPreview || !data) return;
    const ownerPath = location.pathname;
    setLip({
      title: data.name,
      ownerPath,
      actionsNode: undefined,
    });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [isPreview, data, activeTab, location.pathname, setLip, clearLip]);

  // Focus trap, Escape dismissal, and focus restore for narrow-screen ID card modal
  useDialogFocus({
    active: idCardModalOpen,
    containerRef: idCardDialogRef,
    onEscape: () => setIdCardModalOpen(false),
  });

  // Derived work lists
  const allWorks = useMemo(() => (data ? data.works : []), [data]);
  const artWorks = useMemo(() => allWorks.filter(isVisualGalleryWork), [allWorks]);
  const buildWorks = useMemo(() => allWorks.filter(isBuildWork), [allWorks]);
  const frontWallWorks = useMemo(() => allWorks.slice(0, 3), [allWorks]);

  const filteredGalleryWorks = useMemo(() => {
    const byKind =
      galleryKind === 'sketchbook'
        ? artWorks
        : galleryKind === 'builds'
          ? buildWorks
          : allWorks;
    if (galleryOrigin === 'own') return byKind.filter((w) => w.origin === 'On their own');
    if (galleryOrigin === 'with_you') return byKind.filter((w) => w.origin !== 'On their own');
    return byKind;
  }, [allWorks, artWorks, buildWorks, galleryKind, galleryOrigin]);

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

  const visibleDays = useMemo(
    () => (showAllDays ? filteredDays : filteredDays.slice(0, 6)),
    [filteredDays, showAllDays],
  );
  const groupedDays = useMemo(() => groupEventsByDay(visibleDays), [visibleDays]);

  const turningOverItems = useMemo<AgentBeliefItem[]>(() => {
    if (!data) return [];
    if (data.beliefs.length > 0) return data.beliefs.slice(0, 4);
    return data.topEngrams.slice(0, 4);
  }, [data]);

  const handleOpenWork = useCallback(
    (work: AgentWorkItem) => {
      revokeExpandedCardUrl();
      setLightboxCardItem(null);
      if (isVisualGalleryWork(work)) {
        setFocusWork(null);
        setLightboxWork(work);
        return;
      }
      setLightboxWork(null);
      setFocusWork(work);
    },
    [revokeExpandedCardUrl],
  );

  const focusList = activeTab === 'gallery' && filteredGalleryWorks.length > 0
    ? filteredGalleryWorks
    : allWorks;
  const focusIndex = focusWork ? focusList.findIndex((w) => w.id === focusWork.id) : -1;

  const handleStepFocus = useCallback(
    (delta: -1 | 1) => {
      if (focusIndex < 0 || focusList.length <= 1) return;
      const next = focusList[(focusIndex + delta + focusList.length) % focusList.length];
      if (next) handleOpenWork(next);
    },
    [focusIndex, focusList, handleOpenWork],
  );

  const handleExpandIdentityCard = useCallback(
    (payload: {
      pngBytes: Uint8Array;
      fingerprint: string;
      title: string;
      filename: string;
      edition: 'lid' | 'tag' | 'cipher';
    }) => {
      if (!data) return;
      revokeExpandedCardUrl();
      const copy = new Uint8Array(payload.pngBytes.byteLength);
      copy.set(payload.pngBytes);
      const url = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
      expandedCardUrlRef.current = url;
      setIdCardModalOpen(false);
      setFocusWork(null);
      setLightboxWork(null);
      const isPaperTag = payload.edition === 'tag';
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
        pixelated: payload.edition === 'cipher',
        deskTheme: isPaperTag ? 'light' : 'dark',
        note: data.imessage
          ? 'Apple Wallet identity card stamped with a permanent Contour Field key signature, matched to your paired iMessage agent.'
          : 'Apple Wallet identity card stamped with a permanent Contour Field key signature derived from this agent’s unique key.',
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
        stage: lightboxWork.origin,
        deskTheme: isDarkBackdropSvg(lightboxWork.svgSource) ? 'dark' : 'auto',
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
        stage: lightboxWork.origin,
        deskTheme: 'auto',
      };
    }
    return null;
  }, [lightboxCardItem, lightboxWork, data]);

  const gallerySiblingPages = useMemo<SketchbookBookNavItem[] | undefined>(() => {
    if (!lightboxWork || focusList.length <= 1) return undefined;
    return focusList.map((w, idx) => ({
      id: w.id,
      title: w.title,
      volume: w.sketchbook?.volume ?? 1,
      pageIndex: w.sketchbook?.pageIndex ?? idx + 1,
    }));
  }, [lightboxWork, focusList]);

  const handleCloseLightbox = useCallback(() => {
    setLightboxWork(null);
    setLightboxCardItem(null);
    revokeExpandedCardUrl();
  }, [revokeExpandedCardUrl]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const idx = Math.max(0, TAB_BAR_TABS.indexOf(activeTab === 'configure' ? 'room' : activeTab));
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % TAB_BAR_TABS.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + TAB_BAR_TABS.length) % TAB_BAR_TABS.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = TAB_BAR_TABS.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    setActiveTab(TAB_BAR_TABS[nextIdx]);
    const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > [role="tab"]');
    tabs[nextIdx]?.focus();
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

  const tabsMark = useSlidingMark<HTMLElement>(':scope > [role="tab"][aria-selected="true"]');
  const tabsNavRef = useRef<HTMLElement | null>(null);
  const setTabsNavRef = useCallback(
    (node: HTMLElement | null) => {
      tabsNavRef.current = node;
      tabsMark(node);
    },
    [tabsMark],
  );

  useEffect(() => {
    const nav = tabsNavRef.current;
    if (!nav) return;
    const selected = nav.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (selected && typeof selected.scrollIntoView === 'function') {
      selected.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
    }
  }, [activeTab, data?.id]);

  const roomLoading = loading && !data;
  const roomSkeleton = (
    <div className="poly-agent-room__skeleton" role="status" aria-label="Loading agent room">
      <SkeletonBar style={{ width: 180, height: 24 }} />
      <SkeletonBar style={{ width: '58%', height: 12 }} />
      <SkeletonBar style={{ width: '38%', height: 12 }} />
    </div>
  );

  if (!roomLoading && !data) {
    return (
      <div
        className="poly-agent-room"
        data-testid={loadError ? 'agent-room-error' : 'agent-room-missing'}
      >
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
              {loadError
                ? `Couldn’t load this room right now. ${loadError}`
                : `We couldn’t find a room for “${resolvedId}”.`}
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {loadError ? (
                <button
                  type="button"
                  className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill poly-agent-room__btn--primary"
                  onClick={() => setReloadToken((n) => n + 1)}
                >
                  Retry
                </button>
              ) : null}
              <button
                type="button"
                className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill"
                onClick={handleBackToRoster}
              >
                Back to agents
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const writingTotal = data ? data.counts.journal + data.counts.pages + data.counts.notes : 0;
  const statusLabel = isWorking
    ? 'Working'
    : data?.status === 'errored'
      ? 'Issue'
      : data?.status === 'off'
        ? 'Off'
        : 'Resting';

  const daysLabel = data ? `${data.livedDays} ${data.livedDays === 1 ? 'day' : 'days'}` : '';

  const notebookSections = data
    ? ([
        { id: 'journal', label: 'Journal', count: data.counts.journal },
        { id: 'pages', label: 'Pages', count: data.counts.pages },
        { id: 'notes', label: 'Notes', count: data.counts.notes },
      ] as const)
    : ([] as const);

  const showTurningStrength = hasDistinctStrengths(turningOverItems);
  const showBeliefStrength = hasDistinctStrengths(data?.beliefs ?? []);
  const showEngramStrength = hasDistinctStrengths(data?.topEngrams ?? []);

  const renderNotebookSeg = (extraClass?: string) => (
    <SegTrack
      aria-label="Notebook section"
      className={['poly-agent-room__nb-seg', extraClass].filter(Boolean).join(' ')}
    >
      {notebookSections.map((opt) => {
        const active = notebookTab === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            className="poly-seg-btn"
            onClick={() => handleSelectNotebookSection(opt.id)}
          >
            <span>{opt.label}</span>
            {opt.count > 0 ? (
              <span className="poly-agent-room__switch-count" data-luca-count="">
                {opt.count.toLocaleString('en-US')}
              </span>
            ) : null}
          </button>
        );
      })}
    </SegTrack>
  );

  const cardNode = data ? (
    <AgentIdentityCard
      mode="companion"
      agentId={data.imessage?.agent_id || data.id}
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
  ) : null;

  return (
    <div
      className="poly-agent-room"
      data-testid={roomLoading ? 'agent-room-loading' : 'agent-room-view'}
    >
      <div className="poly-agent-room__inner">
        <SkeletonReveal loading={roomLoading} fallback={roomSkeleton}>
          {data ? (
            <>
        {/* ── Compact Single-Row Masthead (keeps 85% of viewport for work) */}
        <header className="poly-agent-room__masthead">
          <div className="poly-agent-room__head-left">
            <span className="poly-agent-room__avatar">
              <AgentOrb residentKey={data.id} size={46} working={isWorking} />
            </span>
            <div className="poly-agent-room__head-meta">
              <h1 className="poly-agent-room__name t-own">{data.name}</h1>
              <p className="poly-agent-room__subline">
                {isWorking ? (
                  <span
                    className="poly-agent-room__status-dot poly-status-dot poly-status-dot--working"
                    data-state="working"
                    aria-hidden="true"
                  />
                ) : data.status === 'errored' ? (
                  <span
                    className="poly-agent-room__status-dot"
                    data-state="errored"
                    aria-hidden="true"
                  />
                ) : null}
                <span>{statusLabel}</span>
                <span className="poly-agent-room__dot-sep" aria-hidden="true">·</span>
                <span>{daysLabel}</span>
                <span className="poly-agent-room__dot-sep poly-agent-room__hide-xs" aria-hidden="true">·</span>
                <span className="poly-agent-room__hide-xs">{data.modelDisplay}</span>
                {data.imessage ? (
                  <>
                    <span className="poly-agent-room__dot-sep poly-agent-room__hide-xs" aria-hidden="true">·</span>
                    <span className="poly-agent-room__hide-xs">iMessage linked</span>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          <div className="poly-agent-room__head-actions">
            <button
              type="button"
              className="poly-agent-room__btn poly-agent-room__btn--pill poly-agent-room__action-btn poly-agent-room__mobile-card-bar"
              onClick={() => setIdCardModalOpen(true)}
            >
              <CreditCard size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>ID card</span>
            </button>
            <button
              type="button"
              className="poly-agent-room__btn poly-agent-room__btn--pill poly-agent-room__action-btn poly-agent-room__btn--split"
              data-active={split.enabled && !isPreview ? 'true' : undefined}
              onClick={handleOpenSplit}
            >
              <Columns2 size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>{split.enabled && !isPreview ? 'Close split' : 'Split'}</span>
            </button>
            <button
              type="button"
              className="poly-agent-room__btn poly-agent-room__btn--pill poly-agent-room__btn--primary poly-agent-room__cta"
              onClick={() => handleTalk()}
              data-testid="agent-room-talk-btn"
            >
              <span>Talk</span>
            </button>
            <button
              type="button"
              className="poly-agent-room__btn poly-agent-room__btn--icon poly-agent-room__btn--ghost poly-agent-room__action-btn poly-agent-room__btn--configure"
              data-active={activeTab === 'configure' ? 'true' : undefined}
              aria-label="Configure"
              title="Configure"
              onClick={() => setActiveTab(activeTab === 'configure' ? 'room' : 'configure')}
            >
              <Settings size={15} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* ── Clean Hairline Tabs ──────────────────────────────────────── */}
        <nav
          ref={setTabsNavRef}
          className="poly-agent-room__tabs"
          role="tablist"
          aria-label={`${data.name} sections`}
          onKeyDown={handleTabKeyDown}
        >
          {(
            [
              { id: 'room', label: 'Room' },
              { id: 'gallery', label: 'Gallery', count: allWorks.length },
              { id: 'writing', label: 'Notebook', count: writingTotal },
              { id: 'memory', label: 'Memory', count: data.counts.memories },
              ...FEATURE_AGENT_ROOM_TABS.map((t) => ({ id: t.id, label: t.label })),
            ] as Array<{ id: string; label: string; count?: number }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              className="poly-agent-room__tab"
              aria-selected={activeTab === t.id}
              tabIndex={activeTab === t.id || (activeTab === 'configure' && t.id === 'room') ? 0 : -1}
              data-testid={`room-tab-${t.id}`}
              onClick={() => setActiveTab(t.id)}
            >
              <span>{t.label}</span>
              {typeof t.count === 'number' && t.count > 0 ? (
                <span className="poly-agent-room__tab-count" data-luca-count="">
                  {t.count.toLocaleString('en-US')}
                </span>
              ) : null}
            </button>
          ))}
        </nav>

        {/* ── TAB: ROOM (Original 2-Column Balance, Calm Editorial Craft) ─ */}
        {activeTab === 'room' ? (
          <div className="poly-agent-room__spread">
            <div className="poly-agent-room__main">
              {currentAsk ? (
                <section
                  className="poly-agent-room__asking"
                  aria-label={`${data.name} left a question`}
                  data-testid="agent-room-asking"
                >
                  <div className="poly-agent-room__asking-eyebrow">
                    <span>
                      {data.name} left a question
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
                      className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill poly-agent-room__btn--primary poly-agent-room__cta"
                      onClick={() => handleTalk(`Re: "${currentAsk.question}" — `)}
                    >
                      Reply
                    </button>
                    <button
                      type="button"
                      className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill poly-agent-room__btn--ghost poly-agent-room__action-btn"
                      onClick={() => handleResolveCuriosityAsk(currentAsk.id, 'defer')}
                    >
                      Hold for later
                    </button>
                    <button
                      type="button"
                      className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill poly-agent-room__btn--ghost poly-agent-room__action-btn"
                      onClick={() => handleResolveCuriosityAsk(currentAsk.id, 'dismiss')}
                    >
                      Dismiss
                    </button>
                  </div>
                </section>
              ) : null}

              {data.bio || data.exploring ? (
                <section className="poly-agent-room__intro" aria-label="About">
                  {data.bio ? <p className="poly-agent-room__bio">{data.bio}</p> : null}
                  {data.exploring ? (
                    <p className="poly-agent-room__exploring t-own">
                      <span className="poly-agent-room__exploring-cue">Lately</span>
                      <span
                        className="poly-agent-room__dot-sep poly-agent-room__exploring-sep"
                        aria-hidden="true"
                      >
                        ·
                      </span>
                      <span>{data.exploring}</span>
                    </p>
                  ) : null}
                </section>
              ) : null}

              {/* Made by <Name> — crisp 3-up preview opening straight into Gallery / focus */}
              <section className="poly-agent-room__section" aria-label={`Made by ${data.name}`}>
                <div className="poly-agent-room__section-head">
                  <h2 className="poly-agent-room__section-title">Made by {data.name}</h2>
                  {allWorks.length > 0 ? (
                    <button
                      type="button"
                      className="poly-agent-room__see-all"
                      onClick={() => setActiveTab('gallery', 'all')}
                    >
                      <span>Open gallery</span>
                      <span className="poly-agent-room__tab-count" data-luca-count="">
                        {allWorks.length.toLocaleString('en-US')}
                      </span>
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

              {/* Notebook — open leaf right on the page + quick index underneath */}
              <section className="poly-agent-room__section" aria-label="Notebook">
                <div className="poly-agent-room__section-head poly-agent-room__section-head--notebook">
                  <h2 className="poly-agent-room__section-title poly-agent-room__nb-title">
                    Notebook
                  </h2>
                  {renderNotebookSeg('poly-agent-room__nb-switch')}
                  {writingTotal > 0 ? (
                    <button
                      type="button"
                      className="poly-agent-room__see-all poly-agent-room__nb-open"
                      onClick={() => setActiveTab('writing')}
                    >
                      <span>Full notebook</span>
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

              {/* Days — borderless handoff strip + clean hairline log */}
              <section className="poly-agent-room__section" aria-label="Recent days">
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
                        onClick={() => {
                          setDaysFilter(opt.id);
                          setShowAllDays(false);
                        }}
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
                  <>
                    <div className="poly-agent-room__days-list">
                      {groupedDays.map((group) => (
                        <div key={group.heading} className="poly-agent-room__day-group">
                          <h3 className="poly-agent-room__day-heading">{group.heading}</h3>
                          {group.items.map((ev) => {
                            const linkedWork = ev.targetWorkId
                              ? allWorks.find((w) => w.id === ev.targetWorkId)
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
                    {filteredDays.length > 6 ? (
                      <button
                        type="button"
                        className="poly-agent-room__see-all"
                        aria-expanded={showAllDays}
                        onClick={() => setShowAllDays((open) => !open)}
                      >
                        <span>
                          {showAllDays
                            ? 'Show fewer'
                            : `Show more (${filteredDays.length - 6} more)`}
                        </span>
                      </button>
                    ) : null}
                  </>
                )}
              </section>
            </div>

            {/* Right column inside Room only (never pushes down header or other tabs) */}
            <aside className="poly-agent-room__side" aria-label={`${data.name} identity and notes`}>
              <div className="poly-agent-room__side-card">{cardNode}</div>

              {turningOverItems.length > 0 ? (
                <section className="poly-agent-room__side-block" aria-label="Turning over">
                  <div className="poly-agent-room__side-head">
                    <h2 className="poly-agent-room__section-title">Turning over</h2>
                    <button
                      type="button"
                      className="poly-agent-room__see-all poly-agent-room__see-all--sm"
                      onClick={isPreview ? () => setActiveTab('memory') : handleOpenMemory}
                    >
                      <span>Memory</span>
                      <ArrowRight size={11.5} strokeWidth={1.6} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="poly-agent-room__side-thoughts">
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
                              show={showTurningStrength}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              <section className="poly-agent-room__side-block" aria-label="Details">
                {data.publicChannel?.latestPost ? (
                  <p className="poly-agent-room__epigraph t-own">
                    “{data.publicChannel.latestPost.text}”
                    <span className="poly-agent-room__epigraph-handle">
                      — @{data.publicChannel.handle}
                    </span>
                  </p>
                ) : null}

                <dl className="poly-agent-room__register">
                  <div className="poly-agent-room__reg-row">
                    <dt>Chats</dt>
                    <dd>{data.counts.chats.toLocaleString('en-US')}</dd>
                  </div>
                  <div className="poly-agent-room__reg-row">
                    <dt>Memories</dt>
                    <dd>{data.counts.memories.toLocaleString('en-US')}</dd>
                  </div>
                  {data.counts.routines > 0 ? (
                    <div className="poly-agent-room__reg-row">
                      <dt>Routines</dt>
                      <dd>{data.counts.routinesEnabled} active</dd>
                    </div>
                  ) : null}
                  <div className="poly-agent-room__reg-row">
                    <dt>iMessage</dt>
                    <dd>
                      {data.imessage ? (
                        <span>
                          Linked
                          {data.imessage.last_backup_at
                            ? ` · ${formatCompactAgo(data.imessage.last_backup_at)}`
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
                          <span>Pair</span>
                          <ArrowRight size={11} strokeWidth={1.6} aria-hidden="true" />
                        </button>
                      )}
                    </dd>
                  </div>
                </dl>

                <p className="poly-agent-room__privacy-note">
                  Private room. Everything here stays yours unless shared.
                </p>
              </section>
            </aside>
          </div>
        ) : null}

        {/* ── TAB: GALLERY (Wide Minimal Scrollable Grid + Focus Stage) ── */}
        {activeTab === 'gallery' ? (
          <section className="poly-agent-room__tab-page" aria-label="Gallery">
            <div className="poly-agent-room__gallery-bar">
              <div className="poly-agent-room__switch" role="group" aria-label="Filter gallery by type">
                {(
                  [
                    { id: 'all', label: 'All', count: allWorks.length },
                    { id: 'sketchbook', label: 'Visuals', count: artWorks.length },
                    { id: 'builds', label: 'Pages & builds', count: buildWorks.length },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="poly-agent-room__switch-btn"
                    aria-pressed={galleryKind === opt.id}
                    onClick={() => setGalleryKind(opt.id)}
                  >
                    <span>{opt.label}</span>
                    <span className="poly-agent-room__switch-count">{opt.count}</span>
                  </button>
                ))}
              </div>

              <div className="poly-agent-room__gallery-bar-right">
                {allWorks.length > 0 ? (
                  <div className="poly-agent-room__switch" role="group" aria-label="Filter gallery by origin">
                    {(
                      [
                        { id: 'all', label: 'Everything' },
                        { id: 'own', label: 'On their own' },
                        { id: 'with_you', label: 'For you' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="poly-agent-room__switch-btn poly-agent-room__switch-btn--subtle"
                        aria-pressed={galleryOrigin === opt.id}
                        onClick={() => setGalleryOrigin(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                <button
                  type="button"
                  className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill"
                  onClick={() => handleTalk('Make a new sketchbook study or visual piece for your gallery.')}
                >
                  <Plus size={12.5} strokeWidth={1.7} aria-hidden="true" />
                  <span>Ask to make</span>
                </button>
              </div>
            </div>

            {filteredGalleryWorks.length === 0 ? (
              <div className="poly-agent-room__empty">
                <p className="poly-agent-room__empty-text">
                  {allWorks.length === 0
                    ? `${data.name} hasn't placed anything in the gallery yet.`
                    : 'Nothing matches that filter yet.'}
                </p>
                {allWorks.length > 0 ? (
                  <button
                    type="button"
                    className="poly-agent-room__see-all"
                    onClick={() => {
                      setGalleryKind('all');
                      setGalleryOrigin('all');
                    }}
                  >
                    <span>Show all</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="poly-agent-room__see-all"
                    onClick={() => handleTalk('Draw a quiet sketchbook study for your room.')}
                  >
                    <span>Ask to draw</span>
                    <ArrowRight size={13} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                )}
              </div>
            ) : (
              <div className="poly-agent-room__gallery-grid" data-testid="agent-gallery-grid">
                {filteredGalleryWorks.map((work) => (
                  <WorkTile
                    key={work.id}
                    work={work}
                    onOpen={handleOpenWork}
                    variant="gallery"
                  />
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* ── TAB: NOTEBOOK (Immediate Two-Pane Reading Room, id: `writing`) */}
        {activeTab === 'writing' ? (
          <section className="poly-agent-room__tab-page" aria-label="Notebook">
            {activeNotebookEntries.length === 0 ? (
              <>
                <div className="poly-agent-room__gallery-bar">
                  {renderNotebookSeg()}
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
                  {renderNotebookSeg('poly-agent-room__nb-seg--rail')}

                  <div
                    className="poly-agent-room__reader-list"
                    role="listbox"
                    aria-label="Entries"
                    onKeyDown={(event) => {
                      if (activeNotebookEntries.length <= 1) return;
                      const currentIdx = Math.max(
                        0,
                        activeNotebookEntries.findIndex((e) => e.id === openNotebookEntry?.id),
                      );
                      let nextIdx = -1;
                      if (event.key === 'ArrowDown') nextIdx = (currentIdx + 1) % activeNotebookEntries.length;
                      else if (event.key === 'ArrowUp') nextIdx = (currentIdx - 1 + activeNotebookEntries.length) % activeNotebookEntries.length;
                      else if (event.key === 'Home') nextIdx = 0;
                      else if (event.key === 'End') nextIdx = activeNotebookEntries.length - 1;
                      if (nextIdx < 0) return;
                      event.preventDefault();
                      const nextEntry = activeNotebookEntries[nextIdx];
                      if (!nextEntry) return;
                      setSelectedEntryId(nextEntry.id);
                      const options = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]');
                      options[nextIdx]?.focus({ preventScroll: true });
                    }}
                  >
                    {activeNotebookEntries.map((entry) => {
                      const isActive = openNotebookEntry?.id === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          tabIndex={isActive ? 0 : -1}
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

        {/* ── TAB: MEMORY ──────────────────────────────────────────────── */}
        {activeTab === 'memory' ? (
          <section className="poly-agent-room__tab-page" aria-label="Memory snapshot">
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
              {!isPreview ? (
                <button
                  type="button"
                  className="poly-agent-room__btn poly-agent-room__btn--sm poly-agent-room__btn--pill poly-agent-room__stat-cta"
                  onClick={handleOpenMemory}
                >
                  <span>Open full memory</span>
                  <ArrowRight size={12.5} strokeWidth={1.6} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="poly-agent-room__memory-grid">
              <div className="poly-agent-room__memory-col">
                <h2 className="poly-agent-room__section-title">Turning over</h2>
                {data.beliefs.length === 0 ? (
                  <div className="poly-agent-room__empty">
                    <p className="poly-agent-room__empty-text">Nothing held in active reflection yet.</p>
                  </div>
                ) : (
                  <div className="poly-agent-room__side-thoughts">
                    {data.beliefs.map((b) => {
                      const domain = (b.domain || 'belief').toLowerCase();
                      return (
                        <div key={b.id} className="poly-agent-room__margin-item">
                          <p className="poly-agent-room__margin-text">{b.content}</p>
                          <div className="poly-agent-room__margin-foot">
                            <span className="poly-agent-room__margin-domain">{domain}</span>
                            <StrengthHairline
                              strength={b.strength}
                              label={`Weight ${Math.round(b.strength * 100)} percent`}
                              show={showBeliefStrength}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="poly-agent-room__memory-col">
                <h2 className="poly-agent-room__section-title">Strongest kept memories</h2>
                {data.topEngrams.length === 0 ? (
                  <div className="poly-agent-room__empty">
                    <p className="poly-agent-room__empty-text">No kept memories surfaced yet.</p>
                  </div>
                ) : (
                  <div className="poly-agent-room__side-thoughts">
                    {data.topEngrams.map((e) => {
                      const domain = (e.domain || 'memory').toLowerCase();
                      return (
                        <div key={e.id} className="poly-agent-room__margin-item">
                          <p className="poly-agent-room__margin-text">{e.content}</p>
                          <div className="poly-agent-room__margin-foot">
                            <span className="poly-agent-room__margin-domain">{domain}</span>
                            <StrengthHairline
                              strength={e.strength}
                              label={`Weight ${Math.round(e.strength * 100)} percent`}
                              show={showEngramStrength}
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
                <span
                  style={{
                    fontFamily: 'var(--font-mono-shell)',
                    fontSize: 'var(--text-meta)',
                    color: 'hsl(var(--mn-ink-faint))',
                  }}
                >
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
                  <div className="poly-agent-room__skeleton" role="status" aria-label="Loading settings">
                    <SkeletonBar style={{ width: 160, height: 18 }} />
                    <SkeletonBar style={{ width: '52%', height: 12 }} />
                  </div>
                }
              >
                <AgentDetail embedded agentId={data.id} />
              </Suspense>
            )}
          </section>
        ) : null}

        {FEATURE_AGENT_ROOM_TABS.map((slot) => {
          if (activeTab !== slot.id) return null;
          const SlotComponent = slot.component;
          return (
            <section
              key={slot.id}
              className="poly-agent-room__plugin-wrap"
              aria-label={slot.label}
              data-testid={`room-panel-${slot.id}`}
            >
              <Suspense
                fallback={
                  <div className="poly-agent-room__skeleton" role="status" aria-label={`Loading ${slot.label}`}>
                    <SkeletonBar style={{ width: 160, height: 18 }} />
                    <SkeletonBar style={{ width: '52%', height: 12 }} />
                  </div>
                }
              >
                <SlotComponent agentId={data.id} agentName={data.name} isPreview={isPreview} />
              </Suspense>
            </section>
          );
        })}
            </>
          ) : null}
        </SkeletonReveal>
      </div>

      {/* ── Narrow-Screen Interactive ID Card Modal ────────────────────── */}
      {data && idCardModalOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={idCardDialogRef}
              tabIndex={-1}
              className="poly-agent-room poly-agent-room--modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="poly-id-card-modal-title"
              onClick={(e) => {
                if (e.target === e.currentTarget) setIdCardModalOpen(false);
              }}
            >
              <div className="poly-agent-room__modal-sheet">
                <div className="poly-agent-room__modal-head">
                  <h2 id="poly-id-card-modal-title" className="poly-agent-room__modal-title t-own">{data.name}</h2>
                  <button
                    type="button"
                    className="poly-agent-room__modal-close"
                    aria-label="Close identity card"
                    onClick={() => setIdCardModalOpen(false)}
                  >
                    <X size={14} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                </div>
                {cardNode}
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* ── Full-Focus Artifact Stage (pages, verse, code, diagrams) ───── */}
      {data && focusWork && typeof document !== 'undefined' ? (
        <ArtifactFocusStage
          work={focusWork}
          agentName={data.name}
          index={Math.max(0, focusIndex)}
          total={focusList.length}
          canOpenCanvas={Boolean(focusWork.artifactId && !isPreview)}
          onClose={() => setFocusWork(null)}
          onPrev={focusList.length > 1 ? () => handleStepFocus(-1) : undefined}
          onNext={focusList.length > 1 ? () => handleStepFocus(1) : undefined}
          onOpenCanvas={
            focusWork.artifactId && !isPreview
              ? () => {
                  const id = focusWork.artifactId!;
                  setFocusWork(null);
                  navigate(`/canvas/${encodeURIComponent(id)}`);
                }
              : undefined
          }
          onTalkAbout={() => {
            const title = focusWork.title;
            setFocusWork(null);
            handleTalk(`About “${title}”: `);
          }}
        />
      ) : null}

      {/* ── Sketchbook & Visual Artwork Replay Lightbox ────────────────── */}
      <SketchbookLightbox
        open={Boolean(lightboxItem)}
        item={lightboxItem}
        onClose={handleCloseLightbox}
        bookPages={lightboxCardItem ? undefined : gallerySiblingPages}
        onSelectPage={(pageId) => {
          const next = allWorks.find((w) => w.id === pageId);
          if (next) handleOpenWork(next);
        }}
        onSelectRef={(ref) => {
          if (!ref.id) return;
          const target = allWorks.find((w) => w.id === ref.id);
          if (target) handleOpenWork(target);
        }}
        chatTitle={data ? `Talk with ${data.name}` : 'Studio chat'}
        chatSlot={
          data && lightboxWork ? (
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
