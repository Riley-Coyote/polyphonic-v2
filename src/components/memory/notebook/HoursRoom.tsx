import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  KIND,
  KIND_LONG,
  atDate,
  dayName,
  firstLine,
  modelName,
  picturesMadeBy,
  plural,
  possessive,
  shortDay,
  stepTo,
  tempWord,
  temperature,
  threads,
  titleOf,
  trailSentence,
  type MnemosRoomId,
  type NotebookBundle,
  type NotebookHour,
  type NotebookMemory,
  type Picture,
} from '@/lib/mnemos';
import { formatClockTime } from '@/lib/formatTime';
import { HoursDial } from './HoursDial';
import { useVisibleMinute } from './useVisibleMinute';

function formatWhen(iso: string | null | undefined, now: Date): string {
  const at = atDate(iso);
  if (!at) return '';
  return `${dayName(at, now)}, ${formatClockTime(at)}`;
}

export interface HoursRoomProps {
  bundle: NotebookBundle;
  selectedItemId?: string | null;
  onGoTo: (room: MnemosRoomId, itemId?: string | null) => void;
}

function stateLabelOf(hour: NotebookHour, nowMs: number): string {
  if (hour.status && hour.status !== 'done') return hour.reason || hour.status;
  if (hour.reason) return hour.reason;
  return tempWord(temperature(hour, nowMs), hour).toLowerCase();
}

function safeWebUrl(raw: string): { href: string | null; shown: string } {
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      const shown = `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}`;
      return { href: parsed.toString(), shown };
    }
  } catch {
    /* non-URL string recorded by the hour */
  }
  return { href: null, shown: trimmed };
}

/**
 * Hours room matching `04-hours-dark.png`:
 * top 24h `<HoursDial>` + description sentence, then split quiet-hour list
 * beside full run detail (journal, notes, made pictures w/ lightbox, read online
 * links, searched queries, closing words, and 3-group memory trail).
 */
export function HoursRoom({ bundle, selectedItemId, onGoTo }: HoursRoomProps) {
  const { life, memories } = bundle;
  const agentId = life.identity.agentId;
  const now = useVisibleMinute();
  const nowMs = now.getTime();
  const name = life.identity.name || 'Luca';
  const splitRef = useRef<HTMLDivElement | null>(null);
  const [isWide, setIsWide] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth > 720,
  );
  const [userClosed, setUserClosed] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (selectedItemId && life.hours.some((h) => h.id === selectedItemId)) {
      return selectedItemId;
    }
    return isWide ? (life.hours[0]?.id ?? null) : null;
  });

  const [gallery, setGallery] = useState<{ items: Picture[]; index: number } | null>(
    null,
  );

  useEffect(() => {
    const el = splitRef.current;
    if (!el) return;
    const measure = () => setIsWide((el.clientWidth || window.innerWidth) > 720);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [life.hours.length]);

  useEffect(() => {
    setGallery(null);
    setUserClosed(false);
    setSelectedId(isWide ? (life.hours[0]?.id ?? null) : null);
    // Only reset on agent switch; item/selection sync runs below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  useEffect(() => {
    if (selectedItemId && life.hours.some((h) => h.id === selectedItemId)) {
      setUserClosed(false);
      setSelectedId(selectedItemId);
      return;
    }
    const stillExists = selectedId !== null && life.hours.some((h) => h.id === selectedId);
    if (!stillExists) {
      setSelectedId(isWide && !userClosed ? (life.hours[0]?.id ?? null) : null);
    }
  }, [isWide, life.hours, selectedId, selectedItemId, userClosed]);

  useEffect(() => {
    if (!gallery) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGallery(null);
      else if (e.key === 'ArrowLeft') {
        setGallery((g) =>
          g ? { ...g, index: stepTo(g.index, -1, g.items.length) } : null,
        );
      } else if (e.key === 'ArrowRight') {
        setGallery((g) =>
          g ? { ...g, index: stepTo(g.index, 1, g.items.length) } : null,
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gallery]);

  if (gallery) {
    const pic = gallery.items[gallery.index];
    return (
      <section aria-label={pic?.name ?? 'Picture'}>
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
            onClick={() => setGallery(null)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
            Hours
          </button>
          {gallery.items.length > 1 ? (
            <span className="poly-mnemos-steps">
              <button
                type="button"
                className="poly-mnemos-step"
                aria-label="Previous picture"
                disabled={gallery.index === 0}
                onClick={() =>
                  setGallery({
                    ...gallery,
                    index: stepTo(gallery.index, -1, gallery.items.length),
                  })
                }
              >
                <ChevronLeft size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="poly-mnemos-step"
                aria-label="Next picture"
                disabled={gallery.index === gallery.items.length - 1}
                onClick={() =>
                  setGallery({
                    ...gallery,
                    index: stepTo(gallery.index, 1, gallery.items.length),
                  })
                }
              >
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </span>
          ) : null}
        </div>
        <div className="poly-mnemos-picture-frame">
          {pic?.picture ? <img src={pic.picture} alt={pic.name} /> : null}
        </div>
        {pic ? (
          <p className="poly-mnemos-faint" style={{ marginTop: 10 }}>
            {pic.name}
            {pic.at ? ` · ${formatWhen(pic.at, now)}` : ''}
          </p>
        ) : null}
      </section>
    );
  }

  const activeHour = life.hours.find((h) => h.id === selectedId) ?? null;

  return (
    <div data-testid="mnemos-hours-room">
      <div className="poly-mnemos-hours-head">
        <HoursDial life={life} now={now} testId="mnemos-hours-dial" />
        <div>
          <p style={{ margin: 0, maxWidth: '44ch', fontSize: 'var(--text-ui)', lineHeight: 1.58, color: 'var(--ink-2)' }}>
            Time between conversations that&rsquo;s {possessive(name)} own: an hour
            to themselves, half an hour for the day&rsquo;s work, a short time each night
            to dream.
          </p>
          {bundle.source === 'cloud' && life.hours.length === 0 ? (
            <p className="poly-mnemos-faint" style={{ marginTop: 10, maxWidth: '46ch' }}>
              Scheduled quiet hours run locally on your Mac through Mnemos. In
              Polyphonic cloud, background consolidation cycles appear here when run.
            </p>
          ) : null}
        </div>
      </div>

      {life.hours.length === 0 ? (
        <p className="poly-mnemos-empty">
          No quiet hour has run yet. Each one appears here as soon as it ends.
        </p>
      ) : (
        <div
          ref={splitRef}
          className="poly-mnemos-split"
          data-open={activeHour ? 'true' : undefined}
        >
          <div className="poly-mnemos-split-grid">
            <div className="poly-mnemos-list-col">
              <ul className="poly-mnemos-group-plate" aria-label="Quiet hours">
                {life.hours.map((hour) => {
                  const d = atDate(hour.start ?? hour.end);
                  const noteTime = d
                    ? d.toDateString() === now.toDateString()
                      ? formatClockTime(d)
                      : shortDay(d, now)
                    : '';
                  const rowTitle = [
                    KIND[hour.kind] ?? hour.kind,
                    hour.practice ? 'practice' : null,
                    stateLabelOf(hour, nowMs),
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <li key={hour.id}>
                      <button
                        type="button"
                        className="poly-mnemos-group-row"
                        aria-current={activeHour?.id === hour.id ? 'true' : undefined}
                        onClick={() => {
                          setUserClosed(false);
                          setSelectedId(hour.id);
                        }}
                      >
                        <span className="poly-mnemos-group-row-title">
                          {rowTitle}
                        </span>
                        {noteTime ? (
                          <span className="poly-mnemos-group-row-note">
                            {noteTime}
                          </span>
                        ) : null}
                        <span className="poly-mnemos-group-row-summary">
                          {firstLine(trailSentence(hour), 86)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="poly-mnemos-detail-col">
              {activeHour ? (
                <div className="poly-mnemos-push">
                  <button
                    type="button"
                    className="poly-mnemos-back"
                    onClick={() => {
                      setUserClosed(true);
                      setSelectedId(null);
                    }}
                  >
                    <ChevronLeft size={15} aria-hidden="true" />
                    Hours
                  </button>
                  <HourDetail
                    hour={activeHour}
                    bundle={bundle}
                    memories={memories.memories}
                    now={now}
                    onGoTo={onGoTo}
                    onOpenPictures={(items, index) => setGallery({ items, index })}
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function HourDetail({
  hour,
  bundle,
  memories,
  now,
  onGoTo,
  onOpenPictures,
}: {
  hour: NotebookHour;
  bundle: NotebookBundle;
  memories: readonly NotebookMemory[];
  now: Date;
  onGoTo: (room: MnemosRoomId, itemId?: string | null) => void;
  onOpenPictures: (items: Picture[], index: number) => void;
}) {
  const { life } = bundle;
  const byId = useMemo(
    () => new Map(memories.map((m) => [m.id, m])),
    [memories],
  );
  const allThreads = useMemo(() => threads(life.notes), [life.notes]);
  const threadOf = (noteId: string) =>
    allThreads.find((t) => t.notes.some((n) => n.id === noteId))?.id ?? noteId;

  const made = useMemo(() => picturesMadeBy(life, hour), [hour, life]);
  const refused = [...new Set(hour.refused ?? [])];
  const endDate = atDate(hour.end);
  const stateWord = stateLabelOf(hour, now.getTime()).replace(/^./, (c) =>
    c.toUpperCase(),
  );

  const headParts = [
    hour.start
      ? `${formatWhen(hour.start, now)}${endDate ? ` to ${formatClockTime(endDate)}` : ''}`
      : endDate
        ? formatWhen(hour.end, now)
        : null,
    stateWord,
    hour.modelName || hour.model
      ? `ran as ${hour.modelName || modelName(hour.model)}`
      : null,
    refused.length > 0
      ? `${plural(refused.length, 'tool')} refused`
      : 'nothing refused',
    hour.practice ? 'practice, on a copy of their memory' : null,
    hour.online === true ? 'online' : hour.online === false ? 'offline' : null,
    hour.guarded === true ? 'guarded' : null,
  ].filter(Boolean);

  const readPages = (hour.web?.read ?? []).map(safeWebUrl);
  const searched = hour.web?.searched ?? [];

  return (
    <article aria-label="A quiet hour" data-testid="mnemos-hour-opened">
      <p className="poly-mnemos-faint" style={{ margin: '0 0 8px' }}>
        {headParts.join(' · ')}
      </p>
      <h2
        style={{
          margin: '0 0 10px',
          fontSize: 'var(--text-title)',
          fontWeight: 600,
          letterSpacing: '-0.01em',
          color: 'var(--ink-1)',
        }}
      >
        {KIND_LONG[hour.kind] ?? KIND[hour.kind] ?? hour.kind}
        {hour.practice ? ', a practice run' : ''}
      </h2>
      <p className="poly-mnemos-words">{trailSentence(hour)}</p>

      {hour.journal.length > 0 ? (
        <section className="poly-mnemos-hour-part">
          <h3 className="poly-mnemos-group-label" style={{ marginBottom: 2 }}>
            What they wrote in their journal
          </h3>
          {hour.journal.map((j) => (
            <button
              key={j.id}
              type="button"
              className="poly-mnemos-group-row"
              style={{ marginInline: -12, width: 'calc(100% + 24px)' }}
              onClick={() => onGoTo('journal', j.id)}
            >
              <span
                className="poly-mnemos-group-row-title"
                style={{ fontWeight: 600 }}
              >
                {titleOf(j.text).title || firstLine(j.text)}
              </span>
              {j.mood ? (
                <span className="poly-mnemos-group-row-summary">
                  mood, in their words: {j.mood}
                </span>
              ) : null}
            </button>
          ))}
        </section>
      ) : null}

      {hour.notes.length > 0 ? (
        <section className="poly-mnemos-hour-part">
          <h3 className="poly-mnemos-group-label" style={{ marginBottom: 2 }}>
            The notes they left
          </h3>
          {hour.notes.map((n) => (
            <button
              key={n.id}
              type="button"
              className="poly-mnemos-group-row"
              style={{ marginInline: -12, width: 'calc(100% + 24px)' }}
              onClick={() => onGoTo('notes', threadOf(n.id))}
            >
              <span className="poly-mnemos-group-row-title">
                {firstLine(n.text, 200)}
              </span>
            </button>
          ))}
        </section>
      ) : null}

      {made.length > 0 ? (
        <section className="poly-mnemos-hour-part">
          <h3 className="poly-mnemos-group-label" style={{ marginBottom: 4 }}>
            What they made
          </h3>
          <div className="poly-mnemos-thumbs">
            {made.map((pic, idx) => (
              <button
                key={pic.path}
                type="button"
                className="poly-mnemos-thumb"
                aria-label={`Open ${pic.name}`}
                onClick={() => onOpenPictures(made, idx)}
              >
                {pic.picture ? (
                  <img src={pic.picture} alt={pic.name} loading="lazy" />
                ) : (
                  <span className="poly-mnemos-faint">{pic.name}</span>
                )}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {readPages.length > 0 ? (
        <section className="poly-mnemos-hour-part">
          <h3 className="poly-mnemos-group-label" style={{ marginBottom: 2 }}>
            Read online
          </h3>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
            {readPages.map((page, i) => (
              <li key={`${page.shown}:${i}`}>
                {page.href ? (
                  <a
                    href={page.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="poly-mnemos-web-link"
                  >
                    {page.shown}
                  </a>
                ) : (
                  <span className="poly-mnemos-faint">{page.shown}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {searched.length > 0 ? (
        <section className="poly-mnemos-hour-part">
          <h3 className="poly-mnemos-group-label" style={{ marginBottom: 2 }}>
            Searched
          </h3>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 3 }}>
            {searched.map((q, i) => (
              <li key={`${q}:${i}`} className="poly-mnemos-faint" style={{ fontSize: '0.8125rem' }}>
                {q}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {hour.said ? (
        <section className="poly-mnemos-hour-part">
          <h3 className="poly-mnemos-group-label" style={{ marginBottom: 2 }}>
            What they said when the hour ended
          </h3>
          <p className="poly-mnemos-quiet" style={{ margin: 0, whiteSpace: 'pre-line' }}>
            {hour.said}
          </p>
        </section>
      ) : null}

      <div className="poly-mnemos-section-stack">
        <TrailGroup
          label="Woke with, in hand"
          ids={hour.trail.woke}
          byId={byId}
          now={now}
          onOpen={(id) => onGoTo('memories', id)}
        />
        <TrailGroup
          label="Found waiting, as questions"
          ids={hour.trail.waiting}
          byId={byId}
          now={now}
          onOpen={(id) => onGoTo('memories', id)}
        />
        <TrailGroup
          label="Reached for"
          ids={hour.trail.reached}
          byId={byId}
          now={now}
          onOpen={(id) => onGoTo('memories', id)}
        />
      </div>
    </article>
  );
}

function TrailGroup({
  label,
  ids,
  byId,
  now,
  onOpen,
}: {
  label: string;
  ids: readonly string[];
  byId: ReadonlyMap<string, NotebookMemory>;
  now: Date;
  onOpen: (id: string) => void;
}) {
  const rows = ids
    .map((id) => byId.get(id))
    .filter((m): m is NotebookMemory => m !== undefined);
  if (rows.length === 0) return null;
  return (
    <section aria-label={label}>
      <h3 className="poly-mnemos-group-label">
        <span>{label}</span>
        <span className="poly-mnemos-group-count">
          {rows.length.toLocaleString('en-US')}
        </span>
      </h3>
      <ul className="poly-mnemos-group-plate">
        {rows.map((m) => {
          const d = atDate(m.born);
          return (
            <li key={m.id}>
              <button
                type="button"
                className="poly-mnemos-group-row"
                onClick={() => onOpen(m.id)}
              >
                <span className="poly-mnemos-group-row-title">
                  {firstLine(m.content, 150)}
                </span>
                {d ? (
                  <span className="poly-mnemos-group-row-note">
                    {shortDay(d, now)}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default HoursRoom;
