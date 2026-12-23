import { useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Eye, RefreshCw, Copy, Check, Download, ExternalLink, X, Maximize2, Minimize2, ArrowUpRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import RichBody from '@/components/rich/RichBody';
import CodeBlock from '@/components/rich/CodeBlock';
import type { Artifact } from '@/stores/artifactStore';
import { useAuthStore } from '@/stores/authStore';
import { useThemeStore } from '@/stores/themeStore';
import { buildHtmlDoc, buildReactRuntimeDoc, buildStandaloneHtmlDoc } from './artifactRuntime';
import SimulationCard from '@/components/simulations/SimulationCard';
import PublishArtifactToWorksModal from '@/components/commons/PublishArtifactToWorksModal';

const EXT_FOR_KIND: Record<string, string> = {
  html: 'html', svg: 'svg', mermaid: 'mmd', markdown: 'md', react: 'tsx', simulation: 'json',
};

const LANG_FOR_KIND: Record<string, string> = {
  html: 'html', svg: 'xml', mermaid: 'mermaid', markdown: 'markdown', react: 'tsx', simulation: 'json',
};

/** Diagnostics posted by the artifact iframe runtime (artifactRuntime.ts). */
export interface RuntimeMessage {
  __artifact: true;
  type: 'ready' | 'error' | 'console';
  kind?: string;
  level?: string;
  message?: string;
  stack?: string;
  args?: string[];
}

function MermaidView({ source }: { source: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    (async () => {
      try {
        const m = (await import('mermaid')).default;
        m.initialize({
          startOnLoad: false,
          theme: resolvedDark ? 'dark' : 'neutral',
          securityLevel: 'strict',
          suppressErrorRendering: true,
          fontFamily: 'JetBrains Mono, monospace',
        });
        const id = `mmd-${Math.random().toString(36).slice(2, 9)}`;
        const { svg } = await m.render(id, source);
        if (!cancelled && ref.current) ref.current.innerHTML = svg;
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to render diagram');
      }
    })();
    return () => { cancelled = true; };
  }, [source, resolvedDark]);

  if (error) {
    return (
      <div style={{ padding: 16 }}>
        <div style={{ color: 'var(--text-soft)', fontFamily: 'var(--font-mono)', fontSize: 11, marginBottom: 8 }}>mermaid error</div>
        <pre style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 12, whiteSpace: 'pre-wrap' }}>{error}</pre>
      </div>
    );
  }
  return <div ref={ref} className="mermaid-host" style={{ display: 'flex', justifyContent: 'center', padding: 24, background: 'var(--surface-1)' }} />;
}

interface ArtifactRendererProps {
  artifact: Artifact;
  /** For self-contained HTML that doesn't need CDN scripts, popups or forms. */
  standaloneHtml?: boolean;
  /** Inline compact card (320px). */
  compact?: boolean;
  /** Fill the parent (canvas pane / fullscreen) instead of a fixed height. */
  fill?: boolean;
  /** Header presentation: full toolbar (default) or whisper-quiet floating bottom-right controls. */
  chrome?: 'toolbar' | 'floating';
  /** Controlled preview/code toggle. */
  view?: 'preview' | 'code';
  onViewChange?: (view: 'preview' | 'code') => void;
  /** When set, shows a close (X) button (canvas pane). */
  onClose?: () => void;
  /** When set, shows a fullscreen toggle. */
  onToggleFullscreen?: () => void;
  isFullscreen?: boolean;
  /** In the canvas, the external-link opens /canvas/:id in a NEW tab rather than navigating. */
  inCanvas?: boolean;
  /** Receives runtime diagnostics from the iframe (Phase 2 console). */
  onRuntimeMessage?: (msg: RuntimeMessage) => void;
}

export default function ArtifactRenderer({
  artifact,
  standaloneHtml = false,
  compact = false,
  fill = false,
  chrome = 'toolbar',
  view: viewProp,
  onViewChange,
  onClose,
  onToggleFullscreen,
  isFullscreen = false,
  inCanvas = false,
  onRuntimeMessage,
}: ArtifactRendererProps) {
  const navigate = useNavigate();
  const signedIn = useAuthStore((s) => Boolean(s.user));
  const [internalView, setInternalView] = useState<'preview' | 'code'>('preview');
  const view = viewProp ?? internalView;
  const setView = (v: 'preview' | 'code') => {
    if (onViewChange) onViewChange(v);
    else setInternalView(v);
  };
  const [iframeKey, setIframeKey] = useState(0);
  const [copied, setCopied] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const ext = EXT_FOR_KIND[artifact.kind] || 'txt';
  const lang = LANG_FOR_KIND[artifact.kind] || 'text';
  const isFrameKind = artifact.kind === 'html' || artifact.kind === 'svg' || artifact.kind === 'react';
  const canPublishToWorks =
    signedIn &&
    !compact &&
    (artifact.kind === 'html' || artifact.kind === 'svg' || artifact.kind === 'react' || artifact.kind === 'markdown');

  // Forward iframe runtime diagnostics (only from THIS artifact's frame).
  useEffect(() => {
    if (!onRuntimeMessage) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data && e.data.__artifact && e.source === iframeRef.current?.contentWindow) {
        onRuntimeMessage(e.data as RuntimeMessage);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [onRuntimeMessage]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 1400);
    } catch { /* no-op */ }
  };
  const download = () => {
    const blob = new Blob([artifact.content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${(artifact.title || 'artifact').replace(/\s+/g, '-').toLowerCase()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const frameHeight = fill ? '100%' : (compact ? 320 : 620);
  const codeMaxHeight = fill ? undefined : (compact ? 320 : 620);

  const previewBody = useMemo(() => {
    if (view === 'code') {
      return (
        <div style={{ background: 'var(--floor)', height: fill ? '100%' : undefined, maxHeight: codeMaxHeight, overflow: 'auto' }}>
          <CodeBlock lang={lang} source={artifact.content} />
        </div>
      );
    }
    if (artifact.kind === 'markdown') {
      return <div style={{ padding: 18, background: 'var(--surface-1)', height: fill ? '100%' : undefined, overflow: 'auto' }}><RichBody source={artifact.content} /></div>;
    }
    if (artifact.kind === 'mermaid') {
      return <MermaidView source={artifact.content} />;
    }
    if (artifact.kind === 'simulation') {
      return <SimulationCard artifact={artifact} compact={compact} fill={fill} inCanvas={inCanvas} />;
    }
    if (isFrameKind) {
      const srcDoc = artifact.kind === 'react' ? buildReactRuntimeDoc(artifact.content)
        : standaloneHtml ? buildStandaloneHtmlDoc(artifact.content) : buildHtmlDoc(artifact.content);
      const iframeBg = artifact.kind === 'svg'
        ? 'var(--surface-1)'
        : chrome === 'floating'
          ? (resolvedDark ? '#050608' : 'var(--surface-1, #ffffff)')
          : '#fff';
      return (
        <iframe
          ref={iframeRef}
          key={`${artifact.id}:${artifact.version}:${iframeKey}`}
          title={artifact.title || 'Artifact preview'}
          sandbox={standaloneHtml ? 'allow-scripts' : 'allow-scripts allow-popups allow-forms allow-modals'}
          referrerPolicy={standaloneHtml ? 'no-referrer' : undefined}
          srcDoc={srcDoc}
          style={{
            width: '100%',
            height: frameHeight,
            border: 'none',
            background: iframeBg,
            display: 'block',
          }}
        />
      );
    }
    return (
      <pre style={{ margin: 0, padding: 16, color: 'var(--text-body)', background: 'var(--surface-1)', fontSize: 12, lineHeight: 1.6, height: fill ? '100%' : undefined, maxHeight: codeMaxHeight, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
        {artifact.content}
      </pre>
    );
  }, [view, artifact, fill, compact, chrome, iframeKey, lang, frameHeight, codeMaxHeight, isFrameKind, inCanvas, standaloneHtml, resolvedDark]);

  const canRefresh = view === 'preview' && isFrameKind;

  if (chrome === 'floating') {
    return (
      <div
        className="artifact-renderer artifact-renderer--floating"
        style={{
          position: 'relative',
          width: '100%',
          height: fill ? '100%' : undefined,
          overflow: 'hidden',
          background: resolvedDark ? '#050608' : 'var(--surface-1, #ffffff)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {previewBody}
        </div>
        <div className="pc-stage-ctl" role="toolbar" aria-label="Piece view controls">
          <button
            type="button"
            className="pc-stage-ctl__btn"
            data-active={view === 'preview' ? 'true' : 'false'}
            aria-pressed={view === 'preview'}
            onClick={() => setView('preview')}
          >
            <span>Preview</span>
          </button>
          <button
            type="button"
            className="pc-stage-ctl__btn"
            data-active={view === 'code' ? 'true' : 'false'}
            aria-pressed={view === 'code'}
            onClick={() => setView('code')}
          >
            <Code2 size={12} />
            <span>Code</span>
          </button>
          {view === 'code' ? (
            <button
              type="button"
              className="pc-stage-ctl__btn pc-stage-ctl__btn--icon"
              onClick={copy}
              title={copied ? 'Copied' : 'Copy code'}
              aria-label={copied ? 'Copied' : 'Copy code'}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
            </button>
          ) : null}
          {onToggleFullscreen ? (
            <button
              type="button"
              className="pc-stage-ctl__btn pc-stage-ctl__btn--icon"
              onClick={onToggleFullscreen}
              title={isFullscreen ? 'Exit fullscreen' : 'Expand fullscreen'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Expand fullscreen'}
            >
              {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="artifact-renderer" style={{
      border: fill ? 'none' : '1px solid var(--border-subtle)',
      borderRadius: fill ? 0 : 'var(--radius-md)',
      overflow: 'hidden',
      background: 'var(--floor)',
      boxShadow: fill ? 'none' : '0 1px 0 rgba(255,255,255,0.02) inset, 0 12px 30px -22px rgba(0,0,0,0.6)',
      ...(fill ? { height: '100%', display: 'flex', flexDirection: 'column' as const } : {}),
    }}>
      <div className="artifact-toolbar" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '6px 10px 6px 14px',
        background: 'var(--surface-1)',
        borderBottom: '1px solid var(--border-subtle)',
        flex: fill ? '0 0 auto' : undefined,
      }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--luca-full, var(--text-ghost))', boxShadow: '0 0 6px rgba(96, 165, 250, 0.35)' }} />
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 'var(--track-mono)', color: 'var(--text-soft)' }}>
            {artifact.kind}{artifact.version > 1 ? ` · v${artifact.version}` : ''}
          </span>
          {artifact.title && (
            <span style={{ color: 'var(--text-secondary)', fontSize: 12, marginLeft: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: fill ? 420 : 320 }}>
              {artifact.title}
            </span>
          )}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <div role="tablist" aria-label="Artifact view" style={{ display: 'inline-flex', background: 'var(--surface-2)', border: '1px solid var(--border-subtle)', borderRadius: 999, padding: 2, marginRight: 6 }}>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'preview'}
              tabIndex={view === 'preview' ? 0 : -1}
              onClick={() => setView('preview')}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setView('code');
                  (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
                }
              }}
              className={`code-icon-btn${view === 'preview' ? ' is-on' : ''}`}
              style={{ height: 20, padding: '0 8px' }}
            >
              <Eye size={11} aria-hidden="true" /><span className="code-copy-label">preview</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'code'}
              tabIndex={view === 'code' ? 0 : -1}
              onClick={() => setView('code')}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setView('preview');
                  (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus();
                }
              }}
              className={`code-icon-btn${view === 'code' ? ' is-on' : ''}`}
              style={{ height: 20, padding: '0 8px' }}
            >
              <Code2 size={11} aria-hidden="true" /><span className="code-copy-label">code</span>
            </button>
          </div>
          {canPublishToWorks && (
            <button
              type="button"
              className="code-icon-btn"
              onClick={() => setPublishOpen(true)}
              title="Publish to profile Works"
              aria-label="Publish to profile Works"
              style={{ padding: '0 8px', gap: 4, width: 'auto' }}
            >
              <ArrowUpRight size={11} />
              <span className="code-copy-label">Publish to Works</span>
            </button>
          )}
          {canRefresh && (
            <button type="button" className="code-icon-btn" onClick={() => setIframeKey((n) => n + 1)} title="Refresh preview" aria-label="Refresh preview">
              <RefreshCw size={12} />
            </button>
          )}
          <button type="button" className="code-icon-btn" onClick={download} title="Download" aria-label="Download">
            <Download size={12} />
          </button>
          <button type="button" className="code-icon-btn" onClick={copy} title={copied ? 'Copied' : 'Copy'} aria-label="Copy">
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
          {inCanvas ? (
            <button type="button" className="code-icon-btn" onClick={() => window.open(`/canvas/${artifact.id}`, '_blank', 'noopener')} title="Open in new tab" aria-label="Open in new tab">
              <ExternalLink size={12} />
            </button>
          ) : !compact ? (
            <button type="button" className="code-icon-btn" onClick={() => navigate(`/canvas/${artifact.id}`)} title="Open in canvas" aria-label="Open in canvas">
              <ExternalLink size={12} />
            </button>
          ) : null}
          {onToggleFullscreen && (
            <button type="button" className="code-icon-btn" onClick={onToggleFullscreen} title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} aria-label="Toggle fullscreen">
              {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            </button>
          )}
          {onClose && (
            <button type="button" className="code-icon-btn" onClick={onClose} title="Close" aria-label="Close canvas">
              <X size={13} />
            </button>
          )}
        </div>
      </div>
      {fill ? <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>{previewBody}</div> : previewBody}
      {publishOpen ? (
        <PublishArtifactToWorksModal artifact={artifact} onClose={() => setPublishOpen(false)} />
      ) : null}
    </div>
  );
}
