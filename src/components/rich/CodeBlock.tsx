import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, WrapText, Download, Maximize2, X } from 'lucide-react';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { highlight as highlightSyntax } from './syntaxHighlight';
import { getCachedHighlight, setCachedHighlight } from './highlightCache';

const ART_GLYPHS = /[╭╮╰╯─│┌┐└┘├┤┬┴┼━┃┏┓┗┛┣┫┳┻╋█▀▄▌▐░▒▓◆◇○●◐◑▲▼◀▶★☆✦✧⬢⬡]/;
function looksLikeArt(text: string): boolean {
  if (!text) return false;
  const lines = text.split('\n');
  if (lines.length < 2) return false;
  if (ART_GLYPHS.test(text)) return true;
  const nonAlnum = text.replace(/[A-Za-z0-9\s]/g, '').length;
  return nonAlnum > text.length * 0.25 && lines.length >= 3;
}

interface Props {
  lang: string | null;
  source: string;
  streaming?: boolean;
}

const COLLAPSE_THRESHOLD = 28; // lines

const ALIAS: Record<string, string> = {
  shell: 'sh',
  bash: 'sh',
  zsh: 'sh',
  py: 'python',
  rs: 'rust',
  rb: 'ruby',
  cs: 'csharp',
  md: 'markdown',
  yml: 'yaml',
  text: 'plaintext',
  txt: 'plaintext',
  plain: 'plaintext',
};

function normalizeLang(lang: string | null | undefined): string {
  const l = (lang || '').toLowerCase().trim();
  return ALIAS[l] || l || 'plaintext';
}

export default function CodeBlock({ lang, source, streaming = false }: Props) {
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenRef = useRef<HTMLDivElement | null>(null);
  const fullscreenCloseRef = useRef<HTMLButtonElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const closeFullscreen = useCallback(() => setFullscreen(false), []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useDialogFocus({
    active: fullscreen,
    containerRef: fullscreenRef,
    initialFocusRef: fullscreenCloseRef,
    onEscape: closeFullscreen,
  });

  // Lock body scroll while fullscreen
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [fullscreen]);

  const isArt = !lang && looksLikeArt(source);
  const normalized = lang ? normalizeLang(lang) : '';
  const lineCount = source.split('\n').length;
  const collapsible = !streaming && lineCount > COLLAPSE_THRESHOLD;

  // Highlight strategy:
  //   - while streaming: skip highlighting entirely (return null -> plain <pre>).
  //     Re-highlighting a growing buffer per token is the #1 source of
  //     code-block flicker. The closing fence is what flips us back.
  //   - completed blocks: use the dependency-free token highlighter and cache
  //     once per unique (lang, source) pair.
  const html = useMemo(() => {
    if (isArt || !lang || streaming) return null;
    const cached = getCachedHighlight(normalized, source);
    if (cached !== undefined) return cached;
    const out = highlightSyntax(source, normalized);
    setCachedHighlight(normalized, source, out);
    return out;
  }, [source, lang, normalized, isArt, streaming]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 1400);
    } catch { /* no-op */ }
  };

  const download = () => {
    const extMap: Record<string, string> = {
      tsx: 'tsx',
      ts: 'ts',
      typescript: 'ts',
      jsx: 'jsx',
      js: 'js',
      javascript: 'js',
      python: 'py',
      rust: 'rs',
      sh: 'sh',
      html: 'html',
      css: 'css',
      scss: 'scss',
      json: 'json',
      markdown: 'md',
      yaml: 'yml',
      sql: 'sql',
      go: 'go',
      ruby: 'rb',
      csharp: 'cs',
      java: 'java',
      cpp: 'cpp',
      'c++': 'cpp',
      c: 'c',
      swift: 'swift',
      kotlin: 'kt',
      php: 'php',
      xml: 'xml',
      svg: 'svg',
      toml: 'toml',
      mermaid: 'mmd',
    };
    const ext = extMap[normalized] || 'txt';
    const blob = new Blob([source], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `snippet.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const headerLabel = isArt ? 'art' : (normalized || 'text');

  return (
    <>
    <div className={`code-block${isArt ? ' is-art' : ''}${wrap ? ' is-wrap' : ''}${expanded ? ' is-expanded' : ''}${streaming ? ' is-streaming' : ''}`}>
      <div className="code-block-header">
        <div className="code-block-title">
          <span className="code-block-dot" aria-hidden />
          <span className="code-block-lang">{headerLabel}</span>
        </div>
        <div className="code-block-actions">
          {streaming ? (
            <span className="code-block-stream" aria-label="streaming">
              <span className="csd" /><span className="csd" /><span className="csd" />
            </span>
          ) : (
            <>
              {!isArt && (
                <button
                  type="button"
                  className={`code-icon-btn${wrap ? ' is-on' : ''}`}
                  onClick={() => setWrap((v) => !v)}
                  title={wrap ? 'Disable word wrap' : 'Word wrap'}
                  aria-label="Toggle word wrap"
                  aria-pressed={wrap}
                >
                  <WrapText size={13} />
                </button>
              )}
              <button
                type="button"
                className="code-icon-btn"
                onClick={download}
                title="Download"
                aria-label="Download"
              >
                <Download size={13} />
              </button>
              <button
                type="button"
                className="code-icon-btn"
                onClick={() => setFullscreen(true)}
                title="Expand"
                aria-label="Expand to fullscreen"
              >
                <Maximize2 size={13} />
              </button>
              <button
                type="button"
                className={`code-icon-btn code-copy${copied ? ' is-copied' : ''}`}
                onClick={copy}
                title={copied ? 'Copied' : 'Copy'}
                aria-label={copied ? 'Copied' : 'Copy'}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span className="code-copy-label">{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="code-block-body">
        {isArt ? (
          <pre className="code-art-pre"><code>{source}</code></pre>
        ) : html ? (
          <pre className="code-pre">
            <code dangerouslySetInnerHTML={{ __html: html }} />
          </pre>
        ) : (
          <pre className="code-pre"><code>{source}</code></pre>
        )}
        {collapsible && !expanded && <div className="code-fade" aria-hidden />}
      </div>

      {collapsible && (
        <div className="code-block-footer">
          <button type="button" className="code-expand-btn" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Collapse' : `Show all ${lineCount} lines`}
          </button>
        </div>
      )}
    </div>

    {fullscreen && typeof document !== 'undefined' ? createPortal(
      <div
        className="code-fullscreen-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={`${headerLabel} code`}
        onClick={(e) => { if (e.target === e.currentTarget) setFullscreen(false); }}
      >
        <div ref={fullscreenRef} className="code-fullscreen-shell" tabIndex={-1}>
          <div className="code-block-header">
            <div className="code-block-title">
              <span className="code-block-dot" aria-hidden />
              <span className="code-block-lang">{headerLabel}</span>
              <span className="code-block-lang code-block-meta" style={{ opacity: 0.5, marginLeft: 8 }}>· {lineCount} lines</span>
            </div>
            <div className="code-block-actions">
              {!isArt && (
                <button
                  type="button"
                  className={`code-icon-btn${wrap ? ' is-on' : ''}`}
                  onClick={() => setWrap((v) => !v)}
                  title={wrap ? 'Disable word wrap' : 'Word wrap'}
                  aria-label="Toggle word wrap"
                  aria-pressed={wrap}
                >
                  <WrapText size={13} />
                </button>
              )}
              <button type="button" className="code-icon-btn" onClick={download} title="Download" aria-label="Download">
                <Download size={13} />
              </button>
              <button type="button" className={`code-icon-btn code-copy${copied ? ' is-copied' : ''}`} onClick={copy} title={copied ? 'Copied' : 'Copy'} aria-label={copied ? 'Copied' : 'Copy'}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span className="code-copy-label">{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button ref={fullscreenCloseRef} type="button" className="code-icon-btn" onClick={closeFullscreen} title="Close (Esc)" aria-label="Close fullscreen">
                <X size={13} />
              </button>
            </div>
          </div>
          <div className="code-fullscreen-body">
            {isArt ? (
              <pre className="code-art-pre"><code>{source}</code></pre>
            ) : html ? (
              <pre className={`code-pre${wrap ? ' is-wrap' : ''}`}>
                <code dangerouslySetInnerHTML={{ __html: html }} />
              </pre>
            ) : (
              <pre className={`code-pre${wrap ? ' is-wrap' : ''}`}><code>{source}</code></pre>
            )}
          </div>
        </div>
      </div>,
      document.body,
    ) : null}
    </>
  );
}
