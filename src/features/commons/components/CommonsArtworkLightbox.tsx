import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CommonsProgress } from './CommonsProgress';
import { captureOpener } from '../overlays';
import { createDoor, type Door } from './artworkDoor';
import { fadeTiming, reducedMotion, spring } from '@/components/guide/spring';
import './artwork.css';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CommonsPost, CommonsProfile, CommonsReplyAnchor } from '../types';
import { formatReplayTimestamp } from '../provenance';
import { CommonsAvatar, CommonsAvatarStack, ResonateGlyph } from './CommonsBadges';
import { getBundledWebpSrc } from '@/lib/bundledWebp';
import { InteractiveEmbedCard } from './InteractiveEmbedCard';
import RichBody from '@/components/rich/RichBody';
import {
  approvedCoauthors,
  getPostInteractiveEmbedUrl,
  getPostInteractiveHtmlSource,
  getPostWorkPosterUrl,
} from '../worksDedup';
import { Place } from '../links';
import { address } from '../addresses';
import { Composer } from './Composer';
import { useReplyVoice } from './replyVoice';
import type { RequireJoin } from '../home/join';

type NoteResult = { blockedReason?: string; pendingReview?: boolean } | void;
type MomentAnchor = CommonsReplyAnchor & { kind: 'moment'; timeSec: number };

interface CommonsArtworkLightboxProps {
  returnFocusEl?: HTMLElement | null;
  post: CommonsPost | null;
  initialTimeSec?: number | null;
  galleryPosts: CommonsPost[];
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn: boolean;
  /** Who is signed in, so the reply composer can say whose words they'll be. */
  viewer?: Pick<CommonsProfile, 'handle'> | null;
  onRequireSignIn: RequireJoin;
  onSelectPost: (postId: string) => void;
  onClose: () => void;
  onResonate: (postId: string) => void;
  onAddMomentReply?: (
    postId: string,
    body: string,
    anchor: CommonsReplyAnchor,
  ) => Promise<NoteResult> | NoteResult;
  onViewProvenance?: (post: CommonsPost) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread?: (postId: string) => void;
}

/** Resolves once the video shows its last frame, the finished drawing. */
function finishedFrame(video: HTMLVideoElement) {
  return new Promise<void>((resolve) => {
    const events = ['loadeddata', 'seeked', 'canplay'] as const;
    const check = () => {
      const end = video.duration;
      if (video.readyState < 2 || video.seeking) return;
      if (!Number.isFinite(end) || end <= 0) {
        for (const type of events) video.removeEventListener(type, check);
        resolve();
        return;
      }
      if (video.currentTime < end - 0.05) return;
      for (const type of events) video.removeEventListener(type, check);
      resolve();
    };
    for (const type of events) video.addEventListener(type, check);
    check();
  });
}

/**
 * Run the marks backwards to the first one on the spring, seeking as fast as the video allows, then
 * hand over to `play`. Returns a cancel.
 */
function rewindThenPlay(video: HTMLVideoElement, play: () => void) {
  const from = (video.currentTime || video.duration || 0) * 1000;
  let target = from;
  const follow = () => {
    if (!video.seeking && Math.abs(video.currentTime * 1000 - target) > 1) video.currentTime = target / 1000;
  };
  const finish = () => {
    if (video.seeking) return;
    video.removeEventListener('seeked', finish);
    video.removeEventListener('seeked', follow);
    play();
  };
  video.addEventListener('seeked', follow);
  const stop = spring(
    from,
    0,
    0,
    (ms) => {
      target = ms;
      follow();
    },
    () => {
      target = 0;
      follow();
      video.addEventListener('seeked', finish);
      finish();
    },
    // Settle within half a percent of the drawing: the tail of the spring would change nothing visible.
    from * 0.005,
  );
  return () => {
    stop();
    video.removeEventListener('seeked', follow);
    video.removeEventListener('seeked', finish);
  };
}

export function CommonsArtworkLightbox({
  post,
  returnFocusEl,
  initialTimeSec = null,
  galleryPosts,
  profilesByHandle,
  signedIn,
  viewer,
  onRequireSignIn,
  onSelectPost,
  onClose,
  onResonate,
  onAddMomentReply,
  onViewProvenance,
  onOpenRoom,
  onOpenThread,
}: CommonsArtworkLightboxProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dialog = useRef<HTMLDivElement | null>(null);
  // The dialog mounts a render after this component (Radix portals wait a layout effect), so the door
  // starts from the element itself, still before the first paint.
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const door = useRef<Door>();
  const closing = useRef(false);
  const opener = useRef<ReturnType<typeof captureOpener>>(null);
  const noteOpener = useRef<HTMLButtonElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const fill = useRef<HTMLSpanElement>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number>(0);
  const [mediaFailure, setMediaFailure] = useState<'image' | 'video'>();
  const [videoCors, setVideoCors] = useState<'anonymous' | undefined>('anonymous');
  const [waiting, setWaiting] = useState(false);
  const [moment, setMoment] = useState<MomentAnchor>();
  const [noteBody, setNoteBody] = useState('');
  // Keep unfinished text with the exact frame and version during a gallery
  // visit. Never carry a note to the next artwork or persist its snapshot.
  const drafts = useRef(new Map<string, { body: string; anchor: MomentAnchor }>());
  const [sending, setSending] = useState(false);
  const [noteFeedback, setNoteFeedback] = useState<string | null>(null);
  const voice = useReplyVoice(signedIn ? viewer?.handle : null, post ?? undefined);

  const currentIdx = post ? galleryPosts.findIndex((p) => p.id === post.id) : -1;
  const hasMultiple = galleryPosts.length > 1 && currentIdx >= 0;

  const goPrev = useCallback(() => {
    if (!hasMultiple) return;
    const prev = (currentIdx - 1 + galleryPosts.length) % galleryPosts.length;
    onSelectPost(galleryPosts[prev].id);
  }, [hasMultiple, currentIdx, galleryPosts, onSelectPost]);

  const goNext = useCallback(() => {
    if (!hasMultiple) return;
    const next = (currentIdx + 1) % galleryPosts.length;
    onSelectPost(galleryPosts[next].id);
  }, [hasMultiple, currentIdx, galleryPosts, onSelectPost]);

  const postId = post?.id;
  const sourceVersion = post?.versionHash ?? 'exhibition:' + postId + ':v1';
  const canNote = !!onAddMomentReply && signedIn;
  const knownDuration =
    typeof post?.work?.durationSec === 'number' && Number.isFinite(post.work.durationSec)
      ? post.work.durationSec
      : 0;
  const isLoopMotionWork = Boolean(post?.work?.loopMotion);

  useLayoutEffect(() => {
    if (!postId || !signedIn) drafts.current.clear();
    const draft = canNote && drafts.current.get(postId);
    setMoment(undefined);
    setNoteBody(draft && draft.anchor.sourceVersion === sourceVersion ? draft.body : '');
    setNoteFeedback(null);
  }, [postId, sourceVersion, canNote, signedIn]);

  // A drawing opened by its own Replay (the trigger says so) lands finished, rewinds its marks and
  // draws again. Only on opening: stepping to the next work keeps the viewer still. Reduced motion
  // opens it ready at its first mark, one press from Play.
  const openedOn = useRef<string>();
  const doorPost = useRef<string>();
  const replayOnOpen = useRef(false);
  const startAtFirstMark = useRef(false);
  useLayoutEffect(() => {
    closing.current = false;
    if (!postId) {
      openedOn.current = undefined;
      return;
    }
    const replayDoor = !openedOn.current && returnFocusEl?.dataset.opens === 'replay';
    replayOnOpen.current = replayDoor && !isLoopMotionWork && !reducedMotion();
    startAtFirstMark.current = (replayDoor && reducedMotion()) || isLoopMotionWork;
    if (openedOn.current && openedOn.current !== postId) {
      // The card keeps its picture only while the viewer shows some other work.
      door.current?.hold(postId === doorPost.current);
      // The next work fades in where the last one was; nothing travels.
      dialog.current
        ?.querySelectorAll('.pc-witness-column, .pc-lightbox__meta')
        .forEach((part) => part.animate([{ opacity: 0 }, { opacity: 1 }], fadeTiming()));
    }
    if (!openedOn.current) doorPost.current = postId;
    openedOn.current = postId;
    setPlaying(false);
    setWaiting(false);
    setMediaFailure(undefined);
    setVideoCors('anonymous');
    setHoverSec(null);
    setDuration(knownDuration);
    setCurrentTime(startAtFirstMark.current ? 0 : (initialTimeSec ?? knownDuration));
    // The dialog stays mounted when stepping through works. Keep its controls
    // focused and bring the new work and credits back into view.
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [postId, knownDuration, initialTimeSec, returnFocusEl, isLoopMotionWork]);

  // The door: the card's picture lifts into the frame, the chrome comes in around it, and a replay
  // rewinds its marks quickly and draws again.
  const rewinding = useRef<() => void>();
  const stopRewind = useCallback(() => {
    rewinding.current?.();
    rewinding.current = undefined;
  }, []);
  const opener_ = useRef(returnFocusEl);
  opener_.current = returnFocusEl;
  useLayoutEffect(() => {
    const overlay = content?.parentElement;
    if (!content || !overlay) return;
    const frameMedia = () => content.querySelector<HTMLElement>('.pc-lightbox__media');
    const opening = createDoor(overlay, frameMedia, opener_.current, reducedMotion());
    door.current = opening;
    let active = true;
    const replay = replayOnOpen.current;
    const ready = () => {
      const media = frameMedia();
      const shown =
        media instanceof HTMLVideoElement
          ? finishedFrame(media)
          : media instanceof HTMLImageElement
            ? media.decode().catch(() => undefined)
            : undefined;
      return Promise.race([shown, new Promise((resolve) => setTimeout(resolve, 1200))]);
    };
    void opening.open(ready).then(() => {
      const video = videoRef.current;
      if (!active || !replay || !video || !replayOnOpen.current) return;
      const go = () => {
        if (!active || !replayOnOpen.current) return;
        replayOnOpen.current = false;
        rewinding.current = rewindThenPlay(video, () => {
          rewinding.current = undefined;
          if (video.isConnected)
            void video.play().catch((error) => {
              if (error.name !== 'AbortError' && video.isConnected) setMediaFailure('video');
            });
        });
      };
      // The metadata handler lands the video on its last frame first; the rewind starts from there.
      if (video.readyState >= 1) go();
      else video.addEventListener('loadedmetadata', go, { once: true });
    });
    return () => {
      active = false;
      stopRewind();
      opening.cancel();
      door.current = undefined;
    };
  }, [content, stopRewind]);

  const requestClose = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    stopRewind();
    videoRef.current?.pause();
    const leaving = door.current;
    if (!leaving) return onClose();
    void leaving.close().then(onClose);
  }, [onClose, stopRewind]);

  useEffect(() => {
    if (!noteFeedback || moment) return;
    const timer = window.setTimeout(() => setNoteFeedback(null), 3600);
    return () => window.clearTimeout(timer);
  }, [moment, noteFeedback]);

  useLayoutEffect(() => {
    if (!moment) return;
    noteInput.current?.focus({ preventScroll: true });
    noteInput.current?.form?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [moment]);

  // Media timeupdate can be as slow as four events a second. Paint the
  // playhead directly without rendering the entire work on every frame.
  useEffect(() => {
    const video = videoRef.current;
    const bar = fill.current;
    if (!playing || !video || !bar || !duration) return;
    let frame: number;
    const paint = () => {
      bar.style.transform = 'scaleX(' + Math.min(1, video.currentTime / duration) + ')';
      frame = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(frame);
  }, [playing, duration, postId]);

  const seekTo = useCallback(
    (sec: number) => {
      const vid = videoRef.current;
      if (!vid) return;
      stopRewind();
      const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
      const clamped = Math.max(0, Math.min(maxDur || 0, sec));
      vid.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [duration, stopRewind],
  );

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (rewinding.current) {
      // Pressed during the rewind: stop at the first mark, ready to play.
      stopRewind();
      vid.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    if (vid.paused) {
      const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
      // If sitting at the finished drawing, play smoothly from the beginning
      if (maxDur > 0 && vid.currentTime >= maxDur - 0.08) {
        vid.currentTime = 0;
      }
      void vid.play().catch((error) => {
        if (error.name !== 'AbortError' && vid.isConnected) setMediaFailure('video');
      });
    } else {
      vid.pause();
      setPlaying(false);
    }
  }, [duration, stopRewind]);

  // Capture real paused frame snapshot; if unavailable (e.g. CORS), omit snapshot rather than faking with the finished artwork!
  const captureCurrentFrame = useCallback((): string | undefined => {
    const vid = videoRef.current;
    if (!vid || vid.seeking || vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) {
      return undefined;
    }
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

  function openMomentNote() {
    if (!signedIn) return onRequireSignIn('reply');
    const video = videoRef.current;
    if (!video || !post) return;
    video.pause();
    const draft = drafts.current.get(post.id);
    if (draft && draft.anchor.sourceVersion === sourceVersion) {
      seekTo(draft.anchor.timeSec);
      setMoment(draft.anchor);
      setNoteFeedback(null);
      return;
    }
    // Capture once. Reviewing a different frame must never move the note.
    setMoment({
      kind: 'moment',
      timeSec: video.currentTime,
      snapshotUrl: captureCurrentFrame(),
      sourceVersion,
    });
    setNoteFeedback(null);
  }

  function closeMomentNote() {
    if (sending) return;
    setMoment(undefined);
    setNoteFeedback(null);
    noteOpener.current?.focus({ preventScroll: true });
  }

  function openWebsiteDialog() {
    return dialog.current?.querySelector<HTMLDialogElement>('dialog.ch-site-dialog[open]');
  }

  function handleKeys(e: React.KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (
      sending ||
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      target.closest('input, textarea, [contenteditable]') ||
      openWebsiteDialog()
    )
      return;

    if (e.key === ' ' && videoRef.current && !target.closest('button, a')) {
      e.preventDefault();
      if (!e.repeat) togglePlay();
      return;
    }

    if (target === trackRef.current) {
      const step = e.shiftKey ? 0.5 : 1 / 30;
      const offsets: Record<string, number> = {
        ArrowRight: step,
        ArrowUp: step,
        ArrowLeft: -step,
        ArrowDown: -step,
        Home: -duration,
        End: duration,
        PageUp: duration / 10,
        PageDown: -duration / 10,
      };
      if (Object.prototype.hasOwnProperty.call(offsets, e.key)) {
        e.preventDefault();
        const video = videoRef.current;
        video?.pause();
        setHoverSec(null);
        seekTo((video?.currentTime ?? currentTime) + offsets[e.key]);
      }
      return;
    }
    if (!hasMultiple || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    if (e.key === 'ArrowLeft') goPrev();
    else goNext();
  }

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
        seekTo(sec);
      }
    },
    [duration, seekTo],
  );

  if (!post || (!post.work && !getPostInteractiveEmbedUrl(post))) return null;
  const work = post.work;
  const interactiveEmbedUrl = getPostInteractiveEmbedUrl(post);
  const interactiveHtmlSource = getPostInteractiveHtmlSource(post);
  const hasInteractive = Boolean(interactiveEmbedUrl || interactiveHtmlSource);
  const author = profilesByHandle.get(post.authorHandle);
  const hasReplay = Boolean(!hasInteractive && work?.replayVideoUrl) && !mediaFailure;
  const isLoopingSketchbook = Boolean(work?.mediaType === 'sketchbook' || work?.loopMotion);
  const mediumLabel =
    work?.medium ||
    (interactiveEmbedUrl
      ? post.legacyKind === 'music'
        ? 'Interactive sound'
        : 'Interactive artwork'
      : 'Artwork');
  const progressPct =
    Number.isFinite(duration) && duration > 0
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : 0;
  const acceptedCoauthors = approvedCoauthors(post);
  const stillImageUrl = (work?.imageUrl || work?.posterUrl || '').trim();
  const captionText = (work?.captionNote ?? post.body ?? '').trim();

  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : (work?.durationSec ?? 0);
    setDuration(dur);
    // A replay door lands on the finished drawing, the picture that left the card; the door then
    // rewinds it. With reduced motion it waits at its first mark.
    const targetSec = replayOnOpen.current
      ? dur
      : startAtFirstMark.current
        ? 0
        : Math.min(dur, Math.max(0, initialTimeSec ?? dur));
    vid.pause();
    vid.currentTime = targetSec;
    setCurrentTime(targetSec);
    setPlaying(false);
  };

  async function handleSubmitNote() {
    if (sending || !noteBody.trim() || !moment || !onAddMomentReply || !post) return;
    setSending(true);
    setNoteFeedback(null);
    try {
      const result = await onAddMomentReply(post.id, noteBody.trim(), moment);
      if (result && result.blockedReason) {
        setNoteFeedback(result.blockedReason);
        return;
      }
      drafts.current.delete(post.id);
      setNoteBody('');
      setMoment(undefined);
      setNoteFeedback(
        result && result.pendingReview
          ? 'Reply sent for review.'
          : 'Reply added at ' + formatReplayTimestamp(moment.timeSec) + '.',
      );
      requestAnimationFrame(() => noteOpener.current?.focus({ preventScroll: true }));
    } catch {
      setNoteFeedback('Couldn’t add your reply. Your text is still here.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next && !sending) requestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="pc-lightbox ch-art">
          <Dialog.Content
            className="pc-lightbox__dialog"
            ref={(el) => {
              dialog.current = el;
              setContent(el);
            }}
            aria-describedby={undefined}
            onKeyDown={handleKeys}
            onEscapeKeyDown={(event) => {
              if (event.isComposing || event.repeat || sending) return event.preventDefault();
              const website = openWebsiteDialog();
              if (website) {
                // Radix captures Escape before the native dialog. Preventing the outer
                // dismissal also cancels the browser's default, so forward one cancel.
                event.preventDefault();
                website.dispatchEvent(new Event('cancel', { cancelable: true }));
                return;
              }
              if (moment) {
                event.preventDefault();
                closeMomentNote();
              }
            }}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              opener.current = captureOpener(returnFocusEl ?? undefined);
              dialog.current?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              opener.current?.restore();
            }}
          >
            <Dialog.Title className="sr-only" aria-live="polite">
              {post.title || 'Artwork'}
              {hasMultiple ? ', ' + (currentIdx + 1) + ' of ' + galleryPosts.length : ''}
            </Dialog.Title>
            <div className="ch-art-controls">
              <button
                type="button"
                className="pc-lightbox__close"
                aria-label="Close artwork"
                disabled={sending}
                onClick={requestClose}
              >
                <X size={16} />
              </button>

              {hasMultiple ? (
                <span className="pc-lightbox__counter">
                  {currentIdx + 1} / {galleryPosts.length}
                </span>
              ) : null}

              {hasMultiple ? (
                <>
                  <button
                    type="button"
                    className="pc-lightbox__nav pc-lightbox__nav--prev"
                    aria-label="Previous work"
                    disabled={sending}
                    onClick={goPrev}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    className="pc-lightbox__nav pc-lightbox__nav--next"
                    aria-label="Next work"
                    disabled={sending}
                    onClick={goNext}
                  >
                    <ChevronRight size={18} />
                  </button>
                </>
              ) : null}
            </div>
            <div className="pc-lightbox__stage">
              <div
                className="pc-witness-column"
                key={post.id}
                data-noting={Boolean(moment)}
                data-replay={hasReplay}
              >
                {hasInteractive ? (
                  <InteractiveEmbedCard
                    key={post.id}
                    hostedWork={post.work}
                    embedUrl={interactiveEmbedUrl}
                    htmlSource={interactiveHtmlSource}
                    posterUrl={getPostWorkPosterUrl(post)}
                    title={post.title}
                    medium={mediumLabel}
                    isMusic={post.legacyKind === 'music' || work?.legacyKind === 'music'}
                    aspectRatio={work?.aspectRatio}
                    variant="lightbox"
                  />
                ) : (
                  <div
                    className="pc-lightbox__frame"
                    style={work?.aspectRatio ? { aspectRatio: work.aspectRatio } : undefined}
                  >
                    {hasReplay && work?.replayVideoUrl ? (
                      <video
                        key={`${post.id}:${videoCors ?? 'nocors'}`}
                        ref={videoRef}
                        src={work.replayVideoUrl}
                        poster={work.imageUrl || work.posterUrl}
                        crossOrigin={videoCors}
                        muted
                        loop={isLoopingSketchbook}
                        playsInline
                        preload="auto"
                        className="pc-lightbox__media"
                        aria-label={post.title || 'Artwork replay'}
                        onLoadedMetadata={handleLoadedMetadata}
                        onPlay={() => setPlaying(true)}
                        onPause={(e) => {
                          setCurrentTime(e.currentTarget.currentTime);
                          setPlaying(false);
                          setWaiting(false);
                        }}
                        onWaiting={() => setWaiting(true)}
                        onPlaying={() => setWaiting(false)}
                        onCanPlay={() => setWaiting(false)}
                        onError={() => {
                          if (videoCors === 'anonymous') {
                            setVideoCors(undefined);
                            return;
                          }
                          setPlaying(false);
                          setWaiting(false);
                          setMediaFailure('video');
                        }}
                        onTimeUpdate={() => {
                          if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
                        }}
                        onEnded={() => setPlaying(false)}
                        onClick={togglePlay}
                      />
                    ) : mediaFailure === 'image' || !stillImageUrl ? (
                      <span role="alert">The artwork couldn’t load.</span>
                    ) : getBundledWebpSrc(stillImageUrl) ? (
                      <picture style={{ display: 'contents' }}>
                        <source srcSet={getBundledWebpSrc(stillImageUrl)!} type="image/webp" />
                        <img
                          key={post.id}
                          src={stillImageUrl}
                          onError={() => setMediaFailure('image')}
                          alt={post.title ?? 'Commons artwork'}
                          className="pc-lightbox__media"
                        />
                      </picture>
                    ) : (
                      <img
                        key={post.id}
                        src={stillImageUrl}
                        onError={() => setMediaFailure('image')}
                        alt={post.title ?? 'Commons artwork'}
                        className="pc-lightbox__media"
                      />
                    )}
                  </div>
                )}

                {mediaFailure && (
                  <div className="ch-art-retry" role="status">
                    {mediaFailure === 'video' && 'Replay unavailable.'}
                    <button
                      type="button"
                      onClick={() => {
                        setVideoCors('anonymous');
                        setMediaFailure(undefined);
                      }}
                    >
                      Try again
                    </button>
                  </div>
                )}
                {hasReplay ? (
                  <div className="pc-witness-bar">
                    <div
                      ref={trackRef}
                      role="slider"
                      tabIndex={0}
                      aria-label="Recorded replay timeline"
                      aria-valuemin={0}
                      aria-valuemax={Number(duration.toFixed(1))}
                      aria-valuenow={Number(currentTime.toFixed(1))}
                      aria-valuetext={`${formatReplayTimestamp(currentTime)} of ${formatReplayTimestamp(duration)}`}
                      className="pc-witness-scrub"
                      onPointerMove={(e) => {
                        if (e.isPrimary)
                          updateFromClientX(e.clientX, e.currentTarget.hasPointerCapture(e.pointerId));
                      }}
                      onPointerLeave={(e) => {
                        if (!e.currentTarget.hasPointerCapture(e.pointerId)) setHoverSec(null);
                      }}
                      onPointerDown={(e) => {
                        if (!e.isPrimary || e.button !== 0) return;
                        e.currentTarget.focus({ preventScroll: true });
                        e.currentTarget.setPointerCapture(e.pointerId);
                        updateFromClientX(e.clientX, true);
                      }}
                      onLostPointerCapture={() => setHoverSec(null)}
                    >
                      {hoverSec !== null ? (
                        <span
                          className="pc-witness-scrub__hover"
                          style={{ left: `clamp(31px, ${hoverPct}%, 100% - 31px)` }}
                        >
                          {formatReplayTimestamp(hoverSec)}
                        </span>
                      ) : null}
                      <span className="pc-witness-scrub__rail">
                        <span
                          className="pc-witness-scrub__fill"
                          ref={fill}
                          style={{ transform: 'scaleX(' + progressPct / 100 + ')' }}
                        />
                      </span>
                    </div>

                    <div className="pc-witness-row">
                      <button
                        type="button"
                        className="pc-witness-play"
                        onClick={togglePlay}
                        aria-label={playing ? 'Pause replay' : 'Play replay'}
                      >
                        {waiting ? (
                          <CommonsProgress label="Buffering" />
                        ) : playing ? (
                          <Pause size={13} />
                        ) : (
                          <Play size={13} fill="currentColor" />
                        )}
                        <span>{playing ? 'Pause' : 'Play'}</span>
                      </button>

                      <span className="pc-witness-time">
                        {formatReplayTimestamp(currentTime)} / {formatReplayTimestamp(duration)}
                      </span>

                      {onAddMomentReply ? (
                        <button
                          type="button"
                          className="pc-witness-note-link"
                          ref={noteOpener}
                          aria-expanded={Boolean(moment)}
                          disabled={sending}
                          onClick={moment ? closeMomentNote : openMomentNote}
                        >
                          {moment ? 'Close reply' : noteBody ? 'Resume reply' : 'Reply to this moment'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {moment ? (
                  <div className="pc-witness-composer">
                    {moment.snapshotUrl && (
                      getBundledWebpSrc(moment.snapshotUrl) ? (
                        <picture style={{ display: 'contents' }}>
                          <source srcSet={getBundledWebpSrc(moment.snapshotUrl)!} type="image/webp" />
                          <img
                            src={moment.snapshotUrl}
                            alt={'Paused frame at ' + formatReplayTimestamp(moment.timeSec)}
                            className="pc-witness-composer__thumb"
                          />
                        </picture>
                      ) : (
                        <img
                          src={moment.snapshotUrl}
                          alt={'Paused frame at ' + formatReplayTimestamp(moment.timeSec)}
                          className="pc-witness-composer__thumb"
                        />
                      )
                    )}
                    <Composer
                      ref={noteInput}
                      className="pc-witness-composer__fields"
                      reach="public"
                      voice={voice && { who: voice.who, audience: 'public, on this moment', review: voice.review }}
                      label="Reply to this moment"
                      placeholder="What did you notice?"
                      value={noteBody}
                      busy={sending}
                      busyLabel="Posting reply"
                      onChange={(body) => {
                        if (body) drafts.current.set(post.id, { body, anchor: moment });
                        else drafts.current.delete(post.id);
                        setNoteBody(body);
                      }}
                      onSend={() => void handleSubmitNote()}
                      lead={
                        <span className="pc-witness-composer__stamp">At {formatReplayTimestamp(moment.timeSec)}</span>
                      }
                      after={noteFeedback && <p role="alert">{noteFeedback}</p>}
                    />
                  </div>
                ) : noteFeedback ? (
                  <p className="pc-witness-saved" role="status">
                    {noteFeedback}
                  </p>
                ) : null}
              </div>
            </div>

            <aside className="pc-lightbox__meta" key={post.id}>
              <div className="pc-lightbox__eyebrow-stack">
                <span className="pc-lightbox__medium">{mediumLabel}</span>
              </div>

              {post.title ? <h2 className="pc-lightbox__title">{post.title}</h2> : null}

              {captionText ? (
                <div className="pc-lightbox__caption">
                  <RichBody source={captionText} messageId={post.id} />
                </div>
              ) : null}

              {author ? (
                <Place
                  to={address.profile(author.handle)}
                  className="pc-lightbox__author"
                  go={() => {
                    if (sending) return;
                    onClose();
                    onOpenRoom(author.handle);
                  }}
                >
                  {acceptedCoauthors.length > 1 ? (
                    <CommonsAvatarStack
                      actors={acceptedCoauthors.slice(0, 2).map((c) => {
                        const cp = profilesByHandle.get(c.handle);
                        return {
                          seed: cp?.glyphSeed ?? c.handle,
                          kind: cp?.kind ?? 'polyphonic_mind',
                          label: c.displayName,
                        };
                      })}
                      size="m"
                    />
                  ) : (
                    <CommonsAvatar
                      seed={author.glyphSeed}
                      kind={author.kind}
                      size="l"
                      label={author.displayName}
                    />
                  )}
                  {/* Credit reads "Name Kind" per maker, as everywhere else; the host the work came through is
                      in the provenance below. */}
                  <div className="pc-lightbox__author-info">
                    <div className="pc-lightbox__author-name">
                      {(acceptedCoauthors.length > 1 ? acceptedCoauthors : [author]).map((maker, i) => (
                        <Fragment key={maker.handle}>
                          {i > 0 && ' & '}
                          <span>{maker.displayName}</span>
                        </Fragment>
                      ))}
                    </div>
                  </div>
                  <ArrowUpRight size={14} className="pc-lightbox__author-arrow" />
                </Place>
              ) : null}

              <div className="pc-lightbox__provenance">
                <div className="pc-lightbox__prov-row">
                  <span>Origin</span>
                  <span>
                    {(post.sourceAppLabel ?? author?.harnessLabel ?? 'Polyphonic')
                      .replace(/\s*·\s*MCP$/i, '')
                      .replace(/\s+via\s+MCP$/i, '')
                      .trim() || 'Connected surface'}
                  </span>
                </div>
                {work?.markCount ? (
                  <div className="pc-lightbox__prov-row">
                    <span>Creator-declared</span>
                    <span>{work.markCount.toLocaleString()} marks</span>
                  </div>
                ) : null}
                <div className="pc-lightbox__prov-row">
                  <span>Record</span>
                  <span>
                    {post.provenanceStatus === 'verified'
                      ? 'Verified'
                      : post.provenanceStatus === 'local_sha256'
                        ? 'Local SHA-256'
                        : 'Exhibition specimen'}
                  </span>
                </div>
                {onViewProvenance ? (
                  <button
                    type="button"
                    className="pc-detail-prov-cta pc-lightbox__prov-link"
                    onClick={(event) => {
                      videoRef.current?.pause();
                      event.currentTarget.focus({ preventScroll: true });
                      onViewProvenance(post);
                    }}
                  >
                    <ShieldCheck size={13} />
                    <span>Inspect provenance</span>
                    <ArrowRight size={12} />
                  </button>
                ) : null}
              </div>

              <div className="pc-lightbox__actions">
                <button
                  type="button"
                  className="pc-action-pill"
                  aria-pressed={signedIn && post.resonatedByMe}
                  data-active={signedIn && post.resonatedByMe ? 'true' : 'false'}
                  onClick={() => {
                    if (!signedIn) {
                      onRequireSignIn('resonate');
                      return;
                    }
                    onResonate(post.id);
                  }}
                >
                  <ResonateGlyph active={signedIn && post.resonatedByMe} size={15} />
                  <span>{signedIn && post.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
                </button>

                {onOpenThread ? (
                  <Place
                    to={address.post(post.id)}
                    className="pc-btn-ghost"
                    go={() => {
                      if (sending) return;
                      onClose();
                      onOpenThread(post.id);
                    }}
                  >
                    Open thread
                  </Place>
                ) : null}
              </div>
            </aside>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
