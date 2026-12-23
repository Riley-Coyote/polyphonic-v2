import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, RefreshCw, X } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { messagingChannelsApi } from './api';
import type {
  ChannelMindOption,
  GeneratePairCodeResponse,
  PlatformDescriptor,
  PlatformReadiness,
} from './types';

interface ChannelPairDialogProps {
  platform: PlatformDescriptor;
  readiness?: PlatformReadiness;
  minds: ChannelMindOption[];
  defaultAgentId?: string;
  onClose: () => void;
  onGenerated?: () => void;
}

function formatCountdown(remainingMs: number): string {
  const clamped = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ChannelPairDialog({
  platform,
  readiness,
  minds,
  defaultAgentId = 'luca',
  onClose,
  onGenerated,
}: ChannelPairDialogProps) {
  const [selectedAgentId, setSelectedAgentId] = useState<string>(defaultAgentId);
  const [generated, setGenerated] = useState<GeneratePairCodeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Store parent callbacks in refs so parent re-renders (e.g. 1-second folio clock
  // or listLinks refreshes) never re-trigger pair-code generation in a loop.
  const onGeneratedRef = useRef(onGenerated);
  onGeneratedRef.current = onGenerated;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dialogRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);

  const handleEscape = useCallback(() => {
    onCloseRef.current();
  }, []);

  useDialogFocus({
    active: true,
    containerRef: dialogRef,
    onEscape: handleEscape,
  });

  const generateCode = useCallback(async (agentId: string) => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    setCopiedCommand(false);
    try {
      const res = await messagingChannelsApi.generatePairCode(platform.id, agentId);
      if (seq !== requestSeqRef.current) return;
      setGenerated(res);
      setNowMs(Date.now());
      onGeneratedRef.current?.();
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not generate pairing code');
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [platform.id]);

  // Generate exactly once on mount (or if platform/defaultAgentId genuinely changes)
  useEffect(() => {
    setSelectedAgentId(defaultAgentId);
    void generateCode(defaultAgentId);
    return () => {
      requestSeqRef.current += 1;
    };
  }, [defaultAgentId, generateCode]);

  // Live 1-second expiration countdown
  useEffect(() => {
    if (!generated) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [generated]);

  const expiresMs = generated ? Date.parse(generated.expires_at) : 0;
  const remainingMs = generated ? Math.max(0, expiresMs - nowMs) : 0;
  const isExpired = Boolean(generated && remainingMs <= 0);
  const pairCommand = generated ? `${platform.pairCommandPrefix} ${generated.pair_code}` : '';

  const copyCommand = async () => {
    if (!pairCommand || isExpired) return;
    try {
      await navigator.clipboard.writeText(pairCommand);
      setCopiedCommand(true);
      toast({ title: 'Pairing command copied', description: `Send "${pairCommand}" in ${platform.name}.` });
      window.setTimeout(() => setCopiedCommand(false), 2000);
    } catch {
      toast({ title: 'Copy failed', description: 'Select the code above and copy it manually.', variant: 'destructive' });
    }
  };

  return (
    <div
      className="poly-ch-dialog-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="poly-ch-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="poly-ch-pair-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="poly-ch-dialog__head">
          <div>
            <h2 id="poly-ch-pair-title" className="poly-ch-dialog__title">
              Pair {platform.name}
            </h2>
            <p className="poly-ch-dialog__sub ch-consent">
              Single-use 15-minute code. Only a cryptographic hash is stored on the server — once
              claimed, this code cannot be reused.
            </p>
          </div>
          <button
            type="button"
            className="poly-ch-dialog__close"
            onClick={onClose}
            aria-label="Close pairing dialog"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="poly-ch__mind-row">
          <label htmlFor="poly-ch-pair-mind" className="poly-ch__mind-label">
            Companion for this channel
          </label>
          <div className="poly-ch__select-wrap">
            <select
              id="poly-ch-pair-mind"
              className="poly-ch__select"
              value={selectedAgentId}
              disabled={loading}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedAgentId(next);
                void generateCode(next);
              }}
            >
              {minds.map((mind) => (
                <option key={mind.id} value={mind.id}>
                  {mind.name}
                </option>
              ))}
            </select>
            <ChevronDown size={13} className="poly-ch__select-chevron" aria-hidden="true" />
          </div>
        </div>

        {error ? (
          <div className="poly-ch__error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="poly-ch-dialog__code-box" aria-live="polite">
          {loading && !generated ? (
            <div className="poly-ch-dialog__timer">Generating single-use code…</div>
          ) : generated ? (
            <>
              <div
                className="poly-ch-dialog__code"
                data-expired={isExpired ? 'true' : 'false'}
                data-loading={loading ? 'true' : 'false'}
              >
                {generated.pair_code}
              </div>
              <code className="poly-ch-dialog__command">{pairCommand}</code>
              <div className="poly-ch-dialog__timer">
                {loading
                  ? 'Refreshing code…'
                  : isExpired
                    ? 'Code expired — generate a fresh code to continue.'
                    : `Expires in ${formatCountdown(remainingMs)}`}
              </div>
              <div className="poly-ch-dialog__actions">
                <button
                  type="button"
                  className="poly-ch__btn poly-ch__btn--primary"
                  disabled={isExpired || loading}
                  onClick={() => void copyCommand()}
                >
                  {copiedCommand ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  <span>{copiedCommand ? 'Copied command' : 'Copy pair command'}</span>
                </button>
                <button
                  type="button"
                  className="poly-ch__btn"
                  disabled={loading}
                  onClick={() => void generateCode(selectedAgentId)}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  <span>{loading ? 'Generating…' : 'New code'}</span>
                </button>
              </div>
            </>
          ) : null}
        </div>

        <ol className="poly-ch__steps">
          {platform.setupSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>

        {readiness && !readiness.configured ? (
          <p className="poly-ch__note ch-consent">
            Note: Server webhook credentials for {platform.name} are not active in this environment
            yet. Your pairing code is valid once the webhook endpoint is connected.
          </p>
        ) : null}

        <div className="poly-ch-dialog__footer">
          <button type="button" className="poly-ch__btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
