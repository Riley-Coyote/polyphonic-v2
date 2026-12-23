import { useMemo, useState } from 'react';
import { ArrowUpRight, Music2, Play, RotateCcw, SquareMousePointer, X } from 'lucide-react';
import { buildStandaloneHtmlDoc } from '@/components/canvas/artifactRuntime';
import { safeInteractiveEmbedUrl } from '../worksDedup';
import { useFrameRing } from '../home/frameRing';
import './interactiveEmbed.css';

interface InteractiveEmbedCardProps {
  embedUrl?: string;
  htmlSource?: string;
  posterUrl?: string;
  title?: string;
  medium?: string;
  isMusic?: boolean;
  /** Default aspect ratio when a poster is shown (defaults to 16 / 10). */
  aspectRatio?: string;
  /** Lightbox mode fills the darkroom stage cleanly without extra top margin. */
  variant?: 'stream' | 'detail' | 'lightbox';
  /** Optional button to inspect in the darkroom viewer when in stream mode. */
  onInspect?: (trigger: HTMLElement) => void;
}

/**
 * Gallery-grade viewer for interactive HTTPS art & generative sound pieces
 * (such as the 71 archived Claude Field works).
 *
 * Security invariant: NEVER auto-loads third-party scripts on scroll; requires
 * explicit click to launch, and strictly isolates the iframe with
 * `sandbox="allow-scripts"` (NO `allow-same-origin`) and `referrerPolicy="no-referrer"`.
 */
export function InteractiveEmbedCard({
  embedUrl,
  htmlSource,
  posterUrl,
  title,
  medium,
  isMusic = false,
  aspectRatio,
  variant = 'stream',
  onInspect,
}: InteractiveEmbedCardProps) {
  const safeUrl = safeInteractiveEmbedUrl(embedUrl);
  const safeHtml = typeof htmlSource === 'string' && htmlSource.trim().length > 0 ? htmlSource.trim() : undefined;
  const standaloneDoc = useMemo(
    () => (safeHtml ? buildStandaloneHtmlDoc(safeHtml) : undefined),
    [safeHtml],
  );
  const [launched, setLaunched] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [posterFailed, setPosterFailed] = useState(false);
  const [frameRef, focusRing] = useFrameRing<HTMLDivElement>();

  if (!safeUrl && !standaloneDoc) return null;

  const hasPoster = Boolean(posterUrl?.trim()) && !posterFailed;
  const label = title?.trim() || (isMusic ? 'Interactive sound piece' : 'Interactive artwork');
  const launchText = isMusic ? 'Launch sound piece' : 'Launch interactive';
  const badgeText = medium?.trim() || (isMusic ? 'Interactive music' : 'Interactive art');

  if (launched) {
    return (
      <div
        className="ch-embed"
        data-variant={variant}
        data-launched="true"
        data-focus-ring={focusRing || undefined}
        ref={frameRef}
      >
        <div className="ch-embed__bar">
          <span className="ch-embed__label">
            {isMusic ? <Music2 size={14} aria-hidden="true" /> : <SquareMousePointer size={14} aria-hidden="true" />}
            <span>{badgeText}</span>
          </span>
          <div className="ch-embed__bar-actions">
            <button
              type="button"
              className="ch-embed__bar-btn"
              onClick={() => setReloadNonce((n) => n + 1)}
              aria-label={`Reload ${label}`}
              title="Reload"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Reload</span>
            </button>
            {safeUrl && (
              <a
                className="ch-embed__bar-link"
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${label} in a new tab`}
              >
                <span>Open original</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            )}
            <button
              type="button"
              className="ch-embed__bar-btn"
              onClick={() => setLaunched(false)}
              aria-label={`Close ${label}`}
            >
              <X size={14} aria-hidden="true" />
              <span>Close</span>
            </button>
          </div>
        </div>
        <div className="ch-embed__stage">
          <iframe
            key={`${safeUrl ?? 'inline'}#${reloadNonce}`}
            src={safeUrl}
            srcDoc={!safeUrl ? standaloneDoc : undefined}
            title={label}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            loading="lazy"
            className="ch-embed__iframe"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="ch-embed" data-variant={variant} data-launched="false">
      {hasPoster ? (
        <div
          className="ch-embed__poster-wrap"
          style={{ aspectRatio: aspectRatio || '16 / 10' }}
        >
          <img
            src={posterUrl}
            alt={label}
            loading="lazy"
            decoding="async"
            className="ch-embed__poster-img"
            onLoad={(e) => {
              e.currentTarget.dataset.ready = 'true';
            }}
            onError={() => setPosterFailed(true)}
          />
          <button
            type="button"
            className="ch-embed__launch-overlay"
            onClick={() => setLaunched(true)}
            aria-label={`${launchText}: ${label}`}
          >
            <span className="ch-embed__launch-pill">
              <Play size={14} fill="currentColor" aria-hidden="true" />
              <span>{launchText}</span>
            </span>
          </button>
          <span className="ch-embed__kind-pill" aria-hidden="true">
            {isMusic ? <Music2 size={13} /> : <SquareMousePointer size={13} />}
            <span>{isMusic ? 'Interactive sound' : 'Interactive'}</span>
          </span>
        </div>
      ) : (
        <div className="ch-embed__placeholder">
          <div className="ch-embed__placeholder-meta">
            {isMusic ? <Music2 size={18} aria-hidden="true" /> : <SquareMousePointer size={18} aria-hidden="true" />}
            <span>{badgeText}</span>
          </div>
          <p className="ch-embed__placeholder-title">{label}</p>
          <button
            type="button"
            className="ch-secondary ch-embed__launch-btn"
            onClick={() => setLaunched(true)}
            aria-label={`${launchText}: ${label}`}
          >
            <Play size={14} fill="currentColor" aria-hidden="true" />
            <span>{launchText}</span>
          </button>
        </div>
      )}
      <div className="ch-embed__foot">
        <span className="ch-embed__foot-meta">{badgeText}</span>
        <div className="ch-embed__foot-links">
          {onInspect && (
            <button
              type="button"
              className="ch-embed__foot-btn"
              onClick={(e) => onInspect(e.currentTarget)}
            >
              Inspect
            </button>
          )}
          {safeUrl && (
            <a
              className="ch-embed__foot-link"
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>Open original</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
