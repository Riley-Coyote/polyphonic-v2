import { type InkHeard, inkHeardOf } from "./inkHeard";

export type InkMessageRole = "user" | "assistant" | (string & {});

/** What living ink needs to know of a web message, in reading order. */
export type InkMessage = {
  id: string;
  role: InkMessageRole;
  /** Markdown message body (`content` matches `threadStore.Message`). */
  content: string;
  /** Optional timestamp in Unix seconds, Unix ms, or ISO-8601 string. */
  createdAt?: number | string | null;
  /** Alias matching `threadStore.Message.created_at` (ISO-8601 string). */
  created_at?: string | null;
};

export type InkAnnotations = {
  /** Messages before the user's latest one: their wet ink has dried. */
  answered: ReadonlySet<string>;
  /** Each user message's words that the assistant replies answering it echo. */
  heard: ReadonlyMap<string, InkHeard[]>;
};

/** An echo warms in once, for a moment after it first appears. */
const INK_HEARD_FRESH_MS = 1500;
/** Only a reply this recent can still be landing. */
const INK_HEARD_RECENT_SECONDS = 300;
const inkHeardFirstSeen = new Map<string, number>();

/** Clears the bounded first-seen cache for fresh echo animations. */
export function resetInkHeardFreshness(): void {
  inkHeardFirstSeen.clear();
}

function createdAtSeconds(message: InkMessage): number | null {
  const raw = message.createdAt ?? message.created_at;
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    // Values >= 1e12 represent Unix milliseconds; normalize to Unix seconds.
    return raw >= 1e12 ? raw / 1000 : raw;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed / 1000 : null;
}

function inkHeardFresh(
  key: string,
  replyCreatedAtSeconds: number | null,
  nowMs: number,
): boolean {
  if (replyCreatedAtSeconds === null) return false;
  if (nowMs / 1000 - replyCreatedAtSeconds > INK_HEARD_RECENT_SECONDS)
    return false;
  const first = inkHeardFirstSeen.get(key) ?? nowMs;
  if (!inkHeardFirstSeen.has(key)) {
    inkHeardFirstSeen.set(key, nowMs);
    if (inkHeardFirstSeen.size > 500) {
      const oldest = inkHeardFirstSeen.keys().next().value;
      if (oldest !== undefined) inkHeardFirstSeen.delete(oldest);
    }
  }
  return nowMs - first < INK_HEARD_FRESH_MS;
}

/**
 * Living ink across a conversation, from its messages in reading order: wet
 * ink dries once the user answers, so every message before the user's latest
 * one is answered; and an assistant reply's echo lights words in the user
 * message it answers, the nearest one before it.
 */
export function inkAnnotations(
  messages: readonly InkMessage[],
  nowMs = Date.now(),
): InkAnnotations {
  const answered = new Set<string>();
  const heard = new Map<string, InkHeard[]>();

  let latestUser = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "user") {
      latestUser = index;
      break;
    }
  }
  for (let index = 0; index < latestUser; index += 1) {
    answered.add(messages[index].id);
  }

  let answering: InkMessage | null = null;
  for (const message of messages) {
    if (message.role === "user") {
      answering = message;
      continue;
    }
    if (message.role !== "assistant" || !answering) continue;
    const echo = inkHeardOf(message.content);
    if (!echo) continue;
    const key = `${answering.id}:${message.id}:${echo.phrase}`;
    heard.set(answering.id, [
      ...(heard.get(answering.id) ?? []),
      {
        ...echo,
        fresh: inkHeardFresh(key, createdAtSeconds(message), nowMs),
      },
    ]);
  }

  return { answered, heard };
}
