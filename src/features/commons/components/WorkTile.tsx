import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { CommonsProfile } from '../types';
import { categoryNames } from '../library/model';
import { postName } from '../format';
import { credit, openingLines, type Entry } from '../home/entries';
import './workTile.css';

/** "Nov 12", with the year when it isn't this one. */
function day(iso: string) {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return '';
  return at.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: at.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

/** A declared shape such as "16 / 9", held until the picture itself says. */
function declared(ratio?: string) {
  const [w, h] = String(ratio ?? '')
    .split(/[/:]/)
    .map((n) => parseFloat(n));
  return w > 0 && h > 0 ? w / h : undefined;
}

/**
 * One tile for a piece of work, the same on a profile and on the Works page. A picture, film or
 * interactive shows its media whole, at its own shape, with the title and caption beneath. A piece
 * of writing has no box: its title, what it is and when, and its opening lines. The host wraps it
 * in the button or link that opens the piece, with the class `ch-tile`, inside `WorkTiles`.
 */
export function WorkTile({
  entry: e,
  profiles,
  credited = 'always',
}: {
  entry: Entry;
  profiles: Map<string, CommonsProfile>;
  /** A profile names its own person only on work made with others. */
  credited?: 'always' | 'shared';
}) {
  const [failed, setFailed] = useState<string>();
  const [natural, setNatural] = useState<number>();
  const picture = e.thumbnail && e.thumbnail !== failed ? e.thumbnail : undefined;
  const title = e.title || (e.post && postName(e.post)) || e.label;
  const by = credited === 'always' || e.by.length > 1 ? credit(e.by, profiles) : '';
  if (picture) {
    const ratio = natural ?? declared(e.post?.film?.aspectRatio ?? e.post?.work?.aspectRatio) ?? 4 / 3;
    return (
      <>
        <span className="ch-tile-media" style={{ aspectRatio: String(ratio) }}>
          <img
            key={picture}
            alt=""
            decoding="async"
            loading="lazy"
            draggable={false}
            src={picture}
            onLoad={(ev) => {
              const { naturalWidth: w, naturalHeight: h } = ev.currentTarget;
              if (w && h) setNatural(w / h);
            }}
            onError={() => setFailed(picture)}
          />
        </span>
        <strong className="ch-tile-title">{title}</strong>
        <small className="ch-tile-caption">{by ? e.label + ' · ' + by : e.label}</small>
      </>
    );
  }
  // Writing, papers, skills and tools: what it is is the kind alone, without its reading time.
  const article = e.post?.edition?.article;
  const kind = article ? categoryNames[article.kind] : e.label;
  const opening = openingLines(e).join(' ');
  return (
    <>
      <strong className="ch-tile-title">{title}</strong>
      <small className="ch-tile-meta">
        {[kind, day(e.createdAt), by].filter(Boolean).join(' · ')}
      </small>
      {opening && (
        // A glimpse of the page; the tile is named by its title and credit.
        <span className="ch-tile-opening" data-face={e.post?.edition ? 'edition' : 'interface'} aria-hidden="true">
          {opening}
        </span>
      )}
    </>
  );
}

/**
 * Two columns that fill independently: each next tile goes into the shorter column, in order, so
 * nothing is cropped or padded to a shared row. The tiles stay in reading order in the document;
 * only where they stand is placed. One column on a phone.
 */
export function WorkTiles({ label, children }: { label?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const tiles = Array.from(grid.children) as HTMLElement[];
      // The stylesheet's own count: the computed track list would also count tracks that stale
      // placements create.
      const columns = Math.max(1, parseInt(getComputedStyle(grid).getPropertyValue('--columns'), 10) || 1);
      if (tiles.length < 2) {
        // A single piece is laid out by the stylesheet alone.
        for (const tile of tiles) tile.style.removeProperty('grid-area');
        delete grid.dataset.flowing;
        return;
      }
      const ends: number[] = Array(columns).fill(1);
      for (const tile of tiles) {
        const column = ends.indexOf(Math.min(...ends));
        // Layout height, untouched by an arriving page's translate or a picture's hover scale.
        const rows = Math.ceil(tile.offsetHeight + parseFloat(getComputedStyle(tile).marginBottom));
        tile.style.gridArea = `${ends[column]} / ${column + 1} / span ${rows} / auto`;
        ends[column] += rows;
      }
      grid.dataset.flowing = '';
    };
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const sizes = new ResizeObserver(ask);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(grid);
      for (const tile of Array.from(grid.children)) sizes.observe(tile);
    };
    const changes = new MutationObserver(() => {
      watch();
      ask();
    });
    place();
    watch();
    changes.observe(grid, { childList: true });
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      changes.disconnect();
    };
  }, []);
  return (
    <section ref={ref} className="ch-tiles" aria-label={label}>
      {children}
    </section>
  );
}
