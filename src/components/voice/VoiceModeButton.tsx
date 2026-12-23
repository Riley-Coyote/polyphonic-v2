import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Phone, Volume2 } from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';
import { useThemeStore } from '@/stores/themeStore';
import { isSpeaking, stopSpeaking } from '@/lib/voicePlayback';

interface Props {
  onStartLiveCall: () => void;
  disabled?: boolean;
}

/**
 * Composer voice button — opens a portaled popover with two voice modes:
 *  • Auto-speak replies (voice-over) — toggles a setting; assistant replies
 *    are read aloud using the configured ElevenLabs voice.
 *  • Live voice (true speech-to-speech) — opens the LiveCallOverlay which
 *    streams WebRTC audio to an ElevenLabs Conversational Agent.
 */
export default function VoiceModeButton({ onStartLiveCall, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number; placement: 'above' | 'below' } | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { voice_autospeak, elevenlabs_agent_id, updateSetting } = useSettingsStore();
  const resolvedDark = useThemeStore((s) => s.resolvedDark);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = Math.min(296, window.innerWidth - 16);
    const estHeight = popoverRef.current?.offsetHeight || 168;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const hasSpaceAbove = rect.top >= estHeight + 16;
    const top = hasSpaceAbove
      ? Math.max(8, rect.top - estHeight - 8)
      : Math.min(window.innerHeight - estHeight - 8, rect.bottom + 8);
    setCoords({ left, top, placement: hasSpaceAbove ? 'above' : 'below' });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    const schedulePosition = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        updatePosition();
      });
    };
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popoverRef.current?.contains(t)) return;
      if (buttonRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', schedulePosition);
    window.addEventListener('scroll', schedulePosition, true);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', schedulePosition);
      window.removeEventListener('scroll', schedulePosition, true);
    };
  }, [open, updatePosition]);

  const handleToggleAutospeak = async () => {
    const next = !voice_autospeak;
    await updateSetting('voice_autospeak', next);
    if (!next && isSpeaking()) stopSpeaking();
  };

  const handleStartLive = () => {
    setOpen(false);
    onStartLiveCall();
  };

  const onToneColor = resolvedDark ? '#4ade80' : '#15803d';
  const warnToneColor = resolvedDark ? '#fbbf24' : '#b45309';

  const popover = open ? (
    <div
      ref={popoverRef}
      role="menu"
      aria-label="Voice options"
      style={{
        position: 'fixed',
        top: coords?.top ?? -9999,
        left: coords?.left ?? -9999,
        width: 'min(296px, calc(100vw - 16px))',
        background: 'var(--surface-1, hsl(var(--popover)))',
        border: '1px solid var(--border-subtle, var(--border))',
        borderRadius: 12,
        boxShadow: resolvedDark
          ? '0 12px 40px rgba(0, 0, 0, 0.48)'
          : '0 12px 32px rgba(0, 0, 0, 0.14)',
        padding: 6,
        zIndex: 'var(--z-popover, 1100)',
        visibility: coords ? 'visible' : 'hidden',
      }}
    >
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={voice_autospeak}
        onClick={handleToggleAutospeak}
        style={{
          width: '100%', display: 'flex', alignItems: 'flex-start', gap: 12,
          padding: '10px 12px', background: 'transparent', border: 'none',
          borderRadius: 8, cursor: 'pointer', textAlign: 'left',
          color: 'var(--text-primary, hsl(var(--foreground)))',
        }}
        onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--overlay-hover, hsl(var(--muted) / 0.4))'; }}
        onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; }}
      >
        <Volume2 size={14} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden="true" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 500, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span>Auto-speak replies</span>
            <span style={{
              fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', fontWeight: 600,
              color: voice_autospeak ? onToneColor : 'var(--text-muted, hsl(var(--muted-foreground)))',
            }}>{voice_autospeak ? 'On' : 'Off'}</span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary, hsl(var(--muted-foreground)))', marginTop: 2 }}>
            Your agent stays in charge — ElevenLabs just reads each reply aloud.
          </div>
        </div>
      </button>

      <div style={{ height: 1, background: 'var(--border-subtle, var(--border))', margin: '4px 6px' }} />

      <button
        type="button"
        role="menuitem"
        onClick={handleStartLive}
        style={{
          width: '100%', display: 'flex', alignItems: 'flex-start', gap: 12,
          padding: '10px 12px', background: 'transparent', border: 'none',
          borderRadius: 8, cursor: 'pointer', textAlign: 'left',
          color: 'var(--text-primary, hsl(var(--foreground)))',
        }}
        onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--overlay-hover, hsl(var(--muted) / 0.4))'; }}
        onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; }}
      >
        <Phone size={14} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden="true" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 500 }}>Start live voice call</div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary, hsl(var(--muted-foreground)))', marginTop: 2 }}>
            True speech-to-speech via ElevenLabs Agent. Lowest latency, natural interruption.
            {elevenlabs_agent_id ? null : (
              <>
                <br />
                <span style={{ color: warnToneColor, fontWeight: 500 }}>Set your Agent ID in Settings → Voice first.</span>
              </>
            )}
          </div>
        </div>
      </button>
    </div>
  ) : null;

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button
        ref={buttonRef}
        type="button"
        className={`mic-btn${voice_autospeak ? ' listening' : ''}`}
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-label="Voice options"
        title="Voice options"
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <Volume2 size={16} aria-hidden="true" />
      </button>

      {popover && typeof document !== 'undefined' ? createPortal(popover, document.body) : popover}
    </div>
  );
}
