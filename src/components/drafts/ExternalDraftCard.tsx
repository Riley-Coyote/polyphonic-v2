import { useId, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Mail,
  Pencil,
  Send,
  X,
} from 'lucide-react';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import './ExternalDraftCard.css';

export type ExternalDraftCardStatus =
  | 'pending'
  | 'approved'
  | 'executing'
  | 'executed'
  | 'failed'
  | 'dismissed'
  | 'expired';

export interface ExternalDraftCardData {
  id: string;
  provider: string;
  action_kind: string;
  title: string;
  summary?: string | null;
  payload: Record<string, unknown>;
  version_hash: string;
  untrusted_origin?: boolean;
  status: ExternalDraftCardStatus;
  error_message?: string | null;
  execution_result?: Record<string, unknown> | null;
  created_at?: string;
}

export interface ExternalDraftCardProps {
  draft: ExternalDraftCardData;
  onUpdated?: (next: ExternalDraftCardData) => void;
  /** Optional overrides for custom host wiring or deterministic tests. */
  onApproveExecute?: (draftId: string, versionHash: string) => Promise<ExternalDraftCardData>;
  onEditSave?: (
    draftId: string,
    patch: { title: string; summary: string | null; payload: Record<string, unknown> },
  ) => Promise<ExternalDraftCardData>;
  onDismiss?: (draftId: string) => Promise<ExternalDraftCardData>;
}

function formatStatusLabel(status: ExternalDraftCardStatus): string {
  switch (status) {
    case 'pending':
      return 'Pending approval';
    case 'approved':
    case 'executing':
      return 'Executing';
    case 'executed':
      return 'Executed';
    case 'failed':
      return 'Failed';
    case 'dismissed':
      return 'Dismissed';
    case 'expired':
      return 'Expired';
    default:
      return status;
  }
}

function formatActionLabel(actionKind: string): string {
  return actionKind.replace(/[_-]+/g, ' ').trim();
}

function isMindMailEmailDraft(draft: ExternalDraftCardData): boolean {
  return draft.provider === 'mind_mail' && draft.action_kind === 'send_email';
}

function extractEmailDraftFields(payload: Record<string, unknown> | null | undefined): {
  to: string[];
  subject: string;
  body: string;
  from: string;
} {
  const p = payload && typeof payload === 'object' ? payload : {};
  const rawTo = p.to;
  const to = Array.isArray(rawTo)
    ? rawTo.map((v) => String(v ?? '').trim()).filter(Boolean)
    : typeof rawTo === 'string' && rawTo.trim()
      ? rawTo.split(/[,\n;]+/).map((v) => v.trim()).filter(Boolean)
      : [];
  const subject = typeof p.subject === 'string' ? p.subject : '';
  const body =
    typeof p.text_body === 'string'
      ? p.text_body
      : typeof p.body === 'string'
        ? p.body
        : '';
  const from =
    typeof p.from === 'string'
      ? p.from
      : typeof p.mailbox_email === 'string'
        ? p.mailbox_email
        : '';
  return { to, subject, body, from };
}

async function invokeDraftAction(body: Record<string, unknown>): Promise<ExternalDraftCardData> {
  const { data, error } = await supabase.functions.invoke('ext-draft-action', { body });
  if (error) {
    let message = error.message;
    if (error instanceof FunctionsHttpError) {
      const payload = await error.context.json().catch(() => null);
      if (payload && typeof payload.error === 'string') {
        message = payload.error;
      }
    }
    throw new Error(message);
  }
  const response = data as { ok?: boolean; draft?: ExternalDraftCardData; error?: string } | null;
  if (!response?.draft) {
    throw new Error(response?.error ?? 'Draft action did not return updated draft');
  }
  return response.draft;
}

/**
 * Lazy-loaded inline approval card for `public.external_drafts`.
 *
 * Binds approval strictly to `draft.version_hash` so server-side re-verification
 * guarantees the exact reviewed payload is what executes.
 */
export default function ExternalDraftCard({
  draft,
  onUpdated,
  onApproveExecute,
  onEditSave,
  onDismiss,
}: ExternalDraftCardProps) {
  const [current, setCurrent] = useState<ExternalDraftCardData>(draft);
  const [lastPropSignature, setLastPropSignature] = useState(
    `${draft.id}:${draft.version_hash}:${draft.status}`,
  );
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(draft.title);
  const [editSummary, setEditSummary] = useState(draft.summary ?? '');
  const [editPayloadText, setEditPayloadText] = useState(() =>
    JSON.stringify(draft.payload ?? {}, null, 2),
  );
  const initialEmail = extractEmailDraftFields(draft.payload);
  const [editEmailTo, setEditEmailTo] = useState(() => initialEmail.to.join(', '));
  const [editEmailSubject, setEditEmailSubject] = useState(initialEmail.subject);
  const [editEmailBody, setEditEmailBody] = useState(initialEmail.body);
  const [busyAction, setBusyAction] = useState<'approve' | 'edit' | 'dismiss' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editVoiceId = useId();

  // Sync only when the parent prop itself changes (never clobber local saves).
  // Reset editor state whenever the draft identity changes or leaves `pending`
  // so edits from a prior draft can never be saved onto a different draft.
  const propSignature = `${draft.id}:${draft.version_hash}:${draft.status}`;
  if (propSignature !== lastPropSignature) {
    const idOrPendingChanged = draft.id !== current.id || draft.status !== 'pending';
    setLastPropSignature(propSignature);
    setCurrent(draft);
    if (idOrPendingChanged) {
      setEditing(false);
      setError(null);
      setEditTitle(draft.title);
      setEditSummary(draft.summary ?? '');
      setEditPayloadText(JSON.stringify(draft.payload ?? {}, null, 2));
      const syncedEmail = extractEmailDraftFields(draft.payload);
      setEditEmailTo(syncedEmail.to.join(', '));
      setEditEmailSubject(syncedEmail.subject);
      setEditEmailBody(syncedEmail.body);
    } else if (!editing) {
      setEditTitle(draft.title);
      setEditSummary(draft.summary ?? '');
      setEditPayloadText(JSON.stringify(draft.payload ?? {}, null, 2));
      const syncedEmail = extractEmailDraftFields(draft.payload);
      setEditEmailTo(syncedEmail.to.join(', '));
      setEditEmailSubject(syncedEmail.subject);
      setEditEmailBody(syncedEmail.body);
    }
  }

  const isPending = current.status === 'pending';
  const isBusy = busyAction !== null || current.status === 'executing';
  const isEmailDraft = isMindMailEmailDraft(current);
  const emailFields = isEmailDraft ? extractEmailDraftFields(current.payload) : null;

  const commitUpdated = (next: ExternalDraftCardData) => {
    setCurrent(next);
    setEditTitle(next.title);
    setEditSummary(next.summary ?? '');
    setEditPayloadText(JSON.stringify(next.payload ?? {}, null, 2));
    const syncedEmail = extractEmailDraftFields(next.payload);
    setEditEmailTo(syncedEmail.to.join(', '));
    setEditEmailSubject(syncedEmail.subject);
    setEditEmailBody(syncedEmail.body);
    onUpdated?.(next);
  };

  const handleOpenEdit = () => {
    setError(null);
    setEditTitle(current.title);
    setEditSummary(current.summary ?? '');
    setEditPayloadText(JSON.stringify(current.payload ?? {}, null, 2));
    const syncedEmail = extractEmailDraftFields(current.payload);
    setEditEmailTo(syncedEmail.to.join(', '));
    setEditEmailSubject(syncedEmail.subject);
    setEditEmailBody(syncedEmail.body);
    setEditing(true);
  };

  const handleSaveEdit = async () => {
    let cleanTitle = editTitle.trim();
    let cleanSummary: string | null = editSummary.trim() || null;
    let parsedPayload: Record<string, unknown>;

    if (isEmailDraft) {
      const recipients = editEmailTo
        .split(/[,\n;]+/)
        .map((v) => v.trim())
        .filter(Boolean);
      const cleanSubject = editEmailSubject.trim();
      const cleanBody = editEmailBody.trim();
      if (recipients.length === 0) {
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
      cleanTitle = cleanSubject;
      cleanSummary = `To ${recipients.join(', ')}`;
      parsedPayload = {
        ...(current.payload ?? {}),
        to: recipients,
        subject: cleanSubject,
        text_body: cleanBody,
      };
    } else {
      if (!cleanTitle) {
        setError('Title cannot be empty.');
        return;
      }
      try {
        const raw: unknown = JSON.parse(editPayloadText);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          setError('Payload must be a JSON object.');
          return;
        }
        parsedPayload = raw as Record<string, unknown>;
      } catch {
        setError('Payload contains invalid JSON.');
        return;
      }
    }

    setBusyAction('edit');
    setError(null);
    try {
      const next = onEditSave
        ? await onEditSave(current.id, {
            title: cleanTitle,
            summary: cleanSummary,
            payload: parsedPayload,
          })
        : await invokeDraftAction({
            action: 'edit',
            draft_id: current.id,
            version_hash: current.version_hash,
            title: cleanTitle,
            summary: cleanSummary,
            payload: parsedPayload,
          });
      commitUpdated(next);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save draft edits.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApproveExecute = async () => {
    setBusyAction('approve');
    setError(null);
    try {
      const next = onApproveExecute
        ? await onApproveExecute(current.id, current.version_hash)
        : await invokeDraftAction({
            action: 'approve_execute',
            draft_id: current.id,
            version_hash: current.version_hash,
          });
      commitUpdated(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not execute draft.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDismiss = async () => {
    setBusyAction('dismiss');
    setError(null);
    try {
      const next = onDismiss
        ? await onDismiss(current.id)
        : await invokeDraftAction({
            action: 'dismiss',
            draft_id: current.id,
          });
      commitUpdated(next);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not dismiss draft.');
    } finally {
      setBusyAction(null);
    }
  };

  const shortHash = current.version_hash.slice(0, 10);
  const providerLabel = isEmailDraft ? 'Agent Mail' : current.provider;
  const actionLabel = isEmailDraft ? 'email draft' : formatActionLabel(current.action_kind);

  return (
    <section
      className="ext-draft-card"
      data-status={current.status}
      data-testid="external-draft-card"
      aria-label={isEmailDraft ? `${providerLabel} ${actionLabel}` : `${providerLabel} ${actionLabel} draft`}
    >
      <header className="ext-draft-card__head">
        <div className="ext-draft-card__meta-wrap">
          <div className="ext-draft-card__eyebrow">
            {isEmailDraft ? <Mail size={12} aria-hidden="true" /> : null}
            <span>{providerLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{actionLabel}</span>
          </div>
          <h3 className="ext-draft-card__title">
            {isEmailDraft && emailFields?.subject ? emailFields.subject : current.title}
          </h3>
        </div>
        <span className="ext-draft-card__status">
          {isEmailDraft && current.status === 'executed' ? 'Sent' : formatStatusLabel(current.status)}
        </span>
      </header>

      {current.summary && !editing && !isEmailDraft ? (
        <p className="ext-draft-card__summary">{current.summary}</p>
      ) : null}

      {current.untrusted_origin ? (
        <div className="ext-draft-card__caution ch-consent" role="note">
          <AlertTriangle size={15} aria-hidden="true" style={{ marginTop: 2 }} />
          <span>
            Prepared after reading external content. Verify every detail before approving.
          </span>
        </div>
      ) : null}

      {isPending && !editing ? (
        <p className="ext-draft-card__voice ch-consent">
          <span className="ext-draft-card__voice-self">{providerLabel}</span>
          <span className="ext-draft-card__voice-part">{actionLabel}</span>
          <span className="ext-draft-card__voice-part">waits for your approval</span>
        </p>
      ) : null}

      {editing ? (
        <div className="ext-draft-card__editor">
          <p id={editVoiceId} className="ext-draft-card__voice ch-consent">
            <span className="ext-draft-card__voice-self">
              {isEmailDraft ? providerLabel : `${providerLabel} (${actionLabel})`}
            </span>
            <span className="ext-draft-card__voice-part">re-locks draft version</span>
            <span className="ext-draft-card__voice-part">sends only after your approval</span>
          </p>
          {isEmailDraft ? (
            <>
              <label className="ext-draft-card__field">
                <span className="ext-draft-card__label">To</span>
                <input
                  type="text"
                  className="ext-draft-card__input"
                  aria-describedby={editVoiceId}
                  value={editEmailTo}
                  onChange={(e) => setEditEmailTo(e.target.value)}
                  placeholder="name@example.com"
                />
              </label>
              <label className="ext-draft-card__field">
                <span className="ext-draft-card__label">Subject</span>
                <input
                  type="text"
                  className="ext-draft-card__input"
                  aria-describedby={editVoiceId}
                  value={editEmailSubject}
                  maxLength={240}
                  onChange={(e) => setEditEmailSubject(e.target.value)}
                />
              </label>
              <label className="ext-draft-card__field">
                <span className="ext-draft-card__label">Message</span>
                <textarea
                  className="ext-draft-card__textarea"
                  aria-describedby={editVoiceId}
                  rows={6}
                  value={editEmailBody}
                  onChange={(e) => setEditEmailBody(e.target.value)}
                />
              </label>
            </>
          ) : (
            <>
              <label className="ext-draft-card__field">
                <span className="ext-draft-card__label">Title</span>
                <input
                  type="text"
                  className="ext-draft-card__input"
                  aria-describedby={editVoiceId}
                  value={editTitle}
                  maxLength={240}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
              </label>
              <label className="ext-draft-card__field">
                <span className="ext-draft-card__label">Summary</span>
                <input
                  type="text"
                  className="ext-draft-card__input"
                  aria-describedby={editVoiceId}
                  value={editSummary}
                  maxLength={1000}
                  onChange={(e) => setEditSummary(e.target.value)}
                />
              </label>
              <label className="ext-draft-card__field">
                <span className="ext-draft-card__label">Payload (JSON)</span>
                <textarea
                  className="ext-draft-card__textarea ext-draft-card__textarea--mono"
                  aria-describedby={editVoiceId}
                  rows={6}
                  value={editPayloadText}
                  onChange={(e) => setEditPayloadText(e.target.value)}
                />
              </label>
            </>
          )}
        </div>
      ) : isEmailDraft && emailFields ? (
        <div className="ext-draft-card__email-preview" data-testid="external-draft-email-preview">
          <div className="ext-draft-card__email-meta">
            {emailFields.from ? (
              <div>
                <span className="ext-draft-card__email-label">From</span>
                <span className="ext-draft-card__email-val">{emailFields.from}</span>
              </div>
            ) : null}
            {emailFields.to.length > 0 ? (
              <div>
                <span className="ext-draft-card__email-label">To</span>
                <span className="ext-draft-card__email-val">{emailFields.to.join(', ')}</span>
              </div>
            ) : null}
          </div>
          {emailFields.body ? (
            <div className="ext-draft-card__email-body">{emailFields.body}</div>
          ) : null}
        </div>
      ) : (
        <>
          <button
            type="button"
            className="ext-draft-card__disclosure"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
            <span>{expanded ? 'Hide payload' : 'Inspect payload'}</span>
          </button>
          {expanded ? (
            <pre className="ext-draft-card__payload">
              {JSON.stringify(current.payload ?? {}, null, 2)}
            </pre>
          ) : null}
        </>
      )}

      {(error || current.error_message) ? (
        <div className="ext-draft-card__error" role="alert">
          {error || current.error_message}
        </div>
      ) : null}

      <footer className="ext-draft-card__foot">
        <span className="ext-draft-card__hash" title={`Version lock ${current.version_hash}`}>
          lock:{shortHash}
        </span>

        {isPending ? (
          <div className="ext-draft-card__actions">
            {editing ? (
              <>
                <button
                  type="button"
                  className="ext-draft-card__btn ext-draft-card__btn--ghost"
                  onClick={() => {
                    setEditing(false);
                    setError(null);
                  }}
                  disabled={isBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="ext-draft-card__btn ext-draft-card__btn--primary"
                  onClick={() => void handleSaveEdit()}
                  disabled={isBusy}
                >
                  {busyAction === 'edit' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
                  <span>Save edit</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="ext-draft-card__btn ext-draft-card__btn--ghost"
                  onClick={() => void handleDismiss()}
                  disabled={isBusy}
                >
                  <X size={13} aria-hidden="true" />
                  <span>Dismiss</span>
                </button>
                <button
                  type="button"
                  className="ext-draft-card__btn ext-draft-card__btn--subtle"
                  onClick={handleOpenEdit}
                  disabled={isBusy}
                >
                  <Pencil size={13} aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  className="ext-draft-card__btn ext-draft-card__btn--primary"
                  onClick={() => void handleApproveExecute()}
                  disabled={isBusy}
                >
                  {busyAction === 'approve' ? (
                    <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                  ) : isEmailDraft ? (
                    <Send size={13} aria-hidden="true" />
                  ) : (
                    <Check size={13} aria-hidden="true" />
                  )}
                  <span>
                    {busyAction === 'approve'
                      ? isEmailDraft
                        ? 'Sending…'
                        : 'Executing…'
                      : isEmailDraft
                        ? 'Approve & Send'
                        : 'Approve & Execute'}
                  </span>
                </button>
              </>
            )}
          </div>
        ) : null}
      </footer>
    </section>
  );
}
