/**
 * Apple Music Integration (Team G):
 * 1. MusicKit server-minted ES256 Developer JWT + user token stored in Wave 0
 *    `private.external_credentials` (when Apple Developer credentials are configured).
 * 2. Clean zero-key Apple Music / iTunes Library XML plist & CSV playlist import parser
 *    so users can immediately import their musical taste with zero Apple Developer keys.
 */

import { base64UrlEncode } from "../external-vault/cipher.ts";
import { isStrictPublicHttpUrl } from "./url-safety.ts";
import {
  cleanText,
  normalizeIsoTimestamp,
  normalizeTagList,
  parseDurationToSeconds,
  type NormalizedTasteItem,
} from "./taste-types.ts";

const APPLE_MUSIC_API_BASE = "https://api.music.apple.com/v1";

function getEnv(name: string): string {
  const denoEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
  return (denoEnv?.get(name) ?? "").trim();
}

export function isAppleMusicServerConfigured(): boolean {
  return Boolean(
    getEnv("APPLE_MUSIC_TEAM_ID") &&
      getEnv("APPLE_MUSIC_KEY_ID") &&
      getEnv("APPLE_MUSIC_PRIVATE_KEY"),
  );
}

function pemToPkcs8Bytes(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, "")
    .replace(/-----END [A-Z0-9 ]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Mints a real ES256 (ECDSA P-256 + SHA-256) Apple Music Developer JWT via Web Crypto.
 */
export async function mintAppleMusicDeveloperJwt(opts: {
  teamId: string;
  keyId: string;
  privateKeyPem: string;
  nowSeconds?: number;
  ttlSeconds?: number;
}): Promise<string> {
  const teamId = opts.teamId.trim();
  const keyId = opts.keyId.trim();
  if (!teamId || !keyId || !opts.privateKeyPem.trim()) {
    throw new Error("Apple Music Team ID, Key ID, and PKCS#8 P-256 private key are required.");
  }

  const now = Math.floor(opts.nowSeconds ?? Date.now() / 1000);
  // Apple Music JWT max validity is 180 days; keep server tokens short-lived (1h default).
  const ttl = Math.max(60, Math.min(86_400, Math.round(opts.ttlSeconds ?? 3_600)));

  const header = { alg: "ES256", kid: keyId };
  const payload = { iss: teamId, iat: now, exp: now + ttl };

  const enc = new TextEncoder();
  const signingInput = `${base64UrlEncode(enc.encode(JSON.stringify(header)))}.${base64UrlEncode(enc.encode(JSON.stringify(payload)))}`;

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8Bytes(opts.privateKeyPem),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    cryptoKey,
    enc.encode(signingInput),
  );

  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function mintAppleMusicDeveloperJwtFromEnv(): Promise<string> {
  return await mintAppleMusicDeveloperJwt({
    teamId: getEnv("APPLE_MUSIC_TEAM_ID"),
    keyId: getEnv("APPLE_MUSIC_KEY_ID"),
    privateKeyPem: getEnv("APPLE_MUSIC_PRIVATE_KEY"),
  });
}

function resolveAppleArtwork(artwork: unknown): string | null {
  if (!artwork || typeof artwork !== "object") return null;
  const rawUrl = (artwork as { url?: unknown }).url;
  if (typeof rawUrl !== "string") return null;
  const filled = rawUrl.replace("{w}", "300").replace("{h}", "300");
  return isStrictPublicHttpUrl(filled) ? filled : null;
}

export async function fetchAppleMusicRecent(
  developerToken: string,
  musicUserToken: string,
  opts?: { fetchImpl?: typeof fetch; limit?: number },
): Promise<{ items: NormalizedTasteItem[]; warnings: string[] }> {
  const fetchFn = opts?.fetchImpl ?? fetch;
  const limit = Math.max(5, Math.min(30, Math.round(opts?.limit ?? 20)));
  const headers = {
    Authorization: `Bearer ${developerToken}`,
    "Music-User-Token": musicUserToken,
    Accept: "application/json",
  };

  const warnings: string[] = [];
  const items: NormalizedTasteItem[] = [];

  const recentRes = await fetchFn(
    `${APPLE_MUSIC_API_BASE}/me/recent/played/tracks?limit=${limit}`,
    { method: "GET", headers, signal: AbortSignal.timeout(12_000) },
  );
  if (recentRes.status === 401 || recentRes.status === 403) {
    throw new Error("Apple Music token expired or unauthorized; reconnect MusicKit or import XML/CSV.");
  }
  if (recentRes.ok) {
    const json = (await recentRes.json().catch(() => null)) as { data?: unknown[] } | null;
    for (const entry of json?.data ?? []) {
      if (!entry || typeof entry !== "object") continue;
      const rec = entry as Record<string, unknown>;
      const attrs = rec.attributes && typeof rec.attributes === "object"
        ? (rec.attributes as Record<string, unknown>)
        : null;
      const id = cleanText(rec.id, 120);
      const title = cleanText(attrs?.name, 500);
      if (!id || !title) continue;

      const durationMs = typeof attrs?.durationInMillis === "number" ? attrs.durationInMillis : null;
      items.push({
        provider: "apple_music",
        external_id: `apple_music:track:${id}`,
        media_type: "track",
        title,
        creator: cleanText(attrs?.artistName, 240) || null,
        url: typeof attrs?.url === "string" && isStrictPublicHttpUrl(attrs.url) ? attrs.url : null,
        artwork_url: resolveAppleArtwork(attrs?.artwork),
        duration_seconds: durationMs !== null && durationMs >= 0 ? Math.round(durationMs / 1000) : null,
        consumed_at: null,
        taste_tags: normalizeTagList([
          "apple-music",
          ...(Array.isArray(attrs?.genreNames) ? attrs.genreNames.slice(0, 3) : []),
        ], 6),
        metadata: {
          album: cleanText(attrs?.albumName, 200) || null,
          source_bucket: "musickit_recent",
        },
      });
    }
  } else {
    warnings.push(`Apple Music recently played skipped (HTTP ${recentRes.status})`);
  }

  return { items, warnings };
}

/* ──────────────── Zero-Key Apple Music XML & CSV Import Parsers ──────────────── */

function decodeXmlBasic(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (match, body) => {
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
    switch (lower) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default:
        return match;
    }
  });
}

function stableTrackHash(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Parses Apple Music / iTunes exported `Library.xml` or playlist `.xml` plist files
 * without requiring any Apple Developer credentials.
 */
export function parseAppleMusicLibraryXml(
  xml: string,
  maxItems = 250,
): NormalizedTasteItem[] {
  const safeMax = Math.max(1, Math.min(500, Math.round(maxItems)));
  const tracksAnchor = xml.indexOf("<key>Tracks</key>");
  let searchRegion = tracksAnchor >= 0 ? xml.slice(tracksAnchor) : xml;
  const playlistsAnchor = searchRegion.indexOf("<key>Playlists</key>");
  if (playlistsAnchor > 0) {
    searchRegion = searchRegion.slice(0, playlistsAnchor);
  }

  // Match flat track <dict> blocks (contain <key>Name</key> and no nested <dict>).
  const dictRe = /<dict>((?:(?!<dict>)[\s\S])*?)<\/dict>/gi;
  const pairRe = /<key>([^<]+)<\/key>\s*<(string|integer|date)>([^<]*)<\/\2>/gi;

  const out: NormalizedTasteItem[] = [];
  const seen = new Set<string>();

  for (const match of searchRegion.matchAll(dictRe)) {
    if (out.length >= safeMax) break;
    const body = match[1];
    if (!body.includes("<key>Name</key>")) continue;

    const fields: Record<string, string> = {};
    for (const pair of body.matchAll(pairRe)) {
      fields[decodeXmlBasic(pair[1]).trim()] = decodeXmlBasic(pair[3]).trim();
    }
    if (fields["Playlist ID"] || fields["Playlist Persistent ID"]) continue;

    const title = cleanText(fields.Name, 500);
    if (!title) continue;
    const creator = cleanText(fields.Artist || fields["Album Artist"] || fields.Composer, 240) || null;
    const album = cleanText(fields.Album, 200) || null;
    const genre = cleanText(fields.Genre, 80) || null;
    const persistentId = cleanText(fields["Persistent ID"] || fields["Track ID"], 120);
    const externalId = persistentId
      ? `apple_music:xml:${persistentId}`
      : `apple_music:xml:${stableTrackHash(`${title}|${creator ?? ""}|${album ?? ""}`)}`;

    if (seen.has(externalId)) continue;
    seen.add(externalId);

    const totalTimeMs = fields["Total Time"] && /^\d+$/.test(fields["Total Time"])
      ? Number.parseInt(fields["Total Time"], 10)
      : null;

    out.push({
      provider: "apple_music",
      external_id: externalId,
      media_type: "track",
      title,
      creator,
      url: null,
      artwork_url: null,
      duration_seconds: totalTimeMs !== null ? Math.round(totalTimeMs / 1000) : null,
      consumed_at: normalizeIsoTimestamp(fields["Play Date UTC"] || fields["Date Added"]),
      taste_tags: normalizeTagList(["apple-music", genre], 6),
      metadata: {
        album,
        genre,
        play_count: fields["Play Count"] && /^\d+$/.test(fields["Play Count"])
          ? Number.parseInt(fields["Play Count"], 10)
          : null,
        year: fields.Year && /^\d{4}$/.test(fields.Year)
          ? Number.parseInt(fields.Year, 10)
          : null,
        source_bucket: "xml_import",
      },
    });
  }

  return out;
}

function parseDelimitedRows(raw: string): string[][] {
  const input = raw.replace(/^\uFEFF/, "");
  const firstLineEnd = input.search(/\r?\n/);
  const firstLine = firstLineEnd >= 0 ? input.slice(0, firstLineEnd) : input;
  const delimiter = firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"' && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r" && input[i + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

/**
 * Parses CSV or tab-delimited TSV playlist exports (Apple Music / Music.app / Soundiiz / SongShift).
 */
export function parseAppleMusicCsv(
  csv: string,
  maxItems = 250,
): NormalizedTasteItem[] {
  const safeMax = Math.max(1, Math.min(500, Math.round(maxItems)));
  const rows = parseDelimitedRows(csv);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) =>
    h.replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""),
  );
  const findCol = (...candidates: string[]): number =>
    header.findIndex((h) => candidates.includes(h));

  const titleIdx = findCol("title", "name", "track", "track_name", "song", "song_name");
  if (titleIdx < 0) return [];
  const artistIdx = findCol("artist", "artists", "artist_name", "creator", "band");
  const albumIdx = findCol("album", "album_name");
  const genreIdx = findCol("genre", "genres");
  const durationIdx = findCol("duration", "time", "duration_seconds", "duration_ms");
  const dateIdx = findCol("played_at", "play_date", "date_added", "added_at", "date");
  const urlIdx = findCol("url", "apple_music_url", "link");
  const idIdx = findCol("id", "track_id", "isrc", "apple_music_id");

  const out: NormalizedTasteItem[] = [];
  const seen = new Set<string>();

  for (let i = 1; i < rows.length && out.length < safeMax; i += 1) {
    const r = rows[i];
    const title = cleanText(r[titleIdx], 500);
    if (!title) continue;
    const creator = artistIdx >= 0 ? cleanText(r[artistIdx], 240) || null : null;
    const album = albumIdx >= 0 ? cleanText(r[albumIdx], 200) || null : null;
    const genre = genreIdx >= 0 ? cleanText(r[genreIdx], 80) || null : null;
    const rawId = idIdx >= 0 ? cleanText(r[idIdx], 120) : "";
    const externalId = rawId
      ? `apple_music:csv:${rawId}`
      : `apple_music:csv:${stableTrackHash(`${title}|${creator ?? ""}|${album ?? ""}`)}`;

    if (seen.has(externalId)) continue;
    seen.add(externalId);

    let durationSeconds: number | null = null;
    if (durationIdx >= 0) {
      const rawDur = (r[durationIdx] ?? "").trim();
      if (header[durationIdx] === "duration_ms" && /^\d+$/.test(rawDur)) {
        durationSeconds = Math.round(Number.parseInt(rawDur, 10) / 1000);
      } else {
        durationSeconds = parseDurationToSeconds(rawDur);
      }
    }

    const rawUrl = urlIdx >= 0 ? (r[urlIdx] ?? "").trim() : "";
    const safeUrl = rawUrl && isStrictPublicHttpUrl(rawUrl) ? rawUrl : null;

    out.push({
      provider: "apple_music",
      external_id: externalId,
      media_type: "track",
      title,
      creator,
      url: safeUrl,
      artwork_url: null,
      duration_seconds: durationSeconds,
      consumed_at: dateIdx >= 0 ? normalizeIsoTimestamp(r[dateIdx]) : null,
      taste_tags: normalizeTagList(["apple-music", genre], 6),
      metadata: {
        album,
        genre,
        source_bucket: "csv_import",
      },
    });
  }

  return out;
}

export function parseAppleMusicExport(
  content: string,
  format: "auto" | "xml" | "csv" = "auto",
  maxItems = 250,
): { format: "xml" | "csv"; items: NormalizedTasteItem[] } {
  const trimmed = content.trim();
  const detected: "xml" | "csv" = format === "auto"
    ? (trimmed.startsWith("<?xml") || trimmed.includes("<plist") || trimmed.includes("<key>Tracks</key>")
        ? "xml"
        : "csv")
    : format;

  const items = detected === "xml"
    ? parseAppleMusicLibraryXml(trimmed, maxItems)
    : parseAppleMusicCsv(trimmed, maxItems);
  return { format: detected, items };
}
