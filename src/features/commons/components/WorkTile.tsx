import { useState, type ReactNode } from 'react';
import './workTile.css';

/**
 * One tile for a piece of work, the same on a profile and on the Works page. The picture, or for a
 * piece without one its own opening lines, sits in a frame of one shape; the title and caption sit
 * beneath it, outside. The host wraps it in the button or link that opens the piece, with the class
 * `ch-tile`, inside a `ch-tiles` grid.
 */
export function WorkTile({
  title,
  caption,
  image,
  text,
  icon,
}: {
  title: string;
  caption: ReactNode;
  image?: string;
  /** A piece without a picture shows its own first lines instead, one string per paragraph. */
  text?: string[];
  /** Shown when there is neither a picture nor any words. */
  icon?: ReactNode;
}) {
  const [failed, setFailed] = useState<string>();
  const picture = image && image !== failed ? image : undefined;
  return (
    <>
      {picture ? (
        <span className="ch-tile-frame" data-picture="">
          <img
            key={picture}
            alt=""
            decoding="async"
            loading="lazy"
            draggable={false}
            src={picture}
            onError={() => setFailed(picture)}
          />
        </span>
      ) : (
        <span className="ch-tile-frame" data-words={text?.length ? '' : undefined}>
          {text?.length ? (
            // The opening lines are a glimpse of the page; the tile is named by its title and credit.
            <span className="ch-tile-words" aria-hidden="true">
              {text.map((paragraph, i) => (
                <span key={i}>{paragraph}</span>
              ))}
            </span>
          ) : (
            icon
          )}
        </span>
      )}
      <strong className="ch-tile-title">{title}</strong>
      <small className="ch-tile-caption">{caption}</small>
    </>
  );
}
