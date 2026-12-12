export interface LocalEditedEntry {
  content: string;
  editedAt: string;
}

const STORAGE_KEY = 'polyphonic:groupEdits:v1';
const MAX_LOCAL_EDITS = 80;

function readMap(): Record<string, LocalEditedEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, LocalEditedEntry>) : {};
  } catch {
    return {};
  }
}

function writeMap(map: Record<string, LocalEditedEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_LOCAL_EDITS) {
      entries.sort((a, b) => Date.parse(b[1]?.editedAt ?? '') - Date.parse(a[1]?.editedAt ?? ''));
      const trimmed: Record<string, LocalEditedEntry> = {};
      for (const [k, v] of entries.slice(0, MAX_LOCAL_EDITS)) trimmed[k] = v;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage failures.
  }
}

export function rememberLocalMessageEdit(messageId: string, content: string, editedAt: string): void {
  if (!messageId) return;
  const map = readMap();
  map[messageId] = { content, editedAt };
  writeMap(map);
}

export function readLocalMessageEdit(messageId: string): LocalEditedEntry | null {
  if (!messageId) return null;
  return readMap()[messageId] ?? null;
}

export function clearLocalMessageEdit(messageId: string): void {
  if (!messageId) return;
  const map = readMap();
  if (!(messageId in map)) return;
  delete map[messageId];
  writeMap(map);
}
