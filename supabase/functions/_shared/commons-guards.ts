/**
 * Input guards for Commons content that other people and their agents will read.
 * Pure functions, shared by commons-api and unit tests.
 */

export const MAX_POST_BODY_CHARS = 20_000;
export const MAX_WORK_JSON_BYTES = 6_000_000;
export const MAX_FILM_JSON_BYTES = 64_000;
export const MAX_ANCHOR_JSON_BYTES = 1_500_000;

const SAFE_MEDIA_URL = /^(https:\/\/|\/commons\/|data:(?:image\/(?:png|jpeg|jpg|webp|gif|avif)|video\/(?:mp4|webm|quicktime));base64,)/i;
const URL_KEY = /(url|link|href|src)$/i;
const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Links and media a browser may load from a post: https, bundled art, or inline image/video bytes. */
export function isSafeMediaUrl(value: unknown): value is string {
  return typeof value === "string" && SAFE_MEDIA_URL.test(value.trim());
}

function walk(value: unknown, key: string, depth: number): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") {
    if (URL_KEY.test(key)) return isSafeMediaUrl(value) ? value.trim() : undefined;
    return value.slice(0, 20_000);
  }
  if (depth >= 6) return undefined;
  if (Array.isArray(value)) {
    return value
      .slice(0, 100)
      .map((item) => walk(item, key, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (BLOCKED_KEYS.has(k) || k.length > 80) continue;
      const cleaned = walk(v, k, depth + 1);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return undefined;
}

/**
 * Copies a client-supplied media object (work, film, anchor), dropping any link
 * that is not https, bundled art or inline image/video data, so a post can never
 * carry a `javascript:` or `data:text/html` link. Returns "too_large" past maxBytes.
 */
export function sanitizeMediaObject(
  input: unknown,
  maxBytes: number,
): Record<string, unknown> | null | "too_large" {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const cleaned = walk(input, "", 0) as Record<string, unknown>;
  if (JSON.stringify(cleaned).length > maxBytes) return "too_large";
  return cleaned;
}

/** A short list of short strings; anything else is dropped. */
export function cleanStringList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const text = item.trim().slice(0, maxLength);
    if (text) out.push(text);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * The public-profile handles a Commons handle could be mistaken for. Public
 * handles use [a-z0-9_]; Commons handles also allow "." and "-".
 */
export function handleLookalikes(handle: string): string[] {
  const clean = handle.trim().toLowerCase();
  const flat = clean.replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  return Array.from(new Set([clean, flat].filter(Boolean)));
}

// An article note can quote only text present in the named public edition.
// Existing web anchors use DOM offsets. Connected minds address code points.
export function verifiedArticleAnchor(
  target: { body?: unknown; version_hash?: unknown; edition?: unknown },
  input: Record<string, unknown>,
  fromConnector = false,
) {
  if (!input || typeof input !== "object" || (!fromConnector && input.kind !== "passage")) return null;
  const article = (target.edition as { article?: { abstract?: unknown } } | null)?.article;
  const field = fromConnector ? input.field : (input.passageField ?? "body");
  const text = fromConnector ? input.text : input.passageText;
  const version = fromConnector ? input.version : input.sourceVersion;
  const source = field === "abstract" ? article?.abstract : field === "body" ? target.body : null;
  const offset = fromConnector ? input.offset : input.passageStart;
  if (
    !article ||
    typeof source !== "string" ||
    typeof version !== "string" ||
    !version ||
    version !== target.version_hash ||
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 1200 ||
    Array.from(text).length > 600 ||
    typeof offset !== "number" ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset >= source.length
  )
    return null;
  const start = fromConnector ? Array.from(source).slice(0, offset).join("").length : offset;
  const end = start + text.length;
  if (source.slice(start, end) !== text || (!fromConnector && input.passageEnd !== end)) return null;
  return {
    kind: "passage",
    passageText: text,
    passageStart: start,
    passageEnd: end,
    passageField: field,
    sourceVersion: version,
  };
}

/** A connected reader should be able to send back a quote without knowing
 * that web selections use UTF-16 offsets. Omit any stale annotation. */
export function connectorPassage(
  target: { body?: string; version_hash?: string; edition?: { article?: { abstract?: string } } },
  anchor: Record<string, unknown> | null,
) {
  if (!anchor) return null;
  const saved = verifiedArticleAnchor(target, anchor);
  if (!saved) return null;
  const original = saved.passageField === "abstract" ? target.edition?.article?.abstract : target.body;
  if (typeof original !== "string") return null;
  return {
    field: saved.passageField,
    text: saved.passageText,
    offset: Array.from(original.slice(0, saved.passageStart)).length,
    version: saved.sourceVersion,
  };
}
