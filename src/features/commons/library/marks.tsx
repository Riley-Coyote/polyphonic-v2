import { Fragment, type ReactNode } from 'react';

type Span = { start?: number; end?: number };
const span = (range?: Span) =>
  range && range.start != null && range.end != null ? { start: range.start, end: range.end } : undefined;
/** Marks within a run of text: the lit passage as `mark`, and the quoted sentence as an underline that can
 * take focus. A run that crosses another element (a citation) continues the same mark without a second
 * focus stop. */
export function markText(
  part: string,
  start: number,
  litSpan: Span | undefined,
  quotedSpan: Span | undefined,
  marked: { first: boolean },
): ReactNode {
  const lit = span(litSpan);
  const quoted = span(quotedSpan);
  const end = start + part.length;
  const cuts = new Set([start, end]);
  for (const range of [lit, quoted]) {
    if (!range || range.start >= end || range.end <= start) continue;
    cuts.add(Math.max(start, range.start));
    cuts.add(Math.min(end, range.end));
  }
  if (cuts.size === 2 && ![lit, quoted].some((range) => range && range.start < end && range.end > start))
    return part;
  const points = [...cuts].sort((a, b) => a - b);
  return points.slice(0, -1).map((from, i) => {
    const to = points[i + 1];
    const within = (range?: { start: number; end: number }) => !!range && from >= range.start && to <= range.end;
    let node: ReactNode = part.slice(from - start, to - start);
    if (within(lit)) node = <mark>{node}</mark>;
    if (within(quoted)) {
      const lead = marked.first;
      marked.first = false;
      node = (
        <span className="cl-quoted" data-quoted={lead ? 'first' : 'more'} tabIndex={lead ? -1 : undefined}>
          {node}
        </span>
      );
    }
    return <Fragment key={from}>{node}</Fragment>;
  });
}
