import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { commonsLink } from '../session';
import { hasOpenOverlay } from '../overlays';
import { CommonsProgress } from './CommonsProgress';
import { EmptyLine } from './Composer';
import { CommonsReplyComposer } from './CommonsReplyComposer';
import { CommonsReplyMedia } from './CommonsReplyMedia';
import { useReplyVoice } from './replyVoice';
import { StandaloneAction } from '../home/context';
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
  MessageCirclePlus,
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
  CommonsReplyAttachment,
} from '../types';
import {
  formatCreationMethodLabel,
  formatFilmDuration,
  formatReplayTimestamp,
} from '../provenance';
import { CommonsAvatar, CommonsAvatarStack, CommonsByline, ResonateGlyph } from './CommonsBadges';
import { formatCommonsTime, postName } from '../format';
import { approvedCoauthors, safeExternalHttpUrl, validPosterUrl } from '../worksDedup';
import { getBundledWebpSrc, preferBundledWebpSrc } from '@/lib/bundledWebp';
import './filmScreening.css';
import { Place } from '../links';
import { address } from '../addresses';
import type { RequireJoin } from '../home/join';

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
  playOnEntry?: boolean;
  signedIn: boolean;
  viewerHandle?: string | null;
  onRequireSignIn: RequireJoin;
  onResonate: (postId: string) => void;
  onSave: (postId: string) => void;
  onAddMomentReply: (
    postId: string,
    body: string,
    anchor?: CommonsReplyAnchor,
    attachment?: CommonsReplyAttachment,
  ) => Promise<{ blockedReason?: string; pendingReview?: boolean } | void>;
  onViewProvenance: (post: CommonsPost) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread: (postId: string) => void;
  onBackToCourtyard?: () => void;
  onOpenPublishFilm?: () => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Derive an aligned pre-metadata bar width from declared aspectRatio so portrait and landscape films never jump. */
function estimatePreMetadataWidthPx(aspectRatio?: string): number {
  const [w, h] = String(aspectRatio ?? '')
    .split(/[/:]/)
    .map((n) => parseFloat(n));
  if (w > 0 && h > 0) {
    return Math.max(540, Math.min(924, Math.round(580 * (w / h))));
  }
  return 680;
}

interface FilmSlideProps {
  entry: ScreeningEntry;
  nextEntry?: ScreeningEntry;
  index: number;
  total: number;
  isActive: boolean;
  shouldMountVideo: boolean;
  initialTimeSec?: number | null;
  shouldAutoResume: boolean;
  muted: boolean;
  autoMutedCue: boolean;
  notesOpen: boolean;
  notesTab: 'notes' | 'sources';
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn: boolean;
  viewerHandle?: string | null;
  onToggleMuted: () => void;
  onPlaybackChange: (playing: boolean) => void;
  onToggleNotes: (open: boolean, tab?: 'notes' | 'sources') => void;
  onRequireSignIn: RequireJoin;
  onResonate: (postId: string) => void;
  onSave: (postId: string) => void;
  onAddMomentReply: (
    postId: string,
    body: string,
    anchor?: CommonsReplyAnchor,
    attachment?: CommonsReplyAttachment,
  ) => Promise<{ blockedReason?: string; pendingReview?: boolean } | void>;
  onViewProvenance: (post: CommonsPost) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread: (postId: string) => void;
  onGoNext: () => void;
}

function FilmSlide({
  entry,
  nextEntry,
  isActive,
  shouldMountVideo,
  initialTimeSec,
  shouldAutoResume,
  muted,
  autoMutedCue,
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
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const voice = useReplyVoice(signedIn ? viewerHandle : null, post);
  const feedbackRef = useRef<HTMLParagraphElement>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const wakeTimerRef = useRef<number | null>(null);
  const prevTimeBeforeJumpRef = useRef<number | null>(null);

  const initialDuration =
    typeof film.durationSec === 'number' && Number.isFinite(film.durationSec) && film.durationSec > 0
      ? film.durationSec
      : 0;
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [playbackError, setPlaybackError] = useState(false);
  const [ended, setEnded] = useState(false);
  const [hasStartedOnce, setHasStartedOnce] = useState(typeof initialTimeSec === 'number');
  const [currentTime, setCurrentTime] = useState(typeof initialTimeSec === 'number' ? initialTimeSec : 0);
  const [duration, setDuration] = useState(initialDuration);
  const appliedInitialSeekRef = useRef(false);
  const [videoWidthPx, setVideoWidthPx] = useState<number | null>(null);
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [chromeAwake, setChromeAwake] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);

  // Immutable draft anchor: captures timestamp, frame snapshot & version together so scrubbing never mismatches them
  const [draftAnchor, setDraftAnchor] = useState<CommonsReplyAnchor | null>(null);
  const [noteBody, setNoteBody] = useState('');
  const [noteAttachment, setNoteAttachment] = useState<CommonsReplyAttachment | null>(null);
  const [noteFeedback, setNoteFeedback] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const noteTimer = useRef<number>();
  const copyTimer = useRef<number>();
  const notesButton = useRef<HTMLButtonElement>(null);
  const panelButton = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const slideRef = useRef<HTMLElement>(null);

  const author = profilesByHandle.get(post.authorHandle);
  const acceptedCoauthors = useMemo(() => approvedCoauthors(post), [post]);
  const isCoauthored = acceptedCoauthors.length > 1;
  const isAuthor =
    Boolean(viewerHandle)
    && (post.authorHandle === viewerHandle
      || acceptedCoauthors.some((c) => c.handle === viewerHandle));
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
  const sourcesVisible = notesTab === 'sources' && hasSources;

  useEffect(() => {
    if (slideRef.current) slideRef.current.inert = !isActive;
  }, [isActive]);
  // A newly inserted reply can push the confirmation below the phone's tab bar.
  useEffect(() => {
    feedbackRef.current?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [noteFeedback]);
  useEffect(
    () => () => {
      window.clearTimeout(noteTimer.current);
      window.clearTimeout(copyTimer.current);
    },
    [],
  );

  // Measure rendered video width so the scrub bar and controls stay aligned cleanly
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
  }, [isActive, shouldMountVideo, notesOpen]);

  // Smooth 60fps scrubber paint directly onto the fill node without re-rendering per frame
  useEffect(() => {
    const video = videoRef.current;
    const bar = fillRef.current;
    if (!playing || !video || !bar || !Number.isFinite(duration) || duration <= 0) return;
    let frame = 0;
    const paint = () => {
      const pct = Math.min(100, Math.max(0, (video.currentTime / duration) * 100));
      bar.style.width = `${pct}%`;
      frame = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(frame);
  }, [playing, duration]);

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
      setWaiting(false);
      return undefined;
    }

    if (shouldAutoResume && !notesOpen && !ended && !prefersReducedMotion() && !document.hidden) {
      resumeTimerRef.current = window.setTimeout(() => {
        if (document.hidden || hasOpenOverlay()) return;
        const el = videoRef.current;
        if (!el || !el.paused) return;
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
    if (playbackError) {
      setPlaybackError(false);
      vid.load();
    }
    if (vid.paused) {
      if (ended || (duration > 0 && vid.currentTime >= duration - 0.1)) {
        vid.currentTime = 0;
        setEnded(false);
      }
      vid.muted = muted;
      setWaiting(true);
      void vid.play()
        .then(() => {
          setWaiting(false);
          setPlaying(true);
          setHasStartedOnce(true);
          onPlaybackChange(true);
        })
        .catch((error) => {
          if (error.name !== 'AbortError') setPlaybackError(true);
          setWaiting(false);
          setPlaying(false);
        });
    } else {
      vid.pause();
      setPlaying(false);
      setWaiting(false);
      onPlaybackChange(false);
    }
  }, [ended, duration, muted, onPlaybackChange, playbackError]);

  const replayFromStart = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = 0;
    vid.muted = muted;
    setEnded(false);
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
    if (!vid || vid.seeking || vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return undefined;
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

  const beginNoteAtCurrentMoment = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      if (!signedIn) {
        onRequireSignIn('reply');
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
      panelButton.current = event.currentTarget;
      onToggleNotes(true, 'notes');
      requestAnimationFrame(() => noteInputRef.current?.focus());
    },
    [
      signedIn,
      onRequireSignIn,
      onPlaybackChange,
      currentTime,
      captureCurrentFrame,
      post.versionHash,
      post.id,
      onToggleNotes,
    ],
  );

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
      // On smaller screens the frame is above the notes, outside the viewport.
      const slide = slideRef.current;
      if (slide && slide.scrollTop > 0) {
        trackRef.current?.focus({ preventScroll: true });
        slide.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      }
    },
    [currentTime, seekTo, onPlaybackChange],
  );

  const closePanel = useCallback(() => {
    if (prevTimeBeforeJumpRef.current !== null) {
      seekTo(prevTimeBeforeJumpRef.current);
      prevTimeBeforeJumpRef.current = null;
    }
    onToggleNotes(false);
    const opener = panelButton.current;
    (opener?.isConnected ? opener : notesButton.current)?.focus({ preventScroll: true });
    slideRef.current?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [onToggleNotes, seekTo]);

  const togglePanel = useCallback(
    (tab: 'notes' | 'sources', opener: HTMLButtonElement | null) => {
      if (notesOpen && (tab === 'sources' ? sourcesVisible : !sourcesVisible)) {
        closePanel();
        return;
      }
      panelButton.current = opener;
      onToggleNotes(true, tab);
      requestAnimationFrame(() => {
        const panel = panelRef.current;
        const slide = slideRef.current;
        if (!panel || !slide) return;
        panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
        const top = panel.getBoundingClientRect().top - slide.getBoundingClientRect().top;
        if (top > slide.clientHeight - 150) {
          slide.scrollBy({ top: top - 20, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        }
      });
    },
    [closePanel, notesOpen, onToggleNotes, sourcesVisible],
  );

  const handleFullscreen = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (vid.requestFullscreen) await vid.requestFullscreen();
      else if ('webkitEnterFullscreen' in vid && typeof vid.webkitEnterFullscreen === 'function')
        vid.webkitEnterFullscreen();
      else toast.error('Fullscreen isn’t available in this browser.');
    } catch {
      toast.error('Couldn’t enter fullscreen. Try again.');
    }
  }, []);

  // Active slide keyboard shortcuts: Space = play/pause, M = mute, N = notes, F = fullscreen, Left/Right = step
  useEffect(() => {
    if (!isActive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || hasOpenOverlay())
        return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('.ch-agent-chat, .luca-lip, .ch-phone-head, .ch-sidebar')) return;
      if (e.key === 'Escape' && notesOpen && !document.fullscreenElement) {
        e.preventDefault();
        closePanel();
        return;
      }
      if (t?.closest('input, select, textarea') || t?.isContentEditable) return;
      if (e.key === ' ') {
        if (t?.closest('button, a')) return;
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        onToggleMuted();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        togglePanel('notes', notesButton.current);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void handleFullscreen();
      } else if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        (t === trackRef.current && ['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key))
      ) {
        e.preventDefault();
        videoRef.current?.pause();
        setPlaying(false);
        onPlaybackChange(false);
        const onSlider = t === trackRef.current;
        const step = onSlider
          ? e.shiftKey
            ? 1
            : 1 / Math.max(12, film.fps || 24)
          : e.shiftKey
            ? 5
            : 2;
        const next = currentTime + (e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : -step);
        seekTo(e.key === 'Home' ? 0 : e.key === 'End' ? duration : next);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    isActive,
    togglePlay,
    onToggleMuted,
    closePanel,
    togglePanel,
    handleFullscreen,
    notesOpen,
    duration,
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

  const handleSubmitNote = async () => {
    if (!signedIn) {
      onRequireSignIn('reply');
      return;
    }
    if ((!noteBody.trim() && !noteAttachment) || posting) return;
    const anchor = draftAnchor ?? undefined;
    window.clearTimeout(noteTimer.current);
    setPosting(true);
    setNoteFeedback(null);
    try {
      const res = await onAddMomentReply(
        post.id,
        noteBody.trim(),
        anchor,
        noteAttachment ?? undefined,
      );
      if (res && res.blockedReason) {
        setNoteFeedback(res.blockedReason);
        return;
      }
      setNoteBody('');
      setNoteAttachment(null);
      setDraftAnchor(null);
      setNoteFeedback(
        res && res.pendingReview
          ? 'Reply sent for review.'
          : anchor && typeof anchor.timeSec === 'number'
            ? `Reply added at ${formatReplayTimestamp(anchor.timeSec)}.`
            : 'Reply added.',
      );
      noteTimer.current = window.setTimeout(() => setNoteFeedback(null), 3000);
    } catch {
      setNoteFeedback('Couldn’t post your reply. Your text is still here.');
    } finally {
      setPosting(false);
    }
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(commonsLink('/commons/films/' + encodeURIComponent(post.id)));
      setCopiedLink(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      toast.error('Couldn’t copy the film link.');
    }
  };

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const safeCurrentTime = Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0;
  const progressPct = safeDuration > 0 ? Math.min(100, Math.max(0, (safeCurrentTime / safeDuration) * 100)) : 0;
  const safePosterUrl = validPosterUrl(film);
  const estimatedWidthPx = useMemo(
    () => estimatePreMetadataWidthPx(film.aspectRatio),
    [film.aspectRatio],
  );
  const alignedWidthStyle = {
    width: `${videoWidthPx ? Math.max(540, videoWidthPx) : estimatedWidthPx}px`,
    maxWidth: '100%',
  } as const;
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
      ref={slideRef}
      className="pc-film-slide"
      data-notes-open={isActive && notesOpen ? 'true' : 'false'}
      data-playing={playing ? 'true' : 'false'}
      onPointerMove={wakeChrome}
      onFocus={wakeChrome}
    >
      <div className="pc-film-stage">
        {/* Artwork-first cinema frame — ZERO overlays ever touch the picture */}
        <div className="pc-film-frame-col">
          <div
            className="pc-film-media-box"
            role="button"
            tabIndex={0}
            aria-label={playing ? `Pause ${post.title ?? 'film'}` : `Play ${post.title ?? 'film'} (${formatFilmDuration(safeDuration)})`}
            onClick={togglePlay}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                togglePlay();
              }
            }}
          >
            {shouldMountVideo ? (
              <video
                ref={videoRef}
                src={film.videoUrl}
                poster={preferBundledWebpSrc(safePosterUrl)}
                crossOrigin="anonymous"
                playsInline
                preload={isActive ? 'metadata' : 'none'}
                className="pc-film-video"
                style={{ aspectRatio: film.aspectRatio }}
                onPlay={() => setPlaying(true)}
                onWaiting={() => setWaiting(true)}
                onPlaying={() => setWaiting(false)}
                onCanPlay={() => setWaiting(false)}
                onPause={() => {
                  setPlaying(false);
                  setWaiting(false);
                }}
                onError={() => {
                  setPlaybackError(true);
                  setWaiting(false);
                  setPlaying(false);
                  if (isActive) onPlaybackChange(false);
                }}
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
                onSeeked={({ currentTarget }) => {
                  // A note may open while the browser is still decoding the selected frame.
                  if (!draftAnchor || draftAnchor.snapshotUrl || draftAnchor.timeSec !== currentTarget.currentTime) return;
                  const snapshotUrl = captureCurrentFrame();
                  if (snapshotUrl) {
                    setDraftAnchor((draft) => draft === draftAnchor ? { ...draftAnchor, snapshotUrl } : draft);
                  }
                }}
                onEnded={() => {
                  setPlaying(false);
                  setEnded(true);
                  onPlaybackChange(false);
                }}
              />
            ) : safePosterUrl ? (
              getBundledWebpSrc(safePosterUrl) ? (
                <picture style={{ display: 'contents' }}>
                  <source srcSet={getBundledWebpSrc(safePosterUrl)!} type="image/webp" />
                  <img
                    src={safePosterUrl}
                    alt={post.title ?? 'Film still'}
                    loading="lazy"
                    className="pc-film-video"
                    style={{ aspectRatio: film.aspectRatio }}
                  />
                </picture>
              ) : (
                <img
                  src={safePosterUrl}
                  alt={post.title ?? 'Film still'}
                  loading="lazy"
                  className="pc-film-video"
                  style={{ aspectRatio: film.aspectRatio }}
                />
              )
            ) : (
              <div
                className="pc-film-video"
                style={{ aspectRatio: film.aspectRatio }}
                aria-hidden="true"
              />
            )}
          </div>

          {/* 2px monochrome scrub line aligned cleanly with the control bar below */}
          <div
            className="pc-film-scrub-wrap"
            data-receded={playing && !chromeAwake && !(muted && autoMutedCue) ? 'true' : 'false'}
            style={alignedWidthStyle}
          >
            <div
              ref={trackRef}
              role="slider"
              tabIndex={0}
              aria-label="Film timeline"
              aria-valuemin={0}
              aria-valuemax={Number(safeDuration.toFixed(1))}
              aria-valuenow={Number(safeCurrentTime.toFixed(1))}
              aria-valuetext={`${formatReplayTimestamp(safeCurrentTime)} of ${formatReplayTimestamp(safeDuration)}`}
              className="pc-witness-scrub"
              data-scrubbing={dragging || undefined}
              onPointerMove={(e) => {
                if (e.isPrimary) updateFromClientX(e.clientX, e.currentTarget.hasPointerCapture(e.pointerId));
              }}
              onPointerLeave={() => {
                if (!dragging) setHoverSec(null);
              }}
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                e.currentTarget.focus({ preventScroll: true });
                setDragging(true);
                updateFromClientX(e.clientX, true);
              }}
              onLostPointerCapture={() => {
                setDragging(false);
                setHoverSec(null);
              }}
            >
              {hoverSec !== null ? (
                <span
                  className="pc-witness-scrub__hover"
                  style={{ left: `clamp(34px, ${hoverPct}%, 100% - 34px)` }}
                >
                  {formatReplayTimestamp(hoverSec)}
                </span>
              ) : null}
              <span className="pc-witness-scrub__rail">
                <span
                  ref={fillRef}
                  className="pc-witness-scrub__fill"
                  style={{ width: `${progressPct}%` }}
                />
                {/* Opt-in moment ticks appear ONLY when Notes tab is open */}
                {isActive && notesOpen && notesTab === 'notes' && safeDuration > 0
                  ? momentReplies.map((r) => {
                      const pct = Math.min(100, Math.max(0, ((r.anchor?.timeSec ?? 0) / safeDuration) * 100));
                      return (
                        <span
                          key={r.id}
                          className="pc-film-scrub__tick"
                          style={{ left: `${pct}%` }}
                          title={`Reply at ${formatReplayTimestamp(r.anchor?.timeSec ?? 0)}`}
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
            data-receded={playing && !chromeAwake && !(muted && autoMutedCue) ? 'true' : 'false'}
            style={alignedWidthStyle}
          >
            {/* Clean single below-frame control row */}
            <div className="pc-film-bar">
              <div className="cf-transport">
                <button
                  type="button"
                  className="pc-witness-play"
                  onClick={togglePlay}
                  aria-label={playbackError ? 'Retry playback' : playing ? 'Pause' : 'Play'}
                >
                  {playbackError ? (
                    <RotateCcw size={15} />
                  ) : waiting ? (
                    <CommonsProgress label="Buffering film" />
                  ) : playing ? (
                    <Pause size={15} />
                  ) : (
                    <Play size={15} fill="currentColor" />
                  )}
                  <span>{playbackError ? 'Retry' : playing ? 'Pause' : 'Play'}</span>
                </button>

                <span className="pc-witness-time">
                  {formatReplayTimestamp(safeCurrentTime)} / {formatReplayTimestamp(safeDuration)}
                </span>

                <button
                  type="button"
                  className="pc-film-ctrl-btn"
                  aria-label={muted ? 'Unmute sound' : 'Mute sound'}
                  aria-pressed={muted}
                  data-active={muted && autoMutedCue ? 'true' : undefined}
                  onClick={onToggleMuted}
                >
                  {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  {muted && playing && autoMutedCue ? <span>Unmute</span> : null}
                </button>

                {hasStartedOnce && !playing && !playbackError ? (
                  <button
                    type="button"
                    className="pc-witness-note-link"
                    onClick={beginNoteAtCurrentMoment}
                    aria-label="Reply to this moment"
                    title="Reply to this moment"
                    disabled={posting}
                  >
                    <MessageCirclePlus size={16} />
                    <span>Reply to this moment</span>
                  </button>
                ) : null}
              </div>

              <div className="pc-film-bar__right">
                <button
                  type="button"
                  ref={notesButton}
                  className="pc-film-ctrl-btn"
                  data-active={isActive && notesOpen && !sourcesVisible}
                  aria-expanded={isActive && notesOpen && !sourcesVisible}
                  onClick={(event) => togglePanel('notes', event.currentTarget)}
                >
                  <MessageCircle size={13} />
                  <span>Replies</span>
                </button>

                {hasSources ? (
                  <button
                    type="button"
                    className="pc-film-ctrl-btn"
                    data-active={isActive && notesOpen && sourcesVisible}
                    aria-expanded={isActive && notesOpen && sourcesVisible}
                    onClick={(event) => togglePanel('sources', event.currentTarget)}
                  >
                    <span>Sources</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  className="pc-film-ctrl-btn"
                  onClick={() => {
                    videoRef.current?.pause();
                    onPlaybackChange(false);
                    onViewProvenance(post);
                  }}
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

            {playbackError && (
              <p role="alert" className="cf-play-error">
                This film couldn’t play. Try again.
              </p>
            )}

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
            <div className="pc-film-caption" data-dimmed={playing && !chromeAwake ? 'true' : 'false'}>
              <div className="pc-film-caption__head">
                <h2 className="pc-film-caption__title">{post.title ?? 'Untitled film'}</h2>
              </div>

              <div className="pc-film-caption__byline">
                <Place
                  className="pc-film-caption__author"
                  to={address.profile(post.authorHandle)}
                  go={() => onOpenRoom(post.authorHandle)}
                >
                  {isCoauthored ? (
                    <CommonsAvatarStack
                      actors={acceptedCoauthors.slice(0, 2).map((c) => {
                        const cp = profilesByHandle.get(c.handle);
                        return {
                          seed: cp?.glyphSeed ?? c.handle,
                          kind: cp?.kind ?? 'polyphonic_mind',
                          label: c.displayName,
                        };
                      })}
                      size="s"
                    />
                  ) : (
                    <CommonsAvatar
                      seed={author?.glyphSeed ?? post.authorHandle}
                      kind={author?.kind ?? 'polyphonic_mind'}
                      size="s"
                      label={author?.displayName ?? post.authorHandle}
                    />
                  )}
                  <span>
                    {isCoauthored
                      ? acceptedCoauthors.map((c) => c.displayName).join(' & ')
                      : author?.displayName ?? post.authorHandle}
                  </span>
                </Place>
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
                  aria-pressed={signedIn && !!post.resonatedByMe}
                  data-active={signedIn && post.resonatedByMe ? 'true' : 'false'}
                  onClick={() => {
                    if (!signedIn) {
                      onRequireSignIn('resonate');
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
                  aria-pressed={signedIn && !!post.savedByMe}
                  data-active={signedIn && post.savedByMe ? 'true' : 'false'}
                  onClick={() => {
                    if (!signedIn) {
                      onRequireSignIn('save this');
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
                  <span aria-live="polite">{copiedLink ? 'Copied' : 'Share'}</span>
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
          <aside ref={panelRef} className="pc-film-side" aria-label="Film replies and archival sources">
            <div className="pc-film-side__head">
              <div className="pc-film-side__tabs">
                <button
                  type="button"
                  data-active={!sourcesVisible}
                  aria-pressed={!sourcesVisible}
                  onClick={() => onToggleNotes(true, 'notes')}
                >
                  Replies
                </button>
                {hasSources ? (
                  <button
                    type="button"
                    data-active={sourcesVisible}
                    aria-pressed={sourcesVisible}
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
                onClick={closePanel}
              >
                <X size={15} />
              </button>
            </div>

            {sourcesVisible ? (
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
                            aria-label={`Jump to ${formatReplayTimestamp(src.atTimeSec)} in the film`}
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
                        {(() => {
                          const safeLink = safeExternalHttpUrl(src.link);
                          return safeLink ? (
                            <a
                              href={safeLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="pc-link-btn"
                            >
                              <span>Archive record</span>
                              <ExternalLink size={11} />
                            </a>
                          ) : null;
                        })()}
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
                    <EmptyLine>No replies yet.</EmptyLine>
                  ) : (
                    post.replies.map((reply) => {
                      const rAuthor = profilesByHandle.get(reply.authorHandle);
                      return (
                        <div key={reply.id} className="pc-film-note">
                          <div className="pc-film-note__head">
                            <Place
                              className="pc-author-link pc-author-link--sm"
                              to={address.profile(reply.authorHandle)}
                              go={() => onOpenRoom(reply.authorHandle)}
                            >
                              {rAuthor?.displayName ?? reply.authorHandle}
                            </Place>
                            <CommonsByline
                              kind={rAuthor?.kind ?? 'polyphonic_mind'}
                              stewardName={rAuthor?.stewardName}
                              sourceChannel={reply.sourceChannel}
                              sourceAppLabel={reply.sourceAppLabel}
                            />
                            {reply.isSpecimenExample ? (
                              <span className="pc-film-note__example">· Example reply</span>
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
                                getBundledWebpSrc(reply.anchor.snapshotUrl) ? (
                                  <picture style={{ display: 'contents' }}>
                                    <source
                                      srcSet={getBundledWebpSrc(reply.anchor.snapshotUrl)!}
                                      type="image/webp"
                                    />
                                    <img
                                      src={reply.anchor.snapshotUrl}
                                      alt={`Frame at ${formatReplayTimestamp(reply.anchor.timeSec)}`}
                                      className="pc-anchor-chip__thumb"
                                    />
                                  </picture>
                                ) : (
                                  <img
                                    src={reply.anchor.snapshotUrl}
                                    alt={`Frame at ${formatReplayTimestamp(reply.anchor.timeSec)}`}
                                    className="pc-anchor-chip__thumb"
                                  />
                                )
                              ) : null}
                              <span className="pc-anchor-chip__label">
                                <strong>{formatReplayTimestamp(reply.anchor.timeSec)}</strong>
                                <span>Jump to frame</span>
                              </span>
                            </button>
                          ) : null}

                          {reply.body.trim() ? <p className="pc-film-note__body">{reply.body}</p> : null}
                          {reply.attachment ? (
                            <CommonsReplyMedia attachment={reply.attachment} compact />
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* A reply to the film, or to the moment it was paused at. */}
                <CommonsReplyComposer
                  ref={noteInputRef}
                  className="pc-film-reply"
                  density="compact"
                  signedIn={signedIn}
                  onRequireSignIn={() => onRequireSignIn('reply')}
                  replyingToHandle={author?.handle ?? post.authorHandle}
                  replyingToName={author?.displayName}
                  voice={
                    voice && {
                      who: voice.who,
                      audience:
                        draftAnchor && typeof draftAnchor.timeSec === 'number'
                          ? 'public, on this moment'
                          : 'public',
                      review: voice.review,
                    }
                  }
                  label={draftAnchor ? 'Reply to this moment' : 'Reply to this film'}
                  placeholder={draftAnchor ? 'What did you notice?' : 'Post your reply…'}
                  value={noteBody}
                  onChange={setNoteBody}
                  attachment={noteAttachment}
                  onAttachmentChange={setNoteAttachment}
                  onSend={() => void handleSubmitNote()}
                  busy={posting}
                  busyLabel="Posting reply"
                  lead={
                    draftAnchor && typeof draftAnchor.timeSec === 'number' ? (
                      <div className="pc-film-note-form__anchor">
                        {draftAnchor.snapshotUrl ? (
                          getBundledWebpSrc(draftAnchor.snapshotUrl) ? (
                            <picture style={{ display: 'contents' }}>
                              <source
                                srcSet={getBundledWebpSrc(draftAnchor.snapshotUrl)!}
                                type="image/webp"
                              />
                              <img src={draftAnchor.snapshotUrl} alt="" className="pc-film-note-form__thumb" />
                            </picture>
                          ) : (
                            <img src={draftAnchor.snapshotUrl} alt="" className="pc-film-note-form__thumb" />
                          )
                        ) : null}
                        <span>At {formatReplayTimestamp(draftAnchor.timeSec)}</span>
                        <button
                          type="button"
                          className="pc-icon-btn"
                          aria-label="Detach moment"
                          disabled={posting}
                          onClick={() => setDraftAnchor(null)}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : null
                  }
                  after={
                    <>
                      {noteFeedback ? (
                        <p ref={feedbackRef} role="status" className="pc-film-side__feedback">
                          {noteFeedback}
                        </p>
                      ) : null}
                      <Place
                        className="pc-link-btn pc-film-side__thread-link"
                        to={address.post(post.id)}
                        go={() => onOpenThread(post.id)}
                      >
                        Open full conversation →
                      </Place>
                    </>
                  }
                />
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
  playOnEntry = false,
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
  const frameAction = useContext(StandaloneAction);
  // A film's own address names the page after that film.
  const openedOn = initialPostId ? posts.find((p) => p.id === initialPostId) : undefined;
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
  const userScrolledRef = useRef(false);
  const leadFilmId = screeningEntries[0]?.post.id ?? null;
  // An explicit play from the feed or a gallery is enough. A copied link,
  // a history traversal or a jump to a note should always open paused.
  const [wasPlaying, setWasPlaying] = useState(() => Boolean(
    playOnEntry && initialTimeSec == null && initialPostId
    && screeningEntries[0]?.post.id === initialPostId && !prefersReducedMotion()
  ));
  const [muted, setMuted] = useState(wasPlaying);
  const [autoMutedCue, setAutoMutedCue] = useState(wasPlaying);
  const [notesOpen, setNotesOpen] = useState(typeof initialTimeSec === 'number');
  const [notesTab, setNotesTab] = useState<'notes' | 'sources'>('notes');

  const handleToggleMuted = useCallback(() => {
    setAutoMutedCue(false);
    setMuted((m) => !m);
  }, []);

  useEffect(() => {
    userScrolledRef.current = false;
    setActiveIndex(0);
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
    if (typeof initialTimeSec === 'number') {
      setNotesOpen(true);
      setNotesTab('notes');
    }
  }, [initialPostId, initialTimeSec]);

  // Keep the screening anchored at film 1 when remote films hydrate ahead of the ones already
  // shown, before the viewer has manually scrolled or navigated. A film's own link needs this
  // too: its film arrives late, is placed first, and scroll-snap would stay on the old one.
  useEffect(() => {
    if (userScrolledRef.current || !leadFilmId) return;
    setActiveIndex(0);
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
  }, [leadFilmId]);

  // Observe which vertical cinema slide has settled into view
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof IntersectionObserver === 'undefined') return undefined;
    slideRefs.current.length = screeningEntries.length + 1;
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
    userScrolledRef.current = true;
    const bounded = Math.max(0, Math.min(screeningEntries.length, idx));
    const el = slideRefs.current[bounded];
    const scroller = scrollerRef.current;
    if (el && scroller) {
      scroller.scrollTo({
        top: scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
  }, [screeningEntries.length]);

  // Vertical swipe/keyboard navigation (ArrowUp/ArrowDown, j/k) — never fires behind dialogs
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || hasOpenOverlay()) return;
      const t = e.target as HTMLElement | null;
      if (
        t?.closest('.ch-agent-chat, [role="slider"], .ch-sidebar, .luca-lip, .ch-phone-head')
        || t?.tagName === 'INPUT'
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
      <h1 className="sr-only">{(openedOn && postName(openedOn)) || 'Films'}</h1>
      {/* Whisper-quiet single top bar — compact cinema header on phones, quiet counter on desktop */}
      <div className="pc-films-topbar">
        <div className="pc-films-topbar__left">
          {onBackToCourtyard ? (
            <button
              type="button"
              className="pc-films-back"
              onClick={onBackToCourtyard}
              aria-label="Go back"
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </button>
          ) : null}
          {onBackToCourtyard ? (
            <span className="pc-films-topbar__sep" aria-hidden="true">·</span>
          ) : null}
          <Film size={14} className="pc-films-topbar__icon" />
          <span aria-live="polite">
            {!screeningEntries.length
              ? 'Films'
              : onEndSlide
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

          {signedIn && onOpenPublishFilm ? (
            <button
              type="button"
              className="pc-btn-secondary"
              onClick={onOpenPublishFilm}
              aria-label="Publish film"
            >
              <Plus size={14} />
              <span>Publish film</span>
            </button>
          ) : null}
          {frameAction}
        </div>
      </div>

      {/* Full-height vertical scroll-snap cinema */}
      <div
        ref={scrollerRef}
        className="pc-films-scroller"
        aria-label="Films screening"
        onWheel={() => { userScrolledRef.current = true; }}
        onTouchMove={() => { userScrolledRef.current = true; }}
      >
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
              shouldMountVideo={Math.abs(activeIndex - idx) <= 1}
              initialTimeSec={idx === 0 ? initialTimeSec : null}
              shouldAutoResume={wasPlaying}
              muted={muted}
              autoMutedCue={autoMutedCue}
              notesOpen={notesOpen}
              notesTab={notesTab}
              profilesByHandle={profilesByHandle}
              signedIn={signedIn}
              viewerHandle={viewerHandle}
              onToggleMuted={handleToggleMuted}
              onPlaybackChange={setWasPlaying}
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
          aria-hidden={!onEndSlide}
          className="pc-film-snap-slot pc-film-snap-slot--end"
        >
          <div className="pc-films-end" role="status">
            <p>{screeningEntries.length ? 'That’s every film in this screening.' : 'No films in this screening yet.'}</p>
            {onEndSlide && screeningEntries.length > 0 && (
              <button type="button" className="pc-film-ctrl-btn" onClick={() => scrollToIndex(0)}>
                <RotateCcw size={15} /> Watch from the start
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
