import { useEffect, useId, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Loader2,
  Lock,
  Paperclip,
  Pencil,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  formatBytesCompact,
  formatMailRelativeTime,
  type MindMailMessage,
  type MindMailThreadSummary,
} from './types';

export interface MindMailThreadViewProps {
  thread: MindMailThreadSummary;
  messages: MindMailMessage[];
  mailboxEmail: string;
  mailboxDisplayName?: string;
  onApproveSend: (messageId: string, approvedVersionHash: string) => Promise<void>;
  onEditDraft: (
    messageId: string,
    patch: { to: string[]; subject: string; textBody: string; approvedVersionHash?: string },
  ) => Promise<void>;
  onRejectDraft: (messageId: string) => Promise<void>;
  onPromoteQuarantined: (messageId: string, trustSender: boolean) => Promise<void>;
  onComposeReply: (input: {
    to: string[];
    subject: string;
    textBody: string;
    inReplyTo: string | null;
    referencesIds: string[];
  }) => Promise<void>;
}

function extractDomain(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf('@');
  return at > 0 ? trimmed.slice(at + 1) : null;
}

function areReplyDomainsAligned(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

function resolveSafeReplyTarget(
  latestInbound: MindMailMessage | null,
  participants: string[],
  mailboxEmail: string,
): string | null {
  const envelopeFrom = latestInbound?.envelope_from?.trim().toLowerCase() || null;
  const replyTo = latestInbound?.reply_to?.trim().toLowerCase() || null;
  if (
    replyTo &&
    envelopeFrom &&
    areReplyDomainsAligned(extractDomain(replyTo), extractDomain(envelopeFrom))
  ) {
    return replyTo;
  }
  return envelopeFrom || participants.find((p) => p.toLowerCase() !== mailboxEmail.toLowerCase()) || null;
}

function formatQuarantineReason(reason: string | null): string {
  switch (reason) {
    case 'envelope_header_mismatch':
      return 'Envelope sender did not match Header From (possible spoofing).';
    case 'dmarc_fail':
    case 'dmarc_alignment_failed':
      return 'DMARC authentication or alignment failed.';
    case 'dkim_alignment_failed':
      return 'DKIM signing domain did not align with the sender domain.';
    case 'auth_verification_failed':
    case 'auth_explicit_fail':
    case 'auth_missing':
      return 'SPF/DKIM verification failed.';
    case 'sender_not_allowlisted':
    case 'unknown_sender_quarantined':
      return 'Sender is not on this companion’s approved allowlist.';
    default:
      return 'Quarantined automatically — zero AI processing or memory writes occurred.';
  }
}

export function MindMailThreadView({
  thread,
  messages,
  mailboxEmail,
  mailboxDisplayName,
  onApproveSend,
  onEditDraft,
  onRejectDraft,
  onPromoteQuarantined,
  onComposeReply,
}: MindMailThreadViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTo, setEditTo] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const editVoiceId = useId();
  const replyVoiceId = useId();

  const senderLabel =
    mailboxDisplayName?.trim() ||
    (() => {
      const local = mailboxEmail.split('@')[0] || 'Mind';
      return local.charAt(0).toUpperCase() + local.slice(1);
    })();

  // Reset inline editor / reply state whenever the selected thread changes.
  useEffect(() => {
    setEditingId(null);
    setReplyOpen(false);
    setReplyBody('');
    setActionError(null);
  }, [thread.id]);

  const latestInbound = [...messages].reverse().find((m) => m.direction === 'inbound') ?? null;
  const replyTarget = resolveSafeReplyTarget(latestInbound, thread.participant_emails, mailboxEmail);

  const beginEdit = (msg: MindMailMessage) => {
    setEditingId(msg.id);
    setEditTo((msg.header_to ?? []).join(', '));
    setEditSubject(msg.subject);
    setEditBody(msg.text_body);
    setActionError(null);
  };

  const handleSaveEdit = async (msg: MindMailMessage) => {
    const recipients = editTo
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0 || !editSubject.trim() || !editBody.trim()) {
      setActionError('Recipient, subject, and message body are required.');
      return;
    }
    setBusyId(msg.id);
    setActionError(null);
    try {
      await onEditDraft(msg.id, {
        to: recipients,
        subject: editSubject.trim(),
        textBody: editBody.trim(),
        approvedVersionHash: msg.approved_version_hash ?? undefined,
      });
      setEditingId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not save draft edits.');
    } finally {
      setBusyId(null);
    }
  };

  const handleApprove = async (msg: MindMailMessage) => {
    if (!msg.approved_version_hash) {
      setActionError('Draft is missing its integrity hash; edit and save before sending.');
      return;
    }
    setBusyId(msg.id);
    setActionError(null);
    try {
      await onApproveSend(msg.id, msg.approved_version_hash);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send email.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (msg: MindMailMessage) => {
    setBusyId(msg.id);
    setActionError(null);
    try {
      await onRejectDraft(msg.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not discard draft.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePromote = async (msg: MindMailMessage, trustSender: boolean) => {
    setBusyId(msg.id);
    setActionError(null);
    try {
      await onPromoteQuarantined(msg.id, trustSender);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not move message to Inbox.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateReplyDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget || !replyBody.trim()) return;
    setReplyBusy(true);
    setActionError(null);
    try {
      const subject = /^re\s*:/i.test(thread.subject) ? thread.subject : `Re: ${thread.subject}`;
      const refs = Array.from(
        new Set([
          ...(latestInbound?.references_ids ?? []),
          ...(latestInbound?.rfc_message_id ? [latestInbound.rfc_message_id] : []),
        ]),
      );
      await onComposeReply({
        to: [replyTarget],
        subject,
        textBody: replyBody.trim(),
        inReplyTo: latestInbound?.rfc_message_id ?? null,
        referencesIds: refs,
      });
      setReplyBody('');
      setReplyOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not create reply draft.');
    } finally {
      setReplyBusy(false);
    }
  };

  return (
    <div className="mind-mail__stage" data-testid="mind-mail-thread-view">
      <header className="mind-mail__stage-head">
        <h3 className="mind-mail__stage-title">{thread.subject}</h3>
        <div className="mind-mail__stage-participants">
          {thread.participant_emails.join(' · ')}
        </div>
      </header>

      {actionError ? (
        <div className="mind-mail__notice mind-mail__notice--error" role="alert">
          <span>{actionError}</span>
        </div>
      ) : null}

      <div className="mind-mail__messages">
        {messages.map((msg) => {
          const isDraft = msg.direction === 'outbound' && (msg.status === 'draft' || msg.status === 'approved');
          const isQuarantined = msg.status === 'quarantined';
          const isEditing = editingId === msg.id;
          const isBusy = busyId === msg.id;
          const authVerified =
            msg.dmarc_status === 'pass' || (msg.spf_status === 'pass' && msg.dkim_status === 'pass');

          return (
            <article
              key={msg.id}
              className={[
                'mind-mail__msg',
                isDraft ? 'mind-mail__msg--draft' : '',
                isQuarantined ? 'mind-mail__msg--quarantined' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              data-testid={`mind-mail-msg-${msg.status}`}
            >
              <div className="mind-mail__msg-head">
                <div>
                  <div className="mind-mail__msg-from">
                    {msg.direction === 'outbound'
                      ? `To ${(msg.header_to ?? []).join(', ')}`
                      : msg.header_from_name
                        ? `${msg.header_from_name} <${msg.envelope_from ?? msg.header_from ?? ''}>`
                        : msg.envelope_from ?? msg.header_from ?? 'Unknown sender'}
                  </div>
                  <div className="mind-mail__msg-meta">
                    <span>{formatMailRelativeTime(msg.sent_at || msg.received_at || msg.created_at)}</span>
                    {msg.direction === 'inbound' && authVerified && !isQuarantined ? (
                      <span className="mind-mail__auth-badge ch-consent">
                        <ShieldCheck size={13} aria-hidden="true" />
                        <span>DMARC / Auth verified</span>
                      </span>
                    ) : null}
                    {msg.matched_trust_level ? (
                      <span className="mind-mail__tag">{msg.matched_trust_level.replace('_', ' ')}</span>
                    ) : null}
                    {msg.is_forwarded_capture && msg.engram_ids.length > 0 ? (
                      <span className="mind-mail__tag">Captured to Mnemos</span>
                    ) : null}
                    {msg.local_sync_status === 'pending_mac' ? (
                      <span className="mind-mail__tag">Queued for Mac Mnemos</span>
                    ) : null}
                    {msg.direction === 'outbound' ? (
                      <span className="mind-mail__tag">
                        {msg.status === 'draft'
                          ? 'Draft awaiting approval'
                          : msg.status === 'approved'
                            ? 'Approved · awaiting worker'
                            : msg.status}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {isQuarantined ? (
                <div className="mind-mail__quarantine-bar ch-consent" role="status">
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                    <AlertTriangle size={15} className="mind-mail__quarantine-icon" aria-hidden="true" />
                    <span>
                      {formatQuarantineReason(msg.quarantine_reason)}
                      {msg.quarantine_reason === 'envelope_header_mismatch' &&
                      msg.envelope_from &&
                      msg.header_from &&
                      msg.envelope_from !== msg.header_from
                        ? ` (SMTP envelope: ${msg.envelope_from} · Claimed From: ${msg.header_from})`
                        : ''}
                    </span>
                  </div>
                  <div className="mind-mail__actions">
                    <button
                      type="button"
                      className="mind-mail__btn mind-mail__btn--sm"
                      disabled={isBusy}
                      onClick={() => void handlePromote(msg, false)}
                    >
                      Move to Inbox
                    </button>
                    <button
                      type="button"
                      className="mind-mail__btn mind-mail__btn--sm mind-mail__btn--primary"
                      disabled={isBusy}
                      onClick={() => void handlePromote(msg, true)}
                    >
                      <UserCheck size={13} aria-hidden="true" />
                      <span>Trust sender</span>
                    </button>
                  </div>
                </div>
              ) : null}

              {isEditing ? (
                <div className="mind-mail__form">
                  <p id={editVoiceId} className="mind-mail__voice ch-consent">
                    <span className="mind-mail__voice-self">
                      {senderLabel} ({mailboxEmail})
                    </span>
                    <span className="mind-mail__voice-part">
                      to {editTo.trim() || (msg.header_to ?? []).join(', ') || 'recipient'}
                    </span>
                    <span className="mind-mail__voice-part">sends after your approval</span>
                  </p>
                  <div className="mind-mail__field">
                    <label className="mind-mail__label" htmlFor={`edit-to-${msg.id}`}>To</label>
                    <input
                      id={`edit-to-${msg.id}`}
                      type="text"
                      className="mind-mail__input"
                      aria-describedby={editVoiceId}
                      value={editTo}
                      onChange={(e) => setEditTo(e.target.value)}
                      disabled={isBusy}
                    />
                  </div>
                  <div className="mind-mail__field">
                    <label className="mind-mail__label" htmlFor={`edit-subj-${msg.id}`}>Subject</label>
                    <input
                      id={`edit-subj-${msg.id}`}
                      type="text"
                      className="mind-mail__input"
                      aria-describedby={editVoiceId}
                      value={editSubject}
                      onChange={(e) => setEditSubject(e.target.value)}
                      disabled={isBusy}
                    />
                  </div>
                  <div className="mind-mail__field">
                    <label className="mind-mail__label" htmlFor={`edit-body-${msg.id}`}>Message</label>
                    <textarea
                      id={`edit-body-${msg.id}`}
                      className="mind-mail__textarea"
                      aria-describedby={editVoiceId}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      disabled={isBusy}
                    />
                  </div>
                  <div className="mind-mail__actions">
                    <button
                      type="button"
                      className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
                      disabled={isBusy}
                      onClick={() => void handleSaveEdit(msg)}
                    >
                      {isBusy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
                      <span>Save draft</span>
                    </button>
                    <button
                      type="button"
                      className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                      disabled={isBusy}
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mind-mail__msg-body">{msg.text_body || '(empty message body)'}</p>
              )}

              {msg.attachment_refs && msg.attachment_refs.length > 0 ? (
                <div className="mind-mail__attachments" aria-label="Private attachments">
                  {msg.attachment_refs.map((att) => (
                    <span key={att.r2_key} className="mind-mail__att-chip" title={`${att.mime_type} · Stored privately in R2`}>
                      <Paperclip size={13} aria-hidden="true" />
                      <span>{att.filename}</span>
                      <span>· {formatBytesCompact(att.byte_size)}</span>
                      <Lock size={12} aria-hidden="true" />
                    </span>
                  ))}
                </div>
              ) : null}

              {msg.error_message ? (
                <div className="mind-mail__notice mind-mail__notice--error" role="alert">
                  <span>{msg.error_message}</span>
                </div>
              ) : null}

              {isDraft && !isEditing ? (
                <footer className="mind-mail__draft-foot">
                  <span className="mind-mail__hash" title={msg.approved_version_hash ?? undefined}>
                    {msg.approved_version_hash
                      ? `hash · ${msg.approved_version_hash.slice(0, 10)}`
                      : 'unhashed draft'}
                    {msg.untrusted_origin ? ' · review required' : ''}
                  </span>
                  <div className="mind-mail__actions">
                    <button
                      type="button"
                      className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                      disabled={isBusy}
                      onClick={() => void handleReject(msg)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      <span>Discard</span>
                    </button>
                    <button
                      type="button"
                      className="mind-mail__btn mind-mail__btn--sm"
                      disabled={isBusy}
                      onClick={() => beginEdit(msg)}
                    >
                      <Pencil size={13} aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
                      disabled={isBusy}
                      onClick={() => void handleApprove(msg)}
                      data-testid="mind-mail-approve-send"
                    >
                      {isBusy ? (
                        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Send size={13} aria-hidden="true" />
                      )}
                      <span>{isBusy ? 'Sending…' : 'Approve & Send'}</span>
                    </button>
                  </div>
                </footer>
              ) : null}
            </article>
          );
        })}
      </div>

      {latestInbound && latestInbound.status !== 'quarantined' && replyTarget ? (
        replyOpen ? (
          <form className="mind-mail__form" onSubmit={handleCreateReplyDraft}>
            <p id={replyVoiceId} className="mind-mail__voice ch-consent">
              <span className="mind-mail__voice-self">
                {senderLabel} ({mailboxEmail})
              </span>
              <span className="mind-mail__voice-part">to {replyTarget}</span>
              <span className="mind-mail__voice-part">waits for your approval</span>
            </p>
            <div className="mind-mail__field">
              <label className="mind-mail__label" htmlFor="mind-mail-reply-draft">
                Draft reply to {replyTarget}
              </label>
              <textarea
                id="mind-mail-reply-draft"
                className="mind-mail__textarea"
                aria-describedby={replyVoiceId}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write a reply draft to review and send…"
                disabled={replyBusy}
              />
            </div>
            <div className="mind-mail__actions">
              <button
                type="submit"
                className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
                disabled={replyBusy || !replyBody.trim()}
              >
                {replyBusy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
                <span>Save reply draft</span>
              </button>
              <button
                type="button"
                className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
                disabled={replyBusy}
                onClick={() => setReplyOpen(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="mind-mail__actions">
            <button
              type="button"
              className="mind-mail__btn mind-mail__btn--sm"
              onClick={() => setReplyOpen(true)}
            >
              Draft reply
            </button>
          </div>
        )
      ) : null}
    </div>
  );
}
