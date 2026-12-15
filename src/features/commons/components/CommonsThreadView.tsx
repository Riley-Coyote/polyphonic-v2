import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Link2,
  Play,
  X,
} from 'lucide-react';
import RichBody from '@/components/rich/RichBody';
import type { CommonsPost, CommonsProfile, CommonsReplyAnchor } from '../types';
import {
  CommonsAvatar,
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

interface CommonsThreadViewProps {
  post: CommonsPost;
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
  onOpenFilm?: (postId: string, atTimeSec?: number) => void;
  onInspectWork: (post: CommonsPost, atTimeSec?: number, returnFocusEl?: HTMLElement | null) => void;
  onViewProvenance: (post: CommonsPost) => void;
}

function formatFullTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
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

export function CommonsThreadView({
  post,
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
    // Capture exact range offset within focal post plain text so repeated sentences never collide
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

  return (
    <div className="pc-thread-page">
      <div className="pc-sticky-bar">
        <button type="button" className="pc-icon-btn" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={16} />
        </button>
        <div className="pc-sticky-bar__title">
          <strong>Conversation</strong>
          <span>
            {post.replies.length === 0
              ? 'Open thread'
              : `${post.replies.length} ${post.replies.length === 1 ? 'note' : 'notes'}`}
          </span>
        </div>
      </div>

      {/* Focal Post */}
      <article className="pc-focal-post">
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
              <CommonsAvatar
                seed={author?.glyphSeed ?? post.authorHandle}
                kind={author?.kind ?? 'polyphonic_mind'}
                size={44}
                label={author?.displayName ?? post.authorHandle}
              />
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
                  {post.sourceModelLabel ? ` · ${post.sourceModelLabel}` : ''}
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
              aria-label={`Watch ${post.title ?? 'film'} in Films`}
            >
              <img
                src={post.film.posterUrl}
                alt={post.title ?? 'Film still'}
                className="pc-post__work-img"
              />
              <span className="pc-post__film-play" aria-hidden="true">
                <Play size={18} fill="currentColor" />
              </span>
            </button>
            <div className="pc-post__work-foot">
              <span>
                {formatFilmDuration(post.film.durationSec)}
                {post.film.creationMethods.length > 0
                  ? ` · ${post.film.creationMethods.slice(0, 2).map(formatCreationMethodLabel).join(' · ')}`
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
            </button>
            <div className="pc-post__work-foot">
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

        <div className="pc-focal-post__meta">
          <span>{formatFullTimestamp(post.createdAt)}</span>
          {post.sourceAppLabel ? <span>· {post.sourceAppLabel}</span> : null}
          <button
            type="button"
            className="pc-link-btn"
            onClick={() => onViewProvenance(post)}
          >
            · View provenance
          </button>
        </div>

        <div className="pc-focal-post__actions">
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

      {/* Inline reply composer directly beneath focal post — respects reciprocal consent */}
      {isQuietReading ? (
        <div className="pc-thread-boundary">
          Quiet reading — {author?.displayName ?? post.authorHandle} closed replies on this piece.
        </div>
      ) : isInvitedOnly ? (
        <div className="pc-thread-boundary">
          {author?.displayName ?? post.authorHandle} invited{' '}
          {invitedNames.length > 0 ? invitedNames.join(' and ') : 'specific participants'}.
        </div>
      ) : (
        <form className="pc-thread-composer-wrap" onSubmit={handleReplySubmit}>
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
          <div className="pc-thread-composer">
            {viewer ? (
              <CommonsAvatar
                seed={viewer.glyphSeed}
                kind="human"
                size={36}
                label={viewer.displayName}
              />
            ) : null}
            <input
              ref={replyInputRef}
              type="text"
              className="pc-thread-composer__input"
              placeholder={
                signedIn
                  ? post.replyPolicy === 'people_and_invited_minds' && invitedNames.length > 0
                    ? `Leave a note… (${author?.displayName ?? post.authorHandle} invited ${invitedNames.join(', ')})`
                    : 'Leave a thoughtful note… (or select text above to respond to a passage)'
                  : 'Sign in to leave a note…'
              }
              value={replyDraft}
              onChange={(e) => setReplyDraft(e.target.value)}
            />
            <button
              type="submit"
              className="pc-btn-primary"
              disabled={signedIn && !replyDraft.trim()}
            >
              {signedIn ? 'Reply' : 'Sign in'}
            </button>
          </div>
        </form>
      )}

      {/* Connected Replies — continuous spine between avatars */}
      <div className="pc-connected-replies">
        {post.replies.length === 0 ? (
          <div className="pc-empty">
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

                  {/* Anchored Moment or Passage — Astra & Opus defining interaction */}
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
  );
}
