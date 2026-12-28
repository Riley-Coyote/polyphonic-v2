import { Fragment, type ReactNode } from 'react';
import { safeExternalUrl } from './api';

export interface DiffOp {
  kind: 'same' | 'del' | 'ins';
  text: string;
}

const MAX_LCS_TOKENS = 1200;

export function tokenizeRedline(text: string): string[] {
  return String(text || '').match(/\s+|\[[^\]]*\]|[^\s]+/g) || [];
}

/**
 * Word-by-word longest common subsequence diff, faithful to The Attention's
 * proofreader redline algorithm. Pure data, zero HTML strings.
 */
export function diffWords(before: string, after: string): DiffOp[] {
  const fullA = tokenizeRedline(before);
  const fullB = tokenizeRedline(after);

  if (fullA.length === 0 && fullB.length === 0) return [];
  if (fullA.length === 0) return [{ kind: 'ins', text: after }];
  if (fullB.length === 0) return [{ kind: 'del', text: before }];

  // Trim matching prefix and suffix so long documents with localized edits still diff cleanly.
  let prefix = 0;
  const minLen = Math.min(fullA.length, fullB.length);
  while (prefix < minLen && fullA[prefix] === fullB[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    fullA[fullA.length - 1 - suffix] === fullB[fullB.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const ops: DiffOp[] = [];
  const push = (kind: DiffOp['kind'], token: string) => {
    if (!token) return;
    const last = ops[ops.length - 1];
    if (last && last.kind === kind) {
      last.text += token;
    } else {
      ops.push({ kind, text: token });
    }
  };

  if (prefix > 0) {
    push('same', fullA.slice(0, prefix).join(''));
  }

  const A = fullA.slice(prefix, fullA.length - suffix);
  const B = fullB.slice(prefix, fullB.length - suffix);
  const n = A.length;
  const m = B.length;

  if (n === 0 && m > 0) {
    push('ins', B.join(''));
  } else if (m === 0 && n > 0) {
    push('del', A.join(''));
  } else if (n > 0 && m > 0) {
    const wordCountA = A.filter((t) => t.trim()).length;
    const wordCountB = B.filter((t) => t.trim()).length;
    if (n > MAX_LCS_TOKENS || m > MAX_LCS_TOKENS || wordCountA * wordCountB > 360000) {
      push('del', A.join('').trim());
      push('same', ' ');
      push('ins', B.join('').trim());
    } else {
      const L: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
      for (let i = n - 1; i >= 0; i -= 1) {
        for (let j = m - 1; j >= 0; j -= 1) {
          L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
        }
      }

      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (A[i] === B[j]) {
          push('same', A[i]);
          i += 1;
          j += 1;
        } else if (L[i + 1][j] >= L[i][j + 1]) {
          push('del', A[i]);
          i += 1;
        } else {
          push('ins', B[j]);
          j += 1;
        }
      }
      while (i < n) {
        push('del', A[i]);
        i += 1;
      }
      while (j < m) {
        push('ins', B[j]);
        j += 1;
      }
    }
  }

  if (suffix > 0) {
    push('same', fullA.slice(fullA.length - suffix).join(''));
  }

  return ops;
}

/**
 * Renders text where `[bracketed editorial notes]` stay muted italic rather
 * than being struck through or underlined as if they were the lab's words.
 */
function renderPiece(kind: DiffOp['kind'], text: string, keyPrefix: string): ReactNode[] {
  const parts = String(text).split(/(\[[^\]]*\])/);
  const out: ReactNode[] = [];
  parts.forEach((part, idx) => {
    if (!part) return;
    const key = `${keyPrefix}-${idx}`;
    if (/^\[[^\]]*\]$/.test(part)) {
      out.push(
        <span key={key} className="attn-note">
          {part}
        </span>,
      );
    } else if (kind === 'del') {
      out.push(<del key={key}>{part}</del>);
    } else if (kind === 'ins') {
      out.push(<ins key={key}>{part}</ins>);
    } else {
      out.push(<Fragment key={key}>{part}</Fragment>);
    }
  });
  return out;
}

export function RedlineBlock({
  before,
  after,
  keep = 14,
  mode = 'diff',
}: {
  before: string;
  after: string;
  keep?: number;
  mode?: 'diff' | 'removed' | 'added';
}) {
  if (mode === 'removed') {
    return (
      <blockquote className="attn-redline is-removed">
        {renderPiece('del', before.trim(), 'rem-del')}
        {' '}
        {renderPiece('same', after.trim(), 'rem-same')}
      </blockquote>
    );
  }

  if (mode === 'added') {
    const match = before.trim().match(/^(\[[^\]]*\])?\s*([\s\S]*)$/);
    const lead = match?.[1] || '';
    const rest = match?.[2] ?? before;
    const words = rest.split(/(\s+)/);
    const ctx = words.length > keep * 4 ? words.slice(-keep * 4).join('') : rest;
    return (
      <blockquote className="attn-redline is-added">
        {lead ? (
          <>
            {renderPiece('same', lead, 'add-lead')}
            {' '}
          </>
        ) : null}
        {ctx !== rest ? <span className="attn-gap">… </span> : null}
        {renderPiece('same', ctx, 'add-ctx')}
        {' '}
        {renderPiece('ins', after.trim(), 'add-ins')}
      </blockquote>
    );
  }

  const ops = diffWords(before, after);
  const changed = ops
    .filter((o) => o.kind !== 'same')
    .reduce((n, o) => n + o.text.trim().split(/\s+/).filter(Boolean).length, 0);
  const beforeWords = tokenizeRedline(before).filter((t) => t.trim()).length;
  const afterWords = tokenizeRedline(after).filter((t) => t.trim()).length;
  const total = Math.max(beforeWords, afterWords, 1);

  if (changed / total > 0.85) {
    return (
      <blockquote className="attn-redline">
        {renderPiece('del', before.trim(), 'rw-del')}
        {' '}
        {renderPiece('ins', after.trim(), 'rw-ins')}
      </blockquote>
    );
  }

  const nodes: ReactNode[] = [];
  ops.forEach((op, k) => {
    const prev = k > 0 ? ops[k - 1] : null;
    if (
      op.kind !== 'same' &&
      prev &&
      prev.kind !== 'same' &&
      !/\s$/.test(prev.text) &&
      !/^\s/.test(op.text)
    ) {
      nodes.push(<Fragment key={`sp-${k}`}> </Fragment>);
    }
    if (op.kind !== 'same') {
      nodes.push(<Fragment key={`op-${k}`}>{renderPiece(op.kind, op.text, `op-${k}`)}</Fragment>);
      return;
    }

    const words = op.text.split(/(\s+)/);
    const count = words.filter((x) => x.trim()).length;
    const isFirst = k === 0;
    const isLast = k === ops.length - 1;

    if (count <= keep * 2 || (isFirst && count <= keep) || (isLast && count <= keep)) {
      nodes.push(<Fragment key={`same-${k}`}>{renderPiece('same', op.text, `same-${k}`)}</Fragment>);
      return;
    }

    const lead = isFirst ? '' : words.slice(0, keep * 2).join('');
    const tail = isLast ? '' : words.slice(-keep * 2).join('');
    nodes.push(
      <Fragment key={`trim-${k}`}>
        {lead ? renderPiece('same', lead, `lead-${k}`) : null}
        <span className="attn-gap">{isFirst ? '… ' : ' … '}</span>
        {tail ? renderPiece('same', tail, `tail-${k}`) : null}
      </Fragment>,
    );
  });

  return <blockquote className="attn-redline">{nodes}</blockquote>;
}

export function SafeExternalLink({
  href,
  children,
  className,
  title,
  ariaLabel,
}: {
  href: string | null | undefined;
  children?: ReactNode;
  className?: string;
  title?: string;
  ariaLabel?: string;
}) {
  const safe = safeExternalUrl(href);
  if (!safe) {
    return (
      <span className={className} title={title} aria-label={ariaLabel}>
        {children}
      </span>
    );
  }
  return (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      title={title}
      aria-label={ariaLabel}
    >
      {children}
    </a>
  );
}

// ── Pure-React safe markdown renderer (zero raw HTML injection) ──────────────

const isWordChar = (c: string | undefined) => Boolean(c && /[\p{L}\p{N}]/u.test(c));

function parseLinkAt(source: string, i: number): { label: string; url: string; end: number } | null {
  let bracketDepth = 0;
  let closeBracket = -1;
  for (let k = i; k < source.length; k += 1) {
    if (source[k] === '\\' && k + 1 < source.length) {
      k += 1;
      continue;
    }
    if (source[k] === '[') bracketDepth += 1;
    else if (source[k] === ']') {
      bracketDepth -= 1;
      if (bracketDepth === 0) {
        closeBracket = k;
        break;
      }
    }
  }
  if (closeBracket < 0 || source[closeBracket + 1] !== '(') return null;
  let depth = 0;
  let j = closeBracket + 1;
  for (; j < source.length; j += 1) {
    if (source[j] === '(') depth += 1;
    else if (source[j] === ')') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  if (j >= source.length) return null;
  const label = source.slice(i + 1, closeBracket);
  const url = source.slice(closeBracket + 2, j).trim();
  if (!label.trim()) return null;
  return { label, url, end: j + 1 };
}

function renderInlineMarkdown(source: string, keyPrefix: string, depth = 0): ReactNode[] {
  if (depth > 8) return [source];
  const nodes: ReactNode[] = [];
  let plain = '';
  let tokenIndex = 0;

  const flush = () => {
    if (plain) {
      nodes.push(<Fragment key={`${keyPrefix}-t-${tokenIndex++}`}>{plain}</Fragment>);
      plain = '';
    }
  };

  for (let i = 0; i < source.length; ) {
    if (source[i] === '[' && source[i - 1] !== '\\') {
      const link = parseLinkAt(source, i);
      if (link) {
        flush();
        const k = `${keyPrefix}-l-${tokenIndex++}`;
        const safe = safeExternalUrl(link.url);
        if (safe) {
          nodes.push(
            <a key={k} href={safe} target="_blank" rel="noopener noreferrer">
              {renderInlineMarkdown(link.label, `${k}-in`, depth + 1)}
            </a>,
          );
        } else {
          // Reject javascript:, data:, etc. — render link label as plain text.
          nodes.push(
            <Fragment key={k}>
              {renderInlineMarkdown(link.label, `${k}-txt`, depth + 1)}
            </Fragment>,
          );
        }
        i = link.end;
        continue;
      }
    }

    const marker = source.slice(i).match(/^(\*\*\*|___|\*\*|__|\*|_|`)/)?.[0];
    if (
      !marker ||
      isWordChar(source[i - 1]) ||
      source[i - 1] === '\\' ||
      !source[i + marker.length] ||
      /\s/.test(source[i + marker.length])
    ) {
      const literal = marker || source[i];
      plain += literal;
      i += literal.length;
      continue;
    }

    let end = source.indexOf(marker, i + marker.length);
    while (
      end >= 0 &&
      (/\s/.test(source[end - 1]) ||
        isWordChar(source[end + marker.length]) ||
        source[end - 1] === '\\')
    ) {
      end = source.indexOf(marker, end + marker.length);
    }

    if (end < 0) {
      plain += marker;
      i += marker.length;
      continue;
    }

    flush();
    const inner = source.slice(i + marker.length, end);
    const k = `${keyPrefix}-m-${tokenIndex++}`;
    if (marker === '`') {
      nodes.push(<code key={k}>{inner}</code>);
    } else if (marker.length === 3) {
      nodes.push(
        <em key={k}>
          <strong>{renderInlineMarkdown(inner, `${k}-b`, depth + 1)}</strong>
        </em>,
      );
    } else if (marker.length === 2) {
      nodes.push(<strong key={k}>{renderInlineMarkdown(inner, `${k}-s`, depth + 1)}</strong>);
    } else {
      nodes.push(<em key={k}>{renderInlineMarkdown(inner, `${k}-e`, depth + 1)}</em>);
    }
    i = end + marker.length;
  }

  flush();
  return nodes;
}

const HEADING_RE = /^ {0,3}#{1,6}\s+(.+)$/;
const QUOTE_RE = /^ {0,3}>[ \t]?(.*)$/;
const ITEM_RE = /^ {0,3}([-+*]|\d+[.)])\s+(.+)$/;
const FENCE_RE = /^ {0,3}```/;

type MarkdownHeadingTag = 'h2' | 'h3' | 'h4' | 'h5' | 'h6';

function renderBlocks(
  source: string,
  keyPrefix: string,
  depth = 0,
  headingLevel: MarkdownHeadingTag = 'h4',
): ReactNode[] {
  if (depth > 4) {
    return [<p key={`${keyPrefix}-raw`}>{source}</p>];
  }
  const HeadingTag = headingLevel;
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let blockIdx = 0;

  for (let i = 0; i < lines.length; ) {
    if (!lines[i].trim()) {
      i += 1;
      continue;
    }

    const k = `${keyPrefix}-b-${blockIdx++}`;
    const headingMatch = lines[i].match(HEADING_RE);
    const quoteMatch = lines[i].match(QUOTE_RE);
    const itemMatch = lines[i].match(ITEM_RE);

    if (FENCE_RE.test(lines[i])) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_RE.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre key={k} className="attn-md-pre">
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
    } else if (headingMatch) {
      blocks.push(
        <HeadingTag key={k} className="attn-md-heading">
          {renderInlineMarkdown(headingMatch[1], k)}
        </HeadingTag>,
      );
      i += 1;
    } else if (quoteMatch) {
      const qLines: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(QUOTE_RE);
        if (!m) break;
        qLines.push(m[1]);
        i += 1;
      }
      blocks.push(
        <blockquote key={k} className="attn-md-quote">
          {renderBlocks(qLines.join('\n'), `${k}-q`, depth + 1, headingLevel)}
        </blockquote>,
      );
    } else if (itemMatch) {
      const ordered = /^\d/.test(itemMatch[1]);
      const start = ordered ? parseInt(itemMatch[1], 10) : 1;
      const items: ReactNode[] = [];
      let itemIdx = 0;
      while (i < lines.length) {
        const cur = lines[i].match(ITEM_RE);
        if (!cur || /^\d/.test(cur[1]) !== ordered) break;
        const body = [cur[2]];
        i += 1;
        while (i < lines.length && /^ {2,}\S/.test(lines[i]) && !ITEM_RE.test(lines[i])) {
          body.push(lines[i].trimStart());
          i += 1;
        }
        const ik = `${k}-li-${itemIdx++}`;
        items.push(<li key={ik}>{renderInlineMarkdown(body.join(' '), ik)}</li>);
      }
      blocks.push(
        ordered ? (
          <ol key={k} start={start !== 1 ? start : undefined} className="attn-md-list">
            {items}
          </ol>
        ) : (
          <ul key={k} className="attn-md-list">
            {items}
          </ul>
        ),
      );
    } else {
      const paraLines: string[] = [lines[i]];
      i += 1;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !HEADING_RE.test(lines[i]) &&
        !QUOTE_RE.test(lines[i]) &&
        !ITEM_RE.test(lines[i]) &&
        !FENCE_RE.test(lines[i])
      ) {
        paraLines.push(lines[i]);
        i += 1;
      }
      blocks.push(<p key={k}>{renderInlineMarkdown(paraLines.join('\n'), k)}</p>);
    }
  }

  return blocks;
}

export function SafeMarkdown({
  text,
  className,
  headingLevel = 'h4',
}: {
  text: string;
  className?: string;
  headingLevel?: MarkdownHeadingTag;
}) {
  const blocks = renderBlocks(text, 'md', 0, headingLevel);
  if (!className) return <>{blocks}</>;
  return <div className={className}>{blocks}</div>;
}

// ── Plain-text excerpt utilities (faithful to attention.js) ───────────────────

export function plainText(t: string | null | undefined): string {
  return String(t || '')
    .replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sentenceEnds(t: string): number[] {
  const ends: number[] = [];
  const re = /[.!?]["”’)]?(?=\s+["“‘(]?[A-Z0-9])|[.!?]["”’)]?$/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 4), m.index + 1);
    if (/(?:^|[\s.(])[A-Z]\.$|\b(?:Dr|Mr|Ms|Mrs|St|vs|No|Prof)\.$/.test(before)) continue;
    ends.push(m.index + m[0].length);
  }
  return ends;
}

export function firstSentence(text: string | null | undefined): string {
  const t = plainText(text);
  const end = sentenceEnds(t).find((e) => e >= 24);
  if (end && end <= 200) return t.slice(0, end);
  return t.length > 170 ? `${t.slice(0, 170).replace(/\s+\S*$/, '')}…` : t;
}

export function firstSentences(text: string | null | undefined, max = 220): string {
  const t = plainText(text);
  if (t.length <= max) return t;
  const end = sentenceEnds(t)
    .filter((e) => e <= max + 40)
    .pop();
  return end && end > 60 ? t.slice(0, end) : `${t.slice(0, max).replace(/\s+\S*$/, '')}…`;
}
