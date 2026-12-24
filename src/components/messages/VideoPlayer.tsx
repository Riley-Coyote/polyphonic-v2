import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Film,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { safeOpenAttachmentUrl } from '@/lib/safeUrl';

const PLAYBACK_RATES = [1, 1.5, 2, 0.5] as const;
const AUTO_HIDE_MS = 2000;

/** Format media timestamps without leading minute zeros unless hours are present. */
export function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export interface VideoPlayerProps {
  src: string;
  poster?: string;
  title?: string;
  /** Seconds, shown discreetly before metadata finishes loading if > 0. */
  durationHint?: number;
  initialTime?: number;
  autoPlay?: boolean;
  loop?: boolean;
  muted?: boolean;
  variant?: 'inline' | 'lightbox';
  aspectRatio?: string;
  className?: string;
  onExpand?: (currentTime: number) => void;
  onError?: () => void;
  downloadName?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

async function downloadVideo(src: string, downloadName: string): Promise<void> {
  const cleanName = downloadName.trim() || 'video';
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(cleanName);
  try {
    const res = await fetch(src);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const ext = blob.type.includes('webm')
      ? 'webm'
      : blob.type.includes('quicktime')
        ? 'mov'
        : blob.type.includes('ogg')
          ? 'ogv'
          : 'mp4';
    link.href = objectUrl;
    link.download = hasExt ? cleanName : `${cleanName}.${ext}`;
    link.click();
    URL.revokeObjectURL(objectUrl);
  } catch {
    safeOpenAttachmentUrl(src);
  }
}

export default function VideoPlayer({
  src,
  poster,
  title,
  durationHint,
  initialTime,
  autoPlay = false,
  loop = false,
  muted = false,
  variant = 'inline',
  aspectRatio,
  className,
  onExpand,
  onError,
  downloadName,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scrubRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const appliedInitialRef = useRef<string | null>(null);
  const lastVolumeRef = useRef(muted ? 0.8 : 1);

  const [playing, setPlaying] = useState(false);
  const [hasStarted, setHasStarted] = useState(Boolean(initialTime && initialTime > 0));
  const [currentTime, setCurrentTime] = useState(initialTime && initialTime > 0 ? initialTime : 0);
  const [metaDuration, setMetaDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [isMuted, setIsMuted] = useState(muted);
  const [volume, setVolume] = useState(muted ? 0 : 1);
  const [rateIndex, setRateIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focusedWithin, setFocusedWithin] = useState(false);
  const [controlsActive, setControlsActive] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [errored, setErrored] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isTouch, setIsTouch] = useState(() =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: none)').matches),
  );

  const pipSupported =
    typeof document !== 'undefined'
    && Boolean((document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled);

  const duration = metaDuration > 0
    ? metaDuration
    : durationHint && Number.isFinite(durationHint) && durationHint > 0
      ? durationHint
      : 0;
  const playbackRate = PLAYBACK_RATES[rateIndex];
  const progressRatio = duration > 0 ? clamp(currentTime / duration, 0, 1) : 0;
  const bufferedRatio = duration > 0 ? clamp(bufferedEnd / duration, 0, 1) : 0;

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const bumpActivity = useCallback(() => {
    setControlsActive(true);
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setControlsActive(false);
      hideTimerRef.current = null;
    }, AUTO_HIDE_MS);
  }, [clearHideTimer]);

  useEffect(() => {
    appliedInitialRef.current = null;
    setErrored(false);
    setMetaDuration(0);
    setBufferedEnd(0);
    setPlaying(false);
    const start = initialTime && initialTime > 0 ? initialTime : 0;
    setCurrentTime(start);
    setHasStarted(start > 0);
  }, [src, initialTime]);

  useEffect(() => clearHideTimer, [clearHideTimer]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const syncBuffered = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.buffered.length === 0) return;
    try {
      setBufferedEnd(video.buffered.end(video.buffered.length - 1));
    } catch {
      // Buffered ranges can shift asynchronously during reload.
    }
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || errored) return;
    if (video.paused || video.ended) {
      bumpActivity();
      const attempt = video.play();
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch(() => {
          setPlaying(false);
        });
      }
    } else {
      video.pause();
      clearHideTimer();
      setControlsActive(true);
    }
  }, [bumpActivity, clearHideTimer, errored]);

  const seekTo = useCallback((nextSeconds: number) => {
    const video = videoRef.current;
    const max = video && Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : duration;
    const clamped = max > 0 ? clamp(nextSeconds, 0, max) : Math.max(0, nextSeconds);
    if (video) {
      try {
        video.currentTime = clamped;
      } catch {
        // Ignore seek errors before media metadata is ready.
      }
    }
    setCurrentTime(clamped);
    if (clamped > 0) setHasStarted(true);
  }, [duration]);

  const seekBy = useCallback((delta: number) => {
    const base = videoRef.current ? videoRef.current.currentTime : currentTime;
    seekTo(base + delta);
    bumpActivity();
  }, [bumpActivity, currentTime, seekTo]);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    const nextMuted = !(isMuted || volume === 0);
    setIsMuted(nextMuted);
    if (nextMuted) {
      if (volume > 0) lastVolumeRef.current = volume;
      setVolume(0);
      if (video) {
        video.muted = true;
      }
    } else {
      const restored = lastVolumeRef.current > 0 ? lastVolumeRef.current : 1;
      setVolume(restored);
      if (video) {
        video.muted = false;
        video.volume = restored;
      }
    }
    bumpActivity();
  }, [bumpActivity, isMuted, volume]);

  const handleVolumeChange = useCallback((nextVolume: number) => {
    const clamped = clamp(nextVolume, 0, 1);
    const video = videoRef.current;
    setVolume(clamped);
    if (clamped > 0) lastVolumeRef.current = clamped;
    const nextMuted = clamped === 0;
    setIsMuted(nextMuted);
    if (video) {
      video.volume = clamped;
      video.muted = nextMuted;
    }
    bumpActivity();
  }, [bumpActivity]);

  const cycleRate = useCallback(() => {
    const nextIdx = (rateIndex + 1) % PLAYBACK_RATES.length;
    setRateIndex(nextIdx);
    if (videoRef.current) {
      videoRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
    }
    bumpActivity();
  }, [bumpActivity, rateIndex]);

  const togglePiP = useCallback(async () => {
    const video = videoRef.current as (HTMLVideoElement & {
      requestPictureInPicture?: () => Promise<unknown>;
    }) | null;
    const doc = document as Document & {
      pictureInPictureElement?: Element | null;
      exitPictureInPicture?: () => Promise<void>;
    };
    if (!video || !pipSupported) return;
    try {
      if (doc.pictureInPictureElement === video) {
        await doc.exitPictureInPicture?.();
      } else {
        await video.requestPictureInPicture?.();
      }
    } catch {
      // Picture-in-Picture requires a loaded video frame and user gesture.
    }
  }, [pipSupported]);

  const handleExpand = useCallback(() => {
    const video = videoRef.current;
    const time = video ? video.currentTime : currentTime;
    if (variant === 'inline' && onExpand) {
      if (video && !video.paused) video.pause();
      onExpand(time);
      return;
    }
    const host = containerRef.current;
    if (!host) return;
    try {
      if (document.fullscreenElement === host) {
        void document.exitFullscreen?.();
      } else {
        void host.requestFullscreen?.();
      }
    } catch {
      // Fullscreen can be restricted by browser sandbox policy.
    }
  }, [currentTime, onExpand, variant]);

  const ratioFromClientX = useCallback((clientX: number): number => {
    const rect = scrubRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return clamp((clientX - rect.left) / rect.width, 0, 1);
  }, []);

  const handleScrubPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const ratio = ratioFromClientX(e.clientX);
    setScrubbing(true);
    setHoverRatio(ratio);
    if (duration > 0) seekTo(ratio * duration);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    bumpActivity();
  }, [bumpActivity, duration, ratioFromClientX, seekTo]);

  const handleScrubPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const ratio = ratioFromClientX(e.clientX);
    setHoverRatio(ratio);
    if (scrubbing && duration > 0) {
      seekTo(ratio * duration);
    }
  }, [duration, ratioFromClientX, scrubbing, seekTo]);

  const handleScrubPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    e.stopPropagation();
    setScrubbing(false);
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore if pointer capture was already released.
    }
    bumpActivity();
  }, [bumpActivity, scrubbing]);

  const handleScrubKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      seekBy(-5);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      seekBy(5);
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      seekTo(0);
    } else if (e.key === 'End' && duration > 0) {
      e.preventDefault();
      e.stopPropagation();
      seekTo(duration);
    }
  }, [duration, seekBy, seekTo]);

  const handleContainerKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT') {
      return;
    }
    const lower = e.key.toLowerCase();
    if (e.key === ' ' && target?.tagName === 'BUTTON') return;
    if (e.key === ' ' || lower === 'k') {
      e.preventDefault();
      e.stopPropagation();
      togglePlay();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      seekBy(-5);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      seekBy(5);
    } else if (lower === 'm') {
      e.preventDefault();
      e.stopPropagation();
      toggleMute();
    } else if (lower === 'f') {
      e.preventDefault();
      e.stopPropagation();
      handleExpand();
    }
  }, [handleExpand, seekBy, toggleMute, togglePlay]);

  const handleRetry = useCallback(() => {
    setErrored(false);
    setReloadNonce((n) => n + 1);
  }, []);

  if (errored) {
    return (
      <div
        className={`poly-video poly-video--error${className ? ` ${className}` : ''}`}
        data-variant={variant}
        style={aspectRatio ? { aspectRatio } : undefined}
        role="alert"
      >
        <Film size={18} strokeWidth={1.6} aria-hidden="true" />
        <span className="poly-video__error-text">Couldn’t load video</span>
        <button type="button" className="poly-video__retry" onClick={handleRetry}>
          <RotateCw size={12} strokeWidth={1.8} aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const barVisible =
    scrubbing
    || focusedWithin
    || (hasStarted && !playing)
    || (isTouch ? (!playing || controlsActive) : (hovered && (!playing || controlsActive)));
  const showCenterPlay = !playing && (!hasStarted || variant === 'inline');
  const tipRatio = hoverRatio !== null ? hoverRatio : scrubbing ? progressRatio : null;
  const effectiveMuted = isMuted || volume === 0;
  const VolumeIcon = effectiveMuted ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div
      ref={containerRef}
      className={`poly-video${className ? ` ${className}` : ''}`}
      data-variant={variant}
      data-playing={playing ? 'true' : 'false'}
      data-controls-visible={barVisible ? 'true' : 'false'}
      data-scrubbing={scrubbing ? 'true' : 'false'}
      style={aspectRatio ? { aspectRatio } : undefined}
      tabIndex={0}
      aria-label={title ? `Video: ${title}` : 'Video player'}
      onKeyDown={handleContainerKeyDown}
      onPointerEnter={(e) => {
        if (e.pointerType === 'touch') {
          setIsTouch(true);
          return;
        }
        setHovered(true);
        bumpActivity();
      }}
      onPointerMove={(e) => {
        if (e.pointerType === 'touch') return;
        if (!hovered) setHovered(true);
        bumpActivity();
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'touch') return;
        setHovered(false);
        setControlsActive(false);
        clearHideTimer();
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') setIsTouch(true);
      }}
      onFocus={() => setFocusedWithin(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocusedWithin(false);
        }
      }}
    >
      <video
        key={`${src}:${reloadNonce}`}
        ref={videoRef}
        className="poly-video__el"
        src={src}
        poster={poster}
        playsInline
        preload="metadata"
        autoPlay={autoPlay}
        loop={loop}
        muted={isMuted}
        onClick={(e) => {
          e.stopPropagation();
          if (isTouch && playing) {
            if (controlsActive) {
              clearHideTimer();
              setControlsActive(false);
            } else {
              bumpActivity();
            }
            return;
          }
          togglePlay();
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          handleExpand();
        }}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setMetaDuration(el.duration);
          }
          el.playbackRate = playbackRate;
          if (initialTime && initialTime > 0 && appliedInitialRef.current !== src) {
            const clamped = Number.isFinite(el.duration) && el.duration > 0
              ? clamp(initialTime, 0, el.duration)
              : initialTime;
            try {
              el.currentTime = clamped;
            } catch {
              // Ignore seek errors on streaming media without seekable range.
            }
            setCurrentTime(clamped);
            appliedInitialRef.current = src;
          }
          syncBuffered();
        }}
        onTimeUpdate={(e) => {
          if (!scrubbing) setCurrentTime(e.currentTarget.currentTime);
        }}
        onProgress={syncBuffered}
        onPlay={() => {
          setPlaying(true);
          setHasStarted(true);
          bumpActivity();
        }}
        onPause={() => {
          setPlaying(false);
          clearHideTimer();
        }}
        onEnded={() => {
          setPlaying(false);
          clearHideTimer();
          setControlsActive(true);
        }}
        onVolumeChange={(e) => {
          setIsMuted(e.currentTarget.muted);
          setVolume(e.currentTarget.muted ? 0 : e.currentTarget.volume);
        }}
        onError={() => {
          setPlaying(false);
          setErrored(true);
          onError?.();
        }}
      />

      <div className="poly-video__scrim" aria-hidden="true" />

      {showCenterPlay && (
        <button
          type="button"
          className="poly-video__center-play"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
          }}
          aria-label={title ? `Play ${title}` : 'Play video'}
        >
          <Play size={variant === 'lightbox' ? 24 : 20} fill="currentColor" strokeWidth={1.6} aria-hidden="true" />
        </button>
      )}

      {!barVisible && duration > 0 && (
        <span className="poly-video__duration-badge" aria-hidden="true">
          {formatMediaTime(duration)}
        </span>
      )}

      <div
        className="poly-video__bar"
        data-visible={barVisible ? 'true' : 'false'}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="poly-video__btn"
          onClick={togglePlay}
          aria-label={playing ? 'Pause video' : 'Play video'}
          title={playing ? 'Pause (K)' : 'Play (K)'}
        >
          {playing ? (
            <Pause size={15} fill="currentColor" strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <Play size={15} fill="currentColor" strokeWidth={1.6} aria-hidden="true" />
          )}
        </button>

        <div
          ref={scrubRef}
          className="poly-video__scrub"
          role="slider"
          tabIndex={0}
          aria-label="Seek video"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatMediaTime(currentTime)} of ${formatMediaTime(duration)}`}
          onPointerDown={handleScrubPointerDown}
          onPointerMove={handleScrubPointerMove}
          onPointerUp={handleScrubPointerUp}
          onPointerCancel={handleScrubPointerUp}
          onPointerLeave={() => {
            if (!scrubbing) setHoverRatio(null);
          }}
          onKeyDown={handleScrubKeyDown}
        >
          <span className="poly-video__scrub-rail" aria-hidden="true">
            <span
              className="poly-video__scrub-buffered"
              style={{ width: `${bufferedRatio * 100}%` }}
            />
            <span
              className="poly-video__scrub-played"
              style={{ width: `${progressRatio * 100}%` }}
            />
            <span
              className="poly-video__scrub-thumb"
              style={{ left: `${progressRatio * 100}%` }}
            />
          </span>
          {tipRatio !== null && duration > 0 && (
            <span
              className="poly-video__scrub-tip"
              style={{ left: `${clamp(tipRatio * 100, 6, 94)}%` }}
              aria-hidden="true"
            >
              {formatMediaTime(tipRatio * duration)}
            </span>
          )}
        </div>

        <span className="poly-video__time" aria-hidden="true">
          <span>{formatMediaTime(currentTime)}</span>
          <span className="poly-video__time-sep"> / {formatMediaTime(duration)}</span>
        </span>

        <div className="poly-video__vol">
          <button
            type="button"
            className="poly-video__btn"
            onClick={toggleMute}
            aria-label={effectiveMuted ? 'Unmute video' : 'Mute video'}
            title={effectiveMuted ? 'Unmute (M)' : 'Mute (M)'}
          >
            <VolumeIcon size={15} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <div className="poly-video__vol-wrap">
            <input
              type="range"
              className="poly-video__vol-slider"
              min={0}
              max={1}
              step={0.05}
              value={effectiveMuted ? 0 : volume}
              aria-label="Volume"
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
            />
          </div>
        </div>

        <button
          type="button"
          className="poly-video__btn poly-video__rate"
          onClick={cycleRate}
          aria-label={`Playback speed: ${playbackRate}x`}
          title={`Playback speed (${playbackRate}×)`}
        >
          {playbackRate}×
        </button>

        {pipSupported && (
          <button
            type="button"
            className="poly-video__btn"
            onClick={() => void togglePiP()}
            aria-label="Picture in Picture"
            title="Picture in Picture"
          >
            <PictureInPicture2 size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}

        {downloadName && (
          <button
            type="button"
            className="poly-video__btn"
            onClick={() => void downloadVideo(src, downloadName)}
            aria-label={`Download ${downloadName}`}
            title="Download"
          >
            <Download size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          className="poly-video__btn"
          onClick={handleExpand}
          aria-label={
            variant === 'inline' && onExpand
              ? 'Expand video'
              : isFullscreen
                ? 'Exit fullscreen'
                : 'Fullscreen'
          }
          title={variant === 'inline' && onExpand ? 'Expand (F)' : 'Fullscreen (F)'}
        >
          {variant === 'lightbox' && isFullscreen ? (
            <Minimize2 size={14} strokeWidth={1.8} aria-hidden="true" />
          ) : (
            <Maximize2 size={14} strokeWidth={1.8} aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}
