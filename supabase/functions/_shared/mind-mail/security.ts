/**
 * Personal Mind Email (`<name>@mnemos.world`) security & policy primitives:
 * - Raw-body HMAC-SHA256 webhook verification with 5-minute replay guard
 * - RFC 8601 Authentication-Results parsing (SPF/DKIM/DMARC)
 * - Authoritative SMTP envelope vs MIME Header `From:` spoofing detection
 * - Allowlist & inbound policy evaluation (quarantine on spoof/unaligned)
 * - Forwarded newsletter / itinerary / receipt detection (`Fwd:` / `+save`)
 * - Infinite-loop protection (`X-Polyphonic-Hop <= 4`, `Auto-Submitted`, `Precedence`)
 * - SHA-256 `approved_version_hash` computation & constant-time verification
 * - Outbound autonomy & 24-hour taint downgrade evaluation
 */

import { constantTimeEqualStrings, sha256Hex } from "../external-vault/cipher.ts";
import { canonicalizeJson } from "../external-vault/drafts.ts";
import {
  extractEmailDomain,
  MIND_MAIL_DOMAIN,
  normalizeEmailAddress,
  stripHeaderInjection,
} from "./address.ts";

export const MAX_MIND_MAIL_HOPS = 4;
export const WEBHOOK_REPLAY_WINDOW_SECONDS = 300; // 5 minutes

export type InboundPolicy = "allowlist_only" | "steward_and_minds" | "open_quarantine";
export type OutboundPolicy = "draft_only" | "steward_auto_others_draft" | "allowlist_auto";
export type TrustLevel = "steward" | "trusted_contact" | "trusted_mind";
export type AllowlistEntryType = "email" | "domain" | "mind_mailbox";

export type SpfStatus = "pass" | "fail" | "softfail" | "neutral" | "temperror" | "permerror" | "none";
export type DkimStatus = "pass" | "fail" | "neutral" | "temperror" | "permerror" | "none";
export type DmarcStatus = "pass" | "fail" | "bestguesspass" | "temperror" | "permerror" | "none";

export interface MindMailAllowlistRule {
  id: string;
  entry_type: AllowlistEntryType;
  pattern: string;
  trust_level: TrustLevel;
  require_dmarc_pass: boolean;
}

export interface EmailAuthResults {
  spf: SpfStatus;
  dkim: DkimStatus;
  dmarc: DmarcStatus;
  /** Domains from `header.d=` on passing DKIM clauses in the topmost header. */
  dkimHeaderDomains?: string[];
}

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Signs raw webhook body bytes with HMAC-SHA256 over `<timestampSec>.<rawBytes>`.
 */
export async function signHmacPayload(
  secret: string,
  timestampSec: string,
  rawBody: Uint8Array | string,
): Promise<string> {
  const bodyBytes = typeof rawBody === "string" ? new TextEncoder().encode(rawBody) : rawBody;
  const prefixBytes = new TextEncoder().encode(`${timestampSec}.`);
  const combined = new Uint8Array(prefixBytes.length + bodyBytes.length);
  combined.set(prefixBytes, 0);
  combined.set(bodyBytes, prefixBytes.length);

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, combined);
  return `sha256=${toHex(sig)}`;
}

export interface VerifyHmacInput {
  secret: string;
  rawBody: Uint8Array | string;
  signatureHeader: string | null;
  timestampHeader: string | null;
  nowMs?: number;
  maxAgeSeconds?: number;
}

export interface VerifyHmacResult {
  valid: boolean;
  reason?: string;
  nonceHash?: string;
}

/**
 * Verifies an incoming Cloudflare Worker webhook signature on raw request bytes
 * with constant-time comparison and a 5-minute replay guard.
 */
export async function verifyHmac(input: VerifyHmacInput): Promise<VerifyHmacResult> {
  if (!input.secret || typeof input.secret !== "string") {
    return { valid: false, reason: "missing_secret" };
  }
  const rawTs = (input.timestampHeader ?? "").trim();
  const rawSig = (input.signatureHeader ?? "").trim().toLowerCase();
  if (!rawTs || !rawSig) {
    return { valid: false, reason: "missing_headers" };
  }
  if (!/^\d{9,13}$/.test(rawTs)) {
    return { valid: false, reason: "invalid_timestamp" };
  }

  const tsSec = Number.parseInt(rawTs, 10);
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const maxSkew = input.maxAgeSeconds ?? WEBHOOK_REPLAY_WINDOW_SECONDS;
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > maxSkew) {
    return { valid: false, reason: "timestamp_out_of_window" };
  }

  const normalizedSig = rawSig.startsWith("sha256=") ? rawSig.slice(7) : rawSig;
  if (!/^[0-9a-f]{64}$/.test(normalizedSig)) {
    return { valid: false, reason: "malformed_signature" };
  }

  const expectedWithPrefix = await signHmacPayload(input.secret, rawTs, input.rawBody);
  const expectedHex = expectedWithPrefix.slice(7);
  if (!constantTimeEqualStrings(normalizedSig, expectedHex)) {
    return { valid: false, reason: "signature_mismatch" };
  }

  const nonceHash = await sha256Hex(`${rawTs}:${normalizedSig}`);
  return { valid: true, nonceHash };
}

const VALID_SPF = new Set<SpfStatus>([
  "pass", "fail", "softfail", "neutral", "temperror", "permerror", "none",
]);
const VALID_DKIM = new Set<DkimStatus>([
  "pass", "fail", "neutral", "temperror", "permerror", "none",
]);
const VALID_DMARC = new Set<DmarcStatus>([
  "pass", "fail", "bestguesspass", "temperror", "permerror", "none",
]);

function normalizeAuthStatus<T extends string>(raw: unknown, allowed: ReadonlySet<T>): T {
  const clean = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return (allowed.has(clean as T) ? clean : "none") as T;
}

function unfoldTopmostAuthHeader(rawHeader: string): string {
  // RFC 5322 §2.2.3: unfold continuation lines (`\r?\n[ \t]+` -> single space)
  // BEFORE splitting distinct headers, then keep strictly the first (topmost,
  // edge-MTA-prepended) header.
  const unfolded = rawHeader.replace(/\r?\n[ \t]+/g, " ").trim();
  const firstLine = unfolded.split(/\r?\n/)[0] ?? "";
  return firstLine.split(/,\s*(?=[a-z0-9._-]+\s*;)/i)[0].trim();
}

function stripRfc8601CommentsAndQuotes(headerValue: string): string {
  let out = "";
  let parenDepth = 0;
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < headerValue.length; i += 1) {
    const ch = headerValue[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inQuotes) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inQuotes = false;
        out += " ";
      }
      continue;
    }
    if (parenDepth > 0) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === "(") {
        parenDepth += 1;
      } else if (ch === ")") {
        parenDepth -= 1;
        if (parenDepth === 0) out += " ";
      }
      continue;
    }
    if (ch === "\"") {
      inQuotes = true;
      continue;
    }
    if (ch === "(") {
      parenDepth = 1;
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Parses SPF/DKIM/DMARC verdicts from ONLY the topmost/authoritative RFC 8601
 * `Authentication-Results` header (unfolding RFC 5322 continuation lines,
 * stripping comments/quoted strings, and inspecting only leading `method=result`
 * tokens of each `;`-delimited clause), failing closed on explicit `fail`.
 */
export function parseAuthenticationResults(
  rawHeader: string | null | undefined,
  explicit?: { spf?: unknown; dkim?: unknown; dmarc?: unknown },
): EmailAuthResults {
  const firstHopHeader = typeof rawHeader === "string" && rawHeader.trim()
    ? unfoldTopmostAuthHeader(rawHeader)
    : "";

  if (!firstHopHeader) {
    return {
      spf: normalizeAuthStatus(explicit?.spf, VALID_SPF),
      dkim: normalizeAuthStatus(explicit?.dkim, VALID_DKIM),
      dmarc: normalizeAuthStatus(explicit?.dmarc, VALID_DMARC),
    };
  }

  const sanitized = stripRfc8601CommentsAndQuotes(firstHopHeader);
  // RFC 8601: segment 0 is `authserv-id`; each subsequent `;` segment is a
  // `resinfo` starting with `method = result` followed by optional `propspec`s.
  const clauses = sanitized.split(";").slice(1);

  const byMech: Record<"spf" | "dkim" | "dmarc", string[]> = {
    spf: [],
    dkim: [],
    dmarc: [],
  };
  const dkimHeaderDomains: string[] = [];

  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (!clause) continue;
    const lead = clause.match(/^([a-z0-9-]+)\s*=\s*([a-z]+)/i);
    if (!lead) continue;
    const mech = lead[1].toLowerCase();
    const verdict = lead[2].toLowerCase();
    if (mech === "spf" || mech === "dkim" || mech === "dmarc") {
      byMech[mech].push(verdict);
      if (mech === "dkim" && verdict === "pass") {
        const domainMatch = clause.match(/\bheader\.d\s*=\s*@?([a-z0-9.-]+\.[a-z]{2,})/i);
        if (domainMatch?.[1]) {
          dkimHeaderDomains.push(domainMatch[1].toLowerCase());
        }
      }
    }
  }

  const pickVerdict = <T extends string>(
    mech: "spf" | "dkim" | "dmarc",
    allowed: ReadonlySet<T>,
  ): T => {
    const found = byMech[mech];
    if (found.length === 0) return "none" as T;
    if (found.includes("fail")) return "fail" as T;
    if (mech === "spf" && found.includes("softfail")) return "softfail" as T;
    if (found.includes("pass")) return "pass" as T;
    if (mech === "dmarc" && found.includes("bestguesspass")) return "bestguesspass" as T;
    const first = found.find((v) => allowed.has(v as T));
    return (first ?? "none") as T;
  };

  return {
    spf: pickVerdict("spf", VALID_SPF),
    dkim: pickVerdict("dkim", VALID_DKIM),
    dmarc: pickVerdict("dmarc", VALID_DMARC),
    ...(dkimHeaderDomains.length > 0 ? { dkimHeaderDomains } : {}),
  };
}

/**
 * Coarse organizational-domain comparison (handles exact match and subdomain
 * alignment such as `mail.studio.org` vs `studio.org` for SPF+DKIM alignment).
 */
export function areDomainsAligned(domainA: string | null, domainB: string | null): boolean {
  if (!domainA || !domainB) return false;
  const a = domainA.trim().toLowerCase();
  const b = domainB.trim().toLowerCase();
  if (a === b) return true;
  if (a.endsWith(`.${b}`) || b.endsWith(`.${a}`)) return true;
  return false;
}

export interface InboundTrustInput {
  envelopeFrom: string;
  headerFrom: string | null;
  /** True when the raw MIME contained multiple From headers or multiple From addresses. */
  multipleHeaderFrom?: boolean;
  inboundPolicy: InboundPolicy;
  allowlist: readonly MindMailAllowlistRule[];
  auth: EmailAuthResults;
  /** True if `envelopeFrom` is another verified active `@mnemos.world` mailbox. */
  isVerifiedMindMailboxSender?: boolean;
}

export interface InboundTrustDecision {
  trusted: boolean;
  trustLevel: TrustLevel | null;
  matchedRuleId: string | null;
  quarantineReason: string | null;
}

function hasSufficientEmailAuth(
  auth: EmailAuthResults,
  requireDmarcPass: boolean,
  domainsAligned: boolean,
  envelopeDomain: string | null,
): { ok: boolean; reason?: string } {
  if (auth.dmarc === "fail") {
    return { ok: false, reason: "dmarc_fail" };
  }
  const dmarcPassed = auth.dmarc === "pass";
  const spfAndDkimPassed = auth.spf === "pass" && auth.dkim === "pass";
  // When relying on SPF+DKIM fallback (without explicit DMARC pass), verify that
  // any reported DKIM signing domain (`header.d=`) aligns with the sender domain
  // so an attacker cannot satisfy DKIM with a third-party domain signature.
  const dkimDomains = auth.dkimHeaderDomains ?? [];
  const dkimAligned =
    dkimDomains.length === 0 ||
    dkimDomains.some((d) => areDomainsAligned(d, envelopeDomain));

  if (requireDmarcPass) {
    if (dmarcPassed && domainsAligned) return { ok: true };
    if (spfAndDkimPassed && domainsAligned) {
      if (!dkimAligned) return { ok: false, reason: "dkim_alignment_failed" };
      return { ok: true };
    }
    if (!domainsAligned) return { ok: false, reason: "dmarc_alignment_failed" };
    return { ok: false, reason: "auth_verification_failed" };
  }

  // Even when a steward explicitly opts out of strict DMARC for a contact,
  // still require at least SPF or DKIM pass and never accept explicit fails.
  if (auth.spf === "fail" || auth.dkim === "fail") {
    return { ok: false, reason: "auth_explicit_fail" };
  }
  if (dmarcPassed || auth.spf === "pass" || (auth.dkim === "pass" && dkimAligned)) {
    return { ok: true };
  }
  return { ok: false, reason: "auth_missing" };
}

/**
 * Evaluates whether an inbound email is trusted using the authoritative SMTP
 * envelope `message.from` (NEVER unverified header `From:`), verifying header
 * alignment and SPF+DKIM or DMARC pass before honoring steward/contact/mind trust.
 *
 * Spoofed, unaligned, or unlisted mail ALWAYS returns `trusted: false` so it
 * routes directly to `quarantined` with ZERO AI execution and ZERO Mnemos writes.
 */
export function evaluateInboundTrust(input: InboundTrustInput): InboundTrustDecision {
  const envelopeFrom = normalizeEmailAddress(input.envelopeFrom);
  if (!envelopeFrom) {
    return {
      trusted: false,
      trustLevel: null,
      matchedRuleId: null,
      quarantineReason: "invalid_envelope_sender",
    };
  }

  if (input.multipleHeaderFrom === true) {
    return {
      trusted: false,
      trustLevel: null,
      matchedRuleId: null,
      quarantineReason: "envelope_header_mismatch",
    };
  }

  const envelopeDomain = extractEmailDomain(envelopeFrom);
  const normalizedHeaderFrom = input.headerFrom ? normalizeEmailAddress(input.headerFrom) : null;
  const headerDomain = normalizedHeaderFrom ? extractEmailDomain(normalizedHeaderFrom) : null;

  // Spoofing check: if MIME Header From claims a DIFFERENT address than the
  // authoritative SMTP envelope sender, detect domain/identity spoofing.
  const exactSenderMatchesHeader =
    !normalizedHeaderFrom || normalizedHeaderFrom === envelopeFrom;
  const domainsAligned =
    !headerDomain || areDomainsAligned(envelopeDomain, headerDomain);

  if (normalizedHeaderFrom && !exactSenderMatchesHeader && !domainsAligned) {
    return {
      trusted: false,
      trustLevel: null,
      matchedRuleId: null,
      quarantineReason: "envelope_header_mismatch",
    };
  }

  // Match authoritative SMTP envelope sender against allowlist rules
  // (priority: exact email / mind_mailbox > domain).
  let matchedRule: MindMailAllowlistRule | null = null;
  for (const rule of input.allowlist) {
    const pattern = rule.pattern.trim().toLowerCase();
    if (!pattern) continue;

    if ((rule.entry_type === "email" || rule.entry_type === "mind_mailbox") && pattern === envelopeFrom) {
      matchedRule = rule;
      break;
    }
  }

  if (!matchedRule && envelopeDomain) {
    for (const rule of input.allowlist) {
      if (rule.entry_type !== "domain") continue;
      const patternDomain = rule.pattern.trim().toLowerCase().replace(/^@/, "");
      if (patternDomain && envelopeDomain === patternDomain) {
        matchedRule = rule;
        break;
      }
    }
  }

  // If matched on allowlist: verify header From wasn't swapped to a different
  // local-part on the same shared domain (e.g. attacker@gmail.com spoofing
  // steward@gmail.com in Header From).
  if (matchedRule) {
    if (
      (matchedRule.entry_type === "email" || matchedRule.entry_type === "mind_mailbox") &&
      normalizedHeaderFrom &&
      normalizedHeaderFrom !== envelopeFrom
    ) {
      return {
        trusted: false,
        trustLevel: null,
        matchedRuleId: matchedRule.id,
        quarantineReason: "envelope_header_mismatch",
      };
    }

    const authCheck = hasSufficientEmailAuth(
      input.auth,
      matchedRule.require_dmarc_pass !== false,
      domainsAligned,
      envelopeDomain,
    );
    if (!authCheck.ok) {
      return {
        trusted: false,
        trustLevel: null,
        matchedRuleId: matchedRule.id,
        quarantineReason: authCheck.reason ?? "auth_verification_failed",
      };
    }

    return {
      trusted: true,
      trustLevel: matchedRule.trust_level,
      matchedRuleId: matchedRule.id,
      quarantineReason: null,
    };
  }

  // Policy `steward_and_minds`: permit verified active `@mnemos.world` minds
  // when DMARC or SPF+DKIM passes and envelope/header match exactly.
  if (
    input.inboundPolicy === "steward_and_minds" &&
    envelopeDomain === MIND_MAIL_DOMAIN &&
    input.isVerifiedMindMailboxSender === true
  ) {
    if (normalizedHeaderFrom && normalizedHeaderFrom !== envelopeFrom) {
      return {
        trusted: false,
        trustLevel: null,
        matchedRuleId: null,
        quarantineReason: "envelope_header_mismatch",
      };
    }
    const authCheck = hasSufficientEmailAuth(input.auth, true, domainsAligned, envelopeDomain);
    if (!authCheck.ok) {
      return {
        trusted: false,
        trustLevel: null,
        matchedRuleId: null,
        quarantineReason: authCheck.reason ?? "auth_verification_failed",
      };
    }
    return {
      trusted: true,
      trustLevel: "trusted_mind",
      matchedRuleId: null,
      quarantineReason: null,
    };
  }

  // Unlisted senders ALWAYS go to quarantine (never trigger AI or Mnemos writes).
  return {
    trusted: false,
    trustLevel: null,
    matchedRuleId: null,
    quarantineReason:
      input.inboundPolicy === "open_quarantine" ? "unknown_sender_quarantined" : "sender_not_allowlisted",
  };
}

/**
 * Detects forwarded newsletters, receipts, itineraries, and `+save` captures.
 */
export function detectForwardedCapture(input: {
  subaddressTag?: string | null;
  subject?: string | null;
  textBody?: string | null;
  listUnsubscribe?: string | null;
}): { isForwarded: boolean; reason: string | null } {
  const tag = (input.subaddressTag ?? "").trim().toLowerCase();
  if (tag === "save" || tag === "capture" || tag === "mnemos" || tag === "read") {
    return { isForwarded: true, reason: `subaddress:+${tag}` };
  }

  const subject = (input.subject ?? "").trim();
  if (/^(?:fwd?|fw)\s*:/i.test(subject)) {
    return { isForwarded: true, reason: "subject_fwd_prefix" };
  }

  const body = input.textBody ?? "";
  if (
    /----------\s*Forwarded message\s*---------/i.test(body) ||
    /Begin forwarded message:/i.test(body) ||
    /-----\s*Original Message\s*-----/i.test(body)
  ) {
    return { isForwarded: true, reason: "body_forwarded_marker" };
  }

  if (
    input.listUnsubscribe &&
    /\b(newsletter|digest|edition|receipt|itinerary|booking|confirmation|order #)\b/i.test(
      `${subject}\n${body.slice(0, 600)}`,
    )
  ) {
    return { isForwarded: true, reason: "newsletter_or_receipt" };
  }

  return { isForwarded: false, reason: null };
}

export function normalizeSubjectForThreading(subject: string): string {
  return stripHeaderInjection(subject)
    .replace(/^(?:(?:re|fwd?|fw)\s*(?:\[\d+\])?:\s*)+/i, "")
    .trim()
    .toLowerCase();
}

export interface LoopGuardInput {
  hopCount: number;
  autoSubmitted?: string | null;
  precedence?: string | null;
  envelopeFrom?: string | null;
  mailboxEmail?: string | null;
}

export interface LoopGuardResult {
  canReply: boolean;
  canAutoSend: boolean;
  nextHopCount: number;
  reason: string | null;
}

/**
 * Enforces `X-Polyphonic-Hop <= 4`, `Auto-Submitted`, `Precedence`, and
 * self-addressing loop guards so autonomous minds can never enter mail loops.
 */
export function evaluateLoopGuard(input: LoopGuardInput): LoopGuardResult {
  const safeHop = Number.isInteger(input.hopCount) && input.hopCount >= 0 ? input.hopCount : 0;
  const nextHop = safeHop + 1;

  if (
    input.envelopeFrom &&
    input.mailboxEmail &&
    input.envelopeFrom.trim().toLowerCase() === input.mailboxEmail.trim().toLowerCase()
  ) {
    return {
      canReply: false,
      canAutoSend: false,
      nextHopCount: nextHop,
      reason: "self_loop_blocked",
    };
  }

  if (safeHop >= MAX_MIND_MAIL_HOPS || nextHop > MAX_MIND_MAIL_HOPS) {
    return {
      canReply: false,
      canAutoSend: false,
      nextHopCount: nextHop,
      reason: "hop_limit_exceeded",
    };
  }

  const autoSubTokens = (input.autoSubmitted ?? "")
    .toLowerCase()
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const blockingAutoSub = autoSubTokens.find((t) => t !== "no");
  if (blockingAutoSub) {
    return {
      canReply: false,
      canAutoSend: false,
      nextHopCount: nextHop,
      reason: `auto_submitted:${blockingAutoSub}`,
    };
  }

  const precTokens = (input.precedence ?? "")
    .toLowerCase()
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const blockingPrec = precTokens.find((t) => ["bulk", "junk", "list", "auto_reply"].includes(t));
  if (blockingPrec) {
    return {
      canReply: false,
      canAutoSend: false,
      nextHopCount: nextHop,
      reason: `precedence:${blockingPrec}`,
    };
  }

  return {
    canReply: true,
    canAutoSend: true,
    nextHopCount: nextHop,
    reason: null,
  };
}

export interface MindMailDraftHashInput {
  mailbox_id: string;
  thread_id: string;
  header_to: readonly string[];
  subject: string;
  text_body: string;
  html_body?: string | null;
  in_reply_to?: string | null;
  references_ids?: readonly string[];
  hop_count?: number;
}

/**
 * Computes canonical 64-char SHA-256 hex `approved_version_hash` binding
 * steward approval strictly to the exact recipient, subject, body, and threading.
 */
export async function computeMindMailDraftHash(input: MindMailDraftHashInput): Promise<string> {
  const canonical = canonicalizeJson({
    v: 1,
    mailbox_id: input.mailbox_id,
    thread_id: input.thread_id,
    header_to: [...input.header_to].map((e) => e.trim().toLowerCase()).sort(),
    subject: input.subject,
    text_body: input.text_body,
    html_body: input.html_body ?? null,
    in_reply_to: input.in_reply_to ?? null,
    references_ids: [...(input.references_ids ?? [])],
    hop_count: input.hop_count ?? 0,
  });
  return await sha256Hex(canonical);
}

/**
 * Re-computes the draft hash and compares in constant time against BOTH the
 * stored `approved_version_hash` and the caller-supplied `expectedHash`.
 */
export async function verifyMindMailDraftHash(
  draft: MindMailDraftHashInput & { approved_version_hash: string | null },
  expectedHash: string,
): Promise<{ valid: boolean; computedHash: string }> {
  const expected = typeof expectedHash === "string" ? expectedHash.trim().toLowerCase() : "";
  const stored = typeof draft.approved_version_hash === "string"
    ? draft.approved_version_hash.trim().toLowerCase()
    : "";
  const computedHash = await computeMindMailDraftHash(draft);

  if (expected.length !== 64 || stored.length !== 64) {
    return { valid: false, computedHash };
  }
  return {
    valid:
      constantTimeEqualStrings(stored, computedHash) &&
      constantTimeEqualStrings(expected, computedHash),
    computedHash,
  };
}

export interface OutboundAutonomyInput {
  outboundPolicy: OutboundPolicy;
  recipientTrustLevel: TrustLevel | null;
  sessionTainted: boolean;
  hopCount: number;
  isAutoSubmittedInbound?: boolean;
}

export interface OutboundAutonomyDecision {
  allowAutoSend: boolean;
  mustDraft: boolean;
  blockedLoop: boolean;
  reason: string;
}

/**
 * Decides whether an autonomous outbound email may auto-send or MUST remain a
 * draft awaiting explicit steward approval.
 *
 * Security invariants:
 * - `hopCount > 4` is hard-blocked.
 * - Active 24h untrusted session taint ALWAYS downgrades to mandatory draft approval.
 * - `outboundPolicy === 'draft_only'` NEVER auto-sends.
 * - `Auto-Submitted` inbound mail NEVER triggers auto-send.
 */
export function decideOutboundMode(input: OutboundAutonomyInput): OutboundAutonomyDecision {
  if (!Number.isInteger(input.hopCount) || input.hopCount > MAX_MIND_MAIL_HOPS) {
    return {
      allowAutoSend: false,
      mustDraft: true,
      blockedLoop: true,
      reason: "hop_limit_exceeded",
    };
  }

  if (input.isAutoSubmittedInbound) {
    return {
      allowAutoSend: false,
      mustDraft: true,
      blockedLoop: false,
      reason: "auto_submitted_inbound",
    };
  }

  if (input.sessionTainted) {
    return {
      allowAutoSend: false,
      mustDraft: true,
      blockedLoop: false,
      reason: "session_tainted_downgrade",
    };
  }

  if (input.outboundPolicy === "draft_only") {
    return {
      allowAutoSend: false,
      mustDraft: true,
      blockedLoop: false,
      reason: "policy_draft_only",
    };
  }

  if (input.outboundPolicy === "steward_auto_others_draft") {
    if (input.recipientTrustLevel === "steward") {
      return {
        allowAutoSend: true,
        mustDraft: false,
        blockedLoop: false,
        reason: "steward_auto_allowed",
      };
    }
    return {
      allowAutoSend: false,
      mustDraft: true,
      blockedLoop: false,
      reason: "non_steward_requires_draft",
    };
  }

  if (input.outboundPolicy === "allowlist_auto") {
    if (
      input.recipientTrustLevel === "steward" ||
      input.recipientTrustLevel === "trusted_contact" ||
      input.recipientTrustLevel === "trusted_mind"
    ) {
      return {
        allowAutoSend: true,
        mustDraft: false,
        blockedLoop: false,
        reason: "allowlist_auto_allowed",
      };
    }
    return {
      allowAutoSend: false,
      mustDraft: true,
      blockedLoop: false,
      reason: "recipient_not_allowlisted",
    };
  }

  return {
    allowAutoSend: false,
    mustDraft: true,
    blockedLoop: false,
    reason: "default_draft_only",
  };
}
