import React from 'react';
import '@/styles/rich-inline-media.css';
import { Link } from 'react-router-dom';
import { rewriteLegacyMnemosUrl } from '@/lib/legacyCommonsLinks';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import CodeBlock from './CodeBlock';
import InlineMath from './InlineMath';
import InlineMermaid from './InlineMermaid';
import { looksLikeInlineMath, remarkInlineMath } from '@/lib/remarkMathInline';
import MediaLightbox from '@/components/messages/MediaLightbox';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThemeStore, type LivingInkMode } from '@/stores/themeStore';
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
  /** Optional presentation of parsed prose, without changing code, math, links or stored text. */
  proseComponents?: Pick<Components, 'p' | 'li'>;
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
  /** True when the message is fresh (arriving live / unanswered) so `fade` plays once. */
  freshFade?: boolean;
  /** Optional local override for Full / Calm / Plain comfort mode (used by non-persistent previews). */
  livingInkModeOverride?: LivingInkMode;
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

const INLINE_MATH_SENTINEL = '\uE000POLY_INLINE_MATH\uE001';

const DISPLAY_OR_INLINE_MATH_RE =
  /(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$|(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)(?<!\\)\$(?!\d)/g;

function wrapProtectedInlineMath(tex: string): string {
  const runs = tex.match(/`+/g);
  const maxRun = runs ? Math.max(...runs.map((r) => r.length)) : 0;
  const fence = '`'.repeat(maxRun + 1);
  const payload = INLINE_MATH_SENTINEL + tex;
  const pad = payload.startsWith('`') || payload.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${payload}${pad}${fence}`;
}

function protectMathSegment(segment: string): string {
  if (!segment.includes('$')) return segment;
  DISPLAY_OR_INLINE_MATH_RE.lastIndex = 0;
  return segment.replace(DISPLAY_OR_INLINE_MATH_RE, (full, displayBody?: string, inlineBody?: string) => {
    if (displayBody !== undefined) {
      const trimmed = displayBody.trim();
      if (!trimmed) return full;
      return `\n\n\`\`\`math-block\n${trimmed}\n\`\`\`\n\n`;
    }
    const trimmed = (inlineBody ?? '').trim();
    if (!trimmed || !looksLikeInlineMath(trimmed)) return full;
    return wrapProtectedInlineMath(trimmed);
  });
}

/**
 * Protect display `$$...$$` and inline `$...$` math spans before remark runs
 * emphasis tokenization so subscripts/asterisks like `$x_1 + x_2$` are never
 * split into `<em>` nodes and display math emits a true block (never `<div>` inside `<p>`).
 * Fenced code blocks and inline code spans are preserved verbatim.
 */
function protectMathInMarkdown(src: string): string {
  if (!src.includes('$')) return src;
  const lines = src.split('\n');
  const out: string[] = [];
  let proseBuf: string[] = [];
  let activeFence: { char: string; len: number } | null = null;

  const flushProse = () => {
    if (proseBuf.length === 0) return;
    const chunk = proseBuf.join('\n');
    proseBuf = [];
    if (!chunk.includes('$')) {
      out.push(chunk);
      return;
    }
    // Split around inline code spans (`...`) so `$` inside code stays untouched.
    let result = '';
    let i = 0;
    let plainStart = 0;
    while (i < chunk.length) {
      if (chunk[i] === '`') {
        let ticks = 1;
        while (i + ticks < chunk.length && chunk[i + ticks] === '`') ticks += 1;
        const delim = '`'.repeat(ticks);
        const closeIdx = chunk.indexOf(delim, i + ticks);
        if (closeIdx !== -1) {
          if (i > plainStart) {
            result += protectMathSegment(chunk.slice(plainStart, i));
          }
          result += chunk.slice(i, closeIdx + ticks);
          i = closeIdx + ticks;
          plainStart = i;
          continue;
        }
      }
      i += 1;
    }
    if (plainStart < chunk.length) {
      result += protectMathSegment(chunk.slice(plainStart));
    }
    out.push(result);
  };

  for (const line of lines) {
    if (!activeFence) {
      const openMatch = line.match(/^[ \t]{0,3}(`{3,}|~{3,})/);
      if (openMatch) {
        flushProse();
        activeFence = { char: openMatch[1][0], len: openMatch[1].length };
        out.push(line);
        continue;
      }
      proseBuf.push(line);
    } else {
      out.push(line);
      const closeRe = new RegExp(`^[ \\t]{0,3}${activeFence.char}{${activeFence.len},}[ \\t]*$`);
      if (closeRe.test(line)) {
        activeFence = null;
      }
    }
  }
  flushProse();
  return out.join('\n');
}

function RichInlineImage({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [errored, setErrored] = React.useState(false);

  React.useEffect(() => {
    setLoaded(false);
    setErrored(false);
  }, [src]);

  if (errored) {
    return <span className="chat-image poly-rich-img-fallback">{alt || 'Image unavailable'}</span>;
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
          referrerPolicy="no-referrer"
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

type FadeStateContextValue = {
  plainMode: boolean;
  calmMode: boolean;
  freshFade: boolean;
};

const InkFadeContext = React.createContext<FadeStateContextValue>({
  plainMode: false,
  calmMode: false,
  freshFade: false,
});

function InkFadeSpan({
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) {
  const { plainMode, calmMode, freshFade } = React.useContext(InkFadeContext);
  const [warm, setWarm] = React.useState(false);

  if (plainMode) {
    return <span {...props}>{children}</span>;
  }

  return (
    <span
      {...props}
      role="button"
      tabIndex={0}
      aria-pressed={warm}
      data-ink-fade={calmMode ? 'settled-calm' : freshFade ? 'fresh' : 'settled'}
      data-ink-fade-warm={warm ? 'true' : undefined}
      onClick={() => setWarm((prev) => !prev)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setWarm((prev) => !prev);
        }
      }}
    >
      {children}
    </span>
  );
}

function RichBody({
  source,
  proseComponents,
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
  freshFade = false,
  livingInkModeOverride,
}: RichBodyProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const storeLivingInkMode = useThemeStore((s) => s.livingInkMode);
  const livingInkMode = livingInkModeOverride ?? storeLivingInkMode;
  const plainMode = livingInkMode === 'plain';
  const calmMode = livingInkMode === 'calm';
  const effectiveLivingInk = livingInk && !plainMode;
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const assignRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      containerRef.current = node;
      if (contentRef) contentRef.current = node;
    },
    [contentRef],
  );

  const renderSource = React.useMemo(
    () => (suppressArtifactFences ? stripPromotedArtifactFences(source) : source),
    [suppressArtifactFences, source],
  );
  const { text: closedText, openBlockIndex } = streaming
    ? autoCloseFence(renderSource)
    : { text: renderSource, openBlockIndex: null as number | null };
  const text = React.useMemo(
    () => (closedText.includes('$') ? protectMathInMarkdown(closedText) : closedText),
    [closedText],
  );

  const hasInkMarkup =
    effectiveLivingInk &&
    (Boolean(inkHeard && inkHeard.length > 0) || /\((?:ink|color):/i.test(text));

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
    list.push([remarkExpressionColors, { living: effectiveLivingInk }]);
    return list as React.ComponentProps<typeof ReactMarkdown>['remarkPlugins'];
  }, [effectiveLivingInk, mightHaveMath]);

  const rehypePlugins = React.useMemo(() => {
    const plugins: unknown[] = [];
    if (inkHeard && inkHeard.length > 0 && !plainMode) {
      plugins.push([rehypeInkHeard, { heard: inkHeard }]);
    }
    if (wordSpans) {
      plugins.push(rehypeStreamingWords);
    }
    return plugins.length > 0
      ? (plugins as React.ComponentProps<typeof ReactMarkdown>['rehypePlugins'])
      : undefined;
  }, [inkHeard, plainMode, wordSpans]);

  // Attach Living Ink & room-light observers ONCE per host mount only when the
  // content actually carries Living Ink or heard-echo markup (zero observer cost
  // on plain Markdown messages/posts). Per-host MutationObservers pick up newly
  // streamed spans cleanly without detaching mid-stream.
  React.useEffect(() => {
    const host = containerRef.current;
    if (!host || !hasInkMarkup) return undefined;
    const detachLiving = attachLivingInk(host);
    const detachLight = attachInkLight(host);
    return () => {
      detachLiving?.();
      detachLight?.();
    };
  }, [hasInkMarkup]);

  // Keep streaming/code flags in refs so `markdownComponents` stays 100% reference-stable
  // across streaming token updates (preventing React from unmounting/remounting every `<span>`).
  const blockCounterRef = React.useRef(0);
  blockCounterRef.current = 0;
  const streamingRef = React.useRef(streaming);
  streamingRef.current = streaming;
  const openBlockIndexRef = React.useRef(openBlockIndex);
  openBlockIndexRef.current = openBlockIndex;
  const suppressFencesRef = React.useRef(suppressArtifactFences);
  suppressFencesRef.current = suppressArtifactFences;

  const fadeContext = React.useMemo<FadeStateContextValue>(
    () => ({
      plainMode,
      calmMode,
      freshFade: streaming || freshFade,
    }),
    [plainMode, calmMode, streaming, freshFade],
  );

  const markdownComponents = React.useMemo<
    React.ComponentProps<typeof ReactMarkdown>['components']
  >(
    () => ({
      ...proseComponents,
      span({ node: _node, children, ...props }) {
        const p = props as Record<string, unknown>;
        if (p['data-expression-fade'] !== undefined) {
          return <InkFadeSpan {...props}>{children}</InkFadeSpan>;
        }
        return <span {...props}>{children}</span>;
      },
      a({ href, node, children, ...props }) {
        const rawHref =
          typeof node?.properties?.href === 'string'
            ? node.properties.href
            : undefined;
        if (isInkHref(href) || isInkHref(rawHref)) {
          return <span>{children}</span>;
        }
        const rewritten = rewriteLegacyMnemosUrl(href ?? rawHref);
        if (rewritten) {
          return <Link to={rewritten} {...props}>{children}</Link>;
        }
        const isExternal = href && /^(?:https?:)?\/[/\\]/i.test(href);
        if (href?.startsWith('/') && !isExternal) {
          // Keep the router basename when a conversation link is copied or opened in a new tab.
          return <Link to={href} {...props}>{children}</Link>;
        }
        return (
          <a
            href={href}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            {...props}
          >
            {children}
          </a>
        );
      },
      pre({ node, children, ...props }) {
        const firstChild = (node as { children?: Array<{ tagName?: string; properties?: { className?: unknown } }> } | undefined)?.children?.[0];
        const childClasses = firstChild?.properties?.className;
        const isMathBlock = Array.isArray(childClasses) && childClasses.includes('language-math-block');
        if (isMathBlock) {
          return <>{children}</>;
        }
        return <pre {...props}>{children}</pre>;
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
        const raw = String(children);
        if (!codeClass && raw.startsWith(INLINE_MATH_SENTINEL)) {
          return <InlineMath source={raw.slice(INLINE_MATH_SENTINEL.length)} display={false} />;
        }
        const rawLang = /language-([^\s]+)/i.exec(codeClass ?? '')?.[1] ?? null;
        const lang = rawLang ? rawLang.toLowerCase() : null;
        const isInline = inline ?? (!codeClass && !raw.includes('\n'));
        if (isInline) {
          return <code {...props}>{children}</code>;
        }
        const codeText = raw.replace(/\n$/, '');
        const myIndex = blockCounterRef.current++;
        if (suppressFencesRef.current && isPromotableFence(lang || '', codeText)) return null;
        const isOpenStreamingBlock =
          streamingRef.current &&
          openBlockIndexRef.current !== null &&
          myIndex === openBlockIndexRef.current;
        if (lang === 'mermaid' && !isOpenStreamingBlock) {
          return <InlineMermaid source={codeText} />;
        }
        return <CodeBlock lang={lang} source={codeText} streaming={isOpenStreamingBlock} />;
      },
      img({ src, alt }) {
        if (!src) {
          return <span className="chat-image">{alt || 'image'}</span>;
        }
        if (isDesktopShell) {
          return <RichInlineImage src={src} alt={alt ?? ''} />;
        }
        return (
          <img
            src={src}
            alt={alt ?? ''}
            referrerPolicy="no-referrer"
            onError={(e) => {
              const el = e.target as HTMLImageElement;
              const parent = el.parentElement;
              if (parent) {
                const placeholder = document.createElement('span');
                placeholder.className = 'chat-image';
                placeholder.textContent = alt || 'image';
                parent.replaceChild(placeholder, el);
              }
            }}
          />
        );
      },
    }),
    [isDesktopShell, proseComponents],
  );

  return (
    <InkFadeContext.Provider value={fadeContext}>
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
          components={markdownComponents}
        >
          {text}
        </ReactMarkdown>
      </div>
    </InkFadeContext.Provider>
  );
}

// Memoized: markdown parsing (remark/micromark) is the costly part of the
// streaming render path. Custom comparator uses structural `inkHeardEqual` so
// unchanged echo arrays never trigger reparses.
const MemoRichBody = React.memo(
  RichBody,
  (prev, next) =>
    prev.source === next.source &&
    prev.proseComponents === next.proseComponents &&
    prev.className === next.className &&
    prev.streaming === next.streaming &&
    prev.suppressArtifactFences === next.suppressArtifactFences &&
    prev.livingInk === next.livingInk &&
    prev.messageId === next.messageId &&
    prev.streamingEffect === next.streamingEffect &&
    prev.contentRef === next.contentRef &&
    prev.streamWordSpans === next.streamWordSpans &&
    prev.streamEffectAttribute === next.streamEffectAttribute &&
    prev.freshFade === next.freshFade &&
    prev.livingInkModeOverride === next.livingInkModeOverride &&
    inkHeardEqual(prev.inkHeard ?? undefined, next.inkHeard ?? undefined),
);
export default MemoRichBody;
export { MemoRichBody as RichBody };
