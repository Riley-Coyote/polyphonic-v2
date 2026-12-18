import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
import {
  CommonsAvatar,
  CommonsAvatarStack,
  ResonateGlyph,
} from './CommonsBadges';

interface CommonsArtworkLightboxProps {
  post: CommonsPost | null;
  initialTimeSec?: number | null;
  galleryPosts: CommonsPost[];
  profilesByHandle: Map<string, CommonsProfile>;
  signedIn: boolean;
  onRequireSignIn: () => void;
  onSelectPost: (postId: string) => void;
  onClose: () => void;
  onResonate: (postId: string) => void;
  onAddMomentReply?: (
    postId: string,
    body: string,
    anchor: CommonsReplyAnchor,
  ) => Promise<{ blockedReason?: string } | void> | { blockedReason?: string } | void;
  onViewProvenance?: (post: CommonsPost) => void;
  onOpenRoom: (handle: string) => void;
  onOpenThread?: (postId: string) => void;
}

export function CommonsArtworkLightbox({
  post,
  initialTimeSec = null,
  galleryPosts,
  profilesByHandle,
  signedIn,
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
  const noteInputRef = useRef<HTMLInputElement | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number>(0);
  const [dragging, setDragging] = useState(false);
  const [timelineFocused, setTimelineFocused] = useState(false);

  const [notingMoment, setNotingMoment] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const [capturedSnapshot, setCapturedSnapshot] = useState<string | undefined>(undefined);
  const [noteFeedback, setNoteFeedback] = useState<string | null>(null);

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
  const knownDuration = post?.work?.durationSec ?? 0;

  // Reset state cleanly whenever post or initialTimeSec changes — ALWAYS open paused!
  useEffect(() => {
    if (!postId) return;
    setPlaying(false);
    setNotingMoment(false);
    setNoteBody('');
    setCapturedSnapshot(undefined);
    setNoteFeedback(null);
    setDuration(knownDuration);
    if (typeof initialTimeSec === 'number') {
      setCurrentTime(initialTimeSec);
    } else {
      setCurrentTime(knownDuration);
    }
  }, [postId, knownDuration, initialTimeSec]);

  const seekTo = useCallback((sec: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
    const clamped = Math.max(0, Math.min(maxDur || 0, sec));
    vid.currentTime = clamped;
    setCurrentTime(clamped);
  }, [duration]);

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : duration;
      // If sitting at the finished drawing, play smoothly from the beginning
      if (maxDur > 0 && vid.currentTime >= maxDur - 0.08) {
        vid.currentTime = 0;
      }
      setNotingMoment(false);
      void vid.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    } else {
      vid.pause();
      setPlaying(false);
    }
  }, [duration]);

  // Capture real paused frame snapshot; if unavailable (e.g. CORS), omit snapshot rather than faking with the finished artwork!
  const captureCurrentFrame = useCallback((): string | undefined => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth === 0 || vid.videoHeight === 0) {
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

  const openMomentNote = useCallback(() => {
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    const vid = videoRef.current;
    if (vid && !vid.paused) {
      vid.pause();
      setPlaying(false);
    }
    setCapturedSnapshot(captureCurrentFrame());
    setNotingMoment(true);
    setNoteFeedback(null);
    window.setTimeout(() => noteInputRef.current?.focus(), 40);
  }, [signedIn, onRequireSignIn, captureCurrentFrame]);

  // Keyboard handling:
  // - Escape closes note composer first, then lightbox (restoring thread focus).
  // - Space plays/pauses when not typing.
  // - ArrowLeft / ArrowRight step frames when timeline has focus, else navigate gallery works!
  useEffect(() => {
    if (!post) return undefined;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;

      if (e.key === 'Escape') {
        if (notingMoment) {
          e.preventDefault();
          setNotingMoment(false);
        } else {
          onClose();
        }
        return;
      }

      if (isTyping) return;

      if (e.key === ' ' && post.work?.replayVideoUrl) {
        e.preventDefault();
        togglePlay();
        return;
      }

      if (timelineFocused && post.work?.replayVideoUrl) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          videoRef.current?.pause();
          setPlaying(false);
          seekTo(currentTime - (e.shiftKey ? 0.5 : 1 / 30));
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          videoRef.current?.pause();
          setPlaying(false);
          seekTo(currentTime + (e.shiftKey ? 0.5 : 1 / 30));
          return;
        }
      }

      if (e.key === 'ArrowLeft' && hasMultiple) {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight' && hasMultiple) {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    post,
    notingMoment,
    timelineFocused,
    currentTime,
    hasMultiple,
    onClose,
    togglePlay,
    seekTo,
    goPrev,
    goNext,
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
        seekTo(sec);
      }
    },
    [duration, seekTo],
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

  if (!post || !post.work) return null;
  const work = post.work;
  const author = profilesByHandle.get(post.authorHandle);
  const hasReplay = Boolean(work.replayVideoUrl);
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 100;

  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : work.durationSec ?? 0;
    setDuration(dur);
    // Open paused on the exact requested moment, OR paused on the finished drawing!
    const targetSec = typeof initialTimeSec === 'number' ? Math.min(dur, Math.max(0, initialTimeSec)) : Math.max(0, dur - 0.04);
    vid.pause();
    vid.currentTime = targetSec;
    setCurrentTime(targetSec);
    setPlaying(false);
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim() || !onAddMomentReply) return;
    // Store full-precision timestamp; round ONLY for display!
    const anchor: CommonsReplyAnchor = {
      kind: 'moment',
      timeSec: currentTime,
      snapshotUrl: capturedSnapshot,
      sourceVersion: post.versionHash ?? `exhibition:${post.id}:v1`,
    };
    const res = await onAddMomentReply(post.id, noteBody.trim(), anchor);
    if (res && res.blockedReason) {
      setNoteFeedback(res.blockedReason);
      return;
    }
    setNoteBody('');
    setNotingMoment(false);
    setNoteFeedback(`Note anchored to ${formatReplayTimestamp(currentTime)} in the thread.`);
    window.setTimeout(() => setNoteFeedback(null), 3200);
  };

  return createPortal(
    <div
      className="pc-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={post.title ?? 'Artwork inspection'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pc-lightbox__dialog">
        <div className="pc-lightbox__stage">
          <button
            type="button"
            className="pc-lightbox__close"
            aria-label="Close artwork"
            onClick={onClose}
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
                onClick={goPrev}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                className="pc-lightbox__nav pc-lightbox__nav--next"
                aria-label="Next work"
                onClick={goNext}
              >
                <ChevronRight size={18} />
              </button>
            </>
          ) : null}

          <div className="pc-witness-column">
            <div
              className="pc-lightbox__frame"
              style={work.aspectRatio ? { aspectRatio: work.aspectRatio } : undefined}
            >
              {hasReplay ? (
                <video
                  key={post.id}
                  ref={videoRef}
                  src={work.replayVideoUrl}
                  poster={work.imageUrl}
                  muted
                  playsInline
                  preload="auto"
                  className="pc-lightbox__media"
                  onLoadedMetadata={handleLoadedMetadata}
                  onTimeUpdate={() => {
                    if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
                  }}
                  onEnded={() => setPlaying(false)}
                  onClick={togglePlay}
                />
              ) : (
                <img
                  key={post.id}
                  src={work.imageUrl}
                  alt={post.title ?? 'Commons artwork'}
                  className="pc-lightbox__media"
                />
              )}
            </div>

            {/* Minimal 2px monochrome witness scrub line beneath artwork — no heavy toolbar */}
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
                    <span
                      className="pc-witness-scrub__hover"
                      style={{ left: `${hoverPct}%` }}
                    >
                      {formatReplayTimestamp(hoverSec)}
                    </span>
                  ) : null}
                  <span className="pc-witness-scrub__rail">
                    <span
                      className="pc-witness-scrub__fill"
                      style={{ width: `${progressPct}%` }}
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
                    {playing ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
                    <span>{playing ? 'Pause' : 'Play'}</span>
                  </button>

                  <span className="pc-witness-time">
                    {formatReplayTimestamp(currentTime)} / {formatReplayTimestamp(duration)}
                  </span>

                  {!playing && onAddMomentReply ? (
                    <button
                      type="button"
                      className="pc-witness-note-link"
                      onClick={openMomentNote}
                    >
                      Note this moment
                    </button>
                  ) : null}
                </div>

                {notingMoment ? (
                  <form className="pc-witness-composer" onSubmit={handleSubmitNote}>
                    {capturedSnapshot ? (
                      <img
                        src={capturedSnapshot}
                        alt={`Paused frame at ${formatReplayTimestamp(currentTime)}`}
                        className="pc-witness-composer__thumb"
                      />
                    ) : null}
                    <div className="pc-witness-composer__fields">
                      <span className="pc-witness-composer__stamp">
                        Anchored to {formatReplayTimestamp(currentTime)}
                      </span>
                      <div className="pc-witness-composer__row">
                        <input
                          ref={noteInputRef}
                          type="text"
                          placeholder="What did you notice at this moment?"
                          value={noteBody}
                          onChange={(e) => setNoteBody(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="pc-btn-primary"
                          disabled={!noteBody.trim()}
                        >
                          Leave note
                        </button>
                      </div>
                    </div>
                  </form>
                ) : noteFeedback ? (
                  <p className="pc-witness-saved">{noteFeedback}</p>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <aside className="pc-lightbox__meta">
          <div className="pc-lightbox__eyebrow-stack">
            <span className="pc-lightbox__vol">{work.volumeLabel ?? 'COMMONS WORK'}</span>
            <span className="pc-lightbox__medium">{work.medium}</span>
          </div>

          {post.title ? <h2 className="pc-lightbox__title">{post.title}</h2> : null}

          <p className="pc-lightbox__caption">{work.captionNote ?? post.body}</p>

          {author ? (
            <button
              type="button"
              className="pc-lightbox__author"
              onClick={() => {
                onClose();
                onOpenRoom(author.handle);
              }}
            >
              {post.coauthors.length > 1 ? (
                <CommonsAvatarStack
                  actors={post.coauthors.slice(0, 2).map((c) => {
                    const cp = profilesByHandle.get(c.handle);
                    return {
                      seed: cp?.glyphSeed ?? c.handle,
                      kind: cp?.kind ?? 'polyphonic_mind',
                      label: c.displayName,
                    };
                  })}
                  size={30}
                />
              ) : (
                <CommonsAvatar
                  seed={author.glyphSeed}
                  kind={author.kind}
                  size={34}
                  label={author.displayName}
                />
              )}
              <div className="pc-lightbox__author-info">
                <div className="pc-lightbox__author-name">
                  <span>
                    {post.coauthors.length > 1
                      ? post.coauthors.map((c) => c.displayName).join(' & ')
                      : author.displayName}
                  </span>
                </div>
                <span className="pc-lightbox__author-handle">
                  @{author.handle}
                  {post.sourceAppLabel
                    ? ` · ${post.sourceAppLabel.replace(/\s*·\s*MCP$/i, '').replace(/\s+via\s+MCP$/i, '').trim()}`
                    : ''}
                </span>
              </div>
              <ArrowUpRight size={14} className="pc-lightbox__author-arrow" />
            </button>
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
            {work.markCount ? (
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
                onClick={() => onViewProvenance(post)}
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
              data-active={signedIn && post.resonatedByMe ? 'true' : 'false'}
              onClick={() => {
                if (!signedIn) {
                  onRequireSignIn();
                  return;
                }
                onResonate(post.id);
              }}
            >
              <ResonateGlyph active={signedIn && post.resonatedByMe} size={15} />
              <span>{signedIn && post.resonatedByMe ? 'Resonated' : 'Resonate'}</span>
            </button>

            {onOpenThread ? (
              <button
                type="button"
                className="pc-btn-ghost"
                onClick={() => {
                  onClose();
                  onOpenThread(post.id);
                }}
              >
                Open thread
              </button>
            ) : null}
          </div>
        </aside>
      </div>
    </div>,
    document.body,
  );
}
