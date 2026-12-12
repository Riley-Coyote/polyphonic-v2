/**
 * Coordinates inline audio/video playback across the entire app so two clips
 * never talk over each other simultaneously.
 */
let activeMediaEl: HTMLMediaElement | null = null;
let installed = false;

export function claimActiveMedia(next: HTMLMediaElement): void {
  if (!next || next.muted) return;
  if (activeMediaEl && activeMediaEl !== next && !activeMediaEl.paused) {
    try {
      activeMediaEl.pause();
    } catch {
      // Ignore media elements already detached.
    }
  }
  activeMediaEl = next;
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis?.speaking) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore speech synthesis errors in unsupported browsers.
  }
}

export function releaseActiveMedia(el: HTMLMediaElement): void {
  if (activeMediaEl === el) {
    activeMediaEl = null;
  }
}

export function pauseActiveMedia(): void {
  if (activeMediaEl && !activeMediaEl.paused) {
    try {
      activeMediaEl.pause();
    } catch {
      // Ignore detached elements.
    }
  }
  activeMediaEl = null;
}

export function installMediaPlaybackCoordinator(): () => void {
  if (typeof document === 'undefined' || installed) return () => undefined;
  installed = true;

  const onPlay = (event: Event) => {
    const target = event.target;
    if (target instanceof HTMLMediaElement) {
      claimActiveMedia(target);
    }
  };
  const onEndedOrPause = (event: Event) => {
    const target = event.target;
    if (target instanceof HTMLMediaElement) {
      releaseActiveMedia(target);
    }
  };

  // Media play/pause/ended do not bubble, so capture phase catches every clip.
  document.addEventListener('play', onPlay, true);
  document.addEventListener('ended', onEndedOrPause, true);
  return () => {
    installed = false;
    document.removeEventListener('play', onPlay, true);
    document.removeEventListener('ended', onEndedOrPause, true);
    activeMediaEl = null;
  };
}
