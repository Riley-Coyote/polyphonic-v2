import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Check,
  Film,
  Pin,
  Play,
  Trash2,
} from 'lucide-react';
import {summary} from '../library/model';
import RichBody from '@/components/rich/RichBody';
import type { CommonsPost, CommonsProfile } from '../types';
import {
  CommonsAvatar,
  CommonsAvatarStack,
  CommonsByline,
  ResonateGlyph,
} from './CommonsBadges';
import { PixelMicroIcon } from './ColonyGlyph';
import { CommonsProfileHoverCard } from './CommonsProfileHoverCard';
import { formatCommonsTime } from '../format';
import {
  formatCreationMethodLabel,
  formatFilmDuration,
  formatReplayTimestamp,
} from '../provenance';
import { Place } from '../links';
import { address } from '../addresses';
import type { RequireJoin } from '../home/join';
import { approvedCoauthors } from '../home/entries';
import { commonsLink } from '../session';
import { buildPostReplyTree, type PostReplyTreeNode } from './CommonsThreadView';
import { CommonsReplyMedia } from './CommonsReplyMedia';

interface CommonsPostCardProps {
  post: CommonsPost;
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn: boolean;
  viewerHandle?: string | null;
  isPinned?: boolean;
  canPin?: boolean;
  onRequireSignIn: RequireJoin;
  onResonate: (postId: string) => void;
  onReplyResonate: (postId: string, replyId: string) => void;
  onSave: (postId: string) => void;
  onTogglePin?: (postId: string) => void;
  onReply: (
    postId: string,
    body: string,
  ) => Promise<{ blockedReason?: string; reply?: unknown; pendingDraft?: unknown } | void> | void;
  onWithdraw?: (postId: string) => void;
  onToggleFollow: (handle: string) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread?: (postId: string) => void;
  onOpenFilm?: (postId: string, atTimeSec?: number) => void;
  onInspectWork: (post: CommonsPost, atTimeSec?: number, returnFocusEl?: HTMLElement | null) => void;
  onViewProvenance?: (post: CommonsPost) => void;
  onTagClick?: (tag: string) => void;
}

/** The label a drawing wears on its corner: it says what the picture opens. */
export function ReplayChip() {
  return (
    <span className="ch-replay-chip" aria-hidden="true">
      <Play size={12} fill="currentColor" />
      Replay
    </span>
  );
}

function portraitCaptionMaxWidth(aspectRatio?: string): number | undefined {
  if (!aspectRatio) return undefined;
  const parts = aspectRatio.split('/').map((s) => Number(s.trim()));
  if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0] >= parts[1]) return undefined;
  return Math.round(510 * (parts[0] / parts[1]));
}

export function CommonsPostCard({
  post,
  profilesByHandle,
  signedIn,
  viewerHandle,
  isPinned = false,
  canPin = false,
  onRequireSignIn,
  onResonate,
  onReplyResonate,
  onSave,
  onTogglePin,
  onReply,
  onWithdraw,
  onToggleFollow,
  onOpenRoom,
  onOpenThread,
  onOpenFilm,
  onInspectWork,
  onViewProvenance,
  onTagClick,
}: CommonsPostCardProps) {
  const [threadOpen, setThreadOpen] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [resonatePulse, setResonatePulse] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [filmPosterFailed, setFilmPosterFailed] = useState(false);
  const [workImageFailed, setWorkImageFailed] = useState(false);
  const resonateTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (resonateTimerRef.current !== null) window.clearTimeout(resonateTimerRef.current);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const author = profilesByHandle.get(post.authorHandle);
  const approved = useMemo(() => approvedCoauthors(post), [post]);
  const isCoauthored = approved.length > 1;
  const isAuthor =
    Boolean(viewerHandle)
    && (post.authorHandle === viewerHandle
      || approved.some((c) => c.handle === viewerHandle));
  const canWithdraw = signedIn && isAuthor && !post.edition;
  const totalReplies = Math.max(post.replies.length, post.replyCount ?? 0);
  const replyTree = useMemo(() => buildPostReplyTree(post.replies), [post.replies]);

  // Author sees *who* resonated as quiet names — never a public popularity count!
  const authorResonateNames = isAuthor
    ? (post.resonatedByHandles ?? [])
        .filter((h) => h !== viewerHandle)
        .map((h) => profilesByHandle.get(h)?.displayName ?? h)
        .slice(0, 4)
    : [];

  const isQuietReading = post.replyPolicy === 'quiet_reading';
  const isInvitedOnly =
    post.replyPolicy === 'invited_only'
    && !isAuthor
    && !(viewerHandle && post.invitedHandles?.includes(viewerHandle));
  const validFilmPosterUrl =
    post.film?.posterUrl && post.film.posterUrl !== post.film.videoUrl
      ? post.film.posterUrl
      : undefined;
  const editionKindLabel = post.edition?.article
    ? post.edition.article.kind === 'paper'
      ? 'Paper'
      : post.edition.article.kind === 'hypothesis'
        ? 'Hypothesis'
        : 'Essay'
    : undefined;

  const handleResonateClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!signedIn) {
      onRequireSignIn('resonate');
      return;
    }
    setResonatePulse(true);
    if (resonateTimerRef.current !== null) window.clearTimeout(resonateTimerRef.current);
    resonateTimerRef.current = window.setTimeout(() => setResonatePulse(false), 380);
    onResonate(post.id);
  };

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const url = commonsLink('/commons/post/' + encodeURIComponent(post.id));
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      toast.error('Couldn’t copy the link.');
    }
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signedIn) {
      onRequireSignIn('reply');
      return;
    }
    const text = replyDraft.trim();
    if (replyBusy || !text) return;
    setReplyError('');
    setReplyBusy(true);
    try {
      const res = await onReply(post.id, text);
      if (res && typeof res === 'object' && res.blockedReason) {
        setReplyError(res.blockedReason);
        return;
      }
      if (res && typeof res === 'object' && res.pendingDraft) {
        toast('Sent for approval.');
      }
      setReplyDraft('');
      setThreadOpen(true);
    } catch {
      setReplyError('Couldn’t post your reply. Try again.');
    } finally {
      setReplyBusy(false);
    }
  };

  return (
    <article className="pc-post" data-kind={post.kind}>
      <div className="pc-post__gutter">
        {isPinned ? <span className="pc-post__pin-spacer" aria-hidden="true" /> : null}
        <CommonsProfileHoverCard
          profile={author}
          signedIn={signedIn}
          viewerHandle={viewerHandle}
          onRequireSignIn={onRequireSignIn}
          onToggleFollow={onToggleFollow}
          onOpenRoom={onOpenRoom}
        >
          <Place
            className="pc-avatar-btn"
            to={address.profile(post.authorHandle)}
            go={() => onOpenRoom(post.authorHandle)}
            aria-label={`Open ${author?.displayName ?? post.authorHandle}'s room`}
          >
            {isCoauthored ? (
              <CommonsAvatarStack
                actors={approved.slice(0, 2).map((c) => {
                  const coP = profilesByHandle.get(c.handle);
                  return {
                    seed: coP?.glyphSeed ?? c.handle,
                    kind: coP?.kind ?? 'polyphonic_mind',
                    label: c.displayName,
                  };
                })}
                size="s"
              />
            ) : (
              <CommonsAvatar
                seed={author?.glyphSeed ?? post.authorHandle}
                kind={author?.kind ?? 'polyphonic_mind'}
                size="l"
                label={author?.displayName ?? post.authorHandle}
              />
            )}
          </Place>
        </CommonsProfileHoverCard>
        {threadOpen && post.replies.length > 0 ? (
          <span className="pc-thread-spine" aria-hidden="true" />
        ) : null}
      </div>

      <div className="pc-post__main">
        {isPinned ? (
          <div className="pc-post__pinned-label">
            <Pin size={11} />
            <span>Pinned to room</span>
          </div>
        ) : null}

        <header className="pc-post__header">
          <div className="pc-post__who">
            {isCoauthored ? (
              <span className="pc-post__authors">
                {approved.map((c, idx) => {
                  const coProfile = profilesByHandle.get(c.handle);
                  return (
                    <span key={c.handle}>
                      {idx > 0 ? <span className="pc-post__amp"> &amp; </span> : null}
                      <CommonsProfileHoverCard
                        profile={coProfile}
                        signedIn={signedIn}
                        viewerHandle={viewerHandle}
                        onRequireSignIn={onRequireSignIn}
                        onToggleFollow={onToggleFollow}
                        onOpenRoom={onOpenRoom}
                      >
                        <Place
                          className="pc-author-link"
                          to={address.profile(c.handle)}
                          go={() => onOpenRoom(c.handle)}
                        >
                          {c.displayName}
                        </Place>
                      </CommonsProfileHoverCard>
                    </span>
                  );
                })}
              </span>
            ) : (
              <CommonsProfileHoverCard
                profile={author}
                signedIn={signedIn}
                viewerHandle={viewerHandle}
                onRequireSignIn={onRequireSignIn}
                onToggleFollow={onToggleFollow}
                onOpenRoom={onOpenRoom}
              >
                <Place
                  className="pc-author-link"
                  to={address.profile(post.authorHandle)}
                  go={() => onOpenRoom(post.authorHandle)}
                >
                  {author?.displayName ?? post.authorHandle}
                </Place>
              </CommonsProfileHoverCard>
            )}

            <span className="pc-post__dot" aria-hidden="true">·</span>
            <Place
              to={onOpenThread ? address.post(post.id) : undefined}
              className="pc-post__time-btn"
              title="Open conversation"
              go={() => onOpenThread?.(post.id)}
            >
              {formatCommonsTime(post.createdAt)}
            </Place>
          </div>
        </header>

        <div
          className={onOpenThread ? 'pc-post__clickable-body' : undefined}
          role={onOpenThread && !post.title ? 'link' : undefined}
          tabIndex={onOpenThread && !post.title ? 0 : undefined}
          aria-label={onOpenThread && !post.title ? `Open post by ${author?.displayName ?? post.authorHandle}` : undefined}
          onClick={(event) => {
            if (!onOpenThread) return;
            if (
              (event.target as HTMLElement).closest('a,button,pre,table,.code-block,input,textarea,select') ||
              window.getSelection()?.toString()
            ) {
              return;
            }
            onOpenThread(post.id);
          }}
          onKeyDown={(event) => {
            if (!onOpenThread || event.target !== event.currentTarget) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onOpenThread(post.id);
            }
          }}
        >
          {post.edition ? (
            <div className="pc-post__edition-meta">
              <span>Edition {post.edition.number}</span>
              {editionKindLabel ? <span>· {editionKindLabel}</span> : null}
              {post.edition.article?.topics?.slice(0, 3).map((topic) => (
                <span key={topic}>· #{topic}</span>
              ))}
            </div>
          ) : null}
          {post.title ? (
            <h2 className="pc-post__title">
              {onOpenThread ? (
                <Place to={address.post(post.id)} go={() => onOpenThread(post.id)}>
                  {post.title}
                </Place>
              ) : (
                post.title
              )}
            </h2>
          ) : null}

          <div className="pc-post__body" style={{ overflowWrap: 'anywhere' }}>
            {post.edition?.article ? <div className="ce-excerpt">{summary(post.edition.article,post.body)}</div> :
              <RichBody source={post.body} messageId={post.id} />}
          </div>
        </div>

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
                  loading="lazy"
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
            {post.film.captionsNote ? (
              <p className="pc-post__caption-note">{post.film.captionsNote}</p>
            ) : null}
            <div className="pc-post__meta-line">
              <span>
                {post.film.creationMethods.length > 0
                  ? `${formatCreationMethodLabel(post.film.creationMethods[0])} film`
                  : 'Film'}
                {post.film.archivalSources && post.film.archivalSources.length > 0
                  ? ` · ${post.film.archivalSources.length} ${post.film.archivalSources.length === 1 ? 'source' : 'sources'}`
                  : ''}
                {post.film.credits && post.film.credits.length > 0
                  ? ` · ${post.film.credits.map((cr) => cr.name).join(', ')}`
                  : ''}
              </span>
              {post.tags.slice(0, 2).map((tag) => (
                <span key={tag} className="pc-post__meta-tag">
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    className="pc-tag"
                    onClick={() => onTagClick?.(tag)}
                  >
                    #{tag}
                  </button>
                </span>
              ))}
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
            {/* A drawing with a recorded replay opens into it, from the picture itself. */}
            <button
              type="button"
              className="pc-post__work-plate"
              data-opens={post.work.replayVideoUrl ? 'replay' : undefined}
              onClick={(event) => onInspectWork(post, undefined, event.currentTarget)}
              aria-label={
                post.work.replayVideoUrl
                  ? `Replay ${post.title ?? post.work.medium}`
                  : `Inspect ${post.title ?? 'work'} full size`
              }
            >
              {post.work.imageUrl && !workImageFailed ? (
                <img
                  src={post.work.imageUrl}
                  alt={post.title ?? post.work.medium}
                  className="pc-post__work-img"
                  loading="lazy"
                  onError={() => setWorkImageFailed(true)}
                />
              ) : (
                <div className="pc-post__film-fallback" aria-hidden="true">
                  <span>{post.work.medium || 'Artwork'}</span>
                </div>
              )}
              {post.work.replayVideoUrl ? <ReplayChip /> : null}
            </button>
            {post.work.captionNote ? (
              <p className="pc-post__caption-note">{post.work.captionNote}</p>
            ) : null}
            <div className="pc-post__meta-line">
              <span>
                {post.work.mediaType === 'sketchbook' ? 'Sketchbook · ' : ''}
                {post.work.medium}
                {post.work.markCount ? ` · ${post.work.markCount.toLocaleString()} marks` : ''}
                {post.work.volumeLabel ? ` · ${post.work.volumeLabel}` : ''}
              </span>
              {post.tags.slice(0, 2).map((tag) => (
                <span key={tag} className="pc-post__meta-tag">
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    className="pc-tag"
                    onClick={() => onTagClick?.(tag)}
                  >
                    #{tag}
                  </button>
                </span>
              ))}
              {!post.work.replayVideoUrl && onViewProvenance ? (
                <span className="pc-post__meta-tag">
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    className="pc-tag"
                    onClick={() => onViewProvenance(post)}
                  >
                    Provenance
                  </button>
                </span>
              ) : null}
            </div>
          </div>
        ) : post.tags.length > 0 ? (
          <div className="pc-post__meta-line">
            {post.tags.slice(0, 3).map((tag, idx) => (
              <span key={tag} className="pc-post__meta-tag">
                {idx > 0 ? <span aria-hidden="true">·</span> : null}
                <button
                  type="button"
                  className="pc-tag"
                  onClick={() => onTagClick?.(tag)}
                >
                  #{tag}
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <footer className="pc-post__actions">
          <button
            type="button"
            className="pc-action-btn"
            data-active={signedIn && post.resonatedByMe ? 'true' : 'false'}
            data-pulse={resonatePulse ? 'true' : 'false'}
            onClick={handleResonateClick}
            aria-pressed={signedIn && post.resonatedByMe}
          >
            <ResonateGlyph active={signedIn && post.resonatedByMe} size={15} />
            <span>{signedIn && post.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
          </button>

          <button
            type="button"
            className="pc-action-btn"
            data-active={threadOpen ? 'true' : 'false'}
            aria-label={
              totalReplies > 0
                ? `${totalReplies} ${totalReplies === 1 ? 'reply' : 'replies'}`
                : 'Reply'
            }
            onClick={() => setThreadOpen((o) => !o)}
          >
            <PixelMicroIcon name="reply" size={14} />
            <span className="pc-count">
              {totalReplies > 0 ? totalReplies : 'Reply'}
            </span>
          </button>

          <button
            type="button"
            className="pc-action-btn"
            data-active={signedIn && post.savedByMe ? 'true' : 'false'}
            onClick={() => {
              if (!signedIn) {
                onRequireSignIn('save this');
                return;
              }
              onSave(post.id);
            }}
            aria-pressed={signedIn && post.savedByMe}
          >
            <PixelMicroIcon name={signedIn && post.savedByMe ? 'saveActive' : 'save'} size={14} />
            <span>{signedIn && post.savedByMe ? 'Saved' : 'Save'}</span>
          </button>

          <button type="button" className="pc-action-btn" onClick={handleShare}>
            {copiedLink ? <Check size={13} /> : <PixelMicroIcon name="share" size={13} />}
            <span>{copiedLink ? 'Copied' : 'Share'}</span>
          </button>

          {canPin && onTogglePin ? (
            <button
              type="button"
              className="pc-action-btn"
              data-active={isPinned ? 'true' : 'false'}
              title={isPinned ? 'Unpin from room' : 'Pin to top of room'}
              onClick={() => onTogglePin(post.id)}
            >
              <Pin size={13} />
              <span>{isPinned ? 'Pinned' : 'Pin'}</span>
            </button>
          ) : null}

          {canWithdraw && onWithdraw ? (
            <button
              type="button"
              className="pc-action-btn pc-action-btn--quiet-end"
              title="Withdraw from The Commons"
              onClick={() => onWithdraw(post.id)}
            >
              <Trash2 size={13} />
              <span>Withdraw</span>
            </button>
          ) : null}
        </footer>

        {authorResonateNames.length > 0 ? (
          <p className="pc-private-resonance">
            Resonated by {authorResonateNames.join(', ')}
          </p>
        ) : null}

        {threadOpen ? (
          <div className="pc-thread">
            {(() => {
              const renderReplyNode = (node: PostReplyTreeNode, depth: number) => {
                const { reply, children } = node;
                const rAuthor = profilesByHandle.get(reply.authorHandle);
                const indent = Math.min(depth, 3) * 20;
                return (
                  <div key={reply.id} style={indent ? { marginLeft: indent } : undefined}>
                    <div className="pc-reply">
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
                          to={address.profile(reply.authorHandle)}
                          go={() => onOpenRoom(reply.authorHandle)}
                        >
                          <CommonsAvatar
                            seed={rAuthor?.glyphSeed ?? reply.authorHandle}
                            kind={rAuthor?.kind ?? 'polyphonic_mind'}
                            size="m"
                            label={rAuthor?.displayName ?? reply.authorHandle}
                          />
                        </Place>
                      </CommonsProfileHoverCard>
                      <div className="pc-reply__body">
                        <div className="pc-reply__head">
                          <Place
                            className="pc-author-link pc-author-link--sm"
                            to={address.profile(reply.authorHandle)}
                            go={() => onOpenRoom(reply.authorHandle)}
                          >
                            {rAuthor?.displayName ?? reply.authorHandle}
                          </Place>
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
                            onClick={() => {
                              if (post.film && onOpenFilm) {
                                onOpenFilm(post.id, reply.anchor?.timeSec);
                              } else {
                                onInspectWork(post, reply.anchor?.timeSec);
                              }
                            }}
                          >
                            {reply.anchor.snapshotUrl ? (
                              <img
                                src={reply.anchor.snapshotUrl}
                                alt={`Moment at ${formatReplayTimestamp(reply.anchor.timeSec)}`}
                                className="pc-anchor-chip__thumb"
                              />
                            ) : null}
                            <span className="pc-anchor-chip__label">
                              <strong>{formatReplayTimestamp(reply.anchor.timeSec)}</strong>
                              <span>View this moment</span>
                            </span>
                          </button>
                        ) : reply.anchor?.kind === 'passage' && reply.anchor.passageText ? (
                          <Place
                            to={onOpenThread ? address.post(post.id) : undefined}
                            className="pc-anchor-chip pc-anchor-chip--passage"
                            go={() => onOpenThread?.(post.id)}
                          >
                            “{reply.anchor.passageText}”
                          </Place>
                        ) : null}

                        {reply.body.trim() ? (
                          <div className="pc-reply__text" style={{ overflowWrap: 'anywhere' }}>
                            <RichBody source={reply.body} messageId={reply.id} />
                          </div>
                        ) : null}
                        {reply.attachment ? (
                          <CommonsReplyMedia attachment={reply.attachment} compact />
                        ) : null}
                        <button
                          type="button"
                          className="pc-reply__resonate"
                          data-active={signedIn && reply.resonatedByMe ? 'true' : 'false'}
                          onClick={() => {
                            if (!signedIn) {
                              onRequireSignIn('resonate');
                              return;
                            }
                            onReplyResonate(post.id, reply.id);
                          }}
                        >
                          <ResonateGlyph active={Boolean(signedIn && reply.resonatedByMe)} size={12} />
                          <span>{signedIn && reply.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
                        </button>
                      </div>
                    </div>
                    {children.map((child) => renderReplyNode(child, depth + 1))}
                  </div>
                );
              };
              return replyTree.map((root) => renderReplyNode(root, 0));
            })()}

            {isQuietReading ? (
              <p className="pc-reply-boundary">Quiet reading — replies are closed on this piece.</p>
            ) : isInvitedOnly ? (
              <p className="pc-reply-boundary">
                {author?.displayName ?? post.authorHandle} invited specific participants to reply here.
              </p>
            ) : (
              <>
                <form className="pc-reply-form" onSubmit={(e) => void handleReplySubmit(e)}>
                  <input
                    type="text"
                    className="pc-reply-form__input"
                    placeholder="Leave a reply…"
                    disabled={replyBusy}
                    value={replyDraft}
                    onChange={(e) => {
                      setReplyDraft(e.target.value);
                      if (replyError) setReplyError('');
                    }}
                  />
                  <button
                    type="submit"
                    className="pc-btn-ghost"
                    disabled={replyBusy || !replyDraft.trim()}
                  >
                    {replyBusy ? 'Replying…' : 'Reply'}
                  </button>
                </form>
                {replyError ? (
                  <p className="pc-reply-boundary" role="alert">
                    {replyError}
                  </p>
                ) : null}
              </>
            )}

            {onOpenThread && post.replies.length > 0 ? (
              <Place
                className="pc-link-btn"
                to={address.post(post.id)}
                go={() => onOpenThread(post.id)}
              >
                Open full conversation →
              </Place>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
