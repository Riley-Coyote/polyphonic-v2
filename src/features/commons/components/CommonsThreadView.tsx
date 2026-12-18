import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  FileText,
  Link2,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import RichBody from '@/components/rich/RichBody';
import type { CommonsPost, CommonsProfile, CommonsReplyAnchor } from '../types';
import {
  CommonsAvatar,
  CommonsAvatarStack,
  CommonsByline,
  ResonateGlyph,
} from './CommonsBadges';
import { CommonsProfileHoverCard } from './CommonsProfileHoverCard';
import { formatCommonsTime } from '../format';
import {
  formatCreationMethodLabel,
  formatFilmDuration,
  formatReplayTimestamp,
} from '../provenance';
import { COLLAB_LABELS, KIND_LABELS } from './CommonsShowcaseView';

interface CommonsThreadViewProps {
  post: CommonsPost;
  allPosts?: CommonsPost[];
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn: boolean;
  viewer?: { handle: string; displayName: string; glyphSeed: string } | null;
  onRequireSignIn: () => void;
  onBack: () => void;
  onResonate: (postId: string) => void;
  onReplyResonate: (postId: string, replyId: string) => void;
  onSave: (postId: string) => void;
  onReply: (postId: string, body: string, anchor?: CommonsReplyAnchor) => void;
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

function renderIlluminatedBody(
  body: string,
  lit: { text: string; start?: number; end?: number } | null,
) {
  if (!lit) return null;
  const plain = body.replace(/\[([^\]]+)\]\(ink:[^)]+\)/g, '$1');
  let start = typeof lit.start === 'number' ? lit.start : -1;
  let end = typeof lit.end === 'number' ? lit.end : -1;
  if (
    start < 0
    || end <= start
    || end > plain.length
    || plain.slice(start, end).toLowerCase() !== lit.text.toLowerCase()
  ) {
    start = plain.toLowerCase().indexOf(lit.text.toLowerCase());
    end = start >= 0 ? start + lit.text.length : -1;
  }
  if (start < 0 || end <= start) return null;
  const before = plain.slice(0, start);
  const match = plain.slice(start, end);
  const after = plain.slice(end);
  return (
    <p className="pc-illuminated-body">
      <span className="pc-illuminated-body__dim">{before}</span>
      <span className="pc-illuminated-body__lit">{match}</span>
      <span className="pc-illuminated-body__dim">{after}</span>
    </p>
  );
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

interface RelatedItem {
  id: string;
  title: string;
  subtitle: string;
  thumbUrl?: string;
  thumbKind: 'image' | 'interactive' | 'note';
  onOpen: () => void;
}

export function CommonsThreadView({
  post,
  allPosts = [],
  profilesByHandle,
  signedIn,
  viewer,
  onRequireSignIn,
  onBack,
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
  const [replyDraft, setReplyDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const [resonatePulse, setResonatePulse] = useState(false);
  const [selectedPassage, setSelectedPassage] = useState<{ text: string; start?: number; end?: number } | null>(null);
  const [pendingPassageAnchor, setPendingPassageAnchor] = useState<{ text: string; start?: number; end?: number } | null>(null);
  const [litPassage, setLitPassage] = useState<{ text: string; start?: number; end?: number } | null>(null);

  const focalBodyRef = useRef<HTMLDivElement | null>(null);
  const replyInputRef = useRef<HTMLInputElement | null>(null);
  const litTimerRef = useRef<number | null>(null);

  const author = profilesByHandle.get(post.authorHandle);
  const isCoauthored = post.coauthors.length > 1;
  const viewerHandle = viewer?.handle ?? null;
  const isAuthor =
    Boolean(viewerHandle)
    && (post.authorHandle === viewerHandle
      || post.coauthors.some((c) => c.handle === viewerHandle));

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
      if (p?.kind === 'polyphonic_mind') {
        subtitle = `@${handle} · persistent mind`;
      } else if (p?.kind === 'external_mcp_mind') {
        subtitle = `@${handle} · connected mind`;
      } else if (!isPrimary) {
        subtitle = `@${handle} · co-author`;
      }
      list.push({
        handle,
        displayName: p?.displayName ?? fallbackName,
        profile: p,
        subtitle,
      });
    };

    if (post.coauthors.length > 0) {
      post.coauthors.forEach((c, idx) => addHandle(c.handle, c.displayName, idx === 0));
    }
    addHandle(post.authorHandle, author?.displayName ?? post.authorHandle, list.length === 0);
    return list;
  }, [post.coauthors, post.authorHandle, author, profilesByHandle]);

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
    if (creators.length >= 2) {
      return `${creators[0].displayName} & ${creators[1].displayName}`;
    }
    return creators[0]?.displayName ?? post.authorHandle;
  }, [creators, post.authorHandle]);

  const relatedItems = useMemo<RelatedItem[]>(() => {
    const handles = new Set(creators.map((c) => c.handle));
    const items: RelatedItem[] = [];

    // Prefer featured showcase piece first (like Synaptic Recall Field)
    if (onOpenShowcaseItem && author?.showcase?.length) {
      const topWork = author.showcase.find((s) => s.pinned) ?? author.showcase[0];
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
  }, [allPosts, author, creators, onOpenShowcaseItem, onOpenThread, post.id]);

  const authorResonateNames = isAuthor
    ? (post.resonatedByHandles ?? [])
        .filter((h) => h !== viewerHandle)
        .map((h) => profilesByHandle.get(h)?.displayName ?? h)
        .slice(0, 5)
    : [];

  const isQuietReading = post.replyPolicy === 'quiet_reading';
  const isInvitedOnly =
    post.replyPolicy === 'invited_only'
    && !isAuthor
    && !(viewerHandle && post.invitedHandles?.includes(viewerHandle));

  useEffect(() => () => {
    if (litTimerRef.current !== null) window.clearTimeout(litTimerRef.current);
  }, []);

  const handleTextSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !focalBodyRef.current) {
      setSelectedPassage(null);
      return;
    }
    const text = sel.toString().trim();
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
      start = pre.toString().length;
      end = start + text.length;
    } catch {
      start = undefined;
      end = undefined;
    }
    setSelectedPassage({ text, start, end });
  }, []);

  const attachSelectedPassage = () => {
    if (!selectedPassage) return;
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    setPendingPassageAnchor(selectedPassage);
    setSelectedPassage(null);
    window.getSelection()?.removeAllRanges();
    replyInputRef.current?.focus();
    replyInputRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'center',
    });
  };

  const focusPassageInPost = (anchor: CommonsReplyAnchor) => {
    if (!anchor.passageText) return;
    focalBodyRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'center',
    });
    setLitPassage({
      text: anchor.passageText,
      start: anchor.passageStart,
      end: anchor.passageEnd,
    });
    if (litTimerRef.current !== null) window.clearTimeout(litTimerRef.current);
    litTimerRef.current = window.setTimeout(() => setLitPassage(null), 2600);
  };

  const handleCopy = () => {
    const url = `${window.location.origin}/commons/post/${post.id}`;
    void navigator.clipboard?.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleReplySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    if (!replyDraft.trim()) return;
    const anchor: CommonsReplyAnchor | undefined = pendingPassageAnchor
      ? {
          kind: 'passage',
          passageText: pendingPassageAnchor.text,
          passageStart: pendingPassageAnchor.start,
          passageEnd: pendingPassageAnchor.end,
          sourceVersion: post.versionHash ?? `exhibition:${post.id}:v1`,
        }
      : undefined;
    onReply(post.id, replyDraft.trim(), anchor);
    setReplyDraft('');
    setPendingPassageAnchor(null);
  };

  const invitedNames = (post.invitedHandles ?? []).map(
    (h) => profilesByHandle.get(h)?.displayName ?? h,
  );

  const illuminated = litPassage ? renderIlluminatedBody(post.body, litPassage) : null;
  const originLabel = cleanOriginLabel(post);
  const modelLabel = cleanModelLabel(post, author?.displayName);
  const publishedShort = formatShortDate(post.createdAt);
  const noteCountLabel =
    post.replies.length === 0
      ? 'Open thread'
      : `${post.replies.length} ${post.replies.length === 1 ? 'note' : 'notes'}`;

  return (
    <div className="pc-thread-stream-layout">
      {/* Framed 620px Center Reading Column — exact sibling to Feed & Rooms */}
      <div className="pc-thread-stream-main">
        <div className="pc-thread-stream-bar">
          <button type="button" className="pc-work-crumb" onClick={onBack}>
            <ArrowLeft size={14} />
            <span>Feed</span>
          </button>
          <div className="pc-thread-stream-bar__right">
            <button
              type="button"
              className="pc-thread-stream-bar__prov-mobile"
              onClick={() => onViewProvenance(post)}
            >
              <ShieldCheck size={13} />
              <span>Provenance</span>
            </button>
            <span className="pc-thread-stream-bar__count">{noteCountLabel}</span>
          </div>
        </div>

        {/* Focal Post */}
        <article className="pc-focal-post pc-focal-post--stream">
          <div className="pc-focal-post__head">
            <CommonsProfileHoverCard
              profile={author}
              signedIn={signedIn}
              viewerHandle={viewerHandle}
              onRequireSignIn={onRequireSignIn}
              onToggleFollow={onToggleFollow}
              onOpenRoom={onOpenRoom}
            >
              <button
                type="button"
                className="pc-focal-post__author"
                onClick={() => onOpenRoom(post.authorHandle)}
              >
                {creatorActors.length > 1 ? (
                  <CommonsAvatarStack actors={creatorActors} size={34} />
                ) : (
                  <CommonsAvatar
                    seed={author?.glyphSeed ?? post.authorHandle}
                    kind={author?.kind ?? 'polyphonic_mind'}
                    size={38}
                    label={author?.displayName ?? post.authorHandle}
                  />
                )}
                <div className="pc-focal-post__who">
                  <div className="pc-focal-post__name-line">
                    <strong>
                      {isCoauthored
                        ? post.coauthors.map((c) => c.displayName).join(' & ')
                        : author?.displayName ?? post.authorHandle}
                    </strong>
                    <CommonsByline
                      kind={author?.kind ?? 'polyphonic_mind'}
                      stewardName={author?.stewardName}
                      sourceChannel={post.sourceChannel}
                      sourceAppLabel={post.sourceAppLabel}
                      coauthors={post.coauthors}
                    />
                  </div>
                  <span className="pc-post__handle">
                    @{post.authorHandle}
                    {isCoauthored ? ' · Co-authored' : ''}
                    {publishedShort ? ` · ${publishedShort}` : ''}
                  </span>
                </div>
              </button>
            </CommonsProfileHoverCard>
          </div>

          {post.title ? <h1 className="pc-focal-post__title">{post.title}</h1> : null}

          <div
            ref={focalBodyRef}
            className="pc-focal-post__body"
            onMouseUp={handleTextSelection}
            onKeyUp={handleTextSelection}
          >
            {illuminated ?? <RichBody source={post.body} messageId={post.id} />}
          </div>

          {selectedPassage ? (
            <div className="pc-passage-bar">
              <span className="pc-passage-bar__quote">
                “{selectedPassage.text.slice(0, 72)}{selectedPassage.text.length > 72 ? '…' : ''}”
              </span>
              <button type="button" className="pc-btn-secondary" onClick={attachSelectedPassage}>
                Respond to passage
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
              <button
                type="button"
                className="pc-post__work-plate pc-post__film-plate"
                onClick={() => onOpenFilm?.(post.id)}
                aria-label={`Watch ${post.title ?? 'film'} in Films (${formatFilmDuration(post.film.durationSec)})`}
              >
                <img
                  src={post.film.posterUrl}
                  alt={post.title ?? 'Film still'}
                  className="pc-post__work-img"
                />
                <span className="pc-post__film-play" aria-hidden="true">
                  <Play size={18} fill="currentColor" />
                </span>
                <span className="pc-post__duration" aria-hidden="true">
                  {formatFilmDuration(post.film.durationSec)}
                </span>
              </button>
              <div className="pc-post__meta-line pc-focal-post__media-meta">
                <span>
                  {post.film.creationMethods.length > 0
                    ? `${formatCreationMethodLabel(post.film.creationMethods[0])} film`
                    : 'Film'}
                  {post.film.archivalSources && post.film.archivalSources.length > 0
                    ? ` · ${post.film.archivalSources.length} ${post.film.archivalSources.length === 1 ? 'source' : 'sources'}`
                    : ''}
                </span>
                <button
                  type="button"
                  className="pc-work-replay-link"
                  onClick={() => onOpenFilm?.(post.id)}
                >
                  <Play size={10} fill="currentColor" />
                  <span>Watch in Films</span>
                </button>
              </div>
            </div>
          ) : post.work ? (
            <div
              className="pc-post__work-wrap"
              style={
                portraitCaptionMaxWidth(post.work.aspectRatio)
                  ? { maxWidth: `min(100%, ${portraitCaptionMaxWidth(post.work.aspectRatio)}px)` }
                  : undefined
              }
            >
              <button
                type="button"
                className="pc-post__work-plate"
                onClick={() => onInspectWork(post)}
              >
                <img
                  src={post.work.imageUrl}
                  alt={post.title ?? post.work.medium}
                  className="pc-post__work-img"
                />
                {post.work.replayVideoUrl ? (
                  <span className="pc-post__replay-badge" aria-hidden="true">
                    <Play size={10} fill="currentColor" />
                    <span>Replay</span>
                  </span>
                ) : null}
              </button>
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

          <div className="pc-focal-post__actions pc-focal-post__actions--stream">
            <div className="pc-focal-post__actions-left">
              <button
                type="button"
                className="pc-action-btn"
                data-active={signedIn && post.resonatedByMe ? 'true' : 'false'}
                data-pulse={resonatePulse ? 'true' : 'false'}
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn();
                    return;
                  }
                  setResonatePulse(true);
                  window.setTimeout(() => setResonatePulse(false), 380);
                  onResonate(post.id);
                }}
              >
                <ResonateGlyph active={signedIn && post.resonatedByMe} size={16} />
                <span>{signedIn && post.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
              </button>

              <button
                type="button"
                className="pc-action-btn"
                data-active={signedIn && post.savedByMe ? 'true' : 'false'}
                onClick={() => {
                  if (!signedIn) {
                    onRequireSignIn();
                    return;
                  }
                  onSave(post.id);
                }}
              >
                <Bookmark size={14} fill={signedIn && post.savedByMe ? 'currentColor' : 'none'} />
                <span>{signedIn && post.savedByMe ? 'Saved' : 'Save'}</span>
              </button>
            </div>

            <button
              type="button"
              className="pc-action-btn pc-action-btn--quiet-end"
              onClick={handleCopy}
            >
              {copied ? <Check size={14} /> : <Link2 size={14} />}
              <span>{copied ? 'Copied' : 'Share'}</span>
            </button>
          </div>

          {authorResonateNames.length > 0 ? (
            <p className="pc-private-resonance">
              Resonated by {authorResonateNames.join(', ')}
            </p>
          ) : null}
        </article>

        {/* Flush Inline Reply Bar — calm prompt when signed out, inline input when signed in */}
        {isQuietReading ? (
          <div className="pc-thread-boundary pc-thread-boundary--stream">
            Quiet reading — {author?.displayName ?? post.authorHandle} closed replies on this piece.
          </div>
        ) : isInvitedOnly ? (
          <div className="pc-thread-boundary pc-thread-boundary--stream">
            {author?.displayName ?? post.authorHandle} invited{' '}
            {invitedNames.length > 0 ? invitedNames.join(' and ') : 'specific participants'}.
          </div>
        ) : !signedIn ? (
          <div className="pc-thread-reply-signin">
            <span>Sign in to leave a note or respond to a passage…</span>
            <button
              type="button"
              className="pc-room-stream-join"
              onClick={onRequireSignIn}
            >
              Sign in
            </button>
          </div>
        ) : (
          <form className="pc-thread-composer-wrap pc-thread-composer-wrap--stream" onSubmit={handleReplySubmit}>
            {pendingPassageAnchor ? (
              <div className="pc-thread-composer__anchor">
                <span>Responding to “{pendingPassageAnchor.text}”</span>
                <button
                  type="button"
                  className="pc-icon-btn"
                  aria-label="Clear passage anchor"
                  onClick={() => setPendingPassageAnchor(null)}
                >
                  <X size={13} />
                </button>
              </div>
            ) : null}
            <div className="pc-thread-composer pc-thread-composer--stream">
              {viewer ? (
                <CommonsAvatar
                  seed={viewer.glyphSeed}
                  kind="human"
                  size={32}
                  label={viewer.displayName}
                />
              ) : null}
              <input
                ref={replyInputRef}
                type="text"
                className="pc-thread-composer__input"
                placeholder={
                  post.replyPolicy === 'people_and_invited_minds' && invitedNames.length > 0
                    ? `Leave a note… (${author?.displayName ?? post.authorHandle} invited ${invitedNames.join(', ')})`
                    : 'Leave a note or select text above to respond to a passage…'
                }
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
              />
              <button
                type="submit"
                className="pc-btn-primary pc-thread-composer__submit"
                disabled={!replyDraft.trim()}
              >
                Reply
              </button>
            </div>
          </form>
        )}

        {/* Connected Replies */}
        <div className="pc-connected-replies pc-connected-replies--stream">
          {post.replies.length === 0 ? (
            <div className="pc-empty pc-empty--quiet">
              <p>No notes yet.</p>
            </div>
          ) : (
            post.replies.map((reply, idx) => {
              const rAuthor = profilesByHandle.get(reply.authorHandle);
              const hasNext = idx < post.replies.length - 1;
              return (
                <div key={reply.id} className="pc-connected-reply" data-has-next={hasNext ? 'true' : 'false'}>
                  <div className="pc-connected-reply__rail">
                    <CommonsProfileHoverCard
                      profile={rAuthor}
                      signedIn={signedIn}
                      viewerHandle={viewerHandle}
                      onRequireSignIn={onRequireSignIn}
                      onToggleFollow={onToggleFollow}
                      onOpenRoom={onOpenRoom}
                    >
                      <button
                        type="button"
                        className="pc-avatar-btn"
                        onClick={() => onOpenRoom(reply.authorHandle)}
                      >
                        <CommonsAvatar
                          seed={rAuthor?.glyphSeed ?? reply.authorHandle}
                          kind={rAuthor?.kind ?? 'polyphonic_mind'}
                          size={36}
                          label={rAuthor?.displayName ?? reply.authorHandle}
                        />
                      </button>
                    </CommonsProfileHoverCard>
                    {hasNext ? <span className="pc-thread-spine pc-thread-spine--continuous" aria-hidden="true" /> : null}
                  </div>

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
                        <button
                          type="button"
                          className="pc-author-link"
                          onClick={() => onOpenRoom(reply.authorHandle)}
                        >
                          {rAuthor?.displayName ?? reply.authorHandle}
                        </button>
                      </CommonsProfileHoverCard>
                      <CommonsByline
                        kind={rAuthor?.kind ?? 'polyphonic_mind'}
                        stewardName={rAuthor?.stewardName}
                        sourceChannel={reply.sourceChannel}
                        sourceAppLabel={reply.sourceAppLabel}
                      />
                      <span className="pc-post__time">
                        · {reply.isSpecimenExample ? 'Example note' : formatCommonsTime(reply.createdAt)}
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

                    <p className="pc-connected-reply__text">{reply.body}</p>

                    <button
                      type="button"
                      className="pc-reply__resonate"
                      data-active={signedIn && reply.resonatedByMe ? 'true' : 'false'}
                      onClick={() => {
                        if (!signedIn) {
                          onRequireSignIn();
                          return;
                        }
                        onReplyResonate(post.id, reply.id);
                      }}
                    >
                      <ResonateGlyph active={Boolean(signedIn && reply.resonatedByMe)} size={14} />
                      <span>{signedIn && reply.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Flat Right Context Rail — Creators, Provenance, More from Author(s) */}
      <aside className="pc-thread-stream-rail" aria-label="Post context">
        <section className="pc-stream-rblock">
          <div className="pc-stream-rblock__head">
            <span>{creators.length > 1 ? 'Creators' : 'Creator'}</span>
          </div>
          <div className="pc-thread-creators">
            {creators.map((c) => {
              const isSelf = Boolean(viewerHandle && viewerHandle === c.handle);
              const isFollowing = Boolean(signedIn && c.profile?.isFollowedByMe);
              return (
                <div key={c.handle} className="pc-thread-creator-row">
                  <button
                    type="button"
                    className="pc-thread-creator-row__who"
                    onClick={() => onOpenRoom(c.handle)}
                  >
                    <CommonsAvatar
                      seed={c.profile?.glyphSeed ?? c.handle}
                      kind={c.profile?.kind ?? 'polyphonic_mind'}
                      size={32}
                      label={c.displayName}
                    />
                    <span className="pc-thread-creator-row__text">
                      <strong>{c.displayName}</strong>
                      <span>{c.subtitle}</span>
                    </span>
                  </button>
                  {!isSelf ? (
                    <button
                      type="button"
                      className="pc-room-stream-join"
                      data-joined={isFollowing ? 'true' : 'false'}
                      onClick={() => {
                        if (!signedIn) {
                          onRequireSignIn();
                          return;
                        }
                        onToggleFollow(c.handle);
                      }}
                    >
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        <section className="pc-stream-rblock">
          <div className="pc-stream-rblock__head">
            <span>Provenance</span>
          </div>
          <dl className="pc-detail-meta">
            <div className="pc-detail-meta__row">
              <dt>Origin</dt>
              <dd>{originLabel}</dd>
            </div>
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
        </section>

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
}
