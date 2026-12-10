import React from 'react';
import { useShellVersionStore } from '@/stores/shellVersionStore';

/* ======================================================================
   AccountRow — read-only display row.
   Label/desc on left, value or pill on right.
   ====================================================================== */

interface AccountRowProps {
  label: string;
  description?: string;
  value?: React.ReactNode;
}

export function AccountRow({ label, description, value }: AccountRowProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 24,
        padding: '14px 0',
        borderBottom: isDesktopShell ? '0.5px solid hsl(var(--mn-ink) / 0.08)' : '1px solid var(--hairline)',
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--settings-body-size)',
            fontWeight: 'var(--weight-medium)',
            color: 'var(--ink)',
            letterSpacing: 'var(--track-body-tight)',
            marginBottom: 4,
          }}
        >
          {label}
        </div>
        {description && (
          <div
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 'var(--settings-caption-size)',
              fontWeight: 'var(--weight-book)',
              color: 'var(--text-tertiary)',
              letterSpacing: 'var(--track-body-tight)',
              lineHeight: 1.45,
            }}
          >
            {description}
          </div>
        )}
      </div>
      {value && (
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 12,
            color: 'var(--text-primary)',
            letterSpacing: 'var(--track-body-tight)',
          }}
        >
          {value}
        </div>
      )}
    </div>
  );
}

/* ======================================================================
   AccountPlanPill — small pill displaying current plan tier.
   ====================================================================== */

export function AccountPlanPill({
  label = 'Pro',
  color = 'var(--accent-soft)',
}: {
  label?: string;
  color?: string;
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <span
      style={{
        padding: '4px 12px',
        fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
        fontSize: isDesktopShell ? 11.5 : 9.5,
        fontWeight: 'var(--weight-medium)',
        color,
        letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-folio)',
        textTransform: isDesktopShell ? 'none' : 'uppercase',
        background: isDesktopShell
          ? 'color-mix(in srgb, var(--accent-soft) 10%, transparent)'
          : 'color-mix(in srgb, var(--accent-soft) 6%, transparent)',
        border: isDesktopShell ? 'none' : '1px solid color-mix(in srgb, var(--accent-soft) 20%, transparent)',
        borderRadius: 999,
      }}
    >
      {label}
    </span>
  );
}

/* ======================================================================
   ComingSoonBlock — for stub/placeholder settings surfaces.
   Used by /settings/voice and /settings/public-profile.
   ====================================================================== */

interface ComingSoonBlockProps {
  eyebrow?: string;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function ComingSoonBlock({
  eyebrow = 'Coming soon',
  title,
  body,
  actionLabel,
  onAction,
}: ComingSoonBlockProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <div
      style={{
        padding: '32px 28px',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        borderRadius: 'var(--radius-md)',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        alignItems: 'flex-start',
      }}
    >
      <span
        style={{
          fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
          fontSize: isDesktopShell ? 11.5 : 9.5,
          fontWeight: 'var(--weight-medium)',
          color: 'var(--amber-soft)',
          letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-folio)',
          textTransform: isDesktopShell ? 'none' : 'uppercase',
          padding: '4px 10px',
          background: isDesktopShell
            ? 'color-mix(in srgb, var(--amber-soft) 10%, transparent)'
            : 'color-mix(in srgb, var(--amber-soft) 4%, transparent)',
          border: isDesktopShell ? 'none' : '1px solid color-mix(in srgb, var(--amber-soft) 20%, transparent)',
          borderRadius: 999,
        }}
      >
        {eyebrow}
      </span>
      <div
        style={{
          fontFamily: 'var(--font-grotesque)',
          fontSize: 18,
          fontWeight: 'var(--weight-medium)',
          color: 'var(--ink)',
          letterSpacing: 'var(--track-display)',
        }}
      >
        {title}
      </div>
      <p
        style={{
          fontFamily: 'var(--font-sans)',
          fontSize: 'var(--settings-body-size)',
          fontWeight: 'var(--weight-book)',
          color: 'var(--text-body)',
          letterSpacing: 'var(--track-body-tight)',
          lineHeight: 1.55,
          maxWidth: 480,
          margin: 0,
        }}
      >
        {body}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          className="set-btn"
          onClick={onAction}
          style={{ marginTop: 4 }}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/* ======================================================================
   HandlePreview — small bordered block showing a public URL.
   Used on /settings/public-profile to show the reserved handle.
   ====================================================================== */

interface HandlePreviewProps {
  domain: string; // "polyphonic.app/@"
  handle: string; // "riley"
}

export function HandlePreview({ domain, handle }: HandlePreviewProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '8px 14px',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--canvas)',
        border: isDesktopShell ? 'none' : '1px solid var(--hairline)',
        borderRadius: 'var(--radius-md)',
        fontFamily: 'var(--font-mono)',
        fontSize: 12.5,
        letterSpacing: 'var(--track-body-tight)',
      }}
    >
      <span style={{ color: 'var(--text-soft)' }}>{domain}</span>
      <span style={{ color: 'var(--ink)' }}>{handle}</span>
    </div>
  );
}
