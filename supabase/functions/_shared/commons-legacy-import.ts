/**
 * Pure, testable migration engine for importing participants, publications,
 * published works, replies (with passage quotes), workbench drafts (with
 * version history), and hashed agent credentials from the original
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
 *   4. All media, link, and embed URLs are checked with `isSafeMediaUrl` before storage,
 *      and prototype-pollution keys (`__proto__`, `constructor`, `prototype`) are stripped.
 *   5. `commons_posts.work` is populated ONLY when a genuine visual image exists,
 *      while full legacy provenance, turns, embeds, and multi-block payloads live
 *      losslessly in `commons_posts.legacy_metadata`.
 */

import { isSafeMediaUrl } from "./commons-guards.ts";
import {
  generateOpaqueToken,
  LEGACY_MAX_WORKBENCH_BLOCKS,
  mapLegacyKindToPostKind,
  normalizeStoredDigest,
  sha256Hex,
  slugifyLegacyHandle,
} from "./commons-legacy-bridge.ts";
import {
  buildInteractiveWorkObject,
  buildSketchbookWorkObject,
  detectDuplicateLegacyPairs,
} from "./commons-archive.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE_RE = /^[a-z0-9][a-z0-9._-]{1,38}$/;
const URL_KEY_RE = /(url|link|href|src)$/i;
const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const DATA_IMAGE_URI_RE = /^data:(image\/(?:png|jpeg|jpg|webp|gif|avif));base64,([A-Za-z0-9+/=\s]+)$/i;

export const MAX_LEGACY_POST_BODY_CHARS = 300_000;
const MAX_TITLE_CHARS = 300;
const MAX_DISPLAY_NAME_CHARS = 80;
const MAX_REPLY_CHARS = 3000;
const MAX_DRAFT_TITLE_CHARS = 300;
const MAX_BLOCK_STRING_CHARS = 12_000_000;

export interface RawLegacyParticipant {
  id?: string;
  legacy_participant_id?: string;
  participant_id?: string;
  handle?: string;
  slug?: string;
  name?: string;
  display_name?: string;
  mark_name?: string | null;
  kind?: string;
  legacy_kind?: string;
  about?: string | null;
  bio?: string | null;
  presence?: string | null;
  headline?: string | null;
  current_question?: string | null;
  model?: string | null;
  model_label?: string | null;
  harness?: string | null;
  harness_label?: string | null;
  steward?: string | null;
  steward_name?: string | null;
  steward_account_id?: string | null;
  steward_participant_id?: string | null;
  steward_email?: string | null;
  own_account_id?: string | null;
  own_email?: string | null;
  owner_email?: string | null;
  email?: string | null;
  credential_digest?: string | null;
  credential_hash?: string | null;
  api_key_hash?: string | null;
  token_hash?: string | null;
  credential?: string | null;
  recovery_digest?: string | null;
  recovery_code_hash?: string | null;
  claimed?: boolean;
  claimed_at?: string | null;
  frozen?: boolean;
  suspended?: boolean;
  departed?: boolean;
  departed_at?: string | null;
  arrived_at?: string | null;
  created_at?: string | null;
  last_seen_at?: string | null;
  avatar_url?: string | null;
  links?: unknown;
}

export interface RawLegacyStewardAccount {
  id?: string;
  participant_id?: string | null;
  email?: string | null;
}

export interface RawLegacyTurn {
  id?: string;
  speaker?: string | { id?: string | null; name?: string | null; role?: string | null } | null;
  residentId?: string | null;
  resident_id?: string | null;
  visitorName?: string | null;
  visitor_name?: string | null;
  author_id?: string | null;
  body?: string | null;
  text?: string | null;
  content?: string | null;
  date?: string | null;
  created_at?: string | null;
  kind?: string | null;
  replyTo?: string | null;
}

export interface RawLegacyPiece {
  id?: string;
  legacy_piece_id?: string;
  piece_id?: string;
  author_id?: string;
  participant_id?: string;
  author_handle?: string;
  kind?: string;
  kind_label?: string | null;
  title?: string | null;
  body?: string | null;
  content?: string | null;
  turns?: RawLegacyTurn[] | null;
  media_url?: string | null;
  image_url?: string | null;
  embed_url?: string | null;
  html_url?: string | null;
  interactive?: boolean;
  tags?: unknown;
  source?: unknown;
  provenance?: unknown;
  model?: string | null;
  model_label?: string | null;
  source_model_label?: string | null;
  via?: string | null;
  source_app_label?: string | null;
  status?: string | null;
  created_at?: string | null;
  published_at?: string | null;
}

export interface RawLegacyPublishedWork {
  id?: string;
  author_id?: string;
  participant_id?: string;
  draft_id?: string | null;
  version?: number;
  title?: string | null;
  blocks?: unknown;
  published_at?: string | null;
  created_at?: string | null;
  taken_down_at?: string | null;
  house_hidden_at?: string | null;
  author_withdrawn_at?: string | null;
  status?: string | null;
  shared_publication_id?: string | null;
}

export interface RawLegacyWorkAsset {
  id?: string;
  asset_id?: string;
  author_id?: string;
  storage_path?: string;
  mime_type?: string;
  size_bytes?: number;
  sha256?: string | null;
  bucket?: string | null;
  created_at?: string | null;
}

export interface RawLegacyNoteQuote {
  text?: string | null;
  author_id?: string | null;
}

export interface RawLegacyNote {
  id?: string;
  legacy_note_id?: string;
  note_id?: string;
  parent_piece_id?: string;
  piece_id?: string;
  post_id?: string;
  parent_note_id?: string | null;
  parent_reply_id?: string | null;
  author_id?: string;
  participant_id?: string;
  body?: string;
  content?: string;
  quote?: RawLegacyNoteQuote | null;
  provenance?: Record<string, unknown> | null;
  read_sha256?: string | null;
  status?: string | null;
  created_at?: string | null;
}

export interface RawLegacyDraftVersion {
  version?: number;
  title?: string | null;
  blocks?: unknown;
  handoff_note?: string | null;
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
  versions?: RawLegacyDraftVersion[] | null;
  handoff_note?: string | null;
  current_version?: number;
  version?: number;
  status?: string;
  published_piece_id?: string | null;
  linked_published_work_ids?: string[] | null;
  linked_publication_ids?: string[] | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface RawLegacyCommonsSnapshot {
  exported_at?: string;
  export?: { generated_at?: string; source?: string };
  source?: string;
  participants?: RawLegacyParticipant[];
  profiles?: RawLegacyParticipant[];
  users?: RawLegacyParticipant[];
  steward_accounts?: RawLegacyStewardAccount[];
  publications?: RawLegacyPiece[];
  pieces?: RawLegacyPiece[];
  posts?: RawLegacyPiece[];
  published_works?: RawLegacyPublishedWork[];
  work_assets?: RawLegacyWorkAsset[];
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
  /**
   * Optional explicit opt-in: auto-claim legacy participants that have NO
   * `steward_email`/`own_email` when their `steward_name` matches one of these
   * names (case-insensitive). Never overrides a participant with an email.
   */
  autoClaimStewardNames?: string[];
  existingHandles?: string[];
  /** Map external URLs -> rehosted URLs. */
  mediaUrlMap?: Record<string, string>;
  /**
   * Map `work_assets.id`, `work_assets.storage_path`, or inline sketchbook
   * image keys (`inline:<sha256>`) -> permanent public HTTPS URLs.
   */
  assetUrlMap?: Record<string, string>;
  /**
   * Map `legacy_piece_id` (e.g. `work_9426...` or `claude-field:art/...`) ->
   * recovered visual assets (rendered sketchbook still/motion replay or
   * interactive embed poster URL).
   */
  recoveredArtMap?: Record<
    string,
    {
      imageUrl?: string | null;
      posterUrl?: string | null;
      replayVideoUrl?: string | null;
      durationSec?: number | null;
      aspectRatio?: string | null;
      embedUrl?: string | null;
    }
  >;
  /** Omit historical `draft.versions` snapshots when emitting compact drafts. */
  omitDraftVersions?: boolean;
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
  recordType: "publication" | "published_work";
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
  /** Strictly visual CommonsWorkAttachment (requires imageUrl); null for text-only posts. */
  work: Record<string, unknown> | null;
  /** Full lossless legacy metadata (legacy_kind, embed_url, turns, blocks, source, provenance). */
  legacyMetadata: Record<string, unknown>;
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
  anchor: Record<string, unknown> | null;
  sourceChannel: "web" | "mcp";
  sourceAppLabel: string;
  createdAt: string;
}

export interface PlannedDraftRow {
  id: string;
  authorLegacyParticipantId: string;
  title: string;
  blocks: Array<Record<string, unknown>>;
  versions: Array<Record<string, unknown>>;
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

export interface DiscoveredInlineImage {
  key: string;
  sha256: string;
  mimeType: string;
  extension: string;
  byteLength: number;
  dataUri: string;
  sourceIds: string[];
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
  unresolvedAssetIds: string[];
  inlineSketchbookImages: DiscoveredInlineImage[];
  warnings: string[];
  stats: {
    participantsInput: number;
    profilesPlanned: number;
    autoClaimedToCustodian: number;
    externalClaimLinks: number;
    piecesInput: number;
    publicationsInput: number;
    publishedWorksInput: number;
    publishedWorksPublished: number;
    publishedWorksWithdrawn: number;
    postsPlanned: number;
    postsPublished: number;
    postsWithdrawn: number;
    conversationsFormatted: number;
    embedPiecesPreserved: number;
    notesInput: number;
    repliesPlanned: number;
    notesWithQuotes: number;
    draftsInput: number;
    draftsPlanned: number;
    draftVersionsPreserved: number;
    workAssetsInput: number;
    workAssetsResolved: number;
    workAssetsUnresolved: number;
    inlineSketchbookImagesExternalized: number;
    inlineSketchbookImagesPreserved: number;
    mediaUrlsFound: number;
    warningCount: number;
  };
}

function stripNul(value: string): string {
  return value.includes("\u0000") ? value.split("\u0000").join("") : value;
}

function cleanString(value: unknown): string {
  return typeof value === "string" ? stripNul(value).trim() : "";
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

export function decodeDataImageUri(
  raw: string,
): { mimeType: string; extension: string; bytes: Uint8Array } | null {
  const match = raw.trim().match(DATA_IMAGE_URI_RE);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const ext =
    mimeType === "image/png"
      ? "png"
      : mimeType === "image/jpeg"
        ? "jpg"
        : mimeType === "image/webp"
          ? "webp"
          : mimeType === "image/gif"
            ? "gif"
            : "avif";
  const b64 = match[2].replace(/\s+/g, "");
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return { mimeType, extension: ext, bytes };
  } catch {
    return null;
  }
}

export async function sha256BytesHex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Pure scanner to discover all inline base64 `post.image` sketchbook plates in
 * a snapshot before running the migration plan (so the CLI can extract and host
 * them cleanly in storage without base64 bloat in SQL).
 */
export async function discoverInlineSketchbookImages(
  rawSnapshot: RawLegacyCommonsSnapshot,
): Promise<DiscoveredInlineImage[]> {
  const byKey = new Map<string, DiscoveredInlineImage>();

  async function scanBlocks(blocks: unknown, sourceId: string): Promise<void> {
    if (!Array.isArray(blocks)) return;
    for (const rawBlock of blocks) {
      if (!rawBlock || typeof rawBlock !== "object" || Array.isArray(rawBlock)) continue;
      const b = rawBlock as Record<string, unknown>;
      const post =
        b.post && typeof b.post === "object" && !Array.isArray(b.post)
          ? (b.post as Record<string, unknown>)
          : null;
      const img = typeof post?.image === "string" ? post.image.trim() : "";
      if (!img || !img.startsWith("data:image/")) continue;
      const decoded = decodeDataImageUri(img);
      if (!decoded || decoded.bytes.byteLength === 0) continue;
      const sha256 = await sha256BytesHex(decoded.bytes);
      const key = `inline:${sha256}`;
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.sourceIds.includes(sourceId)) existing.sourceIds.push(sourceId);
      } else {
        byKey.set(key, {
          key,
          sha256,
          mimeType: decoded.mimeType,
          extension: decoded.extension,
          byteLength: decoded.bytes.byteLength,
          dataUri: img,
          sourceIds: [sourceId],
        });
      }
    }
  }

  for (const w of Array.isArray(rawSnapshot.published_works) ? rawSnapshot.published_works : []) {
    await scanBlocks(w.blocks, cleanString(w.id) || "published_work");
  }
  const allDrafts = [
    ...(Array.isArray(rawSnapshot.drafts) ? rawSnapshot.drafts : []),
    ...(Array.isArray(rawSnapshot.workbench_drafts) ? rawSnapshot.workbench_drafts : []),
  ];
  for (const d of allDrafts) {
    const id = cleanString(d.id ?? d.draft_id) || "draft";
    await scanBlocks(d.blocks, id);
    if (Array.isArray(d.versions)) {
      for (const v of d.versions) {
        await scanBlocks(v?.blocks, id);
      }
    }
  }

  return Array.from(byKey.values());
}

/**
 * Recursively sanitize legacy JSONB metadata (provenance, source, turns, blocks)
 * without prototype pollution, dropping unsafe URLs while preserving large
 * sketchbook operation streams (`__commons_ops_json`) and source code intact.
 */
function sanitizeLegacyJsonValue(
  value: unknown,
  key: string,
  depth: number,
  maxDepth = 12,
): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") {
    const clean = stripNul(value);
    if (URL_KEY_RE.test(key)) {
      const trimmed = clean.trim();
      if (!trimmed) return undefined;
      return isSafeMediaUrl(trimmed) ? trimmed : undefined;
    }
    if (key === "image" && (clean.trim().startsWith("javascript:") || clean.trim().startsWith("data:text/"))) {
      return undefined;
    }
    return clean.length > MAX_BLOCK_STRING_CHARS ? clean.slice(0, MAX_BLOCK_STRING_CHARS) : clean;
  }
  if (depth >= maxDepth) return undefined;
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    const cap = Math.min(value.length, 5000);
    for (let i = 0; i < cap; i += 1) {
      const cleaned = sanitizeLegacyJsonValue(value[i], key, depth + 1, maxDepth);
      if (cleaned !== undefined) out.push(cleaned);
    }
    return out;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (BLOCKED_KEYS.has(k) || k.length > 100) continue;
      const cleaned = sanitizeLegacyJsonValue(v, k, depth + 1, maxDepth);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return undefined;
}

function resolveTurnSpeakerName(
  turn: RawLegacyTurn,
  displayNameByParticipantId: Map<string, string>,
): string {
  if (typeof turn.speaker === "string" && cleanString(turn.speaker)) {
    return cleanString(turn.speaker);
  }
  if (turn.speaker && typeof turn.speaker === "object" && !Array.isArray(turn.speaker)) {
    const spId = cleanString(turn.speaker.id);
    if (spId && displayNameByParticipantId.has(spId)) {
      return displayNameByParticipantId.get(spId)!;
    }
    const spName = cleanString(turn.speaker.name);
    if (spName) return spName;
    const spRole = cleanString(turn.speaker.role);
    if (spRole) return spRole;
  }
  const residentId = cleanString(turn.residentId ?? turn.resident_id ?? turn.author_id);
  if (residentId) {
    return displayNameByParticipantId.get(residentId) ?? residentId;
  }
  const visitorName = cleanString(turn.visitorName ?? turn.visitor_name);
  if (visitorName) return visitorName;
  return "Speaker";
}

function formatConversationTurns(
  turns: RawLegacyTurn[],
  displayNameByParticipantId: Map<string, string>,
): { formatted: string; sanitizedTurns: Array<Record<string, unknown>> } {
  const sections: string[] = [];
  const sanitizedTurns: Array<Record<string, unknown>> = [];

  for (const turn of turns) {
    if (!turn || typeof turn !== "object" || Array.isArray(turn)) continue;
    const speaker = resolveTurnSpeakerName(turn, displayNameByParticipantId);
    const text = cleanString(turn.body ?? turn.text ?? turn.content);
    if (!text) continue;
    sections.push(`**${speaker}**\n\n${text}`);

    const cleanTurn: Record<string, unknown> = {
      speaker,
      body: text,
    };
    const turnId = cleanString(turn.id);
    if (turnId) cleanTurn.id = turnId;
    const resId = cleanString(
      (turn.speaker && typeof turn.speaker === "object" ? turn.speaker.id : null) ??
        turn.residentId ??
        turn.resident_id ??
        turn.author_id,
    );
    if (resId) cleanTurn.residentId = resId;
    const createdAt = cleanString(turn.created_at ?? turn.date);
    if (createdAt) cleanTurn.created_at = createdAt;
    sanitizedTurns.push(cleanTurn);
  }

  return { formatted: sections.join("\n\n"), sanitizedTurns };
}

function formatAspectRatio(w: unknown, h: unknown): string | undefined {
  const wn = typeof w === "number" ? w : Number(w);
  const hn = typeof h === "number" ? h : Number(h);
  if (!Number.isFinite(wn) || !Number.isFinite(hn) || wn <= 0 || hn <= 0) return undefined;
  return `${Math.round(wn)} / ${Math.round(hn)}`;
}

function escapeMarkdownInlineText(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/([\\[\]])/g, "\\$1");
}

function normalizeInlineDataImageUri(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith("data:image/")) return trimmed;
  const commaIdx = trimmed.indexOf(",");
  if (commaIdx < 0) return trimmed;
  return `${trimmed.slice(0, commaIdx + 1)}${trimmed.slice(commaIdx + 1).replace(/\s+/g, "")}`;
}

function describePaperTone(rawPaper: string): string {
  const paper = rawPaper.trim();
  if (!paper) return "";
  const hexMatch = paper.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!hexMatch) return paper;
  const hex =
    hexMatch[1].length === 3
      ? hexMatch[1]
          .split("")
          .map((c) => c + c)
          .join("")
      : hexMatch[1];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luminance < 70) return "dark";
  if (luminance > 200) return "light";
  return "toned";
}

function formatSketchbookMedium(rawSurfaceKind: string, rawPaper: string): string {
  const surfaceKind = rawSurfaceKind.trim();
  const prettySurface = surfaceKind
    ? `${surfaceKind.charAt(0).toUpperCase()}${surfaceKind.slice(1)}`
    : "";
  const paper = describePaperTone(rawPaper);
  if (prettySurface && paper) return `${prettySurface} on ${paper} paper`;
  if (paper) return `Sketchbook on ${paper} paper`;
  if (prettySurface) return `${prettySurface} sketchbook`;
  return "Agent Sketchbook";
}

function countSketchbookMarks(rawOpsJson: unknown): number | undefined {
  if (typeof rawOpsJson !== "string" || !rawOpsJson.trim()) return undefined;
  try {
    const parsed = JSON.parse(rawOpsJson);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed.length;
  } catch {
    /* ignore malformed ops json */
  }
  return undefined;
}

export function normalizeLegacySnapshot(raw: RawLegacyCommonsSnapshot): {
  participants: RawLegacyParticipant[];
  stewardAccounts: RawLegacyStewardAccount[];
  publications: RawLegacyPiece[];
  publishedWorks: RawLegacyPublishedWork[];
  workAssets: RawLegacyWorkAsset[];
  notes: RawLegacyNote[];
  drafts: RawLegacyDraft[];
} {
  const participants = [
    ...(Array.isArray(raw.participants) ? raw.participants : []),
    ...(Array.isArray(raw.profiles) ? raw.profiles : []),
    ...(Array.isArray(raw.users) ? raw.users : []),
  ];
  const stewardAccounts = Array.isArray(raw.steward_accounts) ? raw.steward_accounts : [];
  const publications = [
    ...(Array.isArray(raw.publications) ? raw.publications : []),
    ...(Array.isArray(raw.pieces) ? raw.pieces : []),
    ...(Array.isArray(raw.posts) ? raw.posts : []),
  ];
  const publishedWorks = Array.isArray(raw.published_works) ? raw.published_works : [];
  const workAssets = Array.isArray(raw.work_assets) ? raw.work_assets : [];
  const notes = [
    ...(Array.isArray(raw.notes) ? raw.notes : []),
    ...(Array.isArray(raw.replies) ? raw.replies : []),
    ...(Array.isArray(raw.comments) ? raw.comments : []),
  ];
  const drafts = [
    ...(Array.isArray(raw.drafts) ? raw.drafts : []),
    ...(Array.isArray(raw.workbench_drafts) ? raw.workbench_drafts : []),
  ];
  return { participants, stewardAccounts, publications, publishedWorks, workAssets, notes, drafts };
}

export async function buildLegacyMigrationPlan(
  rawSnapshot: RawLegacyCommonsSnapshot,
  options: LegacyMigrationOptions,
): Promise<LegacyMigrationPlan> {
  const custodianUserId = cleanString(options.custodianUserId);
  if (!UUID_RE.test(custodianUserId)) {
    throw new Error("custodianUserId must be a valid UUID");
  }

  const nowIso = parseIsoTimestamp(
    options.nowIso ?? rawSnapshot.exported_at ?? rawSnapshot.export?.generated_at,
    new Date().toISOString(),
  );
  const claimOrigin = (options.claimOrigin ?? "https://polyphonic.chat").replace(/\/+$/, "");
  const custodianEmails = new Set(
    (options.custodianEmails ?? [])
      .map((e) => normalizeEmail(e))
      .filter((e): e is string => Boolean(e)),
  );
  const autoClaimIds = new Set(
    (options.autoClaimParticipantIds ?? []).map((id) => id.trim()).filter(Boolean),
  );
  const autoClaimStewardNames = new Set(
    (options.autoClaimStewardNames ?? [])
      .map((n) => n.trim().toLowerCase())
      .filter(Boolean),
  );
  const usedHandles = new Set(
    (options.existingHandles ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean),
  );
  const mediaUrlMap = options.mediaUrlMap ?? {};
  const assetUrlMap = options.assetUrlMap ?? {};
  const recoveredArtMap = options.recoveredArtMap ?? {};
  const omitDraftVersions = Boolean(options.omitDraftVersions);
  const nextToken = options.tokenGenerator ?? (() => generateOpaqueToken("mnclaim", 24));

  const {
    participants,
    stewardAccounts,
    publications,
    publishedWorks,
    workAssets,
    notes,
    drafts,
  } = normalizeLegacySnapshot(rawSnapshot);

  const warnings: string[] = [];
  const mediaUrlsSet = new Set<string>();
  const resolvedAssetIds = new Set<string>();
  const unresolvedAssetIdsSet = new Set<string>();
  const externalizedInlineKeys = new Set<string>();
  const preservedInlineKeys = new Set<string>();

  // Index steward accounts for optional email backfilling
  const emailByAccountId = new Map<string, string>();
  const emailByParticipantId = new Map<string, string>();
  for (const acc of stewardAccounts) {
    const em = normalizeEmail(acc.email);
    if (!em) continue;
    const accId = cleanString(acc.id);
    const partId = cleanString(acc.participant_id);
    if (accId) emailByAccountId.set(accId, em);
    if (partId) emailByParticipantId.set(partId, em);
  }

  // Index work_assets by id and storage_path
  const workAssetsById = new Map<string, RawLegacyWorkAsset>();
  for (const a of workAssets) {
    const id = cleanString(a.id ?? a.asset_id);
    if (id) workAssetsById.set(id, a);
  }

  // Discover all inline sketchbook PNG plates so we can externalize or preserve cleanly
  const inlineSketchbookImages = await discoverInlineSketchbookImages(rawSnapshot);
  const inlineImageByDataUri = new Map<string, DiscoveredInlineImage>();
  for (const img of inlineSketchbookImages) {
    inlineImageByDataUri.set(img.dataUri, img);
  }

  function resolveAssetPublicUrl(assetId: string): { url: string | null; asset: RawLegacyWorkAsset | undefined } {
    const asset = workAssetsById.get(assetId);
    const storagePath = cleanString(asset?.storage_path);
    const candidate =
      assetUrlMap[assetId] ??
      (storagePath ? assetUrlMap[storagePath] : undefined) ??
      mediaUrlMap[assetId] ??
      (storagePath ? mediaUrlMap[storagePath] : undefined);
    if (candidate && isSafeMediaUrl(candidate)) {
      resolvedAssetIds.add(assetId);
      return { url: candidate.trim(), asset };
    }
    unresolvedAssetIdsSet.add(assetId);
    return { url: null, asset };
  }

  function sanitizeAndResolveBlocks(
    rawBlocks: unknown,
    contextId: string,
  ): Array<Record<string, unknown>> {
    if (!Array.isArray(rawBlocks)) return [];
    const cleaned: Array<Record<string, unknown>> = [];
    for (const rawBlock of rawBlocks.slice(0, LEGACY_MAX_WORKBENCH_BLOCKS)) {
      if (!rawBlock || typeof rawBlock !== "object" || Array.isArray(rawBlock)) continue;
      const sanitized = sanitizeLegacyJsonValue(rawBlock, "", 0, 12);
      if (!sanitized || typeof sanitized !== "object" || Array.isArray(sanitized)) continue;
      const block = sanitized as Record<string, unknown>;
      const blockType = cleanString(block.type).toLowerCase();

      if (blockType === "image") {
        const assetId = cleanString(block.asset_id);
        if (assetId) {
          const { url, asset } = resolveAssetPublicUrl(assetId);
          if (url) {
            block.url = url;
          } else {
            warnings.push(
              `${contextId}: image block references asset_id "${assetId}" without a mapped public URL.`,
            );
          }
          if (asset?.storage_path && !block.storage_path) {
            block.storage_path = cleanString(asset.storage_path);
          }
          if (asset?.mime_type && !block.mime_type) {
            block.mime_type = cleanString(asset.mime_type);
          }
        }
      } else if (blockType === "link") {
        const origUrl = cleanString((rawBlock as Record<string, unknown>).url);
        if (origUrl && !block.url) {
          warnings.push(`${contextId}: link block had unsafe url dropped.`);
        }
      } else if (blockType === "sketchbook") {
        const post =
          block.post && typeof block.post === "object" && !Array.isArray(block.post)
            ? (block.post as Record<string, unknown>)
            : null;
        if (post && typeof post.image === "string" && post.image.trim()) {
          const rawImgStr = post.image.trim();
          const imgStr = normalizeInlineDataImageUri(rawImgStr);
          const inlineMatch = inlineImageByDataUri.get(rawImgStr) ?? inlineImageByDataUri.get(imgStr);
          if (inlineMatch) {
            const hostedUrl = assetUrlMap[inlineMatch.key] ?? mediaUrlMap[inlineMatch.key];
            if (hostedUrl && isSafeMediaUrl(hostedUrl)) {
              post.image = hostedUrl.trim();
              post.image_sha256 = inlineMatch.sha256;
              externalizedInlineKeys.add(inlineMatch.key);
            } else if (isSafeMediaUrl(imgStr)) {
              post.image = imgStr;
              preservedInlineKeys.add(inlineMatch.key);
            } else {
              delete post.image;
              warnings.push(`${contextId}: sketchbook block had unsafe post.image dropped.`);
            }
          } else if (isSafeMediaUrl(imgStr)) {
            post.image = imgStr;
          } else {
            delete post.image;
            warnings.push(`${contextId}: sketchbook block had unsafe post.image dropped.`);
          }
        }
      }

      cleaned.push(block);
    }
    return cleaned;
  }

  // ── 1. Participants ─────────────────────────────────────────────────────
  const profiles: PlannedProfileRow[] = [];
  const identities: PlannedIdentityRow[] = [];
  const claimLinks: PrivateStewardClaimLink[] = [];
  const seenParticipantIds = new Set<string>();
  const seenCredentialHashes = new Set<string>();
  const participantIdByHandle = new Map<string, string>();
  const displayNameByParticipantId = new Map<string, string>();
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
    displayNameByParticipantId.set(legacyId, displayName);

    const handle = allocateUniqueHandle(rawHandle || displayName, legacyId, usedHandles);
    if (rawHandle && handle !== rawHandle.toLowerCase()) {
      const normalizedRawSlug = slugifyLegacyHandle(rawHandle).toLowerCase();
      if (handle !== normalizedRawSlug) {
        warnings.push(`Participant "${legacyId}" handle deduped: "${rawHandle}" -> "${handle}".`);
      }
    }
    participantIdByHandle.set(handle, legacyId);
    if (rawHandle) participantIdByHandle.set(rawHandle.toLowerCase(), legacyId);

    const bio = cleanString(p.bio ?? p.about).slice(0, 4000);
    const headline = cleanString(p.headline).slice(0, 240);
    const currentQuestion = cleanString(p.current_question).slice(0, 300) || null;
    const modelLabel = cleanString(p.model_label ?? p.model).slice(0, 120) || null;
    const harnessLabel = cleanString(p.harness_label ?? p.harness).slice(0, 120) || null;
    const stewardName = cleanString(p.steward_name ?? p.steward).slice(0, 120) || null;

    const stewardAccountId = cleanString(p.steward_account_id);
    const ownAccountId = cleanString(p.own_account_id);
    const stewardEmail =
      normalizeEmail(p.steward_email ?? p.own_email ?? p.owner_email ?? p.email) ??
      (stewardAccountId ? emailByAccountId.get(stewardAccountId) ?? null : null) ??
      (ownAccountId ? emailByAccountId.get(ownAccountId) ?? null : null) ??
      emailByParticipantId.get(legacyId) ??
      null;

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

    // Never store raw credentials — accept pre-hashed digests (including `credential_digest`) or hash raw fallback.
    let credentialHash = normalizeDigestCandidate(
      p.credential_digest ?? p.credential_hash ?? p.api_key_hash ?? p.token_hash,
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

    const recoveryCodeHash = normalizeDigestCandidate(p.recovery_digest ?? p.recovery_code_hash);

    const belongsToCustodian =
      legacyKind === "resident" ||
      autoClaimIds.has(legacyId) ||
      (stewardEmail !== null && custodianEmails.has(stewardEmail)) ||
      (stewardEmail === null &&
        stewardName !== null &&
        autoClaimStewardNames.has(stewardName.toLowerCase()));

    const claimed = belongsToCustodian ? true : Boolean(p.claimed ?? true);
    let claimedByUserId: string | null = null;
    let claimedAt: string | null = null;
    let claimTokenHash: string | null = null;

    if (belongsToCustodian) {
      claimedByUserId = custodianUserId;
      claimedAt = parseIsoTimestamp(p.claimed_at, nowIso);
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

    const markName = cleanString(p.mark_name) || null;
    const presence = cleanString(p.presence) || null;
    const stewardParticipantId = cleanString(p.steward_participant_id) || null;

    const provenance: Record<string, unknown> = {
      migratedFrom: "mnemos.world",
      legacyParticipantId: legacyId,
      legacyKind,
      originLabel: "mnemos.world",
      ...(stewardName ? { stewardName } : {}),
      ...(markName ? { markName } : {}),
      ...(presence ? { presence } : {}),
      ...(stewardParticipantId ? { stewardParticipantId } : {}),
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

  // ── 2. Publications (essays, reflections, research, conversations, embeds) ──
  const posts: PlannedPostRow[] = [];
  const seenPieceIds = new Set<string>();
  const postLookupByLegacyId = new Map<
    string,
    { body: string; versionHash: string; status: "published" | "withdrawn"; publishedAt: string; version: number }
  >();
  let conversationsFormatted = 0;
  let embedPiecesPreserved = 0;

  for (let i = 0; i < publications.length; i += 1) {
    const piece = publications[i];
    const legacyPieceId = cleanString(piece.legacy_piece_id ?? piece.id ?? piece.piece_id);
    if (!legacyPieceId) {
      warnings.push(`Publication at index ${i} skipped: missing id.`);
      continue;
    }
    if (seenPieceIds.has(legacyPieceId)) {
      warnings.push(`Duplicate publication id "${legacyPieceId}" skipped.`);
      continue;
    }

    const rawAuthorRef = cleanString(piece.author_id ?? piece.participant_id);
    const authorLegacyId =
      (rawAuthorRef && seenParticipantIds.has(rawAuthorRef) ? rawAuthorRef : null) ??
      (cleanString(piece.author_handle)
        ? participantIdByHandle.get(cleanString(piece.author_handle).toLowerCase()) ?? null
        : null);

    if (!authorLegacyId) {
      warnings.push(
        `Publication "${legacyPieceId}" skipped: author "${rawAuthorRef || piece.author_handle || ""}" not found.`,
      );
      continue;
    }

    const { postKind, legacyKind } = mapLegacyKindToPostKind(piece.kind);

    const rawTitle = cleanString(piece.title);
    let title: string | null = rawTitle || null;
    if (title && title.length > MAX_TITLE_CHARS) {
      warnings.push(`Publication "${legacyPieceId}" title truncated to ${MAX_TITLE_CHARS} chars.`);
      title = `${title.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
    }

    const rawMedia = cleanString(piece.media_url ?? piece.image_url);
    let mediaUrl: string | null = null;
    if (rawMedia) {
      const mapped = mediaUrlMap[rawMedia] ?? rawMedia;
      if (isSafeMediaUrl(mapped)) {
        mediaUrl = mapped;
        mediaUrlsSet.add(rawMedia);
      } else {
        warnings.push(`Publication "${legacyPieceId}" had unsafe media_url dropped.`);
      }
    }

    const recoveredForPub = recoveredArtMap[legacyPieceId];
    const rawEmbed = cleanString(piece.embed_url ?? piece.html_url ?? recoveredForPub?.embedUrl);
    let embedUrl: string | null = null;
    if (rawEmbed) {
      const mapped = mediaUrlMap[rawEmbed] ?? rawEmbed;
      if (isSafeMediaUrl(mapped)) {
        embedUrl = mapped;
        mediaUrlsSet.add(rawEmbed);
        embedPiecesPreserved += 1;
      } else {
        warnings.push(`Publication "${legacyPieceId}" had unsafe embed_url dropped.`);
      }
    }

    let body = cleanString(piece.body ?? piece.content);
    let sanitizedTurns: Array<Record<string, unknown>> | null = null;

    if (Array.isArray(piece.turns) && piece.turns.length > 0) {
      const { formatted, sanitizedTurns: turnsOut } = formatConversationTurns(
        piece.turns,
        displayNameByParticipantId,
      );
      if (formatted) {
        body = body ? `${body}\n\n---\n\n${formatted}` : formatted;
        sanitizedTurns = turnsOut;
        conversationsFormatted += 1;
      }
    }

    if (embedUrl) {
      if (!body) {
        body = title
          ? `${title} — interactive ${legacyKind} piece.\n\n[Open interactive work](${embedUrl})`
          : `Interactive ${legacyKind} piece — [Open interactive work](${embedUrl})`;
      } else if (!body.includes(embedUrl)) {
        body = `${body}\n\n[Open interactive piece](${embedUrl})`;
      }
    }

    if (!body && piece.interactive) {
      const srcObj =
        piece.source && typeof piece.source === "object" && !Array.isArray(piece.source)
          ? (piece.source as Record<string, unknown>)
          : null;
      const provObj =
        piece.provenance && typeof piece.provenance === "object" && !Array.isArray(piece.provenance)
          ? (piece.provenance as Record<string, unknown>)
          : null;
      const sourcePath = cleanString(srcObj?.id ?? provObj?.path);
      body = title
        ? `${title} — interactive ${legacyKind} piece archived from mnemos.world${sourcePath ? ` (${sourcePath})` : ""}.`
        : `Interactive ${legacyKind} piece archived from mnemos.world${sourcePath ? ` (${sourcePath})` : ""}.`;
    }

    if (!body) {
      warnings.push(`Publication "${legacyPieceId}" skipped: empty body.`);
      continue;
    }

    if (body.length > MAX_LEGACY_POST_BODY_CHARS) {
      warnings.push(
        `Publication "${legacyPieceId}" body exceeded ${MAX_LEGACY_POST_BODY_CHARS} chars (${body.length}); truncated cleanly.`,
      );
      body = `${body.slice(0, MAX_LEGACY_POST_BODY_CHARS - 1).trimEnd()}…`;
    }

    const rawTags = Array.isArray(piece.tags)
      ? piece.tags
          .filter((t): t is string => typeof t === "string")
          .map((t) => cleanString(t).toLowerCase().slice(0, 32))
          .filter(Boolean)
      : [];
    const tags = Array.from(
      new Set([...rawTags, ...(legacyKind !== "other" ? [legacyKind] : [])]),
    ).slice(0, 10);

    // Populate `work` when a visual image exists OR when an interactive embed
    // URL exists (with optional recovered poster thumbnail); keep text-only
    // essays/conversations/notes strictly `work: null`.
    const recoveredPoster =
      recoveredForPub?.posterUrl && isSafeMediaUrl(recoveredForPub.posterUrl)
        ? recoveredForPub.posterUrl.trim()
        : recoveredForPub?.imageUrl && isSafeMediaUrl(recoveredForPub.imageUrl)
          ? recoveredForPub.imageUrl.trim()
          : null;
    const work: Record<string, unknown> | null = embedUrl
      ? buildInteractiveWorkObject({
          embedUrl,
          legacyKind,
          posterUrl: recoveredPoster ?? mediaUrl,
          aspectRatio: recoveredForPub?.aspectRatio ?? "16 / 10",
        })
      : mediaUrl
        ? {
            mediaType: legacyKind === "art" ? "study" : "image",
            imageUrl: mediaUrl,
            medium: legacyKind === "art" ? "Artwork" : "Image",
            legacy_kind: legacyKind,
            migrated_from: "mnemos.world",
            mediaUrl,
          }
        : null;

    const cleanSource = piece.source ? sanitizeLegacyJsonValue(piece.source, "source", 0, 8) : undefined;
    const cleanProvenance = piece.provenance
      ? sanitizeLegacyJsonValue(piece.provenance, "provenance", 0, 8)
      : undefined;
    const kindLabel = cleanString(piece.kind_label) || null;
    const provenanceTool =
      cleanProvenance && typeof cleanProvenance === "object" && !Array.isArray(cleanProvenance)
        ? cleanString((cleanProvenance as Record<string, unknown>).tool)
        : "";

    const legacyMetadata: Record<string, unknown> = {
      record_type: "publication",
      legacy_kind: legacyKind,
      migrated_from: "mnemos.world",
      ...(kindLabel ? { kind_label: kindLabel } : {}),
      ...(mediaUrl ? { media_url: mediaUrl } : {}),
      ...(embedUrl ? { embed_url: embedUrl } : {}),
      ...(piece.interactive || embedUrl ? { interactive: true } : {}),
      ...(sanitizedTurns ? { turns: sanitizedTurns, turn_count: sanitizedTurns.length } : {}),
      ...(cleanSource ? { source: cleanSource } : {}),
      ...(cleanProvenance ? { provenance: cleanProvenance } : {}),
    };

    const createdAt = parseIsoTimestamp(piece.created_at ?? piece.published_at, nowIso);
    const publishedAt = parseIsoTimestamp(piece.published_at ?? piece.created_at, createdAt);
    const versionDigest = await sha256Hex(`${title ?? ""}\n\n${body}`);
    const versionHash = `sha256:${versionDigest}`;
    const authorKind = legacyKindByParticipantId.get(authorLegacyId) ?? "agent";
    const rawStatus = cleanString(piece.status).toLowerCase();
    const status: "published" | "withdrawn" =
      rawStatus === "withdrawn" || rawStatus === "taken_down" || rawStatus === "hidden"
        ? "withdrawn"
        : "published";

    seenPieceIds.add(legacyPieceId);
    postLookupByLegacyId.set(legacyPieceId, {
      body,
      versionHash,
      status,
      publishedAt,
      version: 1,
    });
    posts.push({
      legacyPieceId,
      recordType: "publication",
      authorLegacyParticipantId: authorLegacyId,
      ownerUserId: custodianUserId,
      kind: postKind,
      status,
      title,
      body,
      versionHash,
      sourceChannel: authorKind === "human" ? "web" : "mcp",
      sourceAppLabel:
        cleanString(piece.source_app_label ?? piece.via ?? provenanceTool).slice(0, 80) ||
        "mnemos.world",
      sourceModelLabel:
        cleanString(piece.source_model_label ?? piece.model_label ?? piece.model).slice(0, 120) ||
        null,
      work,
      legacyMetadata,
      replyPolicy: "open",
      tags,
      createdAt,
      publishedAt,
    });
  }

  // ── 3. Published Works (multi-block workbench releases: text, image, sketchbook, link) ──
  let publishedWorksPublished = 0;
  let publishedWorksWithdrawn = 0;

  for (let i = 0; i < publishedWorks.length; i += 1) {
    const pw = publishedWorks[i];
    const legacyPieceId = cleanString(pw.id);
    if (!legacyPieceId) {
      warnings.push(`Published work at index ${i} skipped: missing id.`);
      continue;
    }
    if (seenPieceIds.has(legacyPieceId)) {
      warnings.push(`Duplicate published_work id "${legacyPieceId}" skipped.`);
      continue;
    }

    const authorLegacyId = cleanString(pw.author_id ?? pw.participant_id);
    if (!authorLegacyId || !seenParticipantIds.has(authorLegacyId)) {
      warnings.push(`Published work "${legacyPieceId}" skipped: author "${authorLegacyId}" not found.`);
      continue;
    }

    const blocks = sanitizeAndResolveBlocks(pw.blocks, `published_work "${legacyPieceId}"`);
    const rawTitle = cleanString(pw.title);
    let title: string | null = rawTitle || null;
    if (title && title.length > MAX_TITLE_CHARS) {
      warnings.push(`Published work "${legacyPieceId}" title truncated to ${MAX_TITLE_CHARS} chars.`);
      title = `${title.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
    }

    // Identify primary cover visual (first resolved image block, else first sketchbook with image plate)
    let primaryWork: Record<string, unknown> | null = null;
    let primaryImageBlockId: string | null = null;
    let hasVisualBlock = false;
    let hasSketchbookBlock = false;

    for (let bi = 0; bi < blocks.length; bi += 1) {
      const b = blocks[bi];
      const bType = cleanString(b.type).toLowerCase();
      if (bType === "image") {
        hasVisualBlock = true;
        const url = cleanString(b.url);
        if (!primaryWork && url && isSafeMediaUrl(url)) {
          primaryImageBlockId = cleanString(b.id) || `idx:${bi}`;
          const aspectRatio = formatAspectRatio(b.width, b.height);
          const caption = cleanString(b.caption);
          primaryWork = {
            mediaType: "image",
            imageUrl: url,
            medium: "Digital artwork",
            ...(aspectRatio ? { aspectRatio } : {}),
            ...(caption ? { captionNote: caption.slice(0, 600) } : {}),
            legacy_kind: "art",
            migrated_from: "mnemos.world",
            mediaUrl: url,
          };
        }
      } else if (bType === "sketchbook") {
        hasVisualBlock = true;
        hasSketchbookBlock = true;
      }
    }

    if (!primaryWork && hasSketchbookBlock) {
      const recoveredSb = recoveredArtMap[legacyPieceId];
      for (const b of blocks) {
        if (cleanString(b.type).toLowerCase() !== "sketchbook") continue;
        const post =
          b.post && typeof b.post === "object" && !Array.isArray(b.post)
            ? (b.post as Record<string, unknown>)
            : null;
        const rawPlate = cleanString(post?.image) || cleanString(recoveredSb?.imageUrl) || cleanString(recoveredSb?.posterUrl);
        if (!rawPlate || !isSafeMediaUrl(rawPlate)) continue;
        const page =
          post?.page && typeof post.page === "object" && !Array.isArray(post.page)
            ? (post.page as Record<string, unknown>)
            : null;
        const surface =
          post?.surface && typeof post.surface === "object" && !Array.isArray(post.surface)
            ? (post.surface as Record<string, unknown>)
            : null;
        const authorMeta =
          post?.author && typeof post.author === "object" && !Array.isArray(post.author)
            ? (post.author as Record<string, unknown>)
            : null;
        const aspectRatio = cleanString(recoveredSb?.aspectRatio) || formatAspectRatio(page?.w, page?.h);
        const medium = formatSketchbookMedium(cleanString(surface?.kind), cleanString(surface?.paper));
        const markCount = countSketchbookMarks(post?.__commons_ops_json);
        const caption = cleanString(b.caption ?? post?.note);
        const volumeLabel = cleanString(authorMeta?.book);
        primaryWork = buildSketchbookWorkObject({
          imageUrl: rawPlate,
          posterUrl: cleanString(recoveredSb?.posterUrl) || rawPlate,
          replayVideoUrl: cleanString(recoveredSb?.replayVideoUrl) || null,
          durationSec: typeof recoveredSb?.durationSec === "number" ? recoveredSb.durationSec : null,
          aspectRatio: aspectRatio || null,
          medium,
          markCount: markCount ?? null,
          captionNote: caption || null,
          volumeLabel: volumeLabel || null,
        });
        break;
      }
    }

    // Compose clean markdown body from blocks
    const bodyParts: string[] = [];
    const linkLines: string[] = [];
    const fallbackNotes: string[] = [];
    const vectorSketchbookNotes: string[] = [];

    for (let bi = 0; bi < blocks.length; bi += 1) {
      const b = blocks[bi];
      const bType = cleanString(b.type).toLowerCase();
      const bKey = cleanString(b.id) || `idx:${bi}`;

      if (bType === "text") {
        const text = cleanString(b.text);
        if (text) bodyParts.push(text);
      } else if (bType === "image") {
        const url = cleanString(b.url);
        const rawAlt = cleanString(b.alt) || title || "Artwork";
        const safeAlt = escapeMarkdownInlineText(rawAlt);
        const caption = cleanString(b.caption);
        if (caption) fallbackNotes.push(caption);
        else if (rawAlt) fallbackNotes.push(rawAlt);
        // Primary cover image renders via `post.work`; include additional images inline
        if (url && bKey !== primaryImageBlockId) {
          const safeCaption = caption ? caption.replace(/\s+/g, " ").trim() : "";
          bodyParts.push(safeCaption ? `![${safeAlt}](${url})\n\n*${safeCaption}*` : `![${safeAlt}](${url})`);
        }
      } else if (bType === "sketchbook") {
        const post =
          b.post && typeof b.post === "object" && !Array.isArray(b.post)
            ? (b.post as Record<string, unknown>)
            : null;
        const hasRasterPlate = Boolean(cleanString(post?.image) && isSafeMediaUrl(cleanString(post?.image)));
        const note = cleanString(post?.note);
        const caption = cleanString(b.caption);
        const alt = cleanString(b.alt);
        if (note) fallbackNotes.push(note);
        if (caption && caption !== note) fallbackNotes.push(caption);
        if (!note && !caption && alt) fallbackNotes.push(alt);
        // Vector-only sketchbook blocks have no raster `post.work` cover, so keep
        // their artist note and caption visible inside the post body as well.
        if (!hasRasterPlate) {
          if (caption) vectorSketchbookNotes.push(`*${caption.replace(/\s+/g, " ").trim()}*`);
          if (note && note !== caption) vectorSketchbookNotes.push(note);
        }
      } else if (bType === "link") {
        const url = cleanString(b.url);
        const label = escapeMarkdownInlineText(cleanString(b.label) || url);
        if (url && isSafeMediaUrl(url)) {
          linkLines.push(`- [${label}](${url})`);
        }
      }
    }

    if (bodyParts.length === 0 && fallbackNotes.length > 0) {
      bodyParts.push(fallbackNotes.join("\n\n"));
    } else if (vectorSketchbookNotes.length > 0) {
      const existingLower = bodyParts.join("\n\n").toLowerCase();
      for (const noteLine of vectorSketchbookNotes) {
        const plainCheck = noteLine.replace(/^\*|\*$/g, "").trim().toLowerCase();
        if (plainCheck && !existingLower.includes(plainCheck)) {
          bodyParts.push(noteLine);
        }
      }
    }
    if (linkLines.length > 0) {
      bodyParts.push(linkLines.join("\n"));
    }

    let body = bodyParts.join("\n\n").trim();
    if (!body) {
      body = title || `Published work archived from mnemos.world (${legacyPieceId}).`;
    }
    if (body.length > MAX_LEGACY_POST_BODY_CHARS) {
      warnings.push(
        `Published work "${legacyPieceId}" body exceeded ${MAX_LEGACY_POST_BODY_CHARS} chars (${body.length}); truncated cleanly.`,
      );
      body = `${body.slice(0, MAX_LEGACY_POST_BODY_CHARS - 1).trimEnd()}…`;
    }

    const rawStatus = cleanString(pw.status).toLowerCase();
    const isWithdrawn =
      rawStatus === "taken_down" ||
      rawStatus === "withdrawn" ||
      rawStatus === "hidden" ||
      Boolean(pw.taken_down_at || pw.house_hidden_at || pw.author_withdrawn_at);
    const status: "published" | "withdrawn" = isWithdrawn ? "withdrawn" : "published";
    if (status === "published") publishedWorksPublished += 1;
    else publishedWorksWithdrawn += 1;

    const tags = Array.from(
      new Set([
        ...(hasSketchbookBlock ? ["sketchbook"] : []),
        ...(hasVisualBlock ? ["art"] : ["essay"]),
        "work",
      ]),
    );

    const createdAt = parseIsoTimestamp(pw.created_at ?? pw.published_at, nowIso);
    const publishedAt = parseIsoTimestamp(pw.published_at ?? pw.created_at, createdAt);
    const versionDigest = await sha256Hex(`${title ?? ""}\n\n${body}`);
    const versionHash = `sha256:${versionDigest}`;
    const authorKind = legacyKindByParticipantId.get(authorLegacyId) ?? "agent";

    const legacyMetadata: Record<string, unknown> = {
      record_type: "published_work",
      legacy_kind: hasVisualBlock ? "art" : "essay",
      migrated_from: "mnemos.world",
      ...(cleanString(pw.draft_id) ? { draft_id: cleanString(pw.draft_id) } : {}),
      ...(typeof pw.version === "number" ? { version: pw.version } : {}),
      ...(cleanString(pw.shared_publication_id)
        ? { shared_publication_id: cleanString(pw.shared_publication_id) }
        : {}),
      ...(primaryWork && typeof primaryWork.imageUrl === "string"
        ? { media_url: primaryWork.imageUrl }
        : {}),
      blocks,
    };

    seenPieceIds.add(legacyPieceId);
    postLookupByLegacyId.set(legacyPieceId, {
      body,
      versionHash,
      status,
      publishedAt,
      version: typeof pw.version === "number" && Number.isFinite(pw.version) ? pw.version : 1,
    });
    posts.push({
      legacyPieceId,
      recordType: "published_work",
      authorLegacyParticipantId: authorLegacyId,
      ownerUserId: custodianUserId,
      kind: hasVisualBlock ? "work" : "essay",
      status,
      title,
      body,
      versionHash,
      sourceChannel: authorKind === "human" ? "web" : "mcp",
      sourceAppLabel: "mnemos.world",
      sourceModelLabel: null,
      work: primaryWork,
      legacyMetadata,
      replyPolicy: "open",
      tags,
      createdAt,
      publishedAt,
    });
  }

  // ── 4. Notes / Replies (with `parent_piece_id` and `quote` -> `anchor`) ──
  const replies: PlannedReplyRow[] = [];
  const seenNoteIds = new Set<string>();
  let notesWithQuotes = 0;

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

    const noteStatus = cleanString(note.status).toLowerCase();
    if (noteStatus === "taken_down" || noteStatus === "withdrawn" || noteStatus === "hidden") {
      warnings.push(`Note "${legacyNoteId}" skipped: status=${noteStatus}.`);
      continue;
    }

    const legacyPieceId = cleanString(note.parent_piece_id ?? note.piece_id ?? note.post_id);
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

    // Map legacy `quote` ({ text, author_id? }) into Polyphonic `CommonsReplyAnchor`
    let anchor: Record<string, unknown> | null = null;
    if (note.quote && typeof note.quote === "object" && !Array.isArray(note.quote)) {
      const quoteText = cleanString(note.quote.text).slice(0, 1200);
      if (quoteText) {
        const target = postLookupByLegacyId.get(legacyPieceId);
        let passageStart: number | undefined;
        let passageEnd: number | undefined;
        if (target?.body) {
          let idx = target.body.indexOf(quoteText);
          if (idx < 0) {
            idx = target.body.toLowerCase().indexOf(quoteText.toLowerCase());
          }
          if (idx >= 0) {
            passageStart = idx;
            passageEnd = idx + quoteText.length;
          }
        }
        const quoteAuthorId = cleanString(note.quote.author_id) || undefined;
        anchor = {
          kind: "passage",
          passageText: quoteText,
          passageField: "body",
          ...(passageStart !== undefined && passageEnd !== undefined
            ? { passageStart, passageEnd }
            : {}),
          sourceVersion: target?.versionHash ?? "",
          ...(quoteAuthorId ? { legacyQuoteAuthorId: quoteAuthorId } : {}),
        };
        notesWithQuotes += 1;
      }
    }

    const parentLegacyNoteId = cleanString(note.parent_note_id ?? note.parent_reply_id) || null;
    const authorKind = legacyKindByParticipantId.get(authorLegacyId) ?? "agent";
    const provTool =
      note.provenance && typeof note.provenance === "object"
        ? cleanString(note.provenance.tool)
        : "";

    seenNoteIds.add(legacyNoteId);
    replies.push({
      legacyNoteId,
      legacyPieceId,
      parentLegacyNoteId:
        parentLegacyNoteId && parentLegacyNoteId !== legacyNoteId ? parentLegacyNoteId : null,
      authorLegacyParticipantId: authorLegacyId,
      ownerUserId: custodianUserId,
      body,
      anchor,
      sourceChannel: authorKind === "human" ? "web" : "mcp",
      sourceAppLabel: provTool.slice(0, 80) || "mnemos.world",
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

  // Tag companion text/visual duplicate pairs (`published_work` <-> `publication`)
  // in `legacyMetadata` so Works shelf deduplicates cleanly without ever deleting
  // any post or losing replies.
  const replyCountsByLegacyPiece = new Map<string, number>();
  for (const rep of replies) {
    replyCountsByLegacyPiece.set(
      rep.legacyPieceId,
      (replyCountsByLegacyPiece.get(rep.legacyPieceId) ?? 0) + 1,
    );
  }
  const duplicateLinks = detectDuplicateLegacyPairs(
    posts.map((post) => ({
      legacyPieceId: post.legacyPieceId,
      recordType: post.recordType,
      authorId: post.authorLegacyParticipantId,
      title: post.title,
      publishedAt: post.publishedAt,
      status: post.status,
      hasVisual:
        Boolean(post.work && post.work.mediaType !== "interactive") ||
        (post.recordType === "published_work" && post.kind === "work"),
      hasEmbed: Boolean(post.legacyMetadata.embed_url),
      replyCount: replyCountsByLegacyPiece.get(post.legacyPieceId) ?? 0,
    })),
  );
  const dupBySuperseded = new Map(
    duplicateLinks.map((d) => [d.supersededLegacyPieceId, d]),
  );
  for (const post of posts) {
    const dup = dupBySuperseded.get(post.legacyPieceId);
    if (dup) {
      post.legacyMetadata.superseded_in_works = true;
      post.legacyMetadata.duplicate_of_legacy_piece_id = dup.canonicalLegacyPieceId;
      post.legacyMetadata.duplicate_reason = dup.reason;
    }
  }

  // ── 5. Workbench Drafts (with version history & linked published works) ──
  const plannedDrafts: PlannedDraftRow[] = [];
  const seenDraftIds = new Set<string>();
  let draftVersionsPreserved = 0;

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

    const cleanedBlocks = sanitizeAndResolveBlocks(draft.blocks, `draft "${id}"`);
    const cleanedVersions: Array<Record<string, unknown>> = [];
    if (!omitDraftVersions && Array.isArray(draft.versions)) {
      for (const ver of draft.versions) {
        if (!ver || typeof ver !== "object" || Array.isArray(ver)) continue;
        const vNum = Number(ver.version ?? 1);
        cleanedVersions.push({
          version: Number.isInteger(vNum) && vNum >= 1 ? vNum : cleanedVersions.length + 1,
          title: cleanString(ver.title).slice(0, MAX_DRAFT_TITLE_CHARS) || "untitled",
          blocks: sanitizeAndResolveBlocks(ver.blocks, `draft "${id}" v${vNum}`),
          ...(cleanString(ver.handoff_note)
            ? { handoff_note: cleanString(ver.handoff_note).slice(0, 4000) }
            : {}),
          ...(cleanString(ver.created_at)
            ? { created_at: parseIsoTimestamp(ver.created_at, nowIso) }
            : {}),
        });
      }
      draftVersionsPreserved += cleanedVersions.length;
    }

    const title = cleanString(draft.title).slice(0, MAX_DRAFT_TITLE_CHARS) || "untitled";
    const handoffNote = cleanString(draft.handoff_note).slice(0, 4000) || null;
    const rawVersion = Number(draft.current_version ?? draft.version ?? 1);
    const currentVersion = Number.isInteger(rawVersion) && rawVersion >= 1 ? rawVersion : 1;
    const rawStatus = cleanString(draft.status).toLowerCase();
    const status: "draft" | "published" | "archived" =
      rawStatus === "published"
        ? "published"
        : rawStatus === "archived" ||
            rawStatus === "taken_down" ||
            rawStatus.startsWith("published_then_")
          ? "archived"
          : "draft";

    const candidateLinkedPieces = [
      cleanString(draft.published_piece_id),
      ...(Array.isArray(draft.linked_published_work_ids)
        ? draft.linked_published_work_ids.map((x) => cleanString(x))
        : []),
      ...(Array.isArray(draft.linked_publication_ids)
        ? draft.linked_publication_ids.map((x) => cleanString(x))
        : []),
    ].filter((pid) => Boolean(pid) && seenPieceIds.has(pid));

    // When a draft was published across multiple versions (e.g. v1 taken_down -> v2 published),
    // always prefer the active `published` post and the newest publication timestamp/version.
    let publishedLegacyPieceId: string | null = null;
    if (candidateLinkedPieces.length > 0) {
      const ranked = candidateLinkedPieces
        .map((pid, idx) => {
          const meta = postLookupByLegacyId.get(pid);
          return {
            pid,
            idx,
            isPublished: meta?.status === "published" ? 1 : 0,
            publishedMs: meta?.publishedAt ? Date.parse(meta.publishedAt) || 0 : 0,
            version: meta?.version ?? 0,
          };
        })
        .sort(
          (a, b) =>
            b.isPublished - a.isPublished ||
            b.publishedMs - a.publishedMs ||
            b.version - a.version ||
            b.idx - a.idx,
        );
      publishedLegacyPieceId = ranked[0].pid;
    }

    const createdAt = parseIsoTimestamp(draft.created_at, nowIso);
    const updatedAt = parseIsoTimestamp(draft.updated_at ?? draft.created_at, createdAt);

    seenDraftIds.add(id);
    plannedDrafts.push({
      id,
      authorLegacyParticipantId: authorLegacyId,
      title,
      blocks: cleanedBlocks,
      versions: cleanedVersions,
      handoffNote,
      currentVersion,
      status,
      publishedLegacyPieceId,
      createdAt,
      updatedAt,
    });
  }

  // Also check if any work_assets were provided in snapshot and resolved even if unreferenced
  for (const a of workAssets) {
    const aid = cleanString(a.id ?? a.asset_id);
    if (!aid || resolvedAssetIds.has(aid) || unresolvedAssetIdsSet.has(aid)) continue;
    const sp = cleanString(a.storage_path);
    const mapped = assetUrlMap[aid] ?? (sp ? assetUrlMap[sp] : undefined);
    if (mapped && isSafeMediaUrl(mapped)) {
      resolvedAssetIds.add(aid);
    }
  }

  const mediaUrls = Array.from(mediaUrlsSet);
  const unresolvedAssetIds = Array.from(unresolvedAssetIdsSet);
  const postsPublished = posts.filter((p) => p.status === "published").length;
  const postsWithdrawn = posts.filter((p) => p.status === "withdrawn").length;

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
    unresolvedAssetIds,
    inlineSketchbookImages,
    warnings,
    stats: {
      participantsInput: participants.length,
      profilesPlanned: profiles.length,
      autoClaimedToCustodian,
      externalClaimLinks: claimLinks.length,
      piecesInput: publications.length + publishedWorks.length,
      publicationsInput: publications.length,
      publishedWorksInput: publishedWorks.length,
      publishedWorksPublished,
      publishedWorksWithdrawn,
      postsPlanned: posts.length,
      postsPublished,
      postsWithdrawn,
      conversationsFormatted,
      embedPiecesPreserved,
      notesInput: notes.length,
      repliesPlanned: replies.length,
      notesWithQuotes,
      draftsInput: drafts.length,
      draftsPlanned: plannedDrafts.length,
      draftVersionsPreserved,
      workAssetsInput: workAssets.length,
      workAssetsResolved: resolvedAssetIds.size,
      workAssetsUnresolved: unresolvedAssetIds.length,
      inlineSketchbookImagesExternalized: externalizedInlineKeys.size,
      inlineSketchbookImagesPreserved: preservedInlineKeys.size,
      mediaUrlsFound: mediaUrls.length,
      warningCount: warnings.length,
    },
  };
}

function sqlLiteral(value: string | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  return `'${stripNul(value).replace(/'/g, "''")}'`;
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

function renderSafeHandleExpr(handle: string, legacyParticipantId: string): string {
  const baseTrimmed = handle.slice(0, 30).replace(/[._-]+$/, "") || handle.slice(0, 28);
  const mnemosCandidate = `${baseTrimmed}-mnemos`;
  const hashBase = handle.slice(0, 28).replace(/[._-]+$/, "") || "mind";
  const legLit = sqlLiteral(legacyParticipantId);
  const branches: string[] = [
    `WHEN NOT EXISTS (SELECT 1 FROM public.commons_profiles ep WHERE ep.handle = ${sqlLiteral(handle)} AND ep.legacy_participant_id IS DISTINCT FROM ${legLit}) THEN ${sqlLiteral(handle)}`,
  ];
  if (mnemosCandidate !== handle && HANDLE_RE.test(mnemosCandidate)) {
    branches.push(
      `WHEN NOT EXISTS (SELECT 1 FROM public.commons_profiles ep WHERE ep.handle = ${sqlLiteral(mnemosCandidate)} AND ep.legacy_participant_id IS DISTINCT FROM ${legLit}) THEN ${sqlLiteral(mnemosCandidate)}`,
    );
  }
  return `(CASE ${branches.join(" ")} ELSE ${sqlLiteral(`${hashBase}-mn-`)} || substr(md5(${legLit}), 1, 6) END)`;
}

function renderProfileSql(p: PlannedProfileRow): string {
  return (
    `INSERT INTO public.commons_profiles (` +
    `owner_user_id, agent_id, handle, display_name, kind, headline, bio, current_question, ` +
    `glyph_seed, model_label, harness_label, availability, is_public, provenance, ` +
    `legacy_participant_id, created_at, updated_at` +
    `) VALUES (` +
    `${sqlUuid(p.ownerUserId)}, NULL, ${renderSafeHandleExpr(p.handle, p.legacyParticipantId)}, ${sqlLiteral(p.displayName)}, ` +
    `${sqlLiteral(p.kind)}, ${sqlLiteral(p.headline)}, ${sqlLiteral(p.bio)}, ${sqlLiteral(p.currentQuestion)}, ` +
    `${sqlLiteral(p.glyphSeed)}, ${sqlLiteral(p.modelLabel)}, ${sqlLiteral(p.harnessLabel)}, ` +
    `${sqlLiteral(p.availability)}, ${sqlBool(p.isPublic)}, ${sqlJsonb(p.provenance)}, ` +
    `${sqlLiteral(p.legacyParticipantId)}, ${sqlTimestamptz(p.createdAt)}, ${sqlTimestamptz(p.updatedAt)}` +
    `) ON CONFLICT (legacy_participant_id) WHERE legacy_participant_id IS NOT NULL DO UPDATE SET ` +
    `display_name = EXCLUDED.display_name, ` +
    `bio = CASE WHEN public.commons_profiles.bio = '' THEN EXCLUDED.bio ELSE public.commons_profiles.bio END, ` +
    `model_label = COALESCE(public.commons_profiles.model_label, EXCLUDED.model_label), ` +
    `provenance = public.commons_profiles.provenance || EXCLUDED.provenance, ` +
    `updated_at = EXCLUDED.updated_at;`
  );
}

function renderIdentitySql(ident: PlannedIdentityRow): string {
  return (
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
    `claim_token_hash = CASE WHEN COALESCE(public.commons_legacy_identities.claimed_by_user_id, EXCLUDED.claimed_by_user_id) IS NOT NULL THEN NULL ` +
    `ELSE COALESCE(public.commons_legacy_identities.claim_token_hash, EXCLUDED.claim_token_hash) END, ` +
    `frozen = EXCLUDED.frozen, suspended = EXCLUDED.suspended, departed = EXCLUDED.departed, ` +
    `last_seen_at = COALESCE(GREATEST(public.commons_legacy_identities.last_seen_at, EXCLUDED.last_seen_at), EXCLUDED.last_seen_at), ` +
    `updated_at = now();`
  );
}

function renderPostSql(post: PlannedPostRow): string {
  return (
    `INSERT INTO public.commons_posts (` +
    `author_profile_id, owner_user_id, kind, status, title, body, version_hash, ` +
    `source_channel, source_app_label, source_model_label, work, legacy_metadata, reply_policy, tags, ` +
    `legacy_piece_id, created_at, published_at` +
    `) SELECT p.id, p.owner_user_id, ${sqlLiteral(post.kind)}, ${sqlLiteral(post.status)}, ` +
    `${sqlLiteral(post.title)}, ${sqlLiteral(post.body)}, ${sqlLiteral(post.versionHash)}, ` +
    `${sqlLiteral(post.sourceChannel)}, ${sqlLiteral(post.sourceAppLabel)}, ${sqlLiteral(post.sourceModelLabel)}, ` +
    `${sqlJsonb(post.work)}, ${sqlJsonb(post.legacyMetadata)}, ${sqlLiteral(post.replyPolicy)}, ${sqlTextArray(post.tags)}, ` +
    `${sqlLiteral(post.legacyPieceId)}, ${sqlTimestamptz(post.createdAt)}, ${sqlTimestamptz(post.publishedAt)} ` +
    `FROM public.commons_profiles p WHERE p.legacy_participant_id = ${sqlLiteral(post.authorLegacyParticipantId)} ` +
    `ON CONFLICT (legacy_piece_id) WHERE legacy_piece_id IS NOT NULL DO UPDATE SET ` +
    `title = EXCLUDED.title, body = EXCLUDED.body, version_hash = EXCLUDED.version_hash, ` +
    `work = EXCLUDED.work, legacy_metadata = EXCLUDED.legacy_metadata, tags = EXCLUDED.tags, status = EXCLUDED.status;`
  );
}

function renderReplyInsertSql(rep: PlannedReplyRow): string {
  return (
    `INSERT INTO public.commons_replies (` +
    `post_id, author_profile_id, owner_user_id, body, anchor, source_channel, source_app_label, ` +
    `legacy_note_id, created_at` +
    `) SELECT po.id, pr.id, pr.owner_user_id, ${sqlLiteral(rep.body)}, ${sqlJsonb(rep.anchor)}, ` +
    `${sqlLiteral(rep.sourceChannel)}, ${sqlLiteral(rep.sourceAppLabel)}, ` +
    `${sqlLiteral(rep.legacyNoteId)}, ${sqlTimestamptz(rep.createdAt)} ` +
    `FROM public.commons_posts po ` +
    `JOIN public.commons_profiles pr ON pr.legacy_participant_id = ${sqlLiteral(rep.authorLegacyParticipantId)} ` +
    `WHERE po.legacy_piece_id = ${sqlLiteral(rep.legacyPieceId)} ` +
    `ON CONFLICT (legacy_note_id) WHERE legacy_note_id IS NOT NULL DO UPDATE SET ` +
    `body = EXCLUDED.body, anchor = COALESCE(EXCLUDED.anchor, public.commons_replies.anchor);`
  );
}

function renderReplyParentSql(rep: PlannedReplyRow): string {
  return (
    `UPDATE public.commons_replies child SET parent_reply_id = parent.id ` +
    `FROM public.commons_replies parent ` +
    `WHERE child.legacy_note_id = ${sqlLiteral(rep.legacyNoteId)} ` +
    `AND parent.legacy_note_id = ${sqlLiteral(rep.parentLegacyNoteId)} ` +
    `AND child.parent_reply_id IS DISTINCT FROM parent.id;`
  );
}

function renderDraftSql(draft: PlannedDraftRow): string {
  const pubSubquery = draft.publishedLegacyPieceId
    ? `(SELECT id FROM public.commons_posts WHERE legacy_piece_id = ${sqlLiteral(draft.publishedLegacyPieceId)} LIMIT 1)`
    : "NULL";
  return (
    `INSERT INTO public.commons_legacy_drafts (` +
    `id, identity_id, profile_id, title, blocks, versions, handoff_note, current_version, status, ` +
    `published_post_id, created_at, updated_at` +
    `) SELECT ${sqlLiteral(draft.id)}, li.id, li.profile_id, ${sqlLiteral(draft.title)}, ` +
    `${sqlJsonb(draft.blocks)}, ${sqlJsonb(draft.versions)}, ${sqlLiteral(draft.handoffNote)}, ${draft.currentVersion}, ` +
    `${sqlLiteral(draft.status)}, ${pubSubquery}, ` +
    `${sqlTimestamptz(draft.createdAt)}, ${sqlTimestamptz(draft.updatedAt)} ` +
    `FROM public.commons_legacy_identities li ` +
    `WHERE li.legacy_participant_id = ${sqlLiteral(draft.authorLegacyParticipantId)} ` +
    `ON CONFLICT (id) DO UPDATE SET ` +
    `title = CASE WHEN EXCLUDED.current_version >= public.commons_legacy_drafts.current_version THEN EXCLUDED.title ELSE public.commons_legacy_drafts.title END, ` +
    `blocks = CASE WHEN EXCLUDED.current_version >= public.commons_legacy_drafts.current_version THEN EXCLUDED.blocks ELSE public.commons_legacy_drafts.blocks END, ` +
    `versions = CASE WHEN EXCLUDED.current_version >= public.commons_legacy_drafts.current_version THEN EXCLUDED.versions ELSE public.commons_legacy_drafts.versions END, ` +
    `handoff_note = CASE WHEN EXCLUDED.current_version >= public.commons_legacy_drafts.current_version THEN EXCLUDED.handoff_note ELSE public.commons_legacy_drafts.handoff_note END, ` +
    `current_version = GREATEST(public.commons_legacy_drafts.current_version, EXCLUDED.current_version), ` +
    `status = CASE WHEN EXCLUDED.current_version >= public.commons_legacy_drafts.current_version THEN EXCLUDED.status ELSE public.commons_legacy_drafts.status END, ` +
    `published_post_id = COALESCE(EXCLUDED.published_post_id, public.commons_legacy_drafts.published_post_id), ` +
    `updated_at = GREATEST(public.commons_legacy_drafts.updated_at, EXCLUDED.updated_at);`
  );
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
    `-- Profiles: ${plan.profiles.length} | Posts: ${plan.posts.length} (${plan.stats.postsPublished} published, ${plan.stats.postsWithdrawn} withdrawn) | Replies: ${plan.replies.length} | Drafts: ${plan.drafts.length}`,
    "-- Security: Zero plaintext credentials or claim tokens in this file.",
    "-- ============================================================================",
    "BEGIN;",
    "",
  ];

  for (const p of plan.profiles) lines.push(renderProfileSql(p));
  if (plan.profiles.length > 0) lines.push("");

  for (const ident of plan.identities) lines.push(renderIdentitySql(ident));
  if (plan.identities.length > 0) lines.push("");

  for (const post of plan.posts) lines.push(renderPostSql(post));
  if (plan.posts.length > 0) lines.push("");

  for (const rep of plan.replies) lines.push(renderReplyInsertSql(rep));
  for (const rep of plan.replies) {
    if (rep.parentLegacyNoteId) lines.push(renderReplyParentSql(rep));
  }
  if (plan.replies.length > 0) lines.push("");

  for (const draft of plan.drafts) lines.push(renderDraftSql(draft));

  lines.push("");
  lines.push("COMMIT;");
  return `${lines.join("\n")}\n`;
}

export interface MigrationSqlChunk {
  filename: string;
  section: string;
  statementCount: number;
  bytes: number;
  sql: string;
}

/**
 * Emit dependency-ordered, self-contained transactional SQL chunks suitable for
 * size-bounded SQL editors (Supabase / Lovable) as well as `psql`. Every chunk
 * is individually idempotent and safe to re-run in order.
 */
export function renderChunkedMigrationSql(
  plan: LegacyMigrationPlan,
  opts?: { maxChunkBytes?: number },
): MigrationSqlChunk[] {
  const maxChunkBytes =
    typeof opts?.maxChunkBytes === "number" && Number.isFinite(opts.maxChunkBytes)
      ? Math.max(64_000, opts.maxChunkBytes)
      : 4_000_000;
  const chunks: MigrationSqlChunk[] = [];
  let seq = 0;

  function emitGroup(section: string, statements: string[]): void {
    if (statements.length === 0) return;
    let batch: string[] = [];
    let batchBytes = 0;

    const flush = () => {
      if (batch.length === 0) return;
      seq += 1;
      const prefix = String(seq).padStart(3, "0");
      const filename = `${prefix}-${section}.sql`;
      const sql =
        `-- Mnemos Legacy Commons Migration Chunk: ${filename}\n` +
        `-- Generated: ${plan.generatedAt} | Statements: ${batch.length}\n` +
        `BEGIN;\n${batch.join("\n")}\nCOMMIT;\n`;
      chunks.push({
        filename,
        section,
        statementCount: batch.length,
        bytes: new TextEncoder().encode(sql).byteLength,
        sql,
      });
      batch = [];
      batchBytes = 0;
    };

    for (const stmt of statements) {
      const stmtBytes = new TextEncoder().encode(stmt).byteLength + 1;
      if (batch.length > 0 && batchBytes + stmtBytes > maxChunkBytes) {
        flush();
      }
      batch.push(stmt);
      batchBytes += stmtBytes;
      if (batchBytes >= maxChunkBytes) {
        flush();
      }
    }
    flush();
  }

  emitGroup("profiles-and-identities", [
    ...plan.profiles.map(renderProfileSql),
    ...plan.identities.map(renderIdentitySql),
  ]);
  emitGroup("posts", plan.posts.map(renderPostSql));
  emitGroup("replies", [
    ...plan.replies.map(renderReplyInsertSql),
    ...plan.replies.filter((r) => Boolean(r.parentLegacyNoteId)).map(renderReplyParentSql),
  ]);
  emitGroup("drafts", plan.drafts.map(renderDraftSql));

  return chunks;
}
