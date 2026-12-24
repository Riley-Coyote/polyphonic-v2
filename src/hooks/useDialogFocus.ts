import { RefObject, useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** LIFO stack of currently active dialog focus traps so stacked Escape/Tab only hits the topmost dialog. */
const activeDialogStack: symbol[] = [];

function isVisible(el: HTMLElement): boolean {
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
  if (el.closest('[inert], [aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((el) => isVisible(el) && !el.hasAttribute('disabled'));
}

interface Options {
  active: boolean;
  containerRef: RefObject<HTMLElement>;
  initialFocusRef?: RefObject<HTMLElement>;
  onEscape?: () => void;
  trapFocus?: boolean;
  restoreFocus?: boolean;
}

export function useDialogFocus({
  active,
  containerRef,
  initialFocusRef,
  onEscape,
  trapFocus = true,
  restoreFocus = true,
}: Options) {
  const onEscapeRef = useRef(onEscape);
  const initialFocusRefHolder = useRef(initialFocusRef);
  const trapFocusRef = useRef(trapFocus);
  const restoreFocusRef = useRef(restoreFocus);

  // Keep latest callbacks and flags in refs so unstable inline closures never
  // tear down the focus trap, yank focus mid-typing, or overwrite previouslyFocused.
  onEscapeRef.current = onEscape;
  initialFocusRefHolder.current = initialFocusRef;
  trapFocusRef.current = trapFocus;
  restoreFocusRef.current = restoreFocus;

  useEffect(() => {
    if (!active || typeof document === 'undefined') return undefined;

    const token = Symbol('dialog-focus');
    activeDialogStack.push(token);

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    const frame = window.requestAnimationFrame(() => {
      if (activeDialogStack[activeDialogStack.length - 1] !== token) return;
      const container = containerRef.current;
      if (!container) return;
      if (document.activeElement && container.contains(document.activeElement)) return;
      const target = initialFocusRefHolder.current?.current ?? getFocusable(container)[0] ?? container;
      target.focus({ preventScroll: true });
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (activeDialogStack[activeDialogStack.length - 1] !== token) return;
      const container = containerRef.current;
      if (!container) return;

      if (e.key === 'Escape' && onEscapeRef.current) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        onEscapeRef.current();
        return;
      }

      if (!trapFocusRef.current || e.key !== 'Tab') return;

      const focusable = getFocusable(container);
      if (focusable.length === 0) {
        e.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;

      if (!current || !container.contains(current)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }

      if (e.shiftKey && current === first) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown, true);
      const idx = activeDialogStack.lastIndexOf(token);
      if (idx !== -1) activeDialogStack.splice(idx, 1);
      if (restoreFocusRef.current && previouslyFocused?.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [active, containerRef]);
}
