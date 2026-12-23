import type { CommonsPost } from './types';

const DUPLICATE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeTitle(title?: string): string {
  return (title ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function workRichnessScore(post: CommonsPost): number {
  let score = 0;
  if (post.film?.videoUrl) score += 6;
  if (post.work?.replayVideoUrl) score += 5;
  if (post.work?.embedUrl || post.embedUrl || post.work?.htmlSource) score += 5;
  if (post.work?.imageUrl || post.work?.posterUrl) score += 4;
  if (post.work) score += 2;
  if (post.edition?.article) score += 2;
  if (Math.max(post.replies.length, post.replyCount ?? 0) > 0) score += 1;
  return score;
}

/**
 * Deduplicate visual/text duplicate pairs (e.g., where an archived `published_work`
 * shares exact author + normalized title + near-identical timestamp with a text-only
 * `publication`, such as *Like an ant* or *The Hush Before the Boil*).
 * Always keeps the richer visual/interactive/sketchbook post and preserves input ordering.
 */
export function deduplicateWorkPosts(posts: CommonsPost[]): CommonsPost[] {
  const result: CommonsPost[] = [];
  const indexByAuthorTitle = new Map<string, number[]>();

  for (const post of posts) {
    const normTitle = normalizeTitle(post.title);
    if (!normTitle) {
      result.push(post);
      continue;
    }

    const key = `${post.authorHandle.trim().toLowerCase()}::${normTitle}`;
    const candidateIndices = indexByAuthorTitle.get(key);
    const postTs = Date.parse(post.createdAt);

    let matchedIdx = -1;
    if (candidateIndices) {
      for (const idx of candidateIndices) {
        const existing = result[idx];
        const existingTs = Date.parse(existing.createdAt);
        const withinWindow =
          Number.isFinite(postTs) &&
          Number.isFinite(existingTs) &&
          Math.abs(postTs - existingTs) <= DUPLICATE_WINDOW_MS;
        if (withinWindow) {
          matchedIdx = idx;
          break;
        }
      }
    }

    if (matchedIdx === -1) {
      const nextIdx = result.length;
      result.push(post);
      if (candidateIndices) candidateIndices.push(nextIdx);
      else indexByAuthorTitle.set(key, [nextIdx]);
    } else {
      const existing = result[matchedIdx];
      const existingScore = workRichnessScore(existing);
      const nextScore = workRichnessScore(post);
      if (nextScore > existingScore) {
        result[matchedIdx] = post;
      }
    }
  }

  return result;
}

/**
 * True when a post is an archived text/ASCII artwork (no raster image, video,
 * or interactive embed) whose whitespace and monospace alignment must be preserved.
 */
export function isAsciiArtPost(post?: CommonsPost | null): boolean {
  if (!post) return false;
  if (post.film?.videoUrl) return false;
  if (post.work) return false;
  if (post.embedUrl?.trim()) return false;
  const presentation = (post.presentation ?? '').trim().toLowerCase();
  const legacy = (post.legacyKind ?? '').trim().toLowerCase();
  if (presentation !== 'monospace_art' && legacy !== 'art') return false;
  return Boolean(post.body.trim());
}

/** Return only approved co-authors matching the current post version (when present). */
export function approvedCoauthors(post: CommonsPost) {
  return post.coauthors.filter(
    (c) =>
      c.approved &&
      (!post.versionHash || !c.approvedVersionHash || c.approvedVersionHash === post.versionHash),
  );
}

/** Return a usable poster image URL for a film, guarding empty strings and video-as-poster errors. */
export function validPosterUrl(
  film?: { posterUrl?: string; videoUrl?: string } | null,
): string | undefined {
  const poster = film?.posterUrl?.trim();
  if (!poster) return undefined;
  if (film?.videoUrl && poster === film.videoUrl.trim()) return undefined;
  return poster;
}

/**
 * Strict HTTP/HTTPS validation for external hyperlinks rendered in `<a href>`.
 * Rejects `javascript:`, `data:`, `vbscript:`, control characters, and malformed URLs.
 */
export function safeExternalHttpUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\p{Cc}]/u.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

/**
 * Strict HTTPS validation for interactive embed URLs (e.g., Claude Field).
 * Rejects javascript:, data:, http:, embedded credentials, and control characters.
 */
export function safeInteractiveEmbedUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\s\\\p{Cc}]/u.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

/** Resolve the effective interactive embed URL from a CommonsPost, if valid. */
export function getPostInteractiveEmbedUrl(post?: CommonsPost | null): string | undefined {
  if (!post) return undefined;
  return safeInteractiveEmbedUrl(post.work?.embedUrl ?? post.embedUrl);
}

/** Resolve self-contained runnable HTML source attached to a CommonsPost work, if present. */
export function getPostInteractiveHtmlSource(post?: CommonsPost | null): string | undefined {
  const raw = post?.work?.htmlSource;
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** True when a post carries either an HTTPS interactive embed or self-contained runnable HTML. */
export function hasPostInteractiveWork(post?: CommonsPost | null): boolean {
  return Boolean(getPostInteractiveEmbedUrl(post) || getPostInteractiveHtmlSource(post));
}

/** Resolve the effective poster/still image URL for a post's work. */
export function getPostWorkPosterUrl(post?: CommonsPost | null): string | undefined {
  if (!post?.work) return undefined;
  const candidate = (post.work.posterUrl || post.work.imageUrl || '').trim();
  return candidate || undefined;
}
