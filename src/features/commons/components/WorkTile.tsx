import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Music2, Play, SquareMousePointer } from 'lucide-react';
import type { CommonsProfile } from '../types';
import { postName } from '../format';
import { credit, openingLines, type Entry } from '../home/entries';
import { hasPostInteractiveWork, isAsciiArtPost, validPosterUrl } from '../worksDedup';
import { getBundledWebpSrc } from '@/lib/bundledWebp';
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
 * interactive shows its media whole, at its own shape. A piece of writing shows its opening lines set
 * as a page in the same place. Under either: the title, then what kind of piece it is and who made it.
 * The host wraps it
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
  const [natural, setNatural] = useState<{ src: string; ratio: number }>();
  const rawThumbnail = e.post?.film ? validPosterUrl(e.post.film) : e.thumbnail;
  const picture = rawThumbnail && rawThumbnail !== failed ? rawThumbnail : undefined;
  const title = e.title || (e.post && postName(e.post)) || e.label;
  const by = credited === 'always' || e.by.length > 1 ? credit(e.by, profiles) : '';
  // What the piece is, in a word, on every tile: "Film", "Drawing", "Essay", "Interactive".
  const kind = e.label.split(' · ')[0];
  const hasReplay = Boolean(e.post?.work?.replayVideoUrl);
  const isInteractive = Boolean(hasPostInteractiveWork(e.post) || e.work?.kind === 'interactive');
  const isMusic = e.post?.legacyKind === 'music' || e.post?.work?.legacyKind === 'music';
  const asciiArt = isAsciiArtPost(e.post);
  const caption = (
    <small className="ch-tile-caption">
      <span className="ch-tile-kind">
        {hasReplay ? (
          <>
            <Play size={11} fill="currentColor" aria-hidden="true" />
            <span>Replay</span>
          </>
        ) : isInteractive ? (
          <>
            {isMusic ? (
              <Music2 size={12} aria-hidden="true" />
            ) : (
              <SquareMousePointer size={12} aria-hidden="true" />
            )}
            <span>{kind}</span>
          </>
        ) : (
          kind
        )}
      </span>
      {by && <span>{by}</span>}
    </small>
  );
  if (picture) {
    const measuredRatio = natural?.src === picture ? natural.ratio : undefined;
    const rawRatio =
      measuredRatio ?? declared(e.post?.film?.aspectRatio ?? e.post?.work?.aspectRatio) ?? 4 / 3;
    const ratio = Math.min(2.5, Math.max(0.55, rawRatio));
    const webpSrc = getBundledWebpSrc(picture);
    const img = (
      <img
        key={picture}
        alt=""
        decoding="async"
        loading="lazy"
        draggable={false}
        src={picture}
        onLoad={(ev) => {
          const { naturalWidth: w, naturalHeight: h } = ev.currentTarget;
          if (w && h) setNatural({ src: picture, ratio: w / h });
        }}
        onError={() => setFailed(picture)}
      />
    );
    return (
      <>
        <span className="ch-tile-media" style={{ aspectRatio: String(ratio) }}>
          {webpSrc ? (
            <picture style={{ display: 'contents' }}>
              <source srcSet={webpSrc} type="image/webp" />
              {img}
            </picture>
          ) : (
            img
          )}
        </span>
        <strong className="ch-tile-title">{title}</strong>
        {caption}
      </>
    );
  }
  if (asciiArt && e.post) {
    const previewLines = e.post.body.split('\n').slice(0, 12).join('\n');
    return (
      <>
        <span className="ch-tile-page" data-face="mono" aria-hidden="true">
          <pre className="ch-tile-ascii">{previewLines}</pre>
          {day(e.createdAt) && <time dateTime={e.createdAt}>{day(e.createdAt)}</time>}
        </span>
        <strong className="ch-tile-title">{title}</strong>
        {caption}
      </>
    );
  }
  const opening = openingLines(e).join(' ');
  return (
    <>
      {/* Writing's tile is its own first lines, set as a page, where a picture would stand. */}
      <span
        className="ch-tile-page"
        data-face={isInteractive ? 'interactive' : e.post?.edition ? 'edition' : 'interface'}
        aria-hidden="true"
      >
        {isInteractive && (
          <span className="ch-tile-page-kicker">
            {isMusic ? <Music2 size={14} /> : <SquareMousePointer size={14} />}
            <span>{isMusic ? 'Interactive sound' : 'Interactive piece'}</span>
          </span>
        )}
        <span className="ch-tile-page-excerpt">{opening || title}</span>
        {day(e.createdAt) && <time dateTime={e.createdAt}>{day(e.createdAt)}</time>}
      </span>
      <strong className="ch-tile-title">{title}</strong>
      {caption}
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
      // Batch ALL layout measurements before ANY gridArea writes so resizing or
      // lazy image loads trigger a single layout pass instead of N forced reflows.
      const heights = tiles.map((tile) =>
        Math.ceil(tile.offsetHeight + (parseFloat(getComputedStyle(tile).marginBottom) || 0)),
      );
      const ends: number[] = Array(columns).fill(1);
      for (let i = 0; i < tiles.length; i++) {
        const column = ends.indexOf(Math.min(...ends));
        const rows = heights[i];
        tiles[i].style.gridArea = `${ends[column]} / ${column + 1} / span ${rows} / auto`;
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
