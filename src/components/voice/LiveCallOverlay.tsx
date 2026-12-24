import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ConversationProvider, useConversation } from '@elevenlabs/react';
import { Mic, MicOff, PhoneOff, RotateCcw, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { useShellVersionStore } from '@/stores/shellVersionStore';

interface Props {
  open: boolean;
  agentIdOverride?: string | null;
  agentLabel?: string | null;
  onClose: () => void;
}

interface TranscriptLine {
  role: 'user' | 'assistant';
  text: string;
  ts: number;
}

function LiveCallInner({
  agentIdOverride,
  agentLabel,
  onClose,
}: {
  agentIdOverride?: string | null;
  agentLabel?: string | null;
  onClose: () => void;
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const transcriptRef = useRef<TranscriptLine[]>([]);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const startedRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const endButtonRef = useRef<HTMLButtonElement | null>(null);

  const conversation = useConversation({ micMuted: muted });
  const assistantSpeakerLabel = agentLabel?.trim() || (agentIdOverride ? 'Companion' : 'Luca');

  const handleStart = useCallback(async () => {
    setError(null);
    setConnecting(true);
    let probeStream: MediaStream | null = null;
    try {
      try {
        probeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } finally {
        probeStream?.getTracks().forEach((track) => track.stop());
      }
      const { data, error: invokeErr } = await supabase.functions.invoke(
        'voice-conversation-token',
        { body: { agentId: agentIdOverride ?? undefined } },
      );
      if (invokeErr) throw invokeErr;
      if (!data?.token) {
        throw new Error(data?.message || data?.error || 'Failed to get conversation token');
      }
      await conversation.startSession({
        conversationToken: data.token,
        connectionType: 'webrtc',
      });
      setConnecting(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setConnecting(false);
    }
  }, [agentIdOverride, conversation]);

  const handleEnd = useCallback(async () => {
    try { await conversation.endSession(); } catch { /* noop */ }
    onClose();
  }, [conversation, onClose]);

  const handleEscape = useCallback(() => {
    void handleEnd();
  }, [handleEnd]);

  useDialogFocus({
    active: true,
    containerRef: dialogRef,
    initialFocusRef: endButtonRef,
    onEscape: handleEscape,
  });

  useEffect(() => {
    if (!startedRef.current) {
      startedRef.current = true;
      void handleStart();
    }
    return () => { try { void conversation.endSession(); } catch { /* noop */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const status = conversation.status;
  const isSpeaking = conversation.isSpeaking;
  const isMuted = muted || conversation.isMuted;
  const muteDisabled = Boolean(error) || connecting || status !== 'connected';

  const voiceState = error
    ? 'error'
    : connecting
      ? 'connecting'
      : status === 'connected'
        ? (isSpeaking ? 'speaking' : isMuted ? 'muted' : 'listening')
        : 'idle';

  const statusLabel = error
    ? 'Connection error'
    : connecting
      ? 'Connecting…'
      : status === 'connected'
        ? (isSpeaking ? 'Speaking' : isMuted ? 'Muted' : 'Listening')
        : 'Ready';

  if (isDesktopShell) {
    return (
      <div
        ref={dialogRef}
        className="poly-voice-overlay"
        data-state={voiceState}
        role="dialog"
        aria-modal="true"
        aria-label={`Live voice call with ${assistantSpeakerLabel}`}
        tabIndex={-1}
      >
        <header className="poly-voice-header">
          <span className="poly-voice-eyebrow">Live voice · {assistantSpeakerLabel}</span>
          <button
            type="button"
            className="poly-voice-close"
            onClick={() => void handleEnd()}
            aria-label="Close voice call"
            title="Close (Esc)"
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </header>

        <div className="poly-voice-stage">
          <div className="poly-voice-presence" data-state={voiceState} aria-hidden="true">
            <span className="poly-voice-ring poly-voice-ring--outer" />
            <span className="poly-voice-ring poly-voice-ring--inner" />
            <span className="poly-voice-core" />
          </div>

          <div className="poly-voice-status" role="status" aria-live="polite">
            {statusLabel}
          </div>

          {error ? (
            <div className="poly-voice-error" role="alert">
              <div>{error}</div>
              <button
                type="button"
                className="poly-voice-retry"
                onClick={() => void handleStart()}
                style={{
                  marginTop: 12,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 16px',
                  borderRadius: 999,
                  border: '1px solid hsl(var(--mn-ink) / 0.16)',
                  background: 'hsl(var(--mn-ink) / 0.08)',
                  color: 'hsl(var(--mn-ink))',
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          ) : null}

          {transcript.length > 0 ? (
            <div className="poly-voice-transcript" aria-live="polite">
              {transcript.map((line, i) => (
                <div
                  key={`${line.ts}-${i}`}
                  className={`poly-voice-line poly-voice-line--${line.role}`}
                >
                  <span className="poly-voice-speaker">
                    {line.role === 'user' ? 'You' : assistantSpeakerLabel}
                  </span>
                  <span className="poly-voice-text">{line.text}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <footer className="poly-voice-controls">
          <div className="poly-voice-control-wrap">
            <button
              type="button"
              className="poly-voice-btn poly-voice-btn--mute"
              disabled={muteDisabled}
              aria-pressed={isMuted}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              onClick={() => setMuted((prev) => !prev)}
            >
              {isMuted ? (
                <MicOff size={20} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Mic size={20} strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
            <span className="poly-voice-control-label" aria-hidden="true">
              {isMuted ? 'Unmute' : 'Mute'}
            </span>
          </div>

          <div className="poly-voice-control-wrap">
            <button
              ref={endButtonRef}
              type="button"
              className="poly-voice-btn poly-voice-btn--end"
              aria-label="End call"
              onClick={() => void handleEnd()}
            >
              <PhoneOff size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <span className="poly-voice-control-label" aria-hidden="true">
              End call
            </span>
          </div>
        </footer>

        {/* Hidden hook to capture transcript via onMessage callbacks */}
        <TranscriptCapture
          onLine={(line) => {
            transcriptRef.current = [...transcriptRef.current, line];
            setTranscript(transcriptRef.current);
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Live voice call with ${assistantSpeakerLabel}`}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'hsl(var(--background) / 0.92)',
        backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', padding: 32,
      }}
      tabIndex={-1}
    >
      <div style={{ position: 'absolute', top: 24, left: 32, fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'hsl(var(--muted-foreground))' }}>
        § live voice · {assistantSpeakerLabel}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24, maxWidth: 720 }}>
        <div
          style={{
            width: 200, height: 200, borderRadius: '50%',
            background: 'radial-gradient(circle at 50% 50%, hsl(var(--primary) / 0.5), hsl(var(--primary) / 0.1) 60%, transparent 80%)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'transform 200ms ease, box-shadow 200ms ease',
            transform: isSpeaking ? 'scale(1.08)' : 'scale(1)',
            boxShadow: isSpeaking
              ? '0 0 80px hsl(var(--primary) / 0.5)'
              : '0 0 30px hsl(var(--primary) / 0.2)',
          }}
        >
          <div style={{ fontSize: 12, letterSpacing: '0.15em', textTransform: 'uppercase', color: 'hsl(var(--foreground))' }}>
            {error
              ? 'error'
              : connecting
                ? 'connecting'
                : status === 'connected'
                  ? (isSpeaking ? 'speaking' : isMuted ? 'muted' : 'listening')
                  : 'idle'}
          </div>
        </div>

        {error ? (
          <div role="alert" style={{ color: 'var(--red-accent, hsl(0 70% 55%))', fontSize: 13, textAlign: 'center', maxWidth: 480, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <div>{error}</div>
            <button
              type="button"
              onClick={() => void handleStart()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 18px',
                borderRadius: 999,
                border: '1px solid var(--border)',
                background: 'hsl(var(--muted) / 0.5)',
                color: 'hsl(var(--foreground))',
                fontSize: 12,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                cursor: 'pointer',
              }}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        ) : null}

        <div style={{
          width: 'min(720px, 90vw)', maxHeight: '40vh', overflowY: 'auto',
          fontSize: 13, lineHeight: 1.6, color: 'hsl(var(--foreground))',
          display: 'flex', flexDirection: 'column', gap: 8, padding: 8,
        }}>
          {transcript.map((line, i) => (
            <div key={i} style={{
              opacity: line.role === 'user' ? 0.7 : 1,
              fontStyle: line.role === 'user' ? 'italic' : 'normal',
            }}>
              <span style={{
                fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase',
                color: 'hsl(var(--muted-foreground))', marginRight: 8,
              }}>{line.role === 'user' ? 'you' : assistantSpeakerLabel.toLowerCase()}</span>
              {line.text}
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
          <button
            type="button"
            disabled={muteDisabled}
            aria-pressed={isMuted}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            onClick={() => setMuted((prev) => !prev)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '12px 22px',
              borderRadius: 999,
              background: isMuted ? 'hsl(var(--muted))' : 'hsl(var(--secondary, var(--muted) / 0.6))',
              color: 'hsl(var(--foreground))',
              border: '1px solid var(--border)',
              cursor: muteDisabled ? 'not-allowed' : 'pointer',
              opacity: muteDisabled ? 0.45 : 1,
              fontSize: 13,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              fontWeight: 500,
            }}
          >
            {isMuted ? <MicOff size={15} aria-hidden="true" /> : <Mic size={15} aria-hidden="true" />}
            <span>{isMuted ? 'Unmute' : 'Mute'}</span>
          </button>

          <button
            ref={endButtonRef}
            type="button"
            onClick={() => void handleEnd()}
            style={{
              padding: '12px 32px', borderRadius: 999,
              background: 'hsl(0 70% 50%)', color: 'white',
              border: 'none', cursor: 'pointer',
              fontSize: 13, letterSpacing: '0.08em', textTransform: 'uppercase',
              fontWeight: 500,
            }}
          >
            End call
          </button>
        </div>
      </div>
      {/* Hidden hook to capture transcript via onMessage callbacks */}
      <TranscriptCapture
        onLine={(line) => {
          transcriptRef.current = [...transcriptRef.current, line];
          setTranscript(transcriptRef.current);
        }}
      />
    </div>
  );
}

function TranscriptCapture({ onLine }: { onLine: (line: TranscriptLine) => void }) {
  // Re-subscribe via useConversation with onMessage callback
  useConversation({
    onMessage: (msg: { source?: string; message?: string }) => {
      if (msg?.source === 'user' && typeof msg?.message === 'string') {
        onLine({ role: 'user', text: msg.message, ts: Date.now() });
      } else if (msg?.source === 'ai' && typeof msg?.message === 'string') {
        onLine({ role: 'assistant', text: msg.message, ts: Date.now() });
      }
    },
  });
  return null;
}

export function LiveCallOverlay({ open, agentIdOverride, agentLabel, onClose }: Props) {
  if (!open) return null;
  const content = (
    <ConversationProvider>
      <LiveCallInner agentIdOverride={agentIdOverride} agentLabel={agentLabel} onClose={onClose} />
    </ConversationProvider>
  );
  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
}
