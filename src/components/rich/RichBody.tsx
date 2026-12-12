import React from 'react';
import { useNavigate } from 'react-router-dom';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import CodeBlock from './CodeBlock';
import InlineMath from './InlineMath';
import InlineMermaid from './InlineMermaid';
import { remarkInlineMath } from '@/lib/remarkMathInline';
import MediaLightbox from '@/components/messages/MediaLightbox';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { isPromotableFence } from '@/lib/streamingArtifacts';
import {
  attachInkLight,
  attachLivingInk,
  DEFAULT_STREAMING_TEXT_EFFECT,
  expressionValue,
  inkHeardEqual,
  inkMayHold,
  rehypeInkHeard,
  rehypeStreamingWords,
  remarkExpressionColors,
  useStreamingWordEffect,
  type InkHeard,
  type StreamingTextEffect,
} from '@/lib/ink';
import '@/styles/living-ink.css';

interface RichBodyProps {
  source: string;
  className?: string;
  streaming?: boolean;
  /** Hide fenced blocks that were promoted to an artifact (rendered in the
   *  canvas / as a chip) so the message doesn't also show the raw code wall. */
  suppressArtifactFences?: boolean;
  /** Enable Living Ink v2 pigment pooling, Paper legibility & one-shot gestures. */
  livingInk?: boolean;
  /** Phrases echoed by assistant replies answering this user message. */
  inkHeard?: readonly InkHeard[] | null;
  /** Optional message id used to scope Living Ink clocks & replay when no ancestor sets `data-message-id`. */
  messageId?: string;
  /** Streaming word entrance effect while `streaming` is true (`bloom` default, zero blur reflow). */
  streamingEffect?: StreamingTextEffect;
  /** Optional ref pointed directly at the `.rich-body` root (for parent-driven `useStreamingWordEffect`). */
  contentRef?: React.MutableRefObject<HTMLDivElement | null>;
  /** Override whether `rehypeStreamingWords` emits sticky word spans when driven externally. */
  streamWordSpans?: boolean;
  /** Override `data-md-stream-effect` attribute when driven externally. */
  streamEffectAttribute?: string;
}

/**
 * If we're mid-stream and the source has an odd number of ``` fences,
 * append a virtual closer so react-markdown parses the trailing partial
 * block as a real code block (instead of plain prose). We mark the open
 * block via context so CodeBlock can show a streaming indicator.
 */
function autoCloseFence(src: string): { text: string; openBlockIndex: number | null } {
  const fences = src.match(/^```/gm);
  const count = fences ? fences.length : 0;
  if (count % 2 === 1) {
    // index of the *current* unfinished block among all fenced blocks
    const blockIdx = Math.floor(count / 2);
    return { text: src + '\n```', openBlockIndex: blockIdx };
  }
  return { text: src, openBlockIndex: null };
}

function stripPromotedArtifactFences(src: string): string {
  if (!src.includes('```')) return src;
  const lines = src.split('\n');
  const kept: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const opener = lines[index].match(/^```([a-zA-Z0-9_-]+)?(?:\s.*)?$/);
    if (!opener) {
      kept.push(lines[index]);
      continue;
    }

    const lang = (opener[1] || '').toLowerCase();
    const bodyLines: string[] = [];
    let cursor = index + 1;
    let closed = false;
    for (; cursor < lines.length; cursor += 1) {
      if (/^```(?:\s*)$/.test(lines[cursor])) {
        closed = true;
        break;
      }
      bodyLines.push(lines[cursor]);
    }

    const body = bodyLines.join('\n');
    if (isPromotableFence(lang, body)) {
      if (kept.length > 0 && kept[kept.length - 1] !== '') kept.push('');
      if (!closed) break;
      index = cursor;
      continue;
    }

    kept.push(lines[index], ...bodyLines);
    if (closed) {
      kept.push(lines[cursor]);
      index = cursor;
    } else {
      break;
    }
  }

  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}

function isInkHref(href: string | undefined): boolean {
  if (!href) return false;
  return expressionValue(href) !== undefined || /^(?:ink|color):/i.test(href);
}

function preserveInkSchemeForGuard(url: string, key: string): string {
  // Let unhandled/uppercase `ink:`/`color:` link hrefs reach our `a()` guard
  // verbatim instead of being stripped to `href=""` and rendered as dead anchors.
  if (key === 'href' && /^(?:ink|color):/i.test(url)) return url;
  return defaultUrlTransform(url);
}

function RichInlineImage({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [errored, setErrored] = React.useState(false);

  if (errored) {
    return <div className="chat-image poly-rich-img-fallback">{alt || 'Image unavailable'}</div>;
  }

  return (
    <>
      <button
        type="button"
        className="poly-rich-img"
        data-loaded={loaded ? 'true' : 'false'}
        onClick={() => setOpen(true)}
        aria-label={alt ? `Open ${alt} in fullscreen` : 'Open image in fullscreen'}
      >
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => setErrored(true)}
        />
      </button>
      <MediaLightbox
        open={open}
        onClose={() => setOpen(false)}
        src={src}
        alt={alt}
        filename={alt || undefined}
      />
    </>
  );
}

function RichBody({
  source,
  className,
  streaming = false,
  suppressArtifactFences = false,
  livingInk = true,
  inkHeard,
  messageId,
  streamingEffect = DEFAULT_STREAMING_TEXT_EFFECT,
  contentRef,
  streamWordSpans,
  streamEffectAttribute,
}: RichBodyProps) {
  const navigate = useNavigate();
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const assignRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      containerRef.current = node;
      if (contentRef) contentRef.current = node;
    },
    [contentRef],
  );

  const renderSource = suppressArtifactFences ? stripPromotedArtifactFences(source) : source;
  const { text, openBlockIndex } = streaming
    ? autoCloseFence(renderSource)
    : { text: renderSource, openBlockIndex: null as number | null };

  const managedStreaming = streamWordSpans === undefined;
  const holds = React.useMemo(() => inkMayHold(text), [text]);
  const ownStreamState = useStreamingWordEffect(containerRef, {
    active: managedStreaming && streaming,
    effect: streamingEffect,
    holds: managedStreaming && streaming ? holds : false,
  });
  const wordSpans = streamWordSpans ?? ownStreamState.wordSpans;
  const effectAttribute =
    streamWordSpans !== undefined ? streamEffectAttribute : ownStreamState.effectAttribute;

  const mightHaveMath = text.includes('$');
  const remarkPlugins = React.useMemo(() => {
    const list: unknown[] = [remarkGfm];
    if (mightHaveMath) list.push(remarkInlineMath);
    list.push([remarkExpressionColors, { living: livingInk }]);
    return list as React.ComponentProps<typeof ReactMarkdown>['remarkPlugins'];
  }, [livingInk, mightHaveMath]);

  const rehypePlugins = React.useMemo(() => {
    const plugins: unknown[] = [];
    if (inkHeard && inkHeard.length > 0) {
      plugins.push([rehypeInkHeard, { heard: inkHeard }]);
    }
    if (wordSpans) {
      plugins.push(rehypeStreamingWords);
    }
    return plugins.length > 0
      ? (plugins as React.ComponentProps<typeof ReactMarkdown>['rehypePlugins'])
      : undefined;
  }, [inkHeard, wordSpans]);

  const mightHaveInk =
    livingInk && (text.includes('(ink:') || text.includes('(color:'));

  React.useEffect(() => {
    const host = containerRef.current;
    if (!host || !mightHaveInk) return undefined;
    const hasLivingFieldOrGesture = Boolean(
      host.querySelector(
        '[data-ink-field], [data-ink-gesture], [data-expression-motion], [data-expression-pressure="land"]',
      ),
    );
    const hasWetInk = Boolean(host.querySelector('[data-expression-wet-word]'));
    if (!hasLivingFieldOrGesture && !hasWetInk) return undefined;
    const detachLiving = hasLivingFieldOrGesture ? attachLivingInk(host) : undefined;
    const detachLight = hasWetInk ? attachInkLight(host) : undefined;
    return () => {
      detachLiving?.();
      detachLight?.();
    };
  }, [mightHaveInk, text]);

  // Track which fenced block we're rendering so we can flag the open one.
  const blockCounterRef = React.useRef(0);
  blockCounterRef.current = 0;

  return (
    <div
      ref={assignRef}
      className={`rich-body${className ? ` ${className}` : ''}`}
      data-message-id={messageId}
      data-md-stream-effect={effectAttribute}
    >
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        urlTransform={preserveInkSchemeForGuard}
        components={{
          a({ href, node, children, ...props }) {
            const rawHref =
              typeof node?.properties?.href === 'string'
                ? node.properties.href
                : undefined;
            if (isInkHref(href) || isInkHref(rawHref)) {
              return <span>{children}</span>;
            }
            const isExternal = href && /^https?:\/\//i.test(href);
            const isInternal = href && href.startsWith('/');
            return (
              <a
                href={href}
                target={isExternal ? '_blank' : undefined}
                rel={isExternal ? 'noopener noreferrer' : undefined}
                onClick={isInternal ? (e) => { e.preventDefault(); navigate(href!); } : undefined}
                {...props}
              >
                {children}
              </a>
            );
          },
          code({ inline, className: codeClass, children, ...props }: {
            inline?: boolean;
            className?: string;
            children?: React.ReactNode;
          }) {
            if (codeClass === 'language-math-block') {
              return <InlineMath source={String(children).replace(/\n$/, '')} display />;
            }
            if (codeClass === 'language-math-inline') {
              return <InlineMath source={String(children)} display={false} />;
            }
            const lang = /language-(\w+)/.exec(codeClass ?? '')?.[1] ?? null;
            const raw = String(children);
            const isInline = inline ?? (!codeClass && !raw.includes('\n'));
            if (isInline) {
              return <code {...props}>{children}</code>;
            }
            const codeText = raw.replace(/\n$/, '');
            const myIndex = blockCounterRef.current++;
            if (suppressArtifactFences && isPromotableFence(lang || '', codeText)) return null;
            const isOpenStreamingBlock = streaming && openBlockIndex !== null && myIndex === openBlockIndex;
            if (lang === 'mermaid' && !isOpenStreamingBlock) {
              return <InlineMermaid source={codeText} />;
            }
            return <CodeBlock lang={lang} source={codeText} streaming={isOpenStreamingBlock} />;
          },
          img({ src, alt }) {
            if (!src) {
              return <div className="chat-image">{alt || 'image'}</div>;
            }
            if (isDesktopShell) {
              return <RichInlineImage src={src} alt={alt ?? ''} />;
            }
            return (
              <img
                src={src}
                alt={alt ?? ''}
                onError={(e) => {
                  const el = e.target as HTMLImageElement;
                  const parent = el.parentElement;
                  if (parent) {
                    const placeholder = document.createElement('div');
                    placeholder.className = 'chat-image';
                    placeholder.textContent = alt || 'image';
                    parent.replaceChild(placeholder, el);
                  }
                }}
              />
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

// Memoized: markdown parsing (remark/micromark) is the costly part of the
// streaming render path. Custom comparator uses structural `inkHeardEqual` so
// unchanged echo arrays never trigger reparses.
const MemoRichBody = React.memo(
  RichBody,
  (prev, next) =>
    prev.source === next.source &&
    prev.className === next.className &&
    prev.streaming === next.streaming &&
    prev.suppressArtifactFences === next.suppressArtifactFences &&
    prev.livingInk === next.livingInk &&
    prev.messageId === next.messageId &&
    prev.streamingEffect === next.streamingEffect &&
    prev.contentRef === next.contentRef &&
    prev.streamWordSpans === next.streamWordSpans &&
    prev.streamEffectAttribute === next.streamEffectAttribute &&
    inkHeardEqual(prev.inkHeard ?? undefined, next.inkHeard ?? undefined),
);
export default MemoRichBody;
export { MemoRichBody as RichBody };
