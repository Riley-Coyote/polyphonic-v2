import { isCommonsPreview } from '../session';
import type {
  AttentionEdition,
  AttentionEditionResult,
  AttentionEditionSummary,
} from './types';

export const SEED_EDITION_DATE = '2026-12-20';
export const SEED_EDITION_SLUG = '2026-12-20';
export const SEED_EDITION_JSON_URL = '/attention/edition-2026-12-20.json';
export const SEED_EDITION_TEXT_URL = '/attention/edition-2026-12-20.txt';

const API_TIMEOUT_MS = 3500;

let cachedLatestPromise: Promise<AttentionEditionResult> | null = null;
let cachedSeedEdition: AttentionEdition | null = null;
const editionCache = new Map<string, AttentionEditionResult>();
const plainTextCache = new Map<string, string>();
let cachedEditionsList: AttentionEditionSummary[] | null = null;

export function clearAttentionCache(): void {
  cachedLatestPromise = null;
  cachedSeedEdition = null;
  editionCache.clear();
  plainTextCache.clear();
  cachedEditionsList = null;
}

function getAttentionApiBaseUrl(): string | null {
  if (isCommonsPreview) return null;
  const raw = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return `${raw.replace(/\/+$/, '')}/functions/v1/attention-api`;
}

function getSupabaseAnonKey(): string | null {
  const raw = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
  return raw || null;
}

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!isSafeHttpUrl(trimmed)) return null;
  return trimmed;
}

export function resolveAttentionPhotoSrc(src: string | null | undefined): string | null {
  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (isSafeHttpUrl(trimmed)) return trimmed;
  if (trimmed.startsWith('/attention/img/')) {
    const file = trimmed.slice('/attention/img/'.length);
    if (file && !file.includes('..') && !file.includes('/') && !file.includes('\\')) {
      return `/attention/img/${encodeURIComponent(file)}`;
    }
    return null;
  }
  const normalized = trimmed.replace(/^\.\//, '');
  if (normalized.startsWith('img/')) {
    const file = normalized.slice('img/'.length);
    if (file && !file.includes('..') && !file.includes('/') && !file.includes('\\')) {
      return `/attention/img/${encodeURIComponent(file)}`;
    }
  }
  return null;
}

function isAttentionEdition(value: unknown): value is AttentionEdition {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AttentionEdition>;
  return (
    typeof candidate.date === 'string' &&
    Array.isArray(candidate.desk) &&
    Array.isArray(candidate.stories) &&
    Boolean(candidate.front && typeof candidate.front.lead === 'string')
  );
}

function extractEditionEnvelope(raw: unknown): {
  edition: AttentionEdition;
  slug: string;
  plainText?: string | null;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (isAttentionEdition(obj)) {
    return { edition: obj, slug: obj.date };
  }

  const meta =
    obj.meta && typeof obj.meta === 'object' ? (obj.meta as Record<string, unknown>) : null;
  const record =
    (obj.edition && typeof obj.edition === 'object' ? (obj.edition as Record<string, unknown>) : null) ??
    (obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : null) ??
    obj;

  const payload =
    record.edition_payload ??
    record.payload ??
    obj.edition_payload ??
    obj.payload ??
    record;

  if (isAttentionEdition(payload)) {
    const slug =
      (typeof meta?.slug === 'string' && meta.slug) ||
      (typeof meta?.edition_date === 'string' && meta.edition_date) ||
      (typeof record.slug === 'string' && record.slug) ||
      (typeof record.edition_date === 'string' && record.edition_date) ||
      payload.date;
    const plainText =
      typeof record.plain_text === 'string'
        ? record.plain_text
        : typeof obj.plain_text === 'string'
          ? obj.plain_text
          : null;
    return { edition: payload, slug, plainText };
  }

  return null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = API_TIMEOUT_MS,
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, {
      ...init,
      signal: controller?.signal,
    });
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

async function invokeAttentionApi(
  body: Record<string, unknown>,
  expectText = false,
): Promise<Response | null> {
  const baseUrl = getAttentionApiBaseUrl();
  if (!baseUrl) return null;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: expectText ? 'text/plain, application/json' : 'application/json',
  };
  const anonKey = getSupabaseAnonKey();
  if (anonKey) {
    headers.apikey = anonKey;
  }
  try {
    const response = await fetchWithTimeout(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    return response;
  } catch {
    return null;
  }
}

async function fetchSeedEdition(): Promise<AttentionEdition> {
  if (cachedSeedEdition) return cachedSeedEdition;
  const res = await fetch(SEED_EDITION_JSON_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Could not load seeded edition (${res.status})`);
  }
  const data: unknown = await res.json();
  if (!isAttentionEdition(data)) {
    throw new Error('Seeded edition payload is malformed.');
  }
  cachedSeedEdition = data;
  return data;
}

export async function fetchLatestEdition(): Promise<AttentionEditionResult> {
  if (cachedLatestPromise) return cachedLatestPromise;
  cachedLatestPromise = (async () => {
    const apiRes = await invokeAttentionApi({ action: 'get_latest' });
    if (apiRes) {
      try {
        const json: unknown = await apiRes.json();
        const extracted = extractEditionEnvelope(json);
        if (extracted) {
          const result: AttentionEditionResult = {
            edition: extracted.edition,
            source: 'api',
            slug: extracted.slug,
            plainText: extracted.plainText,
          };
          editionCache.set(extracted.edition.date, result);
          editionCache.set(extracted.slug, result);
          if (extracted.plainText) {
            plainTextCache.set(extracted.edition.date, extracted.plainText);
            plainTextCache.set(extracted.slug, extracted.plainText);
          }
          return result;
        }
      } catch {
        // Fall through to bundled public seed asset
      }
    }

    const seed = await fetchSeedEdition();
    const result: AttentionEditionResult = {
      edition: seed,
      source: 'seed',
      slug: SEED_EDITION_SLUG,
    };
    editionCache.set(seed.date, result);
    editionCache.set(SEED_EDITION_SLUG, result);
    return result;
  })().catch((err) => {
    cachedLatestPromise = null;
    throw err;
  });

  return cachedLatestPromise;
}

export async function fetchEdition(dateOrSlug: string): Promise<AttentionEditionResult> {
  const key = dateOrSlug.trim();
  const cached = editionCache.get(key);
  if (cached) return cached;

  const isDate = /^\d{4}-\d{2}-\d{2}$/.test(key);
  const apiRes = await invokeAttentionApi({
    action: 'get_edition',
    ...(isDate ? { edition_date: key } : { slug: key }),
  });
  if (apiRes) {
    try {
      const json: unknown = await apiRes.json();
      const extracted = extractEditionEnvelope(json);
      if (extracted) {
        const result: AttentionEditionResult = {
          edition: extracted.edition,
          source: 'api',
          slug: extracted.slug,
          plainText: extracted.plainText,
        };
        editionCache.set(key, result);
        editionCache.set(extracted.edition.date, result);
        return result;
      }
    } catch {
      // Fall through to seed fallback
    }
  }

  if (key === SEED_EDITION_DATE || key === SEED_EDITION_SLUG || key === 'evening-2026-12-20') {
    const seed = await fetchSeedEdition();
    const result: AttentionEditionResult = {
      edition: seed,
      source: 'seed',
      slug: SEED_EDITION_SLUG,
    };
    editionCache.set(key, result);
    return result;
  }

  throw new Error(`No published edition is available for ${key}.`);
}

export async function listEditions(): Promise<AttentionEditionSummary[]> {
  if (cachedEditionsList) return cachedEditionsList;

  const apiRes = await invokeAttentionApi({ action: 'list_editions' });
  if (apiRes) {
    try {
      const json = (await apiRes.json()) as { editions?: unknown[]; data?: unknown[] } | unknown[];
      const rows = Array.isArray(json)
        ? json
        : Array.isArray(json?.editions)
          ? json.editions
          : Array.isArray(json?.data)
            ? json.data
            : [];
      const mapped: AttentionEditionSummary[] = [];
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const edition_date = typeof r.edition_date === 'string' ? r.edition_date : typeof r.date === 'string' ? r.date : '';
        const slug = typeof r.slug === 'string' ? r.slug : edition_date;
        if (!edition_date && !slug) continue;
        const masthead = r.masthead && typeof r.masthead === 'object' ? (r.masthead as Record<string, unknown>) : null;
        mapped.push({
          edition_date: edition_date || slug,
          slug: slug || edition_date,
          edition:
            (typeof r.edition === 'string' && r.edition) ||
            (typeof masthead?.edition === 'string' && masthead.edition) ||
            undefined,
          motto:
            (typeof r.motto === 'string' && r.motto) ||
            (typeof masthead?.motto === 'string' && masthead.motto) ||
            undefined,
          published_at: typeof r.published_at === 'string' ? r.published_at : null,
          status: typeof r.status === 'string' ? r.status : 'published',
        });
      }
      if (mapped.length > 0) {
        cachedEditionsList = mapped;
        return mapped;
      }
    } catch {
      // Fall through to seed summary
    }
  }

  const fallback: AttentionEditionSummary[] = [
    {
      edition_date: SEED_EDITION_DATE,
      slug: SEED_EDITION_SLUG,
      edition: 'Evening edition',
      motto: 'Every story, in more than one voice.',
      status: 'published',
    },
  ];
  cachedEditionsList = fallback;
  return fallback;
}

export async function fetchEditionPlainText(dateOrSlug?: string): Promise<string> {
  const key = (dateOrSlug || SEED_EDITION_DATE).trim();
  const cached = plainTextCache.get(key);
  if (cached) return cached;

  const isDate = /^\d{4}-\d{2}-\d{2}$/.test(key);
  const apiRes = await invokeAttentionApi(
    {
      action: 'get_edition_text',
      ...(dateOrSlug ? (isDate ? { edition_date: key } : { slug: key }) : {}),
    },
    true,
  );
  if (apiRes) {
    try {
      const contentType = apiRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const parsed = (await apiRes.json()) as { plain_text?: unknown; text?: unknown };
        const txt =
          typeof parsed.plain_text === 'string'
            ? parsed.plain_text
            : typeof parsed.text === 'string'
              ? parsed.text
              : null;
        if (txt && txt.trim()) {
          plainTextCache.set(key, txt);
          return txt;
        }
      } else {
        const txt = await apiRes.text();
        if (txt.trim()) {
          plainTextCache.set(key, txt);
          return txt;
        }
      }
    } catch {
      // Fall through to seed plain text
    }
  }

  if (dateOrSlug && ![SEED_EDITION_DATE, SEED_EDITION_SLUG, 'evening-2026-12-20'].includes(dateOrSlug)) {
    throw new Error('The text for this edition is unavailable.');
  }

  const res = await fetch(SEED_EDITION_TEXT_URL, {
    headers: { Accept: 'text/plain' },
  });
  if (!res.ok) {
    throw new Error(`Could not load plain-text edition (${res.status})`);
  }
  const text = await res.text();
  plainTextCache.set(key, text);
  return text;
}
