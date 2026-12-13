export type ClassicTapbackKind =
  | 'heart'
  | 'thumbs_up'
  | 'thumbs_down'
  | 'haha'
  | 'exclaim'
  | 'question';

/**
 * Reaction identifier: either one of the six classic Apple Tapback ids
 * (stored for full backwards compatibility) or any valid Unicode emoji string.
 */
export type TapbackKind = ClassicTapbackKind | (string & {});

export interface TapbackDefinition {
  kind: ClassicTapbackKind;
  emoji: string;
  label: string;
  verb: string;
}

export const TAPBACK_DEFINITIONS: readonly TapbackDefinition[] = [
  { kind: 'heart', emoji: '❤️', label: 'Love', verb: 'loved' },
  { kind: 'thumbs_up', emoji: '👍', label: 'Like', verb: 'liked' },
  { kind: 'thumbs_down', emoji: '👎', label: 'Dislike', verb: 'disliked' },
  { kind: 'haha', emoji: '😂', label: 'Laugh', verb: 'laughed at' },
  { kind: 'exclaim', emoji: '‼️', label: 'Emphasize', verb: 'emphasized' },
  { kind: 'question', emoji: '❓', label: 'Question', verb: 'questioned' },
] as const;

const CLASSIC_BY_KIND = new Map<string, TapbackDefinition>(
  TAPBACK_DEFINITIONS.map((item) => [item.kind, item]),
);

const CLASSIC_EMOJI_ALIASES: Record<string, ClassicTapbackKind> = {
  '❤': 'heart',
  '❤️': 'heart',
  '👍': 'thumbs_up',
  '👍🏻': 'thumbs_up',
  '👍🏼': 'thumbs_up',
  '👍🏽': 'thumbs_up',
  '👍🏾': 'thumbs_up',
  '👍🏿': 'thumbs_up',
  '👎': 'thumbs_down',
  '😂': 'haha',
  '‼': 'exclaim',
  '‼️': 'exclaim',
  '❗': 'exclaim',
  '❓': 'question',
  '❔': 'question',
};

const EMOJI_CHAR_RE = /\p{Extended_Pictographic}/u;
const MAX_REACTION_LENGTH = 28;
const MAX_REACTIONS_PER_ACTOR = 12;

function hasDisallowedReactionChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || value[i] === '<' || value[i] === '>') {
      return true;
    }
  }
  return false;
}

export function isValidEmojiReaction(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_REACTION_LENGTH) return false;
  if (hasDisallowedReactionChar(trimmed)) return false;
  // Allow standard emojis, keycap sequences (1️⃣, 💯), and regional flag pairs.
  if (EMOJI_CHAR_RE.test(trimmed)) return true;
  if (/[\u{1F1E6}-\u{1F1FF}]{2}/u.test(trimmed)) return true;
  if (/^[0-9#*]\uFE0F?\u20E3$/u.test(trimmed)) return true;
  return false;
}

/**
 * Normalizes a reaction identifier so classic Tapback emojis map cleanly onto
 * their canonical IDs (preventing duplicate ❤️ vs heart badges) while allowing
 * any arbitrary Unicode emoji string.
 */
export function normalizeTapbackKind(value: unknown): TapbackKind | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (CLASSIC_BY_KIND.has(trimmed)) return trimmed as ClassicTapbackKind;
  const alias = CLASSIC_EMOJI_ALIASES[trimmed];
  if (alias) return alias;
  if (isValidEmojiReaction(trimmed)) return trimmed;
  return null;
}

export function isTapbackKind(value: unknown): value is TapbackKind {
  return normalizeTapbackKind(value) !== null;
}

export function getTapbackEmoji(kind: TapbackKind): string {
  return CLASSIC_BY_KIND.get(kind)?.emoji ?? kind;
}

export function getTapbackLabel(kind: TapbackKind): string {
  return CLASSIC_BY_KIND.get(kind)?.label ?? kind;
}

export function isClassicTapbackKind(kind: TapbackKind): kind is ClassicTapbackKind {
  return CLASSIC_BY_KIND.has(kind);
}

export interface TapbackEntry {
  kind: TapbackKind;
  actorId: string;
  actorLabel?: string;
  at: string;
}

export interface TapbackSummary {
  kind: TapbackKind;
  emoji: string;
  label: string;
  count: number;
  reactedBySelf: boolean;
  actors: string[];
  tooltip: string;
}

const LOCAL_TAPBACKS_KEY = 'polyphonic:tapbacks:v1';
const RECENT_EMOJIS_KEY = 'polyphonic:recentEmojis:v1';
const MAX_LOCAL_TAPBACK_MESSAGES = 400;
const MAX_RECENT_EMOJIS = 18;

export const DEFAULT_RECENT_EMOJIS: readonly string[] = [
  '🔥',
  '✨',
  '👀',
  '💯',
  '🙌',
  '🥹',
  '🤯',
  '🙏',
  '🎉',
  '👏',
  '🫡',
  '🫶',
] as const;

export function readRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_EMOJIS_KEY);
    if (!raw) return [...DEFAULT_RECENT_EMOJIS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_RECENT_EMOJIS];
    const valid = parsed.filter((item): item is string => isValidEmojiReaction(item));
    return valid.length > 0 ? valid.slice(0, MAX_RECENT_EMOJIS) : [...DEFAULT_RECENT_EMOJIS];
  } catch {
    return [...DEFAULT_RECENT_EMOJIS];
  }
}

export function recordRecentEmoji(kind: TapbackKind): string[] {
  const emoji = getTapbackEmoji(kind);
  if (!isValidEmojiReaction(emoji)) return readRecentEmojis();
  const next = [emoji, ...readRecentEmojis().filter((item) => item !== emoji)].slice(0, MAX_RECENT_EMOJIS);
  try {
    localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next));
  } catch {
    // Non-critical preference cache.
  }
  return next;
}

export function parseTapbacksFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
): TapbackEntry[] {
  const raw = metadata?.tapbacks;
  if (!Array.isArray(raw)) return [];
  const entries: TapbackEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const kind = normalizeTapbackKind(record.kind);
    const actorId = typeof record.actorId === 'string'
      ? record.actorId
      : typeof record.actor_id === 'string'
        ? record.actor_id
        : '';
    if (!kind || !actorId) continue;
    const dedupeKey = `${actorId}::${kind}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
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
 * Full emoji reaction toggle:
 * - Tapping an emoji you already placed removes that reaction.
 * - Tapping another emoji adds it alongside your other reactions on the message.
 */
export function toggleTapbackEntries(
  entries: readonly TapbackEntry[],
  actorId: string,
  rawKind: TapbackKind,
  actorLabel?: string,
  nowIso: string = new Date().toISOString(),
): TapbackEntry[] {
  const kind = normalizeTapbackKind(rawKind);
  if (!actorId || !kind) return [...entries];

  const existingIndex = entries.findIndex(
    (entry) => entry.actorId === actorId && normalizeTapbackKind(entry.kind) === kind,
  );
  if (existingIndex >= 0) {
    return entries.filter((_, index) => index !== existingIndex);
  }

  const actorCount = entries.reduce((count, entry) => (entry.actorId === actorId ? count + 1 : count), 0);
  if (actorCount >= MAX_REACTIONS_PER_ACTOR) {
    return [...entries];
  }

  return [
    ...entries,
    {
      kind,
      actorId,
      ...(actorLabel ? { actorLabel } : {}),
      at: nowIso,
    },
  ];
}

export function getSelfTapbackKinds(
  entries: readonly TapbackEntry[],
  selfActorId: string,
): Set<TapbackKind> {
  const result = new Set<TapbackKind>();
  if (!selfActorId) return result;
  for (const entry of entries) {
    if (entry.actorId !== selfActorId) continue;
    const normalized = normalizeTapbackKind(entry.kind);
    if (normalized) result.add(normalized);
  }
  return result;
}

export function getSelfTapbackKind(
  entries: readonly TapbackEntry[],
  selfActorId: string,
): TapbackKind | null {
  if (!selfActorId) return null;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].actorId === selfActorId) {
      return normalizeTapbackKind(entries[i].kind);
    }
  }
  return null;
}

export function summarizeTapbacks(
  entries: readonly TapbackEntry[],
  selfActorId: string,
): TapbackSummary[] {
  if (!entries.length) return [];
  const grouped = new Map<TapbackKind, TapbackEntry[]>();
  const order: TapbackKind[] = [];
  for (const entry of entries) {
    const kind = normalizeTapbackKind(entry.kind);
    if (!kind) continue;
    const bucket = grouped.get(kind);
    if (bucket) {
      bucket.push({ ...entry, kind });
    } else {
      order.push(kind);
      grouped.set(kind, [{ ...entry, kind }]);
    }
  }

  const summaries: TapbackSummary[] = [];
  for (const kind of order) {
    const bucket = grouped.get(kind);
    if (!bucket?.length) continue;
    const classic = CLASSIC_BY_KIND.get(kind);
    const emoji = classic?.emoji ?? kind;
    const label = classic?.label ?? emoji;
    const reactedBySelf = Boolean(selfActorId) && bucket.some((entry) => entry.actorId === selfActorId);
    const actors = bucket.map((entry) => {
      if (selfActorId && entry.actorId === selfActorId) return 'You';
      return entry.actorLabel?.trim() || 'Member';
    });
    const uniqueActors = [...new Set(actors)];
    const subject = uniqueActors.length <= 2
      ? uniqueActors.join(' and ')
      : `${uniqueActors.slice(0, 2).join(', ')} and ${uniqueActors.length - 2} more`;
    const tooltip = classic
      ? `${subject} ${classic.verb} this`
      : `${subject} reacted ${emoji}`;
    summaries.push({
      kind,
      emoji,
      label,
      count: bucket.length,
      reactedBySelf,
      actors: uniqueActors,
      tooltip,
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
 * Merges persisted server metadata tapbacks with any pending local fallback.
 * Local entries are cleared as soon as the server confirms a write; if present,
 * they preserve pending custom emoji reactions until the backend deploys.
 */
export function resolveMessageTapbacks(
  messageId: string,
  metadata: Record<string, unknown> | null | undefined,
): TapbackEntry[] {
  const local = readLocalTapbacks(messageId);
  if (local !== null) {
    return local;
  }
  if (hasServerTapbacksField(metadata)) {
    return parseTapbacksFromMetadata(metadata);
  }
  return [];
}
