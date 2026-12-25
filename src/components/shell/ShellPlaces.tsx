import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { extractAuthUserAvatarUrl } from '@/lib/defaultAvatar';
import {
  Activity,
  Bot,
  Compass,
  Globe,
  HelpCircle,
  History,
  LogOut,
  Mail,
  MessagesSquare,
  Moon,
  NotebookText,
  Search,
  Settings,
  Sun,
  Upload,
  User,
  UserCog,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAuthStore } from '@/stores/authStore';
import { isAnonymousUser } from '@/lib/accessTier';
import { usePaletteStore } from '@/stores/paletteStore';
import { useDrawerStore } from '@/stores/drawerStore';
import { useNotificationStore, selectPendingInitiationsCount } from '@/stores/notificationStore';
import { useMemoryCandidatesStore } from '@/stores/memoryCandidatesStore';
import { useCommonsBadgeStore } from '@/lib/commonsBadgeStore';
import { selectMailAttentionCount, useMailClientStore } from '@/stores/mailClientStore';
import { useThemeStore } from '@/stores/themeStore';
import { useInterfaceModeStore } from '@/stores/interfaceModeStore';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { usePortraitGateStore } from '@/stores/portraitGateStore';
import { formatShortcut, resolveShellPlace, type ShellPlaceId } from '@/stores/shellStore';
import { prefetchRoute } from '@/lib/routePrefetch';
import { INTERFACE_MODE_LABELS, type InterfaceMode } from '@/lib/interfaceMode';
import { ShellMarksLayer } from './ShellMarks';
import { usePlaceNavigation } from './usePlaceNavigation';

interface PlaceDef {
  id: ShellPlaceId;
  label: string;
  path: string;
  icon: React.ComponentType<{ 'aria-hidden'?: React.AriaAttributes['aria-hidden'] }>;
  guideId: string;
  shortcut?: string;
}

const PRIMARY_PLACES: PlaceDef[] = [
  { id: 'chats', label: 'Chats', path: '/chat', icon: MessagesSquare, guideId: 'rail-chat' },
  { id: 'agents', label: 'Agents', path: '/agents', icon: Bot, guideId: 'rail-agents' },
  { id: 'mail', label: 'Mail', path: '/mail', icon: Mail, guideId: 'rail-mail' },
  { id: 'memory', label: 'Memory', path: '/memory', icon: NotebookText, guideId: 'rail-memory' },
  { id: 'commons', label: 'Commons', path: '/commons', icon: Compass, guideId: 'rail-commons' },
];

const PROFILE_PLACE: PlaceDef = {
  id: 'profile',
  label: 'You',
  path: '/profile',
  icon: User,
  guideId: 'rail-profile',
};

/** The offline workspace uses normal routing with an example identity. */
export interface ShellNavigation {
  scope: string;
  account: React.ReactNode;
}

export function ShellPlaces({ navigation }: { navigation?: ShellNavigation }) {
  const visit = usePlaceNavigation(navigation?.scope);
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const setPaletteOpen = usePaletteStore((s) => s.setOpen);
  const activeDrawer = useDrawerStore((s) => s.active);
  const openDrawer = useDrawerStore((s) => s.open);
  const closeDrawer = useDrawerStore((s) => s.close);
  const pendingNotifications = useNotificationStore(selectPendingInitiationsCount);
  const candidateCount = useMemoryCandidatesStore((s) => s.items.length);
  const commonsPendingCount = useCommonsBadgeStore((s) => s.pendingCount);
  const badgeAvatarUrl = useCommonsBadgeStore((s) => s.avatarUrl);
  const badgeAvatarCleared = useCommonsBadgeStore((s) => s.avatarCleared);
  const hydrateCommonsBadge = useCommonsBadgeStore((s) => s.hydrateFromStorage);
  const mailAttentionCount = useMailClientStore(selectMailAttentionCount);
  const mailLoaded = useMailClientStore((s) => s.loaded);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    hydrateCommonsBadge(user?.id ?? null);
  }, [hydrateCommonsBadge, user?.id]);

  // Quietly hydrate mailbox counts once after sign-in using a lazy import
  // so the Mail rail badge dot appears without adding to the eager bundle.
  useEffect(() => {
    if (!user?.id || isAnonymousUser(user) || mailLoaded || navigation) return;
    let active = true;
    void import('@/features/mind-mail/api')
      .then(({ mindMailApi }) => mindMailApi.listMailboxes())
      .then((res) => {
        if (!active) return;
        useMailClientStore
          .getState()
          .setMailboxes(Array.isArray(res.mailboxes) ? res.mailboxes : [], res.worker_configured);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user, mailLoaded, navigation]);
  const [avatarFailedUrl, setAvatarFailedUrl] = useState<string | null>(null);
  const avatarUrl = badgeAvatarCleared
    ? null
    : (badgeAvatarUrl || extractAuthUserAvatarUrl(user?.user_metadata));

  const handleAccountMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const container = accountMenuRef.current;
    if (!container) return;
    const target = e.target as HTMLElement | null;

    // Horizontal arrows navigate inside the Depth segmented control.
    const segGroup = target?.closest<HTMLElement>('.luca-avatar-menu__seg');
    if (segGroup && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const segButtons = Array.from(segGroup.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      const segIdx = target ? segButtons.indexOf(target as HTMLButtonElement) : -1;
      if (segIdx !== -1 && segButtons.length > 0) {
        e.preventDefault();
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        segButtons[(segIdx + delta + segButtons.length) % segButtons.length]?.focus();
      }
      return;
    }

    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const focusables = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button.luca-avatar-menu__item:not(:disabled), .luca-avatar-menu__seg button[aria-pressed="true"]:not(:disabled)',
      ),
    );
    if (focusables.length === 0) return;

    // If focus sits on a non-pressed segment button, treat the segment row as the current stop.
    const currentStop =
      segGroup
        ? focusables.find((el) => segGroup.contains(el)) ?? null
        : (target as HTMLButtonElement | null);
    const idx = currentStop ? focusables.indexOf(currentStop) : -1;

    e.preventDefault();
    if (e.key === 'Home') {
      focusables[0]?.focus();
      return;
    }
    if (e.key === 'End') {
      focusables[focusables.length - 1]?.focus();
      return;
    }
    const delta = e.key === 'ArrowDown' ? 1 : -1;
    const nextIdx = idx === -1 ? (delta > 0 ? 0 : focusables.length - 1) : (idx + delta + focusables.length) % focusables.length;
    focusables[nextIdx]?.focus();
  };

  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const toggleAppearance = useThemeStore((s) => s.toggleAppearance);

  const interfaceMode = useInterfaceModeStore((s) => s.mode);
  const setInterfaceMode = useInterfaceModeStore((s) => s.setMode);
  const railOpen = useSidebarStore((s) => s.visible);
  const setRailOpen = useSidebarStore((s) => s.setVisible);
  const setShellVersion = useShellVersionStore((s) => s.setVersion);
  const portraitUnlocked = usePortraitGateStore((s) => s.unlocked);

  const visiblePlaces = portraitUnlocked || navigation
    ? [...PRIMARY_PLACES, PROFILE_PLACE]
    : PRIMARY_PLACES;

  const activePlace = resolveShellPlace(location.pathname);
  const activityOpen = activeDrawer === 'notifications' || activeDrawer === 'activity-timeline';
  const markMaterial = 'plate';

  const initial = (
    user?.user_metadata?.full_name?.[0]
    || user?.user_metadata?.name?.[0]
    || user?.email?.[0]
    || 'P'
  ).toUpperCase();

  const searchShortcut = formatShortcut('⌘K', 'Ctrl+K');
  const settingsShortcut = formatShortcut('⌘,', 'Ctrl+,');

  const handlePlaceClick = (place: PlaceDef) => {
    if (activePlace === place.id) {
      // Clicking the active place toggles the context rail open if it was closed.
      if (!railOpen) setRailOpen(true);
      return;
    }
    visit(place.path);
  };

  return (
    <nav className="luca-places" aria-label="Primary places">
      <ShellMarksLayer
        selector=".luca-place[data-current='true']"
        pieceClassName="luca-mark luca-mark--place"
        material={markMaterial}
        watchKey={`${activePlace}:${resolvedDark}:${portraitUnlocked}`}
      />

      {/* Top: global Search */}
      <div className="luca-places-group">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="luca-place"
              aria-label="Search"
              onClick={() => setPaletteOpen(true)}
              data-testid="shell-place-search"
            >
              <Search aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Search {searchShortcut}</TooltipContent>
        </Tooltip>
      </div>

      <div className="luca-places-sep" aria-hidden="true" />

      {/* Center: core primary places (You unlocks once portrait data threshold is met) */}
      <div className="luca-places-group">
        {visiblePlaces.map((place) => {
          const Icon = place.icon;
          const current = activePlace === place.id;
          const badge =
            place.id === 'memory' && candidateCount > 0
              ? candidateCount
              : place.id === 'commons' && commonsPendingCount > 0
                ? commonsPendingCount
                : place.id === 'mail' && mailAttentionCount > 0
                  ? mailAttentionCount
                  : 0;
          return (
            <Tooltip key={place.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="luca-place"
                  data-mark-id={place.id}
                  data-current={current ? 'true' : undefined}
                  data-guide-id={place.guideId}
                  data-testid={`shell-place-${place.id}`}
                  aria-current={current ? 'page' : undefined}
                  aria-label={badge > 0 ? `${place.label}, ${badge} pending` : place.label}
                  onClick={() => handlePlaceClick(place)}
                  onPointerEnter={navigation ? undefined : () => prefetchRoute(place.path)}
                  onFocus={navigation ? undefined : () => prefetchRoute(place.path)}
                >
                  <Icon aria-hidden="true" />
                  {badge > 0 ? (
                    <span className="luca-place-dot" aria-hidden="true" />
                  ) : null}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {place.shortcut ? `${place.label} ${place.shortcut}` : place.label}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>

      {/* Bottom utilities: Activity, Settings, Account Avatar */}
      <div className="luca-places-end">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="luca-place"
              aria-label={
                pendingNotifications > 0
                  ? `Activity, ${pendingNotifications} waiting`
                  : 'Activity'
              }
              aria-expanded={activityOpen}
              data-testid="shell-place-activity"
              data-guide-id="rail-activity"
              onClick={() => {
                if (activityOpen) closeDrawer();
                else openDrawer('notifications');
              }}
            >
              <Activity aria-hidden="true" />
              {pendingNotifications > 0 ? (
                <span className="luca-place-dot" aria-hidden="true" />
              ) : null}
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">
            {pendingNotifications > 0 ? `Activity (${pendingNotifications})` : 'Activity'}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="luca-place"
              data-mark-id="settings"
              data-current={activePlace === 'settings' ? 'true' : undefined}
              data-testid="shell-place-settings"
              data-guide-id="rail-settings"
              aria-current={activePlace === 'settings' ? 'page' : undefined}
              aria-label="Settings"
              onClick={() => {
                if (activePlace === 'settings') {
                  if (!railOpen) setRailOpen(true);
                  return;
                }
                visit('/settings/appearance');
              }}
              onPointerEnter={navigation ? undefined : () => prefetchRoute('/settings/appearance')}
              onFocus={navigation ? undefined : () => prefetchRoute('/settings/appearance')}
            >
              <Settings aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Settings {settingsShortcut}</TooltipContent>
        </Tooltip>

        {navigation ? navigation.account : <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="luca-shell-avatar"
              aria-label="Account menu"
              data-testid="shell-avatar-button"
            >
              {avatarUrl && avatarFailedUrl !== avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt=""
                  className="luca-shell-avatar__img"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailedUrl(avatarUrl)}
                />
              ) : (
                initial
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent
            ref={accountMenuRef}
            side="right"
            align="end"
            sideOffset={10}
            className="luca-avatar-menu p-1.5 border-0"
            role="menu"
            aria-label="Account menu"
            onKeyDown={handleAccountMenuKeyDown}
          >
            <div className="luca-avatar-menu__head">
              <div className="luca-avatar-menu__email">
                {user?.email || 'Guest preview'}
              </div>
              <div className="luca-avatar-menu__sub">
                {resolvedDark ? 'Black' : 'Paper'}
              </div>
            </div>

            <button
              type="button"
              role="menuitem"
              className="luca-avatar-menu__item"
              onClick={() => {
                toggleAppearance();
              }}
            >
              {resolvedDark ? <Sun size={15} strokeWidth={1.7} aria-hidden="true" /> : <Moon size={15} strokeWidth={1.7} aria-hidden="true" />}
              <span>Switch to {resolvedDark ? 'Paper' : 'Black'}</span>
            </button>

            <div className="luca-avatar-menu__sep" />

            <div className="luca-avatar-menu__section">
              Depth
            </div>
            <div className="luca-avatar-menu__seg" role="group" aria-label="Interface depth">
              {(['companion', 'guided', 'studio'] as InterfaceMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={interfaceMode === m}
                    data-active={interfaceMode === m ? 'true' : undefined}
                    onClick={() => setInterfaceMode(m)}
                  >
                  {INTERFACE_MODE_LABELS[m]}
                </button>
              ))}
            </div>

            <div className="luca-avatar-menu__sep" />

            <button
              type="button"
              role="menuitem"
              className="luca-avatar-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate('/settings/account');
              }}
            >
              <UserCog size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Account & billing</span>
            </button>

            <button
              type="button"
              role="menuitem"
              className="luca-avatar-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate('/settings/public-profile');
              }}
            >
              <Globe size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Public profile</span>
            </button>

            <button
              type="button"
              role="menuitem"
              className="luca-avatar-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate('/import');
              }}
            >
              <Upload size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Import memories</span>
            </button>

            <button
              type="button"
              role="menuitem"
              className="luca-avatar-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate('/settings/help');
              }}
            >
              <HelpCircle size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Guide & help</span>
            </button>

            <button
              type="button"
              role="menuitem"
              className="luca-avatar-menu__item"
              data-testid="shell-switch-classic"
              onClick={() => {
                setMenuOpen(false);
                void setShellVersion('classic', { userId: user?.id });
              }}
            >
              <History size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Switch to Classic</span>
            </button>

            {user ? (
              <>
                <div className="luca-avatar-menu__sep" />
                <button
                  type="button"
                  role="menuitem"
                  className="luca-avatar-menu__item"
                  data-danger="true"
                  onClick={() => {
                    setMenuOpen(false);
                    void signOut();
                    navigate('/');
                  }}
                >
                  <LogOut size={15} strokeWidth={1.7} aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </>
            ) : null}
          </PopoverContent>
        </Popover>}
      </div>
    </nav>
  );
}
