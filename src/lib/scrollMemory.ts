export interface SavedScrollPosition {
  top: number;
  atBottom: boolean;
  savedAt: number;
}

const STORAGE_KEY = 'polyphonic:scrollMemory:v1';
const MAX_SAVED_SCROLLS = 60;

export function chatScrollKey(threadId: string | null | undefined): string | null {
  return threadId ? `chat:${threadId}` : null;
}

export function groupScrollKey(roomId: string | null | undefined): string | null {
  return roomId ? `group:${roomId}` : null;
}

function readAll(): Record<string, SavedScrollPosition> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SavedScrollPosition>) : {};
  } catch {
    return {};
  }
}

function writeAll(map: Record<string, SavedScrollPosition>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_SAVED_SCROLLS) {
      entries.sort((a, b) => (b[1]?.savedAt ?? 0) - (a[1]?.savedAt ?? 0));
      const trimmed: Record<string, SavedScrollPosition> = {};
      for (const [k, v] of entries.slice(0, MAX_SAVED_SCROLLS)) {
        trimmed[k] = v;
      }
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

export function readConversationScroll(key: string | null | undefined): SavedScrollPosition | null {
  if (!key) return null;
  const entry = readAll()[key];
  if (!entry || typeof entry.top !== 'number' || !Number.isFinite(entry.top)) return null;
  return entry;
}

export function saveConversationScroll(
  key: string | null | undefined,
  state: { top: number; atBottom: boolean },
): void {
  if (!key || !Number.isFinite(state.top)) return;
  const map = readAll();
  map[key] = {
    top: Math.max(0, Math.round(state.top)),
    atBottom: Boolean(state.atBottom),
    savedAt: Date.now(),
  };
  writeAll(map);
}
