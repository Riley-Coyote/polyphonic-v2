import { useEffect, useRef, useState } from 'react';

/** A live frame's own document holds its focus, out of this page's reach, so the ring is drawn on the
 *  element that holds the frame: from when Tab carries focus into the frame until focus comes back out. */
export function useFrameRing<T extends HTMLElement>() {
  const holder = useRef<T>(null);
  const [ring, setRing] = useState(false);
  useEffect(() => {
    let tabbed = -Infinity;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Tab') tabbed = e.timeStamp;
    };
    const left = (e: FocusEvent) => {
      if (e.target !== window) return;
      const active = document.activeElement;
      setRing(
        active instanceof HTMLIFrameElement && Boolean(holder.current?.contains(active)) && e.timeStamp - tabbed < 400,
      );
    };
    const back = (e: FocusEvent) => {
      if (e.target === window) setRing(false);
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', left, true);
    window.addEventListener('focus', back, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', left, true);
      window.removeEventListener('focus', back, true);
    };
  }, []);
  return [holder, ring] as const;
}
