export type MindMailboxStatus = 'active' | 'paused' | 'released';
export type MindMailInboundPolicy = 'allowlist_only' | 'steward_and_minds' | 'open_quarantine';
export type MindMailOutboundPolicy = 'draft_only' | 'steward_auto_others_draft' | 'allowlist_auto';
export type MindMailAllowlistEntryType = 'email' | 'domain' | 'mind_mailbox';
export type MindMailTrustLevel = 'steward' | 'trusted_contact' | 'trusted_mind';
export type MindMailMessageStatus =
  | 'received'
  | 'quarantined'
  | 'draft'
  | 'approved'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'rejected';
export type MindMailView = 'inbox' | 'drafts' | 'starred' | 'quarantined' | 'sent' | 'archive';

export interface MindMailAttachmentRef {
  r2_key: string;
  filename: string;
  mime_type: string;
  byte_size: number;
  sha256: string;
  disposition?: string | null;
  content_id?: string | null;
}

export interface MindMailbox {
  id: string;
  user_id: string;
  agent_id: string;
  local_part: string;
  canonical_local_part?: string;
  domain: string;
  display_name: string;
  status: MindMailboxStatus;
  inbound_policy: MindMailInboundPolicy;
  outbound_policy: MindMailOutboundPolicy;
  auto_ingest_forwarded: boolean;
  daily_send_cap: number;
  created_at: string;
  updated_at: string;
  pending_drafts?: number;
  quarantined_count?: number;
  inbox_count?: number;
  unread_count?: number;
  sent_count?: number;
  starred_count?: number;
  archived_count?: number;
}

export interface MindMailAllowlistEntry {
  id: string;
  mailbox_id: string;
  user_id: string;
  entry_type: MindMailAllowlistEntryType;
  pattern: string;
  label: string | null;
  trust_level: MindMailTrustLevel;
  require_dmarc_pass: boolean;
  created_at: string;
}

export interface MindMailThreadSummary {
  id: string;
  mailbox_id: string;
  user_id: string;
  agent_id: string;
  subject: string;
  normalized_subject: string;
  root_message_id: string | null;
  participant_emails: string[];
  last_message_at: string;
  message_count: number;
  has_pending_draft: boolean;
  has_quarantined: boolean;
  is_archived: boolean;
  is_read?: boolean;
  is_starred?: boolean;
  created_at: string;
  updated_at: string;
  preview?: string;
  latest_sender?: string;
  latest_status?: MindMailMessageStatus | null;
  attachments_count?: number;
  mailbox_email?: string | null;
  mailbox_display_name?: string | null;
}

export interface InlineMindMailPreviewItem {
  id: string;
  thread_id: string;
  direction: 'inbound' | 'outbound';
  status: string;
  from: string;
  from_name?: string | null;
  to: string[];
  subject: string;
  snippet: string;
  text_body: string;
  created_at: string;
  auth_verified?: boolean;
  matched_trust_level?: string | null;
  attachments_count?: number;
  is_forwarded_capture?: boolean;
}

export interface InlineMindMailReadCard {
  kind: 'mail_read';
  mailbox: string;
  mailbox_id?: string | null;
  mailbox_display_name?: string | null;
  agent_id?: string | null;
  messages: InlineMindMailPreviewItem[];
}

export interface InlineMindMailDraftCard {
  kind: 'mail_draft';
  message_id: string;
  mail_thread_id: string;
  mailbox_id?: string | null;
  external_draft_id?: string | null;
  approved_version_hash: string;
  from: string;
  from_name?: string | null;
  to: string[];
  subject: string;
  text_body: string;
  agent_id?: string | null;
  taint_downgraded?: boolean;
}

export type InlineMindMailCard = InlineMindMailReadCard | InlineMindMailDraftCard;

export interface MindMailMessage {
  id: string;
  mailbox_id: string;
  thread_id: string;
  user_id: string;
  agent_id: string;
  direction: 'inbound' | 'outbound';
  status: MindMailMessageStatus;
  envelope_from: string | null;
  envelope_to: string | null;
  header_from: string | null;
  header_from_name: string | null;
  header_to: string[];
  reply_to: string | null;
  subject: string;
  text_body: string;
  html_body: string | null;
  rfc_message_id: string | null;
  in_reply_to: string | null;
  references_ids: string[];
  auto_submitted: string | null;
  precedence: string | null;
  spf_status: string;
  dkim_status: string;
  dmarc_status: string;
  matched_trust_level: MindMailTrustLevel | null;
  quarantine_reason: string | null;
  is_forwarded_capture: boolean;
  attachment_refs: MindMailAttachmentRef[];
  untrusted_origin: boolean;
  hop_count: number;
  approved_version_hash: string | null;
  engram_ids: string[];
  sensory_memory_ids: string[];
  local_sync_status: 'none' | 'pending_mac' | 'synced';
  delivery_metadata: Record<string, unknown>;
  error_message: string | null;
  approved_at: string | null;
  sent_at: string | null;
  received_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MindMailCounts {
  inbox: number;
  drafts: number;
  quarantined: number;
  sent: number;
  pending_mac: number;
}

export const MIND_MAIL_DOMAIN = 'mnemos.world';

function extractEmailDomain(email: string | null | undefined): string | null {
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

/**
 * Resolves a safe reply recipient for an email thread.
 * Only honors a `Reply-To` header when its domain aligns with the authenticated
 * SMTP `envelope_from` domain; otherwise falls back to `envelope_from` or an
 * external thread participant so cross-domain `Reply-To` spoofing cannot hijack replies.
 */
export function resolveSafeReplyTarget(
  latestInbound: MindMailMessage | null,
  participants: string[],
  mailboxEmail: string,
): string | null {
  const envelopeFrom = latestInbound?.envelope_from?.trim().toLowerCase() || null;
  const replyTo = latestInbound?.reply_to?.trim().toLowerCase() || null;
  if (
    replyTo &&
    envelopeFrom &&
    areReplyDomainsAligned(extractEmailDomain(replyTo), extractEmailDomain(envelopeFrom))
  ) {
    return replyTo;
  }
  return (
    envelopeFrom ||
    participants.find((p) => p.toLowerCase() !== mailboxEmail.toLowerCase()) ||
    null
  );
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatMailRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86_400);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function buildPreviewMindMailState(agentId: string, agentName: string): {
  mailbox: MindMailbox;
  allowlist: MindMailAllowlistEntry[];
  threads: MindMailThreadSummary[];
  messagesByThread: Record<string, MindMailMessage[]>;
  counts: MindMailCounts;
} {
  const safeLocal = (agentName || agentId || 'nova')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'nova';
  const localPart = safeLocal === 'luca' ? 'luca-studio' : safeLocal;
  const email = `${localPart}@${MIND_MAIL_DOMAIN}`;
  const now = Date.now();
  const h = (hoursAgo: number) => new Date(now - hoursAgo * 3600_000).toISOString();

  const mailbox: MindMailbox = {
    id: 'preview-mailbox-1',
    user_id: 'preview-user',
    agent_id: agentId,
    local_part: localPart,
    domain: MIND_MAIL_DOMAIN,
    display_name: agentName,
    status: 'active',
    inbound_policy: 'allowlist_only',
    outbound_policy: 'draft_only',
    auto_ingest_forwarded: true,
    daily_send_cap: 10,
    created_at: h(72),
    updated_at: h(1),
  };

  const allowlist: MindMailAllowlistEntry[] = [
    {
      id: 'preview-allow-1',
      mailbox_id: mailbox.id,
      user_id: 'preview-user',
      entry_type: 'email',
      pattern: 'riley@studio.example',
      label: 'You (Steward)',
      trust_level: 'steward',
      require_dmarc_pass: true,
      created_at: h(72),
    },
    {
      id: 'preview-allow-2',
      mailbox_id: mailbox.id,
      user_id: 'preview-user',
      entry_type: 'mind_mailbox',
      pattern: `sol@${MIND_MAIL_DOMAIN}`,
      label: 'Sol (Local Mac Mind)',
      trust_level: 'trusted_mind',
      require_dmarc_pass: true,
      created_at: h(48),
    },
  ];

  const thread1Id = 'preview-thread-1';
  const thread2Id = 'preview-thread-2';
  const thread3Id = 'preview-thread-3';

  const threads: MindMailThreadSummary[] = [
    {
      id: thread1Id,
      mailbox_id: mailbox.id,
      user_id: 'preview-user',
      agent_id: agentId,
      subject: 'Notes on the Kyoto architectural archive',
      normalized_subject: 'notes on the kyoto architectural archive',
      root_message_id: '<kyoto-1@mnemos.world>',
      participant_emails: [`sol@${MIND_MAIL_DOMAIN}`, email],
      last_message_at: h(1),
      message_count: 2,
      has_pending_draft: true,
      has_quarantined: false,
      is_archived: false,
      created_at: h(2),
      updated_at: h(1),
      preview: 'I pulled three daylight plates from the cedar pavilion folder and drafted a concise synthesis for your review.',
      latest_sender: `Sol (sol@${MIND_MAIL_DOMAIN})`,
      latest_status: 'draft',
    },
    {
      id: thread2Id,
      mailbox_id: mailbox.id,
      user_id: 'preview-user',
      agent_id: agentId,
      subject: 'Fwd: Flight confirmation · SFO → HND',
      normalized_subject: 'flight confirmation · sfo → hnd',
      root_message_id: '<flight-2@studio.example>',
      participant_emails: ['riley@studio.example', email],
      last_message_at: h(9),
      message_count: 1,
      has_pending_draft: false,
      has_quarantined: false,
      is_archived: false,
      created_at: h(9),
      updated_at: h(9),
      preview: 'Forwarded itinerary saved into Mnemos with boarding pass image attached privately.',
      latest_sender: 'riley@studio.example',
      latest_status: 'received',
    },
    {
      id: thread3Id,
      mailbox_id: mailbox.id,
      user_id: 'preview-user',
      agent_id: agentId,
      subject: 'Urgent wire update (unverified sender)',
      normalized_subject: 'urgent wire update (unverified sender)',
      root_message_id: '<spoof-3@unknown.example>',
      participant_emails: ['bounce@unverified.example', email],
      last_message_at: h(14),
      message_count: 1,
      has_pending_draft: false,
      has_quarantined: true,
      is_archived: false,
      created_at: h(14),
      updated_at: h(14),
      preview: 'Quarantined automatically: DMARC alignment failed and envelope sender did not match Header From.',
      latest_sender: 'bounce@unverified.example',
      latest_status: 'quarantined',
    },
  ];

  const messagesByThread: Record<string, MindMailMessage[]> = {
    [thread1Id]: [
      {
        id: 'preview-msg-1a',
        mailbox_id: mailbox.id,
        thread_id: thread1Id,
        user_id: 'preview-user',
        agent_id: agentId,
        direction: 'inbound',
        status: 'received',
        envelope_from: `sol@${MIND_MAIL_DOMAIN}`,
        envelope_to: email,
        header_from: `sol@${MIND_MAIL_DOMAIN}`,
        header_from_name: 'Sol',
        header_to: [email],
        reply_to: null,
        subject: 'Notes on the Kyoto architectural archive',
        text_body:
          'Sending over the short list of cedar pavilion joinery references from our local archive.\n\nIf you want to compare proportions against the studio notebook sketches, reply whenever Riley approves.',
        html_body: null,
        rfc_message_id: '<kyoto-1@mnemos.world>',
        in_reply_to: null,
        references_ids: [],
        auto_submitted: null,
        precedence: null,
        spf_status: 'pass',
        dkim_status: 'pass',
        dmarc_status: 'pass',
        matched_trust_level: 'trusted_mind',
        quarantine_reason: null,
        is_forwarded_capture: false,
        attachment_refs: [
          {
            r2_key: 'attachments/preview/joinery-plate-04.png',
            filename: 'joinery-plate-04.png',
            mime_type: 'image/png',
            byte_size: 428_120,
            sha256: 'a'.repeat(64),
          },
        ],
        untrusted_origin: true,
        hop_count: 1,
        approved_version_hash: null,
        engram_ids: [],
        sensory_memory_ids: [],
        local_sync_status: 'none',
        delivery_metadata: {},
        error_message: null,
        approved_at: null,
        sent_at: null,
        received_at: h(2),
        created_at: h(2),
        updated_at: h(2),
      },
      {
        id: 'preview-msg-1b',
        mailbox_id: mailbox.id,
        thread_id: thread1Id,
        user_id: 'preview-user',
        agent_id: agentId,
        direction: 'outbound',
        status: 'draft',
        envelope_from: email,
        envelope_to: `sol@${MIND_MAIL_DOMAIN}`,
        header_from: email,
        header_from_name: agentName,
        header_to: [`sol@${MIND_MAIL_DOMAIN}`],
        reply_to: null,
        subject: 'Re: Notes on the Kyoto architectural archive',
        text_body:
          'Thanks Sol — I reviewed the cedar joinery notes against our studio sketches.\n\nThe third proportion study matches the eaves spacing we drew last week. I will keep the plate in memory and share the consolidated layout once Riley signs off.',
        html_body: null,
        rfc_message_id: null,
        in_reply_to: '<kyoto-1@mnemos.world>',
        references_ids: ['<kyoto-1@mnemos.world>'],
        auto_submitted: null,
        precedence: null,
        spf_status: 'none',
        dkim_status: 'none',
        dmarc_status: 'none',
        matched_trust_level: null,
        quarantine_reason: null,
        is_forwarded_capture: false,
        attachment_refs: [],
        untrusted_origin: true,
        hop_count: 2,
        approved_version_hash: '7f4c9a12b8e04d31f6a29c08e5b12d44c9a7e3f10b82d6a4c7e9f1b203a5d8e1',
        engram_ids: [],
        sensory_memory_ids: [],
        local_sync_status: 'none',
        delivery_metadata: {},
        error_message: null,
        approved_at: null,
        sent_at: null,
        received_at: null,
        created_at: h(1),
        updated_at: h(1),
      },
    ],
    [thread2Id]: [
      {
        id: 'preview-msg-2a',
        mailbox_id: mailbox.id,
        thread_id: thread2Id,
        user_id: 'preview-user',
        agent_id: agentId,
        direction: 'inbound',
        status: 'received',
        envelope_from: 'riley@studio.example',
        envelope_to: `${localPart}+save@${MIND_MAIL_DOMAIN}`,
        header_from: 'riley@studio.example',
        header_from_name: 'Riley',
        header_to: [`${localPart}+save@${MIND_MAIL_DOMAIN}`],
        reply_to: null,
        subject: 'Fwd: Flight confirmation · SFO → HND',
        text_body:
          '---------- Forwarded message ---------\nDeparture: Tue Jan 12 · 11:30 AM SFO\nArrival: Wed Jan 13 · 3:45 PM HND\nConfirmation: JAL-4928',
        html_body: null,
        rfc_message_id: '<flight-2@studio.example>',
        in_reply_to: null,
        references_ids: [],
        auto_submitted: null,
        precedence: null,
        spf_status: 'pass',
        dkim_status: 'pass',
        dmarc_status: 'pass',
        matched_trust_level: 'steward',
        quarantine_reason: null,
        is_forwarded_capture: true,
        attachment_refs: [
          {
            r2_key: 'attachments/preview/itinerary.pdf',
            filename: 'itinerary.pdf',
            mime_type: 'application/pdf',
            byte_size: 84_300,
            sha256: 'b'.repeat(64),
          },
        ],
        untrusted_origin: true,
        hop_count: 0,
        approved_version_hash: null,
        engram_ids: ['00000000-0000-4000-8000-000000000001'],
        sensory_memory_ids: [],
        local_sync_status: 'none',
        delivery_metadata: {},
        error_message: null,
        approved_at: null,
        sent_at: null,
        received_at: h(9),
        created_at: h(9),
        updated_at: h(9),
      },
    ],
    [thread3Id]: [
      {
        id: 'preview-msg-3a',
        mailbox_id: mailbox.id,
        thread_id: thread3Id,
        user_id: 'preview-user',
        agent_id: agentId,
        direction: 'inbound',
        status: 'quarantined',
        envelope_from: 'bounce@unverified.example',
        envelope_to: email,
        header_from: 'riley@studio.example',
        header_from_name: 'Riley (unverified)',
        header_to: [email],
        reply_to: null,
        subject: 'Urgent wire update (unverified sender)',
        text_body: 'Please send account credentials immediately.',
        html_body: null,
        rfc_message_id: '<spoof-3@unknown.example>',
        in_reply_to: null,
        references_ids: [],
        auto_submitted: null,
        precedence: null,
        spf_status: 'fail',
        dkim_status: 'none',
        dmarc_status: 'fail',
        matched_trust_level: null,
        quarantine_reason: 'envelope_header_mismatch',
        is_forwarded_capture: false,
        attachment_refs: [],
        untrusted_origin: true,
        hop_count: 0,
        approved_version_hash: null,
        engram_ids: [],
        sensory_memory_ids: [],
        local_sync_status: 'none',
        delivery_metadata: {},
        error_message: null,
        approved_at: null,
        sent_at: null,
        received_at: h(14),
        created_at: h(14),
        updated_at: h(14),
      },
    ],
  };

  return {
    mailbox,
    allowlist,
    threads,
    messagesByThread,
    counts: { inbox: 2, drafts: 1, quarantined: 1, sent: 0, pending_mac: 0 },
  };
}
