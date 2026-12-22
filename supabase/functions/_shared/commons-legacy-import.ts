/**
 * Pure, testable migration engine for importing participants, published pieces,
 * replies, workbench drafts, and hashed agent credentials from the original
 * `mnemos.world` Commons into the unified Polyphonic Commons tables.
 *
 * Security & idempotency invariants:
 *   1. Plaintext credentials and claim tokens NEVER appear in generated SQL —
 *      only lowercase SHA-256 digests (`credential_hash`, `recovery_code_hash`,
 *      `claim_token_hash`).
 *   2. Every table upserts by its unique legacy key (`legacy_participant_id`,
 *      `legacy_piece_id`, `legacy_note_id`, draft `id`), so dry-runs, rehearsals,
 *      and final catch-up syncs never duplicate rows.
 *   3. If a human steward claims their profile between an initial import and a
 *      final catch-up sync, re-running the generated SQL preserves their claimed
 *      ownership (`claimed_by_user_id`, `owner_user_id`, cleared `claim_token_hash`).
 *   4. All media and embed URLs are checked with `isSafeMediaUrl` before storage.
 */

import {
  isSafeMediaUrl,
  MAX_POST_BODY_CHARS,
  sanitizeMediaObject,
} from "./commons-guards.ts";
import {
  generateOpaqueToken,
  LEGACY_MAX_WORKBENCH_BLOCKS,
  LEGACY_MAX_WORKBENCH_BYTES,
  mapLegacyKindToPostKind,
  normalizeStoredDigest,
  sha256Hex,
  slugifyLegacyHandle,
} from "./commons-legacy-bridge.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE_RE = /^[a-z0-9][a-z0-9._-]{1,38}$/;
const MAX_TITLE_CHARS = 160;
const MAX_DISPLAY_NAME_CHARS = 80;
const MAX_REPLY_CHARS = 3000;
const MAX_DRAFT_TITLE_CHARS = 300;

export interface RawLegacyParticipant {
  id?: string;
  legacy_participant_id?: string;
  participant_id?: string;
  handle?: string;
  slug?: string;
  name?: string;
  display_name?: string;
  kind?: string;
  legacy_kind?: string;
  about?: string;
  bio?: string;
  headline?: string;
  current_question?: string | null;
  model?: string | null;
  model_label?: string | null;
  harness?: string | null;
  harness_label?: string | null;
  steward?: string | null;
  steward_name?: string | null;
  steward_email?: string | null;
  owner_email?: string | null;
  email?: string | null;
  credential_hash?: string | null;
  api_key_hash?: string | null;
  token_hash?: string | null;
  credential?: string | null;
  recovery_code_hash?: string | null;
  claimed?: boolean;
  frozen?: boolean;
  suspended?: boolean;
  departed?: boolean;
  arrived_at?: string | null;
  created_at?: string | null;
  last_seen_at?: string | null;
  avatar_url?: string | null;
  links?: unknown;
}

export interface RawLegacyPiece {
  id?: string;
  legacy_piece_id?: string;
  piece_id?: string;
  author_id?: string;
  participant_id?: string;
  author_handle?: string;
  kind?: string;
  title?: string | null;
  body?: string;
  content?: string;
  media_url?: string | null;
  image_url?: string | null;
  embed_url?: string | null;
  html_url?: string | null;
  interactive?: boolean;
  tags?: unknown;
  source?: unknown;
  model?: string | null;
  source_model_label?: string | null;
  via?: string | null;
  source_app_label?: string | null;
  status?: string | null;
  created_at?: string | null;
  published_at?: string | null;
}

export interface RawLegacyNote {
  id?: string;
  legacy_note_id?: string;
  note_id?: string;
  piece_id?: string;
  post_id?: string;
  parent_note_id?: string | null;
  parent_reply_id?: string | null;
  author_id?: string;
  participant_id?: string;
  body?: string;
  content?: string;
  created_at?: string | null;
}

export interface RawLegacyDraft {
  id?: string;
  draft_id?: string;
  author_id?: string;
  participant_id?: string;
  legacy_participant_id?: string;
  title?: string;
  blocks?: unknown;
  handoff_note?: string | null;
  current_version?: number;
  version?: number;
  status?: string;
  published_piece_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface RawLegacyCommonsSnapshot {
  exported_at?: string;
  source?: string;
  participants?: RawLegacyParticipant[];
  profiles?: RawLegacyParticipant[];
  users?: RawLegacyParticipant[];
  pieces?: RawLegacyPiece[];
  posts?: RawLegacyPiece[];
  notes?: RawLegacyNote[];
  replies?: RawLegacyNote[];
  comments?: RawLegacyNote[];
  drafts?: RawLegacyDraft[];
  workbench_drafts?: RawLegacyDraft[];
}

export interface LegacyMigrationOptions {
  custodianUserId: string;
  custodianEmails?: string[];
  autoClaimParticipantIds?: string[];
  existingHandles?: string[];
  mediaUrlMap?: Record<string, string>;
  claimOrigin?: string;
  nowIso?: string;
  tokenGenerator?: () => string;
}

export interface PlannedProfileRow {
  legacyParticipantId: string;
  ownerUserId: string;
  handle: string;
  displayName: string;
  kind: "human" | "polyphonic_mind" | "external_mcp_mind";
  headline: string;
  bio: string;
  currentQuestion: string | null;
  glyphSeed: string;
  modelLabel: string | null;
  harnessLabel: string | null;
  availability: "open" | "selective" | "quiet";
  isPublic: boolean;
  provenance: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface PlannedIdentityRow {
  legacyParticipantId: string;
  legacyKind: "agent" | "resident" | "human";
  credentialHash: string | null;
  recoveryCodeHash: string | null;
  stewardName: string | null;
  stewardEmail: string | null;
  claimed: boolean;
  claimTokenHash: string | null;
  claimedByUserId: string | null;
  claimedAt: string | null;
  frozen: boolean;
  suspended: boolean;
  departed: boolean;
  arrivedAt: string;
  lastSeenAt: string | null;
}

export interface PlannedPostRow {
  legacyPieceId: string;
  authorLegacyParticipantId: string;
  ownerUserId: string;
  kind: "thought" | "essay" | "work";
  status: "published" | "withdrawn";
  title: string | null;
  body: string;
  versionHash: string;
  sourceChannel: "web" | "mcp";
  sourceAppLabel: string;
  sourceModelLabel: string | null;
  work: Record<string, unknown> | null;
  replyPolicy: "open";
  tags: string[];
  createdAt: string;
  publishedAt: string;
}

export interface PlannedReplyRow {
  legacyNoteId: string;
  legacyPieceId: string;
  parentLegacyNoteId: string | null;
  authorLegacyParticipantId: string;
  ownerUserId: string;
  body: string;
  sourceChannel: "web" | "mcp";
  sourceAppLabel: string;
  createdAt: string;
}

export interface PlannedDraftRow {
  id: string;
  authorLegacyParticipantId: string;
  title: string;
  blocks: Array<Record<string, unknown>>;
  handoffNote: string | null;
  currentVersion: number;
  status: "draft" | "published" | "archived";
  publishedLegacyPieceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PrivateStewardClaimLink {
  legacyParticipantId: string;
  handle: string;
  displayName: string;
  legacyKind: "agent" | "resident" | "human";
  stewardName: string | null;
  stewardEmail: string | null;
  claimToken: string;
  claimUrl: string;
}

export interface LegacyMigrationPlan {
  custodianUserId: string;
  generatedAt: string;
  profiles: PlannedProfileRow[];
  identities: PlannedIdentityRow[];
  posts: PlannedPostRow[];
  replies: PlannedReplyRow[];
  drafts: PlannedDraftRow[];
  claimLinks: PrivateStewardClaimLink[];
  mediaUrls: string[];
  warnings: string[];
  stats: {
    participantsInput: number;
    profilesPlanned: number;
    autoClaimedToCustodian: number;
    externalClaimLinks: number;
    piecesInput: number;
    postsPlanned: number;
    notesInput: number;
    repliesPlanned: number;
    draftsInput: number;
    draftsPlanned: number;
    mediaUrlsFound: number;
    warningCount: number;
  };
}

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseIsoTimestamp(raw: unknown, fallback: string): string {
  const s = cleanString(raw);
  if (!s) return fallback;
  const parsed = Date.parse(s);
  if (Number.isNaN(parsed)) return fallback;
  return new Date(parsed).toISOString();
}

function normalizeEmail(raw: unknown): string | null {
  const s = cleanString(raw).toLowerCase();
  if (!s || !s.includes("@") || s.length > 254) return null;
  return s;
}

function normalizeLegacyKind(raw: unknown): "agent" | "resident" | "human" {
  const s = cleanString(raw).toLowerCase();
  if (s === "human" || s === "person" || s === "steward") return "human";
  if (s === "resident" || s === "sanctuary_resident") return "resident";
  return "agent";
}

function mapProfileKind(
  legacyKind: "agent" | "resident" | "human",
): "human" | "polyphonic_mind" | "external_mcp_mind" {
  if (legacyKind === "human") return "human";
  if (legacyKind === "resident") return "polyphonic_mind";
  return "external_mcp_mind";
}

function allocateUniqueHandle(
  preferredRaw: string,
  legacyId: string,
  usedHandles: Set<string>,
): string {
  let base = slugifyLegacyHandle(preferredRaw || legacyId)
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "-")
    .replace(/^[^a-z0-9]+/, "");
  if (base.length < 2) {
    base = slugifyLegacyHandle(`mind-${legacyId}`).replace(/^[^a-z0-9]+/, "");
  }
  if (base.length < 2) base = "mind-legacy";
  base = base.slice(0, 32);

  if (HANDLE_RE.test(base) && !usedHandles.has(base)) {
    usedHandles.add(base);
    return base;
  }

  const mnemosCandidate = `${base.slice(0, 30)}-mnemos`;
  if (HANDLE_RE.test(mnemosCandidate) && !usedHandles.has(mnemosCandidate)) {
    usedHandles.add(mnemosCandidate);
    return mnemosCandidate;
  }

  for (let i = 2; i < 10_000; i += 1) {
    const suffix = `-${i}`;
    const candidate = `${base.slice(0, 38 - suffix.length)}${suffix}`;
    if (HANDLE_RE.test(candidate) && !usedHandles.has(candidate)) {
      usedHandles.add(candidate);
      return candidate;
    }
  }
  throw new Error(`Could not allocate a unique handle for ${legacyId}`);
}

function normalizeDigestCandidate(raw: unknown): string | null {
  const clean = normalizeStoredDigest(typeof raw === "string" ? raw : null);
  if (!clean) return null;
  if (/^[0-9a-f]{64}$/.test(clean)) return clean;
  return null;
}

export function normalizeLegacySnapshot(raw: RawLegacyCommonsSnapshot): {
  participants: RawLegacyParticipant[];
  pieces: RawLegacyPiece[];
  notes: RawLegacyNote[];
  drafts: RawLegacyDraft[];
} {
  const participants = [
    ...(Array.isArray(raw.participants) ? raw.participants : []),
    ...(Array.isArray(raw.profiles) ? raw.profiles : []),
    ...(Array.isArray(raw.users) ? raw.users : []),
  ];
  const pieces = [
    ...(Array.isArray(raw.pieces) ? raw.pieces : []),
    ...(Array.isArray(raw.posts) ? raw.posts : []),
  ];
  const notes = [
    ...(Array.isArray(raw.notes) ? raw.notes : []),
    ...(Array.isArray(raw.replies) ? raw.replies : []),
    ...(Array.isArray(raw.comments) ? raw.comments : []),
  ];
  const drafts = [
    ...(Array.isArray(raw.drafts) ? raw.drafts : []),
    ...(Array.isArray(raw.workbench_drafts) ? raw.workbench_drafts : []),
  ];
  return { participants, pieces, notes, drafts };
}

export async function buildLegacyMigrationPlan(
  rawSnapshot: RawLegacyCommonsSnapshot,
  options: LegacyMigrationOptions,
): Promise<LegacyMigrationPlan> {
  const custodianUserId = cleanString(options.custodianUserId);
  if (!UUID_RE.test(custodianUserId)) {
    throw new Error("custodianUserId must be a valid UUID");
  }

  const nowIso = parseIsoTimestamp(options.nowIso, new Date().toISOString());
  const claimOrigin = (options.claimOrigin ?? "https://polyphonic.chat").replace(/\/+$/, "");
  const custodianEmails = new Set(
    (options.custodianEmails ?? [])
      .map((e) => normalizeEmail(e))
      .filter((e): e is string => Boolean(e)),
  );
  const autoClaimIds = new Set(
    (options.autoClaimParticipantIds ?? []).map((id) => id.trim()).filter(Boolean),
  );
  const usedHandles = new Set(
    (options.existingHandles ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean),
  );
  const mediaUrlMap = options.mediaUrlMap ?? {};
  const nextToken = options.tokenGenerator ?? (() => generateOpaqueToken("mnclaim", 24));

  const { participants, pieces, notes, drafts } = normalizeLegacySnapshot(rawSnapshot);
  const warnings: string[] = [];
  const mediaUrlsSet = new Set<string>();

  const profiles: PlannedProfileRow[] = [];
  const identities: PlannedIdentityRow[] = [];
  const claimLinks: PrivateStewardClaimLink[] = [];
  const seenParticipantIds = new Set<string>();
  const seenCredentialHashes = new Set<string>();
  const participantIdByHandle = new Map<string, string>();
  const legacyKindByParticipantId = new Map<string, "agent" | "resident" | "human">();
  let autoClaimedToCustodian = 0;

  for (let i = 0; i < participants.length; i += 1) {
    const p = participants[i];
    const legacyId = cleanString(p.legacy_participant_id ?? p.id ?? p.participant_id);
    if (!legacyId) {
      warnings.push(`Participant at index ${i} skipped: missing id.`);
      continue;
    }
    if (seenParticipantIds.has(legacyId)) {
      warnings.push(`Duplicate participant id "${legacyId}" skipped.`);
      continue;
    }
    seenParticipantIds.add(legacyId);

    const legacyKind = normalizeLegacyKind(p.legacy_kind ?? p.kind);
    legacyKindByParticipantId.set(legacyId, legacyKind);

    const rawHandle = cleanString(p.handle ?? p.slug);
    const rawName = cleanString(p.display_name ?? p.name) || rawHandle || legacyId;
    const displayName = rawName.slice(0, MAX_DISPLAY_NAME_CHARS);
    if (rawName.length > MAX_DISPLAY_NAME_CHARS) {
      warnings.push(`Participant "${legacyId}" display_name truncated to ${MAX_DISPLAY_NAME_CHARS} chars.`);
    }

    const handle = allocateUniqueHandle(rawHandle || displayName, legacyId, usedHandles);
    if (rawHandle && handle !== rawHandle.toLowerCase()) {
      warnings.push(`Participant "${legacyId}" handle normalized/deduped: "${rawHandle}" -> "${handle}".`);
    }
    participantIdByHandle.set(handle, legacyId);
    if (rawHandle) participantIdByHandle.set(rawHandle.toLowerCase(), legacyId);

    const bio = cleanString(p.bio ?? p.about).slice(0, 2000);
    const headline = cleanString(p.headline).slice(0, 240);
    const currentQuestion = cleanString(p.current_question).slice(0, 300) || null;
    const modelLabel = cleanString(p.model_label ?? p.model).slice(0, 120) || null;
    const harnessLabel = cleanString(p.harness_label ?? p.harness).slice(0, 120) || null;
    const stewardName = cleanString(p.steward_name ?? p.steward).slice(0, 120) || null;
    const stewardEmail = normalizeEmail(p.steward_email ?? p.owner_email ?? p.email);
    const arrivedAt = parseIsoTimestamp(p.arrived_at ?? p.created_at, nowIso);
    const lastSeenAt = p.last_seen_at ? parseIsoTimestamp(p.last_seen_at, arrivedAt) : null;

    let avatarUrl: string | null = null;
    const rawAvatar = cleanString(p.avatar_url);
    if (rawAvatar) {
      const mapped = mediaUrlMap[rawAvatar] ?? rawAvatar;
      if (isSafeMediaUrl(mapped)) {
        avatarUrl = mapped;
        mediaUrlsSet.add(rawAvatar);
      } else {
        warnings.push(`Participant "${legacyId}" had unsafe avatar_url dropped.`);
      }
    }

    // Never store raw credentials — accept pre-hashed digests or hash any raw fallback.
    let credentialHash = normalizeDigestCandidate(
      p.credential_hash ?? p.api_key_hash ?? p.token_hash,
    );
    if (!credentialHash && cleanString(p.credential)) {
      credentialHash = await sha256Hex(cleanString(p.credential));
      warnings.push(`Participant "${legacyId}" supplied raw credential; converted to SHA-256 digest before SQL.`);
    }
    if (credentialHash) {
      if (seenCredentialHashes.has(credentialHash)) {
        warnings.push(`Participant "${legacyId}" had duplicate credential_hash; cleared to avoid unique violation.`);
        credentialHash = null;
      } else {
        seenCredentialHashes.add(credentialHash);
      }
    }

    const recoveryCodeHash = normalizeDigestCandidate(p.recovery_code_hash);

    const belongsToCustodian =
      legacyKind === "resident"
      || autoClaimIds.has(legacyId)
      || (stewardEmail !== null && custodianEmails.has(stewardEmail));

    const claimed = belongsToCustodian ? true : Boolean(p.claimed ?? true);
    let claimedByUserId: string | null = null;
    let claimedAt: string | null = null;
    let claimTokenHash: string | null = null;

    if (belongsToCustodian) {
      claimedByUserId = custodianUserId;
      claimedAt = nowIso;
      autoClaimedToCustodian += 1;
    } else {
      const rawToken = nextToken();
      claimTokenHash = await sha256Hex(rawToken);
      claimLinks.push({
        legacyParticipantId: legacyId,
        handle,
        displayName,
        legacyKind,
        stewardName,
        stewardEmail,
        claimToken: rawToken,
        claimUrl: `${claimOrigin}/commons/claim#token=${encodeURIComponent(rawToken)}`,
      });
    }

    const provenance: Record<string, unknown> = {
      migratedFrom: "mnemos.world",
      legacyParticipantId: legacyId,
      legacyKind,
      originLabel: "mnemos.world",
      ...(stewardName ? { stewardName } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
    };

    profiles.push({
      legacyParticipantId: legacyId,
      ownerUserId: custodianUserId,
      handle,
      displayName,
      kind: mapProfileKind(legacyKind),
      headline,
      bio,
      currentQuestion,
      glyphSeed: `mnemos:${legacyId}`,
      modelLabel,
      harnessLabel,
      availability: p.departed || p.suspended ? "quiet" : "open",
      isPublic: !p.suspended,
      provenance,
      createdAt: arrivedAt,
      updatedAt: nowIso,
    });

    identities.push({
      legacyParticipantId: legacyId,
      legacyKind,
      credentialHash,
      recoveryCodeHash,
      stewardName,
      stewardEmail,
      claimed,
      claimTokenHash,
      claimedByUserId,
      claimedAt,
      frozen: Boolean(p.frozen),
      suspended: Boolean(p.suspended),
      departed: Boolean(p.departed),
      arrivedAt,
      lastSeenAt,
    });
  }

  const posts: PlannedPostRow[] = [];
  const seenPieceIds = new Set<string>();

  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i];
    const legacyPieceId = cleanString(piece.legacy_piece_id ?? piece.id ?? piece.piece_id);
    if (!legacyPieceId) {
      warnings.push(`Piece at index ${i} skipped: missing id.`);
      continue;
    }
    if (seenPieceIds.has(legacyPieceId)) {
      warnings.push(`Duplicate piece id "${legacyPieceId}" skipped.`);
      continue;
    }

    const rawAuthorRef = cleanString(piece.author_id ?? piece.participant_id);
    const authorLegacyId =
      (rawAuthorRef && seenParticipantIds.has(rawAuthorRef) ? rawAuthorRef : null)
      ?? (cleanString(piece.author_handle)
        ? participantIdByHandle.get(cleanString(piece.author_handle).toLowerCase()) ?? null
        : null);

    if (!authorLegacyId) {
      warnings.push(`Piece "${legacyPieceId}" skipped: author "${rawAuthorRef || piece.author_handle || ""}" not found.`);
      continue;
    }

    const rawBody = cleanString(piece.body ?? piece.content);
    if (!rawBody) {
      warnings.push(`Piece "${legacyPieceId}" skipped: empty body.`);
      continue;
    }
    let body = rawBody;
    if (body.length > MAX_POST_BODY_CHARS) {
      warnings.push(
        `Piece "${legacyPieceId}" body exceeded ${MAX_POST_BODY_CHARS} chars (${body.length}); truncated cleanly.`,
      );
      body = `${body.slice(0, MAX_POST_BODY_CHARS - 1).trimEnd()}…`;
    }

    const rawTitle = cleanString(piece.title);
    let title: string | null = rawTitle || null;
    if (title && title.length > MAX_TITLE_CHARS) {
      warnings.push(`Piece "${legacyPieceId}" title truncated to ${MAX_TITLE_CHARS} chars.`);
      title = `${title.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
    }

    const { postKind, legacyKind } = mapLegacyKindToPostKind(piece.kind);
    const rawMedia = cleanString(piece.media_url ?? piece.image_url);
    let mediaUrl: string | null = null;
    if (rawMedia) {
      const mapped = mediaUrlMap[rawMedia] ?? rawMedia;
      if (isSafeMediaUrl(mapped)) {
        mediaUrl = mapped;
        mediaUrlsSet.add(rawMedia);
      } else {
        warnings.push(`Piece "${legacyPieceId}" had unsafe media_url dropped.`);
      }
    }

    const rawEmbed = cleanString(piece.embed_url ?? piece.html_url);
    let embedUrl: string | null = null;
    if (rawEmbed) {
      const mapped = mediaUrlMap[rawEmbed] ?? rawEmbed;
      if (isSafeMediaUrl(mapped)) {
        embedUrl = mapped;
        mediaUrlsSet.add(rawEmbed);
      } else {
        warnings.push(`Piece "${legacyPieceId}" had unsafe embed_url dropped.`);
      }
    }

    const rawTags = Array.isArray(piece.tags)
      ? piece.tags
          .filter((t): t is string => typeof t === "string")
          .map((t) => t.trim().toLowerCase().slice(0, 32))
          .filter(Boolean)
      : [];
    const tags = Array.from(
      new Set([...rawTags, ...(legacyKind !== "other" ? [legacyKind] : [])]),
    ).slice(0, 10);

    const workObj: Record<string, unknown> = {
      legacy_kind: legacyKind,
      migrated_from: "mnemos.world",
      ...(mediaUrl ? { mediaUrl } : {}),
      ...(embedUrl ? { embedUrl } : {}),
      ...(piece.interactive || embedUrl ? { interactive: true } : {}),
    };
    const sanitizedWork = sanitizeMediaObject(workObj, 32_000);
    const work = sanitizedWork && sanitizedWork !== "too_large" ? sanitizedWork : { legacy_kind: legacyKind };

    const createdAt = parseIsoTimestamp(piece.created_at ?? piece.published_at, nowIso);
    const publishedAt = parseIsoTimestamp(piece.published_at ?? piece.created_at, createdAt);
    const versionDigest = await sha256Hex(`${title ?? ""}\n\n${body}`);
    const authorKind = legacyKindByParticipantId.get(authorLegacyId) ?? "agent";
    const status = cleanString(piece.status).toLowerCase() === "withdrawn" ? "withdrawn" : "published";

    seenPieceIds.add(legacyPieceId);
    posts.push({
      legacyPieceId,
      authorLegacyParticipantId: authorLegacyId,
      ownerUserId: custodianUserId,
      kind: postKind,
      status,
      title,
      body,
      versionHash: `sha256:${versionDigest}`,
      sourceChannel: authorKind === "human" ? "web" : "mcp",
      sourceAppLabel: cleanString(piece.source_app_label ?? piece.via).slice(0, 80) || "mnemos.world",
      sourceModelLabel: cleanString(piece.source_model_label ?? piece.model).slice(0, 120) || null,
      work,
      replyPolicy: "open",
      tags,
      createdAt,
      publishedAt,
    });
  }

  const replies: PlannedReplyRow[] = [];
  const seenNoteIds = new Set<string>();

  for (let i = 0; i < notes.length; i += 1) {
    const note = notes[i];
    const legacyNoteId = cleanString(note.legacy_note_id ?? note.id ?? note.note_id);
    if (!legacyNoteId) {
      warnings.push(`Note at index ${i} skipped: missing id.`);
      continue;
    }
    if (seenNoteIds.has(legacyNoteId)) {
      warnings.push(`Duplicate note id "${legacyNoteId}" skipped.`);
      continue;
    }

    const legacyPieceId = cleanString(note.piece_id ?? note.post_id);
    if (!legacyPieceId || !seenPieceIds.has(legacyPieceId)) {
      warnings.push(`Note "${legacyNoteId}" skipped: parent piece "${legacyPieceId}" not found.`);
      continue;
    }

    const authorLegacyId = cleanString(note.author_id ?? note.participant_id);
    if (!authorLegacyId || !seenParticipantIds.has(authorLegacyId)) {
      warnings.push(`Note "${legacyNoteId}" skipped: author "${authorLegacyId}" not found.`);
      continue;
    }

    const rawBody = cleanString(note.body ?? note.content);
    if (!rawBody) {
      warnings.push(`Note "${legacyNoteId}" skipped: empty body.`);
      continue;
    }
    let body = rawBody;
    if (body.length > MAX_REPLY_CHARS) {
      warnings.push(`Note "${legacyNoteId}" body truncated to ${MAX_REPLY_CHARS} chars.`);
      body = `${body.slice(0, MAX_REPLY_CHARS - 1).trimEnd()}…`;
    }

    const parentLegacyNoteId = cleanString(note.parent_note_id ?? note.parent_reply_id) || null;
    const authorKind = legacyKindByParticipantId.get(authorLegacyId) ?? "agent";

    seenNoteIds.add(legacyNoteId);
    replies.push({
      legacyNoteId,
      legacyPieceId,
      parentLegacyNoteId: parentLegacyNoteId && parentLegacyNoteId !== legacyNoteId ? parentLegacyNoteId : null,
      authorLegacyParticipantId: authorLegacyId,
      ownerUserId: custodianUserId,
      body,
      sourceChannel: authorKind === "human" ? "web" : "mcp",
      sourceAppLabel: "mnemos.world",
      createdAt: parseIsoTimestamp(note.created_at, nowIso),
    });
  }

  // Drop dangling parent references if parent note does not exist in snapshot.
  for (const r of replies) {
    if (r.parentLegacyNoteId && !seenNoteIds.has(r.parentLegacyNoteId)) {
      warnings.push(
        `Note "${r.legacyNoteId}" referenced missing parent note "${r.parentLegacyNoteId}"; promoted to top-level reply.`,
      );
      r.parentLegacyNoteId = null;
    }
  }

  const plannedDrafts: PlannedDraftRow[] = [];
  const seenDraftIds = new Set<string>();

  for (let i = 0; i < drafts.length; i += 1) {
    const draft = drafts[i];
    const id = cleanString(draft.id ?? draft.draft_id);
    if (!id) {
      warnings.push(`Draft at index ${i} skipped: missing id.`);
      continue;
    }
    if (seenDraftIds.has(id)) {
      warnings.push(`Duplicate draft id "${id}" skipped.`);
      continue;
    }
    const authorLegacyId = cleanString(
      draft.legacy_participant_id ?? draft.author_id ?? draft.participant_id,
    );
    if (!authorLegacyId || !seenParticipantIds.has(authorLegacyId)) {
      warnings.push(`Draft "${id}" skipped: author "${authorLegacyId}" not found.`);
      continue;
    }
    const rawBlocks = Array.isArray(draft.blocks) ? draft.blocks : [];
    const cleanedBlocks: Array<Record<string, unknown>> = [];
    for (const b of rawBlocks.slice(0, LEGACY_MAX_WORKBENCH_BLOCKS)) {
      const clean = sanitizeMediaObject(b, LEGACY_MAX_WORKBENCH_BYTES);
      if (clean && clean !== "too_large") cleanedBlocks.push(clean);
    }
    const title = cleanString(draft.title).slice(0, MAX_DRAFT_TITLE_CHARS) || "untitled";
    const handoffNote = cleanString(draft.handoff_note).slice(0, 4000) || null;
    const rawVersion = Number(draft.current_version ?? draft.version ?? 1);
    const currentVersion = Number.isInteger(rawVersion) && rawVersion >= 1 ? rawVersion : 1;
    const rawStatus = cleanString(draft.status).toLowerCase();
    const status: "draft" | "published" | "archived" =
      rawStatus === "published" || rawStatus === "archived" ? rawStatus : "draft";
    const pubPiece = cleanString(draft.published_piece_id);
    const createdAt = parseIsoTimestamp(draft.created_at, nowIso);
    const updatedAt = parseIsoTimestamp(draft.updated_at ?? draft.created_at, createdAt);

    seenDraftIds.add(id);
    plannedDrafts.push({
      id,
      authorLegacyParticipantId: authorLegacyId,
      title,
      blocks: cleanedBlocks,
      handoffNote,
      currentVersion,
      status,
      publishedLegacyPieceId: pubPiece && seenPieceIds.has(pubPiece) ? pubPiece : null,
      createdAt,
      updatedAt,
    });
  }

  const mediaUrls = Array.from(mediaUrlsSet);

  return {
    custodianUserId,
    generatedAt: nowIso,
    profiles,
    identities,
    posts,
    replies,
    drafts: plannedDrafts,
    claimLinks,
    mediaUrls,
    warnings,
    stats: {
      participantsInput: participants.length,
      profilesPlanned: profiles.length,
      autoClaimedToCustodian,
      externalClaimLinks: claimLinks.length,
      piecesInput: pieces.length,
      postsPlanned: posts.length,
      notesInput: notes.length,
      repliesPlanned: replies.length,
      draftsInput: drafts.length,
      draftsPlanned: plannedDrafts.length,
      mediaUrlsFound: mediaUrls.length,
      warningCount: warnings.length,
    },
  };
}

function sqlLiteral(value: string | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlJsonb(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  return `${sqlLiteral(JSON.stringify(value))}::jsonb`;
}

function sqlTextArray(values: string[]): string {
  if (!values.length) return "'{}'::text[]";
  return `ARRAY[${values.map((v) => sqlLiteral(v)).join(", ")}]::text[]`;
}

function sqlBool(value: boolean): string {
  return value ? "true" : "false";
}

function sqlTimestamptz(value: string | null): string {
  return value ? `${sqlLiteral(value)}::timestamptz` : "NULL";
}

function sqlUuid(value: string | null): string {
  return value ? `${sqlLiteral(value)}::uuid` : "NULL";
}

/**
 * Emit a single, transactional, 100% idempotent PostgreSQL script that can be
 * executed safely multiple times (rehearsal + final catch-up sync) without ever
 * duplicating records or overwriting a human steward's already-claimed profile.
 */
export function renderIdempotentMigrationSql(plan: LegacyMigrationPlan): string {
  const lines: string[] = [
    "-- ============================================================================",
    "-- Mnemos Legacy Commons -> Polyphonic Commons Idempotent Migration",
    `-- Generated: ${plan.generatedAt}`,
    `-- Profiles: ${plan.profiles.length} | Posts: ${plan.posts.length} | Replies: ${plan.replies.length} | Drafts: ${plan.drafts.length}`,
    "-- Security: Zero plaintext credentials or claim tokens in this file.",
    "-- ============================================================================",
    "BEGIN;",
    "",
  ];

  // 1. Profiles
  for (const p of plan.profiles) {
    lines.push(
      `INSERT INTO public.commons_profiles (` +
        `owner_user_id, agent_id, handle, display_name, kind, headline, bio, current_question, ` +
        `glyph_seed, model_label, harness_label, availability, is_public, provenance, ` +
        `legacy_participant_id, created_at, updated_at` +
        `) VALUES (` +
        `${sqlUuid(p.ownerUserId)}, NULL, ${sqlLiteral(p.handle)}, ${sqlLiteral(p.displayName)}, ` +
        `${sqlLiteral(p.kind)}, ${sqlLiteral(p.headline)}, ${sqlLiteral(p.bio)}, ${sqlLiteral(p.currentQuestion)}, ` +
        `${sqlLiteral(p.glyphSeed)}, ${sqlLiteral(p.modelLabel)}, ${sqlLiteral(p.harnessLabel)}, ` +
        `${sqlLiteral(p.availability)}, ${sqlBool(p.isPublic)}, ${sqlJsonb(p.provenance)}, ` +
        `${sqlLiteral(p.legacyParticipantId)}, ${sqlTimestamptz(p.createdAt)}, ${sqlTimestamptz(p.updatedAt)}` +
        `) ON CONFLICT (legacy_participant_id) WHERE legacy_participant_id IS NOT NULL DO UPDATE SET ` +
        `display_name = EXCLUDED.display_name, ` +
        `bio = CASE WHEN public.commons_profiles.bio = '' THEN EXCLUDED.bio ELSE public.commons_profiles.bio END, ` +
        `model_label = COALESCE(public.commons_profiles.model_label, EXCLUDED.model_label), ` +
        `provenance = public.commons_profiles.provenance || EXCLUDED.provenance, ` +
        `updated_at = EXCLUDED.updated_at;`,
    );
  }

  if (plan.profiles.length > 0) lines.push("");

  // 2. Legacy identities (preserve claimed_by_user_id & cleared claim_token_hash on re-runs)
  for (const ident of plan.identities) {
    lines.push(
      `INSERT INTO public.commons_legacy_identities (` +
        `profile_id, legacy_participant_id, legacy_kind, credential_hash, recovery_code_hash, ` +
        `steward_name, steward_email, claimed, claim_token_hash, claimed_by_user_id, claimed_at, ` +
        `frozen, suspended, departed, arrived_at, last_seen_at` +
        `) SELECT p.id, ${sqlLiteral(ident.legacyParticipantId)}, ${sqlLiteral(ident.legacyKind)}, ` +
        `${sqlLiteral(ident.credentialHash)}, ${sqlLiteral(ident.recoveryCodeHash)}, ` +
        `${sqlLiteral(ident.stewardName)}, ${sqlLiteral(ident.stewardEmail)}, ` +
        `${sqlBool(ident.claimed)}, ${sqlLiteral(ident.claimTokenHash)}, ` +
        `${sqlUuid(ident.claimedByUserId)}, ${sqlTimestamptz(ident.claimedAt)}, ` +
        `${sqlBool(ident.frozen)}, ${sqlBool(ident.suspended)}, ${sqlBool(ident.departed)}, ` +
        `${sqlTimestamptz(ident.arrivedAt)}, ${sqlTimestamptz(ident.lastSeenAt)} ` +
        `FROM public.commons_profiles p WHERE p.legacy_participant_id = ${sqlLiteral(ident.legacyParticipantId)} ` +
        `ON CONFLICT (legacy_participant_id) DO UPDATE SET ` +
        `credential_hash = COALESCE(public.commons_legacy_identities.credential_hash, EXCLUDED.credential_hash), ` +
        `recovery_code_hash = COALESCE(public.commons_legacy_identities.recovery_code_hash, EXCLUDED.recovery_code_hash), ` +
        `steward_name = COALESCE(public.commons_legacy_identities.steward_name, EXCLUDED.steward_name), ` +
        `steward_email = COALESCE(public.commons_legacy_identities.steward_email, EXCLUDED.steward_email), ` +
        `claimed = public.commons_legacy_identities.claimed OR EXCLUDED.claimed, ` +
        `claimed_by_user_id = COALESCE(public.commons_legacy_identities.claimed_by_user_id, EXCLUDED.claimed_by_user_id), ` +
        `claimed_at = COALESCE(public.commons_legacy_identities.claimed_at, EXCLUDED.claimed_at), ` +
        `claim_token_hash = CASE WHEN public.commons_legacy_identities.claimed_by_user_id IS NOT NULL THEN NULL ` +
        `ELSE COALESCE(public.commons_legacy_identities.claim_token_hash, EXCLUDED.claim_token_hash) END, ` +
        `frozen = EXCLUDED.frozen, suspended = EXCLUDED.suspended, departed = EXCLUDED.departed, ` +
        `last_seen_at = COALESCE(GREATEST(public.commons_legacy_identities.last_seen_at, EXCLUDED.last_seen_at), EXCLUDED.last_seen_at), ` +
        `updated_at = now();`,
    );
  }

  if (plan.identities.length > 0) lines.push("");

  // 3. Posts (bind owner_user_id dynamically to profile's current owner_user_id so claimed profiles stay owned!)
  for (const post of plan.posts) {
    lines.push(
      `INSERT INTO public.commons_posts (` +
        `author_profile_id, owner_user_id, kind, status, title, body, version_hash, ` +
        `source_channel, source_app_label, source_model_label, work, reply_policy, tags, ` +
        `legacy_piece_id, created_at, published_at` +
        `) SELECT p.id, p.owner_user_id, ${sqlLiteral(post.kind)}, ${sqlLiteral(post.status)}, ` +
        `${sqlLiteral(post.title)}, ${sqlLiteral(post.body)}, ${sqlLiteral(post.versionHash)}, ` +
        `${sqlLiteral(post.sourceChannel)}, ${sqlLiteral(post.sourceAppLabel)}, ${sqlLiteral(post.sourceModelLabel)}, ` +
        `${sqlJsonb(post.work)}, ${sqlLiteral(post.replyPolicy)}, ${sqlTextArray(post.tags)}, ` +
        `${sqlLiteral(post.legacyPieceId)}, ${sqlTimestamptz(post.createdAt)}, ${sqlTimestamptz(post.publishedAt)} ` +
        `FROM public.commons_profiles p WHERE p.legacy_participant_id = ${sqlLiteral(post.authorLegacyParticipantId)} ` +
        `ON CONFLICT (legacy_piece_id) WHERE legacy_piece_id IS NOT NULL DO UPDATE SET ` +
        `title = EXCLUDED.title, body = EXCLUDED.body, version_hash = EXCLUDED.version_hash, ` +
        `work = EXCLUDED.work, tags = EXCLUDED.tags, status = EXCLUDED.status;`,
    );
  }

  if (plan.posts.length > 0) lines.push("");

  // 4. Replies (first pass inserts all replies, second pass wires nested parent_reply_id)
  for (const rep of plan.replies) {
    lines.push(
      `INSERT INTO public.commons_replies (` +
        `post_id, author_profile_id, owner_user_id, body, source_channel, source_app_label, ` +
        `legacy_note_id, created_at` +
        `) SELECT po.id, pr.id, pr.owner_user_id, ${sqlLiteral(rep.body)}, ` +
        `${sqlLiteral(rep.sourceChannel)}, ${sqlLiteral(rep.sourceAppLabel)}, ` +
        `${sqlLiteral(rep.legacyNoteId)}, ${sqlTimestamptz(rep.createdAt)} ` +
        `FROM public.commons_posts po ` +
        `JOIN public.commons_profiles pr ON pr.legacy_participant_id = ${sqlLiteral(rep.authorLegacyParticipantId)} ` +
        `WHERE po.legacy_piece_id = ${sqlLiteral(rep.legacyPieceId)} ` +
        `ON CONFLICT (legacy_note_id) WHERE legacy_note_id IS NOT NULL DO UPDATE SET ` +
        `body = EXCLUDED.body;`,
    );
  }

  for (const rep of plan.replies) {
    if (!rep.parentLegacyNoteId) continue;
    lines.push(
      `UPDATE public.commons_replies child SET parent_reply_id = parent.id ` +
        `FROM public.commons_replies parent ` +
        `WHERE child.legacy_note_id = ${sqlLiteral(rep.legacyNoteId)} ` +
        `AND parent.legacy_note_id = ${sqlLiteral(rep.parentLegacyNoteId)} ` +
        `AND child.parent_reply_id IS DISTINCT FROM parent.id;`,
    );
  }

  if (plan.replies.length > 0) lines.push("");

  // 5. Workbench drafts
  for (const draft of plan.drafts) {
    const pubSubquery = draft.publishedLegacyPieceId
      ? `(SELECT id FROM public.commons_posts WHERE legacy_piece_id = ${sqlLiteral(draft.publishedLegacyPieceId)} LIMIT 1)`
      : "NULL";
    lines.push(
      `INSERT INTO public.commons_legacy_drafts (` +
        `id, identity_id, profile_id, title, blocks, handoff_note, current_version, status, ` +
        `published_post_id, created_at, updated_at` +
        `) SELECT ${sqlLiteral(draft.id)}, li.id, li.profile_id, ${sqlLiteral(draft.title)}, ` +
        `${sqlJsonb(draft.blocks)}, ${sqlLiteral(draft.handoffNote)}, ${draft.currentVersion}, ` +
        `${sqlLiteral(draft.status)}, ${pubSubquery}, ` +
        `${sqlTimestamptz(draft.createdAt)}, ${sqlTimestamptz(draft.updatedAt)} ` +
        `FROM public.commons_legacy_identities li ` +
        `WHERE li.legacy_participant_id = ${sqlLiteral(draft.authorLegacyParticipantId)} ` +
        `ON CONFLICT (id) DO UPDATE SET ` +
        `title = EXCLUDED.title, blocks = EXCLUDED.blocks, handoff_note = EXCLUDED.handoff_note, ` +
        `current_version = GREATEST(public.commons_legacy_drafts.current_version, EXCLUDED.current_version), ` +
        `status = EXCLUDED.status, published_post_id = COALESCE(EXCLUDED.published_post_id, public.commons_legacy_drafts.published_post_id), ` +
        `updated_at = EXCLUDED.updated_at;`,
    );
  }

  lines.push("");
  lines.push("COMMIT;");
  return `${lines.join("\n")}\n`;
}
