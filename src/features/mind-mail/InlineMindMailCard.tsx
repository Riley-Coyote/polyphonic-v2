import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Mail,
  MessageSquare,
  Paperclip,
  Pencil,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useMailClientStore } from '@/stores/mailClientStore';
import { mindMailApi } from './api';
import { splitQuotedPlainText } from './MailHtmlView';
import {
  formatMailRelativeTime,
  type InlineMindMailCard,
  type InlineMindMailDraftCard,
  type InlineMindMailPreviewItem,
  type InlineMindMailReadCard,
} from './types';
import './inline-mail-card.css';

interface InlineMindMailCardsProps {
  cards: InlineMindMailCard[];
  /** Skip background status sync against the server (useful in tests/previews). */
  skipRemoteStatusSync?: boolean;
}

function parseEmailList(raw: string): string[] {
  return raw
    .split(/[,\n;]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function formatSenderLabel(from: string, fromName?: string | null): { name: string; addr: string } {
  const cleanName = (fromName || '').trim();
  const cleanFrom = (from || '').trim();
  if (cleanName && cleanName.toLowerCase() !== cleanFrom.toLowerCase()) {
    return { name: cleanName, addr: cleanFrom };
  }
  const angleMatch = cleanFrom.match(/^(.+?)\s*<([^>]+)>$/);
  if (angleMatch) {
    return { name: angleMatch[1].replace(/^["']|["']$/g, '').trim(), addr: angleMatch[2].trim() };
  }
  return { name: cleanFrom || 'Unknown sender', addr: '' };
}

function dispatchReplyPrefill(msg: InlineMindMailPreviewItem) {
  const sender = msg.from_name ? `${msg.from_name} (${msg.from})` : msg.from;
  const prompt = `Draft a reply to "${msg.subject || '(no subject)'}" from ${sender}: `;
  try {
    window.dispatchEvent(
      new CustomEvent('luca:prefill-composer', { detail: { text: prompt, autoSend: false } }),
    );
  } catch {
    /* ignore */
  }
}

function EmailPreviewRow({
  item,
  defaultExpanded,
}: {
  item: InlineMindMailPreviewItem;
  defaultExpanded: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showQuoted, setShowQuoted] = useState(false);
  const sender = formatSenderLabel(item.from, item.from_name);
  const split = splitQuotedPlainText(item.text_body || item.snippet || '');
  const mailHref = item.thread_id
    ? `/mail?thread=${encodeURIComponent(item.thread_id)}`
    : '/mail';

  return (
    <article
      className="inline-mail__item"
      data-expanded={expanded ? 'true' : undefined}
      data-testid="inline-mail-read-item"
    >
      <button
        type="button"
        className="inline-mail__item-head"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="inline-mail__chevron" aria-hidden="true">
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
        <span className="inline-mail__item-summary">
          <span className="inline-mail__item-top">
            <span className="inline-mail__sender-name">{sender.name}</span>
            {sender.addr ? <span className="inline-mail__sender-addr">{sender.addr}</span> : null}
            {item.auth_verified ? (
              <span className="inline-mail__verified" title="Sender verified via DMARC">
                <ShieldCheck size={12} aria-hidden="true" />
              </span>
            ) : null}
            {item.is_forwarded_capture ? (
              <span className="inline-mail__pill">Forwarded</span>
            ) : null}
            <span className="inline-mail__time">{formatMailRelativeTime(item.created_at)}</span>
          </span>
          <span className="inline-mail__subject">{item.subject || '(no subject)'}</span>
          {!expanded && item.snippet ? (
            <span className="inline-mail__snippet">{item.snippet}</span>
          ) : null}
        </span>
      </button>

      {expanded ? (
        <div className="inline-mail__item-body">
          <div className="inline-mail__prose">
            {split.main || <span className="inline-mail__muted">(empty message)</span>}
          </div>

          {split.quoted ? (
            <div className="inline-mail__quoted-wrap">
              <button
                type="button"
                className="inline-mail__quoted-toggle"
                aria-expanded={showQuoted}
                onClick={() => setShowQuoted((v) => !v)}
              >
                {showQuoted ? 'Hide earlier messages' : 'Show earlier messages'}
              </button>
              {showQuoted ? (
                <pre className="inline-mail__quoted-body">{split.quoted}</pre>
              ) : null}
            </div>
          ) : null}

          <div className="inline-mail__item-foot">
            <div className="inline-mail__item-meta">
              {item.attachments_count && item.attachments_count > 0 ? (
                <span className="inline-mail__att-pill">
                  <Paperclip size={11} aria-hidden="true" />
                  <span>
                    {item.attachments_count}{' '}
                    {item.attachments_count === 1 ? 'attachment' : 'attachments'}
                  </span>
                </span>
              ) : null}
            </div>
            <div className="inline-mail__item-actions">
              {item.direction === 'inbound' ? (
                <button
                  type="button"
                  className="inline-mail__btn inline-mail__btn--ghost"
                  onClick={() => dispatchReplyPrefill(item)}
                >
                  <MessageSquare size={12} aria-hidden="true" />
                  <span>Reply in chat</span>
                </button>
              ) : null}
              <Link to={mailHref} className="inline-mail__btn inline-mail__btn--subtle">
                <span>Open in Mail</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function ReadMailCard({ card }: { card: InlineMindMailReadCard }) {
  const listHref = card.mailbox_id
    ? `/mail?mailbox=${encodeURIComponent(card.mailbox_id)}`
    : '/mail';
  const count = card.messages.length;

  return (
    <section
      className="inline-mail inline-mail--read"
      data-testid="inline-mail-read-card"
      aria-label={`Emails from ${card.mailbox}`}
    >
      <header className="inline-mail__head">
        <div className="inline-mail__head-left">
          <span className="inline-mail__icon" aria-hidden="true">
            <Mail size={13} strokeWidth={1.75} />
          </span>
          <span className="inline-mail__eyebrow">Agent Mail</span>
          <span className="inline-mail__dot" aria-hidden="true">
            ·
          </span>
          <span className="inline-mail__addr" title={card.mailbox}>
            {card.mailbox}
          </span>
        </div>
        <div className="inline-mail__head-right">
          <span className="inline-mail__count">
            {count} {count === 1 ? 'email' : 'emails'}
          </span>
          <Link to={listHref} className="inline-mail__open-link">
            <span>Mail</span>
            <ArrowUpRight size={11} aria-hidden="true" />
          </Link>
        </div>
      </header>

      <div className="inline-mail__list">
        {card.messages.map((item, idx) => (
          <EmailPreviewRow
            key={item.id || `${idx}`}
            item={item}
            defaultExpanded={count === 1 || idx === 0}
          />
        ))}
      </div>
    </section>
  );
}

type DraftCardLifecycle = 'draft' | 'sent' | 'rejected' | 'failed';

function DraftMailCard({
  card,
  skipRemoteStatusSync = false,
}: {
  card: InlineMindMailDraftCard;
  skipRemoteStatusSync?: boolean;
}) {
  const bumpRefresh = useMailClientStore((s) => s.bumpRefresh);
  const [lifecycle, setLifecycle] = useState<DraftCardLifecycle>('draft');
  const [sentAt, setSentAt] = useState<string | null>(null);
  const [versionHash, setVersionHash] = useState(card.approved_version_hash);
  const [toList, setToList] = useState<string[]>(card.to);
  const [subject, setSubject] = useState(card.subject);
  const [textBody, setTextBody] = useState(card.text_body);

  const [editing, setEditing] = useState(false);
  const [editTo, setEditTo] = useState(() => card.to.join(', '));
  const [editSubject, setEditSubject] = useState(card.subject);
  const [editBody, setEditBody] = useState(card.text_body);

  const [busy, setBusy] = useState<'send' | 'save' | 'discard' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Quietly reconcile live draft state on mount so reloaded chat history
  // reflects already-sent or discarded drafts accurately.
  useEffect(() => {
    if (skipRemoteStatusSync || !card.mail_thread_id || !card.message_id) return;
    let active = true;
    void mindMailApi
      .getThread(card.mail_thread_id)
      .then((res) => {
        if (!active) return;
        const match = (res.messages || []).find((m) => m.id === card.message_id);
        if (!match) return;
        if (match.status === 'sent') {
          setLifecycle('sent');
          setSentAt(match.sent_at || match.updated_at || null);
        } else if (match.status === 'rejected') {
          setLifecycle('rejected');
        } else if (match.status === 'failed') {
          setLifecycle('failed');
          setError(match.error_message || 'Delivery failed.');
        } else if (match.status === 'draft') {
          setToList(Array.isArray(match.header_to) && match.header_to.length > 0 ? match.header_to : card.to);
          setSubject(match.subject || card.subject);
          setTextBody(match.text_body || card.text_body);
          if (match.approved_version_hash) {
            setVersionHash(match.approved_version_hash);
          }
        }
      })
      .catch(() => {
        /* Stay on snapshot state if offline or preview */
      });
    return () => {
      active = false;
    };
  }, [skipRemoteStatusSync, card.mail_thread_id, card.message_id, card.to, card.subject, card.text_body]);

  const mailHref = card.mail_thread_id
    ? `/mail?thread=${encodeURIComponent(card.mail_thread_id)}`
    : '/mail?view=drafts';

  const handleOpenEdit = () => {
    setError(null);
    setEditTo(toList.join(', '));
    setEditSubject(subject);
    setEditBody(textBody);
    setEditing(true);
  };

  const handleSaveEdit = async () => {
    const parsedTo = parseEmailList(editTo);
    const cleanSubject = editSubject.trim();
    const cleanBody = editBody.trim();
    if (parsedTo.length === 0) {
      setError('Add at least one recipient email address.');
      return;
    }
    if (!cleanSubject) {
      setError('Subject cannot be empty.');
      return;
    }
    if (!cleanBody) {
      setError('Message body cannot be empty.');
      return;
    }

    setBusy('save');
    setError(null);
    try {
      const res = await mindMailApi.editDraft({
        messageId: card.message_id,
        to: parsedTo,
        subject: cleanSubject,
        textBody: cleanBody,
        approvedVersionHash: versionHash,
      });
      setToList(res.draft.header_to?.length ? res.draft.header_to : parsedTo);
      setSubject(res.draft.subject || cleanSubject);
      setTextBody(res.draft.text_body || cleanBody);
      if (res.draft.approved_version_hash) {
        setVersionHash(res.draft.approved_version_hash);
      }
      setEditing(false);
      bumpRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update draft.');
    } finally {
      setBusy(null);
    }
  };

  const handleApproveAndSend = async () => {
    setBusy('send');
    setError(null);
    try {
      const res = await mindMailApi.approveAndSendDraft(card.message_id, versionHash);
      if (!res.ok) {
        throw new Error(res.error || 'Could not send email.');
      }
      setLifecycle('sent');
      setSentAt(res.message?.sent_at || new Date().toISOString());
      setEditing(false);
      bumpRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send email.');
    } finally {
      setBusy(null);
    }
  };

  const handleDiscard = async () => {
    setBusy('discard');
    setError(null);
    try {
      await mindMailApi.rejectDraft(card.message_id);
      setLifecycle('rejected');
      setEditing(false);
      bumpRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not discard draft.');
    } finally {
      setBusy(null);
    }
  };

  const statusText =
    lifecycle === 'sent'
      ? 'Sent'
      : lifecycle === 'rejected'
        ? 'Discarded'
        : lifecycle === 'failed'
          ? 'Delivery failed'
          : 'Draft · Ready to send';

  return (
    <section
      className="inline-mail inline-mail--draft"
      data-state={lifecycle}
      data-testid="inline-mail-draft-card"
      aria-label={`Email draft: ${subject}`}
    >
      <header className="inline-mail__head">
        <div className="inline-mail__head-left">
          <span className="inline-mail__icon" aria-hidden="true">
            <Mail size={13} strokeWidth={1.75} />
          </span>
          <span className="inline-mail__eyebrow">Email draft</span>
        </div>
        <span className="inline-mail__status" data-state={lifecycle}>
          {lifecycle === 'sent' ? <Check size={11} aria-hidden="true" /> : null}
          <span>{statusText}</span>
        </span>
      </header>

      {card.taint_downgraded && lifecycle === 'draft' ? (
        <div className="inline-mail__caution" role="note">
          <AlertTriangle size={13} aria-hidden="true" />
          <span>Prepared after reading external content — verify recipients and wording first.</span>
        </div>
      ) : null}

      {editing ? (
        <div className="inline-mail__editor">
          <label className="inline-mail__field">
            <span className="inline-mail__field-label">To</span>
            <input
              type="text"
              className="inline-mail__input"
              value={editTo}
              onChange={(e) => setEditTo(e.target.value)}
              placeholder="name@example.com"
            />
          </label>
          <label className="inline-mail__field">
            <span className="inline-mail__field-label">Subject</span>
            <input
              type="text"
              className="inline-mail__input"
              value={editSubject}
              onChange={(e) => setEditSubject(e.target.value)}
            />
          </label>
          <label className="inline-mail__field">
            <span className="inline-mail__field-label">Message</span>
            <textarea
              className="inline-mail__textarea"
              rows={6}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
            />
          </label>
        </div>
      ) : (
        <div className="inline-mail__envelope">
          <dl className="inline-mail__headers">
            <div className="inline-mail__header-row">
              <dt>From</dt>
              <dd>
                {card.from_name ? (
                  <>
                    <span className="inline-mail__from-name">{card.from_name}</span>{' '}
                    <span className="inline-mail__from-addr">&lt;{card.from}&gt;</span>
                  </>
                ) : (
                  <span className="inline-mail__from-addr">{card.from}</span>
                )}
              </dd>
            </div>
            <div className="inline-mail__header-row">
              <dt>To</dt>
              <dd className="inline-mail__recipients">
                {toList.map((addr) => (
                  <span key={addr} className="inline-mail__recipient-pill">
                    {addr}
                  </span>
                ))}
              </dd>
            </div>
            <div className="inline-mail__header-row inline-mail__header-row--subject">
              <dt>Subject</dt>
              <dd className="inline-mail__draft-subject">{subject || '(no subject)'}</dd>
            </div>
          </dl>

          <div className="inline-mail__draft-body">{textBody}</div>
        </div>
      )}

      {error ? (
        <div className="inline-mail__error" role="alert">
          {error}
        </div>
      ) : null}

      <footer className="inline-mail__foot">
        <Link to={mailHref} className="inline-mail__open-link">
          <span>Open in Mail</span>
          <ArrowUpRight size={11} aria-hidden="true" />
        </Link>

        {lifecycle === 'draft' ? (
          <div className="inline-mail__actions">
            {editing ? (
              <>
                <button
                  type="button"
                  className="inline-mail__btn inline-mail__btn--ghost"
                  onClick={() => {
                    setEditing(false);
                    setError(null);
                  }}
                  disabled={busy !== null}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="inline-mail__btn inline-mail__btn--primary"
                  onClick={() => void handleSaveEdit()}
                  disabled={busy !== null}
                >
                  {busy === 'save' ? (
                    <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Check size={12} aria-hidden="true" />
                  )}
                  <span>Save changes</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="inline-mail__btn inline-mail__btn--ghost"
                  onClick={() => void handleDiscard()}
                  disabled={busy !== null}
                >
                  {busy === 'discard' ? (
                    <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 size={12} aria-hidden="true" />
                  )}
                  <span>Discard</span>
                </button>
                <button
                  type="button"
                  className="inline-mail__btn inline-mail__btn--subtle"
                  onClick={handleOpenEdit}
                  disabled={busy !== null}
                >
                  <Pencil size={12} aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  className="inline-mail__btn inline-mail__btn--primary"
                  onClick={() => void handleApproveAndSend()}
                  disabled={busy !== null}
                  data-testid="inline-mail-approve-send"
                >
                  {busy === 'send' ? (
                    <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Send size={12} aria-hidden="true" />
                  )}
                  <span>{busy === 'send' ? 'Sending…' : 'Approve & Send'}</span>
                </button>
              </>
            )}
          </div>
        ) : lifecycle === 'sent' ? (
          <span className="inline-mail__receipt" data-testid="inline-mail-sent-receipt">
            <Check size={12} aria-hidden="true" />
            <span>
              Sent via {card.from}
              {sentAt ? ` · ${formatMailRelativeTime(sentAt)}` : ''}
            </span>
          </span>
        ) : lifecycle === 'rejected' ? (
          <span className="inline-mail__receipt">Draft discarded</span>
        ) : null}
      </footer>
    </section>
  );
}

/**
 * Lazy-loaded inline Mind Mail cards rendered directly inside chat messages
 * whenever a companion calls `read_mind_mail` or `draft_mind_email`.
 */
export default function InlineMindMailCards({
  cards,
  skipRemoteStatusSync = false,
}: InlineMindMailCardsProps) {
  if (!Array.isArray(cards) || cards.length === 0) return null;

  return (
    <div className="inline-mail-stack" data-testid="inline-mail-cards">
      {cards.map((card, idx) => {
        if (card.kind === 'mail_read') {
          return <ReadMailCard key={`read:${card.mailbox}:${idx}`} card={card} />;
        }
        if (card.kind === 'mail_draft') {
          return (
            <DraftMailCard
              key={`draft:${card.message_id || idx}`}
              card={card}
              skipRemoteStatusSync={skipRemoteStatusSync}
            />
          );
        }
        return null;
      })}
    </div>
  );
}
