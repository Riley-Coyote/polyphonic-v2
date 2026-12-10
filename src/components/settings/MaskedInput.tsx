import React, { useState } from 'react';
import { useShellVersionStore } from '@/stores/shellVersionStore';

/* ======================================================================
   MaskedInput — input field with show/hide reveal toggle.
   Used for API keys and other sensitive single-line values.

   Companion to KeyStored: MaskedInput is the empty/input state,
   KeyStored is the saved/stored state.
   ====================================================================== */

interface MaskedInputProps {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

export function MaskedInput({
  value,
  onChange,
  placeholder = 'sk-…',
  disabled,
}: MaskedInputProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const [visible, setVisible] = useState(false);

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'stretch',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border)',
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        transition: 'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
      }}
      onFocus={(e) => {
        if (isDesktopShell) {
          e.currentTarget.style.background = 'hsl(var(--mn-hover))';
          e.currentTarget.style.boxShadow = '0 0 0 1.5px hsl(var(--mn-ink) / 0.28)';
          return;
        }
        e.currentTarget.style.borderColor = 'var(--border-focus)';
      }}
      onBlur={(e) => {
        if (isDesktopShell) {
          e.currentTarget.style.background = 'hsl(var(--mn-raised))';
          e.currentTarget.style.boxShadow = 'none';
          return;
        }
        e.currentTarget.style.borderColor = 'var(--border)';
      }}
    >
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        style={{
          flex: 1,
          background: 'transparent',
          border: 'none',
          padding: '0 14px',
          height: 40,
          fontFamily: 'var(--font-mono)',
          fontSize: 12.5,
          color: 'var(--text-primary)',
          letterSpacing: 'var(--track-body-tight)',
          outline: 'none',
        }}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
        style={{
          background: 'transparent',
          border: 'none',
          padding: '0 14px',
          fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
          fontSize: isDesktopShell ? 12 : 9.5,
          fontWeight: 'var(--weight-medium)',
          color: 'var(--text-tertiary)',
          letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-folio)',
          textTransform: isDesktopShell ? 'none' : 'uppercase',
          cursor: 'pointer',
          borderLeft: isDesktopShell ? 'none' : '1px solid var(--hairline)',
          transition: 'color var(--dur-fast) var(--ease-out)',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = 'var(--text-primary)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = 'var(--text-tertiary)';
        }}
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

/* ======================================================================
   KeyStored — display state for a saved API key.
   Shows the masked key preview + connected status + remove button.
   ====================================================================== */

interface KeyStoredProps {
  preview: string; // e.g. "sk-or-v1…a3f9"
  status?: 'connected' | 'pending' | 'errored';
  onRemove: () => void;
  removing?: boolean;
}

export function KeyStored({
  preview,
  status = 'connected',
  onRemove,
  removing,
}: KeyStoredProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const statusColor =
    status === 'connected'
      ? 'var(--green-accent)'
      : status === 'errored'
      ? 'var(--red-accent)'
      : 'var(--amber-soft)';

  const statusLabel =
    status === 'connected'
      ? 'Connected'
      : status === 'errored'
      ? 'Errored'
      : 'Pending';

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '12px 16px',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        borderRadius: 'var(--radius-md)',
      }}
    >
      <span
        style={{
          flex: 1,
          fontFamily: 'var(--font-mono)',
          fontSize: 13,
          color: 'var(--text-primary)',
          letterSpacing: 'var(--track-body-tight)',
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {preview}
      </span>
      <span
        style={{
          fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
          fontSize: isDesktopShell ? 12 : 9.5,
          fontWeight: 'var(--weight-medium)',
          color: statusColor,
          letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-folio)',
          textTransform: isDesktopShell ? 'none' : 'uppercase',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <span
          style={{
            width: 5,
            height: 5,
            borderRadius: '50%',
            background: statusColor,
          }}
        />
        {statusLabel}
      </span>
      <button
        type="button"
        onClick={onRemove}
        disabled={removing}
        className="set-btn danger compact"
      >
        {removing ? 'Removing…' : 'Remove'}
      </button>
    </div>
  );
}
