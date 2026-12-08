import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bot,
  Globe,
  HelpCircle,
  History,
  LogOut,
  MessageSquareText,
  MessagesSquare,
  Moon,
  NotebookText,
  Search,
  Settings,
  Sparkles,
  Sun,
  Upload,
  User,
  UserCog,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAuthStore } from '@/stores/authStore';
import { usePaletteStore } from '@/stores/paletteStore';
import { useDrawerStore } from '@/stores/drawerStore';
import { useNotificationStore, selectPendingInitiationsCount } from '@/stores/notificationStore';
import { useMemoryCandidatesStore } from '@/stores/memoryCandidatesStore';
import { useThemeStore } from '@/stores/themeStore';
import { useInterfaceModeStore } from '@/stores/interfaceModeStore';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { usePortraitGateStore } from '@/stores/portraitGateStore';
import { formatShortcut, resolveShellPlace, type ShellPlaceId } from '@/stores/shellStore';
import { prefetchRoute } from '@/lib/routePrefetch';
import { INTERFACE_MODE_LABELS, type InterfaceMode } from '@/lib/interfaceMode';
import { ShellMarksLayer } from './ShellMarks';

interface PlaceDef {
  id: ShellPlaceId;
  label: string;
  path: string;
  icon: React.ComponentType;
  guideId: string;
  shortcut?: string;
}

const PRIMARY_PLACES: PlaceDef[] = [
  { id: 'chats', label: 'Chats', path: '/chat', icon: MessagesSquare, guideId: 'rail-chat' },
  { id: 'agents', label: 'Agents', path: '/agents', icon: Bot, guideId: 'rail-agents' },
  { id: 'memory', label: 'Memory', path: '/memory', icon: NotebookText, guideId: 'rail-memory' },
];

const PROFILE_PLACE: PlaceDef = {
  id: 'profile',
  label: 'You',
  path: '/profile',
  icon: User,
  guideId: 'rail-profile',
};

export function ShellPlaces() {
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

  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const frame = useThemeStore((s) => s.frame);
  const toggleAppearance = useThemeStore((s) => s.toggleAppearance);
  const setFrame = useThemeStore((s) => s.setFrame);

  const interfaceMode = useInterfaceModeStore((s) => s.mode);
  const setInterfaceMode = useInterfaceModeStore((s) => s.setMode);
  const railOpen = useSidebarStore((s) => s.visible);
  const setRailOpen = useSidebarStore((s) => s.setVisible);
  const setShellVersion = useShellVersionStore((s) => s.setVersion);
  const portraitUnlocked = usePortraitGateStore((s) => s.unlocked);

  const visiblePlaces = portraitUnlocked
    ? [...PRIMARY_PLACES, PROFILE_PLACE]
    : PRIMARY_PLACES;

  const activePlace = resolveShellPlace(location.pathname);
  const activityOpen = activeDrawer === 'notifications' || activeDrawer === 'activity-timeline';
  const markMaterial = frame === 'glass' ? 'card' : 'plate';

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
    navigate(place.path);
  };

  return (
    <nav className="luca-places" aria-label="Primary places">
      <ShellMarksLayer
        selector=".luca-place[data-current='true']"
        pieceClassName="luca-mark luca-mark--place"
        material={markMaterial}
        watchKey={`${activePlace}:${frame}:${resolvedDark}:${portraitUnlocked}`}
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
              <Search />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Search {searchShortcut}</TooltipContent>
        </Tooltip>
      </div>

      {/* Center: core primary places (You unlocks once portrait data threshold is met) */}
      <div className="luca-places-group">
        {visiblePlaces.map((place) => {
          const Icon = place.icon;
          const current = activePlace === place.id;
          const badge = place.id === 'memory' && candidateCount > 0 ? candidateCount : 0;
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
                  onPointerEnter={() => prefetchRoute(place.path)}
                  onFocus={() => prefetchRoute(place.path)}
                >
                  <Icon />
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
              <Activity />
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
              onClick={() => navigate('/settings/appearance')}
              onPointerEnter={() => prefetchRoute('/settings/general')}
            >
              <Settings />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Settings {settingsShortcut}</TooltipContent>
        </Tooltip>

        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="luca-shell-avatar"
              aria-label="Account menu"
              data-testid="shell-avatar-button"
            >
              {initial}
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="right"
            align="end"
            sideOffset={10}
            className="luca-avatar-menu p-1.5 border-0"
          >
            <div className="luca-avatar-menu__head">
              <div className="luca-avatar-menu__email">
                {user?.email || 'Guest preview'}
              </div>
              <div className="luca-avatar-menu__sub">
                {resolvedDark ? 'Black' : 'Paper'} · {frame === 'glass' ? 'Glass frame' : 'Solid frame'}
              </div>
            </div>

            <button
              type="button"
              className="luca-avatar-menu__item"
              onClick={() => {
                toggleAppearance();
              }}
            >
              {resolvedDark ? <Sun size={15} strokeWidth={1.7} /> : <Moon size={15} strokeWidth={1.7} />}
              <span>Switch to {resolvedDark ? 'Paper (light)' : 'Black (dark)'}</span>
            </button>

            <button
              type="button"
              className="luca-avatar-menu__item"
              onClick={() => {
                setFrame(frame === 'glass' ? 'solid' : 'glass');
              }}
            >
              <Sparkles size={15} strokeWidth={1.7} />
              <span>{frame === 'glass' ? 'Use solid frame' : 'Use glass backdrop'}</span>
            </button>

            <div className="luca-avatar-menu__sep" />

            <div
              style={{
                padding: '3px 9px 2px',
                fontFamily: 'var(--font-mono-shell)',
                fontSize: '0.625rem',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: 'hsl(var(--mn-ink-ghost))',
              }}
            >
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
              className="luca-avatar-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate('/settings/account');
              }}
            >
              <UserCog size={15} strokeWidth={1.7} />
              <span>Account</span>
            </button>

            <button
              type="button"
              className="luca-avatar-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate('/settings/public-profile');
              }}
            >
              <Globe size={15} strokeWidth={1.7} />
              <span>Public profile</span>
            </button>

            <button
              type="button"
              className="luca-avatar-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate('/import');
              }}
            >
              <Upload size={15} strokeWidth={1.7} />
              <span>Import memories</span>
            </button>

            {portraitUnlocked ? (
              <button
                type="button"
                className="luca-avatar-menu__item"
                onClick={() => {
                  setMenuOpen(false);
                  navigate('/profile');
                }}
              >
                <User size={15} strokeWidth={1.7} />
                <span>Your portrait</span>
              </button>
            ) : null}

            <button
              type="button"
              className="luca-avatar-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate('/link-imessage');
              }}
            >
              <MessageSquareText size={15} strokeWidth={1.7} />
              <span>Link iMessage minds</span>
            </button>

            <button
              type="button"
              className="luca-avatar-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate('/settings/help');
              }}
            >
              <HelpCircle size={15} strokeWidth={1.7} />
              <span>Guide & help</span>
            </button>

            <button
              type="button"
              className="luca-avatar-menu__item"
              data-testid="shell-switch-classic"
              onClick={() => {
                setMenuOpen(false);
                void setShellVersion('classic');
              }}
            >
              <History size={15} strokeWidth={1.7} />
              <span>Switch to Classic</span>
            </button>

            {user ? (
              <>
                <div className="luca-avatar-menu__sep" />
                <button
                  type="button"
                  className="luca-avatar-menu__item"
                  data-danger="true"
                  onClick={() => {
                    setMenuOpen(false);
                    void signOut();
                    navigate('/');
                  }}
                >
                  <LogOut size={15} strokeWidth={1.7} />
                  <span>Sign out</span>
                </button>
              </>
            ) : null}
          </PopoverContent>
        </Popover>
      </div>
    </nav>
  );
}
