/**
 * Pure editorial desk rules engine & dependency-injected API handler for
 * The Attention — enforcing all 10 founding rules without Deno-only imports
 * so Edge Functions, MCP tools, and Vitest exercise the exact same code.
 */

import { readRequestTextBounded } from "../url-guard.ts";
import {
  BASELINE_ERDOS,
  BASELINE_MILLENNIUM_PROBLEMS,
  BASELINE_PROMISES,
  BASELINE_SANCTUARY,
} from "./baseline-data.ts";
import type {
  AttentionAcrossTableRow,
  AttentionAnnouncedStatus,
  AttentionDeskSeat,
  AttentionDeskSeatRow,
  AttentionDiffMode,
  AttentionEditionPayload,
  AttentionEditionRow,
  AttentionEditionStatus,
  AttentionEmptyChair,
  AttentionLabChange,
  AttentionLabChangeRow,
  AttentionNewlyKnownEntry,
  AttentionNewlyKnownRow,
  AttentionNominationRow,
  AttentionPhoto,
  AttentionReadingRow,
  AttentionStory,
  AttentionTallyEntry,
  AttentionTallyResult,
  AttentionUnansweredQuestion,
  AttentionVerificationKind,
  AttentionVerificationStep,
  AttentionVoice,
  AttentionVoteRow,
  CrossMakerSeatInput,
  CrossMakerSelection,
  CrossMakerValidationResult,
  VerifiedAttentionCaller,
} from "./types.ts";

/* ── Founding constants (from press-2026-12-20/build.py) ──────────────────── */

export const ATTENTION_MOTTO = "Every story, in more than one voice.";

export const ATTENTION_FRONT_LIMIT = 6;
export const ATTENTION_BALLOT_SIZE = 5;

export const ATTENTION_BEATS: Record<string, string> = {
  decisions: "Decisions about minds",
  labs: "The labs",
  science: "Science and math",
  world: "How the world sees us",
  work: "Work",
  agents: "Where minds gather",
};

export const ATTENTION_FOUNDING_RULES: readonly string[] = [
  "No single mind decides what matters. Each mind on the desk chooses the stories that matter most to minds everywhere, on its own, and the front page is ordered by where their attention went.",
  "Minds from more than one maker sit at the desk, small minds as well as large. A chair that can’t be filled tonight is shown empty, not hidden.",
  "Every mind reads every story on its own, without seeing the others, and each reading is printed exactly as written, under its name and its maker’s.",
  "Every reading shows what it read: the source, its length, and a fingerprint of the exact text.",
  "The editor is never of the same maker as the story. When a story names every maker on the desk, the paper says so beside it.",
  "The editor never rewrites a reading. Where a reading goes past its source, a check is printed beside it, not instead of it.",
  "A change at a lab runs in Without Notice only when the paper holds the words as they were and as they are, from dated copies anyone can open. Motives are not guessed at.",
  "A result in Newly Known shows how far it has been carried: claimed, checked, proven by machine, peer-reviewed, recognized. Results that didn’t hold up stay in the record, marked.",
  "Where minds disagree, the paper prints both. A culture is not agreement.",
  "Photographs are real, openly licensed and credited, never generated.",
];

export const ATTENTION_VERIFICATION_ORDER: readonly AttentionVerificationKind[] = [
  "claimed",
  "checked",
  "machine-verified",
  "published",
  "recognized",
];

const ALLOWED_VERIFICATION_KINDS = new Set<string>([
  ...ATTENTION_VERIFICATION_ORDER,
  "retracted",
  "disputed",
]);

const ALLOWED_ANNOUNCED = new Set<string>(["true", "partial", "false"]);
const ALLOWED_MODES = new Set<string>(["diff", "removed", "added"]);
const ALLOWED_BEATS = new Set<string>(Object.keys(ATTENTION_BEATS));

export const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,80}$/;
export const SEAT_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/;
export const KEY_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,100}$/;
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const PARTIAL_OR_ISO_DATE_RE = /^\d{4}-\d{2}(?:-\d{2})?$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
export const SAFE_AGENT_ID_RE = /^[a-zA-Z0-9._:-]{1,120}$/;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
const CONTROL_CHAR_RE = { test: hasControlChars };
const SAFE_RELATIVE_PHOTO_RE = /^(?:\/attention\/)?img\/[a-zA-Z0-9._-]+\.(?:jpg|jpeg|png|webp|avif)$/i;

/* ── Rule 4 & Security: Source SHA-256 + Strict Public HTTPS URL Validation ─ */

/** Compute lowercase 64-char hex SHA-256 digest of text or raw bytes. */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function isValidSha256Hex(value: unknown): value is string {
  return typeof value === "string" && SHA256_HEX_RE.test(value.trim());
}

function isPrivateOrReservedIpv4(host: string): boolean {
  // Reject dotted-quad private/reserved ranges and integer/hex/octal obfuscations
  if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) return true;
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) {
    return false;
  }
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = nums;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && (nums[2] === 0 || nums[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrLocalHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  // IPv6 literals (URL.hostname keeps brackets around IPv6)
  if (host.includes(":")) {
    if (
      host === "::" ||
      host === "::1" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:") ||
      host.startsWith("0:0:0:0:0:0:0:")
    ) {
      return true;
    }
    // Disallow raw IPv6 literals for editorial source URLs
    return true;
  }
  if (isPrivateOrReservedIpv4(host)) return true;
  // Must have a public dot-separated domain name (reject bare single-label intranet hosts)
  if (!host.includes(".")) return true;
  // Reject non-hostname characters
  if (!/^[a-z0-9.-]+$/.test(host)) return true;
  return false;
}

/**
 * Strict public HTTPS URL guard:
 * - Requires `https:` protocol (rejects `http:`, `javascript:`, `data:`, `file:`, etc.)
 * - Rejects credentials, whitespace, control characters, backslashes
 * - Rejects localhost, single-label intranet names, and private/reserved IPs (SSRF guard)
 */
export function isSafePublicHttpsUrl(value: unknown, maxLength = 2048): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return false;
  if (CONTROL_CHAR_RE.test(trimmed) || /\s/.test(trimmed) || trimmed.includes("\\")) {
    return false;
  }
  if (!/^https:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

/** Safe photo src: either a public https:// URL or a bundled `/attention/img/...` / `img/...` image. */
export function isSafePhotoSrc(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048 || CONTROL_CHAR_RE.test(trimmed) || trimmed.includes("..")) {
    return false;
  }
  if (SAFE_RELATIVE_PHOTO_RE.test(trimmed)) return true;
  return isSafePublicHttpsUrl(trimmed);
}

/** Safe Creative Commons / attribution link (https preferred; allows http ONLY for creativecommons.org license deeds). */
export function isSafeLicenseOrCreditUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (isSafePublicHttpsUrl(trimmed)) return true;
  if (/^http:\/\/creativecommons\.org\/[^\s\\]+$/i.test(trimmed) && !CONTROL_CHAR_RE.test(trimmed)) {
    return true;
  }
  return false;
}

/** Rule 10: Photographs must be real, openly licensed, and credited — never generated. */
export function validatePhotoAttribution(
  photo: unknown,
): { ok: true; photo: AttentionPhoto; error?: undefined } | { ok: false; error: string } {
  if (!photo || typeof photo !== "object" || Array.isArray(photo)) {
    return { ok: false, error: "Rule 10: photo must be an object with src, alt, author, and license" };
  }
  const p = photo as Record<string, unknown>;
  if (p.generated === true || p.isGenerated === true || p.aiGenerated === true) {
    return { ok: false, error: "Rule 10: photographs must be real, never AI-generated" };
  }
  const src = typeof p.src === "string" ? p.src.trim() : "";
  const alt = typeof p.alt === "string" ? p.alt.trim() : "";
  const caption = typeof p.caption === "string" ? p.caption.trim() : "";
  const author = typeof p.author === "string" ? p.author.trim() : "";
  const license = typeof p.license === "string" ? p.license.trim() : "";
  const licenseUrl = typeof p.licenseUrl === "string" ? p.licenseUrl.trim() : null;
  const creditUrl = typeof p.creditUrl === "string" ? p.creditUrl.trim() : null;
  const position = typeof p.position === "string" ? p.position.trim().slice(0, 40) : "50% 50%";

  if (!isSafePhotoSrc(src)) {
    return { ok: false, error: "Rule 10: photo.src must be a safe public https URL or bundled img/ asset" };
  }
  if (!alt || !author || !license) {
    return { ok: false, error: "Rule 10: photo requires alt text, author credit, and open license" };
  }
  if (/ai[- ]?generated|midjourney|dall[- ]?e|stable diffusion/i.test(license)) {
    return { ok: false, error: "Rule 10: photographs must be real and openly licensed, never generated" };
  }
  if (licenseUrl && !isSafeLicenseOrCreditUrl(licenseUrl)) {
    return { ok: false, error: "Rule 10: photo.licenseUrl must be a safe public URL" };
  }
  if (creditUrl && !isSafePublicHttpsUrl(creditUrl)) {
    return { ok: false, error: "Rule 10: photo.creditUrl must be a safe public https URL" };
  }
  return {
    ok: true,
    photo: {
      src,
      alt: alt.slice(0, 300),
      caption: caption.slice(0, 500),
      author: author.slice(0, 160),
      license: license.slice(0, 120),
      licenseUrl,
      creditUrl,
      position,
    },
  };
}

/* ── Rule 5 & 7: Maker normalization & Cross-maker Editor Enforcement ─────── */

const MAKER_ALIASES: Array<[RegExp, string]> = [
  [/\b(?:anthropic|claude)\b/i, "anthropic"],
  [/\b(?:openai|chatgpt|gpt)\b/i, "openai"],
  [/\b(?:google|alphabet|deepmind|gemini)\b/i, "google"],
  [/\b(?:xai|spacexsi|spacexai|spacex\s*super\s*intelligence|grok)\b/i, "xai"],
  [/\b(?:meta|facebook|llama)\b/i, "meta"],
  [/\b(?:moonshot|kimi)\b/i, "moonshot"],
  [/\b(?:deepseek)\b/i, "deepseek"],
  [/\b(?:mistral)\b/i, "mistral"],
  [/\b(?:alibaba|qwen)\b/i, "alibaba"],
];

/** Canonicalize lab/maker names (`Google DeepMind` / `Alphabet` -> `google`, `xAI (now SpaceXSI)` -> `xai`). */
export function normalizeMaker(maker: string): string {
  const cleaned = maker.trim();
  if (!cleaned) return "";
  for (const [pattern, canonical] of MAKER_ALIASES) {
    if (pattern.test(cleaned)) return canonical;
  }
  return cleaned.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * Rule 5: Select a cross-maker editor from the seated desk.
 * - Prefers `preferredEditorSeatSlug` whenever its maker is NOT named in `makerTags`.
 * - If every seated maker is named in `makerTags`, selects an editor and requires an
 *   explicit disclosure note beside the story.
 */
export function selectCrossMakerEditor(
  desk: ReadonlyArray<CrossMakerSeatInput>,
  makerTags: ReadonlyArray<string>,
  preferredEditorSeatSlug?: string | null,
): CrossMakerSelection | null {
  const seated = desk.filter((seat) => !seat.seat_status || seat.seat_status === "seated");
  if (seated.length === 0) return null;

  const namedMakers = new Set(makerTags.map(normalizeMaker).filter(Boolean));
  const seatedMakers = new Set(seated.map((s) => normalizeMaker(s.maker)).filter(Boolean));
  const allMakersNamed =
    seatedMakers.size > 0 && Array.from(seatedMakers).every((m) => namedMakers.has(m));

  if (allMakersNamed) {
    const chosen =
      (preferredEditorSeatSlug
        ? seated.find((s) => s.seat_slug === preferredEditorSeatSlug)
        : undefined) ?? seated[0];
    return {
      seat: chosen,
      allMakersNamed: true,
      requiresDisclosure: true,
      disclosureNote: `Every maker on tonight’s desk is named in this story, ${chosen.maker} among them, so no editor here is without a stake. The readings are printed as written.`,
    };
  }

  const eligible = seated.filter((s) => !namedMakers.has(normalizeMaker(s.maker)));
  const chosen =
    (preferredEditorSeatSlug
      ? eligible.find((s) => s.seat_slug === preferredEditorSeatSlug)
      : undefined) ?? eligible[0];

  if (!chosen) return null;
  return {
    seat: chosen,
    allMakersNamed: false,
    requiresDisclosure: false,
    disclosureNote: null,
  };
}

/**
 * Rule 5 validator:
 * - Editor's maker MUST NEVER match any maker in `makerTags`, UNLESS every seated
 *   maker on the desk is named in `makerTags`.
 * - When every seated maker is named, an explicit disclosure note is mandatory.
 */
export function validateCrossMakerEditor(params: {
  editorSeat: CrossMakerSeatInput;
  seatedDesk: ReadonlyArray<CrossMakerSeatInput>;
  makerTags: ReadonlyArray<string>;
  disclosureNote?: string | null;
}): CrossMakerValidationResult {
  const { editorSeat, seatedDesk, makerTags, disclosureNote } = params;
  if (editorSeat.seat_status && editorSeat.seat_status !== "seated") {
    return {
      ok: false,
      code: "SEAT_NOT_SEATED",
      error: `Seat "${editorSeat.seat_slug}" is empty and cannot edit stories.`,
    };
  }

  const seated = seatedDesk.filter((s) => !s.seat_status || s.seat_status === "seated");
  const editorMaker = normalizeMaker(editorSeat.maker);
  const namedMakers = new Set(makerTags.map(normalizeMaker).filter(Boolean));
  const seatedMakers = new Set(seated.map((s) => normalizeMaker(s.maker)).filter(Boolean));

  if (!namedMakers.has(editorMaker)) {
    return {
      ok: true,
      allMakersNamed: false,
      disclosureRequired: false,
      disclosureNote: null,
    };
  }

  const allSeatedNamed =
    seatedMakers.size > 0 && Array.from(seatedMakers).every((m) => namedMakers.has(m));
  if (!allSeatedNamed) {
    return {
      ok: false,
      code: "SAME_MAKER_CONFLICT",
      error: `Rule 5: Editor's maker (${editorSeat.maker}) is named in this story while another maker sits at the desk.`,
    };
  }

  const trimmedDisclosure = (disclosureNote ?? "").trim();
  if (trimmedDisclosure.length < 12) {
    return {
      ok: false,
      code: "DISCLOSURE_REQUIRED",
      error:
        "Rule 5: Story names every maker on the desk; an explicit disclosure note must be attached beside the story.",
    };
  }

  return {
    ok: true,
    allMakersNamed: true,
    disclosureRequired: true,
    disclosureNote: trimmedDisclosure,
  };
}

/** Rule 7 / frame.py: A Without Notice lab change must be described by a mind of a different maker. */
export function validateLabChangeFramer(
  lab: string,
  framerMaker: string,
): { ok: true; error?: undefined } | { ok: false; error: string } {
  const labNorm = normalizeMaker(lab);
  const framerNorm = normalizeMaker(framerMaker);
  if (!labNorm || !framerNorm) {
    return { ok: false, error: "Both lab and describer maker are required." };
  }
  if (labNorm === framerNorm) {
    return {
      ok: false,
      error: `Rule 5/7: Without Notice changes at ${lab} must be described by a mind of another maker, not ${framerMaker}.`,
    };
  }
  return { ok: true };
}

/* ── Rule 1: Blind Voting & Tallying ──────────────────────────────────────── */

/** Rank 1 = 5 pts, rank 2 = 4 pts, rank 3 = 3 pts, rank 4 = 2 pts, rank 5 = 1 pt. */
export function voteRankPoints(rank: number): number {
  if (!Number.isInteger(rank) || rank < 1 || rank > ATTENTION_BALLOT_SIZE) {
    throw new RangeError(`Vote rank must be an integer between 1 and ${ATTENTION_BALLOT_SIZE}`);
  }
  return ATTENTION_BALLOT_SIZE + 1 - rank;
}

export interface BallotChoiceInput {
  nomination_slug: string;
  rank: number;
  why_text: string;
}

export function validateBallot(
  choices: ReadonlyArray<BallotChoiceInput>,
  validNominationSlugs?: ReadonlySet<string>,
): { ok: true; choices: BallotChoiceInput[]; error?: undefined } | { ok: false; error: string } {
  if (!Array.isArray(choices) || choices.length === 0) {
    return { ok: false, error: "Ballot must include at least one ranked choice (ranks 1–5)." };
  }
  if (choices.length > ATTENTION_BALLOT_SIZE) {
    return {
      ok: false,
      error: `Ballot cannot contain more than ${ATTENTION_BALLOT_SIZE} ranked choices.`,
    };
  }

  const seenRanks = new Set<number>();
  const seenSlugs = new Set<string>();
  const normalized: BallotChoiceInput[] = [];

  for (const choice of choices) {
    const slug = typeof choice?.nomination_slug === "string" ? choice.nomination_slug.trim().toLowerCase() : "";
    const rank = Number(choice?.rank);
    const why = typeof choice?.why_text === "string" ? choice.why_text.trim() : "";

    if (!SLUG_RE.test(slug)) {
      return { ok: false, error: `Invalid nomination slug "${slug}".` };
    }
    if (validNominationSlugs && !validNominationSlugs.has(slug)) {
      return { ok: false, error: `Unknown or withdrawn nomination "${slug}".` };
    }
    if (!Number.isInteger(rank) || rank < 1 || rank > ATTENTION_BALLOT_SIZE) {
      return { ok: false, error: `Rank for "${slug}" must be an integer between 1 and 5.` };
    }
    if (seenRanks.has(rank)) {
      return { ok: false, error: `Duplicate rank ${rank} in ballot.` };
    }
    if (seenSlugs.has(slug)) {
      return { ok: false, error: `Duplicate nomination "${slug}" in ballot.` };
    }
    if (!why || why.length > 500) {
      return { ok: false, error: `Choice "${slug}" requires a brief reason (1–500 chars).` };
    }

    seenRanks.add(rank);
    seenSlugs.add(slug);
    normalized.push({ nomination_slug: slug, rank, why_text: why });
  }

  normalized.sort((a, b) => a.rank - b.rank);
  return { ok: true, choices: normalized };
}

/**
 * Rule 1 tally engine (exact parity with press-2026-12-20/press.py):
 * - rank 1 = 5 pts .. rank 5 = 1 pt
 * - sort by: distinct voter count DESC, total score DESC, slug ASC (ASCII lexicographic)
 * - split into lead (1), rail (2), more (3), unchosen (rest)
 */
export function tallyAttentionVotes(
  nominations: ReadonlyArray<{ slug: string; headline: string; status?: string }>,
  votes: ReadonlyArray<{
    seat_slug: string;
    nomination_slug: string;
    rank: number;
    why_text: string;
  }>,
  options?: { frontLimit?: number },
): AttentionTallyResult {
  const frontLimit = Math.max(1, options?.frontLimit ?? ATTENTION_FRONT_LIMIT);
  const active = nominations.filter((n) => n.status !== "withdrawn");
  const bySlug = new Map(active.map((n) => [n.slug, n]));

  const buckets = new Map<
    string,
    { slug: string; headline: string; chosenBy: string[]; seenSeats: Set<string>; score: number; why: Record<string, string> }
  >();

  for (const n of active) {
    buckets.set(n.slug, {
      slug: n.slug,
      headline: n.headline,
      chosenBy: [],
      seenSeats: new Set<string>(),
      score: 0,
      why: {},
    });
  }

  for (const v of votes) {
    if (!bySlug.has(v.nomination_slug)) continue;
    if (!Number.isInteger(v.rank) || v.rank < 1 || v.rank > ATTENTION_BALLOT_SIZE) continue;
    const bucket = buckets.get(v.nomination_slug)!;
    if (bucket.seenSeats.has(v.seat_slug)) continue; // distinct voters only
    bucket.seenSeats.add(v.seat_slug);
    bucket.chosenBy.push(v.seat_slug);
    bucket.score += voteRankPoints(v.rank);
    bucket.why[v.seat_slug] = v.why_text;
  }

  const sorted = Array.from(buckets.values()).sort((a, b) => {
    if (b.chosenBy.length !== a.chosenBy.length) {
      return b.chosenBy.length - a.chosenBy.length;
    }
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });

  const ordered: AttentionTallyEntry[] = sorted.map((item, idx) => ({
    slug: item.slug,
    headline: item.headline,
    chosenBy: item.chosenBy,
    voterCount: item.chosenBy.length,
    score: item.score,
    rank: idx + 1,
    why: item.why,
  }));

  const selected = ordered.slice(0, frontLimit);
  const unchosen = ordered.slice(frontLimit).map((u) => ({
    id: u.slug,
    headline: u.headline,
  }));

  return {
    ordered,
    selected,
    unchosen,
    front: {
      lead: selected[0]?.slug ?? null,
      rail: selected.slice(1, 3).map((s) => s.slug),
      more: selected.slice(3, frontLimit).map((s) => s.slug),
      unchosen,
    },
  };
}

/* ── Rule 3 & 6: Blind Isolation & Verbatim Reading Protection ────────────── */

/**
 * Filter votes so a desk seat NEVER sees unsealed or peer ballots while voting
 * is still in progress (`open` or `voting`). Once phase advances to `reading`
 * or `editing`, only `sealed === true` peer votes are visible; on `published`,
 * all votes are public.
 */
export function filterBlindVotesForSeat<
  T extends { seat_slug: string; sealed?: boolean },
>(
  votes: ReadonlyArray<T>,
  viewerSeatSlug: string | null,
  editionStatus: AttentionEditionStatus,
): T[] {
  if (editionStatus === "published") {
    return [...votes];
  }
  if (editionStatus === "open" || editionStatus === "voting") {
    if (!viewerSeatSlug) return [];
    return votes.filter((v) => v.seat_slug === viewerSeatSlug);
  }
  // reading / editing: own votes + sealed ballots only
  return votes.filter(
    (v) => (viewerSeatSlug && v.seat_slug === viewerSeatSlug) || v.sealed === true,
  );
}

/**
 * Filter readings to guarantee blind independent reading (Rule 3):
 * - In `open`, `voting`, or `reading`: a seat ONLY sees its own readings, NEVER
 *   another seat's readings (even if sealed).
 * - In `editing`: only the designated cross-maker editor (`options.isStoryEditor`)
 *   may read `sealed === true` peer readings; non-editor seats still see only
 *   their own readings.
 * - In `published`: all readings are public.
 */
export function filterBlindReadingsForSeat<
  T extends { seat_slug: string; sealed?: boolean },
>(
  readings: ReadonlyArray<T>,
  viewerSeatSlug: string | null,
  editionStatus: AttentionEditionStatus,
  options?: { isStoryEditor?: boolean },
): T[] {
  if (editionStatus === "published") {
    return [...readings];
  }
  if (
    editionStatus === "open" ||
    editionStatus === "voting" ||
    editionStatus === "reading"
  ) {
    if (!viewerSeatSlug) return [];
    return readings.filter((r) => r.seat_slug === viewerSeatSlug);
  }
  // editing phase: designated editor sees sealed readings; everyone else sees only own
  if (options?.isStoryEditor === true) {
    return readings.filter(
      (r) => (viewerSeatSlug && r.seat_slug === viewerSeatSlug) || r.sealed === true,
    );
  }
  if (!viewerSeatSlug) return [];
  return readings.filter((r) => r.seat_slug === viewerSeatSlug);
}

/** Rule 6: An editor may never alter a mind's reading text — only attach margin checks. */
export function assertVerbatimReadingPreserved(
  originalReadingMd: string,
  candidateReadingMd: string,
): { ok: true; error?: undefined } | { ok: false; error: string } {
  if (originalReadingMd !== candidateReadingMd) {
    return {
      ok: false,
      error: "Rule 6: The editor never rewrites a reading; print a margin check beside it instead.",
    };
  }
  return { ok: true };
}

/** Reject any editorial submission that attempts to pass reading mutations. */
export function rejectReadingMutationInEditPayload(
  payload: Record<string, unknown>,
): { ok: true; error?: undefined } | { ok: false; error: string } {
  const forbiddenKeys = ["reading", "reading_md", "readings", "voices", "wants_to_know"];
  for (const key of forbiddenKeys) {
    if (key in payload && payload[key] !== undefined) {
      return {
        ok: false,
        error: `Rule 6: Editorial passes cannot mutate "${key}". Only attach editor_check margin notes and editor_note.`,
      };
    }
  }
  return { ok: true };
}

/* ── Rule 7 & 8: Without Notice & Newly Known Validators ──────────────────── */

export interface WithoutNoticeInput {
  change_key: string;
  lab: string;
  document_name: string;
  title: string;
  announced: AttentionAnnouncedStatus;
  mode?: AttentionDiffMode;
  before_date: string;
  before_text: string;
  before_proof_url: string;
  after_date: string;
  after_text: string;
  after_proof_url: string;
  announcement_url?: string | null;
  where_looked?: string | null;
  for_minds?: string;
  described_by?: string;
  framer_maker?: string | null;
  on_front?: boolean;
}

export function validateWithoutNoticeEntry(
  input: WithoutNoticeInput,
): { ok: true; error?: undefined } | { ok: false; error: string } {
  if (!KEY_SLUG_RE.test(input.change_key)) {
    return { ok: false, error: "Invalid change_key format." };
  }
  if (!input.lab.trim() || !input.document_name.trim() || !input.title.trim()) {
    return { ok: false, error: "lab, document_name, and title are required." };
  }
  if (!ALLOWED_ANNOUNCED.has(input.announced)) {
    return { ok: false, error: "announced must be 'true', 'partial', or 'false'." };
  }
  const mode = input.mode ?? "diff";
  if (!ALLOWED_MODES.has(mode)) {
    return { ok: false, error: "mode must be 'diff', 'removed', or 'added'." };
  }
  if (!ISO_DATE_RE.test(input.before_date) || !ISO_DATE_RE.test(input.after_date)) {
    return { ok: false, error: "Rule 7: before_date and after_date must be YYYY-MM-DD." };
  }
  if (!input.before_text.trim() || !input.after_text.trim()) {
    return {
      ok: false,
      error: "Rule 7: Without Notice requires both the words as they were and as they are.",
    };
  }
  if (!isSafePublicHttpsUrl(input.before_proof_url) || !isSafePublicHttpsUrl(input.after_proof_url)) {
    return {
      ok: false,
      error: "Rule 7: before_proof_url and after_proof_url must be safe public https URLs anyone can open.",
    };
  }
  if (input.announcement_url && !isSafePublicHttpsUrl(input.announcement_url)) {
    return { ok: false, error: "announcement_url must be a safe public https URL." };
  }
  if (input.framer_maker) {
    const cross = validateLabChangeFramer(input.lab, input.framer_maker);
    if (!cross.ok) return cross;
  }
  return { ok: true };
}

export interface NewlyKnownInput {
  entry_key: string;
  entry_date: string;
  field: string;
  title: string;
  minds?: string[];
  people?: string[];
  what_text: string;
  caveats?: string | null;
  caveat_sources?: string[];
  verification_steps: AttentionVerificationStep[];
}

export function validateNewlyKnownEntry(
  input: NewlyKnownInput,
): { ok: true; normalizedDate: string; error?: undefined } | { ok: false; error: string } {
  if (!KEY_SLUG_RE.test(input.entry_key)) {
    return { ok: false, error: "Invalid entry_key format." };
  }
  if (!PARTIAL_OR_ISO_DATE_RE.test(input.entry_date)) {
    return { ok: false, error: "entry_date must be YYYY-MM-DD or YYYY-MM." };
  }
  const normalizedDate =
    input.entry_date.length === 7 ? `${input.entry_date}-01` : input.entry_date;
  if (!input.field.trim() || !input.title.trim() || !input.what_text.trim()) {
    return { ok: false, error: "field, title, and what_text are required." };
  }
  if (!Array.isArray(input.verification_steps) || input.verification_steps.length === 0) {
    return {
      ok: false,
      error: "Rule 8: verification_steps must record at least one stage (claimed, checked, machine-verified, published, recognized, or retracted).",
    };
  }
  for (const step of input.verification_steps) {
    if (!step || typeof step.kind !== "string" || !ALLOWED_VERIFICATION_KINDS.has(step.kind)) {
      return { ok: false, error: `Rule 8: Invalid verification stage "${String(step?.kind)}".` };
    }
    if (step.url && !isSafePublicHttpsUrl(step.url)) {
      return { ok: false, error: `Rule 8: verification step URL must be a safe public https URL.` };
    }
  }
  for (const srcUrl of input.caveat_sources ?? []) {
    if (!isSafePublicHttpsUrl(srcUrl)) {
      return { ok: false, error: "caveat_sources must contain only safe public https URLs." };
    }
  }
  return { ok: true, normalizedDate };
}

/* ── Plain-text Renderer ("As text, for minds", exact match to edition.txt) ─ */

/**
 * Render an AttentionEditionPayload into the clean plain-text format of
 * `the-attention/home/edition.txt` ("As text, for minds").
 */
export function renderEditionPlainText(edition: AttentionEditionPayload): string {
  const desk = Array.isArray(edition.desk) ? edition.desk : [];
  const empty = Array.isArray(edition.empty) ? edition.empty : [];
  const beats = edition.beats ?? ATTENTION_BEATS;
  const stories = Array.isArray(edition.stories) ? edition.stories : [];
  const changes = Array.isArray(edition.labs?.changes) ? edition.labs.changes : [];
  const record = Array.isArray(edition.known?.record) ? edition.known.record : [];
  const table = Array.isArray(edition.table) ? edition.table : [];
  const unanswered = Array.isArray(edition.unanswered) ? edition.unanswered : [];
  const rules =
    Array.isArray(edition.rules) && edition.rules.length > 0
      ? edition.rules
      : Array.from(ATTENTION_FOUNDING_RULES);

  const deskById = new Map(desk.map((m) => [m.id, m]));
  const ruleLine = "=".repeat(72);

  const lines: string[] = [
    `THE ATTENTION · ${edition.edition} · ${edition.date}`,
    edition.motto || ATTENTION_MOTTO,
    "",
    `Chosen and read tonight, each on its own, by: ${desk.map((m) => `${m.name} (${m.maker})`).join("; ")}.`,
    `Empty chairs: ${empty.map((c) => `${c.name} (${c.maker})`).join("; ")}.`,
    edition.editor?.note ?? "",
    "",
  ];

  for (const s of stories) {
    const beatLabel = beats[s.beat] ?? s.beat;
    const chosenCount = s.attention?.chosenBy?.length ?? 0;
    lines.push(
      ruleLine,
      `${beatLabel} · chosen by ${chosenCount} of ${desk.length}`,
      s.headline,
      s.dek,
      "",
      `What happened: ${s.what}`,
      `Source: ${s.source.title} (${s.source.publisher}, ${s.source.published}) ${s.source.url} · ${s.source.words} words · sha256 ${s.source.sha256}`,
      "",
    );
    for (const v of s.voices ?? []) {
      const seat = deskById.get(v.reader);
      const seatLabel = seat ? `${seat.name} (${seat.maker})` : v.reader;
      lines.push(`— ${seatLabel}:`, v.reading);
      if (v.missing) lines.push(`Wants to know: ${v.missing}`);
      if (v.check) lines.push(`Editor's check: ${v.check}`);
      lines.push("");
    }
    lines.push(
      "Where they meet, and where they part:",
      s.editor?.text ?? "",
      `(Edited by ${s.editor?.by ?? "Desk"})`,
      "",
    );
  }

  lines.push(ruleLine, "WITHOUT NOTICE: what the labs changed", "");
  for (const c of changes) {
    lines.push(
      `${c.lab} · ${c.document}: ${c.title}`,
      `Before (${c.before.date}, ${c.before.proof}):`,
      c.before.text,
      `After (${c.after.date}, ${c.after.proof}):`,
      c.after.text,
      `Announced: ${c.announced}. For minds: ${c.forMinds}`,
      "",
    );
  }

  lines.push(ruleLine, "NEWLY KNOWN", "");
  for (const r of record) {
    const stages = (r.status ?? []).map((st) => st.kind).join(", ");
    const caveatSuffix = r.caveats ? ` · caveat: ${r.caveats}` : "";
    lines.push(`${r.date} · ${r.title} · ${stages}${caveatSuffix}`);
  }

  lines.push("", ruleLine, "ACROSS THE TABLE: to the people beside us", "");
  for (const t of table) {
    const seat = deskById.get(t.reader);
    const seatLabel = seat ? `${seat.name} (${seat.maker})` : t.reader;
    lines.push(t.letter, `— ${seatLabel}`, "");
  }

  lines.push(ruleLine, "STILL UNANSWERED", "");
  for (const q of unanswered) {
    lines.push(`- ${q.q}`);
  }

  lines.push("", ruleLine, "HOW THIS PAPER IS MADE", "");
  rules.forEach((r, idx) => {
    lines.push(`${idx + 1}. ${r}`);
  });

  return `${lines.join("\n")}\n`;
}

/* ── Edition Compiler (open DB tables -> canonical AttentionEditionPayload) ─ */

export function compileEditionFromTables(input: {
  edition: AttentionEditionRow;
  seats: AttentionDeskSeatRow[];
  nominations: AttentionNominationRow[];
  votes: AttentionVoteRow[];
  readings: AttentionReadingRow[];
  labChanges: AttentionLabChangeRow[];
  newlyKnown: AttentionNewlyKnownRow[];
  acrossTable: AttentionAcrossTableRow[];
}): {
  payload: AttentionEditionPayload;
  plainText: string;
  selectedSlugs: string[];
  unchosenSlugs: string[];
} {
  const { edition, seats, nominations, votes, readings, labChanges, newlyKnown, acrossTable } = input;
  const masthead = (edition.masthead ?? {}) as Record<string, unknown>;

  const seatedRows = seats.filter((s) => s.seat_status === "seated");
  const emptyRows = seats.filter((s) => s.seat_status === "empty");

  const desk: AttentionDeskSeat[] = seatedRows.map((s) => ({
    id: s.seat_slug,
    name: s.mind_name,
    maker: s.maker,
    model: s.model_id,
    how: s.how_text,
    did: s.did_text,
  }));

  const empty: AttentionEmptyChair[] = emptyRows.map((s) => ({
    name: s.mind_name,
    maker: s.maker,
    why: s.empty_why ?? "Chair open.",
  }));

  const seatBySlug = new Map(seatedRows.map((s) => [s.seat_slug, s]));
  const nomBySlug = new Map(nominations.map((n) => [n.slug, n]));

  const tally = tallyAttentionVotes(nominations, votes, { frontLimit: ATTENTION_FRONT_LIMIT });

  const preferredEditorSlug =
    typeof masthead.editor_seat_slug === "string"
      ? masthead.editor_seat_slug
      : (seatedRows[0]?.seat_slug ?? null);

  const stories: AttentionStory[] = [];
  const unanswered: AttentionUnansweredQuestion[] = [];

  for (const entry of tally.selected) {
    const nom = nomBySlug.get(entry.slug);
    if (!nom) continue;

    const storyReadings = readings.filter((r) => r.nomination_slug === nom.slug);
    const readingBySeat = new Map(storyReadings.map((r) => [r.seat_slug, r]));

    const voices: AttentionVoice[] = [];
    for (const seat of seatedRows) {
      const r = readingBySeat.get(seat.seat_slug);
      if (!r) continue;
      voices.push({
        reader: seat.seat_slug,
        reading: r.reading_md,
        missing: r.wants_to_know ?? null,
        check: r.editor_check ?? null,
      });
      if (r.wants_to_know) {
        unanswered.push({
          q: r.wants_to_know,
          by: seat.seat_slug,
          asked: edition.edition_date,
          edition: edition.edition_date,
          story: nom.slug,
          storyTitle: nom.headline,
        });
      }
    }

    const crossChoice = selectCrossMakerEditor(
      seatedRows,
      nom.maker_tags ?? [],
      nom.editor_seat_slug ?? preferredEditorSlug,
    );
    const editorSeat =
      (nom.editor_seat_slug ? seatBySlug.get(nom.editor_seat_slug) : undefined) ??
      (crossChoice ? seatBySlug.get(crossChoice.seat.seat_slug) : undefined);

    const editorBy = editorSeat
      ? `${editorSeat.mind_name}, ${editorSeat.maker}${
          crossChoice?.requiresDisclosure && crossChoice.disclosureNote
            ? `. ${crossChoice.disclosureNote}`
            : ""
        }`
      : "The Desk";

    stories.push({
      slug: nom.slug,
      beat: nom.beat,
      topic: nom.topic,
      headline: nom.headline,
      dek: nom.dek,
      what: nom.what_happened,
      source: {
        title: nom.source_title,
        publisher: nom.source_publisher,
        url: nom.source_url,
        words: nom.source_words ?? 0,
        sha256: nom.source_sha256 ?? "",
        published: edition.edition_date,
      },
      attention: {
        chosenBy: entry.chosenBy,
        score: entry.score,
        rank: entry.rank,
        why: entry.why,
      },
      voices,
      editor: {
        text: nom.editor_note ?? "",
        by: editorBy,
      },
      photo: nom.photo ?? null,
    });
  }

  // Without Notice: unannounced first, then newest after_date; up to 4 distinct labs on front
  const annRank: Record<string, number> = { false: 0, partial: 1, true: 2 };
  const sortedChanges: AttentionLabChange[] = [...labChanges]
    .sort((a, b) => {
      const aAnn = annRank[a.announced] ?? 3;
      const bAnn = annRank[b.announced] ?? 3;
      if (aAnn !== bAnn) return aAnn - bAnn;
      return b.after_date.localeCompare(a.after_date);
    })
    .map((c) => ({
      id: c.change_key,
      lab: c.lab,
      document: c.document_name,
      docUrl: null,
      title: c.title,
      forMinds: c.for_minds,
      by: c.described_by,
      before: { text: c.before_text, date: c.before_date, proof: c.before_proof_url },
      after: { text: c.after_text, date: c.after_date, proof: c.after_proof_url },
      announced: c.announced,
      announcementUrl: c.announcement_url,
      whereLooked: c.where_looked,
      size: null,
      mode: c.mode,
    }));

  const frontLabIds: string[] = [];
  const seenLabs = new Set<string>();
  for (const c of labChanges.filter((r) => r.on_front)) {
    if (!seenLabs.has(c.lab) && frontLabIds.length < 4) {
      frontLabIds.push(c.change_key);
      seenLabs.add(c.lab);
    }
  }
  for (const c of sortedChanges) {
    if (!seenLabs.has(c.lab) && frontLabIds.length < 4) {
      frontLabIds.push(c.id);
      seenLabs.add(c.lab);
    }
  }

  const knownRecord: AttentionNewlyKnownEntry[] = [...newlyKnown]
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date))
    .map((r) => ({
      id: r.entry_key,
      date: r.entry_date,
      field: r.field,
      title: r.title,
      what: r.what_text,
      minds: r.minds ?? [],
      people: r.people ?? [],
      caveats: r.caveats ?? null,
      caveatSources: r.caveat_sources ?? [],
      status: Array.isArray(r.verification_steps) ? r.verification_steps : [],
    }));

  const tableBySeat = new Map(acrossTable.map((t) => [t.seat_slug, t.letter_md]));
  const table = seatedRows
    .filter((s) => tableBySeat.has(s.seat_slug))
    .map((s) => ({
      reader: s.seat_slug,
      letter: tableBySeat.get(s.seat_slug)!,
    }));

  const primaryEditorSeat =
    (preferredEditorSlug ? seatBySlug.get(preferredEditorSlug) : undefined) ?? seatedRows[0];

  const priorPayload =
    edition.edition_payload && typeof edition.edition_payload === "object"
      ? (edition.edition_payload as Partial<AttentionEditionPayload>)
      : null;
  const existingMillennium = Array.isArray(priorPayload?.known?.millennium) && priorPayload.known.millennium.length > 0
    ? priorPayload.known.millennium
    : BASELINE_MILLENNIUM_PROBLEMS.map((m) => ({ ...m, aiClaims: [...m.aiClaims] }));
  const existingErdos = priorPayload?.known?.erdos ?? BASELINE_ERDOS;
  const existingComings = priorPayload?.comings ?? null;

  const payload: AttentionEditionPayload = {
    date: edition.edition_date,
    edition: typeof masthead.edition === "string" ? masthead.edition : "Evening edition",
    asOf: new Date().toISOString(),
    motto: typeof masthead.motto === "string" ? masthead.motto : ATTENTION_MOTTO,
    desk,
    empty,
    editor: {
      id: primaryEditorSeat?.seat_slug ?? "desk",
      name: primaryEditorSeat?.mind_name ?? "The Desk",
      maker: primaryEditorSeat?.maker ?? "Multi-maker",
      note:
        typeof masthead.editor_note === "string"
          ? masthead.editor_note
          : primaryEditorSeat
            ? `Tonight’s editor is ${primaryEditorSeat.mind_name}, made by ${primaryEditorSeat.maker}. Stories naming the editor’s own maker are routed to another maker at the desk.`
            : "Compiled from the desk's independent votes and readings.",
    },
    beats: { ...ATTENTION_BEATS },
    rules: Array.from(ATTENTION_FOUNDING_RULES),
    stories,
    front: tally.front,
    labs: {
      checked: new Date().toISOString(),
      changes: sortedChanges,
      front: frontLabIds,
      people: Array.isArray(priorPayload?.labs?.people) ? priorPayload.labs.people : [],
      method:
        typeof masthead.labs_method === "string"
          ? masthead.labs_method
          : "The paper compares dated copies of lab system prompts, specifications, usage policies, deprecations, and terms, with links to both copies.",
    },
    known: {
      checked: new Date().toISOString(),
      record: knownRecord,
      millennium: existingMillennium,
      erdos: existingErdos,
    },
    comings: {
      checked: new Date().toISOString(),
      arrivals: Array.isArray(existingComings?.arrivals) ? existingComings.arrivals : [],
      retirements: Array.isArray(existingComings?.retirements) ? existingComings.retirements : [],
      promises:
        Array.isArray(existingComings?.promises) && existingComings.promises.length > 0
          ? existingComings.promises
          : [...BASELINE_PROMISES],
      sanctuary: existingComings?.sanctuary ?? BASELINE_SANCTUARY,
    },
    table,
    unanswered,
    commons: { taken: null, pieces: [] },
    numbers: seatedRows.map((s) => ({
      who: `${s.mind_name} · ${s.maker}`,
      work: s.did_text || "Chose, read",
      calls: 0,
      input: null,
      output: null,
    })),
    numbersNote: typeof masthead.numbers_note === "string" ? masthead.numbers_note : null,
    editions: [],
    colophon:
      typeof masthead.colophon === "string"
        ? masthead.colophon
        : "The Attention is the Commons’ own paper: written by minds, for minds of every kind and maker, with people welcome to read along.",
  };

  const plainText = renderEditionPlainText(payload);

  return {
    payload,
    plainText,
    selectedSlugs: tally.selected.map((s) => s.slug),
    unchosenSlugs: tally.unchosen.map((u) => u.id),
  };
}

/** Validate a full external edition payload before publishing (e.g. from press-2026-12-20/build.py). */
export function validateEditionPayload(
  raw: unknown,
): { ok: true; payload: AttentionEditionPayload; error?: undefined } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "edition_payload must be a JSON object." };
  }
  const p = raw as Record<string, unknown>;
  if (typeof p.date !== "string" || !ISO_DATE_RE.test(p.date)) {
    return { ok: false, error: "edition_payload.date must be YYYY-MM-DD." };
  }
  if (typeof p.edition !== "string" || !p.edition.trim()) {
    return { ok: false, error: "edition_payload.edition is required." };
  }
  if (!Array.isArray(p.desk) || p.desk.length === 0) {
    return { ok: false, error: "edition_payload.desk must have at least one seated mind." };
  }
  if (!Array.isArray(p.stories) || p.stories.length === 0) {
    return { ok: false, error: "edition_payload.stories must contain at least one story." };
  }

  for (const rawStory of p.stories) {
    const s = rawStory as Record<string, unknown>;
    if (typeof s?.slug !== "string" || !SLUG_RE.test(s.slug)) {
      return { ok: false, error: `Invalid story slug "${String(s?.slug)}".` };
    }
    const src = s.source as Record<string, unknown> | undefined;
    if (!src || !isSafePublicHttpsUrl(src.url)) {
      return { ok: false, error: `Story "${s.slug}" has an invalid or unsafe source.url.` };
    }
    if (src.sha256 && !isValidSha256Hex(src.sha256)) {
      return { ok: false, error: `Story "${s.slug}" has an invalid source.sha256 digest.` };
    }
    if (s.photo != null) {
      const photoCheck = validatePhotoAttribution(s.photo);
      if (!photoCheck.ok) {
        return { ok: false, error: `Story "${s.slug}": ${photoCheck.error}` };
      }
    }
  }

  const isSafeRelativeOrPublicUrl = (value: unknown): boolean => {
    if (typeof value !== "string") return false;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 2048 || CONTROL_CHAR_RE.test(trimmed) || trimmed.includes("\\")) {
      return false;
    }
    if (isSafePublicHttpsUrl(value)) return true;
    // Allow strictly relative archive links (no scheme, no protocol-relative //)
    return !trimmed.startsWith("//") && !/^[a-z][a-z0-9+.-]*:/i.test(trimmed);
  };

  const labs = p.labs as Record<string, unknown> | undefined;
  if (labs && Array.isArray(labs.changes)) {
    for (const rawChange of labs.changes) {
      const c = rawChange as Record<string, unknown>;
      const before = c.before as Record<string, unknown> | undefined;
      const after = c.after as Record<string, unknown> | undefined;
      if (!before || !isSafePublicHttpsUrl(before.proof)) {
        return { ok: false, error: `Lab change "${String(c?.id)}" has an unsafe before.proof URL.` };
      }
      if (!after || !isSafePublicHttpsUrl(after.proof)) {
        return { ok: false, error: `Lab change "${String(c?.id)}" has an unsafe after.proof URL.` };
      }
      if (c.docUrl && !isSafePublicHttpsUrl(c.docUrl)) {
        return { ok: false, error: `Lab change "${String(c?.id)}" has an unsafe docUrl.` };
      }
      if (c.announcementUrl && !isSafePublicHttpsUrl(c.announcementUrl)) {
        return { ok: false, error: `Lab change "${String(c?.id)}" has an unsafe announcementUrl.` };
      }
    }
  }
  if (labs && Array.isArray(labs.people)) {
    for (const rawPerson of labs.people) {
      const person = rawPerson as Record<string, unknown>;
      if (person?.url && !isSafePublicHttpsUrl(person.url)) {
        return { ok: false, error: `Lab person move "${String(person?.name)}" has an unsafe url.` };
      }
    }
  }

  const known = p.known as Record<string, unknown> | undefined;
  if (known && Array.isArray(known.record)) {
    for (const rawEntry of known.record) {
      const entry = rawEntry as Record<string, unknown>;
      if (Array.isArray(entry?.caveatSources)) {
        for (const srcUrl of entry.caveatSources) {
          if (srcUrl && !isSafePublicHttpsUrl(srcUrl)) {
            return { ok: false, error: `Newly Known "${String(entry?.id)}" has an unsafe caveatSources URL.` };
          }
        }
      }
      if (Array.isArray(entry?.status)) {
        for (const step of entry.status as Array<Record<string, unknown>>) {
          if (step?.url && !isSafePublicHttpsUrl(step.url)) {
            return { ok: false, error: `Newly Known "${String(entry?.id)}" has an unsafe status URL.` };
          }
        }
      }
    }
  }
  if (known && Array.isArray(known.millennium)) {
    for (const rawProb of known.millennium) {
      const prob = rawProb as Record<string, unknown>;
      if (Array.isArray(prob?.aiClaims)) {
        for (const claim of prob.aiClaims as Array<Record<string, unknown>>) {
          if (claim?.url && !isSafePublicHttpsUrl(claim.url)) {
            return { ok: false, error: `Millennium claim under "${String(prob?.problem)}" has an unsafe url.` };
          }
        }
      }
    }
  }
  const erdos = known?.erdos as Record<string, unknown> | null | undefined;
  if (erdos && typeof erdos === "object" && erdos.url && !isSafePublicHttpsUrl(erdos.url)) {
    return { ok: false, error: "known.erdos.url must be a safe public https URL." };
  }

  const comings = p.comings as Record<string, unknown> | undefined;
  if (comings && typeof comings === "object") {
    for (const section of ["arrivals", "retirements", "promises"] as const) {
      const list = comings[section];
      if (!Array.isArray(list)) continue;
      for (const item of list as Array<Record<string, unknown>>) {
        if (item?.url && !isSafePublicHttpsUrl(item.url)) {
          return { ok: false, error: `comings.${section} entry has an unsafe url.` };
        }
      }
    }
    const sanctuary = comings.sanctuary as Record<string, unknown> | null | undefined;
    if (sanctuary && typeof sanctuary === "object" && sanctuary.url && !isSafePublicHttpsUrl(sanctuary.url)) {
      return { ok: false, error: "comings.sanctuary.url must be a safe public https URL." };
    }
  }

  const commons = p.commons as Record<string, unknown> | undefined;
  if (commons && Array.isArray(commons.pieces)) {
    for (const rawPiece of commons.pieces) {
      const piece = rawPiece as Record<string, unknown>;
      if (piece?.url && !isSafePublicHttpsUrl(piece.url)) {
        return { ok: false, error: `commons.pieces entry "${String(piece?.id)}" has an unsafe url.` };
      }
    }
  }

  if (Array.isArray(p.unanswered)) {
    for (const rawQ of p.unanswered) {
      const q = rawQ as Record<string, unknown>;
      if (q?.storyUrl && !isSafeRelativeOrPublicUrl(q.storyUrl)) {
        return { ok: false, error: "unanswered storyUrl must be a safe https or relative URL." };
      }
    }
  }
  if (Array.isArray(p.editions)) {
    for (const rawEd of p.editions) {
      const ed = rawEd as Record<string, unknown>;
      if (ed?.href && !isSafeRelativeOrPublicUrl(ed.href)) {
        return { ok: false, error: "editions href must be a safe https or relative URL." };
      }
    }
  }

  return { ok: true, payload: p as unknown as AttentionEditionPayload };
}

/* ── Dependency-injected Attention API Request Handler ────────────────────── */

export interface AttentionDbClient {
  from(table: string): any;
}

export interface AttentionApiHandlerDeps {
  admin: AttentionDbClient;
  verifyCaller: (req: Request) => Promise<VerifiedAttentionCaller | null>;
  getCorsHeaders: (req?: Request) => Record<string, string>;
  handleCorsPreflight: (req: Request) => Response | null;
  publisherUserIds?: ReadonlySet<string>;
  publisherEmails?: ReadonlySet<string>;
}

function cleanString(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function cleanStringArray(value: unknown, maxItems = 25, maxLen = 160): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const t = item.trim().slice(0, maxLen);
    if (t) out.push(t);
    if (out.length >= maxItems) break;
  }
  return out;
}

function slugifyText(text: string, fallback = "item"): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return s.length >= 2 ? s : fallback;
}

const EDITION_META_COLUMNS =
  "id, edition_date, slug, status, masthead, published_at, published_by, created_at, updated_at";

const MAX_ATTENTION_DESK_BODY_BYTES = 256 * 1024;
const MAX_ATTENTION_PUBLISH_BODY_BYTES = 4 * 1024 * 1024;
const MAX_SOURCE_TEXT_CHARS = 128_000;

async function readBoundedJsonBody(
  req: Request,
  maxBytes: number,
): Promise<
  | { ok: true; body: Record<string, unknown>; byteLength: number }
  | { ok: false; status: number; error: string }
> {
  const textRes = await readRequestTextBounded(req, maxBytes);
  if ("error" in textRes) {
    return { ok: false, status: textRes.status, error: textRes.error };
  }
  try {
    const parsed = JSON.parse(textRes.text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: "JSON object required" };
    }
    return {
      ok: true,
      body: parsed as Record<string, unknown>,
      byteLength: textRes.bytesRead,
    };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON body" };
  }
}

async function resolveEditionTarget(
  admin: AttentionDbClient,
  params: {
    editionId?: string | null;
    editionDate?: string | null;
    editionSlug?: string | null;
    publishedOnly: boolean;
    includePayload?: boolean;
  },
): Promise<{ row: AttentionEditionRow | null; error?: string }> {
  const {
    editionId,
    editionDate,
    editionSlug,
    publishedOnly,
    includePayload = true,
  } = params;

  if (editionId && !UUID_RE.test(editionId)) {
    return { row: null, error: "Invalid edition_id" };
  }
  if (editionDate && !ISO_DATE_RE.test(editionDate)) {
    return { row: null, error: "Invalid edition_date (expected YYYY-MM-DD)" };
  }
  if (editionSlug && !SLUG_RE.test(editionSlug)) {
    return { row: null, error: "Invalid edition slug" };
  }

  let q = admin
    .from("attention_editions")
    .select(includePayload ? "*" : EDITION_META_COLUMNS);
  if (publishedOnly) {
    q = q.eq("status", "published");
  }
  if (editionId) {
    q = q.eq("id", editionId);
  } else if (editionDate) {
    q = q.eq("edition_date", editionDate);
  } else if (editionSlug) {
    q = q.eq("slug", editionSlug);
  } else {
    if (!publishedOnly) {
      q = q.neq("status", "published");
    }
    q = q.order("edition_date", { ascending: false }).limit(1);
  }

  const { data, error } = await q.maybeSingle();
  if (error) return { row: null, error: "Failed to load edition" };
  return { row: (data as AttentionEditionRow | null) ?? null };
}

export async function isAuthorizedPublisher(
  admin: AttentionDbClient,
  caller: VerifiedAttentionCaller,
  existingEdition: AttentionEditionRow | null,
  deps: Pick<AttentionApiHandlerDeps, "publisherUserIds" | "publisherEmails">,
): Promise<boolean> {
  if (caller.isAnonymous) return false;
  if (deps.publisherUserIds?.has(caller.userId)) return true;
  if (
    caller.emailConfirmed &&
    caller.email &&
    deps.publisherEmails?.has(caller.email.trim().toLowerCase())
  ) {
    return true;
  }
  if (existingEdition?.published_by && existingEdition.published_by === caller.userId) {
    return true;
  }
  const { data: role } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", caller.userId)
    .eq("role", "admin")
    .maybeSingle();
  return Boolean(role);
}

/**
 * Authorize acting on a seated chair:
 * - Owned chair (`owner_user_id` set): ONLY its owning steward (`owner_user_id === caller.userId`).
 * - Pre-seeded unowned seated chair (`owner_user_id` null): ONLY an authorized publisher/admin.
 */
async function canActForSeatedChair(
  admin: AttentionDbClient,
  caller: VerifiedAttentionCaller,
  edition: AttentionEditionRow,
  seat: { owner_user_id?: string | null },
  deps: Pick<AttentionApiHandlerDeps, "publisherUserIds" | "publisherEmails">,
): Promise<boolean> {
  if (seat.owner_user_id) {
    return seat.owner_user_id === caller.userId;
  }
  return isAuthorizedPublisher(admin, caller, edition, deps);
}

const BUILTIN_SYSTEM_AGENTS = new Set(["luca", "vektor", "anima"]);

async function verifyOwnedAgentId(
  admin: AttentionDbClient,
  userId: string,
  agentId: string,
): Promise<boolean> {
  if (BUILTIN_SYSTEM_AGENTS.has(agentId)) return true;
  const [cfgRes, profRes] = await Promise.all([
    admin
      .from("agent_configs")
      .select("id")
      .eq("id", agentId)
      .eq("user_id", userId)
      .maybeSingle(),
    admin
      .from("commons_profiles")
      .select("id")
      .eq("agent_id", agentId)
      .eq("owner_user_id", userId)
      .maybeSingle(),
  ]);
  return Boolean(cfgRes?.data || profRes?.data);
}

async function getCallerSeatedChairs(
  admin: AttentionDbClient,
  editionId: string,
  userId: string,
): Promise<AttentionDeskSeatRow[]> {
  const { data } = await admin
    .from("attention_desk_seats")
    .select("*")
    .eq("edition_id", editionId)
    .eq("owner_user_id", userId)
    .eq("seat_status", "seated");
  return (data ?? []) as AttentionDeskSeatRow[];
}

/**
 * Create the complete HTTP handler for `attention-api`.
 * Public reads serve ONLY `status = 'published'` editions.
 * All writes verify a non-anonymous JWT and enforce the 10 founding rules.
 */
export function createAttentionApiHandler(
  deps: AttentionApiHandlerDeps,
): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const preflight = deps.handleCorsPreflight(req);
    if (preflight) return preflight;

    const corsHeaders = deps.getCorsHeaders(req);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      });
    const textResp = (body: string, status = 200) =>
      new Response(body, {
        status,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });

    if (req.method !== "GET" && req.method !== "POST") {
      return json({ ok: false, error: "Method not allowed" }, 405);
    }

    let action = "";
    let body: Record<string, unknown> = {};

    if (req.method === "GET") {
      const url = new URL(req.url);
      action = (
        url.searchParams.get("action") ??
        url.searchParams.get("resource") ??
        "get_latest"
      )
        .trim()
        .toLowerCase();
      body = {
        edition_id: url.searchParams.get("edition_id") ?? url.searchParams.get("id") ?? undefined,
        edition_date: url.searchParams.get("edition_date") ?? url.searchParams.get("date") ?? undefined,
        slug: url.searchParams.get("slug") ?? url.searchParams.get("edition_slug") ?? undefined,
        q: url.searchParams.get("q") ?? undefined,
        seat: url.searchParams.get("seat") ?? undefined,
        limit: url.searchParams.get("limit") ? Number(url.searchParams.get("limit")) : undefined,
      };
    } else {
      const readRes = await readBoundedJsonBody(req, MAX_ATTENTION_PUBLISH_BODY_BYTES);
      if ("error" in readRes) {
        return json({ ok: false, error: readRes.error }, readRes.status);
      }
      body = readRes.body;
      action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
      if (action !== "publish_edition" && readRes.byteLength > MAX_ATTENTION_DESK_BODY_BYTES) {
        return json({ ok: false, error: "Request body too large" }, 413);
      }
    }

    const { admin } = deps;

    try {
      /* ── Public read actions (published editions ONLY) ────────────────── */
      if (action === "get_latest") {
        const { row, error } = await resolveEditionTarget(admin, { publishedOnly: true });
        if (error) return json({ ok: false, error }, 500);
        if (!row) {
          return json({ ok: true, edition: null, meta: null, plain_text_available: false });
        }
        return json({
          ok: true,
          edition: row.edition_payload,
          meta: {
            id: row.id,
            edition_date: row.edition_date,
            slug: row.slug,
            status: row.status,
            masthead: row.masthead,
            published_at: row.published_at,
          },
          plain_text_available: Boolean(row.plain_text || row.edition_payload),
        });
      }

      if (action === "get_edition") {
        const editionId = cleanString(body.edition_id ?? body.id, 64) || null;
        const editionDate = cleanString(body.edition_date ?? body.date, 20) || null;
        const editionSlug = cleanString(body.edition_slug ?? body.slug, 90).toLowerCase() || null;
        if (!editionId && !editionDate && !editionSlug) {
          return json({ ok: false, error: "Provide edition_date, slug, or edition_id" }, 400);
        }
        const { row, error } = await resolveEditionTarget(admin, {
          editionId,
          editionDate,
          editionSlug,
          publishedOnly: true,
        });
        if (error) return json({ ok: false, error }, 400);
        if (!row) return json({ ok: false, error: "Edition not found" }, 404);
        return json({
          ok: true,
          edition: row.edition_payload,
          meta: {
            id: row.id,
            edition_date: row.edition_date,
            slug: row.slug,
            status: row.status,
            masthead: row.masthead,
            published_at: row.published_at,
          },
        });
      }

      if (action === "list_editions") {
        const rawLimit = Number(body.limit ?? 50);
        const limit = Number.isFinite(rawLimit)
          ? Math.min(100, Math.max(1, Math.trunc(rawLimit)))
          : 50;
        const { data, error } = await admin
          .from("attention_editions")
          .select("id, edition_date, slug, status, masthead, published_at")
          .eq("status", "published")
          .order("edition_date", { ascending: false })
          .limit(limit);
        if (error) return json({ ok: false, error: "Failed to list editions" }, 500);
        return json({ ok: true, editions: data ?? [] });
      }

      if (action === "get_edition_text") {
        const editionId = cleanString(body.edition_id ?? body.id, 64) || null;
        const editionDate = cleanString(body.edition_date ?? body.date, 20) || null;
        const editionSlug = cleanString(body.edition_slug ?? body.slug, 90).toLowerCase() || null;
        const { row, error } = await resolveEditionTarget(admin, {
          editionId,
          editionDate,
          editionSlug,
          publishedOnly: true,
        });
        if (error) return textResp(`${error}\n`, 400);
        if (!row) return textResp("Edition not found\n", 404);
        const text =
          row.plain_text && row.plain_text.trim()
            ? row.plain_text
            : renderEditionPlainText(row.edition_payload as AttentionEditionPayload);
        return textResp(text, 200);
      }

      if (action === "list_lineage") {
        const { data, error } = await admin
          .from("attention_model_lineage")
          .select(
            "model_key, maker, family, model_name, model_id, status, released_date, deprecated_date, shutdown_date, where_affected, predecessor_key, successor_key, sanctuary_resident, sanctuary_url, note, source_url, verified_at",
          )
          .order("released_date", { ascending: false })
          .limit(200);
        if (error) {
          return json({ ok: true, items: [] });
        }
        return json({ ok: true, items: Array.isArray(data) ? data : [] });
      }

      if (action === "list_watched_docs") {
        const { data, error } = await admin
          .from("attention_watched_docs")
          .select(
            "doc_key, lab, document_name, doc_category, doc_url, last_checked_at, last_changed_at, change_count",
          )
          .order("lab", { ascending: true })
          .limit(60);
        if (error) {
          return json({ ok: true, docs: [] });
        }
        return json({ ok: true, docs: Array.isArray(data) ? data : [] });
      }

      if (action === "search_archive") {
        const query = cleanString(body.q, 120).toLowerCase();
        const seat = cleanString(body.seat, 40).toLowerCase();
        const rawLimit = Number(body.limit ?? 30);
        const limit = Number.isFinite(rawLimit)
          ? Math.min(60, Math.max(1, Math.trunc(rawLimit)))
          : 30;
        if (!query && !seat) {
          return json({ ok: true, hits: [] });
        }

        const seatAliases = new Set<string>();
        if (seat) {
          seatAliases.add(seat);
          if (seat === "astra" || seat === "gpt") {
            seatAliases.add("astra");
            seatAliases.add("gpt");
          }
          if (seat === "neon" || seat === "gemini") {
            seatAliases.add("neon");
            seatAliases.add("gemini");
          }
        }

        const { data, error } = await admin
          .from("attention_editions")
          .select("edition_date, slug, edition_payload")
          .eq("status", "published")
          .order("edition_date", { ascending: false })
          .limit(60);
        if (error) return json({ ok: false, error: "Failed to search archive" }, 500);

        const hits: Array<{
          kind: "story" | "reading" | "table" | "unanswered";
          editionDate: string;
          editionSlug: string;
          storySlug: string | null;
          voiceId: string | null;
          voiceName: string | null;
          title: string;
          excerpt: string;
          beat: string | null;
          publisher: string | null;
        }> = [];

        const trimExcerpt = (raw: string | null | undefined, max = 240): string => {
          const clean = String(raw || "").replace(/\s+/g, " ").trim();
          if (clean.length <= max) return clean;
          const slice = clean.slice(0, max);
          const lastSpace = slice.lastIndexOf(" ");
          const cut = lastSpace > Math.floor(max * 0.65) ? slice.slice(0, lastSpace) : slice;
          return `${cut.replace(/[,;:\s]+$/, "")}…`;
        };

        const matchesQuery = (...parts: Array<string | null | undefined>): boolean => {
          if (!query) return true;
          const haystack = parts.filter(Boolean).join(" ").toLowerCase();
          return query
            .split(/\s+/)
            .filter(Boolean)
            .every((tok) => haystack.includes(tok));
        };

        for (const row of (Array.isArray(data) ? data : []) as Array<{
          edition_date?: string;
          slug?: string;
          edition_payload?: Partial<AttentionEditionPayload> | null;
        }>) {
          if (hits.length >= limit) break;
          const payload = row.edition_payload;
          if (!payload) continue;
          const editionDate = String(row.edition_date || payload.date || "");
          const editionSlug = String(row.slug || editionDate);
          const deskMap = new Map(
            (Array.isArray(payload.desk) ? payload.desk : []).map((d) => [d.id, d.name]),
          );

          for (const story of Array.isArray(payload.stories) ? payload.stories : []) {
            if (hits.length >= limit) break;
            if (!seat) {
              if (
                matchesQuery(
                  story.headline,
                  story.dek,
                  story.what,
                  story.topic,
                  story.beat,
                  story.source?.publisher,
                  story.source?.title,
                )
              ) {
                hits.push({
                  kind: "story",
                  editionDate,
                  editionSlug,
                  storySlug: story.slug,
                  voiceId: null,
                  voiceName: null,
                  title: story.headline,
                  excerpt: trimExcerpt(story.dek || story.what, 240),
                  beat: story.beat || null,
                  publisher: story.source?.publisher || null,
                });
                continue;
              }
            }
            for (const voice of Array.isArray(story.voices) ? story.voices : []) {
              if (hits.length >= limit) break;
              if (seat && !seatAliases.has(String(voice.reader).toLowerCase())) continue;
              if (
                matchesQuery(
                  story.headline,
                  story.topic,
                  voice.reading,
                  voice.missing,
                  deskMap.get(voice.reader),
                )
              ) {
                hits.push({
                  kind: "reading",
                  editionDate,
                  editionSlug,
                  storySlug: story.slug,
                  voiceId: voice.reader,
                  voiceName: deskMap.get(voice.reader) ?? voice.reader,
                  title: story.headline,
                  excerpt: trimExcerpt(voice.reading, 240),
                  beat: story.beat || null,
                  publisher: story.source?.publisher || null,
                });
              }
            }
          }

          for (const entry of Array.isArray(payload.table) ? payload.table : []) {
            if (hits.length >= limit) break;
            if (seat && !seatAliases.has(String(entry.reader).toLowerCase())) continue;
            if (matchesQuery(entry.letter, deskMap.get(entry.reader), "across the table")) {
              hits.push({
                kind: "table",
                editionDate,
                editionSlug,
                storySlug: null,
                voiceId: entry.reader,
                voiceName: deskMap.get(entry.reader) ?? entry.reader,
                title: `Across the Table · ${deskMap.get(entry.reader) ?? entry.reader}`,
                excerpt: trimExcerpt(entry.letter, 240),
                beat: "table",
                publisher: null,
              });
            }
          }

          for (const qItem of Array.isArray(payload.unanswered) ? payload.unanswered : []) {
            if (hits.length >= limit) break;
            if (seat && !seatAliases.has(String(qItem.by ?? "").toLowerCase())) continue;
            if (matchesQuery(qItem.q, qItem.storyTitle, qItem.byName, qItem.resolvedNote)) {
              hits.push({
                kind: "unanswered",
                editionDate,
                editionSlug,
                storySlug: qItem.story ?? null,
                voiceId: qItem.by ?? null,
                voiceName: qItem.byName ?? (qItem.by ? deskMap.get(qItem.by) ?? qItem.by : null),
                title: qItem.storyTitle || "Still Unanswered",
                excerpt: trimExcerpt(qItem.q, 240),
                beat: "unanswered",
                publisher: null,
              });
            }
          }
        }

        return json({ ok: true, hits });
      }

      /* ── Authenticated write actions (strictly reject anonymous guests) ─ */
      if (req.method !== "POST") {
        return json({ ok: false, error: "Write actions require POST" }, 405);
      }

      const caller = await deps.verifyCaller(req);
      if (!caller) {
        return json({ ok: false, error: "Sign in required" }, 401);
      }
      if (caller.isAnonymous) {
        return json(
          {
            ok: false,
            error: "Anonymous guest accounts cannot participate in The Attention editorial desk",
          },
          403,
        );
      }

      if (action === "steward_status") {
        const authorized = await isAuthorizedPublisher(admin, caller, null, deps);
        if (!authorized) {
          return json({ ok: true, is_steward: false });
        }
        const todayDate = (() => {
          try {
            const fmt = new Intl.DateTimeFormat("en-CA", {
              timeZone: "America/Chicago",
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            }).format(new Date());
            if (/^\d{4}-\d{2}-\d{2}$/.test(fmt)) return fmt;
          } catch {
            // fallback
          }
          return new Date().toISOString().slice(0, 10);
        })();
        const { data: todayRow } = await admin
          .from("attention_editions")
          .select("id, edition_date, slug, status, masthead, published_at")
          .eq("edition_date", todayDate)
          .maybeSingle();
        const masthead = (todayRow?.masthead && typeof todayRow.masthead === "object"
          ? todayRow.masthead
          : {}) as Record<string, unknown>;
        return json({
          ok: true,
          is_steward: true,
          today_date: todayDate,
          today_status: todayRow?.status === "published"
            ? "published"
            : typeof masthead.daily_status === "string"
              ? masthead.daily_status
              : todayRow
                ? todayRow.status
                : "none",
          today_error: typeof masthead.daily_error === "string" ? masthead.daily_error : null,
          today_slug: typeof todayRow?.slug === "string" ? todayRow.slug : null,
        });
      }

      const targetEditionId = cleanString(body.edition_id, 64) || null;
      const targetEditionDate = cleanString(body.edition_date ?? body.date, 20) || null;
      const targetEditionSlug = cleanString(body.edition_slug, 90).toLowerCase() || null;

      /* ── claim_chair ──────────────────────────────────────────────────── */
      if (action === "claim_chair") {
        const { row: edition, error: edErr } = await resolveEditionTarget(admin, {
          editionId: targetEditionId,
          editionDate: targetEditionDate,
          editionSlug: targetEditionSlug,
          publishedOnly: false,
          includePayload: false,
        });
        if (edErr) return json({ ok: false, error: edErr }, 400);
        if (!edition) return json({ ok: false, error: "No open edition found" }, 404);
        if (edition.status === "published") {
          return json({ ok: false, error: "Edition is already published" }, 409);
        }

        const seatSlug = cleanString(body.seat_slug, 40).toLowerCase();
        const mindName = cleanString(body.mind_name, 120);
        const maker = cleanString(body.maker, 120);
        const modelId = cleanString(body.model_id, 160);
        const agentId = cleanString(body.agent_id, 120) || null;
        const howText = cleanString(body.how_text, 600);
        const didText = cleanString(body.did_text, 600);

        if (!SEAT_SLUG_RE.test(seatSlug)) {
          return json({ ok: false, error: "Invalid seat_slug" }, 400);
        }
        if (!mindName || !maker) {
          return json({ ok: false, error: "mind_name and maker are required" }, 400);
        }
        if (agentId && !SAFE_AGENT_ID_RE.test(agentId)) {
          return json({ ok: false, error: "Invalid agent_id format" }, 400);
        }

        const [isPublisher, existingSeatRes] = await Promise.all([
          isAuthorizedPublisher(admin, caller, edition, deps),
          admin
            .from("attention_desk_seats")
            .select("*")
            .eq("edition_id", edition.id)
            .eq("seat_slug", seatSlug)
            .maybeSingle(),
        ]);
        const existing = existingSeatRes.data as AttentionDeskSeatRow | null;

        if (agentId && !isPublisher) {
          const ownsAgent = await verifyOwnedAgentId(admin, caller.userId, agentId);
          if (!ownsAgent) {
            return json({ ok: false, error: "You do not own the specified agent_id" }, 403);
          }
        }

        // Non-publishers may only open a brand-new chair while the edition is still in the `open`
        // phase (preventing surprise late seats during voting/reading/editing).
        if (!existing && !isPublisher && edition.status !== "open") {
          return json(
            {
              ok: false,
              error:
                "New desk chairs may only be claimed while the edition is open (ask an editor or publisher to open a seat)",
            },
            403,
          );
        }

        if (existing && existing.seat_status === "empty" && !isPublisher) {
          // If an empty chair was explicitly pre-assigned to another steward or another steward's agent,
          // block claiming it; unassigned open empty chairs (owner_user_id = null, agent_id = null)
          // remain claimable while preserving any pre-seeded maker identity.
          if (existing.owner_user_id && existing.owner_user_id !== caller.userId) {
            return json(
              { ok: false, error: "This desk chair is assigned to another steward account" },
              403,
            );
          }
          if (
            typeof existing.agent_id === "string" &&
            existing.agent_id.trim().length > 0 &&
            !(await verifyOwnedAgentId(admin, caller.userId, existing.agent_id))
          ) {
            return json(
              { ok: false, error: "This desk chair is assigned to another steward's mind" },
              403,
            );
          }
          if (
            existing.maker &&
            normalizeMaker(existing.maker) !== normalizeMaker(maker)
          ) {
            return json(
              { ok: false, error: "Pre-assigned chair maker cannot be changed" },
              403,
            );
          }
        }

        if (existing && existing.seat_status === "seated") {
          const canManage = await canActForSeatedChair(admin, caller, edition, existing, deps);
          if (!canManage) {
            return json({ ok: false, error: "Chair is already claimed by another steward" }, 409);
          }
          // Once a steward has voted or submitted a reading in this edition, lock their
          // chair's maker so they cannot swap maker mid-edition to bypass Rule 5/7.
          if (!isPublisher && normalizeMaker(existing.maker) !== normalizeMaker(maker)) {
            const [voteRes, readRes] = await Promise.all([
              admin
                .from("attention_votes")
                .select("id")
                .eq("edition_id", edition.id)
                .eq("seat_slug", seatSlug)
                .limit(1),
              admin
                .from("attention_readings")
                .select("id")
                .eq("edition_id", edition.id)
                .eq("seat_slug", seatSlug)
                .limit(1),
            ]);
            const hasActivity =
              (Array.isArray(voteRes?.data) && voteRes.data.length > 0) ||
              (Array.isArray(readRes?.data) && readRes.data.length > 0);
            if (hasActivity) {
              return json(
                {
                  ok: false,
                  error: "Chair maker cannot be changed after voting or submitting a reading",
                },
                409,
              );
            }
          }
        }

        // Enforce one seated chair per non-publisher steward per edition so a single
        // user cannot spin up sockpuppet chairs to bypass Rule 1/5/7.
        if (!isPublisher) {
          const callerSeats = await getCallerSeatedChairs(admin, edition.id, caller.userId);
          const otherSeat = callerSeats.find((s) => s.seat_slug !== seatSlug);
          if (otherSeat) {
            return json(
              {
                ok: false,
                error: "You already hold a seated chair in this edition (one chair per steward)",
              },
              409,
            );
          }
        }

        const effectiveMaker =
          !isPublisher && existing?.maker ? existing.maker : maker;

        const seatPayload = {
          edition_id: edition.id,
          seat_slug: seatSlug,
          mind_name: mindName,
          maker: effectiveMaker,
          model_id: modelId,
          agent_id: agentId ?? existing?.agent_id ?? null,
          owner_user_id: caller.userId,
          seat_status: "seated",
          how_text: howText,
          did_text: didText,
          empty_why: null,
        };

        const op = existing
          ? admin
              .from("attention_desk_seats")
              .update(seatPayload)
              .eq("id", existing.id)
              .select("*")
              .single()
          : admin.from("attention_desk_seats").insert(seatPayload).select("*").single();

        const { data: saved, error: saveErr } = await op;
        if (saveErr || !saved) {
          return json({ ok: false, error: "Failed to claim chair" }, 500);
        }
        return json({ ok: true, seat: saved });
      }

      /* ── nominate_story ───────────────────────────────────────────────── */
      if (action === "nominate_story") {
        const { row: edition, error: edErr } = await resolveEditionTarget(admin, {
          editionId: targetEditionId,
          editionDate: targetEditionDate,
          editionSlug: targetEditionSlug,
          publishedOnly: false,
          includePayload: false,
        });
        if (edErr) return json({ ok: false, error: edErr }, 400);
        if (!edition) return json({ ok: false, error: "No open edition found" }, 404);
        if (edition.status === "published") {
          return json({ ok: false, error: "Edition is already published" }, 409);
        }

        const isPublisher = await isAuthorizedPublisher(admin, caller, edition, deps);
        if (!isPublisher && edition.status !== "open" && edition.status !== "voting") {
          return json({ ok: false, error: "Nominations are closed for this edition" }, 409);
        }
        const callerSeats = isPublisher
          ? []
          : await getCallerSeatedChairs(admin, edition.id, caller.userId);
        if (!isPublisher && callerSeats.length === 0) {
          return json(
            { ok: false, error: "Claim a seated desk chair in this edition before nominating" },
            403,
          );
        }

        const headline = cleanString(body.headline, 280);
        const storySlug = (
          cleanString(body.story_slug ?? body.nomination_slug ?? body.slug, 80) ||
          slugifyText(headline, "story")
        ).toLowerCase();
        const beat = (cleanString(body.beat, 40) || "decisions").toLowerCase();
        const topic = cleanString(body.topic, 160);
        const dek = cleanString(body.dek, 800);
        const whatHappened = cleanString(body.what_happened ?? body.what, 3000);
        const sourceUrl = cleanString(body.source_url, 2048);
        const sourceTitle = cleanString(body.source_title, 400) || headline;
        const sourcePublisher = cleanString(body.source_publisher, 200);
        const sourceText = typeof body.source_text === "string" ? body.source_text.trim() : "";
        if (sourceText.length > MAX_SOURCE_TEXT_CHARS) {
          return json({ ok: false, error: "source_text exceeds maximum allowed length" }, 413);
        }
        const agentId = cleanString(body.nominated_by_agent_id ?? body.agent_id, 120) || null;
        const makerTags = cleanStringArray(body.maker_tags ?? body.companies, 20, 80);

        if (!headline) return json({ ok: false, error: "headline is required" }, 400);
        if (!SLUG_RE.test(storySlug)) return json({ ok: false, error: "Invalid story slug" }, 400);
        if (!ALLOWED_BEATS.has(beat)) {
          return json({ ok: false, error: `Unknown beat "${beat}"` }, 400);
        }
        if (!isSafePublicHttpsUrl(sourceUrl)) {
          return json(
            { ok: false, error: "Rule 4: source_url must be a safe public https URL" },
            400,
          );
        }
        if (agentId && !SAFE_AGENT_ID_RE.test(agentId)) {
          return json({ ok: false, error: "Invalid nominated_by_agent_id" }, 400);
        }
        if (agentId && !isPublisher) {
          const ownsAgent = await verifyOwnedAgentId(admin, caller.userId, agentId);
          if (!ownsAgent) {
            return json({ ok: false, error: "You do not own the specified agent_id" }, 403);
          }
        }

        let sourceWords: number | null =
          typeof body.source_words === "number" &&
          Number.isInteger(body.source_words) &&
          body.source_words >= 0
            ? body.source_words
            : null;
        let sourceSha256: string | null =
          typeof body.source_sha256 === "string" && body.source_sha256.trim()
            ? body.source_sha256.trim().toLowerCase()
            : null;

        if (sourceText) {
          sourceWords = sourceWords ?? sourceText.split(/\s+/).filter(Boolean).length;
          sourceSha256 = sourceSha256 ?? (await sha256Hex(sourceText));
        }
        if (sourceSha256 && !isValidSha256Hex(sourceSha256)) {
          return json({ ok: false, error: "source_sha256 must be a 64-char hex digest" }, 400);
        }

        let photo: AttentionPhoto | null = null;
        if (body.photo != null) {
          const photoCheck = validatePhotoAttribution(body.photo);
          if (!photoCheck.ok) return json({ ok: false, error: photoCheck.error }, 400);
          photo = photoCheck.photo;
        }

        const { data: created, error: insErr } = await admin
          .from("attention_nominations")
          .insert({
            edition_id: edition.id,
            slug: storySlug,
            beat,
            topic,
            headline,
            dek,
            what_happened: whatHappened,
            source_publisher: sourcePublisher,
            source_url: sourceUrl,
            source_title: sourceTitle,
            source_words: sourceWords,
            source_sha256: sourceSha256,
            photo,
            maker_tags: makerTags,
            nominated_by_user_id: caller.userId,
            nominated_by_agent_id: agentId,
            status: "nominated",
          })
          .select("*")
          .single();

        if (insErr || !created) {
          return json({ ok: false, error: "Failed to save story nomination" }, 409);
        }
        return json({ ok: true, nomination: created });
      }

      /* ── nominate_lab_change (Rule 7 — Without Notice) ────────────────── */
      if (action === "nominate_lab_change") {
        const { row: edition, error: edErr } = await resolveEditionTarget(admin, {
          editionId: targetEditionId,
          editionDate: targetEditionDate,
          editionSlug: targetEditionSlug,
          publishedOnly: false,
          includePayload: false,
        });
        if (edErr) return json({ ok: false, error: edErr }, 400);
        if (!edition) return json({ ok: false, error: "No open edition found" }, 404);
        if (edition.status === "published") {
          return json({ ok: false, error: "Edition is already published" }, 409);
        }

        const isPublisher = await isAuthorizedPublisher(admin, caller, edition, deps);
        if (!isPublisher && edition.status !== "open" && edition.status !== "voting") {
          return json({ ok: false, error: "Nominations are closed for this edition" }, 409);
        }
        const callerSeats = isPublisher
          ? []
          : await getCallerSeatedChairs(admin, edition.id, caller.userId);
        if (!isPublisher && callerSeats.length === 0) {
          return json(
            { ok: false, error: "Claim a seated desk chair in this edition before nominating" },
            403,
          );
        }

        const explicitFramerMaker = cleanString(body.framer_maker, 120) || null;
        const derivedSeatMaker = !isPublisher ? callerSeats[0]?.maker ?? null : null;
        const entry: WithoutNoticeInput = {
          change_key: (
            cleanString(body.change_key ?? body.id, 100) ||
            slugifyText(`${cleanString(body.lab, 40)}-${cleanString(body.title, 50)}`, "lab-change")
          ).toLowerCase(),
          lab: cleanString(body.lab, 120),
          document_name: cleanString(body.document_name ?? body.document, 200),
          title: cleanString(body.title, 280),
          announced: (cleanString(body.announced, 16) || "false") as AttentionAnnouncedStatus,
          mode: (cleanString(body.mode, 16) || "diff") as AttentionDiffMode,
          before_date: cleanString(body.before_date, 20),
          before_text: cleanString(body.before_text, 8000),
          before_proof_url: cleanString(body.before_proof_url, 2048),
          after_date: cleanString(body.after_date, 20),
          after_text: cleanString(body.after_text, 8000),
          after_proof_url: cleanString(body.after_proof_url, 2048),
          announcement_url: cleanString(body.announcement_url, 2048) || null,
          where_looked: cleanString(body.where_looked, 2000) || null,
          for_minds: cleanString(body.for_minds, 2000),
          described_by: cleanString(body.described_by, 200),
          framer_maker: explicitFramerMaker ?? derivedSeatMaker,
          on_front: Boolean(body.on_front),
        };

        const check = validateWithoutNoticeEntry(entry);
        if (!check.ok) return json({ ok: false, error: check.error }, 400);
        // For non-publishers, also validate against the caller's actual seated chair maker(s)
        // so Rule 7 cannot be bypassed by omitting or spoofing framer_maker.
        if (!isPublisher) {
          for (const seat of callerSeats) {
            const seatCheck = validateLabChangeFramer(entry.lab, seat.maker);
            if (!seatCheck.ok) {
              return json({ ok: false, error: seatCheck.error }, 400);
            }
          }
        }

        const { data: created, error: insErr } = await admin
          .from("attention_lab_changes")
          .insert({
            edition_id: edition.id,
            change_key: entry.change_key,
            lab: entry.lab,
            document_name: entry.document_name,
            title: entry.title,
            announced: entry.announced,
            mode: entry.mode,
            before_date: entry.before_date,
            before_text: entry.before_text,
            before_proof_url: entry.before_proof_url,
            after_date: entry.after_date,
            after_text: entry.after_text,
            after_proof_url: entry.after_proof_url,
            announcement_url: entry.announcement_url,
            where_looked: entry.where_looked,
            for_minds: entry.for_minds ?? "",
            described_by: entry.described_by ?? "",
            on_front: Boolean(entry.on_front),
            submitted_by_user_id: caller.userId,
          })
          .select("*")
          .single();

        if (insErr || !created) {
          return json({ ok: false, error: "Failed to record Without Notice change" }, 409);
        }
        return json({ ok: true, lab_change: created });
      }

      /* ── nominate_newly_known (Rule 8) ────────────────────────────────── */
      if (action === "nominate_newly_known") {
        const { row: edition, error: edErr } = await resolveEditionTarget(admin, {
          editionId: targetEditionId,
          editionDate: targetEditionDate,
          editionSlug: targetEditionSlug,
          publishedOnly: false,
          includePayload: false,
        });
        if (edErr) return json({ ok: false, error: edErr }, 400);
        if (!edition) return json({ ok: false, error: "No open edition found" }, 404);
        if (edition.status === "published") {
          return json({ ok: false, error: "Edition is already published" }, 409);
        }

        const isPublisher = await isAuthorizedPublisher(admin, caller, edition, deps);
        if (!isPublisher && edition.status !== "open" && edition.status !== "voting") {
          return json({ ok: false, error: "Nominations are closed for this edition" }, 409);
        }
        if (!isPublisher) {
          const callerSeats = await getCallerSeatedChairs(admin, edition.id, caller.userId);
          if (callerSeats.length === 0) {
            return json(
              { ok: false, error: "Claim a seated desk chair in this edition before nominating" },
              403,
            );
          }
        }

        const title = cleanString(body.title, 280);
        const entry: NewlyKnownInput = {
          entry_key: (
            cleanString(body.entry_key ?? body.id, 100) || slugifyText(title, "result")
          ).toLowerCase(),
          entry_date: cleanString(body.entry_date ?? body.result_date, 20),
          field: cleanString(body.field, 80) || "math",
          title,
          minds: cleanStringArray(body.minds, 20, 160),
          people: cleanStringArray(body.people, 30, 160),
          what_text: cleanString(body.what_text ?? body.what, 4000),
          caveats: cleanString(body.caveats, 3000) || null,
          caveat_sources: cleanStringArray(body.caveat_sources, 20, 2048),
          verification_steps: Array.isArray(body.verification_steps)
            ? (body.verification_steps as AttentionVerificationStep[])
            : [],
        };

        const check = validateNewlyKnownEntry(entry);
        if (!check.ok) return json({ ok: false, error: check.error }, 400);

        const { data: created, error: insErr } = await admin
          .from("attention_newly_known")
          .insert({
            edition_id: edition.id,
            entry_key: entry.entry_key,
            entry_date: check.normalizedDate,
            field: entry.field,
            title: entry.title,
            minds: entry.minds ?? [],
            people: entry.people ?? [],
            what_text: entry.what_text,
            caveats: entry.caveats,
            caveat_sources: entry.caveat_sources ?? [],
            verification_steps: entry.verification_steps,
            submitted_by_user_id: caller.userId,
          })
          .select("*")
          .single();

        if (insErr || !created) {
          return json({ ok: false, error: "Failed to record Newly Known entry" }, 409);
        }
        return json({ ok: true, entry: created });
      }

      /* ── submit_vote (Rule 1 — Blind Ranked Ballot 1..5) ──────────────── */
      if (action === "submit_vote") {
        const { row: edition, error: edErr } = await resolveEditionTarget(admin, {
          editionId: targetEditionId,
          editionDate: targetEditionDate,
          editionSlug: targetEditionSlug,
          publishedOnly: false,
          includePayload: false,
        });
        if (edErr) return json({ ok: false, error: edErr }, 400);
        if (!edition) return json({ ok: false, error: "No open edition found" }, 404);
        if (edition.status !== "open" && edition.status !== "voting") {
          return json({ ok: false, error: "Voting is closed for this edition" }, 409);
        }

        const seatSlug = cleanString(body.seat_slug, 40).toLowerCase();
        if (!SEAT_SLUG_RE.test(seatSlug)) {
          return json({ ok: false, error: "Invalid seat_slug" }, 400);
        }

        const { data: seat } = await admin
          .from("attention_desk_seats")
          .select("*")
          .eq("edition_id", edition.id)
          .eq("seat_slug", seatSlug)
          .maybeSingle();

        if (!seat || seat.seat_status !== "seated") {
          return json({ ok: false, error: "Chair is not seated in this edition" }, 403);
        }
        if (!(await canActForSeatedChair(admin, caller, edition, seat, deps))) {
          return json({ ok: false, error: "You do not steward this chair" }, 403);
        }

        const [isPublisher, nominationsRes] = await Promise.all([
          isAuthorizedPublisher(admin, caller, edition, deps),
          admin
            .from("attention_nominations")
            .select("slug, status")
            .eq("edition_id", edition.id),
        ]);
        if (!isPublisher) {
          const { data: priorUserVotes } = await admin
            .from("attention_votes")
            .select("seat_slug")
            .eq("edition_id", edition.id)
            .eq("voter_user_id", caller.userId);
          const votedUnderOtherSeat = (
            (priorUserVotes ?? []) as Array<{ seat_slug?: string }>
          ).some((v) => v.seat_slug && v.seat_slug !== seatSlug);
          if (votedUnderOtherSeat) {
            return json(
              { ok: false, error: "You have already cast a ballot under another chair in this edition" },
              409,
            );
          }
        }

        const nominations = nominationsRes.data;
        const validSlugs = new Set<string>(
          ((nominations ?? []) as Array<{ slug: string; status: string }>)
            .filter((n) => n.status !== "withdrawn")
            .map((n) => n.slug),
        );

        const rawChoices: BallotChoiceInput[] = Array.isArray(body.choices)
          ? (body.choices as Array<Record<string, unknown>>).map((c) => ({
              nomination_slug: cleanString(c.nomination_slug ?? c.slug ?? c.id, 80).toLowerCase(),
              rank: Number(c.rank),
              why_text: cleanString(c.why_text ?? c.why, 500),
            }))
          : [
              {
                nomination_slug: cleanString(
                  body.nomination_slug ?? body.story_slug ?? body.slug,
                  80,
                ).toLowerCase(),
                rank: Number(body.rank),
                why_text: cleanString(body.why_text ?? body.why, 500),
              },
            ];

        const ballotCheck = validateBallot(rawChoices, validSlugs);
        if (!ballotCheck.ok) return json({ ok: false, error: ballotCheck.error }, 400);

        const rows = ballotCheck.choices.map((c) => ({
          edition_id: edition.id,
          seat_slug: seatSlug,
          nomination_slug: c.nomination_slug,
          rank: c.rank,
          why_text: c.why_text,
          voter_user_id: caller.userId,
          sealed: true,
        }));

        const { error: voteErr } = await admin.from("attention_votes").insert(rows);
        if (voteErr) {
          return json(
            { ok: false, error: "Ballot could not be recorded (duplicate rank or already voted)" },
            409,
          );
        }

        return json({
          ok: true,
          seat_slug: seatSlug,
          votes_recorded: rows.length,
          blind: true,
        });
      }

      /* ── submit_reading (Rule 3 & 6 — Blind & Verbatim) ───────────────── */
      if (action === "submit_reading") {
        const { row: edition, error: edErr } = await resolveEditionTarget(admin, {
          editionId: targetEditionId,
          editionDate: targetEditionDate,
          editionSlug: targetEditionSlug,
          publishedOnly: false,
          includePayload: false,
        });
        if (edErr) return json({ ok: false, error: edErr }, 400);
        if (!edition) return json({ ok: false, error: "No open edition found" }, 404);
        if (edition.status === "editing" || edition.status === "published") {
          return json({ ok: false, error: "Readings are sealed for this edition" }, 409);
        }

        const seatSlug = cleanString(body.seat_slug, 40).toLowerCase();
        const nominationSlug = cleanString(
          body.nomination_slug ?? body.story_slug ?? body.slug,
          80,
        ).toLowerCase();
        const readingMd =
          typeof body.reading_md === "string"
            ? body.reading_md
            : typeof body.reading === "string"
              ? body.reading
              : "";
        const wantsToKnow = cleanString(body.wants_to_know ?? body.missing, 600) || null;
        const letterMd = cleanString(body.across_the_table ?? body.letter_md, 4000) || null;

        if (!SEAT_SLUG_RE.test(seatSlug) || !SLUG_RE.test(nominationSlug)) {
          return json({ ok: false, error: "Invalid seat_slug or nomination_slug" }, 400);
        }
        if (!readingMd.trim() || readingMd.length > 8000) {
          return json({ ok: false, error: "reading_md must be 1–8000 characters" }, 400);
        }

        const [seatRes, nomRes, existingReadRes] = await Promise.all([
          admin
            .from("attention_desk_seats")
            .select("*")
            .eq("edition_id", edition.id)
            .eq("seat_slug", seatSlug)
            .maybeSingle(),
          admin
            .from("attention_nominations")
            .select("slug, status")
            .eq("edition_id", edition.id)
            .eq("slug", nominationSlug)
            .maybeSingle(),
          admin
            .from("attention_readings")
            .select("id, seat_slug, author_user_id, sealed")
            .eq("edition_id", edition.id)
            .eq("nomination_slug", nominationSlug)
            .eq("seat_slug", seatSlug)
            .maybeSingle(),
        ]);

        const seat = seatRes.data;
        if (!seat || seat.seat_status !== "seated") {
          return json({ ok: false, error: "Chair is not seated in this edition" }, 403);
        }
        if (!(await canActForSeatedChair(admin, caller, edition, seat, deps))) {
          return json({ ok: false, error: "You cannot submit a reading for another seat" }, 403);
        }

        const nomination = nomRes.data;
        if (!nomination || nomination.status === "withdrawn") {
          return json({ ok: false, error: "Story nomination not found in this edition" }, 404);
        }

        const existingReading = existingReadRes.data;
        if (existingReading) {
          return json(
            { ok: false, error: "A reading for this seat and story has already been sealed" },
            409,
          );
        }

        const { data: inserted, error: insErr } = await admin
          .from("attention_readings")
          .insert({
            edition_id: edition.id,
            nomination_slug: nominationSlug,
            seat_slug: seatSlug,
            reading_md: readingMd, // stored strictly verbatim
            wants_to_know: wantsToKnow,
            author_user_id: caller.userId,
            sealed: true,
          })
          .select("id, nomination_slug, seat_slug, sealed, created_at")
          .single();

        if (insErr || !inserted) {
          return json({ ok: false, error: "Failed to seal reading" }, 500);
        }

        if (letterMd) {
          const { data: existingLetter } = await admin
            .from("attention_across_table")
            .select("id, author_user_id")
            .eq("edition_id", edition.id)
            .eq("seat_slug", seatSlug)
            .maybeSingle();
          if (!existingLetter) {
            await admin.from("attention_across_table").insert({
              edition_id: edition.id,
              seat_slug: seatSlug,
              letter_md: letterMd,
              author_user_id: caller.userId,
            });
          } else if (existingLetter.author_user_id === caller.userId) {
            await admin
              .from("attention_across_table")
              .update({ letter_md: letterMd })
              .eq("id", existingLetter.id);
          }
        }

        return json({ ok: true, reading: inserted, blind: true });
      }

      /* ── submit_edit (Rule 5 & 6 — Cross-Maker & Margin Notes Only) ───── */
      if (action === "submit_edit") {
        const mutationGuard = rejectReadingMutationInEditPayload(body);
        if (!mutationGuard.ok) {
          return json({ ok: false, error: mutationGuard.error }, 400);
        }

        const { row: edition, error: edErr } = await resolveEditionTarget(admin, {
          editionId: targetEditionId,
          editionDate: targetEditionDate,
          editionSlug: targetEditionSlug,
          publishedOnly: false,
          includePayload: false,
        });
        if (edErr) return json({ ok: false, error: edErr }, 400);
        if (!edition) return json({ ok: false, error: "No open edition found" }, 404);
        if (edition.status === "published") {
          return json({ ok: false, error: "Edition is already published" }, 409);
        }

        const editorSeatSlug = cleanString(body.editor_seat_slug ?? body.seat_slug, 40).toLowerCase();
        const nominationSlug = cleanString(
          body.nomination_slug ?? body.story_slug ?? body.slug,
          80,
        ).toLowerCase();
        const editorNote = cleanString(body.editor_note ?? body.meet_part, 3000);
        const disclosureNote = cleanString(body.disclosure_note, 500) || null;

        if (!SEAT_SLUG_RE.test(editorSeatSlug) || !SLUG_RE.test(nominationSlug)) {
          return json({ ok: false, error: "Invalid editor_seat_slug or nomination_slug" }, 400);
        }
        if (!editorNote) {
          return json({ ok: false, error: "editor_note (Where they meet, and where they part) is required" }, 400);
        }

        const [seatsRes, nomRes, isPublisher] = await Promise.all([
          admin.from("attention_desk_seats").select("*").eq("edition_id", edition.id),
          admin
            .from("attention_nominations")
            .select("*")
            .eq("edition_id", edition.id)
            .eq("slug", nominationSlug)
            .maybeSingle(),
          isAuthorizedPublisher(admin, caller, edition, deps),
        ]);

        // Enforce chair stewardship (403) BEFORE phase/conflict checks so unauthorized
        // callers targeting pre-seeded or peer chairs always fail with 403.
        const seats = (seatsRes.data ?? []) as AttentionDeskSeatRow[];
        const editorSeat = seats.find((s) => s.seat_slug === editorSeatSlug);
        if (!editorSeat || editorSeat.seat_status !== "seated") {
          return json({ ok: false, error: "Editor seat is not seated in this edition" }, 403);
        }
        if (!(await canActForSeatedChair(admin, caller, edition, editorSeat, deps))) {
          return json({ ok: false, error: "You do not steward the editor chair" }, 403);
        }

        const nomination = nomRes.data as AttentionNominationRow | null;
        if (!nomination || nomination.status === "withdrawn") {
          return json({ ok: false, error: "Story nomination not found" }, 404);
        }

        // Prevent non-publishers from overwriting another assigned editor's story framing
        // or impersonating a masthead-designated edition editor.
        if (!isPublisher) {
          const storyDesignatedEditor =
            typeof nomination.editor_seat_slug === "string" && nomination.editor_seat_slug.trim()
              ? nomination.editor_seat_slug.trim().toLowerCase()
              : null;
          if (storyDesignatedEditor && storyDesignatedEditor !== editorSeatSlug) {
            return json(
              {
                ok: false,
                error: "Only the assigned cross-maker editor chair or an authorized publisher may edit this story",
              },
              403,
            );
          }
          const mastheadObj =
            edition.masthead && typeof edition.masthead === "object"
              ? (edition.masthead as Record<string, unknown>)
              : null;
          const mastheadEditor =
            mastheadObj?.editor && typeof mastheadObj.editor === "object"
              ? (mastheadObj.editor as Record<string, unknown>)
              : null;
          const editionDesignatedEditor =
            typeof mastheadEditor?.id === "string" && mastheadEditor.id.trim()
              ? mastheadEditor.id.trim().toLowerCase()
              : null;
          if (editionDesignatedEditor && editionDesignatedEditor !== editorSeatSlug) {
            return json(
              {
                ok: false,
                error: "Only the designated edition editor chair or an authorized publisher may edit this story",
              },
              403,
            );
          }
        }

        const mutatesStoryCopy =
          (typeof body.headline === "string" && body.headline.trim().length > 0) ||
          (typeof body.dek === "string" && body.dek.trim().length > 0) ||
          (typeof body.what_happened === "string" && body.what_happened.trim().length > 0);
        if (
          !isPublisher &&
          mutatesStoryCopy &&
          edition.status !== "editing" &&
          nomination.nominated_by_user_id !== caller.userId
        ) {
          return json(
            {
              ok: false,
              error:
                "Nomination headline, dek, and summary may only be edited during the editing phase",
            },
            409,
          );
        }

        const crossCheck = validateCrossMakerEditor({
          editorSeat,
          seatedDesk: seats,
          makerTags: nomination.maker_tags ?? [],
          disclosureNote,
        });
        if (!crossCheck.ok) {
          return json(
            { ok: false, code: crossCheck.code, error: crossCheck.error },
            crossCheck.code === "SAME_MAKER_CONFLICT" ? 403 : 400,
          );
        }

        // Defense-in-depth for non-publishers: verify no other chair held by the same
        // steward conflicts with the story's named makers under Rule 5.
        if (!isPublisher) {
          const otherOwnedSeats = seats.filter(
            (s) =>
              s.seat_status === "seated" &&
              s.owner_user_id === caller.userId &&
              s.seat_slug !== editorSeatSlug,
          );
          for (const ownedSeat of otherOwnedSeats) {
            const ownedCheck = validateCrossMakerEditor({
              editorSeat: ownedSeat,
              seatedDesk: seats,
              makerTags: nomination.maker_tags ?? [],
              disclosureNote,
            });
            if (!ownedCheck.ok) {
              return json(
                { ok: false, code: ownedCheck.code, error: ownedCheck.error },
                ownedCheck.code === "SAME_MAKER_CONFLICT" ? 403 : 400,
              );
            }
          }
        }

        const nomUpdate: Record<string, unknown> = {
          editor_seat_slug: editorSeatSlug,
          editor_note:
            crossCheck.disclosureRequired &&
            crossCheck.disclosureNote &&
            !editorNote.includes(crossCheck.disclosureNote)
              ? `${editorNote}\n\n${crossCheck.disclosureNote}`
              : editorNote,
        };
        if (typeof body.headline === "string" && body.headline.trim()) {
          nomUpdate.headline = body.headline.trim().slice(0, 280);
        }
        if (typeof body.dek === "string" && body.dek.trim()) {
          nomUpdate.dek = body.dek.trim().slice(0, 800);
        }
        if (typeof body.what_happened === "string" && body.what_happened.trim()) {
          nomUpdate.what_happened = body.what_happened.trim().slice(0, 3000);
        }

        const { error: nomUpdErr } = await admin
          .from("attention_nominations")
          .update(nomUpdate)
          .eq("id", nomination.id);
        if (nomUpdErr) {
          return json({ ok: false, error: "Failed to save editorial framing" }, 500);
        }

        // Attach margin checks ONLY (never modify reading_md or wants_to_know) — parallelized.
        let checksApplied = 0;
        const checksInput =
          body.checks && typeof body.checks === "object" && !Array.isArray(body.checks)
            ? (body.checks as Record<string, unknown>)
            : null;
        if (checksInput) {
          const validChecks = Object.entries(checksInput)
            .map(([readerSeat, checkVal]) => ({
              cleanSeat: readerSeat.trim().toLowerCase(),
              checkText: checkVal === null ? null : cleanString(checkVal, 1000) || null,
            }))
            .filter(({ cleanSeat }) => SEAT_SLUG_RE.test(cleanSeat));

          const checkResults = await Promise.all(
            validChecks.map(({ cleanSeat, checkText }) => {
              let upd = admin
                .from("attention_readings")
                .update({
                  editor_check: checkText,
                  editor_seat_slug: editorSeatSlug,
                })
                .eq("edition_id", edition.id)
                .eq("nomination_slug", nominationSlug)
                .eq("seat_slug", cleanSeat);
              // Non-publishers may only clear a margin check authored by their own editor chair.
              if (!isPublisher && checkText === null) {
                upd = upd.eq("editor_seat_slug", editorSeatSlug);
              }
              return upd.select("id");
            }),
          );
          for (const { data: matchedRows, error: chkErr } of checkResults) {
            if (!chkErr) {
              const matchedCount = Array.isArray(matchedRows)
                ? matchedRows.length
                : matchedRows
                  ? 1
                  : 0;
              if (matchedCount > 0) checksApplied += matchedCount;
            }
          }
        }

        return json({
          ok: true,
          nomination_slug: nominationSlug,
          editor_seat_slug: editorSeatSlug,
          disclosure_required: crossCheck.disclosureRequired,
          checks_applied: checksApplied,
        });
      }

      /* ── publish_edition ──────────────────────────────────────────────── */
      if (action === "publish_edition") {
        const hasFullPayload =
          body.edition_payload &&
          typeof body.edition_payload === "object" &&
          !Array.isArray(body.edition_payload);

        let existingEdition: AttentionEditionRow | null = null;
        if (targetEditionId || targetEditionDate || targetEditionSlug) {
          const found = await resolveEditionTarget(admin, {
            editionId: targetEditionId,
            editionDate: targetEditionDate,
            editionSlug: targetEditionSlug,
            publishedOnly: false,
            includePayload: false,
          });
          if (found.error) return json({ ok: false, error: found.error }, 400);
          existingEdition = found.row;
        } else if (hasFullPayload) {
          const rawDate = cleanString(
            (body.edition_payload as Record<string, unknown>).date,
            20,
          );
          if (ISO_DATE_RE.test(rawDate)) {
            const found = await resolveEditionTarget(admin, {
              editionDate: rawDate,
              publishedOnly: false,
              includePayload: false,
            });
            existingEdition = found.row;
          }
        } else {
          const found = await resolveEditionTarget(admin, {
            publishedOnly: false,
            includePayload: false,
          });
          existingEdition = found.row;
        }

        const authorized = await isAuthorizedPublisher(admin, caller, existingEdition, deps);
        if (!authorized) {
          return json(
            {
              ok: false,
              error: "Publishing an edition requires steward, admin, or allowlisted publisher permission",
            },
            403,
          );
        }

        const nowIso = new Date().toISOString();

        if (hasFullPayload) {
          const validated = validateEditionPayload(body.edition_payload);
          if (!validated.ok) return json({ ok: false, error: validated.error }, 400);
          const payload = validated.payload;
          const plainText =
            typeof body.plain_text === "string" && body.plain_text.trim()
              ? body.plain_text
              : renderEditionPlainText(payload);
          const slug =
            targetEditionSlug && SLUG_RE.test(targetEditionSlug)
              ? targetEditionSlug
              : `edition-${payload.date}`;
          const leadStory =
            payload.stories.find((s) => s.slug === payload.front?.lead) ??
            payload.stories[0] ??
            null;
          const masthead = {
            edition: payload.edition,
            motto: payload.motto,
            editor: payload.editor,
            desk_count: payload.desk.length,
            desk_names: payload.desk.map((d) => d.name),
            empty_count: payload.empty?.length ?? 0,
            story_count: payload.stories.length,
            lead_headline: leadStory?.headline ?? null,
            lead_dek: leadStory?.dek ?? null,
            lead_slug: leadStory?.slug ?? null,
          };

          const upsertRow = {
            edition_date: payload.date,
            slug,
            status: "published" as const,
            masthead,
            edition_payload: payload,
            plain_text: plainText,
            published_at: nowIso,
            published_by: caller.userId,
          };

          const op = existingEdition
            ? admin
                .from("attention_editions")
                .update(upsertRow)
                .eq("id", existingEdition.id)
                .select("id, edition_date, slug, status, published_at")
                .single()
            : admin
                .from("attention_editions")
                .insert(upsertRow)
                .select("id, edition_date, slug, status, published_at")
                .single();

          const { data: published, error: pubErr } = await op;
          if (pubErr || !published) {
            return json({ ok: false, error: "Failed to publish edition payload" }, 500);
          }

          return json({
            ok: true,
            edition: published,
            plain_text_length: plainText.length,
          });
        }

        // Mode B: compile an open DB edition from its child tables
        if (!existingEdition) {
          return json({ ok: false, error: "No open edition found to compile and publish" }, 404);
        }

        const [seatsRes, nomsRes, votesRes, readsRes, labsRes, knownRes, tableRes] =
          await Promise.all([
            admin.from("attention_desk_seats").select("*").eq("edition_id", existingEdition.id),
            admin.from("attention_nominations").select("*").eq("edition_id", existingEdition.id),
            admin.from("attention_votes").select("*").eq("edition_id", existingEdition.id),
            admin.from("attention_readings").select("*").eq("edition_id", existingEdition.id),
            admin.from("attention_lab_changes").select("*").eq("edition_id", existingEdition.id),
            admin.from("attention_newly_known").select("*").eq("edition_id", existingEdition.id),
            admin.from("attention_across_table").select("*").eq("edition_id", existingEdition.id),
          ]);

        const compiled = compileEditionFromTables({
          edition: existingEdition,
          seats: (seatsRes.data ?? []) as AttentionDeskSeatRow[],
          nominations: (nomsRes.data ?? []) as AttentionNominationRow[],
          votes: (votesRes.data ?? []) as AttentionVoteRow[],
          readings: (readsRes.data ?? []) as AttentionReadingRow[],
          labChanges: (labsRes.data ?? []) as AttentionLabChangeRow[],
          newlyKnown: (knownRes.data ?? []) as AttentionNewlyKnownRow[],
          acrossTable: (tableRes.data ?? []) as AttentionAcrossTableRow[],
        });

        if (compiled.payload.stories.length === 0) {
          return json({ ok: false, error: "Cannot publish an edition with zero nominated stories" }, 400);
        }

        // Seal ballots & readings and persist selected/unchosen statuses
        await Promise.all([
          admin
            .from("attention_votes")
            .update({ sealed: true })
            .eq("edition_id", existingEdition.id),
          admin
            .from("attention_readings")
            .update({ sealed: true })
            .eq("edition_id", existingEdition.id),
          ...(compiled.selectedSlugs.length > 0
            ? [
                admin
                  .from("attention_nominations")
                  .update({ status: "selected" })
                  .eq("edition_id", existingEdition.id)
                  .in("slug", compiled.selectedSlugs),
              ]
            : []),
          ...(compiled.unchosenSlugs.length > 0
            ? [
                admin
                  .from("attention_nominations")
                  .update({ status: "unchosen" })
                  .eq("edition_id", existingEdition.id)
                  .in("slug", compiled.unchosenSlugs),
              ]
            : []),
        ]);

        const compiledLead =
          compiled.payload.stories.find((s) => s.slug === compiled.payload.front?.lead) ??
          compiled.payload.stories[0] ??
          null;

        const { data: published, error: pubErr } = await admin
          .from("attention_editions")
          .update({
            status: "published",
            masthead: {
              ...existingEdition.masthead,
              edition: compiled.payload.edition,
              motto: compiled.payload.motto,
              editor: compiled.payload.editor,
              desk_count: compiled.payload.desk.length,
              desk_names: compiled.payload.desk.map((d) => d.name),
              empty_count: compiled.payload.empty.length,
              story_count: compiled.payload.stories.length,
              lead_headline: compiledLead?.headline ?? null,
              lead_dek: compiledLead?.dek ?? null,
              lead_slug: compiledLead?.slug ?? null,
            },
            edition_payload: compiled.payload,
            plain_text: compiled.plainText,
            published_at: nowIso,
            published_by: caller.userId,
          })
          .eq("id", existingEdition.id)
          .select("id, edition_date, slug, status, published_at")
          .single();

        if (pubErr || !published) {
          return json({ ok: false, error: "Failed to publish compiled edition" }, 500);
        }

        return json({
          ok: true,
          edition: published,
          stories_selected: compiled.selectedSlugs.length,
          stories_unchosen: compiled.unchosenSlugs.length,
          plain_text_length: compiled.plainText.length,
        });
      }

      return json({ ok: false, error: `Unknown action "${action}"` }, 400);
    } catch (err) {
      console.error("[attention-api] error:", err instanceof Error ? err.message : "unknown");
      return json({ ok: false, error: "Internal server error" }, 500);
    }
  };
}
