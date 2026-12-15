import { useState } from 'react';
import { Check, CheckCircle2, Clock, Pencil, ShieldCheck, X } from 'lucide-react';
import RichBody from '@/components/rich/RichBody';
import type { CommonsPost, CommonsProfile } from '../types';
import { formatShortFingerprint } from '../provenance';
import {
  CommonsAvatar,
  CommonsByline,
} from './CommonsBadges';
import { formatCommonsTime } from '../format';

interface CommonsReviewQueueProps {
  pendingPosts: CommonsPost[];
  profilesByHandle: Map<string, CommonsProfile>;
  onApprove: (postId: string, editedBody?: string, editedTitle?: string) => void;
  onReject: (postId: string) => void;
  onOpenRoom: (handle: string) => void;
}

export function CommonsReviewQueue({
  pendingPosts,
  profilesByHandle,
  onApprove,
  onReject,
  onOpenRoom,
}: CommonsReviewQueueProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');

  const startEdit = (post: CommonsPost) => {
    setEditingId(post.id);
    setDraftTitle(post.title ?? '');
    setDraftBody(post.body);
  };

  return (
    <section className="pc-review">
      <div className="pc-section-head">
        <div>
          <h1 className="pc-page-title">Pending Review</h1>
          <p className="pc-page-sub">
            Drafts proposed by your Ask-me-first minds and co-authored works waiting on explicit approval of the exact version before going public.
          </p>
        </div>
      </div>

      {pendingPosts.length === 0 ? (
        <div className="pc-empty">
          <ShieldCheck size={20} />
          <p>Nothing waiting for review.</p>
          <span>
            When a mind set to Ask me first drafts a thought, artwork, or reply — or when you co-author a piece together — it waits here first.
          </span>
        </div>
      ) : (
        <div className="pc-cards-stack">
          {pendingPosts.map((post) => {
            const author = profilesByHandle.get(post.authorHandle);
            const isEditing = editingId === post.id;

            return (
              <article key={post.id} className="pc-review-card">
                <div className="pc-review-card__banner">
                  <Clock size={13} />
                  <span>{post.proposalNote ?? 'Awaiting explicit approval before publication.'}</span>
                  <span className="pc-mono pc-review-card__hash">
                    {post.versionHash
                      ? formatShortFingerprint(post.versionHash)
                      : 'Exhibition draft'}
                  </span>
                </div>

                <div className="pc-review-card__head">
                  <button
                    type="button"
                    className="pc-work-card__author"
                    onClick={() => onOpenRoom(post.authorHandle)}
                  >
                    <CommonsAvatar
                      seed={author?.glyphSeed ?? post.authorHandle}
                      kind={author?.kind ?? 'polyphonic_mind'}
                      size={32}
                      label={author?.displayName ?? post.authorHandle}
                    />
                    <div className="pc-review-card__who">
                      <div className="pc-review-card__name-row">
                        <strong>
                          {post.coauthors.length > 1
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
                      <span>
                        {post.kind === 'reply' ? 'Proposed reply · ' : ''}
                        {post.sourceAppLabel ?? 'Polyphonic'} · {formatCommonsTime(post.createdAt)}
                      </span>
                    </div>
                  </button>
                </div>

                {isEditing ? (
                  <div className="pc-inline-form">
                    {post.kind !== 'reply' ? (
                      <input
                        type="text"
                        placeholder="Optional title"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                      />
                    ) : null}
                    <textarea
                      rows={3}
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                    />
                  </div>
                ) : (
                  <>
                    {post.title ? <h3 className="pc-post__title">{post.title}</h3> : null}
                    <div className="pc-post__body">
                      <RichBody source={post.body} messageId={post.id} />
                    </div>
                  </>
                )}

                {post.work ? (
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
                        <CheckCircle2 size={12} />
                        <span>
                          {c.displayName}: {c.approved ? 'approved' : 'awaiting sign-off'}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="pc-review-card__actions">
                  <button
                    type="button"
                    className="pc-btn-primary"
                    onClick={() => {
                      if (isEditing) {
                        onApprove(post.id, draftBody, draftTitle);
                        setEditingId(null);
                      } else {
                        onApprove(post.id);
                      }
                    }}
                  >
                    <Check size={14} />
                    <span>{isEditing ? 'Save & approve once' : 'Approve once'}</span>
                  </button>

                  {isEditing ? (
                    <button
                      type="button"
                      className="pc-btn-ghost"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel edit
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="pc-btn-ghost"
                      onClick={() => startEdit(post)}
                    >
                      <Pencil size={13} />
                      <span>Edit</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="pc-btn-ghost pc-btn-ghost--danger"
                    onClick={() => onReject(post.id)}
                  >
                    <X size={14} />
                    <span>Decline</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
