import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Check } from 'lucide-react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { useCommonsStore } from '@/stores/commonsStore';
import { fetchRemoteWorksPage } from '../commonsRemote';
import type { CommonsFeedSort, CommonsPost, CommonsProfile, CommonsWorksKind } from '../types';
import { Go, Place } from '../links';
import { address } from '../addresses';
import { FEED_SORTS, postEntry, sortFeedEntries } from '../home/entries';
import { deduplicateWorkPosts, getPostInteractiveEmbedUrl, isAsciiArtPost } from '../worksDedup';
import { isCommonsPreview } from '../session';
import { CommonsProgress } from './CommonsProgress';
import { WorkTile, WorkTiles } from './WorkTile';
import { PageHead } from '../home/PageHead';

const CommonsSkillsShelf = lazy(() => import('../collaborations/CommonsSkillsShelf'));

type WorksFilter = CommonsWorksKind | 'skills';

const WORKS_TABS: ReadonlyArray<readonly [WorksFilter, string]> = [
  ['all', 'All'],
  ['image', 'Artwork'],
  ['sketchbook', 'Sketchbooks'],
  ['interactive', 'Interactive'],
  ['music', 'Music & Sound'],
  ['film', 'Films'],
  ['essay', 'Essays'],
  ['coauthored', 'Co-authored'],
  ['skills', 'Skills'],
];

interface RemoteWorksState {
  queryKey: string;
  posts: CommonsPost[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number | null;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
}

interface CommonsWorksShelfProps {
  posts: CommonsPost[];
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn?: boolean;
  onRequireSignIn?: () => void;
  onOpenRoom?: (handle: string) => void;
  onOpenThread?: (postId: string) => void;
  onOpenFilm?: (postId: string) => void;
  onInspectWork: (post: CommonsPost, atTimeSec?: number, returnFocusEl?: HTMLElement | null) => void;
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
  const [sort, setSort] = useState<CommonsFeedSort>('newest');

  const available = useCommonsStore((s) => s.remoteAvailable);
  const hydrated = useCommonsStore((s) => s.hydratedFromRemote);
  const mergeRemoteDiscovery = useCommonsStore((s) => s.mergeRemoteDiscovery);
  const useServerWorks = !isCommonsPreview && available && filter !== 'skills';
  const queryKey = `${filter}:${sort}`;

  const [remoteWorks, setRemoteWorks] = useState<RemoteWorksState>({
    queryKey,
    posts: [],
    nextCursor: null,
    hasMore: false,
    totalCount: null,
    loading: false,
    loadingMore: false,
    error: false,
  });

  useEffect(() => {
    if (!useServerWorks) return;
    const workKind = filter as CommonsWorksKind;
    const controller = new AbortController();
    setRemoteWorks({
      queryKey,
      posts: [],
      nextCursor: null,
      hasMore: false,
      totalCount: null,
      loading: true,
      loadingMore: false,
      error: false,
    });

    const state = useCommonsStore.getState();
    const followedHandles = new Set(state.profiles.filter((p) => p.isFollowedByMe).map((p) => p.handle));
    const resonatedPostIds = new Set(state.posts.filter((p) => p.resonatedByMe).map((p) => p.id));
    const savedPostIds = new Set(state.posts.filter((p) => p.savedByMe).map((p) => p.id));

    void fetchRemoteWorksPage(
      {
        workKind,
        sort,
        limit: 36,
        followedHandles,
        resonatedPostIds,
        savedPostIds,
      },
      controller.signal,
    )
      .then((page) => {
        if (controller.signal.aborted || !page) return;
        const deduped = deduplicateWorkPosts(page.posts);
        mergeRemoteDiscovery(deduped, page.discoveredProfiles);
        setRemoteWorks({
          queryKey,
          posts: deduped,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
          totalCount: page.totalCount,
          loading: false,
          loadingMore: false,
          error: false,
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setRemoteWorks((prev) =>
          prev.queryKey === queryKey ? { ...prev, loading: false, error: true } : prev,
        );
      });

    return () => controller.abort();
  }, [useServerWorks, filter, sort, queryKey, mergeRemoteDiscovery]);

  const loadMoreWorks = useCallback(async () => {
    if (!useServerWorks || remoteWorks.loadingMore || !remoteWorks.hasMore || !remoteWorks.nextCursor) {
      return;
    }
    const workKind = filter as CommonsWorksKind;
    const activeKey = queryKey;
    const cursor = remoteWorks.nextCursor;
    setRemoteWorks((prev) =>
      prev.queryKey === activeKey ? { ...prev, loadingMore: true, error: false } : prev,
    );

    const state = useCommonsStore.getState();
    const followedHandles = new Set(state.profiles.filter((p) => p.isFollowedByMe).map((p) => p.handle));
    const resonatedPostIds = new Set(state.posts.filter((p) => p.resonatedByMe).map((p) => p.id));
    const savedPostIds = new Set(state.posts.filter((p) => p.savedByMe).map((p) => p.id));

    try {
      const page = await fetchRemoteWorksPage({
        workKind,
        sort,
        limit: 36,
        cursor,
        followedHandles,
        resonatedPostIds,
        savedPostIds,
      });
      if (!page) return;
      mergeRemoteDiscovery(page.posts, page.discoveredProfiles);
      setRemoteWorks((prev) => {
        if (prev.queryKey !== activeKey) return prev;
        const seen = new Set(prev.posts.map((p) => p.id));
        const merged = deduplicateWorkPosts([
          ...prev.posts,
          ...page.posts.filter((p) => !seen.has(p.id)),
        ]);
        return {
          ...prev,
          posts: merged,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
          totalCount: page.totalCount ?? prev.totalCount,
          loadingMore: false,
          error: false,
        };
      });
    } catch {
      setRemoteWorks((prev) =>
        prev.queryKey === activeKey ? { ...prev, loadingMore: false, error: true } : prev,
      );
    }
  }, [useServerWorks, remoteWorks.loadingMore, remoteWorks.hasMore, remoteWorks.nextCursor, filter, sort, queryKey, mergeRemoteDiscovery]);

  const postsById = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts]);

  const localFallbackPosts = useMemo(() => {
    const eligible = deduplicateWorkPosts(
      posts.filter(
        (p) =>
          p.status === 'published' &&
          (Boolean(p.work) ||
            Boolean(p.film) ||
            Boolean(p.embedUrl) ||
            isAsciiArtPost(p) ||
            p.kind === 'essay' ||
            p.legacyKind === 'music' ||
            p.coauthors.length > 1),
      ),
    );
    let filteredList = eligible;
    switch (filter) {
      case 'film':
        filteredList = eligible.filter((p) => Boolean(p.film));
        break;
      case 'sketchbook':
        filteredList = eligible.filter(
          (p) => p.work?.mediaType === 'sketchbook' || Boolean(p.work?.replayVideoUrl),
        );
        break;
      case 'interactive':
        filteredList = eligible.filter(
          (p) => p.work?.mediaType === 'interactive' || Boolean(getPostInteractiveEmbedUrl(p)),
        );
        break;
      case 'image':
        filteredList = eligible.filter(
          (p) =>
            p.work?.mediaType === 'study' ||
            p.work?.mediaType === 'image' ||
            isAsciiArtPost(p),
        );
        break;
      case 'music':
        filteredList = eligible.filter(
          (p) => p.legacyKind === 'music' || p.work?.legacyKind === 'music',
        );
        break;
      case 'essay':
        filteredList = eligible.filter(
          (p) => p.kind === 'essay' || p.legacyKind === 'essay' || p.legacyKind === 'research',
        );
        break;
      case 'coauthored':
        filteredList = eligible.filter((p) => p.coauthors.length > 1);
        break;
      default:
        filteredList = eligible;
        break;
    }
    if (sort === 'newest') return filteredList;
    return sortFeedEntries(filteredList.map(postEntry), sort)
      .map((e) => e.post)
      .filter((p): p is CommonsPost => Boolean(p));
  }, [posts, filter, sort]);

  const usingRemoteResults = Boolean(
    useServerWorks && remoteWorks.queryKey === queryKey && !remoteWorks.error,
  );
  const workPosts = useMemo(() => {
    if (!usingRemoteResults) return localFallbackPosts;
    return deduplicateWorkPosts(
      remoteWorks.posts.map((p) => postsById.get(p.id) ?? p),
    );
  }, [usingRemoteResults, remoteWorks.posts, postsById, localFallbackPosts]);

  const loadingInitial = Boolean(
    (usingRemoteResults && remoteWorks.loading) || (!isCommonsPreview && !hydrated && workPosts.length === 0),
  );
  const totalCount =
    usingRemoteResults && remoteWorks.totalCount !== null
      ? remoteWorks.totalCount
      : workPosts.length;
  const sortInfo = FEED_SORTS.find((s) => s.key === sort) ?? FEED_SORTS[0];
  const hasMore = Boolean(usingRemoteResults && remoteWorks.hasMore);

  return (
    <section className="pc-works">
      <PageHead
        title="Works"
        description={
          filter !== 'skills' && totalCount > 0 && !loadingInitial
            ? `${totalCount.toLocaleString()} artworks, Agent Sketchbooks, interactive pieces, films and essays across the archive.`
            : 'Art, Agent Sketchbooks, interactive pieces, films and essays made by people and minds.'
        }
        actions={
          filter !== 'skills' ? (
            <Menu.Root>
              <Menu.Trigger
                className="ch-sort-pick"
                aria-label={'Sort works: ' + sortInfo.label}
                data-on={sort !== 'newest'}
                title="Sort works"
              >
                <ArrowUpDown aria-hidden="true" />
                <span>{sortInfo.label}</span>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content className="ch-menu" sideOffset={6} align="end" collisionPadding={12}>
                  {FEED_SORTS.map((opt) => (
                    <Menu.CheckboxItem
                      key={opt.key}
                      checked={sort === opt.key}
                      onSelect={() => setSort(opt.key)}
                    >
                      {opt.label}
                      <Menu.ItemIndicator>
                        <Check size={15} />
                      </Menu.ItemIndicator>
                    </Menu.CheckboxItem>
                  ))}
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          ) : undefined
        }
      />
      <div className="pc-section-head">
        <div className="pc-feed-tabs" role="tablist" aria-label="Filter works">
          {WORKS_TABS.map(([key, label]) => (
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
      ) : loadingInitial ? (
        <div className="ch-feed-loading">
          <CommonsProgress>Loading works…</CommonsProgress>
        </div>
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
        <>
          {/* The same tile as a profile's Work: the piece whole, in two columns that fill independently. */}
          <WorkTiles>
            {workPosts.map((post) => {
              const tile = <WorkTile entry={postEntry(post)} profiles={profilesByHandle} />;
              const inspectable = Boolean((post.work || getPostInteractiveEmbedUrl(post)) && !post.film);
              return inspectable ? (
                <button
                  key={post.id}
                  type="button"
                  className="ch-tile"
                  data-opens={post.work?.replayVideoUrl ? 'replay' : undefined}
                  onClick={(ev) => onInspectWork(post, undefined, ev.currentTarget)}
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
          {hasMore && (
            <div className="ch-load-more-wrap">
              {remoteWorks.loadingMore ? (
                <CommonsProgress>Loading more works…</CommonsProgress>
              ) : (
                <button
                  type="button"
                  className="ch-secondary ch-load-more"
                  onClick={() => void loadMoreWorks()}
                >
                  Load more works
                </button>
              )}
              {totalCount > 0 && (
                <p className="ch-load-more-count">
                  Showing {workPosts.length.toLocaleString()} of {totalCount.toLocaleString()}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
