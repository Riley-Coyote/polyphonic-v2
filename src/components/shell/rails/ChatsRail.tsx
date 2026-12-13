import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  BellOff,
  ChevronRight,
  Columns2,
  Folder,
  FolderOpen,
  Hash,
  ListFilter,
  MoreHorizontal,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SessionPeek } from '@/components/shell/rails/SessionPeek';
import { useAuthStore } from '@/stores/authStore';
import { useThreadStore, type Thread } from '@/stores/threadStore';
import { useProjectStore, sortProjects, threadsForProject } from '@/stores/projectStore';
import { useGroupRoomStore } from '@/stores/groupRoomStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useLiveMindStore } from '@/stores/liveMindStore';
import { formatShortcut, useShellStore } from '@/stores/shellStore';
import { formatRelativeCompact } from '@/lib/formatTime';
import { plainExpressionTail, plainExpressionText } from '@/lib/ink';
import { buildMindBranches, resolveThreadMindId } from '@/lib/railMindGrouping';
import { AgentDendrite } from '../AgentDendrite';
import { ShellMarksLayer } from '../ShellMarks';
import { RailFold } from '@/components/shell/rails/RailFold';

const MIND_PREVIEW_LIMIT = 6;
const VISIBLE_MINDS_LIMIT = 4;
const RAIL_COLLAPSE_KEY = 'polyphonic:railCollapse:v2';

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

function loadCollapsed(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(RAIL_COLLAPSE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveCollapsed(state: Record<string, boolean>) {
  try {
    localStorage.setItem(RAIL_COLLAPSE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

interface ThreadMenuActionsProps {
  thread: Thread;
  onStartRename: (thread: Thread) => void;
  onTogglePin: (thread: Thread) => void;
  onOpenSplit: (thread: Thread, label: string) => void;
  onArchive: (thread: Thread) => void;
  onDelete: (thread: Thread) => void;
  label: string;
  children: ReactNode;
}

function ThreadContextMenu({
  thread,
  label,
  onStartRename,
  onTogglePin,
  onOpenSplit,
  onArchive,
  onDelete,
  children,
}: ThreadMenuActionsProps) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="poly-context-menu w-44">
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
        <ContextMenuItem onSelect={() => onOpenSplit(thread, label)}>
          <Columns2 size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
          <span>Open in split</span>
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

interface RailThreadRowProps {
  thread: Thread;
  mindName?: string | null;
  isActive: boolean;
  isSecondary: boolean;
  isLast: boolean;
  onSelect: (thread: Thread) => void;
  onStartRename: (thread: Thread) => void;
  onTogglePin: (thread: Thread) => void;
  onOpenSplit: (thread: Thread, label: string) => void;
  onArchive: (thread: Thread) => void;
  onDelete: (thread: Thread) => void;
}

function RailThreadRow({
  thread,
  mindName,
  isActive,
  isSecondary,
  isLast,
  onSelect,
  onStartRename,
  onTogglePin,
  onOpenSplit,
  onArchive,
  onDelete,
}: RailThreadRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const label = plainLabel(thread.title, 'New conversation');
  const ago = formatAgo(thread.updated_at);

  return (
    <ThreadContextMenu
      thread={thread}
      label={label}
      onStartRename={onStartRename}
      onTogglePin={onTogglePin}
      onOpenSplit={onOpenSplit}
      onArchive={onArchive}
      onDelete={onDelete}
    >
      <div
        className="luca-rail-session luca-rail-session--split"
        data-mark-id={`thread-${thread.id}`}
        data-active={isActive ? 'true' : undefined}
        data-current={isActive ? '' : undefined}
        data-secondary={isSecondary ? 'true' : undefined}
        data-menu-open={menuOpen ? 'true' : undefined}
        data-last={isLast ? '' : undefined}
      >
        <SessionPeek
          title={label}
          mindName={mindName}
          updatedAt={thread.updated_at}
          summary={thread.continuity_summary}
        >
          <button
            type="button"
            className="luca-rail-session-btn"
            data-rail-item="true"
            data-active={isActive ? 'true' : undefined}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onSelect(thread)}
          >
            {thread.pinned ? (
              <Pin size={11} strokeWidth={1.7} className="luca-rail-session-pin" aria-hidden="true" />
            ) : thread.starred ? (
              <Star size={11} strokeWidth={1.7} className="luca-rail-session-pin" aria-hidden="true" />
            ) : null}
            <span className="luca-rail-session-title">{label}</span>
            {ago ? (
              <span className="luca-rail-session-ago luca-rail-hide-on-hover" aria-hidden="true">
                {ago}
              </span>
            ) : null}
          </button>
        </SessionPeek>

        <div className="luca-rail-session-actions">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="luca-rail-row-action"
                tabIndex={-1}
                aria-label={`Open ${label} in split pane`}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSplit(thread, label);
                }}
              >
                <Columns2 size={13} strokeWidth={1.7} aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Open in split pane</TooltipContent>
          </Tooltip>

          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="luca-rail-row-action"
                tabIndex={-1}
                aria-label={`More actions for ${label}`}
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="right"
              align="start"
              sideOffset={6}
              className="poly-context-menu w-44"
            >
              <DropdownMenuItem onSelect={() => onStartRename(thread)}>
                <Pencil size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
                <span>Rename</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onTogglePin(thread)}>
                {thread.pinned ? (
                  <PinOff size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
                ) : (
                  <Pin size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
                )}
                <span>{thread.pinned ? 'Unpin' : 'Pin'}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onOpenSplit(thread, label)}>
                <Columns2 size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
                <span>Open in split</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onArchive(thread)}>
                <Archive size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
                <span>Archive</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => onDelete(thread)}
              >
                <Trash2 size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
                <span>Delete</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </ThreadContextMenu>
  );
}

interface ArchivedThreadRowProps {
  thread: Thread;
  isActive: boolean;
  isLast: boolean;
  onSelect: (thread: Thread) => void;
  onRestore: (thread: Thread) => void;
  onDelete: (thread: Thread) => void;
}

function ArchivedThreadRow({
  thread,
  isActive,
  isLast,
  onSelect,
  onRestore,
  onDelete,
}: ArchivedThreadRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const label = plainLabel(thread.title, 'Archived chat');
  const ago = formatAgo(thread.updated_at);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className="luca-rail-session luca-rail-session--split luca-rail-session--single-action"
          data-mark-id={`archived-${thread.id}`}
          data-active={isActive ? 'true' : undefined}
          data-current={isActive ? '' : undefined}
          data-menu-open={menuOpen ? 'true' : undefined}
          data-last={isLast ? '' : undefined}
        >
          <button
            type="button"
            className="luca-rail-session-btn"
            data-rail-item="true"
            data-active={isActive ? 'true' : undefined}
            onClick={() => onSelect(thread)}
          >
            <span className="luca-rail-session-title">{label}</span>
            {ago ? (
              <span className="luca-rail-session-ago luca-rail-hide-on-hover" aria-hidden="true">
                {ago}
              </span>
            ) : null}
          </button>

          <div className="luca-rail-session-actions">
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="luca-rail-row-action"
                  tabIndex={-1}
                  aria-label={`Actions for archived chat ${label}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <MoreHorizontal size={14} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="right"
                align="start"
                sideOffset={6}
                className="poly-context-menu w-44"
              >
                <DropdownMenuItem onSelect={() => onRestore(thread)}>
                  <ArchiveRestore size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
                  <span>Unarchive</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={() => onDelete(thread)}
                >
                  <Trash2 size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
                  <span>Delete</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="poly-context-menu w-44">
        <ContextMenuItem onSelect={() => onRestore(thread)}>
          <ArchiveRestore size={14} strokeWidth={1.7} className="mr-2" aria-hidden="true" />
          <span>Unarchive</span>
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
  const setCurrentThread = useThreadStore((s) => s.setCurrentThread);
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
  const liveMindContext = useLiveMindStore((s) => s.activeContext);
  const openInSecondaryPane = useShellStore((s) => s.openInSecondaryPane);
  const split = useShellStore((s) => s.split);

  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(loadCollapsed);
  const [expandedAllByMind, setExpandedAllByMind] = useState<Record<string, boolean>>({});
  const [showMoreMinds, setShowMoreMinds] = useState(false);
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
      if (prev[key] === nextCollapsed) return prev;
      const next = { ...prev, [key]: nextCollapsed };
      saveCollapsed(next);
      return next;
    });
  }, []);

  // Open a clean unsaved draft rather than creating empty "New conversation" rows.
  const handleStartDraft = useCallback((opts?: { agentId?: string; projectId?: string | null }) => {
    setCurrentThread(null);
    const params = new URLSearchParams();
    if (opts?.agentId) params.set('agent', opts.agentId);
    if (opts?.projectId) params.set('project', opts.projectId);
    const qs = params.toString();
    navigate(qs ? `/chat?${qs}` : '/chat');
  }, [navigate, setCurrentThread]);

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

  const handleOpenSplit = useCallback((thread: Thread, label: string) => {
    openInSecondaryPane('thread', thread.id, label);
  }, [openInSecondaryPane]);

  const handleArchive = useCallback((thread: Thread) => {
    const isViewing = location.pathname === `/chat/${thread.id}`;
    void updateThreadArchived(thread.id, true);
    if (isViewing) navigate('/chat');
  }, [location.pathname, navigate, updateThreadArchived]);

  const handleUnarchive = useCallback((thread: Thread) => {
    setArchived((prev) => prev.filter((item) => item.id !== thread.id));
    void (async () => {
      await updateThreadArchived(thread.id, false);
      await loadThreads();
    })();
  }, [loadThreads, updateThreadArchived]);

  const handleDelete = useCallback((thread: Thread) => {
    const isViewing = location.pathname === `/chat/${thread.id}`;
    setArchived((prev) => prev.filter((item) => item.id !== thread.id));
    void deleteThread(thread.id);
    if (isViewing) navigate('/chat');
  }, [deleteThread, location.pathname, navigate]);

  const onChatHome = location.pathname === '/chat';
  const activeGroupId = location.pathname.startsWith('/groups/')
    ? location.pathname.slice('/groups/'.length).split('/')[0]
    : null;
  const activeProjectId = location.pathname.startsWith('/projects/')
    ? location.pathname.slice('/projects/'.length).split('/')[0]
    : null;
  const activeThreadFromPath = location.pathname.startsWith('/chat/')
    ? location.pathname.slice('/chat/'.length).split('/')[0]
    : currentThreadId;

  const activeDraftMindId = liveMindContext?.agentId || activeAgentScopeId || 'luca';
  const q = query.trim().toLowerCase();

  const { activeBranches, idleMinds, mindNameById } = useMemo(
    () =>
      buildMindBranches({
        threads,
        agents,
        activeMindId: onChatHome ? activeDraftMindId : null,
        activeMindName: onChatHome ? liveMindContext?.agentName : null,
        query: q,
      }),
    [threads, agents, onChatHome, activeDraftMindId, liveMindContext?.agentName, q],
  );

  const { primaryBranches, overflowBranches } = useMemo(() => {
    if (q || activeBranches.length <= VISIBLE_MINDS_LIMIT) {
      return { primaryBranches: activeBranches, overflowBranches: [] as typeof activeBranches };
    }
    const pinnedIds = new Set<string>(['luca']);
    if (onChatHome && activeDraftMindId) pinnedIds.add(activeDraftMindId);
    if (activeThreadFromPath && location.pathname.startsWith('/chat/')) {
      const openThread = threads.find((t) => t.id === activeThreadFromPath);
      if (openThread && !openThread.project_id) {
        pinnedIds.add(resolveThreadMindId(openThread));
      }
    }
    const primary: typeof activeBranches = [];
    const overflow: typeof activeBranches = [];
    // First include pinned/active minds, then fill up to VISIBLE_MINDS_LIMIT in recency order.
    for (const branch of activeBranches) {
      if (pinnedIds.has(branch.id) || primary.length < VISIBLE_MINDS_LIMIT) {
        primary.push(branch);
      } else {
        overflow.push(branch);
      }
    }
    // Keep exact original recency/Luca ordering inside primary if pinned pushed count slightly over
    if (primary.length > VISIBLE_MINDS_LIMIT) {
      const trimmed: typeof activeBranches = [];
      for (const b of primary) {
        if (pinnedIds.has(b.id) || trimmed.length < VISIBLE_MINDS_LIMIT) trimmed.push(b);
        else overflow.unshift(b);
      }
      return { primaryBranches: trimmed, overflowBranches: overflow };
    }
    return { primaryBranches: primary, overflowBranches: overflow };
  }, [activeBranches, q, onChatHome, activeDraftMindId, activeThreadFromPath, location.pathname, threads]);

  const hiddenMindsCount = overflowBranches.length + idleMinds.length;

  const visibleProjectThreads = useMemo(
    () =>
      threads.filter(
        (t) =>
          Boolean(t.project_id)
          && (!q || plainLabel(t.title, 'New conversation').toLowerCase().includes(q)),
      ),
    [threads, q],
  );

  const activeProjects = useMemo(
    () => sortProjects(projects.filter((p) => !p.archived)),
    [projects],
  );

  const filteredRooms = useMemo(
    () => rooms.filter((r) => !q || plainLabel(r.title, 'Untitled room').toLowerCase().includes(q)),
    [rooms, q],
  );

  const watchKey = `${location.pathname}:${activeThreadFromPath ?? ''}:${onChatHome ? activeDraftMindId : ''}:${JSON.stringify(collapsed)}:${JSON.stringify(expandedAllByMind)}:${activeBranches.length}:${filteredRooms.length}:${filterOpen}:${showMoreMinds}:${showArchived}`;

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

  const renderMindBranch = (branch: (typeof activeBranches)[number]) => {
    const expandKey = `mind:${branch.id}`;
    const hasThreads = branch.threads.length > 0;
    const hasActiveThread = branch.threads.some(
      (t) => location.pathname.startsWith('/chat/') && activeThreadFromPath === t.id,
    );
    const isDraftActive = onChatHome && activeDraftMindId === branch.id;
    const defaultExpanded =
      Boolean(q)
      || branch.id === 'luca'
      || hasActiveThread
      || isDraftActive;
    const isExpanded =
      hasThreads
      && (q ? true : collapsed[expandKey] === undefined ? defaultExpanded : !collapsed[expandKey]);
    const showAllForMind = Boolean(q) || Boolean(expandedAllByMind[branch.id]);
    const displayedThreads = showAllForMind
      ? branch.threads
      : branch.threads.slice(0, MIND_PREVIEW_LIMIT);
    const hiddenCount = branch.threads.length - displayedThreads.length;
    const isWorking = isStreaming && (liveMindContext?.agentId || activeAgentScopeId) === branch.id;

    return (
      <div key={branch.id} className="luca-rail-branch">
        <div
          className="luca-rail-row luca-rail-row--split"
          data-mark-id={`mind-${branch.id}`}
          data-main={branch.id === 'luca' ? 'true' : undefined}
          data-active={isDraftActive ? 'true' : undefined}
        >
          <button
            type="button"
            className="luca-rail-row-btn"
            data-rail-item="true"
            data-active={isDraftActive ? 'true' : undefined}
            data-expand-key={hasThreads ? expandKey : undefined}
            aria-current={isDraftActive ? 'page' : undefined}
            aria-expanded={hasThreads ? isExpanded : undefined}
            onClick={() => {
              if (hasThreads && !isExpanded) {
                setExpandedState(expandKey, true);
              }
              handleStartDraft({ agentId: branch.id });
            }}
          >
            <span
              className="luca-rail-face"
              data-face={branch.isModelMind ? 'model' : 'agent'}
            >
              <AgentDendrite
                residentKey={branch.id}
                size={18}
                group="rail"
                working={isWorking}
              />
            </span>
            <span className="luca-rail-label">{branch.name}</span>
          </button>

          {hasThreads ? (
            <button
              type="button"
              className="luca-rail-chevron"
              tabIndex={-1}
              data-expanded={isExpanded ? 'true' : 'false'}
              aria-expanded={isExpanded}
              aria-label={isExpanded ? `Collapse ${branch.name}` : `Expand ${branch.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setExpandedState(expandKey, !isExpanded);
              }}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          ) : null}

          <div className="luca-rail-row-end">
            {!isExpanded && hasThreads ? (
              <span className="luca-rail-signal luca-rail-hide-on-hover">
                <span className="luca-rail-meta">{branch.threads.length}</span>
              </span>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="luca-rail-row-add"
                  tabIndex={-1}
                  aria-label={`New chat with ${branch.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStartDraft({ agentId: branch.id });
                  }}
                >
                  <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">New chat with {branch.name}</TooltipContent>
            </Tooltip>
          </div>
        </div>

        <RailFold
          open={isExpanded}
          className="luca-rail-sessions"
          data-threaded="true"
        >
          {displayedThreads.map((t, idx) => {
            const isLast = idx === displayedThreads.length - 1;
            if (renamingId === t.id) return renderRenameForm(t, isLast);
            const isActive = location.pathname.startsWith('/chat/') && activeThreadFromPath === t.id;
            const isSecondary = split.enabled && split.secondaryKind === 'thread' && split.secondaryId === t.id;
            return (
              <RailThreadRow
                key={t.id}
                thread={t}
                mindName={branch.name}
                isActive={isActive}
                isSecondary={isSecondary}
                isLast={isLast}
                onSelect={(thread) => navigate(`/chat/${thread.id}`)}
                onStartRename={handleStartRename}
                onTogglePin={handleTogglePin}
                onOpenSplit={handleOpenSplit}
                onArchive={handleArchive}
                onDelete={handleDelete}
              />
            );
          })}
        </RailFold>

        {isExpanded && !q && branch.threads.length > MIND_PREVIEW_LIMIT ? (
          <button
            type="button"
            className="luca-rail-tail"
            data-rail-item="true"
            onClick={() =>
              setExpandedAllByMind((prev) => ({
                ...prev,
                [branch.id]: !prev[branch.id],
              }))
            }
          >
            {showAllForMind ? 'Show fewer' : `Show ${hiddenCount} more…`}
          </button>
        ) : null}
      </div>
    );
  };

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
        selector=".luca-rail-row[data-active='true'], .luca-rail-session[data-active='true']"
        pieceClassName="luca-mark"
        material="plate"
        watchKey={watchKey}
      />

      {/* Chats — truthful mind-grouped branches */}
      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Chats</span>
          <span className="luca-rail-section-actions">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="luca-rail-section-add"
                  data-active={filterOpen ? 'true' : undefined}
                  tabIndex={-1}
                  aria-label={filterOpen ? 'Close filter' : 'Filter list'}
                  onClick={() => {
                    setFilterOpen((v) => !v);
                    if (filterOpen) setQuery('');
                  }}
                >
                  {filterOpen ? (
                    <X size={14} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <ListFilter size={14} strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {filterOpen ? 'Close filter' : 'Filter list'}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="luca-rail-section-add"
                  tabIndex={-1}
                  aria-label="New chat"
                  onClick={() => handleStartDraft()}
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

        {primaryBranches.length === 0 && q ? (
          <div className="luca-rail-tail" style={{ cursor: 'default', paddingLeft: 10 }}>
            No matching chats
          </div>
        ) : (
          primaryBranches.map(renderMindBranch)
        )}

        {/* Quiet disclosure for older & unused minds so Groups and Projects stay above the fold */}
        {hiddenMindsCount > 0 ? (
          <div className="luca-rail-more-group">
            <button
              type="button"
              className="luca-rail-tail luca-rail-more-toggle"
              data-rail-item="true"
              aria-expanded={showMoreMinds}
              onClick={() => setShowMoreMinds((v) => !v)}
            >
              <ChevronRight
                size={12}
                strokeWidth={2}
                className="luca-rail-more-chev"
                data-expanded={showMoreMinds ? 'true' : 'false'}
                aria-hidden="true"
              />
              <span>More minds</span>
              <span className="luca-rail-meta">{hiddenMindsCount}</span>
            </button>
            <RailFold open={showMoreMinds} className="luca-rail-more-list">
              {overflowBranches.map(renderMindBranch)}
              {idleMinds.map((mind) => (
                <button
                  key={mind.id}
                  type="button"
                  className="luca-rail-row"
                  data-rail-item="true"
                  onClick={() => handleStartDraft({ agentId: mind.id })}
                >
                  <span className="luca-rail-face" data-face="agent">
                    <AgentDendrite residentKey={mind.id} size={18} group="rail" />
                  </span>
                  <span className="luca-rail-label">{mind.name}</span>
                </button>
              ))}
            </RailFold>
          </div>
        ) : null}
      </div>

      {/* Groups — elevated above the fold beside active minds */}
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

        {filteredRooms.length > 0 ? (
          <button
            type="button"
            className="luca-rail-tail"
            data-rail-item="true"
            onClick={() => navigate('/groups')}
          >
            All group rooms…
          </button>
        ) : null}
      </div>

      {/* Projects — consistent click-to-open, arrow-to-fold, full row actions */}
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
            const pThreads = threadsForProject(visibleProjectThreads, project.id);
            const hasThreads = pThreads.length > 0;
            const expandKey = `project:${project.id}`;
            const isExpanded = hasThreads && (q ? true : !collapsed[expandKey]);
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
                    data-expand-key={hasThreads ? expandKey : undefined}
                    aria-current={isBriefActive ? 'page' : undefined}
                    aria-expanded={hasThreads ? isExpanded : undefined}
                    onClick={() => navigate(`/projects/${project.id}`)}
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
                        setExpandedState(expandKey, !isExpanded);
                      }}
                    >
                      <ChevronRight aria-hidden="true" />
                    </button>
                  ) : null}
                  <div className="luca-rail-row-end">
                    {!isExpanded && hasThreads ? (
                      <span className="luca-rail-signal luca-rail-hide-on-hover">
                        <span className="luca-rail-meta">{pThreads.length}</span>
                      </span>
                    ) : null}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="luca-rail-row-add"
                          tabIndex={-1}
                          aria-label={`New chat in ${project.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStartDraft({ projectId: project.id });
                          }}
                        >
                          <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right">New chat in {project.name}</TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                <RailFold
                  open={isExpanded}
                  className="luca-rail-sessions"
                  data-threaded="true"
                >
                  {pThreads.map((t, idx) => {
                    const isLast = idx === pThreads.length - 1;
                    if (renamingId === t.id) return renderRenameForm(t, isLast);
                    const active = location.pathname.startsWith('/chat/') && activeThreadFromPath === t.id;
                    const isSecondary = split.enabled && split.secondaryKind === 'thread' && split.secondaryId === t.id;
                    const ownerName = mindNameById.get(resolveThreadMindId(t)) || null;
                    return (
                      <RailThreadRow
                        key={t.id}
                        thread={t}
                        mindName={ownerName}
                        isActive={active}
                        isSecondary={isSecondary}
                        isLast={isLast}
                        onSelect={(thread) => navigate(`/chat/${thread.id}`)}
                        onStartRename={handleStartRename}
                        onTogglePin={handleTogglePin}
                        onOpenSplit={handleOpenSplit}
                        onArchive={handleArchive}
                        onDelete={handleDelete}
                      />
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

      {/* Archived footer toggle — with Unarchive & Delete */}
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
                <ArchivedThreadRow
                  key={t.id}
                  thread={t}
                  isActive={location.pathname.startsWith('/chat/') && activeThreadFromPath === t.id}
                  isLast={idx === archived.length - 1}
                  onSelect={(thread) => navigate(`/chat/${thread.id}`)}
                  onRestore={handleUnarchive}
                  onDelete={handleDelete}
                />
              ))
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
