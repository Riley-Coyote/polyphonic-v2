import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  ariaLabel?: string;
  width?: number;
  children: React.ReactNode;
  closeOnEsc?: boolean;
  closeOnBackdropClick?: boolean;
}

/** How long a closing modal stays mounted so its exit transition can complete. */
const EXIT_MS = 160;

interface ModalView {
  title?: string;
  ariaLabel?: string;
  width: number;
  children: React.ReactNode;
}

export default function Modal({
  open,
  onClose,
  title,
  ariaLabel,
  width = 480,
  children,
  closeOnEsc = true,
  closeOnBackdropClick = true,
}: ModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const reducedMotion = usePrefersReducedMotion();

  // Keep the latest callbacks in refs so useDialogFocus depends only on `open`.
  // Without this, parent re-renders passing a new `onClose` reference re-trigger
  // initial focus and yank the cursor back to the first field while typing.
  const onCloseRef = useRef(onClose);
  const closeOnEscRef = useRef(closeOnEsc);
  useEffect(() => {
    onCloseRef.current = onClose;
    closeOnEscRef.current = closeOnEsc;
  });

  const handleEscape = useCallback(() => {
    if (closeOnEscRef.current) {
      onCloseRef.current();
    }
  }, []);

  useDialogFocus({
    active: open,
    containerRef,
    onEscape: closeOnEsc ? handleEscape : undefined,
    trapFocus: true,
    restoreFocus: true,
  });

  // Lock background page scroll while modal is open.
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Retain the last open snapshot for EXIT_MS while closing so exit motion plays cleanly.
  const lastOpenView = useRef<ModalView | null>(null);
  if (open) lastOpenView.current = { title, ariaLabel, width, children };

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

  // Keep a closing modal inert so focus/clicks cannot land inside during exit.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!open && leaving) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }, [open, leaving]);

  if (!open && !leaving) return null;
  if (typeof document === 'undefined') return null;

  const view: ModalView =
    !open && leaving && lastOpenView.current
      ? lastOpenView.current
      : { title, ariaLabel, width, children };

  return createPortal(
    <div
      className="modal-backdrop"
      data-state={open ? 'open' : 'closing'}
      onMouseDown={(e) => {
        if (open && closeOnBackdropClick && e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        ref={containerRef}
        role={open ? 'dialog' : undefined}
        aria-modal={open ? 'true' : undefined}
        aria-labelledby={view.title ? titleId : undefined}
        aria-label={!view.title ? (view.ariaLabel ?? 'Dialog') : undefined}
        aria-hidden={!open ? 'true' : undefined}
        tabIndex={-1}
        data-state={open ? 'open' : 'closing'}
        className={open ? 'modal-container modal-container--open' : 'modal-container'}
        style={{ width: view.width }}
      >
        {view.title && (
          <div id={titleId} className="modal-eyebrow">
            {view.title}
          </div>
        )}
        <div className="modal-body">{view.children}</div>
      </div>
    </div>,
    document.body,
  );
}

export { Modal };
