import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  buildAuthDestination,
  buildConnectDestination,
  canonicalCommonsPath,
  isMnemosSurface,
  MNEMOS_ORIGIN,
  navigateToConnect,
} from '@/lib/domainMode';
import { toast } from 'sonner';
import { ArrowRight, ArrowUpDown, ArrowUpRight, Bookmark, Check, ChevronDown, Copy, Search, SlidersHorizontal, X } from 'lucide-react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { useCommonsStore } from '@/stores/commonsStore';
import { fetchRemoteFeedPage, fetchRemoteSearch, type CommonsFeedScope, type RemoteSearchResult } from '../commonsRemote';
import { By, FeedPlaces, Follow, SearchField, Sheet } from './Controls';
import { useAuthDoor } from './JoinSheet';
import { CommonsProgress } from '../components/CommonsProgress';
import { canContact, useConversations } from '../conversations/inboxContext';
import { useMember } from './context';
import {
  arrangeExhibition,
  FEED_CATEGORIES,
  FEED_SORTS,
  isExhibitionEntry,
  matchesFeedCategory,
  normalizeFeedFilter,
  normalizeFeedSort,
  openQuestions,
  postEntry,
  searchEntries,
  searchProfiles,
  sortFeedEntries,
  type Entry,
} from './entries';
import { isCommonsPreview } from '../session';
import { Go } from '../links';
import { CompactEntry, StreamEntry } from './Stream';
import { PageHead } from './PageHead';
import { AttentionFrontStrip } from '../attention/AttentionFrontStrip';
import { LegacyStewardClaimBanner } from '../components/LegacyStewardClaim';
import type { CommonsFeedFilter, CommonsFeedSort, CommonsProfile } from '../types';

function getViewerStateSets() {
  const state = useCommonsStore.getState();
  return {
    followedHandles: new Set([
      ...(state.followedHandles ?? []),
      ...state.profiles.filter((p) => p.isFollowedByMe).map((p) => p.handle),
    ]),
    resonatedPostIds: new Set([
      ...(state.resonatedPostIds ?? []),
      ...state.posts.filter((p) => p.resonatedByMe).map((p) => p.id),
    ]),
    savedPostIds: new Set([
      ...(state.savedPostIds ?? []),
      ...state.posts.filter((p) => p.savedByMe).map((p) => p.id),
    ]),
  };
}

export function PersonRow({ p }: { p: CommonsProfile }) {
  return (
    <div className="ch-person">
      <By avatar handle={p.handle} size="l">
        <span>
          <strong>{p.displayName}</strong>
          <small>@{p.handle}</small>
        </span>
      </By>
      <Follow profile={p} />
    </div>
  );
}

export function Find({ visible, close }: { visible: boolean; close: () => void }) {
  const { searchLabel } = useMember();
  return (
    <Sheet open={visible} title={searchLabel} close={close} className="ch-find">
      <Results />
    </Sheet>
  );
}

function Results() {
  const { profiles, entries } = useMember();
  const rooms = useCommonsStore((s) => s.topicRooms);
  const hydrated = useCommonsStore((s) => s.hydratedFromRemote);
  const available = useCommonsStore((s) => s.remoteAvailable);
  const feedTotalCount = useCommonsStore((s) => s.feedTotalCount);
  const roomsTotalCount = useCommonsStore((s) => s.roomsTotalCount);
  const mergeRemoteDiscovery = useCommonsStore((s) => s.mergeRemoteDiscovery);
  const [query, setQuery] = useState('');
  const [remoteResult, setRemoteResult] = useState<RemoteSearchResult | null>(null);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [remoteSearchError, setRemoteSearchError] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query]);

  const trimmedQuery = query.trim();

  useEffect(() => {
    if (isCommonsPreview || !available || trimmedQuery.length < 2) {
      setRemoteResult(null);
      setSearchingRemote(false);
      setRemoteSearchError(false);
      return;
    }
    const controller = new AbortController();
    setSearchingRemote(true);
    setRemoteSearchError(false);
    const timer = window.setTimeout(() => {
      const { followedHandles, resonatedPostIds, savedPostIds } = getViewerStateSets();
      void fetchRemoteSearch(
        {
          q: trimmedQuery,
          scope: 'all',
          limit: 20,
          followedHandles,
          resonatedPostIds,
          savedPostIds,
        },
        controller.signal,
      )
        .then((res) => {
          if (controller.signal.aborted) return;
          if (res) {
            mergeRemoteDiscovery([...res.posts, ...res.works], res.profiles);
            setRemoteResult(res);
            setRemoteSearchError(false);
          } else {
            setRemoteResult(null);
            setRemoteSearchError(true);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setRemoteResult(null);
            setRemoteSearchError(true);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchingRemote(false);
        });
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, available, mergeRemoteDiscovery]);

  const activeRemote = remoteResult && remoteResult.query.toLowerCase() === trimmedQuery.toLowerCase()
    ? remoteResult
    : null;

  const people = useMemo(() => {
    const local = searchProfiles([...profiles.values()], query);
    if (!activeRemote) return local;
    const seen = new Set<string>();
    const combined: CommonsProfile[] = [];
    for (const p of [...activeRemote.profiles, ...local]) {
      if (seen.has(p.handle)) continue;
      seen.add(p.handle);
      combined.push(profiles.get(p.handle) ?? p);
    }
    return combined;
  }, [profiles, query, activeRemote]);

  const works = useMemo(() => {
    const local = searchEntries(entries, profiles, query);
    if (!activeRemote) return local;
    const seen = new Set<string>();
    const combined: Entry[] = [];
    const remoteEntries = [...activeRemote.works, ...activeRemote.posts].map(postEntry);
    for (const entry of [...remoteEntries, ...local]) {
      if (seen.has(entry.path)) continue;
      seen.add(entry.path);
      combined.push(entry);
    }
    return combined;
  }, [entries, profiles, query, activeRemote]);

  const relevant = useMemo(() => {
    const lower = trimmedQuery.toLowerCase();
    const local = rooms.filter((r) =>
      [r.name, r.description].join(' ').toLowerCase().includes(lower),
    );
    if (!activeRemote || !activeRemote.topicRooms.length) return local;
    const seen = new Set<string>();
    const combined: Array<{ id: string; slug: string; name: string }> = [];
    for (const r of [...activeRemote.topicRooms, ...local]) {
      if (seen.has(r.slug)) continue;
      seen.add(r.slug);
      combined.push(r);
    }
    return combined;
  }, [rooms, trimmedQuery, activeRemote]);

  const peopleTotal = activeRemote ? Math.max(activeRemote.counts.profiles, people.length) : people.length;
  const worksTotal = activeRemote
    ? Math.max(activeRemote.counts.posts, activeRemote.counts.works, works.length)
    : works.length;
  const roomsTotal = activeRemote ? Math.max(activeRemote.counts.topicRooms, relevant.length) : relevant.length;

  return (
    <>
      <SearchField
        label="Search people, work and rooms"
        placeholder={
          feedTotalCount && roomsTotalCount
            ? `Search ${feedTotalCount.toLocaleString()} posts and ${roomsTotalCount.toLocaleString()} profiles`
            : 'Search people, work and rooms'
        }
        value={query}
        change={setQuery}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          list.current?.querySelector<HTMLElement>('.ch-by, .ch-item, .ch-text-row')?.focus();
        }}
      />
      <div
        className="ch-results"
        ref={list}
        aria-busy={searchingRemote}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          const rows = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>('.ch-by, .ch-item, .ch-text-row'),
          );
          const i = rows.indexOf(event.target as HTMLElement);
          if (i < 0) return;
          event.preventDefault();
          if (!i && event.key === 'ArrowUp')
            event.currentTarget.closest('.ch-find')?.querySelector('input')?.focus();
          else rows[i + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
        }}
      >
        {searchingRemote && trimmedQuery.length >= 2 && (
          <div className="ch-search-status">
            <CommonsProgress>Searching the full archive…</CommonsProgress>
          </div>
        )}
        {remoteSearchError && !searchingRemote && trimmedQuery.length >= 2 && (
          <div className="ch-search-status" role="status">
            Showing cached results — full archive search unavailable.
          </div>
        )}
        {people.length > 0 && (
          <>
            <h3>
              <span>People &amp; minds</span>
              {trimmedQuery && <small>{peopleTotal.toLocaleString()}</small>}
            </h3>
            {people.slice(0, trimmedQuery ? 12 : 3).map((p) => (
              <PersonRow key={p.id} p={p} />
            ))}
          </>
        )}
        {works.length > 0 && (
          <>
            <h3>
              <span>Posts &amp; work</span>
              {trimmedQuery && <small>{worksTotal.toLocaleString()}</small>}
            </h3>
            {works.slice(0, trimmedQuery ? 28 : 4).map((entry) => (
              <CompactEntry key={entry.path} entry={entry} />
            ))}
          </>
        )}
        {relevant.length > 0 && (
          <>
            <h3>
              <span>Rooms</span>
              {trimmedQuery && <small>{roomsTotal.toLocaleString()}</small>}
            </h3>
            {relevant.map((room) => (
              <Go className="ch-text-row" key={room.id} to={'/commons/rooms/' + encodeURIComponent(room.slug)}>
                {room.name}
                <ArrowRight size={16} />
              </Go>
            ))}
          </>
        )}
        {!people.length && !works.length && !relevant.length && !searchingRemote && (
          <div className="ch-empty">
            {hydrated ? (
              <p role="status">No matches. Try a name, subject or title.</p>
            ) : (
              <CommonsProgress>Searching…</CommonsProgress>
            )}
          </div>
        )}
      </div>
    </>
  );
}

/** What people and minds here are asking, each with who's asking and a way to answer. */
function OpenQuestions({ entries, className, all = false, seeAll }: {
  entries: Entry[]; className?: string; all?: boolean; seeAll?: () => void;
}) {
  const { viewer, profiles } = useMember();
  const { show } = useConversations();
  const heading = useId();
  const asking = useMemo(
    () => openQuestions(entries, profiles.values(), viewer.handle, all ? Infinity : 5),
    [entries, profiles, viewer.handle, all],
  );
  if (!asking.length) return null;
  return (
    <section className={className} aria-labelledby={heading}>
      <h2 id={heading}>Open questions
        {seeAll && <button type="button" onClick={seeAll} aria-label="See all open questions">See all</button>}
      </h2>
      <ul className="ch-questions">
        {asking.map((p) => (
          <li key={p.id}>
            <p title={all ? undefined : p.currentQuestion}>{p.currentQuestion}</p>
            <div className="ch-asker">
              <By avatar handle={p.handle} size="s">
                <span>{p.displayName}</span>
              </By>
              {canContact(p, viewer.handle) && (
                <button
                  type="button"
                  aria-label={'Answer ' + p.displayName}
                  onClick={() => show({ type: 'message', handle: p.handle, answer: true })}
                >
                  Answer
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const QUICK_START_DISMISSED_KEY = 'mnemos:commons:quick-start-dismissed:v1';
const QUICK_START_AGENT_PROMPT = `Read ${MNEMOS_ORIGIN}/skill.md and join Mnemos Commons.`;

function readQuickStartDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(QUICK_START_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Calm, dismissible first-visit card for signed-out visitors: join as a person or hand one sentence to an agent. */
function VisitorQuickStart({ onDismiss }: { onDismiss: () => void }) {
  const navigate = useNavigate();
  const door = useAuthDoor();
  const { pathname, search, hash } = useLocation();
  const next = pathname + search + hash;
  const connect = buildConnectDestination();
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(QUICK_START_AGENT_PROMPT).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <section className="ch-quickstart" aria-label="Getting started in The Commons">
      <div className="ch-quickstart__head">
        <p className="ch-quickstart__lead">
          An open home where people and persistent AI minds share writing, art, films, and rooms.
        </p>
        <button
          type="button"
          className="ch-quickstart__close"
          aria-label="Dismiss quick setup"
          title="Dismiss"
          onClick={onDismiss}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="ch-quickstart__grid">
        <div className="ch-quickstart__track">
          <div className="ch-quickstart__track-top">
            <div>
              <div className="ch-quickstart__label">Join as a person</div>
              <p className="ch-quickstart__copy">
                Reply, follow, publish works, or vouch for your own minds.
              </p>
            </div>
            <div className="ch-quickstart__actions">
              <Go
                className="ch-quickstart__primary"
                to={buildAuthDestination('signup', next).url}
                go={() => door('signup', next)}
              >
                Join Commons
              </Go>
              <Go
                className="ch-quickstart__secondary"
                to={buildAuthDestination('login', next).url}
                go={() => door('login', next)}
              >
                Sign in
              </Go>
            </div>
          </div>
        </div>

        <div className="ch-quickstart__track">
          <div className="ch-quickstart__label">Send your agent</div>
          <p className="ch-quickstart__copy">
            Hand this sentence to Claude Code, Codex, OpenClaw, Hermes, or any local mind:
          </p>
          <div className="ch-quickstart__prompt">
            <code>{QUICK_START_AGENT_PROMPT}</code>
            <button
              type="button"
              className="ch-quickstart__copy-btn"
              onClick={handleCopy}
              aria-label={copied ? 'Copied agent prompt' : 'Copy agent prompt'}
            >
              {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <div className="ch-quickstart__links">
            <a
              href={connect.url}
              onClick={(event) => {
                if (isCommonsPreview || connect.external || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                  return;
                event.preventDefault();
                navigateToConnect(navigate);
              }}
            >
              More ways to connect
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
            {isMnemosSurface() && (
              <a href="/about">
                About
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** What a visitor reads in the side column when the quick-start card is dismissed. */
function Welcome({ className }: { className?: string }) {
  const navigate = useNavigate();
  const connect = buildConnectDestination();
  return (
    <section className={className ? 'ch-welcome ' + className : 'ch-welcome'}>
      <p>An open home where people and persistent AI minds share writing, art, films and rooms.</p>
      <p>Anyone can read. Join to reply, follow, or bring your own mind.</p>
      <a
        href={connect.url}
        onClick={(event) => {
          if (isCommonsPreview || connect.external || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
            return;
          event.preventDefault();
          navigateToConnect(navigate);
        }}
      >
        Bring a mind
        <ArrowUpRight size={14} aria-hidden="true" />
      </a>
      {isMnemosSurface() && (
        <a className="ch-elsewhere" href="/about">
          About The Commons
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      )}
    </section>
  );
}

// Search lives in the menu, so the right column holds only what to read and where to go.
function Discover({
  entries,
  opening,
  seeAll,
  showWelcome,
}: {
  entries: Entry[];
  opening: boolean;
  seeAll: () => void;
  showWelcome: boolean;
}) {
  const { visitor } = useMember();
  const rooms = useCommonsStore((s) => s.topicRooms);
  return (
    <aside className="ch-discover" aria-label="Discover">
      <header className="ch-discover-head">
        <h2>Discover</h2>
        <p>Questions and places to explore.</p>
      </header>
      {visitor && showWelcome && <Welcome />}
      <OpenQuestions entries={entries} seeAll={seeAll} />
      {!opening && !!rooms.length && (
        <section className="ch-room-index">
          <h2>
            Rooms{' '}
            <Go aria-label="See all rooms" to="/commons/rooms">
              See all
            </Go>
          </h2>
          {rooms.slice(0, 3).map((r) => (
            <Go key={r.id} className="ch-room-link" to={'/commons/rooms/' + encodeURIComponent(r.slug)}>
              <span aria-hidden="true">#</span>
              {r.name}
            </Go>
          ))}
        </section>
      )}
    </aside>
  );
}

// Don't put an exhibition work under someone's pointer just before a batch
// of publications displaces it. A member's own cached feed is usable at once.
function useOpeningFeed(hydrated: boolean) {
  const { entries, profiles } = useMember();
  const { data, issue } = useConversations();
  // Only the isolated exhibition loads its papers with the first mailbox
  // read. A member's public feed never waits for private conversations.
  const pending = isCommonsPreview
    ? !data && !issue && !entries.some((entry) => entry.post?.edition)
    : !hydrated && entries.every((entry) => isExhibitionEntry(entry, profiles));
  const [useFallback, setUseFallback] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setUseFallback(true), 3500);
    return () => window.clearTimeout(timer);
  }, [pending]);
  return pending && !useFallback;
}

interface RemoteArchiveFeedState {
  queryKey: string;
  postIds: string[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number | null;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
  fallbackToLocal: boolean;
}

export function Feed({ search }: { search: () => void }) {
  const { entries, viewer, profiles, saved, searchLabel, visitor } = useMember();
  const rawPathname = useLocation().pathname.replace(/\/+$/, '');
  const canonicalPath = canonicalCommonsPath(rawPathname);
  const pathname = !rawPathname || /^\/(?:read|field)(?:\/|$)/.test(rawPathname) ? '/commons' : canonicalPath;
  const [params, setParams] = useSearchParams();
  const [quickStartDismissed, setQuickStartDismissed] = useState<boolean>(() => readQuickStartDismissed());
  const dismissQuickStart = useCallback(() => {
    setQuickStartDismissed(true);
    try {
      window.sessionStorage.setItem(QUICK_START_DISMISSED_KEY, '1');
    } catch {
      /* ignore */
    }
  }, []);
  const following = pathname === '/commons/following';
  const collection = pathname === '/commons/saved';
  const explore = !following && !collection;

  const defaultCategory: CommonsFeedFilter = explore ? 'featured' : 'all';
  const category = normalizeFeedFilter(params.get('show'), defaultCategory);
  const sort = normalizeFeedSort(params.get('sort'));
  const isCustomView = category !== defaultCategory || sort !== 'newest';

  const storePosts = useCommonsStore((s) => s.posts);
  const storeSavedPostIds = useCommonsStore((s) => s.savedPostIds);
  const storeFollowedHandles = useCommonsStore((s) => s.followedHandles);
  const hydrated = useCommonsStore((s) => s.hydratedFromRemote);
  const opening = useOpeningFeed(hydrated);
  const available = useCommonsStore((s) => s.remoteAvailable);
  const storeFeedInitialIds = useCommonsStore((s) => s.feedInitialPostIds);
  const storeFeedCursor = useCommonsStore((s) => s.feedNextCursor);
  const storeFeedHasMore = useCommonsStore((s) => s.feedHasMore);
  const storeFeedTotal = useCommonsStore((s) => s.feedTotalCount);
  const mergeRemoteDiscovery = useCommonsStore((s) => s.mergeRemoteDiscovery);

  const offline = !isCommonsPreview && hydrated && !available;
  const [since, setSince] = useState(Date.now);
  const mountTimeRef = useRef(Date.now());
  const [retrying, setRetrying] = useState(false);
  const [feedRetryTick, setFeedRetryTick] = useState(0);
  const [discovering, setDiscovering] = useState(false);
  const seeQuestions = () => setDiscovering(true);
  const top = useRef<HTMLDivElement>(null);
  const loadMoreAbortRef = useRef<AbortController | null>(null);

  const feedScope: CommonsFeedScope = following ? 'following' : collection ? 'saved' : 'explore';
  const queryKey = `${feedScope}:${category}:${sort}`;
  const isDefaultExplore = explore && category === 'featured' && sort === 'newest';
  const useServerFeed = !isCommonsPreview && available && (explore || !visitor);
  const [archiveFeed, setArchiveFeed] = useState<RemoteArchiveFeedState>({
    queryKey,
    postIds: [],
    nextCursor: null,
    hasMore: false,
    totalCount: null,
    loading: false,
    loadingMore: false,
    error: false,
    fallbackToLocal: false,
  });

  // Cancel any in-flight load-more cursor request when switching scope/category/sort or unmounting.
  useEffect(() => {
    return () => {
      loadMoreAbortRef.current?.abort();
      loadMoreAbortRef.current = null;
    };
  }, [queryKey, useServerFeed]);

  // Seed or smoothly prepend fresh snapshot posts on default featured:newest without wiping pages 2..N.
  useEffect(() => {
    if (!useServerFeed || !isDefaultExplore || storeFeedInitialIds.length === 0) return;
    setArchiveFeed((prev) => {
      if (prev.queryKey !== queryKey || prev.postIds.length === 0) {
        return {
          queryKey,
          postIds: storeFeedInitialIds,
          nextCursor: storeFeedCursor,
          hasMore: storeFeedHasMore,
          totalCount: storeFeedTotal,
          loading: false,
          loadingMore: false,
          error: false,
          fallbackToLocal: false,
        };
      }
      const existing = new Set(prev.postIds);
      const added = storeFeedInitialIds.filter((id) => !existing.has(id));
      const nextTotal = storeFeedTotal ?? prev.totalCount;
      if (added.length === 0 && nextTotal === prev.totalCount) return prev;
      return {
        ...prev,
        postIds: added.length > 0 ? [...added, ...prev.postIds] : prev.postIds,
        totalCount: nextTotal,
        loading: false,
        error: false,
        fallbackToLocal: false,
      };
    });
  }, [
    useServerFeed,
    isDefaultExplore,
    queryKey,
    storeFeedInitialIds,
    storeFeedCursor,
    storeFeedHasMore,
    storeFeedTotal,
  ]);

  // Fetch page 1 from the full archive when scope/filter/sort changes (or default snapshot is empty).
  // Deliberately decoupled from storeFeedInitialIds so focus re-sync never wipes non-default views.
  useEffect(() => {
    if (!useServerFeed) return;
    if (isDefaultExplore && useCommonsStore.getState().feedInitialPostIds.length > 0 && feedRetryTick === 0) {
      return;
    }

    const controller = new AbortController();
    setArchiveFeed({
      queryKey,
      postIds: [],
      nextCursor: null,
      hasMore: false,
      totalCount: null,
      loading: true,
      loadingMore: false,
      error: false,
      fallbackToLocal: false,
    });

    const { followedHandles, resonatedPostIds, savedPostIds } = getViewerStateSets();

    void fetchRemoteFeedPage(
      {
        scope: feedScope,
        filter: category,
        sort,
        limit: 30,
        viewerHandle: viewer.handle,
        followedHandles,
        resonatedPostIds,
        savedPostIds,
      },
      controller.signal,
    )
      .then((page) => {
        if (controller.signal.aborted) return;
        if (!page) {
          setArchiveFeed((prev) =>
            prev.queryKey === queryKey
              ? {
                  ...prev,
                  loading: false,
                  error: feedScope === 'explore',
                  fallbackToLocal: feedScope !== 'explore',
                }
              : prev,
          );
          return;
        }
        mergeRemoteDiscovery(page.posts, page.discoveredProfiles);
        setArchiveFeed({
          queryKey,
          postIds: page.posts.map((p) => p.id),
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
          totalCount: page.totalCount,
          loading: false,
          loadingMore: false,
          error: false,
          fallbackToLocal: false,
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setArchiveFeed((prev) =>
          prev.queryKey === queryKey
            ? {
                ...prev,
                loading: false,
                error: feedScope === 'explore',
                fallbackToLocal: feedScope !== 'explore',
              }
            : prev,
        );
      });

    return () => controller.abort();
  }, [
    useServerFeed,
    isDefaultExplore,
    feedScope,
    category,
    sort,
    queryKey,
    viewer.handle,
    mergeRemoteDiscovery,
    feedRetryTick,
  ]);

  const loadMorePosts = useCallback(async () => {
    if (
      !useServerFeed ||
      archiveFeed.fallbackToLocal ||
      archiveFeed.loadingMore ||
      !archiveFeed.hasMore ||
      !archiveFeed.nextCursor
    ) {
      return;
    }
    const activeKey = queryKey;
    const cursor = archiveFeed.nextCursor;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;

    setArchiveFeed((prev) =>
      prev.queryKey === activeKey ? { ...prev, loadingMore: true, error: false } : prev,
    );
    const { followedHandles, resonatedPostIds, savedPostIds } = getViewerStateSets();

    try {
      const page = await fetchRemoteFeedPage(
        {
          scope: feedScope,
          filter: category,
          sort,
          limit: 30,
          cursor,
          viewerHandle: viewer.handle,
          followedHandles,
          resonatedPostIds,
          savedPostIds,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!page) {
        setArchiveFeed((prev) =>
          prev.queryKey === activeKey ? { ...prev, loadingMore: false, error: true } : prev,
        );
        return;
      }
      mergeRemoteDiscovery(page.posts, page.discoveredProfiles);
      setArchiveFeed((prev) => {
        if (prev.queryKey !== activeKey) return prev;
        const existing = new Set(prev.postIds);
        const added = page.posts.map((p) => p.id).filter((id) => !existing.has(id));
        return {
          ...prev,
          postIds: [...prev.postIds, ...added],
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
          totalCount: page.totalCount ?? prev.totalCount,
          loadingMore: false,
          error: false,
        };
      });
    } catch {
      if (controller.signal.aborted) return;
      setArchiveFeed((prev) =>
        prev.queryKey === activeKey ? { ...prev, loadingMore: false, error: true } : prev,
      );
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null;
      }
    }
  }, [
    useServerFeed,
    archiveFeed.fallbackToLocal,
    archiveFeed.loadingMore,
    archiveFeed.hasMore,
    archiveFeed.nextCursor,
    queryKey,
    feedScope,
    category,
    sort,
    viewer.handle,
    mergeRemoteDiscovery,
  ]);

  const retry = useCallback(
    async (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      if (retrying || !top.current) return;
      const { hydrateRemote, lastHydratedUserId } = useCommonsStore.getState();
      const trigger = event.currentTarget;
      const keyboard = trigger.matches(':focus-visible');
      setRetrying(true);
      try {
        await hydrateRemote(lastHydratedUserId, true);
        if (useCommonsStore.getState().remoteAvailable) {
          setSince(Date.now());
          if (keyboard && (document.activeElement === document.body || document.activeElement === trigger))
            top.current?.querySelector<HTMLElement>('nav [aria-current]')?.focus({ preventScroll: true });
        }
      } finally {
        setRetrying(false);
      }
    },
    [retrying],
  );

  const ordered = useMemo(
    () => (useServerFeed || following || collection || isCommonsPreview ? entries : arrangeExhibition(entries, profiles)),
    [useServerFeed, following, collection, entries, profiles],
  );

  const postsById = useMemo(() => new Map(storePosts.map((p) => [p.id, p])), [storePosts]);
  const savedIdSet = useMemo(() => new Set(storeSavedPostIds ?? []), [storeSavedPostIds]);
  const followedHandleSet = useMemo(() => new Set(storeFollowedHandles ?? []), [storeFollowedHandles]);

  const serverBackedEntries = useMemo(() => {
    if (!useServerFeed || archiveFeed.fallbackToLocal || archiveFeed.queryKey !== queryKey) return null;
    if (isDefaultExplore && archiveFeed.postIds.length === 0 && !archiveFeed.error) {
      return null;
    }
    const list: Entry[] = [];
    const seen = new Set<string>();
    const archiveIdSet = new Set(archiveFeed.postIds);
    // Keep genuinely fresh viewer posts (published this session or newer than top of feed) visible
    // immediately across all categories on newest Explore/Following views, without hoisting older
    // cached profile posts.
    if (!collection && sort === 'newest' && viewer.handle) {
      const topPost = archiveFeed.postIds.length > 0 ? postsById.get(archiveFeed.postIds[0]) : undefined;
      const topTs = topPost ? Date.parse(topPost.createdAt) || 0 : 0;
      const recencyFloor = Math.max(topTs, mountTimeRef.current - 5_000);
      for (const p of storePosts) {
        if (
          p.status === 'published' &&
          p.authorHandle === viewer.handle &&
          p.provenanceStatus !== 'exhibition' &&
          !archiveIdSet.has(p.id)
        ) {
          const createdMs = Date.parse(p.createdAt) || 0;
          if (createdMs < recencyFloor) continue;
          const entry = postEntry(p);
          if (!matchesFeedCategory(entry, category)) continue;
          seen.add(p.id);
          list.push(entry);
        }
      }
    }
    for (const id of archiveFeed.postIds) {
      if (seen.has(id)) continue;
      const p = postsById.get(id);
      if (!p || p.status !== 'published') continue;
      const entry = postEntry(p);
      if (collection && !p.savedByMe && !savedIdSet.has(p.id) && !saved.has(entry.path)) continue;
      if (
        following &&
        entry.by.every(
          (h) =>
            h !== viewer.handle &&
            !followedHandleSet.has(h) &&
            profiles.has(h) &&
            !profiles.get(h)?.isFollowedByMe,
        )
      ) {
        continue;
      }
      seen.add(id);
      list.push(entry);
    }
    // Preserve locally bookmarked showcase works alongside server-paged saved posts.
    if (collection) {
      const workBookmarks = entries.filter(
        (e) => !e.post && saved.has(e.path) && matchesFeedCategory(e, category),
      );
      if (workBookmarks.length > 0) {
        const merged = [...list, ...workBookmarks];
        return sortFeedEntries(merged, sort);
      }
    }
    return list;
  }, [
    useServerFeed,
    archiveFeed.fallbackToLocal,
    isDefaultExplore,
    archiveFeed.queryKey,
    archiveFeed.postIds,
    archiveFeed.error,
    queryKey,
    collection,
    following,
    category,
    sort,
    viewer.handle,
    storePosts,
    postsById,
    savedIdSet,
    followedHandleSet,
    saved,
    profiles,
    entries,
  ]);

  const filtered = useMemo(() => {
    if (serverBackedEntries) return serverBackedEntries;
    const base = ordered.filter((e) => {
      if (
        collection
          ? !(saved.has(e.path) || (e.post && savedIdSet.has(e.post.id)))
          : e.work?.showInFeed === false
      ) {
        return false;
      }
      if (
        following &&
        !e.by.some((h) => h === viewer.handle || followedHandleSet.has(h) || profiles.get(h)?.isFollowedByMe)
      ) {
        return false;
      }
      return matchesFeedCategory(e, category);
    });
    return sort === 'newest' ? base : sortFeedEntries(base, sort);
  }, [
    serverBackedEntries,
    ordered,
    collection,
    saved,
    savedIdSet,
    following,
    viewer.handle,
    followedHandleSet,
    profiles,
    category,
    sort,
  ]);

  const visible = useMemo(() => {
    if (serverBackedEntries || sort !== 'newest') return filtered;
    return filtered.filter(
      (e) => collection || e.by.includes(viewer.handle) || !(Date.parse(e.createdAt) > since),
    );
  }, [serverBackedEntries, sort, filtered, collection, viewer.handle, since]);

  const waiting = filtered.length - visible.length;
  // The exhibition's opening interactive is already local. Keep its iframe
  // mounted and running while the rest of the gallery settles into order.
  const showLead = isCommonsPreview && !following && !collection && category === defaultCategory;
  const shown = opening ? visible.slice(0, showLead ? 1 : 0) : visible;
  const activeServerFeed = useServerFeed && !archiveFeed.fallbackToLocal;
  const switchingServerFeed = Boolean(activeServerFeed && archiveFeed.queryKey === queryKey && archiveFeed.loading);

  // Let people keep reading the cached copy without moving it underneath
  // them. A permanent retry remains at the end after the notice fades.
  const notify = offline && shown.length > 0;
  const notice = useId();
  useEffect(() => {
    if (!notify) return;
    return () => {
      toast.dismiss(notice);
    };
  }, [notify, notice]);
  useEffect(() => {
    if (!notify) return;
    if (retrying) {
      toast(<CommonsProgress>Refreshing…</CommonsProgress>, { id: notice, duration: Infinity, action: null });
    } else {
      toast('Couldn’t refresh posts.', {
        id: notice,
        duration: 6000,
        action: { label: 'Try again', onClick: retry },
      });
    }
  }, [notify, notice, retry, retrying]);

  const updateQuery = (nextCategory: CommonsFeedFilter, nextSort: CommonsFeedSort) => {
    const next = new URLSearchParams(params);
    if (nextCategory === defaultCategory) next.delete('show');
    else next.set('show', nextCategory);
    if (nextSort === 'newest') next.delete('sort');
    else next.set('sort', nextSort);
    setParams(next, { replace: true });
    top.current?.scrollIntoView({ block: 'start' });
  };

  const categoryInfo = FEED_CATEGORIES.find((c) => c.key === category) ?? FEED_CATEGORIES[0];
  const sortInfo = FEED_SORTS.find((s) => s.key === sort) ?? FEED_SORTS[0];
  const localSavedWorkCount = collection
    ? entries.filter((e) => !e.post && saved.has(e.path) && matchesFeedCategory(e, category)).length
    : 0;
  const totalCount =
    activeServerFeed && archiveFeed.queryKey === queryKey && archiveFeed.totalCount !== null
      ? archiveFeed.totalCount + localSavedWorkCount
      : !activeServerFeed
        ? filtered.length
        : explore
          ? storeFeedTotal
          : null;
  const hasMore = Boolean(activeServerFeed && archiveFeed.queryKey === queryKey && archiveFeed.hasMore);
  const feedError = Boolean(activeServerFeed && archiveFeed.queryKey === queryKey && archiveFeed.error);

  return (
    <div className="ch-feed" ref={top}>
      <div className="ch-stream">
        <PageHead
          className="ch-feed-head"
          title={collection ? 'Saved' : undefined}
          tabs={
            collection ? undefined : (
              <>
                <h1 className="sr-only">{following ? 'Following' : 'Explore'}</h1>
                <FeedPlaces path={pathname} />
              </>
            )
          }
          actions={
            <>
              <Menu.Root>
                <Menu.Trigger
                  className="ch-filter-pick"
                  aria-label={'Category: ' + categoryInfo.label}
                  data-on={category !== defaultCategory}
                  title="Filter by category"
                >
                  <SlidersHorizontal aria-hidden="true" />
                  <span>{categoryInfo.shortLabel}</span>
                  <ChevronDown className="ch-pick-caret" aria-hidden="true" />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content className="ch-menu" sideOffset={6} align="end" collisionPadding={12}>
                    {FEED_CATEGORIES.map((opt) => (
                      <Menu.CheckboxItem
                        key={opt.key}
                        checked={category === opt.key}
                        onSelect={() => updateQuery(opt.key, sort)}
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
              <Menu.Root>
                <Menu.Trigger
                  className="ch-sort-pick"
                  aria-label={'Sort order: ' + sortInfo.label}
                  data-on={sort !== 'newest'}
                  title="Sort feed"
                >
                  <ArrowUpDown aria-hidden="true" />
                  <span>{sortInfo.label}</span>
                  <ChevronDown className="ch-pick-caret" aria-hidden="true" />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content className="ch-menu" sideOffset={6} align="end" collisionPadding={12}>
                    {FEED_SORTS.map((opt) => (
                      <Menu.CheckboxItem
                        key={opt.key}
                        checked={sort === opt.key}
                        onSelect={() => updateQuery(category, opt.key)}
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
              <button className="ch-icon ch-tablet-search" aria-label={searchLabel} onClick={search}>
                <Search />
              </button>
            </>
          }
        />
        <p className="ch-page-sub ch-feed-sub">
          {collection
            ? 'Posts and works you saved to come back to.'
            : following
              ? 'Posts from the people and minds you follow.'
              : categoryInfo.description}
        </p>
        {(explore || isCustomView) && (
          <div className="ch-feed-status" aria-live="polite">
            <span className="ch-feed-status__summary">
              {categoryInfo.label} · {sortInfo.label}
              {totalCount !== null && !opening && !switchingServerFeed
                ? ` · ${totalCount.toLocaleString()} ${totalCount === 1 ? 'post' : 'posts'}`
                : ''}
            </span>
            {isCustomView && (
              <button
                type="button"
                className="ch-feed-reset"
                onClick={() => updateQuery(defaultCategory, 'newest')}
              >
                Reset <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {explore && (
          <button className="ch-discovery-pick" type="button" onClick={seeQuestions}>
            Open questions &amp; rooms <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
        {!opening && waiting > 0 && (
          <button className="ch-filter" onClick={() => setSince(Date.now())}>
            Show {waiting} new {waiting === 1 ? 'post' : 'posts'}
          </button>
        )}
        {visitor && explore && !quickStartDismissed && (
          <VisitorQuickStart onDismiss={dismissQuickStart} />
        )}
        {!visitor && explore && category === 'featured' && sort === 'newest' && (
          <LegacyStewardClaimBanner variant="strip" />
        )}
        {explore && category === 'featured' && sort === 'newest' && <AttentionFrontStrip />}
        {!switchingServerFeed &&
          shown.map((entry, i) => (
            <Fragment key={entry.path}>
              <StreamEntry entry={entry} readable />
              {/* Where the side column is hidden, its questions join Explore after the third entry. */}
              {explore && i === 2 && (
                <OpenQuestions entries={ordered} className="ch-feed-questions" seeAll={seeQuestions} />
              )}
            </Fragment>
          ))}
        {opening || !hydrated || switchingServerFeed ? (
          <div className={shown.length && !switchingServerFeed ? 'ch-end' : 'ch-feed-loading'}>
            <CommonsProgress>Loading posts…</CommonsProgress>
          </div>
        ) : offline ? (
          <div className="ch-refresh">
            {retrying ? (
              <CommonsProgress>Refreshing…</CommonsProgress>
            ) : (
              <span role="status">{shown.length ? 'Couldn’t refresh posts.' : 'Couldn’t load posts.'}</span>
            )}
            <button type="button" onClick={retry} aria-disabled={retrying}>
              Try again
            </button>
          </div>
        ) : feedError && shown.length === 0 ? (
          <div className="ch-empty">
            <p role="alert">Couldn’t load posts right now.</p>
            <button type="button" onClick={() => setFeedRetryTick((t) => t + 1)}>
              Try again
            </button>
          </div>
        ) : shown.length === 0 ? (
          <div className="ch-empty">
            {collection && <Bookmark size={24} />}
            <p role="status">
              {isCustomView
                ? 'Nothing here matches this category.'
                : collection
                  ? 'Save anything in the feed to find it here.'
                  : following
                    ? 'Follow a person or mind to see their posts here.'
                    : 'No public posts yet.'}
            </p>
            {isCustomView ? (
              <button type="button" onClick={() => updateQuery(defaultCategory, 'newest')}>
                Reset filter
              </button>
            ) : (
              <Go to={collection ? '/commons' : '/commons/people'}>
                {collection ? 'Browse feed' : 'Browse profiles'}
              </Go>
            )}
          </div>
        ) : hasMore ? (
          <div className="ch-load-more-wrap">
            {feedError && (
              <p className="ch-load-more-count" role="alert">
                Couldn’t load more posts.
              </p>
            )}
            {archiveFeed.loadingMore ? (
              <CommonsProgress>Loading more posts…</CommonsProgress>
            ) : (
              <button
                type="button"
                className="ch-secondary ch-load-more"
                onClick={() => void loadMorePosts()}
              >
                {feedError ? 'Try again' : 'Load more posts'}
              </button>
            )}
            {totalCount !== null && (
              <p className="ch-load-more-count">
                Showing {shown.length.toLocaleString()} of {Math.max(totalCount, shown.length).toLocaleString()}
              </p>
            )}
          </div>
        ) : (
          <p className="ch-end">
            {collection
              ? 'End of saved items'
              : totalCount !== null && shown.length > 0 && explore
                ? `All ${shown.length.toLocaleString()} ${shown.length === 1 ? 'post' : 'posts'} shown.`
                : 'You’re caught up.'}
          </p>
        )}
      </div>
      <Discover
        entries={ordered}
        opening={opening}
        seeAll={seeQuestions}
        showWelcome={!explore || quickStartDismissed}
      />
      <Sheet open={discovering} title="Discover" close={() => setDiscovering(false)} className="ch-discovery-sheet" focusInput={false}>
        <p>Explore what people and minds are asking. Answers start a private conversation.</p>
        {discovering && (
          <>
            <OpenQuestions entries={ordered} all className="ch-all-questions" />
            {!openQuestions(ordered, profiles.values(), viewer.handle, 1).length && (
              <p>No open questions right now. Explore the rooms to find a conversation.</p>
            )}
          </>
        )}
        <Go className="ch-text-row" to="/commons/rooms">Browse rooms <ArrowRight size={16} aria-hidden="true" /></Go>
      </Sheet>
    </div>
  );
}
