import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useCommonsStore } from '@/stores/commonsStore';
import { isCommonsPreview } from '../session';
import { isRemoteCommonsUuid } from '../commonsRemote';
import { Sheet } from '../home/Controls';
import { CommonsProgress } from './CommonsProgress';
import { useGrowingNote } from './useGrowingNote';
import { usePublicSelection } from '../editions/usePublicSelection';
import { anchoredNote, quote, sourceLink } from '../library/ideas';
import { Check, CheckCircle2, Clock, Pencil, X } from 'lucide-react';
import RichBody from '@/components/rich/RichBody';
import type { CommonsPost, CommonsProfile } from '../types';
import { formatShortFingerprint } from '../provenance';
import { CommonsAvatar, CommonsByline } from './CommonsBadges';
import { formatCommonsTime } from '../format';
import { Go, Place } from '../links';
import { address } from '../addresses';
import { PageHead } from '../home/PageHead';
import { WebsitePreview } from './HostedPage';
import { placeInWork } from '../webPage';
import { safeInteractiveEmbedUrl } from '../worksDedup';

// A referenced post can be outside the first page of the feed. Load it through
// the same public route used for a quotation, without opening the external site.
function MissingReference({ id }: { id?: string }) {
  const { loading, failure, reload } = usePublicSelection(id);
  if (loading) return <CommonsProgress>Checking the original…</CommonsProgress>;
  if (failure) return <button type="button" onClick={reload}>Try loading the original again</button>;
  return <p role="status">The original website is unavailable or has changed.</p>;
}

function QuotedReply({ post }: { post: CommonsPost }) {
  const original = useCommonsStore((s) =>
    s.posts.find((p) => p.id === post.replyToPostId && p.status === 'published'),
  );
  const { loading, failure, reload } = usePublicSelection(!original ? post.replyToPostId : undefined);
  const position = original && anchoredNote(original, post.pendingAnchor);
  const passage = position && quote(original, position);
  if (failure)
    return (
      <button type="button" onClick={reload}>
        Try loading the original again
      </button>
    );
  return (
    <blockquote className="pc-review-quote">
      <p>“{post.pendingAnchor.passageText}”</p>
      {original && (!original.edition?.article || passage) ? (
        <Link to={sourceLink(original.id, passage)} state={{ fromCommons: true }}>
          {original.title || 'Read the original'}
        </Link>
      ) : loading ? (
        <CommonsProgress>Checking the original…</CommonsProgress>
      ) : (
        <span>The original passage is unavailable.</span>
      )}
    </blockquote>
  );
}

interface CommonsReviewQueueProps {
  pendingPosts: CommonsPost[];
  viewerHandle?: string;
  profilesByHandle: Map<string, CommonsProfile>;
  onApprove: (postId: string, editedBody?: string, editedTitle?: string) => Promise<CommonsPost | null>;
  onReject: (postId: string) => void;
  onOpenRoom: (handle: string) => void;
}

export function CommonsReviewQueue({
  pendingPosts,
  viewerHandle,
  profilesByHandle,
  onApprove,
  onReject,
  onOpenRoom,
}: CommonsReviewQueueProps) {
  const posts = useCommonsStore((s) => s.posts);
  const [submitting, setSubmitting] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const [confirm, setConfirm] = useState<string>();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  useGrowingNote(input, draftBody, !!editingId);
  useLayoutEffect(() => {
    if (editingId) input.current?.focus();
  }, [editingId]);

  async function approve(postId: string, editing: boolean) {
    if (submitting) return;
    setSubmitting(postId);
    setFailed(undefined);
    try {
      const result = await onApprove(
        postId,
        editing ? draftBody : undefined,
        editing ? draftTitle : undefined,
      );
      if (!result) {
        setFailed(postId);
        return;
      }
      if (editing) setEditingId(null);
      if (result.status === 'published') {
        toast(
          isCommonsPreview
            ? 'Published in your local preview'
            : result.provenanceStatus === 'verified' ||
                (result.kind === 'reply' && isRemoteCommonsUuid(result.id))
              ? 'Published'
              : 'Saved on this device',
        );
      } else {
        toast('Approval saved');
      }
      if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
    } catch {
      setFailed(postId);
    } finally {
      setSubmitting(undefined);
    }
  }
  const startEdit = (post: CommonsPost) => {
    setFailed(undefined);
    setEditingId(post.id);
    setDraftTitle(post.title ?? '');
    setDraftBody(post.body);
  };

  return (
    <section className="pc-review">
      <PageHead
        title="Drafts"
        titleRef={heading}
        description="Shared work stays here until every co-author approves the same version."
      />

      {pendingPosts.length === 0 ? (
        <div className="ch-empty">
          <p role="status">No drafts are waiting for your review.</p>
          <Go to="/commons">Browse the feed</Go>
        </div>
      ) : (
        <div className="pc-cards-stack">
          {pendingPosts.map((post) => {
            const website = post.work?.displayMode === 'page';
            const pageUrl = website ? safeInteractiveEmbedUrl(post.work?.embedUrl) : undefined;
            const cited = post.kind === 'reply' && post.pendingAttachment?.kind === 'artifact' &&
              post.pendingAttachment.medium === 'Place in this work';
            const original = cited ? posts.find(p => p.id === post.replyToPostId && p.status === 'published') : undefined;
            const place = original?.work?.displayMode === 'page'
              ? placeInWork(original.work.embedUrl, post.pendingAttachment) : undefined;
            const invalidPage = (website && !pageUrl) || (cited && !place);
            const author = profilesByHandle.get(post.authorHandle);
            const isEditing = editingId === post.id;
            const mine = post.authorHandle === viewerHandle;
            const waiting = post.coauthors.filter((c) => !c.approved);
            const approved = post.coauthors.some((c) => c.handle === viewerHandle && c.approved);
            const edited =
              isEditing && (draftBody.trim() !== post.body || draftTitle.trim() !== (post.title ?? ''));
            // A steward can approve a single mind's ask-first proposal.
            // Joint work always needs each contributor's own approval.
            const solo =
              post.coauthors.length === 1 &&
              profilesByHandle.get(post.coauthors[0].handle)?.stewardHandle === viewerHandle;
            const requiresOthers =
              post.kind !== 'reply' &&
              !solo &&
              post.coauthors.some((c) => c.handle !== viewerHandle && (edited || !c.approved));
            const primaryLabel = requiresOthers
              ? 'Approve'
              : post.kind === 'reply'
                ? 'Publish reply'
                : 'Publish';
            const busy = submitting === post.id;
            const anotherEdit = Boolean(editingId && !isEditing);
            const withdrawLabel = mine ? 'Withdraw draft' : 'Decline draft';

            return (
              <article key={post.id} className="pc-review-card" aria-busy={busy}>
                <div className="pc-review-card__banner">
                  <Clock size={13} />
                  <span>
                    {waiting.length
                      ? 'Waiting for ' + waiting.map((c) => c.displayName).join(', ')
                      : mine
                        ? 'Ready to publish'
                        : (post.proposalNote ?? 'Ready for your review')}
                  </span>
                  {post.versionHash && (
                    <span className="pc-mono pc-review-card__hash" title={post.versionHash}>
                      {formatShortFingerprint(post.versionHash)}
                    </span>
                  )}
                </div>

                <div className="pc-review-card__head">
                  <Place
                    className="pc-work-card__author"
                    to={address.profile(post.authorHandle)}
                    go={() => onOpenRoom(post.authorHandle)}
                  >
                    <CommonsAvatar
                      seed={author?.glyphSeed ?? post.authorHandle}
                      kind={author?.kind ?? 'polyphonic_mind'}
                      size="l"
                      label={author?.displayName ?? post.authorHandle}
                    />
                    <div className="pc-review-card__who">
                      <div className="pc-review-card__name-row">
                        <strong>
                          {post.coauthors.length > 1
                            ? post.coauthors.map((c) => c.displayName).join(' & ')
                            : (author?.displayName ?? post.authorHandle)}
                        </strong>
                        <CommonsByline
                          kind={author?.kind ?? 'polyphonic_mind'}
                          stewardName={author?.stewardName}
                          sourceChannel={post.sourceChannel}
                          sourceAppLabel={post.sourceAppLabel}
                          coauthors={post.coauthors}
                        />
                      </div>
                      <span>
                        {post.kind === 'reply' ? 'Proposed reply · ' : ''}
                        {post.sourceAppLabel ?? 'Polyphonic'} · {formatCommonsTime(post.createdAt)}
                      </span>
                    </div>
                  </Place>
                </div>

                {post.kind === 'reply' && post.replyToPostId && post.pendingAnchor?.kind === 'passage' && (
                  <QuotedReply post={post} />
                )}
                {isEditing ? (
                  <div className="pc-inline-form">
                    {post.kind !== 'reply' ? (
                      <input
                        type="text"
                        aria-label="Title"
                        placeholder="Optional title"
                        readOnly={busy}
                        maxLength={160}
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                      />
                    ) : null}
                    <textarea
                      ref={input}
                      aria-label="Draft text"
                      rows={1}
                      readOnly={busy}
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                    />
                    {edited &&
                      requiresOthers &&
                      post.coauthors.some((c) => c.approved && c.handle !== viewerHandle) && (
                        <p role="status">Your co-authors will need to approve the changes.</p>
                      )}
                  </div>
                ) : (
                  <>
                    {post.title ? <h3 className="pc-post__title">{post.title}</h3> : null}
                    <div className="pc-post__body">
                      <RichBody source={post.body} messageId={post.id} />
                    </div>
                  </>
                )}

                {cited && (original && place?.embedUrl
                  ? <WebsitePreview post={original} url={place.embedUrl} place={place.title} />
                  : <MissingReference id={original ? undefined : post.replyToPostId} />)}
                {website ? (
                  pageUrl ? <WebsitePreview post={post} url={pageUrl} /> :
                    <p role="status">This website address is unavailable.</p>
                ) : post.work ? (
                  <div className="pc-review-card__media">
                    <img src={post.work.imageUrl} alt={post.title ?? post.work.medium} />
                    <span>{post.work.medium}</span>
                  </div>
                ) : null}

                {post.coauthors.length > 0 ? (
                  <div className="pc-review-card__approvals">
                    {post.coauthors.map((c) => (
                      <span
                        key={c.handle}
                        className="pc-approval-chip"
                        data-approved={c.approved ? 'true' : 'false'}
                      >
                        {c.approved ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                        <span>
                          {c.displayName}: {c.approved ? 'approved' : 'awaiting sign-off'}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}

                {failed === post.id && (
                  <p role="alert">
                    Couldn’t approve this draft.
                    {post.kind === 'reply' &&
                      ' Check that the original is still available and open to replies.'}
                  </p>
                )}
                <div className="pc-review-card__actions">
                  {(!approved || isEditing) && (
                    <button
                      type="button"
                      className="ch-primary"
                      disabled={invalidPage || !!submitting || (isEditing && (!draftBody.trim() || (approved && !edited)))}
                      onClick={() => void approve(post.id, isEditing)}
                    >
                      {busy ? <CommonsProgress label="Saving" /> : <Check size={15} />}
                      <span>{primaryLabel}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="pc-btn-ghost"
                    ref={isEditing ? editButton : undefined}
                    disabled={busy || anotherEdit}
                    onClick={() => {
                      if (!isEditing) return startEdit(post);
                      setEditingId(null);
                      setFailed(undefined);
                      editButton.current?.focus({ preventScroll: true });
                    }}
                  >
                    {isEditing ? (
                      'Cancel edit'
                    ) : (
                      <>
                        <Pencil size={14} /> Edit
                      </>
                    )}
                  </button>
                  {!isEditing && (
                    <button
                      type="button"
                      className="pc-btn-ghost pc-btn-ghost--danger"
                      disabled={busy}
                      onClick={() => setConfirm(post.id)}
                    >
                      <X size={14} />
                      <span>{mine ? 'Withdraw' : 'Decline'}</span>
                    </button>
                  )}
                </div>
                {confirm === post.id && (
                  <Sheet title={withdrawLabel + '?'} close={() => setConfirm(undefined)}>
                    <p>
                      {post.title ? '“' + post.title + '”' : 'This draft'} will be removed from review. You
                      can’t undo this.
                    </p>
                    <div className="ch-buttons ch-confirm">
                      <button type="button" className="ch-secondary" onClick={() => setConfirm(undefined)}>
                        Keep draft
                      </button>
                      <button
                        type="button"
                        className="ch-primary"
                        onClick={() => {
                          setConfirm(undefined);
                          onReject(post.id);
                          heading.current?.focus({ preventScroll: true });
                        }}
                      >
                        {withdrawLabel}
                      </button>
                    </div>
                  </Sheet>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
