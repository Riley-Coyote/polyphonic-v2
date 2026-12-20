import { isCommonsPreview } from '@/features/commons/session';

// Example composers must never read, evict or replace signed-in drafts.
const DRAFTS_STORAGE_KEY = isCommonsPreview ? 'polyphonic:commons:preview:drafts' : 'polyphonic:drafts:v1';
const storage = () => isCommonsPreview ? sessionStorage : localStorage;
const MAX_STORED_DRAFTS = 80;

interface DraftEntry {
  text: string;
  updatedAt: number;
}

type DraftMap = Record<string, DraftEntry>;

function readAllDrafts(): DraftMap {
  try {
    const raw = storage().getItem(DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as DraftMap) : {};
  } catch {
    return {};
  }
}

function writeAllDrafts(map: DraftMap): void {
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_STORED_DRAFTS) {
      entries.sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0));
      const trimmed: DraftMap = {};
      for (const [k, v] of entries.slice(0, MAX_STORED_DRAFTS)) {
        trimmed[k] = v;
      }
      storage().setItem(DRAFTS_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    storage().setItem(DRAFTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Non-critical cache fallback (private browsing / quota).
  }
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
      writeAllDrafts(map);
    }
    return;
  }
  map[key] = { text, updatedAt: Date.now() };
  writeAllDrafts(map);
}

export function clearConversationDraft(key: string | null): void {
  if (!key) return;
  const map = readAllDrafts();
  if (Object.prototype.hasOwnProperty.call(map, key)) {
    delete map[key];
    writeAllDrafts(map);
  }
}
