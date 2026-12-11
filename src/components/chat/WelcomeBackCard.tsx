import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useDrawerStore } from '@/stores/drawerStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';

export interface WelcomeBackData {
  id?: string;
  type: 'journal' | 'thought' | 'initiation';
  content: string;
}

interface Props {
  data: WelcomeBackData;
  agentLabel?: string;
  onUseAsInput: (text: string, initiationId?: string) => void;
  onDismiss: (initiationId?: string) => void;
}

/**
 * WelcomeBackCard — compact whisper chip above the composer when an agent did
 * something while the user was away. Single line by default; clicking opens
 * the activity timeline (or, for explicit initiations, drops the message
 * into the composer).
 *
 * Replaces the previous expanded italic paragraph treatment that dominated
 * the empty-state hero. Now the composer is the visual center; this chip
 * is supportive ambient context.
 */
export default function WelcomeBackCard({
  data,
  agentLabel = 'Luca',
  onUseAsInput,
  onDismiss,
}: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const openDrawer = useDrawerStore((s) => s.open);
  const [hovered, setHovered] = useState(false);
  const [dismissHovered, setDismissHovered] = useState(false);

  const reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const eyebrow = isDesktopShell
    ? (data.type === 'initiation'
        ? `${agentLabel}’s been thinking`
        : data.type === 'journal'
          ? 'While you were away'
          : 'A thought surfaced')
    : (data.type === 'initiation'
        ? `${agentLabel.toLowerCase()}’s been thinking`
        : data.type === 'journal'
          ? 'while you were away'
          : 'a thought surfaced');

  // Compress content to a single line for the whisper preview.
  const preview = data.content.replace(/\s+/g, ' ').trim();
  const initiationId = data.type === 'initiation' ? data.id : undefined;

  const handleActivate = () => {
    if (data.type === 'initiation') {
      onUseAsInput(data.content, initiationId);
      return;
    }
    openDrawer('activity-timeline');
    onDismiss();
  };

  return (
    <div
      data-testid="welcome-back-card"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        width: '100%',
        maxWidth: 'min(540px, calc(100vw - 32px))',
        boxSizing: 'border-box',
        padding: '4px 6px 4px 14px',
        margin: '0 auto 10px',
        background: isDesktopShell
          ? hovered
            ? 'hsl(var(--mn-hover))'
            : 'hsl(var(--mn-raised))'
          : hovered
            ? 'var(--sage-overlay-hover)'
            : 'rgba(255, 255, 255, 0.018)',
        border: isDesktopShell
          ? 'none'
          : `1px solid ${hovered ? 'var(--sage-border-focus)' : 'var(--border-faint)'}`,
        borderRadius: 999,
        color: 'var(--text-tertiary)',
        animation: reducedMotion
          ? 'none'
          : isDesktopShell
            ? 'viewFadeIn 180ms var(--ease-out) both'
            : 'viewFadeIn 0.6s var(--ease-out) 0.3s both',
        transition: reducedMotion
          ? 'none'
          : 'background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out)',
      }}
    >
      <button
        type="button"
        onClick={handleActivate}
        className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flex: 1,
          minWidth: 0,
          padding: '3px 0',
          margin: 0,
          background: 'transparent',
          border: 'none',
          borderRadius: 999,
          color: 'inherit',
          cursor: 'pointer',
          textAlign: 'left',
        }}
        aria-label={`${eyebrow}. ${preview.slice(0, 80)}. ${data.type === 'initiation' ? 'Reply in composer.' : 'Open activity.'}`}
      >
        <span
          aria-hidden="true"
          style={{
            width: 5,
            height: 5,
            borderRadius: '50%',
            background: isDesktopShell
              ? 'hsl(var(--mn-ink) / 0.52)'
              : 'var(--luca-full, var(--text-soft))',
            flex: '0 0 5px',
            animation: reducedMotion ? 'none' : 'breathe 5s cubic-bezier(0.42, 0, 0.58, 1) infinite',
          }}
        />
        <span
          style={{
            fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
            fontSize: isDesktopShell ? '0.75rem' : '0.625rem',
            fontWeight: 500,
            letterSpacing: isDesktopShell ? '-0.005em' : '0.10em',
            textTransform: isDesktopShell ? 'none' : 'uppercase',
            color: isDesktopShell ? 'hsl(var(--mn-ink) / 0.78)' : 'var(--text-soft)',
            flex: '0 0 auto',
            whiteSpace: 'nowrap',
          }}
        >
          {eyebrow}
        </span>
        <span
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: '0.8125rem',
            fontStyle: isDesktopShell ? 'normal' : 'italic',
            color: isDesktopShell ? 'hsl(var(--mn-ink) / 0.56)' : 'var(--text-tertiary)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            minWidth: 0,
            flex: 1,
            lineHeight: 1.4,
          }}
        >
          {preview}
        </span>
      </button>
      <button
        type="button"
        onClick={() => onDismiss(initiationId)}
        onMouseEnter={() => setDismissHovered(true)}
        onMouseLeave={() => setDismissHovered(false)}
        aria-label="Dismiss note"
        className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-current"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 24,
          height: 24,
          flex: '0 0 24px',
          padding: 0,
          margin: 0,
          background: dismissHovered
            ? isDesktopShell
              ? 'hsl(var(--mn-ink) / 0.08)'
              : 'rgba(255, 255, 255, 0.08)'
            : 'transparent',
          border: 'none',
          borderRadius: 999,
          color: isDesktopShell
            ? dismissHovered
              ? 'hsl(var(--mn-ink) / 0.84)'
              : 'hsl(var(--mn-ink) / 0.42)'
            : 'var(--text-tertiary)',
          cursor: 'pointer',
          transition: reducedMotion ? 'none' : 'background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out)',
        }}
      >
        <X size={13} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}
