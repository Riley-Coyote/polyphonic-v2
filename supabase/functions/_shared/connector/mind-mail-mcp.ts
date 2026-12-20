/**
 * Polyphonic MCP Connector — Mind Mail tools (`mind_mail_read`, `mind_mail_draft`).
 *
 * Enables connected local/cloud minds in Claude, Claude Code, Codex, Cursor,
 * and Raycast to inspect their `@mnemos.world` inbox/threads and compose
 * version-locked outbound drafts while strictly preserving:
 * - G4 caller isolation (every query filters by verified `user_id` + granted companion)
 * - `<untrusted_external source="mind_mail">` wrapping on all inbound email bodies
 * - 24-hour rolling taint recorded via `recordUntrustedTaint` on inbound reads
 * - Exclusion of `quarantined` / `rejected` mail from external MCP models
 * - Version-locked draft creation honoring `outbound_policy`, hop-limit loop guard,
 *   suppressed-recipient blocking, and 24-hour taint holds (never auto-sends via MCP!)
 */

import { extractEmailDomain, normalizeEmailAddress } from "../mind-mail/address.ts";
import {
  createMindMailDraft,
  type MindMailboxRow,
  type MindMailDbClient,
  type MindMailMessageRow,
} from "../mind-mail/pipeline.ts";
import {
  decideOutboundMode,
  MAX_MIND_MAIL_HOPS,
  type MindMailAllowlistRule,
  type TrustLevel,
} from "../mind-mail/security.ts";
import {
  recordUntrustedTaint,
  shouldDowngradeAutonomousAction,
  wrapUntrustedExternal,
  type TaintDbClient,
} from "../untrusted-input.ts";
import type { SupabaseLike } from "./engine.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MindMailMcpCaller {
  userId: string;
  clientId: string;
  agentId: string;
  siteUrl: string;
  nowMs: number;
}

export type MindMailMcpErrorCode =
  | "bad_input"
  | "mind_mail_unavailable"
  | "unavailable"
  | "failed";

export class MindMailMcpError extends Error {
  constructor(readonly code: MindMailMcpErrorCode, message?: string) {
    super(message ?? code);
    this.name = "MindMailMcpError";
  }
}

async function loadActiveMailbox(
  admin: SupabaseLike,
  userId: string,
  agentId: string,
): Promise<MindMailboxRow> {
  const { data, error } = await admin
    .from("mind_mailboxes")
    .select("*")
    .eq("user_id", userId)
    .eq("agent_id", agentId)
    .eq("status", "active")
    .maybeSingle();

  if (error) throw new MindMailMcpError("unavailable");
  if (!data) throw new MindMailMcpError("mind_mail_unavailable");
  return data as MindMailboxRow;
}

function matchRecipientTrust(
  email: string,
  rules: readonly MindMailAllowlistRule[],
): TrustLevel | null {
  const lower = email.toLowerCase();
  const domain = extractEmailDomain(lower);
  const rank: Record<TrustLevel, number> = {
    steward: 3,
    trusted_mind: 2,
    trusted_contact: 1,
  };
  let best: TrustLevel | null = null;
  for (const rule of rules) {
    const pattern = String(rule.pattern ?? "").trim().toLowerCase();
    if (!pattern) continue;
    let matched = false;
    if (rule.entry_type === "email" || rule.entry_type === "mind_mailbox") {
      matched = pattern === lower;
    } else if (rule.entry_type === "domain" && domain) {
      matched = pattern === domain;
    }
    if (matched) {
      if (!best || rank[rule.trust_level] > rank[best]) {
        best = rule.trust_level;
      }
    }
  }
  return best;
}

export async function executeMindMailReadMcp(
  admin: SupabaseLike,
  caller: MindMailMcpCaller,
  args: {
    threadId: string | null;
    status: "inbox" | "drafts" | "sent" | "all";
    limit: number;
  },
): Promise<Record<string, unknown>> {
  if (args.threadId && !UUID_RE.test(args.threadId)) {
    throw new MindMailMcpError("bad_input");
  }

  const mailbox = await loadActiveMailbox(admin, caller.userId, caller.agentId);

  const allowedStatuses =
    args.status === "inbox"
      ? ["received"]
      : args.status === "drafts"
        ? ["draft"]
        : args.status === "sent"
          ? ["sent"]
          : ["received", "draft", "sent"];

  let query = admin
    .from("mind_mail_messages")
    .select("*")
    .eq("mailbox_id", mailbox.id)
    .eq("user_id", caller.userId)
    .in("status", allowedStatuses)
    .order("created_at", { ascending: false })
    .limit(args.limit);

  if (args.threadId) {
    query = query.eq("thread_id", args.threadId);
  }

  const { data, error } = await query;
  if (error) throw new MindMailMcpError("unavailable");

  const rows = (Array.isArray(data) ? data : []) as MindMailMessageRow[];

  // Defense in depth: never expose quarantined/rejected rows even if a mock ignores `.in`.
  const safeRows = rows.filter(
    (msg) => msg.status === "received" || msg.status === "draft" || msg.status === "sent",
  );

  const firstInbound = safeRows.find((r) => r.direction === "inbound");
  let taintExpiresAt: string | null = null;
  if (firstInbound) {
    const taint = await recordUntrustedTaint(admin as unknown as TaintDbClient, {
      userId: caller.userId,
      agentId: caller.agentId,
      sessionKey: `mcp:${caller.clientId}`,
      sourceKind: "mind_mail",
      sourceRef: firstInbound.id,
      now: new Date(caller.nowMs),
    });
    taintExpiresAt = taint.expiresAt;
  }

  return {
    ok: true,
    source: "mind_mail_untrusted",
    companion: caller.agentId,
    mailbox: `${mailbox.local_part}@${mailbox.domain}`,
    outbound_policy: mailbox.outbound_policy,
    count: safeRows.length,
    ...(taintExpiresAt ? { taint_expires_at: taintExpiresAt } : {}),
    messages: safeRows.map((msg) => ({
      id: msg.id,
      thread_id: msg.thread_id,
      direction: msg.direction,
      status: msg.status,
      from: msg.envelope_from ?? msg.header_from ?? null,
      to: Array.isArray(msg.header_to) ? msg.header_to : [],
      subject: msg.subject,
      created_at: msg.created_at,
      is_forwarded_capture: Boolean(msg.is_forwarded_capture),
      body: msg.direction === "inbound"
        ? wrapUntrustedExternal("mind_mail", (msg.text_body ?? "").slice(0, 6000), {
            from: msg.envelope_from ?? msg.header_from ?? "unknown",
            subject: msg.subject,
            message_id: msg.id,
          })
        : (msg.text_body ?? "").slice(0, 6000),
    })),
  };
}

export async function executeMindMailDraftMcp(
  admin: SupabaseLike,
  caller: MindMailMcpCaller,
  args: {
    to: string;
    subject: string;
    body: string;
    threadId: string | null;
    sessionHeldByRecentRead: boolean;
  },
): Promise<Record<string, unknown>> {
  if (args.threadId && !UUID_RE.test(args.threadId)) {
    throw new MindMailMcpError("bad_input");
  }

  const rawRecipientParts = args.to
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (rawRecipientParts.length === 0 || rawRecipientParts.length > 5) {
    throw new MindMailMcpError("bad_input");
  }
  const normalizedList: string[] = [];
  for (const part of rawRecipientParts) {
    const clean = normalizeEmailAddress(part);
    if (!clean) throw new MindMailMcpError("bad_input");
    normalizedList.push(clean);
  }
  const recipients = Array.from(new Set(normalizedList));
  if (recipients.length === 0 || recipients.length > 5) {
    throw new MindMailMcpError("bad_input");
  }

  const mailbox = await loadActiveMailbox(admin, caller.userId, caller.agentId);
  const mailboxEmail = `${mailbox.local_part}@${mailbox.domain}`.toLowerCase();
  if (recipients.includes(mailboxEmail)) {
    throw new MindMailMcpError("bad_input");
  }

  const { data: suppressedRows, error: supErr } = await admin
    .from("suppressed_emails")
    .select("email")
    .in("email", recipients);
  if (supErr) throw new MindMailMcpError("unavailable");
  if (Array.isArray(suppressedRows) && suppressedRows.length > 0) {
    throw new MindMailMcpError("bad_input");
  }

  // Check 24h rolling taint + recent untrusted MCP read.
  const taintCheck = await shouldDowngradeAutonomousAction(
    admin as unknown as TaintDbClient,
    {
      userId: caller.userId,
      agentId: caller.agentId,
      sessionKey: `mcp:${caller.clientId}`,
      now: new Date(caller.nowMs),
    },
  );
  const sessionTainted = taintCheck.mustRequireApproval || args.sessionHeldByRecentRead;

  let hopCount = 0;
  let inReplyTo: string | null = null;
  let referencesIds: string[] = [];
  let isAutoSubmittedInbound = false;

  if (args.threadId) {
    const { data: ownedThread, error: ownedErr } = await admin
      .from("mind_mail_threads")
      .select("id")
      .eq("id", args.threadId)
      .eq("mailbox_id", mailbox.id)
      .eq("user_id", caller.userId)
      .maybeSingle();
    if (ownedErr) throw new MindMailMcpError("unavailable");
    if (!ownedThread) throw new MindMailMcpError("bad_input");

    const { data: threadRows, error: threadErr } = await admin
      .from("mind_mail_messages")
      .select("rfc_message_id, references_ids, hop_count, auto_submitted, direction, status")
      .eq("thread_id", args.threadId)
      .eq("mailbox_id", mailbox.id)
      .eq("user_id", caller.userId)
      .in("status", ["received", "draft", "sent"])
      .order("created_at", { ascending: false })
      .limit(25);

    if (threadErr) throw new MindMailMcpError("unavailable");
    const validMsgs = (
      Array.isArray(threadRows) ? threadRows : []
    ).filter((row) => {
      const st = (row as { status?: unknown }).status;
      return st === "received" || st === "draft" || st === "sent";
    }) as Array<{
      rfc_message_id?: string | null;
      references_ids?: string[];
      hop_count?: number;
      auto_submitted?: string | null;
      direction?: string;
      status?: string;
    }>;

    if (validMsgs.length > 0) {
      const maxExistingHop = validMsgs.reduce(
        (max, m) => Math.max(max, typeof m.hop_count === "number" && Number.isInteger(m.hop_count) ? m.hop_count : 0),
        0,
      );
      hopCount = maxExistingHop + 1;
      if (hopCount > MAX_MIND_MAIL_HOPS) {
        throw new MindMailMcpError("bad_input");
      }
      const latestInbound = validMsgs.find((m) => m.direction === "inbound" && m.status === "received");
      const anchor = latestInbound ?? validMsgs[0];
      inReplyTo = anchor.rfc_message_id ?? null;
      referencesIds = Array.from(
        new Set([...(anchor.references_ids ?? []), ...(inReplyTo ? [inReplyTo] : [])]),
      );
      if (
        latestInbound &&
        typeof latestInbound.auto_submitted === "string" &&
        latestInbound.auto_submitted.trim() &&
        latestInbound.auto_submitted.trim().toLowerCase() !== "no"
      ) {
        isAutoSubmittedInbound = true;
      }
    }
  }

  // Evaluate mailbox outbound policy against recipient trust + taint hold.
  const { data: allowlistRows, error: allowErr } = await admin
    .from("mind_mail_allowlist")
    .select("*")
    .eq("mailbox_id", mailbox.id)
    .eq("user_id", caller.userId);
  if (allowErr) throw new MindMailMcpError("unavailable");
  const rules = (Array.isArray(allowlistRows) ? allowlistRows : []) as MindMailAllowlistRule[];
  const trusts = recipients.map((r) => matchRecipientTrust(r, rules));
  // Weakest trust level across all recipients governs the outbound policy check.
  const weakestTrust: TrustLevel | null = trusts.some((t) => t === null)
    ? null
    : trusts.every((t) => t === "steward")
      ? "steward"
      : trusts.every((t) => t === "steward" || t === "trusted_mind")
        ? "trusted_mind"
        : "trusted_contact";

  const policyDecision = decideOutboundMode({
    outboundPolicy: mailbox.outbound_policy,
    recipientTrustLevel: weakestTrust,
    sessionTainted,
    hopCount,
    isAutoSubmittedInbound,
  });

  if (policyDecision.blockedLoop) {
    throw new MindMailMcpError("bad_input");
  }

  const created = await createMindMailDraft(admin as unknown as MindMailDbClient, {
    userId: caller.userId,
    mailbox,
    to: recipients,
    subject: args.subject,
    textBody: args.body,
    threadId: args.threadId,
    inReplyTo,
    referencesIds,
    hopCount,
    untrustedOrigin: sessionTainted,
    now: new Date(caller.nowMs),
  });

  return {
    ok: true,
    saved: true,
    status: "draft",
    companion: caller.agentId,
    mailbox: mailboxEmail,
    message_id: created.draft.id,
    thread_id: created.thread.id,
    approved_version_hash: created.draft.approved_version_hash,
    outbound_policy: mailbox.outbound_policy,
    policy_reason: policyDecision.reason,
    taint_held: sessionTainted,
    requires_steward_approval: true,
    review_url: `${caller.siteUrl}/agents/${encodeURIComponent(caller.agentId)}`,
    note: sessionTainted
      ? "Draft saved in Mind Mail and held for steward approval because this session read untrusted external content within the last 24 hours."
      : "Draft saved in Mind Mail for steward review and one-click send.",
  };
}
