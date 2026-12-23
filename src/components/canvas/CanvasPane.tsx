import { useEffect, useMemo, useRef, useState } from 'react';
import ArtifactRenderer from '@/components/canvas/ArtifactRenderer';
import { useArtifactStore, type Artifact } from '@/stores/artifactStore';
import { useCanvasStore, CANVAS_MIN_WIDTH, CANVAS_MAX_WIDTH } from '@/stores/canvasStore';

/**
 * The artifact canvas — a side pane that opens like Claude Artifacts /
 * ChatGPT Canvas. Rendered inside `.chat-view`; the open/closed slide and the
 * chat reflow are driven by `data-canvas-open` + the `--canvas-w` CSS var that
 * ChatView sets. Resizing writes `--canvas-w` directly during the drag (no
 * ChatView re-render) and commits to the store on release.
 */
export default function CanvasPane() {
  const isOpen = useCanvasStore((s) => s.isOpen);
  const activeId = useCanvasStore((s) => s.activeArtifactId);
  const view = useCanvasStore((s) => s.view);
  const fullscreen = useCanvasStore((s) => s.fullscreen);
  const setView = useCanvasStore((s) => s.setView);
  const setFullscreen = useCanvasStore((s) => s.setFullscreen);
  const setWidth = useCanvasStore((s) => s.setWidth);
  const close = useCanvasStore((s) => s.close);

  const byThread = useArtifactStore((s) => s.byThread);
  const loadOne = useArtifactStore((s) => s.loadOne);
  const [loaded, setLoaded] = useState<Artifact | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const fromThread = useMemo(() => {
    if (!activeId) return null;
    for (const list of Object.values(byThread)) {
      const a = list.find((x) => x.id === activeId);
      if (a) return a;
    }
    return null;
  }, [byThread, activeId]);

  const artifact = fromThread || (loaded && loaded.id === activeId ? loaded : null);

  // Fall back to a direct fetch if the artifact isn't already in the thread cache.
  useEffect(() => {
    if (!activeId || fromThread) {
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoadError(null);
    loadOne(activeId)
      .then((item) => {
        if (cancelled) return;
        if (item) {
          setLoaded(item);
        } else {
          setLoaded(null);
          setLoadError('Artifact could not be found.');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoaded(null);
        setLoadError(err instanceof Error ? err.message : 'Failed to load artifact.');
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, fromThread, loadOne, retryNonce]);

  // Clean up any active drag resize listeners on unmount.
  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  // Esc closes (when not consumed by a child modal/dialog).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (fullscreen) setFullscreen(false);
      else close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, fullscreen, close, setFullscreen]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    dragCleanupRef.current?.();
    const root = document.querySelector('.chat-view') as HTMLElement | null;
    document.body.setAttribute('data-canvas-resizing', '1');
    let w = useCanvasStore.getState().width;
    const onMove = (ev: MouseEvent) => {
      w = Math.max(CANVAS_MIN_WIDTH, Math.min(CANVAS_MAX_WIDTH, window.innerWidth - ev.clientX));
      if (root) root.style.setProperty('--canvas-w', `${w}px`);
    };
    const cleanup = (commit: boolean) => {
      document.body.removeAttribute('data-canvas-resizing');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (dragCleanupRef.current === cancelCleanup) {
        dragCleanupRef.current = null;
      }
      if (commit) setWidth(w);
    };
    const onUp = () => cleanup(true);
    const cancelCleanup = () => cleanup(false);
    dragCleanupRef.current = cancelCleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // When closed, don't render the pane at all. This eliminates the white edge
  // sliver caused by the pane's background + border-left + a still-mounted
  // iframe painting under the translated-off container.
  if (!isOpen) return null;

  return (
    <aside className="canvas-pane" data-fullscreen={fullscreen ? 'true' : undefined} aria-hidden={!isOpen}>
      <div className="canvas-resize-handle" onMouseDown={startResize} role="separator" aria-label="Resize canvas" />
      <div className="canvas-pane-inner">
        {artifact ? (
          <ArtifactRenderer
            artifact={artifact}
            fill
            view={view}
            onViewChange={setView}
            onClose={close}
            onToggleFullscreen={() => setFullscreen(!fullscreen)}
            isFullscreen={fullscreen}
            inCanvas
          />
        ) : (
          <div className="canvas-empty" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, height: '100%', padding: 24, textAlign: 'center', color: 'var(--text-faint)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
            {loadError ? (
              <>
                <span role="alert" style={{ color: 'var(--text-secondary)' }}>{loadError}</span>
                <button
                  type="button"
                  className="code-icon-btn"
                  style={{ height: 28, padding: '0 12px', width: 'auto' }}
                  onClick={() => setRetryNonce((n) => n + 1)}
                >
                  Retry
                </button>
              </>
            ) : (
              <span>{activeId ? 'Loading artifact…' : 'No artifact selected'}</span>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
