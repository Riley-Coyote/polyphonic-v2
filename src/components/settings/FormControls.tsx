import React, { useId, useRef } from 'react';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';

/* ======================================================================
   Shared form primitives for settings surfaces.

   Refactored to match the polyphonic v2 settings design language:
   - No glow / no inset white strokes / no breathing animations
   - Pure white overlays at calibrated opacities
   - Surface-step active states for cards and segment controls
   - Editorial typography with restrained mono metadata
   - Light display weights, medium labels, book-weight prose

   See polyphonic-settings-handoff/02-design-system-spec.md for full spec.
   ====================================================================== */

/* ─────────────────────────────────────────────────────────────────────
   PageHeader — eyebrow + display title + brief description
   Used at the top of every settings page (inside .set-head wrapper).
   ───────────────────────────────────────────────────────────────────── */

export function PageHeader({
  folio,
  title,
  description,
}: {
  folio: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="set-head">
      <div className="set-head-eye">
        <span className="num">{folio}</span>
      </div>
      <h1 className="set-head-title">{title}</h1>
      {description && <p className="set-head-sub">{description}</p>}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   SectionTitle — section eye + title + optional description.
   Replaces the legacy SectionTitle which was just a mono caps eyebrow.
   For backward compatibility, when called with just children it renders
   as the legacy eyebrow style. New code should use Section instead.
   ───────────────────────────────────────────────────────────────────── */

export function SectionTitle({ children }: { children: React.ReactNode }) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <div
      style={{
        fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
        fontSize: isDesktopShell ? '0.78125rem' : 'var(--settings-mono-size)',
        fontWeight: isDesktopShell ? 600 : 'var(--weight-medium)',
        textTransform: isDesktopShell ? 'none' : 'uppercase',
        letterSpacing: isDesktopShell ? '-0.002em' : 'var(--track-folio)',
        color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : 'var(--text-soft)',
        marginBottom: isDesktopShell ? 12 : 16,
        marginTop: 32,
      }}
    >
      {children}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   SettingRow — label/desc on left, control on right.
   ───────────────────────────────────────────────────────────────────── */

export function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="set-row">
      <div className="set-row-copy">
        <div className="set-row-label">{label}</div>
        {description && <div className="set-row-desc">{description}</div>}
      </div>
      <div className="set-row-control">{children}</div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   Toggle — flat surface step on, ink knob, no glow.
   ───────────────────────────────────────────────────────────────────── */

export function Toggle({
  on,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  on: boolean;
  onChange: () => void;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const handleToggle = () => {
    if (disabled) return;
    onChange();
  };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      aria-disabled={disabled ? 'true' : undefined}
      disabled={disabled}
      className="poly-form-switch relative shrink-0"
      style={{
        width: 36,
        height: isDesktopShell ? 20 : 18,
        padding: 0,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        background: isDesktopShell
          ? (on ? 'hsl(var(--mn-ink))' : 'hsl(var(--mn-ink) / 0.16)')
          : (on ? 'hsl(var(--mn-ink) / 0.16)' : 'hsl(var(--mn-ink) / 0.04)'),
        border: isDesktopShell
          ? 'none'
          : `1px solid ${on ? 'hsl(var(--mn-ink) / 0.34)' : 'var(--border)'}`,
        borderRadius: 999,
        transition: 'background-color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), opacity var(--dur-fast) var(--ease-out)',
      }}
      onClick={handleToggle}
    >
      <span
        aria-hidden="true"
        className="absolute rounded-full"
        style={{
          width: isDesktopShell ? 14 : 12,
          height: isDesktopShell ? 14 : 12,
          top: isDesktopShell ? 3 : 2,
          left: isDesktopShell ? (on ? 19 : 3) : (on ? 20 : 2),
          background: isDesktopShell
            ? 'hsl(var(--mn-surface))'
            : (on ? 'var(--ink)' : 'var(--text-tertiary)'),
          boxShadow: isDesktopShell && !on ? '0 1px 2px rgb(0 0 0 / 0.25)' : undefined,
          transition: 'left var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out)',
        }}
      />
    </button>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   RadioGroup — bordered card variant.
   Each option is a tappable card with optional hint description.
   Selection is communicated via surface step + filled radio circle,
   no glow.

   options can be either string[] (legacy) or { value, label, hint }[].
   ───────────────────────────────────────────────────────────────────── */

interface RadioOption {
  value: string;
  label: string;
  hint?: string;
}

export function RadioGroup({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: string[] | RadioOption[];
  value: string;
  onChange: (v: string) => void;
  ariaLabel?: string;
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  // Normalize to RadioOption[]
  const normalized: RadioOption[] = options.map((o) =>
    typeof o === 'string' ? { value: o.toLowerCase(), label: o } : o,
  );
  const activeIdx = normalized.findIndex((opt) => opt.value === value);

  const moveFocus = (nextIdx: number) => {
    const target = normalized[nextIdx];
    if (!target) return;
    onChange(target.value);
    optionRefs.current[nextIdx]?.focus({ preventScroll: true });
  };

  return (
    <div role="radiogroup" aria-label={ariaLabel} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {normalized.map((opt, idx) => {
        const active = value === opt.value;
        const isTabStop = active || (activeIdx === -1 && idx === 0);
        return (
          <div
            key={opt.value}
            ref={(node) => {
              optionRefs.current[idx] = node;
            }}
            role="radio"
            aria-checked={active}
            tabIndex={isTabStop ? 0 : -1}
            className="poly-form-radio-option"
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                onChange(opt.value);
                return;
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                e.preventDefault();
                moveFocus((idx + 1) % normalized.length);
              } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                e.preventDefault();
                moveFocus((idx - 1 + normalized.length) % normalized.length);
              } else if (e.key === 'Home') {
                e.preventDefault();
                moveFocus(0);
              } else if (e.key === 'End') {
                e.preventDefault();
                moveFocus(normalized.length - 1);
              }
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              cursor: 'pointer',
              padding: '12px 14px',
              background: isDesktopShell
                ? (active ? 'hsl(var(--mn-hover))' : 'hsl(var(--mn-raised))')
                : (active ? 'var(--surface-2)' : 'var(--surface-1)'),
              border: isDesktopShell
                ? 'none'
                : `1px solid ${active ? 'var(--border)' : 'var(--border-faint)'}`,
              borderRadius: 'var(--radius-md)',
              transition: 'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => {
              if (!active) {
                e.currentTarget.style.background = isDesktopShell ? 'hsl(var(--mn-hover))' : 'var(--surface-2)';
                if (!isDesktopShell) e.currentTarget.style.borderColor = 'var(--border-subtle)';
              }
            }}
            onMouseLeave={(e) => {
              if (!active) {
                e.currentTarget.style.background = isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)';
                if (!isDesktopShell) e.currentTarget.style.borderColor = 'var(--border-faint)';
              }
            }}
          >
            <div
              style={{
                width: 16,
                height: 16,
                borderRadius: '50%',
                border: `1.5px solid ${active ? 'var(--ink)' : 'var(--border-strong)'}`,
                background: 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                transition: 'border-color var(--dur-fast) var(--ease-out)',
              }}
            >
              {active && (
                <div
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'var(--ink)',
                  }}
                />
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
              <span
                style={{
                  fontFamily: 'var(--font-sans)',
                  fontSize: 'var(--settings-body-size)',
                  fontWeight: 'var(--weight-medium)',
                  color: active ? 'var(--ink)' : 'var(--text-primary)',
                  letterSpacing: 'var(--track-body-tight)',
                }}
              >
                {opt.label}
              </span>
              {opt.hint && (
                <span
                  style={{
                    fontFamily: 'var(--font-sans)',
                    fontSize: 'var(--settings-caption-size)',
                    fontWeight: 'var(--weight-book)',
                    color: active ? 'var(--text-soft)' : 'var(--text-tertiary)',
                    letterSpacing: 'var(--track-body-tight)',
                    lineHeight: 1.55,
                  }}
                >
                  {opt.hint}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   TextInput — refined input, 40px tall, mono-friendly.
   ───────────────────────────────────────────────────────────────────── */

export function TextInput({
  value,
  onChange,
  onBlur,
  placeholder,
  type = 'text',
  mono = false,
  ariaLabel,
  inputMode,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  type?: 'text' | 'password' | 'email';
  mono?: boolean;
  ariaLabel?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <input
      type={type}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      inputMode={inputMode}
      className="poly-form-field"
      onChange={(e) => onChange(e.target.value)}
      style={{
        height: 40,
        width: '100%',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border)',
        borderRadius: 'var(--radius-md)',
        padding: '0 14px',
        fontSize: mono ? 12.5 : 'var(--settings-body-size)',
        color: 'var(--text-primary)',
        fontFamily: mono ? 'var(--font-mono)' : 'var(--font-sans)',
        letterSpacing: 'var(--track-body-tight)',
        outline: 'none',
        transition: 'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
      }}
      onFocus={(e) => {
        if (isDesktopShell) {
          e.currentTarget.style.background = 'hsl(var(--mn-hover))';
          e.currentTarget.style.boxShadow = '0 0 0 2px hsl(var(--mn-ink) / 0.72)';
          return;
        }
        e.currentTarget.style.borderColor = 'var(--border-focus)';
        e.currentTarget.style.boxShadow = '0 0 0 2px var(--focus-outline-color, rgba(244, 243, 240, 0.78))';
      }}
      onBlur={(e) => {
        if (isDesktopShell) {
          e.currentTarget.style.background = 'hsl(var(--mn-raised))';
          e.currentTarget.style.boxShadow = 'none';
        } else {
          e.currentTarget.style.borderColor = 'var(--border)';
          e.currentTarget.style.boxShadow = 'none';
        }
        onBlur?.();
      }}
    />
  );
}

/* ─────────────────────────────────────────────────────────────────────
   TextArea — refined multi-line input.
   ───────────────────────────────────────────────────────────────────── */

export function TextArea({
  value,
  onChange,
  placeholder,
  rows = 4,
  mono = false,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  mono?: boolean;
  ariaLabel?: string;
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <textarea
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      rows={rows}
      className="poly-form-field"
      onChange={(e) => onChange(e.target.value)}
      style={{
        width: '100%',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border)',
        borderRadius: 'var(--radius-md)',
        padding: '12px 14px',
        fontSize: mono ? 12.5 : 'var(--settings-body-size)',
        color: 'var(--text-primary)',
        fontFamily: mono ? 'var(--font-mono)' : 'var(--font-sans)',
        letterSpacing: 'var(--track-body-tight)',
        outline: 'none',
        resize: 'vertical',
        lineHeight: mono ? 1.7 : 1.6,
        transition: 'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
      }}
      onFocus={(e) => {
        if (isDesktopShell) {
          e.currentTarget.style.background = 'hsl(var(--mn-hover))';
          e.currentTarget.style.boxShadow = '0 0 0 2px hsl(var(--mn-ink) / 0.72)';
          return;
        }
        e.currentTarget.style.borderColor = 'var(--border-focus)';
        e.currentTarget.style.boxShadow = '0 0 0 2px var(--focus-outline-color, rgba(244, 243, 240, 0.78))';
      }}
      onBlur={(e) => {
        if (isDesktopShell) {
          e.currentTarget.style.background = 'hsl(var(--mn-raised))';
          e.currentTarget.style.boxShadow = 'none';
          return;
        }
        e.currentTarget.style.borderColor = 'var(--border)';
        e.currentTarget.style.boxShadow = 'none';
      }}
    />
  );
}

/* ─────────────────────────────────────────────────────────────────────
   SelectInput — refined select.
   ───────────────────────────────────────────────────────────────────── */

export function SelectInput({
  value,
  onChange,
  options,
  width = 240,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { label: string; value: string }[];
  width?: number | string;
  ariaLabel?: string;
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <select
      value={value}
      aria-label={ariaLabel}
      className="poly-form-field"
      onChange={(e) => onChange(e.target.value)}
      style={{
        height: 40,
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border)',
        borderRadius: 'var(--radius-md)',
        padding: '0 14px',
        fontSize: 'var(--settings-body-size)',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-sans)',
        letterSpacing: 'var(--track-body-tight)',
        cursor: 'pointer',
        minWidth: width,
        outline: 'none',
        transition: 'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
      }}
      onFocus={(e) => {
        if (isDesktopShell) {
          e.currentTarget.style.background = 'hsl(var(--mn-hover))';
          e.currentTarget.style.boxShadow = '0 0 0 2px hsl(var(--mn-ink) / 0.72)';
          return;
        }
        e.currentTarget.style.borderColor = 'var(--border-focus)';
        e.currentTarget.style.boxShadow = '0 0 0 2px var(--focus-outline-color, rgba(244, 243, 240, 0.78))';
      }}
      onBlur={(e) => {
        if (isDesktopShell) {
          e.currentTarget.style.background = 'hsl(var(--mn-raised))';
          e.currentTarget.style.boxShadow = 'none';
          return;
        }
        e.currentTarget.style.borderColor = 'var(--border)';
        e.currentTarget.style.boxShadow = 'none';
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   DangerButton — rose-tinted destructive action.
   ───────────────────────────────────────────────────────────────────── */

export function DangerButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="set-btn danger"
    >
      {label}
    </button>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   GhostButton — tertiary action.
   ───────────────────────────────────────────────────────────────────── */

export function GhostButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="set-btn"
    >
      {label}
    </button>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   PrimaryButton — primary action (sticky save footers etc).
   ───────────────────────────────────────────────────────────────────── */

export function PrimaryButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="set-btn primary"
    >
      {label}
    </button>
  );
}

/* ─────────────────────────────────────────────────────────────────────
   ConfirmDialog — modal confirmation for destructive actions.
   ───────────────────────────────────────────────────────────────────── */

export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = true,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useDialogFocus({
    active: true,
    containerRef: dialogRef,
    onEscape: onCancel,
  });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.6)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 'var(--z-modal, 150)' as unknown as number,
      }}
      onClick={onCancel}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
          border: isDesktopShell ? 'none' : '1px solid var(--border-subtle)',
          borderRadius: isDesktopShell ? 12 : 'var(--radius-md)',
          boxShadow: isDesktopShell
            ? '0 8px 24px rgb(0 0 0 / 0.24), 0 24px 60px -12px rgb(0 0 0 / 0.48)'
            : undefined,
          padding: 28,
          maxWidth: 440,
          width: '90%',
          outline: 'none',
        }}
      >
        <div
          id={titleId}
          style={{
            fontFamily: 'var(--font-grotesque)',
            fontSize: 18,
            fontWeight: 'var(--weight-medium)',
            color: 'var(--ink)',
            letterSpacing: 'var(--track-display)',
            marginBottom: 10,
          }}
        >
          {title}
        </div>
        <div
          id={descId}
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--settings-body-size)',
            fontWeight: 'var(--weight-book)',
            color: 'var(--text-body)',
            letterSpacing: 'var(--track-body-tight)',
            lineHeight: 1.55,
            marginBottom: 24,
          }}
        >
          {message}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <GhostButton label={cancelLabel} onClick={onCancel} />
          {destructive ? (
            <DangerButton label={confirmLabel} onClick={onConfirm} />
          ) : (
            <PrimaryButton label={confirmLabel} onClick={onConfirm} />
          )}
        </div>
      </div>
    </div>
  );
}
