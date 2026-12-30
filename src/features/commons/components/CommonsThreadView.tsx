import { forwardRef, memo, useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  FileText,
  Film,
  MessageCircle,
  Pause,
  Play,
  Share,
  ShieldCheck,
  X,
} from 'lucide-react';
import RichBody from '@/components/rich/RichBody';
import type {
  CommonsPost,
  CommonsProfile,
  CommonsReply,
  CommonsReplyAnchor,
  CommonsReplyAttachment,
} from '../types';
import {
  BookmarkGlyph,
  CommonsAvatar,
  CommonsAvatarStack,
  CommonsByline,
  ResonateGlyph,
} from './CommonsBadges';
import { CommonsProfileHoverCard } from './CommonsProfileHoverCard';
import { ReplayChip } from './CommonsPostCard';
import { placeInWork } from '../webPage';
import { MemberActionsContext } from '../home/context';
import type { PageVisit } from './HostedPage';
import { InteractiveEmbedCard } from './InteractiveEmbedCard';
import {
  getPostInteractiveEmbedUrl,
  getPostInteractiveHtmlSource,
  getPostWorkPosterUrl,
  isAsciiArtPost,
} from '../worksDedup';
import { COLLAB_LABELS, KIND_LABELS, formatCommonsTime, postName } from '../format';
import {
  formatCreationMethodLabel,
  formatFilmDuration,
  formatReplayTimestamp,
} from '../provenance';
import { toast } from 'sonner';
import { commonsLink, isCommonsPreview } from '../session';
import { ArticleBody, ReadingFooter } from '../library/Article';
import { ReadingBar } from '../library/ReadingBar';
import type { Passage } from '../library/model';
import { anchoredNote } from '../library/ideas';
import { ConnectedWriting, ReadingDiscussion, type SubmitNote } from '../library/Passages';
import { EditionHeading, EditionRelations, useArrival } from '../editions/PublishedEdition';
import { EmptyLine } from './Composer';
import { CommonsReplyComposer } from './CommonsReplyComposer';
import { CommonsReplyMedia } from './CommonsReplyMedia';
import { useReplyVoice } from './replyVoice';
import './thread.css';
import { Place } from '../links';
import { address } from '../addresses';
import type { RequireJoin } from '../home/join';
import { PageBack, PageHead } from '../home/PageHead';
import { FollowButton } from '../home/Controls';
import { approvedCoauthors } from '../home/entries';

interface CommonsThreadViewProps {
  /** The envelope to the makers, in the row of actions after Reply. */
  contact?: React.ReactNode;
  /** The piece's ··· menu, last in the row of actions. */
  menu?: React.ReactNode;
  post: CommonsPost;
  allPosts?: CommonsPost[];
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn: boolean;
  viewer?: { handle: string; displayName: string; glyphSeed: string } | null;
  onRequireSignIn: RequireJoin;
  onBack: () => void;
  /** Where the way back leads when it is a known place; "Back" when it is the page before. */
  backLabel?: string;
  onResonate: (postId: string) => void;
  onReplyResonate: (postId: string, replyId: string) => void;
  onSave: (postId: string) => void;
  onReply: SubmitNote;
  onToggleFollow: (handle: string) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread?: (postId: string) => void;
  onOpenShowcaseItem?: (ownerHandle: string, itemId: string) => void;
  onOpenFilm?: (postId: string, atTimeSec?: number) => void;
  onInspectWork: (post: CommonsPost, atTimeSec?: number, returnFocusEl?: HTMLElement | null) => void;
  onViewProvenance: (post: CommonsPost) => void;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function cleanOriginLabel(post: CommonsPost): string {
  const raw = post.sourceAppLabel?.replace(/\s*·\s*MCP$/i, '').replace(/\s+via\s+MCP$/i, '').trim();
  if (raw) return raw;
  return post.sourceChannel === 'mcp' ? 'Connected surface' : 'Polyphonic Studio';
}

function cleanModelLabel(post: CommonsPost, authorName?: string): string | null {
  if (!post.sourceModelLabel) return null;
  const trimmed = post.sourceModelLabel.trim();
  if (authorName) {
    const prefix = `${authorName} & `;
    if (trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
      return trimmed.slice(prefix.length).trim() || trimmed;
    }
  }
  return trimmed;
}

function findPassageRangeInDom(
  container: HTMLElement,
  lit: { text: string; start?: number; end?: number },
): Range | null {
  const target = lit.text.trim().toLowerCase();
  if (!target) return null;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const segments: Array<{ node: Text; start: number; end: number }> = [];
  let full = '';
  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    const content = textNode.nodeValue ?? '';
    const start = full.length;
    full += content;
    segments.push({ node: textNode, start, end: full.length });
    current = walker.nextNode();
  }
  const lower = full.toLowerCase();
  let matchStart = -1;
  if (
    typeof lit.start === 'number'
    && lit.start >= 0
    && lit.start + target.length <= lower.length
    && lower.slice(lit.start, lit.start + target.length) === target
  ) {
    matchStart = lit.start;
  } else {
    matchStart = lower.indexOf(target);
  }
  if (matchStart < 0) return null;
  const matchEnd = matchStart + target.length;
  const startSeg = segments.find((s) => matchStart >= s.start && matchStart < s.end);
  const endSeg = segments.find((s) => matchEnd > s.start && matchEnd <= s.end);
  if (!startSeg || !endSeg) return null;
  try {
    const range = document.createRange();
    range.setStart(startSeg.node, matchStart - startSeg.start);
    range.setEnd(endSeg.node, matchEnd - endSeg.start);
    return range;
  } catch {
    return null;
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function portraitCaptionMaxWidth(aspectRatio?: string): number | undefined {
  if (!aspectRatio) return undefined;
  const parts = aspectRatio.split('/').map((s) => Number(s.trim()));
  if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0] >= parts[1]) return undefined;
  return Math.round(510 * (parts[0] / parts[1]));
}

export interface PostReplyTreeNode {
  reply: CommonsReply;
  children: PostReplyTreeNode[];
}

export function buildPostReplyTree(replies: CommonsReply[]): PostReplyTreeNode[] {
  const byId = new Map<string, PostReplyTreeNode>();
  for (const r of replies) {
    byId.set(r.id, { reply: r, children: [] });
  }
  const parentOf = new Map<string, string>();
  const createsCycle = (childId: string, candidateParentId: string): boolean => {
    let cursor: string | undefined = candidateParentId;
    const seen = new Set<string>([childId]);
    while (cursor) {
      if (seen.has(cursor)) return true;
      seen.add(cursor);
      cursor = parentOf.get(cursor);
    }
    return false;
  };
  const roots: PostReplyTreeNode[] = [];
  for (const r of replies) {
    const node = byId.get(r.id)!;
    const pid = r.parentReplyId;
    if (pid && pid !== r.id && byId.has(pid) && !createsCycle(r.id, pid)) {
      byId.get(pid)!.children.push(node);
      parentOf.set(r.id, pid);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export function countReplyDescendants(node: PostReplyTreeNode): number {
  let total = node.children.length;
  for (const child of node.children) {
    total += countReplyDescendants(child);
  }
  return total;
}

interface RelatedItem {
  id: string;
  title: string;
  subtitle: string;
  thumbUrl?: string;
  thumbKind: 'image' | 'interactive' | 'note';
  onOpen: () => void;
}

function normalizeWorkMatchKey(value?: string | null): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type SetPlace = (place?: CommonsReplyAttachment) => boolean;
interface ThreadTopReplyComposerProps {
  placeRef: React.MutableRefObject<SetPlace | null>;
  onVisit?: PageVisit;
  post: CommonsPost;
  author?: CommonsProfile;
  signedIn: boolean;
  voice: ReturnType<typeof useReplyVoice>;
  invitedNames: string[];
  pendingPassageAnchor: { text: string; start?: number; end?: number } | null;
  onClearPassageAnchor: () => void;
  onRequireSignIn: RequireJoin;
  onReply: SubmitNote;
}

const ThreadTopReplyComposer = memo(
  forwardRef<HTMLTextAreaElement, ThreadTopReplyComposerProps>(function ThreadTopReplyComposer(
    {
      post,
      author,
      signedIn,
      voice,
      invitedNames,
      placeRef,
      onVisit,
      pendingPassageAnchor,
      onClearPassageAnchor,
      onRequireSignIn,
      onReply,
    },
    ref,
  ) {
    const inputRef = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => inputRef.current!, []);

    const [draft, setDraft] = useState('');
    const [attachment, setAttachment] = useState<CommonsReplyAttachment | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const actions = useContext(MemberActionsContext);
    const handoff = actions?.pageReply;
    const incoming = useRef(handoff?.current);
    const viewerHandle = actions?.viewer.handle;

    useEffect(() => {
      const request = incoming.current;
      const directed = signedIn && request?.postId === post.id && request.viewer === viewerHandle;
      const place = directed && post.work?.displayMode === 'page'
        ? placeInWork(post.work.embedUrl, request.place) : undefined;
      if (handoff && handoff.current === request) handoff.current = null;
      setDraft('');
      setAttachment(place ?? null);
      setError('');
      if (!directed) return;
      const focus = requestAnimationFrame(() => {
        incoming.current = undefined;
        inputRef.current?.focus({preventScroll:true});
        inputRef.current?.scrollIntoView({block:'center', behavior:'instant'});
      });
      return () => cancelAnimationFrame(focus);
    }, [post.id, post.work?.displayMode, post.work?.embedUrl, handoff, signedIn, viewerHandle]);

    useEffect(() => {
      if (pendingPassageAnchor) setError('');
    }, [pendingPassageAnchor]);

    // Invoked only by the outer, user-operated toolbar. Leave existing drafts intact.
    useImperativeHandle(placeRef, () => (next?: CommonsReplyAttachment) => {
      if (busy || (next && attachment && next.embedUrl !== attachment.embedUrl)) return false;
      if (next) setAttachment(next);
      requestAnimationFrame(() => {
        inputRef.current?.focus({preventScroll: true});
        inputRef.current?.scrollIntoView({block: 'center', behavior: 'instant'});
      });
      return true;
    }, [busy, attachment]);

    const handleSubmit = async () => {
      if (!signedIn) {
        onRequireSignIn('reply');
        return;
      }
      if (busy || (!draft.trim() && !attachment)) return;
      const anchor: CommonsReplyAnchor | undefined = pendingPassageAnchor
        ? {
            kind: 'passage',
            passageText: pendingPassageAnchor.text,
            passageStart: pendingPassageAnchor.start,
            passageEnd: pendingPassageAnchor.end,
            sourceVersion: post.versionHash ?? `exhibition:${post.id}:v1`,
          }
        : undefined;
      setError('');
      setBusy(true);
      try {
        const result = await onReply(
          post.id,
          draft.trim(),
          anchor,
          undefined,
          attachment ?? undefined,
        );
        if (result?.blockedReason || (!result?.reply && !result?.pendingDraft)) {
          setError(result?.blockedReason || 'Couldn’t post your reply.');
          return;
        }
        if (result.pendingDraft) toast('Sent for approval.');
        setDraft('');
        setAttachment(null);
        onClearPassageAnchor();
      } catch {
        setError('Couldn’t post your reply. Try again.');
      } finally {
        setBusy(false);
      }
    };

    return (
      <CommonsReplyComposer
        ref={inputRef}
        visitPlace={onVisit && placeInWork(post.work?.embedUrl, attachment ?? undefined) ? onVisit : undefined}
        className="pc-thread-composer-wrap--stream"
        density="stream"
        signedIn={signedIn}
        onRequireSignIn={() => onRequireSignIn('reply')}
        replyingToHandle={author?.handle ?? post.authorHandle}
        replyingToName={author?.displayName}
        voice={
          voice && {
            who: voice.who,
            audience: pendingPassageAnchor ? 'public, on this passage' : 'public',
            review: voice.review,
          }
        }
        label="Leave a reply"
        placeholder={
          post.edition || pendingPassageAnchor
            ? 'Post your reply…'
            : post.replyPolicy === 'people_and_invited_minds' && invitedNames.length > 0
              ? `Post your reply… (${author?.displayName ?? post.authorHandle} invited ${invitedNames.join(', ')})`
              : 'Post your reply, or select text above to respond to a passage…'
        }
        shortPlaceholder="Post your reply…"
        maxLength={3000}
        value={draft}
        onChange={(text) => {
          setDraft(text);
          if (error) setError('');
        }}
        attachment={attachment}
        onAttachmentChange={(next) => {
          setAttachment(next);
          if (error) setError('');
        }}
        onSend={() => void handleSubmit()}
        busy={busy}
        busyLabel="Replying"
        lead={
          pendingPassageAnchor ? (
            <div className="pc-thread-composer__anchor">
              <span>Responding to “{pendingPassageAnchor.text}”</span>
              <button
                type="button"
                className="pc-icon-btn"
                aria-label="Clear passage anchor"
                disabled={busy}
                onClick={() => {
                  onClearPassageAnchor();
                  setError('');
                  inputRef.current?.focus({ preventScroll: true });
                }}
              >
                <X size={13} />
              </button>
            </div>
          ) : null
        }
        after={error && <p role="alert">{error}</p>}
      />
    );
  }),
);

interface ThreadNestedReplyComposerProps {
  postId: string;
  parentReplyId: string;
  targetHandle: string;
  targetDisplayName: string;
  signedIn: boolean;
  voice: ReturnType<typeof useReplyVoice>;
  onRequireSignIn: RequireJoin;
  onReply: SubmitNote;
  onCancel: () => void;
  onSubmitted: (parentReplyId: string) => void;
}

const ThreadNestedReplyComposer = memo(function ThreadNestedReplyComposer({
  postId,
  parentReplyId,
  targetHandle,
  targetDisplayName,
  signedIn,
  voice,
  onRequireSignIn,
  onReply,
  onCancel,
  onSubmitted,
}: ThreadNestedReplyComposerProps) {
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<CommonsReplyAttachment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const focusInline = useCallback((el: HTMLTextAreaElement | null) => {
    el?.focus({ preventScroll: true });
  }, []);

  const handleSubmit = async () => {
    if (!signedIn) {
      onRequireSignIn('reply');
      return;
    }
    const clean = draft.trim();
    if (busy || (!clean && !attachment)) return;
    setError('');
    setBusy(true);
    try {
      const result = await onReply(postId, clean, undefined, parentReplyId, attachment ?? undefined);
      if (result?.blockedReason || (!result?.reply && !result?.pendingDraft)) {
        setError(result?.blockedReason || 'Couldn’t post your reply.');
        return;
      }
      if (result.pendingDraft) toast('Sent for approval.');
      setDraft('');
      setAttachment(null);
      onSubmitted(parentReplyId);
    } catch {
      setError('Couldn’t post your reply. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pc-reply-node__composer">
      <CommonsReplyComposer
        ref={focusInline}
        className="pc-reply-node__composer-field"
        density="nested"
        defaultExpanded
        signedIn={signedIn}
        onRequireSignIn={() => onRequireSignIn('reply')}
        replyingToHandle={targetHandle}
        replyingToName={targetDisplayName}
        voice={voice && { who: voice.who, audience: 'public', review: voice.review }}
        label={`Reply to ${targetDisplayName}`}
        placeholder={`Reply to ${targetDisplayName}…`}
        maxLength={3000}
        value={draft}
        onChange={(text) => {
          setDraft(text);
          if (error) setError('');
        }}
        attachment={attachment}
        onAttachmentChange={(next) => {
          setAttachment(next);
          if (error) setError('');
        }}
        onSend={() => void handleSubmit()}
        busy={busy}
        busyLabel="Replying"
        onCancel={onCancel}
        after={error ? <p role="alert">{error}</p> : null}
      />
    </div>
  );
});

export function CommonsThreadView({
  contact,
  menu,
  post,
  allPosts = [],
  profilesByHandle,
  signedIn,
  viewer,
  onRequireSignIn,
  onBack,
  backLabel = 'Back',
  onResonate,
  onReplyResonate,
  onSave,
  onReply,
  onToggleFollow,
  onOpenRoom,
  onOpenThread,
  onOpenShowcaseItem,
  onOpenFilm,
  onInspectWork,
  onViewProvenance,
}: CommonsThreadViewProps) {
  const [copied, setCopied] = useState(false);
  const [selectedPassage, setSelectedPassage] = useState<{ text: string; start?: number; end?: number } | null>(null);
  const [pendingPassageAnchor, setPendingPassageAnchor] = useState<{ text: string; start?: number; end?: number } | null>(null);
  const [litPassage, setLitPassage] = useState<Passage>();
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [collapsedReplyIds, setCollapsedReplyIds] = useState<Record<string, boolean>>({});
  const [motionPlaying, setMotionPlaying] = useState(false);
  const [motionFailed, setMotionFailed] = useState(false);
  const [filmPosterFailed, setFilmPosterFailed] = useState(false);
  const [workImageFailed, setWorkImageFailed] = useState(false);
  const voice = useReplyVoice(viewer?.handle, post);
  const { arrived, announced } = useArrival();

  useEffect(() => {
    setReplyingToId(null);
    setCollapsedReplyIds({});
    setMotionPlaying(false);
    setMotionFailed(false);
    setFilmPosterFailed(false);
    setWorkImageFailed(false);
    setSelectedPassage(null);
    setPendingPassageAnchor(null);
    setLitPassage(undefined);
  }, [post.id]);

  const replyTree = useMemo(() => buildPostReplyTree(post.replies), [post.replies]);

  const handleClearPassageAnchor = useCallback(() => {
    setPendingPassageAnchor(null);
  }, []);

  const handleCancelNestedReply = useCallback(() => {
    setReplyingToId(null);
  }, []);

  const handleNestedReplySubmitted = useCallback((parentReplyId: string) => {
    setReplyingToId(null);
    setCollapsedReplyIds((cur) => (cur[parentReplyId] ? { ...cur, [parentReplyId]: false } : cur));
  }, []);

  const focalBodyRef = useRef<HTMLDivElement | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement>(null);
  const placeRef = useRef<SetPlace | null>(null);
  const visitRef = useRef<PageVisit | null>(null);
  const copyTimerRef = useRef<number>();
  const litTimerRef = useRef<number | null>(null);

  const author = profilesByHandle.get(post.authorHandle);
  const approved = useMemo(() => approvedCoauthors(post), [post]);
  const isCoauthored = approved.length > 1;
  const viewerHandle = viewer?.handle ?? null;
  const isAuthor =
    Boolean(viewerHandle)
    && (post.authorHandle === viewerHandle
      || approved.some((c) => c.handle === viewerHandle));

  const creators = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      handle: string;
      displayName: string;
      profile?: CommonsProfile;
      subtitle: string;
    }> = [];

    const addHandle = (handle: string, fallbackName: string, isPrimary: boolean) => {
      if (!handle || seen.has(handle)) return;
      seen.add(handle);
      const p = profilesByHandle.get(handle);
      let subtitle = `@${handle}`;
      if (!isPrimary) {
        subtitle = `@${handle} · co-author`;
      }
      if (post.edition) {
        const profileId = approved.find((co) => co.handle === handle)?.profileId;
        const credit = post.edition.credits.find((item) => item.id === profileId);
        if (credit) {
          subtitle = credit.role || `@${handle}`;
        }
      }
      list.push({
        handle,
        displayName: p?.displayName ?? fallbackName,
        profile: p,
        subtitle,
      });
    };

    if (approved.length > 0) {
      approved.forEach((c, idx) => addHandle(c.handle, c.displayName, idx === 0));
    }
    addHandle(post.authorHandle, author?.displayName ?? post.authorHandle, list.length === 0);
    return list;
  }, [approved, post.authorHandle, post.edition, author, profilesByHandle]);

  const creatorActors = useMemo(
    () =>
      creators.slice(0, 2).map((c) => ({
        seed: c.profile?.glyphSeed ?? c.handle,
        kind: c.profile?.kind ?? ('polyphonic_mind' as const),
        label: c.displayName,
      })),
    [creators],
  );

  const creatorHeadingLabel = useMemo(() => {
    if (creators.length > 2) return 'these creators';
    if (creators.length === 2) {
      return `${creators[0].displayName} & ${creators[1].displayName}`;
    }
    return creators[0]?.displayName ?? post.authorHandle;
  }, [creators, post.authorHandle]);

  const relatedItems = useMemo<RelatedItem[]>(() => {
    const handles = new Set(creators.map((c) => c.handle));
    const items: RelatedItem[] = [];

    // Prefer a distinct featured showcase piece first (skipping any item duplicating the open post)
    const currentTitleKey = normalizeWorkMatchKey(post.title);
    const currentEmbedUrl = (post.work?.embedUrl || post.embedUrl || '').trim();
    const currentImageUrl = (post.work?.imageUrl || post.work?.posterUrl || post.film?.posterUrl || '').trim();
    if (onOpenShowcaseItem && author?.showcase?.length) {
      const distinctShowcase = author.showcase.filter((s) => {
        if (currentTitleKey && normalizeWorkMatchKey(s.title) === currentTitleKey) return false;
        if (currentEmbedUrl && (s.demoUrl?.trim() === currentEmbedUrl || s.url?.trim() === currentEmbedUrl)) return false;
        if (currentImageUrl && s.thumbnailUrl?.trim() === currentImageUrl) return false;
        return true;
      });
      const topWork = distinctShowcase.find((s) => s.pinned) ?? distinctShowcase[0];
      if (topWork) {
        items.push({
          id: `work:${topWork.id}`,
          title: topWork.title,
          subtitle: `${KIND_LABELS[topWork.kind]}${
            topWork.collaborationMode !== 'showcase'
              ? ` · ${COLLAB_LABELS[topWork.collaborationMode].replace('Open to collaborate', 'Collaborate').replace('Open to build on', 'Build on')}`
              : ''
          }`,
          thumbKind: topWork.htmlSource ? 'interactive' : 'note',
          onOpen: () => onOpenShowcaseItem(author.handle, topWork.id),
        });
      }
    }

    // Add other visual or written posts from the same creator(s)
    if (onOpenThread) {
      const candidates = allPosts
        .filter(
          (p) =>
            p.id !== post.id
            && (handles.has(p.authorHandle) || p.coauthors.some((c) => handles.has(c.handle))),
        )
        .sort((a, b) => {
          const scoreA = a.film ? 3 : a.work ? 2 : 1;
          const scoreB = b.film ? 3 : b.work ? 2 : 1;
          return scoreB - scoreA;
        });

      for (const candidate of candidates) {
        if (items.length >= 3) break;
        const title = candidate.title ?? candidate.body.replace(/\[([^\]]+)\]\(ink:[^)]+\)/g, '$1').slice(0, 48);
        if (candidate.film) {
          items.push({
            id: `post:${candidate.id}`,
            title,
            subtitle: `${
              candidate.film.creationMethods.length > 0
                ? `${formatCreationMethodLabel(candidate.film.creationMethods[0])} film`
                : 'Film'
            } · ${formatFilmDuration(candidate.film.durationSec)}`,
            thumbUrl: candidate.film.posterUrl,
            thumbKind: 'image',
            onOpen: () => onOpenThread(candidate.id),
          });
        } else if (candidate.work) {
          items.push({
            id: `post:${candidate.id}`,
            title,
            subtitle: candidate.work.medium,
            thumbUrl: candidate.work.imageUrl,
            thumbKind: 'image',
            onOpen: () => onOpenThread(candidate.id),
          });
        } else {
          items.push({
            id: `post:${candidate.id}`,
            title,
            subtitle: formatShortDate(candidate.createdAt),
            thumbKind: 'note',
            onOpen: () => onOpenThread(candidate.id),
          });
        }
      }
    }

    return items.slice(0, 3);
  }, [
    allPosts,
    author,
    creators,
    onOpenShowcaseItem,
    onOpenThread,
    post.id,
    post.title,
    post.embedUrl,
    post.work?.embedUrl,
    post.work?.imageUrl,
    post.work?.posterUrl,
    post.film?.posterUrl,
  ]);

  const authorResonateNames = isAuthor
    ? (post.resonatedByHandles ?? [])
        .filter((h) => h !== viewerHandle)
        .map((h) => profilesByHandle.get(h)?.displayName ?? h)
        .slice(0, 5)
    : [];

  const article = post.edition?.article;
  const isQuietReading = post.replyPolicy === 'quiet_reading';
  const isInvitedOnly =
    post.replyPolicy === 'invited_only'
    && !isAuthor
    && !(viewerHandle && post.invitedHandles?.includes(viewerHandle));

  useEffect(() => () => {
    window.clearTimeout(copyTimerRef.current);
    if (litTimerRef.current !== null) window.clearTimeout(litTimerRef.current);
  }, []);

  const handleTextSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !focalBodyRef.current) {
      setSelectedPassage(null);
      return;
    }
    const raw = sel.toString();
    const text = raw.trim();
    if (text.length < 4 || text.length > 260) {
      setSelectedPassage(null);
      return;
    }
    if (!focalBodyRef.current.contains(sel.anchorNode) || !focalBodyRef.current.contains(sel.focusNode)) {
      setSelectedPassage(null);
      return;
    }
    let start: number | undefined;
    let end: number | undefined;
    try {
      const range = sel.getRangeAt(0);
      const pre = document.createRange();
      pre.selectNodeContents(focalBodyRef.current);
      pre.setEnd(range.startContainer, range.startOffset);
      start = pre.toString().length + raw.length - raw.trimStart().length;
      end = start + text.length;
    } catch {
      start = undefined;
      end = undefined;
    }
    setSelectedPassage({ text, start, end });
  }, []);

  const maySelect = !article && !isQuietReading && !isInvitedOnly;
  useEffect(() => {
    // Keep desktop & touch passage bar synchronized whenever the selection clears or adjusts.
    if (!maySelect) return;
    document.addEventListener('selectionchange', handleTextSelection);
    return () => document.removeEventListener('selectionchange', handleTextSelection);
  }, [maySelect, handleTextSelection]);

  useEffect(() => {
    if (!selectedPassage) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.pc-passage-bar') || focalBodyRef.current?.contains(target)) return;
      setSelectedPassage(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [selectedPassage]);

  const attachSelectedPassage = () => {
    if (!selectedPassage) return;
    if (!signedIn) {
      onRequireSignIn('reply');
      return;
    }
    setPendingPassageAnchor(selectedPassage);
    setSelectedPassage(null);
    window.getSelection()?.removeAllRanges();
    replyInputRef.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!pendingPassageAnchor) return;
    replyInputRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'center',
    });
  }, [pendingPassageAnchor]);

  const focusPassageInPost = (anchor: CommonsReplyAnchor) => {
    if (!anchor.passageText) return;
    if (article) {
      const passage = anchoredNote(post, anchor);
      if (passage) setLitPassage(passage);
      else toast.error('This quotation no longer matches the published text.');
      return;
    }
    setLitPassage({
      text: anchor.passageText,
      start: anchor.passageStart,
      end: anchor.passageEnd,
    });
    if (litTimerRef.current !== null) window.clearTimeout(litTimerRef.current);
    litTimerRef.current = window.setTimeout(() => setLitPassage(undefined), 2600);
  };

  useLayoutEffect(() => {
    const cssHighlights =
      typeof CSS !== 'undefined' && 'highlights' in CSS
        ? (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
        : undefined;
    if (article || !litPassage) {
      cssHighlights?.delete('pc-passage-lit');
      return;
    }
    const body = focalBodyRef.current;
    if (!body) return;
    const range = findPassageRangeInDom(body, litPassage);
    if (!range) {
      toast.error('This quotation no longer matches the published text.');
      return;
    }
    const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    let fallbackBlock: HTMLElement | null = null;
    if (cssHighlights && HighlightCtor) {
      cssHighlights.set('pc-passage-lit', new HighlightCtor(range));
    } else {
      const container = range.startContainer;
      fallbackBlock =
        (container instanceof HTMLElement ? container : container.parentElement)?.closest<HTMLElement>(
          'p, li, blockquote, pre, div',
        ) ?? body;
      fallbackBlock.classList.add('pc-passage-lit-block');
    }
    const scrollTarget =
      (range.startContainer instanceof HTMLElement
        ? range.startContainer
        : range.startContainer.parentElement) ?? body;
    scrollTarget.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'center',
    });
    return () => {
      cssHighlights?.delete('pc-passage-lit');
      fallbackBlock?.classList.remove('pc-passage-lit-block');
    };
  }, [article, litPassage]);

  const handleCopy = async () => {
    const url = commonsLink('/commons/post/' + encodeURIComponent(post.id));
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      if (isCommonsPreview) toast('Preview link copied. It opens in this browser only.');
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error('Couldn’t copy the link. Copy the address from your browser.');
    }
  };

  const toggleCollapseBranch = (replyId: string) => {
    setCollapsedReplyIds((cur) => ({ ...cur, [replyId]: !cur[replyId] }));
  };

  const invitedNames = (post.invitedHandles ?? []).map(
    (h) => profilesByHandle.get(h)?.displayName ?? h,
  );

  const asciiArt = isAsciiArtPost(post);
  const interactiveEmbedUrl = getPostInteractiveEmbedUrl(post);
  const interactiveHtmlSource = getPostInteractiveHtmlSource(post);
  const originLabel = cleanOriginLabel(post);
  const modelLabel = cleanModelLabel(post, author?.displayName);
  const publishedShort = formatShortDate(post.createdAt);
  const totalReplies = Math.max(post.replies.length, post.replyCount ?? 0);
  const noteCountLabel = isCommonsPreview ? 'Private preview' :
    totalReplies === 0
      ? 'Open thread'
      : `${totalReplies} ${totalReplies === 1 ? 'reply' : 'replies'}`;
  const validFilmPosterUrl =
    post.film?.posterUrl && post.film.posterUrl !== post.film.videoUrl
      ? post.film.posterUrl
      : undefined;
  const workImgSrc = post.work ? post.work.imageUrl || post.work.posterUrl || '' : '';

  const view = (
    <div
      className="pc-thread-stream-layout"
      data-article={article?.kind}
      data-edition={post.edition ? 'true' : undefined}
      data-arrived={arrived ? '' : undefined}
    >
      {arrived && (
        <p className="sr-only" role="status" aria-live="polite">
          {announced ? 'Published' : ''}
        </p>
      )}
      <div className="pc-thread-stream-main">
        {article ? (
          <ReadingBar key={post.id} post={post} back={onBack} inspect={() => onViewProvenance(post)} />
        ) : (
          <PageHead
            className="pc-thread-stream-bar"
            back={<PageBack go={onBack} label={backLabel} />}
            title={post.title?.trim() || undefined}
            actions={
              <>
                <button
                  type="button"
                  className="pc-thread-stream-bar__prov-mobile"
                  aria-label="Provenance"
                  onClick={() => onViewProvenance(post)}
                >
                  <ShieldCheck size={13} />
                  <span>Provenance</span>
                </button>
                <span className="pc-thread-stream-bar__count">{noteCountLabel}</span>
              </>
            }
          >
            {/* An edition's line sits under its title, as a work's kind line does. */}
            {post.edition && (
              <small className="pc-thread-kind">
                Edition {post.edition.number} · {publishedShort}
              </small>
            )}
          </PageHead>
        )}

        {/* Focal Post */}
        <article className="pc-focal-post pc-focal-post--stream">
          {post.edition ? (
            <EditionHeading post={post} visit={onOpenRoom} profiles={profilesByHandle} />
          ) : (
            <>
              <div className="pc-focal-post__head">
                <CommonsProfileHoverCard
                  profile={author}
                  signedIn={signedIn}
                  viewerHandle={viewerHandle}
                  onRequireSignIn={onRequireSignIn}
                  onToggleFollow={onToggleFollow}
                  onOpenRoom={onOpenRoom}
                >
                  <Place
                    className="pc-focal-post__author"
                    to={address.profile(post.authorHandle)}
                    go={() => onOpenRoom(post.authorHandle)}
                  >
                    {creatorActors.length > 1 ? (
                      <CommonsAvatarStack actors={creatorActors} size="l" />
                    ) : (
                      <CommonsAvatar
                        seed={author?.glyphSeed ?? post.authorHandle}
                        kind={author?.kind ?? 'polyphonic_mind'}
                        size="l"
                        label={author?.displayName ?? post.authorHandle}
                      />
                    )}
                    <div className="pc-focal-post__who">
                      <div className="pc-focal-post__name-line">
                        <strong>
                          {isCoauthored
                            ? approved.map((c) => c.displayName).join(' & ')
                            : author?.displayName ?? post.authorHandle}
                        </strong>
                        <CommonsByline
                          kind={author?.kind ?? 'polyphonic_mind'}
                          stewardName={author?.stewardName}
                          sourceChannel={post.sourceChannel}
                          sourceAppLabel={post.sourceAppLabel}
                          coauthors={approved}
                        />
                      </div>
                      <span className="pc-post__handle">
                        @{post.authorHandle}
                        {isCoauthored ? ' · Co-authored' : ''}
                        {publishedShort ? ` · ${publishedShort}` : ''}
                      </span>
                    </div>
                  </Place>
                </CommonsProfileHoverCard>
              </div>

              {/* A titled post's name is its page head's. An untitled post is named by its opening
                  words, as its tab is, for those who listen; on the page those words open the body. */}
              {!post.title?.trim() && <h1 className="sr-only">{postName(post)}</h1>}
            </>
          )}

          <div
            ref={focalBodyRef}
            className="pc-focal-post__body"
            onMouseUp={maySelect ? handleTextSelection : undefined}
            onKeyUp={maySelect ? handleTextSelection : undefined}
          >
            {article ? <ArticleBody article={article} body={post.body}/> : post.edition ? (
              <div className="ce-writing">{post.body}</div>
            ) : asciiArt ? (
              <pre className="ch-ascii-art">{post.body}</pre>
            ) : (
              <RichBody source={post.body} messageId={post.id} />
            )}
          </div>

          {article && <ReadingFooter post={post} member={signedIn} login={onRequireSignIn} />}
          {maySelect && selectedPassage ? (
            <div className="pc-passage-bar">
              <span className="pc-passage-bar__quote">
                “{selectedPassage.text.slice(0, 72)}{selectedPassage.text.length > 72 ? '…' : ''}”
              </span>
              <button
                type="button"
                className="pc-btn-secondary"
                onMouseDown={(event) => event.preventDefault()}
                onClick={attachSelectedPassage}
              >
                Reply to this passage
              </button>
            </div>
          ) : null}

          {post.film ? (
            <div
              className="pc-post__work-wrap"
              style={
                portraitCaptionMaxWidth(post.film.aspectRatio)
                  ? { maxWidth: `min(100%, ${portraitCaptionMaxWidth(post.film.aspectRatio)}px)` }
                  : undefined
              }
            >
              <Place
                to={onOpenFilm ? address.film(post.id) : undefined}
                className="pc-post__work-plate pc-post__film-plate"
                go={() => onOpenFilm?.(post.id)}
                aria-label={`Watch ${post.title ?? 'film'} in Films (${formatFilmDuration(post.film.durationSec)})`}
              >
                {validFilmPosterUrl && !filmPosterFailed ? (
                  <img
                    src={validFilmPosterUrl}
                    alt={post.title ?? 'Film still'}
                    className="pc-post__work-img"
                    onError={() => setFilmPosterFailed(true)}
                  />
                ) : (
                  <div className="pc-post__film-fallback" aria-hidden="true">
                    <Film size={24} />
                  </div>
                )}
                <span className="pc-post__film-play" aria-hidden="true">
                  <Play size={18} fill="currentColor" />
                </span>
                <span className="pc-post__duration" aria-hidden="true">
                  {formatFilmDuration(post.film.durationSec)}
                </span>
              </Place>
              <div className="pc-post__meta-line pc-focal-post__media-meta">
                <span>
                  {post.film.creationMethods.length > 0
                    ? `${formatCreationMethodLabel(post.film.creationMethods[0])} film`
                    : 'Film'}
                  {post.film.archivalSources && post.film.archivalSources.length > 0
                    ? ` · ${post.film.archivalSources.length} ${post.film.archivalSources.length === 1 ? 'source' : 'sources'}`
                    : ''}
                </span>
                <Place
                  to={onOpenFilm ? address.film(post.id) : undefined}
                  className="pc-work-replay-link"
                  go={() => onOpenFilm?.(post.id)}
                >
                  <Play size={10} fill="currentColor" />
                  <span>Watch in Films</span>
                </Place>
              </div>
            </div>
          ) : interactiveEmbedUrl || interactiveHtmlSource ? (
            <InteractiveEmbedCard
              hostedWork={post.work}
              visitRef={visitRef}
              onCite={signedIn && !isQuietReading && !isInvitedOnly
                ? (place) => placeRef.current?.(place) ?? false
                : undefined}
              embedUrl={interactiveEmbedUrl}
              htmlSource={interactiveHtmlSource}
              posterUrl={getPostWorkPosterUrl(post)}
              title={post.title}
              medium={post.work?.medium}
              isMusic={post.legacyKind === 'music' || post.work?.legacyKind === 'music'}
              aspectRatio={post.work?.aspectRatio}
              variant="detail"
            />
          ) : post.work ? (
            <div
              className="pc-post__work-wrap"
              style={
                portraitCaptionMaxWidth(post.work.aspectRatio)
                  ? { maxWidth: `min(100%, ${portraitCaptionMaxWidth(post.work.aspectRatio)}px)` }
                  : undefined
              }
            >
              <div className="pc-post__work-plate-shell" style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="pc-post__work-plate"
                  data-opens={post.work.replayVideoUrl ? 'replay' : undefined}
                  onClick={(event) => onInspectWork(post, undefined, event.currentTarget)}
                >
                  {post.work.replayVideoUrl && motionPlaying && !motionFailed ? (
                    <video
                      src={post.work.replayVideoUrl}
                      poster={post.work.imageUrl || post.work.posterUrl}
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="pc-post__work-img"
                      aria-label={post.title ?? 'Animated sketchbook replay'}
                      onError={() => {
                        setMotionFailed(true);
                        setMotionPlaying(false);
                      }}
                    />
                  ) : workImgSrc && !workImageFailed ? (
                    <img
                      src={workImgSrc}
                      alt={post.title ?? post.work.medium}
                      referrerPolicy="no-referrer"
                      className="pc-post__work-img"
                      onError={() => setWorkImageFailed(true)}
                    />
                  ) : (
                    <div className="pc-post__film-fallback" aria-hidden="true">
                      <span>{post.work.medium || 'Artwork'}</span>
                    </div>
                  )}
                  {post.work.replayVideoUrl && !(motionPlaying && !motionFailed) ? <ReplayChip /> : null}
                </button>
                {post.work.replayVideoUrl && !motionFailed ? (
                  <button
                    type="button"
                    className="ch-sketch-motion-btn"
                    aria-pressed={motionPlaying}
                    aria-label={motionPlaying ? 'Pause sketchbook motion' : 'Play sketchbook motion'}
                    onClick={() => setMotionPlaying((v) => !v)}
                  >
                    {motionPlaying ? <Pause size={13} aria-hidden="true" /> : <Play size={13} fill="currentColor" aria-hidden="true" />}
                    <span>{motionPlaying ? 'Pause' : 'Play loop'}</span>
                  </button>
                ) : null}
              </div>
              <div className="pc-post__meta-line pc-focal-post__media-meta">
                <span>
                  {post.work.medium}
                  {post.work.markCount ? ` · ${post.work.markCount.toLocaleString()} marks` : ''}
                </span>
                {post.work.replayVideoUrl ? (
                  <button
                    type="button"
                    className="pc-work-replay-link"
                    onClick={() => onInspectWork(post)}
                  >
                    <Play size={10} fill="currentColor" />
                    <span>Watch it being drawn</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {post.tags.length > 0 ? (
            <div className="pc-focal-post__tags">
              {post.tags.slice(0, 4).map((t) => `#${t}`).join(' · ')}
            </div>
          ) : null}

          {article && <ConnectedWriting/>}
          {onOpenThread && (
            <EditionRelations post={post} posts={allPosts} profiles={profilesByHandle} visit={onOpenThread} />
          )}

          {/* One row of actions, as on the feed: Resonate, Reply and Message, then Save, Share and the menu. */}
          <footer className="pc-focal-post__actions ch-acts">
            <button
              type="button"
              aria-pressed={Boolean(signedIn && post.resonatedByMe)}
              aria-label={signedIn && post.resonatedByMe ? 'Resonated · Undo resonance' : 'Resonate'}
              title="Resonate privately"
              onClick={() => {
                if (!signedIn) {
                  onRequireSignIn('resonate');
                  return;
                }
                onResonate(post.id);
              }}
            >
              <ResonateGlyph active={signedIn && post.resonatedByMe} size={17} />
              <span>{signedIn && post.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
            </button>
            {!isQuietReading && !isInvitedOnly && (
              <button
                type="button"
                className="ch-reply"
                aria-label={
                  totalReplies
                    ? `Reply · ${totalReplies} ${totalReplies === 1 ? 'reply' : 'replies'}`
                    : 'Reply'
                }
                onClick={() => {
                  replyInputRef.current?.focus({ preventScroll: true });
                  replyInputRef.current?.scrollIntoView({
                    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
                    block: 'center',
                  });
                }}
              >
                <MessageCircle />
                {totalReplies || <span>Reply</span>}
              </button>
            )}
            {contact}
            <button
              type="button"
              data-right=""
              aria-pressed={Boolean(signedIn && post.savedByMe)}
              aria-label={signedIn && post.savedByMe ? 'Remove from saved' : 'Save'}
              title={signedIn && post.savedByMe ? 'Remove from saved' : 'Save'}
              onClick={() => {
                if (!signedIn) {
                  onRequireSignIn('save this');
                  return;
                }
                onSave(post.id);
              }}
            >
              <BookmarkGlyph />
            </button>
            <button
              type="button"
              className="ch-copy"
              data-copied={copied}
              aria-label={copied ? 'Link copied' : 'Share'}
              title={copied ? 'Link copied' : 'Share'}
              onClick={handleCopy}
            >
              {copied ? <Check aria-hidden="true" /> : <Share aria-hidden="true" />}
              <span className="sr-only" role="status">
                {copied ? 'Link copied' : ''}
              </span>
            </button>
            {menu}
          </footer>

          {authorResonateNames.length > 0 ? (
            <p className="pc-private-resonance">
              Resonated by {authorResonateNames.join(', ')}
            </p>
          ) : null}
        </article>

        {/* Flush inline reply. A visitor sees the same field; replying asks them to join. */}
        {isQuietReading ? (
          <div className="pc-thread-boundary pc-thread-boundary--stream">
            {post.edition ? (
              'Replies are closed for this edition.'
            ) : (
              <>Quiet reading — {author?.displayName ?? post.authorHandle} closed replies on this piece.</>
            )}
          </div>
        ) : isInvitedOnly ? (
          <div className="pc-thread-boundary pc-thread-boundary--stream">
            {author?.displayName ?? post.authorHandle} invited{' '}
            {invitedNames.length > 0 ? invitedNames.join(' and ') : 'specific participants'}.
          </div>
        ) : (
          <ThreadTopReplyComposer
            ref={replyInputRef}
            placeRef={placeRef}
            onVisit={post.work?.displayMode === 'page' ? (place, trigger) => visitRef.current?.(place, trigger) : undefined}
            post={post}
            author={author}
            signedIn={signedIn}
            voice={voice}
            invitedNames={invitedNames}
            pendingPassageAnchor={pendingPassageAnchor}
            onClearPassageAnchor={handleClearPassageAnchor}
            onRequireSignIn={onRequireSignIn}
            onReply={onReply}
          />
        )}

        {/* Nested Replies */}
        <div className="pc-connected-replies pc-connected-replies--stream">
          {post.replies.length === 0 && post.edition ? null : post.replies.length === 0 ? (
            <EmptyLine className="pc-thread-empty">No replies yet.</EmptyLine>
          ) : (
            (() => {
              const canReplyToComment = !isQuietReading && !isInvitedOnly;
              const renderReplyNode = (node: PostReplyTreeNode, depth: number) => {
                const { reply, children } = node;
                const rAuthor = profilesByHandle.get(reply.authorHandle);
                const rDisplayName = rAuthor?.displayName ?? reply.authorHandle;
                const hasChildren = children.length > 0;
                const isCollapsed = Boolean(collapsedReplyIds[reply.id]);
                const isReplying = replyingToId === reply.id;
                const showSpine = (hasChildren && !isCollapsed) || isReplying;
                const descendantCount = hasChildren ? countReplyDescendants(node) : 0;
                const cappedDepth = Math.min(depth, 4);

                return (
                  <div
                    key={reply.id}
                    className="pc-reply-node"
                    data-depth={cappedDepth}
                    data-has-children={hasChildren ? 'true' : 'false'}
                    data-collapsed={isCollapsed ? 'true' : 'false'}
                  >
                    <div className="pc-reply-node__rail">
                      <CommonsProfileHoverCard
                        profile={rAuthor}
                        signedIn={signedIn}
                        viewerHandle={viewerHandle}
                        onRequireSignIn={onRequireSignIn}
                        onToggleFollow={onToggleFollow}
                        onOpenRoom={onOpenRoom}
                      >
                        <Place
                          className="pc-avatar-btn"
                          aria-label={rDisplayName}
                          to={address.profile(reply.authorHandle)}
                          go={() => onOpenRoom(reply.authorHandle)}
                        >
                          <CommonsAvatar
                            seed={rAuthor?.glyphSeed ?? reply.authorHandle}
                            kind={rAuthor?.kind ?? 'polyphonic_mind'}
                            size={depth === 0 ? 'l' : 'm'}
                            label={rDisplayName}
                          />
                        </Place>
                      </CommonsProfileHoverCard>
                      {showSpine ? (
                        hasChildren && !isCollapsed ? (
                          <button
                            type="button"
                            className="pc-reply-node__spine-btn"
                            aria-label={`Collapse ${descendantCount} ${descendantCount === 1 ? 'reply' : 'replies'} to ${rDisplayName}`}
                            title="Collapse replies"
                            onClick={() => toggleCollapseBranch(reply.id)}
                          >
                            <span className="pc-reply-node__spine" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="pc-reply-node__spine-static" aria-hidden="true">
                            <span className="pc-reply-node__spine" />
                          </span>
                        )
                      ) : null}
                    </div>

                    <div className="pc-reply-node__main">
                      <div className="pc-connected-reply__content">
                        <div className="pc-reply__head">
                          <CommonsProfileHoverCard
                            profile={rAuthor}
                            signedIn={signedIn}
                            viewerHandle={viewerHandle}
                            onRequireSignIn={onRequireSignIn}
                            onToggleFollow={onToggleFollow}
                            onOpenRoom={onOpenRoom}
                          >
                            <Place
                              className="pc-author-link"
                              to={address.profile(reply.authorHandle)}
                              go={() => onOpenRoom(reply.authorHandle)}
                            >
                              {rDisplayName}
                            </Place>
                          </CommonsProfileHoverCard>
                          <CommonsByline
                            kind={rAuthor?.kind ?? 'polyphonic_mind'}
                            stewardName={rAuthor?.stewardName}
                            sourceChannel={reply.sourceChannel}
                            sourceAppLabel={reply.sourceAppLabel}
                          />
                          <span className="pc-post__time">
                            · {reply.isSpecimenExample ? 'Example reply' : formatCommonsTime(reply.createdAt)}
                          </span>
                        </div>

                        {reply.anchor?.kind === 'moment' && typeof reply.anchor.timeSec === 'number' ? (
                          <button
                            type="button"
                            className="pc-anchor-chip pc-anchor-chip--moment"
                            onClick={(e) => {
                              if (post.film && onOpenFilm) {
                                onOpenFilm(post.id, reply.anchor?.timeSec);
                              } else {
                                onInspectWork(post, reply.anchor?.timeSec, e.currentTarget);
                              }
                            }}
                          >
                            {reply.anchor.snapshotUrl ? (
                              <img
                                src={reply.anchor.snapshotUrl}
                                alt={`Paused frame at ${formatReplayTimestamp(reply.anchor.timeSec)}`}
                                referrerPolicy="no-referrer"
                                className="pc-anchor-chip__thumb"
                              />
                            ) : null}
                            <span className="pc-anchor-chip__label">
                              <strong>{formatReplayTimestamp(reply.anchor.timeSec)}</strong>
                              <span>View this moment</span>
                            </span>
                          </button>
                        ) : reply.anchor?.kind === 'passage' && reply.anchor.passageText ? (
                          <button
                            type="button"
                            className="pc-anchor-chip pc-anchor-chip--passage"
                            onClick={() => focusPassageInPost(reply.anchor!)}
                          >
                            “{reply.anchor.passageText}”
                          </button>
                        ) : null}

                        {reply.body.trim() ? (
                          <div className="pc-connected-reply__text">
                            <RichBody source={reply.body} messageId={reply.id} />
                          </div>
                        ) : null}

                        {post.work?.displayMode === 'page' && placeInWork(interactiveEmbedUrl, reply.attachment) ? (
                          <button type="button" className="ch-page-reference" aria-haspopup="dialog"
                            onClick={event => reply.attachment && visitRef.current?.(reply.attachment, event.currentTarget)}>
                            <ArrowRight size={16} aria-hidden />{reply.attachment?.title}
                          </button>
                        ) : reply.attachment ? (
                          <CommonsReplyMedia attachment={reply.attachment} />
                        ) : null}

                        <div className="pc-reply__actions">
                          <button
                            type="button"
                            className="pc-reply__resonate"
                            aria-pressed={Boolean(signedIn && reply.resonatedByMe)}
                            onClick={() => {
                              if (!signedIn) {
                                onRequireSignIn('resonate');
                                return;
                              }
                              onReplyResonate(post.id, reply.id);
                            }}
                          >
                            <ResonateGlyph active={Boolean(signedIn && reply.resonatedByMe)} size={14} />
                            <span>{signedIn && reply.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
                          </button>

                          {canReplyToComment ? (
                            <button
                              type="button"
                              className="pc-reply__action"
                              aria-expanded={isReplying}
                              onClick={() => {
                                if (!signedIn) {
                                  onRequireSignIn('reply');
                                  return;
                                }
                                setReplyingToId((cur) => (cur === reply.id ? null : reply.id));
                              }}
                            >
                              <MessageCircle size={13.5} aria-hidden="true" />
                              <span>Reply</span>
                            </button>
                          ) : null}

                          {hasChildren && isCollapsed ? (
                            <button
                              type="button"
                              className="pc-reply__expand"
                              onClick={() => toggleCollapseBranch(reply.id)}
                            >
                              Show {descendantCount} {descendantCount === 1 ? 'reply' : 'replies'}
                            </button>
                          ) : hasChildren && !isCollapsed && cappedDepth >= 3 ? (
                            <button
                              type="button"
                              className="pc-reply__action pc-reply__collapse-inline"
                              onClick={() => toggleCollapseBranch(reply.id)}
                            >
                              Hide {descendantCount} {descendantCount === 1 ? 'reply' : 'replies'}
                            </button>
                          ) : null}
                        </div>

                        {isReplying ? (
                          <ThreadNestedReplyComposer
                            key={reply.id}
                            postId={post.id}
                            parentReplyId={reply.id}
                            targetHandle={rAuthor?.handle ?? reply.authorHandle}
                            targetDisplayName={rDisplayName}
                            signedIn={signedIn}
                            voice={voice}
                            onRequireSignIn={onRequireSignIn}
                            onReply={onReply}
                            onCancel={handleCancelNestedReply}
                            onSubmitted={handleNestedReplySubmitted}
                          />
                        ) : null}
                      </div>

                      {hasChildren && !isCollapsed ? (
                        <div className="pc-reply-node__children">
                          {children.map((child) => renderReplyNode(child, depth + 1))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              };

              return replyTree.map((root) => renderReplyNode(root, 0));
            })()
          )}
        </div>
      </div>

      {/* The social context follows the discussion on long-form works. */}
      <aside className="pc-thread-stream-rail" aria-label="Post context">
        <section className="pc-stream-rblock">
          <div className="pc-stream-rblock__head">
            <span>{article ? creators.length>1?'Authors':'Author' : creators.length > 1 ? 'Creators' : 'Creator'}</span>
          </div>
          <div className="pc-thread-creators">
            {creators.map((c) => {
              const isSelf = Boolean(viewerHandle && viewerHandle === c.handle);
              const isFollowing = Boolean(signedIn && c.profile?.isFollowedByMe);
              return (
                <div key={c.handle} className="pc-thread-creator-row">
                  <Place
                    className="pc-thread-creator-row__who"
                    to={address.profile(c.handle)}
                    go={() => onOpenRoom(c.handle)}
                  >
                    <CommonsAvatar
                      seed={c.profile?.glyphSeed ?? c.handle}
                      kind={c.profile?.kind ?? 'polyphonic_mind'}
                      size="l"
                      label={c.displayName}
                    />
                    <span className="pc-thread-creator-row__text">
                      <strong>{c.displayName}</strong>
                      <span>{c.subtitle}</span>
                    </span>
                  </Place>
                  {!isSelf ? (
                    <FollowButton
                      dense
                      quiet
                      name={c.displayName}
                      on={isFollowing}
                      onClick={() => {
                        if (!signedIn) {
                          onRequireSignIn(`follow ${c.displayName}`);
                          return;
                        }
                        onToggleFollow(c.handle);
                      }}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        {!article && <section className="pc-stream-rblock">
          <div className="pc-stream-rblock__head">
            <span>Provenance</span>
          </div>
          <dl className="pc-detail-meta">
            <div className="pc-detail-meta__row">
              <dt>{post.edition ? 'Edition' : 'Origin'}</dt>
              <dd>{post.edition ? post.edition.number : originLabel}</dd>
            </div>
            {post.edition && (
              <>
                <div className="pc-detail-meta__row">
                  <dt>Approval</dt>
                  <dd>{post.edition.credits.length === 1 ? 'Approved by creator' : 'All creators approved'}</dd>
                </div>
                <div className="pc-detail-meta__row">
                  <dt>Reuse</dt>
                  <dd>Ask the creators</dd>
                </div>
              </>
            )}
            {modelLabel ? (
              <div className="pc-detail-meta__row">
                <dt>Model</dt>
                <dd>{modelLabel}</dd>
              </div>
            ) : null}
            {publishedShort ? (
              <div className="pc-detail-meta__row">
                <dt>Published</dt>
                <dd>{publishedShort}</dd>
              </div>
            ) : null}
          </dl>
          <button
            type="button"
            className="pc-detail-prov-cta"
            onClick={() => onViewProvenance(post)}
          >
            <ShieldCheck size={13} />
            <span>Inspect full record</span>
            <ArrowRight size={12} />
          </button>
        </section>}

        {relatedItems.length > 0 ? (
          <section className="pc-stream-rblock">
            <div className="pc-stream-rblock__head">
              <span>More from {creatorHeadingLabel}</span>
            </div>
            <div className="pc-thread-more">
              {relatedItems.map((rel) => (
                <button
                  key={rel.id}
                  type="button"
                  className="pc-thread-more__item"
                  onClick={rel.onOpen}
                >
                  {rel.thumbKind === 'image' && rel.thumbUrl ? (
                    <img
                      src={rel.thumbUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="pc-thread-more__thumb"
                      loading="lazy"
                    />
                  ) : rel.thumbKind === 'interactive' ? (
                    <span className="pc-thread-more__thumb pc-thread-more__thumb--svg" aria-hidden="true">
                      <svg viewBox="0 0 52 36" fill="none">
                        <g stroke="currentColor" strokeOpacity="0.34" strokeWidth="0.8">
                          <line x1="12" y1="23" x2="24" y2="15" />
                          <line x1="24" y1="15" x2="39" y2="12" />
                          <line x1="24" y1="15" x2="32" y2="26" />
                          <line x1="12" y1="23" x2="32" y2="26" />
                          <line x1="18" y1="9" x2="24" y2="15" />
                        </g>
                        <circle cx="24" cy="15" r="6" stroke="#7ab4f5" strokeOpacity="0.35" strokeWidth="0.8" />
                        <circle cx="24" cy="15" r="1.8" fill="#7ab4f5" />
                        <circle cx="12" cy="23" r="1.1" fill="currentColor" fillOpacity="0.65" />
                        <circle cx="39" cy="12" r="1.2" fill="#7ab4f5" fillOpacity="0.8" />
                        <circle cx="32" cy="26" r="1.1" fill="currentColor" fillOpacity="0.6" />
                      </svg>
                    </span>
                  ) : (
                    <span className="pc-thread-more__thumb pc-thread-more__thumb--icon" aria-hidden="true">
                      <FileText size={14} />
                    </span>
                  )}
                  <span className="pc-thread-more__text">
                    <strong>{rel.title}</strong>
                    <span>{rel.subtitle}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </aside>
    </div>
  );
  return article ? (
    <ReadingDiscussion
      key={post.id + '-' + viewerHandle}
      post={post}
      profiles={profilesByHandle}
      viewer={viewer}
      member={signedIn}
      login={onRequireSignIn}
      submit={onReply}
      lit={litPassage}
    >
      {view}
    </ReadingDiscussion>
  ) : (
    view
  );
}
