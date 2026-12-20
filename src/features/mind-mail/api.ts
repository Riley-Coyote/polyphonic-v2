import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type {
  MindMailAllowlistEntry,
  MindMailAllowlistEntryType,
  MindMailbox,
  MindMailCounts,
  MindMailInboundPolicy,
  MindMailMessage,
  MindMailOutboundPolicy,
  MindMailThreadSummary,
  MindMailTrustLevel,
  MindMailView,
} from './types';

export class MindMailApiError extends Error {
  readonly code?: string;
  readonly status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'MindMailApiError';
    this.code = code;
    this.status = status;
  }
}

async function invokeManage<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('mind-email-manage', { body });
  if (error) {
    let message = error.message;
    let code: string | undefined;
    let status: number | undefined;
    if (error instanceof FunctionsHttpError) {
      status = error.context.status;
      const payload = (await error.context.json().catch(() => null)) as
        | { error?: string; code?: string }
        | null;
      if (payload?.error) message = payload.error;
      if (payload?.code) code = payload.code;
    }
    throw new MindMailApiError(message, code, status);
  }
  const parsed = data as ({ ok?: boolean; error?: string; code?: string } & T) | null;
  if (!parsed) {
    throw new MindMailApiError('Empty response from Mind Mail service');
  }
  if (parsed.ok === false && parsed.error) {
    throw new MindMailApiError(parsed.error, parsed.code);
  }
  return parsed;
}

const CLIENT_RESERVED_LOCAL_PARTS = new Set([
  'admin',
  'administrator',
  'postmaster',
  'abuse',
  'security',
  'support',
  'noreply',
  'no-reply',
  'no_reply',
  'dmarc',
  'luca',
  'mnemos',
  'mail',
  'hello',
  'billing',
  'help',
  'root',
  'webmaster',
  'polyphonic',
  'commons',
]);

/** Fast client-side pre-validation before hitting `check_availability`. */
export function prevalidateLocalPart(raw: string): { ok: true; normalized: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Enter at least 3 characters.' };
  if (/[^\x20-\x7e]/.test(trimmed)) {
    return { ok: false, error: 'Use standard ASCII letters, numbers, dots, hyphens, or underscores.' };
  }
  const lower = trimmed.toLowerCase();
  if (lower.length < 3) return { ok: false, error: 'Must be at least 3 characters.' };
  if (lower.length > 32) return { ok: false, error: 'Must be 32 characters or fewer.' };
  if (!/^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/.test(lower) || /[._-]{2}/.test(lower)) {
    return { ok: false, error: 'Start and end with a letter or number; no consecutive punctuation.' };
  }
  const stripped = lower.replace(/[._-]+/g, '');
  if (CLIENT_RESERVED_LOCAL_PARTS.has(lower) || CLIENT_RESERVED_LOCAL_PARTS.has(stripped)) {
    return { ok: false, error: `${lower}@mnemos.world is reserved.` };
  }
  return { ok: true, normalized: lower };
}

export interface GetMailboxResponse {
  ok: true;
  mailbox: MindMailbox | null;
  allowlist: MindMailAllowlistEntry[];
  counts: MindMailCounts;
  suggested_local_part?: string;
  steward_email: string | null;
  worker_configured: boolean;
}

export const mindMailApi = {
  checkAvailability(localPart: string) {
    return invokeManage<{
      ok: true;
      available: boolean;
      local_part?: string;
      email?: string;
      reason?: string | null;
    }>({
      action: 'check_availability',
      local_part: localPart,
    });
  },

  getMailbox(agentId: string, agentName: string) {
    return invokeManage<GetMailboxResponse>({
      action: 'get_mailbox',
      agent_id: agentId,
      agent_name: agentName,
    });
  },

  listMailboxes() {
    return invokeManage<{
      ok: true;
      mailboxes: MindMailbox[];
      worker_configured: boolean;
    }>({
      action: 'list_mailboxes',
    });
  },

  claimMailbox(input: { agentId: string; localPart: string; displayName: string }) {
    return invokeManage<{
      ok: true;
      mailbox: MindMailbox;
      allowlist: MindMailAllowlistEntry[];
      worker_configured: boolean;
    }>({
      action: 'claim_mailbox',
      agent_id: input.agentId,
      local_part: input.localPart,
      display_name: input.displayName,
    });
  },

  updateSettings(input: {
    mailboxId: string;
    display_name?: string;
    status?: 'active' | 'paused';
    inbound_policy?: MindMailInboundPolicy;
    outbound_policy?: MindMailOutboundPolicy;
    auto_ingest_forwarded?: boolean;
    daily_send_cap?: number;
  }) {
    return invokeManage<{ ok: true; mailbox: MindMailbox }>({
      action: 'update_settings',
      mailbox_id: input.mailboxId,
      display_name: input.display_name,
      status: input.status,
      inbound_policy: input.inbound_policy,
      outbound_policy: input.outbound_policy,
      auto_ingest_forwarded: input.auto_ingest_forwarded,
      daily_send_cap: input.daily_send_cap,
    });
  },

  releaseMailbox(mailboxId: string) {
    return invokeManage<{ ok: true; released: true; mailbox: MindMailbox }>({
      action: 'release_mailbox',
      mailbox_id: mailboxId,
    });
  },

  addAllowlist(input: {
    mailboxId: string;
    entryType: MindMailAllowlistEntryType;
    pattern: string;
    label?: string;
    trustLevel: MindMailTrustLevel;
    requireDmarcPass?: boolean;
  }) {
    return invokeManage<{ ok: true; entry: MindMailAllowlistEntry }>({
      action: 'add_allowlist',
      mailbox_id: input.mailboxId,
      entry_type: input.entryType,
      pattern: input.pattern,
      label: input.label,
      trust_level: input.trustLevel,
      require_dmarc_pass: input.requireDmarcPass ?? true,
    });
  },

  removeAllowlist(entryId: string) {
    return invokeManage<{ ok: true; removed: true; entry_id: string }>({
      action: 'remove_allowlist',
      entry_id: entryId,
    });
  },

  listThreads(mailboxId: string, view: MindMailView) {
    return invokeManage<{ ok: true; threads: MindMailThreadSummary[] }>({
      action: 'list_threads',
      mailbox_id: mailboxId,
      view,
    });
  },

  getThread(threadId: string) {
    return invokeManage<{
      ok: true;
      thread: MindMailThreadSummary;
      messages: MindMailMessage[];
    }>({
      action: 'get_thread',
      thread_id: threadId,
    });
  },

  promoteQuarantined(messageId: string, trustSender: boolean) {
    return invokeManage<{
      ok: true;
      message: MindMailMessage;
      allowlist_added: boolean;
    }>({
      action: 'promote_quarantined',
      message_id: messageId,
      trust_sender: trustSender,
    });
  },

  composeDraft(input: {
    mailboxId: string;
    to: string[];
    subject: string;
    textBody: string;
    threadId?: string | null;
    inReplyTo?: string | null;
    referencesIds?: string[];
  }) {
    return invokeManage<{
      ok: true;
      thread: MindMailThreadSummary;
      draft: MindMailMessage;
    }>({
      action: 'compose_draft',
      mailbox_id: input.mailboxId,
      to: input.to,
      subject: input.subject,
      text_body: input.textBody,
      thread_id: input.threadId ?? undefined,
      in_reply_to: input.inReplyTo ?? undefined,
      references_ids: input.referencesIds ?? undefined,
    });
  },

  editDraft(input: {
    messageId: string;
    to?: string[];
    subject?: string;
    textBody?: string;
    approvedVersionHash?: string;
  }) {
    return invokeManage<{ ok: true; draft: MindMailMessage }>({
      action: 'edit_draft',
      message_id: input.messageId,
      to: input.to,
      subject: input.subject,
      text_body: input.textBody,
      approved_version_hash: input.approvedVersionHash,
    });
  },

  approveAndSendDraft(messageId: string, approvedVersionHash: string) {
    return invokeManage<{
      ok: boolean;
      code?: string;
      error?: string;
      message?: MindMailMessage;
      delivery?: Record<string, unknown>;
    }>({
      action: 'approve_and_send_draft',
      message_id: messageId,
      approved_version_hash: approvedVersionHash,
    });
  },

  rejectDraft(messageId: string) {
    return invokeManage<{ ok: true; message: MindMailMessage }>({
      action: 'reject_draft',
      message_id: messageId,
    });
  },
};
