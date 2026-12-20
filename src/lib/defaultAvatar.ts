/**
 * Client-side helpers for normalizing and extracting default profile photos
 * from Google sign-in, X, or GitHub without overwriting explicit user choices.
 */

export function normalizeProviderAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();

  // Skip X's generic default silhouette image so Polyphonic's clean monogram shows instead.
  if (
    (host === 'abs.twimg.com' || host === 'pbs.twimg.com') &&
    parsed.pathname.includes('/default_profile_images/')
  ) {
    return null;
  }

  // Upgrade X's tiny 48x48 `_normal` thumbnail to crisp 400x400 resolution.
  if (host === 'pbs.twimg.com' || host.endsWith('.twimg.com')) {
    parsed.pathname = parsed.pathname.replace(/_normal(\.(?:jpg|jpeg|png|webp))$/i, '_400x400$1');
    return parsed.href;
  }

  // Upgrade Google's small default size token (`=s96-c` / `=s64-c` / `=s48-c`) to crisp retina 256px.
  if (host.endsWith('googleusercontent.com')) {
    return parsed.href.replace(/=s(?:48|64|96)-c$/i, '=s256-c');
  }

  return parsed.href;
}

export function extractAuthUserAvatarUrl(
  meta: Record<string, unknown> | null | undefined,
): string | null {
  if (!meta || typeof meta !== 'object') return null;
  return (
    normalizeProviderAvatarUrl(meta.avatar_url) ??
    normalizeProviderAvatarUrl(meta.picture) ??
    null
  );
}
