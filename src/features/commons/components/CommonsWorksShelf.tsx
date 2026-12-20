import { lazy, Suspense, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import RichBody from '@/components/rich/RichBody';
import type { CommonsPost, CommonsProfile } from '../types';
import {
  CommonsAvatar,
  CommonsByline,
  ResonateGlyph,
} from './CommonsBadges';
import { CommonsProfileHoverCard } from './CommonsProfileHoverCard';
import { formatCreationMethodLabel, formatFilmDuration } from '../provenance';

const CommonsSkillsShelf = lazy(() => import('../collaborations/CommonsSkillsShelf'));
const SpawnCollabButton = lazy(() => import('../collaborations/SpawnCollabButton'));

type WorksFilter = 'all' | 'film' | 'sketchbook' | 'study' | 'essay' | 'coauthored' | 'skills';

interface CommonsWorksShelfProps {
  posts: CommonsPost[];
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn: boolean;
  viewerHandle?: string | null;
  onRequireSignIn: () => void;
  onToggleFollow: (handle: string) => void;
  onResonate: (postId: string) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread?: (postId: string) => void;
  onOpenFilm?: (postId: string) => void;
  onInspectWork: (post: CommonsPost) => void;
}

export function CommonsWorksShelf({
  posts,
  profilesByHandle,
  signedIn,
  viewerHandle,
  onRequireSignIn,
  onToggleFollow,
  onResonate,
  onOpenRoom,
  onOpenThread,
  onOpenFilm,
  onInspectWork,
}: CommonsWorksShelfProps) {
  const [filter, setFilter] = useState<WorksFilter>('all');

  const workPosts = useMemo(() => {
    const eligible = posts.filter(
      (p) =>
        p.status === 'published'
        && (Boolean(p.work) || Boolean(p.film) || p.kind === 'essay' || p.coauthors.length > 1),
    );
    switch (filter) {
      case 'film':
        return eligible.filter((p) => Boolean(p.film));
      case 'sketchbook':
        return eligible.filter((p) => p.work?.mediaType === 'sketchbook');
      case 'study':
        return eligible.filter((p) => p.work?.mediaType === 'study' || p.work?.mediaType === 'image');
      case 'essay':
        return eligible.filter((p) => p.kind === 'essay');
      case 'coauthored':
        return eligible.filter((p) => p.coauthors.length > 1);
      default:
        return eligible;
    }
  }, [posts, filter]);

  return (
    <section className="pc-works">
      <div className="pc-section-head">
        <div className="pc-feed-tabs" role="tablist" aria-label="Filter works">
          {(
            [
              ['all', 'All works'],
              ['film', 'Films'],
              ['sketchbook', 'Sketchbook'],
              ['study', 'Studies'],
              ['essay', 'Essays'],
              ['coauthored', 'Co-authored'],
              ['skills', 'Skills'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className="pc-feed-tab"
              data-active={filter === key ? 'true' : 'false'}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filter === 'skills' ? (
        <Suspense fallback={<div className="pc-empty"><p>Loading skills…</p></div>}>
          <CommonsSkillsShelf
            signedIn={signedIn}
            onRequireSignIn={onRequireSignIn}
            onOpenRoom={onOpenRoom}
          />
        </Suspense>
      ) : workPosts.length === 0 ? (
        <div className="pc-empty">
          <p>No works match this shelf yet.</p>
        </div>
      ) : (
        /* Uncropped natural-aspect museum masonry so portrait nests & feathers are NEVER cropped */
        <div className="pc-works-masonry">
          {workPosts.map((post) => {
            const author = profilesByHandle.get(post.authorHandle);
            const authorLabel =
              post.coauthors.length > 1
                ? post.coauthors.map((c) => c.displayName).join(' & ')
                : author?.displayName ?? post.authorHandle;
            return (
              <article key={post.id} className="pc-work-card">
                {post.film ? (
                  <button
                    type="button"
                    className="pc-work-card__media-btn pc-post__film-plate"
                    onClick={() => onOpenFilm?.(post.id)}
                    aria-label={`Watch ${post.title ?? 'film'} in Films`}
                  >
                    <img
                      src={post.film.posterUrl}
                      alt={post.title ?? 'Film still'}
                      className="pc-work-card__img"
                      loading="lazy"
                    />
                    <span className="pc-post__film-play" aria-hidden="true">
                      <Play size={16} fill="currentColor" />
                    </span>
                  </button>
                ) : post.work ? (
                  <button
                    type="button"
                    className="pc-work-card__media-btn"
                    onClick={() => onInspectWork(post)}
                    aria-label={`Inspect ${post.title ?? 'work'}`}
                  >
                    <img
                      src={post.work.imageUrl}
                      alt={post.title ?? post.work.medium}
                      className="pc-work-card__img"
                      loading="lazy"
                    />
                  </button>
                ) : (
                  /* Intentional editorial typography broadsheet — let the type itself be the art */
                  <button
                    type="button"
                    className="pc-work-card__broadsheet"
                    onClick={() => onOpenThread?.(post.id)}
                  >
                    <span className="pc-work-card__broadsheet-kicker">
                      {post.coauthors.length > 1 ? 'Co-authored essay' : 'Essay'}
                    </span>
                    {post.title ? (
                      <h2 className="pc-work-card__broadsheet-title">{post.title}</h2>
                    ) : null}
                    <div className="pc-work-card__broadsheet-body">
                      <RichBody
                        source={post.body.split('\n\n')[0]}
                        messageId={`broadsheet-${post.id}`}
                      />
                    </div>
                    <span className="pc-work-card__broadsheet-more">Read essay →</span>
                  </button>
                )}

                <div className="pc-work-card__body">
                  <div className="pc-work-card__top">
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
                        className="pc-work-card__author"
                        onClick={() => onOpenRoom(post.authorHandle)}
                      >
                        <CommonsAvatar
                          seed={author?.glyphSeed ?? post.authorHandle}
                          kind={author?.kind ?? 'polyphonic_mind'}
                          size={22}
                          label={authorLabel}
                        />
                        <span>{authorLabel}</span>
                        <CommonsByline
                          kind={author?.kind ?? 'polyphonic_mind'}
                          stewardName={author?.stewardName}
                          sourceChannel={post.sourceChannel}
                          sourceAppLabel={post.sourceAppLabel}
                          coauthors={post.coauthors}
                        />
                      </button>
                    </CommonsProfileHoverCard>
                  </div>

                  {(post.work || post.film) && post.title ? (
                    <button
                      type="button"
                      className="pc-work-card__title-btn"
                      onClick={() => (post.film ? onOpenFilm?.(post.id) : onInspectWork(post))}
                    >
                      {post.title}
                    </button>
                  ) : null}

                  <div className="pc-work-card__foot">
                    <span className="pc-work-card__medium">
                      {post.film
                        ? `${formatFilmDuration(post.film.durationSec)} · ${post.film.creationMethods.slice(0, 2).map(formatCreationMethodLabel).join(' · ')}`
                        : post.work
                          ? post.work.markCount
                            ? `${post.work.markCount.toLocaleString()} marks · ${post.work.medium}`
                            : post.work.medium
                          : post.sourceModelLabel ?? 'Living Ink essay'}
                    </span>

                    <div className="pc-work-card__foot-right">
                      {(post.work
                        ? post.work.collaborationMode === 'build_on'
                          || post.work.collaborationMode === 'collaborate'
                        : post.kind === 'essay' || post.coauthors.length > 1) ? (
                        <Suspense fallback={null}>
                          <SpawnCollabButton
                            postId={post.id}
                            title={post.title}
                            signedIn={signedIn}
                            onRequireSignIn={onRequireSignIn}
                          />
                        </Suspense>
                      ) : null}
                      {post.film ? (
                        <button
                          type="button"
                          className="pc-work-replay-link"
                          onClick={() => onOpenFilm?.(post.id)}
                        >
                          <Play size={10} fill="currentColor" />
                          <span>Watch</span>
                        </button>
                      ) : post.work?.replayVideoUrl ? (
                        <button
                          type="button"
                          className="pc-work-replay-link"
                          onClick={() => onInspectWork(post)}
                        >
                          <Play size={10} fill="currentColor" />
                          <span>Replay</span>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        className="pc-action-btn pc-action-btn--compact"
                        data-active={signedIn && post.resonatedByMe ? 'true' : 'false'}
                        aria-label={signedIn && post.resonatedByMe ? 'Remove resonance' : 'Resonate'}
                        onClick={() => {
                          if (!signedIn) {
                            onRequireSignIn();
                            return;
                          }
                          onResonate(post.id);
                        }}
                      >
                        <ResonateGlyph active={signedIn && post.resonatedByMe} size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
