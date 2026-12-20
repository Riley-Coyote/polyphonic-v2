/**
 * Personal Mind Email (`<name>@mnemos.world`) address validation,
 * reserved-name defense, lookalike/confusable detection, and subaddress parsing.
 *
 * Pure TypeScript shared by Edge Functions and Vitest security tests.
 */

import { handleLookalikes } from "../commons-guards.ts";

export const MIND_MAIL_DOMAIN = "mnemos.world";

/**
 * Reserved local parts that may never be claimed by users (system, RFC 2142,
 * security, brand, and resident identity protection).
 */
export const RESERVED_LOCAL_PARTS: ReadonlySet<string> = new Set([
  // Required baseline reserved set
  "admin",
  "postmaster",
  "abuse",
  "security",
  "support",
  "noreply",
  "no-reply",
  "no_reply",
  "dmarc",
  "luca",
  "mnemos",
  "mail",
  "hello",
  "billing",
  "help",
  "root",
  "webmaster",
  // Additional high-risk infrastructure & brand local parts
  "administrator",
  "hostmaster",
  "mailer-daemon",
  "mailerdaemon",
  "polyphonic",
  "commons",
  "system",
  "info",
  "contact",
  "privacy",
  "legal",
  "team",
  "staff",
  "ops",
  "dev",
  "api",
  "www",
  "ftp",
  "smtp",
  "imap",
  "pop",
  "pop3",
  "mx",
  "dns",
  "ssl",
  "tls",
  "auth",
  "login",
  "signin",
  "signup",
  "account",
  "accounts",
  "verify",
  "verification",
  "official",
  "mod",
  "moderator",
  "owner",
  "steward",
  "everyone",
  "all",
  "null",
  "undefined",
]);

const HOMOGLYPH_MAP: Record<string, string> = {
  // Cyrillic lookalikes
  "\u0430": "a", // а
  "\u0435": "e", // е
  "\u043e": "o", // о
  "\u0440": "p", // р
  "\u0441": "c", // с
  "\u0443": "y", // у
  "\u0445": "x", // х
  "\u0456": "i", // і
  "\u0458": "j", // ј
  "\u04cf": "l", // ӏ
  "\u043a": "k", // к
  "\u043c": "m", // м
  "\u043d": "h", // н
  "\u0442": "t", // т
  // Greek lookalikes
  "\u03b1": "a", // α
  "\u03b5": "e", // ε
  "\u03bf": "o", // ο
  "\u03c1": "p", // ρ
  "\u03b9": "i", // ι
  "\u03ba": "k", // κ
  "\u03bd": "v", // ν
  "\u03c4": "t", // τ
  "\u03c7": "x", // χ
};

const LEET_MAP: Record<string, string> = {
  "0": "o",
  "1": "l",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "8": "b",
};

const LEET_I_MAP: Record<string, string> = {
  ...LEET_MAP,
  "1": "i",
};

/**
 * Strips CR/LF and control chars to prevent email header injection.
 */
export function stripHeaderInjection(value: string): string {
  return String(value ?? "")
    .replace(/[\r\n\0]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strips punctuation/separators and maps visual confusables (Unicode homoglyphs,
 * leetspeak, and `rn`/`vv` ligature lookalikes) to catch impersonation of
 * reserved or existing handles.
 */
export function computeConfusableSkeletons(raw: string): string[] {
  const nfkc = raw.normalize("NFKC").trim().toLowerCase();
  let mapped = "";
  for (const ch of nfkc) {
    mapped += HOMOGLYPH_MAP[ch] ?? ch;
  }

  const stripped = mapped.replace(/[._-]+/g, "");
  const variants = new Set<string>();
  if (mapped) variants.add(mapped);
  if (stripped) variants.add(stripped);

  const applyMap = (text: string, table: Record<string, string>) => {
    let out = "";
    for (const ch of text) out += table[ch] ?? ch;
    return out;
  };

  for (const base of [mapped, stripped]) {
    if (!base) continue;
    const leetL = applyMap(base, LEET_MAP);
    const leetI = applyMap(base, LEET_I_MAP);
    variants.add(leetL);
    variants.add(leetI);
    variants.add(leetL.replace(/rn/g, "m").replace(/vv/g, "w"));
    variants.add(leetI.replace(/rn/g, "m").replace(/vv/g, "w"));
  }

  for (const lookalike of handleLookalikes(mapped)) {
    variants.add(lookalike);
    variants.add(lookalike.replace(/[._-]+/g, ""));
  }

  return Array.from(variants).filter(Boolean);
}

/**
 * Canonical lookalike-collapsed form stored in `mind_mailboxes.canonical_local_part`
 * with a UNIQUE index so `nova.ai`, `nova-ai`, and `nova_ai` cannot collide.
 */
export function canonicalizeLocalPart(localPart: string): string {
  return localPart
    .trim()
    .toLowerCase()
    .replace(/[._-]+/g, "");
}

const IL_CONFUSABLE_RESERVED_TARGETS = [
  "admin",
  "administrator",
  "luca",
  "billing",
  "security",
  "noreply",
  "official",
  "legal",
  "privacy",
  "login",
  "signin",
  "signup",
  "polyphonic",
  "mailerdaemon",
  "hostmaster",
  "postmaster",
  "webmaster",
];

function foldIL(value: string): string {
  return value.replace(/[1li]/g, "i");
}

const RESERVED_IL_SKELETONS: ReadonlySet<string> = new Set(
  IL_CONFUSABLE_RESERVED_TARGETS.map((word) => foldIL(word)),
);

const RESERVED_SKELETONS: ReadonlySet<string> = (() => {
  const set = new Set<string>();
  for (const word of RESERVED_LOCAL_PARTS) {
    set.add(word);
    set.add(word.replace(/[._-]+/g, ""));
    for (const lookalike of handleLookalikes(word)) {
      set.add(lookalike);
      set.add(lookalike.replace(/[._-]+/g, ""));
    }
  }
  return set;
})();

export type LocalPartValidationResult =
  | {
      ok: true;
      localPart: string;
      canonicalLocalPart: string;
      email: string;
      lookalikes: string[];
    }
  | {
      ok: false;
      code:
        | "invalid_format"
        | "too_short"
        | "too_long"
        | "non_ascii"
        | "reserved"
        | "lookalike_reserved";
      error: string;
    };

/**
 * Strictly validates a requested `<local_part>@mnemos.world` address against
 * format rules, non-ASCII homoglyphs, reserved words, and confusable lookalikes.
 */
export function validateMailboxLocalPart(raw: string): LocalPartValidationResult {
  if (typeof raw !== "string") {
    return { ok: false, code: "invalid_format", error: "Address must be a string." };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, code: "too_short", error: "Choose a name at least 3 characters long." };
  }

  // Reject non-ASCII homoglyphs explicitly BEFORE lowering/stripping.
  if (/[^\x20-\x7e]/.test(trimmed)) {
    const skeletons = computeConfusableSkeletons(trimmed);
    const matchesReserved = skeletons.some(
      (s) => RESERVED_SKELETONS.has(s) || RESERVED_IL_SKELETONS.has(foldIL(s)),
    );
    return {
      ok: false,
      code: matchesReserved ? "lookalike_reserved" : "non_ascii",
      error: matchesReserved
        ? "That address resembles a reserved system mailbox."
        : "Only standard letters, numbers, dots, hyphens, and underscores are allowed.",
    };
  }

  const lower = trimmed.toLowerCase();
  if (lower.includes("+") || lower.includes("@") || /\s/.test(lower)) {
    return {
      ok: false,
      code: "invalid_format",
      error: "Enter only the mailbox name before @mnemos.world (no spaces or + tags).",
    };
  }
  if (lower.length < 3) {
    return { ok: false, code: "too_short", error: "Address must be at least 3 characters long." };
  }
  if (lower.length > 32) {
    return { ok: false, code: "too_long", error: "Address must be 32 characters or fewer." };
  }
  if (!/^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/.test(lower) || /[._-]{2}/.test(lower)) {
    return {
      ok: false,
      code: "invalid_format",
      error:
        "Use lowercase letters, numbers, single dots, hyphens, or underscores, starting and ending with a letter or number.",
    };
  }

  if (RESERVED_LOCAL_PARTS.has(lower)) {
    return {
      ok: false,
      code: "reserved",
      error: `${lower}@${MIND_MAIL_DOMAIN} is reserved.`,
    };
  }

  const skeletons = computeConfusableSkeletons(lower);
  if (skeletons.some((s) => RESERVED_SKELETONS.has(s) || RESERVED_IL_SKELETONS.has(foldIL(s)))) {
    return {
      ok: false,
      code: "lookalike_reserved",
      error: `${lower}@${MIND_MAIL_DOMAIN} is too close to a reserved system mailbox.`,
    };
  }

  const canonicalLocalPart = canonicalizeLocalPart(lower);
  if (canonicalLocalPart.length < 2) {
    return { ok: false, code: "invalid_format", error: "Address must include at least two letters or numbers." };
  }

  return {
    ok: true,
    localPart: lower,
    canonicalLocalPart,
    email: `${lower}@${MIND_MAIL_DOMAIN}`,
    lookalikes: Array.from(new Set([...handleLookalikes(lower), canonicalLocalPart])),
  };
}

/**
 * Generates a clean suggested local part from an agent's display name.
 */
export function suggestMailboxLocalPart(agentName: string): string {
  const base = (agentName ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  const candidate = base.length >= 3 ? base : "companion";
  const check = validateMailboxLocalPart(candidate);
  if (check.ok) return check.localPart;
  const suffixed = `${candidate.slice(0, 22)}-studio`;
  const check2 = validateMailboxLocalPart(suffixed);
  return check2.ok ? check2.localPart : "mind-studio";
}

export function normalizeEmailAddress(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = stripHeaderInjection(raw).toLowerCase();
  // Support display form `Name <user@domain.tld>` safely.
  const angleMatch = trimmed.match(/<([^<>\s@]+@[^<>\s@]+)>/);
  const addr = angleMatch ? angleMatch[1].trim() : trimmed;
  if (!addr || addr.length > 254) return null;
  if (!/^[^\s@<>,"']+@[^\s@<>,"']+\.[^\s@<>,"']{2,}$/.test(addr)) return null;
  return addr;
}

export function extractEmailDomain(email: string): string | null {
  const normalized = normalizeEmailAddress(email);
  if (!normalized) return null;
  const at = normalized.lastIndexOf("@");
  return at > 0 ? normalized.slice(at + 1) : null;
}

export interface ParsedInboundRecipient {
  rawEmail: string;
  localPart: string;
  canonicalLocalPart: string;
  subaddressTag: string | null;
  domain: string;
  isMindMailDomain: boolean;
}

/**
 * Parses an inbound SMTP RCPT TO recipient, supporting `+tag` subaddressing
 * such as `nova+save@mnemos.world`.
 */
export function parseInboundRecipient(envelopeTo: string): ParsedInboundRecipient | null {
  const normalized = normalizeEmailAddress(envelopeTo);
  if (!normalized) return null;
  const at = normalized.lastIndexOf("@");
  const fullLocal = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);

  const plusIdx = fullLocal.indexOf("+");
  const baseLocal = plusIdx === -1 ? fullLocal : fullLocal.slice(0, plusIdx);
  const tag = plusIdx === -1 ? null : fullLocal.slice(plusIdx + 1).trim().toLowerCase() || null;

  if (!baseLocal) return null;

  return {
    rawEmail: normalized,
    localPart: baseLocal,
    canonicalLocalPart: canonicalizeLocalPart(baseLocal),
    subaddressTag: tag,
    domain,
    isMindMailDomain: domain === MIND_MAIL_DOMAIN,
  };
}
