import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  PanelLeft,
  X,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import PolyphonicMark from '@/components/PolyphonicMark';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useViewTabStore } from '@/stores/viewTabStore';
import { useThreadStore } from '@/stores/threadStore';
import { useGroupRoomStore } from '@/stores/groupRoomStore';
import {
  SHELL_FRAME_EDGE,
  SHELL_FRAME_PLACES_WIDTH,
  type LipOverride,
  formatShortcut,
  useShellStore,
} from '@/stores/shellStore';

export function fallbackTitleForRoute(
  pathname: string,
  tabs: { memoryTab: string; mnemosMode: string; mindTab: string; profileTab: string },
): { parent?: string; title: string } {
  if (pathname.startsWith('/chat')) return { title: 'Luca' };
  if (pathname === '/mail' || pathname.startsWith('/mail/')) return { title: 'Mail' };
  if (pathname.startsWith('/groups')) return { parent: 'Groups', title: 'Rooms' };
  if (pathname.startsWith('/projects')) return { title: 'Projects' };
  if (pathname.startsWith('/memory') || pathname.startsWith('/notebook') || pathname.startsWith('/journal') || pathname.startsWith('/mind') || pathname.startsWith('/import')) {
    return { title: 'Mnemos' };
  }
  if (
    pathname.startsWith('/commons')
    || pathname.startsWith('/u/')
    || pathname.startsWith('/@')
  ) {
    return { title: 'Commons' };
  }
  if (pathname.startsWith('/research')) return { title: 'The Deep Well' };
  if (pathname.startsWith('/workspace')) return { title: 'Workspace files' };
  if (pathname.startsWith('/checkpoints')) return { title: 'Checkpoints' };
  if (pathname === '/profile') return { parent: 'You', title: tabs.profileTab };
  if (pathname === '/settings/public-profile') return { parent: 'Settings', title: 'Public profile' };
  if (pathname.startsWith('/profile/identity')) return { parent: 'Agents', title: 'Identity' };
  if (pathname.startsWith('/profile/revisions')) return { parent: 'Agents', title: 'Revisions' };
  if (pathname.startsWith('/imessage')) return { title: 'iMessage' };
  if (pathname === '/settings/agents') return { parent: 'Settings', title: 'Agents' };
  if (pathname.startsWith('/agents') || pathname.startsWith('/settings/agents/')) {
    return { title: 'Agents' };
  }
  if (pathname.startsWith('/settings/account')) return { parent: 'Settings', title: 'Account' };
  if (pathname.startsWith('/settings/portability')) return { parent: 'Settings', title: 'Import & export' };
  if (pathname.startsWith('/settings/appearance')) return { parent: 'Settings', title: 'Appearance' };
  if (pathname.startsWith('/settings/general')) return { parent: 'Settings', title: 'General' };
  if (pathname.startsWith('/settings/voice')) return { parent: 'Settings', title: 'Voice' };
  if (pathname.startsWith('/settings/models')) return { parent: 'Settings', title: 'Models & keys' };
  if (pathname.startsWith('/settings/connected-apps')) return { parent: 'Settings', title: 'Connected apps' };
  if (pathname.startsWith('/settings/mail')) return { parent: 'Settings', title: 'Agent Mail' };
  if (pathname.startsWith('/settings/skills') || pathname.startsWith('/profile/skills')) {
    return { parent: 'Settings', title: 'Self-model & skills' };
  }
  if (pathname.startsWith('/settings/routines') || pathname.startsWith('/profile/schedule')) {
    return { parent: 'Settings', title: 'Routines' };
  }
  if (pathname.startsWith('/settings/local-runtime')) return { parent: 'Settings', title: 'Local runtime' };
  if (pathname.startsWith('/settings/cron-health')) return { parent: 'Settings', title: 'Background checks' };
  if (pathname.startsWith('/settings/help')) return { parent: 'Settings', title: 'Guide & help' };
  if (pathname.startsWith('/settings/')) return { title: 'Settings' };
  if (pathname.startsWith('/canvas')) return { parent: 'Canvas', title: 'Artifact' };
  return { title: 'Polyphonic' };
}

export function ShellLip({ override }: { override?: LipOverride }) {
  const location = useLocation();
  const navigate = useNavigate();
  const railOpen = useSidebarStore((s) => s.visible);
  const toggleRail = useSidebarStore((s) => s.toggle);

  const storedLip = useShellStore((s) => s.lip);
  const lip = override ?? storedLip;
  const rightCardWidth = useShellStore((s) => s.rightCardWidth);
  const historyIndex = useShellStore((s) => s.historyIndex);
  const historyLen = useShellStore((s) => s.historyEntries.length);
  const stepHistory = useShellStore((s) => s.stepHistory);
  const split = useShellStore((s) => s.split);
  const openInSecondaryPane = useShellStore((s) => s.openInSecondaryPane);
  const closeSplit = useShellStore((s) => s.closeSplit);
  const setSplitFocused = useShellStore((s) => s.setSplitFocused);

  const threads = useThreadStore((s) => s.threads);
  const setCurrentThread = useThreadStore((s) => s.setCurrentThread);
  const rooms = useGroupRoomStore((s) => s.rooms);

  const memoryTab = useViewTabStore((s) => s.memoryTab);
  const mnemosMode = useViewTabStore((s) => s.mnemosMode);
  const mindTab = useViewTabStore((s) => s.mindTab);
  const profileTab = useViewTabStore((s) => s.profileTab);

  const historyRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [nameRoom, setNameRoom] = useState(100);

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex >= 0 && historyIndex < historyLen - 1;

  const fallback = useMemo(
    () => fallbackTitleForRoute(location.pathname, { memoryTab, mnemosMode, mindTab, profileTab }),
    [location.pathname, memoryTab, mnemosMode, mindTab, profileTab],
  );

  const cardLeft = railOpen
    ? `calc(${SHELL_FRAME_PLACES_WIDTH}px + var(--luca-frame-rail))`
    : `${SHELL_FRAME_PLACES_WIDTH}px`;
  const cardRight = SHELL_FRAME_EDGE + (rightCardWidth > 0 ? rightCardWidth + 4 : 0);

  // Publish active card right inset for shared shadow layer and corner FAB @container clearance.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--luca-frame-card-right', `${cardRight}px`);
    return () => {
      root.style.removeProperty('--luca-frame-card-right');
    };
  }, [cardRight]);

  const isSplitRoute =
    split.enabled
    && (location.pathname.startsWith('/chat') || location.pathname.startsWith('/groups'));

  const showingSecondaryTitle =
    isSplitRoute && split.focusedPane === 'secondary';

  // Measure left (history + collapsed toggle) and right (actions) slots so centered title clears both cleanly.
  // In split mode `.luca-lip-actions` renders on the far right outside `.luca-lip-pane-span`, so the primary
  // (left) half-pane only needs to clear history controls while the secondary (right) half-pane only clears actions.
  useEffect(() => {
    const measure = () => {
      const leftWidth = showingSecondaryTitle
        ? 0
        : (historyRef.current?.getBoundingClientRect().width ?? 0) + (railOpen ? 0 : 32);
      const rightWidth = isSplitRoute && !showingSecondaryTitle
        ? 0
        : (actionsRef.current?.getBoundingClientRect().width ?? 0);
      const slotWidth = Math.max(leftWidth, rightWidth);
      const minRoom = isSplitRoute ? 40 : 100;
      const pad = isSplitRoute ? 12 : 20;
      const nextRoom = Math.max(minRoom, Math.ceil(slotWidth + pad));
      setNameRoom((prev) => (prev === nextRoom ? prev : nextRoom));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (historyRef.current) ro.observe(historyRef.current);
    if (actionsRef.current) ro.observe(actionsRef.current);
    return () => ro.disconnect();
  }, [railOpen, isSplitRoute, showingSecondaryTitle, lip.presenceNode, lip.actionsNode, split.secondaryKind, split.secondaryId]);

  const handleOpenSecondaryFull = useCallback(() => {
    if (split.secondaryKind === 'thread' && split.secondaryId) {
      navigate(`/chat/${split.secondaryId}`);
      setSplitFocused('primary');
    } else if (split.secondaryKind === 'group' && split.secondaryId) {
      navigate(`/groups/${split.secondaryId}`);
      setSplitFocused('primary');
    }
  }, [split.secondaryKind, split.secondaryId, navigate, setSplitFocused]);

  const handleSwapPanes = useCallback(() => {
    if (!split.secondaryId || split.secondaryKind === 'picker') return;
    const prevSecKind = split.secondaryKind;
    const prevSecId = split.secondaryId;

    let nextSecKind: 'picker' | 'thread' | 'group' = 'picker';
    let nextSecId: string | null = null;
    let nextSecTitle = 'Choose a conversation';

    if (location.pathname.startsWith('/chat/')) {
      const id = location.pathname.slice('/chat/'.length).split('/')[0];
      if (id) {
        nextSecKind = 'thread';
        nextSecId = id;
        nextSecTitle = threads.find((t) => t.id === id)?.title?.trim() || lip.title || 'Conversation';
      }
    } else if (location.pathname.startsWith('/groups/')) {
      const id = location.pathname.slice('/groups/'.length).split('/')[0];
      if (id) {
        nextSecKind = 'group';
        nextSecId = id;
        nextSecTitle = rooms.find((r) => r.id === id)?.title?.trim() || lip.title || 'Group room';
      }
    }

    openInSecondaryPane(nextSecKind, nextSecId, nextSecTitle);
    setSplitFocused('primary');
    if (prevSecKind === 'thread') navigate(`/chat/${prevSecId}`);
    else if (prevSecKind === 'group') navigate(`/groups/${prevSecId}`);
  }, [split.secondaryId, split.secondaryKind, location.pathname, threads, rooms, lip.title, openInSecondaryPane, setSplitFocused, navigate]);

  const focusedSpanStyle: React.CSSProperties = {
    ...(isSplitRoute
      ? split.focusedPane === 'primary'
        ? { left: '0%', width: `${(split.ratio * 100).toFixed(2)}%` }
        : { left: `${(split.ratio * 100).toFixed(2)}%`, width: `${((1 - split.ratio) * 100).toFixed(2)}%` }
      : {}),
    ['--lip-name-room' as string]: `${nameRoom}px`,
  };

  const titleParent = showingSecondaryTitle
    ? (split.secondaryKind === 'group' ? 'Group' : undefined)
    : (lip.parent ?? (!lip.title && !lip.centerNode ? fallback.parent : undefined));
  const titleText = showingSecondaryTitle
    ? split.secondaryTitle
    : (lip.title ?? fallback.title);

  const toggleShortcut = formatShortcut('⌘\\', 'Ctrl+\\');
  const backShortcut = formatShortcut('⌘[', 'Alt+←');
  const fwdShortcut = formatShortcut('⌘]', 'Alt+→');

  const hasActions = showingSecondaryTitle || Boolean(lip.presenceNode || lip.actionsNode);
  const useHeadingTag =
    Boolean(titleText || (!showingSecondaryTitle && lip.centerNode))
    && (
      location.pathname.startsWith('/chat/')
      || location.pathname.startsWith('/groups')
      || location.pathname.startsWith('/canvas')
    );
  const TitleTag = useHeadingTag ? 'h1' : 'div';

  const actionsContent = hasActions ? (
    <div ref={actionsRef} className="luca-lip-actions">
      {showingSecondaryTitle ? (
        <>
          {split.secondaryKind !== 'picker' && split.secondaryId ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="luca-lip-button"
                    aria-label="Swap split panes"
                    onClick={handleSwapPanes}
                  >
                    <ArrowLeftRight aria-hidden="true" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">Swap panes</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="luca-lip-button"
                    aria-label="Switch split conversation"
                    onClick={() => openInSecondaryPane('picker', null, 'Choose a conversation')}
                  >
                    <MessageSquare aria-hidden="true" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">Switch conversation</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="luca-lip-button"
                    aria-label="Open as main view"
                    onClick={handleOpenSecondaryFull}
                  >
                    <ArrowUpRight aria-hidden="true" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">Open as main view</TooltipContent>
              </Tooltip>
            </>
          ) : null}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-lip-button"
                aria-label="Close split pane"
                onClick={closeSplit}
              >
                <X aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Close split pane</TooltipContent>
          </Tooltip>
        </>
      ) : (
        <>
          {lip.presenceNode}
          {lip.actionsNode}
        </>
      )}
    </div>
  ) : null;

  return (
    <header
      className="luca-lip"
      data-lights="none"
      data-rail-open={railOpen ? 'true' : 'false'}
      style={{ ['--card-left' as string]: cardLeft }}
      aria-label="Workspace navigation bar"
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="luca-lip-brand"
            aria-label="Polyphonic — New chat"
            onClick={() => {
              setCurrentThread(null);
              navigate('/chat');
            }}
            data-testid="shell-lip-brand"
          >
            <PolyphonicMark size={20} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Polyphonic · New chat</TooltipContent>
      </Tooltip>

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
            <PanelLeft aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          Toggle sidebar {toggleShortcut}
        </TooltipContent>
      </Tooltip>

      <div
        className="luca-lip-card"
        style={{
          ['--card-left' as string]: cardLeft,
          ['--card-right' as string]: `${cardRight}px`,
        }}
      >
        <div ref={historyRef} className="luca-lip-history">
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
                <ChevronLeft aria-hidden="true" />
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
                <ChevronRight aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Forward {fwdShortcut}</TooltipContent>
          </Tooltip>
        </div>

        <div
          className="luca-lip-pane-span"
          style={focusedSpanStyle}
        >
          <TitleTag className="luca-lip-name">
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
          </TitleTag>
          {!isSplitRoute ? actionsContent : null}
        </div>
        {isSplitRoute ? actionsContent : null}
      </div>
    </header>
  );
}
