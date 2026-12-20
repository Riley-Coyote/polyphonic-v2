import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ProjectEditorProps } from '@/features/commons/home/context';
import flight from './flight.html?raw';
import './flight.css';

type Point = [number, number];
const clamp = (n: number) => Number(Math.max(0, Math.min(n, 1)).toFixed(4));

// Sample along distance so pausing mid-gesture doesn't bunch up the birds.
function resample(points: Point[]) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i],
      [u, v] = points[i - 1];
    lengths.push(lengths[i - 1] + Math.hypot(x - u, (y - v) / 1.68));
  }
  const length = lengths[lengths.length - 1];
  if (length < 0.15) return [];
  let i = 1;
  return Array.from({ length: 81 }, (_, j): Point => {
    const at = (j * length) / 80;
    while (i < points.length - 1 && lengths[i] < at) i++;
    const [x, y] = points[i - 1],
      [u, v] = points[i];
    const f = (at - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
    return [clamp(x + (u - x) * f), clamp(y + (v - y) * f)];
  });
}

export function FlightEditor({ source, onEdit }: ProjectEditorProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const points = useRef<Point[]>([]);
  const line = useRef<SVGPolylineElement>(null);
  const [writing, setWriting] = useState(false);
  const [hint, setHint] = useState('');
  const changed = source !== flight;
  const apply = (path: Point[]) => {
    onEdit(flight.replace(/const flightPath\s*=\s*\[\s*\]/, 'const flightPath=' + JSON.stringify(path)));
    setHint('Flight path updated. Draw again to change it.');
  };
  function trace(e: PointerEvent<SVGSVGElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.getBoundingClientRect();
    const pt: Point = [clamp((e.clientX - box.x) / box.width), clamp((e.clientY - box.y) / box.height)];
    points.current.push(pt);
    line.current?.setAttribute('points', points.current.map(([x, y]) => x * 1008 + ',' + y * 600).join(' '));
  }
  function clear() {
    points.current = [];
    line.current?.removeAttribute('points');
  }
  useEffect(() => {
    function receive(e: MessageEvent) {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.type !== 'flight-poster')
        return;
      const poster = e.data.poster;
      if (
        typeof poster === 'string' &&
        poster.startsWith('data:image/jpeg;base64,') &&
        poster.length < 300000
      )
        onEdit(source, poster);
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [onEdit, source]);
  return (
    <div className="flight-editor">
      {writing ? (
        <div className="pc-showcase-form__field">
          <label htmlFor="sh-html">Page source</label>
          <textarea
            id="sh-html"
            value={source}
            onChange={(e) => onEdit(e.target.value)}
            rows={7}
            spellCheck={false}
          />
        </div>
      ) : (
        <>
          <p>Draw a flight path across the sky.</p>
          <div className="flight-paper">
            <iframe
              key={source}
              ref={frame}
              name="flight-editor"
              srcDoc={source}
              title="Still preview"
              tabIndex={-1}
              sandbox="allow-scripts"
            />
            <svg
              viewBox="0 0 1008 600"
              role="img"
              aria-label="Draw to reshape the flock"
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return;
                clear();
                e.currentTarget.setPointerCapture(e.pointerId);
                trace(e);
              }}
              onPointerMove={trace}
              onPointerUp={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                trace(e);
                const path = resample(points.current);
                if (path.length) apply(path);
                else setHint('Drag a little farther to shape the flock.');
                clear();
              }}
              onPointerCancel={clear}
            >
              <polyline
                ref={line}
                fill="none"
                strokeWidth={4}
                strokeLinecap="round"
                strokeLinejoin="round"
                stroke="white"
              />
            </svg>
          </div>
        </>
      )}
      <div className="flight-choices">
        {!writing && (
          <button
            type="button"
            onClick={() =>
              apply(
                Array.from({ length: 81 }, (_, i) => {
                  const t = i / 80;
                  return [clamp(0.5 + 0.38 * Math.sin(t * 6.28)), clamp(0.45 + 0.22 * Math.sin(t * 12.56))];
                }),
              )
            }
          >
            Try a figure eight
          </button>
        )}
        {!changed && !writing && (
          <button type="button" onClick={() => setWriting(true)}>
            Edit code
          </button>
        )}
        {(changed || writing) && (
          <button
            type="button"
            onClick={() => {
              setHint('');
              onEdit(flight);
              setWriting(false);
            }}
          >
            <RotateCcw size={13} />
            Reset
          </button>
        )}
      </div>
      <span className="sr-only" role="status">
        {hint}
      </span>
    </div>
  );
}
