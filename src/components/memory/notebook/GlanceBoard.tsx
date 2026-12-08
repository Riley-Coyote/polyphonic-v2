import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  asksByKind,
  beliefsHeld,
  beliefsRange,
  carriedBy,
  dayName,
  firstLine,
  formatRoomCount,
  heldWords,
  latestAnswer,
  latestHandoff,
  memoryNumbers,
  newest,
  newestDayKept,
  notesForPerson,
  picturesOf,
  plural,
  shortDay,
  stepTo,
  titleOf,
  waitingNotes,
  whenWords,
  type MnemosRoomId,
  type NotebookBundle,
  type Picture,
} from '@/lib/mnemos';
import { HoursDial } from './HoursDial';

export interface GlanceBoardProps {
  bundle: NotebookBundle;
  onGoTo: (room: MnemosRoomId | 'digest' | 'imports', itemId?: string | null) => void;
}

function latestDayLabel(iso: string, now: Date): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const name = dayName(at, now);
  return name === 'Today' || name === 'Yesterday'
    ? name.toLowerCase()
    : shortDay(at, now);
}

/**
 * WP-49 "At a glance" 3-row / 4-track borderless bento board.
 *
 * Row 1: Waiting on you (2 cols) · Hours dial (1 col) · Today (1 col)
 * Row 2: Memory 6-month daily barcode (2 cols) · Beliefs sticks (1 col) · Made lately (1 col)
 * Row 3: What its memory asks (1 col) · Journal .t-own (1 col) · Carrying forward (2 cols)
 */
export function GlanceBoard({ bundle, onGoTo }: GlanceBoardProps) {
  const { life, memories, pendingCandidatesCount } = bundle;
  const now = useMemo(() => new Date(), []);

  const waitingThreads = useMemo(() => waitingNotes(life.notes), [life.notes]);
  const recentAgentNotes = useMemo(() => notesForPerson(life.notes, 2), [life.notes]);
  const day = useMemo(
    () => newestDayKept(life, memories.memories, now),
    [life, memories.memories, now],
  );
  const memNums = useMemo(
    () => memoryNumbers(life, memories.memories, now),
    [life, memories.memories, now],
  );
  const beliefs = useMemo(() => beliefsHeld(life.beliefs), [life.beliefs]);
  const pictures = useMemo(() => picturesOf(life), [life]);
  const asks = useMemo(() => asksByKind(life.questions), [life.questions]);
  const lastAns = useMemo(() => latestAnswer(life.questions), [life.questions]);
  const latestJournal = useMemo(() => newest(life.journal), [life.journal]);
  const latestJournalTitle = useMemo(
    () => (latestJournal ? titleOf(latestJournal.text) : null),
    [latestJournal],
  );
  const handoff = useMemo(() => latestHandoff(life.handoffs), [life.handoffs]);

  const [pickedBelief, setPickedBelief] = useState(0);
  const beliefIdx = Math.min(pickedBelief, Math.max(0, beliefs.length - 1));
  const activeBelief = beliefs[beliefIdx] ?? null;

  const [openPicIdx, setOpenPicIdx] = useState<number | null>(null);
  const openPic: Picture | null =
    openPicIdx !== null ? pictures[openPicIdx] ?? null : null;

  useEffect(() => {
    if (openPicIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPicIdx(null);
      else if (e.key === 'ArrowLeft') {
        setOpenPicIdx((cur) => (cur === null ? null : stepTo(cur, -1, pictures.length)));
      } else if (e.key === 'ArrowRight') {
        setOpenPicIdx((cur) => (cur === null ? null : stepTo(cur, 1, pictures.length)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openPicIdx, pictures.length]);

  if (openPic && openPicIdx !== null) {
    return (
      <section aria-label={openPic.name} data-testid="mnemos-picture-view">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 14,
          }}
        >
          <button
            type="button"
            className="poly-mnemos-back"
            style={{ display: 'inline-flex', margin: 0 }}
            onClick={() => setOpenPicIdx(null)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
            At a glance
          </button>
          {pictures.length > 1 ? (
            <span className="poly-mnemos-steps">
              <button
                type="button"
                className="poly-mnemos-step"
                aria-label="Previous picture"
                disabled={openPicIdx === 0}
                onClick={() => setOpenPicIdx(stepTo(openPicIdx, -1, pictures.length))}
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <span className="poly-mnemos-faint" style={{ padding: '0 4px' }}>
                {openPicIdx + 1} of {pictures.length}
              </span>
              <button
                type="button"
                className="poly-mnemos-step"
                aria-label="Next picture"
                disabled={openPicIdx === pictures.length - 1}
                onClick={() => setOpenPicIdx(stepTo(openPicIdx, 1, pictures.length))}
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </span>
          ) : null}
        </div>
        <div className="poly-mnemos-picture-frame">
          {openPic.picture ? (
            <img src={openPic.picture} alt={openPic.name} />
          ) : (
            <span className="poly-mnemos-faint">{openPic.name}</span>
          )}
        </div>
        <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'baseline' }}>
          <span style={{ fontSize: '0.875rem', color: 'var(--ink-1)' }}>{openPic.name}</span>
          {openPic.at ? (
            <span className="poly-mnemos-faint">{whenWords(openPic.at, now)}</span>
          ) : null}
          {openPic.hour ? (
            <button
              type="button"
              className="poly-mnemos-inline-link poly-mnemos-faint"
              onClick={() => onGoTo('hours', openPic.hour?.id)}
            >
              Open its hour
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  const topWaiting = waitingThreads[0] ?? null;
  const mostDay = Math.max(1, memNums.maxDay);
  const busiest = memNums.strip.reduce(
    (best, cur) => (cur.count > best.count ? cur : best),
    memNums.strip[0],
  );
  const pctAt = (idx: number) =>
    `${(((idx + 0.5) / memNums.strip.length) * 100).toFixed(3)}%`;

  return (
    <div className="poly-mnemos-board-wrap">
      <div className="poly-mnemos-board" data-testid="mnemos-board">
        {/* 1. Waiting on you */}
        <section
          className="poly-mnemos-plate poly-mnemos-board-wait"
          data-testid="mnemos-plate-waiting"
        >
          <button
            type="button"
            className="poly-mnemos-plate-head"
            onClick={() => onGoTo('notes', topWaiting?.id)}
          >
            <span className="poly-mnemos-plate-title">Waiting on you</span>
            {formatRoomCount(waitingThreads.length) ? (
              <span className="poly-mnemos-plate-more">
                {formatRoomCount(waitingThreads.length)}
              </span>
            ) : null}
          </button>

          {topWaiting ? (
            <>
              <p className="poly-mnemos-wait-q">{topWaiting.last.text}</p>
              <span className="poly-mnemos-wait-label">
                Your answer, in your own words
              </span>
              <div className="poly-mnemos-wait-row">
                <input
                  type="text"
                  disabled
                  readOnly
                  aria-label="Note replies are read-only on the web"
                  className="poly-mnemos-wait-input"
                  placeholder="Notes are read-only in cloud web view"
                />
                <button
                  type="button"
                  disabled
                  className="poly-mnemos-btn poly-mnemos-btn--main"
                  style={{ height: 40, paddingInline: 16 }}
                >
                  Send
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 14px', marginTop: 2 }}>
                <button
                  type="button"
                  className="poly-mnemos-inline-link"
                  style={{ fontSize: '0.8125rem', color: 'var(--ink-1)' }}
                  onClick={() => onGoTo('notes', topWaiting.id)}
                >
                  Open the thread
                </button>
                <span className="poly-mnemos-faint">
                  Two-way note replies run through local Mnemos on your Mac.
                </span>
              </div>
            </>
          ) : recentAgentNotes.length > 0 ? (
            <>
              <p className="poly-mnemos-wait-q" style={{ fontSize: '0.9375rem' }}>
                {firstLine(recentAgentNotes[0].text, 180)}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', alignItems: 'baseline' }}>
                <button
                  type="button"
                  className="poly-mnemos-inline-link"
                  style={{ fontSize: '0.8125rem', color: 'var(--ink-2)' }}
                  onClick={() => onGoTo('notes', recentAgentNotes[0].id)}
                >
                  Read notes
                </button>
                {recentAgentNotes[0].at ? (
                  <span className="poly-mnemos-faint">
                    {whenWords(recentAgentNotes[0].at, now)}
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              <p className="poly-mnemos-quiet" style={{ margin: 0 }}>
                Nothing waiting on you.
              </p>
              {pendingCandidatesCount > 0 ? (
                <button
                  type="button"
                  className="poly-mnemos-inline-link"
                  style={{ justifySelf: 'start', fontSize: '0.8125rem', color: 'var(--ink-2)' }}
                  onClick={() => onGoTo('questions')}
                >
                  Review {plural(pendingCandidatesCount, 'suggested memory', 'suggested memories')}
                </button>
              ) : null}
            </div>
          )}
        </section>

        {/* 2. Hours dial */}
        <section
          className="poly-mnemos-plate poly-mnemos-board-hours"
          data-testid="mnemos-plate-hours"
        >
          <button
            type="button"
            className="poly-mnemos-plate-head"
            onClick={() => onGoTo('hours')}
          >
            <span className="poly-mnemos-plate-title">Hours</span>
            {formatRoomCount(life.hours.length) ? (
              <span className="poly-mnemos-plate-more">
                {formatRoomCount(life.hours.length)}
              </span>
            ) : null}
          </button>
          <HoursDial life={life} now={now} />
        </section>

        {/* 3. Today / newest day kept */}
        <section
          className="poly-mnemos-plate poly-mnemos-board-day"
          data-testid="mnemos-plate-day"
        >
          <button
            type="button"
            className="poly-mnemos-plate-head"
            onClick={() => onGoTo('log')}
          >
            <span className="poly-mnemos-plate-title">{day?.name ?? 'Today'}</span>
            {day && day.kept > 0 ? (
              <span className="poly-mnemos-plate-more">
                {day.kept.toLocaleString('en-US')} kept
              </span>
            ) : null}
          </button>

          {day && day.rows.length > 0 ? (
            <ol
              className={
                day.rows.length <= 2
                  ? 'poly-mnemos-day-list poly-mnemos-day-list--short'
                  : 'poly-mnemos-day-list'
              }
              data-testid="mnemos-day-rows"
            >
              {day.rows.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    className="poly-mnemos-day-item"
                    onClick={() => onGoTo(r.room, r.item)}
                  >
                    <span className="poly-mnemos-day-meta">
                      {r.time}
                      {r.tag ? ` · ${r.tag}` : ''}
                    </span>
                    <span className="poly-mnemos-day-text">{r.text}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="poly-mnemos-quiet" style={{ margin: 0 }}>
              Nothing kept yet.
            </p>
          )}
        </section>

        {/* 4. Memory 6-month daily barcode sparkline */}
        <section
          className="poly-mnemos-plate poly-mnemos-board-memory"
          data-testid="mnemos-plate-memory"
        >
          <button
            type="button"
            className="poly-mnemos-plate-head"
            onClick={() => onGoTo('memories')}
          >
            <span className="poly-mnemos-plate-title">Memory</span>
            {memNums.letGo > 0 || memNums.reach > 0 ? (
              <span className="poly-mnemos-plate-more">
                {memNums.letGo.toLocaleString('en-US')} let go
              </span>
            ) : null}
          </button>

          <div className="poly-mnemos-mem-figure">
            <p className="poly-mnemos-mem-count">
              <strong data-testid="mnemos-count">
                {memNums.reach.toLocaleString('en-US')}
              </strong>
              <span>it can reach</span>
            </p>
            <p className="poly-mnemos-faint" style={{ margin: 0 }} data-testid="mnemos-memory-days">
              {memNums.since
                ? `${plural(memNums.days, 'day')} with something kept, since ${memNums.since}`
                : 'Nothing kept yet'}
            </p>
          </div>

          <figure className="poly-mnemos-strip" data-testid="mnemos-day-strip">
            <div
              role="img"
              className="poly-mnemos-ticks"
              aria-label={`Memories kept each day, the last six months${
                memNums.since ? `, since ${memNums.since}` : ''
              }${
                busiest && busiest.count > 0
                  ? `; the most, ${busiest.count}, on ${busiest.date.toLocaleString('en-US', {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                    })}`
                  : ''
              }`}
            >
              {memNums.strip.map((d) => (
                <span
                  key={d.key}
                  data-count={d.count}
                  title={
                    d.count > 0
                      ? `${shortDay(d.date, now)}: ${plural(d.count, 'memory', 'memories')}`
                      : undefined
                  }
                  style={
                    d.count > 0
                      ? {
                          height: `${(18 + 82 * Math.sqrt(d.count / mostDay)).toFixed(1)}%`,
                        }
                      : undefined
                  }
                />
              ))}
            </div>
            <div aria-hidden="true" className="poly-mnemos-months">
              {memNums.months.map((m) => (
                <span key={m.index} style={{ left: pctAt(m.index) }}>
                  {m.name}
                </span>
              ))}
            </div>
          </figure>
        </section>

        {/* 5. Beliefs distribution sticks + stepper */}
        <section
          className="poly-mnemos-plate poly-mnemos-board-beliefs"
          data-testid="mnemos-plate-beliefs"
        >
          <button
            type="button"
            className="poly-mnemos-plate-head"
            onClick={() => onGoTo('beliefs')}
          >
            <span className="poly-mnemos-plate-title">Beliefs</span>
            {beliefs.length > 0 ? (
              <span className="poly-mnemos-plate-more">{beliefsRange(beliefs)}</span>
            ) : null}
          </button>

          {activeBelief ? (
            <>
              <div
                role="slider"
                tabIndex={0}
                aria-label="Its beliefs, each as tall as it is held"
                aria-valuemin={1}
                aria-valuemax={beliefs.length}
                aria-valuenow={beliefIdx + 1}
                aria-valuetext={`${heldWords(activeBelief)}: ${firstLine(activeBelief.text, 120)}`}
                className="poly-mnemos-bars"
                data-testid="mnemos-belief-bars"
                onKeyDown={(e) => {
                  const next =
                    e.key === 'ArrowLeft' || e.key === 'ArrowDown'
                      ? beliefIdx - 1
                      : e.key === 'ArrowRight' || e.key === 'ArrowUp'
                        ? beliefIdx + 1
                        : e.key === 'Home'
                          ? 0
                          : e.key === 'End'
                            ? beliefs.length - 1
                            : null;
                  if (next === null) return;
                  e.preventDefault();
                  setPickedBelief(stepTo(next, 0, beliefs.length));
                }}
              >
                {beliefs.map((b, j) => (
                  <span
                    key={b.id ?? `${b.born ?? ''}:${b.text}`}
                    data-on={j === beliefIdx ? 'true' : undefined}
                    onClick={() => setPickedBelief(j)}
                    style={{
                      height: `${Math.max(8, Math.round((b.confidence ?? 0) * 100))}%`,
                    }}
                  />
                ))}
              </div>

              <div className="poly-mnemos-belief-foot">
                <span style={{ fontSize: '0.75rem', fontVariantNumeric: 'tabular-nums' }}>
                  <strong style={{ fontWeight: 600, color: 'var(--ink-1)' }}>
                    {heldWords(activeBelief)}
                  </strong>
                  <span style={{ color: 'var(--ink-3)' }}>
                    {' '}
                    · {beliefIdx + 1} of {beliefs.length}
                  </span>
                </span>
                {beliefs.length > 1 ? (
                  <span className="poly-mnemos-steps">
                    <button
                      type="button"
                      className="poly-mnemos-step"
                      aria-label="Previous belief"
                      disabled={beliefIdx === 0}
                      onClick={() => setPickedBelief(stepTo(beliefIdx, -1, beliefs.length))}
                    >
                      <ChevronLeft size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="poly-mnemos-step"
                      aria-label="Next belief"
                      disabled={beliefIdx === beliefs.length - 1}
                      onClick={() => setPickedBelief(stepTo(beliefIdx, 1, beliefs.length))}
                    >
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </span>
                ) : null}
              </div>

              <p
                className="poly-mnemos-cut"
                style={{ margin: 0, fontSize: '0.84375rem', color: 'var(--ink-1)', ['--cut-lines' as string]: 4 }}
              >
                {activeBelief.text}
              </p>
            </>
          ) : (
            <p className="poly-mnemos-quiet" style={{ margin: 0 }}>
              It holds no beliefs yet.
            </p>
          )}
        </section>

        {/* 6. Made lately (3 square thumbs) */}
        <section
          className="poly-mnemos-plate poly-mnemos-board-made"
          data-testid="mnemos-plate-made"
        >
          <button
            type="button"
            className="poly-mnemos-plate-head"
            onClick={() => onGoTo('hours')}
          >
            <span className="poly-mnemos-plate-title">Made lately</span>
            {pictures.length > 0 ? (
              <span className="poly-mnemos-plate-more">
                {plural(pictures.length, 'picture')}
              </span>
            ) : null}
          </button>

          {pictures.length > 0 ? (
            <>
              <div className="poly-mnemos-thumbs">
                {pictures.slice(0, 3).map((pic, idx) => (
                  <button
                    key={pic.path}
                    type="button"
                    className="poly-mnemos-thumb"
                    aria-label={`Open ${pic.name}`}
                    onClick={() => setOpenPicIdx(idx)}
                  >
                    {pic.picture ? (
                      <img src={pic.picture} alt={pic.name} loading="lazy" />
                    ) : (
                      <span className="poly-mnemos-faint" style={{ padding: 6 }}>
                        {pic.name}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <p className="poly-mnemos-faint" style={{ margin: 0 }}>
                {pictures[0].name}
                {pictures[0].at ? ` · ${whenWords(pictures[0].at, now)}` : ''}
              </p>
            </>
          ) : (
            <p className="poly-mnemos-quiet" style={{ margin: 0 }}>
              Nothing made yet.
            </p>
          )}
        </section>

        {/* 7. What its memory asks */}
        <section
          className="poly-mnemos-plate poly-mnemos-board-asks"
          data-testid="mnemos-plate-asks"
        >
          <button
            type="button"
            className="poly-mnemos-plate-head"
            onClick={() => onGoTo('questions')}
          >
            <span className="poly-mnemos-plate-title">What its memory asks</span>
            {life.questions.open > 0 ? (
              <span className="poly-mnemos-plate-more">
                {life.questions.open.toLocaleString('en-US')} open
              </span>
            ) : null}
          </button>

          {asks.length > 0 ? (
            <dl className="poly-mnemos-board-asks-list">
              {asks.map((k) => (
                <div key={k.kind}>
                  <dt>{k.title}</dt>
                  <dd>{k.count.toLocaleString('en-US')}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="poly-mnemos-quiet" style={{ margin: 0 }}>
              Nothing is open.
            </p>
          )}

          <p className="poly-mnemos-faint" style={{ margin: 0 }}>
            {lastAns?.at
              ? `Its latest answer, ${latestDayLabel(lastAns.at, now)}`
              : 'It has answered none yet'}
          </p>
        </section>

        {/* 8. Journal (.t-own Newsreader title!) */}
        <section
          className="poly-mnemos-plate poly-mnemos-board-journal"
          data-testid="mnemos-plate-journal"
        >
          <button
            type="button"
            className="poly-mnemos-plate-head"
            onClick={() => onGoTo('journal', latestJournal?.id)}
          >
            <span className="poly-mnemos-plate-title">Journal</span>
            {formatRoomCount(life.journal.length) ? (
              <span className="poly-mnemos-plate-more">
                {formatRoomCount(life.journal.length)}
              </span>
            ) : null}
          </button>

          {latestJournal && latestJournalTitle ? (
            <>
              <p
                className="t-own"
                style={{
                  margin: 0,
                  fontSize: '1.0625rem',
                  lineHeight: 1.32,
                  fontWeight: 500,
                }}
              >
                {latestJournalTitle.title}
              </p>
              {latestJournal.mood ? (
                <p className="poly-mnemos-faint" style={{ margin: 0 }}>
                  mood, in its words: {latestJournal.mood}
                </p>
              ) : null}
              {latestJournalTitle.body ? (
                <p
                  className="poly-mnemos-cut"
                  style={{
                    margin: 0,
                    fontSize: '0.84375rem',
                    color: 'var(--ink-2)',
                    ['--cut-lines' as string]: 2,
                  }}
                >
                  {firstLine(latestJournalTitle.body, 220)}
                </p>
              ) : null}
              {latestJournal.at ? (
                <p className="poly-mnemos-faint" style={{ margin: 0 }}>
                  {whenWords(latestJournal.at, now)}
                </p>
              ) : null}
            </>
          ) : (
            <p className="poly-mnemos-quiet" style={{ margin: 0 }}>
              It hasn&rsquo;t written in its journal yet.
            </p>
          )}
        </section>

        {/* 9. Carrying forward */}
        <section
          className="poly-mnemos-plate poly-mnemos-board-carry"
          data-testid="mnemos-plate-carrying"
        >
          <button
            type="button"
            className="poly-mnemos-plate-head"
            onClick={() => onGoTo('carrying', handoff?.id)}
          >
            <span className="poly-mnemos-plate-title">Carrying forward</span>
            {handoff?.at ? (
              <span className="poly-mnemos-plate-more">
                {whenWords(handoff.at, now)}
              </span>
            ) : null}
          </button>

          {handoff ? (
            <>
              <p
                className="poly-mnemos-cut"
                style={{
                  margin: 0,
                  fontSize: '0.9375rem',
                  color: 'var(--ink-1)',
                  ['--cut-lines' as string]: 4,
                }}
              >
                {handoff.text}
              </p>
              <p className="poly-mnemos-faint" style={{ margin: 0 }}>
                {carriedBy(handoff, life.identity.model)}
              </p>
            </>
          ) : (
            <p className="poly-mnemos-quiet" style={{ margin: 0 }}>
              No note left for its next session.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

export default GlanceBoard;
