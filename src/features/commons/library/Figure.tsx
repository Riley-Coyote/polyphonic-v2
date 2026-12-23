import {
  memo,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, Download, MessageCircle } from 'lucide-react';
import { Reading, ReadingChat, type FigurePoint } from './readingContext';
import type { ArticleFigure } from '../types';
import { readout, tableText, tickLabels } from './model';
import { scrollView } from './useReadingPosition';

const SECONDARY_DASHES: ReadonlyArray<string | undefined> = [
  undefined,
  '5 3',
  '2 3',
  '8 3 2 3',
  '6 4',
  '1.5 2.5',
];
const SECONDARY_OPACITY: ReadonlyArray<number> = [0.85, 0.78, 0.72, 0.66, 0.6, 0.54];

function geometry(f: ArticleFigure, compact: boolean) {
  const { rows, columns } = f;
  const start = rows[0][0],
    end = rows[rows.length - 1][0];
  const data = rows.flatMap((row) => row.slice(1));
  const low = Math.min(...data),
    high = Math.max(...data);
  const floor = low === high ? low - (Math.abs(low) * 0.1 || 1) : low;
  const ceiling = low === high ? high + (Math.abs(high) * 0.1 || 1) : high;
  const ticks = [floor, (ceiling + floor) / 2, ceiling];
  const tickText = tickLabels(ticks);
  const wide = tickText.some((label) => label.length > 5);
  const width = compact ? 400 : 672;
  const height = compact ? 198 : 246;
  const left = wide ? 97 : 49,
    right = width - 10,
    top = 13,
    bottom = height - 34;
  const spanX = end - start || 1;
  const x = (v: number) => left + ((v - start) / spanX) * (right - left);
  const y = (v: number) => bottom - ((v - floor) / (ceiling - floor)) * (bottom - top);
  const lines = columns
    .slice(1)
    .map((_, i) => rows.map((r) => x(r[0]).toFixed(2) + ',' + y(r[i + 1]).toFixed(2)).join(' '));
  const divisions = [1, 2, 3].map((n) => start + (n / 4) * (end - start));
  const quarters = tickLabels([start, ...divisions, end]);
  const split = quarters.every((label) => label.length <= (compact ? 4 : 8));
  const horizontal = split ? [start, ...divisions, end] : [start, end];
  return {
    x,
    y,
    lines,
    width,
    height,
    left,
    right,
    top,
    bottom,
    ticks,
    tickText,
    horizontal,
    horizontalText: split ? quarters : tickLabels(horizontal),
  };
}

export function Plot({
  figure,
  point,
  inspect,
}: {
  figure: ArticleFigure;
  point?: FigurePoint;
  inspect?: (point: FigurePoint) => void;
}) {
  const interactive = !!inspect;
  const { rows, columns } = figure;
  const [compact, setCompact] = useState(!interactive);
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!interactive || !container.current) return;
    const node = container.current;
    const measure = () => setCompact(node.clientWidth < 510);
    const observer = new ResizeObserver(measure);
    // A print snapshot can precede ResizeObserver. Always use the paper-width
    // plot for it, even when the reader launches Print from a phone.
    const beforePrint = () => {
      // Reserve the original screen height until print closes so switching
      // the SVG viewBox cannot move the line underneath the reader.
      node.style.setProperty('--screen-height', node.getBoundingClientRect().height + 'px');
      observer.disconnect();
      flushSync(() => setCompact(false));
    };
    const afterPrint = () => {
      flushSync(measure);
      node.style.removeProperty('--screen-height');
      observer.observe(node);
    };
    measure();
    observer.observe(node);
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      observer.disconnect();
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
    };
  }, [interactive]);
  const { x, y, lines, width, height, left, right, top, bottom, ticks, tickText, horizontal, horizontalText } = useMemo(
    () => geometry(figure, compact),
    [figure, compact],
  );
  const slider = useRef<HTMLInputElement>(null);
  const touchDrag = useRef<{ id: number; x: number; y: number; active: boolean } | null>(null);
  const pos = point?.row ?? 0;
  const row = rows[pos];
  const focus = point?.column ?? 1;
  const current = x(row[0]);
  const horizontalValue = readout(row[0]);
  const verticalValue = readout(row[focus]);
  // The graph is the control. Pointer positions follow actual x values, while
  // a native slider steps through observations, even when samples are uneven.
  function trace(event: PointerEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!event.isPrimary) return;
    const pt = ((event.clientX - bounds.left) / bounds.width) * width;
    const nearest = rows.reduce(
      (near, r, i) => (Math.abs(x(r[0]) - pt) < Math.abs(x(rows[near][0]) - pt) ? i : near),
      0,
    );
    inspect({ row: nearest, column: focus });
  }

  const graph = (
    <svg
      className="cl-plot"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={figure.caption}
      onPointerDown={
        interactive
          ? (e) => {
              if (!e.isPrimary || e.button !== 0) return;
              if (e.pointerType === 'touch') {
                touchDrag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false };
                return;
              }
              e.currentTarget.setPointerCapture(e.pointerId);
              slider.current?.focus({ preventScroll: true });
              trace(e);
            }
          : undefined
      }
      onPointerMove={
        interactive
          ? (e) => {
              if (e.pointerType === 'touch') {
                const drag = touchDrag.current;
                if (!drag || drag.id !== e.pointerId) return;
                if (!drag.active) {
                  const dx = Math.abs(e.clientX - drag.x);
                  const dy = Math.abs(e.clientY - drag.y);
                  if (dx < 8 && dy < 8) return;
                  if (dy > dx) {
                    touchDrag.current = null;
                    return;
                  }
                  drag.active = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  slider.current?.focus({ preventScroll: true });
                }
                trace(e);
                return;
              }
              trace(e);
            }
          : undefined
      }
      onPointerUp={
        interactive
          ? (e) => {
              if (e.pointerType !== 'touch') return;
              const drag = touchDrag.current;
              touchDrag.current = null;
              if (drag && drag.id === e.pointerId && !drag.active) {
                if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) trace(e);
              }
            }
          : undefined
      }
      onPointerCancel={
        interactive
          ? (e) => {
              if (e.pointerType === 'touch' && touchDrag.current?.id === e.pointerId) {
                touchDrag.current = null;
              }
            }
          : undefined
      }
    >
      {ticks.map((n, i) => (
        <g key={i}>
          <line
            x1={left}
            y1={y(n)}
            x2={right}
            y2={y(n)}
            className="cl-axis"
            strokeDasharray={i ? '3 5' : undefined}
          />
          <text x={left - 14} y={y(n) + 4} textAnchor="end">
            {tickText[i]}
          </text>
        </g>
      ))}
      {!interactive && (
        <text x={(left + right) / 2} y={bottom + 25} textAnchor="middle">
          {columns[0].length > 17 ? columns[0].slice(0, 16) + '…' : columns[0]}
        </text>
      )}
      {(interactive ? horizontal : [horizontal[0], horizontal[horizontal.length - 1]]).map((n, i, labels) => (
        <text
          key={i}
          x={x(n)}
          y={bottom + 25}
          textAnchor={i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'}
        >
          {interactive || i === 0 ? horizontalText[i] : horizontalText[horizontalText.length - 1]}
        </text>
      ))}
      {lines.map((points, i) => {
        if (i + 1 === focus) return null;
        const patternIdx = i % SECONDARY_DASHES.length;
        return (
          <polyline
            points={points}
            key={i}
            strokeDasharray={SECONDARY_DASHES[patternIdx]}
            strokeOpacity={SECONDARY_OPACITY[patternIdx]}
          />
        );
      })}
      <polyline points={lines[focus - 1]} className="cl-emphasis" />
      {interactive && (
        <>
          <line x1={current} x2={current} y1={top} y2={bottom} className="cl-focus-line" />
          <circle className="cl-dot" cx={current} cy={y(row[focus])} r={compact ? 5 : 5.5} />
        </>
      )}
    </svg>
  );

  if (!interactive) return graph;
  return (
    <div ref={container} className="cl-chart" data-compact={compact}>
      <div className="cl-trace">
        <div className="cl-series">
          {columns.length > 2 ? (
            <label className="cl-pick">
              <select
                aria-label="Highlight series"
                title={columns[focus]}
                value={focus}
                onChange={(e) => inspect({ row: pos, column: Number(e.target.value) })}
              >
                {columns.slice(1).map((c, i) => (
                  <option key={i} value={i + 1}>
                    {c}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </label>
          ) : (
            <span title={columns[1]}>{columns[1]}</span>
          )}
          <b>{verticalValue}</b>
        </div>
        <div className="cl-position">
          <span title={columns[0]}>{columns[0]}</span> <b>{horizontalValue}</b>
        </div>
        <input
          ref={slider}
          type="range"
          min={0}
          max={rows.length - 1}
          value={pos}
          aria-label={columns[0]}
          aria-valuetext={`${horizontalValue}, ${columns[focus]} ${verticalValue}`}
          onChange={(e) => inspect({ row: Number(e.target.value), column: focus })}
        />
      </div>
      <span className="cl-print-source">
        {columns.length > 2 ? 'Highlighted series · ' : ''}
        {columns[focus]} · {columns[0]} {horizontalValue} · {verticalValue}
      </span>
      {graph}
    </div>
  );
}

// Only the old and new rows repaint while a reader scrubs a large dataset.
const DataRow = memo(function DataRow({ row, column }: { row: number[]; column?: number }) {
  return (
    <tr>
      <th scope="row">{String(row[0])}</th>
      {row.slice(1).map((value, i) => (
        <td key={i} role="gridcell" tabIndex={column === i + 1 ? 0 : -1} aria-selected={column === i + 1}>
          {String(value)}
        </td>
      ))}
    </tr>
  );
});

// Leave the paper still. Scroll just enough for the chosen point to clear
// both sticky headers, including when the device rotates under the reader.
function revealPoint(view: HTMLDivElement, center = false) {
  const cell = view.querySelector<HTMLTableCellElement>('[aria-selected=true]');
  if (!cell) return;
  const top = view.querySelector('thead').offsetHeight;
  const left = view.querySelector('tbody th').clientWidth;
  if (center && cell.offsetHeight) {
    const before = Math.floor((view.clientHeight - top - cell.offsetHeight) / (2 * cell.offsetHeight));
    view.scrollTop = cell.offsetTop - top - before * cell.offsetHeight;
  } else if (cell.offsetTop < view.scrollTop + top) view.scrollTop = cell.offsetTop - top;
  else if (cell.offsetTop + cell.offsetHeight > view.scrollTop + view.clientHeight)
    view.scrollTop = cell.offsetTop + cell.offsetHeight - view.clientHeight;
  if (cell.offsetLeft < view.scrollLeft + left) view.scrollLeft = cell.offsetLeft - left;
  else if (cell.offsetLeft + cell.offsetWidth > view.scrollLeft + view.clientWidth)
    view.scrollLeft = cell.offsetLeft + cell.offsetWidth - view.clientWidth;
  return cell;
}

function FigureData({
  figure,
  point,
  inspect,
  id,
}: {
  figure: ArticleFigure;
  point: FigurePoint;
  inspect: (point: FigurePoint) => void;
  id: string;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const { row, column } = point;
  const navigating = useRef(false);
  useLayoutEffect(() => {
    const view = pane.current;
    revealPoint(view, true);
    const observer = new ResizeObserver(() => revealPoint(view));
    observer.observe(view);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const cell = revealPoint(pane.current);
    if (navigating.current) cell?.focus({ preventScroll: true });
    navigating.current = false;
  }, [row, column]);

  function navigate(event: KeyboardEvent<HTMLTableElement>) {
    if (event.altKey) return;
    let next = row;
    let series = column;
    switch (event.key) {
      case 'ArrowUp':
        next--;
        break;
      case 'ArrowDown':
        next++;
        break;
      case 'ArrowLeft':
        series--;
        break;
      case 'ArrowRight':
        series++;
        break;
      case 'Home':
        series = 1;
        if (event.ctrlKey || event.metaKey) next = 0;
        break;
      case 'End':
        series = figure.columns.length - 1;
        if (event.ctrlKey || event.metaKey) next = figure.rows.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next < 0 || next >= figure.rows.length || series < 1 || series >= figure.columns.length) return;
    if (row === next && column === series) return;
    navigating.current = true;
    inspect({ row: next, column: series });
  }

  return (
    <div className="cl-table" ref={pane} id={id} role="region" aria-label="Figure data">
      <table
        role="grid"
        aria-label="Figure 1"
        aria-description="Use the arrow keys to inspect a point on the graph."
        aria-readonly="true"
        onKeyDown={navigate}
        onClick={(event) => {
          const cell = (event.target as HTMLElement).closest('td');
          if (!cell || !window.getSelection()?.isCollapsed) return;
          inspect({ row: cell.closest('tr').sectionRowIndex, column: cell.cellIndex });
        }}
      >
        <thead>
          <tr>
            {figure.columns.map((c, i) => (
              <th key={i} scope="col" data-series={i === column || undefined}>
                <span title={c}>{c}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {figure.rows.map((values, i) => (
            <DataRow key={i} row={values} column={i === row ? column : undefined} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Figure({ figure }: { figure: ArticleFigure }) {
  const [open, setOpen] = useState(false);
  const chat = useContext(ReadingChat);
  const reading = useContext(Reading);
  const table = useId();
  const container = useRef<HTMLElement>(null);
  const { rows, columns } = figure;
  const [cursor, setCursor] = useState<FigurePoint>(() => ({
    row: Math.floor((rows.length - 1) / 3),
    column: 1,
  }));
  const point = useMemo(
    () => ({
      row: Math.min(rows.length - 1, cursor.row),
      column: Math.min(columns.length - 1, cursor.column),
    }),
    [rows, columns, cursor],
  );
  const [inspecting, inspectPoint] = useState(false);
  const plot = reading?.plot;
  function inspect(next: FigurePoint) {
    inspectPoint(true);
    if (next.row !== point.row || next.column !== point.column) setCursor(next);
  }
  useLayoutEffect(() => {
    if (!plot || !container.current) return;
    // A point remains in view while its row is visible under the graph.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) inspectPoint(false);
      },
      { root: scrollView(container.current), rootMargin: '-65px 0px 0px' },
    );
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      plot.setState(null, true);
    };
  }, [plot]);
  useLayoutEffect(() => {
    if (!plot) return;
    plot.setState(
      {
        inspecting,
        point,
        show(next) {
          if (rows[next.row]?.[next.column] != null && next.column >= 1) setCursor(next);
        },
      },
      true,
    );
  }, [plot, point, rows, inspecting]);

  function download() {
    // Do not let user-supplied headings become spreadsheet formulas.
    const columns = figure.columns.map((v) => (/^[=+@\-＝＋＠－]/.test(v.trimStart()) ? "'" + v : v));
    const file = new Blob([tableText({ ...figure, columns })], {
      type: 'text/tab-separated-values;charset=utf-8',
    });
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(file);
    anchor.download = 'figure-1.tsv';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  }
  return (
    <figure className="cl-figure" ref={container}>
      <Plot figure={figure} point={point} inspect={inspect} />
      <figcaption>
        <b>Figure 1.</b> {figure.caption}
      </figcaption>
      <div className="cl-data-tools">
        {chat && reading?.post.status === 'published' && (
          <button type="button" onClick={() => chat.start(undefined, reading.plot.getState()?.point)}>
            <MessageCircle size={14} /> Ask about this point
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={open ? table : undefined}
        >
          {open ? 'Hide data' : 'View data'}
          <ChevronDown size={14} />
        </button>
        <button type="button" onClick={download}>
          <Download size={13} />
          Download TSV
        </button>
      </div>
      {open && <FigureData figure={figure} point={point} inspect={inspect} id={table} />}
    </figure>
  );
}
