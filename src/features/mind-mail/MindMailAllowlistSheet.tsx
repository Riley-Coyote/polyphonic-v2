import { useState } from 'react';
import { Loader2, Plus, Shield, Trash2, X } from 'lucide-react';
import {
  MIND_MAIL_DOMAIN,
  type MindMailAllowlistEntry,
  type MindMailAllowlistEntryType,
  type MindMailbox,
  type MindMailInboundPolicy,
  type MindMailOutboundPolicy,
  type MindMailTrustLevel,
} from './types';

function validateAllowlistPattern(
  entryType: MindMailAllowlistEntryType,
  raw: string,
): { ok: true; normalized: string } | { ok: false; error: string } {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) {
    return { ok: false, error: 'Enter a sender address or domain.' };
  }
  if (/\s/.test(normalized)) {
    return { ok: false, error: 'Remove spaces from the sender address or domain.' };
  }
  if (entryType === 'mind_mailbox') {
    const suffix = `@${MIND_MAIL_DOMAIN}`;
    if (!normalized.endsWith(suffix)) {
      return { ok: false, error: `Mind addresses must end with ${suffix} (e.g. sol${suffix}).` };
    }
    const local = normalized.slice(0, -suffix.length);
    if (!/^[a-z0-9](?:[a-z0-9._-]{0,30}[a-z0-9])?$/.test(local) || local.length < 2) {
      return { ok: false, error: `Enter a valid companion address like sol${suffix}.` };
    }
    return { ok: true, normalized };
  }
  if (entryType === 'domain') {
    const clean = normalized.replace(/^@/, '');
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(clean)) {
      return { ok: false, error: 'Enter a valid domain like studio.org (without @ or https://).' };
    }
    return { ok: true, normalized: clean };
  }
  if (!/^[^\s@]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(normalized)) {
    return { ok: false, error: 'Enter a valid email address like person@example.com.' };
  }
  return { ok: true, normalized };
}

export interface MindMailAllowlistSheetProps {
  mailbox: MindMailbox;
  allowlist: MindMailAllowlistEntry[];
  onClose: () => void;
  onUpdateSettings: (patch: {
    status?: 'active' | 'paused';
    inbound_policy?: MindMailInboundPolicy;
    outbound_policy?: MindMailOutboundPolicy;
    auto_ingest_forwarded?: boolean;
    daily_send_cap?: number;
  }) => Promise<void>;
  onAddAllowlist: (input: {
    entryType: MindMailAllowlistEntryType;
    pattern: string;
    label?: string;
    trustLevel: MindMailTrustLevel;
    requireDmarcPass: boolean;
  }) => Promise<void>;
  onRemoveAllowlist: (entryId: string) => Promise<void>;
  onReleaseMailbox: () => Promise<void>;
}

const INBOUND_CHOICES: Array<{
  id: MindMailInboundPolicy;
  title: string;
  copy: string;
}> = [
  {
    id: 'allowlist_only',
    title: 'Allowlist only',
    copy: 'Only approved senders reach Inbox. Everything else goes to Quarantine.',
  },
  {
    id: 'steward_and_minds',
    title: 'Steward & minds',
    copy: 'Allowlisted senders plus DMARC-verified @mnemos.world minds.',
  },
  {
    id: 'open_quarantine',
    title: 'Open quarantine',
    copy: 'Accepts unknown senders into Quarantine for manual promotion.',
  },
];

const OUTBOUND_CHOICES: Array<{
  id: MindMailOutboundPolicy;
  title: string;
  copy: string;
}> = [
  {
    id: 'draft_only',
    title: 'Draft first',
    copy: 'Every outbound email waits for your explicit approval before sending.',
  },
  {
    id: 'steward_auto_others_draft',
    title: 'Auto for steward',
    copy: 'Can email you directly when untainted; drafts for everyone else.',
  },
  {
    id: 'allowlist_auto',
    title: 'Calm autonomy',
    copy: 'Untainted allowlisted replies may send; tainted mail still requires approval.',
  },
];

export function MindMailAllowlistSheet({
  mailbox,
  allowlist,
  onClose,
  onUpdateSettings,
  onAddAllowlist,
  onRemoveAllowlist,
  onReleaseMailbox,
}: MindMailAllowlistSheetProps) {
  const [entryType, setEntryType] = useState<MindMailAllowlistEntryType>('email');
  const [pattern, setPattern] = useState('');
  const [label, setLabel] = useState('');
  const [requireDmarc, setRequireDmarc] = useState(true);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePatch = async (patch: Parameters<MindMailAllowlistSheetProps['onUpdateSettings']>[0]) => {
    setSaving(true);
    setError(null);
    try {
      await onUpdateSettings(patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update mailbox settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const checked = validateAllowlistPattern(entryType, pattern);
    if ('error' in checked) {
      setError(checked.error);
      return;
    }
    setAdding(true);
    setError(null);
    try {
      const trustLevel: MindMailTrustLevel =
        entryType === 'mind_mailbox' ? 'trusted_mind' : 'trusted_contact';
      await onAddAllowlist({
        entryType,
        pattern: checked.normalized,
        label: label.trim() || undefined,
        trustLevel,
        requireDmarcPass: requireDmarc,
      });
      setPattern('');
      setLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add approved sender.');
    } finally {
      setAdding(false);
    }
  };

  const handleRemove = async (id: string) => {
    setRemovingId(id);
    setError(null);
    try {
      await onRemoveAllowlist(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove sender.');
    } finally {
      setRemovingId(null);
    }
  };

  const handleRelease = async () => {
    setSaving(true);
    setError(null);
    try {
      await onReleaseMailbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not release mailbox address.');
      setConfirmRelease(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mind-mail-sheet" aria-label="Privacy dial and approved senders" data-testid="mind-mail-settings-sheet">
      <div className="mind-mail-sheet__head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Shield size={16} aria-hidden="true" />
          <h3 className="mind-mail-sheet__title">Privacy dial & approved senders</h3>
        </div>
        <button
          type="button"
          className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
          onClick={onClose}
          aria-label="Close privacy settings"
        >
          <X size={14} aria-hidden="true" />
          <span>Done</span>
        </button>
      </div>

      {error ? (
        <div className="mind-mail__notice mind-mail__notice--error" role="alert">
          <span>{error}</span>
        </div>
      ) : null}

      <div className="mind-mail-sheet__section">
        <span className="mind-mail__label">Inbound boundary</span>
        <div className="mind-mail-sheet__grid" role="group" aria-label="Inbound policy">
          {INBOUND_CHOICES.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className="mind-mail-sheet__choice"
              aria-pressed={mailbox.inbound_policy === choice.id}
              disabled={saving}
              onClick={() => void handlePatch({ inbound_policy: choice.id })}
            >
              <span className="mind-mail-sheet__choice-title">{choice.title}</span>
              <span className="mind-mail-sheet__choice-copy ch-consent">{choice.copy}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mind-mail-sheet__section">
        <span className="mind-mail__label">Outbound approval</span>
        <div className="mind-mail-sheet__grid" role="group" aria-label="Outbound policy">
          {OUTBOUND_CHOICES.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className="mind-mail-sheet__choice"
              aria-pressed={mailbox.outbound_policy === choice.id}
              disabled={saving}
              onClick={() => void handlePatch({ outbound_policy: choice.id })}
            >
              <span className="mind-mail-sheet__choice-title">{choice.title}</span>
              <span className="mind-mail-sheet__choice-copy ch-consent">{choice.copy}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mind-mail-sheet__section">
        <span className="mind-mail__label">Capture & limits</span>
        <div className="mind-mail-sheet__row">
          <div>
            <div className="mind-mail-sheet__row-title">Auto-capture forwarded mail</div>
            <div className="mind-mail-sheet__row-sub ch-consent">
              Save Fwd: and +save newsletters, receipts, and itineraries into Mnemos (or Mac pickup queue).
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={mailbox.auto_ingest_forwarded}
            aria-label="Auto-capture forwarded mail"
            className="mind-mail__btn mind-mail__btn--sm"
            disabled={saving}
            onClick={() => void handlePatch({ auto_ingest_forwarded: !mailbox.auto_ingest_forwarded })}
          >
            {mailbox.auto_ingest_forwarded ? 'On' : 'Off'}
          </button>
        </div>

        <div className="mind-mail-sheet__row">
          <div>
            <div className="mind-mail-sheet__row-title">Daily outbound cap</div>
            <div className="mind-mail-sheet__row-sub ch-consent">
              Maximum approved messages this mailbox can send in 24 hours.
            </div>
          </div>
          <select
            aria-label="Daily outbound send cap"
            className="mind-mail__select"
            style={{ width: 'auto', minWidth: 96 }}
            value={mailbox.daily_send_cap}
            disabled={saving}
            onChange={(e) => void handlePatch({ daily_send_cap: Number(e.target.value) })}
          >
            {[5, 10, 25, 50, 100].map((cap) => (
              <option key={cap} value={cap}>
                {cap} / day
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mind-mail-sheet__section">
        <span className="mind-mail__label">Approved senders ({allowlist.length})</span>
        <div className="mind-mail-sheet__allow-list">
          {allowlist.length === 0 ? (
            <div className="mind-mail__notice ch-consent">No approved senders yet. Add your email or trusted contacts below.</div>
          ) : (
            allowlist.map((entry) => (
              <div key={entry.id} className="mind-mail-sheet__row">
                <div style={{ minWidth: 0 }}>
                  <div className="mind-mail-sheet__row-mono">
                    {entry.pattern}
                  </div>
                  <div className="mind-mail-sheet__row-sub ch-consent">
                    {entry.label ? `${entry.label} · ` : ''}
                    {entry.trust_level.replace('_', ' ')}
                    {entry.require_dmarc_pass ? ' · DMARC required' : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                  aria-label={`Remove ${entry.pattern}`}
                  disabled={removingId === entry.id}
                  onClick={() => void handleRemove(entry.id)}
                >
                  {removingId === entry.id ? (
                    <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 size={13} aria-hidden="true" />
                  )}
                </button>
              </div>
            ))
          )}
        </div>

        <form className="mind-mail-sheet__allow-form" onSubmit={handleAdd}>
          <select
            aria-label="Sender type"
            className="mind-mail__select"
            value={entryType}
            onChange={(e) => setEntryType(e.target.value as MindMailAllowlistEntryType)}
            disabled={adding}
          >
            <option value="email">Person (email)</option>
            <option value="mind_mailbox">Mind (@mnemos.world)</option>
            <option value="domain">Domain</option>
          </select>
          <input
            type="text"
            className="mind-mail__input"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder={
              entryType === 'mind_mailbox'
                ? 'sol@mnemos.world'
                : entryType === 'domain'
                  ? 'studio.org'
                  : 'person@example.com'
            }
            aria-label="Approved sender address or domain"
            disabled={adding}
          />
          <input
            type="text"
            className="mind-mail__input"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Optional label"
            aria-label="Sender label"
            disabled={adding}
          />
          <button
            type="submit"
            className="mind-mail__btn mind-mail__btn--primary"
            disabled={adding || !pattern.trim()}
          >
            {adding ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}
            <span>Add</span>
          </button>
        </form>

        <label className="mind-mail-sheet__checkbox ch-consent">
          <input
            type="checkbox"
            checked={requireDmarc}
            onChange={(e) => setRequireDmarc(e.target.checked)}
          />
          <span>Require SPF+DKIM or DMARC verification (recommended against spoofing)</span>
        </label>
      </div>

      <div className="mind-mail-sheet__section">
        <span className="mind-mail__label">Mailbox status</span>
        <div className="mind-mail-sheet__row">
          <div className="mind-mail-sheet__row-status ch-consent">
            {mailbox.status === 'active'
              ? 'Mailbox is active and receiving verified mail.'
              : 'Mailbox is paused; inbound messages are deferred.'}
          </div>
          <div className="mind-mail__actions">
            <button
              type="button"
              className="mind-mail__btn mind-mail__btn--sm"
              disabled={saving}
              onClick={() =>
                void handlePatch({ status: mailbox.status === 'active' ? 'paused' : 'active' })
              }
            >
              {mailbox.status === 'active' ? 'Pause mailbox' : 'Resume mailbox'}
            </button>
            {confirmRelease ? (
              <>
                <button
                  type="button"
                  className="mind-mail__btn mind-mail__btn--danger mind-mail__btn--sm"
                  disabled={saving}
                  onClick={() => void handleRelease()}
                >
                  {saving ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                  <span>Confirm release</span>
                </button>
                <button
                  type="button"
                  className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                  disabled={saving}
                  onClick={() => setConfirmRelease(false)}
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                onClick={() => setConfirmRelease(true)}
              >
                Release address
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
