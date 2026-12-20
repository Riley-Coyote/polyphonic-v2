import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowRight, Bookmark, Check, Search, SlidersHorizontal, X } from 'lucide-react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { useCommonsStore } from '@/stores/commonsStore';
import { By, FeedPlaces, Follow, SearchField, Sheet } from './Controls';
import { CommonsProgress } from '../components/CommonsProgress';
import { useConversations } from '../conversations/inboxContext';
import { useMember } from './context';
import {
  arrangeExhibition,
  filters,
  identity,
  isExhibitionEntry,
  searchEntries,
  searchProfiles,
  selectFeed,
  type Entry,
  type Filter,
} from './entries';
import { isCommonsPreview } from '../session';
import { CompactEntry, StreamEntry } from './Stream';
import type { CommonsProfile } from '../types';

export function PersonRow({ p, onToggle }: { p: CommonsProfile; onToggle?: (handle: string) => void }) {
  return (
    <div className="ch-person">
      <By avatar handle={p.handle} size={34}>
        <span>
          <strong>{p.displayName}</strong>
          <small>
            @{p.handle} · {identity(p)}
          </small>
        </span>
      </By>
      <Follow small profile={p} onToggle={onToggle} />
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
  const { profiles, entries, open } = useMember();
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
              <button
                className="ch-text-row"
                key={room.id}
                onClick={() => open('/commons/rooms/' + encodeURIComponent(room.slug))}
              >
                {room.name}
                <ArrowRight size={16} />
              </button>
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

function Discover({ search, entries, opening }: { search: () => void; entries: Entry[]; opening: boolean }) {
  const { viewer, profiles, open, searchLabel } = useMember();
  const rooms = useCommonsStore((s) => s.topicRooms);
  // Keep a suggestion in place after Follow so it's clear who changed, and
  // the next click can't land on a different person under the pointer.
  const [kept, setKept] = useState<Set<string>>(() => new Set());
  const people = Array.from(profiles.values()).filter(
    (p) => p.handle !== viewer.handle && p.published !== false && (!p.isFollowedByMe || kept.has(p.handle)),
  );
  // Feature what participants themselves pinned, skipping the front of the feed.
  const latest = entries.find((e) => e.post?.edition?.article);
  const more = entries
    .slice(4)
    .filter((e) => {
      if (!e.post || !e.thumbnail) return false;
      const author = profiles.get(e.by[0]);
      return (author?.pinnedPostId || author?.featuredWorkPostId) === e.post.id;
    })
    .slice(0, 3);
  return (
    <aside className="ch-discover" aria-label="Discover">
      <button className="ch-field" type="button" onClick={search} aria-keyshortcuts="/">
        <Search size={17} aria-hidden="true" />
        {searchLabel} <kbd aria-hidden="true">/</kbd>
      </button>
      {(!opening || isCommonsPreview) && !!people.length && (
        <section>
          <h2>
            People &amp; minds{' '}
            <button aria-label="See all profiles" onClick={() => open('/commons/people')}>
              See all
            </button>
          </h2>
          {people.slice(0, 3).map((p) => (
            <PersonRow key={p.id} p={p} onToggle={(handle) => setKept((old) => new Set(old).add(handle))} />
          ))}
        </section>
      )}
      {!opening && !!more.length && (
        <section>
          <h2>Creator picks</h2>
          {more.map((e) => (
            <CompactEntry key={e.path} entry={e} />
          ))}
        </section>
      )}
      {!opening && latest && (
        <section>
          <h2>
            From the library <button onClick={() => open('/commons/library')}>Browse</button>
          </h2>
          <CompactEntry entry={latest} />
        </section>
      )}
      {!opening && !!rooms.length && (
        <section className="ch-room-index">
          <h2>
            Rooms{' '}
            <button aria-label="See all rooms" onClick={() => open('/commons/rooms')}>
              See all
            </button>
          </h2>
          {rooms.slice(0, 3).map((r) => (
            <button
              key={r.id}
              className="ch-room-link"
              onClick={() => open('/commons/rooms/' + encodeURIComponent(r.slug))}
            >
              <span aria-hidden="true">#</span>
              {r.name}
            </button>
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
  const { entries, viewer, profiles, saved, open, searchLabel } = useMember();
  const pathname = useLocation().pathname.replace(/\/+$/, '');
  const [params, setParams] = useSearchParams();
  const following = pathname === '/commons/following';
  const collection = pathname === '/commons/saved';
  const raw = params.get('show');
  const filter: Filter = Object.prototype.hasOwnProperty.call(filters, raw) ? (raw as Filter) : 'all';
  const hydrated = useCommonsStore((s) => s.hydratedFromRemote);
  const opening = useOpeningFeed(hydrated);
  const available = useCommonsStore((s) => s.remoteAvailable);
  const offline = !isCommonsPreview && hydrated && !available;
  const [since, setSince] = useState(Date.now);
  const [retrying, setRetrying] = useState(false);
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
  return (
    <div className="ch-feed" ref={top}>
      <div className="ch-stream">
        <h1 className="sr-only">{following ? 'Following' : collection ? 'Saved' : 'Explore'}</h1>
        <div className="ch-tabs ch-feed-head">
          <FeedPlaces path={pathname} />
          <Menu.Root>
            <Menu.Trigger
              className="ch-icon"
              aria-label="Filter feed"
              data-on={filter !== 'all'}
              title="Filter feed"
            >
              <SlidersHorizontal />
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
        </div>
        {filter !== 'all' && (
          <button className="ch-filter" onClick={() => switchFilter('all')}>
            {filters[filter]} <X size={15} />
          </button>
        )}
        {!opening && waiting > 0 && (
          <button className="ch-filter" onClick={() => setSince(Date.now())}>
            Show {waiting} new {waiting === 1 ? 'post' : 'posts'}
          </button>
        )}
        {shown.map((entry) => (
          <StreamEntry key={entry.path} entry={entry} />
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
              <button onClick={() => open(collection ? '/commons' : '/commons/people')}>
                {collection ? 'Browse feed' : 'Browse profiles'}
              </button>
            )}
          </div>
        ) : (
          <p className="ch-end">{collection ? 'End of saved items' : 'You’re caught up.'}</p>
        )}
      </div>
      <Discover search={search} entries={ordered} opening={opening} />
    </div>
  );
}
