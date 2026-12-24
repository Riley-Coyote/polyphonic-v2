import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, VolumeX } from 'lucide-react';
import { safeOpenAttachmentUrl } from '@/lib/safeUrl';
import { formatMediaTime } from './VideoPlayer';

const AUDIO_RATES = [1, 1.5, 2, 0.75] as const;
const BAR_COUNT = 40;

export interface AudioPlayerProps {
  src: string;
  title?: string;
  subtitle?: string;
  durationHint?: number;
  downloadName?: string;
  seed?: string;
  onError?: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Deterministic, softly contoured vertical waveform bars for a given media key. */
function buildWaveform(seed: string, count: number): number[] {
  let state = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 16777619) >>> 0;
  }
  if (state === 0) state = 0x9e3779b9;

  const raw: number[] = [];
  for (let i = 0; i < count; i += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const unit = (state >>> 0) / 0xffffffff;
    const pos = i / Math.max(1, count - 1);
    const envelope = 0.52 + 0.48 * Math.sin(pos * Math.PI);
    const phrase = 0.76 + 0.24 * Math.sin(pos * Math.PI * 5 + (state & 7));
    raw.push((0.26 + unit * 0.74) * envelope * phrase);
  }

  return raw.map((val, i) => {
    const prev = raw[Math.max(0, i - 1)];
    const next = raw[Math.min(count - 1, i + 1)];
    return clamp(prev * 0.2 + val * 0.6 + next * 0.2, 0.18, 0.98);
  });
}

async function downloadAudio(src: string, downloadName: string): Promise<void> {
  const cleanName = downloadName.trim() || 'audio';
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(cleanName);
  try {
    const res = await fetch(src);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const ext = blob.type.includes('wav')
      ? 'wav'
      : blob.type.includes('ogg')
        ? 'ogg'
        : blob.type.includes('mp4') || blob.type.includes('m4a')
          ? 'm4a'
          : 'mp3';
    link.href = objectUrl;
    link.download = hasExt ? cleanName : `${cleanName}.${ext}`;
    link.click();
    URL.revokeObjectURL(objectUrl);
  } catch {
    safeOpenAttachmentUrl(src);
  }
}

export default function AudioPlayer({
  src,
  title,
  subtitle,
  durationHint,
  downloadName,
  seed,
  onError,
}: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveRef = useRef<HTMLDivElement | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [metaDuration, setMetaDuration] = useState(0);
  const [rateIndex, setRateIndex] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [errored, setErrored] = useState(false);

  const bars = useMemo(() => buildWaveform(seed || title || src, BAR_COUNT), [seed, title, src]);
  const duration = metaDuration > 0
    ? metaDuration
    : durationHint && Number.isFinite(durationHint) && durationHint > 0
      ? durationHint
      : 0;
  const playbackRate = AUDIO_RATES[rateIndex];
  const progressRatio = duration > 0 ? clamp(currentTime / duration, 0, 1) : 0;

  useEffect(() => {
    setErrored(false);
    setPlaying(false);
    setCurrentTime(0);
    setMetaDuration(0);
  }, [src]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || errored) return;
    if (el.paused || el.ended) {
      const attempt = el.play();
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch(() => setPlaying(false));
      }
    } else {
      el.pause();
    }
  }, [errored]);

  const seekTo = useCallback((nextSeconds: number) => {
    const el = audioRef.current;
    const max = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const clamped = max > 0 ? clamp(nextSeconds, 0, max) : Math.max(0, nextSeconds);
    if (el) {
      try {
        el.currentTime = clamped;
      } catch {
        // Ignore seek errors before audio metadata settles.
      }
    }
    setCurrentTime(clamped);
  }, [duration]);

  const ratioFromClientX = useCallback((clientX: number): number => {
    const rect = waveRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return clamp((clientX - rect.left) / rect.width, 0, 1);
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const ratio = ratioFromClientX(e.clientX);
    setScrubbing(true);
    setHoverRatio(ratio);
    if (duration > 0) seekTo(ratio * duration);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, [duration, ratioFromClientX, seekTo]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const ratio = ratioFromClientX(e.clientX);
    setHoverRatio(ratio);
    if (scrubbing && duration > 0) seekTo(ratio * duration);
  }, [duration, ratioFromClientX, scrubbing, seekTo]);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    setScrubbing(false);
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore if pointer capture ended early.
    }
  }, [scrubbing]);

  const handleWaveKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      seekTo(currentTime - 5);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      seekTo(currentTime + 5);
    } else if (e.key === 'Home') {
      e.preventDefault();
      seekTo(0);
    } else if (e.key === 'End' && duration > 0) {
      e.preventDefault();
      seekTo(duration);
    } else if (e.key === ' ') {
      e.preventDefault();
      togglePlay();
    }
  }, [currentTime, duration, seekTo, togglePlay]);

  const cycleRate = useCallback(() => {
    const nextIdx = (rateIndex + 1) % AUDIO_RATES.length;
    setRateIndex(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = AUDIO_RATES[nextIdx];
    }
  }, [rateIndex]);

  if (errored) {
    return (
      <div className="poly-audio poly-audio--error" data-error="true" role="status">
        <span className="poly-audio__error-icon" aria-hidden="true">
          <VolumeX size={16} strokeWidth={1.7} />
        </span>
        <div className="poly-audio__main">
          {title && <span className="poly-audio__title">{title}</span>}
          <span className="poly-audio__subtitle">Audio unavailable</span>
        </div>
      </div>
    );
  }

  return (
    <div className="poly-audio" data-playing={playing ? 'true' : 'false'}>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setMetaDuration(el.duration);
          }
          el.playbackRate = playbackRate;
        }}
        onTimeUpdate={(e) => {
          if (!scrubbing) setCurrentTime(e.currentTarget.currentTime);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          setErrored(true);
          onError?.();
        }}
      />

      <button
        type="button"
        className="poly-audio__play"
        onClick={togglePlay}
        aria-label={playing ? 'Pause audio' : 'Play audio'}
        title={playing ? 'Pause' : 'Play'}
      >
        {playing ? (
          <Pause size={15} fill="currentColor" strokeWidth={1.6} aria-hidden="true" />
        ) : (
          <Play size={15} fill="currentColor" strokeWidth={1.6} className="poly-audio__play-glyph" aria-hidden="true" />
        )}
      </button>

      <div className="poly-audio__main">
        {(title || subtitle) && (
          <div className="poly-audio__head">
            {title && <span className="poly-audio__title">{title}</span>}
            {subtitle && <span className="poly-audio__subtitle">{subtitle}</span>}
          </div>
        )}
        <div
          ref={waveRef}
          className="poly-audio__wave"
          role="slider"
          tabIndex={0}
          aria-label="Seek audio"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatMediaTime(currentTime)} of ${formatMediaTime(duration)}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            if (!scrubbing) setHoverRatio(null);
          }}
          onKeyDown={handleWaveKeyDown}
        >
          {bars.map((height, index) => {
            const barRatio = (index + 0.5) / bars.length;
            const played = progressRatio > 0 && barRatio <= progressRatio;
            const previewed = !played && hoverRatio !== null && barRatio <= hoverRatio;
            return (
              <span
                key={index}
                className="poly-audio__bar"
                data-played={played ? 'true' : 'false'}
                data-preview={previewed ? 'true' : undefined}
                style={{ '--bar-h': `${Math.round(height * 100)}%` } as React.CSSProperties}
                aria-hidden="true"
              />
            );
          })}
        </div>
      </div>

      <div className="poly-audio__meta">
        <span className="poly-audio__time" aria-hidden="true">
          <span>{formatMediaTime(currentTime)}</span>
          <span className="poly-audio__time-sep"> / {formatMediaTime(duration)}</span>
        </span>
        <button
          type="button"
          className="poly-audio__speed"
          onClick={cycleRate}
          aria-label={`Playback speed: ${playbackRate}x`}
          title={`Playback speed (${playbackRate}×)`}
        >
          {playbackRate}×
        </button>
        {downloadName && (
          <button
            type="button"
            className="poly-audio__dl"
            onClick={() => void downloadAudio(src, downloadName)}
            aria-label={`Download ${downloadName}`}
            title="Download"
          >
            <Download size={14} strokeWidth={1.7} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
