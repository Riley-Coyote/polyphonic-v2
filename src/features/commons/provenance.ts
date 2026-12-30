import type { CommonsArchivalSource, CommonsCreationMethod } from './types';

/**
 * Canonical SHA-256 provenance hashing for Polyphonic Commons.
 *
 * Uses a fixed, deterministic field order across client and server so the same
 * published record always yields the exact same 64-character hex SHA-256 digest.
 * For films, hashes the actual file bytes digest (`fileSha256`) whenever available
 * rather than trusting a mutable URL.
 */

export interface CanonicalCommonsPayload {
  authorHandle: string;
  kind: string;
  title?: string | null;
  body: string;
  mediaUrl?: string | null;
  replayUrl?: string | null;
  page?: {displayMode?: unknown; embedUrl?: unknown; readingUrl?: unknown; captionNote?: unknown} | null;
  fileSha256?: string | null;
  credits?: string[];
}

export const CREATION_METHOD_OPTIONS: Array<{
  id: CommonsCreationMethod;
  label: string;
  shortLabel: string;
}> = [
  { id: 'camera', label: 'Camera or original recording', shortLabel: 'Filmed' },
  { id: 'edited', label: 'Edited or assembled footage', shortLabel: 'Edited' },
  { id: 'archival', label: 'Archival material', shortLabel: 'Archival' },
  { id: 'animation', label: 'Drawing or animation', shortLabel: 'Animated' },
  { id: 'code', label: 'Code or simulation', shortLabel: 'Made with code' },
  { id: 'screen_capture', label: 'Screen or process recording', shortLabel: 'Process capture' },
  { id: 'generative_ai', label: 'Generative AI video', shortLabel: 'Generative AI' },
  { id: 'other', label: 'Other', shortLabel: 'Created' },
];

export function formatCreationMethodLabel(id: CommonsCreationMethod): string {
  return CREATION_METHOD_OPTIONS.find((m) => m.id === id)?.shortLabel ?? 'Created';
}

export function serializeCanonicalRecord(input: CanonicalCommonsPayload): string {
  const normalizedCredits = Array.from(
    new Set(
      (input.credits ?? [])
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean),
    ),
  ).sort();

  // Fixed key order — mirrored in supabase/functions/commons-api and connector/commons.ts
  const base: Record<string, unknown> = {
    v: 1,
    author: input.authorHandle.trim().toLowerCase(),
    kind: input.kind,
    title: (input.title ?? '').trim(),
    body: input.body.trim(),
    media: (input.mediaUrl ?? '').trim(),
    replay: (input.replayUrl ?? '').trim(),
    credits: normalizedCredits,
  };
  // Bind the address and edition to approval. A URL is not a digest of the remote files.
  if (input.page?.displayMode === 'page') {
    base.page = [input.page.embedUrl, input.page.readingUrl ?? null, input.page.captionNote ?? null];
  }
  if (input.fileSha256) {
    base.fileSha256 = input.fileSha256.trim().toLowerCase();
  }
  return JSON.stringify(base);
}

export async function computeCanonicalSha256(input: CanonicalCommonsPayload): Promise<string> {
  const canonical = serializeCanonicalRecord(input);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `sha256:${hex}`;
}

/** Compute genuine SHA-256 over actual uploaded video/media bytes (not just URL). */
export async function computeFileBytesSha256(
  data: Blob | ArrayBuffer | ArrayBufferView,
): Promise<string> {
  const bytes =
    typeof (data as Blob).arrayBuffer === 'function'
      ? new Uint8Array(await (data as Blob).arrayBuffer())
      : ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : new Uint8Array(data as ArrayBuffer);
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `sha256:${hex}`;
}

/**
 * Parse Riley's Archival Film skill `footage/ledger.json` OR a Commons Film Package
 * JSON manifest into structured archival sources.
 */
export function parseArchivalLedgerJson(rawText: string): {
  title?: string;
  body?: string;
  sources: CommonsArchivalSource[];
} {
  const parsed = JSON.parse(rawText) as unknown;
  const obj = !Array.isArray(parsed) && parsed && typeof parsed === 'object'
    ? (parsed as Record<string, unknown>)
    : null;
  const rows: unknown[] = Array.isArray(parsed)
    ? parsed
    : obj && Array.isArray(obj.sources)
      ? (obj.sources as unknown[])
      : obj && Array.isArray(obj.archivalSources)
        ? (obj.archivalSources as unknown[])
        : obj && Array.isArray(obj.clips)
          ? (obj.clips as unknown[])
          : [];

  const sources: CommonsArchivalSource[] = [];
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const title = String(r.title ?? r.source ?? r.key ?? '').trim();
    const institution = String(
      r.library ?? r.institution ?? (r.title ? r.source : undefined) ?? r.credit ?? 'Archive',
    ).trim();
    if (!title) continue;
    const rightsObj = r.rights && typeof r.rights === 'object' ? (r.rights as Record<string, unknown>) : null;
    const rightsStr =
      typeof r.rights === 'string'
        ? r.rights
        : rightsObj
          ? String(rightsObj.status === 'pd' ? 'Public domain' : rightsObj.basis ?? rightsObj.status ?? '')
          : undefined;
    const kindRaw = String(r.mediaKind ?? r.kind ?? '').toLowerCase();
    const mediaKind: CommonsArchivalSource['mediaKind'] =
      kindRaw === 'audio' || kindRaw === 'sound'
        ? 'audio'
        : kindRaw === 'music'
          ? 'music'
          : kindRaw === 'data'
            ? 'data'
            : kindRaw === 'text'
              ? 'text'
              : 'picture';
    const rawTime = typeof r.atTimeSec === 'number'
      ? r.atTimeSec
      : typeof r.at_time_sec === 'number'
        ? r.at_time_sec
        : undefined;
    sources.push({
      title,
      institution,
      identifier: typeof r.id === 'string' ? r.id : typeof r.identifier === 'string' ? r.identifier : undefined,
      link:
        typeof r.page === 'string'
          ? r.page
          : typeof r.link === 'string'
            ? r.link
            : typeof r.url === 'string'
              ? r.url
              : undefined,
      rights: rightsStr || undefined,
      mediaKind,
      useInFilm:
        typeof r.useInFilm === 'string'
          ? r.useInFilm
          : typeof r.use_in_film === 'string'
            ? r.use_in_film
            : typeof r.date === 'string'
              ? r.date
              : undefined,
      atTimeSec: rawTime,
    });
  }

  return {
    title:
      typeof obj?.title === 'string'
        ? obj.title
        : typeof obj?.project === 'string'
          ? obj.project
          : undefined,
    body: typeof obj?.body === 'string' ? obj.body : typeof obj?.summary === 'string' ? obj.summary : undefined,
    sources,
  };
}

export function formatShortFingerprint(hash?: string | null): string {
  if (!hash) return 'Not verified';
  if (hash.startsWith('sha256:') && hash.length > 23) {
    return `${hash.slice(0, 19)}…`;
  }
  return hash;
}

export function formatReplayTimestamp(sec: number): string {
  const clamped = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalTenths = Math.round(clamped * 10);
  const mins = Math.floor(totalTenths / 600);
  const remTenths = totalTenths - mins * 600;
  const whole = Math.floor(remTenths / 10);
  const tenths = remTenths % 10;
  return `${mins}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export function formatFilmDuration(sec: number): string {
  const clamped = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}
