import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Download, FileText, Folder, RefreshCw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import '@/styles/shell-secondary.css';

type WorkspaceFile = {
  name: string;
  path: string;
  size: number | null;
  updated_at: string | null;
  is_folder: boolean;
};

function formatBytes(value: number | null) {
  if (!value) return '';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(value: string | null) {
  if (!value) return '';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function parentFolderPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

export default function WorkspaceView() {
  const { toast } = useToast();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const activeAgentName =
    availableAgents.find((agent) => agent.id === activeAgentId)?.name || 'Your companion';

  const [currentPath, setCurrentPath] = useState('');
  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const [selected, setSelected] = useState<{ path: string; content: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (targetPath = currentPath) => {
    setLoading(true);
    const { data, error } = await supabase.functions.invoke('anima-workspace-file', {
      body: { operation: 'list', path: targetPath },
    });
    if (error) {
      if (!error.message.toLowerCase().includes('failed to send')) {
        toast({ title: 'Workspace unavailable', description: error.message, variant: 'destructive' });
      }
      setFiles([]);
    } else {
      setFiles((data?.files || []) as WorkspaceFile[]);
    }
    setLoading(false);
  }, [currentPath, toast]);

  async function readFile(path: string) {
    const { data, error } = await supabase.functions.invoke('anima-workspace-file', {
      body: { operation: 'read', path },
    });
    if (error) {
      toast({ title: 'Could not read file', description: error.message, variant: 'destructive' });
      return;
    }
    setSelected({ path, content: data?.content || '' });
  }

  function openFolder(path: string) {
    setSelected(null);
    setCurrentPath(path);
  }

  function downloadSelected() {
    if (!selected) return;
    const blob = new Blob([selected.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = selected.path.split('/').pop() || 'workspace-file.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    void load(currentPath);
  }, [currentPath, load]);

  return (
    <div className={isDesktopShell ? 'poly-sec poly-sec--wide poly-sec-scroll' : 'flex flex-col flex-1 min-h-0 overflow-y-auto'}>
      <div
        className={isDesktopShell ? 'poly-sec-inner' : 'profile-page-frame workspace-page-frame'}
        style={isDesktopShell ? { maxWidth: 1080 } : { padding: '44px 48px 80px', maxWidth: 1080 }}
      >
        <div className="flex items-start justify-between gap-6" style={{ marginBottom: isDesktopShell ? 24 : 36 }}>
          <div style={{ minWidth: 0 }}>
            {!isDesktopShell && (
              <div
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  letterSpacing: 'var(--track-mono)',
                  color: 'var(--text-ghost)',
                  textTransform: 'uppercase',
                  marginBottom: 12,
                }}
              >
                § L6 / workspace
              </div>
            )}
            <h1
              className={isDesktopShell ? 'poly-sec-title' : undefined}
              style={
                isDesktopShell
                  ? undefined
                  : {
                      fontFamily: 'var(--font-sans)',
                      fontSize: 42,
                      lineHeight: 1,
                      color: 'var(--text-primary)',
                      margin: 0,
                    }
              }
            >
              Workspace files
            </h1>
            {isDesktopShell && (
              <p className="poly-sec-sub">
                Files saved in {activeAgentName}&apos;s workspace.
              </p>
            )}
          </div>
          <button
            type="button"
            title="Refresh"
            aria-label="Refresh workspace files"
            onClick={() => void load(currentPath)}
            style={
              isDesktopShell
                ? {
                    width: 34,
                    height: 34,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 'var(--r-control)',
                    border: 'none',
                    background: 'var(--luca-plate-fill)',
                    color: 'hsl(var(--mn-ink-muted))',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }
                : {
                    width: 36,
                    height: 36,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 8,
                    border: '1px solid var(--border-faint)',
                    background: 'var(--surface-raised)',
                    color: 'var(--text-tertiary)',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }
            }
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
        </div>

        <div
          className="workspace-grid grid gap-6"
          style={{ gridTemplateColumns: 'minmax(240px, 340px) minmax(0, 1fr)' }}
        >
          <section
            className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--pad' : undefined}
            style={isDesktopShell ? undefined : { borderTop: '1px solid var(--border-faint)', paddingTop: 18 }}
          >
            {currentPath && (
              <div
                className="flex items-center gap-2"
                style={{
                  marginBottom: 12,
                  paddingBottom: 10,
                  borderBottom: isDesktopShell
                    ? '0.5px solid var(--luca-plate-rule)'
                    : '1px solid var(--border-faint)',
                }}
              >
                <button
                  type="button"
                  onClick={() => openFolder(parentFolderPath(currentPath))}
                  aria-label="Go up one folder"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    border: 'none',
                    background: 'transparent',
                    color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : 'var(--text-tertiary)',
                    fontSize: 12,
                    cursor: 'pointer',
                    padding: '4px 6px',
                    borderRadius: 6,
                  }}
                >
                  <ArrowLeft size={13} aria-hidden="true" />
                  <span>Up</span>
                </button>
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 11,
                    color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={currentPath}
                >
                  /{currentPath}
                </span>
              </div>
            )}

            {loading ? (
              <p
                style={{
                  margin: 0,
                  color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)',
                  fontSize: isDesktopShell ? 'var(--text-ui)' : 14,
                }}
              >
                Loading workspace…
              </p>
            ) : files.length === 0 ? (
              <p
                style={{
                  margin: 0,
                  color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)',
                  fontSize: isDesktopShell ? 'var(--text-ui)' : 14,
                  lineHeight: 1.65,
                }}
              >
                {currentPath
                  ? 'This folder is empty.'
                  : `No files yet. ${activeAgentName} has not written anything to the workspace.`}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {files.map((file) => {
                  const isSelected = selected?.path === file.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => (file.is_folder ? openFolder(file.path) : void readFile(file.path))}
                      aria-current={isSelected ? 'true' : undefined}
                      style={
                        isDesktopShell
                          ? {
                              width: '100%',
                              display: 'grid',
                              gridTemplateColumns: file.is_folder ? '18px minmax(0, 1fr) 14px' : '18px minmax(0, 1fr)',
                              gap: 10,
                              alignItems: 'center',
                              textAlign: 'left',
                              borderRadius: 'var(--r-control)',
                              border: 'none',
                              background: isSelected ? 'var(--luca-plate-hover)' : 'transparent',
                              color: 'hsl(var(--mn-ink))',
                              padding: '9px 10px',
                              cursor: 'pointer',
                            }
                          : {
                              width: '100%',
                              display: 'grid',
                              gridTemplateColumns: file.is_folder ? '18px minmax(0, 1fr) 14px' : '18px minmax(0, 1fr)',
                              gap: 10,
                              alignItems: 'center',
                              textAlign: 'left',
                              borderRadius: 8,
                              border: isSelected ? '1px solid var(--border-focus)' : '1px solid var(--border-faint)',
                              background: isSelected ? 'var(--surface-raised)' : 'transparent',
                              color: 'var(--text-primary)',
                              padding: '10px 11px',
                              cursor: 'pointer',
                            }
                      }
                    >
                      {file.is_folder ? (
                        <Folder size={15} aria-hidden="true" style={{ color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : undefined }} />
                      ) : (
                        <FileText size={15} aria-hidden="true" style={{ color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : undefined }} />
                      )}
                      <span className="min-w-0">
                        <span style={{ display: 'block', fontSize: 13, overflowWrap: 'anywhere' }}>{file.name}</span>
                        {(file.size || file.updated_at) && (
                          <span
                            style={{
                              display: 'block',
                              color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)',
                              fontFamily: 'var(--font-mono)',
                              fontSize: 10,
                              marginTop: 3,
                            }}
                          >
                            {[formatBytes(file.size), formatTime(file.updated_at)].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </span>
                      {file.is_folder && (
                        <ChevronRight size={14} aria-hidden="true" style={{ color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)' }} />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section
            className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--pad' : undefined}
            style={isDesktopShell ? { minWidth: 0 } : { borderTop: '1px solid var(--border-faint)', paddingTop: 18, minWidth: 0 }}
          >
            {selected ? (
              <>
                <div className="flex items-center justify-between gap-4" style={{ marginBottom: 14 }}>
                  <h2
                    style={{
                      margin: 0,
                      color: isDesktopShell ? 'hsl(var(--mn-ink))' : 'var(--text-primary)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: 13,
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {selected.path}
                  </h2>
                  <button
                    type="button"
                    title="Download"
                    aria-label={`Download ${selected.path}`}
                    onClick={downloadSelected}
                    style={
                      isDesktopShell
                        ? {
                            width: 32,
                            height: 32,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: 'var(--r-control)',
                            border: 'none',
                            background: 'hsl(var(--mn-ink) / 0.06)',
                            color: 'hsl(var(--mn-ink-muted))',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }
                        : {
                            width: 34,
                            height: 34,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: 8,
                            border: '1px solid var(--border-faint)',
                            background: 'var(--surface-raised)',
                            color: 'var(--text-tertiary)',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }
                    }
                  >
                    <Download size={15} aria-hidden="true" />
                  </button>
                </div>
                <pre
                  style={{
                    margin: 0,
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    color: isDesktopShell ? 'hsl(var(--mn-ink))' : 'var(--text-body)',
                    background: isDesktopShell ? 'hsl(var(--mn-recess))' : 'var(--surface-muted)',
                    border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
                    borderRadius: isDesktopShell ? 'var(--r-control)' : 8,
                    padding: 16,
                    fontSize: 12,
                    lineHeight: 1.6,
                    maxHeight: 560,
                    overflow: 'auto',
                  }}
                >
                  {selected.content}
                </pre>
              </>
            ) : (
              <p
                style={{
                  margin: 0,
                  color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)',
                  fontSize: isDesktopShell ? 'var(--text-ui)' : 14,
                }}
              >
                Select a workspace file to read it.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
