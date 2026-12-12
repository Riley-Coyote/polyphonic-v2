import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  BellOff,
  ChevronRight,
  Columns2,
  Folder,
  FolderOpen,
  Hash,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SessionPeek } from '@/components/shell/rails/SessionPeek';
import { useAuthStore } from '@/stores/authStore';
import { useThreadStore, type Thread } from '@/stores/threadStore';
import { useProjectStore, sortProjects, threadsForProject } from '@/stores/projectStore';
import { useGroupRoomStore } from '@/stores/groupRoomStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { formatShortcut, useShellStore } from '@/stores/shellStore';
import { formatRelativeCompact } from '@/lib/formatTime';
import { plainExpressionTail, plainExpressionText } from '@/lib/ink';
import { AgentDendrite } from '../AgentDendrite';
import { ShellMarksLayer } from '../ShellMarks';
import { RailFold } from '@/components/shell/rails/RailFold';

function plainLabel(raw: string | null | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const cleaned = plainExpressionTail(plainExpressionText(trimmed)).trim();
  return cleaned || fallback;
}

function formatAgo(iso?: string | null): string {
  if (!iso) return '';
  const formatted = formatRelativeCompact(iso);
  return formatted === '—' ? '' : formatted;
}

const PROJECT_COLLAPSE_KEY = 'polyphonic:projectCollapse';

function loadCollapsed(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(PROJECT_COLLAPSE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveCollapsed(state: Record<string, boolean>) {
  try {
    localStorage.setItem(PROJECT_COLLAPSE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

interface ThreadContextMenuProps {
  thread: Thread;
  onStartRename: (thread: Thread) => void;
  onTogglePin: (thread: Thread) => void;
  onArchive: (thread: Thread) => void;
  onDelete: (thread: Thread) => void;
  children: ReactNode;
}

function ThreadContextMenu({
  thread,
  onStartRename,
  onTogglePin,
  onArchive,
  onDelete,
  children,
}: ThreadContextMenuProps) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-44">
        <ContextMenuItem onSelect={() => onStartRename(thread)}>
          <Pencil size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
          <span>Rename</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onTogglePin(thread)}>
          {thread.pinned ? (
            <PinOff size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
          ) : (
            <Pin size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
          )}
          <span>{thread.pinned ? 'Unpin' : 'Pin'}</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onArchive(thread)}>
          <Archive size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
          <span>Archive</span>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          className="text-destructive focus:text-destructive"
          onSelect={() => onDelete(thread)}
        >
          <Trash2 size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
          <span>Delete</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function ChatsRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const railRef = useRef<HTMLDivElement>(null);
  const user = useAuthStore((s) => s.user);

  const threads = useThreadStore((s) => s.threads);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const loadThreads = useThreadStore((s) => s.loadThreads);
  const createThread = useThreadStore((s) => s.createThread);
  const updateThreadTitle = useThreadStore((s) => s.updateThreadTitle);
  const updateThreadPinned = useThreadStore((s) => s.updateThreadPinned);
  const updateThreadArchived = useThreadStore((s) => s.updateThreadArchived);
  const deleteThread = useThreadStore((s) => s.deleteThread);

  const projects = useProjectStore((s) => s.projects);
  const loadProjects = useProjectStore((s) => s.loadProjects);

  const rooms = useGroupRoomStore((s) => s.rooms);
  const membersByRoom = useGroupRoomStore((s) => s.membersByRoom);
  const messagesByRoom = useGroupRoomStore((s) => s.messagesByRoom);
  const loadRooms = useGroupRoomStore((s) => s.loadRooms);
  const subscribeAllRooms = useGroupRoomStore((s) => s.subscribeAllRooms);
  const createRoom = useGroupRoomStore((s) => s.createRoom);
  const roomUnreadSummary = useGroupRoomStore((s) => s.roomUnreadSummary);
  const totalUnmutedUnreadCount = useGroupRoomStore((s) => s.totalUnmutedUnreadCount);

  const agents = useAgentScopeStore((s) => s.availableAgents);
  const activeAgentScopeId = useAgentScopeStore((s) => s.activeAgentId);
  const openInSecondaryPane = useShellStore((s) => s.openInSecondaryPane);
  const split = useShellStore((s) => s.split);

  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(loadCollapsed);
  const [showAllThreads, setShowAllThreads] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [archived, setArchived] = useState<Thread[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupTitle, setNewGroupTitle] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  useEffect(() => {
    void loadThreads();
    void loadProjects();
    if (user?.id) void loadRooms(user.id);
  }, [loadThreads, loadProjects, loadRooms, user?.id]);

  // Keep inactive group rooms' unread badges and timestamps updating live.
  useEffect(() => {
    if (!user?.id) return undefined;
    return subscribeAllRooms(user.id);
  }, [subscribeAllRooms, user?.id]);

  // Reflect unmuted unread count quietly in the browser tab title.
  const totalUnread = useMemo(
    () => (user?.id ? totalUnmutedUnreadCount(user.id) : 0),
    // Depend on rooms/members/messages snapshots so count stays reactive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [membersByRoom, messagesByRoom, rooms, totalUnmutedUnreadCount, user?.id],
  );

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const base = document.title.replace(/^\(\d+\+?\)\s+/, '');
    const badge = totalUnread > 99 ? '99+' : String(totalUnread);
    document.title = totalUnread > 0 ? `(${badge}) ${base}` : base;
    return () => {
      document.title = document.title.replace(/^\(\d+\+?\)\s+/, '');
    };
  }, [totalUnread, location.pathname]);

  useEffect(() => {
    if (!showArchived) {
      setArchived([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from('threads')
        .select('*')
        .eq('archived', true)
        .order('updated_at', { ascending: false })
        .limit(80);
      if (!cancelled && data) setArchived(data as Thread[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [showArchived]);

  const setExpandedState = useCallback((key: string, expanded: boolean) => {
    setCollapsed((prev) => {
      const nextCollapsed = !expanded;
      if (Boolean(prev[key]) === nextCollapsed) return prev;
      const next = { ...prev, [key]: nextCollapsed };
      saveCollapsed(next);
      return next;
    });
  }, []);

  const toggleExpandedKey = useCallback((key: string) => {
    setCollapsed((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveCollapsed(next);
      return next;
    });
  }, []);

  const handleNewChat = async (agentId?: string, projectId?: string | null) => {
    if (!user) {
      navigate('/chat');
      return;
    }
    const id = await createThread(user.id, agentId, projectId);
    navigate(`/chat/${id}`);
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newGroupTitle.trim();
    if (!title) return;
    const room = await createRoom(title);
    setNewGroupTitle('');
    setCreatingGroup(false);
    if (room?.id) navigate(`/groups/${room.id}`);
  };

  const handleStartRename = useCallback((thread: Thread) => {
    setRenamingId(thread.id);
    setRenameDraft(plainLabel(thread.title, ''));
  }, []);

  const commitRename = useCallback((thread: Thread) => {
    const trimmed = renameDraft.trim();
    const current = plainLabel(thread.title, '');
    setRenamingId(null);
    if (trimmed && trimmed !== current) {
      void updateThreadTitle(thread.id, trimmed);
    }
  }, [renameDraft, updateThreadTitle]);

  const handleTogglePin = useCallback((thread: Thread) => {
    void updateThreadPinned(thread.id, !thread.pinned);
  }, [updateThreadPinned]);

  const handleArchive = useCallback((thread: Thread) => {
    const isViewing = location.pathname === `/chat/${thread.id}`;
    void updateThreadArchived(thread.id, true);
    if (isViewing) navigate('/chat');
  }, [location.pathname, navigate, updateThreadArchived]);

  const handleDelete = useCallback((thread: Thread) => {
    const isViewing = location.pathname === `/chat/${thread.id}`;
    void deleteThread(thread.id);
    if (isViewing) navigate('/chat');
  }, [deleteThread, location.pathname, navigate]);

  const q = query.trim().toLowerCase();
  const visibleThreads = useMemo(
    () => threads.filter((t) => !q || plainLabel(t.title, 'New conversation').toLowerCase().includes(q)),
    [threads, q],
  );

  const secondaryAgents = useMemo(
    () => agents.filter((a) => a.id !== 'luca'),
    [agents],
  );
  const secondaryAgentIds = useMemo(
    () => new Set(secondaryAgents.map((a) => a.id)),
    [secondaryAgents],
  );

  const threadsBySecondaryAgent = useMemo(() => {
    const map = new Map<string, Thread[]>();
    for (const t of visibleThreads) {
      if (t.project_id) continue;
      const aid = t.primary_agent_id || t.agent_id;
      if (!aid || !secondaryAgentIds.has(aid)) continue;
      const list = map.get(aid);
      if (list) list.push(t);
      else map.set(aid, [t]);
    }
    return map;
  }, [visibleThreads, secondaryAgentIds]);

  const looseThreads = useMemo(
    () => visibleThreads.filter((t) => !t.project_id),
    [visibleThreads],
  );
  const pinnedThreads = useMemo(() => looseThreads.filter((t) => t.pinned), [looseThreads]);
  const starredThreads = useMemo(
    () => looseThreads.filter((t) => !t.pinned && t.starred),
    [looseThreads],
  );
  const recentThreads = useMemo(
    () => looseThreads.filter((t) => !t.pinned && !t.starred),
    [looseThreads],
  );

  const orderedLoose = useMemo(
    () => [...pinnedThreads, ...starredThreads, ...recentThreads],
    [pinnedThreads, starredThreads, recentThreads],
  );
  const displayedLoose = showAllThreads || q ? orderedLoose : orderedLoose.slice(0, 14);

  const activeProjects = useMemo(
    () => sortProjects(projects.filter((p) => !p.archived)),
    [projects],
  );

  const filteredRooms = useMemo(
    () => rooms.filter((r) => !q || plainLabel(r.title, 'Untitled room').toLowerCase().includes(q)),
    [rooms, q],
  );

  const onChatHome = location.pathname === '/chat';
  const activeGroupId = location.pathname.startsWith('/groups/')
    ? location.pathname.slice('/groups/'.length).split('/')[0]
    : null;
  const activeProjectId = location.pathname.startsWith('/projects/')
    ? location.pathname.slice('/projects/'.length).split('/')[0]
    : null;
  const activeAgentRouteId = location.pathname.startsWith('/agents/')
    ? location.pathname.slice('/agents/'.length).split('/')[0]
    : null;
  const activeThreadFromPath = location.pathname.startsWith('/chat/')
    ? location.pathname.slice('/chat/'.length).split('/')[0]
    : currentThreadId;

  const watchKey = `${location.pathname}:${activeThreadFromPath ?? ''}:${JSON.stringify(collapsed)}:${displayedLoose.length}:${filteredRooms.length}:${filterOpen}:${showArchived}`;

  const getVisibleRailItems = useCallback((): HTMLElement[] => {
    const root = railRef.current;
    if (!root) return [];
    return Array.from(root.querySelectorAll<HTMLElement>('[data-rail-item="true"]')).filter(
      (el) => !el.closest('[aria-hidden="true"]'),
    );
  }, []);

  const setRovingTabStop = useCallback((target: HTMLElement | null) => {
    const items = getVisibleRailItems();
    if (items.length === 0) return;
    const chosen = target && items.includes(target)
      ? target
      : items.find((el) => el.getAttribute('aria-current') === 'page' || el.getAttribute('data-active') === 'true')
        ?? items[0];
    for (const item of items) {
      item.tabIndex = item === chosen ? 0 : -1;
    }
  }, [getVisibleRailItems]);

  // Keep exactly one roving Tab stop inside the sidebar list.
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    const insideRail = active && railRef.current?.contains(active) ? active : null;
    setRovingTabStop(insideRail);
  }, [watchKey, renamingId, setRovingTabStop]);

  const handleRailKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
    const item = target.closest<HTMLElement>('[data-rail-item="true"]');
    if (!item) return;

    const items = getVisibleRailItems();
    const idx = items.indexOf(item);
    if (idx === -1) return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const nextIdx =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : e.key === 'ArrowDown'
              ? (idx + 1) % items.length
              : (idx - 1 + items.length) % items.length;
      const next = items[nextIdx];
      if (next) {
        setRovingTabStop(next);
        next.focus();
      }
      return;
    }

    const expandKey = item.dataset.expandKey;
    if (expandKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      const currentlyExpanded = item.getAttribute('aria-expanded') === 'true';
      if (e.key === 'ArrowRight' && !currentlyExpanded) {
        e.preventDefault();
        setExpandedState(expandKey, true);
      } else if (e.key === 'ArrowLeft' && currentlyExpanded) {
        e.preventDefault();
        setExpandedState(expandKey, false);
      }
    }
  }, [getVisibleRailItems, setRovingTabStop, setExpandedState]);

  const renderRenameForm = (thread: Thread, isLast: boolean) => (
    <form
      key={thread.id}
      className="luca-rail-session luca-rail-session--editing"
      data-last={isLast ? '' : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        commitRename(thread);
      }}
    >
      <input
        type="text"
        value={renameDraft}
        aria-label="Rename conversation"
        className="luca-rail-rename-input"
        autoFocus
        onChange={(e) => setRenameDraft(e.target.value)}
        onBlur={() => commitRename(thread)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            setRenamingId(null);
          }
        }}
      />
    </form>
  );

  const newChatShortcut = formatShortcut('⌘N', 'Ctrl+N');

  return (
    <div
      ref={railRef}
      className="poly-rail-scroll"
      data-shell-rail=""
      data-testid="chats-rail"
      onKeyDown={handleRailKeyDown}
      onFocusCapture={(e) => {
        const item = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-rail-item="true"]');
        if (item) setRovingTabStop(item);
      }}
    >
      <ShellMarksLayer
        selector=".luca-rail-row[data-active='true']"
        pieceClassName="luca-mark"
        material="plate"
        watchKey={watchKey}
      />

      {/* Chats */}
      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Chats</span>
          <span className="luca-rail-section-actions">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="luca-rail-section-add"
                  tabIndex={-1}
                  aria-label={filterOpen ? 'Close filter' : 'Filter chats'}
                  onClick={() => {
                    setFilterOpen((v) => !v);
                    if (filterOpen) setQuery('');
                  }}
                >
                  {filterOpen ? (
                    <X size={14} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Search size={14} strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {filterOpen ? 'Close filter' : 'Filter chats'}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="luca-rail-section-add"
                  tabIndex={-1}
                  aria-label="New chat"
                  onClick={() => void handleNewChat()}
                >
                  <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">New chat {newChatShortcut}</TooltipContent>
            </Tooltip>
          </span>
        </div>

        {filterOpen ? (
          <div style={{ position: 'relative', margin: '3px 2px 6px' }}>
            <Search
              size={13}
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: 9,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'hsl(var(--mn-ink-faint))',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter threads & rooms…"
              aria-label="Filter threads and rooms"
              className="luca-rail-input"
              autoFocus
            />
          </div>
        ) : null}

        {/* Pinned Luca companion entry */}
        <button
          type="button"
          className="luca-rail-row"
          data-rail-item="true"
          data-mark-id="luca-home"
          data-main="true"
          data-active={onChatHome ? 'true' : undefined}
          aria-current={onChatHome ? 'page' : undefined}
          onClick={() => navigate('/chat')}
        >
          <span className="luca-rail-face" data-face="agent">
            <AgentDendrite
              residentKey="luca"
              size={18}
              group="rail"
              working={isStreaming && activeAgentScopeId === 'luca'}
            />
          </span>
          <span className="luca-rail-label">Luca</span>
        </button>

        {/* Recent threads nested one uniform step under Luca */}
        {displayedLoose.length > 0 ? (
          <div className="luca-rail-sessions" data-threaded="true">
            {displayedLoose.map((t, idx) => {
              const isLast = idx === displayedLoose.length - 1;
              if (renamingId === t.id) return renderRenameForm(t, isLast);
              const isActive = location.pathname.startsWith('/chat/') && activeThreadFromPath === t.id;
              const isSecondary = split.enabled && split.secondaryKind === 'thread' && split.secondaryId === t.id;
              const label = plainLabel(t.title, 'New conversation');
              return (
                <ThreadContextMenu
                  key={t.id}
                  thread={t}
                  onStartRename={handleStartRename}
                  onTogglePin={handleTogglePin}
                  onArchive={handleArchive}
                  onDelete={handleDelete}
                >
                  <div
                    className="luca-rail-session luca-rail-session--split"
                    data-active={isActive ? 'true' : undefined}
                    data-current={isActive ? '' : undefined}
                    data-secondary={isSecondary ? 'true' : undefined}
                    data-last={isLast ? '' : undefined}
                  >
                    <SessionPeek title={label} updatedAt={t.updated_at} summary={t.continuity_summary}>
                    <button
                      type="button"
                      className="luca-rail-session-btn"
                      data-rail-item="true"
                      data-active={isActive ? 'true' : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => navigate(`/chat/${t.id}`)}
                    >
                      {t.pinned ? (
                        <Pin size={11} strokeWidth={1.7} className="luca-rail-session-pin" aria-hidden="true" />
                      ) : t.starred ? (
                        <Star size={11} strokeWidth={1.7} className="luca-rail-session-pin" aria-hidden="true" />
                      ) : null}
                      <span className="luca-rail-session-title">{label}</span>
                    </button>
                    </SessionPeek>
                    <div className="luca-rail-row-end">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            className="luca-rail-row-add"
                            tabIndex={-1}
                            aria-label={`Open ${label} in split pane`}
                            onClick={() => openInSecondaryPane('thread', t.id, label)}
                          >
                            <Columns2 size={14} strokeWidth={1.7} aria-hidden="true" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="right">Open in split pane</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                </ThreadContextMenu>
              );
            })}
          </div>
        ) : null}

        {!q && orderedLoose.length > 14 ? (
          <button
            type="button"
            className="luca-rail-tail"
            data-rail-item="true"
            onClick={() => setShowAllThreads((v) => !v)}
          >
            {showAllThreads ? 'Show fewer' : `Show ${orderedLoose.length - 14} more…`}
          </button>
        ) : null}
      </div>

      {/* Projects — uniform indentation, fixed chevron column, matching tree line */}
      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Projects</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-rail-section-add"
                tabIndex={-1}
                aria-label="New project"
                onClick={() => navigate('/projects')}
              >
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">New project</TooltipContent>
          </Tooltip>
        </div>

        {activeProjects.length === 0 ? (
          <button
            type="button"
            className="luca-rail-tail"
            data-rail-item="true"
            onClick={() => navigate('/projects')}
          >
            Create a project…
          </button>
        ) : (
          activeProjects.map((project) => {
            const pThreads = threadsForProject(visibleThreads, project.id);
            const hasThreads = pThreads.length > 0;
            const isExpanded = !collapsed[project.id];
            const isBriefActive = activeProjectId === project.id;
            return (
              <div key={project.id}>
                <div
                  className="luca-rail-row luca-rail-row--split"
                  data-mark-id={`project-${project.id}`}
                  data-active={isBriefActive ? 'true' : undefined}
                >
                  <button
                    type="button"
                    className="luca-rail-row-btn"
                    data-rail-item="true"
                    data-active={isBriefActive ? 'true' : undefined}
                    data-expand-key={hasThreads ? project.id : undefined}
                    aria-current={isBriefActive ? 'page' : undefined}
                    aria-expanded={hasThreads ? isExpanded : undefined}
                    onClick={() => {
                      if (hasThreads) toggleExpandedKey(project.id);
                      else navigate(`/projects/${project.id}`);
                    }}
                    onDoubleClick={() => navigate(`/projects/${project.id}`)}
                  >
                    <span className="luca-rail-face" data-face="icon">
                      {isExpanded ? (
                        <FolderOpen size={15} strokeWidth={1.6} aria-hidden="true" />
                      ) : (
                        <Folder size={15} strokeWidth={1.6} aria-hidden="true" />
                      )}
                    </span>
                    <span className="luca-rail-label">{project.name}</span>
                  </button>
                  {hasThreads ? (
                    <button
                      type="button"
                      className="luca-rail-chevron"
                      tabIndex={-1}
                      data-expanded={isExpanded ? 'true' : 'false'}
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? `Collapse ${project.name}` : `Expand ${project.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpandedKey(project.id);
                      }}
                    >
                      <ChevronRight aria-hidden="true" />
                    </button>
                  ) : null}
                  <div className="luca-rail-row-end">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="luca-rail-row-add"
                          tabIndex={-1}
                          aria-label={`New chat in ${project.name}`}
                          onClick={() => void handleNewChat(undefined, project.id)}
                        >
                          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right">New chat in {project.name}</TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                <RailFold
                  open={isExpanded && hasThreads}
                  className="luca-rail-sessions"
                  data-threaded="true"
                >
                  {pThreads.map((t, idx) => {
                    const isLast = idx === pThreads.length - 1;
                    if (renamingId === t.id) return renderRenameForm(t, isLast);
                    const active = location.pathname.startsWith('/chat/') && activeThreadFromPath === t.id;
                    return (
                      <ThreadContextMenu
                        key={t.id}
                        thread={t}
                        onStartRename={handleStartRename}
                        onTogglePin={handleTogglePin}
                        onArchive={handleArchive}
                        onDelete={handleDelete}
                      >
                        <SessionPeek title={plainLabel(t.title, 'New conversation')} updatedAt={t.updated_at} summary={t.continuity_summary}>
                        <button
                          type="button"
                          className="luca-rail-session"
                          data-rail-item="true"
                          data-active={active ? 'true' : undefined}
                          data-current={active ? '' : undefined}
                          data-last={isLast ? '' : undefined}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => navigate(`/chat/${t.id}`)}
                        >
                          <span className="luca-rail-session-title">
                            {plainLabel(t.title, 'New conversation')}
                          </span>
                        </button>
                        </SessionPeek>
                      </ThreadContextMenu>
                    );
                  })}
                </RailFold>
              </div>
            );
          })
        )}

        <button
          type="button"
          className="luca-rail-tail"
          data-rail-item="true"
          onClick={() => navigate('/projects')}
        >
          Manage projects…
        </button>
      </div>

      {/* Groups — capsule unread badge pills, SF Pro tabular-nums timestamps */}
      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Groups</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-rail-section-add"
                tabIndex={-1}
                aria-label="New group room"
                onClick={() => setCreatingGroup((v) => !v)}
              >
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">New group room</TooltipContent>
          </Tooltip>
        </div>

        {creatingGroup ? (
          <form onSubmit={(e) => void handleCreateGroup(e)} style={{ padding: '2px 2px 6px' }}>
            <input
              type="text"
              value={newGroupTitle}
              onChange={(e) => setNewGroupTitle(e.target.value)}
              placeholder="Room name…"
              aria-label="New group room name"
              className="luca-rail-input"
              style={{ paddingLeft: 9 }}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setCreatingGroup(false);
                  setNewGroupTitle('');
                }
              }}
            />
          </form>
        ) : null}

        {filteredRooms.length === 0 ? (
          <button
            type="button"
            className="luca-rail-tail"
            data-rail-item="true"
            onClick={() => navigate('/groups')}
          >
            Start a group room…
          </button>
        ) : (
          filteredRooms.map((room) => {
            const active = activeGroupId === room.id;
            const isSecondary = split.enabled && split.secondaryKind === 'group' && split.secondaryId === room.id;
            const unreadSummary = user?.id
              ? roomUnreadSummary(room.id, user.id)
              : { unreadCount: 0, muted: false, hasUnreadMention: false };
            const showUnreadBadge =
              (!unreadSummary.muted && unreadSummary.unreadCount > 0)
              || unreadSummary.hasUnreadMention;
            const title = plainLabel(room.title, 'Untitled room');
            return (
              <div
                key={room.id}
                className="luca-rail-row luca-rail-row--split"
                data-mark-id={`group-${room.id}`}
                data-active={active ? 'true' : undefined}
                data-secondary={isSecondary ? 'true' : undefined}
              >
                <button
                  type="button"
                  className="luca-rail-row-btn"
                  data-rail-item="true"
                  data-active={active ? 'true' : undefined}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => navigate(`/groups/${room.id}`)}
                >
                  <span className="luca-rail-face" data-face="icon">
                    <Hash size={15} strokeWidth={1.65} aria-hidden="true" />
                  </span>
                  <span className="luca-rail-label">{title}</span>
                </button>
                <div className="luca-rail-row-end">
                  <span className="luca-rail-signal">
                    {showUnreadBadge ? (
                      <span
                        className="luca-rail-badge"
                        data-mention={unreadSummary.hasUnreadMention ? 'true' : undefined}
                        aria-label={
                          unreadSummary.hasUnreadMention
                            ? `${unreadSummary.unreadCount || 1} unread mention`
                            : `${unreadSummary.unreadCount} unread`
                        }
                      >
                        {unreadSummary.hasUnreadMention
                          ? (unreadSummary.unreadCount > 1 ? `@${unreadSummary.unreadCount}` : '@')
                          : unreadSummary.unreadCount}
                      </span>
                    ) : unreadSummary.muted ? (
                      <span className="luca-rail-muted-icon" title="Notifications muted" aria-label="Notifications muted">
                        <BellOff size={12} strokeWidth={1.7} aria-hidden="true" />
                      </span>
                    ) : (
                      <span className="luca-rail-meta">
                        {formatAgo(room.updated_at)}
                      </span>
                    )}
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="luca-rail-row-add"
                        tabIndex={-1}
                        aria-label={`Open ${title} in split pane`}
                        onClick={() => openInSecondaryPane('group', room.id, title)}
                      >
                        <Columns2 size={14} strokeWidth={1.7} aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right">Open room in split pane</TooltipContent>
                  </Tooltip>
                </div>
              </div>
            );
          })
        )}

        <button
          type="button"
          className="luca-rail-tail"
          data-rail-item="true"
          onClick={() => navigate('/groups')}
        >
          All group rooms…
        </button>
      </div>

      {/* Agents — consistent framing, fixed chevron column, uniform tree line */}
      {secondaryAgents.length > 0 ? (
        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Agents</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="luca-rail-section-add"
                  tabIndex={-1}
                  aria-label="Browse agents"
                  onClick={() => navigate('/agents')}
                >
                  <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Browse agents</TooltipContent>
            </Tooltip>
          </div>
          {secondaryAgents.map((agent) => {
            const agentSessions = (threadsBySecondaryAgent.get(agent.id) ?? []).slice(0, 6);
            const hasSessions = agentSessions.length > 0;
            const expandKey = `agent:${agent.id}`;
            const hasActiveSession = agentSessions.some(
              (s) => location.pathname.startsWith('/chat/') && activeThreadFromPath === s.id,
            );
            const isExpanded = hasSessions && (collapsed[expandKey] === undefined ? hasActiveSession : !collapsed[expandKey]);
            const isAgentActive = activeAgentRouteId === agent.id;

            return (
              <div key={agent.id}>
                <div
                  className="luca-rail-row luca-rail-row--split"
                  data-mark-id={`agent-${agent.id}`}
                  data-active={isAgentActive ? 'true' : undefined}
                >
                  <button
                    type="button"
                    className="luca-rail-row-btn"
                    data-rail-item="true"
                    data-active={isAgentActive ? 'true' : undefined}
                    data-expand-key={hasSessions ? expandKey : undefined}
                    aria-current={isAgentActive ? 'page' : undefined}
                    aria-expanded={hasSessions ? isExpanded : undefined}
                    onClick={() => navigate(`/agents/${agent.id}`)}
                  >
                    <span className="luca-rail-face" data-face="agent">
                      <AgentDendrite
                        residentKey={agent.id}
                        size={18}
                        group="rail"
                        working={isStreaming && activeAgentScopeId === agent.id}
                      />
                    </span>
                    <span className="luca-rail-label">{agent.name}</span>
                  </button>
                  {hasSessions ? (
                    <button
                      type="button"
                      className="luca-rail-chevron"
                      tabIndex={-1}
                      data-expanded={isExpanded ? 'true' : 'false'}
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? `Collapse ${agent.name} sessions` : `Expand ${agent.name} sessions`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedState(expandKey, !isExpanded);
                      }}
                    >
                      <ChevronRight aria-hidden="true" />
                    </button>
                  ) : null}
                  <div className="luca-rail-row-end">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="luca-rail-row-add"
                          tabIndex={-1}
                          aria-label={`New chat with ${agent.name}`}
                          onClick={() => void handleNewChat(agent.id)}
                        >
                          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right">New chat with {agent.name}</TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                <RailFold
                  open={isExpanded}
                  className="luca-rail-sessions"
                  data-threaded="true"
                >
                  {agentSessions.map((session, idx) => {
                    const isLast = idx === agentSessions.length - 1;
                    if (renamingId === session.id) return renderRenameForm(session, isLast);
                    const active =
                      location.pathname.startsWith('/chat/') && activeThreadFromPath === session.id;
                    return (
                      <ThreadContextMenu
                        key={session.id}
                        thread={session}
                        onStartRename={handleStartRename}
                        onTogglePin={handleTogglePin}
                        onArchive={handleArchive}
                        onDelete={handleDelete}
                      >
                        <SessionPeek title={plainLabel(session.title, 'New conversation')} updatedAt={session.updated_at} summary={session.continuity_summary}>
                        <button
                          type="button"
                          className="luca-rail-session"
                          data-rail-item="true"
                          data-active={active ? 'true' : undefined}
                          data-current={active ? '' : undefined}
                          data-last={isLast ? '' : undefined}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => navigate(`/chat/${session.id}`)}
                        >
                          <span className="luca-rail-session-title">
                            {plainLabel(session.title, 'New conversation')}
                          </span>
                        </button>
                        </SessionPeek>
                      </ThreadContextMenu>
                    );
                  })}
                </RailFold>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Archived footer toggle */}
      <div className="luca-rail-section">
        <button
          type="button"
          className="luca-rail-row"
          data-rail-item="true"
          aria-expanded={showArchived}
          onClick={() => setShowArchived((v) => !v)}
        >
          <span className="luca-rail-face" data-face="icon">
            <Archive size={14} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <span className="luca-rail-label">{showArchived ? 'Hide archived' : 'Archived'}</span>
        </button>
        {showArchived ? (
          <div className="luca-rail-sessions" data-threaded="true">
            {archived.length === 0 ? (
              <span className="luca-rail-session" style={{ cursor: 'default', color: 'hsl(var(--mn-ink-faint))' }}>
                No archived chats
              </span>
            ) : (
              archived.map((t, idx) => (
                <button
                  key={t.id}
                  type="button"
                  className="luca-rail-session"
                  data-rail-item="true"
                  data-last={idx === archived.length - 1 ? '' : undefined}
                  onClick={() => navigate(`/chat/${t.id}`)}
                >
                  <span className="luca-rail-session-title">
                    {plainLabel(t.title, 'Archived chat')}
                  </span>
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
