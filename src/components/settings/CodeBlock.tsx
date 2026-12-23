import React, { useState } from 'react';
import { useShellVersionStore } from '@/stores/shellVersionStore';

/* ======================================================================
   CodeBlock — mono code with optional `$` prompt + copy button.
   Used for install commands.
   ====================================================================== */

interface CodeBlockProps {
  code: string;
  prompt?: string; // typically "$"
}

export function CodeBlock({ code, prompt = '$' }: CodeBlockProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const [copied, setCopied] = useState(false);
  const [hovered, setHovered] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch (e) {
      console.error('Copy failed', e);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'stretch',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        marginBottom: 14,
      }}
    >
      <div
        style={{
          flex: 1,
          padding: '12px 16px',
          fontFamily: 'var(--font-mono)',
          fontSize: 12.5,
          color: 'var(--text-primary)',
          letterSpacing: 'var(--track-body-tight)',
          overflow: 'auto',
          whiteSpace: 'nowrap',
          display: 'flex',
          alignItems: 'center',
        }}
      >
        {prompt && (
          <span
            style={{
              color: 'var(--text-soft)',
              marginRight: 10,
              userSelect: 'none',
            }}
          >
            {prompt}
          </span>
        )}
        {code}
      </div>
      <button
        type="button"
        onClick={handleCopy}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          padding: '0 16px',
          background: !copied && hovered ? 'var(--overlay-hover)' : 'transparent',
          border: 'none',
          borderLeft: isDesktopShell ? 'none' : '1px solid var(--hairline)',
          fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
          fontSize: isDesktopShell ? 12 : 9.5,
          fontWeight: 'var(--weight-medium)',
          color: copied
            ? 'var(--green-accent)'
            : hovered
              ? 'var(--ink)'
              : 'var(--text-tertiary)',
          letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-folio)',
          textTransform: isDesktopShell ? 'none' : 'uppercase',
          cursor: 'pointer',
          transition: 'color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out)',
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/* ======================================================================
   PairCodeDisplay — 6-digit pair code with countdown.
   The setpiece moment of /settings/local-runtime.
   ====================================================================== */

interface PairCodeDisplayProps {
  code: string | null; // 6-character code, or null if none active
  expiresAt: number | null; // epoch ms
  now: number; // current epoch ms (passed in so parent owns the tick)
  issuing?: boolean;
  onIssue: () => void;
}

export function PairCodeDisplay({
  code,
  expiresAt,
  now,
  issuing,
  onIssue,
}: PairCodeDisplayProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const [copiedCode, setCopiedCode] = useState(false);
  const remaining = expiresAt ? Math.max(0, expiresAt - now) : 0;
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  const countdownText =
    expiresAt && remaining > 0
      ? `${minutes}:${String(seconds).padStart(2, '0')}`
      : '—';

  const handleCopyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      /* ignore clipboard denial */
    }
  };

  // Render placeholder digits if no code yet
  const digits = (code ?? '------').split('');

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 14,
        padding: '24px 28px',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        borderRadius: 'var(--radius-md)',
        marginBottom: 14,
      }}
    >
      <div
        style={{
          fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
          fontSize: isDesktopShell ? 12 : 9.5,
          fontWeight: 'var(--weight-medium)',
          color: 'var(--text-soft)',
          letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-folio)',
          textTransform: isDesktopShell ? 'none' : 'uppercase',
        }}
      >
        Pairing code · one-time
      </div>

      <div style={{ display: 'flex', gap: 4 }}>
        <DigitGroup digits={digits.slice(0, 3)} active={!!code} isDesktopShell={isDesktopShell} />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: '0 4px',
            fontFamily: 'var(--font-mono)',
            fontSize: 22,
            color: 'var(--text-faint)',
          }}
        >
          ·
        </div>
        <DigitGroup digits={digits.slice(3, 6)} active={!!code} isDesktopShell={isDesktopShell} />
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          paddingTop: 4,
        }}
      >
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 11,
            color: 'var(--text-secondary)',
            letterSpacing: 'var(--track-body-tight)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {expiresAt && remaining > 0 ? (
            <>
              expires in{' '}
              <span style={{ color: 'var(--ink)', fontWeight: 450 }}>
                {countdownText}
              </span>
            </>
          ) : (
            <span style={{ color: 'var(--text-tertiary)' }}>no active code</span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {code && remaining > 0 ? (
            <button
              type="button"
              className="set-btn compact"
              onClick={() => void handleCopyCode()}
            >
              {copiedCode ? 'Copied' : 'Copy code'}
            </button>
          ) : null}
          <button
            type="button"
            className="set-btn compact"
            onClick={onIssue}
            disabled={issuing}
          >
            {issuing ? 'Issuing…' : code ? 'Issue new code' : 'Issue code'}
          </button>
        </div>
      </div>
    </div>
  );
}

function DigitGroup({
  digits,
  active,
  isDesktopShell = false,
}: {
  digits: string[];
  active: boolean;
  isDesktopShell?: boolean;
}) {
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      {digits.map((d, i) => (
        <div
          key={i}
          style={{
            width: 44,
            height: 56,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: isDesktopShell ? 'hsl(var(--mn-hover))' : 'var(--canvas)',
            border: isDesktopShell ? 'none' : '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            fontFamily: 'var(--font-mono)',
            fontSize: 28,
            color: active ? 'var(--ink)' : 'var(--text-faint)',
            letterSpacing: 'var(--track-display)',
            fontVariantNumeric: 'tabular-nums',
            fontWeight: 450,
          }}
        >
          {d}
        </div>
      ))}
    </div>
  );
}
