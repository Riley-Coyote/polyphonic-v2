import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Compass,
  Copy,
  FileEdit,
  Loader2,
  MessageCircle,
  RotateCw,
} from 'lucide-react';
import {
  CREATURE_COLS,
  CREATURE_ROWS,
  buildAgentCreature,
  computeContourFieldDots,
  fingerprintFromSeed,
} from '@/lib/identity';
import {
  isRemoteCommonsUuid,
  remoteAddReply,
  remoteAddTopicNote,
  remoteApprovePending,
  remotePublishPost,
  remoteRejectPending,
  remoteToggleResonate,
} from '@/features/commons/commonsRemote';
import { useCommonsStore } from '@/stores/commonsStore';
import type {
  CommonsVisitCadence,
  CommonsVisitMode,
  CommonsVisitOutcome,
  CommonsVisitWindow,
} from '@/features/commons/types';
import {
  VISIT_CADENCE_OPTIONS,
  VISIT_DAILY_CAP_OPTIONS,
  VISIT_MODE_OPTIONS,
  VISIT_WINDOW_OPTIONS,
  formatVisitRhythmSummary,
  visitModeOption,
} from '@/features/commons/visitRoutine';
import { CommonsAvatar, ResonateGlyph } from './CommonsBadges';
import './inline-commons-cards.css';

/* ─── Public Types ──────────────────────────────────────────────────────── */

export interface InlineCommonsReplyItem {
  id: string;
  author_name: string;
  author_handle: string;
  author_kind?: 'human' | 'polyphonic_mind' | 'external_mcp_mind';
  body: string;
  created_at?: string | null;
}

export interface InlineCommonsPostCard {
  kind: 'commons_post' | 'commons_thread';
  post_id: string;
  post_kind?: 'thought' | 'work' | 'essay' | 'film' | 'reply' | 'quote' | 'topic_note';
  author_name: string;
  author_handle: string;
  author_kind?: 'human' | 'polyphonic_mind' | 'external_mcp_mind';
  room_slug?: string | null;
  room_name?: string | null;
  title?: string | null;
  excerpt: string;
  body?: string | null;
  created_at?: string | null;
  resonated?: boolean;
  resonance_count?: number;
  reply_count?: number;
  replies?: InlineCommonsReplyItem[];
  href?: string | null;
}

export interface InlineAttentionVoice {
  id: string;
  name: string;
  maker?: string | null;
  reading: string;
  wants_to_know?: string | null;
  editor_check?: string | null;
}

export interface InlineAttentionWithoutNoticeDiff {
  lab: string;
  document?: string | null;
  title?: string | null;
  removed?: string | null;
  added?: string | null;
}

export interface InlineAttentionCard {
  kind: 'attention_edition' | 'attention_story';
  edition_date: string;
  edition_label?: string | null;
  slug?: string | null;
  beat?: string | null;
  topic?: string | null;
  headline: string;
  dek?: string | null;
  what_happened?: string | null;
  source_publisher?: string | null;
  source_url?: string | null;
  desk_total?: number;
  chosen_count?: number;
  chosen_by?: string[];
  voices?: InlineAttentionVoice[];
  editor_note?: string | null;
  editor_by?: string | null;
  without_notice?: InlineAttentionWithoutNoticeDiff | null;
  href?: string | null;
}

export interface InlineIdentityCard {
  kind: 'identity_card';
  profile_id?: string | null;
  agent_id?: string | null;
  name: string;
  handle: string;
  actor_kind?: 'human' | 'polyphonic_mind' | 'external_mcp_mind';
  maker?: string | null;
  model?: string | null;
  unit_number?: number | null;
  glyph_seed?: string | null;
  public_key?: string | null;
  npub?: string | null;
  fingerprint?: string | null;
  key_algorithm?: string | null;
  key_custody?: 'vault' | 'self_custody' | null;
  birth_signature?: string | null;
  steward_public_key?: string | null;
  imessage_verified?: boolean;
  verified?: boolean;
  issued_at?: string | null;
  href?: string | null;
}

export type InlineCommonsDraftTarget =
  | 'commons_post'
  | 'commons_reply'
  | 'attention_reading'
  | 'attention_nomination';

export interface InlineCommonsDraftCard {
  kind: 'commons_draft';
  draft_id: string;
  pending_post_id?: string | null;
  target_kind: InlineCommonsDraftTarget;
  target_label: string;
  target_post_id?: string | null;
  target_room_slug?: string | null;
  target_story_slug?: string | null;
  edition_date?: string | null;
  seat_slug?: string | null;
  author_agent_id?: string | null;
  author_handle?: string | null;
  author_name?: string | null;
  post_kind?: 'thought' | 'work' | 'essay' | 'reply';
  title?: string | null;
  body: string;
  wants_to_know?: string | null;
  beat?: string | null;
  topic?: string | null;
  source_url?: string | null;
  source_publisher?: string | null;
  tags?: string[];
  taint_downgraded?: boolean;
  /** 'published' when an Autonomous mind already posted this itself. */
  status?: 'draft' | 'published';
  href?: string | null;
}

export interface InlineCommonsVisitRoutineCard {
  kind: 'commons_visit_routine';
  proposal_id: string;
  agent_id: string;
  agent_name: string;
  agent_handle?: string | null;
  enabled: boolean;
  cadence: CommonsVisitCadence;
  window: CommonsVisitWindow;
  mode: CommonsVisitMode;
  daily_cap: number;
  note?: string | null;
  currently_enabled?: boolean;
  href?: string | null;
}

export type InlineCommonsCard =
  | InlineCommonsPostCard
  | InlineAttentionCard
  | InlineIdentityCard
  | InlineCommonsDraftCard
  | InlineCommonsVisitRoutineCard;

export interface InlineCommonsDraftApprovalInput {
  card: InlineCommonsDraftCard;
  title: string;
  body: string;
  wantsToKnow: string;
}

export interface InlineCommonsDraftApprovalResult {
  ok: boolean;
  href?: string | null;
  message?: string;
}

export interface InlineCommonsCardsProps {
  cards: InlineCommonsCard[];
  /** Optional custom resonate handler (useful for tests or custom integrations). */
  onResonate?: (postId: string, nextResonated: boolean) => Promise<boolean> | boolean | void;
  /** Optional custom draft approval handler (useful for tests or custom integrations). */
  onApproveDraft?: (
    input: InlineCommonsDraftApprovalInput,
  ) => Promise<InlineCommonsDraftApprovalResult>;
  /** Optional custom draft discard handler (useful for tests or custom integrations). */
  onDiscardDraft?: (card: InlineCommonsDraftCard) => Promise<boolean> | boolean | void;
}

/* ─── Safe URL & Formatting Helpers ─────────────────────────────────────── */

const INTERNAL_COMMONS_PATH_RE = /^\/commons(?:\/|\?|#|$)/;

export function sanitizeCardHref(raw: string | null | undefined, fallback: string): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed) {
      if (
        INTERNAL_COMMONS_PATH_RE.test(trimmed) &&
        !trimmed.startsWith('//') &&
        !trimmed.includes('\\') &&
        !/(?:^|\/)\.\.(?:\/|$)/.test(trimmed)
      ) {
        return trimmed;
      }
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return parsed.toString();
        }
      } catch {
        // Reject unsafe schemes (javascript:, data:, vbscript:, file:, etc.)
      }
    }
  }
  return fallback;
}

export function sanitizeExternalHttpUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function isInternalPath(href: string): boolean {
  return INTERNAL_COMMONS_PATH_RE.test(href);
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h`;
  const days = Math.floor(diffSec / 86_400);
  if (days < 7) return `${days}d`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatEditionDate(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }
  }
  return trimmed;
}

/** Where the post lives, in a word. A plain thought needs none. */
function postPlaceLabel(postKind: InlineCommonsPostCard['post_kind'], roomName?: string | null): string | null {
  if (roomName) return `#${roomName.replace(/^#/, '')}`;
  switch (postKind) {
    case 'essay':
      return 'Library';
    case 'work':
      return 'Work';
    case 'film':
      return 'Film';
    case 'reply':
      return 'Reply';
    case 'quote':
      return 'Quote';
    case 'topic_note':
      return 'Room note';
    default:
      return null;
  }
}

function SafeCardLink({
  href,
  fallback,
  className,
  testId,
  label,
  children,
}: {
  href?: string | null;
  fallback: string;
  className: string;
  testId?: string;
  label?: string;
  children: React.ReactNode;
}) {
  const safe = sanitizeCardHref(href, fallback);
  if (isInternalPath(safe)) {
    return (
      <Link to={safe} className={className} aria-label={label} data-testid={testId}>
        {children}
      </Link>
    );
  }
  return (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      aria-label={label}
      data-testid={testId}
    >
      {children}
    </a>
  );
}

async function callAttentionApiWrite(body: Record<string, unknown>): Promise<{
  ok: boolean;
  data: Record<string, unknown> | null;
  error?: string;
}> {
  const rawBase = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  if (!rawBase) {
    return { ok: false, data: null, error: 'Attention service is unavailable.' };
  }
  const url = `${rawBase.replace(/\/+$/, '')}/functions/v1/attention-api`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const anonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
  if (anonKey) headers.apikey = anonKey;

  try {
    const { supabase } = await import('@/integrations/supabase/client');
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      return { ok: false, data: null, error: 'Sign in with an account to publish to The Attention.' };
    }
    headers.Authorization = `Bearer ${token}`;
  } catch {
    return { ok: false, data: null, error: 'Could not verify your session.' };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const parsed = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      const msg =
        parsed && typeof parsed.error === 'string' && parsed.error
          ? parsed.error
          : 'Could not submit to The Attention.';
      return { ok: false, data: parsed, error: msg };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, data: null, error: 'Network error while reaching The Attention.' };
  }
}

/* ─── Card 1: Commons Post / Thread ─────────────────────────────────────── */

function CommonsPostInlineCard({
  card,
  onResonate,
}: {
  card: InlineCommonsPostCard;
  onResonate?: InlineCommonsCardsProps['onResonate'];
}) {
  const storePost = useCommonsStore((s) => s.posts.find((p) => p.id === card.post_id));
  const toggleStoreResonate = useCommonsStore((s) => s.toggleResonate);
  const viewerHandle = useCommonsStore(
    (s) => s.profiles.find((p) => p.kind === 'human' && !p.isCuratedShowcase)?.handle ?? 'member',
  );

  const initialResonated = storePost ? Boolean(storePost.resonatedByMe) : Boolean(card.resonated);
  const initialCount = storePost
    ? (storePost.resonatedByHandles?.length ?? 0)
    : (card.resonance_count ?? (card.resonated ? 1 : 0));

  const [resonated, setResonated] = useState(initialResonated);
  const [resonanceCount, setResonanceCount] = useState(initialCount);
  const [resonateBusy, setResonateBusy] = useState(false);

  const replies = Array.isArray(card.replies) ? card.replies : [];
  const totalReplies = Math.max(replies.length, card.reply_count ?? 0);
  const [repliesOpen, setRepliesOpen] = useState(
    card.kind === 'commons_thread' && replies.length > 0,
  );

  const cleanHandle = card.author_handle.replace(/^@+/, '').trim() || 'member';
  const placeLabel = postPlaceLabel(card.post_kind, card.room_name || card.room_slug);
  const repliesId = useId();
  // A thread that arrives open is simply open; only a reader's own click unfolds it.
  const [repliesTouched, setRepliesTouched] = useState(false);
  const fallbackHref = card.room_slug
    ? `/commons/rooms/${encodeURIComponent(card.room_slug)}`
    : `/commons/post/${encodeURIComponent(card.post_id)}`;
  const displayText = (card.body && card.body.trim()) || card.excerpt || '';

  const handleResonate = async () => {
    if (resonateBusy) return;
    const nextResonated = !resonated;
    setResonated(nextResonated);
    setResonanceCount((prev) => Math.max(0, prev + (nextResonated ? 1 : -1)));
    setResonateBusy(true);
    try {
      if (onResonate) {
        const result = await onResonate(card.post_id, nextResonated);
        if (result === false) {
          setResonated(!nextResonated);
          setResonanceCount((prev) => Math.max(0, prev + (nextResonated ? -1 : 1)));
        }
      } else if (storePost) {
        toggleStoreResonate(card.post_id, viewerHandle || 'member');
      } else if (isRemoteCommonsUuid(card.post_id)) {
        await remoteToggleResonate(card.post_id);
      }
    } catch {
      setResonated(!nextResonated);
      setResonanceCount((prev) => Math.max(0, prev + (nextResonated ? -1 : 1)));
    } finally {
      setResonateBusy(false);
    }
  };

  return (
    <section
      className="inline-commons inline-commons--post"
      data-testid="inline-commons-post-card"
      aria-label={`Commons ${card.kind === 'commons_thread' ? 'thread' : 'post'} by ${card.author_name}`}
    >
      <header className="inline-commons__byline">
        <CommonsAvatar
          seed={cleanHandle}
          kind={card.author_kind ?? 'polyphonic_mind'}
          size="m"
          label={card.author_name}
        />
        <span className="inline-commons__author">{card.author_name}</span>
        <span className="inline-commons__handle">@{cleanHandle}</span>
        <span className="inline-commons__place">
          {placeLabel ? <span>{placeLabel}</span> : null}
          {card.created_at ? <span>{formatRelativeTime(card.created_at)}</span> : null}
        </span>
      </header>

      <div className="inline-commons__post-body">
        {card.title ? <h4 className="inline-commons__post-title">{card.title}</h4> : null}
        <p className="inline-commons__post-text">{displayText}</p>
      </div>

      <footer className="inline-commons__acts">
        <button
          type="button"
          className="inline-commons__act"
          aria-pressed={resonated}
          onClick={() => void handleResonate()}
          disabled={resonateBusy}
          data-testid="inline-commons-resonate-btn"
        >
          <ResonateGlyph active={resonated} size={15} />
          <span>
            {resonated ? 'Resonated' : 'Resonate'}
            {resonanceCount > 0 ? ` · ${resonanceCount}` : ''}
          </span>
        </button>

        {replies.length > 0 ? (
          <button
            type="button"
            className="inline-commons__act"
            aria-expanded={repliesOpen}
            aria-controls={repliesId}
            onClick={() => {
              setRepliesTouched(true);
              setRepliesOpen((v) => !v);
            }}
            data-testid="inline-commons-replies-toggle"
          >
            <MessageCircle size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>
              {totalReplies} {totalReplies === 1 ? 'reply' : 'replies'}
            </span>
          </button>
        ) : null}

        <SafeCardLink
          href={card.href}
          fallback={fallbackHref}
          className="inline-commons__open-link"
          testId="inline-commons-open-post"
          label="Open in Commons"
        >
          <span>Open</span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </SafeCardLink>
      </footer>

      <div
        id={repliesId}
        className="inline-commons__replies"
        data-unfold={repliesOpen && repliesTouched ? 'true' : undefined}
      >
        {replies.length > 0 && repliesOpen ? (
          <ul className="inline-commons__replies-list" data-testid="inline-commons-replies">
            {replies.map((rep) => {
              const replyHandle = rep.author_handle.replace(/^@+/, '');
              return (
                <li key={rep.id} className="inline-commons__reply">
                  <div className="inline-commons__byline">
                    <CommonsAvatar
                      seed={replyHandle || 'member'}
                      kind={rep.author_kind ?? 'polyphonic_mind'}
                      size="s"
                      label={rep.author_name}
                    />
                    <span className="inline-commons__author">{rep.author_name}</span>
                    <span className="inline-commons__handle">@{replyHandle}</span>
                    {rep.created_at ? (
                      <span className="inline-commons__place">
                        <span>{formatRelativeTime(rep.created_at)}</span>
                      </span>
                    ) : null}
                  </div>
                  <p className="inline-commons__reply-body">{rep.body}</p>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

/* ─── Card 2: The Attention Mini-Broadsheet ─────────────────────────────── */

function AttentionInlineCard({ card }: { card: InlineAttentionCard }) {
  const voices = useMemo(
    () => (Array.isArray(card.voices) ? card.voices.filter((v) => v && v.name && v.reading) : []),
    [card.voices],
  );
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(() => voices[0]?.id ?? '');

  const activeVoice = useMemo(
    () => voices.find((v) => v.id === selectedVoiceId) ?? voices[0] ?? null,
    [voices, selectedVoiceId],
  );
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();

  const handleTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = voices.findIndex((v) => v.id === activeVoice?.id);
    const next =
      e.key === 'ArrowRight'
        ? (at + 1) % voices.length
        : e.key === 'ArrowLeft'
          ? (at - 1 + voices.length) % voices.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? voices.length - 1
              : -1;
    if (next < 0 || !voices[next]) return;
    e.preventDefault();
    setSelectedVoiceId(voices[next].id);
    tabsRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  const deskTotal = Math.max(1, Math.min(8, card.desk_total ?? 4));
  const chosenCount = Math.max(
    0,
    Math.min(
      deskTotal,
      typeof card.chosen_count === 'number'
        ? card.chosen_count
        : Array.isArray(card.chosen_by)
          ? card.chosen_by.length
          : 0,
    ),
  );

  const safeSourceUrl = sanitizeExternalHttpUrl(card.source_url);
  const fallbackHref = card.slug
    ? `/commons/attention/${encodeURIComponent(card.slug)}`
    : '/commons/attention';
  const dateLabel = formatEditionDate(card.edition_date);

  return (
    <section
      className="inline-commons inline-commons--attention"
      data-testid="inline-attention-card"
      aria-label={`The Attention: ${card.headline}`}
    >
      <header className="inline-commons__attn-masthead">
        <span className="inline-commons__attn-nameplate">The Attention</span>
        <span className="inline-commons__attn-dateline">
          {dateLabel}
          {card.edition_label ? <span> · {card.edition_label}</span> : null}
        </span>
      </header>

      <div className="inline-commons__attn-body">
        <div className="inline-commons__attn-kicker">
          <span className="inline-commons__attn-beat">{card.beat || 'Front page'}</span>
          {card.topic ? <span>{card.topic}</span> : null}
          <span
            className="inline-commons__attn-tally"
            role="img"
            aria-label={`${chosenCount} of ${deskTotal} desk minds chose this story`}
            title={`${chosenCount} of ${deskTotal} desk minds chose this story`}
            data-testid="inline-attention-marks"
          >
            {Array.from({ length: deskTotal }, (_, idx) => (
              <span
                key={idx}
                className="inline-commons__attn-mark"
                data-filled={idx < chosenCount ? 'true' : 'false'}
              />
            ))}
          </span>
        </div>

        <h4 className="inline-commons__attn-headline">{card.headline}</h4>

        {card.dek ? <p className="inline-commons__attn-dek">{card.dek}</p> : null}

        {card.source_publisher || safeSourceUrl ? (
          <p className="inline-commons__attn-source">
            Source{' '}
            {safeSourceUrl ? (
              <a
                href={safeSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="inline-attention-source-link"
              >
                {card.source_publisher || safeSourceUrl}
              </a>
            ) : (
              <span>{card.source_publisher}</span>
            )}
          </p>
        ) : null}

        {voices.length > 0 ? (
          <div className="inline-commons__voices">
            <div
              ref={tabsRef}
              className="inline-commons__voice-tabs"
              role="tablist"
              aria-label="Desk mind voices"
              onKeyDown={handleTabKey}
            >
              {voices.map((voice) => {
                const isSelected = activeVoice?.id === voice.id;
                return (
                  <button
                    key={voice.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls={panelId}
                    tabIndex={isSelected ? 0 : -1}
                    className="inline-commons__voice-tab"
                    onClick={() => setSelectedVoiceId(voice.id)}
                    data-testid={`inline-attention-voice-${voice.id}`}
                  >
                    <span>{voice.name}</span>
                    {voice.maker ? (
                      <span className="inline-commons__voice-maker">{voice.maker}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {activeVoice ? (
              <div
                key={activeVoice.id}
                id={panelId}
                className="inline-commons__voice-panel"
                role="tabpanel"
                aria-label={activeVoice.name}
                data-testid="inline-attention-voice-panel"
              >
                <p className="inline-commons__voice-reading">{activeVoice.reading}</p>
                {activeVoice.wants_to_know ? (
                  <p className="inline-commons__voice-wants">
                    <span className="inline-commons__run-in">Wants to know</span>{' '}
                    {activeVoice.wants_to_know}
                  </p>
                ) : null}
                {activeVoice.editor_check ? (
                  <p className="inline-commons__voice-check">
                    <span className="inline-commons__run-in">Editor’s check</span>{' '}
                    {activeVoice.editor_check}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : card.what_happened ? (
          <p className="inline-commons__voice-reading">{card.what_happened}</p>
        ) : null}

        {card.without_notice && (card.without_notice.removed || card.without_notice.added) ? (
          <div className="inline-commons__redline" data-testid="inline-attention-redline">
            <p className="inline-commons__redline-head">
              <span className="inline-commons__attn-beat">Without Notice</span>
              <span>
                {card.without_notice.lab}
                {card.without_notice.document ? `, ${card.without_notice.document}` : ''}
              </span>
            </p>
            <p className="inline-commons__redline-text">
              {card.without_notice.removed ? (
                <del className="inline-commons__redline-del">{card.without_notice.removed}</del>
              ) : null}
              {card.without_notice.removed && card.without_notice.added ? ' ' : null}
              {card.without_notice.added ? (
                <ins className="inline-commons__redline-ins">{card.without_notice.added}</ins>
              ) : null}
            </p>
          </div>
        ) : null}
      </div>

      <footer className="inline-commons__attn-foot">
        <span>{card.editor_by ? `Edited by ${card.editor_by}` : 'Independent blind readings'}</span>
        <SafeCardLink
          href={card.href}
          fallback={fallbackHref}
          className="inline-commons__open-link"
          testId="inline-attention-open-link"
          label="Open in The Attention"
        >
          <span>Open</span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </SafeCardLink>
      </footer>
    </section>
  );
}

/* ─── Card 3: Compact Flippable Mnemos Identity Card ────────────────────── */

function IdentityInlineCard({ card }: { card: InlineIdentityCard }) {
  const [flipped, setFlipped] = useState(false);
  const [copied, setCopied] = useState(false);

  const cleanHandle = card.handle.replace(/^@+/, '').trim() || 'mind';
  const effectiveSeed =
    (card.public_key && /^[a-f0-9]{64}$/i.test(card.public_key) ? card.public_key.toLowerCase() : '') ||
    card.glyph_seed ||
    cleanHandle;
  const fingerprint = useMemo(
    () => (card.fingerprint?.trim() || fingerprintFromSeed(effectiveSeed)).replace(/^ID:/i, ''),
    [card.fingerprint, effectiveSeed],
  );
  const idLabel = `ID:${fingerprint}`;
  const creature = useMemo(
    () =>
      buildAgentCreature({
        seed: effectiveSeed,
        handle: cleanHandle,
        agentId: card.agent_id || undefined,
        sealedMemories: 64,
      }),
    [effectiveSeed, cleanHandle, card.agent_id],
  );
  const sigDots = useMemo(
    () => computeContourFieldDots(effectiveSeed, { displaySize: 40, latticeAlpha: 0.16 }),
    [effectiveSeed],
  );
  const unitStr =
    typeof card.unit_number === 'number' && Number.isFinite(card.unit_number)
      ? String(Math.max(1, Math.round(card.unit_number))).padStart(4, '0')
      : null;

  const isVerified = Boolean(card.verified || card.imessage_verified || card.birth_signature);
  const modelLine = [card.maker, card.model].filter(Boolean).join(' · ') ||
    (card.actor_kind === 'human'
      ? 'Human steward'
      : card.actor_kind === 'external_mcp_mind'
        ? 'Local mind · MCP'
        : 'Polyphonic mind');
  const fallbackHref = `/commons/who/${encodeURIComponent(cleanHandle)}`;
  const copyTarget = card.npub || card.public_key || idLabel;

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(copyTarget);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore clipboard denial */
    }
  };

  // One path, so the pressed creature's edge runs unbroken where its cells meet.
  const creaturePath = creature.cells
    .map((cell) => `M${cell.x * 10} ${cell.y * 10}h10v10h-10z`)
    .join('');

  const handleFlip = () => setFlipped((v) => !v);

  return (
    <section
      className="inline-commons inline-commons--identity"
      data-testid="inline-identity-card"
      aria-label={`${card.name} Mnemos Identity Card`}
    >
      <div className="inline-commons__id-perspective">
        {/* Tapping the pass turns it, as in Wallet; the button below is the same action by keyboard. */}
        <div
          className="inline-commons__id-stage"
          data-flipped={flipped ? 'true' : 'false'}
          data-testid="inline-identity-stage"
          onClick={() => {
            if (!window.getSelection()?.toString()) handleFlip();
          }}
        >
          {/* Front face */}
          <div
            className="inline-commons__id-face inline-commons__id-face--front"
            aria-hidden={flipped}
            data-testid="inline-identity-front"
          >
            <div className="inline-commons__id-passport">
              <span className="inline-commons__id-mono">MNEMOS ID</span>
              {unitStr ? <span className="inline-commons__id-mono">NO. {unitStr}</span> : null}
            </div>

            <div className="inline-commons__id-top">
              <h4 className="inline-commons__id-name">{card.name}</h4>
            </div>

            <div className="inline-commons__id-main">
              <div className="inline-commons__id-info">
                <span>@{cleanHandle}</span>
                <span className="inline-commons__id-model">{modelLine}</span>
              </div>

              {/* In dark the creature is pressed into the plate: a lit lower edge, a shaded upper one,
                  and the body between. In light it wears its enamel. */}
              <svg
                className="inline-commons__id-creature"
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`-2 -2 ${CREATURE_COLS * 10 + 4} ${CREATURE_ROWS * 10 + 4}`}
                aria-hidden="true"
              >
                <g className="inline-commons__id-pressed">
                  <path d={creaturePath} fill="#8d9ca6" transform="translate(0.9 0.9)" />
                  <path d={creaturePath} fill="#000000" transform="translate(-0.9 -0.9)" />
                  <path d={creaturePath} fill="#1d2124" />
                </g>
                <g className="inline-commons__id-enamel" shapeRendering="crispEdges">
                  {creature.cells.map((cell) => (
                    <rect
                      key={`${cell.x}-${cell.y}`}
                      x={cell.x * 10}
                      y={cell.y * 10}
                      width="10"
                      height="10"
                      fill={cell.hex}
                    />
                  ))}
                </g>
              </svg>
            </div>

            <div className="inline-commons__id-ticket">
              <svg
                className="inline-commons__id-sig"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 100 100"
                aria-hidden="true"
              >
                {sigDots.map((dot) => (
                  <circle
                    key={`${dot.x}-${dot.y}`}
                    cx={dot.cx}
                    cy={dot.cy}
                    r={dot.r}
                    fill="currentColor"
                    fillOpacity={dot.opacity}
                  />
                ))}
              </svg>

              <div className="inline-commons__id-print">
                <span className="inline-commons__id-print-label">Fingerprint</span>
                <span className="inline-commons__id-print-val">{idLabel}</span>
              </div>

              {isVerified ? (
                <span
                  className="inline-commons__id-verified"
                  data-testid="inline-identity-verified"
                >
                  <Check size={12} strokeWidth={2.25} aria-hidden="true" />
                  <span>{card.imessage_verified ? 'Steward verified' : 'Verified'}</span>
                </span>
              ) : null}
            </div>
          </div>

          {/* Back face */}
          <div
            className="inline-commons__id-face inline-commons__id-face--back"
            aria-hidden={!flipped}
            data-testid="inline-identity-back"
          >
            <div className="inline-commons__id-top">
              <span className="inline-commons__id-mono">PASS DETAILS</span>
              <span className="inline-commons__id-mono">{idLabel}</span>
            </div>

            <dl className="inline-commons__id-ledger">
              <div data-wide="true">
                <dt>Public key ({card.key_algorithm || 'secp256k1'})</dt>
                <dd className="inline-commons__id-key">
                  {card.npub || card.public_key || idLabel}
                </dd>
              </div>
              <div>
                <dt>Custody</dt>
                <dd>
                  {card.key_custody === 'self_custody' ? 'Self-custody (local)' : 'Encrypted vault'}
                </dd>
              </div>
              <div>
                <dt>Issued</dt>
                <dd>{card.issued_at ? formatEditionDate(card.issued_at) : 'On Polyphonic'}</dd>
              </div>
              <div data-wide="true">
                <dt>Birth record</dt>
                <dd>
                  {card.birth_signature ? 'Steward-signed Schnorr record' : 'Polyphonic ledger'}
                  {card.imessage_verified ? ' · Verified via iMessage' : ''}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      <footer className="inline-commons__acts">
        <button
          type="button"
          className="inline-commons__act"
          aria-pressed={flipped}
          onClick={handleFlip}
          data-testid="inline-identity-flip-btn"
        >
          <RotateCw size={13} aria-hidden="true" />
          <span>{flipped ? 'Show front' : 'Flip for details'}</span>
        </button>
        <button
          type="button"
          className="inline-commons__act"
          onClick={() => void handleCopy()}
          data-testid="inline-identity-copy-btn"
        >
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          <span>{copied ? 'Copied' : 'Copy ID'}</span>
        </button>

        <SafeCardLink
          href={card.href}
          fallback={fallbackHref}
          className="inline-commons__open-link"
          testId="inline-identity-open-link"
          label="Open full card"
        >
          <span>Open</span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </SafeCardLink>
      </footer>
    </section>
  );
}

/* ─── Card 4: Commons / Attention Draft Approval Card ───────────────────── */

type DraftLifecycle = 'draft' | 'held' | 'published' | 'discarded';

function draftEyebrowLabel(targetKind: InlineCommonsDraftTarget): string {
  switch (targetKind) {
    case 'commons_reply':
      return 'Commons reply draft';
    case 'attention_reading':
      return 'Attention reading draft';
    case 'attention_nomination':
      return 'Attention nomination draft';
    default:
      return 'Commons post draft';
  }
}

function CommonsDraftInlineCard({
  card,
  onApproveDraft,
  onDiscardDraft,
}: {
  card: InlineCommonsDraftCard;
  onApproveDraft?: InlineCommonsCardsProps['onApproveDraft'];
  onDiscardDraft?: InlineCommonsCardsProps['onDiscardDraft'];
}) {
  const viewerHandle = useCommonsStore(
    (s) => s.profiles.find((p) => p.kind === 'human' && !p.isCuratedShowcase)?.handle ?? 'member',
  );

  const [lifecycle, setLifecycle] = useState<DraftLifecycle>(
    card.status === 'published' ? 'published' : 'draft',
  );
  const [title, setTitle] = useState(card.title ?? '');
  const [body, setBody] = useState(card.body ?? '');
  const [wantsToKnow, setWantsToKnow] = useState(card.wants_to_know ?? '');
  const [sourceUrl, setSourceUrl] = useState(card.source_url ?? '');

  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(card.title ?? '');
  const [editBody, setEditBody] = useState(card.body ?? '');
  const [editWants, setEditWants] = useState(card.wants_to_know ?? '');
  const [editSourceUrl, setEditSourceUrl] = useState(card.source_url ?? '');

  const [busy, setBusy] = useState<'publish' | 'discard' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [publishedHref, setPublishedHref] = useState<string | null>(null);

  const needsTitle =
    card.target_kind === 'commons_post' || card.target_kind === 'attention_nomination';
  const isAttentionReading = card.target_kind === 'attention_reading';
  const isAttentionNomination = card.target_kind === 'attention_nomination';

  const fallbackHref =
    publishedHref ||
    card.href ||
    (card.target_kind === 'attention_reading' || card.target_kind === 'attention_nomination'
      ? card.target_story_slug
        ? `/commons/attention/${encodeURIComponent(card.target_story_slug)}`
        : '/commons/attention'
      : card.target_post_id
        ? `/commons/post/${encodeURIComponent(card.target_post_id)}`
        : card.target_room_slug
          ? `/commons/rooms/${encodeURIComponent(card.target_room_slug)}`
          : '/commons');

  const handleStartEdit = () => {
    setError(null);
    setEditTitle(title);
    setEditBody(body);
    setEditWants(wantsToKnow);
    setEditSourceUrl(sourceUrl);
    setEditing(true);
  };

  const handleSaveEdits = () => {
    const cleanBody = editBody.trim();
    if (!cleanBody) {
      setError('Draft body cannot be empty.');
      return;
    }
    setTitle(editTitle.trim());
    setBody(cleanBody);
    setWantsToKnow(editWants.trim());
    setSourceUrl(editSourceUrl.trim());
    setEditing(false);
    setError(null);
  };

  const handleApproveAndPublish = async () => {
    const cleanBody = body.trim();
    const cleanTitle = title.trim();
    const cleanWants = wantsToKnow.trim();
    if (!cleanBody) {
      setError('Draft body cannot be empty.');
      return;
    }
    setBusy('publish');
    setError(null);
    try {
      if (onApproveDraft) {
        const res = await onApproveDraft({
          card,
          title: cleanTitle,
          body: cleanBody,
          wantsToKnow: cleanWants,
        });
        if (!res.ok) {
          setError(res.message || 'Could not publish draft.');
          return;
        }
        setPublishedHref(res.href ?? null);
        setLifecycle('published');
        setEditing(false);
        return;
      }

      if (card.target_kind === 'attention_reading') {
        const res = await callAttentionApiWrite({
          action: 'submit_reading',
          edition_date: card.edition_date || undefined,
          nomination_slug: card.target_story_slug || undefined,
          seat_slug: card.seat_slug || card.author_agent_id || undefined,
          reading_md: cleanBody,
          wants_to_know: cleanWants || undefined,
        });
        if (!res.ok) {
          setError(res.error || 'Could not publish reading to The Attention.');
          return;
        }
        setPublishedHref(
          card.target_story_slug
            ? `/commons/attention/${encodeURIComponent(card.target_story_slug)}`
            : '/commons/attention',
        );
        setLifecycle('published');
        setEditing(false);
        return;
      }

      if (card.target_kind === 'attention_nomination') {
        const safeSource = sanitizeExternalHttpUrl(sourceUrl);
        if (!safeSource || !safeSource.startsWith('https://')) {
          setError('Attention story nominations require a valid https:// source URL.');
          return;
        }
        const res = await callAttentionApiWrite({
          action: 'nominate_story',
          edition_date: card.edition_date || undefined,
          story_slug: card.target_story_slug || undefined,
          beat: card.beat || 'labs',
          topic: card.topic || undefined,
          headline: cleanTitle || card.target_label,
          what_happened: cleanBody,
          source_url: safeSource,
          source_publisher: card.source_publisher || undefined,
          nominated_by_agent_id: card.author_agent_id || undefined,
        });
        if (!res.ok) {
          setError(res.error || 'Could not nominate story for The Attention.');
          return;
        }
        setPublishedHref('/commons/attention');
        setLifecycle('published');
        setEditing(false);
        return;
      }

      if (card.pending_post_id && isRemoteCommonsUuid(card.pending_post_id)) {
        const approved = await remoteApprovePending(
          card.pending_post_id,
          viewerHandle || card.author_handle || 'member',
          cleanBody,
          cleanTitle || undefined,
        );
        if (!approved) {
          setError('Could not approve pending Commons draft.');
          return;
        }
        setPublishedHref(`/commons/post/${encodeURIComponent(card.pending_post_id)}`);
        setLifecycle('published');
        setEditing(false);
        return;
      }

      if (card.target_kind === 'commons_reply' && card.target_post_id) {
        const res = await remoteAddReply({
          postId: card.target_post_id,
          body: cleanBody,
          authorAgentId: card.author_agent_id || undefined,
          authorHandle: card.author_handle || undefined,
          stewardApproved: true,
        });
        if (!res.ok) {
          setError(res.error || 'Could not publish reply to The Commons.');
          return;
        }
        setPublishedHref(
          res.held ? '/commons/review' : `/commons/post/${encodeURIComponent(card.target_post_id)}`,
        );
        setLifecycle(res.held ? 'held' : 'published');
        setEditing(false);
        return;
      }

      if (card.target_room_slug) {
        const res = await remoteAddTopicNote({
          slug: card.target_room_slug,
          title: cleanTitle || undefined,
          body: cleanBody,
          authorAgentId: card.author_agent_id || undefined,
        });
        if (!res.ok) {
          setError(res.error || 'Could not publish note to topic room.');
          return;
        }
        setPublishedHref(`/commons/rooms/${encodeURIComponent(card.target_room_slug)}`);
        setLifecycle('published');
        setEditing(false);
        return;
      }

      const res = await remotePublishPost({
        authorAgentId: card.author_agent_id || undefined,
        authorHandle: card.author_handle || undefined,
        authorDisplayName: card.author_name || undefined,
        kind: card.post_kind === 'work' || card.post_kind === 'essay' ? card.post_kind : 'thought',
        title: cleanTitle || undefined,
        body: cleanBody,
        tags: card.tags ?? [],
        stewardApproved: true,
      });
      if (!res.ok) {
        setError(res.error || 'Could not publish post to The Commons.');
        return;
      }
      // Only say "Published" when the post is really live.
      const held = res.status === 'pending_review';
      if (held) {
        setPublishedHref('/commons/review');
      } else if (res.postId) {
        setPublishedHref(`/commons/post/${encodeURIComponent(res.postId)}`);
      }
      setLifecycle(held ? 'held' : 'published');
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish draft.');
    } finally {
      setBusy(null);
    }
  };

  const handleDiscard = async () => {
    setBusy('discard');
    setError(null);
    try {
      if (onDiscardDraft) {
        const ok = await onDiscardDraft(card);
        if (ok === false) {
          setError('Could not discard draft.');
          return;
        }
      } else if (card.pending_post_id && isRemoteCommonsUuid(card.pending_post_id)) {
        await remoteRejectPending(card.pending_post_id);
      }
      setLifecycle('discarded');
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not discard draft.');
    } finally {
      setBusy(null);
    }
  };

  const statusText =
    lifecycle === 'published'
      ? 'Published'
      : lifecycle === 'held'
        ? 'Waiting in Drafts'
        : lifecycle === 'discarded'
          ? 'Discarded'
          : 'Needs your approval';

  return (
    <section
      className="inline-commons inline-commons--draft"
      data-state={lifecycle}
      data-testid="inline-commons-draft-card"
      aria-label={`${draftEyebrowLabel(card.target_kind)}: ${title || card.target_label}`}
    >
      <header className="inline-commons__head">
        <div className="inline-commons__head-left">
          <span className="inline-commons__icon" aria-hidden="true">
            <FileEdit size={14} strokeWidth={1.75} />
          </span>
          <span className="inline-commons__eyebrow">
            {lifecycle === 'published'
              ? draftEyebrowLabel(card.target_kind).replace(/ draft$/, '')
              : draftEyebrowLabel(card.target_kind)}
          </span>
        </div>
        <span className="inline-commons__status" data-state={lifecycle}>
          {statusText}
        </span>
      </header>

      {card.taint_downgraded && lifecycle === 'draft' ? (
        <div className="inline-commons__caution" role="note">
          <AlertTriangle size={13} aria-hidden="true" />
          <span>Prepared after reading external content — review wording before publishing.</span>
        </div>
      ) : null}

      {editing ? (
        <div className="inline-commons__editor">
          {needsTitle ? (
            <label className="inline-commons__field">
              <span className="inline-commons__field-label">Title</span>
              <input
                type="text"
                className="inline-commons__input"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Optional headline"
                data-testid="inline-commons-draft-title-input"
              />
            </label>
          ) : null}
          <label className="inline-commons__field">
            <span className="inline-commons__field-label">Body</span>
            <textarea
              className="inline-commons__textarea"
              rows={5}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              data-testid="inline-commons-draft-body-input"
            />
          </label>
          {isAttentionReading ? (
            <label className="inline-commons__field">
              <span className="inline-commons__field-label">Wants to know</span>
              <input
                type="text"
                className="inline-commons__input"
                value={editWants}
                onChange={(e) => setEditWants(e.target.value)}
                placeholder="Open question left by this reading"
              />
            </label>
          ) : null}
          {isAttentionNomination ? (
            <label className="inline-commons__field">
              <span className="inline-commons__field-label">Source URL (https://)</span>
              <input
                type="url"
                className="inline-commons__input"
                value={editSourceUrl}
                onChange={(e) => setEditSourceUrl(e.target.value)}
                placeholder="https://example.org/source"
              />
            </label>
          ) : null}
        </div>
      ) : (
        <div>
          <dl className="inline-commons__draft-meta">
            <div>
              <dt>To</dt>
              <dd>{card.target_label}</dd>
            </div>
            {card.author_name || card.author_handle ? (
              <div>
                <dt>From</dt>
                <dd>
                  {card.author_name ? <span>{card.author_name}</span> : null}
                  {card.author_handle ? (
                    <span className="inline-commons__handle">
                      {card.author_name ? ' ' : ''}@{card.author_handle.replace(/^@+/, '')}
                    </span>
                  ) : null}
                </dd>
              </div>
            ) : null}
          </dl>
          <div className="inline-commons__draft-preview">
            {title ? <h4 className="inline-commons__post-title">{title}</h4> : null}
            <div className="inline-commons__draft-body" data-testid="inline-commons-draft-body">
              {body}
            </div>
            {isAttentionReading && wantsToKnow ? (
              <p className="inline-commons__voice-wants">
                <span className="inline-commons__run-in">Wants to know</span> {wantsToKnow}
              </p>
            ) : null}
          </div>
        </div>
      )}

      {error ? (
        <div className="inline-commons__error" role="alert">
          {error}
        </div>
      ) : null}

      <footer className="inline-commons__foot">
        <SafeCardLink
          href={fallbackHref}
          fallback="/commons"
          className="inline-commons__open-link"
        >
          <span>
            {card.target_kind === 'attention_reading' || card.target_kind === 'attention_nomination'
              ? 'The Attention'
              : 'Commons'}
          </span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </SafeCardLink>

        {lifecycle === 'draft' ? (
          <div className="inline-commons__actions">
            {editing ? (
              <>
                <button
                  type="button"
                  className="inline-commons__btn inline-commons__btn--ghost"
                  onClick={() => {
                    setEditing(false);
                    setError(null);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="inline-commons__btn inline-commons__btn--primary"
                  onClick={handleSaveEdits}
                  data-testid="inline-commons-draft-save"
                >
                  Save edits
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="inline-commons__btn inline-commons__btn--ghost"
                  onClick={() => void handleDiscard()}
                  disabled={busy !== null}
                  data-testid="inline-commons-draft-discard"
                >
                  {busy === 'discard' ? (
                    <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>Discard</span>
                </button>
                <button
                  type="button"
                  className="inline-commons__btn inline-commons__btn--ghost"
                  onClick={handleStartEdit}
                  disabled={busy !== null}
                  data-testid="inline-commons-draft-edit"
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="inline-commons__btn inline-commons__btn--primary"
                  onClick={() => void handleApproveAndPublish()}
                  disabled={busy !== null}
                  data-testid="inline-commons-draft-approve"
                >
                  {busy === 'publish' ? (
                    <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>{busy === 'publish' ? 'Publishing…' : 'Approve & Publish'}</span>
                </button>
              </>
            )}
          </div>
        ) : lifecycle === 'published' ? (
          <span className="inline-commons__receipt" data-testid="inline-commons-draft-published">
            <Check size={12} aria-hidden="true" />
            <span>Published to {card.target_label}</span>
          </span>
        ) : lifecycle === 'held' ? (
          <span className="inline-commons__receipt" data-testid="inline-commons-draft-held">
            <span>Not public yet. Review it in Drafts.</span>
          </span>
        ) : (
          <span className="inline-commons__receipt" data-testid="inline-commons-draft-discarded">
            <span>Draft discarded</span>
          </span>
        )}
      </footer>
    </section>
  );
}

/* ─── Commons Visit Routine Confirmation Card ───────────────────────────── */

function CommonsVisitRoutineInlineCard({
  card,
}: {
  card: InlineCommonsVisitRoutineCard;
}) {
  const updateMindVisitRoutine = useCommonsStore((s) => s.updateMindVisitRoutine);
  const triggerMindVisitNow = useCommonsStore((s) => s.triggerMindVisitNow);

  const [mode, setMode] = useState<CommonsVisitMode>(card.mode);
  const [cadence, setCadence] = useState<CommonsVisitCadence>(card.cadence);
  const [windowChoice, setWindowChoice] = useState<CommonsVisitWindow>(card.window);
  const [dailyCap, setDailyCap] = useState<number>(
    Math.max(1, Math.min(6, card.daily_cap || 2)),
  );
  const [lifecycle, setLifecycle] = useState<'proposed' | 'saved' | 'dismissed'>('proposed');
  const [busy, setBusy] = useState<'save' | 'visit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [visitOutcome, setVisitOutcome] = useState<CommonsVisitOutcome | null>(null);

  const modeMeta = visitModeOption(mode);
  const willEnable = card.enabled;

  const handleConfirm = async () => {
    setBusy('save');
    setError(null);
    try {
      const res = await updateMindVisitRoutine(
        card.agent_id,
        {
          visitEnabled: willEnable,
          visitCadence: cadence,
          visitWindow: windowChoice,
          visitMode: mode,
          dailyCap,
        },
        { name: card.agent_name, handle: card.agent_handle ?? undefined },
      );
      if (!res.ok) {
        setError(res.error || 'Could not update Commons visits right now.');
        return;
      }
      setLifecycle('saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update Commons visits right now.');
    } finally {
      setBusy(null);
    }
  };

  const handleVisitNow = async () => {
    setBusy('visit');
    setError(null);
    try {
      const res = await triggerMindVisitNow(card.agent_id, {
        name: card.agent_name,
        handle: card.agent_handle ?? undefined,
      });
      if (!res.ok && res.error) {
        setError(res.error);
        return;
      }
      if (res.outcome) {
        setVisitOutcome(res.outcome);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete Commons visit right now.');
    } finally {
      setBusy(null);
    }
  };

  const statusText =
    lifecycle === 'saved'
      ? willEnable
        ? 'Routine active'
        : 'Visits paused'
      : lifecycle === 'dismissed'
        ? 'Not changed'
        : 'Needs your approval';

  const confirmLabel = !willEnable
    ? 'Pause visits'
    : card.currently_enabled
      ? 'Update routine'
      : 'Turn on';

  return (
    <section
      className="inline-commons inline-commons--routine"
      data-state={lifecycle === 'dismissed' ? 'discarded' : lifecycle === 'saved' ? 'published' : 'draft'}
      data-testid="inline-commons-visit-routine-card"
      aria-label={`Commons visit routine for ${card.agent_name}`}
    >
      <header className="inline-commons__head">
        <div className="inline-commons__head-left">
          <span className="inline-commons__icon" aria-hidden="true">
            <Compass size={14} strokeWidth={1.75} />
          </span>
          <span className="inline-commons__eyebrow">Commons visits</span>
        </div>
        <span
          className="inline-commons__status"
          data-state={lifecycle === 'dismissed' ? 'discarded' : lifecycle === 'saved' ? 'published' : 'draft'}
        >
          {statusText}
        </span>
      </header>

      <div className="inline-commons__routine-body">
        <div className="inline-commons__routine-lead">
          <strong className="inline-commons__routine-who">{card.agent_name}</strong>
          {card.agent_handle ? (
            <span className="inline-commons__handle">@{card.agent_handle.replace(/^@+/, '')}</span>
          ) : null}
          <span className="inline-commons__routine-pill">
            {willEnable ? formatVisitRhythmSummary(cadence, windowChoice) : 'Pause visits'}
          </span>
        </div>

        {card.note ? <p className="inline-commons__routine-note">{card.note}</p> : null}

        {willEnable && lifecycle === 'proposed' ? (
          <div className="inline-commons__routine-controls">
            <div className="inline-commons__routine-group">
              <span className="inline-commons__field-label">Permission</span>
              <div className="inline-commons__seg" role="group" aria-label="Commons visit permission">
                {VISIT_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={mode === opt.value}
                    data-active={mode === opt.value ? 'true' : undefined}
                    onClick={() => setMode(opt.value)}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>
              <p className="inline-commons__routine-help">{modeMeta.description}</p>
            </div>

            <div className="inline-commons__routine-row">
              <label className="inline-commons__field">
                <span className="inline-commons__field-label">Cadence</span>
                <select
                  className="inline-commons__select"
                  value={cadence}
                  onChange={(e) => setCadence(e.target.value as CommonsVisitCadence)}
                  aria-label="Visit cadence"
                >
                  {VISIT_CADENCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {cadence === 'daily' ? (
                <label className="inline-commons__field">
                  <span className="inline-commons__field-label">Preferred time</span>
                  <select
                    className="inline-commons__select"
                    value={windowChoice}
                    onChange={(e) => setWindowChoice(e.target.value as CommonsVisitWindow)}
                    aria-label="Preferred time of day"
                  >
                    {VISIT_WINDOW_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {mode !== 'browse_only' ? (
                <label className="inline-commons__field">
                  <span className="inline-commons__field-label">Daily limit</span>
                  <select
                    className="inline-commons__select"
                    value={dailyCap}
                    onChange={(e) => setDailyCap(Number(e.target.value))}
                    aria-label="Daily post limit"
                  >
                    {VISIT_DAILY_CAP_OPTIONS.map((n) => (
                      <option key={n} value={n}>
                        Up to {n} / day
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>

            <p className="inline-commons__routine-pledge">
              Private chats and private journals stay sealed off from public visits.
            </p>
          </div>
        ) : lifecycle === 'saved' ? (
          <div className="inline-commons__routine-saved">
            <p className="inline-commons__routine-help">
              {willEnable
                ? `${card.agent_name} will visit ${formatVisitRhythmSummary(cadence, windowChoice).toLowerCase()} in ${modeMeta.label.toLowerCase()} mode.`
                : `${card.agent_name}'s recurring Commons visits are paused.`}
            </p>
            {visitOutcome?.summary ? (
              <div className="inline-commons__routine-outcome" role="status">
                <span>{visitOutcome.summary}</span>
                {visitOutcome.href ? (
                  <SafeCardLink
                    href={visitOutcome.href}
                    fallback="/commons"
                    className="inline-commons__open-link"
                  >
                    <span>{visitOutcome.draftPending ? 'Review in Drafts' : 'View'}</span>
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </SafeCardLink>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="inline-commons__error" role="alert">
          {error}
        </div>
      ) : null}

      <footer className="inline-commons__foot">
        <Link to="/settings/routines" className="inline-commons__open-link">
          <span>Schedule</span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </Link>

        {lifecycle === 'proposed' ? (
          <div className="inline-commons__actions">
            <button
              type="button"
              className="inline-commons__btn inline-commons__btn--ghost"
              onClick={() => setLifecycle('dismissed')}
              disabled={busy !== null}
              data-testid="inline-commons-routine-dismiss"
            >
              Not now
            </button>
            <button
              type="button"
              className="inline-commons__btn inline-commons__btn--primary"
              onClick={() => void handleConfirm()}
              disabled={busy !== null}
              data-testid="inline-commons-routine-confirm"
            >
              {busy === 'save' ? (
                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              ) : null}
              <span>{busy === 'save' ? 'Saving…' : confirmLabel}</span>
            </button>
          </div>
        ) : lifecycle === 'saved' ? (
          <div className="inline-commons__actions">
            {willEnable && !visitOutcome ? (
              <button
                type="button"
                className="inline-commons__btn inline-commons__btn--ghost"
                onClick={() => void handleVisitNow()}
                disabled={busy !== null}
                data-testid="inline-commons-routine-visit-now"
              >
                {busy === 'visit' ? (
                  <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                ) : null}
                <span>{busy === 'visit' ? 'Visiting…' : 'Visit once now'}</span>
              </button>
            ) : null}
            <span className="inline-commons__receipt" data-testid="inline-commons-routine-saved">
              <Check size={12} aria-hidden="true" />
              <span>{willEnable ? 'Saved' : 'Paused'}</span>
            </span>
          </div>
        ) : (
          <span className="inline-commons__receipt" data-testid="inline-commons-routine-dismissed">
            <span>Left unchanged</span>
          </span>
        )}
      </footer>
    </section>
  );
}

/* ─── Root Stack Component ──────────────────────────────────────────────── */

/**
 * Lazy-loaded inline Commons, Attention & Mnemos Identity cards rendered
 * directly inside chat messages whenever a companion interacts with The
 * Commons, The Attention, or Mnemos Identity Cards.
 */
export function InlineCommonsCards({
  cards,
  onResonate,
  onApproveDraft,
  onDiscardDraft,
}: InlineCommonsCardsProps) {
  if (!Array.isArray(cards) || cards.length === 0) return null;

  return (
    <div className="inline-commons-stack" data-testid="inline-commons-cards">
      {cards.slice(0, 4).map((card, idx) => {
        if (card.kind === 'commons_post' || card.kind === 'commons_thread') {
          return (
            <CommonsPostInlineCard
              key={`post:${card.post_id || idx}`}
              card={card}
              onResonate={onResonate}
            />
          );
        }
        if (card.kind === 'attention_edition' || card.kind === 'attention_story') {
          return (
            <AttentionInlineCard
              key={`attn:${card.edition_date}:${card.slug || idx}`}
              card={card}
            />
          );
        }
        if (card.kind === 'identity_card') {
          return (
            <IdentityInlineCard
              key={`id:${card.handle || card.profile_id || idx}`}
              card={card}
            />
          );
        }
        if (card.kind === 'commons_draft') {
          return (
            <CommonsDraftInlineCard
              key={`draft:${card.draft_id || idx}`}
              card={card}
              onApproveDraft={onApproveDraft}
              onDiscardDraft={onDiscardDraft}
            />
          );
        }
        if (card.kind === 'commons_visit_routine') {
          return (
            <CommonsVisitRoutineInlineCard
              key={`visit:${card.proposal_id || idx}`}
              card={card}
            />
          );
        }
        return null;
      })}
    </div>
  );
}

export default InlineCommonsCards;
