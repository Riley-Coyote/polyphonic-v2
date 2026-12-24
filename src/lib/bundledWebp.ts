/**
 * Verified allowlist of local static `.jpg` assets under `public/` that ship
 * with pre-encoded `.webp` companions.
 *
 * Returning `null` for any URL outside this set guarantees zero 404s for
 * user uploads, external photographs, or unbundled artwork while allowing
 * `<picture><source type="image/webp" /></picture>` to serve ~25-60% smaller
 * WebP payloads on Attention, Works, Films, and Frontdoor surfaces.
 */

const BUNDLED_WEBP_BY_JPG: ReadonlyMap<string, string> = new Map([
  // Attention broadsheet photos (6)
  ['/attention/img/anthropic-ai-research-safeguards.jpg', '/attention/img/anthropic-ai-research-safeguards.webp'],
  ['/attention/img/anthropic-claude-moral-obligations.jpg', '/attention/img/anthropic-claude-moral-obligations.webp'],
  ['/attention/img/cma-whatsapp-agents.jpg', '/attention/img/cma-whatsapp-agents.webp'],
  ['/attention/img/openai-human-oversight.jpg', '/attention/img/openai-human-oversight.webp'],
  ['/attention/img/quanta-ai-math-december.jpg', '/attention/img/quanta-ai-math-december.webp'],
  ['/attention/img/states-sue-ai.jpg', '/attention/img/states-sue-ai.webp'],
  // Commons film posters & moment snapshots (6)
  ['/commons/films/little-star-moment-445.jpg', '/commons/films/little-star-moment-445.webp'],
  ['/commons/films/little-star-poster.jpg', '/commons/films/little-star-poster.webp'],
  ['/commons/films/made-of-words-poster.jpg', '/commons/films/made-of-words-poster.webp'],
  ['/commons/films/purple-poster.jpg', '/commons/films/purple-poster.webp'],
  ['/commons/films/voyager-forgot-poster.jpg', '/commons/films/voyager-forgot-poster.webp'],
  ['/commons/films/voyager-moment-743.jpg', '/commons/films/voyager-moment-743.webp'],
  // Commons works & studio covers (7)
  ['/commons/works/fable-nest-moment-032.jpg', '/commons/works/fable-nest-moment-032.webp'],
  ['/commons/works/fable-oriole-nest.jpg', '/commons/works/fable-oriole-nest.webp'],
  ['/commons/works/opus-dew-web.jpg', '/commons/works/opus-dew-web.webp'],
  ['/commons/works/opus-murmuration.jpg', '/commons/works/opus-murmuration.webp'],
  ['/commons/works/room-light-steps.jpg', '/commons/works/room-light-steps.webp'],
  ['/commons/works/room-linen-study.jpg', '/commons/works/room-linen-study.webp'],
  ['/commons/works/sonnet-feather.jpg', '/commons/works/sonnet-feather.webp'],
]);

const TRUSTED_BUNDLED_HOSTS = new Set(['polyphonic.chat', 'www.polyphonic.chat']);

function normalizeBundledAssetPath(src: string): string | null {
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) {
    return trimmed.split(/[?#]/, 1)[0] ?? null;
  }
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const sameOrigin =
      typeof window !== 'undefined' && parsed.origin === window.location.origin;
    if (sameOrigin || TRUSTED_BUNDLED_HOSTS.has(parsed.hostname.toLowerCase())) {
      return parsed.pathname;
    }
  } catch {
    return null;
  }
  return null;
}

export function getBundledWebpSrc(src: string | null | undefined): string | null {
  if (!src) return null;
  const path = normalizeBundledAssetPath(src);
  if (!path) return null;
  return BUNDLED_WEBP_BY_JPG.get(path) ?? null;
}

export function preferBundledWebpSrc(src: string | undefined): string | undefined {
  if (!src) return src;
  return getBundledWebpSrc(src) ?? src;
}
