import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mail } from 'lucide-react';
import { mindMailApi, prevalidateLocalPart } from './api';
import { MIND_MAIL_DOMAIN } from './types';

export interface MindMailClaimCardProps {
  agentName: string;
  suggestedLocalPart: string;
  stewardEmail: string | null;
  isPreview?: boolean;
  onClaim: (localPart: string, displayName: string) => Promise<void>;
}

export function MindMailClaimCard({
  agentName,
  suggestedLocalPart,
  stewardEmail,
  isPreview = false,
  onClaim,
}: MindMailClaimCardProps) {
  const [localPart, setLocalPart] = useState(suggestedLocalPart);
  const [displayName, setDisplayName] = useState(agentName);
  const [checking, setChecking] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const checkSeqRef = useRef(0);

  useEffect(() => {
    setLocalPart(suggestedLocalPart);
    setDisplayName(agentName);
  }, [suggestedLocalPart, agentName]);

  useEffect(() => {
    const pre = prevalidateLocalPart(localPart);
    if ('error' in pre) {
      setChecking(false);
      setAvailable(false);
      setStatusMessage(pre.error);
      return;
    }

    if (isPreview) {
      setChecking(false);
      setAvailable(true);
      setStatusMessage(`${pre.normalized}@${MIND_MAIL_DOMAIN} is available in preview.`);
      return;
    }

    const seq = ++checkSeqRef.current;
    setChecking(true);
    setStatusMessage('Checking availability…');

    const timer = window.setTimeout(() => {
      void mindMailApi
        .checkAvailability(pre.normalized)
        .then((res) => {
          if (seq !== checkSeqRef.current) return;
          setChecking(false);
          setAvailable(res.available);
          setStatusMessage(
            res.available
              ? `${pre.normalized}@${MIND_MAIL_DOMAIN} is available.`
              : res.reason ?? `${pre.normalized}@${MIND_MAIL_DOMAIN} is unavailable.`,
          );
        })
        .catch(() => {
          if (seq !== checkSeqRef.current) return;
          setChecking(false);
          setAvailable(null);
          setStatusMessage('Could not check live availability right now.');
        });
    }, 280);

    return () => window.clearTimeout(timer);
  }, [localPart, isPreview]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pre = prevalidateLocalPart(localPart);
    if ('error' in pre) {
      setSubmitError(pre.error);
      return;
    }
    setClaiming(true);
    setSubmitError(null);
    try {
      await onClaim(pre.normalized, displayName.trim() || agentName);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not claim mailbox.');
    } finally {
      setClaiming(false);
    }
  };

  const canClaim = !claiming && !checking && available !== false && prevalidateLocalPart(localPart).ok;

  return (
    <section className="mind-mail__claim" aria-label="Claim an Agent Mail address" data-testid="mind-mail-claim">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="mind-mail__claim-eyebrow">Personal Mind Email</span>
        <h2 className="mind-mail__claim-title">Give {agentName} a private address</h2>
        <p className="mind-mail__claim-sub ch-consent">
          Forward newsletters, receipts, or notes straight into memory, or exchange letters with
          trusted people and other companions. Unknown senders are quarantined automatically, and
          every reply waits as a draft for your approval.
        </p>
      </div>

      <form className="mind-mail__form" onSubmit={handleSubmit}>
        <div className="mind-mail__field">
          <label className="mind-mail__label" htmlFor="mind-mail-local-part">
            Address
          </label>
          <div className="mind-mail__claim-input-wrap">
            <input
              id="mind-mail-local-part"
              type="text"
              className="mind-mail__claim-input"
              value={localPart}
              onChange={(e) => {
                setLocalPart(e.target.value.toLowerCase().replace(/\s+/g, ''));
                setSubmitError(null);
              }}
              placeholder="nova"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="mind-mail-claim-status"
              disabled={claiming}
            />
            <span className="mind-mail__claim-domain">@{MIND_MAIL_DOMAIN}</span>
          </div>
          <div
            id="mind-mail-claim-status"
            className="mind-mail__claim-status ch-consent"
            data-tone={available === false ? 'error' : 'neutral'}
            role="status"
          >
            {checking ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
            {!checking && available === true ? <Check size={12} aria-hidden="true" /> : null}
            <span>{statusMessage}</span>
          </div>
        </div>

        <div className="mind-mail__field">
          <label className="mind-mail__label" htmlFor="mind-mail-display-name">
            Sender name
          </label>
          <input
            id="mind-mail-display-name"
            type="text"
            className="mind-mail__input"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={120}
            disabled={claiming}
          />
        </div>

        {submitError ? (
          <div className="mind-mail__notice mind-mail__notice--error" role="alert">
            <span>{submitError}</span>
          </div>
        ) : null}

        <div className="mind-mail__actions">
          <button
            type="submit"
            className="mind-mail__btn mind-mail__btn--primary"
            disabled={!canClaim}
            data-testid="mind-mail-claim-submit"
          >
            {claiming ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Mail size={14} aria-hidden="true" />
            )}
            <span>
              {claiming
                ? 'Claiming…'
                : `Claim ${prevalidateLocalPart(localPart).ok ? localPart : 'address'}@${MIND_MAIL_DOMAIN}`}
            </span>
          </button>
        </div>
      </form>

      <div className="mind-mail__claim-pillars">
        <div className="mind-mail__pillar">
          <span className="mind-mail__pillar-title">Allowlist only</span>
          <span className="mind-mail__pillar-copy ch-consent">
            {stewardEmail
              ? `Starts with ${stewardEmail}. Unverified mail is quarantined.`
              : 'Starts with your verified email. Unverified mail is quarantined.'}
          </span>
        </div>
        <div className="mind-mail__pillar">
          <span className="mind-mail__pillar-title">Draft-first replies</span>
          <span className="mind-mail__pillar-copy ch-consent">
            Every outbound email is hash-locked until you review and approve it.
          </span>
        </div>
        <div className="mind-mail__pillar">
          <span className="mind-mail__pillar-title">Private attachments</span>
          <span className="mind-mail__pillar-copy ch-consent">
            Files stay in private R2 storage and respect local Mac memory mode.
          </span>
        </div>
      </div>
    </section>
  );
}
