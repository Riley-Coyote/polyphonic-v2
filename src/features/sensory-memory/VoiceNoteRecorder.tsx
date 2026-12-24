import './sensory-memory.css';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines, BookmarkCheck, Loader2, Pause, Play, Square, X } from 'lucide-react';
import { cancelChatAttachment, uploadChatAttachment } from '@/lib/attachmentApi';
import { useAttachmentStore } from '@/stores/attachmentStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useThreadStore } from '@/stores/threadStore';
import { recordVoiceNoteMemory } from './api';
import { formatSensoryDuration } from './types';

export interface VoiceNoteRecorderProps {
  disabled?: boolean;
  trayHostRef?: RefObject<HTMLDivElement | null>;
}

const MAX_RECORDING_SECONDS = 300;
const WAVE_BAR_COUNT = 24;

function extensionForAudioMime(mime: string, fallbackExt: string): string {
  const base = mime.toLowerCase().split(';')[0].trim();
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a') return 'm4a';
  if (base === 'audio/ogg') return 'ogg';
  if (base === 'audio/wav' || base === 'audio/x-wav') return 'wav';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'mp3';
  if (base === 'audio/webm') return 'webm';
  return fallbackExt;
}

function pickRecorderMime(): { mimeType: string; ext: string; cleanMime: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm', cleanMime: 'audio/webm' };
  }
  const candidates = [
    { mimeType: 'audio/mp4', ext: 'm4a', cleanMime: 'audio/mp4' },
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm', cleanMime: 'audio/webm' },
    { mimeType: 'audio/webm', ext: 'webm', cleanMime: 'audio/webm' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg', cleanMime: 'audio/ogg' },
  ];
  for (const item of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(item.mimeType)) {
      return item;
    }
  }
  return { mimeType: '', ext: 'webm', cleanMime: 'audio/webm' };
}

function isMediaRecorderSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

export function VoiceNoteRecorder({ disabled = false, trayHostRef }: VoiceNoteRecorderProps) {
  const [supported] = useState<boolean>(() => isMediaRecorderSupported());
  const [phase, setPhase] = useState<'idle' | 'recording' | 'uploading' | 'ready' | 'error'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [waveBars, setWaveBars] = useState<number[]>(() => Array(WAVE_BAR_COUNT).fill(18));
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [storeAttachmentId, setStoreAttachmentId] = useState<string | null>(null);
  const [remoteAttachmentId, setRemoteAttachmentId] = useState<string | null>(null);
  const [savedToMnemos, setSavedToMnemos] = useState(false);
  const [savingToMnemos, setSavingToMnemos] = useState(false);

  const pendingAttachments = useAttachmentStore((s) => s.pending);
  const addAttachments = useAttachmentStore((s) => s.add);
  const removeAttachment = useAttachmentStore((s) => s.remove);
  const setAttachmentStatus = useAttachmentStore((s) => s.setStatus);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const currentThreadId = useThreadStore((s) => s.currentThreadId);
  const isCreditChatThread = useThreadStore((s) => {
    const active = s.threads.find((t) => t.id === s.currentThreadId);
    return active?.funding_mode === 'account_credits';
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const recordedDurationRef = useRef(0);
  const recordedFormatRef = useRef<{ ext: string; cleanMime: string }>({ ext: 'webm', cleanMime: 'audio/webm' });
  const discardOnStopRef = useRef(false);

  const stopMediaCapture = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const resetLocalPreview = useCallback(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    setPreviewPlaying(false);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      previewUrlRef.current = null;
      return null;
    });
    setPhase('idle');
    setElapsedSeconds(0);
    setUploadProgress(0);
    setErrorText(null);
    setStoreAttachmentId(null);
    setRemoteAttachmentId(null);
    setSavedToMnemos(false);
    setSavingToMnemos(false);
  }, []);

  // Once the user sends the message, ChatView clears `useAttachmentStore.pending`.
  // Mirror that cleanly by resetting our preview tray back to idle.
  useEffect(() => {
    if (!storeAttachmentId) return;
    if (phase !== 'ready' && phase !== 'uploading') return;
    const stillPending = pendingAttachments.some((item) => item.id === storeAttachmentId);
    if (!stillPending) {
      resetLocalPreview();
    }
  }, [pendingAttachments, phase, resetLocalPreview, storeAttachmentId]);

  useEffect(() => {
    return () => {
      discardOnStopRef.current = true;
      abortRef.current?.abort();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          /* ignore */
        }
      }
      stopMediaCapture();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, [stopMediaCapture]);

  const uploadRecordedBlob = useCallback(async (blob: Blob, durationSec: number) => {
    const { ext, cleanMime } = recordedFormatRef.current;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const file = new File([blob], `voice-note-${stamp}.${ext}`, { type: cleanMime });
    const objectUrl = URL.createObjectURL(blob);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      previewUrlRef.current = objectUrl;
      return objectUrl;
    });
    setPhase('uploading');
    setUploadProgress(4);
    setErrorText(null);

    const [queued] = addAttachments([file]);
    const localId = queued.id;
    setStoreAttachmentId(localId);

    const controller = new AbortController();
    abortRef.current = controller;
    setAttachmentStatus(localId, 'uploading', { progress: 4, abortController: controller, error: undefined });

    try {
      const descriptor = await uploadChatAttachment(
        file,
        currentThreadId ? { threadId: currentThreadId } : {},
        {
          signal: controller.signal,
          onState: ({ status, progress, descriptor: nextDesc }) => {
            setUploadProgress(progress);
            setAttachmentStatus(localId, status, {
              progress,
              descriptor: nextDesc,
              kind: nextDesc?.kind ?? 'audio',
              url: nextDesc?.preview?.url,
              error: nextDesc?.error,
              abortController: controller,
            });
          },
        },
      );
      setRemoteAttachmentId(descriptor.id);
      setAttachmentStatus(localId, 'ready', {
        progress: 100,
        descriptor,
        kind: descriptor.kind,
        url: descriptor.preview?.url,
        abortController: undefined,
      });
      setUploadProgress(100);
      setPhase('ready');
      recordedDurationRef.current = durationSec;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Voice note upload failed';
      setAttachmentStatus(localId, 'failed', {
        progress: undefined,
        error: msg,
        abortController: undefined,
      });
      setErrorText(msg);
      setPhase('error');
    }
  }, [addAttachments, currentThreadId, setAttachmentStatus]);

  const stopRecording = useCallback((discard = false) => {
    discardOnStopRef.current = discard;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        if (!discard && recorder.state === 'recording' && typeof recorder.requestData === 'function') {
          recorder.requestData();
        }
        recorder.stop();
      } catch {
        stopMediaCapture();
        if (discard) resetLocalPreview();
      }
    } else {
      stopMediaCapture();
      if (discard) resetLocalPreview();
    }
  }, [resetLocalPreview, stopMediaCapture]);

  const startRecording = useCallback(async () => {
    if (!supported || disabled || phase === 'recording') return;
    // Clean up any previous un-sent voice note before starting a fresh recording
    // so we never orphan stale attachments in `useAttachmentStore`.
    if (storeAttachmentId) {
      abortRef.current?.abort();
      removeAttachment(storeAttachmentId);
    }
    if (remoteAttachmentId) {
      void cancelChatAttachment(remoteAttachmentId).catch(() => {});
    }
    if (phase !== 'idle') {
      resetLocalPreview();
    }
    setErrorText(null);
    setSavedToMnemos(false);
    discardOnStopRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const format = pickRecorderMime();
      recordedFormatRef.current = { ext: format.ext, cleanMime: format.cleanMime };
      const recorder = format.mimeType
        ? new MediaRecorder(stream, { mimeType: format.mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      // Live monochrome amplitude bars via Web Audio AnalyserNode
      // Under prefers-reduced-motion: render calm static bars with zero rAF churn.
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (prefersReducedMotion) {
        setWaveBars(
          Array.from({ length: WAVE_BAR_COUNT }, (_, i) =>
            Math.max(22, Math.min(72, Math.round(34 + Math.sin(i * 0.9) * 24 + (i % 2) * 8))),
          ),
        );
      } else if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (document.hidden) {
              rafRef.current = requestAnimationFrame(tick);
              return;
            }
            analyser.getByteFrequencyData(data);
            const nextBars: number[] = [];
            for (let i = 0; i < WAVE_BAR_COUNT; i += 1) {
              const bucket = data[Math.min(data.length - 1, Math.floor((i / WAVE_BAR_COUNT) * data.length))] ?? 0;
              nextBars.push(Math.max(14, Math.min(100, Math.round((bucket / 255) * 100))));
            }
            setWaveBars(nextBars);
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        } catch {
          /* continue without live spectrum if AudioContext is blocked */
        }
      }

      const startedAt = Date.now();
      setElapsedSeconds(0);
      recordedDurationRef.current = 0;

      timerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - startedAt) / 1000);
        setElapsedSeconds(secs);
        recordedDurationRef.current = secs;
        if (secs >= MAX_RECORDING_SECONDS) {
          stopRecording(false);
        }
      }, 250);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stopMediaCapture();
        const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        if (discardOnStopRef.current || chunksRef.current.length === 0) {
          resetLocalPreview();
          return;
        }
        const actualCleanMime = (recorder.mimeType || format.cleanMime).split(';')[0].trim() || format.cleanMime;
        const actualExt = extensionForAudioMime(actualCleanMime, format.ext);
        recordedFormatRef.current = { ext: actualExt, cleanMime: actualCleanMime };
        const blob = new Blob(chunksRef.current, { type: actualCleanMime });
        void uploadRecordedBlob(blob, durationSec);
      };

      recorder.start(250);
      setPhase('recording');
    } catch (err) {
      stopMediaCapture();
      setErrorText(err instanceof Error ? err.message : 'Microphone access was denied');
      setPhase('error');
    }
  }, [disabled, phase, remoteAttachmentId, removeAttachment, resetLocalPreview, stopMediaCapture, stopRecording, storeAttachmentId, supported, uploadRecordedBlob]);

  const discardVoiceNote = useCallback(() => {
    if (phase === 'recording') {
      stopRecording(true);
      return;
    }
    abortRef.current?.abort();
    if (storeAttachmentId) {
      removeAttachment(storeAttachmentId);
    }
    if (remoteAttachmentId) {
      void cancelChatAttachment(remoteAttachmentId).catch(() => {});
    }
    resetLocalPreview();
  }, [phase, remoteAttachmentId, removeAttachment, resetLocalPreview, stopRecording, storeAttachmentId]);

  const handleSaveDirectlyToMnemos = useCallback(async () => {
    if (!remoteAttachmentId || savingToMnemos || savedToMnemos) return;
    setSavingToMnemos(true);
    setErrorText(null);
    try {
      const res = await recordVoiceNoteMemory({
        attachmentId: remoteAttachmentId,
        agentId: activeAgentId || 'luca',
        threadId: currentThreadId,
        durationSeconds: recordedDurationRef.current || elapsedSeconds,
      });
      if (!res.ok) {
        setErrorText(res.error || 'Could not save voice memory');
      } else if (res.skipped) {
        if (res.skip_reason === 'mac_memory_mode') {
          setErrorText('Mac Memory Mode is active; cloud voice memory skipped.');
        } else if (res.skip_reason === 'credit_chat_isolated') {
          setErrorText('Credit chats stay isolated from cloud voice memory.');
        } else {
          setErrorText('Voice memory was skipped.');
        }
      } else {
        setSavedToMnemos(true);
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Could not save voice memory');
    } finally {
      setSavingToMnemos(false);
    }
  }, [activeAgentId, currentThreadId, elapsedSeconds, remoteAttachmentId, savedToMnemos, savingToMnemos]);

  const togglePreviewPlayback = useCallback(() => {
    const audio = previewAudioRef.current;
    if (!audio || !previewUrl) return;
    if (previewPlaying) {
      audio.pause();
      setPreviewPlaying(false);
    } else {
      void audio.play().then(() => setPreviewPlaying(true)).catch(() => setPreviewPlaying(false));
    }
  }, [previewPlaying, previewUrl]);

  if (!supported) return null;

  const trayContent = phase !== 'idle' ? (
    <div className="poly-voice-note-tray" role="region" aria-label="Voice note recorder" data-testid="voice-note-tray">
      {previewUrl ? (
        <audio
          ref={previewAudioRef}
          src={previewUrl}
          onEnded={() => setPreviewPlaying(false)}
          onPause={() => setPreviewPlaying(false)}
        />
      ) : null}

      {phase === 'recording' ? (
        <>
          <span className="poly-voice-note-dot" aria-hidden="true" />
          <span className="poly-voice-note-timer">{formatSensoryDuration(elapsedSeconds)}</span>
          <div className="poly-voice-note-wave" aria-hidden="true">
            {waveBars.map((pct, idx) => (
              <span key={idx} style={{ height: `${pct}%` }} />
            ))}
          </div>
          <button
            type="button"
            className="poly-voice-note-ctl"
            onClick={() => stopRecording(false)}
            aria-label="Finish recording voice note"
          >
            <Square size={10} fill="currentColor" aria-hidden="true" />
            Done
          </button>
          <button
            type="button"
            className="poly-voice-note-ctl"
            onClick={discardVoiceNote}
            aria-label="Cancel voice note"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </>
      ) : (
        <>
          {previewUrl ? (
            <button
              type="button"
              className="poly-voice-note-ctl"
              onClick={togglePreviewPlayback}
              aria-label={previewPlaying ? 'Pause voice note preview' : 'Play voice note preview'}
            >
              {previewPlaying ? <Pause size={11} aria-hidden="true" /> : <Play size={11} aria-hidden="true" />}
              {formatSensoryDuration(recordedDurationRef.current || elapsedSeconds)}
            </button>
          ) : null}

          <div className="poly-voice-note-wave" aria-hidden="true">
            {waveBars.map((pct, idx) => (
              <span key={idx} style={{ height: `${pct}%` }} />
            ))}
          </div>

          {phase === 'uploading' ? (
            <span className="poly-voice-note-status">
              <Loader2 size={11} className="animate-spin inline mr-1" aria-hidden="true" />
              {uploadProgress}%
            </span>
          ) : phase === 'ready' ? (
            <>
              <span className="poly-voice-note-status">Ready to send</span>
              {!isCreditChatThread ? (
                <button
                  type="button"
                  className="poly-voice-note-ctl"
                  disabled={savingToMnemos || savedToMnemos}
                  onClick={() => void handleSaveDirectlyToMnemos()}
                  title="Remember this voice note directly in Mnemos"
                >
                  <BookmarkCheck size={11} aria-hidden="true" />
                  {savedToMnemos ? 'Kept' : savingToMnemos ? 'Keeping…' : 'Keep'}
                </button>
              ) : null}
            </>
          ) : null}

          {errorText ? <span className="poly-voice-note-error">{errorText}</span> : null}

          <button
            type="button"
            className="poly-voice-note-ctl"
            onClick={discardVoiceNote}
            aria-label="Discard voice note"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  ) : null;

  return (
    <>
      {trayContent
        ? trayHostRef
          ? trayHostRef.current
            ? createPortal(trayContent, trayHostRef.current)
            : null
          : trayContent
        : null}
      <button
        type="button"
        className="poly-voice-note-btn"
        data-recording={phase === 'recording' ? 'true' : undefined}
        disabled={disabled || phase === 'uploading'}
        title={phase === 'recording' ? 'Stop voice note' : 'Record voice note'}
        aria-label={phase === 'recording' ? 'Stop recording voice note' : 'Record voice note'}
        aria-pressed={phase === 'recording'}
        data-testid="voice-note-record-btn"
        onClick={() => {
          if (phase === 'recording') {
            stopRecording(false);
          } else {
            void startRecording();
          }
        }}
      >
        {phase === 'recording' ? (
          <Square size={10} fill="currentColor" aria-hidden="true" />
        ) : (
          <AudioLines size={14} aria-hidden="true" />
        )}
      </button>
    </>
  );
}

export default VoiceNoteRecorder;
