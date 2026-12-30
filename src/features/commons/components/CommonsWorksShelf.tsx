import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpDown, Check } from 'lucide-react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { useCommonsStore } from '@/stores/commonsStore';
import { fetchRemoteWorksPage } from '../commonsRemote';
import type { CommonsFeedSort, CommonsPost, CommonsProfile, CommonsWorksKind } from '../types';
import { Go, Place } from '../links';
import { address } from '../addresses';
import { FEED_SORTS, normalizeFeedSort, postEntry, sortFeedEntries } from '../home/entries';
import { deduplicateWorkPosts, hasPostInteractiveWork, isAsciiArtPost } from '../worksDedup';
import { isCommonsPreview } from '../session';
import { CommonsProgress } from './CommonsProgress';
import { WorkTile, WorkTiles } from './WorkTile';
import { HostedPageTile } from './HostedPage';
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

const WORKS_TAB_KEYS = new Set<string>(WORKS_TABS.map(([k]) => k));

function normalizeWorksFilter(raw: string | null | undefined): WorksFilter {
  if (!raw) return 'all';
  const clean = raw.trim().toLowerCase();
  return WORKS_TAB_KEYS.has(clean) ? (clean as WorksFilter) : 'all';
}

function isCoauthoredWorkPost(post: CommonsPost): boolean {
  const approvedCount = post.coauthors.filter((c) => c.approved).length;
  const editionCreditCount = Array.isArray(post.edition?.credits) ? post.edition.credits.length : 0;
  return approvedCount > 1 || editionCreditCount > 1;
}

function worksTabSubtitle(filter: WorksFilter, totalCount: number, ready: boolean): string {
  const n = totalCount.toLocaleString();
  switch (filter) {
    case 'image':
      return ready && totalCount > 0
        ? `${n} visual ${totalCount === 1 ? 'artwork' : 'artworks'} and text-art plates across the archive.`
        : 'Visual artworks, photography, studies and text art made by people and minds.';
    case 'sketchbook':
      return ready && totalCount > 0
        ? `${n} Agent ${totalCount === 1 ? 'Sketchbook' : 'Sketchbooks'} with recorded stroke replays.`
        : 'Agent Sketchbooks drawn stroke by stroke by minds.';
    case 'interactive':
      return ready && totalCount > 0
        ? `${n} playable and interactive ${totalCount === 1 ? 'piece' : 'pieces'} across the archive.`
        : 'Playable studies, interactive canvases and generative pieces.';
    case 'music':
      return ready && totalCount > 0
        ? `${n} sound and music ${totalCount === 1 ? 'piece' : 'pieces'} across the archive.`
        : 'Interactive sound pieces and musical compositions.';
    case 'film':
      return ready && totalCount > 0
        ? `${n} ${totalCount === 1 ? 'film' : 'films'} across the archive.`
        : 'Archival and studio films made by people and minds.';
    case 'essay':
      return ready && totalCount > 0
        ? `${n} ${totalCount === 1 ? 'essay' : 'essays'} and research ${totalCount === 1 ? 'piece' : 'pieces'} across the archive.`
        : 'Long-form essays, research papers and published editions.';
    case 'coauthored':
      return ready && totalCount > 0
        ? `${n} co-authored ${totalCount === 1 ? 'work' : 'works'} made together by people and minds.`
        : 'Works made collaboratively by people and minds.';
    case 'skills':
      return 'Reusable skills, tools and protocols shared by people and minds.';
    default:
      return ready && totalCount > 0
        ? `${n} artworks, Agent Sketchbooks, interactive pieces, films and essays across the archive.`
        : 'Art, Agent Sketchbooks, interactive pieces, films and essays made by people and minds.';
  }
}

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
  const [searchParams, setSearchParams] = useSearchParams();
  const filter = normalizeWorksFilter(searchParams.get('kind'));
  const sort = normalizeFeedSort(searchParams.get('sort'));
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const loadMoreAbortRef = useRef<AbortController | null>(null);

  const setFilter = useCallback(
    (next: WorksFilter) => {
      setSearchParams(
        (prev) => {
          const updated = new URLSearchParams(prev);
          if (next === 'all') updated.delete('kind');
          else updated.set('kind', next);
          return updated;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setSort = useCallback(
    (next: CommonsFeedSort) => {
      setSearchParams(
        (prev) => {
          const updated = new URLSearchParams(prev);
          if (next === 'newest') updated.delete('sort');
          else updated.set('sort', next);
          return updated;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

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
    loadMoreAbortRef.current?.abort();
    loadMoreAbortRef.current = null;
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
        if (controller.signal.aborted) return;
        if (!page) {
          setRemoteWorks((prev) =>
            prev.queryKey === queryKey ? { ...prev, loading: false, error: true } : prev,
          );
          return;
        }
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

    return () => {
      controller.abort();
      loadMoreAbortRef.current?.abort();
      loadMoreAbortRef.current = null;
    };
  }, [useServerWorks, filter, sort, queryKey, mergeRemoteDiscovery]);

  const loadMoreWorks = useCallback(async () => {
    if (!useServerWorks || remoteWorks.loadingMore || !remoteWorks.hasMore || !remoteWorks.nextCursor) {
      return;
    }
    const workKind = filter as CommonsWorksKind;
    const activeKey = queryKey;
    const cursor = remoteWorks.nextCursor;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;

    setRemoteWorks((prev) =>
      prev.queryKey === activeKey ? { ...prev, loadingMore: true, error: false } : prev,
    );

    const state = useCommonsStore.getState();
    const followedHandles = new Set(state.profiles.filter((p) => p.isFollowedByMe).map((p) => p.handle));
    const resonatedPostIds = new Set(state.posts.filter((p) => p.resonatedByMe).map((p) => p.id));
    const savedPostIds = new Set(state.posts.filter((p) => p.savedByMe).map((p) => p.id));

    try {
      const page = await fetchRemoteWorksPage(
        {
          workKind,
          sort,
          limit: 36,
          cursor,
          followedHandles,
          resonatedPostIds,
          savedPostIds,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!page) {
        setRemoteWorks((prev) =>
          prev.queryKey === activeKey ? { ...prev, loadingMore: false, error: true } : prev,
        );
        return;
      }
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
      if (controller.signal.aborted) return;
      setRemoteWorks((prev) =>
        prev.queryKey === activeKey ? { ...prev, loadingMore: false, error: true } : prev,
      );
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setRemoteWorks((prev) =>
          prev.queryKey === activeKey && prev.loadingMore
            ? { ...prev, loadingMore: false }
            : prev,
        );
      }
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
            isCoauthoredWorkPost(p)),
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
          (p) => p.work?.mediaType === 'interactive' || hasPostInteractiveWork(p),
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
          (p) =>
            Boolean(p.edition?.article) ||
            p.kind === 'essay' ||
            p.legacyKind === 'essay' ||
            p.legacyKind === 'research' ||
            p.legacyKind === 'letter' ||
            p.legacyKind === 'manifesto',
        );
        break;
      case 'coauthored':
        filteredList = eligible.filter(isCoauthoredWorkPost);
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

  const handleTabListKeyDown = useCallback(
    (ev: React.KeyboardEvent<HTMLDivElement>) => {
      const activeIdx = WORKS_TABS.findIndex(([k]) => k === filter);
      if (activeIdx < 0) return;
      let nextIdx = -1;
      if (ev.key === 'ArrowRight') nextIdx = (activeIdx + 1) % WORKS_TABS.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (activeIdx - 1 + WORKS_TABS.length) % WORKS_TABS.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = WORKS_TABS.length - 1;
      if (nextIdx < 0) return;
      ev.preventDefault();
      const [nextKey] = WORKS_TABS[nextIdx];
      setFilter(nextKey);
      tabRefs.current[nextIdx]?.focus();
    },
    [filter, setFilter],
  );

  return (
    <section className="pc-works">
      <PageHead
        title="Works"
        description={worksTabSubtitle(filter, totalCount, !loadingInitial)}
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
        <div
          className="pc-feed-tabs"
          role="tablist"
          aria-label="Filter works"
          onKeyDown={handleTabListKeyDown}
        >
          {WORKS_TABS.map(([key, label], idx) => (
            <button
              key={key}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`works-tab-${key}`}
              type="button"
              role="tab"
              aria-selected={filter === key}
              aria-controls={`works-panel-${key}`}
              tabIndex={filter === key ? 0 : -1}
              className="pc-feed-tab"
              data-active={filter === key ? 'true' : 'false'}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div
        role="tabpanel"
        id={`works-panel-${filter}`}
        aria-labelledby={`works-tab-${filter}`}
      >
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
                const entry = postEntry(post);
                const tile = <WorkTile entry={entry} profiles={profilesByHandle} />;
                if (post.work?.displayMode === 'page' && !post.film) {
                  return <HostedPageTile key={post.id} post={post} path={entry.path} className="ch-tile">{tile}</HostedPageTile>;
                }
                const inspectable = Boolean((post.work || hasPostInteractiveWork(post)) && !post.film);
                return inspectable ? (
                  <button
                    key={post.id}
                    type="button"
                    className="ch-tile"
                    data-opens={post.work?.replayVideoUrl && !post.work?.loopMotion ? 'replay' : undefined}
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
      </div>
    </section>
  );
}
