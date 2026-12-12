export type TapbackKind =
  | 'heart'
  | 'thumbs_up'
  | 'thumbs_down'
  | 'haha'
  | 'exclaim'
  | 'question';

export interface TapbackDefinition {
  kind: TapbackKind;
  label: string;
  verb: string;
}

export const TAPBACK_DEFINITIONS: readonly TapbackDefinition[] = [
  { kind: 'heart', label: 'Love', verb: 'loved' },
  { kind: 'thumbs_up', label: 'Like', verb: 'liked' },
  { kind: 'thumbs_down', label: 'Dislike', verb: 'disliked' },
  { kind: 'haha', label: 'Laugh', verb: 'laughed at' },
  { kind: 'exclaim', label: 'Emphasize', verb: 'emphasized' },
  { kind: 'question', label: 'Question', verb: 'questioned' },
] as const;

const VALID_TAPBACK_KINDS = new Set<string>(TAPBACK_DEFINITIONS.map((item) => item.kind));

export function isTapbackKind(value: unknown): value is TapbackKind {
  return typeof value === 'string' && VALID_TAPBACK_KINDS.has(value);
}

export interface TapbackEntry {
  kind: TapbackKind;
  actorId: string;
  actorLabel?: string;
  at: string;
}

export interface TapbackSummary {
  kind: TapbackKind;
  label: string;
  count: number;
  reactedBySelf: boolean;
  actors: string[];
  tooltip: string;
}

const LOCAL_TAPBACKS_KEY = 'polyphonic:tapbacks:v1';
const MAX_LOCAL_TAPBACK_MESSAGES = 400;

export function parseTapbacksFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
): TapbackEntry[] {
  const raw = metadata?.tapbacks;
  if (!Array.isArray(raw)) return [];
  const entries: TapbackEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const kind = record.kind;
    const actorId = typeof record.actorId === 'string'
      ? record.actorId
      : typeof record.actor_id === 'string'
        ? record.actor_id
        : '';
    if (!isTapbackKind(kind) || !actorId) continue;
    const actorLabel = typeof record.actorLabel === 'string'
      ? record.actorLabel
      : typeof record.actor_label === 'string'
        ? record.actor_label
        : undefined;
    const at = typeof record.at === 'string' ? record.at : new Date(0).toISOString();
    entries.push({ kind, actorId, actorLabel, at });
  }
  return entries;
}

export function hasServerTapbacksField(
  metadata: Record<string, unknown> | null | undefined,
): boolean {
  return Boolean(metadata && Object.prototype.hasOwnProperty.call(metadata, 'tapbacks'));
}

/**
 * Pure iMessage tapback toggle:
 * - Tapping the same tapback you already placed removes it.
 * - Tapping a different tapback swaps your tapback on that message.
 */
export function toggleTapbackEntries(
  entries: readonly TapbackEntry[],
  actorId: string,
  kind: TapbackKind,
  actorLabel?: string,
  nowIso: string = new Date().toISOString(),
): TapbackEntry[] {
  if (!actorId) return [...entries];
  const existing = entries.find((entry) => entry.actorId === actorId);
  const withoutActor = entries.filter((entry) => entry.actorId !== actorId);
  if (existing && existing.kind === kind) {
    return withoutActor;
  }
  return [
    ...withoutActor,
    {
      kind,
      actorId,
      ...(actorLabel ? { actorLabel } : {}),
      at: nowIso,
    },
  ];
}

export function getSelfTapbackKind(
  entries: readonly TapbackEntry[],
  selfActorId: string,
): TapbackKind | null {
  if (!selfActorId) return null;
  return entries.find((entry) => entry.actorId === selfActorId)?.kind ?? null;
}

export function summarizeTapbacks(
  entries: readonly TapbackEntry[],
  selfActorId: string,
): TapbackSummary[] {
  if (!entries.length) return [];
  const grouped = new Map<TapbackKind, TapbackEntry[]>();
  for (const entry of entries) {
    const bucket = grouped.get(entry.kind);
    if (bucket) bucket.push(entry);
    else grouped.set(entry.kind, [entry]);
  }

  const summaries: TapbackSummary[] = [];
  for (const def of TAPBACK_DEFINITIONS) {
    const bucket = grouped.get(def.kind);
    if (!bucket?.length) continue;
    const reactedBySelf = Boolean(selfActorId) && bucket.some((entry) => entry.actorId === selfActorId);
    const actors = bucket.map((entry) => {
      if (selfActorId && entry.actorId === selfActorId) return 'You';
      return entry.actorLabel?.trim() || 'Member';
    });
    const uniqueActors = [...new Set(actors)];
    const subject = uniqueActors.length <= 2
      ? uniqueActors.join(' and ')
      : `${uniqueActors.slice(0, 2).join(', ')} and ${uniqueActors.length - 2} more`;
    summaries.push({
      kind: def.kind,
      label: def.label,
      count: bucket.length,
      reactedBySelf,
      actors: uniqueActors,
      tooltip: `${subject} ${def.verb} this`,
    });
  }
  return summaries;
}

export function withTapbacksMetadata(
  metadata: Record<string, unknown> | null | undefined,
  entries: readonly TapbackEntry[],
): Record<string, unknown> {
  return {
    ...(metadata ?? {}),
    tapbacks: [...entries],
  };
}

function readLocalStore(): Record<string, TapbackEntry[]> {
  try {
    const raw = localStorage.getItem(LOCAL_TAPBACKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, TapbackEntry[]>) : {};
  } catch {
    return {};
  }
}

function writeLocalStore(store: Record<string, TapbackEntry[]>): void {
  try {
    const keys = Object.keys(store);
    if (keys.length > MAX_LOCAL_TAPBACK_MESSAGES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_LOCAL_TAPBACK_MESSAGES)) {
        delete store[oldKey];
      }
    }
    localStorage.setItem(LOCAL_TAPBACKS_KEY, JSON.stringify(store));
  } catch {
    // Non-critical cache fallback.
  }
}

export function readLocalTapbacks(messageId: string): TapbackEntry[] | null {
  if (!messageId) return null;
  const store = readLocalStore();
  return Array.isArray(store[messageId]) ? store[messageId] : null;
}

export function writeLocalTapbacks(messageId: string, entries: readonly TapbackEntry[]): void {
  if (!messageId) return;
  const store = readLocalStore();
  store[messageId] = [...entries];
  writeLocalStore(store);
}

export function clearLocalTapbacks(messageId: string): void {
  if (!messageId) return;
  const store = readLocalStore();
  if (Object.prototype.hasOwnProperty.call(store, messageId)) {
    delete store[messageId];
    writeLocalStore(store);
  }
}

/**
 * Merges persisted server metadata tapbacks with any local pending fallback.
 * Once the server returns a `tapbacks` array on the row, the server is authoritative.
 */
export function resolveMessageTapbacks(
  messageId: string,
  metadata: Record<string, unknown> | null | undefined,
): TapbackEntry[] {
  if (hasServerTapbacksField(metadata)) {
    return parseTapbacksFromMetadata(metadata);
  }
  const local = readLocalTapbacks(messageId);
  return local ?? [];
}
