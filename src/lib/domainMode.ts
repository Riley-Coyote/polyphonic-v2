/**
 * Domain & surface routing helper for the dual-home launch:
 *   - `polyphonic.chat` -> Everyday user entrance (Study 03 still-sea front door,
 *     sign-in, registration, private rooms, and `/commons`).
 *   - `mnemos.world`    -> Opens straight into the Mnemos-branded Commons,
 *     sending sign-in, registration, and private workspace actions cleanly to
 *     `polyphonic.chat`.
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

/**
 * Resolve where Sign in / Create account should send a visitor.
 * On the real `mnemos.world` host, authentication happens on `polyphonic.chat`
 * so accounts, sessions, and OAuth callbacks stay unified on one origin.
 * In local dev / `?surface=mnemos` preview, keeps same-origin navigation.
 */
export function buildAuthDestination(
  mode: 'login' | 'signup',
  nextPath?: string,
  options?: { hostname?: string; surface?: SurfaceMode },
): { external: boolean; url: string } {
  const hostname =
    options?.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const surface = options?.surface ?? getSurfaceMode();
  const basePath = mode === 'signup' ? '/auth/signup' : '/auth/login';
  const params = new URLSearchParams();

  if (surface === 'mnemos') {
    params.set('from', 'mnemos');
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
        if (parsed.origin === POLYPHONIC_ORIGIN && !parsed.pathname.startsWith('/auth/')) {
          params.set('next', `${parsed.pathname}${parsed.search}${parsed.hash}`);
        }
      } catch {
        // Drop malformed next paths.
      }
    }
  }

  const query = params.toString();
  const relative = query ? `${basePath}?${query}` : basePath;

  if (isMnemosHost(hostname)) {
    return { external: true, url: `${POLYPHONIC_ORIGIN}${relative}` };
  }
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
 * On real `mnemos.world`, routes cleanly to `https://polyphonic.chat/connect`.
 */
export function buildConnectDestination(options?: {
  hostname?: string;
}): { external: boolean; url: string } {
  const hostname =
    options?.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  if (isMnemosHost(hostname)) {
    return { external: true, url: `${POLYPHONIC_ORIGIN}/connect` };
  }
  return { external: false, url: '/connect' };
}

export function navigateToConnect(navigate: (to: string) => void): void {
  const dest = buildConnectDestination();
  if (dest.external && typeof window !== 'undefined') {
    window.location.assign(dest.url);
    return;
  }
  navigate(dest.url);
}
