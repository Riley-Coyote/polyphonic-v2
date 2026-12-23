import { useEffect, useRef, useState, type RefObject } from 'react';

type FrameRingSubscriber = {
  holder: RefObject<HTMLElement | null>;
  setRing: (active: boolean) => void;
};

const subscribers = new Set<FrameRingSubscriber>();
let tabbed = -Infinity;
let listening = false;

function handleKeyDown(e: KeyboardEvent) {
  if (e.key === 'Tab') tabbed = e.timeStamp;
}

function handleBlur(e: FocusEvent) {
  if (e.target !== window) return;
  const active = document.activeElement;
  const recentTab = e.timeStamp - tabbed < 400;
  for (const sub of subscribers) {
    sub.setRing(
      active instanceof HTMLIFrameElement && Boolean(sub.holder.current?.contains(active)) && recentTab,
    );
  }
}

function handleFocus(e: FocusEvent) {
  if (e.target !== window) return;
  for (const sub of subscribers) {
    sub.setRing(false);
  }
}

function attachSharedListeners() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('keydown', handleKeyDown, true);
  window.addEventListener('blur', handleBlur, true);
  window.addEventListener('focus', handleFocus, true);
}

function detachSharedListeners() {
  if (!listening || typeof window === 'undefined') return;
  listening = false;
  window.removeEventListener('keydown', handleKeyDown, true);
  window.removeEventListener('blur', handleBlur, true);
  window.removeEventListener('focus', handleFocus, true);
}

/** A live frame's own document holds its focus, out of this page's reach, so the ring is drawn on the
 *  element that holds the frame: from when Tab carries focus into the frame until focus comes back out. */
export function useFrameRing<T extends HTMLElement>() {
  const holder = useRef<T>(null);
  const [ring, setRing] = useState(false);
  useEffect(() => {
    const sub: FrameRingSubscriber = { holder, setRing };
    subscribers.add(sub);
    if (subscribers.size === 1) attachSharedListeners();
    return () => {
      subscribers.delete(sub);
      if (subscribers.size === 0) detachSharedListeners();
    };
  }, []);
  return [holder, ring] as const;
}
