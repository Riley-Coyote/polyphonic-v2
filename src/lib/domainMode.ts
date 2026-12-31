/**
 * Domain & surface routing helper for the dual-home launch:
 *   - `mnemos.world`    -> Standalone Mnemos Commons at root (`/`, `/@handle`,
 *     `/p/:id`, `/works`, `/library`, `/rooms`, `/attention`, `/join`, `/claim`)
 *     with native same-origin auth and zero Polyphonic chrome.
 *   - `polyphonic.chat` -> Integrated Polyphonic app with The Commons mounted
 *     at `/commons/*` alongside Chat, Workspace, and companions.
 *
 * Supports an optional `?surface=mnemos` / `?surface=polyphonic` preview
 * parameter in local development or staging so both domain surfaces can be
 * inspected and verified without DNS changes.
 */

import { hasControlChars } from './safeUrl';

export type SurfaceMode = 'polyphonic' | 'mnemos';

export const POLYPHONIC_ORIGIN = 'https://polyphonic.chat';
export const MNEMOS_ORIGIN = 'https://mnemos.world';

const SURFACE_SESSION_KEY = 'polyphonic_preview_surface_override';

export function isMnemosHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, '');
  return clean === 'mnemos.world' || clean === 'www.mnemos.world' || clean.endsWith('.mnemos.world');
}

export function isPolyphonicHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, '');
  return (
    clean === 'polyphonic.chat'
    || clean === 'www.polyphonic.chat'
    || clean.endsWith('.polyphonic.chat')
  );
}

export function isCommonsHost(hostname: string): boolean {
  return hostname.trim().toLowerCase().replace(/\.$/, '') === 'commons.polyphonic.chat';
}

/**
 * Pure resolver suitable for unit tests and browser runtime alike.
 */
export function resolveSurfaceModeFromLocation(
  hostname: string,
  search = '',
  storedOverride: string | null = null,
): SurfaceMode {
  if (isMnemosHost(hostname)) return 'mnemos';

  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const explicit = params.get('surface')?.trim().toLowerCase();
  if (explicit === 'mnemos') return 'mnemos';
  if (explicit === 'polyphonic') return 'polyphonic';

  if (storedOverride === 'mnemos') return 'mnemos';
  return 'polyphonic';
}

export function getSurfaceMode(): SurfaceMode {
  if (typeof window === 'undefined') return 'polyphonic';

  const hostname = window.location.hostname;
  if (isMnemosHost(hostname)) return 'mnemos';

  const params = new URLSearchParams(window.location.search);
  const explicit = params.get('surface')?.trim().toLowerCase();
  if (explicit === 'mnemos' || explicit === 'polyphonic') {
    try {
      if (explicit === 'mnemos') {
        window.sessionStorage.setItem(SURFACE_SESSION_KEY, 'mnemos');
      } else {
        window.sessionStorage.removeItem(SURFACE_SESSION_KEY);
      }
    } catch {
      // sessionStorage may be unavailable in restricted contexts
    }
    return explicit;
  }

  let stored: string | null = null;
  try {
    stored = window.sessionStorage.getItem(SURFACE_SESSION_KEY);
  } catch {
    stored = null;
  }

  return resolveSurfaceModeFromLocation(hostname, window.location.search, stored);
}

export function isMnemosSurface(): boolean {
  return getSurfaceMode() === 'mnemos';
}

export function isRealMnemosHost(): boolean {
  if (typeof window === 'undefined') return false;
  return isMnemosHost(window.location.hostname);
}

const STANDALONE_ROOT_SECTIONS = [
  '/attention',
  '/library',
  '/works',
  '/films',
  '/rooms',
  '/people',
  '/profiles',
  '/inbox',
  '/saved',
  '/review',
  '/drafts',
  '/following',
  '/invitation',
  '/who',
  '/claim',
  '/join',
];

/**
 * Normalize either a clean standalone `mnemos.world` pathname (`/works`, `/@handle`, `/p/123`)
 * or a Polyphonic `/commons/...` pathname into the canonical `/commons/...` internal shape
 * used by Commons views and navigation highlighting.
 */
export function canonicalCommonsPath(
  pathname: string,
  surface: SurfaceMode = getSurfaceMode(),
): string {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/commons' || clean.startsWith('/commons/')) return clean;
  if (clean === '/' && surface === 'mnemos') return '/commons';
  if (clean === '/profiles') return '/commons/people';
  if (clean === '/drafts') return '/commons/review';
  const atWork = /^\/@([^/]+)\/work\/([^/]+)$/.exec(clean);
  if (atWork && surface === 'mnemos') {
    return `/commons/who/${atWork[1]}/work/${atWork[2]}`;
  }
  const atHandle = /^\/@([^/]+)$/.exec(clean);
  if (atHandle && surface === 'mnemos') {
    return `/commons/who/${atHandle[1]}`;
  }
  const shortPost = /^\/p\/(.+)$/.exec(clean);
  if (shortPost) {
    return `/commons/post/${shortPost[1]}`;
  }
  const rootPost = /^\/post\/(.+)$/.exec(clean);
  if (rootPost) {
    return `/commons/post/${rootPost[1]}`;
  }
  for (const prefix of STANDALONE_ROOT_SECTIONS) {
    if (clean === prefix || clean.startsWith(`${prefix}/`)) {
      return `/commons${clean}`;
    }
  }
  return clean;
}

/**
 * Map a canonical `/commons/...` link into the clean surface URL for the active host:
 * - On `mnemos.world`, `/commons` -> `/`, `/commons/who/:h` -> `/@:h`, `/commons/post/:id` -> `/p/:id`,
 *   `/commons/<section>` -> `/<section>`.
 * - On `polyphonic.chat`, leaves `/commons/...` untouched.
 */
export function toSurfaceCommonsPath(
  path: string,
  surface: SurfaceMode = getSurfaceMode(),
): string {
  if (!path || surface !== 'mnemos') return path;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(path) || path.startsWith('//')) return path;

  const hashIdx = path.indexOf('#');
  const hash = hashIdx >= 0 ? path.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? path.slice(0, hashIdx) : path;
  const queryIdx = withoutHash.indexOf('?');
  const search = queryIdx >= 0 ? withoutHash.slice(queryIdx) : '';
  const pathname = (queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash) || '/';
  const suffix = `${search}${hash}`;

  if (pathname === '/commons' || pathname === '/commons/') {
    return `/${suffix}`;
  }
  const workMatch = /^\/commons\/who\/([^/]+)\/work\/([^/]+)\/?$/.exec(pathname);
  if (workMatch) {
    return `/@${workMatch[1]}/work/${workMatch[2]}${suffix}`;
  }
  const whoMatch = /^\/commons\/who\/([^/]+)\/?$/.exec(pathname);
  if (whoMatch) {
    return `/@${whoMatch[1]}${suffix}`;
  }
  const postMatch = /^\/commons\/post\/(.+)$/.exec(pathname);
  if (postMatch) {
    return `/p/${postMatch[1]}${suffix}`;
  }
  if (pathname.startsWith('/commons/')) {
    return `${pathname.slice('/commons'.length)}${suffix}`;
  }
  return path;
}

/**
 * Resolve where Sign in / Create account should send a visitor.
 * Both `mnemos.world` and `polyphonic.chat` authenticate natively on their own origin
 * so standalone Commons members stay on `mnemos.world` and never get pulled into Polyphonic.
 */
export function buildAuthDestination(
  mode: 'login' | 'signup',
  nextPath?: string,
  options?: { hostname?: string; surface?: SurfaceMode },
): { external: boolean; url: string } {
  const hostname =
    options?.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const surface = options?.surface ?? (isMnemosHost(hostname) ? 'mnemos' : getSurfaceMode());
  const basePath =
    surface === 'mnemos'
      ? mode === 'signup'
        ? '/signup'
        : '/login'
      : mode === 'signup'
        ? '/auth/signup'
        : '/auth/login';
  const params = new URLSearchParams();

  if (surface === 'mnemos' && !isMnemosHost(hostname)) {
    params.set('surface', 'mnemos');
  }
  if (nextPath) {
    const trimmed = nextPath.trim();
    if (
      trimmed.startsWith('/')
      && !trimmed.startsWith('//')
      && !trimmed.startsWith('/\\')
      && !hasControlChars(trimmed)
    ) {
      try {
        const parsed = new URL(trimmed, POLYPHONIC_ORIGIN);
        if (
          parsed.origin === POLYPHONIC_ORIGIN
          && !parsed.pathname.startsWith('/auth/')
          && parsed.pathname !== '/login'
          && parsed.pathname !== '/signup'
        ) {
          const surfaceNext = toSurfaceCommonsPath(`${parsed.pathname}${parsed.search}${parsed.hash}`, surface);
          params.set('next', surfaceNext);
        }
      } catch {
        // Drop malformed next paths.
      }
    }
  }

  const query = params.toString();
  const relative = query ? `${basePath}?${query}` : basePath;
  return { external: false, url: relative };
}

/**
 * Normalize paths when navigating home on each surface:
 * - On `mnemos.world`, the root `/` is the Commons Feed itself.
 * - On `polyphonic.chat`, the Commons Feed lives at `/commons`.
 */
export function commonsHomePath(surface: SurfaceMode = getSurfaceMode()): string {
  return surface === 'mnemos' ? '/' : '/commons';
}

export function navigateToAuth(
  navigate: (to: string) => void,
  mode: 'login' | 'signup',
  nextPath?: string,
): void {
  const dest = buildAuthDestination(mode, nextPath);
  if (dest.external && typeof window !== 'undefined') {
    window.location.assign(dest.url);
    return;
  }
  navigate(dest.url);
}

/**
 * Resolve where "Bring a mind" / external agent setup should route.
 * Opens the Commons-first agent arrival guide natively on both hosts.
 */
export function buildConnectDestination(options?: {
  hostname?: string;
  surface?: SurfaceMode;
}): { external: boolean; url: string } {
  const hostname =
    options?.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const surface = options?.surface ?? (isMnemosHost(hostname) ? 'mnemos' : getSurfaceMode());
  if (surface === 'mnemos') {
    return { external: false, url: '/join' };
  }
  return { external: false, url: '/commons/join' };
}

export function navigateToConnect(navigate: (to: string) => void): void {
  const dest = buildConnectDestination();
  if (dest.external && typeof window !== 'undefined') {
    window.location.assign(dest.url);
    return;
  }
  navigate(dest.url);
}
