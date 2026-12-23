import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Archive, MessageCircle, Plus, Save, X } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useProjectStore, threadsForProject, type Project } from '@/stores/projectStore';
import { useThreadStore, type Thread } from '@/stores/threadStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useToast } from '@/hooks/use-toast';
import { useIsMobile } from '@/hooks/use-mobile';
import '@/styles/shell-secondary.css';

function threadTitle(thread: Thread) {
  return thread.title || 'New conversation';
}

function formatProjectDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(new Date(value));
}

export default function ProjectsView() {
  const { projectId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const projects = useProjectStore((s) => s.projects);
  const projectsLoading = useProjectStore((s) => s.loading);
  const projectsError = useProjectStore((s) => s.error);
  const loadProjects = useProjectStore((s) => s.loadProjects);
  const createProject = useProjectStore((s) => s.createProject);
  const updateProject = useProjectStore((s) => s.updateProject);
  const archiveProject = useProjectStore((s) => s.archiveProject);
  const createProjectThread = useProjectStore((s) => s.createProjectThread);
  const assignThread = useProjectStore((s) => s.assignThread);
  const threads = useThreadStore((s) => s.threads);
  const loadThreads = useThreadStore((s) => s.loadThreads);
  const wantsNew = searchParams.get('new') === '1';
  const [creating, setCreating] = useState(wantsNew);
  const [newName, setNewName] = useState('');
  const [threadSearch, setThreadSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const selected = useMemo(
    () => projects.find((project) => project.id === projectId) || projects[0] || null,
    [projectId, projects],
  );
  const [draft, setDraft] = useState({ name: '', description: '', instructions: '' });

  useEffect(() => {
    void loadProjects();
    void loadThreads();
  }, [loadProjects, loadThreads]);

  useEffect(() => {
    if (wantsNew) setCreating(true);
  }, [wantsNew]);

  useEffect(() => {
    if (!projectId && !wantsNew && !creating && projects[0]) {
      navigate(`/projects/${projects[0].id}`, { replace: true });
    }
  }, [creating, navigate, projectId, projects, wantsNew]);

  const cancelCreating = () => {
    setCreating(false);
    if (wantsNew) {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  };

  useEffect(() => {
    setDraft({
      name: selected?.name || '',
      description: selected?.description || '',
      instructions: selected?.instructions || '',
    });
  }, [selected?.id]);

  const selectedThreads = selected ? threadsForProject(threads, selected.id) : [];
  const q = threadSearch.trim().toLowerCase();
  const availableThreads = threads
    .filter((thread) => !thread.project_id)
    .filter((thread) => !q || threadTitle(thread).toLowerCase().includes(q))
    .slice(0, 40);

  async function handleCreateProject() {
    if (!user) return;
    try {
      const project = await createProject(user.id, { name: newName });
      setNewName('');
      setCreating(false);
      navigate(`/projects/${project.id}`);
    } catch (error) {
      toast({
        title: 'Project not created',
        description: error instanceof Error ? error.message : 'Something went wrong.',
        variant: 'destructive',
      });
    }
  }

  async function handleSaveProject() {
    if (!selected) return;
    setSaving(true);
    try {
      await updateProject(selected.id, draft);
      toast({ title: 'Project saved' });
    } catch (error) {
      toast({
        title: 'Project not saved',
        description: error instanceof Error ? error.message : 'Something went wrong.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleNewProjectThread() {
    if (!user || !selected) return;
    try {
      const id = await createProjectThread(user.id, selected.id);
      navigate(`/chat/${id}`);
    } catch (error) {
      toast({
        title: 'Thread not created',
        description: error instanceof Error ? error.message : 'Something went wrong.',
        variant: 'destructive',
      });
    }
  }

  async function moveThread(threadId: string, targetProjectId: string | null) {
    try {
      await assignThread(threadId, targetProjectId);
    } catch (error) {
      toast({
        title: 'Thread not moved',
        description: error instanceof Error ? error.message : 'Something went wrong.',
        variant: 'destructive',
      });
    }
  }

  async function handleArchiveProject(project: Project) {
    try {
      await archiveProject(project.id);
      navigate('/projects', { replace: true });
    } catch (error) {
      toast({
        title: 'Project not archived',
        description: error instanceof Error ? error.message : 'Something went wrong.',
        variant: 'destructive',
      });
    }
  }

  return (
    <div className={isDesktopShell ? 'poly-sec poly-sec--projects poly-sec-scroll' : 'flex flex-col flex-1 min-h-0 overflow-y-auto'}>
      {/* Centered reading column — same editorial philosophy as Journal,
          Mind streams, and Settings. The project switcher already lives in
          the rail's SidebarProjects, so this view focuses purely on editing
          the selected project. */}
      <div
        className={isDesktopShell ? 'poly-sec-inner poly-sec-inner--projects' : undefined}
        style={
          isDesktopShell
            ? undefined
            : {
                maxWidth: 720,
                margin: '0 auto',
                padding: isMobile ? '28px 20px 96px' : '44px 32px 80px',
                width: '100%',
              }
        }
      >
        <div
          className={isDesktopShell ? 'poly-sec-projects-head' : 'flex items-start justify-between gap-6'}
          style={isDesktopShell ? undefined : { marginBottom: 24, flexWrap: isMobile ? 'wrap' : 'nowrap' }}
        >
          <div style={{ minWidth: 0 }}>
            <h1
              className={isDesktopShell ? 'poly-sec-title' : undefined}
              style={isDesktopShell ? undefined : { margin: 0, color: 'var(--text-primary)', fontSize: isMobile ? 28 : 30, fontWeight: 600, lineHeight: 1.1, letterSpacing: '-0.02em' }}
            >
              Projects
            </h1>
            <p
              className={isDesktopShell ? 'poly-sec-sub' : undefined}
              style={isDesktopShell ? undefined : { margin: '10px 0 0', color: 'var(--text-tertiary)', fontSize: 14, lineHeight: 1.55 }}
            >
              Organize threads into focused workspaces. Project instructions are carried into Luca&apos;s runtime when a thread belongs to the project.
            </p>
          </div>
          <button
            type="button"
            className={isDesktopShell ? 'luca-place-cta' : 'btn-primary'}
            onClick={() => setCreating(true)}
            style={
              isDesktopShell
                ? { flexShrink: 0, marginLeft: 0 }
                : { flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6, height: 34, padding: '0 13px', borderRadius: 8 }
            }
          >
            <Plus size={15} aria-hidden="true" />
            <span>New project</span>
          </button>
        </div>

        {isMobile && projects.length > 0 && (
          <div
            className={isDesktopShell ? 'poly-sec-projects-chips' : undefined}
            style={isDesktopShell ? undefined : { display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 14, marginBottom: 12 }}
          >
            {projects.map((p) => {
              const active = selected?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={isDesktopShell ? 'poly-mobile-subtab' : undefined}
                  data-active={active ? 'true' : undefined}
                  aria-current={active ? 'page' : undefined}
                  style={
                    isDesktopShell
                      ? undefined
                      : {
                          flex: 'none',
                          minHeight: 36,
                          padding: '0 12px',
                          borderRadius: 999,
                          border: active ? '1px solid var(--border-focus)' : '1px solid var(--border-faint)',
                          background: active ? 'var(--overlay-active)' : 'var(--surface-1)',
                          color: active ? 'var(--text-primary)' : 'var(--text-tertiary)',
                          fontSize: 13,
                          whiteSpace: 'nowrap',
                          cursor: 'pointer',
                        }
                  }
                  onClick={() => navigate(`/projects/${p.id}`)}
                >
                  {p.name}
                </button>
              );
            })}
          </div>
        )}

        {creating && (
          <section
            className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--pad poly-sec-project-create' : undefined}
            style={isDesktopShell ? undefined : { ...panelStyle, marginBottom: 20 }}
          >
            <label
              className={isDesktopShell ? 'poly-sec-field-label' : undefined}
              style={isDesktopShell ? undefined : labelStyle}
              htmlFor="new-project-name"
            >
              Project name
            </label>
            <div className="flex items-center gap-2">
              <input
                id="new-project-name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void handleCreateProject();
                  if (event.key === 'Escape') cancelCreating();
                }}
                autoFocus
                placeholder="Product launch, thesis, client work…"
                className={isDesktopShell ? 'poly-sec-input' : undefined}
                style={isDesktopShell ? undefined : inputStyle}
              />
              <button type="button" className="icon-btn" aria-label="Cancel" onClick={cancelCreating}><X size={15} aria-hidden="true" /></button>
              <button type="button" className="icon-btn" aria-label="Create project" onClick={handleCreateProject} disabled={!newName.trim()}><Plus size={15} aria-hidden="true" /></button>
            </div>
          </section>
        )}

        {/* Active project switcher lives in the rail-sidebar (SidebarProjects);
            this main view focuses on editing the selected project. */}
        {projectsLoading ? (
          <section className={isDesktopShell ? 'poly-sec-empty' : undefined} style={isDesktopShell ? undefined : panelStyle}>
            <p style={isDesktopShell ? { margin: 0 } : emptyStyle}>Loading projects…</p>
          </section>
        ) : projectsError ? (
          <section className={isDesktopShell ? 'poly-sec-alert' : undefined} style={isDesktopShell ? undefined : panelStyle}>
            <p style={isDesktopShell ? { margin: 0 } : errorStyle}>{projectsError}</p>
          </section>
        ) : projects.length === 0 ? (
          <section className={isDesktopShell ? 'poly-sec-empty' : undefined} style={isDesktopShell ? undefined : panelStyle}>
            <p style={isDesktopShell ? { margin: 0 } : emptyStyle}>No projects yet. Create one to start grouping threads.</p>
          </section>
        ) : (
          <div role="region" aria-label="Project details" style={{ minWidth: 0 }}>
            {!selected ? (
              <section className={isDesktopShell ? 'poly-sec-empty' : undefined} style={isDesktopShell ? undefined : panelStyle}>
                <p style={isDesktopShell ? { margin: 0 } : emptyStyle}>Select a project from the sidebar to edit, or create a new one.</p>
              </section>
            ) : (
              <div className={isDesktopShell ? 'flex flex-col gap-4' : 'flex flex-col gap-6'}>
                <section className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--pad' : undefined} style={isDesktopShell ? undefined : panelStyle}>
                  <div
                    className={isDesktopShell ? 'poly-sec-project-card-head' : 'flex items-center justify-between gap-4'}
                    style={isDesktopShell ? undefined : { marginBottom: 18 }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className={isDesktopShell ? 'poly-sec-label' : undefined} style={isDesktopShell ? { marginBottom: 0 } : sectionLabelStyle}>Project brief</div>
                      <h2
                        className={isDesktopShell ? 'poly-sec-project-card-title' : undefined}
                        style={isDesktopShell ? undefined : { margin: '6px 0 0', color: 'var(--text-primary)', fontSize: 22 }}
                      >
                        {selected.name}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button type="button" className="icon-btn" aria-label="Archive project" title="Archive project" onClick={() => handleArchiveProject(selected)}>
                        <Archive size={15} />
                      </button>
                      <button type="button" className="btn-primary" onClick={handleSaveProject} disabled={saving}>
                        <Save size={14} />
                        <span>{saving ? 'Saving…' : 'Save'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-3.5">
                    <label className="grid gap-1.5">
                      <span className={isDesktopShell ? 'poly-sec-field-label' : undefined} style={isDesktopShell ? { marginBottom: 0 } : labelStyle}>Name</span>
                      <input
                        value={draft.name}
                        onChange={(event) => setDraft((d) => ({ ...d, name: event.target.value }))}
                        className={isDesktopShell ? 'poly-sec-input' : undefined}
                        style={isDesktopShell ? undefined : inputStyle}
                      />
                    </label>
                    <label className="grid gap-1.5">
                      <span className={isDesktopShell ? 'poly-sec-field-label' : undefined} style={isDesktopShell ? { marginBottom: 0 } : labelStyle}>Description</span>
                      <textarea
                        value={draft.description}
                        onChange={(event) => setDraft((d) => ({ ...d, description: event.target.value }))}
                        rows={3}
                        className={isDesktopShell ? 'poly-sec-textarea' : undefined}
                        style={isDesktopShell ? undefined : textareaStyle}
                        placeholder="What this project is for."
                      />
                    </label>
                    <label className="grid gap-1.5">
                      <span className={isDesktopShell ? 'poly-sec-field-label' : undefined} style={isDesktopShell ? { marginBottom: 0 } : labelStyle}>Project instructions</span>
                      <textarea
                        value={draft.instructions}
                        onChange={(event) => setDraft((d) => ({ ...d, instructions: event.target.value }))}
                        rows={8}
                        className={isDesktopShell ? 'poly-sec-textarea' : undefined}
                        style={isDesktopShell ? undefined : textareaStyle}
                        placeholder="How Luca and project agents should approach work inside this project."
                      />
                    </label>
                  </div>
                </section>

                <section className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--pad' : undefined} style={isDesktopShell ? undefined : panelStyle}>
                  <div
                    className={isDesktopShell ? 'poly-sec-project-card-head' : 'flex items-center justify-between gap-4'}
                    style={isDesktopShell ? { marginBottom: 12 } : { marginBottom: 16 }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className={isDesktopShell ? 'poly-sec-label' : undefined} style={isDesktopShell ? { marginBottom: 0 } : sectionLabelStyle}>
                        <span>Project threads</span>
                        {isDesktopShell && <span className="poly-sec-count">{selectedThreads.length}</span>}
                      </div>
                      <p
                        className={isDesktopShell ? 'poly-sec-caption poly-sec-tabular' : undefined}
                        style={isDesktopShell ? { marginTop: 3 } : { margin: '6px 0 0', color: 'var(--text-tertiary)', fontSize: 13 }}
                      >
                        {selectedThreads.length} thread{selectedThreads.length === 1 ? '' : 's'} in this workspace.
                      </p>
                    </div>
                    <button type="button" className="btn-primary" onClick={handleNewProjectThread}>
                      <MessageCircle size={14} />
                      <span>New chat</span>
                    </button>
                  </div>

                  {selectedThreads.length === 0 ? (
                    <p style={isDesktopShell ? { margin: 0, fontSize: 'var(--text-ui)', color: 'hsl(var(--mn-ink-faint))' } : emptyStyle}>No threads assigned yet.</p>
                  ) : (
                    <div className={isDesktopShell ? 'poly-sec-thread-list' : 'flex flex-col gap-2'}>
                      {selectedThreads.map((thread) => (
                        <ThreadProjectRow
                          key={thread.id}
                          thread={thread}
                          actionLabel="Remove"
                          isDesktopShell={isDesktopShell}
                          onOpen={() => navigate(`/chat/${thread.id}`)}
                          onAction={() => moveThread(thread.id, null)}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <section className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--pad' : undefined} style={isDesktopShell ? undefined : panelStyle}>
                  <div className={isDesktopShell ? 'poly-sec-label' : undefined} style={isDesktopShell ? undefined : sectionLabelStyle}>Add existing thread</div>
                  <input
                    aria-label="Search unassigned threads"
                    value={threadSearch}
                    onChange={(event) => setThreadSearch(event.target.value)}
                    placeholder="Search unassigned threads…"
                    className={isDesktopShell ? 'poly-sec-input' : undefined}
                    style={isDesktopShell ? { marginBottom: 10 } : { ...inputStyle, margin: '12px 0' }}
                  />
                  {availableThreads.length === 0 ? (
                    <p style={isDesktopShell ? { margin: 0, fontSize: 'var(--text-ui)', color: 'hsl(var(--mn-ink-faint))' } : emptyStyle}>No unassigned matching threads.</p>
                  ) : (
                    <div className={isDesktopShell ? 'poly-sec-thread-list' : 'flex flex-col gap-2'}>
                      {availableThreads.map((thread) => (
                        <ThreadProjectRow
                          key={thread.id}
                          thread={thread}
                          actionLabel="Add"
                          isDesktopShell={isDesktopShell}
                          onOpen={() => navigate(`/chat/${thread.id}`)}
                          onAction={() => moveThread(thread.id, selected.id)}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ThreadProjectRow({
  thread,
  actionLabel,
  isDesktopShell,
  onOpen,
  onAction,
}: {
  thread: Thread;
  actionLabel: string;
  isDesktopShell: boolean;
  onOpen: () => void;
  onAction: () => void;
}) {
  if (isDesktopShell) {
    return (
      <div className="poly-sec-thread-row">
        <button type="button" onClick={onOpen} className="poly-sec-thread-open">
          <span className="poly-sec-thread-title">{threadTitle(thread)}</span>
          <span className="poly-sec-thread-date">{formatProjectDate(thread.updated_at)}</span>
        </button>
        <button
          type="button"
          onClick={onAction}
          className="poly-sec-thread-action"
          data-action={actionLabel.toLowerCase()}
        >
          {actionLabel}
        </button>
      </div>
    );
  }
  return (
    <div style={threadRowStyle}>
      <button type="button" onClick={onOpen} style={threadOpenStyle}>
        <span style={{ color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{threadTitle(thread)}</span>
        <span style={{ color: 'var(--text-ghost)', fontSize: 10, fontFamily: 'var(--font-mono)' }}>{formatProjectDate(thread.updated_at)}</span>
      </button>
      <button type="button" onClick={onAction} style={smallButtonStyle}>{actionLabel}</button>
    </div>
  );
}

const panelStyle: CSSProperties = {
  background: 'var(--surface-1)',
  border: '1px solid var(--border-faint)',
  borderRadius: 12,
  padding: 22,
  boxShadow: 'inset 0 1px 0 0 rgba(255, 255, 255, 0.025)',
};

const sectionLabelStyle: CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 10,
  letterSpacing: 'var(--track-meta)',
  color: 'var(--text-ghost)',
  textTransform: 'uppercase',
};

const labelStyle: CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 10,
  letterSpacing: 'var(--track-meta)',
  color: 'var(--text-ghost)',
  textTransform: 'uppercase',
};

const inputStyle: CSSProperties = {
  width: '100%',
  minHeight: 36,
  borderRadius: 8,
  border: '1px solid var(--border-faint)',
  background: 'var(--surface-muted)',
  color: 'var(--text-primary)',
  padding: '0 12px',
  outline: 'none',
  fontSize: 13,
};

const textareaStyle: CSSProperties = {
  ...inputStyle,
  minHeight: undefined,
  padding: 12,
  resize: 'vertical',
  lineHeight: 1.6,
};

const threadRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  gap: 10,
  alignItems: 'center',
  border: '1px solid var(--border-faint)',
  borderRadius: 8,
  padding: 10,
};

const threadOpenStyle: CSSProperties = {
  minWidth: 0,
  textAlign: 'left',
  display: 'grid',
  gap: 4,
};

const smallButtonStyle: CSSProperties = {
  border: '1px solid var(--border-faint)',
  borderRadius: 8,
  color: 'var(--text-tertiary)',
  padding: '6px 10px',
  fontSize: 12,
};

const emptyStyle: CSSProperties = {
  color: 'var(--text-ghost)',
  fontSize: 13,
  lineHeight: 1.65,
};

const errorStyle: CSSProperties = {
  color: 'var(--danger)',
  fontSize: 13,
  lineHeight: 1.65,
};
