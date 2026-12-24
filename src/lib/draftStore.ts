import { isCommonsPreview } from '@/features/commons/session';

// Example composers must never read, evict or replace signed-in drafts.
const DRAFTS_STORAGE_KEY = isCommonsPreview ? 'polyphonic:commons:preview:drafts' : 'polyphonic:drafts:v1';
const storage = () => isCommonsPreview ? sessionStorage : localStorage;
const MAX_STORED_DRAFTS = 80;
const DRAFT_PERSIST_DEBOUNCE_MS = 300;
const IS_TEST_ENV = import.meta.env?.MODE === 'test';

interface DraftEntry {
  text: string;
  updatedAt: number;
}

type DraftMap = Record<string, DraftEntry>;

let cachedDrafts: DraftMap | null = null;
let cachedRaw: string | null = null;
let dirty = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushListenersAttached = false;

function trimDraftMap(map: DraftMap): DraftMap {
  const entries = Object.entries(map);
  if (entries.length <= MAX_STORED_DRAFTS) return map;
  entries.sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0));
  const trimmed: DraftMap = {};
  for (const [k, v] of entries.slice(0, MAX_STORED_DRAFTS)) {
    trimmed[k] = v;
  }
  return trimmed;
}

export function flushConversationDrafts(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!dirty || cachedDrafts === null) return;
  dirty = false;
  try {
    cachedDrafts = trimDraftMap(cachedDrafts);
    const serialized = JSON.stringify(cachedDrafts);
    storage().setItem(DRAFTS_STORAGE_KEY, serialized);
    cachedRaw = serialized;
  } catch {
    // Non-critical cache fallback (private browsing / quota).
  }
}

function ensureFlushListeners(): void {
  if (flushListenersAttached || typeof window === 'undefined') return;
  flushListenersAttached = true;
  window.addEventListener('pagehide', flushConversationDrafts);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flushConversationDrafts();
    });
  }
}

function readAllDrafts(): DraftMap {
  if (dirty && cachedDrafts !== null) {
    return cachedDrafts;
  }
  try {
    const raw = storage().getItem(DRAFTS_STORAGE_KEY);
    if (cachedDrafts !== null && raw === cachedRaw) {
      return cachedDrafts;
    }
    cachedRaw = raw;
    if (!raw) {
      cachedDrafts = {};
      return cachedDrafts;
    }
    const parsed = JSON.parse(raw);
    cachedDrafts = parsed && typeof parsed === 'object' ? (parsed as DraftMap) : {};
    return cachedDrafts;
  } catch {
    cachedDrafts = {};
    cachedRaw = null;
    return cachedDrafts;
  }
}

function scheduleWriteDrafts(map: DraftMap): void {
  cachedDrafts = trimDraftMap(map);
  dirty = true;
  if (IS_TEST_ENV) {
    flushConversationDrafts();
    return;
  }
  ensureFlushListeners();
  if (flushTimer !== null) clearTimeout(flushTimer);
  flushTimer = setTimeout(flushConversationDrafts, DRAFT_PERSIST_DEBOUNCE_MS);
}

export function chatDraftKey(threadId: string | null | undefined): string {
  return threadId ? `chat:${threadId}` : 'chat:new';
}

export function groupDraftKey(roomId: string | null | undefined): string | null {
  return roomId ? `group:${roomId}` : null;
}

export function readConversationDraft(key: string | null): string {
  if (!key) return '';
  const entry = readAllDrafts()[key];
  return typeof entry?.text === 'string' ? entry.text : '';
}

export function writeConversationDraft(key: string | null, text: string): void {
  if (!key) return;
  const map = readAllDrafts();
  if (!text.trim()) {
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      delete map[key];
      scheduleWriteDrafts(map);
    }
    return;
  }
  map[key] = { text, updatedAt: Date.now() };
  scheduleWriteDrafts(map);
}

export function clearConversationDraft(key: string | null): void {
  if (!key) return;
  const map = readAllDrafts();
  if (Object.prototype.hasOwnProperty.call(map, key)) {
    delete map[key];
    scheduleWriteDrafts(map);
  }
}
