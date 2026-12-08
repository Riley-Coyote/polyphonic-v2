import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, PanelLeft } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useViewTabStore } from '@/stores/viewTabStore';
import {
  SHELL_FRAME_EDGE,
  SHELL_FRAME_PLACES_WIDTH,
  SHELL_FRAME_RAIL_WIDTH,
  formatShortcut,
  useShellStore,
} from '@/stores/shellStore';

function fallbackTitleForRoute(
  pathname: string,
  tabs: { memoryTab: string; mnemosMode: string; mindTab: string; profileTab: string },
): { parent?: string; title: string } {
  if (pathname.startsWith('/chat')) return { title: 'Luca' };
  if (pathname.startsWith('/groups')) return { parent: 'Groups', title: 'Rooms' };
  if (pathname.startsWith('/projects')) return { title: 'Projects' };
  if (pathname.startsWith('/memory')) {
    if (tabs.mnemosMode === 'digest') return { parent: 'Memory', title: 'Daily digest' };
    const label = tabs.memoryTab === 'Graph' ? 'The mind' : tabs.memoryTab === 'Memories' ? 'At a glance' : tabs.memoryTab;
    return { parent: 'Memory', title: label };
  }
  if (pathname.startsWith('/notebook')) return { parent: 'Memory', title: 'Notebook' };
  if (pathname.startsWith('/journal')) return { parent: 'Memory', title: 'Journal' };
  if (pathname.startsWith('/mind')) {
    return { parent: 'Mind', title: tabs.mindTab };
  }
  if (pathname.startsWith('/import')) return { parent: 'Memory', title: 'Imports' };
  if (pathname.startsWith('/research')) return { title: 'The Deep Well' };
  if (pathname.startsWith('/workspace')) return { parent: 'Research', title: 'Workspace files' };
  if (pathname.startsWith('/checkpoints')) return { parent: 'Research', title: 'Checkpoints' };
  if (pathname === '/profile') return { parent: 'You', title: tabs.profileTab };
  if (pathname === '/settings/public-profile') return { parent: 'You', title: 'Public profile' };
  if (pathname.startsWith('/profile/identity')) return { parent: 'Agents', title: 'Identity' };
  if (pathname.startsWith('/profile/revisions')) return { parent: 'Agents', title: 'Revisions' };
  if (pathname.startsWith('/agents') || pathname.startsWith('/settings/agents')) {
    return { title: 'Agents' };
  }
  if (pathname.startsWith('/settings/general')) return { parent: 'Settings', title: 'General' };
  if (pathname.startsWith('/settings/models')) return { parent: 'Settings', title: 'Models & keys' };
  if (pathname.startsWith('/settings/appearance')) return { parent: 'Settings', title: 'Appearance' };
  if (pathname.startsWith('/settings/connected-apps')) return { parent: 'Settings', title: 'Connected apps' };
  if (pathname.startsWith('/settings/voice')) return { parent: 'Settings', title: 'Voice' };
  if (pathname.startsWith('/settings/local-runtime')) return { parent: 'Settings', title: 'Local runtime' };
  if (pathname.startsWith('/settings/portability')) return { parent: 'Settings', title: 'Portability' };
  if (pathname.startsWith('/settings/account')) return { parent: 'Settings', title: 'Account' };
  if (pathname.startsWith('/settings/skills') || pathname.startsWith('/profile/skills')) {
    return { parent: 'Settings', title: 'Skills & self-model' };
  }
  if (pathname.startsWith('/settings/routines') || pathname.startsWith('/profile/schedule')) {
    return { parent: 'Settings', title: 'Routines' };
  }
  if (pathname.startsWith('/settings/cron-health')) return { parent: 'Settings', title: 'Cron health' };
  if (pathname.startsWith('/settings/help')) return { parent: 'Settings', title: 'Guide & help' };
  if (pathname.startsWith('/canvas')) return { parent: 'Canvas', title: 'Artifact' };
  return { title: 'Polyphonic' };
}

export function ShellLip() {
  const location = useLocation();
  const navigate = useNavigate();
  const railOpen = useSidebarStore((s) => s.visible);
  const toggleRail = useSidebarStore((s) => s.toggle);

  const lip = useShellStore((s) => s.lip);
  const rightCardWidth = useShellStore((s) => s.rightCardWidth);
  const historyIndex = useShellStore((s) => s.historyIndex);
  const historyLen = useShellStore((s) => s.historyEntries.length);
  const stepHistory = useShellStore((s) => s.stepHistory);
  const split = useShellStore((s) => s.split);

  const memoryTab = useViewTabStore((s) => s.memoryTab);
  const mnemosMode = useViewTabStore((s) => s.mnemosMode);
  const mindTab = useViewTabStore((s) => s.mindTab);
  const profileTab = useViewTabStore((s) => s.profileTab);

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex >= 0 && historyIndex < historyLen - 1;

  const fallback = useMemo(
    () => fallbackTitleForRoute(location.pathname, { memoryTab, mnemosMode, mindTab, profileTab }),
    [location.pathname, memoryTab, mnemosMode, mindTab, profileTab],
  );

  const cardLeft = SHELL_FRAME_PLACES_WIDTH + (railOpen ? SHELL_FRAME_RAIL_WIDTH : 0);
  const cardRight = SHELL_FRAME_EDGE + (rightCardWidth > 0 ? rightCardWidth + 4 : 0);

  const isSplitRoute =
    split.enabled
    && (location.pathname.startsWith('/chat') || location.pathname.startsWith('/groups'));

  const showingSecondaryTitle =
    isSplitRoute && split.focusedPane === 'secondary';

  const focusedSpanStyle = isSplitRoute
    ? split.focusedPane === 'primary'
      ? { left: '0%', width: `${(split.ratio * 100).toFixed(2)}%` }
      : { left: `${(split.ratio * 100).toFixed(2)}%`, width: `${((1 - split.ratio) * 100).toFixed(2)}%` }
    : undefined;

  const titleParent = showingSecondaryTitle
    ? (split.secondaryKind === 'group' ? 'Group' : 'Split')
    : (lip.parent ?? (!lip.title && !lip.centerNode ? fallback.parent : undefined));
  const titleText = showingSecondaryTitle
    ? split.secondaryTitle
    : (lip.title ?? fallback.title);

  const toggleShortcut = formatShortcut('⌘\\', 'Ctrl+\\');
  const backShortcut = formatShortcut('⌘[', 'Alt+←');
  const fwdShortcut = formatShortcut('⌘]', 'Alt+→');

  return (
    <header
      className="luca-lip"
      data-lights="none"
      data-rail-open={railOpen ? 'true' : 'false'}
      aria-label="Workspace navigation bar"
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="luca-lip-button luca-lip-toggle"
            aria-label={railOpen ? 'Hide sidebar' : 'Show sidebar'}
            aria-pressed={railOpen}
            onClick={toggleRail}
            data-testid="shell-lip-toggle"
          >
            <PanelLeft />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {railOpen ? 'Hide sidebar' : 'Show sidebar'} {toggleShortcut}
        </TooltipContent>
      </Tooltip>

      <div
        className="luca-lip-card"
        style={{
          ['--card-left' as string]: `${cardLeft}px`,
          ['--card-right' as string]: `${cardRight}px`,
        }}
      >
        <div className="luca-lip-history">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-lip-button"
                aria-label="Go back"
                disabled={!canGoBack}
                onClick={() => {
                  if (!canGoBack) return;
                  stepHistory(-1);
                  navigate(-1);
                }}
              >
                <ChevronLeft />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Back {backShortcut}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-lip-button"
                aria-label="Go forward"
                disabled={!canGoForward}
                onClick={() => {
                  if (!canGoForward) return;
                  stepHistory(1);
                  navigate(1);
                }}
              >
                <ChevronRight />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Forward {fwdShortcut}</TooltipContent>
          </Tooltip>
        </div>

        <div
          className="luca-lip-pane-span"
          style={focusedSpanStyle}
        >
          <div className="luca-lip-name">
            {!showingSecondaryTitle && lip.centerNode ? (
              lip.centerNode
            ) : (
              <>
                {titleParent ? (
                  <>
                    <span className="luca-lip-name__parent">{titleParent}</span>
                    <span className="luca-lip-name__sep" aria-hidden="true">/</span>
                  </>
                ) : null}
                <span className="luca-lip-name__text">{titleText}</span>
              </>
            )}
          </div>

          {(lip.presenceNode || lip.actionsNode) ? (
            <div className="luca-lip-actions">
              {lip.presenceNode}
              {lip.actionsNode}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
