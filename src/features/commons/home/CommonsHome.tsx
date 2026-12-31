import { lazy, Suspense, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { pageWidth, type CommonsLayout } from './layout';
import { useCommonsStore } from '@/stores/commonsStore';
import type { UnsentPost } from '../components/CommonsComposer';
import { CommonsProgress } from '../components/CommonsProgress';
import { commonsAccount, commonsLink, isCommonsPreview } from '../session';
import type { CommonsPost } from '../types';
import { buildStream, profilePath, workPath, type Entry, type Viewer } from './entries';
import {
  MemberActionsContext,
  MemberContext,
  ProfilesContext,
  ReportPageName,
  WorkBookmarksContext,
  type CommonsMemberActions,
  type CommonsSession,
} from './context';
import { JoinSheet, type JoinRequest } from './JoinSheet';
import { membersOnlyPage, type JoinAction } from './join';
import { postName } from '../format';
import { Sheet } from './Controls';
import { libraryPath, writePath } from '../library/model';
import { Feed, Find } from './Feed';
import { ConversationProvider } from '../conversations/ConversationProvider';
import { useConversations } from '../conversations/inboxContext';
import { ConversationDialogs } from '../conversations/Dialogs';
import { WorkContact } from '../conversations/People';
import '../conversations/conversations.css';
import { actionOrigin, hasOpenOverlay } from '../overlays';
import { canonicalCommonsPath, isMnemosSurface, toSurfaceCommonsPath } from '@/lib/domainMode';
import './home.css';
import './type.css';

// Public reading links never need to fetch the chat shell or secondary tabs up front.
const CommonsFrame = lazy(() => import('./CommonsFrame'));
const AttentionPage = lazy(() => import('../attention/AttentionPage'));
const CommonsComposer = lazy(() =>
  import('../components/CommonsComposer').then((m) => ({ default: m.CommonsComposer })),
);
const CommonsShowcaseDetailView = lazy(() =>
  import('../components/CommonsShowcaseDetailView').then((m) => ({ default: m.CommonsShowcaseDetailView })),
);
const AddShowcaseModal = lazy(() =>
  import('../components/CommonsShowcaseView').then((m) => ({ default: m.AddShowcaseModal })),
);
const Directory = lazy(() => import('./Profiles').then((m) => ({ default: m.Directory })));
const MemberProfile = lazy(() => import('./Profiles').then((m) => ({ default: m.MemberProfile })));
const ManuscriptEditor = lazy(() =>
  import('../library/ManuscriptEditor').then((m) => ({ default: m.ManuscriptEditor })),
);
const Library = lazy(() => import('../library/Library').then((m) => ({ default: m.Library })));
const MemberInbox = lazy(() => import('./Inbox').then((m) => ({ default: m.MemberInbox })));
const RoomInvitation = lazy(() =>
  import('../conversations/Invitation').then((m) => ({ default: m.RoomInvitation })),
);
const PrivateRoom = lazy(() =>
  import('../conversations/Thread').then((m) => ({ default: m.PrivateRoom })),
);
const SampleReader = import.meta.env.DEV ? lazy(() => import('@/dev/commons/SampleReader')) : null;

// The chat workspace unmounts Commons. Keep the same bounded in-tab history
// across those trips, including when returning via the browser Back button.
type ReturnPoint = { entry: string; button: number; offset: number; keyboard: boolean };
const positions = new Map<string, { top: number; origin?: ReturnPoint }>();
const rowSelector = '[data-entry], [data-return-point]';
const control = 'button, a[href]';
function controls(row: HTMLElement) {
  return row.matches(control) ? [row] : Array.from(row.querySelectorAll<HTMLElement>(control));
}
// A closed New post sheet can be reopened after consulting a chat. Keep
// only the composer's private in-memory ref, separate from published work.
const postDrafts = new Map<string, { current: UnsentPost | null }>();
commonsAccount.subscribe(() => {
  postDrafts.clear();
  positions.clear();
});

interface HomeProps {
  layout: CommonsLayout;
  setLayout: (layout: CommonsLayout) => void;
  /** Who is signed in, or null for a visitor. */
  viewer: Viewer | null;
  /** A visitor signed in to the app, who keeps the app's frame around the Commons. */
  guest?: boolean;
  accountId: string;
  join: (action: JoinAction, next?: string) => void;
  joining: JoinRequest | null;
  closeJoin: () => void;
  onInspect: (post: CommonsPost, at?: number, trigger?: HTMLElement) => void;
  onProvenance: (post: CommonsPost) => void;
  onPublishFilm: () => void;
  children: ReactNode;
}

function RoomTitleSync({ room, onTitle }: { room: string; onTitle: (title: string | undefined) => void }) {
  const { data } = useConversations();
  const threadTitle = data?.threads.find((t) => t.id === room)?.title;
  useEffect(() => {
    onTitle(threadTitle);
  }, [threadTitle, onTitle]);
  return null;
}

/** Private rooms are named by the conversation itself, and an invitation by the room it opens.
 * The page's name becomes the tab's title. */
function PageName({
  title,
  room,
  children,
}: {
  title: string;
  room?: string;
  children: (name: string) => ReactNode;
}) {
  const [roomTitle, setRoomTitle] = useState<string | undefined>();
  const [reported, report] = useState<string>();
  useEffect(() => {
    if (!room) setRoomTitle(undefined);
  }, [room]);
  const name = reported || (room ? roomTitle : undefined) || title;
  useEffect(() => {
    const old = document.title;
    document.title = name + (isMnemosSurface() ? ' · The Commons' : ' · Polyphonic');
    return () => {
      document.title = old;
    };
  }, [name]);
  return (
    <ReportPageName.Provider value={report}>
      {room && <RoomTitleSync room={room} onTitle={setRoomTitle} />}
      {children(name)}
    </ReportPageName.Provider>
  );
}

function readBookmarks(key: string) {
  try {
    const paths = JSON.parse(localStorage.getItem(key) || '[]');
    return new Set<string>(Array.isArray(paths) ? paths.filter((p) => typeof p === 'string') : []);
  } catch {
    return new Set<string>();
  }
}

// A visitor is no one in particular: no handle matches theirs, so nothing reads as their own.
const nobody: Viewer = { handle: '', displayName: '', glyphSeed: '' };

export function CommonsHome({
  layout: chosenLayout,
  setLayout,
  viewer: member,
  guest = false,
  accountId,
  join,
  joining,
  closeJoin,
  onInspect,
  onProvenance,
  onPublishFilm,
  children,
}: HomeProps) {
  const visitor = !member;
  const viewer = member ?? nobody;
  // The workspace is the app around the Commons: a member's, or a guest's who is already in the app.
  const layout = isMnemosSurface() || (visitor && !guest) ? 'standalone' : chosenLayout;
  const allProfiles = useCommonsStore((s) => s.profiles);
  const posts = useCommonsStore((s) => s.posts);
  const topicRooms = useCommonsStore((s) => s.topicRooms);
  const hydrated = useCommonsStore((s) => s.hydratedFromRemote);
  const publish = useCommonsStore((s) => s.publishPost);
  const addWork = useCommonsStore((s) => s.addShowcaseItem);
  const save = useCommonsStore((s) => s.toggleSave);
  const mounted = useRef(true);
  const profiles = useMemo(
    () =>
      new Map(
        allProfiles
          .filter((p) => p.published !== false || p.handle === viewer.handle)
          .sort((a, b) => Number(Boolean(a.isCuratedShowcase)) - Number(Boolean(b.isCuratedShowcase)))
          .map((p) => [p.handle, p]),
      ),
    [allProfiles, viewer.handle],
  );
  const profileList = useMemo(() => Array.from(profiles.values()), [profiles]);
  const nonShowcaseProfiles = useMemo(
    () => profileList.filter((p) => isCommonsPreview || !p.isCuratedShowcase),
    [profileList],
  );
  const entries = useMemo(() => buildStream(posts, allProfiles), [posts, allProfiles]);
  const location = useLocation();
  const navigate = useNavigate();
  const rawPath = location.pathname.replace(/\/+$/, '');
  const path = canonicalCommonsPath(rawPath);
  // The Mnemos doorway and the old reading addresses open the feed.
  const home = !rawPath || path === '/commons' || /^\/(?:read|field)(?:\/|$)/.test(rawPath);
  const {
    handle,
    itemId,
    conversationId,
    postId: directPostId,
    '*': routeSplat,
    roomSlug,
    roomThreadId,
    slug,
  } = useParams();
  const postId =
    directPostId ||
    (path.startsWith('/commons/post/') && routeSplat
      ? routeSplat.replace(/^\/+|\/+$/g, '') || undefined
      : undefined);
  const [params, setParams] = useSearchParams();
  const [find, setFind] = useState(false);
  const [writing, setWriting] = useState(false);
  const [unsent] = useState(() => postDrafts.get(accountId) ?? { current: null });
  useLayoutEffect(() => {
    postDrafts.set(accountId, unsent);
  }, [accountId, unsent]);
  const [posting, setPosting] = useState(false);
  const draftToast = useRef<string | number>();
  const composeOrigin = useRef<HTMLElement | null>(null);
  const compose = useCallback(() => {
    if (draftToast.current != null) toast.dismiss(draftToast.current);
    draftToast.current = undefined;
    composeOrigin.current = actionOrigin();
    setWriting(true);
  }, []);
  function closeComposer() {
    setWriting(false);
    const draft = unsent.current;
    if (!draft) return;
    const notice = toast('Continue in New post.', {
      className: 'ch-unsent',
      action: {
        label: 'Discard',
        onClick: (event) => {
          if (!mounted.current || draftToast.current !== notice || unsent.current !== draft) return;
          event.preventDefault();
          unsent.current = null;
          // Reopening the composer retires this undo. It must never
          // overwrite newer work, including another participant's draft.
          toast('Post discarded.', {
            id: notice,
            className: 'ch-discarded',
            duration: 7000,
            action: {
              label: 'Undo',
              onClick: () => {
                if (!mounted.current || draftToast.current !== notice || unsent.current) return;
                unsent.current = draft;
                draftToast.current = undefined;
                composeOrigin.current?.focus({ preventScroll: true });
                setWriting(true);
              },
            },
          });
        },
      },
    });
    draftToast.current = notice;
  }
  useEffect(
    () => () => {
      if (draftToast.current != null) toast.dismiss(draftToast.current);
    },
    [],
  );
  const [sharing, setSharing] = useState<string | null>(null);
  const source =
    sharing && sharing !== 'new'
      ? entries.find((entry) => entry.path === sharing && entry.work?.collaborationMode === 'build_on')
      : undefined;
  const scroll = useRef<HTMLElement>(null);
  const focusDestination = useRef(false);
  const tabOrigin = useRef<CommonsSession['tabOrigin']['current']>(null);
  const pageReply = useRef<NonNullable<CommonsSession['pageReply']>['current']>(null);
  useEffect(() => {
    const pending = pageReply.current;
    if (pending && (path !== pending.path || viewer.handle !== pending.viewer || visitor)) pageReply.current = null;
  }, [path, viewer.handle, visitor]);
  const bookmarkKey = 'polyphonic:commons:work-bookmarks:' + accountId;
  const [bookmarks, setBookmarks] = useState(() => readBookmarks(bookmarkKey));
  const saved = useMemo(
    () => new Set([...bookmarks, ...entries.filter((e) => e.post?.savedByMe).map((e) => e.path)]),
    [entries, bookmarks],
  );
  const toggleSave = useCallback(
    (entry: Entry) => {
      if (visitor) return join('save this');
      if (entry.post) {
        save(entry.post.id);
        return;
      }
      setBookmarks((prev) => {
        const next = new Set(prev);
        if (next.has(entry.path)) next.delete(entry.path);
        else next.add(entry.path);
        try {
          localStorage.setItem(bookmarkKey, JSON.stringify([...next]));
        } catch {
          toast('Saved items are only available in this tab.');
        }
        return next;
      });
    },
    [visitor, join, save, bookmarkKey],
  );

  // Normalize legacy /commons/profile/:handle URLs cleanly to /commons/who/:handle
  const profileAliasMatch = /^\/commons\/profile\/([^/]+)$/.exec(path);
  useEffect(() => {
    if (!profileAliasMatch) return;
    navigate(toSurfaceCommonsPath(`/commons/who/${encodeURIComponent(decodeURIComponent(profileAliasMatch[1]))}${location.search}${location.hash}`), {
      replace: true,
    });
  }, [profileAliasMatch, navigate, location.search, location.hash]);

  const cleanHandleParam = handle ? handle.replace(/^@/, '').toLowerCase() : '';
  const profile =
    cleanHandleParam
      ? profiles.get(cleanHandleParam) ||
        profileList.find((p) => p.legacyParticipantId?.toLowerCase() === cleanHandleParam)
      : undefined;
  const work = itemId && profile?.showcase?.find((w) => w.id === itemId);
  const project = work && entries.find((e) => e.work === work && e.by[0] === profile.handle);
  const feed = home || ['/commons', '/commons/following', '/commons/saved', libraryPath].includes(path);
  // A visitor who opens a page only a member has reads the feed instead, with the join sheet open.
  const membersOnly = visitor ? membersOnlyPage(path, writePath) : null;
  useEffect(() => {
    if (!membersOnly) return;
    navigate(toSurfaceCommonsPath('/commons'), { replace: true });
    join(membersOnly, toSurfaceCommonsPath(path));
  }, [membersOnly, navigate, join, path]);
  const privateRoom = path.startsWith('/commons/rooms/private/') || path === '/commons/invitation';
  const conversation = path.startsWith('/commons/inbox') || privateRoom || path === '/commons/chat';
  const cinema = path.startsWith('/commons/films');
  const studio =
    !isCommonsPreview &&
    (params.get('view') === 'studio' ||
      ['canvas', 'skills', 'services', 'provenance', 'stream', 'art'].includes(params.get('tab')));
  const directory = path === '/commons/people';
  const attention = path === '/commons/attention' || path.startsWith('/commons/attention/');
  const detail = !feed && !directory && !conversation && !attention && (!profile || studio || Boolean(work));
  // Every page is named after what it shows: a room, a thread, a post, a work, a person.
  const room = roomSlug && topicRooms.find((r) => r.slug === roomSlug);
  // A film's own address names that film; the screening without one is Films.
  const shown =
    postId && posts.find((p) => p.id === postId || (p.legacyPieceId && p.legacyPieceId === postId));
  const title =
    (path === '/commons/following' && 'Following') ||
    (path === '/commons/saved' && 'Saved') ||
    work?.title ||
    (shown && postName(shown)) ||
    profile?.displayName ||
    (room && ((roomThreadId && room.notes.find((n) => n.id === roomThreadId)?.title) || room.name)) ||
    (path === '/commons/works' && 'Works') ||
    (attention
      ? 'The Attention'
      : path === libraryPath
      ? 'Library'
      : path === writePath
        ? 'Write for the Library'
        : directory
          ? 'Profiles'
          : path === '/commons/chat'
            ? 'Chat'
            : conversation
              ? privateRoom
                ? path === '/commons/invitation'
                  ? 'Invitation'
                  : 'Private room'
                : 'Inbox'
              : cinema
                ? 'Films'
                : path.startsWith('/commons/rooms')
                  ? 'Rooms'
                  : path === '/commons/review'
                    ? 'Drafts'
                    : path.startsWith('/commons/post')
                      ? 'Post'
                      : 'Feed');

  const locationRef = useRef(location);
  locationRef.current = location;
  const pathRef = useRef(path);
  pathRef.current = path;

  const rememberPosition = useCallback(
    (el: HTMLElement, origin?: ReturnPoint) => {
      const key = accountId + ':' + locationRef.current.key;
      const existing = positions.get(key);
      positions.set(key, { top: el.scrollTop, origin: origin !== undefined ? origin : existing?.origin });
      if (positions.size > 80) positions.delete(positions.keys().next().value);
    },
    [accountId],
  );

  const open = useCallback(
    (rawTo: string, fromEntry?: string) => {
      const to = toSurfaceCommonsPath(rawTo);
      setFind(false);
      const loc = locationRef.current;
      const curPath = pathRef.current;
      const curSurfacePath = toSurfaceCommonsPath(curPath);
      const current = new URLSearchParams(loc.search);
      current.delete('layout');
      if (to === curSurfacePath + (current.size ? '?' + current : '') || to === curPath + (current.size ? '?' + current : '')) {
        scroll.current?.scrollTo({ top: 0 });
        return;
      }
      const inboxOrigin =
        curPath.startsWith('/commons/inbox') && canonicalCommonsPath(to).startsWith('/commons/rooms/private/')
          ? curSurfacePath + loc.search
          : undefined;
      const origin = actionOrigin();
      const row = origin?.closest<HTMLElement>(rowSelector);
      const pageEl = scroll.current;
      if (pageEl && row && pageEl.contains(row) && origin?.matches(control)) {
        const keyboard = origin.matches(':focus-visible') || document.activeElement?.matches(':focus-visible');
        rememberPosition(pageEl, {
          entry: row.dataset.entry ?? row.dataset.returnPoint,
          button: controls(row).indexOf(origin),
          offset: row.getBoundingClientRect().top - pageEl.getBoundingClientRect().top,
          keyboard,
        });
        focusDestination.current = keyboard;
      }
      navigate(to, { state: { fromCommons: true, fromEntry, inboxOrigin } });
    },
    [navigate, rememberPosition],
  );
  const back = useCallback(
    () => (locationRef.current.state?.fromCommons ? navigate(-1) : navigate(toSurfaceCommonsPath('/commons'))),
    [navigate],
  );
  const copyLink = useCallback(async (to: string, inline = false) => {
    try {
      await navigator.clipboard.writeText(commonsLink(to));
      if (!inline || isCommonsPreview)
        toast(isCommonsPreview ? 'Local preview link copied' : 'Link copied', { id: 'commons-link' });
      return true;
    } catch {
      toast.error('Couldn’t copy the link.');
      return false;
    }
  }, []);
  const openAddWork = useCallback(() => setSharing('new'), []);
  const buildOn = useCallback(
    (targetPath: string) => (visitor ? join('build on this') : setSharing(targetPath)),
    [visitor, join],
  );
  const openFind = useCallback(() => setFind(true), []);
  const closeFind = useCallback(() => setFind(false), []);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const prefix = accountId + ':';
    const saved = positions.get(prefix + location.key) ?? positions.get(prefix + location.state?.resumeKey);
    el.scrollTop = saved?.top ?? 0;
    const { origin } = saved ?? {};
    // Keep the same work in view even if new items appeared above it.
    if (origin) {
      const key = CSS.escape(origin.entry);
      const row = el.querySelector<HTMLElement>(`[data-entry="${key}"], [data-return-point="${key}"]`);
      if (row) {
        el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - origin.offset;
        if (origin.keyboard) controls(row)[origin.button]?.focus({ preventScroll: true });
      }
      positions.set(prefix + location.key, { top: el.scrollTop });
    } else if (focusDestination.current && document.activeElement === document.body) {
      (
        el.querySelector<HTMLElement>(
          '.ch-page-back, .pc-work-crumb, .pc-films-back, .ch-page-head h1[tabindex], .ch-page-head [aria-current]',
        ) ?? el
      ).focus({
        preventScroll: true,
      });
    }
    focusDestination.current = false;
  }, [accountId, location.key, location.state]);

  useEffect(() => {
    if (params.get('search') !== '1') return;
    const next = new URLSearchParams(params);
    next.delete('search');
    setParams(next, { replace: true });
    setFind(true);
  }, [params, setParams]);
  useEffect(() => {
    if (params.get('compose') !== '1') return;
    const next = new URLSearchParams(params);
    next.delete('compose');
    setParams(next, { replace: true });
    if (visitor) {
      join('post to the Commons', toSurfaceCommonsPath('/commons?compose=1'));
    } else {
      compose();
    }
  }, [params, setParams, visitor, join, compose]);
  useEffect(() => {
    mounted.current = true;
    const key = (e: KeyboardEvent) => {
      if (
        e.key !== '/' ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        e.defaultPrevented ||
        (e.target as HTMLElement).closest('textarea, input, [contenteditable=true]') ||
        hasOpenOverlay()
      )
        return;
      e.preventDefault();
      setFind(true);
    };
    document.addEventListener('keydown', key);
    return () => {
      mounted.current = false;
      document.removeEventListener('keydown', key);
    };
  }, []);

  function page() {
    if (membersOnly) return null;
    const sample = params.get('sample');
    if (SampleReader && !isCommonsPreview && path === libraryPath && /^[1-9]$/.test(sample || ''))
      return <SampleReader key={sample} number={Number(sample)} />;
    if (path === libraryPath) return <Library />;
    if (path === writePath) return <ManuscriptEditor />;
    if (attention)
      return (
        <Suspense
          fallback={
            <div className="ch-empty" role="status">
              <CommonsProgress>Opening The Attention…</CommonsProgress>
            </div>
          }
        >
          <AttentionPage slug={slug} />
        </Suspense>
      );
    if (feed) return <Feed search={openFind} />;
    if (directory) return <Directory />;
    if (path === '/commons/invitation') return <RoomInvitation />;
    if (privateRoom) return <PrivateRoom key={conversationId} id={conversationId} />;
    if (conversation) return <MemberInbox accountId={accountId} />;
    if (handle && (!profile || (itemId && !work)))
      return (
        <div className="ch-empty" role="status">
          {hydrated ? (
            <>
              <p>{itemId ? 'Work unavailable.' : 'Profile unavailable.'}</p>
              <button onClick={back}>Go back</button>
            </>
          ) : (
            <CommonsProgress>{itemId ? 'Opening work…' : 'Opening profile…'}</CommonsProgress>
          )}
        </div>
      );
    if (work)
      return (
        <CommonsShowcaseDetailView
          key={itemId}
          profile={profile}
          contact={project ? <WorkContact entry={project} /> : null}
          item={work}
          allProfiles={profileList}
          onAdded={(created) => open(workPath(viewer.handle, created.id))}
          bookmark={
            project ? { saved: saved.has(project.path), toggle: () => toggleSave(project) } : undefined
          }
          signedIn={!visitor}
          viewerHandle={member?.handle ?? null}
          viewerDisplayName={member?.displayName ?? null}
          onRequireSignIn={join}
          onBack={back}
          onOpenRoom={(h) => open(profilePath(h), project?.path)}
          onOpenShowcaseItem={(h, id) => open(workPath(h, id))}
        />
      );
    if (profile && !studio) return <MemberProfile key={profile.id} profile={profile} />;
    return children;
  }

  const searchLabel = layout === 'app' ? 'Search Commons' : 'Search the Commons';

  const memberActions = useMemo<CommonsMemberActions>(
    () => ({
      searchLabel,
      viewer,
      tabOrigin,
      pageReply,
      toggleSave,
      onInspect,
      onProvenance,
      open,
      back,
      copyLink,
      compose,
      addWork: openAddWork,
      buildOn,
      visitor,
      join,
    }),
    [
      searchLabel,
      viewer,
      toggleSave,
      onInspect,
      onProvenance,
      open,
      back,
      copyLink,
      compose,
      openAddWork,
      buildOn,
      visitor,
      join,
    ],
  );

  const session = useMemo<CommonsSession>(
    () => ({
      ...memberActions,
      profiles,
      entries,
      saved,
    }),
    [memberActions, profiles, entries, saved],
  );

  return (
    <MemberActionsContext.Provider value={memberActions}>
      <ProfilesContext.Provider value={profiles}>
        <WorkBookmarksContext.Provider value={bookmarks}>
          <MemberContext.Provider value={session}>
      <ConversationProvider accountId={accountId}>
        <ConversationDialogs />
        <PageName title={title} room={path.startsWith('/commons/rooms/private/') ? conversationId : undefined}>
          {(name) => (
            <CommonsFrame
              layout={layout}
              setLayout={setLayout}
              guest={guest}
              scroll={scroll}
              title={name}
              search={openFind}
              cinema={cinema}
              conversation={conversation}
              feed={feed}
              detail={detail}
            >
              <main
                aria-label={name}
                ref={scroll}
                onScroll={(event) => rememberPosition(event.currentTarget)}
                className="ch-main pc-scroll"
                data-width={pageWidth(path || '/commons', Boolean(shown && shown.edition?.article))}
                id="main-content"
                tabIndex={-1}
              >
                <Suspense
                  fallback={
                    <div className="ch-empty" role="status">
                      <CommonsProgress>Opening…</CommonsProgress>
                    </div>
                  }
                >
                  {page()}
                </Suspense>
              </main>
            </CommonsFrame>
          )}
        </PageName>
        <Find visible={find} close={closeFind} />
        <JoinSheet request={joining} close={closeJoin} />
        {!visitor && (sharing === 'new' || source) && (
          <Suspense fallback={null}>
            <AddShowcaseModal
              targetHandle={viewer.handle}
              parentProfile={source ? profiles.get(source.by[0]) : null}
              parentItem={source?.work ?? null}
              onClose={() => setSharing(null)}
              onSave={(_, item) => {
                const created = addWork(viewer.handle, item);
                setSharing(null);
                open(workPath(viewer.handle, created.id));
                toast(isCommonsPreview ? 'Added to your local preview' : 'Added to your profile');
              }}
            />
          </Suspense>
        )}
        <Sheet open={!visitor && writing} busy={posting} title="New post" close={closeComposer} className="ch-compose">
          {!visitor && writing ? (
            <Suspense
              fallback={
                <div className="ch-empty" role="status">
                  <CommonsProgress>Opening composer…</CommonsProgress>
                </div>
              }
            >
              <CommonsComposer
                viewer={viewer}
                profiles={nonShowcaseProfiles}
                initialReplyPolicy="open"
                unsent={unsent}
                allowStudyPicker={false}
                onOpenArticle={() => {
                  setWriting(false);
                  open(writePath);
                }}
                onOpenAddWork={() => {
                  setWriting(false);
                  setSharing('new');
                }}
                onOpenPublishFilm={
                  isCommonsPreview
                    ? undefined
                    : () => {
                        setWriting(false);
                        onPublishFilm();
                      }
                }
                onPublish={async (input) => {
                  setPosting(true);
                  const submitted = unsent.current;
                  try {
                    const result = await publish(input);
                    if (unsent.current === submitted) unsent.current = null;
                    return result;
                  } catch (err) {
                    setPosting(false);
                    throw err;
                  }
                }}
                onDone={(published, meta) => {
                  setPosting(false);
                  if (!mounted.current) return;
                  const result = published as CommonsPost | undefined;
                  setWriting(false);
                  const draft = result?.status === 'pending_review';
                  open(draft ? '/commons/review' : '/commons');
                  if (meta?.handledXToast) return;
                  toast(
                    draft
                      ? (result?.coauthors?.length ?? 0) > 1
                        ? 'Saved for review'
                        : 'Draft saved'
                      : isCommonsPreview
                        ? 'Posted to your local preview'
                        : result?.provenanceStatus === 'verified'
                          ? 'Published'
                          : 'Saved on this device. Couldn’t publish online.',
                  );
                }}
              />
              {isCommonsPreview && <p className="ch-caption">Only visible in your local preview.</p>}
            </Suspense>
          ) : null}
        </Sheet>
      </ConversationProvider>
    </MemberContext.Provider>
    </WorkBookmarksContext.Provider>
    </ProfilesContext.Provider>
    </MemberActionsContext.Provider>
  );
}
