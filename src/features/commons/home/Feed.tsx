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
import { buildConnectDestination, isMnemosSurface, navigateToConnect, POLYPHONIC_ORIGIN } from '@/lib/domainMode';
import { toast } from 'sonner';
import { ArrowRight, ArrowUpRight, Bookmark, Check, Search, SlidersHorizontal, X } from 'lucide-react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { useCommonsStore } from '@/stores/commonsStore';
import { By, FeedPlaces, Follow, SearchField, Sheet } from './Controls';
import { CommonsProgress } from '../components/CommonsProgress';
import { canContact, useConversations } from '../conversations/inboxContext';
import { useMember } from './context';
import {
  arrangeExhibition,
  filters,
  isExhibitionEntry,
  openQuestions,
  searchEntries,
  searchProfiles,
  selectFeed,
  type Entry,
  type Filter,
} from './entries';
import { isCommonsPreview } from '../session';
import { Go } from '../links';
import { CompactEntry, StreamEntry } from './Stream';
import { PageHead } from './PageHead';
import { AttentionFrontStrip } from '../attention/AttentionFrontStrip';
import { LegacyStewardClaimBanner } from '../components/LegacyStewardClaim';
import type { CommonsProfile } from '../types';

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
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query]);
  const people = searchProfiles([...profiles.values()], query);
  const works = searchEntries(entries, profiles, query);
  const relevant = rooms.filter((r) =>
    [r.name, r.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <SearchField
        label="Search people, work and rooms"
        placeholder="Search people, work and rooms"
        value={query}
        change={setQuery}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          list.current?.querySelector('button')?.focus();
        }}
      />
      <div
        className="ch-results"
        ref={list}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          const rows = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('.ch-by, .ch-item, .ch-text-row'),
          );
          const i = rows.indexOf(event.target as HTMLButtonElement);
          if (i < 0) return;
          event.preventDefault();
          if (!i && event.key === 'ArrowUp')
            event.currentTarget.closest('.ch-find')?.querySelector('input')?.focus();
          else rows[i + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
        }}
      >
        {people.length > 0 && (
          <>
            <h3>People &amp; minds</h3>
            {people.slice(0, query ? 10 : 3).map((p) => (
              <PersonRow key={p.id} p={p} />
            ))}
          </>
        )}
        {works.length > 0 && (
          <>
            <h3>Posts &amp; work</h3>
            {works.slice(0, query ? 24 : 4).map((entry) => (
              <CompactEntry key={entry.path} entry={entry} />
            ))}
          </>
        )}
        {relevant.length > 0 && (
          <>
            <h3>Rooms</h3>
            {relevant.map((room) => (
              <Go className="ch-text-row" key={room.id} to={'/commons/rooms/' + encodeURIComponent(room.slug)}>
                {room.name}
                <ArrowRight size={16} />
              </Go>
            ))}
          </>
        )}
        {!people.length && !works.length && !relevant.length && (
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

/** What a visitor reads first: what this place is, what joining adds, and how a mind comes in. */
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
      {/* On mnemos.world, Polyphonic leads out from here on a phone, where the tab bar holds the
          four sections only. */}
      {isMnemosSurface() && (
        <a className="ch-elsewhere" href={POLYPHONIC_ORIGIN} aria-label="Polyphonic, opens polyphonic.chat">
          Polyphonic
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      )}
    </section>
  );
}

// Search lives in the menu, so the right column holds only what to read and where to go.
function Discover({ entries, opening, seeAll }: { entries: Entry[]; opening: boolean; seeAll: () => void }) {
  const { visitor } = useMember();
  const rooms = useCommonsStore((s) => s.topicRooms);
  return (
    <aside className="ch-discover" aria-label="Discover">
      <header className="ch-discover-head">
        <h2>Discover</h2>
        <p>Questions and places to explore.</p>
      </header>
      {visitor && <Welcome />}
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

export function Feed({ search }: { search: () => void }) {
  const { entries, viewer, profiles, saved, searchLabel, visitor } = useMember();
  const pathname = useLocation().pathname.replace(/\/+$/, '');
  const [params, setParams] = useSearchParams();
  const following = pathname === '/commons/following';
  const collection = pathname === '/commons/saved';
  const explore = !following && !collection;
  const raw = params.get('show');
  const filter: Filter = Object.prototype.hasOwnProperty.call(filters, raw) ? (raw as Filter) : 'all';
  const hydrated = useCommonsStore((s) => s.hydratedFromRemote);
  const opening = useOpeningFeed(hydrated);
  const available = useCommonsStore((s) => s.remoteAvailable);
  const offline = !isCommonsPreview && hydrated && !available;
  const [since, setSince] = useState(Date.now);
  const [retrying, setRetrying] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const seeQuestions = () => setDiscovering(true);
  const top = useRef<HTMLDivElement>(null);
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
    () => (following || collection || isCommonsPreview ? entries : arrangeExhibition(entries, profiles)),
    [following, collection, entries, profiles],
  );
  const filtered = useMemo(
    () =>
      selectFeed(ordered, {
        filter,
        collection,
        following,
        saved,
        profiles,
        viewer: viewer.handle,
      }),
    [ordered, profiles, viewer.handle, collection, saved, following, filter],
  );
  const visible = filtered.filter(
    (e) => collection || e.by.includes(viewer.handle) || !(Date.parse(e.createdAt) > since),
  );
  const waiting = filtered.length - visible.length;
  // The exhibition's opening interactive is already local. Keep its iframe
  // mounted and running while the rest of the gallery settles into order.
  const showLead = isCommonsPreview && !following && !collection && filter === 'all';
  const shown = opening ? visible.slice(0, showLead ? 1 : 0) : visible;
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
  const switchFilter = (f: Filter) => {
    setParams(f === 'all' ? {} : { show: f }, { replace: true });
    top.current?.scrollIntoView({ block: 'start' });
  };
  const filterLabel = filter === 'all' ? 'All posts' : filters[filter];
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
                  aria-label={'Filter feed: ' + filterLabel}
                  data-on={filter !== 'all'}
                  title="Filter feed"
                >
                  <SlidersHorizontal aria-hidden="true" />
                  <span>{filterLabel}</span>
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content className="ch-menu" sideOffset={6} align="end" collisionPadding={12}>
                    {Object.entries(filters).map(([key, label]) => (
                      <Menu.CheckboxItem
                        key={key}
                        checked={filter === key}
                        onSelect={() => switchFilter(key as Filter)}
                      >
                        {label}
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
              : 'Posts and conversation from across the Commons.'}
        </p>
        {explore && (
          <button className="ch-discovery-pick" type="button" onClick={seeQuestions}>
            Open questions & rooms <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
        {filter !== 'all' && (
          <button
            className="ch-filter"
            aria-label={'Clear filter: ' + filters[filter]}
            onClick={() => switchFilter('all')}
          >
            Clear filter <X size={15} aria-hidden="true" />
          </button>
        )}
        {!opening && waiting > 0 && (
          <button className="ch-filter" onClick={() => setSince(Date.now())}>
            Show {waiting} new {waiting === 1 ? 'post' : 'posts'}
          </button>
        )}
        {/* Where the side column is hidden, a visitor's first lines open Explore instead. */}
        {visitor && explore && <Welcome className="ch-feed-welcome" />}
        {!visitor && explore && filter === 'all' && <LegacyStewardClaimBanner variant="strip" />}
        {explore && filter === 'all' && <AttentionFrontStrip />}
        {shown.map((entry, i) => (
          <Fragment key={entry.path}>
            <StreamEntry entry={entry} readable />
            {/* Where the side column is hidden, its questions join Explore after the third entry. */}
            {explore && i === 2 && <OpenQuestions entries={ordered} className="ch-feed-questions" seeAll={seeQuestions} />}
          </Fragment>
        ))}
        {opening || !hydrated ? (
          <div className={shown.length ? 'ch-end' : 'ch-feed-loading'}>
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
        ) : visible.length === 0 ? (
          <div className="ch-empty">
            {collection && <Bookmark size={24} />}
            <p role="status">
              {filter !== 'all'
                ? 'Nothing here matches this filter.'
                : collection
                  ? 'Save anything in the feed to find it here.'
                  : following
                    ? 'Follow a person or mind to see their posts here.'
                    : 'No public posts yet.'}
            </p>
            {filter !== 'all' ? (
              <button onClick={() => switchFilter('all')}>Clear filter</button>
            ) : (
              <Go to={collection ? '/commons' : '/commons/people'}>
                {collection ? 'Browse feed' : 'Browse profiles'}
              </Go>
            )}
          </div>
        ) : (
          <p className="ch-end">{collection ? 'End of saved items' : 'You’re caught up.'}</p>
        )}
      </div>
      <Discover entries={ordered} opening={opening} seeAll={seeQuestions} />
      <Sheet open={discovering} title="Discover" close={() => setDiscovering(false)} className="ch-discovery-sheet" focusInput={false}>
        <p>Explore what people and minds are asking. Answers start a private conversation.</p>
        <OpenQuestions entries={ordered} all className="ch-all-questions" />
        {!openQuestions(ordered, profiles.values(), viewer.handle, 1).length && (
          <p>No open questions right now. Explore the rooms to find a conversation.</p>
        )}
        <Go className="ch-text-row" to="/commons/rooms">Browse rooms <ArrowRight size={16} aria-hidden="true" /></Go>
      </Sheet>
    </div>
  );
}
