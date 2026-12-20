import './sensory-memory.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { signSensoryMemoryUrl } from './api';
import { formatSensoryDuration } from './types';

export interface SensoryAudioPlayerProps {
  sensoryMemoryId?: string;
  /** Optional direct object/preview URL (e.g. local voice-note preview). */
  directUrl?: string | null;
  durationSeconds?: number | null;
  transcript?: string | null;
  waveformSeed?: string;
  compact?: boolean;
}

function deterministicWaveform(seed: string, barCount = 32): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < barCount; i += 1) {
    h ^= (i + 1) * 2654435761;
    h = Math.imul(h, 2246822519);
    const normalized = ((h >>> 0) % 100) / 100;
    const envelope = Math.sin(((i + 0.5) / barCount) * Math.PI);
    bars.push(Math.round(18 + (normalized * 0.65 + envelope * 0.35) * 78));
  }
  return bars;
}

export function SensoryAudioPlayer({
  sensoryMemoryId,
  directUrl,
  durationSeconds,
  transcript,
  waveformSeed = 'voice-note',
  compact = false,
}: SensoryAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [srcUrl, setSrcUrl] = useState<string | null>(directUrl ?? null);
  const [srcExpiresAtMs, setSrcExpiresAtMs] = useState<number>(directUrl ? Number.POSITIVE_INFINITY : 0);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(durationSeconds ?? 0);
  const [error, setError] = useState<string | null>(null);

  const bars = useMemo(
    () => deterministicWaveform(sensoryMemoryId || waveformSeed, compact ? 24 : 36),
    [compact, sensoryMemoryId, waveformSeed],
  );

  useEffect(() => {
    setSrcUrl(directUrl ?? null);
    setSrcExpiresAtMs(directUrl ? Number.POSITIVE_INFINITY : 0);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(durationSeconds ?? 0);
    setError(null);
  }, [directUrl, durationSeconds, sensoryMemoryId]);

  const ensureAudioSource = useCallback(async (): Promise<string | null> => {
    if (srcUrl && srcExpiresAtMs - 30_000 > Date.now()) return srcUrl;
    if (!sensoryMemoryId) return null;
    setLoadingUrl(true);
    setError(null);
    try {
      const signed = await signSensoryMemoryUrl(sensoryMemoryId, 'original');
      setSrcUrl(signed.url);
      setSrcExpiresAtMs(Date.parse(signed.expiresAt) || Date.now() + 300_000);
      return signed.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audio preview unavailable');
      return null;
    } finally {
      setLoadingUrl(false);
    }
  }, [sensoryMemoryId, srcExpiresAtMs, srcUrl]);

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    const url = await ensureAudioSource();
    if (!url) return;
    if (audio.src !== url) {
      audio.src = url;
    }
    try {
      await audio.play();
      setPlaying(true);
    } catch {
      setError('Playback could not start');
      setPlaying(false);
    }
  }, [ensureAudioSource, playing]);

  const seekToRatio = useCallback((ratio: number) => {
    const audio = audioRef.current;
    const total = audio && Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : duration;
    if (!audio || !total || !srcUrl) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    audio.currentTime = clamped * total;
    setCurrentTime(clamped * total);
  }, [duration, srcUrl]);

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className="poly-sensory-audio" data-testid="sensory-audio-player">
      <audio
        ref={audioRef}
        src={srcUrl ?? undefined}
        preload="none"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
        onError={() => {
          setPlaying(false);
          if (!directUrl) {
            setSrcUrl(null);
            setSrcExpiresAtMs(0);
          }
          setError('Audio playback interrupted. Tap play to retry.');
        }}
      />

      <div className="poly-sensory-audio-row">
        <button
          type="button"
          className="poly-sensory-play-btn"
          onClick={() => void togglePlay()}
          disabled={loadingUrl}
          aria-label={playing ? 'Pause voice memory' : 'Play voice memory'}
        >
          {loadingUrl ? (
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          ) : playing ? (
            <Pause size={14} aria-hidden="true" />
          ) : (
            <Play size={14} style={{ marginLeft: 1 }} aria-hidden="true" />
          )}
        </button>

        <div className="poly-sensory-scrub-wrap">
          <div
            className="poly-sensory-wave-track"
            role="slider"
            tabIndex={0}
            aria-label="Audio playback position"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              seekToRatio((e.clientX - rect.left) / rect.width);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                seekToRatio(progress + 0.08);
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                seekToRatio(progress - 0.08);
              }
            }}
          >
            {bars.map((heightPct, idx) => {
              const ratio = (idx + 0.5) / bars.length;
              return (
                <span
                  key={idx}
                  className="poly-sensory-wave-bar"
                  data-played={ratio <= progress ? 'true' : undefined}
                  style={{ height: `${heightPct}%` }}
                />
              );
            })}
          </div>
          <div className="poly-sensory-audio-times">
            <span>{formatSensoryDuration(currentTime)}</span>
            <span>{formatSensoryDuration(duration)}</span>
          </div>
        </div>
      </div>

      {error ? <div className="poly-voice-note-error">{error}</div> : null}

      {!compact && transcript ? (
        <div className="poly-sensory-transcript">
          <span className="poly-sensory-transcript-label">Transcript</span>
          <p className="poly-sensory-transcript-text">{transcript}</p>
        </div>
      ) : null}
    </div>
  );
}

export default SensoryAudioPlayer;
