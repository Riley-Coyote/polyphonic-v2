import React from 'react';
import { useShellVersionStore } from '@/stores/shellVersionStore';

/* ======================================================================
   Section — a numbered settings section with eye + title + description.

   Used inside .set-body to compose settings pages from numbered sections.
   Each section is divided from the next by a hairline border.

   Example:
     <Section number="01" name="Identity" title="Email and plan"
              desc="Sign-in identity and subscription tier.">
       <AccountRow ... />
       <AccountRow ... />
     </Section>
   ====================================================================== */

interface SectionProps {
  number: string; // "01", "02", "03"…
  name: string; // "Identity"
  title: string; // "Email and plan"
  desc?: React.ReactNode;
  pill?: React.ReactNode;
  guideId?: string;
  destructive?: boolean;
  children: React.ReactNode;
}

export function Section({
  number,
  name,
  title,
  desc,
  pill,
  guideId,
  destructive,
  children,
}: SectionProps) {
  return (
    <div className="set-section" data-guide-id={guideId}>
      <div className={`set-section-eye${destructive ? ' destructive' : ''}`}>
        <span className="num">{number}</span>
        <span>{name}</span>
        {pill}
      </div>
      <div className="set-section-title">{title}</div>
      {desc && <p className="set-section-desc">{desc}</p>}
      {children}
    </div>
  );
}

/* InlinePill — used inside section eye for "Under construction" markers. */
export function InlinePill({
  children,
  variant = 'amber',
}: {
  children: React.ReactNode;
  variant?: 'amber' | 'rose';
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const styles =
    variant === 'rose'
      ? {
          color: 'var(--rose-accent)',
          background: isDesktopShell
            ? 'color-mix(in srgb, var(--rose-accent) 10%, transparent)'
            : 'color-mix(in srgb, var(--rose-accent) 5%, transparent)',
          border: isDesktopShell ? 'none' : '1px solid color-mix(in srgb, var(--rose-accent) 20%, transparent)',
        }
      : {
          color: 'var(--amber-soft)',
          background: isDesktopShell
            ? 'color-mix(in srgb, var(--amber-soft) 10%, transparent)'
            : 'color-mix(in srgb, var(--amber-soft) 5%, transparent)',
          border: isDesktopShell ? 'none' : '1px solid color-mix(in srgb, var(--amber-soft) 20%, transparent)',
        };

  return (
    <span
      style={{
        ...styles,
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
        fontSize: isDesktopShell ? 11 : 9,
        fontWeight: 'var(--weight-medium)',
        letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-folio)',
        textTransform: isDesktopShell ? 'none' : 'uppercase',
        borderRadius: 999,
        marginLeft: 6,
      }}
    >
      {children}
    </span>
  );
}

/* Kbd — keyboard hint inline (e.g. ⌘E). */
export function Kbd({ children }: { children: React.ReactNode }) {
  return <span className="kbd">{children}</span>;
}
