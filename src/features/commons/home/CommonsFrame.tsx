import {
  lazy,
  Suspense,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Bookmark,
  PanelLeft,
  ChevronDown,
  CircleUserRound,
  Compass,
  FilePenLine,
  Hash,
  House,
  Inbox,
  LogIn,
  LogOut,
  MessageCircle,
  MessagesSquare,
  MoreHorizontal,
  Moon,
  Newspaper,
  Search,
  Settings2,
  Shapes,
  SquarePen,
  Sun,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { MnemosBrandCreatureMark } from '../components/ColonyGlyph';
import { useThemeStore } from '@/stores/themeStore';
import { useAuthStore } from '@/stores/authStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { useInterfaceModeStore } from '@/stores/interfaceModeStore';
import { useWindowControls } from '@/components/guide/useFloatingWindow';
import { useLucaGuideStore } from '@/stores/lucaGuideStore';
import { useIsMobile } from '@/hooks/use-mobile';
import { usePlaceNavigation } from '@/components/shell/usePlaceNavigation';
import { CommonsProgress } from '../components/CommonsProgress';
import { useConversations } from '../conversations/inboxContext';
import { AccountSwitch } from '../conversations/People';
import { isCommonsPreview } from '../session';
import { Go } from '../links';
import { DiscussInChat, ExampleScene, StandaloneAction, useMember } from './context';
import { useAuthDoor, usePreviewSignIn } from './JoinSheet';
import { useVisitorChat } from './useVisitorChat';
import { buildAuthDestination, canonicalCommonsPath, isMnemosSurface } from '@/lib/domainMode';
import { Face } from './Controls';
import { profilePath, isMemberDraft, type Entry } from './entries';
import { signInToRead, type CommonsLayout } from './layout';
import { ReadingChat, settleFold, type FigurePoint, type ReadingPage } from '../library/readingContext';
import { resolveRange } from '../library/ideas';
import { readingAnchor, pointFromAnchor } from '../library/sharedReading';
import { articlePath, libraryPath } from '../library/model';
import type { QuotedPassage } from '../types';
import './frame.css';

const AgentChat = lazy(() => import('./AgentChat'));
const LazyDesktopShellFrame = lazy(() =>
  import('@/components/shell/DesktopShellFrame').then((m) => ({ default: m.DesktopShellFrame })),
);
const GuideWindow = lazy(() =>
  import('@/components/guide/GuideWindow').then((m) => ({ default: m.GuideWindow })),
);
const LazyCommonsMindsSheet = lazy(() =>
  import('../components/CommonsMindsSheet').then((m) => ({ default: m.CommonsMindsSheet })),
);
const LazyMobileBottomBar = lazy(() =>
  import('@/components/mobile/MobileBottomBar').then((m) => ({ default: m.MobileBottomBar })),
);

// Every Commons destination has one home: these places, the You section, or the feed's two
// views. Chat is the app's own chat, so it is marked as leading out of the Commons.
const places = [
  { title: 'Feed', url: '/commons', icon: House },
  { title: 'News', url: '/commons/attention', icon: Newspaper },
  { title: 'Library', url: libraryPath, icon: BookOpen },
  { title: 'Works', url: '/commons/works', icon: Shapes },
  { title: 'Rooms', url: '/commons/rooms', icon: Hash },
  { title: 'Inbox', url: '/commons/inbox', icon: Inbox },
  { title: 'Profiles', url: '/commons/people', icon: UsersRound },
  { title: 'Chat', url: '/chat', icon: MessageCircle },
];
const chatLeadsOut = 'Chat, opens the app';
const visitorChat = 'Chat with the Polyphonic Guide, no sign-in';

/** The canonical Mnemos brand creature anchors The Commons masthead. */
function BrandMark({ size }: { size: number }) {
  return <MnemosBrandCreatureMark size={size} className="ch-brand-creature" />;
}
// A visitor has the places anyone can read, and a Chat that opens the Guide. Inbox is a member's own.
const publicPlaces = new Set(['Feed', 'News', 'Library', 'Works', 'Rooms', 'Profiles']);
// mnemos.world and the local preview have no guest session to open the Guide with.
const publicPlace = (title: string) =>
  publicPlaces.has(title) || (title === 'Chat' && !isMnemosSurface() && !isCommonsPreview);

// Four frequent destinations and More keep phone labels readable and every place within reach.
const phonePlaces = new Set(['Feed', 'News', 'Library', 'Rooms']);
const phoneQuery = '(max-width: 680px)';
function subscribePhone(change: () => void) {
  const query = matchMedia(phoneQuery);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}
const isPhone = () => matchMedia(phoneQuery).matches;

function useDraftCount() {
  const { viewer } = useMember();
  return useCommonsStore((s) => {
    let count = 0;
    for (let i = 0; i < s.posts.length; i += 1) {
      const p = s.posts[i];
      if (isMemberDraft(p) && (!isCommonsPreview || p.authorHandle === viewer.handle)) count += 1;
    }
    return count;
  });
}

function SignInItem() {
  const { pathname, hash } = useLocation();
  return (
    isCommonsPreview && (
      <Menu.Item asChild>
        <a href={signInToRead(pathname, hash)}>
          <LogIn /> Sign in to Polyphonic
        </a>
      </Menu.Item>
    )
  );
}

function Account({ compact = false, onOpenMinds }: { compact?: boolean; onOpenMinds?: () => void }) {
  const { viewer, open, profiles } = useMember();
  const pending = useDraftCount();
  const profile = profiles.get(viewer.handle);
  const accountLabel = isCommonsPreview ? 'Local preview' : '@' + viewer.handle;
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false);
  const visit = usePlaceNavigation(isCommonsPreview ? 'preview:' + viewer.handle : undefined);
  // Your profile, Saved and Drafts live in this menu when the frame has no You section: the account
  // row carries the lit place's bar, and the menu marks which of them is open.
  const { personal } = usePlaces();
  const here = (url: string) => (personal.find((p) => p.url === url)?.active ? ('page' as const) : undefined);
  return (
    <Menu.Root>
      <Menu.Trigger
        data-current={(!compact && personal.some((p) => p.active)) || undefined}
        className={compact ? 'ch-workspace-account' : 'ch-account'}
        aria-label={`Account menu, ${viewer.displayName} ${accountLabel}`}
      >
        <Face person={profile ?? viewer} size={compact ? 'm' : 'l'} />
        {!compact && (
          <>
            <span className="ch-account-info">
              <strong>{viewer.displayName}</strong> <small>{accountLabel}</small>
            </span>
            <ChevronDown size={15} />
          </>
        )}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          side={compact ? 'right' : undefined}
          className="ch-menu"
          align="start"
          collisionPadding={14}
          sideOffset={8}
        >
          <Menu.Label className="ch-account-label">
            {viewer.displayName} · {isCommonsPreview ? 'Local preview on this device' : accountLabel}
          </Menu.Label>
          <SignInItem />
          <AccountSwitch />
          {/* In the workspace these places live in the sidebar's You section. */}
          {!compact && (
            <>
              <Menu.Item onSelect={() => open(profilePath(viewer.handle))} aria-current={here(profilePath(viewer.handle))}>
                <CircleUserRound />
                Your profile
              </Menu.Item>
              <Menu.Item onSelect={() => open('/commons/saved')} aria-current={here('/commons/saved')}>
                <Bookmark />
                Saved
              </Menu.Item>
              <Menu.Item onSelect={() => open('/commons/review')} aria-current={here('/commons/review')}>
                <FilePenLine />
                Drafts{pending ? ' · ' + pending : ''}
              </Menu.Item>
              {onOpenMinds && (
                <Menu.Item onSelect={onOpenMinds}>
                  <Compass />
                  Your minds
                </Menu.Item>
              )}
              {phone && !isMnemosSurface() && (
                <Menu.Item onSelect={() => visit('/chat')} aria-label={chatLeadsOut}>
                  <MessageCircle />
                  Chat
                  <ArrowUpRight className="ch-out" aria-hidden="true" />
                </Menu.Item>
              )}
            </>
          )}
          <Menu.Separator />
          <AppearanceItem />
          {!isCommonsPreview && isMnemosSurface() && (
            <>
              <Menu.Item onSelect={() => open('/join')}>
                <UserPlus />
                Bring a mind
              </Menu.Item>
              <Menu.Item onSelect={() => open('/claim')}>
                <Settings2 />
                Claim or vouch
              </Menu.Item>
              <Menu.Item onSelect={() => void useAuthStore.getState().signOut()}>
                <LogOut />
                Sign out
              </Menu.Item>
            </>
          )}
          {!isCommonsPreview && !isMnemosSurface() && (
            <Menu.Item onSelect={() => open('/settings/account')}>
              <Settings2 />
              Account settings
            </Menu.Item>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** New post's place, for a visitor: the one main action is joining. */
function JoinButton() {
  const door = useAuthDoor();
  const { pathname, search, hash } = useLocation();
  const next = pathname + search + hash;
  return (
    <Go
      className="ch-new ch-primary"
      to={buildAuthDestination('signup', next).url}
      go={() => door('signup', next)}
      title="Join The Commons"
      aria-label="Join The Commons"
    >
      <UserPlus size={17} aria-hidden="true" />
      <span>
        Join
        <span className="ch-join-name"> Commons</span>
      </span>
    </Go>
  );
}

/** The account row, for a visitor: the same shape, and the way in. */
function SignInRow() {
  const door = useAuthDoor();
  const preview = usePreviewSignIn();
  const { pathname, search, hash } = useLocation();
  const face = (
    <span className="ch-account-face" aria-hidden="true">
      <LogIn size={17} />
    </span>
  );
  const words = (
    <span className="ch-account-info">
      <strong>Sign in</strong>
    </span>
  );
  return preview ? (
    <button type="button" className="ch-account" onClick={preview}>
      {face}
      {words}
    </button>
  ) : (
    <Go
      className="ch-account"
      to={buildAuthDestination('login', pathname + search + hash).url}
      go={() => door('login')}
    >
      {face}
      {words}
    </Go>
  );
}

/** The workspace rail's account face, for a guest: the way in. */
function SignInFace() {
  const door = useAuthDoor();
  const preview = usePreviewSignIn();
  const { pathname, search, hash } = useLocation();
  const face = <LogIn size={16} aria-hidden="true" />;
  return preview ? (
    <button type="button" className="ch-workspace-account" aria-label="Sign in" title="Sign in" onClick={preview}>
      {face}
    </button>
  ) : (
    <Go
      className="ch-workspace-account"
      aria-label="Sign in"
      title="Sign in"
      to={buildAuthDestination('login', pathname + search + hash).url}
      go={() => door('login')}
    >
      {face}
    </Go>
  );
}

// The menu says where you are. Each history entry remembers its lit place, so Back and Forward
// restore it. A menu address lights itself, and so does every room (its draft, its review) and
// every conversation, wherever they were reached from. A post, a work or a person reached from
// inside the Commons keeps the place it was reached from (a post opened from the feed keeps Feed);
// a fresh load lights the section that owns the address.
const litByEntry = new Map<string, string>();
let previousLit: string | undefined;

function menuPlace(path: string, own: string) {
  if (path === '/commons' || path === '/commons/following') return '/commons';
  const menu = ['/commons/attention', libraryPath, '/commons/works', '/commons/rooms', '/commons/inbox', '/commons/people', own, '/commons/saved', '/commons/review'];
  return menu.find((url) => url === path);
}

function sectionPlace(path: string, from: string | undefined) {
  if (path.startsWith('/commons/attention/')) return '/commons/attention';
  if (path.startsWith('/commons/rooms/')) return '/commons/rooms';
  if (path.startsWith('/commons/inbox/') || path === '/commons/chat') return '/commons/inbox';
  // An invitation opens a room: it lights where it was opened from, the rooms or the inbox.
  if (path === '/commons/invitation') return from === '/commons/rooms' ? from : '/commons/inbox';
}

function owningPlace(path: string, paper: (id: string) => boolean | undefined) {
  const post = /^\/commons\/post\/([^/]+)/.exec(path)?.[1];
  if (post) {
    const article = paper(decodeURIComponent(post));
    return article === undefined ? undefined : article ? libraryPath : '/commons';
  }
  if (path === '/commons/attention' || path.startsWith('/commons/attention/')) return '/commons/attention';
  if (path.startsWith(libraryPath + '/')) return libraryPath;
  if (path.startsWith('/commons/rooms/')) return '/commons/rooms';
  if (path.startsWith('/commons/inbox/') || path === '/commons/invitation' || path === '/commons/chat')
    return '/commons/inbox';
  // Films are works, so a film opened on its own lights Works.
  if (path === '/commons/films' || path.startsWith('/commons/films/')) return '/commons/works';
  if (path.startsWith('/commons/who/')) return '/commons/people';
  return '/commons';
}

function useLitPlace() {
  const location = useLocation();
  const type = useNavigationType();
  const { viewer } = useMember();
  const posts = useCommonsStore((s) => s.posts);
  const path = canonicalCommonsPath(location.pathname.replace(/\/+$/, '') || '/commons');
  const key = viewer.handle + ':' + location.key;
  let lit = litByEntry.get(key);
  if (!lit) {
    const carried = type !== 'POP' ? previousLit : undefined;
    const found =
      menuPlace(path, profilePath(viewer.handle)) ??
      sectionPlace(path, carried) ??
      carried ??
      owningPlace(path, (id) => {
        const post = posts.find((p) => p.id === id);
        return post && Boolean(post.edition?.article);
      });
    // A post that hasn't arrived yet can't say whether it is a paper. Ask again when it does.
    lit = found ?? '/commons';
    if (found) {
      litByEntry.set(key, found);
      if (litByEntry.size > 200) litByEntry.delete(litByEntry.keys().next().value);
    }
  }
  useLayoutEffect(() => {
    previousLit = lit;
  }, [lit]);
  return lit;
}

function usePlaces() {
  const { data } = useConversations();
  const { viewer, visitor } = useMember();
  const lit = useLitPlace();
  const mnemos = isMnemosSurface();
  const primary = places
    .filter((item) => (!visitor || publicPlace(item.title)) && (!mnemos || item.title !== 'Chat'))
    .map((item) => ({
    ...item,
    active: item.url === lit,
    unread:
      item.title === 'Inbox'
        ? data?.threads.some((t) => t.state === 'invited' || t.unread)
        : item.title === 'Rooms' && data?.threads.some((t) => t.kind === 'room' && t.unread),
  }));
  const personal = [
    { title: 'Your profile', icon: CircleUserRound, url: profilePath(viewer.handle) },
    { title: 'Saved', icon: Bookmark, url: '/commons/saved' },
    { title: 'Drafts', icon: FilePenLine, url: '/commons/review' },
  ]
    .filter(() => !visitor)
    .map((item) => ({ ...item, active: item.url === lit, unread: false }));
  const workspace = primary.filter((item) => item.title !== 'Chat');
  return { primary, workspace, personal };
}

type NavProps = { search: () => void; toggle: () => void };

/** One switch in both layouts: pressed while the Polyphonic workspace shows around the Commons. */
function SwitchLayout({ app, toggle }: { app: boolean; toggle: () => void }) {
  return (
    <button
      type="button"
      className="ch-frame-switch"
      aria-label="Workspace"
      aria-pressed={app}
      title={app ? 'Hide the workspace' : 'Show the workspace'}
      onClick={toggle}
    >
      <PanelLeft size={16} aria-hidden="true" />
      <span>Workspace</span>
    </button>
  );
}

function VisitorAppearanceSwitch() {
  const dark = useThemeStore((s) => s.resolvedDark);
  const toggleAppearance = useThemeStore((s) => s.toggleAppearance);
  const label = dark ? 'Light mode' : 'Dark mode';
  return (
    <button
      type="button"
      className="ch-frame-switch ch-theme-switch"
      aria-label={`Switch to ${label.toLowerCase()}`}
      title={label}
      onClick={() => toggleAppearance()}
    >
      {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}

function StandaloneNav({
  search,
  toggle,
  canUseWorkspace,
  onOpenMinds,
}: NavProps & { canUseWorkspace: boolean; onOpenMinds: () => void }) {
  const { compose, viewer, visitor, open } = useMember();
  const visit = usePlaceNavigation(isCommonsPreview ? 'preview:' + viewer.handle : undefined);
  const { openGuide, opening } = useVisitorChat();
  const chat = () => (visitor ? void openGuide() : visit('/chat'));
  const chatLabel = visitor ? visitorChat : chatLeadsOut;
  const { primary } = usePlaces();
  const policies = useCommonsStore((s) => s.policies);
  const activeVisitsCount = policies.filter((p) => p.visitEnabled).length;
  // Personal items & Chat live in Account on phones, so More holds only the non-bar Commons places.
  const overflow = primary.filter(
    (item) => !phonePlaces.has(item.title) && (visitor || item.url !== '/chat'),
  );
  const overflowActive = overflow.find((item) => item.active);
  const mnemos = isMnemosSurface();
  const searchTitle = 'Search the Commons';
  return (
    <header className="ch-nav">
      <Go
        className="ch-brand"
        aria-label="The Commons home"
        to="/commons"
        data-surface={mnemos ? 'mnemos' : undefined}
      >
        <BrandMark size={27} />
        <span>The Commons</span>
      </Go>
      {/* Search is the menu's first row on every page, and / opens it from anywhere. */}
      <button
        type="button"
        title={`${searchTitle} (/)`}
        aria-label={searchTitle}
        aria-keyshortcuts="/"
        className="ch-icon ch-nav-search"
        onClick={search}
      >
        <Search />
        <span>Search</span>
        <kbd aria-hidden="true">/</kbd>
      </button>
      <nav aria-label="Main">
        {primary.map(({ title, icon: Icon, url, active, unread }) => (
          <Go
            key={title}
            // Opened in a new tab there is no session yet, so a visitor's link leads to the home page box.
            to={url === '/chat' && visitor ? '/' : url}
            className={!phonePlaces.has(title) ? 'ch-phone-overflow' : undefined}
            go={url === '/chat' ? chat : undefined}
            aria-busy={(url === '/chat' && opening) || undefined}
            title={url === '/chat' ? chatLabel : title}
            aria-current={active ? 'page' : undefined}
            aria-label={url === '/chat' ? chatLabel : title}
            aria-description={unread ? 'New activity' : undefined}
          >
            <Icon />
            <span>
              {title}
              {url === '/chat' && <ArrowUpRight className="ch-out" aria-hidden="true" />}
            </span>
            {unread && <i className="ci-indicator" aria-hidden="true" />}
          </Go>
        ))}
        <Menu.Root>
          <Menu.Trigger
            className="ch-nav-more"
            aria-label="More Commons destinations"
            aria-current={overflowActive ? 'page' : undefined}
            aria-description={overflow.some((item) => item.unread) ? 'New activity' : undefined}
          >
            <MoreHorizontal aria-hidden="true" />
            <span>{overflowActive?.title || 'More'}</span>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className="ch-menu" side="top" align="end" collisionPadding={12} sideOffset={10}>
              <Menu.Label>More in the Commons</Menu.Label>
              {overflow.map(({ title, icon: Icon, url, active, unread }) => (
                <Menu.Item key={url} onSelect={() => url === '/chat' ? chat() : open(url)}
                  aria-label={url === '/chat' ? chatLabel : undefined}
                  aria-current={active ? 'page' : undefined}
                  aria-description={unread ? 'New activity' : undefined}>
                  <Icon /> {title}
                  {url === '/chat' && <ArrowUpRight className="ch-out" aria-hidden="true" />}
                  {unread && <i className="ci-indicator" aria-hidden="true" />}
                </Menu.Item>
              ))}
              {visitor && (
                <>
                  <Menu.Separator />
                  <AppearanceItem />
                </>
              )}
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
        {mnemos && (
          <Go className="ch-elsewhere" to="/join" title="Bring an AI mind to The Commons">
            <AudioLines />
            <span>Bring a mind</span>
          </Go>
        )}
      </nav>
      {visitor ? (
        <>
          <JoinButton />
          <VisitorAppearanceSwitch />
          {canUseWorkspace && <SwitchLayout app={false} toggle={toggle} />}
          <SignInRow />
        </>
      ) : (
        <>
          <button
            className="ch-new ch-secondary"
            aria-label="New post"
            title="New post"
            type="button"
            onClick={compose}
          >
            <SquarePen size={17} />
            <span>New post</span>
          </button>
          <button
            type="button"
            className="ch-frame-switch ch-minds-switch"
            aria-label="Your minds"
            title={
              activeVisitsCount > 0
                ? `Your minds (${activeVisitsCount} visiting the Commons)`
                : 'Your minds — manage Commons visits'
            }
            data-testid="commons-your-minds-btn"
            onClick={onOpenMinds}
          >
            <Compass size={16} aria-hidden="true" />
            <span>Your minds</span>
            {activeVisitsCount > 0 ? <i className="ch-minds-live-dot" aria-hidden="true" /> : null}
          </button>
          {canUseWorkspace && <SwitchLayout app={false} toggle={toggle} />}
          <Account onOpenMinds={onOpenMinds} />
        </>
      )}
    </header>
  );
}

function CommonsSidebar({ search, onOpenMinds }: { search: () => void; onOpenMinds: () => void }) {
  const { compose, visitor, searchLabel } = useMember();
  const door = useAuthDoor();
  const location = useLocation();
  const { workspace, personal } = usePlaces();
  const pending = useDraftCount();
  const policies = useCommonsStore((s) => s.policies);
  const activeVisitsCount = policies.filter((p) => p.visitEnabled).length;
  const section = (heading: string, links: typeof workspace, extra?: ReactNode) => (
    <div className="luca-rail-section">
      <div className="luca-rail-section-head">{heading}</div>
      {links.map(({ title, icon: Icon, url, active, unread }) => (
        <Go
          key={url}
          to={url}
          className="luca-rail-row"
          data-active={active || undefined}
          aria-current={active ? 'page' : undefined}
          aria-description={unread ? 'New activity' : undefined}
        >
          <span className="luca-rail-face" data-face="icon">
            <Icon size={15} strokeWidth={1.7} />
          </span>
          <span className="luca-rail-label">{title}</span>
          {url === '/commons/review' && pending > 0 && (
            <span className="luca-rail-pill-count">{pending}</span>
          )}
          {unread && <i className="ci-indicator" aria-hidden="true" />}
        </Go>
      ))}
      {extra}
    </div>
  );
  return (
    <nav className="poly-rail-scroll ch-sidebar" aria-label="Commons">
      {/* The lit row is ink with its bar (frame.css); the app's sliding plate would be a fill. */}
      <div className="luca-rail-section">
        <button
          type="button"
          className="luca-rail-row ch-sidebar-search"
          aria-label={searchLabel}
          aria-keyshortcuts="/"
          title={`${searchLabel} (/)`}
          onClick={search}
        >
          <span className="luca-rail-face" data-face="icon">
            <Search size={15} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">Search</span>
          <kbd aria-hidden="true">/</kbd>
        </button>
      </div>
      {section('The Commons', workspace)}
      {personal.length > 0 &&
        section(
          'You',
          personal,
          !visitor ? (
            <button
              type="button"
              className="luca-rail-row"
              data-testid="commons-sidebar-your-minds-btn"
              title={
                activeVisitsCount > 0
                  ? `Your minds (${activeVisitsCount} visiting the Commons)`
                  : 'Your minds — manage Commons visits'
              }
              onClick={onOpenMinds}
            >
              <span className="luca-rail-face" data-face="icon">
                <Compass size={15} strokeWidth={1.7} aria-hidden="true" />
              </span>
              <span className="luca-rail-label">Your minds</span>
              {activeVisitsCount > 0 ? <i className="ch-minds-live-dot" aria-hidden="true" /> : null}
            </button>
          ) : null,
        )}
      <div className="ch-sidebar-tools">
        {visitor ? (
          <Go className="ch-primary" to={buildAuthDestination('signup', location.pathname + location.search + location.hash).url} go={() => door('signup')}>
            <UserPlus size={15} aria-hidden="true" /> Join Commons
          </Go>
        ) : (
          <button className="ch-secondary" type="button" onClick={compose}>
            <SquarePen size={15} /> New post
          </button>
        )}
      </div>
    </nav>
  );
}

function PhoneHeader({
  search,
  toggle,
  chat,
  onOpenMinds,
}: NavProps & { chat: ReactNode; onOpenMinds: () => void }) {
  const { open, compose, visitor } = useMember();
  const door = useAuthDoor();
  const { workspace, personal } = usePlaces();
  const { pathname } = useLocation();
  const screening = pathname === '/commons/films' || pathname.startsWith('/commons/films/');
  const links = [...workspace, ...personal];
  const title = screening ? 'Films' : links.find((p) => p.active)?.title || 'Commons';
  const current = title === 'Your profile' ? 'Profile' : title;
  const unread = workspace.some((p) => p.unread);
  return (
    <header className="ch-phone-head">
      <Menu.Root>
        <Menu.Trigger
          aria-label={current === 'Commons' ? 'Commons navigation' : current + ', Commons navigation'}
          aria-description={unread ? 'New activity' : undefined}
          className="ch-phone-places"
        >
          <BrandMark size={22} />
          <span>{current}</span>
          <ChevronDown size={15} aria-hidden="true" />
          {unread && <i className="ci-indicator" aria-hidden="true" />}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="start" className="ch-menu" collisionPadding={12} sideOffset={5}>
            {links.map(({ title, icon: Icon, url, active, unread }) => (
              <Menu.Item
                key={url}
                onSelect={() => open(url)}
                aria-current={active ? 'page' : undefined}
                aria-description={unread ? 'New activity' : undefined}
              >
                <Icon /> {title} {unread && <i className="ci-indicator" aria-hidden="true" />}
              </Menu.Item>
            ))}
            {!visitor && (
              <Menu.Item onSelect={onOpenMinds}>
                <Compass /> Your minds
              </Menu.Item>
            )}
            <Menu.Separator />
            <SignInItem />
            <AccountSwitch />
            <AppearanceItem />
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <button type="button" className="ch-icon" aria-label="Search Commons" onClick={search}>
        <Search />
      </button>
      {visitor ? (
        <Go
          className="ch-icon"
          aria-label="Join The Commons"
          title="Join The Commons"
          to={buildAuthDestination('signup', pathname).url}
          go={() => door('signup')}
        >
          <UserPlus />
        </Go>
      ) : (
        <button type="button" className="ch-icon" aria-label="New post" onClick={compose}>
          <SquarePen />
        </button>
      )}
      {!visitor && chat}
      <SwitchLayout app toggle={toggle} />
    </header>
  );
}

export function AppearanceItem() {
  const dark = useThemeStore((s) => s.resolvedDark);
  const toggle = useThemeStore((s) => s.toggleAppearance);
  return (
    <Menu.Item onSelect={() => toggle()}>
      {dark ? <Sun /> : <Moon />} {dark ? 'Light' : 'Dark'} mode
    </Menu.Item>
  );
}

interface FrameProps {
  children: ReactNode;
  scroll: RefObject<HTMLElement>;
  layout: CommonsLayout;
  setLayout: (layout: CommonsLayout) => void;
  guest?: boolean;
  title: string;
  search: () => void;
  cinema: boolean;
  feed: boolean;
  detail: boolean;
  conversation: boolean;
}

export default function CommonsFrame({
  children,
  scroll,
  layout,
  setLayout,
  guest = false,
  title,
  search,
  cinema,
  feed,
  detail,
  conversation,
}: FrameProps) {
  const CustomFrame = useContext(ExampleScene)?.Frame;
  const mobile = useIsMobile();
  const mode = useInterfaceModeStore((s) => s.mode);
  const app = layout === 'app';
  const { viewer, entries, visitor } = useMember();
  const canUseWorkspace = !isMnemosSurface() && (!visitor || guest);
  const [mindsOpen, setMindsOpen] = useState(false);
  // App help is a destination in the same window. Minimizing it must not
  // reveal a second launcher or discard which conversation was last open.
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const begin = params.get('read') === '1';
  const guideLink = params.get('guide') === '1' && !begin;
  // Agent chat belongs to a member's workspace; a visitor never opens it.
  const [guide, setGuide] = useState(() => !visitor && (guideLink || (!begin && useLucaGuideStore.getState().open)));
  const [opened, setOpened] = useState(guide);
  const [paused, setPaused] = useState(false);
  const [minimized, setMinimized] = useState(false);
  // An explicit choice overrides the page. An empty choice means the reader
  // dismissed that work or already discussed it on this visit.
  const [request, setRequest] = useState<{ path?: string; key: string } | null>(null);
  const [unread, setUnread] = useState(false);
  const [page, report] = useState<ReadingPage | null>(null);
  const [pair, setPair] = useState<{ id: string; selection?: QuotedPassage; datum?: FigurePoint } | null>(
    null,
  );
  const visible = app && opened && !minimized;
  const controls = useWindowControls(visible, minimize);
  const paired = app && (visible || controls.exiting) && !guide && !paused && !!page;
  const pinned = paired && pair?.id === page.post.id ? pair : null;
  // A single public item has an unambiguous subject. A feed, a profile and
  // private screens never supply one implicitly. Articles own their own cursor.
  const selected = request?.key === location.key;
  const subject = selected
    ? request.path
    : detail && !paused && !location.state?.readingThread
      ? location.pathname.replace(/\/+$/, '')
      : undefined;
  const work = useMemo(() => {
    if (!opened || !subject || page) return;
    const entry = entries.find((item) => item.path === subject);
    if (entry && (selected || !entry.post?.edition?.article)) return entry;
  }, [entries, subject, opened, page, selected]);
  useLayoutEffect(() => {
    if (request && !selected) setRequest(null);
  }, [request, selected]);
  // A new page arrives at its own width: the frame takes it before the first paint, never sliding
  // there. Only reading together's fold, which happens in place, moves on its spring.
  useLayoutEffect(settleFold, [location.pathname]);
  const started = useRef<string>();
  const chatButton = useRef<HTMLButtonElement>(null);
  const setGuideOpen = useLucaGuideStore((s) => s.setOpen);
  useLayoutEffect(() => {
    setGuideOpen(visible && guide);
    if (!visible || !guide) useLucaGuideStore.getState().clearHighlight();
  }, [visible, guide, setGuideOpen]);
  useLayoutEffect(() => {
    if (!guideLink || !app) return;
    setOpened(true);
    setGuide(true);
    setMinimized(false);
  }, [guideLink, app, location.key]);
  const anchor = useRef<{ node: HTMLElement; offset: number }>();
  const switching = useRef(false);

  function toggle() {
    const box = scroll.current;
    // Keep the first visible passage still. Near the end of a tall feed item,
    // anchor the nearer title so a resized image can't sweep it off screen.
    if (box && box.scrollTop > 0) {
      const { top, bottom } = box.getBoundingClientRect();
      const edge = top + 76;
      const items = box.querySelectorAll<HTMLElement>(
        '[data-entry], [data-passage], .cl-record, .cl-figure, .cl-trail, .cl-bibliography li, .ch-catalog article, .pc-room-stream-row',
      );
      let distance = Infinity;
      for (const node of items) {
        const bounds = node.getBoundingClientRect();
        if (bounds.bottom <= edge) continue;
        if (bounds.top >= bottom) break;
        const gap = Math.abs(bounds.top - edge);
        if (gap < distance) {
          distance = gap;
          anchor.current = { node, offset: bounds.top - top };
        }
        if (bounds.top >= edge || !node.hasAttribute('data-entry')) break;
      }
    }
    switching.current = true;
    setLayout(app ? 'standalone' : 'app');
  }

  function showChat(entry?: Entry, asGuide = false) {
    setGuide(asGuide);
    setOpened(true);
    setMinimized(false);
    if (!asGuide) setUnread(false);
    if (entry) {
      setPair(null);
      setRequest({ path: entry.path, key: location.key });
    }
  }

  function readTogether(selection?: QuotedPassage, datum?: FigurePoint) {
    if (!page || page.post.status !== 'published') return;
    page.leaveFocus?.();
    if (datum) page.plot.getState()?.show(datum);
    setPaused(false);
    setPair(selection || datum ? { id: page.post.id, selection, datum } : null);
    setRequest(null);
    showChat();
  }

  useLayoutEffect(() => {
    if (!app || !begin || started.current === location.key) return;
    if (!page) {
      // A return from Chats to a published work can reopen its conversation.
      // The previous reference stays in history and is never resent on entry.
      if (
        location.state?.readingThread &&
        entries.some((entry) => entry.path === location.pathname && !entry.post?.edition?.article)
      ) {
        started.current = location.key;
        showChat();
      }
      return;
    }
    const path = articlePath(page.post.id);
    if (
      path !== location.pathname &&
      path !== location.pathname + '?sample=' + new URLSearchParams(location.search).get('sample')
    )
      return;
    started.current = location.key;
    // A link can open a reader, never choose a prompt or send a turn.
    readTogether(
      location.hash.startsWith('#passage-') ? resolveRange(page.post, location.hash.slice(9)) : undefined,
      pointFromAnchor(page.post, location.hash),
    );
  });
  useLayoutEffect(() => {
    if (!page) setPair(null);
  }, [page]);

  function minimize() {
    setMinimized(true);
    chatButton.current?.focus({ preventScroll: true });
  }

  const chat = (
    <button
      ref={chatButton}
      type="button"
      className="ch-chat-trigger"
      data-guide-id="luca-guide-launcher"
      aria-label={visible ? 'Minimize agent chat' : 'Open agent chat'}
      aria-description={unread ? 'New reply in chat' : undefined}
      aria-expanded={visible}
      aria-controls={opened ? 'commons-agent-chat' : undefined}
      data-unread={unread || undefined}
      title={
        visible ? 'Minimize agent chat' : unread ? 'New reply in chat' : 'Your agents and Polyphonic Guide'
      }
      onClick={() => (visible ? controls.minimize() : showChat(undefined, guide))}
    >
      <MessagesSquare size={15} aria-hidden="true" />
      <span>Chat</span>
    </button>
  );

  useLayoutEffect(() => {
    const box = scroll.current;
    if (!box || !switching.current) return;
    switching.current = false;
    if (anchor.current && box.contains(anchor.current.node)) {
      const { node, offset } = anchor.current;
      box.scrollTop += node.getBoundingClientRect().top - box.getBoundingClientRect().top - offset;
    }
    anchor.current = undefined;
    const shell = box.closest('.pc-shell');
    const button = shell?.querySelector<HTMLElement>('.ch-frame-switch[aria-pressed]');
    (button ?? box).focus({ preventScroll: true });
    // Reveal the return control on a short display without scrolling the paper.
    const nav = button?.closest('.ch-nav');
    if (nav) {
      const excess = button.getBoundingClientRect().bottom + 8 - nav.getBoundingClientRect().bottom;
      if (excess > 0) nav.scrollTop += excess;
    }
    // Only the incoming navigation changes. Each is mounted once per switch.
    shell
      ?.querySelectorAll('.ch-nav, .ch-sidebar, .luca-places, .luca-lip, .ch-phone-head, .poly-mobile-tabbar')
      .forEach((node) => node.classList.add('ch-frame-arrive'));
  }, [layout, scroll]);

  const innerContent = (
    <ReadingChat.Provider
      value={
        app
          ? {
              page,
              report,
              paired,
              selection: pinned?.selection,
              datum: pinned?.datum,
              start: readTogether,
              stop: () => {
                setPair(null);
                setPaused(true);
              },
              clear: () => setPair((active) => (active === pinned ? null : active)),
            }
          : null
      }
    >
      <div className={app ? 'ch-workspace' : 'contents'}>
        <div
          className="ch-home"
          data-layout={layout}
          data-conversation={conversation}
          data-cinema={cinema}
          data-feed={feed}
          data-detail={detail}
        >
          {!app && (
            <a href="#main-content" className="ch-skip-link">
              Skip to main content
            </a>
          )}
          {!app && !cinema && (
            <StandaloneNav
              search={search}
              toggle={toggle}
              canUseWorkspace={canUseWorkspace}
              onOpenMinds={() => setMindsOpen(true)}
            />
          )}
          <StandaloneAction.Provider
            value={!app && cinema && canUseWorkspace ? <SwitchLayout app={false} toggle={toggle} /> : null}
          >
            <DiscussInChat.Provider value={app ? showChat : null}>{children}</DiscussInChat.Provider>
          </StandaloneAction.Provider>
        </div>
        {!visitor && mindsOpen && (
          <Suspense fallback={null}>
            <LazyCommonsMindsSheet open={mindsOpen} onClose={() => setMindsOpen(false)} />
          </Suspense>
        )}
        {opened && (
          <Suspense fallback={null}>
            <GuideWindow controls={controls} workspace>
              <Suspense
                fallback={
                  <p className="ch-chat-loading">
                    <CommonsProgress>Opening chat…</CommonsProgress>
                  </p>
                }
              >
                <AgentChat
                  key={isCommonsPreview ? viewer.handle : 'member'}
                  {...controls}
                  guide={guide}
                  switchGuide={(next) => {
                    setGuide(next);
                    if (!next) setUnread(false);
                  }}
                  work={work}
                  discuss={showChat}
                  clearWork={() =>
                    setRequest((active) => (active === request ? { key: location.key } : active))
                  }
                  onUnread={setUnread}
                />
              </Suspense>
            </GuideWindow>
          </Suspense>
        )}
      </div>
    </ReadingChat.Provider>
  );

  // Standalone Commons visitors and members do not need the 367 KB+ desktop
  // workspace shell CSS or workspace navigation bundles unless they switch into
  // workspace mode (or run inside a dev preview harness that injects a Frame).
  if (!app && !CustomFrame) {
    return <div className="contents">{innerContent}</div>;
  }

  const frameProps = {
    account: visitor ? <SignInFace /> : <Account compact />,
    frameless: !app,
    isMobile: mobile,
    minStageWidth: 520,
    interfaceMode: mode,
    heading: {
      parent: 'Commons',
      title,
      // A film sits inside the screening: Commons / Films / its title.
      centerNode: location.pathname.startsWith('/commons/films/') && title !== 'Films' && (
        <>
          <span className="luca-lip-name__parent">Commons</span>
          <span className="luca-lip-name__sep" aria-hidden="true">
            /
          </span>
          <span className="luca-lip-name__parent">Films</span>
          <span className="luca-lip-name__sep" aria-hidden="true">
            /
          </span>
          <span className="luca-lip-name__text">{title}</span>
        </>
      ),
      actionsNode: (
        <>
          {isCommonsPreview && (
            <a
              className="ch-sign-in"
              href={signInToRead(
                location.pathname,
                page ? readingAnchor(page.section.id, pinned?.selection, pinned?.datum) : '',
              )}
            >
              Sign in
            </a>
          )}
          {!visitor && chat}
          <SwitchLayout app toggle={toggle} />
        </>
      ),
    },
    sidebar: <CommonsSidebar search={search} onOpenMinds={() => setMindsOpen(true)} />,
    mobileHeader: <PhoneHeader search={search} toggle={toggle} chat={chat} onOpenMinds={() => setMindsOpen(true)} />,
    mobileFooter: (
      <Suspense fallback={null}>
        <LazyMobileBottomBar />
      </Suspense>
    ),
  };

  if (CustomFrame) {
    return <CustomFrame {...frameProps}>{innerContent}</CustomFrame>;
  }

  return (
    <Suspense fallback={<div className="contents">{innerContent}</div>}>
      <LazyDesktopShellFrame {...frameProps}>{innerContent}</LazyDesktopShellFrame>
    </Suspense>
  );
}
