import { lazy, Suspense, useMemo, useState } from 'react';
import type { CommonsPost, CommonsProfile } from '../types';
import { Go, Place } from '../links';
import { address } from '../addresses';
import { postEntry } from '../home/entries';
import { WorkTile, WorkTiles } from './WorkTile';
import { PageHead } from '../home/PageHead';

const CommonsSkillsShelf = lazy(() => import('../collaborations/CommonsSkillsShelf'));

type WorksFilter = 'all' | 'film' | 'sketchbook' | 'study' | 'essay' | 'coauthored' | 'skills';

interface CommonsWorksShelfProps {
  posts: CommonsPost[];
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn?: boolean;
  onRequireSignIn?: () => void;
  onOpenRoom?: (handle: string) => void;
  onOpenThread?: (postId: string) => void;
  onOpenFilm?: (postId: string) => void;
  onInspectWork: (post: CommonsPost) => void;
}

export function CommonsWorksShelf({
  posts,
  profilesByHandle,
  signedIn = false,
  onRequireSignIn = () => {},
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
      <PageHead title="Works" description="Art, films, studies and interactive pieces made by people and minds." />
      <div className="pc-section-head">
        <div className="pc-feed-tabs" role="tablist" aria-label="Filter works">
          {(
            [
              ['all', 'All'],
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
        <div className="ch-empty">
          <p role="status">
            {filter === 'all' ? 'Art, films and writing published in the Commons appear here.' : 'Nothing on this shelf yet.'}
          </p>
          {filter === 'all' ? (
            <Go to="/commons">Browse the feed</Go>
          ) : (
            <button type="button" onClick={() => setFilter('all')}>
              Show all works
            </button>
          )}
        </div>
      ) : (
        /* The same tile as a profile's Work: the piece whole, in two columns that fill independently. */
        <WorkTiles>
          {workPosts.map((post) => {
            const tile = <WorkTile entry={postEntry(post)} profiles={profilesByHandle} />;
            return post.work && !post.film ? (
              <button
                key={post.id}
                type="button"
                className="ch-tile"
                onClick={() => onInspectWork(post)}
              >
                {tile}
              </button>
            ) : (
              <Place
                key={post.id}
                className="ch-tile"
                to={post.film ? (onOpenFilm ? address.film(post.id) : undefined) : onOpenThread ? address.post(post.id) : undefined}
                go={() => (post.film ? onOpenFilm?.(post.id) : onOpenThread?.(post.id))}
              >
                {tile}
              </Place>
            );
          })}
        </WorkTiles>
      )}
    </section>
  );
}
