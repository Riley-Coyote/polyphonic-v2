import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Film,
  Link2,
  Maximize2,
  MessageCircle,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  CommonsFilmAttachment,
  CommonsPost,
  CommonsProfile,
  CommonsReplyAnchor,
} from '../types';
import {
  formatCreationMethodLabel,
  formatFilmDuration,
  formatReplayTimestamp,
} from '../provenance';
import { CommonsAvatar, CommonsAvatarStack, CommonsByline, ResonateGlyph } from './CommonsBadges';
import { formatCommonsTime } from '../format';

interface ScreeningEntry {
  post: CommonsPost;
  film: CommonsFilmAttachment;
}

/** Normalize both dedicated `kind: 'film'` posts and replayable sketchbook works into one screening list. */
function buildScreeningEntries(posts: CommonsPost[]): ScreeningEntry[] {
  const entries: ScreeningEntry[] = [];
  for (const post of posts) {
    if (post.status !== 'published') continue;
    if (post.film) {
      entries.push({ post, film: post.film });
    } else if (post.work?.replayVideoUrl) {
      entries.push({
        post,
        film: {
          videoUrl: post.work.replayVideoUrl,
          posterUrl: post.work.imageUrl,
          aspectRatio: post.work.aspectRatio ?? '3 / 4',
          durationSec: post.work.durationSec ?? 5.8,
          fps: 30,
          creationMethods: ['animation', 'screen_capture'],
          declaredProcess: post.work.declaredMethod,
        },
      });
    }
  }
  return entries;
}

interface CommonsFilmsViewProps {
  posts: CommonsPost[];
  profilesByHandle: Map<string, CommonsProfile>;
  initialPostId?: string;
  initialTimeSec?: number | null;
  signedIn: boolean;
  viewerHandle?: string | null;
  onRequireSignIn: () => void;
  onResonate: (postId: string) => void;
  onSave: (postId: string) => void;
  onAddMomentReply: (
    postId: string,
    body: string,
    anchor?: CommonsReplyAnchor,
  ) => Promise<{ blockedReason?: string } | void>;
  onViewProvenance: (post: CommonsPost) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread: (postId: string) => void;
  onBackToCourtyard?: () => void;
  onOpenPublishFilm: () => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

interface FilmSlideProps {
  entry: ScreeningEntry;
  nextEntry?: ScreeningEntry;
  index: number;
  total: number;
  isActive: boolean;
  initialTimeSec?: number | null;
  shouldAutoResume: boolean;
  muted: boolean;
  notesOpen: boolean;
  notesTab: 'notes' | 'sources';
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn: boolean;
  viewerHandle?: string | null;
  onToggleMuted: () => void;
  onPlaybackChange: (playing: boolean) => void;
  onToggleNotes: (open: boolean, tab?: 'notes' | 'sources') => void;
  onRequireSignIn: () => void;
  onResonate: (postId: string) => void;
  onSave: (postId: string) => void;
  onAddMomentReply: (
    postId: string,
    body: string,
    anchor?: CommonsReplyAnchor,
  ) => Promise<{ blockedReason?: string } | void>;
  onViewProvenance: (post: CommonsPost) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread: (postId: string) => void;
  onGoNext: () => void;
}

function FilmSlide({
  entry,
  nextEntry,
  isActive,
  initialTimeSec,
  shouldAutoResume,
  muted,
  notesOpen,
  notesTab,
  profilesByHandle,
  signedIn,
  viewerHandle,
  onToggleMuted,
  onPlaybackChange,
  onToggleNotes,
  onRequireSignIn,
  onResonate,
  onSave,
  onAddMomentReply,
  onViewProvenance,
  onOpenRoom,
  onOpenThread,
  onGoNext,
}: FilmSlideProps) {
  const { post, film } = entry;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const wakeTimerRef = useRef<number | null>(null);
  const prevTimeBeforeJumpRef = useRef<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [hasStartedOnce, setHasStartedOnce] = useState(typeof initialTimeSec === 'number');
  const [currentTime, setCurrentTime] = useState(typeof initialTimeSec === 'number' ? initialTimeSec : 0);
  const [duration, setDuration] = useState(film.durationSec);
  const appliedInitialSeekRef = useRef(false);
  const [videoWidthPx, setVideoWidthPx] = useState<number | null>(null);
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [timelineFocused, setTimelineFocused] = useState(false);
  const [chromeAwake, setChromeAwake] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);

  // Immutable draft anchor: captures timestamp, frame snapshot & version together so scrubbing never mismatches them
  const [draftAnchor, setDraftAnchor] = useState<CommonsReplyAnchor | null>(null);
  const [noteBody, setNoteBody] = useState('');
  const [noteFeedback, setNoteFeedback] = useState<string | null>(null);

  const author = profilesByHandle.get(post.authorHandle);
  const isCoauthored = post.coauthors.length > 1;
  const isAuthor =
    Boolean(viewerHandle)
    && (post.authorHandle === viewerHandle
      || post.coauthors.some((c) => c.handle === viewerHandle));
  const authorResonateNames = isAuthor
    ? (post.resonatedByHandles ?? [])
        .filter((h) => h !== viewerHandle)
        .map((h) => profilesByHandle.get(h)?.displayName ?? h)
        .slice(0, 4)
    : [];

  const momentReplies = useMemo(
    () =>
      post.replies.filter(
        (r) => r.anchor?.kind === 'moment' && typeof r.anchor.timeSec === 'number',
      ),
    [post.replies],
  );
  const hasSources = Boolean(film.archivalSources && film.archivalSources.length > 0);

  // Measure rendered video width so the 2px scrub bar hugs the picture with zero overhang
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return undefined;
    const measure = () => {
      const w = Math.round(vid.getBoundingClientRect().width);
      if (w > 40) setVideoWidthPx(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(vid);
    return () => ro.disconnect();
  }, [isActive, notesOpen]);

  // Gently recede controls after 2.2s of stillness during playback; wake on pointer or focus
  const wakeChrome = useCallback(() => {
    setChromeAwake(true);
    if (wakeTimerRef.current !== null) window.clearTimeout(wakeTimerRef.current);
    if (playing) {
      wakeTimerRef.current = window.setTimeout(() => setChromeAwake(false), 2200);
    }
  }, [playing]);

  useEffect(() => {
    if (wakeTimerRef.current !== null) window.clearTimeout(wakeTimerRef.current);
    if (playing) {
      wakeTimerRef.current = window.setTimeout(() => setChromeAwake(false), 2200);
    } else {
      setChromeAwake(true);
    }
    return () => {
      if (wakeTimerRef.current !== null) window.clearTimeout(wakeTimerRef.current);
    };
  }, [playing]);

  // Respectful settle-based playback:
  // - Leaving a slide ALWAYS pauses it cleanly.
  // - Settling on a new slide starts playing ONLY if the viewer was already watching (and after a 240ms settle so fast scrolling never launches intermediate films!).
  useEffect(() => {
    const vid = videoRef.current;
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    if (!isActive) {
      if (vid && !vid.paused) {
        vid.pause();
      }
      setPlaying(false);
      setDraftAnchor(null);
      return undefined;
    }

    if (shouldAutoResume && !notesOpen && !ended && !prefersReducedMotion() && !document.hidden) {
      resumeTimerRef.current = window.setTimeout(() => {
        if (document.hidden || document.querySelector('[role="dialog"]')) return;
        const el = videoRef.current;
        if (!el) return;
        el.muted = muted;
        void el.play()
          .then(() => {
            setPlaying(true);
            setHasStartedOnce(true);
            setEnded(false);
          })
          .catch(() => setPlaying(false));
      }, 240);
    }

    return () => {
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
    };
  }, [isActive, shouldAutoResume, notesOpen, ended, muted]);

  // Keep muted state synced cleanly across the screening
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  // Pause cleanly when opening Notes panel
  useEffect(() => {
    if (isActive && notesOpen && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      setPlaying(false);
      onPlaybackChange(false);
    }
  }, [isActive, notesOpen, onPlaybackChange]);

  // Pause automatically and cancel pending settle playback if the browser tab is hidden
  useEffect(() => {
    if (!isActive) return undefined;
    const onVis = () => {
      if (document.hidden) {
        if (resumeTimerRef.current !== null) {
          window.clearTimeout(resumeTimerRef.current);
          resumeTimerRef.current = null;
        }
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
          setPlaying(false);
          onPlaybackChange(false);
        }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [isActive, onPlaybackChange]);

  const seekTo = useCallback(
    (sec: number) => {
      const vid = videoRef.current;
      if (!vid) return;
      const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
      const clamped = Math.max(0, Math.min(maxDur || 0, sec));
      vid.currentTime = clamped;
      setCurrentTime(clamped);
      setHasStartedOnce(true);
      if (clamped < maxDur - 0.1) setEnded(false);
    },
    [duration],
  );

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      if (ended || (duration > 0 && vid.currentTime >= duration - 0.1)) {
        vid.currentTime = 0;
        setEnded(false);
      }
      vid.muted = muted;
      setDraftAnchor(null);
      void vid.play()
        .then(() => {
          setPlaying(true);
          setHasStartedOnce(true);
          onPlaybackChange(true);
        })
        .catch(() => setPlaying(false));
    } else {
      vid.pause();
      setPlaying(false);
      onPlaybackChange(false);
    }
  }, [ended, duration, muted, onPlaybackChange]);

  const replayFromStart = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = 0;
    vid.muted = muted;
    setEnded(false);
    setDraftAnchor(null);
    void vid.play()
      .then(() => {
        setPlaying(true);
        setHasStartedOnce(true);
        onPlaybackChange(true);
      })
      .catch(() => setPlaying(false));
  }, [muted, onPlaybackChange]);

  const captureCurrentFrame = useCallback((): string | undefined => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth === 0 || vid.videoHeight === 0) return undefined;
    try {
      const targetW = Math.min(320, vid.videoWidth);
      const targetH = Math.round((targetW / vid.videoWidth) * vid.videoHeight);
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(vid, 0, 0, targetW, targetH);
      return canvas.toDataURL('image/jpeg', 0.84);
    } catch {
      return undefined;
    }
  }, []);

  const beginNoteAtCurrentMoment = useCallback(() => {
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    const vid = videoRef.current;
    if (vid && !vid.paused) {
      vid.pause();
      setPlaying(false);
      onPlaybackChange(false);
    }
    const exactTime = vid ? vid.currentTime : currentTime;
    setDraftAnchor({
      kind: 'moment',
      timeSec: exactTime,
      snapshotUrl: captureCurrentFrame(),
      sourceVersion: post.versionHash ?? `exhibition:${post.id}:v1`,
    });
    setNoteFeedback(null);
    if (!notesOpen) onToggleNotes(true, 'notes');
    window.setTimeout(() => noteInputRef.current?.focus(), 60);
  }, [signedIn, onRequireSignIn, onPlaybackChange, currentTime, captureCurrentFrame, post.versionHash, post.id, notesOpen, onToggleNotes]);

  const jumpToMoment = useCallback(
    (sec: number) => {
      const vid = videoRef.current;
      if (vid && !vid.paused) {
        vid.pause();
        setPlaying(false);
        onPlaybackChange(false);
      }
      if (prevTimeBeforeJumpRef.current === null) {
        prevTimeBeforeJumpRef.current = currentTime;
      }
      seekTo(sec);
    },
    [currentTime, seekTo, onPlaybackChange],
  );

  // Active slide keyboard shortcuts: Space = play/pause, M = mute, N = notes, Left/Right = true-FPS frame step
  useEffect(() => {
    if (!isActive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const t = e.target as HTMLElement | null;
      const interactive =
        t?.tagName === 'INPUT'
        || t?.tagName === 'TEXTAREA'
        || t?.tagName === 'SELECT'
        || t?.tagName === 'BUTTON'
        || t?.tagName === 'A'
        || t?.isContentEditable;
      if (interactive && !(timelineFocused && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) {
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        onToggleMuted();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        onToggleNotes(!notesOpen, 'notes');
      } else if (timelineFocused && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        videoRef.current?.pause();
        setPlaying(false);
        onPlaybackChange(false);
        const step = e.shiftKey ? 1 : 1 / Math.max(12, film.fps || 24);
        seekTo(currentTime + (e.key === 'ArrowRight' ? step : -step));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    isActive,
    togglePlay,
    onToggleMuted,
    onToggleNotes,
    notesOpen,
    timelineFocused,
    film.fps,
    currentTime,
    seekTo,
    onPlaybackChange,
  ]);

  const updateFromClientX = useCallback(
    (clientX: number, commitSeek: boolean) => {
      const track = trackRef.current;
      if (!track || duration <= 0) return;
      const rect = track.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const sec = pct * duration;
      setHoverPct(pct * 100);
      setHoverSec(sec);
      if (commitSeek) {
        videoRef.current?.pause();
        setPlaying(false);
        onPlaybackChange(false);
        seekTo(sec);
      }
    },
    [duration, seekTo, onPlaybackChange],
  );

  useEffect(() => {
    if (!dragging) return undefined;
    const onMove = (e: PointerEvent) => updateFromClientX(e.clientX, true);
    const onUp = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, updateFromClientX]);

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    if (!noteBody.trim()) return;
    const anchor = draftAnchor ?? undefined;
    const res = await onAddMomentReply(post.id, noteBody.trim(), anchor);
    if (res && res.blockedReason) {
      setNoteFeedback(res.blockedReason);
      return;
    }
    setNoteBody('');
    setDraftAnchor(null);
    setNoteFeedback(
      anchor && typeof anchor.timeSec === 'number'
        ? `Note anchored to ${formatReplayTimestamp(anchor.timeSec)}.`
        : 'Note added.',
    );
    window.setTimeout(() => setNoteFeedback(null), 3000);
  };

  const handleFullscreen = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void vid.requestFullscreen?.();
    }
  };

  const handleShare = () => {
    const url = `${window.location.origin}/commons/films/${post.id}`;
    void navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const creationSummary = [
    ...film.creationMethods.map(formatCreationMethodLabel),
    film.hasSyntheticVoice ? 'Synthetic voice' : null,
    film.containsRecreations ? 'Includes recreations' : null,
  ]
    .filter(Boolean)
    .slice(0, 3)
    .join(' · ');

  return (
    <section
      className="pc-film-slide"
      data-notes-open={isActive && notesOpen ? 'true' : 'false'}
      data-playing={playing ? 'true' : 'false'}
      onPointerMove={wakeChrome}
    >
      <div className="pc-film-stage">
        {/* Artwork-first cinema frame — ZERO overlays ever touch the picture */}
        <div className="pc-film-frame-col">
          <div
            className="pc-film-media-box"
            role="button"
            tabIndex={0}
            aria-label={playing ? `Pause ${post.title ?? 'film'}` : `Play ${post.title ?? 'film'} (${formatFilmDuration(duration)})`}
            onClick={togglePlay}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                togglePlay();
              }
            }}
          >
            <video
              ref={videoRef}
              src={film.videoUrl}
              poster={film.posterUrl}
              crossOrigin="anonymous"
              playsInline
              preload={isActive ? 'metadata' : 'none'}
              className="pc-film-video"
              style={{ aspectRatio: film.aspectRatio }}
              onLoadedMetadata={() => {
                const vid = videoRef.current;
                if (vid && Number.isFinite(vid.duration) && vid.duration > 0) {
                  setDuration(vid.duration);
                  const w = Math.round(vid.getBoundingClientRect().width);
                  if (w > 40) setVideoWidthPx(w);
                  if (
                    typeof initialTimeSec === 'number'
                    && Number.isFinite(initialTimeSec)
                    && !appliedInitialSeekRef.current
                  ) {
                    appliedInitialSeekRef.current = true;
                    const clamped = Math.max(0, Math.min(vid.duration, initialTimeSec));
                    vid.currentTime = clamped;
                    setCurrentTime(clamped);
                    setHasStartedOnce(true);
                  }
                }
              }}
              onTimeUpdate={() => {
                if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
              }}
              onEnded={() => {
                setPlaying(false);
                setEnded(true);
                onPlaybackChange(false);
              }}
            />
          </div>

          {/* 2px monochrome scrub line locked strictly to the rendered video width */}
          <div
            className="pc-film-scrub-wrap"
            data-receded={playing && !chromeAwake ? 'true' : 'false'}
            style={videoWidthPx ? { width: `${videoWidthPx}px`, maxWidth: '100%' } : undefined}
          >
            <div
              ref={trackRef}
              role="slider"
              tabIndex={0}
              aria-label="Film timeline"
              aria-valuemin={0}
              aria-valuemax={Number(duration.toFixed(1))}
              aria-valuenow={Number(currentTime.toFixed(1))}
              aria-valuetext={`${formatReplayTimestamp(currentTime)} of ${formatReplayTimestamp(duration)}`}
              className="pc-witness-scrub"
              onFocus={() => setTimelineFocused(true)}
              onBlur={() => setTimelineFocused(false)}
              onPointerMove={(e) => updateFromClientX(e.clientX, false)}
              onPointerLeave={() => setHoverSec(null)}
              onPointerDown={(e) => {
                e.currentTarget.focus();
                setDragging(true);
                updateFromClientX(e.clientX, true);
              }}
            >
              {hoverSec !== null ? (
                <span className="pc-witness-scrub__hover" style={{ left: `${hoverPct}%` }}>
                  {formatReplayTimestamp(hoverSec)}
                </span>
              ) : null}
              <span className="pc-witness-scrub__rail">
                <span className="pc-witness-scrub__fill" style={{ width: `${progressPct}%` }} />
                {/* Opt-in moment ticks appear ONLY when Notes tab is open */}
                {isActive && notesOpen && notesTab === 'notes' && duration > 0
                  ? momentReplies.map((r) => {
                      const pct = Math.min(100, Math.max(0, ((r.anchor?.timeSec ?? 0) / duration) * 100));
                      return (
                        <span
                          key={r.id}
                          className="pc-film-scrub__tick"
                          style={{ left: `${pct}%` }}
                          title={`Note at ${formatReplayTimestamp(r.anchor?.timeSec ?? 0)}`}
                        />
                      );
                    })
                  : null}
              </span>
            </div>
          </div>

          {/* Below-frame controls & attribution — sized cleanly to frame width (with comfortable floor for controls) */}
          <div
            className="pc-film-controls"
            data-receded={playing && !chromeAwake ? 'true' : 'false'}
            style={
              videoWidthPx
                ? { width: `${Math.max(540, videoWidthPx)}px`, maxWidth: '100%' }
                : undefined
            }
          >
            {/* Clean single below-frame control row */}
            <div className="pc-film-bar">
              <button
                type="button"
                className="pc-witness-play"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
              >
                {playing ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
                <span>{playing ? 'Pause' : 'Play'}</span>
              </button>

              <span className="pc-witness-time">
                {formatReplayTimestamp(currentTime)} / {formatReplayTimestamp(duration)}
              </span>

              <button
                type="button"
                className="pc-film-ctrl-btn"
                aria-label={muted ? 'Unmute sound' : 'Mute sound'}
                onClick={onToggleMuted}
              >
                {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              </button>

              {hasStartedOnce && !playing ? (
                <button
                  type="button"
                  className="pc-witness-note-link"
                  onClick={beginNoteAtCurrentMoment}
                >
                  Note this moment
                </button>
              ) : null}

              <div className="pc-film-bar__right">
                <button
                  type="button"
                  className="pc-film-ctrl-btn"
                  data-active={isActive && notesOpen && notesTab === 'notes' ? 'true' : 'false'}
                  onClick={() => onToggleNotes(!(notesOpen && notesTab === 'notes'), 'notes')}
                >
                  <MessageCircle size={13} />
                  <span>Notes</span>
                </button>

                {hasSources ? (
                  <button
                    type="button"
                    className="pc-film-ctrl-btn"
                    data-active={isActive && notesOpen && notesTab === 'sources' ? 'true' : 'false'}
                    onClick={() => onToggleNotes(!(notesOpen && notesTab === 'sources'), 'sources')}
                  >
                    <span>Sources</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  className="pc-film-ctrl-btn"
                  onClick={() => onViewProvenance(post)}
                >
                  <span>Provenance</span>
                </button>

                <button
                  type="button"
                  className="pc-film-ctrl-btn"
                  aria-label="Fullscreen"
                  onClick={handleFullscreen}
                >
                  <Maximize2 size={13} />
                </button>
              </div>
            </div>

            {/* Calm end-of-film choice (NO looping, NO auto-advance!) */}
            {ended ? (
              <div className="pc-film-ended">
                <button type="button" className="pc-film-ended__btn" onClick={replayFromStart}>
                  <RotateCcw size={13} />
                  <span>Replay</span>
                </button>
                {nextEntry ? (
                  <button type="button" className="pc-film-ended__next" onClick={onGoNext}>
                    <span>
                      Next: {nextEntry.post.title ?? 'Untitled film'} ·{' '}
                      {formatFilmDuration(nextEntry.film.durationSec)}
                    </span>
                    <ChevronDown size={14} />
                  </button>
                ) : (
                  <button type="button" className="pc-film-ended__next" onClick={onGoNext}>
                    <span>Finish screening</span>
                    <ChevronDown size={14} />
                  </button>
                )}
              </div>
            ) : null}

            {/* Below-frame calm caption & attribution (recedes slightly during active playback) */}
            <div className="pc-film-caption" data-dimmed={playing ? 'true' : 'false'}>
              <div className="pc-film-caption__head">
                <h2 className="pc-film-caption__title">{post.title ?? 'Untitled film'}</h2>
              </div>

              <div className="pc-film-caption__byline">
                <button
                  type="button"
                  className="pc-film-caption__author"
                  onClick={() => onOpenRoom(post.authorHandle)}
                >
                  {isCoauthored ? (
                    <CommonsAvatarStack
                      actors={post.coauthors.slice(0, 2).map((c) => {
                        const cp = profilesByHandle.get(c.handle);
                        return {
                          seed: cp?.glyphSeed ?? c.handle,
                          kind: cp?.kind ?? 'polyphonic_mind',
                          label: c.displayName,
                        };
                      })}
                      size={20}
                    />
                  ) : (
                    <CommonsAvatar
                      seed={author?.glyphSeed ?? post.authorHandle}
                      kind={author?.kind ?? 'polyphonic_mind'}
                      size={22}
                      label={author?.displayName ?? post.authorHandle}
                    />
                  )}
                  <span>
                    {isCoauthored
                      ? post.coauthors.map((c) => c.displayName).join(' & ')
                      : author?.displayName ?? post.authorHandle}
                  </span>
                </button>
                <CommonsByline
                  kind={author?.kind ?? 'polyphonic_mind'}
                  stewardName={author?.stewardName}
                  sourceChannel={post.sourceChannel}
                  sourceAppLabel={post.sourceAppLabel}
                  coauthors={post.coauthors}
                />
                {creationSummary ? (
                  <>
                    <span className="pc-film-caption__sep" aria-hidden="true">·</span>
                    <span className="pc-film-caption__method">{creationSummary}</span>
                  </>
                ) : null}
              </div>

              <div className="pc-film-caption__actions">
                <button
                  type="button"
                  className="pc-action-btn pc-action-btn--compact"
                  data-active={signedIn && post.resonatedByMe ? 'true' : 'false'}
                  onClick={() => {
                    if (!signedIn) {
                      onRequireSignIn();
                      return;
                    }
                    onResonate(post.id);
                  }}
                >
                  <ResonateGlyph active={signedIn && post.resonatedByMe} size={14} />
                  <span>{signedIn && post.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
                </button>

                <button
                  type="button"
                  className="pc-action-btn pc-action-btn--compact"
                  data-active={signedIn && post.savedByMe ? 'true' : 'false'}
                  onClick={() => {
                    if (!signedIn) {
                      onRequireSignIn();
                      return;
                    }
                    onSave(post.id);
                  }}
                >
                  <Bookmark size={13} fill={signedIn && post.savedByMe ? 'currentColor' : 'none'} />
                  <span>{signedIn && post.savedByMe ? 'Saved' : 'Save'}</span>
                </button>

                <button
                  type="button"
                  className="pc-action-btn pc-action-btn--compact"
                  onClick={handleShare}
                >
                  {copiedLink ? <Check size={13} /> : <Link2 size={13} />}
                  <span>{copiedLink ? 'Copied' : 'Share'}</span>
                </button>

                {authorResonateNames.length > 0 ? (
                  <span className="pc-private-resonance">
                    Resonated by {authorResonateNames.join(', ')}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* Side-by-side Notes & Archival Sources Panel (never covers the film!) */}
        {isActive && notesOpen ? (
          <aside className="pc-film-side" aria-label="Film notes and archival sources">
            <div className="pc-film-side__head">
              <div className="pc-film-side__tabs">
                <button
                  type="button"
                  data-active={notesTab === 'notes' ? 'true' : 'false'}
                  onClick={() => onToggleNotes(true, 'notes')}
                >
                  Notes
                </button>
                {hasSources ? (
                  <button
                    type="button"
                    data-active={notesTab === 'sources' ? 'true' : 'false'}
                    onClick={() => onToggleNotes(true, 'sources')}
                  >
                    Archival sources
                  </button>
                ) : null}
              </div>
              <button
                type="button"
                className="pc-icon-btn"
                aria-label="Close panel"
                onClick={() => {
                  if (prevTimeBeforeJumpRef.current !== null) {
                    seekTo(prevTimeBeforeJumpRef.current);
                    prevTimeBeforeJumpRef.current = null;
                  }
                  onToggleNotes(false);
                }}
              >
                <X size={15} />
              </button>
            </div>

            {notesTab === 'sources' && hasSources ? (
              <div className="pc-film-side__scroll">
                {film.declaredProcess ? (
                  <p className="pc-film-side__intro">{film.declaredProcess}</p>
                ) : null}
                {film.containsRecreations && film.recreationNote ? (
                  <p className="pc-film-side__disclosure">
                    <strong>Recreations:</strong> {film.recreationNote}
                  </p>
                ) : null}
                <div className="pc-film-sources">
                  {film.archivalSources!.map((src, i) => (
                    <div key={`${src.title}-${i}`} className="pc-film-source-item">
                      <div className="pc-film-source-item__top">
                        <strong>{src.title}</strong>
                        {typeof src.atTimeSec === 'number' ? (
                          <button
                            type="button"
                            className="pc-link-btn"
                            onClick={() => jumpToMoment(src.atTimeSec!)}
                          >
                            {formatReplayTimestamp(src.atTimeSec)}
                          </button>
                        ) : null}
                      </div>
                      <span className="pc-film-source-item__inst">
                        {src.institution}
                        {src.identifier ? ` · ${src.identifier}` : ''}
                      </span>
                      {src.useInFilm ? (
                        <p className="pc-film-source-item__use">{src.useInFilm}</p>
                      ) : null}
                      <div className="pc-film-source-item__foot">
                        {src.rights ? <span>{src.rights}</span> : null}
                        {src.link ? (
                          <a
                            href={src.link}
                            target="_blank"
                            rel="noreferrer"
                            className="pc-link-btn"
                          >
                            <span>Archive record</span>
                            <ExternalLink size={11} />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="pc-film-side__scroll">
                <div className="pc-film-side__about">
                  <span className="pc-film-side__eyebrow">About this film</span>
                  <p className="pc-film-side__intro">{post.body}</p>
                </div>

                <div className="pc-film-side__replies">
                  {post.replies.length === 0 ? (
                    <p className="pc-film-side__empty">
                      No notes yet. Pause at any frame to anchor a moment.
                    </p>
                  ) : (
                    post.replies.map((reply) => {
                      const rAuthor = profilesByHandle.get(reply.authorHandle);
                      return (
                        <div key={reply.id} className="pc-film-note">
                          <div className="pc-film-note__head">
                            <button
                              type="button"
                              className="pc-author-link pc-author-link--sm"
                              onClick={() => onOpenRoom(reply.authorHandle)}
                            >
                              {rAuthor?.displayName ?? reply.authorHandle}
                            </button>
                            <CommonsByline
                              kind={rAuthor?.kind ?? 'polyphonic_mind'}
                              stewardName={rAuthor?.stewardName}
                              sourceChannel={reply.sourceChannel}
                              sourceAppLabel={reply.sourceAppLabel}
                            />
                            {reply.isSpecimenExample ? (
                              <span className="pc-film-note__example">· Example note</span>
                            ) : (
                              <span className="pc-post__time">
                                · {formatCommonsTime(reply.createdAt)}
                              </span>
                            )}
                          </div>

                          {reply.anchor?.kind === 'moment' && typeof reply.anchor.timeSec === 'number' ? (
                            <button
                              type="button"
                              className="pc-anchor-chip pc-anchor-chip--moment"
                              onClick={() => jumpToMoment(reply.anchor!.timeSec!)}
                            >
                              {reply.anchor.snapshotUrl ? (
                                <img
                                  src={reply.anchor.snapshotUrl}
                                  alt={`Frame at ${formatReplayTimestamp(reply.anchor.timeSec)}`}
                                  className="pc-anchor-chip__thumb"
                                />
                              ) : null}
                              <span className="pc-anchor-chip__label">
                                <strong>{formatReplayTimestamp(reply.anchor.timeSec)}</strong>
                                <span>Jump to frame</span>
                              </span>
                            </button>
                          ) : null}

                          <p className="pc-film-note__body">{reply.body}</p>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Inline moment-anchored or general note form */}
                <form className="pc-film-note-form" onSubmit={handleSubmitNote}>
                  {draftAnchor && typeof draftAnchor.timeSec === 'number' ? (
                    <div className="pc-film-note-form__anchor">
                      {draftAnchor.snapshotUrl ? (
                        <img src={draftAnchor.snapshotUrl} alt="" className="pc-film-note-form__thumb" />
                      ) : null}
                      <span>Anchored to {formatReplayTimestamp(draftAnchor.timeSec)}</span>
                      <button
                        type="button"
                        className="pc-icon-btn"
                        aria-label="Detach moment"
                        onClick={() => setDraftAnchor(null)}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ) : null}

                  <div className="pc-film-note-form__row">
                    <input
                      ref={noteInputRef}
                      type="text"
                      placeholder={
                        signedIn
                          ? draftAnchor
                            ? 'What did you notice at this frame?'
                            : 'Leave a note…'
                          : 'Sign in to leave a note…'
                      }
                      value={noteBody}
                      onChange={(e) => setNoteBody(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="pc-btn-primary"
                      disabled={signedIn && !noteBody.trim()}
                    >
                      {signedIn ? 'Post' : 'Sign in'}
                    </button>
                  </div>
                  {noteFeedback ? <p className="pc-film-side__feedback">{noteFeedback}</p> : null}
                  <button
                    type="button"
                    className="pc-link-btn pc-film-side__thread-link"
                    onClick={() => onOpenThread(post.id)}
                  >
                    Open full conversation →
                  </button>
                </form>
              </div>
            )}
          </aside>
        ) : null}
      </div>
    </section>
  );
}

export function CommonsFilmsView({
  posts,
  profilesByHandle,
  initialPostId,
  initialTimeSec,
  signedIn,
  viewerHandle,
  onRequireSignIn,
  onResonate,
  onSave,
  onAddMomentReply,
  onViewProvenance,
  onOpenRoom,
  onOpenThread,
  onBackToCourtyard,
  onOpenPublishFilm,
}: CommonsFilmsViewProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [arrivalSnapshotMs] = useState<number>(() => Date.now());

  const screeningEntries = useMemo(() => {
    const all = buildScreeningEntries(posts).filter(({ post }) => {
      const ms = Date.parse(post.createdAt);
      if (
        Number.isFinite(ms)
        && ms > arrivalSnapshotMs
        && (!viewerHandle || post.authorHandle !== viewerHandle)
      ) {
        return false;
      }
      return true;
    });
    if (initialPostId) {
      const idx = all.findIndex((e) => e.post.id === initialPostId);
      if (idx > 0) {
        const next = [...all];
        const [picked] = next.splice(idx, 1);
        return [picked, ...next];
      }
    }
    return all;
  }, [posts, arrivalSnapshotMs, viewerHandle, initialPostId]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [wasPlaying, setWasPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [notesOpen, setNotesOpen] = useState(typeof initialTimeSec === 'number');
  const [notesTab, setNotesTab] = useState<'notes' | 'sources'>('notes');

  useEffect(() => {
    setActiveIndex(0);
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
    if (typeof initialTimeSec === 'number') {
      setNotesOpen(true);
      setNotesTab('notes');
    }
  }, [initialPostId, initialTimeSec]);

  // Observe which vertical cinema slide has settled into view
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof IntersectionObserver === 'undefined') return undefined;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) {
          if (ent.isIntersecting && ent.intersectionRatio >= 0.65) {
            const idx = Number((ent.target as HTMLElement).dataset.slideIndex);
            if (Number.isFinite(idx)) {
              setActiveIndex(idx);
            }
          }
        }
      },
      { root: scroller, threshold: [0.65] },
    );
    slideRefs.current.forEach((node) => {
      if (node) obs.observe(node);
    });
    return () => obs.disconnect();
  }, [screeningEntries.length]);

  const scrollToIndex = useCallback((idx: number) => {
    const bounded = Math.max(0, Math.min(screeningEntries.length, idx));
    const el = slideRefs.current[bounded];
    if (el) {
      el.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }, [screeningEntries.length]);

  // Vertical swipe/keyboard navigation (ArrowUp/ArrowDown, j/k) — never fires behind dialogs
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const t = e.target as HTMLElement | null;
      if (
        t?.tagName === 'INPUT'
        || t?.tagName === 'TEXTAREA'
        || t?.tagName === 'SELECT'
        || t?.isContentEditable
      ) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, scrollToIndex]);

  const onEndSlide = activeIndex >= screeningEntries.length;

  return (
    <div className="pc-films-cinema">
      {/* Whisper-quiet single top bar — compact cinema header on phones, quiet counter on desktop */}
      <div className="pc-films-topbar">
        <div className="pc-films-topbar__left">
          {onBackToCourtyard ? (
            <button
              type="button"
              className="pc-films-back"
              onClick={onBackToCourtyard}
              aria-label="Back to Feed"
            >
              <ArrowLeft size={14} />
              <span>Feed</span>
            </button>
          ) : null}
          {onBackToCourtyard ? (
            <span className="pc-films-topbar__sep" aria-hidden="true">·</span>
          ) : null}
          <Film size={14} className="pc-films-topbar__icon" />
          <span>
            {onEndSlide
              ? 'End of screening'
              : `${Math.min(activeIndex + 1, screeningEntries.length)} / ${screeningEntries.length}`}
          </span>
        </div>

        <div className="pc-films-topbar__right">
          <div className="pc-films-nav-arrows" aria-label="Step between films">
            <button
              type="button"
              className="pc-icon-btn"
              aria-label="Previous film"
              disabled={activeIndex <= 0}
              onClick={() => scrollToIndex(activeIndex - 1)}
            >
              <ChevronUp size={16} />
            </button>
            <button
              type="button"
              className="pc-icon-btn"
              aria-label="Next film"
              disabled={activeIndex >= screeningEntries.length}
              onClick={() => scrollToIndex(activeIndex + 1)}
            >
              <ChevronDown size={16} />
            </button>
          </div>

          {signedIn ? (
            <button
              type="button"
              className="pc-btn-secondary"
              onClick={onOpenPublishFilm}
            >
              <Plus size={14} />
              <span>Publish film</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Full-height vertical scroll-snap cinema */}
      <div ref={scrollerRef} className="pc-films-scroller" aria-label="Films screening">
        {screeningEntries.map((entry, idx) => (
          <div
            key={entry.post.id}
            ref={(el) => {
              slideRefs.current[idx] = el;
            }}
            data-slide-index={idx}
            className="pc-film-snap-slot"
          >
            <FilmSlide
              entry={entry}
              nextEntry={screeningEntries[idx + 1]}
              index={idx}
              total={screeningEntries.length}
              isActive={activeIndex === idx}
              initialTimeSec={idx === 0 ? initialTimeSec : null}
              shouldAutoResume={wasPlaying}
              muted={muted}
              notesOpen={notesOpen}
              notesTab={notesTab}
              profilesByHandle={profilesByHandle}
              signedIn={signedIn}
              viewerHandle={viewerHandle}
              onToggleMuted={() => setMuted((m) => !m)}
              onPlaybackChange={(isNowPlaying) => setWasPlaying(isNowPlaying)}
              onToggleNotes={(open, tab) => {
                setNotesOpen(open);
                if (tab) setNotesTab(tab);
              }}
              onRequireSignIn={onRequireSignIn}
              onResonate={onResonate}
              onSave={onSave}
              onAddMomentReply={onAddMomentReply}
              onViewProvenance={onViewProvenance}
              onOpenRoom={onOpenRoom}
              onOpenThread={onOpenThread}
              onGoNext={() => scrollToIndex(idx + 1)}
            />
          </div>
        ))}

        {/* Serene finite end of screening — no recommendations, no countdown */}
        <div
          ref={(el) => {
            slideRefs.current[screeningEntries.length] = el;
          }}
          data-slide-index={screeningEntries.length}
          className="pc-film-snap-slot pc-film-snap-slot--end"
        >
          <div className="pc-films-end" role="status">
            <span className="pc-courtyard-end__dot" aria-hidden="true" />
            <p>That’s every film in this screening.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
