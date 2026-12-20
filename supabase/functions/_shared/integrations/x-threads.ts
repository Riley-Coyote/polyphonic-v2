/**
 * Multi-Tweet X Thread Builder, Validator & Sequential Publisher (Team G).
 *
 * Security & Reliability Invariants:
 * - Validates EVERY tweet using `xPostLength(t)` (from `linked-accounts-rules.ts`,
 *   counting every URL as 23 chars) PLUS X API v2 weighted CJK/wide-character
 *   scoring (`<= X_POST_LIMIT`, 280 chars) before posting a single tweet.
 * - Never posts autonomously: always runs strictly after steward approval of a
 *   SHA-256 `version_hash`-locked `public.external_drafts` record.
 * - Sequential reply chaining (`reply: { in_reply_to_tweet_id }`) with
 *   **partial-failure recovery**: records every posted tweet ID immediately via
 *   `onTweetPosted`, and skips any already-posted prefix on retry so partial
 *   retries NEVER double-post!
 */

import { X_POST_LIMIT, xPostLength } from "../linked-accounts-rules.ts";

export { X_POST_LIMIT, xPostLength };

export const MAX_X_THREAD_TWEETS = 25;
const X_TWEET_URL = "https://api.x.com/2/tweets";
const X_URL_WEIGHT = 23;

/**
 * Computes X API v2 weighted character length:
 * - Every `http(s)://...` link counts as 23 weighted chars (matching `xPostLength`).
 * - Standard Latin / Cyrillic / punctuation ranges count as 1.
 * - CJK ideographs, Hiragana/Katakana, Hangul, fullwidth forms, and Emoji count as 2.
 * - Always bounded below by `xPostLength(text)` from `linked-accounts-rules.ts`.
 */
export function xThreadTweetLength(text: string): number {
  const baseLength = xPostLength(text);
  const withoutLinks = text.replace(/https?:\/\/\S+/g, "x".repeat(X_URL_WEIGHT));
  let weighted = 0;
  for (const ch of withoutLinks) {
    const cp = ch.codePointAt(0) ?? 0;
    const isSingleWeight =
      (cp >= 0x0000 && cp <= 0x10ff) ||
      (cp >= 0x2000 && cp <= 0x200d) ||
      (cp >= 0x2010 && cp <= 0x201f) ||
      (cp >= 0x2032 && cp <= 0x2037);
    weighted += isSingleWeight ? 1 : 2;
  }
  return Math.max(baseLength, weighted);
}

export interface XThreadValidationError {
  index: number;
  length: number;
  limit: number;
  error: string;
}

export type XThreadValidationResult =
  | { ok: true; tweets: string[]; lengths: number[] }
  | { ok: false; errors: XThreadValidationError[] };

export function validateXThread(rawTweets: unknown): XThreadValidationResult {
  if (!Array.isArray(rawTweets) || rawTweets.length === 0) {
    return {
      ok: false,
      errors: [{ index: 0, length: 0, limit: X_POST_LIMIT, error: "Thread must contain at least one tweet." }],
    };
  }
  if (rawTweets.length > MAX_X_THREAD_TWEETS) {
    return {
      ok: false,
      errors: [{
        index: MAX_X_THREAD_TWEETS,
        length: rawTweets.length,
        limit: MAX_X_THREAD_TWEETS,
        error: `Thread exceeds maximum of ${MAX_X_THREAD_TWEETS} tweets.`,
      }],
    };
  }

  const tweets: string[] = [];
  const lengths: number[] = [];
  const errors: XThreadValidationError[] = [];

  for (let i = 0; i < rawTweets.length; i += 1) {
    const raw = rawTweets[i];
    const text = typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trim() : "";
    const len = xThreadTweetLength(text);
    tweets.push(text);
    lengths.push(len);

    if (!text) {
      errors.push({
        index: i,
        length: 0,
        limit: X_POST_LIMIT,
        error: `Tweet ${i + 1} cannot be empty.`,
      });
    } else if (len > X_POST_LIMIT) {
      errors.push({
        index: i,
        length: len,
        limit: X_POST_LIMIT,
        error: `Tweet ${i + 1} is ${len}/${X_POST_LIMIT} characters (${len - X_POST_LIMIT} over limit).`,
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, tweets, lengths };
}

function splitChunkToLimit(chunk: string, limit: number): string[] {
  if (xThreadTweetLength(chunk) <= limit) return [chunk];
  const out: string[] = [];
  const tokens = chunk.split(/(\s+)/).filter((t) => t.length > 0);
  let current = "";

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) out.push(trimmed);
    current = "";
  };

  for (const token of tokens) {
    if (/^\s+$/.test(token)) {
      if (current && xThreadTweetLength(`${current} `) <= limit) {
        current += " ";
      }
      continue;
    }

    const candidate = current ? `${current.trimEnd()} ${token}` : token;
    if (xThreadTweetLength(candidate) <= limit) {
      current = candidate;
      continue;
    }

    if (current.trim()) {
      pushCurrent();
    }

    if (xThreadTweetLength(token) <= limit) {
      current = token;
      continue;
    }

    // Token itself exceeds limit (e.g. long CJK run without spaces).
    // Never split a URL token if it already fits within limit.
    if (/^https?:\/\/\S+$/.test(token) && X_URL_WEIGHT <= limit) {
      current = token;
      continue;
    }

    let piece = "";
    for (const ch of token) {
      if (xThreadTweetLength(piece + ch) > limit) {
        if (piece) out.push(piece);
        piece = ch;
      } else {
        piece += ch;
      }
    }
    current = piece;
  }

  pushCurrent();
  return out;
}

/**
 * Splits long-form text or Markdown into valid X thread tweets (`<= 280` weighted chars each).
 */
export function splitTextIntoXThread(
  rawText: string,
  opts?: { maxPerTweet?: number; includeNumbering?: boolean },
): string[] {
  const clean = rawText
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-z0-9_-]*\n?/gi, "").trim())
    .trim();

  if (!clean) return [""];

  const includeNumbering = opts?.includeNumbering === true;
  const numberingReserve = includeNumbering ? 7 : 0; // room for " 25/25"
  const budget = Math.max(40, Math.min(X_POST_LIMIT, opts?.maxPerTweet ?? X_POST_LIMIT) - numberingReserve);

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]+\n/g, "\n").trim())
    .filter(Boolean);

  const tweets: string[] = [];
  let buffer = "";

  const flush = () => {
    if (buffer.trim()) {
      tweets.push(buffer.trim());
      buffer = "";
    }
  };

  for (const para of paragraphs) {
    const combined = buffer ? `${buffer}\n\n${para}` : para;
    if (xThreadTweetLength(combined) <= budget) {
      buffer = combined;
      continue;
    }
    flush();

    if (xThreadTweetLength(para) <= budget) {
      buffer = para;
      continue;
    }

    // Split by sentences, then fall back to token/char splitting.
    const sentences = para.split(/(?<=[.!?。！？])\s+/);
    for (const sentence of sentences) {
      const next = buffer ? `${buffer} ${sentence}` : sentence;
      if (xThreadTweetLength(next) <= budget) {
        buffer = next;
      } else {
        flush();
        const pieces = splitChunkToLimit(sentence, budget);
        for (let idx = 0; idx < pieces.length; idx += 1) {
          if (idx === pieces.length - 1) {
            buffer = pieces[idx];
          } else {
            tweets.push(pieces[idx]);
          }
        }
      }
    }
  }
  flush();

  const capped = tweets.slice(0, MAX_X_THREAD_TWEETS);
  if (!includeNumbering || capped.length <= 1) return capped.length > 0 ? capped : [""];

  return capped.map((text, idx) => `${text} ${idx + 1}/${capped.length}`);
}

export interface PublishXThreadOutcome {
  ok: boolean;
  postedTweetIds: string[];
  newlyPostedCount: number;
  resumedFromIndex: number;
  failedAtIndex: number | null;
  error: string | null;
  partial: boolean;
}

/**
 * Publishes a validated multi-tweet thread sequentially using X API v2
 * (`reply.in_reply_to_tweet_id`) with partial-failure recovery:
 *
 * - Pass previously saved `postedTweetIds` when retrying a partially-posted thread.
 * - Any contiguous posted prefix `[0..k-1]` is preserved and skipped (NEVER double-posted).
 * - After each tweet succeeds, `onTweetPosted` fires immediately so the caller
 *   can persist progress even if a subsequent tweet fails mid-thread.
 */
export async function publishXThreadSequential(opts: {
  accessToken: string;
  tweets: string[];
  postedTweetIds?: ReadonlyArray<string | null | undefined>;
  onTweetPosted?: (index: number, tweetId: string, allPosted: string[]) => Promise<void> | void;
  fetchImpl?: typeof fetch;
}): Promise<PublishXThreadOutcome> {
  const validation = validateXThread(opts.tweets);
  if ('errors' in validation) {
    return {
      ok: false,
      postedTweetIds: [],
      newlyPostedCount: 0,
      resumedFromIndex: 0,
      failedAtIndex: validation.errors[0]?.index ?? 0,
      error: validation.errors.map((e) => e.error).join(" "),
      partial: false,
    };
  }

  // Extract valid contiguous already-posted prefix so retries resume safely
  const existingPosted: string[] = [];
  if (Array.isArray(opts.postedTweetIds)) {
    for (let i = 0; i < validation.tweets.length; i += 1) {
      const id = opts.postedTweetIds[i];
      if (typeof id === "string" && id.trim().length > 0) {
        existingPosted.push(id.trim());
      } else {
        break;
      }
    }
  }

  const resumedFromIndex = existingPosted.length;
  if (resumedFromIndex >= validation.tweets.length) {
    return {
      ok: true,
      postedTweetIds: existingPosted,
      newlyPostedCount: 0,
      resumedFromIndex,
      failedAtIndex: null,
      error: null,
      partial: false,
    };
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  const postedIds = [...existingPosted];
  let newlyPostedCount = 0;

  for (let i = resumedFromIndex; i < validation.tweets.length; i += 1) {
    const parentId = i > 0 ? postedIds[i - 1] : null;
    const payload: Record<string, unknown> = {
      text: validation.tweets[i],
    };
    if (parentId) {
      payload.reply = { in_reply_to_tweet_id: parentId };
    }

    let response: Response;
    try {
      response = await fetchFn(X_TWEET_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${opts.accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error while posting tweet";
      return {
        ok: false,
        postedTweetIds: postedIds,
        newlyPostedCount,
        resumedFromIndex,
        failedAtIndex: i,
        error: `Failed at tweet ${i + 1}/${validation.tweets.length}: ${msg}`,
        partial: postedIds.length > 0,
      };
    }

    const body = (await response.json().catch(() => null)) as {
      data?: { id?: string };
      detail?: string;
      title?: string;
      error?: string;
    } | null;

    const tweetId = typeof body?.data?.id === "string" ? body.data.id.trim() : "";
    if (!response.ok || !tweetId) {
      const apiErr = body?.detail || body?.title || body?.error || `HTTP ${response.status}`;
      return {
        ok: false,
        postedTweetIds: postedIds,
        newlyPostedCount,
        resumedFromIndex,
        failedAtIndex: i,
        error: `X API rejected tweet ${i + 1}/${validation.tweets.length}: ${apiErr}`,
        partial: postedIds.length > 0,
      };
    }

    postedIds.push(tweetId);
    newlyPostedCount += 1;
    if (opts.onTweetPosted) {
      try {
        await opts.onTweetPosted(i, tweetId, [...postedIds]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to persist posted tweet progress";
        return {
          ok: false,
          postedTweetIds: postedIds,
          newlyPostedCount,
          resumedFromIndex,
          failedAtIndex: i + 1 < validation.tweets.length ? i + 1 : null,
          error: `Tweet ${i + 1} posted (${tweetId}), but progress checkpoint failed: ${msg}`,
          partial: true,
        };
      }
    }
  }

  return {
    ok: true,
    postedTweetIds: postedIds,
    newlyPostedCount,
    resumedFromIndex,
    failedAtIndex: null,
    error: null,
    partial: false,
  };
}
