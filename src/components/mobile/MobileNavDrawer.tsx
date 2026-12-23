import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Archive,
  Bot,
  Brain,
  ChevronDown,
  ChevronRight,
  Compass,
  FlaskConical,
  Folder,
  FolderCode,
  HelpCircle,
  MessageSquareText,
  MessagesSquare,
  Moon,
  NotebookPen,
  Plus,
  Search,
  Settings,
  Sun,
  User,
  X,
} from 'lucide-react';
import PolyphonicMark from '@/components/PolyphonicMark';
import { usePlaceNavigation } from '@/components/shell/usePlaceNavigation';
import { resolveThreadMindId } from '@/lib/railMindGrouping';
import { resolveModelMindDescriptor } from '@/lib/modelMinds';
import { useThemeStore } from '@/stores/themeStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { usePortraitGateStore } from '@/stores/portraitGateStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useAuthStore } from '@/stores/authStore';
import { useDrawerStore } from '@/stores/drawerStore';
import { useInterfaceModeStore } from '@/stores/interfaceModeStore';
import { useMobileShellStore } from '@/stores/mobileShellStore';
import { useNotificationStore, selectPendingInitiationsCount } from '@/stores/notificationStore';
import { useThreadStore, type Thread } from '@/stores/threadStore';
import { useProjectStore, sortProjects, threadsForProject } from '@/stores/projectStore';
import { groupThreadsByDate, type ThreadGroup } from '@/lib/threadGrouping';
import { shouldShowStudioNavigation } from '@/lib/interfaceMode';

/* Three regions: a pinned header, a scrolling conversation list, a pinned
   footer. The drawer IS the conversation list — with many chats, anything
   parked under it is unreachable, so the account and the app's own surfaces
   sit in a footer that never scrolls away.

   Memory, Mind and Journal are the *agent's* pages, so they live inside the
   agent dropdown next to "Switch agent" rather than in a tile grid: which
   memory you are looking at depends on whose it is. */
const STUDIO_AGENT_PAGES = [
  { label: 'Memory', path: '/memory', icon: Archive },
  { label: 'Mind', path: '/mind', icon: Brain },
  { label: 'Journal', path: '/journal', icon: NotebookPen },
];

// Companion + guided mirror the desktop Rail's reduced surface set. Notebook
// points at /notebook directly so the URL, row label and page header agree.
const SIMPLE_AGENT_PAGES = [
  { label: 'Notebook', path: '/notebook', icon: NotebookPen },
  { label: 'Memory', path: '/memory', icon: Archive },
  { label: 'Agents', path: '/agents', icon: Bot },
];

// One page of conversations. A phone list this long is already a scroll; the
// rest arrives on request rather than on open.
const THREAD_PAGE = 60;

// 1:1 horizontal pointer drag-to-close constants (iOS edge-drawer feel).
const DRAG_SLOP_PX = 8;
const RUBBER_BAND_FACTOR = 0.18;
const CLOSE_THRESHOLD_RATIO = 0.35;
const FLICK_VELOCITY_PX_MS = -0.5;
const VELOCITY_PROJECTION_MS = 180;
const VELOCITY_WINDOW_MS = 100;

interface DragSample {
  x: number;
  t: number;
}

interface DrawerDragState {
  pointerId: number;
  startX: number;
  startY: number;
  slopOffset: number;
  width: number;
  lockedAxis: 'none' | 'x' | 'y';
  active: boolean;
  offsetX: number;
  samples: DragSample[];
}

function isActiveRoute(pathname: string, path: string): boolean {
  if (path === '/agents' || path === '/settings/agents') {
    return pathname === '/agents' || pathname.startsWith('/agents/') || pathname.startsWith('/settings/agents');
  }
  if (path === '/settings') return pathname.startsWith('/settings');
  return pathname === path || pathname.startsWith(`${path}/`);
}

function filteredThreads(threads: Thread[], query: string): Thread[] {
  const q = query.trim().toLowerCase();
  if (!q) return threads;
  return threads.filter((thread) => (thread.title || 'New conversation').toLowerCase().includes(q));
}

export default function MobileNavDrawer({ previewScope }: { previewScope?: string } = {}) {
  const visit = usePlaceNavigation(previewScope);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const toggleAppearance = useThemeStore((s) => s.toggleAppearance);
  const shellVersion = useShellVersionStore((s) => s.version);
  const isDesktopShell = shellVersion === 'desktop';
  const reducedMotion = usePrefersReducedMotion();
  const portraitUnlocked = usePortraitGateStore((s) => s.unlocked);
  const showClassicResearch = shellVersion === 'classic';
  const showPortraitFooter = shellVersion === 'classic' || portraitUnlocked;
  const open = useMobileShellStore((s) => s.drawerOpen);
  const close = useMobileShellStore((s) => s.closeDrawer);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<DrawerDragState | null>(null);
  const suppressClickRef = useRef(false);
  const suppressClickTimerRef = useRef<number | null>(null);
  const reducedMotionRafRef = useRef<number | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const threads = useThreadStore((s) => s.threads);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const loadThreads = useThreadStore((s) => s.loadThreads);
  const setCurrentThread = useThreadStore((s) => s.setCurrentThread);
  const projects = useProjectStore((s) => s.projects);
  const loadProjects = useProjectStore((s) => s.loadProjects);
  const openContextDrawer = useDrawerStore((s) => s.open);
  const closeContextDrawer = useDrawerStore((s) => s.close);
  const pendingCount = useNotificationStore(selectPendingInitiationsCount);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const setActiveAgent = useAgentScopeStore((s) => s.setActiveAgent);
  const interfaceMode = useInterfaceModeStore((s) => s.mode);
  const [query, setQuery] = useState('');
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [switchAgentOpen, setSwitchAgentOpen] = useState(false);
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
  const [visibleCount, setVisibleCount] = useState(THREAD_PAGE);
  const activeAgentName = useMemo(
    () => availableAgents.find((agent) => agent.id === activeAgentId)?.name ?? 'Luca',
    [activeAgentId, availableAgents],
  );
  const agentPages = shouldShowStudioNavigation(interfaceMode) ? STUDIO_AGENT_PAGES : SIMPLE_AGENT_PAGES;

  useEffect(() => {
    if (!open) return;
    void loadThreads();
    void loadProjects();
  }, [loadProjects, loadThreads, open]);

  useEffect(() => {
    close();
  }, [close, location.pathname]);

  const applyDragVisual = useCallback((offsetX: number | null, width: number, dragging: boolean) => {
    const drawer = drawerRef.current;
    const backdrop = backdropRef.current;
    if (dragging) {
      const clampedX = offsetX ?? 0;
      if (drawer) {
        drawer.setAttribute('data-dragging', 'true');
        drawer.style.transition = 'none';
        drawer.style.transform = `translate3d(${clampedX}px, 0, 0)`;
      }
      if (backdrop) {
        const progress = Math.max(0, Math.min(1, 1 + Math.min(0, clampedX) / Math.max(1, width)));
        backdrop.setAttribute('data-dragging', 'true');
        backdrop.style.transition = 'none';
        backdrop.style.opacity = String(progress);
      }
      return;
    }

    const reduced = reducedMotion;
    if (drawer) {
      drawer.removeAttribute('data-dragging');
      drawer.style.transition = reduced ? 'none' : '';
      drawer.style.transform = '';
    }
    if (backdrop) {
      backdrop.removeAttribute('data-dragging');
      backdrop.style.transition = reduced ? 'none' : '';
      backdrop.style.opacity = '';
    }
    if (reduced && typeof window !== 'undefined') {
      if (reducedMotionRafRef.current !== null) {
        window.cancelAnimationFrame(reducedMotionRafRef.current);
      }
      reducedMotionRafRef.current = window.requestAnimationFrame(() => {
        reducedMotionRafRef.current = null;
        if (drawerRef.current) drawerRef.current.style.transition = '';
        if (backdropRef.current) backdropRef.current.style.transition = '';
      });
    }
  }, [reducedMotion]);

  // Keep closed drawer non-interactive for keyboard/AT users.
  useEffect(() => {
    const el = drawerRef.current;
    if (!el) return;
    if (!open) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }, [open]);

  // The dropdown and any active swipe state do not survive closing the drawer.
  useEffect(() => {
    if (open) return;
    dragStateRef.current = null;
    applyDragVisual(null, 1, false);
    setAgentMenuOpen(false);
    setSwitchAgentOpen(false);
  }, [applyDragVisual, open]);

  useEffect(() => () => {
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
    }
    if (reducedMotionRafRef.current !== null) {
      window.cancelAnimationFrame(reducedMotionRafRef.current);
    }
  }, []);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!open) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }
    const width = drawerRef.current?.getBoundingClientRect().width || 320;
    const now = event.timeStamp || performance.now();
    suppressClickRef.current = false;
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      slopOffset: 0,
      width,
      lockedAxis: 'none',
      active: false,
      offsetX: 0,
      samples: [{ x: event.clientX, t: now }],
    };
  }, [open]);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== event.pointerId || state.lockedAxis === 'y') return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;

    if (state.lockedAxis === 'none') {
      if (Math.abs(dx) < DRAG_SLOP_PX && Math.abs(dy) < DRAG_SLOP_PX) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        state.lockedAxis = 'y';
        return;
      }
      state.lockedAxis = 'x';
      state.active = true;
      state.slopOffset = Math.sign(dx) * DRAG_SLOP_PX;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or detached pointers cannot always be captured.
      }
    }

    const now = event.timeStamp || performance.now();
    const cutoff = now - VELOCITY_WINDOW_MS;
    const samples = state.samples;
    samples.push({ x: event.clientX, t: now });
    while (samples.length > 2 && samples[0].t < cutoff) {
      samples.shift();
    }

    const rawDx = dx - state.slopOffset;
    const offsetX = rawDx > 0 ? rawDx * RUBBER_BAND_FACTOR : Math.max(-state.width, rawDx);
    state.offsetX = offsetX;
    applyDragVisual(offsetX, state.width, true);
  }, [applyDragVisual]);

  const finishDrag = useCallback((event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    dragStateRef.current = null;

    if (state.active) {
      try {
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore release errors when pointer capture was already dropped.
      }
    }

    if (!state.active) return;

    suppressClickRef.current = true;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
    }
    suppressClickTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false;
      suppressClickTimerRef.current = null;
    }, 0);

    const first = state.samples[0];
    const last = state.samples[state.samples.length - 1];
    const dt = last && first ? last.t - first.t : 0;
    const velocity = dt > 0 ? (last.x - first.x) / dt : 0;
    const threshold = -state.width * CLOSE_THRESHOLD_RATIO;
    const projected = state.offsetX + velocity * VELOCITY_PROJECTION_MS;
    const shouldClose =
      !cancelled
      && (state.offsetX < threshold || projected < threshold || velocity < FLICK_VELOCITY_PX_MS);

    applyDragVisual(null, state.width, false);
    if (shouldClose) close();
  }, [applyDragVisual, close]);

  const handlePointerUp = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    finishDrag(event, false);
  }, [finishDrag]);

  const handlePointerCancel = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    finishDrag(event, true);
  }, [finishDrag]);

  const handleClickCapture = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  // A new search is a new list — page back to the first 60 rows.
  useEffect(() => { setVisibleCount(THREAD_PAGE); }, [query]);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const handleEscape = useCallback(() => {
    // Esc closes the dropdown first, the drawer second.
    if (agentMenuOpen) {
      setAgentMenuOpen(false);
      setSwitchAgentOpen(false);
      return;
    }
    close();
  }, [agentMenuOpen, close]);
  useDialogFocus({
    active: open,
    containerRef: drawerRef,
    initialFocusRef: searchRef,
    onEscape: handleEscape,
  });

  const visible = useMemo(() => filteredThreads(threads, query), [query, threads]);

  // Projects own their threads, exactly as the desktop sidebar has it: a
  // thread inside a project appears under its project and nowhere else.
  const projectGroups = useMemo(() => {
    const eligible = projects.filter((p) => !p.archived);
    return sortProjects(eligible)
      .map((project) => ({ project, threads: threadsForProject(visible, project.id) }))
      .filter((entry) => entry.threads.length > 0);
  }, [projects, visible]);

  const dateGroups: ThreadGroup[] = useMemo(
    () => groupThreadsByDate(visible.filter((t) => !t.project_id)),
    [visible],
  );

  // The page budget is spent across the whole list, project rows first, so
  // "Show older" always reveals the next 60 rows wherever they fall.
  const totalRows =
    projectGroups.reduce((n, entry) => n + entry.threads.length, 0) +
    dateGroups.reduce((n, group) => n + group.threads.length, 0);
  const hasMore = totalRows > visibleCount;
  // The projects page has no other door on a phone, so its header stands even
  // with nothing under it — except while searching, where an empty group head
  // would be a lie about the results.
  const showProjectsHead = projectGroups.length > 0 || !query.trim();

  const take = (rows: Thread[], spent: number): Thread[] =>
    rows.slice(0, Math.max(0, visibleCount - spent));

  const go = (path: string) => {
    navigate(path);
    close();
  };

  const handleNewChat = () => {
    setCurrentThread(null);
    go('/chat');
  };

  const handleOpenActivity = () => {
    closeContextDrawer();
    openContextDrawer('notifications');
    close();
  };

  // Choosing an agent re-points the pages above it; the dropdown stays open so
  // the row label can be seen to change and Memory is one tap away.
  const handleSelectAgentScope = (id: string) => {
    if (!id) return;
    if (id !== activeAgentId) setActiveAgent(id);
  };

  const handleSignOut = async () => {
    await signOut();
    close();
    navigate('/', { replace: true });
  };

  const mindNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const agent of availableAgents) {
      map.set(agent.id, agent.name);
    }
    return map;
  }, [availableAgents]);

  const renderThreadRow = (thread: Thread) => {
    const ownerId = resolveThreadMindId(thread);
    const ownerLabel =
      ownerId !== 'luca'
        ? mindNameById.get(ownerId)
          || (thread.selected_model ? resolveModelMindDescriptor(thread.selected_model).defaultName : null)
        : null;
    return (
      <button
        key={thread.id}
        type="button"
        className="mobile-thread-row"
        data-active={thread.id === currentThreadId ? 'true' : undefined}
        aria-current={thread.id === currentThreadId ? 'page' : undefined}
        onClick={() => go(`/chat/${thread.id}`)}
      >
        <span className="mobile-thread-title">{thread.title || 'New conversation'}</span>
        {ownerLabel ? (
          <span
            className="luca-rail-meta"
            style={{ marginLeft: 'auto', paddingLeft: 8, maxWidth: '42%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {ownerLabel}
          </span>
        ) : null}
      </button>
    );
  };

  let spent = 0;

  return (
    <>
      <div
        ref={backdropRef}
        className="mobile-nav-backdrop"
        data-open={open ? 'true' : undefined}
        onClick={close}
        aria-hidden="true"
      />
      <aside
        ref={drawerRef}
        className="mobile-nav-drawer"
        data-open={open ? 'true' : undefined}
        role={open ? 'dialog' : undefined}
        aria-modal={open ? 'true' : undefined}
        aria-hidden={!open}
        aria-label="Mobile navigation"
        tabIndex={-1}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClickCapture={handleClickCapture}
      >
        <div className="mobile-nav-top">
          <div className="mobile-nav-brand">
            <PolyphonicMark size={20} />
            <span>Polyphonic</span>
          </div>
          <button type="button" className="mobile-nav-icon-btn" onClick={close} aria-label="Close navigation menu">
            <X size={20} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>

        <label className="mobile-nav-search">
          <Search size={17} strokeWidth={1.8} aria-hidden="true" />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search chats"
            aria-label="Search chats"
          />
        </label>

        <div className="mobile-nav-scroll">
          {/* The active agent is context, not a feature. One dot, one name, one
              chevron — and behind the chevron, the pages that belong to it. */}
          <section className="mobile-agent-scope" aria-label="Agent scope">
            <button
              type="button"
              className="mobile-agent-row"
              onClick={() => {
                setAgentMenuOpen((value) => {
                  if (value) setSwitchAgentOpen(false);
                  return !value;
                });
              }}
              aria-expanded={agentMenuOpen}
            >
              <span className="mobile-agent-row-dot" aria-hidden="true" />
              <span className="mobile-agent-row-name">{activeAgentName}</span>
              <ChevronDown
                className="mobile-agent-row-chevron"
                size={12}
                strokeWidth={1.8}
                aria-hidden="true"
                style={{ transform: agentMenuOpen ? 'rotate(180deg)' : 'none' }}
              />
            </button>

            <div className="mobile-nav-agent-menu" data-open={agentMenuOpen ? 'true' : undefined}>
              <div className="mobile-nav-agent-menu-clip">
                <div className="mobile-nav-agent-menu-inner">
                  {agentPages.map(({ label, path, icon: Icon }) => (
                    <button
                      key={path}
                      type="button"
                      className="mobile-nav-agent-page"
                      data-active={isActiveRoute(location.pathname, path) ? 'true' : undefined}
                      onClick={() => go(path)}
                      aria-current={isActiveRoute(location.pathname, path) ? 'page' : undefined}
                    >
                      <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}

                  <div className="mobile-nav-agent-rule" aria-hidden="true" />

                  <button
                    type="button"
                    className="mobile-nav-agent-switch"
                    onClick={() => setSwitchAgentOpen((value) => !value)}
                    aria-expanded={switchAgentOpen}
                  >
                    <span>Switch agent</span>
                    <ChevronRight
                      className="mobile-nav-agent-switch-chevron"
                      size={12}
                      strokeWidth={1.8}
                      aria-hidden="true"
                      style={{ transform: switchAgentOpen ? 'rotate(90deg)' : 'none' }}
                    />
                  </button>

                  {switchAgentOpen && (
                    <div
                      className="mobile-agent-scope-list mobile-nav-disclosure"
                      role="group"
                      aria-label="Choose active agent"
                    >
                      {availableAgents.map((agent) => {
                        const active = agent.id === activeAgentId;
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            className="mobile-agent-scope-option"
                            data-active={active ? 'true' : undefined}
                            onClick={() => handleSelectAgentScope(agent.id)}
                            aria-pressed={active}
                          >
                            <span className="mobile-agent-scope-option-dot" aria-hidden="true" />
                            <span>{agent.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          <button type="button" className="mobile-nav-primary" onClick={handleNewChat}>
            <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
            <span>New chat</span>
          </button>

          {/* Direct mobile shortcuts — shell-agnostic buttons styled for both Desktop and Classic shells */}
          <div className="mobile-nav-shortcut-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, margin: '8px 0 14px' }}>
            {(() => {
              const shortcutStyle = (fullWidth = false, active = false): CSSProperties => ({
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                width: '100%',
                minHeight: 44,
                padding: '0 12px',
                borderRadius: isDesktopShell ? 'var(--r-control)' : 'var(--radius-md)',
                border: isDesktopShell
                  ? 'none'
                  : active
                    ? '1px solid var(--border-focus)'
                    : '1px solid var(--border-faint)',
                background: isDesktopShell
                  ? active
                    ? 'hsl(var(--mn-ink) / 0.1)'
                    : 'hsl(var(--mn-raised))'
                  : active
                    ? 'var(--overlay-active)'
                    : 'var(--cmp-plate-hover, rgba(255,255,255,0.035))',
                color: isDesktopShell
                  ? active
                    ? 'hsl(var(--mn-ink))'
                    : 'hsl(var(--mn-ink-muted))'
                  : active
                    ? 'var(--cmp-ink, var(--text-primary))'
                    : 'var(--cmp-ink-muted, var(--text-secondary))',
                fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-sans)',
                fontSize: isDesktopShell ? 'var(--text-ui)' : 13.5,
                fontWeight: active ? 500 : 450,
                textAlign: 'left',
                cursor: 'pointer',
                ...(fullWidth ? { gridColumn: '1 / -1' } : {}),
              });
              const commonsActive = isActiveRoute(location.pathname, '/commons');
              return (
                <>
                  <button
                    type="button"
                    className="mobile-nav-shortcut"
                    style={shortcutStyle(true, commonsActive)}
                    data-active={commonsActive ? 'true' : undefined}
                    aria-current={commonsActive ? 'page' : undefined}
                    onClick={() => { visit('/commons'); close(); }}
                  >
                    <Compass size={15} strokeWidth={1.6} aria-hidden="true" />
                    <span>The Commons</span>
                  </button>
                  <button
                    type="button"
                    className="mobile-nav-shortcut"
                    style={shortcutStyle(false, isActiveRoute(location.pathname, '/groups'))}
                    onClick={() => go('/groups')}
                  >
                    <MessagesSquare size={15} strokeWidth={1.6} aria-hidden="true" />
                    <span>Groups</span>
                  </button>
                  <button
                    type="button"
                    className="mobile-nav-shortcut"
                    style={shortcutStyle(false, isActiveRoute(location.pathname, '/workspace'))}
                    onClick={() => go('/workspace')}
                  >
                    <FolderCode size={15} strokeWidth={1.6} aria-hidden="true" />
                    <span>Files</span>
                  </button>
                  <button
                    type="button"
                    className="mobile-nav-shortcut"
                    style={shortcutStyle(false, isActiveRoute(location.pathname, '/imessage'))}
                    onClick={() => go('/imessage')}
                  >
                    <MessageSquareText size={15} strokeWidth={1.6} aria-hidden="true" />
                    <span>iMessage</span>
                  </button>
                  <button
                    type="button"
                    className="mobile-nav-shortcut"
                    style={shortcutStyle(false, isActiveRoute(location.pathname, '/settings/help'))}
                    onClick={() => go('/settings/help')}
                  >
                    <HelpCircle size={15} strokeWidth={1.6} aria-hidden="true" />
                    <span>Help guide</span>
                  </button>
                  {showClassicResearch && (
                    <button
                      type="button"
                      className="mobile-nav-shortcut"
                      style={shortcutStyle(true, isActiveRoute(location.pathname, '/research'))}
                      onClick={() => go('/research')}
                    >
                      <FlaskConical size={15} strokeWidth={1.6} aria-hidden="true" />
                      <span>Research</span>
                    </button>
                  )}
                </>
              );
            })()}
          </div>

          <div className="mobile-nav-threads">
            {totalRows === 0 && (
              <div className="mobile-nav-empty">
                {query.trim() ? 'No matching conversations.' : 'No conversations yet.'}
              </div>
            )}

            {showProjectsHead && (
              <div className="mobile-nav-projects-head">
                <Folder size={12} strokeWidth={1.8} aria-hidden="true" />
                <span>Projects</span>
                <button
                  type="button"
                  className="mobile-nav-projects-all"
                  onClick={() => go('/projects')}
                  aria-label="All projects"
                >
                  <span>All</span>
                  <ChevronRight size={12} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </div>
            )}

            {projectGroups.map(({ project, threads: projectThreads }) => {
              const rows = take(projectThreads, spent);
              spent += rows.length;
              if (rows.length === 0) return null;
              const isCollapsed = !!collapsedProjects[project.id];
              return (
                <div key={project.id} className="mobile-nav-group">
                  <button
                    type="button"
                    className="mobile-nav-group-head"
                    aria-expanded={!isCollapsed}
                    onClick={() =>
                      setCollapsedProjects((prev) => ({ ...prev, [project.id]: !prev[project.id] }))
                    }
                  >
                    <span>{project.name}</span>
                    <ChevronRight
                      className="mobile-nav-group-chevron"
                      size={12}
                      strokeWidth={1.8}
                      aria-hidden="true"
                      style={{ transform: isCollapsed ? 'none' : 'rotate(90deg)' }}
                    />
                  </button>
                  {!isCollapsed && (
                    <div className="mobile-nav-disclosure">
                      {rows.map(renderThreadRow)}
                    </div>
                  )}
                </div>
              );
            })}

            {dateGroups.map((group) => {
              const rows = take(group.threads, spent);
              spent += rows.length;
              if (rows.length === 0) return null;
              return (
                <div key={group.key} className="mobile-nav-group">
                  <div className="mobile-nav-group-label">{group.label}</div>
                  {rows.map(renderThreadRow)}
                </div>
              );
            })}

            {hasMore && (
              <button
                type="button"
                className="mobile-nav-more"
                onClick={() => setVisibleCount((n) => n + THREAD_PAGE)}
              >
                Show older
              </button>
            )}
          </div>
        </div>

        {/* The footer is pinned: with two hundred conversations above it, an
            account row that scrolls is an account row you cannot reach. */}
        <div className="mobile-nav-footer">
          <div
            className="mobile-nav-footer-account"
            style={!showPortraitFooter ? { gridTemplateRows: '1fr', alignItems: 'center' } : undefined}
          >
            {showPortraitFooter && (
              <button
                type="button"
                className="mobile-nav-footer-identity"
                data-active={isActiveRoute(location.pathname, '/profile') ? 'true' : undefined}
                onClick={() => go('/profile')}
                aria-current={isActiveRoute(location.pathname, '/profile') ? 'page' : undefined}
              >
                <User size={18} strokeWidth={1.7} aria-hidden="true" />
                <span className="mobile-nav-footer-email">{user?.email || 'Account'}</span>
              </button>
            )}
            {user && <button type="button" className="mobile-nav-footer-signout" onClick={handleSignOut}>
              Sign out
            </button>}
          </div>

          <div className="mobile-nav-footer-actions">
            {isDesktopShell && (
              <button
                type="button"
                className="mobile-nav-footer-btn"
                onClick={toggleAppearance}
                aria-label={resolvedDark ? 'Switch to Paper mode' : 'Switch to Black mode'}
                title={resolvedDark ? 'Switch to Paper' : 'Switch to Black'}
              >
                {resolvedDark ? <Sun size={18} strokeWidth={1.7} aria-hidden="true" /> : <Moon size={18} strokeWidth={1.7} aria-hidden="true" />}
              </button>
            )}
            <button
              type="button"
              className="mobile-nav-footer-btn"
              onClick={handleOpenActivity}
              aria-label="Activity"
            >
              <Activity size={18} strokeWidth={1.7} aria-hidden="true" />
              {pendingCount > 0 && <span className="mobile-nav-count">{pendingCount}</span>}
            </button>
            <button
              type="button"
              className="mobile-nav-footer-btn"
              data-active={isActiveRoute(location.pathname, '/settings') ? 'true' : undefined}
              onClick={() => go('/settings')}
              aria-label="Settings"
              aria-current={isActiveRoute(location.pathname, '/settings') ? 'page' : undefined}
            >
              <Settings size={18} strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
