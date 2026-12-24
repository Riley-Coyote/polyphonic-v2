import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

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

/** How long a closing drawer stays on screen to finish leaving (shell-drawers.css). */
const EXIT_MS = 220;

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
  const reducedMotion = usePrefersReducedMotion();

  const onCloseRef = useRef(onClose);
  const closeOnEscRef = useRef(closeOnEsc);
  useEffect(() => {
    onCloseRef.current = onClose;
    closeOnEscRef.current = closeOnEsc;
  });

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
    setLeaving(!open && lastOpenView.current !== null && !reducedMotion);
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

  const handleEscape = useCallback(() => {
    if (closeOnEscRef.current) {
      onCloseRef.current();
    }
  }, []);

  // Modal & floating overlay drawers use full focus trapping + Escape + focus restore.
  // Non-modal docked companion cards focus their container softly without trapping Tab.
  useDialogFocus({
    active: open && !isDocked,
    containerRef,
    onEscape: closeOnEsc ? handleEscape : undefined,
    trapFocus: true,
    restoreFocus: true,
  });

  // Docked non-modal inspector: focus container on open, close on Escape, restore focus only if inside.
  useEffect(() => {
    if (!open || !isDocked || typeof document === 'undefined') return;
    const node = containerRef.current;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      node?.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEscRef.current && !e.defaultPrevented) {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      if (
        previouslyFocused?.isConnected &&
        (!node || !node.isConnected || node.contains(document.activeElement))
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, isDocked]);

  // Lock background page scroll while a modal backdrop drawer is open.
  useEffect(() => {
    if (!open || !effectiveBackdrop || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, effectiveBackdrop]);

  // Prevent stray focus or pointer activation while exit animation plays.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!open && leaving) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }, [open, leaving]);

  // Unbacked popovers/floating overlays dismiss on outside click.
  useEffect(() => {
    if (!open || isDocked || effectiveBackdrop || !closeOnBackdropClick || typeof document === 'undefined') {
      return;
    }
    const onDocPointer = (e: MouseEvent) => {
      const node = containerRef.current;
      if (!node) return;
      if (node.contains(e.target as Node)) return;
      if (ignoreOutsideSelector) {
        const targetEl =
          e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement;
        if (targetEl?.closest(ignoreOutsideSelector)) return;
      }
      onCloseRef.current();
    };
    const id = window.setTimeout(() => {
      document.addEventListener('mousedown', onDocPointer);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('mousedown', onDocPointer);
    };
  }, [open, isDocked, effectiveBackdrop, closeOnBackdropClick, ignoreOutsideSelector]);

  if (!open && !leaving) return null;
  if (typeof document === 'undefined') return null;

  if (isDocked) {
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
          data-state={open ? 'open' : 'closing'}
          onClick={() => open && closeOnBackdropClick && onClose()}
          aria-hidden="true"
        />
      )}
      <div
        ref={containerRef}
        className={drawerClassName}
        data-open={open ? 'true' : undefined}
        data-state={open ? 'open' : 'closing'}
        role={open ? 'dialog' : undefined}
        aria-modal={open ? 'true' : undefined}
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
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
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
