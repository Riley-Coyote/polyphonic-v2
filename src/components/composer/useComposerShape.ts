import { useEffect, useRef, useState, type RefObject } from 'react';

let measureCanvas: HTMLCanvasElement | null = null;

function measureSingleLineWidth(text: string, style: CSSStyleDeclaration): number {
  if (typeof document === 'undefined') return 0;
  measureCanvas ??= document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  if (!ctx) return 0;
  const font = `${style.fontWeight || '400'} ${style.fontSize || '16px'} ${style.fontFamily || 'Inter, sans-serif'}`;
  ctx.font = font;
  const base = ctx.measureText(text).width;
  const tracking = Number.parseFloat(style.letterSpacing);
  const extra = Number.isFinite(tracking) && text.length > 1 ? tracking * (text.length - 1) : 0;
  return base + extra;
}

export interface ComposerShapeState {
  /** True when the draft exceeds one capsule line and expands to the 2-row grid. */
  open: boolean;
  /** True when the expanded textarea is scrolled past its top edge (activates 1rem top fade mask). */
  scrolled: boolean;
}

/**
 * The composer's two shapes under the desktop frame (ported from beta.14 `useComposerShape.ts`):
 * - Single line: 46px capsule — `"add field send"`.
 * - Multi-line: 2-row open shape — `"field field field" / "add . send"`.
 *
 * Hysteresis: while in the capsule shape we record the narrower single-line inner width
 * (`capsuleLine`). Once open, the composer stays open until the text fits back inside
 * `capsuleLine - 2px`, so nothing flickers at the wrapping threshold.
 */
export function useComposerShape(
  enabled: boolean,
  value: string,
  textareaRef: RefObject<HTMLTextAreaElement | null>,
): ComposerShapeState {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const openRef = useRef(false);
  const scrolledRef = useRef(false);
  const capsuleLineRef = useRef(0);
  const openWidthDeltaRef = useRef(0);
  const lastOpenInnerWidthRef = useRef(0);
  const scheduleRef = useRef<() => void>(() => {});

  // Set up ResizeObserver + scroll listener ONCE per textarea mount (never per keystroke).
  useEffect(() => {
    if (!enabled) {
      scheduleRef.current = () => {};
      if (openRef.current) {
        openRef.current = false;
        setOpen(false);
      }
      if (scrolledRef.current) {
        scrolledRef.current = false;
        setScrolled(false);
      }
      return;
    }

    const ta = textareaRef.current;
    if (!ta) return;

    let frame = 0;
    const measure = () => {
      frame = 0;
      const el = textareaRef.current;
      if (!el) return;

      const style = getComputedStyle(el);
      const padLeft = Number.parseFloat(style.paddingLeft) || 0;
      const padRight = Number.parseFloat(style.paddingRight) || 0;
      const padTop = Number.parseFloat(style.paddingTop) || 0;
      const padBottom = Number.parseFloat(style.paddingBottom) || 0;
      const innerWidth = Math.max(0, el.clientWidth - padLeft - padRight);

      // Capture the capsule's narrower text line width whenever resting in 1-line mode;
      // when already open and container resizes, keep capsuleLineRef synced via observed delta.
      if (!openRef.current && innerWidth > 0) {
        capsuleLineRef.current = innerWidth;
        lastOpenInnerWidthRef.current = 0;
      } else if (openRef.current && innerWidth > 0) {
        if (lastOpenInnerWidthRef.current === 0 && capsuleLineRef.current > 0) {
          openWidthDeltaRef.current = Math.max(0, innerWidth - capsuleLineRef.current);
          lastOpenInnerWidthRef.current = innerWidth;
        } else if (innerWidth !== lastOpenInnerWidthRef.current) {
          lastOpenInnerWidthRef.current = innerWidth;
          capsuleLineRef.current = Math.max(0, innerWidth - openWidthDeltaRef.current);
        }
      }

      const raw = el.value;
      let nextOpen = false;
      if (raw.length > 0) {
        if (raw.includes('\n')) {
          nextOpen = true;
        } else {
          const fontSize = Number.parseFloat(style.fontSize) || 16;
          const parsedLine = Number.parseFloat(style.lineHeight);
          const leading = Number.isFinite(parsedLine) ? parsedLine : fontSize * 1.68;
          const contentHeight = el.scrollHeight - padTop - padBottom;
          const lines = leading > 0 ? Math.round(contentHeight / leading) : 1;

          if (lines > 1) {
            nextOpen = true;
          } else if (openRef.current && capsuleLineRef.current > 0) {
            // Stay open until single-line text fits inside the narrower capsule width (-2px).
            const textWidth = measureSingleLineWidth(raw, style);
            nextOpen = textWidth > capsuleLineRef.current - 2;
          } else if (!openRef.current && innerWidth > 0) {
            const textWidth = measureSingleLineWidth(raw, style);
            if (textWidth > innerWidth - 2) {
              nextOpen = true;
            }
          }
        }
      }

      if (nextOpen !== openRef.current) {
        openRef.current = nextOpen;
        setOpen(nextOpen);
      }

      const nextScrolled = nextOpen && el.scrollTop > 1;
      if (nextScrolled !== scrolledRef.current) {
        scrolledRef.current = nextScrolled;
        setScrolled(nextScrolled);
      }
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    scheduleRef.current = schedule;

    const onScroll = () => {
      const el = textareaRef.current;
      if (!el) return;
      const nextScrolled = openRef.current && el.scrollTop > 1;
      if (nextScrolled !== scrolledRef.current) {
        scrolledRef.current = nextScrolled;
        setScrolled(nextScrolled);
      }
    };

    const ro = new ResizeObserver(schedule);
    ro.observe(ta);
    ta.addEventListener('scroll', onScroll, { passive: true });
    schedule();

    return () => {
      scheduleRef.current = () => {};
      cancelAnimationFrame(frame);
      ro.disconnect();
      ta.removeEventListener('scroll', onScroll);
    };
  }, [enabled, textareaRef]);

  // Re-measure on value updates using the already-mounted observer & RAF scheduler.
  useEffect(() => {
    if (!enabled) return;
    scheduleRef.current();
  }, [enabled, value]);

  return { open, scrolled };
}
