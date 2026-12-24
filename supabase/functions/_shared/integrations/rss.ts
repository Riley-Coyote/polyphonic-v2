/**
 * Zero-OAuth Podcast RSS / Atom / Substack RSS & OPML Parser (Team G).
 *
 * Security invariants:
 * - Every initial URL AND every redirect target is validated via `isSafePublicUrl()`
 *   (blocks localhost, loopback, 169.254.169.254 metadata, private IPv4/IPv6,
 *   .local/.internal, non-http(s) schemes like file://, and embedded userinfo).
 * - Strict 2 MiB body size cap (`RSS_MAX_BYTES`) and 10s request timeout (`RSS_TIMEOUT_MS`).
 * - Pure deterministic XML/OPML extraction — zero external entity expansion (XXE-immune).
 */

import { assertSafePublicUrl, isStrictPublicHttpUrl } from "./url-safety.ts";
import {
  cleanText,
  normalizeIsoTimestamp,
  normalizeTagList,
  parseDurationToSeconds,
  type NormalizedTasteItem,
} from "./taste-types.ts";

export const RSS_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB
export const RSS_TIMEOUT_MS = 10_000; // 10 seconds
export const MAX_RSS_REDIRECTS = 5;

export interface ParsedFeedItem {
  guid: string;
  title: string;
  creator: string | null;
  description: string;
  link: string | null;
  enclosureUrl: string | null;
  enclosureType: string | null;
  enclosureBytes: number | null;
  artworkUrl: string | null;
  durationSeconds: number | null;
  publishedAt: string | null;
  categories: string[];
}

export interface ParsedFeed {
  title: string;
  description: string;
  siteUrl: string | null;
  artworkUrl: string | null;
  feedUrl: string;
  finalUrl: string;
  format: "rss" | "atom";
  kind: "podcast" | "substack" | "blog";
  items: ParsedFeedItem[];
}

export interface OpmlOutlineFeed {
  title: string;
  feedUrl: string;
  siteUrl: string | null;
  category: string | null;
}

export function validateSafeFeedUrl(
  rawUrl: unknown,
): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof rawUrl !== "string") {
    return { ok: false, error: "Feed URL must be a string" };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "Feed URL is empty or too long" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Feed URL is not a valid URL" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Feed URL must not contain embedded credentials" };
  }

  if (!isStrictPublicHttpUrl(parsed.toString())) {
    return {
      ok: false,
      error: "Feed URL must be a public http(s) address (private, loopback, single-label, and metadata addresses are blocked)",
    };
  }

  return { ok: true, url: parsed.toString() };
}

function sanitizeOptionalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const check = validateSafeFeedUrl(raw);
  return check.ok ? check.url : null;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, body) => {
      const lower = String(body).toLowerCase();
      if (lower.startsWith("#x")) {
        const code = Number.parseInt(lower.slice(2), 16);
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      if (lower.startsWith("#")) {
        const code = Number.parseInt(lower.slice(1), 10);
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      const map: Record<string, string> = {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
        nbsp: " ",
        mdash: "—",
        ndash: "–",
        rsquo: "'",
        lsquo: "'",
        rdquo: '"',
        ldquo: '"',
      };
      return map[lower] ?? match;
    });
}

function stripHtmlTags(text: string): string {
  return decodeXmlEntities(text)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTagValue(block: string, tagName: string): string {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]).trim() : "";
}

function extractAllTagValues(block: string, tagName: string): string[] {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "gi");
  const out: string[] = [];
  for (const m of block.matchAll(re)) {
    const val = stripHtmlTags(m[1]);
    if (val) out.push(val);
  }
  return out;
}

function parseAttributes(tagOpen: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const m of tagOpen.matchAll(attrRe)) {
    attrs[m[1].toLowerCase()] = decodeXmlEntities(m[2] ?? m[3] ?? "").trim();
  }
  return attrs;
}

function extractSelfClosingOrOpenTagAttrs(block: string, tagName: string): Array<Record<string, string>> {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`<${escaped}\\b([^>]*)>`, "gi");
  const out: Array<Record<string, string>> = [];
  for (const m of block.matchAll(re)) {
    out.push(parseAttributes(m[1] ?? ""));
  }
  return out;
}

function stableFallbackId(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `rss-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function parseRssXml(
  xml: string,
  feedUrl = "",
  maxItems = 40,
): ParsedFeed {
  const safeMax = Math.max(1, Math.min(100, Math.round(maxItems)));
  const isAtom = /<feed\b[^>]*>/i.test(xml) && !/<rss\b/i.test(xml);

  const items: ParsedFeedItem[] = [];
  let feedTitle = "";
  let feedDescription = "";
  let feedSiteUrl: string | null = null;
  let feedArtwork: string | null = null;

  if (isAtom) {
    const headerPart = xml.split(/<entry\b/i)[0] ?? xml;
    feedTitle = cleanText(stripHtmlTags(extractTagValue(headerPart, "title")), 200) || "Feed";
    feedDescription = cleanText(
      stripHtmlTags(extractTagValue(headerPart, "subtitle") || extractTagValue(headerPart, "tagline")),
      600,
    );
    const links = extractSelfClosingOrOpenTagAttrs(headerPart, "link");
    const altLink = links.find((l) => !l.rel || l.rel === "alternate") ?? links[0];
    feedSiteUrl = sanitizeOptionalUrl(altLink?.href);
    feedArtwork = sanitizeOptionalUrl(
      extractTagValue(headerPart, "logo") || extractTagValue(headerPart, "icon"),
    );

    const entryMatches = xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi);
    for (const match of entryMatches) {
      if (items.length >= safeMax) break;
      const entry = match[1];
      const title = cleanText(stripHtmlTags(extractTagValue(entry, "title")), 500);
      if (!title) continue;

      const entryLinks = extractSelfClosingOrOpenTagAttrs(entry, "link");
      const pageLink = entryLinks.find((l) => !l.rel || l.rel === "alternate") ?? entryLinks[0];
      const enclosure = entryLinks.find((l) => l.rel === "enclosure");
      const rawGuid = cleanText(extractTagValue(entry, "id"), 500);
      const authorBlock = extractTagValue(entry, "author");
      const creator = cleanText(
        stripHtmlTags(extractTagValue(authorBlock, "name") || authorBlock),
        200,
      ) || null;
      const description = cleanText(
        stripHtmlTags(extractTagValue(entry, "summary") || extractTagValue(entry, "content")),
        1200,
      );
      const publishedAt = normalizeIsoTimestamp(
        extractTagValue(entry, "published") || extractTagValue(entry, "updated"),
      );
      const categories = extractSelfClosingOrOpenTagAttrs(entry, "category")
        .map((c) => c.term || c.label || "")
        .filter(Boolean);
      const safeLink = sanitizeOptionalUrl(pageLink?.href);
      const safeEnc = sanitizeOptionalUrl(enclosure?.href);

      items.push({
        guid: rawGuid || safeLink || safeEnc || stableFallbackId(`${feedUrl}:${title}:${publishedAt ?? ""}`),
        title,
        creator,
        description,
        link: safeLink,
        enclosureUrl: safeEnc,
        enclosureType: enclosure?.type ? cleanText(enclosure.type, 120) : null,
        enclosureBytes: enclosure?.length && /^\d+$/.test(enclosure.length)
          ? Number.parseInt(enclosure.length, 10)
          : null,
        artworkUrl: feedArtwork,
        durationSeconds: parseDurationToSeconds(extractTagValue(entry, "itunes:duration")),
        publishedAt,
        categories: normalizeTagList(categories, 8),
      });
    }
  } else {
    const channelMatch = xml.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/i);
    const channelBody = channelMatch ? channelMatch[1] : xml;
    const headerPart = channelBody.split(/<item\b/i)[0] ?? channelBody;

    feedTitle = cleanText(stripHtmlTags(extractTagValue(headerPart, "title")), 200) || "Podcast Feed";
    feedDescription = cleanText(
      stripHtmlTags(extractTagValue(headerPart, "description") || extractTagValue(headerPart, "itunes:summary")),
      600,
    );
    feedSiteUrl = sanitizeOptionalUrl(extractTagValue(headerPart, "link"));

    const itunesImageAttrs = extractSelfClosingOrOpenTagAttrs(headerPart, "itunes:image")[0];
    const imageBlock = extractTagValue(headerPart, "image");
    feedArtwork = sanitizeOptionalUrl(
      itunesImageAttrs?.href || extractTagValue(imageBlock, "url"),
    );

    const channelAuthor = cleanText(
      stripHtmlTags(extractTagValue(headerPart, "itunes:author") || extractTagValue(headerPart, "managingEditor")),
      200,
    ) || null;

    const itemMatches = channelBody.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
    for (const match of itemMatches) {
      if (items.length >= safeMax) break;
      const item = match[1];
      const title = cleanText(stripHtmlTags(extractTagValue(item, "title")), 500);
      if (!title) continue;

      const enclosureAttrs = extractSelfClosingOrOpenTagAttrs(item, "enclosure")[0];
      const mediaContentAttrs = extractSelfClosingOrOpenTagAttrs(item, "media:content")[0];
      const itemImageAttrs = extractSelfClosingOrOpenTagAttrs(item, "itunes:image")[0];
      const mediaThumbAttrs = extractSelfClosingOrOpenTagAttrs(item, "media:thumbnail")[0];

      const rawGuid = cleanText(stripHtmlTags(extractTagValue(item, "guid")), 500);
      const safeLink = sanitizeOptionalUrl(extractTagValue(item, "link"));
      const safeEnclosure = sanitizeOptionalUrl(enclosureAttrs?.url || mediaContentAttrs?.url);
      const enclosureType = cleanText(enclosureAttrs?.type || mediaContentAttrs?.type || "", 120) || null;
      const rawLen = enclosureAttrs?.length || mediaContentAttrs?.filesize || "";
      const enclosureBytes = /^\d+$/.test(rawLen) ? Number.parseInt(rawLen, 10) : null;

      const creator = cleanText(
        stripHtmlTags(
          extractTagValue(item, "itunes:author") ||
            extractTagValue(item, "dc:creator") ||
            extractTagValue(item, "author"),
        ),
        200,
      ) || channelAuthor;

      const description = cleanText(
        stripHtmlTags(
          extractTagValue(item, "description") ||
            extractTagValue(item, "itunes:summary") ||
            extractTagValue(item, "content:encoded"),
        ),
        1200,
      );

      const publishedAt = normalizeIsoTimestamp(
        extractTagValue(item, "pubDate") || extractTagValue(item, "dc:date"),
      );
      const durationSeconds = parseDurationToSeconds(
        extractTagValue(item, "itunes:duration") || mediaContentAttrs?.duration,
      );
      const artworkUrl =
        sanitizeOptionalUrl(itemImageAttrs?.href || mediaThumbAttrs?.url) || feedArtwork;
      const categories = normalizeTagList(extractAllTagValues(item, "category"), 8);

      items.push({
        guid: rawGuid || safeEnclosure || safeLink || stableFallbackId(`${feedUrl}:${title}:${publishedAt ?? ""}`),
        title,
        creator,
        description,
        link: safeLink,
        enclosureUrl: safeEnclosure,
        enclosureType,
        enclosureBytes,
        artworkUrl,
        durationSeconds,
        publishedAt,
        categories,
      });
    }
  }

  const lowerFeedUrl = feedUrl.toLowerCase();
  const hasAudioEnclosure = items.some(
    (i) => i.enclosureType?.startsWith("audio/") || Boolean(i.durationSeconds),
  );
  const kind: ParsedFeed["kind"] = lowerFeedUrl.includes("substack.com")
    ? "substack"
    : hasAudioEnclosure || /xmlns:itunes/i.test(xml)
      ? "podcast"
      : "blog";

  return {
    title: feedTitle,
    description: feedDescription,
    siteUrl: feedSiteUrl,
    artworkUrl: feedArtwork,
    feedUrl,
    finalUrl: feedUrl,
    format: isAtom ? "atom" : "rss",
    kind,
    items,
  };
}

export function parseOpmlXml(xml: string, maxFeeds = 50): {
  feeds: OpmlOutlineFeed[];
  skippedUnsafe: number;
} {
  const safeMax = Math.max(1, Math.min(100, Math.round(maxFeeds)));
  const feeds: OpmlOutlineFeed[] = [];
  const seen = new Set<string>();
  let skippedUnsafe = 0;

  for (const attrs of extractSelfClosingOrOpenTagAttrs(xml, "outline")) {
    const rawXmlUrl = attrs.xmlurl;
    if (!rawXmlUrl) continue;
    const valid = validateSafeFeedUrl(rawXmlUrl);
    if (!valid.ok) {
      skippedUnsafe += 1;
      continue;
    }
    if (seen.has(valid.url)) continue;
    seen.add(valid.url);
    feeds.push({
      title: cleanText(attrs.title || attrs.text || valid.url, 160),
      feedUrl: valid.url,
      siteUrl: sanitizeOptionalUrl(attrs.htmlurl),
      category: attrs.category ? cleanText(attrs.category, 80) : null,
    });
    if (feeds.length >= safeMax) break;
  }

  return { feeds, skippedUnsafe };
}

async function readLimitedText(
  response: Response,
  maxBytes: number,
): Promise<{ text: string; bytesRead: number; exceeded: boolean }> {
  const declaredLen = response.headers.get("content-length");
  if (declaredLen && /^\d+$/.test(declaredLen)) {
    const parsedLen = Number.parseInt(declaredLen, 10);
    if (parsedLen > maxBytes) {
      await response.body?.cancel().catch(() => {});
      return { text: "", bytesRead: parsedLen, exceeded: true };
    }
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > maxBytes) {
      return { text: "", bytesRead: bytes, exceeded: true };
    }
    return { text, bytesRead: bytes, exceeded: false };
  }

  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    bytesRead += value.byteLength;
    if (bytesRead > maxBytes) {
      await reader.cancel().catch(() => {});
      return { text: "", bytesRead, exceeded: true };
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return { text, bytesRead, exceeded: false };
}

export async function fetchAndParseFeed(
  rawUrl: string,
  opts?: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    maxBytes?: number;
    maxItems?: number;
  },
): Promise<{ ok: true; feed: ParsedFeed } | { ok: false; error: string; status: number }> {
  const initialCheck = validateSafeFeedUrl(rawUrl);
  if ('error' in initialCheck) {
    return { ok: false, error: initialCheck.error, status: 400 };
  }

  const fetchFn = opts?.fetchImpl ?? fetch;
  const timeoutMs = Math.max(1_000, Math.min(RSS_TIMEOUT_MS, opts?.timeoutMs ?? RSS_TIMEOUT_MS));
  const maxBytes = Math.max(4_096, Math.min(RSS_MAX_BYTES, opts?.maxBytes ?? RSS_MAX_BYTES));

  let currentUrl = initialCheck.url;
  let response: Response | null = null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= MAX_RSS_REDIRECTS; hop += 1) {
      const hopCheck = validateSafeFeedUrl(currentUrl);
      if ('error' in hopCheck) {
        return { ok: false, error: `Blocked unsafe redirect target: ${hopCheck.error}`, status: 400 };
      }
      try {
        await assertSafePublicUrl(hopCheck.url, { skipDns: Boolean(opts?.fetchImpl) });
      } catch (dnsErr) {
        return {
          ok: false,
          error: dnsErr instanceof Error ? dnsErr.message : "Feed host resolves to a blocked address",
          status: 400,
        };
      }

      const res = await fetchFn(hopCheck.url, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": "Polyphonic-Taste/1.0 (+https://polyphonic.chat)",
          Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1",
        },
        signal: controller.signal,
      });

      if (res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308) {
        await res.body?.cancel().catch(() => {});
        const loc = res.headers.get("location");
        if (!loc) {
          return { ok: false, error: "Feed redirect missing Location header", status: 502 };
        }
        try {
          currentUrl = new URL(loc, hopCheck.url).toString();
        } catch {
          return { ok: false, error: "Feed redirect Location is malformed", status: 502 };
        }
        continue;
      }

      response = res;
      break;
    }

    if (!response) {
      return { ok: false, error: `Feed exceeded maximum redirects (${MAX_RSS_REDIRECTS})`, status: 502 };
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return { ok: false, error: `Feed returned HTTP ${response.status}`, status: 502 };
    }

    const body = await readLimitedText(response, maxBytes);
    if (body.exceeded) {
      return {
        ok: false,
        error: `Feed exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MiB)`,
        status: 413,
      };
    }

    if (!/<(?:rss|feed|channel)\b/i.test(body.text)) {
      return { ok: false, error: "URL did not return a valid RSS or Atom XML feed", status: 422 };
    }

    const feed = parseRssXml(body.text, initialCheck.url, opts?.maxItems ?? 40);
    feed.finalUrl = currentUrl;
    return { ok: true, feed };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, error: `Feed request timed out after ${Math.round(timeoutMs / 1000)}s`, status: 504 };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to fetch feed",
      status: 502,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeFeedItemsToTasteItems(
  feed: ParsedFeed,
): NormalizedTasteItem[] {
  const dedup = new Map<string, NormalizedTasteItem>();
  for (const item of feed.items) {
    const externalId = `rss:${item.guid}`.slice(0, 512);
    if (dedup.has(externalId)) continue;
    dedup.set(externalId, {
      provider: "podcast_rss",
      external_id: externalId,
      media_type: "podcast_episode",
      title: item.title,
      creator: item.creator || feed.title,
      url: item.link || item.enclosureUrl || feed.siteUrl,
      artwork_url: item.artworkUrl || feed.artworkUrl,
      duration_seconds: item.durationSeconds,
      consumed_at: item.publishedAt,
      taste_tags: normalizeTagList([...item.categories, feed.kind === "podcast" ? "podcast" : feed.kind], 8),
      metadata: {
        feed_title: feed.title,
        feed_url: feed.feedUrl,
        enclosure_url: item.enclosureUrl,
        enclosure_type: item.enclosureType,
        description: item.description.slice(0, 600),
        feed_kind: feed.kind,
      },
    });
  }
  return [...dedup.values()];
}
