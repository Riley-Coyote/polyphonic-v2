import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  ChevronRight,
  Columns2,
  Folder,
  FolderOpen,
  Hash,
  Pin,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useThreadStore, type Thread } from '@/stores/threadStore';
import { useProjectStore, sortProjects, threadsForProject } from '@/stores/projectStore';
import { useGroupRoomStore } from '@/stores/groupRoomStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useShellStore } from '@/stores/shellStore';
import { AgentFace } from '../AgentFace';
import { ShellMarksLayer } from '../ShellMarks';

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

function formatCompactAgo(iso?: string | null): string {
  if (!iso) return '';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function ChatsRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);

  const threads = useThreadStore((s) => s.threads);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const loadThreads = useThreadStore((s) => s.loadThreads);
  const createThread = useThreadStore((s) => s.createThread);

  const projects = useProjectStore((s) => s.projects);
  const loadProjects = useProjectStore((s) => s.loadProjects);

  const rooms = useGroupRoomStore((s) => s.rooms);
  const loadRooms = useGroupRoomStore((s) => s.loadRooms);
  const createRoom = useGroupRoomStore((s) => s.createRoom);
  const roomUnreadCount = useGroupRoomStore((s) => s.roomUnreadCount);

  const agents = useAgentScopeStore((s) => s.availableAgents);
  const openInSecondaryPane = useShellStore((s) => s.openInSecondaryPane);

  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(loadCollapsed);
  const [showAllThreads, setShowAllThreads] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [archived, setArchived] = useState<Thread[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupTitle, setNewGroupTitle] = useState('');

  useEffect(() => {
    void loadThreads();
    void loadProjects();
    if (user?.id) void loadRooms(user.id);
  }, [loadThreads, loadProjects, loadRooms, user?.id]);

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

  const toggleProject = (id: string) => {
    setCollapsed((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveCollapsed(next);
      return next;
    });
  };

  const handleNewChat = async () => {
    if (!user) {
      navigate('/chat');
      return;
    }
    const id = await createThread(user.id);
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

  const q = query.trim().toLowerCase();
  const visibleThreads = useMemo(
    () => threads.filter((t) => !q || (t.title || 'New conversation').toLowerCase().includes(q)),
    [threads, q],
  );

  const looseThreads = useMemo(() => visibleThreads.filter((t) => !t.project_id), [visibleThreads]);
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
    () => rooms.filter((r) => !q || (r.title || 'Untitled room').toLowerCase().includes(q)),
    [rooms, q],
  );

  const secondaryAgents = useMemo(
    () => agents.filter((a) => a.id !== 'luca'),
    [agents],
  );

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

  const watchKey = `${location.pathname}:${activeThreadFromPath ?? ''}:${Object.keys(collapsed).length}:${displayedLoose.length}:${filteredRooms.length}:${filterOpen}:${showArchived}`;

  return (
    <div className="poly-rail-scroll" data-testid="chats-rail">
      <ShellMarksLayer
        selector=".luca-rail-row[data-active='true']"
        pieceClassName="luca-mark"
        material="plate"
        watchKey={watchKey}
      />

      {/* CHATS */}
      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Chats</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
            <button
              type="button"
              className="luca-rail-section-add"
              aria-label={filterOpen ? 'Close filter' : 'Filter chats'}
              title="Filter chats"
              onClick={() => {
                setFilterOpen((v) => !v);
                if (filterOpen) setQuery('');
              }}
            >
              {filterOpen ? <X size={13} strokeWidth={1.75} /> : <Search size={12.5} strokeWidth={1.75} />}
            </button>
            <button
              type="button"
              className="luca-rail-section-add"
              aria-label="New chat"
              title="New chat"
              onClick={() => void handleNewChat()}
            >
              <Plus size={14} strokeWidth={1.75} />
            </button>
          </span>
        </div>

        {filterOpen ? (
          <div style={{ position: 'relative', margin: '3px 2px 6px' }}>
            <Search
              size={12.5}
              style={{
                position: 'absolute',
                left: 9,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'hsl(var(--mn-ink-ghost))',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter threads & rooms…"
              className="luca-rail-input"
              autoFocus
            />
          </div>
        ) : null}

        {/* Pinned Luca entry */}
        <button
          type="button"
          className="luca-rail-row"
          data-mark-id="luca-home"
          data-main="true"
          data-active={onChatHome ? 'true' : undefined}
          onClick={() => navigate('/chat')}
        >
          <span className="luca-rail-face">
            <AgentFace id="luca" name="Luca" size={18} />
          </span>
          <span className="luca-rail-label">Luca</span>
        </button>

        {/* Recent loose threads directly under CHATS */}
        {displayedLoose.map((t) => {
          const isActive = location.pathname.startsWith('/chat/') && activeThreadFromPath === t.id;
          const label = t.title?.trim() || 'New conversation';
          return (
            <div
              key={t.id}
              className="luca-rail-row"
              data-mark-id={`thread-${t.id}`}
              data-active={isActive ? 'true' : undefined}
              style={{ padding: 0 }}
            >
              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => navigate(`/chat/${t.id}`)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flex: '1 1 0%',
                  minWidth: 0,
                  height: '100%',
                  padding: '0 6px 0 9px',
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  font: 'inherit',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                {t.pinned ? (
                  <span className="luca-rail-face" style={{ width: 14, marginRight: 7 }}>
                    <Pin size={11} strokeWidth={1.7} />
                  </span>
                ) : t.starred ? (
                  <span className="luca-rail-face" style={{ width: 14, marginRight: 7 }}>
                    <Star size={11} strokeWidth={1.7} />
                  </span>
                ) : null}
                <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>
                  {label}
                </span>
                <span className="luca-rail-meta luca-rail-hide-on-hover">
                  {formatCompactAgo(t.updated_at)}
                </span>
              </button>
              <button
                type="button"
                className="luca-rail-row-action"
                title="Open in split pane"
                aria-label={`Open ${label} in split pane`}
                style={{ marginRight: 6 }}
                onClick={() => openInSecondaryPane('thread', t.id, label)}
              >
                <Columns2 size={12} strokeWidth={1.7} />
              </button>
            </div>
          );
        })}

        {!q && orderedLoose.length > 14 ? (
          <button
            type="button"
            className="luca-rail-tail"
            onClick={() => setShowAllThreads((v) => !v)}
          >
            {showAllThreads ? 'Show fewer' : `Show ${orderedLoose.length - 14} more…`}
          </button>
        ) : null}
      </div>

      {/* PROJECTS (expandable folders with nested threads — desktop grammar) */}
      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Projects</span>
          <button
            type="button"
            className="luca-rail-section-add"
            aria-label="New project"
            title="New project"
            onClick={() => navigate('/projects')}
          >
            <Plus size={14} strokeWidth={1.75} />
          </button>
        </div>

        {activeProjects.length === 0 ? (
          <button
            type="button"
            className="luca-rail-tail"
            onClick={() => navigate('/projects')}
          >
            Create a project…
          </button>
        ) : (
          activeProjects.map((project) => {
            const pThreads = threadsForProject(visibleThreads, project.id);
            const isExpanded = !collapsed[project.id];
            const isBriefActive = activeProjectId === project.id;
            return (
              <div key={project.id}>
                  <button
                    type="button"
                    className="luca-rail-row"
                    data-mark-id={`project-${project.id}`}
                    data-active={isBriefActive ? 'true' : undefined}
                    data-expanded={isExpanded ? 'true' : undefined}
                    aria-expanded={pThreads.length > 0 ? isExpanded : undefined}
                    onClick={() => {
                      if (pThreads.length > 0) toggleProject(project.id);
                      else navigate(`/projects/${project.id}`);
                    }}
                    onDoubleClick={() => navigate(`/projects/${project.id}`)}
                  >
                    <span className="luca-rail-face">
                      {isExpanded ? <FolderOpen size={15} strokeWidth={1.6} /> : <Folder size={15} strokeWidth={1.6} />}
                    </span>
                    <span className="luca-rail-label">{project.name}</span>
                    <ChevronRight className="luca-rail-chev luca-rail-hide-on-hover" />
                  </button>

                {isExpanded && pThreads.length > 0 ? (
                  <div className="luca-rail-children">
                    {pThreads.map((t) => {
                      const active = location.pathname.startsWith('/chat/') && activeThreadFromPath === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          className="luca-rail-session"
                          data-active={active ? 'true' : undefined}
                          onClick={() => navigate(`/chat/${t.id}`)}
                        >
                          <span className="luca-rail-label">{t.title?.trim() || 'New conversation'}</span>
                          <span className="luca-rail-meta">{formatCompactAgo(t.updated_at)}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })
        )}

        <button
          type="button"
          className="luca-rail-tail"
          onClick={() => navigate('/projects')}
        >
          Manage projects…
        </button>
      </div>

      {/* GROUPS (unifies multi-human & multi-agent rooms — kills double sidebar!) */}
      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Groups</span>
          <button
            type="button"
            className="luca-rail-section-add"
            aria-label="New group room"
            title="New group room"
            onClick={() => setCreatingGroup((v) => !v)}
          >
            <Plus size={14} strokeWidth={1.75} />
          </button>
        </div>

        {creatingGroup ? (
          <form onSubmit={(e) => void handleCreateGroup(e)} style={{ padding: '2px 2px 6px' }}>
            <input
              type="text"
              value={newGroupTitle}
              onChange={(e) => setNewGroupTitle(e.target.value)}
              placeholder="Room name…"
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
            onClick={() => navigate('/groups')}
          >
            Start a group room…
          </button>
        ) : (
          filteredRooms.map((room) => {
            const active = activeGroupId === room.id;
            const unread = user?.id ? roomUnreadCount(room.id, user.id) : 0;
            const title = room.title?.trim() || 'Untitled room';
            return (
              <div
                key={room.id}
                className="luca-rail-row"
                data-mark-id={`group-${room.id}`}
                data-active={active ? 'true' : undefined}
                style={{ padding: 0 }}
              >
                <button
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => navigate(`/groups/${room.id}`)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flex: '1 1 0%',
                    minWidth: 0,
                    height: '100%',
                    padding: '0 6px 0 9px',
                    border: 'none',
                    background: 'transparent',
                    color: 'inherit',
                    font: 'inherit',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <span className="luca-rail-face">
                    <Hash size={14.5} strokeWidth={1.65} />
                  </span>
                  <span className="luca-rail-label">{title}</span>
                  {unread > 0 ? (
                    <span className="luca-rail-pill-count luca-rail-hide-on-hover">{unread}</span>
                  ) : (
                    <span className="luca-rail-meta luca-rail-hide-on-hover">
                      {formatCompactAgo(room.updated_at)}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className="luca-rail-row-action"
                  title="Open room in split pane"
                  aria-label={`Open ${title} in split pane`}
                  style={{ marginRight: 6 }}
                  onClick={() => openInSecondaryPane('group', room.id, title)}
                >
                  <Columns2 size={12} strokeWidth={1.7} />
                </button>
              </div>
            );
          })
        )}

        <button
          type="button"
          className="luca-rail-tail"
          onClick={() => navigate('/groups')}
        >
          All group rooms…
        </button>
      </div>

      {/* AGENTS (secondary minds quick jump) */}
      {secondaryAgents.length > 0 ? (
        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Agents</span>
            <button
              type="button"
              className="luca-rail-section-add"
              aria-label="Browse agents"
              title="Browse agents"
              onClick={() => navigate('/agents')}
            >
              <Plus size={14} strokeWidth={1.75} />
            </button>
          </div>
          {secondaryAgents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              className="luca-rail-row"
              onClick={() => navigate(`/agents/${agent.id}`)}
            >
              <span className="luca-rail-face">
                <AgentFace id={agent.id} name={agent.name} size={18} />
              </span>
              <span className="luca-rail-label">{agent.name}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* Archived footer toggle */}
      <div className="luca-rail-section">
        <button
          type="button"
          className="luca-rail-tail"
          style={{ gap: 6 }}
          onClick={() => setShowArchived((v) => !v)}
        >
          <Archive size={12.5} strokeWidth={1.6} />
          <span>{showArchived ? 'Hide archived' : 'Archived'}</span>
        </button>
        {showArchived ? (
          <div className="luca-rail-children" style={{ paddingLeft: 8 }}>
            {archived.length === 0 ? (
              <span className="luca-rail-tail" style={{ cursor: 'default', opacity: 0.65 }}>
                No archived chats
              </span>
            ) : (
              archived.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="luca-rail-session"
                  onClick={() => navigate(`/chat/${t.id}`)}
                >
                  <span className="luca-rail-label">{t.title?.trim() || 'Archived chat'}</span>
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
