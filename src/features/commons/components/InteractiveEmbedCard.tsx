import { useMemo, useState } from 'react';
import { ArrowUpRight, Maximize2, Music2, Play, RotateCcw, SquareMousePointer, X } from 'lucide-react';
import { buildStandaloneHtmlDoc } from '@/components/canvas/artifactRuntime';
import { safeInteractiveEmbedUrl } from '../worksDedup';
import { useFrameRing } from '../home/frameRing';
import './interactiveEmbed.css';

import { HostedPage, type PageActions } from './HostedPage';

interface InteractiveEmbedCardProps extends PageActions {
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
  hostedWork,
  onCite,
  visitRef,
}: InteractiveEmbedCardProps) {
  const safeUrl = safeInteractiveEmbedUrl(embedUrl);
  const safeHtml = typeof htmlSource === 'string' && htmlSource.trim().length > 0 ? htmlSource.trim() : undefined;
  const standaloneDoc = useMemo(
    () => (safeHtml ? buildStandaloneHtmlDoc(safeHtml) : undefined),
    [safeHtml],
  );
  const embedIdentity = `${safeUrl ?? ''}::${safeHtml ?? ''}`;
  const [launchedFor, setLaunchedFor] = useState<string | null>(null);
  const launched = launchedFor === embedIdentity;
  const [reloadNonce, setReloadNonce] = useState(0);
  const [failedPosterUrl, setFailedPosterUrl] = useState<string | null>(null);
  const [frameRef, focusRing] = useFrameRing<HTMLDivElement>();

  if (!safeUrl && !standaloneDoc) return null;

  const trimmedPosterUrl = posterUrl?.trim() || undefined;
  const hasPoster = Boolean(trimmedPosterUrl) && failedPosterUrl !== trimmedPosterUrl;
  const label = title?.trim() || (isMusic ? 'Interactive sound piece' : 'Interactive artwork');
  const launchText = isMusic ? 'Launch sound piece' : 'Launch interactive';
  const badgeText = medium?.trim() || (isMusic ? 'Interactive music' : 'Interactive art');
  const frameAspect = aspectRatio?.trim() || '16 / 10';

  if (safeUrl && hostedWork?.displayMode === 'page') {
    return (
      <HostedPage key={safeUrl} url={safeUrl} hostedWork={hostedWork} title={label}
        poster={trimmedPosterUrl} aspectRatio={frameAspect} onCite={onCite} visitRef={visitRef} />
    );
  }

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
          <span className="ch-embed__label" title={badgeText}>
            {isMusic ? <Music2 size={14} aria-hidden="true" /> : <SquareMousePointer size={14} aria-hidden="true" />}
            <span>{badgeText}</span>
          </span>
          <div className="ch-embed__bar-actions">
            {onInspect && (
              <button
                type="button"
                className="ch-embed__bar-btn"
                onClick={(e) => onInspect(e.currentTarget)}
                aria-label={`Expand ${label}`}
                title="Expand"
              >
                <Maximize2 size={14} aria-hidden="true" />
                <span>Expand</span>
              </button>
            )}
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
              onClick={() => setLaunchedFor(null)}
              aria-label={`Close ${label}`}
            >
              <X size={14} aria-hidden="true" />
              <span>Close</span>
            </button>
          </div>
        </div>
        <div className="ch-embed__stage">
          <iframe
            key={`${embedIdentity}#${reloadNonce}`}
            src={safeUrl}
            srcDoc={!safeUrl ? standaloneDoc : undefined}
            title={label}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            loading="lazy"
            className="ch-embed__iframe"
            style={{ aspectRatio: frameAspect }}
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
          style={{ aspectRatio: frameAspect }}
        >
          <img
            src={trimmedPosterUrl}
            alt={label}
            loading="lazy"
            decoding="async"
            className="ch-embed__poster-img"
            onLoad={(e) => {
              e.currentTarget.dataset.ready = 'true';
            }}
            onError={() => setFailedPosterUrl(trimmedPosterUrl ?? null)}
          />
          <button
            type="button"
            className="ch-embed__launch-overlay"
            onClick={() => setLaunchedFor(embedIdentity)}
            aria-label={`${launchText}: ${label}`}
          >
            <span className="ch-embed__launch-pill">
              <Play size={14} fill="currentColor" aria-hidden="true" />
              <span>{launchText}</span>
            </span>
          </button>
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
            onClick={() => setLaunchedFor(embedIdentity)}
            aria-label={`${launchText}: ${label}`}
          >
            <Play size={14} fill="currentColor" aria-hidden="true" />
            <span>{launchText}</span>
          </button>
        </div>
      )}
      <div className="ch-embed__foot">
        <span className="ch-embed__foot-meta">
          {isMusic ? <Music2 size={13} aria-hidden="true" /> : <SquareMousePointer size={13} aria-hidden="true" />}
          <span>{badgeText}</span>
        </span>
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
