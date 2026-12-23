import { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Sparkles, X } from 'lucide-react';
import { mindMailApi } from './api';
import { MIND_MAIL_DOMAIN, type MindMailbox, type MindMailMessage, type MindMailThreadSummary } from './types';
import type { MailComposePreset } from '@/stores/mailClientStore';

export interface MailComposeDrawerProps {
  open: boolean;
  mailboxes: MindMailbox[];
  preset: MailComposePreset | null;
  onClose: () => void;
  onCreated: (result: { thread: MindMailThreadSummary; draft: MindMailMessage; sent?: boolean }) => void;
}

export function MailComposeDrawer({
  open,
  mailboxes,
  preset,
  onClose,
  onCreated,
}: MailComposeDrawerProps) {
  const [mailboxId, setMailboxId] = useState<string>(preset?.mailboxId || mailboxes[0]?.id || '');
  const [to, setTo] = useState(preset?.to || '');
  const [subject, setSubject] = useState(preset?.subject || '');
  const [body, setBody] = useState(preset?.body || '');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [busyMode, setBusyMode] = useState<'draft' | 'send' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const defaultMailboxIdRef = useRef(mailboxes[0]?.id || '');
  defaultMailboxIdRef.current = mailboxes[0]?.id || '';
  const createdDraftRef = useRef<{
    id: string;
    mailboxId: string;
    versionHash: string | null;
    thread: MindMailThreadSummary;
    draft: MindMailMessage;
    toKey: string;
    subject: string;
    body: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setMailboxId(preset?.mailboxId || defaultMailboxIdRef.current || '');
    setTo(preset?.to || '');
    setSubject(preset?.subject || '');
    setBody(preset?.body || '');
    setAiPrompt('');
    setAiOpen(false);
    setError(null);
    createdDraftRef.current = null;
  }, [open, preset]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeMailbox = mailboxes.find((m) => m.id === mailboxId) ?? mailboxes[0] ?? null;

  const parseRecipients = () =>
    to
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleAiGenerate = async () => {
    if (!activeMailbox || !aiPrompt.trim()) return;
    setAiBusy(true);
    setError(null);
    try {
      const res = await mindMailApi.aiDraftReply({
        mailboxId: activeMailbox.id,
        to: parseRecipients(),
        subject: subject.trim() || undefined,
        instruction: aiPrompt.trim(),
      });
      if (res.subject && !subject.trim()) setSubject(res.subject);
      if (res.text_body) setBody(res.text_body);
      setAiOpen(false);
      setAiPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not draft email right now.');
    } finally {
      setAiBusy(false);
    }
  };

  const submit = async (sendImmediately: boolean) => {
    if (!activeMailbox) {
      setError('Select a mailbox first.');
      return;
    }
    const recipients = parseRecipients();
    if (recipients.length === 0) {
      setError('Enter at least one recipient email address.');
      return;
    }
    if (!subject.trim() || !body.trim()) {
      setError('Enter a subject line and message body.');
      return;
    }

    setBusyMode(sendImmediately ? 'send' : 'draft');
    setError(null);
    const cleanSubject = subject.trim();
    const cleanBody = body.trim();
    const toKey = recipients.join(',');
    try {
      let thread: MindMailThreadSummary;
      let draft: MindMailMessage;
      const existing = createdDraftRef.current;

      if (existing && existing.mailboxId === activeMailbox.id) {
        thread = existing.thread;
        if (
          existing.toKey !== toKey ||
          existing.subject !== cleanSubject ||
          existing.body !== cleanBody
        ) {
          const edited = await mindMailApi.editDraft({
            messageId: existing.id,
            to: recipients,
            subject: cleanSubject,
            textBody: cleanBody,
            approvedVersionHash: existing.versionHash ?? undefined,
          });
          draft = edited.draft;
          createdDraftRef.current = {
            ...existing,
            versionHash: draft.approved_version_hash,
            draft,
            toKey,
            subject: cleanSubject,
            body: cleanBody,
          };
        } else {
          draft = existing.draft;
        }
      } else {
        const created = await mindMailApi.composeDraft({
          mailboxId: activeMailbox.id,
          to: recipients,
          subject: cleanSubject,
          textBody: cleanBody,
        });
        thread = created.thread;
        draft = created.draft;
        createdDraftRef.current = {
          id: draft.id,
          mailboxId: activeMailbox.id,
          versionHash: draft.approved_version_hash,
          thread,
          draft,
          toKey,
          subject: cleanSubject,
          body: cleanBody,
        };
      }

      if (sendImmediately && draft.approved_version_hash) {
        const sent = await mindMailApi.approveAndSendDraft(
          draft.id,
          draft.approved_version_hash,
        );
        if (!sent.ok) {
          throw new Error(sent.error || 'Draft was saved, but sending failed.');
        }
        createdDraftRef.current = null;
        onCreated({
          thread,
          draft: sent.message ?? { ...draft, status: 'sent' },
          sent: true,
        });
      } else {
        createdDraftRef.current = null;
        onCreated({ thread, draft, sent: false });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save draft.');
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <div className="mail-compose-drawer" role="dialog" aria-label="New email" data-testid="mail-compose-drawer">
      <div className="mail-compose-drawer__head">
        <span className="mail-compose-drawer__title">New message</span>
        <div className="mail-compose-drawer__head-actions">
          {activeMailbox ? (
            <button
              type="button"
              className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
              onClick={() => setAiOpen((v) => !v)}
              disabled={busyMode !== null}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Ask {activeMailbox.display_name} to write</span>
            </button>
          ) : null}
          <button
            type="button"
            className="mind-mail__btn mind-mail__btn--ghost mind-mail__btn--sm"
            onClick={onClose}
            aria-label="Close composer"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {error ? (
        <div className="mind-mail__notice mind-mail__notice--error mail-compose-drawer__err" role="alert">
          <span>{error}</span>
        </div>
      ) : null}

      {aiOpen && activeMailbox ? (
        <div className="mail-compose-drawer__ai">
          <input
            type="text"
            className="mind-mail__input"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder={`Tell ${activeMailbox.display_name} what to say (e.g. "Follow up warmly about Thursday")`}
            disabled={aiBusy}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleAiGenerate();
              }
            }}
          />
          <button
            type="button"
            className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
            disabled={aiBusy || !aiPrompt.trim()}
            onClick={() => void handleAiGenerate()}
          >
            {aiBusy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Sparkles size={12} aria-hidden="true" />}
            <span>Draft</span>
          </button>
        </div>
      ) : null}

      <div className="mail-compose-drawer__fields">
        <label className="mail-compose-drawer__row">
          <span className="mail-compose-drawer__field-label">From</span>
          <select
            className="mail-compose-drawer__select"
            value={activeMailbox?.id ?? ''}
            onChange={(e) => setMailboxId(e.target.value)}
            disabled={busyMode !== null}
          >
            {mailboxes.map((mb) => (
              <option key={mb.id} value={mb.id}>
                {mb.display_name} ({mb.local_part}@{mb.domain})
              </option>
            ))}
          </select>
        </label>

        <label className="mail-compose-drawer__row">
          <span className="mail-compose-drawer__field-label">To</span>
          <input
            type="text"
            className="mail-compose-drawer__inline-input"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder={`person@example.com or mind@${MIND_MAIL_DOMAIN}`}
            disabled={busyMode !== null}
            autoFocus
          />
        </label>

        <label className="mail-compose-drawer__row">
          <span className="mail-compose-drawer__field-label">Subject</span>
          <input
            type="text"
            className="mail-compose-drawer__inline-input"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            disabled={busyMode !== null}
          />
        </label>

        <textarea
          className="mail-compose-drawer__body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            activeMailbox
              ? `Write a message from ${activeMailbox.display_name}…`
              : 'Write your message…'
          }
          disabled={busyMode !== null}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void submit(true);
            }
          }}
        />
      </div>

      <div className="mail-compose-drawer__foot">
        <button
          type="button"
          className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm"
          disabled={busyMode !== null}
          onClick={() => void submit(true)}
        >
          {busyMode === 'send' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Send size={12} aria-hidden="true" />}
          <span>Send now</span>
        </button>
        <button
          type="button"
          className="mind-mail__btn mind-mail__btn--sm"
          disabled={busyMode !== null}
          onClick={() => void submit(false)}
        >
          {busyMode === 'draft' ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
          <span>Save draft</span>
        </button>
        <span className="mail-compose-drawer__hint">⌘↵ to send</span>
      </div>
    </div>
  );
}
