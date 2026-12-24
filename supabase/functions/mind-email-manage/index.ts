/**
 * mind-email-manage (Wave 1 — Team A)
 *
 * Authenticated steward API for Personal Mind Email (`<name>@mnemos.world`).
 *
 * Actions:
 * - `check_availability`: validates local_part against reserved/lookalikes & DB uniqueness.
 * - `get_mailbox`: returns mailbox for `agent_id`, allowlist, counts, and readiness flag.
 * - `list_mailboxes`: lists all user mailboxes with pending draft/quarantine counts.
 * - `claim_mailbox`: claims `<local_part>@mnemos.world` and auto-seeds steward's verified email.
 * - `update_settings`: updates policies, status (`active`|`paused`), display_name, auto_ingest_forwarded, daily_send_cap.
 * - `release_mailbox`: marks mailbox `released` (keeping local_part burned against hijacking).
 * - `add_allowlist` / `remove_allowlist`: manages approved people, domains, and `@mnemos.world` minds.
 * - `list_threads` / `get_thread`: browses Inbox / Drafts / Quarantined / Sent threads & messages.
 * - `promote_quarantined`: moves a quarantined message to Inbox (optionally trusting sender).
 * - `compose_draft` / `edit_draft` / `approve_and_send_draft` / `reject_draft`: version-locked draft lifecycle.
 * - `poll_local_sync` / `ack_local_sync`: Mac / OpenClaw local mind mail pickup queue.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { assertUuid, ExternalVaultError, safeLabel } from "../_shared/external-vault/cipher.ts";
import {
  MIND_MAIL_DOMAIN,
  normalizeEmailAddress,
  stripHeaderInjection,
  suggestMailboxLocalPart,
  validateMailboxLocalPart,
} from "../_shared/mind-mail/address.ts";
import {
  createMindMailDraft,
  dispatchMindMailSend,
  editMindMailDraft,
  generateMindMailComposeWithOpenRouter,
  generateMindMailDraftWithOpenRouter,
  promoteQuarantinedMessage,
  rejectMindMailDraft,
  type MindMailboxRow,
  type MindMailDbClient,
  type MindMailMessageRow,
  type MindMailThreadRow,
} from "../_shared/mind-mail/pipeline.ts";
import { isSubstrateAgentId } from "../_shared/agent-scope.ts";
import { recordUntrustedTaint, type TaintDbClient, wrapUntrustedExternal } from "../_shared/untrusted-input.ts";
import type {
  AllowlistEntryType,
  InboundPolicy,
  OutboundPolicy,
  TrustLevel,
} from "../_shared/mind-mail/security.ts";

const VALID_INBOUND_POLICIES = new Set<InboundPolicy>([
  "allowlist_only",
  "steward_and_minds",
  "open_quarantine",
]);
const VALID_OUTBOUND_POLICIES = new Set<OutboundPolicy>([
  "draft_only",
  "steward_auto_others_draft",
  "allowlist_auto",
]);
const VALID_ENTRY_TYPES = new Set<AllowlistEntryType>(["email", "domain", "mind_mailbox"]);
const VALID_TRUST_LEVELS = new Set<TrustLevel>(["steward", "trusted_contact", "trusted_mind"]);

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function isWorkerConfigured(): boolean {
  const url = (Deno.env.get("MIND_MAIL_WORKER_URL") ?? "").trim();
  const secret = (Deno.env.get("MIND_MAIL_SEND_SECRET") ?? "").trim();
  return Boolean(url && secret);
}

function sanitizeAgentId(raw: unknown): string {
  const cleaned = typeof raw === "string" ? raw.trim().slice(0, 120) : "";
  return cleaned || "luca";
}

function validateAllowlistPattern(
  entryType: AllowlistEntryType,
  rawPattern: string,
): { ok: true; pattern: string } | { ok: false; error: string } {
  const trimmed = stripHeaderInjection(rawPattern).toLowerCase();
  if (!trimmed || trimmed.length > 254) {
    return { ok: false, error: "Invalid sender pattern" };
  }

  if (entryType === "email") {
    const email = normalizeEmailAddress(trimmed);
    if (!email) return { ok: false, error: "Enter a valid email address" };
    return { ok: true, pattern: email };
  }

  if (entryType === "mind_mailbox") {
    const withDomain = trimmed.includes("@") ? trimmed : `${trimmed}@${MIND_MAIL_DOMAIN}`;
    const email = normalizeEmailAddress(withDomain);
    if (!email || !email.endsWith(`@${MIND_MAIL_DOMAIN}`)) {
      return { ok: false, error: `Mind mailbox must be an @${MIND_MAIL_DOMAIN} address` };
    }
    return { ok: true, pattern: email };
  }

  const domain = trimmed.replace(/^@/, "");
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain)) {
    return { ok: false, error: "Enter a valid domain name (e.g. studio.org)" };
  }
  return { ok: true, pattern: domain };
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(req, { error: "Sign in required" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !userData.user || userData.user.is_anonymous === true) {
      return json(req, { error: "Sign in required" }, 401);
    }

    const user = userData.user;
    const userId = user.id;

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === "string" ? body.action.trim() : "";

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = admin as unknown as MindMailDbClient;
    const workerConfigured = isWorkerConfigured();

    // 1. Check availability
    if (action === "check_availability") {
      const rawLocal = typeof body?.local_part === "string" ? body.local_part : "";
      const validation = validateMailboxLocalPart(rawLocal);
      if (!validation.ok) {
        return json(req, {
          ok: true,
          available: false,
          code: validation.code,
          reason: validation.error,
        });
      }

      const { data: taken } = await admin
        .from("mind_mailboxes")
        .select("id")
        .or(`local_part.eq.${validation.localPart},canonical_local_part.eq.${validation.canonicalLocalPart}`)
        .limit(1);

      const isTaken = Array.isArray(taken) && taken.length > 0;
      return json(req, {
        ok: true,
        available: !isTaken,
        local_part: validation.localPart,
        email: validation.email,
        reason: isTaken ? `${validation.email} is already claimed.` : null,
      });
    }

    // 2. Get mailbox for a specific agent
    if (action === "get_mailbox") {
      const agentId = sanitizeAgentId(body?.agent_id);
      const agentName = typeof body?.agent_name === "string" ? body.agent_name : agentId;

      const { data: mailboxRow, error: mbErr } = await admin
        .from("mind_mailboxes")
        .select("*")
        .eq("user_id", userId)
        .eq("agent_id", agentId)
        .neq("status", "released")
        .maybeSingle();

      if (mbErr) return json(req, { error: "Could not load mailbox" }, 503);
      if (!mailboxRow) {
        return json(req, {
          ok: true,
          mailbox: null,
          allowlist: [],
          counts: { inbox: 0, drafts: 0, quarantined: 0, sent: 0, pending_mac: 0 },
          suggested_local_part: suggestMailboxLocalPart(agentName),
          steward_email: user.email ?? null,
          worker_configured: workerConfigured,
        });
      }

      const mailbox = mailboxRow as MindMailboxRow;
      const [{ data: allowlist }, { data: messages }] = await Promise.all([
        admin
          .from("mind_mail_allowlist")
          .select("*")
          .eq("mailbox_id", mailbox.id)
          .eq("user_id", userId)
          .order("created_at", { ascending: true }),
        admin
          .from("mind_mail_messages")
          .select("status, direction, local_sync_status")
          .eq("mailbox_id", mailbox.id)
          .eq("user_id", userId),
      ]);

      const rows = Array.isArray(messages)
        ? (messages as Array<{ status?: string; direction?: string; local_sync_status?: string }>)
        : [];
      const counts = {
        inbox: rows.filter((r) => r.direction === "inbound" && r.status === "received").length,
        drafts: rows.filter((r) => r.direction === "outbound" && (r.status === "draft" || r.status === "approved")).length,
        quarantined: rows.filter((r) => r.status === "quarantined").length,
        sent: rows.filter((r) => r.direction === "outbound" && r.status === "sent").length,
        pending_mac: rows.filter((r) => r.local_sync_status === "pending_mac").length,
      };

      return json(req, {
        ok: true,
        mailbox,
        allowlist: allowlist ?? [],
        counts,
        steward_email: user.email ?? null,
        worker_configured: workerConfigured,
      });
    }

    // 3. List all active/paused mailboxes for this user
    if (action === "list_mailboxes") {
      const { data: mailboxes, error: listErr } = await admin
        .from("mind_mailboxes")
        .select("*")
        .eq("user_id", userId)
        .neq("status", "released")
        .order("created_at", { ascending: true });

      if (listErr) return json(req, { error: "Could not load mailboxes" }, 503);

      const list = (mailboxes ?? []) as MindMailboxRow[];
      const [{ data: allThreads }, { data: pendingMsgs }] = list.length > 0
        ? await Promise.all([
            admin
              .from("mind_mail_threads")
              .select("mailbox_id, has_received, has_sent, has_pending_draft, has_quarantined, is_archived, is_read, is_starred")
              .eq("user_id", userId),
            admin
              .from("mind_mail_messages")
              .select("mailbox_id, direction, status")
              .eq("user_id", userId)
              .in("status", ["draft", "approved", "quarantined"]),
          ])
        : [{ data: [] }, { data: [] }];

      const draftMap = new Map<string, number>();
      const quarantineMap = new Map<string, number>();
      for (const row of (pendingMsgs ?? []) as Array<{ mailbox_id: string; direction?: string; status: string }>) {
        if ((row.status === "draft" || row.status === "approved") && row.direction !== "inbound") {
          draftMap.set(row.mailbox_id, (draftMap.get(row.mailbox_id) ?? 0) + 1);
        }
        if (row.status === "quarantined") {
          quarantineMap.set(row.mailbox_id, (quarantineMap.get(row.mailbox_id) ?? 0) + 1);
        }
      }

      const inboxMap = new Map<string, number>();
      const unreadMap = new Map<string, number>();
      const sentMap = new Map<string, number>();
      const starredMap = new Map<string, number>();
      const archiveMap = new Map<string, number>();

      for (const t of (allThreads ?? []) as Array<{
        mailbox_id: string;
        has_received?: boolean;
        has_sent?: boolean;
        has_pending_draft?: boolean;
        has_quarantined?: boolean;
        is_archived?: boolean;
        is_read?: boolean;
        is_starred?: boolean;
      }>) {
        if (t.is_archived) {
          archiveMap.set(t.mailbox_id, (archiveMap.get(t.mailbox_id) ?? 0) + 1);
        } else {
          if (t.has_received) {
            inboxMap.set(t.mailbox_id, (inboxMap.get(t.mailbox_id) ?? 0) + 1);
            if (t.is_read === false) {
              unreadMap.set(t.mailbox_id, (unreadMap.get(t.mailbox_id) ?? 0) + 1);
            }
          }
          if (t.has_sent) {
            sentMap.set(t.mailbox_id, (sentMap.get(t.mailbox_id) ?? 0) + 1);
          }
        }
        if (t.is_starred) {
          starredMap.set(t.mailbox_id, (starredMap.get(t.mailbox_id) ?? 0) + 1);
        }
      }

      return json(req, {
        ok: true,
        mailboxes: list.map((mb) => ({
          ...mb,
          pending_drafts: draftMap.get(mb.id) ?? 0,
          quarantined_count: quarantineMap.get(mb.id) ?? 0,
          inbox_count: inboxMap.get(mb.id) ?? 0,
          unread_count: unreadMap.get(mb.id) ?? 0,
          sent_count: sentMap.get(mb.id) ?? 0,
          starred_count: starredMap.get(mb.id) ?? 0,
          archived_count: archiveMap.get(mb.id) ?? 0,
        })),
        worker_configured: workerConfigured,
      });
    }

    // 4. Claim mailbox (<name>@mnemos.world) & auto-seed steward verified email
    if (action === "claim_mailbox") {
      const agentId = sanitizeAgentId(body?.agent_id);
      if (!isSubstrateAgentId(agentId)) {
        return json(
          req,
          { error: "Only primary companions can claim a mailbox.", code: "invalid_agent" },
          400,
        );
      }

      // Verify the user actually owns this agent (prevent squatting with arbitrary synthetic agent_ids).
      if (agentId !== "luca") {
        const { data: ownedAgent } = await admin
          .from("agent_configs")
          .select("id")
          .eq("user_id", userId)
          .eq("id", agentId)
          .maybeSingle();
        if (!ownedAgent) {
          return json(
            req,
            { error: "Companion not found for this account.", code: "agent_not_found" },
            404,
          );
        }
      }

      // Enforce per-user active mailbox cap to prevent address squatting.
      const MAX_MAILBOXES_PER_USER = 5;
      const { data: activeMailboxes } = await admin
        .from("mind_mailboxes")
        .select("id")
        .eq("user_id", userId)
        .neq("status", "released")
        .limit(MAX_MAILBOXES_PER_USER);
      if ((activeMailboxes?.length ?? 0) >= MAX_MAILBOXES_PER_USER) {
        return json(
          req,
          { error: `You can hold at most ${MAX_MAILBOXES_PER_USER} active mailboxes.`, code: "mailbox_limit_reached" },
          429,
        );
      }

      const rawLocal = typeof body?.local_part === "string" ? body.local_part : "";
      const validation = validateMailboxLocalPart(rawLocal);
      if (!validation.ok) {
        return json(req, { error: validation.error, code: validation.code }, 400);
      }

      const { data: existingForAgent } = await admin
        .from("mind_mailboxes")
        .select("id, local_part")
        .eq("user_id", userId)
        .eq("agent_id", agentId)
        .neq("status", "released")
        .maybeSingle();

      if (existingForAgent) {
        return json(
          req,
          { error: "This companion already has a claimed mailbox.", code: "agent_already_has_mailbox" },
          409,
        );
      }

      const { data: taken } = await admin
        .from("mind_mailboxes")
        .select("id")
        .or(`local_part.eq.${validation.localPart},canonical_local_part.eq.${validation.canonicalLocalPart}`)
        .limit(1);

      if (Array.isArray(taken) && taken.length > 0) {
        return json(
          req,
          { error: `${validation.email} is already taken.`, code: "address_taken" },
          409,
        );
      }

      const displayName = safeLabel(body?.display_name, agentId === "luca" ? "Luca" : validation.localPart);
      const { data: created, error: createErr } = await admin
        .from("mind_mailboxes")
        .insert({
          user_id: userId,
          agent_id: agentId,
          local_part: validation.localPart,
          canonical_local_part: validation.canonicalLocalPart,
          domain: MIND_MAIL_DOMAIN,
          display_name: displayName,
          status: "active",
          inbound_policy: "allowlist_only",
          outbound_policy: "draft_only",
          auto_ingest_forwarded: true,
          daily_send_cap: 10,
        })
        .select("*")
        .single();

      if (createErr || !created) {
        const msg = createErr?.code === "23505"
          ? `${validation.email} was just claimed. Try another name.`
          : "Could not claim mailbox";
        return json(req, { error: msg, code: createErr?.code === "23505" ? "address_taken" : "db_error" }, createErr?.code === "23505" ? 409 : 503);
      }

      const mailbox = created as MindMailboxRow;
      const allowlist: unknown[] = [];

      // Auto-seed steward's verified email on the allowlist (only when email is confirmed).
      const hasConfirmedEmail = Boolean(user.email_confirmed_at);
      const stewardEmail = hasConfirmedEmail && user.email ? normalizeEmailAddress(user.email) : null;
      if (stewardEmail) {
        const { data: seeded } = await admin
          .from("mind_mail_allowlist")
          .insert({
            mailbox_id: mailbox.id,
            user_id: userId,
            entry_type: "email",
            pattern: stewardEmail,
            label: "You (Steward)",
            trust_level: "steward",
            require_dmarc_pass: true,
          })
          .select("*")
          .maybeSingle();
        if (seeded) allowlist.push(seeded);
      }

      return json(
        req,
        {
          ok: true,
          mailbox,
          allowlist,
          worker_configured: workerConfigured,
        },
        201,
      );
    }

    // 5. Update mailbox privacy/policy settings
    if (action === "update_settings") {
      const mailboxId = assertUuid(body?.mailbox_id);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

      if (typeof body?.display_name === "string" && body.display_name.trim()) {
        patch.display_name = safeLabel(body.display_name, "Mind");
      }
      if (body?.status === "active" || body?.status === "paused") {
        patch.status = body.status;
      }
      if (typeof body?.inbound_policy === "string") {
        if (!VALID_INBOUND_POLICIES.has(body.inbound_policy as InboundPolicy)) {
          return json(req, { error: "Invalid inbound_policy" }, 400);
        }
        patch.inbound_policy = body.inbound_policy;
      }
      if (typeof body?.outbound_policy === "string") {
        if (!VALID_OUTBOUND_POLICIES.has(body.outbound_policy as OutboundPolicy)) {
          return json(req, { error: "Invalid outbound_policy" }, 400);
        }
        patch.outbound_policy = body.outbound_policy;
      }
      if (typeof body?.auto_ingest_forwarded === "boolean") {
        patch.auto_ingest_forwarded = body.auto_ingest_forwarded;
      }
      if (typeof body?.daily_send_cap === "number" && Number.isFinite(body.daily_send_cap)) {
        patch.daily_send_cap = Math.max(0, Math.min(100, Math.round(body.daily_send_cap)));
      }

      const { data: updated, error: upErr } = await admin
        .from("mind_mailboxes")
        .update(patch)
        .eq("id", mailboxId)
        .eq("user_id", userId)
        .neq("status", "released")
        .select("*")
        .maybeSingle();

      if (upErr) return json(req, { error: "Could not update mailbox settings" }, 503);
      if (!updated) return json(req, { error: "Mailbox not found" }, 404);
      return json(req, { ok: true, mailbox: updated });
    }

    // 6. Release mailbox (retains burned local_part against third-party hijacking)
    if (action === "release_mailbox") {
      const mailboxId = assertUuid(body?.mailbox_id);
      const { data: released, error: relErr } = await admin
        .from("mind_mailboxes")
        .update({ status: "released", updated_at: new Date().toISOString() })
        .eq("id", mailboxId)
        .eq("user_id", userId)
        .neq("status", "released")
        .select("*")
        .maybeSingle();

      if (relErr) return json(req, { error: "Could not release mailbox" }, 503);
      if (!released) return json(req, { error: "Mailbox not found" }, 404);
      return json(req, { ok: true, released: true, mailbox: released });
    }

    // 7. Add allowlist rule
    if (action === "add_allowlist") {
      const mailboxId = assertUuid(body?.mailbox_id);
      const entryType = typeof body?.entry_type === "string"
        ? (body.entry_type.trim() as AllowlistEntryType)
        : "email";
      if (!VALID_ENTRY_TYPES.has(entryType)) {
        return json(req, { error: "Invalid entry_type" }, 400);
      }

      const rawPattern = typeof body?.pattern === "string" ? body.pattern : "";
      const validated = validateAllowlistPattern(entryType, rawPattern);
      if (!validated.ok) {
        return json(req, { error: validated.error }, 400);
      }

      const defaultTrust: TrustLevel = entryType === "mind_mailbox" ? "trusted_mind" : "trusted_contact";
      const trustLevel = typeof body?.trust_level === "string" && VALID_TRUST_LEVELS.has(body.trust_level as TrustLevel)
        ? (body.trust_level as TrustLevel)
        : defaultTrust;
      const requireDmarc = body?.require_dmarc_pass !== false;
      const label = typeof body?.label === "string" && body.label.trim()
        ? stripHeaderInjection(body.label).slice(0, 120)
        : null;

      const { data: ownedMb } = await admin
        .from("mind_mailboxes")
        .select("id")
        .eq("id", mailboxId)
        .eq("user_id", userId)
        .neq("status", "released")
        .maybeSingle();
      if (!ownedMb) return json(req, { error: "Mailbox not found" }, 404);

      const { data: entry, error: addErr } = await admin
        .from("mind_mail_allowlist")
        .insert({
          mailbox_id: mailboxId,
          user_id: userId,
          entry_type: entryType,
          pattern: validated.pattern,
          label,
          trust_level: trustLevel,
          require_dmarc_pass: requireDmarc,
        })
        .select("*")
        .single();

      if (addErr) {
        const isDup = addErr.code === "23505";
        return json(
          req,
          { error: isDup ? "That sender is already on the allowlist." : "Could not add sender" },
          isDup ? 409 : 503,
        );
      }

      return json(req, { ok: true, entry }, 201);
    }

    // 8. Remove allowlist rule
    if (action === "remove_allowlist") {
      const entryId = assertUuid(body?.entry_id);
      const { error: delErr } = await admin
        .from("mind_mail_allowlist")
        .delete()
        .eq("id", entryId)
        .eq("user_id", userId);

      if (delErr) return json(req, { error: "Could not remove allowlist entry" }, 503);
      return json(req, { ok: true, removed: true, entry_id: entryId });
    }

    // 9. List threads (SQL-filtered per view BEFORE limit so spam can never blank Inbox)
    if (action === "list_threads") {
      const mailboxId = assertUuid(body?.mailbox_id);
      const rawView = typeof body?.view === "string" ? body.view.trim().toLowerCase() : "inbox";
      const validViews = new Set(["inbox", "drafts", "quarantined", "sent", "all"]);
      const view = validViews.has(rawView) ? rawView : "inbox";
      const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 40;
      const limit = Math.max(1, Math.min(100, Math.round(rawLimit)));

      let query = admin
        .from("mind_mail_threads")
        .select("*")
        .eq("mailbox_id", mailboxId)
        .eq("user_id", userId)
        .eq("is_archived", false);

      if (view === "inbox") {
        query = query.eq("has_received", true);
      } else if (view === "drafts") {
        query = query.eq("has_pending_draft", true);
      } else if (view === "quarantined") {
        query = query.eq("has_quarantined", true);
      } else if (view === "sent") {
        query = query.eq("has_sent", true);
      }

      const { data: threadsData, error: thErr } = await query
        .order("last_message_at", { ascending: false })
        .limit(limit);
      if (thErr) return json(req, { error: "Could not load threads" }, 503);

      const threads = (threadsData ?? []) as MindMailThreadRow[];
      const threadIds = threads.map((t) => t.id);

      const latestByThread = new Map<string, MindMailMessageRow>();

      if (threadIds.length > 0) {
        const { data: msgRows } = await admin
          .from("mind_mail_messages")
          .select("id, thread_id, direction, status, envelope_from, header_from_name, header_to, subject, text_body, is_forwarded_capture, created_at")
          .eq("mailbox_id", mailboxId)
          .eq("user_id", userId)
          .in("thread_id", threadIds)
          .order("created_at", { ascending: false });

        for (const msg of (msgRows ?? []) as MindMailMessageRow[]) {
          if (!latestByThread.has(msg.thread_id)) {
            latestByThread.set(msg.thread_id, msg);
          }
        }
      }

      const hydrated = threads.map((thread) => {
        const latest = latestByThread.get(thread.id);
        return {
          ...thread,
          preview: latest?.text_body ? latest.text_body.slice(0, 160).replace(/\s+/g, " ").trim() : "",
          latest_sender: latest?.header_from_name || latest?.envelope_from || thread.participant_emails[0] || "",
          latest_status: latest?.status ?? null,
        };
      });

      return json(req, { ok: true, threads: hydrated });
    }

    // 10. Get single thread with full ordered messages
    if (action === "get_thread") {
      const threadId = assertUuid(body?.thread_id);
      const [{ data: thread, error: thErr }, { data: messages, error: msgErr }] = await Promise.all([
        admin
          .from("mind_mail_threads")
          .select("*")
          .eq("id", threadId)
          .eq("user_id", userId)
          .maybeSingle(),
        admin
          .from("mind_mail_messages")
          .select("*")
          .eq("thread_id", threadId)
          .eq("user_id", userId)
          .order("created_at", { ascending: true }),
      ]);

      if (thErr || msgErr) return json(req, { error: "Could not load thread" }, 503);
      if (!thread) return json(req, { error: "Thread not found" }, 404);
      return json(req, { ok: true, thread, messages: messages ?? [] });
    }

    // 11. Promote quarantined message to Inbox
    if (action === "promote_quarantined") {
      const messageId = assertUuid(body?.message_id);
      const trustSender = body?.trust_sender === true;
      const result = await promoteQuarantinedMessage(db, {
        userId,
        messageId,
        trustSender,
      });
      if (!result.ok) return json(req, { error: result.error }, result.status);
      return json(req, {
        ok: true,
        message: result.message,
        allowlist_added: result.allowlistAdded,
      });
    }

    // 12. Compose new draft or thread reply draft
    if (action === "compose_draft") {
      const mailboxId = assertUuid(body?.mailbox_id);
      const { data: mbRow } = await admin
        .from("mind_mailboxes")
        .select("*")
        .eq("id", mailboxId)
        .eq("user_id", userId)
        .neq("status", "released")
        .maybeSingle();
      if (!mbRow) return json(req, { error: "Mailbox not found" }, 404);

      const rawTo = Array.isArray(body?.to)
        ? body.to.filter((e): e is string => typeof e === "string")
        : typeof body?.to === "string"
          ? body.to.split(",").map((s) => s.trim()).filter(Boolean)
          : [];
      const subject = typeof body?.subject === "string" ? body.subject : "";
      const textBody = typeof body?.text_body === "string" ? body.text_body : "";
      const htmlBody = typeof body?.html_body === "string" ? body.html_body : null;
      const threadId = typeof body?.thread_id === "string" && body.thread_id.trim()
        ? assertUuid(body.thread_id)
        : null;
      const inReplyTo = typeof body?.in_reply_to === "string" && body.in_reply_to.trim()
        ? body.in_reply_to.trim()
        : null;
      const referencesIds = Array.isArray(body?.references_ids)
        ? body.references_ids.filter((r): r is string => typeof r === "string")
        : [];

      try {
        const created = await createMindMailDraft(db, {
          userId,
          mailbox: mbRow as MindMailboxRow,
          to: rawTo,
          subject,
          textBody,
          htmlBody,
          threadId,
          inReplyTo,
          referencesIds,
          untrustedOrigin: false,
        });

        return json(req, { ok: true, thread: created.thread, draft: created.draft }, 201);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Could not save draft";
        return json(req, { error: message }, 400);
      }
    }

    // 13. Edit pending draft (recomputes approved_version_hash)
    if (action === "edit_draft") {
      const messageId = assertUuid(body?.message_id);
      const to = Array.isArray(body?.to)
        ? body.to.filter((e): e is string => typeof e === "string")
        : typeof body?.to === "string"
          ? body.to.split(",").map((s) => s.trim()).filter(Boolean)
          : undefined;
      const updated = await editMindMailDraft(db, {
        userId,
        messageId,
        to,
        subject: typeof body?.subject === "string" ? body.subject : undefined,
        textBody: typeof body?.text_body === "string" ? body.text_body : undefined,
        htmlBody: body?.html_body === null || typeof body?.html_body === "string"
          ? (body.html_body as string | null)
          : undefined,
        expectedVersionHash: typeof body?.approved_version_hash === "string" && body.approved_version_hash.trim()
          ? body.approved_version_hash.trim()
          : undefined,
      });

      if (!updated.ok) {
        return json(req, { error: updated.error, code: updated.code }, updated.status);
      }
      return json(req, { ok: true, draft: updated.draft });
    }

    // 14. Approve and send draft (re-verifies approved_version_hash server-side)
    if (action === "approve_and_send_draft") {
      const messageId = assertUuid(body?.message_id);
      const versionHash = typeof body?.approved_version_hash === "string"
        ? body.approved_version_hash.trim()
        : "";
      if (!versionHash) {
        return json(
          req,
          { error: "approved_version_hash is required to approve and send a draft" },
          400,
        );
      }

      const outcome = await dispatchMindMailSend(
        {
          db,
          workerUrl: Deno.env.get("MIND_MAIL_WORKER_URL") ?? "",
          sendSecret: Deno.env.get("MIND_MAIL_SEND_SECRET") ?? "",
        },
        {
          userId,
          messageId,
          expectedVersionHash: versionHash,
        },
      );

      return json(
        req,
        {
          ok: outcome.ok,
          code: outcome.code,
          error: outcome.error,
          message: outcome.message,
          delivery: outcome.delivery,
        },
        outcome.status,
      );
    }

    // 15. Discard draft
    if (action === "reject_draft") {
      const messageId = assertUuid(body?.message_id);
      const result = await rejectMindMailDraft(db, { userId, messageId });
      if (!result.ok) return json(req, { error: result.error }, result.status);
      return json(req, { ok: true, message: result.message });
    }

    // 16. Poll pending Mac / OpenClaw local sync messages
    if (action === "poll_local_sync") {
      const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 25;
      const limit = Math.max(1, Math.min(100, Math.round(rawLimit)));

      let query = admin
        .from("mind_mail_messages")
        .select("*")
        .eq("user_id", userId)
        .eq("local_sync_status", "pending_mac")
        .order("created_at", { ascending: true })
        .limit(limit);

      if (typeof body?.mailbox_id === "string" && body.mailbox_id.trim()) {
        query = query.eq("mailbox_id", assertUuid(body.mailbox_id));
      }

      const { data: pending, error: pollErr } = await query;
      if (pollErr) return json(req, { error: "Could not load local sync queue" }, 503);
      return json(req, { ok: true, messages: pending ?? [] });
    }

    // 17. Acknowledge local Mac / OpenClaw sync completion
    if (action === "ack_local_sync") {
      const rawIds = Array.isArray(body?.message_ids) ? body.message_ids : [];
      const ids = rawIds
        .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        .slice(0, 100)
        .map((id) => assertUuid(id));

      if (ids.length === 0) {
        return json(req, { error: "message_ids array is required" }, 400);
      }

      const { data: acked, error: ackErr } = await admin
        .from("mind_mail_messages")
        .update({ local_sync_status: "synced", updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .in("id", ids)
        .select("id");

      if (ackErr) return json(req, { error: "Could not acknowledge sync" }, 503);
      return json(req, {
        ok: true,
        synced_count: Array.isArray(acked) ? acked.length : 0,
      });
    }

    // 18. Unified cross-mailbox thread browser (`All Inboxes`, `Needs Approval`, `Starred`, `Archive`, search)
    if (action === "list_all_threads") {
      const mailboxIdFilter = typeof body?.mailbox_id === "string" && body.mailbox_id.trim()
        ? assertUuid(body.mailbox_id)
        : null;
      const rawView = typeof body?.view === "string" ? body.view.trim().toLowerCase() : "inbox";
      const validViews = new Set(["inbox", "drafts", "starred", "quarantined", "sent", "archive", "all"]);
      const view = validViews.has(rawView) ? rawView : "inbox";
      const search = typeof body?.search === "string" ? body.search.trim().toLowerCase().slice(0, 120) : "";
      const unreadOnly = body?.unread_only === true;
      const rawLimit = typeof body?.limit === "number" && Number.isFinite(body.limit) ? body.limit : 60;
      const limit = Math.max(1, Math.min(120, Math.round(rawLimit)));

      const { data: mbRows } = await admin
        .from("mind_mailboxes")
        .select("*")
        .eq("user_id", userId)
        .neq("status", "released");
      const mailboxById = new Map<string, MindMailboxRow>();
      for (const mb of (mbRows ?? []) as MindMailboxRow[]) {
        mailboxById.set(mb.id, mb);
      }

      let query = admin
        .from("mind_mail_threads")
        .select("*")
        .eq("user_id", userId);

      if (mailboxIdFilter) {
        query = query.eq("mailbox_id", mailboxIdFilter);
      }

      if (view === "archive") {
        query = query.eq("is_archived", true);
      } else if (view === "starred") {
        query = query.eq("is_starred", true);
      } else {
        query = query.eq("is_archived", false);
        if (view === "inbox") query = query.eq("has_received", true);
        else if (view === "drafts") query = query.eq("has_pending_draft", true);
        else if (view === "quarantined") query = query.eq("has_quarantined", true);
        else if (view === "sent") query = query.eq("has_sent", true);
      }

      if (unreadOnly) {
        query = query.eq("is_read", false);
      }

      const { data: threadsData, error: thErr } = await query
        .order("last_message_at", { ascending: false })
        .limit(search ? Math.min(200, limit * 3) : limit);
      if (thErr) return json(req, { error: "Could not load threads" }, 503);

      const threads = (threadsData ?? []) as MindMailThreadRow[];
      const threadIds = threads.map((t) => t.id);

      const latestByThread = new Map<string, MindMailMessageRow>();
      const attachmentsByThread = new Map<string, number>();

      if (threadIds.length > 0) {
        const { data: msgRows } = await admin
          .from("mind_mail_messages")
          .select("id, thread_id, direction, status, envelope_from, header_from_name, header_to, subject, text_body, attachment_refs, is_forwarded_capture, created_at")
          .eq("user_id", userId)
          .in("thread_id", threadIds)
          .order("created_at", { ascending: false });

        for (const msg of (msgRows ?? []) as MindMailMessageRow[]) {
          if (!latestByThread.has(msg.thread_id)) {
            latestByThread.set(msg.thread_id, msg);
          }
          const attCount = Array.isArray(msg.attachment_refs) ? msg.attachment_refs.length : 0;
          if (attCount > 0) {
            attachmentsByThread.set(msg.thread_id, (attachmentsByThread.get(msg.thread_id) ?? 0) + attCount);
          }
        }
      }

      let hydrated = threads.map((thread) => {
        const latest = latestByThread.get(thread.id);
        const mb = mailboxById.get(thread.mailbox_id);
        return {
          ...thread,
          is_read: thread.is_read ?? true,
          is_starred: thread.is_starred ?? false,
          preview: latest?.text_body ? latest.text_body.slice(0, 180).replace(/\s+/g, " ").trim() : "",
          latest_sender: latest?.header_from_name || latest?.envelope_from || thread.participant_emails[0] || "",
          latest_status: latest?.status ?? null,
          attachments_count: attachmentsByThread.get(thread.id) ?? 0,
          mailbox_email: mb ? `${mb.local_part}@${mb.domain}` : null,
          mailbox_display_name: mb?.display_name ?? null,
        };
      });

      if (search) {
        hydrated = hydrated.filter((t) => {
          const hay = [
            t.subject,
            t.latest_sender,
            t.preview,
            t.mailbox_email ?? "",
            t.mailbox_display_name ?? "",
            ...(t.participant_emails ?? []),
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(search);
        }).slice(0, limit);
      }

      return json(req, { ok: true, threads: hydrated });
    }

    // 19. Update thread client flags (`is_read`, `is_starred`, `is_archived`)
    if (action === "set_thread_flags") {
      const threadId = assertUuid(body?.thread_id);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body?.is_read === "boolean") patch.is_read = body.is_read;
      if (typeof body?.is_starred === "boolean") patch.is_starred = body.is_starred;
      if (typeof body?.is_archived === "boolean") patch.is_archived = body.is_archived;

      if (Object.keys(patch).length <= 1) {
        return json(req, { error: "Provide at least one flag to update" }, 400);
      }

      const { data: updated, error: updErr } = await admin
        .from("mind_mail_threads")
        .update(patch)
        .eq("id", threadId)
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();

      if (updErr) return json(req, { error: "Could not update thread flags" }, 503);
      if (!updated) return json(req, { error: "Thread not found" }, 404);
      return json(req, { ok: true, thread: updated });
    }

    // 20. Secure owner-only attachment pickup from private R2 via Cloudflare Worker
    if (action === "get_attachment") {
      const messageId = assertUuid(body?.message_id);
      const r2Key = typeof body?.r2_key === "string" ? body.r2_key.trim() : "";
      if (!r2Key) return json(req, { error: "r2_key is required" }, 400);

      const { data: msgRow, error: msgErr } = await admin
        .from("mind_mail_messages")
        .select("id, attachment_refs")
        .eq("id", messageId)
        .eq("user_id", userId)
        .maybeSingle();

      if (msgErr || !msgRow) return json(req, { error: "Message not found" }, 404);
      const refs = Array.isArray((msgRow as { attachment_refs?: unknown[] }).attachment_refs)
        ? ((msgRow as { attachment_refs: Array<{ r2_key?: string; filename?: string; mime_type?: string }> }).attachment_refs)
        : [];
      const matched = refs.find((r) => r?.r2_key === r2Key);
      if (!matched) return json(req, { error: "Attachment not found on message" }, 404);

      const workerUrl = (Deno.env.get("MIND_MAIL_WORKER_URL") ?? "").replace(/\/+$/, "");
      const sendSecret = (Deno.env.get("MIND_MAIL_SEND_SECRET") ?? "").trim();
      if (!workerUrl || !sendSecret) {
        return json(req, { error: "Attachment storage is not configured" }, 503);
      }

      const encodedKey = r2Key.split("/").map((seg) => encodeURIComponent(seg)).join("/");
      const resp = await fetch(`${workerUrl}/v1/attachments/${encodedKey}`, {
        method: "GET",
        headers: { "X-Mail-Secret": sendSecret },
      });
      if (!resp.ok) {
        return json(req, { error: "Could not retrieve attachment" }, resp.status === 404 ? 404 : 502);
      }

      const buf = new Uint8Array(await resp.arrayBuffer());
      if (buf.byteLength > 10 * 1024 * 1024) {
        return json(req, { error: "Attachment exceeds inline preview limit (10 MB)" }, 413);
      }
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < buf.length; i += chunk) {
        binary += String.fromCharCode(...buf.subarray(i, i + chunk));
      }
      const base64 = btoa(binary);

      return json(req, {
        ok: true,
        filename: matched.filename || "attachment.bin",
        mime_type: matched.mime_type || resp.headers.get("Content-Type") || "application/octet-stream",
        byte_size: buf.byteLength,
        base64,
      });
    }

    // 21. Ask Mind to draft a reply (in an existing thread) or fresh email (in Compose)
    if (action === "ai_draft_reply") {
      const mailboxId = assertUuid(body?.mailbox_id);
      const instruction = typeof body?.instruction === "string" ? body.instruction.trim().slice(0, 800) : "";
      const threadId = typeof body?.thread_id === "string" && body.thread_id.trim()
        ? assertUuid(body.thread_id)
        : null;

      const { data: mbRow } = await admin
        .from("mind_mailboxes")
        .select("*")
        .eq("id", mailboxId)
        .eq("user_id", userId)
        .neq("status", "released")
        .maybeSingle();
      if (!mbRow) return json(req, { error: "Mailbox not found" }, 404);
      const mailbox = mbRow as MindMailboxRow;

      if (threadId) {
        const [{ data: thRow }, { data: msgRows }] = await Promise.all([
          admin.from("mind_mail_threads").select("*").eq("id", threadId).eq("user_id", userId).maybeSingle(),
          admin
            .from("mind_mail_messages")
            .select("*")
            .eq("thread_id", threadId)
            .eq("user_id", userId)
            .order("created_at", { ascending: true }),
        ]);
        if (!thRow) return json(req, { error: "Thread not found" }, 404);
        const thread = thRow as MindMailThreadRow;
        const msgs = (msgRows ?? []) as MindMailMessageRow[];
        const latestInbound = [...msgs].reverse().find((m) => m.direction === "inbound") ?? msgs[msgs.length - 1];
        if (!latestInbound) return json(req, { error: "Thread has no messages to reply to" }, 400);

        const wrapped = wrapUntrustedExternal("mind_mail", latestInbound.text_body.slice(0, 6000), {
          from: latestInbound.envelope_from,
          subject: latestInbound.subject,
          message_id: latestInbound.id,
        });
        const generated = await generateMindMailDraftWithOpenRouter(db, {
          mailbox,
          thread,
          inboundMessage: latestInbound,
          wrappedUntrustedBody: wrapped,
          senderTrustLevel: latestInbound.matched_trust_level ?? "trusted_contact",
          stewardInstruction: instruction || null,
        });
        if (!generated?.textBody) {
          return json(req, { error: "Could not generate draft right now (check your model API key)." }, 502);
        }

        const replyTarget = latestInbound.reply_to || latestInbound.envelope_from || thread.participant_emails[0];
        if (!replyTarget) return json(req, { error: "No valid reply recipient found" }, 400);
        const refs = Array.from(
          new Set([
            ...(latestInbound.references_ids ?? []),
            ...(latestInbound.rfc_message_id ? [latestInbound.rfc_message_id] : []),
          ]),
        );

        await recordUntrustedTaint(admin as unknown as TaintDbClient, {
          userId,
          agentId: mailbox.agent_id,
          sessionKey: "global",
          sourceKind: "mind_mail",
          sourceRef: latestInbound.id,
        }).catch(() => {});

        const created = await createMindMailDraft(db, {
          userId,
          mailbox,
          to: [replyTarget],
          subject: generated.subject || thread.subject,
          textBody: generated.textBody,
          threadId: thread.id,
          inReplyTo: latestInbound.rfc_message_id ?? null,
          referencesIds: refs,
          hopCount: Math.min(4, (latestInbound.hop_count ?? 0) + 1),
          untrustedOrigin: true,
        });
        return json(req, { ok: true, thread: created.thread, draft: created.draft }, 201);
      }

      // Blank compose AI draft (returns suggested subject + textBody for the Compose drawer)
      if (!instruction) {
        return json(req, { error: "Provide an instruction for what to write" }, 400);
      }
      const rawTo = Array.isArray(body?.to)
        ? body.to.filter((e): e is string => typeof e === "string")
        : typeof body?.to === "string"
          ? body.to.split(",").map((s) => s.trim()).filter(Boolean)
          : [];
      const subjectHint = typeof body?.subject === "string" ? body.subject : "";
      const generated = await generateMindMailComposeWithOpenRouter(db, {
        mailbox,
        to: rawTo,
        subject: subjectHint,
        instruction,
      });
      if (!generated?.textBody) {
        return json(req, { error: "Could not generate draft right now (check your model API key)." }, 502);
      }
      return json(req, { ok: true, subject: generated.subject, text_body: generated.textBody });
    }

    return json(req, { error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[mind-email-manage] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
