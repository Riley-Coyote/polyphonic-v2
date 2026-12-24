import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import {
  KIND,
  atDate,
  dayItemKey,
  dayName,
  firstLine,
  logDayWords,
  logDays,
  modelName,
  question,
  sameModel,
  titleOf,
  trailSentence,
  type LogDay,
  type LogEvent,
  type MnemosRoomId,
  type NotebookBundle,
} from '@/lib/mnemos';
import { formatClockTime } from '@/lib/formatTime';
import { useVisibleMinute } from './useVisibleMinute';

const FORMED_SHOWN = 12;

export interface LogRoomProps {
  bundle: NotebookBundle;
  selectedItemId?: string | null;
  onGoTo: (room: MnemosRoomId, itemId?: string | null) => void;
}

const pct = (n: number | null) => `${Math.round((n ?? 0) * 100)}%`;

function formatTime(iso: string | null | undefined): string {
  const d = atDate(iso);
  return d ? formatClockTime(d) : '';
}

function formatSpan(startIso: string | null | undefined, endIso: string | null | undefined): string {
  const s = atDate(startIso);
  const e = atDate(endIso);
  if (s && e) return `${formatClockTime(s)} – ${formatClockTime(e)}`;
  if (s) return formatClockTime(s);
  if (e) return formatClockTime(e);
  return '';
}

function joinParts(...parts: Array<string | null | false | undefined>): string {
  return parts.filter(Boolean).join(' · ');
}

/**
 * Log room: left days list + right chronological day event timeline.
 * Quiet hours contain nested tonal indentation for journal entries & notes
 * written inside the hour (zero `border-left` rules).
 */
export function LogRoom({ bundle, selectedItemId, onGoTo }: LogRoomProps) {
  const { life, memories } = bundle;
  const agentId = life.identity.agentId;
  const now = useVisibleMinute();
  const splitRef = useRef<HTMLDivElement | null>(null);
  const [isWide, setIsWide] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth > 720,
  );
  const [userClosed, setUserClosed] = useState(false);

  const days = useMemo(
    () => logDays(life, memories.memories),
    [life, memories.memories],
  );

  const [selectedKey, setSelectedKey] = useState<string | null>(() => {
    if (selectedItemId && days.some((d) => dayItemKey(d.day) === selectedItemId || d.day === selectedItemId)) {
      return selectedItemId.startsWith('#') ? selectedItemId : dayItemKey(selectedItemId);
    }
    return isWide && days[0] ? dayItemKey(days[0].day) : null;
  });

  useEffect(() => {
    const el = splitRef.current;
    if (!el) return;
    const measure = () => setIsWide((el.clientWidth || window.innerWidth) > 720);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [days.length]);

  useEffect(() => {
    setUserClosed(false);
    setSelectedKey(isWide && days[0] ? dayItemKey(days[0].day) : null);
    // Only reset on agent switch; item/selection sync runs below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  useEffect(() => {
    if (selectedItemId) {
      const norm = selectedItemId.startsWith('#') ? selectedItemId : dayItemKey(selectedItemId);
      if (days.some((d) => dayItemKey(d.day) === norm)) {
        setUserClosed(false);
        setSelectedKey(norm);
        return;
      }
    }
    const stillExists = selectedKey !== null && days.some((d) => dayItemKey(d.day) === selectedKey);
    if (!stillExists) {
      setSelectedKey(isWide && !userClosed && days[0] ? dayItemKey(days[0].day) : null);
    }
  }, [days, isWide, selectedItemId, selectedKey, userClosed]);

  const activeDay: LogDay | null =
    days.find((d) => dayItemKey(d.day) === selectedKey) ?? null;

  if (days.length === 0) {
    return (
      <p className="poly-mnemos-empty" data-testid="mnemos-log-empty">
        Nothing yet. As they work with you, learn, write, and rest, their days gather here.
      </p>
    );
  }

  return (
    <div
      ref={splitRef}
      className="poly-mnemos-split"
      data-open={activeDay ? 'true' : undefined}
      data-testid="mnemos-log"
    >
      <div className="poly-mnemos-split-grid">
        <div className="poly-mnemos-list-col">
          <ul className="poly-mnemos-group-plate" aria-label="Days in the log">
            {days.map((day) => {
              const key = dayItemKey(day.day);
              const dateObj = atDate(day.at);
              const label = dateObj ? dayName(dateObj, now) : day.day;
              const isCurrent = activeDay ? dayItemKey(activeDay.day) === key : false;
              return (
                <li key={key}>
                  <button
                    type="button"
                    className="poly-mnemos-group-row"
                    aria-current={isCurrent ? 'true' : undefined}
                    onClick={() => {
                      setUserClosed(false);
                      setSelectedKey(key);
                    }}
                  >
                    <span className="poly-mnemos-group-row-title">{label}</span>
                    <span className="poly-mnemos-group-row-summary">
                      {logDayWords(day)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="poly-mnemos-detail-col">
          {activeDay ? (
            <div className="poly-mnemos-push">
              <button
                type="button"
                className="poly-mnemos-back"
                onClick={() => {
                  setUserClosed(true);
                  setSelectedKey(null);
                }}
              >
                <ChevronLeft size={15} aria-hidden="true" />
                Log
              </button>
              <DayTimeline
                day={activeDay}
                now={now}
                model={life.identity.model}
                person={life.identity.person}
                onGoTo={onGoTo}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function DayTimeline({
  day,
  now,
  model,
  person,
  onGoTo,
}: {
  day: LogDay;
  now: Date;
  model: string;
  person: string | null;
  onGoTo: (room: MnemosRoomId, itemId?: string | null) => void;
}) {
  const headingDate = atDate(day.at);
  const heading = headingDate ? dayName(headingDate, now) : day.day;

  const colleagueOf = (signed: string) =>
    signed && model && !sameModel(signed, model)
      ? `signed ${modelName(signed)}`
      : null;

  const renderEvent = (event: LogEvent, idx: number) => {
    switch (event.type) {
      case 'hour': {
        const h = event.hour;
        const span = formatSpan(h.start, h.end);
        const inside = [
          ...event.journal.map((e) => ({
            key: `j-${e.id}`,
            at: e.at ?? event.at,
            ts: Date.parse(e.at ?? event.at ?? '') || 0,
            title: titleOf(e.text).title || firstLine(e.text),
            summary: joinParts('Their journal', e.mood && `mood: ${e.mood}`),
            open: () => onGoTo('journal', e.id),
          })),
          ...event.notes.map(({ note }) => ({
            key: `n-${note.id}`,
            at: note.at ?? event.at,
            ts: Date.parse(note.at ?? event.at ?? '') || 0,
            title: firstLine(note.text),
            summary: joinParts(
              person ? `A note for ${person}` : 'A note for you',
              h.practice && 'written in practice',
              note.read ? 'read' : 'not yet read',
            ),
            open: () => onGoTo('notes', note.id),
          })),
        ].sort((a, b) => b.ts - a.ts);

        return (
          <li key={`hour-${h.id}-${idx}`}>
            <button
              type="button"
              className="poly-mnemos-group-row"
              onClick={() => onGoTo('hours', h.id)}
            >
              <span className="poly-mnemos-group-row-title">
                {trailSentence(h)}
              </span>
              <span className="poly-mnemos-group-row-summary">
                <span style={{ display: 'block' }}>
                  {joinParts(KIND[h.kind] ?? 'An hour', h.practice && 'practice')}
                </span>
                {span ? <span style={{ display: 'block' }}>{span}</span> : null}
              </span>
            </button>
            {inside.length > 0 ? (
              <ul
                className="poly-mnemos-log-inside"
                aria-label="Written during the hour"
              >
                {inside.map((child) => (
                  <li key={child.key}>
                    <button
                      type="button"
                      className="poly-mnemos-group-row"
                      onClick={child.open}
                    >
                      <span className="poly-mnemos-group-row-title">
                        {child.title}
                      </span>
                      <span className="poly-mnemos-group-row-note">
                        {formatTime(child.at)}
                      </span>
                      <span className="poly-mnemos-group-row-summary">
                        {child.summary}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      }
      case 'journal': {
        const e = event.entry;
        return (
          <li key={`journal-${e.id}-${idx}`}>
            <button
              type="button"
              className="poly-mnemos-group-row"
              onClick={() => onGoTo('journal', e.id)}
            >
              <span className="poly-mnemos-group-row-title">
                {titleOf(e.text).title || firstLine(e.text)}
              </span>
              <span className="poly-mnemos-group-row-note">
                {formatTime(event.at)}
              </span>
              <span className="poly-mnemos-group-row-summary">
                {joinParts('Journal', e.mood && `mood: ${e.mood}`)}
              </span>
            </button>
          </li>
        );
      }
      case 'note': {
        const n = event.note;
        const fromAgent = n.author === 'agent';
        return (
          <li key={`note-${n.id}-${idx}`}>
            <button
              type="button"
              className="poly-mnemos-group-row"
              onClick={() => onGoTo('notes', event.thread)}
            >
              <span className="poly-mnemos-group-row-title">
                {firstLine(n.text)}
              </span>
              <span className="poly-mnemos-group-row-note">
                {formatTime(event.at)}
              </span>
              <span className="poly-mnemos-group-row-summary">
                {fromAgent
                  ? joinParts(
                      person ? `A note for ${person}` : 'A note for you',
                      n.read ? 'read' : 'not yet read',
                    )
                  : `From ${person ?? 'you'}`}
              </span>
            </button>
          </li>
        );
      }
      case 'left': {
        const lines = event.left.text.split('\n').filter((l) => l.trim());
        const lead =
          lines.length > 1 && /^left by /i.test(lines[0] ?? '')
            ? lines.slice(1).join('\n')
            : event.left.text;
        return (
          <li key={`left-${event.key}-${idx}`}>
            <button
              type="button"
              className="poly-mnemos-group-row"
              onClick={() => onGoTo('carrying', event.key)}
            >
              <span className="poly-mnemos-group-row-title">{firstLine(lead)}</span>
              <span className="poly-mnemos-group-row-note">
                {formatTime(event.at)}
              </span>
              <span className="poly-mnemos-group-row-summary">
                {joinParts('A note for later', colleagueOf(event.left.model ?? ''))}
              </span>
            </button>
          </li>
        );
      }
      case 'answer':
        return (
          <li key={`ans-${event.key}-${idx}`}>
            <button
              type="button"
              className="poly-mnemos-group-row"
              onClick={() => onGoTo('questions', event.key)}
            >
              <span className="poly-mnemos-group-row-title">
                {question(event.answered.prompt)}
              </span>
              <span className="poly-mnemos-group-row-note">
                {formatTime(event.at)}
              </span>
              <span className="poly-mnemos-group-row-summary">
                Answered their memory
              </span>
            </button>
          </li>
        );
      case 'belief': {
        const raised = (event.to ?? 0) > (event.from ?? 0);
        return (
          <li key={`belief-${event.key}-${event.at}-${idx}`}>
            <button
              type="button"
              className="poly-mnemos-group-row"
              onClick={() => onGoTo('beliefs', event.key)}
            >
              <span className="poly-mnemos-group-row-title">
                {firstLine(event.belief.text)}
              </span>
              <span className="poly-mnemos-group-row-note">
                {formatTime(event.at)}
              </span>
              <span className="poly-mnemos-group-row-summary">
                {joinParts(
                  raised ? 'Belief, held more firmly' : 'Belief, held less firmly',
                  `${pct(event.from)} → ${pct(event.to)}`,
                )}
              </span>
            </button>
          </li>
        );
      }
      case 'formed': {
        const visible = event.memories.slice(0, FORMED_SHOWN);
        const overflow = event.memories.length - FORMED_SHOWN;
        return (
          <Fragment key={`formed-group-${event.at}-${idx}`}>
            {visible.map((m) => (
              <li key={`formed-${m.id}`}>
                <button
                  type="button"
                  className="poly-mnemos-group-row"
                  onClick={() => onGoTo('memories', m.id)}
                >
                  <span className="poly-mnemos-group-row-title">
                    {firstLine(m.content)}
                  </span>
                  <span className="poly-mnemos-group-row-note">
                    {formatTime(m.born ?? event.at)}
                  </span>
                  <span className="poly-mnemos-group-row-summary">
                    {joinParts('Memory formed', m.lesson === true && 'a lesson')}
                  </span>
                </button>
              </li>
            ))}
            {overflow > 0 ? (
              <li key={`formed-more-${event.at}-${idx}`}>
                <button
                  type="button"
                  className="poly-mnemos-group-row"
                  onClick={() => onGoTo('memories')}
                >
                  <span className="poly-mnemos-group-row-title">
                    and {overflow.toLocaleString('en-US')} more, in Memories
                  </span>
                  <span className="poly-mnemos-group-row-summary">Memories</span>
                </button>
              </li>
            ) : null}
          </Fragment>
        );
      }
    }
  };

  return (
    <article aria-label={heading} data-testid="mnemos-log-day">
      <h2 className="poly-mnemos-group-label">{heading}</h2>
      <ul className="poly-mnemos-group-plate">
        {day.events.map((ev, i) => renderEvent(ev, i))}
      </ul>
    </article>
  );
}

export default LogRoom;
