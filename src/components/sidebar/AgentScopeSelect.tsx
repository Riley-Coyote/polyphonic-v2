import { useState, useRef, useEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { useAgentScopeStore } from '@/stores/agentScopeStore';

export default function AgentScopeSelect() {
  const { activeAgentId, availableAgents, setActiveAgent } = useAgentScopeStore();
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const active = availableAgents.find((a) => a.id === activeAgentId) ?? availableAgents[0];

  const syncMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    setMenuPos({
      top: rect.bottom + 4,
      left: rect.left,
      width: rect.width,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    syncMenuPosition();
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', syncMenuPosition, { passive: true });
    window.addEventListener('scroll', syncMenuPosition, { capture: true, passive: true });
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', syncMenuPosition);
      window.removeEventListener('scroll', syncMenuPosition, true);
    };
  }, [open, syncMenuPosition]);

  return (
    <div ref={ref} style={{ padding: '0 16px 10px', position: 'relative' }}>
      <div
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 'var(--settings-mono-size)',
          fontWeight: 'var(--weight-medium)',
          letterSpacing: 'var(--track-folio)',
          color: 'var(--text-ghost)',
          textTransform: 'uppercase',
          marginBottom: 6,
        }}
      >
        Agent
      </div>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between"
        style={{
          padding: '8px 10px',
          background: 'var(--overlay-hover)',
          border: '1px solid var(--border-faint)',
          borderRadius: 8,
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-sans)',
          fontSize: 'var(--settings-body-size)',
          fontWeight: 'var(--weight-medium)',
          letterSpacing: 'var(--track-body)',
          cursor: 'pointer',
        }}
      >
        <span className="flex items-center" style={{ gap: 8 }}>
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: 999,
              background: 'var(--text-soft)',
              display: 'inline-block',
            }}
          />
          {active?.name ?? '—'}
        </span>
        <svg
          width={10}
          height={10}
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.4}
          aria-hidden="true"
          style={{ color: 'var(--text-ghost)' }}
        >
          <path d="M2.5 4l2.5 2.5L7.5 4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && menuPos && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          id={listboxId}
          role="listbox"
          aria-label="Active agent"
          style={{
            position: 'fixed',
            top: menuPos.top,
            left: menuPos.left,
            width: menuPos.width,
            background: 'var(--canvas)',
            border: '1px solid var(--border-faint)',
            borderRadius: 8,
            boxShadow: 'var(--shadow-panel)',
            zIndex: 210,
            overflow: 'hidden',
          }}
        >
          {availableAgents.length === 0 && (
            <div
              style={{
                padding: '10px 12px',
                color: 'var(--text-ghost)',
                fontFamily: 'var(--font-sans)',
                fontSize: 'var(--settings-body-size)',
              }}
            >
              No agents available
            </div>
          )}
          {availableAgents.map((a) => (
            <button
              key={a.id}
              type="button"
              role="option"
              aria-selected={a.id === activeAgentId}
              className="w-full text-left"
              onClick={() => {
                setActiveAgent(a.id);
                setOpen(false);
                triggerRef.current?.focus();
              }}
              style={{
                padding: '8px 12px',
                background: a.id === activeAgentId ? 'var(--overlay-active)' : 'transparent',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-sans)',
                fontSize: 'var(--settings-body-size)',
                fontWeight: a.id === activeAgentId ? 'var(--weight-medium)' : 'var(--weight-book)',
                cursor: 'pointer',
              }}
            >
              {a.name}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
