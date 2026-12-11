import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type DrawerPlacement = 'right' | 'docked-right' | 'left-popover';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  width?: number;
  showEsc?: boolean;
  closeOnBackdropClick?: boolean;
  closeOnEsc?: boolean;
  /** When false, no backdrop element is rendered (drawer floats over the page without dimming/blurring it). */
  showBackdrop?: boolean;
  /** Presentation mode: Classic slide-over ('right'), non-modal docked card ('docked-right'), or bottom-left popover ('left-popover'). */
  placement?: DrawerPlacement;
  /** Element ID used to portal a docked companion card into the desktop shell row. */
  portalTargetId?: string;
  /** Selector whose clicks should not trigger outside-click dismissal (e.g. toggle triggers). */
  ignoreOutsideSelector?: string;
  children: React.ReactNode;
  ariaLabel?: string;
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** How long a closing drawer stays on screen to finish leaving (shell-drawers.css). */
const EXIT_MS = 220;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

interface DrawerView {
  placement: DrawerPlacement;
  children: React.ReactNode;
  width?: number;
  ariaLabel?: string;
}

export function Drawer({
  open,
  onClose,
  width,
  closeOnBackdropClick = true,
  closeOnEsc = true,
  showBackdrop = true,
  placement = 'right',
  portalTargetId,
  ignoreOutsideSelector,
  children,
  ariaLabel,
}: DrawerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  // A closing drawer stays on screen for EXIT_MS so it can leave the way it
  // came. The parent may already have moved on (a new placement, no content),
  // so the last open view is kept and shown while it leaves.
  const lastOpenView = useRef<DrawerView | null>(null);
  if (open) lastOpenView.current = { placement, children, width, ariaLabel };
  // Decided during render, so the very frame in which `open` turns false
  // already shows the drawer leaving; an effect would let one empty frame paint.
  const [prevOpen, setPrevOpen] = useState(open);
  const [leaving, setLeaving] = useState(false);
  if (open !== prevOpen) {
    setPrevOpen(open);
    setLeaving(!open && lastOpenView.current !== null && !prefersReducedMotion());
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  const view: DrawerView =
    !open && leaving && lastOpenView.current
      ? lastOpenView.current
      : { placement, children, width, ariaLabel };
  const [portalEl, setPortalEl] = useState<HTMLElement | null>(() => {
    if (typeof document === 'undefined' || placement !== 'docked-right' || !portalTargetId) {
      return null;
    }
    return document.getElementById(portalTargetId);
  });

  useEffect(() => {
    if (typeof document === 'undefined' || placement !== 'docked-right' || !portalTargetId) {
      setPortalEl(null);
      return;
    }
    const existing = document.getElementById(portalTargetId);
    if (existing) {
      setPortalEl(existing);
      return;
    }
    setPortalEl(null);
    if (!open || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => {
      const found = document.getElementById(portalTargetId);
      if (found) {
        setPortalEl(found);
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [open, placement, portalTargetId]);

  const isDocked = view.placement === 'docked-right' && portalEl !== null;
  const isLeftPopover = view.placement === 'left-popover';
  const effectiveBackdrop = isDocked || isLeftPopover ? false : showBackdrop;

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    const t = requestAnimationFrame(() => {
      if (isDocked || !effectiveBackdrop) {
        containerRef.current?.focus({ preventScroll: true });
        return;
      }
      const first = containerRef.current?.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? containerRef.current)?.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEsc && !e.defaultPrevented) {
        e.stopPropagation();
        onClose();
        return;
      }
      if (!isDocked && e.key === 'Tab' && containerRef.current) {
        const nodes = containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE);
        if (nodes.length === 0) {
          e.preventDefault();
          return;
        }
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);

    const restoreFocus = () => {
      const prev = previouslyFocused.current;
      if (!prev) return;
      if (!isDocked || !containerRef.current || containerRef.current.contains(document.activeElement)) {
        prev.focus?.({ preventScroll: true });
      }
    };

    // Non-modal docked inspectors stay open while scrolling or clicking other
    // chat messages. Unbacked popovers/floating overlays dismiss on outside click.
    let onDocPointer: ((e: MouseEvent) => void) | null = null;
    if (!isDocked && !effectiveBackdrop && closeOnBackdropClick) {
      onDocPointer = (e: MouseEvent) => {
        const node = containerRef.current;
        if (!node) return;
        if (node.contains(e.target as Node)) return;
        if (ignoreOutsideSelector) {
          const targetEl =
            e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement;
          if (targetEl?.closest(ignoreOutsideSelector)) return;
        }
        onClose();
      };
      // Defer to avoid catching the click that opened the drawer
      const id = window.setTimeout(() => {
        if (onDocPointer) document.addEventListener('mousedown', onDocPointer);
      }, 0);
      return () => {
        cancelAnimationFrame(t);
        window.clearTimeout(id);
        document.removeEventListener('keydown', onKey);
        if (onDocPointer) document.removeEventListener('mousedown', onDocPointer);
        restoreFocus();
      };
    }

    return () => {
      cancelAnimationFrame(t);
      document.removeEventListener('keydown', onKey);
      restoreFocus();
    };
  }, [open, closeOnEsc, closeOnBackdropClick, effectiveBackdrop, isDocked, ignoreOutsideSelector, onClose]);

  if (isDocked) {
    if (!open && !leaving) return null;
    return createPortal(
      <aside
        ref={containerRef}
        className="drawer drawer--docked-right poly-right-card"
        data-open="true"
        data-state={open ? 'open' : 'closing'}
        role="complementary"
        aria-label={view.ariaLabel}
        aria-hidden={open ? undefined : 'true'}
        tabIndex={-1}
        style={
          view.width
            ? ({ width: `${view.width}px`, '--dock-w': `${view.width}px` } as React.CSSProperties)
            : undefined
        }
      >
        {view.children}
      </aside>,
      portalEl,
    );
  }

  const drawerClassName = [
    'drawer',
    isLeftPopover ? 'drawer--left-popover' : '',
    !isLeftPopover && !effectiveBackdrop ? 'drawer--floating-right' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return createPortal(
    <>
      {effectiveBackdrop && (
        <div
          className="drawer-backdrop"
          data-open={open ? 'true' : undefined}
          onClick={() => closeOnBackdropClick && onClose()}
          aria-hidden="true"
        />
      )}
      <div
        ref={containerRef}
        className={drawerClassName}
        data-open={open ? 'true' : undefined}
        role="dialog"
        aria-modal={effectiveBackdrop ? 'true' : undefined}
        aria-hidden={!open ? 'true' : undefined}
        aria-label={view.ariaLabel}
        tabIndex={-1}
        style={view.width ? { width: `min(${view.width}px, calc(100vw - (var(--inset-gap) * 2)))` } : undefined}
      >
        {view.children}
      </div>
    </>,
    document.body,
  );
}

/* ═══ Sub-components ═══ */

export function DrawerHeader({ children }: { children: React.ReactNode }) {
  return <div className="drawer-header">{children}</div>;
}

export function DrawerCrumb({ num, label }: { num?: string | number; label: string }) {
  return (
    <span className="drawer-crumb">
      {num != null && <span className="drawer-crumb-num">{num}</span>}
      {num != null && <span className="drawer-crumb-sep"> / </span>}
      {label}
    </span>
  );
}

export function DrawerTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="drawer-title">{children}</h2>;
}

export function DrawerEscChip({ label = 'ESC' }: { label?: string }) {
  return <span className="drawer-esc-chip">{label}</span>;
}

export function DrawerCloseBtn({ onClick, ariaLabel = 'Close drawer' }: { onClick: () => void; ariaLabel?: string }) {
  return (
    <button type="button" className="drawer-close-btn" onClick={onClick} aria-label={ariaLabel}>
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
        <path d="M3 3 L11 11 M11 3 L3 11" />
      </svg>
    </button>
  );
}

export function DrawerBody({ children }: { children: React.ReactNode }) {
  return <div className="drawer-body">{children}</div>;
}

export function DrawerSection({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`drawer-section${className ? ` ${className}` : ''}`}>{children}</section>;
}

export function DrawerSectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="drawer-section-label">{children}</div>;
}

export function DrawerFooter({ children }: { children: React.ReactNode }) {
  return <div className="drawer-footer">{children}</div>;
}

export function DrawerFooterSep() {
  return <span className="drawer-footer-sep" aria-hidden="true" />;
}

export default Drawer;
