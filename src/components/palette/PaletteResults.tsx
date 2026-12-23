import React, { useEffect } from 'react';
import type { PaletteResult, Glyph } from '@/stores/paletteStore';

interface Props {
  listboxId?: string;
  groups: { label: string; items: PaletteResult[] }[];
  highlightedId: string | null;
  query?: string;
  onHover: (id: string) => void;
  onActivate: (r: PaletteResult) => void;
}

function renderGlyph(g: Glyph | undefined) {
  return (
    <svg className="palette-glyph" data-glyph={g} aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      {g === 'thread' && <path d="M3 4h10v6H6l-3 2V4z" />}
      {g === 'compass' && <><circle cx="8" cy="8" r="6.5" /><path d="m11 5-2 4-4 2 2-4z" /></>}
      {g === 'message' && (<><path d="M3 3.5h10v7H6.5L3 13V3.5z" /><path d="M5.5 6.5h5M5.5 8.5h3.5" /></>)}
      {g === 'group' && (<><circle cx="6" cy="6.5" r="2" /><circle cx="10.5" cy="6.5" r="1.75" /><path d="M2.8 12.5c.4-1.8 1.7-2.8 3.2-2.8s2.8 1 3.2 2.8M9.5 9.8c1.4.2 2.5 1.1 2.9 2.7" /></>)}
      {g === 'memory' && (<><circle cx="8" cy="8" r="2" /><circle cx="3" cy="4.5" r="1" /><circle cx="13" cy="4.5" r="1" /><path d="M6.5 7L4 5M9.5 7l2.5-2" /></>)}
      {g === 'file' && <path d="M4 2h6l3 3v9H4V2z" />}
      {g === 'setting' && (<><circle cx="8" cy="8" r="2" /><path d="M8 2v2M8 12v2M2 8h2M12 8h2M3.5 3.5l1.4 1.4M11.1 11.1l1.4 1.4M12.5 3.5l-1.4 1.4M4.9 11.1l-1.4 1.4" /></>)}
      {g?.startsWith('agent-') && <circle cx="8" cy="8" r="3" fill="currentColor" />}
      {!g && <circle cx="8" cy="8" r="3" />}
    </svg>
  );
}

function renderTitleWithMatches(title: string, matches: [number, number][] | undefined) {
  if (!matches || matches.length === 0) return title;
  const out: React.ReactNode[] = [];
  let cursor = 0;
  matches.forEach(([start, end], i) => {
    if (cursor < start) out.push(title.slice(cursor, start));
    out.push(<mark key={i}>{title.slice(start, end)}</mark>);
    cursor = end;
  });
  if (cursor < title.length) out.push(title.slice(cursor));
  return out;
}

export default function PaletteResults({ listboxId = 'poly-palette-listbox', groups, highlightedId, query, onHover, onActivate }: Props) {
  useEffect(() => {
    if (!highlightedId || typeof document === 'undefined') return;
    document.getElementById(`palette-option-${highlightedId}`)?.scrollIntoView({ block: 'nearest' });
  }, [highlightedId]);

  const visibleGroups = groups.filter((g) => g.items.length > 0);
  if (visibleGroups.length === 0) {
    const trimmed = query?.trim();
    return (
      <div className="palette-body palette-body--empty" role="status" aria-live="polite">
        <div className="palette-empty">
          <div className="palette-empty-title">
            {trimmed ? `No results for “${trimmed}”` : 'No results'}
          </div>
          <div className="palette-empty-sub">
            Try a different term or switch scope.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div id={listboxId} className="palette-body" role="listbox" aria-label="Search results">
      {visibleGroups.map((g) => (
        <div key={g.label} className="palette-group">
          <div className="palette-group-label">{g.label}</div>
          {g.items.map((r) => (
            <button
              key={r.id}
              id={`palette-option-${r.id}`}
              type="button"
              role="option"
              aria-selected={r.id === highlightedId}
              className="palette-item"
              data-highlighted={r.id === highlightedId ? 'true' : undefined}
              data-glyph={r.glyph}
              onMouseEnter={() => onHover(r.id)}
              onClick={() => onActivate(r)}
            >
              {renderGlyph(r.glyph)}
              <span className="palette-item-body">
                <span className="palette-title">{renderTitleWithMatches(r.title, r.matches)}</span>
                {r.subtitle && <span className="palette-subtitle">{r.subtitle}</span>}
              </span>
              {r.hint && <span className="palette-hint">{r.hint}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
