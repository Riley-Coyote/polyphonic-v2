import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import {
  atDate,
  beliefKey,
  beliefsHeld,
  firstLine,
  longDay,
  plural,
  restsOnWords,
  shortDay,
  type MnemosRoomId,
  type NotebookBelief,
  type NotebookBundle,
  type NotebookMemory,
} from '@/lib/mnemos';

export interface BeliefsRoomProps {
  bundle: NotebookBundle;
  selectedItemId?: string | null;
  onGoTo: (room: MnemosRoomId, itemId?: string | null) => void;
}

function fmtHeld(confidence: number | undefined): string {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return '';
  return `held at ${Math.round(confidence * 100)}%`;
}

function fmtShort(iso: string | null | undefined, now: Date): string {
  const d = atDate(iso);
  return d ? shortDay(d, now) : '';
}

/**
 * Beliefs room matching `07-beliefs-dark.png`:
 * left belief list ranked by confidence + right confidence bar, quiet line,
 * `What it rests on` clickable memories, and `How it has been held` history.
 */
export function BeliefsRoom({ bundle, selectedItemId, onGoTo }: BeliefsRoomProps) {
  const { life, memories } = bundle;
  const now = useMemo(() => new Date(), []);

  const byId = useMemo(
    () => new Map(memories.memories.map((m) => [m.id, m])),
    [memories.memories],
  );

  const items = useMemo(
    () =>
      beliefsHeld(life.beliefs).map((belief) => ({
        belief,
        key: beliefKey(belief),
      })),
    [life.beliefs],
  );

  const [selectedKey, setSelectedKey] = useState<string | null>(() => {
    if (selectedItemId) {
      const hit = items.find(
        (x) => x.key === selectedItemId || x.belief.id === selectedItemId,
      );
      if (hit) return hit.key;
    }
    return items[0]?.key ?? null;
  });

  useEffect(() => {
    if (!selectedItemId) return;
    const hit = items.find(
      (x) => x.key === selectedItemId || x.belief.id === selectedItemId,
    );
    if (hit) setSelectedKey(hit.key);
  }, [items, selectedItemId]);

  const active = items.find((x) => x.key === selectedKey) ?? null;

  if (items.length === 0) {
    return (
      <p className="poly-mnemos-empty" data-testid="mnemos-beliefs-empty">
        No beliefs yet. One forms only when it says yes to a question its memory asks.
      </p>
    );
  }

  return (
    <div
      className="poly-mnemos-split"
      data-open={active ? 'true' : undefined}
      data-testid="mnemos-beliefs"
    >
      <div className="poly-mnemos-split-grid">
        <div className="poly-mnemos-list-col">
          <ul className="poly-mnemos-group-plate" aria-label="Beliefs">
            {items.map(({ belief, key }) => {
              const isCurrent = active?.key === key;
              const dateLabel = fmtShort(belief.revised ?? belief.born, now);
              return (
                <li key={key}>
                  <button
                    type="button"
                    className="poly-mnemos-group-row"
                    aria-current={isCurrent ? 'true' : undefined}
                    onClick={() => setSelectedKey(key)}
                  >
                    <span className="poly-mnemos-group-row-title">
                      {firstLine(belief.text, 200)}
                    </span>
                    {belief.confidence !== undefined ? (
                      <span className="poly-mnemos-group-row-note">
                        {fmtHeld(belief.confidence)}
                      </span>
                    ) : null}
                    {dateLabel ? (
                      <span className="poly-mnemos-group-row-summary">
                        {dateLabel}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="poly-mnemos-detail-col">
          {active ? (
            <div className="poly-mnemos-push">
              <button
                type="button"
                className="poly-mnemos-back"
                onClick={() => setSelectedKey(null)}
              >
                <ChevronLeft size={15} aria-hidden="true" />
                Beliefs
              </button>
              <BeliefDetail
                belief={active.belief}
                ownModel={life.identity.model}
                now={now}
                restsOn={(active.belief.supports ?? [])
                  .map((id) => byId.get(id))
                  .filter((m): m is NotebookMemory => m !== undefined)}
                contradicts={(active.belief.contradicts ?? [])
                  .map((id) => byId.get(id))
                  .filter((m): m is NotebookMemory => m !== undefined)}
                onOpenMemory={(id) => onGoTo('memories', id)}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function BeliefDetail({
  belief,
  ownModel,
  now,
  restsOn,
  contradicts,
  onOpenMemory,
}: {
  belief: NotebookBelief;
  ownModel: string;
  now: Date;
  restsOn: NotebookMemory[];
  contradicts: NotebookMemory[];
  onOpenMemory: (id: string) => void;
}) {
  const firm = Math.max(0, Math.min(100, Math.round((belief.confidence ?? 0) * 100)));
  const history = belief.history ?? [];
  const lowered = history.filter((h) => (h.to ?? 0) < (h.from ?? 0)).length;
  const raised = history.filter((h) => (h.to ?? 0) > (h.from ?? 0)).length;
  const bornDate = atDate(belief.born);

  const lineParts = [
    `Held at ${firm}%`,
    restsOnWords(restsOn, ownModel),
    bornDate ? `since ${longDay(bornDate)}` : null,
    lowered
      ? `lowered ${plural(lowered, 'time')}${raised ? ', then raised again' : ''}`
      : null,
  ].filter(Boolean);

  return (
    <article aria-label="A belief" data-testid="mnemos-belief-opened" style={{ paddingTop: 2 }}>
      <p className="poly-mnemos-words" style={{ fontSize: '1.0625rem' }}>
        {belief.text}
      </p>

      <div
        role="img"
        aria-label={`Held at ${firm}%`}
        className="poly-mnemos-held-bar"
        data-testid="mnemos-belief-held"
      >
        <i style={{ width: `${firm}%` }} />
      </div>

      <p className="poly-mnemos-faint" style={{ margin: 0, fontSize: '0.8125rem' }}>
        {lineParts.join(' · ')}
      </p>

      <div className="poly-mnemos-section-stack">
        {restsOn.length > 0 ? (
          <section aria-label="What it rests on">
            <h3 className="poly-mnemos-group-label">
              <span>What it rests on</span>
              <span className="poly-mnemos-group-count">
                {restsOn.length.toLocaleString('en-US')}
              </span>
            </h3>
            <ul className="poly-mnemos-group-plate">
              {restsOn.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="poly-mnemos-group-row"
                    onClick={() => onOpenMemory(m.id)}
                  >
                    <span className="poly-mnemos-group-row-title">
                      {firstLine(m.content, 160)}
                    </span>
                    {m.born ? (
                      <span className="poly-mnemos-group-row-note">
                        {fmtShort(m.born, now)}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {contradicts.length > 0 ? (
          <section aria-label="What pushes against it">
            <h3 className="poly-mnemos-group-label">
              <span>What pushes against it</span>
              <span className="poly-mnemos-group-count">
                {contradicts.length.toLocaleString('en-US')}
              </span>
            </h3>
            <ul className="poly-mnemos-group-plate">
              {contradicts.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="poly-mnemos-group-row"
                    onClick={() => onOpenMemory(m.id)}
                  >
                    <span className="poly-mnemos-group-row-title">
                      {firstLine(m.content, 160)}
                    </span>
                    {m.born ? (
                      <span className="poly-mnemos-group-row-note">
                        {fmtShort(m.born, now)}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {history.length > 0 ? (
          <section aria-label="How it has been held">
            <h3 className="poly-mnemos-group-label">
              <span>How it has been held</span>
              <span className="poly-mnemos-group-count">
                {history.length.toLocaleString('en-US')}
              </span>
            </h3>
            <ul className="poly-mnemos-group-plate">
              {history.map((h, i) => (
                <li
                  key={`${h.at ?? ''}:${h.from ?? ''}:${h.to ?? ''}:${i}`}
                  className="poly-mnemos-group-row poly-mnemos-group-row--static"
                >
                  <span className="poly-mnemos-group-row-title">
                    From {Math.round((h.from ?? 0) * 100)}% to{' '}
                    {Math.round((h.to ?? 0) * 100)}%
                  </span>
                  {h.at ? (
                    <span className="poly-mnemos-group-row-note">
                      {fmtShort(h.at, now)}
                    </span>
                  ) : null}
                  {h.reason ? (
                    <span className="poly-mnemos-group-row-summary">
                      {h.reason}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </article>
  );
}

export default BeliefsRoom;
