import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, MessageCircle, Plus, Save, X } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useProjectStore, threadsForProject, type Project } from '@/stores/projectStore';
import { useThreadStore, type Thread } from '@/stores/threadStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useToast } from '@/hooks/use-toast';
import { useIsMobile } from '@/hooks/use-mobile';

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
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const user = useAuthStore((s) => s.user);
  const activePanelStyle = isDesktopShell ? desktopPanelStyle : panelStyle;
  const activeSectionLabelStyle = isDesktopShell ? desktopSectionLabelStyle : sectionLabelStyle;
  const activeLabelStyle = isDesktopShell ? desktopLabelStyle : labelStyle;
  const activeInputStyle = isDesktopShell ? desktopInputStyle : inputStyle;
  const activeTextareaStyle = isDesktopShell ? desktopTextareaStyle : textareaStyle;
  const activeEmptyStyle = isDesktopShell ? desktopEmptyStyle : emptyStyle;
  const activeErrorStyle = isDesktopShell ? desktopErrorStyle : errorStyle;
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
  const [creating, setCreating] = useState(false);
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
    if (!projectId && projects[0]) {
      navigate(`/projects/${projects[0].id}`, { replace: true });
    }
  }, [navigate, projectId, projects]);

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
    <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
      {/* Centered reading column — same editorial philosophy as Journal,
          Mind streams, and Settings. The project switcher already lives in
          the rail's SidebarProjects, so this view focuses purely on editing
          the selected project. */}
      <div style={{
        maxWidth: 720,
        margin: '0 auto',
        padding: isMobile ? '28px 20px 96px' : '44px 32px 80px',
        width: '100%',
      }}>
        <div className="flex items-start justify-between gap-6" style={{ marginBottom: 24, flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
          <div>
            <h1 style={{ margin: 0, color: 'var(--text-primary)', fontSize: isMobile ? 28 : 30, fontWeight: 600, lineHeight: 1.1, letterSpacing: '-0.02em' }}>Projects</h1>
            <p style={{ margin: '10px 0 0', color: 'var(--text-tertiary)', fontSize: 14, lineHeight: 1.55 }}>
              Organize threads into focused workspaces. Project instructions are carried into Luca&apos;s runtime when a thread belongs to the project.
            </p>
          </div>
          <button type="button" className="luca-place-cta" onClick={() => setCreating(true)} style={{ flexShrink: 0, marginLeft: 0 }}>
            <Plus size={15} />
            <span>New project</span>
          </button>
        </div>

        {isMobile && projects.length > 0 && (
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 14, marginBottom: 12 }}>
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                className="poly-mobile-subtab"
                data-active={selected?.id === p.id ? 'true' : undefined}
                onClick={() => navigate(`/projects/${p.id}`)}
              >
                {p.name}
              </button>
            ))}
          </div>
        )}

        {creating && (
          <section style={activePanelStyle}>
            <label style={activeLabelStyle} htmlFor="new-project-name">Project name</label>
            <div className="flex gap-2">
              <input
                id="new-project-name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void handleCreateProject();
                  if (event.key === 'Escape') setCreating(false);
                }}
                autoFocus
                placeholder="Product launch, thesis, client work..."
                style={activeInputStyle}
              />
              <button type="button" className="icon-btn" aria-label="Cancel" onClick={() => setCreating(false)}><X size={15} /></button>
              <button type="button" className="icon-btn" aria-label="Create project" onClick={handleCreateProject} disabled={!newName.trim()}><Plus size={15} /></button>
            </div>
          </section>
        )}

        {/* Active project switcher lives in the rail-sidebar (SidebarProjects);
            this main view focuses on editing the selected project. */}
        {projectsLoading ? (
          <section style={activePanelStyle}>
            <p style={activeEmptyStyle}>Loading projects...</p>
          </section>
        ) : projectsError ? (
          <section style={activePanelStyle}>
            <p style={activeErrorStyle}>{projectsError}</p>
          </section>
        ) : projects.length === 0 ? (
          <section style={activePanelStyle}>
            <p style={activeEmptyStyle}>No projects yet. Create one to start grouping threads.</p>
          </section>
        ) : (
          <main style={{ minWidth: 0 }}>
            {!selected ? (
              <section style={activePanelStyle}>
                <p style={activeEmptyStyle}>Select a project from the sidebar to edit, or create a new one.</p>
              </section>
            ) : (
              <div className="flex flex-col gap-6">
                <section style={activePanelStyle}>
                  <div className="flex items-center justify-between gap-4" style={{ marginBottom: 18 }}>
                    <div>
                      <div style={activeSectionLabelStyle}>Project brief</div>
                      <h2 style={{ margin: '6px 0 0', color: 'var(--text-primary)', fontSize: isDesktopShell ? '1.375rem' : 22 }}>{selected.name}</h2>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" className="icon-btn" aria-label="Archive project" title="Archive project" onClick={() => handleArchiveProject(selected)}>
                        <Archive size={15} />
                      </button>
                      <button type="button" className="btn-primary" onClick={handleSaveProject} disabled={saving}>
                        <Save size={14} />
                        <span>{saving ? 'Saving...' : 'Save'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-4">
                    <label className="grid gap-2">
                      <span style={activeLabelStyle}>Name</span>
                      <input value={draft.name} onChange={(event) => setDraft((d) => ({ ...d, name: event.target.value }))} style={activeInputStyle} />
                    </label>
                    <label className="grid gap-2">
                      <span style={activeLabelStyle}>Description</span>
                      <textarea
                        value={draft.description}
                        onChange={(event) => setDraft((d) => ({ ...d, description: event.target.value }))}
                        rows={3}
                        style={activeTextareaStyle}
                        placeholder="What this project is for."
                      />
                    </label>
                    <label className="grid gap-2">
                      <span style={activeLabelStyle}>Project instructions</span>
                      <textarea
                        value={draft.instructions}
                        onChange={(event) => setDraft((d) => ({ ...d, instructions: event.target.value }))}
                        rows={8}
                        style={activeTextareaStyle}
                        placeholder="How Luca and project agents should approach work inside this project."
                      />
                    </label>
                  </div>
                </section>

                <section style={activePanelStyle}>
                  <div className="flex items-center justify-between gap-4" style={{ marginBottom: 16 }}>
                    <div>
                      <div style={activeSectionLabelStyle}>Project threads</div>
                      <p style={{ margin: '6px 0 0', color: 'var(--text-tertiary)', fontSize: isDesktopShell ? '0.8125rem' : 13 }}>
                        {selectedThreads.length} thread{selectedThreads.length === 1 ? '' : 's'} in this workspace.
                      </p>
                    </div>
                    <button type="button" className="btn-primary" onClick={handleNewProjectThread}>
                      <MessageCircle size={14} />
                      <span>New chat</span>
                    </button>
                  </div>

                  {selectedThreads.length === 0 ? (
                    <p style={activeEmptyStyle}>No threads assigned yet.</p>
                  ) : (
                    <div className={isDesktopShell ? 'flex flex-col' : 'flex flex-col gap-2'}>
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

                <section style={activePanelStyle}>
                  <div style={activeSectionLabelStyle}>Add existing thread</div>
                  <input
                    aria-label="Search unassigned threads"
                    value={threadSearch}
                    onChange={(event) => setThreadSearch(event.target.value)}
                    placeholder="Search unassigned threads..."
                    style={{ ...activeInputStyle, margin: '12px 0' }}
                  />
                  {availableThreads.length === 0 ? (
                    <p style={activeEmptyStyle}>No unassigned matching threads.</p>
                  ) : (
                    <div className={isDesktopShell ? 'flex flex-col' : 'flex flex-col gap-2'}>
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
          </main>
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
  return (
    <div style={isDesktopShell ? desktopThreadRowStyle : threadRowStyle}>
      <button type="button" onClick={onOpen} style={threadOpenStyle}>
        <span style={{ color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{threadTitle(thread)}</span>
        <span style={{ color: 'var(--text-ghost)', fontSize: isDesktopShell ? '0.6875rem' : 10, fontFamily: 'var(--font-mono)' }}>{formatProjectDate(thread.updated_at)}</span>
      </button>
      <button type="button" onClick={onAction} style={isDesktopShell ? desktopSmallButtonStyle : smallButtonStyle}>{actionLabel}</button>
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

const projectRowStyle: CSSProperties = {
  width: '100%',
  display: 'grid',
  gridTemplateColumns: '18px minmax(0, 1fr)',
  gap: 10,
  alignItems: 'start',
  textAlign: 'left',
  borderRadius: 8,
  border: '1px solid var(--border-faint)',
  padding: '10px 11px',
  color: 'var(--text-tertiary)',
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

const desktopPanelStyle: CSSProperties = {
  background: 'hsl(var(--mn-raised))',
  border: 'none',
  borderRadius: 12,
  padding: 22,
  boxShadow: 'none',
};

const desktopSectionLabelStyle: CSSProperties = {
  fontFamily: 'var(--font-ui, var(--font-sans))',
  fontSize: '0.6875rem',
  fontWeight: 500,
  letterSpacing: '0.01em',
  color: 'hsl(var(--mn-ink-faint))',
  textTransform: 'none',
};

const desktopLabelStyle: CSSProperties = {
  ...desktopSectionLabelStyle,
};

const desktopInputStyle: CSSProperties = {
  ...inputStyle,
  border: 'none',
  background: 'hsl(var(--mn-hover))',
  fontSize: '0.8125rem',
};

const desktopTextareaStyle: CSSProperties = {
  ...desktopInputStyle,
  minHeight: undefined,
  padding: 12,
  resize: 'vertical',
  lineHeight: 1.6,
};

const desktopThreadRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  gap: 10,
  alignItems: 'center',
  border: 'none',
  borderBottom: '1px solid hsl(var(--mn-ink) / 0.08)',
  borderRadius: 0,
  padding: '10px 2px',
};

const desktopSmallButtonStyle: CSSProperties = {
  border: 'none',
  background: 'hsl(var(--mn-hover))',
  borderRadius: 8,
  color: 'hsl(var(--mn-ink-muted))',
  padding: '6px 10px',
  fontSize: '0.75rem',
};

const desktopEmptyStyle: CSSProperties = {
  color: 'hsl(var(--mn-ink-faint))',
  fontSize: '0.8125rem',
  lineHeight: 1.65,
};

const desktopErrorStyle: CSSProperties = {
  color: 'var(--danger)',
  fontSize: '0.8125rem',
  lineHeight: 1.65,
};
