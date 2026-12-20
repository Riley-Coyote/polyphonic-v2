/**
 * YouTube Read-Only Taste Sync & SSRF-Safe URL Metadata Lookup (Team G).
 *
 * Uses Wave 0 Google OAuth2 read-only scope (`youtube.readonly`) to sync liked
 * videos, user playlists, and channel subscriptions into `public.taste_items`,
 * plus a zero-OAuth SSRF-safe YouTube URL metadata lookup via YouTube oEmbed.
 */

import { isStrictPublicHttpUrl } from "./url-safety.ts";
import {
  cleanText,
  normalizeIsoTimestamp,
  normalizeTagList,
  parseDurationToSeconds,
  type NormalizedTasteItem,
} from "./taste-types.ts";

export const YOUTUBE_TASTE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
] as const;

const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";
const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

export interface ParsedYouTubeUrl {
  kind: "video" | "playlist" | "channel";
  id: string;
  canonicalUrl: string;
}

export function parseYouTubeUrl(rawUrl: unknown): ParsedYouTubeUrl | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || !isStrictPublicHttpUrl(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) return null;

  if (host === "youtu.be") {
    const vid = parsed.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
    if (/^[A-Za-z0-9_-]{6,20}$/.test(vid)) {
      return { kind: "video", id: vid, canonicalUrl: `https://www.youtube.com/watch?v=${vid}` };
    }
    return null;
  }

  const vParam = parsed.searchParams.get("v")?.trim() ?? "";
  if (parsed.pathname === "/watch" && /^[A-Za-z0-9_-]{6,20}$/.test(vParam)) {
    return { kind: "video", id: vParam, canonicalUrl: `https://www.youtube.com/watch?v=${vParam}` };
  }

  const shortsOrEmbed = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,20})(?:\/|$)/);
  if (shortsOrEmbed) {
    const id = shortsOrEmbed[1];
    return { kind: "video", id, canonicalUrl: `https://www.youtube.com/watch?v=${id}` };
  }

  const listParam = parsed.searchParams.get("list")?.trim() ?? "";
  if (parsed.pathname === "/playlist" && /^[A-Za-z0-9_-]{8,80}$/.test(listParam)) {
    return { kind: "playlist", id: listParam, canonicalUrl: `https://www.youtube.com/playlist?list=${listParam}` };
  }

  const channelMatch = parsed.pathname.match(/^\/channel\/([A-Za-z0-9_-]{6,64})(?:\/|$)/);
  if (channelMatch) {
    return {
      kind: "channel",
      id: channelMatch[1],
      canonicalUrl: `https://www.youtube.com/channel/${channelMatch[1]}`,
    };
  }

  const handleMatch = parsed.pathname.match(/^\/(@[A-Za-z0-9._-]{2,60})(?:\/|$)/);
  if (handleMatch) {
    return {
      kind: "channel",
      id: handleMatch[1],
      canonicalUrl: `https://www.youtube.com/${handleMatch[1]}`,
    };
  }

  return null;
}

function pickThumbnail(thumbnails: unknown): string | null {
  if (!thumbnails || typeof thumbnails !== "object") return null;
  const map = thumbnails as Record<string, { url?: string } | undefined>;
  for (const key of ["high", "medium", "standard", "default"]) {
    const u = map[key]?.url;
    if (typeof u === "string" && isStrictPublicHttpUrl(u)) return u;
  }
  return null;
}

export function normalizeYouTubeLikedVideos(raw: unknown): NormalizedTasteItem[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
    ? ((raw as { items: unknown[] }).items)
    : [];
  const out: NormalizedTasteItem[] = [];

  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const id = cleanText(rec.id, 64);
    const snippet = rec.snippet && typeof rec.snippet === "object" ? (rec.snippet as Record<string, unknown>) : null;
    const contentDetails = rec.contentDetails && typeof rec.contentDetails === "object"
      ? (rec.contentDetails as Record<string, unknown>)
      : null;
    const title = cleanText(snippet?.title, 500);
    if (!id || !title) continue;

    out.push({
      provider: "youtube",
      external_id: `youtube:video:${id}`,
      media_type: "video",
      title,
      creator: cleanText(snippet?.channelTitle, 200) || null,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
      artwork_url: pickThumbnail(snippet?.thumbnails),
      duration_seconds: parseDurationToSeconds(contentDetails?.duration),
      consumed_at: normalizeIsoTimestamp(snippet?.publishedAt),
      taste_tags: normalizeTagList([
        "youtube",
        "liked",
        ...(Array.isArray(snippet?.tags) ? snippet.tags.slice(0, 4) : []),
      ], 8),
      metadata: {
        channel_id: cleanText(snippet?.channelId, 80) || null,
        description: cleanText(snippet?.description, 400) || null,
      },
    });
  }
  return out;
}

export function normalizeYouTubePlaylists(raw: unknown): NormalizedTasteItem[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
    ? ((raw as { items: unknown[] }).items)
    : [];
  const out: NormalizedTasteItem[] = [];

  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const id = cleanText(rec.id, 80);
    const snippet = rec.snippet && typeof rec.snippet === "object" ? (rec.snippet as Record<string, unknown>) : null;
    const contentDetails = rec.contentDetails && typeof rec.contentDetails === "object"
      ? (rec.contentDetails as Record<string, unknown>)
      : null;
    const title = cleanText(snippet?.title, 500);
    if (!id || !title) continue;

    out.push({
      provider: "youtube",
      external_id: `youtube:playlist:${id}`,
      media_type: "playlist",
      title,
      creator: cleanText(snippet?.channelTitle, 200) || null,
      url: `https://www.youtube.com/playlist?list=${encodeURIComponent(id)}`,
      artwork_url: pickThumbnail(snippet?.thumbnails),
      duration_seconds: null,
      consumed_at: normalizeIsoTimestamp(snippet?.publishedAt),
      taste_tags: normalizeTagList(["youtube", "playlist"], 6),
      metadata: {
        item_count: typeof contentDetails?.itemCount === "number" ? contentDetails.itemCount : null,
      },
    });
  }
  return out;
}

export function normalizeYouTubeSubscriptions(raw: unknown): NormalizedTasteItem[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
    ? ((raw as { items: unknown[] }).items)
    : [];
  const out: NormalizedTasteItem[] = [];

  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const snippet = rec.snippet && typeof rec.snippet === "object" ? (rec.snippet as Record<string, unknown>) : null;
    const resId = snippet?.resourceId && typeof snippet.resourceId === "object"
      ? (snippet.resourceId as Record<string, unknown>)
      : null;
    const channelId = cleanText(resId?.channelId ?? rec.id, 80);
    const title = cleanText(snippet?.title, 500);
    if (!channelId || !title) continue;

    out.push({
      provider: "youtube",
      external_id: `youtube:channel:${channelId}`,
      media_type: "channel",
      title,
      creator: title,
      url: `https://www.youtube.com/channel/${encodeURIComponent(channelId)}`,
      artwork_url: pickThumbnail(snippet?.thumbnails),
      duration_seconds: null,
      consumed_at: normalizeIsoTimestamp(snippet?.publishedAt),
      taste_tags: normalizeTagList(["youtube", "subscription"], 6),
      metadata: {
        description: cleanText(snippet?.description, 400) || null,
      },
    });
  }
  return out;
}

export async function fetchYouTubeTaste(
  accessToken: string,
  opts?: { fetchImpl?: typeof fetch; limit?: number },
): Promise<{ items: NormalizedTasteItem[]; warnings: string[] }> {
  const fetchFn = opts?.fetchImpl ?? fetch;
  const limit = Math.max(5, Math.min(50, Math.round(opts?.limit ?? 20)));
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };
  const warnings: string[] = [];
  const dedup = new Map<string, NormalizedTasteItem>();

  const endpoints = [
    {
      name: "liked-videos",
      url: `${YOUTUBE_API_BASE}/videos?myRating=like&part=snippet,contentDetails&maxResults=${limit}`,
      parse: normalizeYouTubeLikedVideos,
    },
    {
      name: "playlists",
      url: `${YOUTUBE_API_BASE}/playlists?mine=true&part=snippet,contentDetails&maxResults=${Math.min(limit, 20)}`,
      parse: normalizeYouTubePlaylists,
    },
    {
      name: "subscriptions",
      url: `${YOUTUBE_API_BASE}/subscriptions?mine=true&part=snippet&maxResults=${Math.min(limit, 25)}`,
      parse: normalizeYouTubeSubscriptions,
    },
  ];

  for (const ep of endpoints) {
    const res = await fetchFn(ep.url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 401) {
      throw new Error("YouTube Google OAuth token expired or revoked; reconnect required.");
    }
    if (!res.ok) {
      warnings.push(`YouTube ${ep.name} skipped (HTTP ${res.status})`);
      continue;
    }
    const json = await res.json().catch(() => null);
    for (const item of ep.parse(json)) {
      dedup.set(item.external_id, item);
    }
  }

  return { items: [...dedup.values()], warnings };
}

/**
 * SSRF-safe YouTube URL metadata lookup using YouTube's official oEmbed endpoint.
 * Rejects any non-YouTube or private/loopback URL before issuing a network request.
 */
export async function lookupYouTubeUrlMetadata(
  rawUrl: string,
  opts?: { fetchImpl?: typeof fetch },
): Promise<{ ok: true; item: NormalizedTasteItem } | { ok: false; error: string }> {
  const parsed = parseYouTubeUrl(rawUrl);
  if (!parsed) {
    return { ok: false, error: "Enter a valid public YouTube video, playlist, or channel URL." };
  }

  const fetchFn = opts?.fetchImpl ?? fetch;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`;
  const res = await fetchFn(oembedUrl, {
    method: "GET",
    redirect: "manual",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });

  if (!res.ok) {
    return { ok: false, error: `Could not fetch YouTube metadata (HTTP ${res.status}).` };
  }

  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const title = cleanText(data?.title, 500);
  if (!title) {
    return { ok: false, error: "YouTube metadata response did not include a title." };
  }
  const thumb = typeof data?.thumbnail_url === "string" && isStrictPublicHttpUrl(data.thumbnail_url)
    ? data.thumbnail_url
    : null;

  return {
    ok: true,
    item: {
      provider: "youtube",
      external_id: `youtube:${parsed.kind}:${parsed.id}`,
      media_type: parsed.kind,
      title,
      creator: cleanText(data?.author_name, 200) || null,
      url: parsed.canonicalUrl,
      artwork_url: thumb,
      duration_seconds: null,
      consumed_at: new Date().toISOString(),
      taste_tags: normalizeTagList(["youtube", parsed.kind], 6),
      metadata: {
        author_url: typeof data?.author_url === "string" && isStrictPublicHttpUrl(data.author_url)
          ? data.author_url
          : null,
        source_bucket: "url_lookup",
      },
    },
  };
}
