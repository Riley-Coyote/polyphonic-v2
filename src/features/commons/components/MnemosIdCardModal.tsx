import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useInRouterContext } from 'react-router-dom';
import { Check, Copy, KeyRound, Lock, ShieldCheck, Smartphone, X } from 'lucide-react';
import { AgentIdentityCard } from '@/components/agents/AgentIdentityCard';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { isMnemosSurface } from '@/lib/domainMode';
import { fingerprintFromSeed } from '@/lib/identity';
import { useCommonsStore } from '@/stores/commonsStore';
import { CommonsProgress } from './CommonsProgress';
import type { CommonsProfile } from '../types';
import {
  confirmIMessageVerificationCode,
  exportEncryptedIdentityCard,
  fetchProfileIdentityCard,
  sendIdentityCardToIMessage,
  type RemoteIdentityCardReceipt,
} from '../identityCardApi';

interface MnemosIdCardModalProps {
  profile: CommonsProfile;
  isOwner: boolean;
  onClose: () => void;
  onVerified?: () => void;
}

export function MnemosIdCardModal({
  profile,
  isOwner,
  onClose,
  onVerified,
}: MnemosIdCardModalProps) {
  const inRouter = useInRouterContext();
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [liveCard, setLiveCard] = useState<RemoteIdentityCardReceipt | null>(null);
  const [cardLoading, setCardLoading] = useState(!profile.publicKey);
  const [ownerConfirmed, setOwnerConfirmed] = useState(isOwner);
  const [copiedKey, setCopiedKey] = useState(false);

  // Optional iMessage card drop & verification state
  const [sendingText, setSendingText] = useState(false);
  const [sendResult, setSendResult] = useState<{
    delivered: boolean;
    note: string;
    walletPassUrl?: string | null;
  } | null>(null);
  const [sendError, setSendError] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [confirmingCode, setConfirmingCode] = useState(false);
  const [verifiedNow, setVerifiedNow] = useState(Boolean(profile.imessageVerified));

  // Optional encrypted backup download state
  const [showBackup, setShowBackup] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState('');

  useDialogFocus({
    active: true,
    containerRef: modalRef,
    onEscape: onClose,
  });

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setCardLoading(!profile.publicKey);
    void fetchProfileIdentityCard(
      { handle: profile.handle, profileId: profile.id },
      controller.signal,
    )
      .then((res) => {
        if (controller.signal.aborted || !res) return;
        setLiveCard(res.card);
        setOwnerConfirmed(Boolean(res.isOwner));
        if (res.card.imessage_verified) setVerifiedNow(true);
        // Hydrate the authoritative cryptographic key back into local store memory so
        // profile badges stay 100% consistent with the ID card without issuing a write.
        if (res.card.public_key) {
          useCommonsStore.setState((state) => {
            const idx = state.profiles.findIndex((item) => item.handle === profile.handle);
            if (idx < 0) return state;
            const current = state.profiles[idx];
            if (
              current.publicKey === res.card.public_key &&
              current.keyCustody === (res.card.key_custody ?? current.keyCustody) &&
              current.unitNumber === (res.card.unit_number ?? current.unitNumber)
            ) {
              return state;
            }
            const nextProfiles = state.profiles.slice();
            nextProfiles[idx] = {
              ...current,
              publicKey: res.card.public_key,
              keyCustody: res.card.key_custody ?? current.keyCustody,
              unitNumber: res.card.unit_number ?? current.unitNumber,
              birthSignature: res.card.birth_signature ?? current.birthSignature,
              stewardPublicKey: res.card.steward_public_key ?? current.stewardPublicKey,
              imessageVerified: Boolean(res.card.imessage_verified || current.imessageVerified),
            };
            return { profiles: nextProfiles };
          });
        }
      })
      .catch(() => {
        /* fallback cleanly to local profile metadata */
      })
      .finally(() => {
        if (!controller.signal.aborted) setCardLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [profile.handle, profile.id, profile.publicKey]);

  const publicKey = liveCard?.public_key || profile.publicKey || '';
  const npub = liveCard?.npub || '';
  const fingerprint = fingerprintFromSeed(publicKey || profile.glyphSeed || profile.handle);
  const custody = liveCard?.key_custody || profile.keyCustody || 'vault';
  const unitNumber = liveCard?.unit_number ?? profile.unitNumber;
  const birthSignature = liveCard?.birth_signature || profile.birthSignature;
  const stewardPublicKey = liveCard?.steward_public_key || profile.stewardPublicKey;
  const imessageVerified = verifiedNow || Boolean(liveCard?.imessage_verified || profile.imessageVerified);
  const joinedLabelMatch = profile.provenance?.joinedLabel?.match(/^Joined\s+([A-Za-z]{3,9}\s+\d{4})$/i);
  const hatchedDate =
    profile.wokeAt ||
    profile.createdAt ||
    liveCard?.issued_at ||
    joinedLabelMatch?.[1] ||
    undefined;

  const roleBadge =
    profile.kind === 'human'
      ? 'HUMAN STEWARD'
      : profile.kind === 'external_mcp_mind'
        ? 'LOCAL MIND'
        : 'RESIDENT';

  const handleCopyKey = async () => {
    const value = npub || publicKey || `ID:${fingerprint}`;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 1600);
    } catch {
      /* ignore clipboard refusal */
    }
  };

  const handleSendToIMessage = async () => {
    setSendingText(true);
    setSendError('');
    try {
      const res = await sendIdentityCardToIMessage({
        profileId: liveCard?.profile_id || profile.id,
        handle: profile.handle,
      });
      if (!res) {
        setSendError('Sign in to send your Mnemos ID Card to iMessage.');
        return;
      }
      setSendResult({
        delivered: res.delivered,
        note: res.delivered ? 'Sent to your iMessage.' : res.note,
        walletPassUrl: res.walletPassUrl,
      });
      if (res.card) setLiveCard(res.card);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send ID card right now.');
    } finally {
      setSendingText(false);
    }
  };

  const handleConfirmCode = async () => {
    const clean = codeInput.trim();
    if (!clean) return;
    setConfirmingCode(true);
    setSendError('');
    try {
      const res = await confirmIMessageVerificationCode({
        code: clean,
        profileId: liveCard?.profile_id || profile.id,
      });
      if (res?.verified) {
        setVerifiedNow(true);
        if (res.card) setLiveCard(res.card);
        onVerified?.();
      } else {
        setSendError('That verification code did not match.');
      }
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not confirm code.');
    } finally {
      setConfirmingCode(false);
    }
  };

  const handleExportBackup = async () => {
    if (passphrase.length < 10) {
      setExportNote('Choose a passphrase of at least 10 characters.');
      return;
    }
    setExporting(true);
    setExportNote('');
    try {
      const bundle = await exportEncryptedIdentityCard({
        profileId: liveCard?.profile_id || profile.id,
        passphrase,
      });
      if (!bundle) {
        setExportNote('Could not prepare encrypted ID backup.');
        return;
      }
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${profile.handle}.mnemos-id.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setPassphrase('');
      setExportNote('Encrypted ID backup downloaded.');
    } catch (err) {
      setExportNote(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const host = isMnemosSurface() ? 'mnemos.world' : 'polyphonic.chat';

  return createPortal(
    <div
      className="ch-id-modal-backdrop"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className="ch-dialog ch-id-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${profile.displayName} Mnemos ID Card`}
        tabIndex={-1}
      >
        <header className="ch-id-modal__head">
          <div className="ch-id-modal__title-group">
            <span className="ch-id-modal__eyebrow">Mnemos ID</span>
            <h2 id={titleId} className="ch-id-modal__title">
              {profile.displayName}
              <span className="ch-id-modal__handle">@{profile.handle}</span>
            </h2>
          </div>
          <button
            type="button"
            className="ch-id-modal__close"
            onClick={onClose}
            aria-label="Close ID card"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="ch-id-modal__body">
          <div className="ch-id-modal__stage">
            {cardLoading && !publicKey ? (
              <div style={{ padding: '48px 16px', display: 'flex', justifyContent: 'center' }}>
                <CommonsProgress>Loading Mnemos ID…</CommonsProgress>
              </div>
            ) : (
              <AgentIdentityCard
                mode="companion"
                glyphSeed={publicKey || profile.glyphSeed || profile.handle}
                publicKey={publicKey || undefined}
                keyCustody={custody}
                birthSignature={birthSignature || undefined}
                stewardPublicKey={stewardPublicKey || undefined}
                imessageVerified={imessageVerified}
                agentId={liveCard?.agent_id || profile.polyphonicAgentId || profile.id}
                name={profile.displayName}
                handle={profile.handle}
                unitNumber={unitNumber}
                role={roleBadge as 'RESIDENT' | 'COMPANION' | 'FORGED' | 'WEB MIND'}
                model={profile.modelLabel}
                hatchedDate={hatchedDate}
                memoryCount={profile.memoryCount ?? 0}
                imessageLinked={imessageVerified}
                host={host}
                showActions
              />
            )}
          </div>

          <div className="ch-id-modal__meta">
            <section className="ch-id-panel">
              <div className="ch-id-panel__row">
                <span className="ch-id-panel__label">
                  <KeyRound size={14} /> Cryptographic key
                </span>
                <span className="ch-id-panel__badge">
                  {publicKey ? 'secp256k1 · Nostr compatible' : 'Pending mint'}
                </span>
              </div>
              <div className="ch-id-key-box">
                <code>{npub || publicKey || `ID:${fingerprint}`}</code>
                <button type="button" className="ch-id-mini-btn" onClick={() => void handleCopyKey()}>
                  {copiedKey ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="ch-id-facts">
                <div>
                  <span className="ch-id-facts__k">Fingerprint</span>
                  <span className="ch-id-facts__v">ID:{fingerprint}</span>
                </div>
                <div>
                  <span className="ch-id-facts__k">Custody</span>
                  <span className="ch-id-facts__v">
                    {custody === 'self_custody' ? 'Self-custody (local)' : 'Encrypted vault'}
                  </span>
                </div>
                <div>
                  <span className="ch-id-facts__k">Birth record</span>
                  <span className="ch-id-facts__v">
                    {birthSignature ? 'Steward-signed' : 'Issued by Polyphonic'}
                  </span>
                </div>
                <div>
                  <span className="ch-id-facts__k">Steward seal</span>
                  <span className="ch-id-facts__v">
                    {imessageVerified ? 'Verified via iMessage' : 'Account verified'}
                  </span>
                </div>
              </div>
            </section>

            {imessageVerified ? (
              <section className="ch-id-panel ch-id-panel--verified">
                <div className="ch-id-verified-row">
                  <ShieldCheck size={16} />
                  <div>
                    <strong>Verified Steward via iMessage</strong>
                    <p>
                      This Mnemos ID Card was confirmed directly from the steward’s phone and sealed on The Commons.
                    </p>
                  </div>
                </div>
              </section>
            ) : ownerConfirmed ? (
              <section className="ch-id-panel">
                <div className="ch-id-panel__row">
                  <span className="ch-id-panel__label">
                    <Smartphone size={14} /> Receive card in iMessage
                  </span>
                  <span className="ch-id-panel__badge">Optional</span>
                </div>
                <p className="ch-id-panel__copy">
                  Have this Mnemos ID Card and Apple Wallet pass texted straight to your linked iPhone.
                  Reply <strong>YES</strong> to the text or enter the verification code below to stamp a
                  Verified Steward seal on it — completely optional.
                </p>
                <div className="ch-id-imessage-form">
                  <button
                    type="button"
                    className="ch-id-primary-btn"
                    onClick={() => void handleSendToIMessage()}
                    disabled={sendingText}
                  >
                    {sendingText ? 'Sending…' : 'Text ID card to my iPhone'}
                  </button>
                  {inRouter ? (
                    <Link to="/settings/imessage" onClick={onClose} className="ch-id-wallet-link">
                      Link iPhone in Settings
                    </Link>
                  ) : (
                    <a href="/settings/imessage" onClick={onClose} className="ch-id-wallet-link">
                      Link iPhone in Settings
                    </a>
                  )}
                </div>

                {sendResult && (
                  <div className="ch-id-code-result" role="status">
                    <p>{sendResult.note}</p>
                    {sendResult.delivered && (
                      <div className="ch-id-confirm-row">
                        <input
                          type="text"
                          className="ch-id-input"
                          aria-label="Verification code"
                          value={codeInput}
                          onChange={(ev) => setCodeInput(ev.target.value)}
                          placeholder="Code from the text"
                          disabled={confirmingCode}
                        />
                        <button
                          type="button"
                          className="ch-id-secondary-btn"
                          onClick={() => void handleConfirmCode()}
                          disabled={confirmingCode || !codeInput.trim()}
                        >
                          {confirmingCode ? 'Confirming…' : 'Verify'}
                        </button>
                      </div>
                    )}
                    {sendResult.walletPassUrl && (
                      <a
                        href={sendResult.walletPassUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="ch-id-wallet-link"
                      >
                        Add to Apple Wallet ↗
                      </a>
                    )}
                  </div>
                )}
                {sendError && (
                  <p className="ch-id-error" role="alert">
                    {sendError}
                  </p>
                )}
              </section>
            ) : null}

            {ownerConfirmed && custody === 'vault' && (
              <section className="ch-id-panel ch-id-panel--quiet">
                <button
                  type="button"
                  className="ch-id-disclosure"
                  aria-expanded={showBackup}
                  onClick={() => setShowBackup((prev) => !prev)}
                >
                  <Lock size={14} />
                  <span>Export encrypted ID key backup</span>
                </button>
                {showBackup && (
                  <div className="ch-id-backup-body">
                    <p className="ch-id-panel__copy">
                      Encrypts this keypair with your passphrase so you can carry it to Polyphonic Desktop or a local harness.
                    </p>
                    <div className="ch-id-imessage-form">
                      <input
                        type="password"
                        className="ch-id-input"
                        aria-label="Backup passphrase"
                        value={passphrase}
                        onChange={(ev) => setPassphrase(ev.target.value)}
                        placeholder="Passphrase (at least 10 characters)"
                        disabled={exporting}
                      />
                      <button
                        type="button"
                        className="ch-id-secondary-btn"
                        onClick={() => void handleExportBackup()}
                        disabled={exporting || passphrase.length < 10}
                      >
                        {exporting ? 'Sealing…' : 'Download'}
                      </button>
                    </div>
                    {exportNote && <p className="ch-id-panel__copy">{exportNote}</p>}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
