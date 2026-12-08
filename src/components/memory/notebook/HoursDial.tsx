import { useEffect, useMemo, useState } from 'react';
import {
  DIAL,
  arcsOf,
  dialSentence,
  hourOfDay,
  hourState,
  nextWords,
  pointAt,
  scheduleOf,
  soonest,
  ticks,
  type NotebookLife,
} from '@/lib/mnemos';

function useVisibleMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') setNow(new Date());
    };
    const id = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}

export interface HoursDialProps {
  life: Pick<NotebookLife, 'hours' | 'memory' | 'schedule'>;
  /** Optional reference clock for deterministic rendering. */
  now?: Date;
  testId?: string;
}

/**
 * Circular 24-hour quiet-hour warmth dial (WP-49).
 * Noon sits at the top, midnight at the foot, 6 am left, 6 pm right.
 * Scheduled hours draw rounded arcs; a solid dot marks the current minute.
 */
export function HoursDial({
  life,
  now: fixedNow,
  testId = 'mnemos-dial',
}: HoursDialProps) {
  const liveNow = useVisibleMinute();
  const now = fixedNow ?? liveNow;

  const dialTicks = useMemo(() => ticks(), []);
  const plan = useMemo(() => scheduleOf(life.schedule), [life.schedule]);
  const state = hourState(life, now.getTime());
  const arcs = useMemo(
    () => arcsOf(plan, state.hour?.kind ?? null),
    [plan, state.hour?.kind],
  );
  const next = useMemo(() => soonest(plan, now), [plan, now]);
  const [nx, ny] = pointAt(hourOfDay(now));
  const sentence = dialSentence({ arcs, life, next, now });

  const [what, since] = state.word
    ? (state.rest.match(/^(.*? ended) (.*)$/)?.slice(1) ?? [state.rest, ''])
    : [state.rest, ''];

  return (
    <figure className="poly-mnemos-dial" data-testid={testId}>
      <div
        role="img"
        aria-label={sentence}
        className="poly-mnemos-dial-face"
        data-testid={`${testId}-face`}
      >
        <svg aria-hidden="true" viewBox={`0 0 ${DIAL.size} ${DIAL.size}`}>
          <circle
            className="poly-mnemos-dial-ring"
            cx={DIAL.centre}
            cy={DIAL.centre}
            r={DIAL.radius}
          />
          {dialTicks.map((t) => (
            <line
              key={`${t.x1},${t.y1}`}
              className="poly-mnemos-dial-tick"
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
            />
          ))}
          {arcs.map((a) => (
            <path
              key={`${a.kind}:${a.start}`}
              className="poly-mnemos-dial-arc"
              d={a.path}
              data-kind={a.kind}
              data-last={a.last ? 'true' : undefined}
            />
          ))}
          <circle
            className="poly-mnemos-dial-now"
            cx={nx}
            cy={ny}
            r={3.5}
            data-testid={`${testId}-now`}
          />
        </svg>

        <span aria-hidden="true" className="poly-mnemos-dial-mark" data-at="top">
          noon
        </span>
        <span aria-hidden="true" className="poly-mnemos-dial-mark" data-at="foot">
          midnight
        </span>
        <span aria-hidden="true" className="poly-mnemos-dial-mark" data-at="left">
          6 am
        </span>
        <span aria-hidden="true" className="poly-mnemos-dial-mark" data-at="right">
          6 pm
        </span>

        <span aria-hidden="true" className="poly-mnemos-dial-middle">
          {state.word ? (
            <>
              <span className="poly-mnemos-dial-word">{state.word}</span>
              <span className="poly-mnemos-dial-sub">{what}</span>
              {since ? <span className="poly-mnemos-dial-sub">{since}</span> : null}
            </>
          ) : (
            <span className="poly-mnemos-dial-sub">no quiet hours yet</span>
          )}
        </span>
      </div>
      <figcaption className="poly-mnemos-dial-next" data-testid={`${testId}-next`}>
        {nextWords(next)}
      </figcaption>
    </figure>
  );
}

export default HoursDial;
