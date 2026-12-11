import React, { useEffect, useState } from 'react';
import { Film, ImageOff } from 'lucide-react';

export interface MediaGeneratingCardProps {
  kind?: 'image' | 'video';
  prompt?: string;
  label?: string;
  aspectRatio?: '1 / 1' | '4 / 3' | '3 / 4' | '16 / 9';
  /** Determinate completion percentage (0–100); omit for an indeterminate glide. */
  progress?: number;
  /** Static elapsed readout in seconds; when omitted, increments gently while active. */
  elapsedSeconds?: number;
  status?: 'generating' | 'error' | 'canceled';
  errorMessage?: string;
  onRetry?: () => void;
  className?: string;
}

function formatElapsed(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  if (whole < 60) return `${whole}s`;
  const mins = Math.floor(whole / 60);
  const rem = whole % 60;
  return `${mins}m ${rem}s`;
}

export default function MediaGeneratingCard({
  kind = 'image',
  prompt,
  label,
  aspectRatio = '4 / 3',
  progress,
  elapsedSeconds,
  status = 'generating',
  errorMessage,
  onRetry,
  className,
}: MediaGeneratingCardProps) {
  const [liveElapsed, setLiveElapsed] = useState(0);
  const usesExternalElapsed = typeof elapsedSeconds === 'number' && Number.isFinite(elapsedSeconds);

  useEffect(() => {
    if (usesExternalElapsed || status !== 'generating') return undefined;
    setLiveElapsed(0);
    const id = window.setInterval(() => {
      setLiveElapsed((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [usesExternalElapsed, status]);

  const activeElapsed = usesExternalElapsed ? elapsedSeconds : liveElapsed;
  const resolvedLabel = label ?? (kind === 'video' ? 'Rendering video…' : 'Creating image…');

  if (status === 'error' || status === 'canceled') {
    const fallbackMessage = status === 'canceled'
      ? (kind === 'video' ? 'Video rendering canceled' : 'Image creation canceled')
      : (kind === 'video' ? 'Couldn’t render video' : 'Couldn’t create image');

    return (
      <div
        className={`poly-gen-card poly-gen-card--settled${className ? ` ${className}` : ''}`}
        data-kind={kind}
        data-status={status}
        style={{ aspectRatio }}
        role={status === 'error' ? 'alert' : 'status'}
      >
        <div className="poly-gen-card__center">
          {kind === 'video' ? (
            <Film size={18} strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <ImageOff size={18} strokeWidth={1.6} aria-hidden="true" />
          )}
          <span className="poly-gen-card__message">{errorMessage || fallbackMessage}</span>
          {onRetry && (
            <button type="button" className="poly-gen-card__retry" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  const clampedProgress = typeof progress === 'number' && Number.isFinite(progress)
    ? Math.min(Math.max(progress, 0), 100)
    : null;

  return (
    <div
      className={`poly-gen-card${className ? ` ${className}` : ''}`}
      data-kind={kind}
      data-status="generating"
      style={{ aspectRatio }}
      role="status"
      aria-live="polite"
      aria-label={prompt ? `${resolvedLabel} ${prompt}` : resolvedLabel}
    >
      <div className="poly-gen-card__atmosphere" aria-hidden="true">
        <span className="poly-gen-card__cloud poly-gen-card__cloud--a" />
        <span className="poly-gen-card__cloud poly-gen-card__cloud--b" />
        <span className="poly-gen-card__grain" />
      </div>

      <div className="poly-gen-card__footer">
        <div className="poly-gen-card__row">
          <span className="poly-gen-card__label">{resolvedLabel}</span>
          <span className="poly-gen-card__elapsed">{formatElapsed(activeElapsed)}</span>
        </div>
        {prompt && <p className="poly-gen-card__prompt">{prompt}</p>}
      </div>

      <div
        className="poly-gen-card__track"
        role="progressbar"
        aria-label={resolvedLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clampedProgress !== null ? Math.round(clampedProgress) : undefined}
      >
        {clampedProgress !== null ? (
          <span className="poly-gen-card__fill" style={{ width: `${clampedProgress}%` }} />
        ) : (
          <span className="poly-gen-card__fill poly-gen-card__fill--indeterminate" />
        )}
      </div>
    </div>
  );
}
