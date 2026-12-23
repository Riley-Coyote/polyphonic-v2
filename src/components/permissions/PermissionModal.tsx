import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pill } from '@/components/ui/luca';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { usePermissionModalStore } from '@/stores/permissionModalStore';

export default function PermissionModal() {
  const active = usePermissionModalStore((s) => s.active);
  const dismiss = usePermissionModalStore((s) => s.dismiss);
  const ref = useRef<HTMLDivElement | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  useEffect(() => {
    setConfirming(false);
    setConfirmError(null);
  }, [active]);

  useEffect(() => {
    if (!active || typeof document === 'undefined') return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [active]);

  const handleEscape = useCallback(() => {
    if (!confirming) dismiss(true);
  }, [confirming, dismiss]);

  useDialogFocus({
    active: Boolean(active),
    containerRef: ref,
    onEscape: handleEscape,
  });

  if (!active) return null;

  const handleConfirm = async () => {
    if (confirming) return;
    setConfirming(true);
    setConfirmError(null);
    try {
      await Promise.resolve(active.onConfirm());
      setConfirming(false);
      dismiss(false);
    } catch (err) {
      setConfirming(false);
      setConfirmError(err instanceof Error ? err.message : 'Action failed. Please try again.');
    }
  };

  return createPortal(
    <div
      className="perm-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !confirming) dismiss(true);
      }}
    >
      <div
        ref={ref}
        className="perm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-label={active.title}
        tabIndex={-1}
      >
        <header className="perm-modal-header">
          <div className="perm-modal-icon-circle" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
            </svg>
          </div>
          <div>
            <div className="perm-modal-title">{active.title}</div>
            <div className="perm-modal-subtitle">{active.subtitle}</div>
          </div>
        </header>
        {active.affected.length > 0 && (
          <div className="perm-modal-affected" role="list">
            {active.affected.map((a, i) => (
              <div key={i} className={a.destructive ? 'destructive' : undefined} role="listitem">
                {a.destructive ? '×' : '·'} {a.label}
              </div>
            ))}
          </div>
        )}
        {confirmError && (
          <div
            role="alert"
            style={{
              margin: '0 0 14px',
              fontSize: 12,
              color: 'hsl(var(--destructive))',
            }}
          >
            {confirmError}
          </div>
        )}
        <footer className="perm-modal-footer">
          <Pill variant="ghost" size="sm" onClick={() => dismiss(true)} disabled={confirming}>
            Cancel
          </Pill>
          <Pill
            variant="destructive"
            size="sm"
            onClick={() => void handleConfirm()}
            disabled={confirming}
          >
            {confirming ? 'Working…' : active.confirmLabel || 'Confirm'}
          </Pill>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
