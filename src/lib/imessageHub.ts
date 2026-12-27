import { supabase } from '@/integrations/supabase/client';
import { IMESSAGE_API_ORIGIN, type IMessageWebTab } from '@/lib/imessageBilling';
import { isSafeRasterImageMime, normalizeMimeType } from '@/lib/safeUrl';

const SAFE_INLINE_VIDEO_MIMES: ReadonlySet<string> = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
]);

export const PENDING_COMPOSER_PREFILL_KEY = 'poly:pending-composer-prefill';

const VALID_WEB_TABS: readonly IMessageWebTab[] = ['overview', 'library', 'routines', 'setup'];
const PUBLIC_SHARE_PREFIXES = ['/p/', '/sketch/', '/s/', '/brand/'];
const MEDIA_FETCH_PREFIXES = ['/api/home/media/', '/brand/'];
const MAX_MEDIA_CACHE_ENTRIES = 64;
function hasControlOrBackslash(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) {
      return true;
    }
  }
  return false;
}

export class IMessageHubError extends Error {
  readonly status: number;
  readonly code: string;
  readonly lineNumber?: string;
  readonly lineDisplay?: string;

  constructor(
    message: string,
    status: number,
    code: string,
    extra?: { lineNumber?: string; lineDisplay?: string },
  ) {
    super(message);
    this.name = 'IMessageHubError';
    this.status = status;
    this.code = code;
    this.lineNumber = extra?.lineNumber;
    this.lineDisplay = extra?.lineDisplay;
  }
}

export interface IMessageModelOption {
  id: string;
  label?: string;
}

export interface IMessageChatProviderOption {
  id: string;
  label: string;
  defaultModel?: string;
  models?: Array<string | IMessageModelOption>;
}

export interface IMessageMediaProviderOption {
  id: string;
  label: string;
  images: boolean;
  videos: boolean;
  placeholder?: string;
}

export interface IMessageChatConnection {
  provider: string;
  providerLabel?: string;
  model?: string | null;
  keyPreview?: string | null;
  workspaceId?: string | null;
  status?: string;
  lastErrorMessage?: string | null;
}

export interface IMessageMediaConnection {
  provider: string;
  keyPreview?: string | null;
  imageModel?: string | null;
  videoModel?: string | null;
  fallbackToCredits?: boolean;
  supportsImage?: boolean;
  supportsVideo?: boolean;
  status?: string;
  lastErrorMessage?: string | null;
}

export interface IMessageMind {
  handle: string;
  displayName: string;
  agentId?: string;
  glyphSeed?: string;
  tagline?: string;
  kind?: string;
  source?: string;
  isDefault?: boolean;
  webLinked?: boolean;
  memoriesSealed?: number;
}

export interface IMessageBillingSummary {
  enabled: boolean;
  unavailable?: boolean;
  environment?: string;
  plan?: string;
  planLabel?: string;
  status?: string;
  foundingByokFree?: boolean;
  monthlyBalance?: number;
  topupBalance?: number;
  totalBalance?: number;
  byokAllowed?: boolean;
  byokSource?: string;
  dropsAllowed?: boolean;
  defaultModel?: string | null;
  modelPref?: 'auto' | 'sonnet-5.5' | 'opus-5.5' | null;
}

export interface IMessageDevice {
  id: string;
  name?: string;
  deviceName?: string;
  platform?: string;
  hostname?: string;
  online?: boolean;
  status?: string | Record<string, unknown>;
  lastSeenAt?: string | null;
  last_seen_at?: string | null;
}

export interface IMessageMcpServer {
  id: string;
  name: string;
  serverUrl?: string;
  url?: string;
  host?: string;
  enabled?: boolean;
  tools?: unknown[];
  toolCount?: number;
  toolsCount?: number;
  lastError?: string | null;
}

export interface IMessageBootstrapCounts {
  library: number;
  docs: number;
  sketches: number;
  media: number;
  notes: number;
  reminders: number;
  drops: number;
  mcp: number;
}

export interface IMessageBootstrap {
  ok?: boolean;
  agentId?: string | null;
  displayName?: string | null;
  lineNumber?: string;
  lineDisplay?: string;
  primaryAgent?: string | null;
  account?: {
    id: string;
    agentId?: string | null;
    displayName?: string | null;
    personName?: string | null;
    phoneMasked?: string | null;
    registeredEmail?: string | null;
    foundingNumber?: number | null;
    activeAgentHandle?: string | null;
    freeRepliesUsed?: number;
    freeRepliesLimit?: number | null;
    platformModelPref?: string | null;
    timezone?: string | null;
    quietStartHour?: number | null;
    quietEndHour?: number | null;
    proactiveOptIn?: boolean;
    lastBackupAt?: string | null;
  };
  funding?: {
    mode?: string;
    freeUsed?: number;
    freeLimit?: number;
    freeRemaining?: number;
    exhausted?: boolean;
  };
  billing?: IMessageBillingSummary;
  connection?: IMessageChatConnection | null;
  chatProvider?: IMessageChatConnection | null;
  mediaProvider?: IMessageMediaConnection | null;
  mediaProviders?: IMessageMediaProviderOption[];
  mediaCreditFallbackEnabled?: boolean;
  providers?: IMessageChatProviderOption[];
  openrouterPkceEnabled?: boolean;
  mnemosEnabled?: boolean;
  mnemosStoreExists?: boolean;
  memoryCounts?: {
    memories_active?: number;
    memories_dormant?: number;
    memories_archived?: number;
  };
  backup?: {
    enabled?: boolean;
    encrypted?: boolean;
    lastBackupAt?: string | null;
  };
  webLink?: {
    linked: boolean;
    emailHint?: string | null;
    bridgeEnabled?: boolean;
  };
  agents?: IMessageMind[];
  minds?: IMessageMind[];
  computer?: {
    devices?: IMessageDevice[];
  };
  mcpServers?: IMessageMcpServer[];
  mcp?: {
    enabled?: boolean;
    servers?: IMessageMcpServer[];
  };
  capabilities?: {
    sketchbook?: boolean;
    mcpPlugins?: boolean;
    imageGen?: boolean;
    videoGen?: boolean;
  };
  counts?: Partial<IMessageBootstrapCounts>;
}

export type IMessageLibraryTab = 'all' | 'docs' | 'sketches' | 'media' | 'notes';
export type IMessageLibrarySource = 'library' | 'artifact' | 'sketch' | 'note';

export interface IMessageChecklistItem {
  text: string;
  done: boolean;
}

export interface IMessageLibraryItem {
  id: string;
  source?: IMessageLibrarySource;
  tab?: Exclude<IMessageLibraryTab, 'all'>;
  kind?: string;
  type?: string;
  category?: string;
  artifactKind?: string;
  agentHandle?: string | null;
  title?: string | null;
  subtitle?: string | null;
  summary?: string | null;
  excerpt?: string | null;
  visualNote?: string | null;
  noteBody?: string | null;
  body?: string | null;
  noteItems?: Array<string | { text?: string; label?: string; done?: boolean }>;
  items?: Array<string | { text?: string; label?: string; done?: boolean }>;
  credit?: string | null;
  sourceUrl?: string | null;
  mediaFilename?: string | null;
  mimeType?: string | null;
  contentType?: string | null;
  sizeBytes?: number | null;
  pinned?: boolean;
  available?: boolean;
  previewUrl?: string | null;
  thumbnailUrl?: string | null;
  openUrl?: string | null;
  sharePath?: string | null;
  url?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface IMessageLibraryCounts {
  all: number;
  docs: number;
  sketches: number;
  media: number;
  notes: number;
}

export interface IMessageLibraryResponse {
  tab: IMessageLibraryTab;
  q: string;
  items: IMessageLibraryItem[];
  total: number;
  nextCursor: string | null;
  counts: IMessageLibraryCounts;
}

export type IMessageDropCadence =
  | 'daily'
  | 'twice_daily'
  | 'every_2_days'
  | 'weekdays'
  | 'weekly'
  | 'custom_hours';

export type IMessageDropMediaMix =
  | 'rich'
  | 'photos'
  | 'scans'
  | 'videos'
  | 'cards'
  | 'creative_ai';

export interface IMessageDropRoutineRaw {
  id: string;
  title?: string | null;
  agentHandle?: string | null;
  agent_handle?: string | null;
  cadence?: string | null;
  cadenceLabel?: string | null;
  preferredHour?: number | null;
  preferred_hour?: number | null;
  preferredMinute?: number | null;
  preferred_minute?: number | null;
  intervalHours?: number | null;
  interval_hours?: number | null;
  themes?: string[] | null;
  mediaMix?: string | null;
  media_mix?: string | null;
  enabled?: boolean | number;
  lastSentAt?: string | null;
  last_sent_at?: string | null;
  nextDueAt?: string | null;
  next_due_at?: string | null;
  totalSent?: number | null;
  total_sent?: number | null;
  sentCount?: number | null;
}

export interface IMessageDropRoutine {
  id: string;
  title: string;
  agentHandle: string;
  cadence: IMessageDropCadence;
  cadenceLabel?: string;
  preferredHour: number;
  preferredMinute: number;
  intervalHours: number | null;
  themes: string[];
  mediaMix: IMessageDropMediaMix;
  enabled: boolean;
  lastSentAt: string | null;
  nextDueAt: string | null;
  totalSent: number;
}

export interface IMessageReminderRaw {
  id: string;
  message?: string | null;
  agentHandle?: string | null;
  agent_handle?: string | null;
  dueAt?: string | null;
  due_at?: string | null;
  recurrence?: string | null;
  kind?: string | null;
  status?: string | null;
}

export interface IMessageReminder {
  id: string;
  message: string;
  agentHandle: string;
  dueAt: string | null;
  recurrence: string | null;
}

export interface IMessageRoutinesResponse {
  proactiveOptIn: boolean;
  timezone: string | null;
  quietStartHour: number;
  quietEndHour: number;
  drops: IMessageDropRoutine[];
  reminders: IMessageReminder[];
}

export const FALLBACK_CHAT_PROVIDERS: readonly IMessageChatProviderOption[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'anthropic/claude-opus-5.5',
    models: [
      { id: 'anthropic/claude-opus-5.5', label: 'Claude Opus 5.5' },
      { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5' },
      { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5' },
      { id: 'openai/gpt-4.1', label: 'GPT-4.1' },
      { id: 'google/gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro' },
      { id: 'x-ai/grok-4.20', label: 'Grok 4.20' },
    ],
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    defaultModel: 'claude-opus-5-5',
    models: [
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4.1-mini',
    models: [
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
      { id: 'gpt-4.1', label: 'GPT-4.1' },
    ],
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: 'gemini-3.8-flash',
    models: [
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite' },
    ],
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    defaultModel: 'grok-3',
    models: [
      { id: 'grok-3', label: 'Grok 3' },
      { id: 'grok-3-mini', label: 'Grok 3 Mini' },
    ],
  },
];

export const FALLBACK_MEDIA_PROVIDERS: readonly IMessageMediaProviderOption[] = [
  { id: 'openai', label: 'OpenAI', images: true, videos: true, placeholder: 'sk-…' },
  { id: 'gemini', label: 'Google Gemini', images: true, videos: true, placeholder: 'AIza…' },
  { id: 'xai', label: 'xAI', images: true, videos: true, placeholder: 'xai-…' },
  { id: 'openrouter', label: 'OpenRouter', images: true, videos: false, placeholder: 'sk-or-v1-…' },
  { id: 'fal', label: 'fal.ai', images: true, videos: true, placeholder: 'key_id:key_secret…' },
];

const VALID_CADENCES = new Set<IMessageDropCadence>([
  'daily',
  'twice_daily',
  'every_2_days',
  'weekdays',
  'weekly',
  'custom_hours',
]);

const VALID_MEDIA_MIXES = new Set<IMessageDropMediaMix>([
  'rich',
  'photos',
  'scans',
  'videos',
  'cards',
  'creative_ai',
]);

/* ── Pure URL, tab & data helpers ─────────────────────────────────────── */

export function normalizeIMessageTab(raw?: string | null): IMessageWebTab {
  const cleaned = String(raw ?? '')
    .replace(/^[#?]+/, '')
    .trim()
    .toLowerCase();
  if (cleaned === 'keys' || cleaned === 'plan') return 'setup';
  if (cleaned === 'drops') return 'routines';
  if (cleaned === 'notes') return 'library';
  return (VALID_WEB_TABS as readonly string[]).includes(cleaned)
    ? (cleaned as IMessageWebTab)
    : 'overview';
}

export function isSafeIMessageMediaPath(rawPath?: string | null): boolean {
  const trimmed = String(rawPath ?? '').trim();
  if (
    !trimmed
    || !trimmed.startsWith('/')
    || trimmed.startsWith('//')
    || trimmed.includes('..')
    || hasControlOrBackslash(trimmed)
    || /\s/.test(trimmed)
  ) {
    return false;
  }
  return MEDIA_FETCH_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

export function resolveIMessagePublicUrl(rawPath?: string | null): string | null {
  const trimmed = String(rawPath ?? '').trim();
  if (!trimmed || trimmed.startsWith('//') || hasControlOrBackslash(trimmed)) {
    return null;
  }
  if (trimmed.startsWith('/')) {
    try {
      const base = new URL(IMESSAGE_API_ORIGIN);
      const resolved = new URL(trimmed, base);
      return resolved.origin === base.origin ? resolved.toString() : null;
    } catch {
      return null;
    }
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isAuthOnlyMediaPath(rawPath?: string | null): boolean {
  const trimmed = String(rawPath ?? '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/home/media/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.pathname.startsWith('/api/home/media/');
  } catch {
    return false;
  }
}

export function isNoteLibraryItem(item: IMessageLibraryItem): boolean {
  const source = String(item.source ?? '').toLowerCase();
  const type = String(item.type ?? item.category ?? '').toLowerCase();
  const kind = String(item.kind ?? '').toLowerCase();
  return source === 'note' || type === 'note' || type === 'notes' || kind === 'note' || kind === 'list';
}

export function normalizeChecklist(
  raw?: Array<string | { text?: string; label?: string; done?: boolean }> | null,
): IMessageChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  const out: IMessageChecklistItem[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const text = entry.trim();
      if (text) out.push({ text, done: false });
    } else if (entry && typeof entry === 'object') {
      const text = String(entry.text ?? entry.label ?? '').trim();
      if (text) out.push({ text, done: Boolean(entry.done) });
    }
  }
  return out;
}

export function isChecklistLibraryItem(item: IMessageLibraryItem): boolean {
  if (!isNoteLibraryItem(item)) return false;
  if (String(item.kind ?? '').toLowerCase() === 'list') return true;
  if (String(item.kind ?? '').toLowerCase() === 'note') return false;
  return Array.isArray(item.items) || Array.isArray(item.noteItems);
}

export function isVideoLibraryItem(item: IMessageLibraryItem, previewPath?: string | null): boolean {
  const mime = String(item.mimeType ?? item.contentType ?? '').toLowerCase();
  const kind = String(item.kind ?? item.type ?? '').toLowerCase();
  return (
    mime.startsWith('video/')
    || kind === 'video'
    || kind === 'archive_video'
    || kind === 'ai_video'
    || /\.(mp4|mov|webm)(?:$|\?)/i.test(previewPath ?? '')
  );
}

export function resolveBootstrapMinds(boot: IMessageBootstrap): IMessageMind[] {
  const source =
    Array.isArray(boot.agents) && boot.agents.length > 0
      ? boot.agents
      : Array.isArray(boot.minds) && boot.minds.length > 0
        ? boot.minds
        : [];
  const primaryHandle = String(
    boot.primaryAgent ?? boot.account?.activeAgentHandle ?? '',
  )
    .trim()
    .toLowerCase();

  if (source.length === 0) {
    const handle = primaryHandle || 'luca';
    return [
      {
        handle,
        displayName: boot.displayName || boot.account?.displayName || 'Luca',
        agentId: boot.agentId || boot.account?.agentId || undefined,
        isDefault: true,
        memoriesSealed: Number(boot.memoryCounts?.memories_active ?? 0),
      },
    ];
  }

  return source.map((mind) => {
    const handle = String(mind.handle || '').trim();
    const isDefault = primaryHandle
      ? handle.toLowerCase() === primaryHandle
      : Boolean(mind.isDefault);
    return {
      ...mind,
      handle,
      displayName: mind.displayName || handle || 'Mind',
      isDefault,
    };
  });
}

export function normalizeMediaProviders(
  raw?: Array<{
    id: string;
    label: string;
    images?: boolean;
    videos?: boolean;
    video?: boolean;
    placeholder?: string;
  }> | null,
): IMessageMediaProviderOption[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [...FALLBACK_MEDIA_PROVIDERS];
  }
  return raw.map((entry) => ({
    id: String(entry.id || '').trim().toLowerCase(),
    label: entry.label || entry.id,
    images: entry.images !== false,
    videos: Boolean(entry.videos ?? entry.video),
    placeholder: entry.placeholder,
  }));
}

export function normalizeDropRoutine(raw: IMessageDropRoutineRaw): IMessageDropRoutine {
  const rawCadence = String(raw.cadence ?? 'daily').trim().toLowerCase() as IMessageDropCadence;
  const rawMix = String(raw.mediaMix ?? raw.media_mix ?? 'rich').trim().toLowerCase() as IMessageDropMediaMix;
  const rawHour = Number(raw.preferredHour ?? raw.preferred_hour ?? 14);
  const rawMinute = Number(raw.preferredMinute ?? raw.preferred_minute ?? 0);
  const rawInterval = raw.intervalHours ?? raw.interval_hours;
  const rawTotal = Number(raw.totalSent ?? raw.total_sent ?? raw.sentCount ?? 0);

  return {
    id: raw.id,
    title: String(raw.title || 'Visual drop').trim(),
    agentHandle: String(raw.agentHandle ?? raw.agent_handle ?? 'luca').trim().replace(/^@/, '') || 'luca',
    cadence: VALID_CADENCES.has(rawCadence) ? rawCadence : 'daily',
    cadenceLabel: raw.cadenceLabel || undefined,
    preferredHour: Number.isInteger(rawHour) && rawHour >= 0 && rawHour <= 23 ? rawHour : 14,
    preferredMinute: Number.isInteger(rawMinute) && rawMinute >= 0 && rawMinute <= 59 ? rawMinute : 0,
    intervalHours: rawInterval !== null && rawInterval !== undefined && Number.isFinite(Number(rawInterval))
      ? Number(rawInterval)
      : null,
    themes: Array.isArray(raw.themes) ? raw.themes.map((t) => String(t).trim()).filter(Boolean) : [],
    mediaMix: VALID_MEDIA_MIXES.has(rawMix) ? rawMix : 'rich',
    enabled: Boolean(raw.enabled ?? true),
    lastSentAt: raw.lastSentAt ?? raw.last_sent_at ?? null,
    nextDueAt: raw.nextDueAt ?? raw.next_due_at ?? null,
    totalSent: Number.isFinite(rawTotal) && rawTotal > 0 ? rawTotal : 0,
  };
}

export function normalizeReminder(raw: IMessageReminderRaw): IMessageReminder {
  return {
    id: raw.id,
    message: String(raw.message || 'Reminder').trim(),
    agentHandle: String(raw.agentHandle ?? raw.agent_handle ?? 'anima').trim().replace(/^@/, '') || 'anima',
    dueAt: raw.dueAt ?? raw.due_at ?? null,
    recurrence: raw.recurrence || null,
  };
}

function resolvePublicShareCandidate(raw?: string | null): string | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || isAuthOnlyMediaPath(trimmed)) return null;
  if (trimmed.startsWith('/')) {
    if (!PUBLIC_SHARE_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) {
      return null;
    }
    return resolveIMessagePublicUrl(trimmed);
  }
  return resolveIMessagePublicUrl(trimmed);
}

export function buildDiscussInChatPrompt(item: IMessageLibraryItem): string {
  const isNote = isNoteLibraryItem(item);
  const isChecklist = isChecklistLibraryItem(item);
  const fallbackTitle = isChecklist ? 'Untitled checklist' : isNote ? 'Untitled note' : 'Saved item';
  const title = String(item.title ?? '').trim() || fallbackTitle;
  const handle = String(item.agentHandle ?? '').trim().replace(/^@/, '');
  const credit = String(item.credit ?? '').trim();

  const header = handle
    ? `From my iMessage library: "${title}" (@${handle})`
    : `From my iMessage library: "${title}"`;

  const lines: string[] = [header];

  if (isChecklist) {
    const checklist = normalizeChecklist(item.items ?? item.noteItems);
    if (checklist.length > 0) {
      lines.push('');
      for (const entry of checklist) {
        lines.push(`- [${entry.done ? 'x' : ' '}] ${entry.text}`);
      }
    }
  } else if (isNote) {
    const body = String(item.body ?? item.noteBody ?? item.excerpt ?? '').trim();
    if (body) {
      lines.push('', body);
    }
  } else {
    const subtitle = String(item.subtitle ?? '').trim();
    const note = String(item.visualNote ?? item.excerpt ?? item.summary ?? '').trim();
    if (subtitle && subtitle !== note) {
      lines.push(subtitle);
    }
    if (note) {
      lines.push('', note);
    }
    if (credit) {
      lines.push(`Credit: ${credit}`);
    }
  }

  const shareLink =
    resolvePublicShareCandidate(item.openUrl)
    ?? resolvePublicShareCandidate(item.sharePath)
    ?? resolvePublicShareCandidate(item.url);
  const externalSource = resolvePublicShareCandidate(item.sourceUrl);

  if (shareLink) {
    lines.push('', `Link: ${shareLink}`);
  }
  if (externalSource && externalSource !== shareLink) {
    lines.push(shareLink ? `Source: ${externalSource}` : `\nLink: ${externalSource}`);
  }

  lines.push('', 'Can we pick up on this here?');
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function queueChatPrefill(text: string): void {
  const value = String(text ?? '');
  if (!value) return;
  try {
    sessionStorage.setItem(PENDING_COMPOSER_PREFILL_KEY, value);
  } catch {
    // Ignore storage unavailability (e.g. private browsing restrictions).
  }
}

export function consumeQueuedChatPrefill(): string | null {
  try {
    const value = sessionStorage.getItem(PENDING_COMPOSER_PREFILL_KEY);
    if (value !== null) {
      sessionStorage.removeItem(PENDING_COMPOSER_PREFILL_KEY);
    }
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

/* ── Authenticated fetch core (Bearer token, never cookies) ───────────── */

async function getAccessSession(): Promise<{ token: string; userId: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token?.trim() ?? '';
  const userId = data.session?.user?.id ?? '';
  if (!token) {
    throw new IMessageHubError('Sign in to access your iMessage hub.', 401, 'UNAUTHORIZED');
  }
  return { token, userId };
}

async function requestJson<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const { token } = await getAccessSession();
  const hasBody = options.body !== undefined;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
  };

  let response: Response;
  try {
    response = await fetch(`${IMESSAGE_API_ORIGIN}${path}`, {
      method: options.method ?? 'GET',
      headers,
      credentials: 'omit',
      cache: 'no-store',
      signal: options.signal,
      ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new IMessageHubError(
      'Could not reach your iMessage hub right now. Check your connection and try again.',
      0,
      'NETWORK_ERROR',
    );
  }

  let data: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    data = null;
  }

  if (!response.ok || data?.ok === false) {
    const code = typeof data?.code === 'string' && data.code.trim()
      ? data.code.trim()
      : response.status === 401
        ? 'UNAUTHORIZED'
        : response.status === 429
          ? 'RATE_LIMITED'
          : 'REQUEST_FAILED';
    const message = typeof data?.error === 'string' && data.error.trim()
      ? data.error.trim()
      : response.status === 429
        ? 'Pause a moment and try again.'
        : 'Something went wrong while updating iMessage.';
    throw new IMessageHubError(message, response.status, code, {
      lineNumber: typeof data?.lineNumber === 'string' ? data.lineNumber : undefined,
      lineDisplay: typeof data?.lineDisplay === 'string' ? data.lineDisplay : undefined,
    });
  }

  return (data ?? {}) as T;
}

/* ── Bounded ref-counted media object-URL cache ───────────────────────── */

interface MediaCacheEntry {
  url: string;
  refs: number;
}

const mediaUrlCache = new Map<string, MediaCacheEntry>();
const mediaInflight = new Map<string, Promise<string>>();

function safeRevokeObjectUrl(url: string): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

function evictUnusedMediaEntries(): void {
  if (mediaUrlCache.size <= MAX_MEDIA_CACHE_ENTRIES) return;
  for (const [key, entry] of mediaUrlCache.entries()) {
    if (mediaUrlCache.size <= MAX_MEDIA_CACHE_ENTRIES) break;
    if (entry.refs <= 0) {
      safeRevokeObjectUrl(entry.url);
      mediaUrlCache.delete(key);
    }
  }
}

export async function fetchIMessageMediaBlob(
  relativePath: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const trimmed = String(relativePath ?? '').trim();
  if (!isSafeIMessageMediaPath(trimmed)) {
    throw new IMessageHubError('Invalid media path.', 400, 'INVALID_MEDIA_PATH');
  }
  const needsAuth = trimmed.startsWith('/api/home/media/');
  const headers: Record<string, string> = {};
  if (needsAuth) {
    const { token } = await getAccessSession();
    headers.Authorization = `Bearer ${token}`;
  }
  const targetUrl = resolveIMessagePublicUrl(trimmed);
  if (!targetUrl) {
    throw new IMessageHubError('Invalid media address.', 400, 'INVALID_MEDIA_PATH');
  }
  const response = await fetch(targetUrl, {
    method: 'GET',
    headers,
    credentials: 'omit',
    signal,
  });
  if (!response.ok) {
    throw new IMessageHubError('Media preview is no longer available.', response.status, 'MEDIA_UNAVAILABLE');
  }
  return response.blob();
}

export async function acquireIMessageMediaUrl(
  relativePath: string,
  signal?: AbortSignal,
): Promise<{ url: string; release: () => void }> {
  const trimmed = String(relativePath ?? '').trim();
  if (!isSafeIMessageMediaPath(trimmed)) {
    throw new IMessageHubError('Invalid media path.', 400, 'INVALID_MEDIA_PATH');
  }
  const needsAuth = trimmed.startsWith('/api/home/media/');
  let scope = 'public';
  if (needsAuth) {
    const { userId } = await getAccessSession();
    scope = userId || 'authed';
  }
  const key = `${scope}:${trimmed}`;

  const existing = mediaUrlCache.get(key);
  if (existing) {
    // Refresh recency for LRU ordering.
    mediaUrlCache.delete(key);
    existing.refs += 1;
    mediaUrlCache.set(key, existing);
    let released = false;
    return {
      url: existing.url,
      release: () => {
        if (released) return;
        released = true;
        existing.refs = Math.max(0, existing.refs - 1);
        evictUnusedMediaEntries();
      },
    };
  }

  let pending = mediaInflight.get(key);
  if (!pending) {
    pending = fetchIMessageMediaBlob(trimmed)
      .then((blob) => {
        const normalizedMime = normalizeMimeType(blob.type);
        if (!isSafeRasterImageMime(normalizedMime) && !SAFE_INLINE_VIDEO_MIMES.has(normalizedMime)) {
          throw new IMessageHubError(
            'Media preview type is not supported.',
            415,
            'UNSUPPORTED_MEDIA_TYPE',
          );
        }
        const safeBlob = new Blob([blob], { type: normalizedMime });
        const objectUrl = URL.createObjectURL(safeBlob);
        mediaUrlCache.set(key, { url: objectUrl, refs: 0 });
        return objectUrl;
      })
      .finally(() => {
        mediaInflight.delete(key);
      });
    mediaInflight.set(key, pending);
  }

  const url = await new Promise<string>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal?.addEventListener('abort', onAbort, { once: true });
    pending.then(
      (resolved) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(resolved);
      },
      (err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });

  const entry = mediaUrlCache.get(key);
  if (entry) {
    entry.refs += 1;
    evictUnusedMediaEntries();
  }
  let released = false;
  return {
    url,
    release: () => {
      if (released) return;
      released = true;
      const current = mediaUrlCache.get(key);
      if (current) {
        current.refs = Math.max(0, current.refs - 1);
        evictUnusedMediaEntries();
      }
    },
  };
}

export async function openIMessageMediaFile(
  relativePath: string,
  fallbackFilename = 'attachment',
): Promise<void> {
  const blob = await fetchIMessageMediaBlob(relativePath);
  const triggerSafeDownload = () => {
    // Never mint an active same-origin Blob (e.g. image/svg+xml, text/html) for downloads.
    const downloadBlob = new Blob([blob], { type: 'application/octet-stream' });
    const downloadUrl = URL.createObjectURL(downloadBlob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = fallbackFilename;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => safeRevokeObjectUrl(downloadUrl), 1_500);
  };

  if (isSafeRasterImageMime(blob.type)) {
    const safeRasterBlob = new Blob([blob], { type: normalizeMimeType(blob.type) });
    const objectUrl = URL.createObjectURL(safeRasterBlob);
    const opened = window.open(objectUrl, '_blank', 'noopener,noreferrer');
    if (!opened) {
      safeRevokeObjectUrl(objectUrl);
      triggerSafeDownload();
      return;
    }
    window.setTimeout(() => safeRevokeObjectUrl(objectUrl), 60_000);
    return;
  }

  triggerSafeDownload();
}

/* ── Endpoint methods ─────────────────────────────────────────────────── */

export async function fetchIMessageBootstrap(signal?: AbortSignal): Promise<IMessageBootstrap> {
  const raw = await requestJson<
    IMessageBootstrap & {
      mediaProviders?: Array<{
        id: string;
        label: string;
        images?: boolean;
        videos?: boolean;
        video?: boolean;
        placeholder?: string;
      }>;
    }
  >('/api/home/bootstrap', { signal });
  return {
    ...raw,
    mediaProviders: normalizeMediaProviders(raw.mediaProviders),
  };
}

export async function fetchIMessageLibrary(params: {
  tab?: IMessageLibraryTab;
  q?: string;
  cursor?: string | null;
  limit?: number;
  signal?: AbortSignal;
} = {}): Promise<IMessageLibraryResponse> {
  const qs = new URLSearchParams();
  qs.set('tab', params.tab ?? 'all');
  if (params.q && params.q.trim()) qs.set('q', params.q.trim());
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.limit && params.limit > 0) qs.set('limit', String(params.limit));
  const raw = await requestJson<Partial<IMessageLibraryResponse>>(`/api/home/library?${qs.toString()}`, {
    signal: params.signal,
  });
  const counts = raw.counts ?? { all: 0, docs: 0, sketches: 0, media: 0, notes: 0 };
  return {
    tab: (raw.tab ?? params.tab ?? 'all') as IMessageLibraryTab,
    q: raw.q ?? params.q ?? '',
    items: Array.isArray(raw.items) ? raw.items : [],
    total: Number(raw.total ?? 0),
    nextCursor: raw.nextCursor ?? null,
    counts: {
      all: Number(counts.all ?? 0),
      docs: Number(counts.docs ?? 0),
      sketches: Number(counts.sketches ?? 0),
      media: Number(counts.media ?? 0),
      notes: Number(counts.notes ?? 0),
    },
  };
}

export async function deleteIMessageLibraryItem(id: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/api/home/library/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function sendIMessageLibraryItemToPhone(
  id: string,
  source?: IMessageLibrarySource,
): Promise<{ ok?: boolean; delivered?: boolean; message?: string }> {
  return requestJson(`/api/home/library/${encodeURIComponent(id)}/send`, {
    method: 'POST',
    body: source ? { source } : {},
  });
}

export async function createIMessageNote(input: {
  title: string;
  kind: 'note' | 'list';
  body?: string;
  items?: Array<{ text: string; done?: boolean }>;
}): Promise<{ note: unknown; created?: boolean }> {
  return requestJson('/api/home/notes', {
    method: 'POST',
    body: input,
  });
}

export async function updateIMessageNote(
  id: string,
  patch:
    | { toggleIndex: number }
    | { title?: string; kind?: 'note' | 'list'; body?: string; items?: Array<{ text: string; done?: boolean }> },
): Promise<{ note: unknown }> {
  return requestJson(`/api/home/notes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export async function deleteIMessageNote(id: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/api/home/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchIMessageRoutines(signal?: AbortSignal): Promise<IMessageRoutinesResponse> {
  const raw = await requestJson<{
    proactiveOptIn?: boolean;
    timezone?: string | null;
    quietStartHour?: number | null;
    quietEndHour?: number | null;
    quiet?: {
      proactiveOptIn?: boolean;
      timezone?: string | null;
      quietStartHour?: number | null;
      quietEndHour?: number | null;
    };
    drops?: IMessageDropRoutineRaw[];
    reminders?: IMessageReminderRaw[];
  }>('/api/home/routines', { signal });

  const prefs = raw.quiet ?? raw;
  const start = Number(prefs.quietStartHour ?? 22);
  const end = Number(prefs.quietEndHour ?? 8);

  return {
    proactiveOptIn: prefs.proactiveOptIn !== false,
    timezone: prefs.timezone ?? null,
    quietStartHour: Number.isInteger(start) && start >= 0 && start <= 23 ? start : 22,
    quietEndHour: Number.isInteger(end) && end >= 0 && end <= 23 ? end : 8,
    drops: Array.isArray(raw.drops) ? raw.drops.map(normalizeDropRoutine) : [],
    reminders: Array.isArray(raw.reminders) ? raw.reminders.map(normalizeReminder) : [],
  };
}

export async function updateIMessageQuietHours(patch: {
  proactiveOptIn?: boolean;
  timezone?: string | null;
  quietStartHour?: number;
  quietEndHour?: number;
}): Promise<{
  proactiveOptIn: boolean;
  timezone: string | null;
  quietStartHour: number;
  quietEndHour: number;
}> {
  return requestJson('/api/home/routines/quiet', {
    method: 'PATCH',
    body: patch,
  });
}

export async function updateIMessageDrop(
  id: string,
  patch: {
    enabled?: boolean;
    title?: string;
    cadence?: IMessageDropCadence;
    intervalHours?: number;
    preferredHour?: number;
    preferredMinute?: number;
    themes?: string[] | string;
    mediaMix?: IMessageDropMediaMix;
  },
): Promise<{ drop: IMessageDropRoutine }> {
  const raw = await requestJson<{ drop?: IMessageDropRoutineRaw }>(
    `/api/home/drops/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: patch },
  );
  return {
    drop: normalizeDropRoutine(raw.drop ?? { id, ...patch, themes: Array.isArray(patch.themes) ? patch.themes : undefined }),
  };
}

export async function deleteIMessageDrop(id: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/api/home/drops/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function sendIMessageDropNow(
  id: string,
): Promise<{ delivered?: boolean; mediaDelivered?: boolean }> {
  return requestJson(`/api/home/drops/${encodeURIComponent(id)}/send-now`, {
    method: 'POST',
    body: {},
  });
}

export async function cancelIMessageReminder(
  id: string,
): Promise<{ cancelled: boolean; id: string }> {
  return requestJson(`/api/home/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function saveIMessageChatProvider(input: {
  provider: string;
  model: string;
  apiKey?: string;
  workspaceId?: string;
}): Promise<{ connection: IMessageChatConnection | null }> {
  return requestJson('/api/home/provider', {
    method: 'POST',
    body: {
      provider: input.provider,
      model: input.model,
      apiKey: input.apiKey ?? '',
      workspaceId: input.workspaceId ?? '',
    },
  });
}

export async function deleteIMessageChatProvider(): Promise<{ connection: null }> {
  return requestJson('/api/home/provider', { method: 'DELETE' });
}

export async function startIMessageOpenRouterConnect(
  model?: string,
): Promise<{ authorizeUrl: string; model?: string }> {
  const res = await requestJson<{ authorizeUrl?: string; model?: string }>(
    '/api/home/openrouter/start',
    {
      method: 'POST',
      body: {
        ...(model ? { model } : {}),
        returnTo: 'web',
      },
    },
  );
  const authorizeUrl = resolveIMessagePublicUrl(res.authorizeUrl);
  let allowedOrigin = false;
  if (authorizeUrl) {
    try {
      const parsed = new URL(authorizeUrl);
      allowedOrigin =
        parsed.protocol === 'https:'
        && (parsed.origin === 'https://openrouter.ai' || parsed.origin === IMESSAGE_API_ORIGIN);
    } catch {
      allowedOrigin = false;
    }
  }
  if (!authorizeUrl || !allowedOrigin) {
    throw new IMessageHubError('Could not start OpenRouter sign-in.', 502, 'INVALID_REDIRECT');
  }
  return { authorizeUrl, model: res.model };
}

export async function saveIMessageMediaProvider(input: {
  provider: string;
  apiKey?: string;
  imageModel?: string;
  videoModel?: string;
  fallbackToCredits?: boolean;
}): Promise<{ mediaProvider: IMessageMediaConnection | null }> {
  return requestJson('/api/home/media-provider', {
    method: 'PUT',
    body: {
      provider: input.provider,
      ...(input.apiKey ? { apiKey: input.apiKey } : {}),
      ...(input.imageModel !== undefined ? { imageModel: input.imageModel } : {}),
      ...(input.videoModel !== undefined ? { videoModel: input.videoModel } : {}),
      ...(input.fallbackToCredits !== undefined ? { fallbackToCredits: input.fallbackToCredits } : {}),
    },
  });
}

export async function deleteIMessageMediaProvider(): Promise<{ mediaProvider: null }> {
  return requestJson('/api/home/media-provider', { method: 'DELETE' });
}

export async function updateIMessageBillingModel(
  model: 'auto' | 'sonnet-5.5' | 'opus-5.5',
): Promise<{ modelPref: 'auto' | 'sonnet-5.5' | 'opus-5.5' | null }> {
  return requestJson('/api/home/billing/model', {
    method: 'POST',
    body: { model },
  });
}

export async function setIMessagePrimaryAgent(
  handle: string,
): Promise<{ primaryAgent: string }> {
  return requestJson('/api/home/primary-agent', {
    method: 'POST',
    body: { handle },
  });
}

export async function syncIMessageWebMinds(): Promise<{
  syncedCount?: number;
  addedCount?: number;
}> {
  return requestJson('/api/home/weblink/sync', { method: 'POST', body: {} });
}

export async function unlinkIMessageAccount(): Promise<{ linked: false }> {
  return requestJson('/api/home/weblink', { method: 'DELETE' });
}

export async function createIMessageMcpServer(input: {
  name: string;
  serverUrl: string;
  authHeaderName?: string;
  authValue?: string;
}): Promise<{ server?: IMessageMcpServer; discoveredCount?: number }> {
  return requestJson('/api/home/mcp', {
    method: 'POST',
    body: input,
  });
}

export async function updateIMessageMcpServer(
  id: string,
  enabled: boolean,
): Promise<{ id: string; enabled: boolean }> {
  return requestJson(`/api/home/mcp/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { enabled },
  });
}

export async function refreshIMessageMcpServer(
  id: string,
): Promise<{ server?: IMessageMcpServer; discoveredCount?: number }> {
  return requestJson(`/api/home/mcp/${encodeURIComponent(id)}/refresh`, {
    method: 'POST',
    body: {},
  });
}

export async function deleteIMessageMcpServer(
  id: string,
): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/api/home/mcp/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

function parseSafeDbFilename(header: string | null, fallback: string): string {
  const safeFallback = `${fallback.replace(/[^a-zA-Z0-9._-]/g, '_') || 'polyphonic-memory'}.db`
    .replace(/\.db\.db$/i, '.db');
  if (!header) return safeFallback;
  const match = /filename\*?=(?:UTF-8''|"?)([^";\r\n]+)/i.exec(header);
  if (!match?.[1]) return safeFallback;
  const cleaned = match[1].replace(/['"]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_').trim().slice(0, 140);
  if (!cleaned) return safeFallback;
  return /\.db$/i.test(cleaned) ? cleaned : `${cleaned}.db`;
}

export async function downloadIMessageMemoryBackup(fallbackStem = 'polyphonic-memory'): Promise<void> {
  const { token } = await getAccessSession();
  let response: Response;
  try {
    response = await fetch(`${IMESSAGE_API_ORIGIN}/api/home/export.db`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
      cache: 'no-store',
    });
  } catch {
    throw new IMessageHubError('Could not download your backup right now.', 0, 'NETWORK_ERROR');
  }
  if (!response.ok) {
    let message = 'Memory backup is unavailable right now.';
    try {
      const parsed = (await response.json()) as { error?: unknown };
      if (typeof parsed?.error === 'string' && parsed.error.trim()) {
        message = parsed.error.trim();
      }
    } catch {
      // Keep default friendly message.
    }
    throw new IMessageHubError(message, response.status, 'EXPORT_FAILED');
  }
  const blob = await response.blob();
  const filename = parseSafeDbFilename(response.headers.get('content-disposition'), fallbackStem);
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => safeRevokeObjectUrl(objectUrl), 15_000);
}
