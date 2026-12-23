import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  SHARED,
  atDate,
  modelName,
  plural,
  shortDay,
  type NotebookBundle,
} from '@/lib/mnemos';
import { useVisibleMinute } from './useVisibleMinute';

export interface SharedRoomProps {
  bundle: NotebookBundle;
}

/**
 * Shared memory room: lists real shared memory rows when present (with author
 * filter & word search), or displays the honest `SHARED.*` notice when empty,
 * off, elsewhere (Cloud single-agent view), or unreadable.
 */
export function SharedRoom({ bundle }: SharedRoomProps) {
  const { shared } = bundle.life;
  const now = useVisibleMinute();
  const [query, setQuery] = useState('');
  const [authorFilter, setAuthorFilter] = useState<string>('all');

  const authors = useMemo(() => {
    const unique = new Set<string>();
    for (const row of shared.rows) {
      if (row.author) unique.add(row.author);
    }
    return [...unique];
  }, [shared.rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shared.rows.filter((row) => {
      if (authorFilter !== 'all' && row.author !== authorFilter) return false;
      if (!q) return true;
      return `${row.content}\n${row.author}\n${row.model}`.toLowerCase().includes(q);
    });
  }, [authorFilter, query, shared.rows]);

  if (shared.rows.length === 0) {
    const message =
      shared.status === 'off'
        ? SHARED.off
        : shared.status === 'error'
          ? SHARED.error
          : shared.status === 'elsewhere' || bundle.source === 'cloud'
            ? SHARED.elsewhere
            : SHARED.empty;

    return (
      <div data-testid="mnemos-shared-empty">
        <p className="poly-mnemos-empty">{message}</p>
      </div>
    );
  }

  return (
    <div data-testid="mnemos-shared">
      <p className="poly-mnemos-note-k">
        Approved words shared across agents in group rooms or your shared memory graph.
        {bundle.source === 'cloud'
          ? ' Adding or withdrawing shared entries runs inside group conversations or local Mnemos on your Mac.'
          : ''}
      </p>

      <div className="poly-mnemos-tools" style={{ position: 'static', background: 'none' }}>
        <div className="poly-mnemos-tools-top">
          <label className="poly-mnemos-search">
            <Search size={14} className="poly-mnemos-search-icon" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={SHARED.search}
              aria-label={SHARED.search}
            />
          </label>
        </div>

        {authors.length > 1 ? (
          <div className="poly-mnemos-chips" role="group" aria-label={SHARED.author}>
            <button
              type="button"
              className="poly-mnemos-chip"
              aria-pressed={authorFilter === 'all'}
              onClick={() => setAuthorFilter('all')}
            >
              {SHARED.all}
            </button>
            {authors.map((author) => (
              <button
                key={author}
                type="button"
                className="poly-mnemos-chip"
                aria-pressed={authorFilter === author}
                onClick={() => setAuthorFilter(author)}
              >
                {author}
              </button>
            ))}
            <span className="poly-mnemos-chips-count">
              {plural(filtered.length, 'entry', 'entries')}
            </span>
          </div>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <p className="poly-mnemos-empty">{SHARED.none}</p>
      ) : (
        <div className="poly-mnemos-entries">
          {filtered.map((row) => {
            const d = atDate(row.born);
            return (
              <article key={row.id} className="poly-mnemos-jentry">
                <div className="poly-mnemos-row-meta">
                  <span className="tag" style={{ color: 'var(--ink-1)', fontWeight: 500 }}>
                    {row.author || 'Shared'}
                  </span>
                  {row.model ? <span>{modelName(row.model)}</span> : null}
                  {d ? <span>{shortDay(d, now)}</span> : null}
                </div>
                <p className="poly-mnemos-jentry-body" style={{ marginTop: 6 }}>
                  {row.content}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default SharedRoom;
