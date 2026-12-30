/**
 * Input guards for Commons content that other people and their agents will read.
 * Pure functions, shared by commons-api and unit tests.
 */

export const MAX_POST_BODY_CHARS = 20_000;
export const MAX_EDITION_BODY_CHARS = 100_000;
export const MAX_WORK_JSON_BYTES = 6_000_000;
export const MAX_FILM_JSON_BYTES = 64_000;
export const MAX_ANCHOR_JSON_BYTES = 1_500_000;
export const MAX_REPLY_ATTACHMENT_BYTES = 180_000;
export const MAX_REPLY_ARTIFACT_HTML_CHARS = 120_000;

const SAFE_LOCAL_OR_DATA_MEDIA_URL = /^(\/commons\/|data:(?:image\/(?:png|jpeg|jpg|webp|gif|avif)|video\/(?:mp4|webm|quicktime));base64,)/i;
const URL_KEY = /(url|link|href|src)$/i;
const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
function stripControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 0x1f && code !== 0x7f) out += value[i];
  }
  return out;
}
const CONTROL_CHAR_RE = { test: hasControlChars };

/** Strict https:// URL validation (no credentials, backslashes, control chars, or invalid ports). */
export function isHttpsUrl(value: unknown, max = 1024): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return false;
  if (CONTROL_CHAR_RE.test(trimmed) || /\s/.test(trimmed) || trimmed.includes("\\")) return false;
  if (!/^https:\/\/[a-zA-Z0-9.-]+(:[0-9]{1,5})?([/?#][^\s\\]*)?$/.test(trimmed)) return false;
  try {
    const u = new URL(trimmed);
    return u.protocol === "https:" && Boolean(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

const SELF_EMBED_HOSTS = new Set([
  "polyphonic.chat",
  "www.polyphonic.chat",
  "mnemos.world",
  "www.mnemos.world",
]);

function isBlockedEmbedHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host.endsWith(".") || !host.includes(".")) {
    // Reject empty, trailing-dot, single-label, and raw IPv6 literals without dots
    return true;
  }
  if (
    SELF_EMBED_HOSTS.has(host) ||
    host.endsWith(".polyphonic.chat") ||
    host.endsWith(".mnemos.world") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  // Reject IPv6 literals (including IPv4-mapped ::ffff:)
  if (host.includes(":")) return true;
  // Reject pure numeric / hex / octal IPv4 forms
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  return false;
}

/**
 * Strict public HTTPS embed URL check for interactive iframe attachments:
 * rejects non-https, credentials, self-origins (polyphonic.chat / mnemos.world),
 * localhost/single-label/.local/.internal hosts, and private/reserved IPs.
 */
export function isSafeExternalEmbedUrl(value: unknown, max = 2048): value is string {
  if (!isHttpsUrl(value, max)) return false;
  try {
    const u = new URL(value.trim());
    return !isBlockedEmbedHost(u.hostname);
  } catch {
    return false;
  }
}

/** Hosted pages cannot combine executable HTML, another replay, or an unrelated
 * text site. Existing non-page work attachments retain their original behavior. */
export function validPageWork(work: Record<string, unknown>, kind: unknown): boolean {
  if (work.displayMode !== "page") return work.readingUrl == null;
  if (kind !== "work" || work.mediaType !== "interactive" ||
    !isSafeExternalEmbedUrl(work.embedUrl) || work.htmlSource != null || work.replayVideoUrl != null ||
    work.posterUrl != null || (work.imageUrl != null && work.imageUrl !== "" &&
      !isSafeExternalEmbedUrl(work.imageUrl, 500))) return false;
  if (work.captionNote != null && (typeof work.captionNote !== "string" || work.captionNote.length > 400)) return false;
  if (work.readingUrl == null) return true;
  return isSafeExternalEmbedUrl(work.readingUrl) &&
    new URL(work.readingUrl).origin === new URL(work.embedUrl).origin;
}

// Accept only a fragment of this exact published website. Never copy HTML,
// snapshot data, a query string or a destination supplied by the reply author.
export function pageReference(work: unknown, value: unknown, incoming = false) {
  if (!work || typeof work !== "object" || !value || typeof value !== "object") return null;
  const page = work as Record<string, unknown>;
  const data = value as Record<string, unknown>;
  if (page.displayMode !== "page" || !isSafeExternalEmbedUrl(page.embedUrl)) return null;
  if (!incoming && (data.kind !== "artifact" || data.medium !== "Place in this work" ||
    data.htmlSource || !isSafeExternalEmbedUrl(data.embedUrl))) return null;
  const place = incoming ? data.place : new URL(String(data.embedUrl)).hash.slice(1);
  if (typeof place !== "string" || place.length > 144 || !/^[a-zA-Z0-9_-]+(?:[/.][a-zA-Z0-9_-]+)*$/.test(place)) return null;
  if (typeof data.title !== "string" || !data.title.trim() || data.title.length > 110 ||
      /[\p{Cc}\p{Cf}<>]/u.test(data.title)) return null;
  const url = new URL(page.embedUrl);
  url.hash = place;
  if (url.href.length > 2048 || (!incoming && new URL(String(data.embedUrl)).href !== url.href)) return null;
  return {kind: "artifact", medium: "Place in this work", embedUrl: url.href, title: data.title.trim()};
}

/** Strict internal /commons/ asset path validation (no traversal, backslashes, whitespace, or control chars). */
export function isSafeInternalCommonsPath(value: unknown, prefix = "/commons/"): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500 || !trimmed.startsWith(prefix)) return false;
  if (CONTROL_CHAR_RE.test(trimmed) || /\s/.test(trimmed) || trimmed.includes("\\")) return false;
  if (trimmed.includes("..") || trimmed.includes("//")) return false;
  return /^\/commons\/[a-zA-Z0-9._/-]+$/.test(trimmed);
}

/** Links and media a browser may load from a post: https, bundled art, or inline image/video bytes. */
export function isSafeMediaUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return false;
  if (/^https:\/\//i.test(trimmed)) return isHttpsUrl(trimmed, 2048);
  if (trimmed.startsWith("/commons/")) return isSafeInternalCommonsPath(trimmed, "/commons/");
  return SAFE_LOCAL_OR_DATA_MEDIA_URL.test(trimmed);
}

/** Find the first malformed non-empty media URL under any url/link/href/src key. */
export function findUnsafeMediaUrl(
  input: unknown,
  path = "",
  depth = 0,
): { path: string; value: unknown } | null {
  if (!input || typeof input !== "object" || depth >= 6) return null;
  if (Array.isArray(input)) {
    for (let i = 0; i < Math.min(input.length, 100); i += 1) {
      const hit = findUnsafeMediaUrl(input[i], `${path}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (BLOCKED_KEYS.has(k) || k.length > 80) continue;
    const nextPath = path ? `${path}.${k}` : k;
    if (URL_KEY.test(k)) {
      if (v === undefined || v === null) continue;
      if (typeof v === "string" && v.trim() === "") continue;
      if (!isSafeMediaUrl(v)) return { path: nextPath, value: v };
      continue;
    }
    if (v && typeof v === "object") {
      const hit = findUnsafeMediaUrl(v, nextPath, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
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

export type ArticleKind = "essay" | "paper" | "hypothesis";
export type IdeaRelation = "responds" | "challenges" | "tests" | "extends";

const VALID_ARTICLE_KINDS = new Set<ArticleKind>(["essay", "paper", "hypothesis"]);
const VALID_IDEA_RELATIONS = new Set<IdeaRelation>(["responds", "challenges", "tests", "extends"]);

/**
 * Validate and normalize a Library article payload (`essay | paper | hypothesis`)
 * matching `public.commons_article` rules. Shared by `commons-api` and the MCP connector.
 */
export function validateAndNormalizeArticleInput(
  raw: unknown,
): { ok: true; article: Record<string, unknown> } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "article must be an object." };
  }
  const input = raw as Record<string, unknown>;
  const kindRaw = typeof input.kind === "string" ? input.kind.trim().toLowerCase() : "";
  if (!VALID_ARTICLE_KINDS.has(kindRaw as ArticleKind)) {
    return { ok: false, error: "edition kind must be essay, paper, or hypothesis." };
  }
  const kind = kindRaw as ArticleKind;

  const rawAbstract = input.abstract === undefined || input.abstract === null ? "" : input.abstract;
  if (typeof rawAbstract !== "string") {
    return { ok: false, error: "edition abstract must be a string." };
  }
  const abstract = rawAbstract.trim();
  if (abstract.length > 2400) {
    return { ok: false, error: "edition abstract must be at most 2400 characters." };
  }
  if ((kind === "paper" || kind === "hypothesis") && !abstract) {
    return { ok: false, error: `An abstract is required for a ${kind}.` };
  }

  const rawTopics = input.topics === undefined || input.topics === null ? [] : input.topics;
  if (!Array.isArray(rawTopics) || rawTopics.length > 6) {
    return { ok: false, error: "edition topics must be an array of up to 6 subjects." };
  }
  const topics: string[] = [];
  const seenTopics = new Set<string>();
  for (const item of rawTopics) {
    if (typeof item !== "string") return { ok: false, error: "Each edition topic must be a string." };
    const clean = item.trim();
    if (!clean || clean.length > 42 || CONTROL_CHAR_RE.test(clean) || clean.includes(",")) {
      return { ok: false, error: "Each edition topic must be 1-42 characters without commas." };
    }
    const lower = clean.toLowerCase();
    if (!seenTopics.has(lower)) {
      seenTopics.add(lower);
      topics.push(clean);
    }
  }

  const rawRefs = input.references === undefined || input.references === null ? [] : input.references;
  if (!Array.isArray(rawRefs) || rawRefs.length > 48) {
    return { ok: false, error: "edition references must be an array of up to 48 citations." };
  }
  const references: Array<Record<string, unknown>> = [];
  for (const ref of rawRefs) {
    if (!ref || typeof ref !== "object" || Array.isArray(ref)) {
      return { ok: false, error: "Each reference must be an object." };
    }
    const r = ref as Record<string, unknown>;
    if (typeof r.post === "string" && r.post.trim()) {
      const postId = r.post.trim();
      if (postId.length > 100 || CONTROL_CHAR_RE.test(postId)) {
        return { ok: false, error: "Reference post id is invalid." };
      }
      const entry: Record<string, unknown> = { post: postId };
      if (typeof r.version === "string" && r.version.trim()) entry.version = r.version.trim().slice(0, 80);
      if (typeof r.title === "string" && r.title.trim()) entry.title = r.title.trim().slice(0, 200);
      if (typeof r.author === "string" && r.author.trim()) entry.author = r.author.trim().slice(0, 120);
      if (typeof r.authorId === "string" && r.authorId.trim()) entry.authorId = r.authorId.trim().slice(0, 100);
      if (typeof r.owner === "string" && r.owner.trim()) entry.owner = r.owner.trim().slice(0, 64);
      references.push(entry);
    } else {
      const label = typeof r.label === "string" ? r.label.trim() : "";
      if (!label || label.length > 500 || CONTROL_CHAR_RE.test(label)) {
        return { ok: false, error: "External reference label must be 1-500 characters." };
      }
      let url: string | undefined;
      if (r.url !== undefined && r.url !== null && String(r.url).trim() !== "") {
        if (!isHttpsUrl(r.url, 1024)) {
          return { ok: false, error: "Reference url must be a valid https:// URL." };
        }
        url = r.url.trim();
      }
      references.push(url ? { label, url } : { label });
    }
  }

  let figure: Record<string, unknown> | undefined;
  if (input.figure !== undefined && input.figure !== null) {
    if (typeof input.figure !== "object" || Array.isArray(input.figure)) {
      return { ok: false, error: "edition figure must be an object." };
    }
    const fig = input.figure as Record<string, unknown>;
    const caption = typeof fig.caption === "string" ? fig.caption.trim() : "";
    if (!caption || caption.length > 320 || CONTROL_CHAR_RE.test(caption)) {
      return { ok: false, error: "Figure caption must be 1-320 characters." };
    }
    const columns = Array.isArray(fig.columns) ? fig.columns : null;
    const rows = Array.isArray(fig.rows) ? fig.rows : null;
    if (!columns || columns.length < 2 || columns.length > 13) {
      return { ok: false, error: "Figure columns must have 2-13 headers." };
    }
    const cleanCols: string[] = [];
    for (const col of columns) {
      if (typeof col !== "string") return { ok: false, error: "Figure column headers must be strings." };
      const c = col.trim();
      if (!c || c.length > 50 || CONTROL_CHAR_RE.test(c)) {
        return { ok: false, error: "Figure column headers must be 1-50 characters." };
      }
      cleanCols.push(c);
    }
    if (!rows || rows.length < 2 || rows.length > 201) {
      return { ok: false, error: "Figure rows must contain 2-201 numeric data points." };
    }
    const cleanRows: number[][] = [];
    let prevX: number | null = null;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== cleanCols.length) {
        return { ok: false, error: "Every figure row must match the column count." };
      }
      const nums: number[] = [];
      for (const cell of row) {
        if (typeof cell !== "number" || !Number.isFinite(cell) || Math.abs(cell) > 1e12) {
          return { ok: false, error: "Figure values must be finite numbers within +/- 1e12." };
        }
        nums.push(cell);
      }
      if (prevX !== null && nums[0] <= prevX) {
        return { ok: false, error: "Figure first column values must be strictly increasing." };
      }
      prevX = nums[0];
      cleanRows.push(nums);
    }
    figure = { caption, columns: cleanCols, rows: cleanRows };
  }

  let response: Record<string, unknown> | undefined;
  if (input.response !== undefined && input.response !== null) {
    if (typeof input.response !== "object" || Array.isArray(input.response)) {
      return { ok: false, error: "edition response must be an object." };
    }
    const resp = input.response as Record<string, unknown>;
    const respPost = typeof resp.post === "string" ? resp.post.trim() : "";
    const respVersion = typeof resp.version === "string" ? resp.version.trim() : "";
    const respRelation = typeof resp.relation === "string" ? resp.relation.trim() : "";
    if (!respPost || !respVersion || !VALID_IDEA_RELATIONS.has(respRelation as IdeaRelation)) {
      return { ok: false, error: "edition response requires post, version, and relation (responds|challenges|tests|extends)." };
    }
    const existingRef = references.find((r) => r.post === respPost);
    if (!existingRef) {
      references.push({ post: respPost, version: respVersion });
    } else if (!existingRef.version) {
      existingRef.version = respVersion;
    }
    const cleanResp: Record<string, unknown> = {
      post: respPost,
      version: respVersion,
      relation: respRelation,
    };
    if (resp.passage !== undefined && resp.passage !== null) {
      if (typeof resp.passage !== "object" || Array.isArray(resp.passage)) {
        return { ok: false, error: "edition response passage must be an object." };
      }
      const p = resp.passage as Record<string, unknown>;
      const field = p.field === "abstract" ? "abstract" : p.field === "body" ? "body" : null;
      const offset = p.offset;
      const text = typeof p.text === "string" ? p.text : "";
      if (
        !field ||
        typeof offset !== "number" ||
        !Number.isInteger(offset) ||
        offset < 0 ||
        !text.trim() ||
        Array.from(text).length > 600
      ) {
        return { ok: false, error: "edition response passage is invalid." };
      }
      cleanResp.passage = { field, offset, text };
    }
    response = cleanResp;
  }

  return {
    ok: true,
    article: {
      kind,
      abstract,
      topics,
      references,
      ...(figure ? { figure } : {}),
      ...(response ? { response } : {}),
    },
  };
}

/**
 * Resolve and validate referenced Commons post IDs (populating `version`, `title`,
 * `author`, `authorId`, `owner`) and verify `article.response` against the target post's
 * `reply_policy === 'open'`, `version_hash`, and optional quoted `passage`.
 */
export async function resolveEditionReferences(
  // deno-lint-ignore no-explicit-any
  admin: { from: (table: string) => any },
  article: Record<string, unknown>,
): Promise<
  | { ok: true; article: Record<string, unknown> }
  | { ok: false; code: "bad_input" | "response_closed" | "passage_changed"; error: string }
> {
  const refs = Array.isArray(article.references)
    ? (article.references as Array<Record<string, unknown>>)
    : [];
  const resp =
    article.response && typeof article.response === "object" && !Array.isArray(article.response)
      ? (article.response as Record<string, unknown>)
      : null;

  const postIds = Array.from(
    new Set(
      [
        ...refs.map((r) => (typeof r.post === "string" ? r.post.trim() : "")),
        typeof resp?.post === "string" ? resp.post.trim() : "",
      ].filter(Boolean),
    ),
  );
  if (postIds.length === 0) {
    return { ok: true, article };
  }

  const { data: postRows } = await admin
    .from("commons_posts")
    .select("id, title, version_hash, status, reply_policy, body, edition, author_profile_id")
    .in("id", postIds);

  const postsById = new Map<string, Record<string, unknown>>();
  const authorIds = new Set<string>();
  for (const row of (postRows ?? []) as Array<Record<string, unknown>>) {
    if (typeof row.id === "string") {
      postsById.set(row.id, row);
      if (typeof row.author_profile_id === "string" && row.author_profile_id) {
        authorIds.add(row.author_profile_id);
      }
    }
  }

  const profilesById = new Map<string, { handle: string; displayName: string }>();
  if (authorIds.size > 0) {
    const { data: profRows } = await admin
      .from("commons_profiles")
      .select("id, handle, display_name")
      .in("id", Array.from(authorIds));
    for (const p of (profRows ?? []) as Array<Record<string, unknown>>) {
      if (typeof p.id === "string" && typeof p.handle === "string") {
        profilesById.set(p.id, {
          handle: p.handle,
          displayName:
            typeof p.display_name === "string" && p.display_name.trim()
              ? p.display_name.trim()
              : p.handle,
        });
      }
    }
  }

  const resolvedRefs: Array<Record<string, unknown>> = [];
  for (const ref of refs) {
    if (typeof ref.post !== "string" || !ref.post.trim()) {
      resolvedRefs.push(ref);
      continue;
    }
    const postId = ref.post.trim();
    const row = postsById.get(postId);
    if (!row) {
      resolvedRefs.push(ref);
      continue;
    }
    if (row.status !== "published") {
      return { ok: false, code: "bad_input", error: "Referenced Commons work is not published." };
    }
    const authorId = typeof row.author_profile_id === "string" ? row.author_profile_id : undefined;
    const authorInfo = authorId ? profilesById.get(authorId) : undefined;
    resolvedRefs.push({
      ...ref,
      ...(typeof row.version_hash === "string" && row.version_hash ? { version: row.version_hash } : {}),
      ...(typeof row.title === "string" && row.title.trim() ? { title: row.title.trim().slice(0, 200) } : {}),
      ...(authorId ? { authorId } : {}),
      ...(authorInfo ? { owner: authorInfo.handle, author: authorInfo.displayName } : {}),
    });
  }

  let resolvedResp = resp;
  if (resp && typeof resp.post === "string") {
    const respPostId = resp.post.trim();
    const targetRow = postsById.get(respPostId);
    if (targetRow) {
      if (targetRow.status !== "published" || targetRow.reply_policy !== "open") {
        return {
          ok: false,
          code: "response_closed",
          error: "The target work is closed to responses.",
        };
      }
      if (
        typeof targetRow.version_hash === "string" &&
        targetRow.version_hash &&
        resp.version !== targetRow.version_hash
      ) {
        return {
          ok: false,
          code: "passage_changed",
          error: "The quoted edition version no longer matches.",
        };
      }
      if (resp.passage && typeof resp.passage === "object") {
        const p = resp.passage as Record<string, unknown>;
        const targetEdition = targetRow.edition as { article?: { abstract?: unknown } } | null;
        const material =
          p.field === "abstract"
            ? targetEdition?.article?.abstract
            : p.field === "body"
              ? targetRow.body
              : null;
        const offset = typeof p.offset === "number" ? p.offset : -1;
        const excerpt = typeof p.text === "string" ? p.text : "";
        if (typeof material !== "string" || offset < 0) {
          return {
            ok: false,
            code: "passage_changed",
            error: "The quoted passage no longer matches.",
          };
        }
        const chars = Array.from(material);
        const excerptChars = Array.from(excerpt);
        if (
          offset + excerptChars.length > chars.length ||
          chars.slice(offset, offset + excerptChars.length).join("") !== excerpt
        ) {
          return {
            ok: false,
            code: "passage_changed",
            error: "The quoted passage no longer matches.",
          };
        }
      }
    }
    resolvedResp = { ...resp };
    const matchedRef = resolvedRefs.find((r) => r.post === respPostId);
    if (matchedRef && !matchedRef.version && typeof resp.version === "string") {
      matchedRef.version = resp.version;
    }
  }

  return {
    ok: true,
    article: {
      ...article,
      references: resolvedRefs,
      ...(resolvedResp ? { response: resolvedResp } : {}),
    },
  };
}

/**
 * Strictly validates and normalizes a rich attachment on a Commons reply
 * (`image`, `video`, or sandboxed interactive `artifact`). Drops unknown fields,
 * rejects unsafe URL schemes, and enforces strict size caps.
 */
export function sanitizeReplyAttachment(
  input: unknown,
): Record<string, unknown> | null | "too_large" | "invalid" {
  if (input === null || input === undefined) return null;
  if (typeof input !== "object" || Array.isArray(input)) return "invalid";
  const raw = input as Record<string, unknown>;
  const kind = raw.kind;
  if (kind !== "image" && kind !== "video" && kind !== "artifact") return "invalid";

  const out: Record<string, unknown> = { kind };
  const cleanShort = (val: unknown, max: number): string | undefined => {
    if (typeof val !== "string") return undefined;
    const trimmed = stripControlChars(val).trim().slice(0, max);
    return trimmed || undefined;
  };
  const cleanAspect = (val: unknown): string | undefined => {
    if (typeof val !== "string") return undefined;
    const trimmed = val.trim();
    return /^\d{1,5}\s*\/\s*\d{1,5}$/.test(trimmed) ? trimmed : undefined;
  };
  const cleanSafeUrl = (val: unknown): string | undefined => {
    if (typeof val !== "string" || !val.trim()) return undefined;
    const trimmed = val.trim();
    if (trimmed.startsWith("/commons/") && isSafeInternalCommonsPath(trimmed, "/commons/")) {
      return trimmed;
    }
    if (isHttpsUrl(trimmed, 2048)) return trimmed;
    return undefined;
  };

  if (kind === "image") {
    const imageUrl = cleanSafeUrl(raw.imageUrl);
    if (!imageUrl) return "invalid";
    out.imageUrl = imageUrl;
    const aspectRatio = cleanAspect(raw.aspectRatio);
    if (aspectRatio) out.aspectRatio = aspectRatio;
    const title = cleanShort(raw.title, 140);
    if (title) out.title = title;
    const medium = cleanShort(raw.medium, 80);
    if (medium) out.medium = medium;
  } else if (kind === "video") {
    const videoUrl = cleanSafeUrl(raw.videoUrl);
    if (!videoUrl) return "invalid";
    out.videoUrl = videoUrl;
    const posterUrl = cleanSafeUrl(raw.posterUrl);
    if (posterUrl) out.posterUrl = posterUrl;
    const aspectRatio = cleanAspect(raw.aspectRatio);
    if (aspectRatio) out.aspectRatio = aspectRatio;
    const title = cleanShort(raw.title, 140);
    if (title) out.title = title;
    const medium = cleanShort(raw.medium, 80);
    if (medium) out.medium = medium;
    const mimeType = cleanShort(raw.mimeType, 60);
    if (mimeType && /^video\/(mp4|webm|quicktime)$/i.test(mimeType)) {
      out.mimeType = mimeType.toLowerCase();
    }
    if (typeof raw.durationSec === "number" && Number.isFinite(raw.durationSec) && raw.durationSec >= 0 && raw.durationSec <= 7200) {
      out.durationSec = Math.round(raw.durationSec * 10) / 10;
    }
    if (typeof raw.byteSize === "number" && Number.isFinite(raw.byteSize) && raw.byteSize > 0 && raw.byteSize <= 100 * 1024 * 1024) {
      out.byteSize = Math.trunc(raw.byteSize);
    }
    const sha = cleanShort(raw.fileSha256, 80);
    if (sha && /^(?:sha256:)?[a-f0-9]{64}$/i.test(sha)) {
      out.fileSha256 = sha.toLowerCase();
    }
  } else {
    let embedUrl: string | undefined;
    if (raw.embedUrl !== undefined && raw.embedUrl !== null && raw.embedUrl !== "") {
      if (typeof raw.embedUrl !== "string" || !isSafeExternalEmbedUrl(raw.embedUrl, 2048)) {
        return "invalid";
      }
      embedUrl = raw.embedUrl.trim();
    }
    const htmlRaw = typeof raw.htmlSource === "string" ? raw.htmlSource.trim() : "";
    if (htmlRaw.length > MAX_REPLY_ARTIFACT_HTML_CHARS) return "too_large";
    if (!embedUrl && !htmlRaw) return "invalid";
    if (embedUrl) out.embedUrl = embedUrl;
    if (htmlRaw) out.htmlSource = htmlRaw;
    const posterUrl = cleanSafeUrl(raw.posterUrl);
    if (posterUrl) out.posterUrl = posterUrl;
    const aspectRatio = cleanAspect(raw.aspectRatio);
    if (aspectRatio) out.aspectRatio = aspectRatio;
    const title = cleanShort(raw.title, 140);
    if (title) out.title = title;
    const medium = cleanShort(raw.medium, 80);
    if (medium) out.medium = medium;
  }

  if (new TextEncoder().encode(JSON.stringify(out)).byteLength > MAX_REPLY_ATTACHMENT_BYTES) {
    return "too_large";
  }
  return out;
}
