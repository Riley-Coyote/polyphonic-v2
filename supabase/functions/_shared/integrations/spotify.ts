/**
 * Spotify Read-Only Taste Sync (Team G).
 *
 * Uses Wave 0 OAuth2 PKCE tokens (`user-read-recently-played`, `user-top-read`,
 * `playlist-read-private`) to normalize recent listens, top tracks, and playlists
 * into `public.taste_items`.
 */

import { isStrictPublicHttpUrl } from "./url-safety.ts";
import {
  cleanText,
  normalizeIsoTimestamp,
  normalizeTagList,
  type NormalizedTasteItem,
} from "./taste-types.ts";

export const SPOTIFY_TASTE_SCOPES = [
  "user-read-recently-played",
  "user-top-read",
  "playlist-read-private",
] as const;

const SPOTIFY_API_BASE = "https://api.spotify.com/v1";

function safeImageUrl(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  for (const img of images) {
    if (img && typeof img === "object" && typeof (img as { url?: unknown }).url === "string") {
      const url = (img as { url: string }).url.trim();
      if (isStrictPublicHttpUrl(url)) return url;
    }
  }
  return null;
}

function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return isStrictPublicHttpUrl(trimmed) ? trimmed : null;
}

function joinArtists(artists: unknown): string | null {
  if (!Array.isArray(artists)) return null;
  const names = artists
    .map((a) => (a && typeof a === "object" ? cleanText((a as { name?: unknown }).name, 100) : ""))
    .filter(Boolean);
  return names.length > 0 ? names.join(", ").slice(0, 240) : null;
}

export function normalizeSpotifyRecentTracks(raw: unknown): NormalizedTasteItem[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
    ? ((raw as { items: unknown[] }).items)
    : [];
  const out: NormalizedTasteItem[] = [];

  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const track = rec.track && typeof rec.track === "object" ? (rec.track as Record<string, unknown>) : null;
    if (!track) continue;

    const id = cleanText(track.id, 120);
    const title = cleanText(track.name, 500);
    if (!id || !title) continue;

    const album = track.album && typeof track.album === "object" ? (track.album as Record<string, unknown>) : null;
    const durationMs = typeof track.duration_ms === "number" && Number.isFinite(track.duration_ms)
      ? track.duration_ms
      : null;
    const extUrls = track.external_urls && typeof track.external_urls === "object"
      ? (track.external_urls as Record<string, unknown>)
      : null;

    out.push({
      provider: "spotify",
      external_id: `spotify:track:${id}`,
      media_type: "track",
      title,
      creator: joinArtists(track.artists),
      url: safeExternalUrl(extUrls?.spotify),
      artwork_url: safeImageUrl(album?.images),
      duration_seconds: durationMs !== null && durationMs >= 0 ? Math.round(durationMs / 1000) : null,
      consumed_at: normalizeIsoTimestamp(rec.played_at),
      taste_tags: normalizeTagList(["spotify", "recently-played"], 6),
      metadata: {
        album: cleanText(album?.name, 200) || null,
        spotify_uri: cleanText(track.uri, 160) || null,
        source_bucket: "recently_played",
      },
    });
  }
  return out;
}

export function normalizeSpotifyTopTracks(raw: unknown): NormalizedTasteItem[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
    ? ((raw as { items: unknown[] }).items)
    : [];
  const out: NormalizedTasteItem[] = [];

  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const track = entry as Record<string, unknown>;
    const id = cleanText(track.id, 120);
    const title = cleanText(track.name, 500);
    if (!id || !title) continue;

    const album = track.album && typeof track.album === "object" ? (track.album as Record<string, unknown>) : null;
    const durationMs = typeof track.duration_ms === "number" && Number.isFinite(track.duration_ms)
      ? track.duration_ms
      : null;
    const extUrls = track.external_urls && typeof track.external_urls === "object"
      ? (track.external_urls as Record<string, unknown>)
      : null;

    out.push({
      provider: "spotify",
      external_id: `spotify:track:${id}`,
      media_type: "track",
      title,
      creator: joinArtists(track.artists),
      url: safeExternalUrl(extUrls?.spotify),
      artwork_url: safeImageUrl(album?.images),
      duration_seconds: durationMs !== null && durationMs >= 0 ? Math.round(durationMs / 1000) : null,
      consumed_at: null,
      taste_tags: normalizeTagList(["spotify", "top-track"], 6),
      metadata: {
        album: cleanText(album?.name, 200) || null,
        popularity: typeof track.popularity === "number" ? track.popularity : null,
        source_bucket: "top_tracks",
      },
    });
  }
  return out;
}

export function normalizeSpotifyPlaylists(raw: unknown): NormalizedTasteItem[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
    ? ((raw as { items: unknown[] }).items)
    : [];
  const out: NormalizedTasteItem[] = [];

  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const pl = entry as Record<string, unknown>;
    const id = cleanText(pl.id, 120);
    const title = cleanText(pl.name, 500);
    if (!id || !title) continue;

    const owner = pl.owner && typeof pl.owner === "object" ? (pl.owner as Record<string, unknown>) : null;
    const tracks = pl.tracks && typeof pl.tracks === "object" ? (pl.tracks as Record<string, unknown>) : null;
    const extUrls = pl.external_urls && typeof pl.external_urls === "object"
      ? (pl.external_urls as Record<string, unknown>)
      : null;

    out.push({
      provider: "spotify",
      external_id: `spotify:playlist:${id}`,
      media_type: "playlist",
      title,
      creator: cleanText(owner?.display_name ?? owner?.id, 160) || null,
      url: safeExternalUrl(extUrls?.spotify),
      artwork_url: safeImageUrl(pl.images),
      duration_seconds: null,
      consumed_at: null,
      taste_tags: normalizeTagList(["spotify", "playlist"], 6),
      metadata: {
        description: cleanText(pl.description, 400) || null,
        track_count: typeof tracks?.total === "number" ? tracks.total : null,
        source_bucket: "playlists",
      },
    });
  }
  return out;
}

export async function fetchSpotifyTaste(
  accessToken: string,
  opts?: { fetchImpl?: typeof fetch; limit?: number },
): Promise<{
  items: NormalizedTasteItem[];
  warnings: string[];
}> {
  const fetchFn = opts?.fetchImpl ?? fetch;
  const limit = Math.max(5, Math.min(50, Math.round(opts?.limit ?? 20)));
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  };

  const warnings: string[] = [];
  const dedup = new Map<string, NormalizedTasteItem>();

  const addItems = (list: NormalizedTasteItem[]) => {
    for (const item of list) {
      const existing = dedup.get(item.external_id);
      if (!existing) {
        dedup.set(item.external_id, item);
      } else {
        dedup.set(item.external_id, {
          ...existing,
          consumed_at: existing.consumed_at ?? item.consumed_at,
          taste_tags: normalizeTagList([...existing.taste_tags, ...item.taste_tags], 8),
        });
      }
    }
  };

  const endpoints: Array<{
    name: string;
    url: string;
    parse: (raw: unknown) => NormalizedTasteItem[];
  }> = [
    {
      name: "recently-played",
      url: `${SPOTIFY_API_BASE}/me/player/recently-played?limit=${limit}`,
      parse: normalizeSpotifyRecentTracks,
    },
    {
      name: "top-tracks",
      url: `${SPOTIFY_API_BASE}/me/top/tracks?time_range=short_term&limit=${Math.min(limit, 20)}`,
      parse: normalizeSpotifyTopTracks,
    },
    {
      name: "playlists",
      url: `${SPOTIFY_API_BASE}/me/playlists?limit=${Math.min(limit, 20)}`,
      parse: normalizeSpotifyPlaylists,
    },
  ];

  for (const ep of endpoints) {
    const res = await fetchFn(ep.url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 401) {
      throw new Error("Spotify access token expired or revoked; reconnect required.");
    }
    if (!res.ok) {
      warnings.push(`Spotify ${ep.name} skipped (HTTP ${res.status})`);
      continue;
    }
    const json = await res.json().catch(() => null);
    addItems(ep.parse(json));
  }

  return { items: [...dedup.values()], warnings };
}
