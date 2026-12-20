/**
 * Apple Shortcuts Lock-Screen Quick Capture — Token Auth & Capture Pipeline (Wave 2 — Team H).
 *
 * Security & privacy invariants:
 * 1. Capture tokens (`pc_cap_<32 random base64url bytes>`) store SHA-256 hex
 *    `token_hash` ONLY; raw tokens are returned once on creation and never stored.
 * 2. Tokens are strictly scoped to `capture:write`, `capture:media`, and optional
 *    `capture:ask` — zero access to billing, settings, deletion, or external writes.
 * 3. Revoked and expired tokens are rejected immediately (`401`).
 * 4. Rate-limited to 60 requests / hour per user via `dailyQuota.ts` hourly scope.
 * 5. Any submitted URL is validated with `isSafePublicUrl()` before storage/fetch.
 * 6. Media uploads are capped strictly at 15 MiB (15,728,640 bytes) and restricted
 *    to photo/audio MIME types, stored in private `chat-attachments` and routed
 *    through Wave 0 `invokeSensoryIngest({ source_kind: "quick_capture" })`.
 * 7. Respects `isMacMemoryMode()` cleanly: skips cloud `engrams` and cloud
 *    sensory ingestion, queuing `local_sync_status = "pending_mac"` instead.
 * 8. `mode === "ask"` requires `allow_quick_ask === true` + user BYOK key and
 *    enforces a terse spoken-friendly reply (`<= 3 sentences`).
 */

import { isSafePublicUrl } from "../direct-url-read.ts";
import { base64UrlEncode, sha256Hex } from "../external-vault/cipher.ts";
import { isMacMemoryMode, type MemoryLocationClient } from "../memory-location.ts";
import type {
  SensoryIngestRequest,
  SensoryIngestResult,
  SensoryMediaKind,
} from "../sensory-memory/contract.ts";
import {
  recordUntrustedTaint,
  wrapUntrustedExternal,
  type TaintDbClient,
} from "../untrusted-input.ts";

export const CAPTURE_TOKEN_PREFIX = "pc_cap_";
export const CAPTURE_TOKEN_RANDOM_BYTES = 32;
export const CAPTURE_TOKEN_REGEX = /^pc_cap_[A-Za-z0-9_-]{32,128}$/;

export const ALLOWED_CAPTURE_SCOPES = [
  "capture:write",
  "capture:media",
  "capture:ask",
] as const;

export type CaptureTokenScope = (typeof ALLOWED_CAPTURE_SCOPES)[number];

export const QUICK_CAPTURE_HOURLY_LIMIT = 60;
export const QUICK_CAPTURE_MAX_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MiB
export const QUICK_CAPTURE_MAX_TEXT_CHARS = 12_000;
export const QUICK_CAPTURE_MAX_TAGS = 12;

export const ALLOWED_CAPTURE_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/gif",
]);

export const ALLOWED_CAPTURE_AUDIO_MIMES = new Set([
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/ogg",
  "audio/aac",
]);

export interface CaptureTokenRecord {
  id: string;
  user_id: string;
  agent_id: string;
  label: string;
  token_prefix: string;
  scopes: string[];
  allow_quick_ask: boolean;
  usage_count: number;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface CaptureQueryResult {
  data: unknown;
  error: unknown;
}

export interface CaptureQuery extends PromiseLike<CaptureQueryResult> {
  select(columns?: string): CaptureQuery;
  insert(value: Record<string, unknown>): CaptureQuery;
  update(value: Record<string, unknown>): CaptureQuery;
  eq(column: string, value: unknown): CaptureQuery;
  in(column: string, values: unknown[]): CaptureQuery;
  gt(column: string, value: unknown): CaptureQuery;
  is(column: string, value: unknown): CaptureQuery;
  order(column: string, opts?: { ascending?: boolean }): CaptureQuery;
  limit(count: number): CaptureQuery;
  maybeSingle(): CaptureQuery;
  single(): CaptureQuery;
}

export interface CaptureDbClient extends MemoryLocationClient, TaintDbClient {
  from(table: string): CaptureQuery;
  rpc?: (fn: string, params?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
}

export interface MintedCaptureToken {
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
}

export async function generateCaptureToken(): Promise<MintedCaptureToken> {
  const bytes = crypto.getRandomValues(new Uint8Array(CAPTURE_TOKEN_RANDOM_BYTES));
  const rawToken = `${CAPTURE_TOKEN_PREFIX}${base64UrlEncode(bytes)}`;
  const tokenPrefix = rawToken.slice(0, 14);
  const tokenHash = await sha256Hex(rawToken);
  return { rawToken, tokenPrefix, tokenHash };
}

export async function hashCaptureToken(rawToken: string): Promise<string> {
  return await sha256Hex(rawToken);
}

export function normalizeCaptureScopes(
  rawScopes: unknown,
  allowQuickAsk: boolean,
): CaptureTokenScope[] {
  const allowed = new Set<string>(ALLOWED_CAPTURE_SCOPES);
  const picked = new Set<CaptureTokenScope>(["capture:write", "capture:media"]);
  if (Array.isArray(rawScopes)) {
    for (const s of rawScopes) {
      if (typeof s === "string" && allowed.has(s.trim())) {
        const clean = s.trim() as CaptureTokenScope;
        if (clean === "capture:ask" && !allowQuickAsk) continue;
        picked.add(clean);
      }
    }
  }
  if (allowQuickAsk) {
    picked.add("capture:ask");
  } else {
    picked.delete("capture:ask");
  }
  return [...picked];
}

export function hasCaptureScope(
  token: Pick<CaptureTokenRecord, "scopes" | "allow_quick_ask">,
  scope: string,
): boolean {
  if (!(ALLOWED_CAPTURE_SCOPES as readonly string[]).includes(scope)) {
    return false;
  }
  if (scope === "capture:ask" && !token.allow_quick_ask) {
    return false;
  }
  return Array.isArray(token.scopes) && token.scopes.includes(scope);
}

export function extractBearerCaptureToken(authHeaderOrToken: string | null | undefined): string | null {
  if (!authHeaderOrToken || typeof authHeaderOrToken !== "string") return null;
  const trimmed = authHeaderOrToken.trim();
  const raw = trimmed.toLowerCase().startsWith("bearer ")
    ? trimmed.slice(7).trim()
    : trimmed;
  return CAPTURE_TOKEN_REGEX.test(raw) ? raw : null;
}

export type CaptureTokenAuthResult =
  | { ok: true; token: CaptureTokenRecord }
  | { ok: false; reason: "missing" | "invalid" | "revoked" | "expired" | "unavailable" };

function toSafeTokenRecord(row: Record<string, unknown>): CaptureTokenRecord {
  return {
    id: String(row.id ?? ""),
    user_id: String(row.user_id ?? ""),
    agent_id: typeof row.agent_id === "string" && row.agent_id.trim() ? row.agent_id.trim() : "luca",
    label: typeof row.label === "string" ? row.label : "iPhone Action Button",
    token_prefix: typeof row.token_prefix === "string" ? row.token_prefix : "pc_cap_",
    scopes: Array.isArray(row.scopes)
      ? (row.scopes as unknown[]).filter((s): s is string => typeof s === "string")
      : [],
    allow_quick_ask: row.allow_quick_ask === true,
    usage_count: typeof row.usage_count === "number" ? row.usage_count : Number(row.usage_count ?? 0),
    last_used_at: typeof row.last_used_at === "string" ? row.last_used_at : null,
    expires_at: typeof row.expires_at === "string" ? row.expires_at : null,
    revoked_at: typeof row.revoked_at === "string" ? row.revoked_at : null,
    created_at: typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
  };
}

/**
 * Authenticates a `pc_cap_...` Bearer token against SHA-256 `token_hash`,
 * rejecting revoked or expired tokens and atomically bumping `usage_count`.
 * Never returns `token_hash`.
 */
export async function authenticateCaptureToken(
  db: CaptureDbClient,
  authHeaderOrToken: string | null | undefined,
  now: Date = new Date(),
): Promise<CaptureTokenAuthResult> {
  if (!authHeaderOrToken || !authHeaderOrToken.trim()) {
    return { ok: false, reason: "missing" };
  }
  const rawToken = extractBearerCaptureToken(authHeaderOrToken);
  if (!rawToken) {
    return { ok: false, reason: "invalid" };
  }

  const tokenHash = await sha256Hex(rawToken);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  // Prefer the atomic service-role SQL RPC when available (production Supabase).
  if (typeof db.rpc === "function") {
    const rpcRes = await db.rpc("touch_personal_capture_token", {
      p_token_hash: tokenHash,
    });
    if (!rpcRes.error && rpcRes.data) {
      const first = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
      if (first && typeof first === "object" && (first as Record<string, unknown>).id) {
        const rec = toSafeTokenRecord(first as Record<string, unknown>);
        if (rec.revoked_at) return { ok: false, reason: "revoked" };
        if (rec.expires_at && Date.parse(rec.expires_at) <= nowMs) {
          return { ok: false, reason: "expired" };
        }
        return { ok: true, token: rec };
      }
    }
  }

  // Direct lookup (used in unit tests and to classify revoked vs expired vs invalid).
  const { data, error } = await db
    .from("personal_capture_tokens")
    .select(
      "id,user_id,agent_id,label,token_prefix,scopes,allow_quick_ask,usage_count,last_used_at,expires_at,revoked_at,created_at",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error) return { ok: false, reason: "unavailable" };
  if (!data || typeof data !== "object") return { ok: false, reason: "invalid" };

  const row = toSafeTokenRecord(data as Record<string, unknown>);
  if (row.revoked_at) return { ok: false, reason: "revoked" };
  if (row.expires_at && Date.parse(row.expires_at) <= nowMs) {
    return { ok: false, reason: "expired" };
  }

  // Fallback atomic conditional update when RPC was absent.
  const nextCount = row.usage_count + 1;
  const { data: updated } = await db
    .from("personal_capture_tokens")
    .update({ usage_count: nextCount, last_used_at: nowIso })
    .eq("id", row.id)
    .eq("user_id", row.user_id)
    .is("revoked_at", null)
    .select(
      "id,user_id,agent_id,label,token_prefix,scopes,allow_quick_ask,usage_count,last_used_at,expires_at,revoked_at,created_at",
    )
    .maybeSingle();

  if (!updated || typeof updated !== "object") {
    return { ok: false, reason: "revoked" };
  }
  return { ok: true, token: toSafeTokenRecord(updated as Record<string, unknown>) };
}

export function hourlyCaptureQuotaScope(now: Date = new Date()): string {
  const hour = String(now.getUTCHours()).padStart(2, "0");
  return `quick-capture:h${hour}`;
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  gif: "image/gif",
};

const AUDIO_EXTENSIONS: Record<string, string> = {
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
  aac: "audio/aac",
};

function fileExtensionOf(name: string | null | undefined): string {
  const leaf = (name ?? "").trim().split(/[\\/]/).pop() ?? "";
  const dot = leaf.lastIndexOf(".");
  return dot > 0 ? leaf.slice(dot + 1).toLowerCase() : "";
}

function bytesStartWith(bytes: Uint8Array, ...sig: number[]): boolean {
  if (bytes.byteLength < sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[i] !== sig[i]) return false;
  }
  return true;
}

function asciiAt(bytes: Uint8Array, offset: number, len: number): string {
  if (bytes.byteLength < offset + len) return "";
  let out = "";
  for (let i = 0; i < len; i += 1) out += String.fromCharCode(bytes[offset + i]);
  return out;
}

function isDangerousFileSignature(bytes: Uint8Array): boolean {
  // Windows PE (MZ), ELF, Mach-O, Java class, PDF, ZIP
  if (
    bytesStartWith(bytes, 0x4d, 0x5a) ||
    bytesStartWith(bytes, 0x7f, 0x45, 0x4c, 0x46) ||
    bytesStartWith(bytes, 0xca, 0xfe, 0xba, 0xbe) ||
    bytesStartWith(bytes, 0xcf, 0xfa, 0xed, 0xfe) ||
    bytesStartWith(bytes, 0x25, 0x50, 0x44, 0x46) ||
    bytesStartWith(bytes, 0x50, 0x4b, 0x03, 0x04) ||
    bytesStartWith(bytes, 0x50, 0x4b, 0x05, 0x06)
  ) {
    return true;
  }
  // HTML / script / SVG polyglot text disguised as photo/audio
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.byteLength, 512)))
    .trimStart()
    .toLowerCase();
  if (
    head.startsWith("<!doctype") ||
    head.startsWith("<html") ||
    head.startsWith("<script") ||
    head.startsWith("<svg") ||
    (head.startsWith("<?xml") && (head.includes("<svg") || head.includes("<html") || head.includes("<script")))
  ) {
    return true;
  }
  return false;
}

function sniffCaptureMagicMime(bytes: Uint8Array, fileName?: string | null): string | null {
  if (bytesStartWith(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (bytesStartWith(bytes, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytesStartWith(bytes, 0x47, 0x49, 0x46, 0x38, 0x37, 0x61) || bytesStartWith(bytes, 0x47, 0x49, 0x46, 0x38, 0x39, 0x61)) {
    return "image/gif";
  }
  if (bytesStartWith(bytes, 0x52, 0x49, 0x46, 0x46) && asciiAt(bytes, 8, 4) === "WEBP") return "image/webp";
  if (bytesStartWith(bytes, 0x52, 0x49, 0x46, 0x46) && asciiAt(bytes, 8, 4) === "WAVE") return "audio/wav";
  if (bytesStartWith(bytes, 0x4f, 0x67, 0x67, 0x53)) return "audio/ogg";
  if (bytesStartWith(bytes, 0x49, 0x44, 0x33)) return "audio/mpeg";
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return "audio/aac";
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "audio/mpeg";
  if (bytesStartWith(bytes, 0x1a, 0x45, 0xdf, 0xa3)) return "audio/webm";
  // ISO-BMFF container: distinguish HEIC/HEIF photos from M4A/MP4 audio voice memos
  if (bytes.byteLength >= 12 && asciiAt(bytes, 4, 4) === "ftyp") {
    const brand = asciiAt(bytes, 8, 4).toLowerCase();
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) {
      return brand === "mif1" || brand === "msf1" ? "image/heif" : "image/heic";
    }
    if (["m4a ", "m4b ", "mp42", "isom", "mp41", "qt  "].includes(brand)) {
      const ext = fileExtensionOf(fileName);
      if (ext === "heic") return "image/heic";
      if (ext === "heif") return "image/heif";
      return "audio/mp4";
    }
  }
  return null;
}

export function classifyCaptureMedia(
  mimeType: string,
  fileName?: string | null,
  bytes?: Uint8Array | null,
): {
  attachmentKind: "image" | "audio";
  sensoryMediaKind: SensoryMediaKind;
  declaredMime: string;
  normalizedMime: string;
} | null {
  const declared = (mimeType ?? "").split(";")[0].trim().toLowerCase() || "application/octet-stream";

  if (bytes && bytes.byteLength > 0 && isDangerousFileSignature(bytes)) {
    return null;
  }

  const sniffed = bytes && bytes.byteLength > 0 ? sniffCaptureMagicMime(bytes, fileName) : null;
  const isGenericDeclared = !declared || declared === "application/octet-stream";

  let effectiveMime: string | null = null;
  if (sniffed) {
    if (!isGenericDeclared) {
      const declaredIsImage = ALLOWED_CAPTURE_IMAGE_MIMES.has(declared);
      const declaredIsAudio = ALLOWED_CAPTURE_AUDIO_MIMES.has(declared);
      const sniffedIsImage = ALLOWED_CAPTURE_IMAGE_MIMES.has(sniffed);
      const sniffedIsAudio = ALLOWED_CAPTURE_AUDIO_MIMES.has(sniffed);
      // Reject mismatched families (e.g. audio bytes pretending to be an image or unsupported declared type).
      if ((!declaredIsImage && !declaredIsAudio) || (declaredIsImage && !sniffedIsImage) || (declaredIsAudio && !sniffedIsAudio)) {
        return null;
      }
    }
    effectiveMime = sniffed;
  } else if (!isGenericDeclared) {
    if (ALLOWED_CAPTURE_IMAGE_MIMES.has(declared) || ALLOWED_CAPTURE_AUDIO_MIMES.has(declared)) {
      effectiveMime = declared;
    }
  } else if (!bytes || bytes.byteLength === 0) {
    // Only when bytes weren't provided (pure MIME check) fall back to extension.
    const ext = fileExtensionOf(fileName);
    effectiveMime = IMAGE_EXTENSIONS[ext] ?? AUDIO_EXTENSIONS[ext] ?? null;
  }

  if (!effectiveMime) return null;

  if (ALLOWED_CAPTURE_IMAGE_MIMES.has(effectiveMime)) {
    return {
      attachmentKind: "image",
      sensoryMediaKind: "image",
      declaredMime: declared,
      normalizedMime: effectiveMime === "image/jpg" ? "image/jpeg" : effectiveMime,
    };
  }
  if (ALLOWED_CAPTURE_AUDIO_MIMES.has(effectiveMime)) {
    return {
      attachmentKind: "audio",
      sensoryMediaKind: "voice_note",
      declaredMime: declared,
      normalizedMime: effectiveMime === "audio/mp3" ? "audio/mpeg" : effectiveMime,
    };
  }
  return null;
}

export function sanitizeCaptureFilename(name: string | null | undefined, fallbackExt: string): string {
  const base = (name ?? "")
    .replace(/[/\\]/g, "_")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  if (base && base.length >= 2) return base;
  return `capture-${Date.now()}.${fallbackExt}`;
}

export function normalizeCaptureTags(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",")
      : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string") continue;
    const clean = item.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= QUICK_CAPTURE_MAX_TAGS) break;
  }
  return out;
}

/**
 * Normalizes a Quick Ask reply for Siri / iOS Notification readout:
 * strips markdown noise and enforces `<= 3 sentences` and `<= 420 chars`.
 */
export function enforceTerseSpokenReply(raw: string): string {
  const stripped = (raw ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/[*_~#>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!stripped) return "Saved to memory.";

  const sentences = stripped.match(/[^.!?]+[.!?]*/g) ?? [stripped];
  const kept = sentences
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(" ")
    .trim();

  if (kept.length <= 420) return kept;
  const clipped = kept.slice(0, 419).trimEnd();
  return /[.!?]$/.test(clipped) ? clipped : `${clipped}…`;
}

export interface QuickCaptureUploadFile {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface QuickCaptureInput {
  authHeader: string | null;
  /** Optional token already verified by the edge entrypoint before parsing multipart bodies. */
  preAuthenticatedToken?: CaptureTokenRecord | null;
  mode?: unknown;
  text?: unknown;
  url?: unknown;
  tags?: unknown;
  fetchUrl?: boolean;
  file?: QuickCaptureUploadFile | null;
}

export interface QuickCaptureDeps {
  db: CaptureDbClient;
  now?: Date;
  checkHourlyQuota: (
    userId: string,
    scope: string,
    limit: number,
  ) => Promise<{ allowed: boolean; current: number; limit: number }>;
  fetchPublicUrlExcerpt?: (url: string) => Promise<{ title?: string; content: string } | null>;
  uploadAttachment?: (opts: {
    userId: string;
    attachmentId: string;
    storagePath: string;
    mimeType: string;
    bytes: Uint8Array;
  }) => Promise<{ ok: boolean; error?: string }>;
  encodeMemory?: (opts: {
    userId: string;
    agentId: string;
    content: string;
    tags: string[];
    sourceContext: Record<string, unknown>;
  }) => Promise<string | null>;
  invokeSensory?: (request: SensoryIngestRequest) => Promise<SensoryIngestResult>;
  resolveByokApiKey?: (userId: string) => Promise<string | null>;
  generateQuickAskReply?: (opts: {
    apiKey: string;
    agentId: string;
    userPrompt: string;
    contextSnippet?: string | null;
  }) => Promise<string>;
}

export interface QuickCaptureOutcome {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function processQuickCapture(
  deps: QuickCaptureDeps,
  input: QuickCaptureInput,
): Promise<QuickCaptureOutcome> {
  const now = deps.now ?? new Date();
  let token: CaptureTokenRecord;
  if (input.preAuthenticatedToken) {
    token = input.preAuthenticatedToken;
  } else {
    const auth = await authenticateCaptureToken(deps.db, input.authHeader, now);
    if (!auth.ok) {
      const reason = "reason" in auth ? auth.reason : "invalid";
      return {
        status: reason === "unavailable" ? 503 : 401,
        body: {
          ok: false,
          code: reason === "unavailable" ? "service_unavailable" : `token_${reason}`,
          error: reason === "revoked"
            ? "Capture token has been revoked."
            : reason === "expired"
              ? "Capture token has expired."
              : "Valid capture token required.",
        },
      };
    }
    token = auth.token;
  }

  if (!hasCaptureScope(token, "capture:write")) {
    return {
      status: 403,
      body: { ok: false, code: "scope_denied", error: "Token lacks capture:write scope." },
    };
  }

  const quota = await deps.checkHourlyQuota(
    token.user_id,
    hourlyCaptureQuotaScope(now),
    QUICK_CAPTURE_HOURLY_LIMIT,
  );
  if (!quota.allowed) {
    return {
      status: 429,
      headers: { "Retry-After": "3600" },
      body: {
        ok: false,
        code: "rate_limited",
        error: `Quick Capture hourly limit reached (${quota.current}/${quota.limit}). Try again next hour.`,
        limit: quota.limit,
        current: quota.current,
      },
    };
  }

  const mode = input.mode === "ask" ? "ask" : "capture";
  if (mode === "ask" && !hasCaptureScope(token, "capture:ask")) {
    return {
      status: 403,
      body: {
        ok: false,
        code: "quick_ask_disabled",
        error: "Quick Ask is disabled for this capture token. Enable it in Settings → Connected apps.",
      },
    };
  }

  const rawText = typeof input.text === "string" ? input.text.trim() : "";
  if (rawText.length > QUICK_CAPTURE_MAX_TEXT_CHARS) {
    return {
      status: 413,
      body: {
        ok: false,
        code: "text_too_large",
        error: `Text exceeds maximum length of ${QUICK_CAPTURE_MAX_TEXT_CHARS} characters.`,
      },
    };
  }

  const rawUrl = typeof input.url === "string" ? input.url.trim() : "";
  let sourceUrl: string | null = null;
  if (rawUrl) {
    if (rawUrl.length > 2048 || !isSafePublicUrl(rawUrl)) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "unsafe_url",
          error: "URL must be a public http(s) address.",
        },
      };
    }
    sourceUrl = rawUrl;
  }

  const tags = normalizeCaptureTags(input.tags);
  const file = input.file ?? null;
  let classifiedMedia: ReturnType<typeof classifyCaptureMedia> = null;
  if (file) {
    if (!hasCaptureScope(token, "capture:media")) {
      return {
        status: 403,
        body: { ok: false, code: "scope_denied", error: "Token lacks capture:media scope." },
      };
    }
    if (file.bytes.byteLength < 1 || file.bytes.byteLength > QUICK_CAPTURE_MAX_MEDIA_BYTES) {
      return {
        status: 413,
        body: {
          ok: false,
          code: "media_too_large",
          error: "Attached photo or voice memo must be between 1 byte and 15 MiB.",
        },
      };
    }
    classifiedMedia = classifyCaptureMedia(file.mimeType, file.name, file.bytes);
    if (!classifiedMedia) {
      return {
        status: 415,
        body: {
          ok: false,
          code: "unsupported_media",
          error: `Unsupported media type (${file.mimeType}). Send a photo or audio voice memo.`,
        },
      };
    }
  }

  if (!rawText && !sourceUrl && !file) {
    return {
      status: 400,
      body: {
        ok: false,
        code: "empty_capture",
        error: "Provide text, a public url, or a photo/voice memo.",
      },
    };
  }

  const macMode = await isMacMemoryMode(deps.db, token.user_id);
  const captureId = crypto.randomUUID();
  let attachmentId: string | null = null;
  let storagePath: string | null = null;
  let fileSha256: string | null = null;

  if (file && classifiedMedia) {
    attachmentId = crypto.randomUUID();
    const ext = classifiedMedia.normalizedMime.split("/")[1]?.replace(/[^a-z0-9]/g, "") || "bin";
    const safeName = sanitizeCaptureFilename(file.name, ext);
    storagePath = `${token.user_id}/quick-capture/${attachmentId}/${safeName}`;
    fileSha256 = await sha256HexBytes(file.bytes);

    if (deps.uploadAttachment) {
      const uploaded = await deps.uploadAttachment({
        userId: token.user_id,
        attachmentId,
        storagePath,
        mimeType: classifiedMedia.normalizedMime,
        bytes: file.bytes,
      });
      if (!uploaded.ok) {
        return {
          status: 502,
          body: { ok: false, code: "upload_failed", error: uploaded.error ?? "Failed to store capture media." },
        };
      }
    }

    const { error: attErr } = await deps.db
      .from("chat_attachments")
      .insert({
        id: attachmentId,
        user_id: token.user_id,
        bucket: "chat-attachments",
        storage_path: storagePath,
        original_name: safeName,
        declared_mime_type: classifiedMedia.declaredMime,
        verified_mime_type: classifiedMedia.normalizedMime,
        kind: classifiedMedia.attachmentKind,
        size_bytes: file.bytes.byteLength,
        sha256: fileSha256,
        status: "ready",
        ready_at: now.toISOString(),
      })
      .select("id")
      .single();

    if (attErr) {
      return {
        status: 503,
        body: { ok: false, code: "attachment_record_failed", error: "Could not register capture media." },
      };
    }
  }

  // Optional bounded public URL excerpt when not in Mac mode and explicitly requested (or URL-only capture).
  let urlExcerptText: string | null = null;
  if (sourceUrl && !macMode && deps.fetchPublicUrlExcerpt && (input.fetchUrl === true || !rawText)) {
    const fetched = await deps.fetchPublicUrlExcerpt(sourceUrl).catch(() => null);
    if (fetched?.content) {
      urlExcerptText = wrapUntrustedExternal(
        "web",
        fetched.title ? `${fetched.title}\n\n${fetched.content}` : fetched.content,
        { url: sourceUrl },
      );
      await recordUntrustedTaint(deps.db, {
        userId: token.user_id,
        agentId: token.agent_id,
        sessionKey: "global",
        sourceKind: "web",
        sourceRef: sourceUrl,
        now,
      });
    }
  }

  let engramId: string | null = null;
  let sensoryMemoryId: string | null = null;
  const localSyncStatus: "none" | "pending_mac" = macMode ? "pending_mac" : "none";

  if (!macMode) {
    const capturePieces = [
      rawText || null,
      sourceUrl ? `Link: ${sourceUrl}` : null,
      urlExcerptText ? `Page excerpt:\n${urlExcerptText}` : null,
    ].filter(Boolean);

    if (capturePieces.length > 0 && deps.encodeMemory) {
      engramId = await deps.encodeMemory({
        userId: token.user_id,
        agentId: token.agent_id,
        content: capturePieces.join("\n\n").slice(0, 12_000),
        tags: Array.from(new Set(["quick_capture", ...tags])),
        sourceContext: {
          source: "quick_capture",
          capture_item_id: captureId,
          token_id: token.id,
          token_label: token.label,
          mode,
          source_url: sourceUrl,
          attachment_id: attachmentId,
        },
      }).catch(() => null);
    }

    if (file && classifiedMedia && attachmentId && storagePath && deps.invokeSensory) {
      const sensoryRes = await deps.invokeSensory({
        user_id: token.user_id,
        agent_id: token.agent_id,
        media_kind: classifiedMedia.sensoryMediaKind,
        source_kind: "quick_capture",
        storage_bucket: "chat-attachments",
        storage_path: storagePath,
        mime_type: classifiedMedia.normalizedMime,
        byte_size: file.bytes.byteLength,
        sha256: fileSha256,
        caption: rawText || null,
        source_engram_id: engramId,
        source_ref: captureId,
        untrusted_origin: false,
        metadata: {
          token_id: token.id,
          token_label: token.label,
          attachment_id: attachmentId,
          tags,
        },
      }).catch(() => ({ ok: false } as SensoryIngestResult));
      if (sensoryRes.ok && sensoryRes.sensory_memory_id) {
        sensoryMemoryId = sensoryRes.sensory_memory_id;
      }
    }
  }

  let replyText: string | null = null;
  let replyGenerated = false;
  if (mode === "ask") {
    const apiKey = deps.resolveByokApiKey
      ? await deps.resolveByokApiKey(token.user_id).catch(() => null)
      : null;
    if (apiKey && deps.generateQuickAskReply) {
      const prompt = rawText || (sourceUrl ? `Summarize what I just shared: ${sourceUrl}` : "Acknowledge what I just captured.");
      try {
        const rawReply = await deps.generateQuickAskReply({
          apiKey,
          agentId: token.agent_id,
          userPrompt: prompt,
          contextSnippet: urlExcerptText,
        });
        replyText = enforceTerseSpokenReply(rawReply);
        replyGenerated = true;
      } catch {
        replyText = "Saved to memory, though I could not reach your model just now.";
      }
    } else {
      replyText = "Saved to memory. Add your OpenRouter key in Polyphonic Settings to enable spoken Quick Ask replies.";
    }
  }

  const { data: savedItem, error: saveErr } = await deps.db
    .from("quick_capture_items")
    .insert({
      id: captureId,
      user_id: token.user_id,
      agent_id: token.agent_id,
      token_id: token.id,
      mode,
      text_body: rawText || null,
      source_url: sourceUrl,
      tags,
      attachment_id: attachmentId,
      sensory_memory_id: sensoryMemoryId,
      engram_id: engramId,
      local_sync_status: localSyncStatus,
      reply_text: replyText,
    })
    .select("id,created_at")
    .single();

  if (saveErr) {
    return {
      status: 503,
      body: { ok: false, code: "capture_save_failed", error: "Could not save quick capture item." },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      id: (savedItem as Record<string, unknown> | null)?.id ?? captureId,
      mode,
      agent_id: token.agent_id,
      local_sync_status: localSyncStatus,
      engram_id: engramId,
      attachment_id: attachmentId,
      sensory_memory_id: sensoryMemoryId,
      ...(mode === "ask" ? { reply_text: replyText, spoken_reply: replyText, reply_generated: replyGenerated } : {}),
      created_at: (savedItem as Record<string, unknown> | null)?.created_at ?? now.toISOString(),
    },
  };
}
