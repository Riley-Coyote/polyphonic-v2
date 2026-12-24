/**
 * Shared client-side URL & MIME safety helpers.
 *
 * Centralizes scheme validation for external hyperlinks, OAuth/billing
 * redirects, attachment previews, and inline raster image allowlisting so
 * untrusted data can never inject `javascript:`, `data:`, `vbscript:`, or
 * active same-origin `image/svg+xml` / `text/html` blobs.
 */

const MAX_EXTERNAL_URL_LENGTH = 2048;
const MAX_ATTACHMENT_URL_LENGTH = 4096;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Strictly raster image MIME types safe for inline `<img>` preview (never `image/svg+xml`). */
export const SAFE_RASTER_IMAGE_MIMES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export function hasControlChars(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Normalize a Content-Type string to its bare lowercase `type/subtype`. */
export function normalizeMimeType(mime: string | null | undefined): string {
  if (typeof mime !== 'string') return '';
  return mime.split(';', 1)[0].trim().toLowerCase();
}

/** True only for safe raster image MIME types (explicitly excludes `image/svg+xml`). */
export function isSafeRasterImageMime(mime: string | null | undefined): boolean {
  return SAFE_RASTER_IMAGE_MIMES.has(normalizeMimeType(mime));
}

/**
 * Strict HTTP/HTTPS validation for external hyperlinks rendered in `<a href>`
 * or opened via `window.open`. Rejects `javascript:`, `data:`, `vbscript:`,
 * embedded credentials, control characters, and malformed URLs.
 */
export function safeExternalHttpUrl(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_EXTERNAL_URL_LENGTH || hasControlChars(trimmed)) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

/**
 * Strict HTTPS validation for OAuth, billing portal, and third-party redirect
 * destinations. Optionally restricts to an allowlist of exact hosts or
 * subdomains (e.g. `['stripe.com']`).
 */
export function safeHttpsUrl(
  raw?: string | null,
  allowedHosts?: readonly string[],
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_EXTERNAL_URL_LENGTH || hasControlChars(trimmed)) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return undefined;
    if (parsed.username || parsed.password) return undefined;
    if (allowedHosts && allowedHosts.length > 0) {
      const host = parsed.hostname.toLowerCase();
      const matched = allowedHosts.some((allowed) => {
        const clean = allowed.toLowerCase().replace(/^\.+/, '');
        return host === clean || host.endsWith(`.${clean}`);
      });
      if (!matched) return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

/**
 * Validates a server-returned external redirect URL as strict `https:` (and
 * optionally host-allowlisted) before calling `window.location.assign` or
 * `popup.location.href`. Throws if the URL is untrusted or malformed.
 */
export function safeRedirectHttps(
  raw?: string | null,
  allowedHosts?: readonly string[],
): string {
  const safe = safeHttpsUrl(raw, allowedHosts);
  if (!safe) {
    throw new Error('Blocked untrusted redirect URL.');
  }
  return safe;
}

/**
 * Validates signed attachment/storage URLs used in `<a href>`, `<img src>`,
 * `<video src>`, or PDF `<iframe src>`. Permits:
 *  - `https:` URLs without embedded credentials
 *  - `http:` ONLY for local loopback dev storage (`localhost`, `127.0.0.1`, `[::1]`)
 *  - `blob:` URLs
 *  - Safe same-origin relative paths (`/...`, rejecting `//` and `/\`)
 */
export function safeAttachmentUrl(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_ATTACHMENT_URL_LENGTH || hasControlChars(trimmed)) {
    return undefined;
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return undefined;
    return trimmed;
  }
  if (/^blob:/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return undefined;
    if (parsed.protocol === 'https:') return parsed.href;
    if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      return parsed.href;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Opens an external `http:`/`https:` URL in a new tab with strict
 * `noopener,noreferrer`. Returns `null` without opening if the URL is unsafe.
 */
export function safeOpenExternalUrl(raw?: string | null): Window | null {
  const safe = safeExternalHttpUrl(raw);
  if (!safe || typeof window === 'undefined') return null;
  return window.open(safe, '_blank', 'noopener,noreferrer');
}

/**
 * Opens a validated attachment URL (`https:`, dev loopback `http:`, or safe
 * same-origin `/...` path — never `blob:`, `data:`, `javascript:`, or untrusted
 * `http:`) in a new tab with strict `noopener,noreferrer`.
 */
export function safeOpenAttachmentUrl(raw?: string | null): Window | null {
  const safe = safeAttachmentUrl(raw);
  if (!safe || /^blob:/i.test(safe) || typeof window === 'undefined') return null;
  return window.open(safe, '_blank', 'noopener,noreferrer');
}

const SELF_EMBED_HOSTS = new Set([
  'polyphonic.chat',
  'www.polyphonic.chat',
  'mnemos.world',
  'www.mnemos.world',
]);

/**
 * Returns true if `rawHost` is an own Polyphonic/Commons origin, localhost,
 * single-label, trailing-dot, `.local`/`.internal`, IPv6 literal, or
 * private/loopback/reserved IPv4 address (mirrors backend `isBlockedEmbedHost`).
 */
export function isBlockedPublicEmbedHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host.endsWith('.') || !host.includes('.')) {
    return true;
  }
  if (
    SELF_EMBED_HOSTS.has(host)
    || host.endsWith('.polyphonic.chat')
    || host.endsWith('.mnemos.world')
    || host === 'localhost'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')
    || host === 'metadata.google.internal'
  ) {
    return true;
  }
  // Reject IPv6 literals (including IPv4-mapped ::ffff:)
  if (host.includes(':')) return true;
  // Reject pure numeric / hex / octal IPv4 forms
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b, c] = [Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3])];
    if (a > 255 || b > 255 || c > 255 || Number(ipv4[4]) > 255) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
  }
  return false;
}

/**
 * Strict public HTTPS validation for interactive embed URLs.
 * Rejects non-https, credentials, whitespace/backslashes/control chars,
 * Polyphonic/Commons self-origins, localhost/.local/.internal/single-label/trailing-dot
 * hosts, IPv6 literals, and private/loopback/reserved IPv4 hosts.
 */
export function safePublicEmbedHttpsUrl(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (
    !trimmed
    || trimmed.length > MAX_EXTERNAL_URL_LENGTH
    || hasControlChars(trimmed)
    || /\s/.test(trimmed)
    || trimmed.includes('\\')
  ) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return undefined;
    // Also inspect raw authority host before WHATWG canonicalization strips trailing dots or hex/octal quirks.
    const rawAuthority = trimmed.slice('https://'.length).split(/[/?#]/, 1)[0] ?? '';
    const rawHost = rawAuthority.replace(/:\d+$/, '');
    if (isBlockedPublicEmbedHost(rawHost) || isBlockedPublicEmbedHost(parsed.hostname)) {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

/**
 * Safely navigates a pre-opened blank tab/popup to a validated URL while
 * severing `opener` and suppressing `Referer` leakage via a meta tag.
 */
export function navigateDetachedPopup(popup: Window, safeUrl: string): void {
  try {
    popup.opener = null;
  } catch {
    /* ignore */
  }
  try {
    const doc = popup.document;
    if (doc && doc.head && !doc.querySelector('meta[name="referrer"]')) {
      const meta = doc.createElement('meta');
      meta.name = 'referrer';
      meta.content = 'no-referrer';
      doc.head.appendChild(meta);
    }
  } catch {
    /* popup may already be cross-origin */
  }
  popup.location.replace(safeUrl);
}
