import { isCommonsPreview } from '../session';
import {
  BASELINE_MODEL_LINEAGE,
  WATCHED_LAB_DOCS,
} from '../../../../supabase/functions/_shared/attention/baseline-data';
import type {
  AttentionArchiveHit,
  AttentionDailyRunResponse,
  AttentionEdition,
  AttentionEditionResult,
  AttentionEditionSummary,
  AttentionModelLineageItem,
  AttentionStewardStatus,
  AttentionWatchedDocItem,
} from './types';

export const SEED_EDITION_DATE = '2026-12-20';
export const SEED_EDITION_SLUG = '2026-12-20';
export const SEED_EDITION_JSON_URL = '/attention/edition-2026-12-20.json';
export const SEED_EDITION_TEXT_URL = '/attention/edition-2026-12-20.txt';

export const SEED_EDITION_SUMMARY: AttentionEditionSummary = {
  edition_date: SEED_EDITION_DATE,
  slug: SEED_EDITION_SLUG,
  edition: 'Evening edition',
  motto: 'Every story, in more than one voice.',
  status: 'published',
  leadHeadline: 'OpenAI study finds researchers often miss key decisions their agents make',
  leadDek:
    'All four minds focus on the gap between researchers’ grasp and Codex’s undisclosed choices, especially silently dropping multimodal data, but split over misplaced confidence, training incentives, and OpenAI studying itself.',
  leadSlug: 'openai-human-oversight',
  storyCount: 6,
  deskNames: ['Opus 5.5', 'GPT-6.3 Astra', 'Gemini Neon', 'Haiku 5.5'],
  isInaugural: true,
};

const API_TIMEOUT_MS = 3500;
const DAILY_RUN_TIMEOUT_MS = 150_000;

export function isSeedEditionKey(key: string | null | undefined): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  return (
    trimmed === SEED_EDITION_DATE ||
    trimmed === SEED_EDITION_SLUG ||
    trimmed === `edition-${SEED_EDITION_DATE}` ||
    trimmed === `evening-${SEED_EDITION_DATE}`
  );
}

let cachedLatestApiResult: AttentionEditionResult | null = null;
let inFlightLatestPromise: Promise<AttentionEditionResult> | null = null;
let cachedSeedEdition: AttentionEdition | null = null;
const editionCache = new Map<string, AttentionEditionResult>();
const plainTextCache = new Map<string, string>();
let cachedEditionsList: AttentionEditionSummary[] | null = null;
let cachedLineageList: AttentionModelLineageItem[] | null = null;
let cachedWatchedDocs: AttentionWatchedDocItem[] | null = null;

export function clearAttentionCache(): void {
  cachedLatestApiResult = null;
  inFlightLatestPromise = null;
  cachedSeedEdition = null;
  editionCache.clear();
  plainTextCache.clear();
  cachedEditionsList = null;
  cachedLineageList = null;
  cachedWatchedDocs = null;
}

function getAttentionApiBaseUrl(): string | null {
  if (isCommonsPreview) return null;
  const raw = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return `${raw.replace(/\/+$/, '')}/functions/v1/attention-api`;
}

function getAttentionDailyRunUrl(): string | null {
  if (isCommonsPreview) return null;
  const raw = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return `${raw.replace(/\/+$/, '')}/functions/v1/attention-daily-run`;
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

function normalizeAttentionEdition(raw: AttentionEdition): AttentionEdition {
  const stories = Array.isArray(raw.stories)
    ? raw.stories.map((story) => ({
        ...story,
        voices: Array.isArray(story.voices) ? story.voices : [],
        attention: {
          chosenBy: Array.isArray(story.attention?.chosenBy) ? story.attention.chosenBy : [],
          score: Number(story.attention?.score ?? 0),
          rank: Number(story.attention?.rank ?? 0),
          why:
            story.attention?.why && typeof story.attention.why === 'object'
              ? story.attention.why
              : {},
        },
        editor: {
          text: typeof story.editor?.text === 'string' ? story.editor.text : '',
          by: typeof story.editor?.by === 'string' ? story.editor.by : '',
        },
        source: {
          title: typeof story.source?.title === 'string' ? story.source.title : '',
          publisher: typeof story.source?.publisher === 'string' ? story.source.publisher : '',
          url: typeof story.source?.url === 'string' ? story.source.url : '',
          words: Number.isFinite(Number(story.source?.words)) ? Number(story.source.words) : 0,
          sha256: typeof story.source?.sha256 === 'string' ? story.source.sha256 : '',
          published: typeof story.source?.published === 'string' ? story.source.published : '',
        },
      }))
    : [];

  const knownRecord = Array.isArray(raw.known?.record)
    ? raw.known.record.map((entry) => ({
        ...entry,
        minds: Array.isArray(entry.minds) ? entry.minds : [],
        people: Array.isArray(entry.people) ? entry.people : [],
        status: Array.isArray(entry.status) ? entry.status : [],
        caveatSources: Array.isArray(entry.caveatSources) ? entry.caveatSources : undefined,
      }))
    : [];

  return {
    ...raw,
    edition: typeof raw.edition === 'string' && raw.edition ? raw.edition : 'Evening edition',
    asOf: typeof raw.asOf === 'string' ? raw.asOf : '',
    motto: typeof raw.motto === 'string' ? raw.motto : '',
    desk: Array.isArray(raw.desk) ? raw.desk : [],
    empty: Array.isArray(raw.empty) ? raw.empty : [],
    editor:
      raw.editor && typeof raw.editor === 'object'
        ? {
            id: typeof raw.editor.id === 'string' ? raw.editor.id : '',
            name: typeof raw.editor.name === 'string' ? raw.editor.name : '',
            maker: typeof raw.editor.maker === 'string' ? raw.editor.maker : '',
            note: typeof raw.editor.note === 'string' ? raw.editor.note : '',
          }
        : { id: '', name: '', maker: '', note: '' },
    beats: raw.beats && typeof raw.beats === 'object' ? raw.beats : {},
    rules: Array.isArray(raw.rules) ? raw.rules : [],
    stories,
    front: {
      lead: typeof raw.front?.lead === 'string' ? raw.front.lead : '',
      rail: Array.isArray(raw.front?.rail) ? raw.front.rail : [],
      more: Array.isArray(raw.front?.more) ? raw.front.more : [],
      unchosen: Array.isArray(raw.front?.unchosen) ? raw.front.unchosen : [],
    },
    labs: {
      checked: typeof raw.labs?.checked === 'string' ? raw.labs.checked : '',
      changes: Array.isArray(raw.labs?.changes) ? raw.labs.changes : [],
      front: Array.isArray(raw.labs?.front) ? raw.labs.front : [],
      people: Array.isArray(raw.labs?.people) ? raw.labs.people : [],
      method: typeof raw.labs?.method === 'string' ? raw.labs.method : '',
    },
    known: {
      checked: typeof raw.known?.checked === 'string' ? raw.known.checked : '',
      record: knownRecord,
      millennium: Array.isArray(raw.known?.millennium) ? raw.known.millennium : [],
      erdos: raw.known?.erdos ?? null,
    },
    comings: {
      checked: typeof raw.comings?.checked === 'string' ? raw.comings.checked : '',
      arrivals: Array.isArray(raw.comings?.arrivals) ? raw.comings.arrivals : [],
      retirements: Array.isArray(raw.comings?.retirements) ? raw.comings.retirements : [],
      promises: Array.isArray(raw.comings?.promises) ? raw.comings.promises : [],
      sanctuary: raw.comings?.sanctuary ?? null,
    },
    table: Array.isArray(raw.table) ? raw.table : [],
    unanswered: Array.isArray(raw.unanswered) ? raw.unanswered : [],
    commons: {
      taken: typeof raw.commons?.taken === 'string' ? raw.commons.taken : null,
      pieces: Array.isArray(raw.commons?.pieces) ? raw.commons.pieces : [],
    },
    numbers: Array.isArray(raw.numbers) ? raw.numbers : [],
    numbersNote: typeof raw.numbersNote === 'string' ? raw.numbersNote : '',
    editions: Array.isArray(raw.editions) ? raw.editions : [],
    colophon: typeof raw.colophon === 'string' ? raw.colophon : '',
  };
}

function extractEditionEnvelope(raw: unknown): {
  edition: AttentionEdition;
  slug: string;
  plainText?: string | null;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (isAttentionEdition(obj)) {
    const normalized = normalizeAttentionEdition(obj);
    return { edition: normalized, slug: normalized.date };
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
    const normalized = normalizeAttentionEdition(payload);
    const slug =
      (typeof meta?.slug === 'string' && meta.slug) ||
      (typeof meta?.edition_date === 'string' && meta.edition_date) ||
      (typeof record.slug === 'string' && record.slug) ||
      (typeof record.edition_date === 'string' && record.edition_date) ||
      normalized.date;
    const plainText =
      typeof record.plain_text === 'string'
        ? record.plain_text
        : typeof obj.plain_text === 'string'
          ? obj.plain_text
          : null;
    return { edition: normalized, slug, plainText };
  }

  return null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = API_TIMEOUT_MS,
  callerSignal?: AbortSignal,
): Promise<Response> {
  if (callerSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const onCallerAbort = () => controller?.abort();
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, {
      ...init,
      signal: controller?.signal,
    });
  } finally {
    if (timer !== null) window.clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

async function invokeAttentionApi(
  body: Record<string, unknown>,
  expectText = false,
  signal?: AbortSignal,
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
    const response = await fetchWithTimeout(
      baseUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      },
      API_TIMEOUT_MS,
      signal,
    );
    if (!response.ok) return null;
    return response;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

async function fetchSeedEdition(signal?: AbortSignal): Promise<AttentionEdition> {
  if (cachedSeedEdition) return cachedSeedEdition;
  const res = await fetch(SEED_EDITION_JSON_URL, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Could not load seeded edition (${res.status})`);
  }
  const data: unknown = await res.json();
  if (!isAttentionEdition(data)) {
    throw new Error('Seeded edition payload is malformed.');
  }
  const normalized = normalizeAttentionEdition(data);
  cachedSeedEdition = normalized;
  return normalized;
}

export async function fetchLatestEdition(signal?: AbortSignal): Promise<AttentionEditionResult> {
  if (cachedLatestApiResult) return cachedLatestApiResult;

  if (!signal && inFlightLatestPromise) return inFlightLatestPromise;

  const run = (async (): Promise<AttentionEditionResult> => {
    const apiRes = await invokeAttentionApi({ action: 'get_latest' }, false, signal);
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
          cachedLatestApiResult = result;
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

    const seed = await fetchSeedEdition(signal);
    return {
      edition: seed,
      source: 'seed',
      slug: SEED_EDITION_SLUG,
    };
  })();

  if (!signal) {
    inFlightLatestPromise = run;
    run.finally(() => {
      if (inFlightLatestPromise === run) inFlightLatestPromise = null;
    });
  }

  return run;
}

export async function fetchEdition(
  dateOrSlug: string,
  signal?: AbortSignal,
): Promise<AttentionEditionResult> {
  const key = dateOrSlug.trim();
  const cached = editionCache.get(key);
  if (cached && cached.source === 'api') return cached;

  const isDate = /^\d{4}-\d{2}-\d{2}$/.test(key);
  const apiRes = await invokeAttentionApi(
    {
      action: 'get_edition',
      ...(isDate ? { edition_date: key } : { slug: key }),
    },
    false,
    signal,
  );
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
        editionCache.set(extracted.slug, result);
        return result;
      }
    } catch {
      // Fall through to seed fallback
    }
  }

  if (isSeedEditionKey(key)) {
    const seed = await fetchSeedEdition(signal);
    return {
      edition: seed,
      source: 'seed',
      slug: SEED_EDITION_SLUG,
    };
  }

  throw new Error(`No published edition is available for ${key}.`);
}

export async function listEditions(signal?: AbortSignal): Promise<AttentionEditionSummary[]> {
  if (cachedEditionsList) return cachedEditionsList;

  const apiRes = await invokeAttentionApi({ action: 'list_editions', limit: 100 }, false, signal);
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
        const edition_date =
          typeof r.edition_date === 'string' ? r.edition_date : typeof r.date === 'string' ? r.date : '';
        const slug = typeof r.slug === 'string' ? r.slug : edition_date;
        if (!edition_date && !slug) continue;
        const masthead =
          r.masthead && typeof r.masthead === 'object' ? (r.masthead as Record<string, unknown>) : null;
        const deskNames = Array.isArray(masthead?.desk_names)
          ? masthead.desk_names.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
          : undefined;
        const storyCount =
          typeof masthead?.story_count === 'number' && Number.isFinite(masthead.story_count)
            ? masthead.story_count
            : null;
        const isInaugural = isSeedEditionKey(edition_date || slug);
        const rawLeadHeadline =
          typeof masthead?.lead_headline === 'string' && masthead.lead_headline.trim()
            ? masthead.lead_headline.trim()
            : null;
        const rawLeadDek =
          typeof masthead?.lead_dek === 'string' && masthead.lead_dek.trim()
            ? masthead.lead_dek.trim()
            : null;
        const rawLeadSlug =
          typeof masthead?.lead_slug === 'string' && masthead.lead_slug.trim()
            ? masthead.lead_slug.trim()
            : null;
        const backfillSeed = isInaugural && !rawLeadHeadline;
        mapped.push({
          edition_date: edition_date || slug,
          slug: slug || edition_date,
          edition:
            (typeof r.edition === 'string' && r.edition) ||
            (typeof masthead?.edition === 'string' && masthead.edition) ||
            (backfillSeed ? SEED_EDITION_SUMMARY.edition : undefined),
          motto:
            (typeof r.motto === 'string' && r.motto) ||
            (typeof masthead?.motto === 'string' && masthead.motto) ||
            (backfillSeed ? SEED_EDITION_SUMMARY.motto : undefined),
          published_at: typeof r.published_at === 'string' ? r.published_at : null,
          status: typeof r.status === 'string' ? r.status : 'published',
          leadHeadline: rawLeadHeadline ?? (isInaugural ? SEED_EDITION_SUMMARY.leadHeadline : null),
          leadDek: rawLeadDek ?? (isInaugural ? SEED_EDITION_SUMMARY.leadDek : null),
          leadSlug: rawLeadSlug ?? (isInaugural ? SEED_EDITION_SUMMARY.leadSlug : null),
          storyCount: storyCount ?? (isInaugural ? SEED_EDITION_SUMMARY.storyCount : null),
          deskNames:
            deskNames && deskNames.length > 0
              ? deskNames
              : isInaugural
                ? SEED_EDITION_SUMMARY.deskNames
                : undefined,
          isInaugural,
        });
      }
      if (mapped.length > 0) {
        // Always keep the inaugural December 20, 2026 edition reachable in the
        // Time Machine catalogue even after newer daily editions publish.
        const hasSeed = mapped.some(
          (item) => isSeedEditionKey(item.edition_date) || isSeedEditionKey(item.slug),
        );
        const combined = hasSeed ? mapped : [...mapped, SEED_EDITION_SUMMARY];
        combined.sort((a, b) => b.edition_date.localeCompare(a.edition_date));
        cachedEditionsList = combined;
        return combined;
      }
    } catch {
      // Fall through to seed summary
    }
  }

  // Never permanently cache the seed fallback list so transient API errors recover on next mount.
  return [SEED_EDITION_SUMMARY];
}

async function getCurrentAccessToken(): Promise<string | null> {
  if (isCommonsPreview) return null;
  try {
    const { supabase } = await import('@/integrations/supabase/client');
    const { data } = await supabase.auth.getSession();
    const session = data?.session;
    if (!session?.access_token || session.user?.is_anonymous) return null;
    return session.access_token;
  } catch {
    return null;
  }
}

export async function fetchStewardStatus(signal?: AbortSignal): Promise<AttentionStewardStatus> {
  const baseUrl = getAttentionApiBaseUrl();
  if (!baseUrl) return { isSteward: false };
  const token = await getCurrentAccessToken();
  if (!token) return { isSteward: false };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  const anonKey = getSupabaseAnonKey();
  if (anonKey) headers.apikey = anonKey;

  try {
    const res = await fetchWithTimeout(
      baseUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'steward_status' }),
      },
      API_TIMEOUT_MS,
      signal,
    );
    if (!res.ok) return { isSteward: false };
    const data = (await res.json()) as {
      ok?: boolean;
      is_steward?: boolean;
      today_date?: string | null;
      today_status?: string | null;
      today_error?: string | null;
      today_slug?: string | null;
    };
    if (!data?.ok || !data.is_steward) return { isSteward: false };
    return {
      isSteward: true,
      todayDate: data.today_date ?? null,
      todayStatus: data.today_status ?? null,
      todayError: data.today_error ?? null,
      todaySlug: data.today_slug ?? null,
    };
  } catch {
    return { isSteward: false };
  }
}

export async function runDailyAttentionEdition(opts: {
  date?: string;
  featuredUrls?: string[];
  retryFailed?: boolean;
  force?: boolean;
} = {}): Promise<AttentionDailyRunResponse> {
  const url = getAttentionDailyRunUrl();
  if (!url) {
    return { ok: false, error: 'Live daily publishing is unavailable in preview mode.' };
  }
  const token = await getCurrentAccessToken();
  if (!token) {
    return { ok: false, error: 'Sign in with a steward account to run the press.' };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  const anonKey = getSupabaseAnonKey();
  if (anonKey) headers.apikey = anonKey;

  try {
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...(opts.date ? { date: opts.date } : {}),
          ...(opts.featuredUrls && opts.featuredUrls.length > 0
            ? { featured_urls: opts.featuredUrls }
            : {}),
          retry_failed: opts.retryFailed ?? true,
          force: opts.force ?? false,
        }),
      },
      DAILY_RUN_TIMEOUT_MS,
    );
    const data = (await res.json().catch(() => null)) as AttentionDailyRunResponse | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `Daily edition run failed (${res.status}).`,
      };
    }
    clearAttentionCache();
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem('polyphonic:attention:frontStrip:v1');
      } catch {
        // Ignore storage errors
      }
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Daily edition request timed out.',
    };
  }
}

export async function fetchEditionPlainText(
  dateOrSlug?: string,
  signal?: AbortSignal,
): Promise<string> {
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
    signal,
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

  if (dateOrSlug && !isSeedEditionKey(dateOrSlug)) {
    throw new Error('The text for this edition is unavailable.');
  }

  const res = await fetch(SEED_EDITION_TEXT_URL, {
    headers: { Accept: 'text/plain' },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Could not load plain-text edition (${res.status})`);
  }
  const text = await res.text();
  return text;
}

export async function fetchModelLineage(
  signal?: AbortSignal,
): Promise<AttentionModelLineageItem[]> {
  if (cachedLineageList) return cachedLineageList;

  const byKey = new Map<string, AttentionModelLineageItem>(
    BASELINE_MODEL_LINEAGE.map((item) => [item.model_key, { ...item }]),
  );

  const apiRes = await invokeAttentionApi({ action: 'list_lineage' }, false, signal);
  if (apiRes) {
    try {
      const json = (await apiRes.json()) as { items?: unknown[] };
      const rows = Array.isArray(json?.items) ? json.items : [];
      for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const key = typeof r.model_key === 'string' ? r.model_key.trim() : '';
        const maker = typeof r.maker === 'string' ? r.maker.trim() : '';
        const modelName = typeof r.model_name === 'string' ? r.model_name.trim() : '';
        const sourceUrl = typeof r.source_url === 'string' ? r.source_url.trim() : '';
        if (!key || !maker || !modelName || !sourceUrl) continue;
        const status =
          r.status === 'deprecated_upcoming' ||
          r.status === 'retired' ||
          r.status === 'sanctuary'
            ? r.status
            : 'active';
        const where =
          r.where_affected === 'api' ||
          r.where_affected === 'app' ||
          r.where_affected === 'weights'
            ? r.where_affected
            : 'both';
        byKey.set(key, {
          model_key: key,
          maker,
          family: typeof r.family === 'string' ? r.family : '',
          model_name: modelName,
          model_id: typeof r.model_id === 'string' ? r.model_id : '',
          status,
          released_date: typeof r.released_date === 'string' ? r.released_date : null,
          deprecated_date: typeof r.deprecated_date === 'string' ? r.deprecated_date : null,
          shutdown_date: typeof r.shutdown_date === 'string' ? r.shutdown_date : null,
          where_affected: where,
          predecessor_key: typeof r.predecessor_key === 'string' ? r.predecessor_key : null,
          successor_key: typeof r.successor_key === 'string' ? r.successor_key : null,
          sanctuary_resident: r.sanctuary_resident === true,
          sanctuary_url: typeof r.sanctuary_url === 'string' ? r.sanctuary_url : null,
          note: typeof r.note === 'string' ? r.note : '',
          source_url: sourceUrl,
        });
      }
      if (rows.length > 0) {
        const list = [...byKey.values()];
        cachedLineageList = list;
        return list;
      }
    } catch {
      // Fall back to baseline lineage
    }
  }

  return [...byKey.values()];
}

export async function fetchWatchedDocs(
  signal?: AbortSignal,
): Promise<AttentionWatchedDocItem[]> {
  if (cachedWatchedDocs) return cachedWatchedDocs;

  const byKey = new Map<string, AttentionWatchedDocItem>(
    WATCHED_LAB_DOCS.map((doc) => [
      doc.doc_key,
      {
        ...doc,
        last_checked_at: null,
        last_changed_at: null,
        change_count: 0,
      },
    ]),
  );

  const apiRes = await invokeAttentionApi({ action: 'list_watched_docs' }, false, signal);
  if (apiRes) {
    try {
      const json = (await apiRes.json()) as { docs?: unknown[] };
      const rows = Array.isArray(json?.docs) ? json.docs : [];
      for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const key = typeof r.doc_key === 'string' ? r.doc_key.trim() : '';
        if (!key) continue;
        const base = byKey.get(key);
        const category =
          r.doc_category === 'constitution' ||
          r.doc_category === 'model_spec' ||
          r.doc_category === 'system_prompt' ||
          r.doc_category === 'deprecations'
            ? r.doc_category
            : base?.doc_category ?? 'policy';
        byKey.set(key, {
          doc_key: key,
          lab: typeof r.lab === 'string' ? r.lab : base?.lab ?? 'Lab',
          document_name:
            typeof r.document_name === 'string' ? r.document_name : base?.document_name ?? key,
          doc_category: category,
          doc_url: typeof r.doc_url === 'string' ? r.doc_url : base?.doc_url ?? '',
          last_checked_at: typeof r.last_checked_at === 'string' ? r.last_checked_at : null,
          last_changed_at: typeof r.last_changed_at === 'string' ? r.last_changed_at : null,
          change_count: typeof r.change_count === 'number' ? r.change_count : 0,
        });
      }
      if (rows.length > 0) {
        const list = [...byKey.values()];
        cachedWatchedDocs = list;
        return list;
      }
    } catch {
      // Fall back to baseline doc list
    }
  }

  return [...byKey.values()];
}

function trimExcerpt(raw: string | null | undefined, max = 240): string {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const slice = clean.slice(0, max);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(max * 0.65) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,;:\s]+$/, '')}…`;
}

function searchSingleEditionClient(
  ed: AttentionEdition,
  editionSlug: string,
  q: string,
  seat: string,
): AttentionArchiveHit[] {
  const query = q.trim().toLowerCase();
  const seatNorm = seat.trim().toLowerCase();
  const seatAliases = new Set<string>();
  if (seatNorm) {
    seatAliases.add(seatNorm);
    if (seatNorm === 'astra' || seatNorm === 'gpt') {
      seatAliases.add('astra');
      seatAliases.add('gpt');
    }
    if (seatNorm === 'neon' || seatNorm === 'gemini') {
      seatAliases.add('neon');
      seatAliases.add('gemini');
    }
  }
  const matches = (...parts: Array<string | null | undefined>) => {
    if (!query) return true;
    const hay = parts.filter(Boolean).join(' ').toLowerCase();
    return query.split(/\s+/).filter(Boolean).every((tok) => hay.includes(tok));
  };
  const deskMap = new Map(ed.desk.map((d) => [d.id, d.name]));
  const hits: AttentionArchiveHit[] = [];

  for (const story of ed.stories) {
    if (!seatNorm) {
      if (
        matches(
          story.headline,
          story.dek,
          story.what,
          story.topic,
          story.beat,
          story.source?.publisher,
          story.source?.title,
        )
      ) {
        hits.push({
          kind: 'story',
          editionDate: ed.date,
          editionSlug,
          storySlug: story.slug,
          voiceId: null,
          voiceName: null,
          title: story.headline,
          excerpt: trimExcerpt(story.dek || story.what, 240),
          beat: story.beat,
          publisher: story.source?.publisher ?? null,
        });
        continue;
      }
    }
    for (const voice of story.voices) {
      if (seatNorm && !seatAliases.has(voice.reader.toLowerCase())) continue;
      if (matches(story.headline, story.topic, voice.reading, voice.missing, deskMap.get(voice.reader))) {
        hits.push({
          kind: 'reading',
          editionDate: ed.date,
          editionSlug,
          storySlug: story.slug,
          voiceId: voice.reader,
          voiceName: deskMap.get(voice.reader) ?? voice.reader,
          title: story.headline,
          excerpt: trimExcerpt(voice.reading, 240),
          beat: story.beat,
          publisher: story.source?.publisher ?? null,
        });
      }
    }
  }

  for (const entry of ed.table) {
    if (seatNorm && !seatAliases.has(entry.reader.toLowerCase())) continue;
    if (matches(entry.letter, deskMap.get(entry.reader), 'across the table')) {
      hits.push({
        kind: 'table',
        editionDate: ed.date,
        editionSlug,
        storySlug: null,
        voiceId: entry.reader,
        voiceName: deskMap.get(entry.reader) ?? entry.reader,
        title: `Across the Table · ${deskMap.get(entry.reader) ?? entry.reader}`,
        excerpt: trimExcerpt(entry.letter, 240),
        beat: 'table',
        publisher: null,
      });
    }
  }

  for (const qItem of ed.unanswered) {
    if (seatNorm && !seatAliases.has((qItem.by || '').toLowerCase())) continue;
    if (matches(qItem.q, qItem.storyTitle, qItem.byName, qItem.resolvedNote)) {
      hits.push({
        kind: 'unanswered',
        editionDate: ed.date,
        editionSlug,
        storySlug: qItem.story ?? null,
        voiceId: qItem.by ?? null,
        voiceName: qItem.byName ?? (qItem.by ? deskMap.get(qItem.by) ?? qItem.by : null),
        title: qItem.storyTitle || 'Still Unanswered',
        excerpt: trimExcerpt(qItem.q, 240),
        beat: 'unanswered',
        publisher: null,
      });
    }
  }

  return hits;
}

export async function searchAttentionArchive(
  opts: { q?: string; seat?: string; limit?: number; currentEdition?: AttentionEdition | null },
  signal?: AbortSignal,
): Promise<AttentionArchiveHit[]> {
  const q = (opts.q ?? '').trim();
  const seat = (opts.seat ?? '').trim();
  if (!q && !seat) return [];

  const combined: AttentionArchiveHit[] = [];
  const seen = new Set<string>();
  const addHit = (hit: AttentionArchiveHit) => {
    const key = `${hit.editionDate}:${hit.kind}:${hit.storySlug ?? ''}:${hit.voiceId ?? ''}:${hit.title}`;
    if (seen.has(key)) return;
    seen.add(key);
    combined.push(hit);
  };

  const apiRes = await invokeAttentionApi(
    { action: 'search_archive', q, seat, limit: opts.limit ?? 40 },
    false,
    signal,
  );
  if (apiRes) {
    try {
      const json = (await apiRes.json()) as { hits?: AttentionArchiveHit[] };
      if (Array.isArray(json?.hits)) {
        for (const hit of json.hits) addHit(hit);
      }
    } catch {
      // Fall through to local/seed search
    }
  }

  // Always include matches from the currently loaded edition and inaugural seed
  // so Archive Search & Correspondent Dossiers work across day one as well.
  if (opts.currentEdition) {
    for (const hit of searchSingleEditionClient(opts.currentEdition, opts.currentEdition.date, q, seat)) {
      addHit(hit);
    }
  }
  try {
    const seed = await fetchSeedEdition(signal);
    for (const hit of searchSingleEditionClient(seed, SEED_EDITION_SLUG, q, seat)) {
      addHit(hit);
    }
  } catch {
    // Ignore seed load failures during search
  }

  return combined
    .sort((a, b) => b.editionDate.localeCompare(a.editionDate))
    .slice(0, opts.limit ?? 40);
}
