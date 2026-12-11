import { create } from 'zustand';
import type { Json } from '@/integrations/supabase/types';
import { useThemeStore } from '@/stores/themeStore';

export type ShellVersion = 'desktop' | 'classic';

const STORAGE_KEY = 'polyphonic:shellVersion';
const STORAGE_USER_KEY = 'polyphonic:shellVersionUser';
const NOTICE_KEY = 'polyphonic:shellNoticeDismissed';
const SUPABASE_AUTH_KEY_RE = /^sb-[a-z0-9]+-auth-token$/i;

/**
 * Accounts created before this instant remain on Classic by default until they
 * opt into the new shell via the quiet floating prompt (or Settings / Rail).
 * Signed-out visitors and accounts created at or after this instant receive the
 * new Polyphonic front door and desktop shell automatically.
 */
export const NEW_SHELL_ROLLOUT_AT = '2026-12-11T14:50:00Z';
const ROLLOUT_MS = Date.parse(NEW_SHELL_ROLLOUT_AT);

/** Tracks an explicit `?ui=classic|new` query override read during this page load. */
let bootParamChoice: ShellVersion | null = null;
/** Prevents repeating the background default write for the same new account. */
let autoPersistedNewUserId: string | null = null;

const CLASSIC_FONT_SHEETS: ReadonlyArray<{ id: string; href: string }> = [
  {
    id: 'switzer',
    href: 'https://api.fontshare.com/v2/css?f[]=switzer@300,400,500,600,700&display=swap',
  },
  {
    id: 'instrument-serif',
    href: 'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&display=swap',
  },
];

function isShellVersion(value: unknown): value is ShellVersion {
  return value === 'desktop' || value === 'classic';
}

function parseShellVersion(raw: unknown): ShellVersion | null {
  if (isShellVersion(raw)) return raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const candidate = (raw as Record<string, unknown>).shell_version;
    if (isShellVersion(candidate)) return candidate;
  }
  return null;
}

function readRawLocalShellVersion(): ShellVersion | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return isShellVersion(raw) ? raw : null;
  } catch {
    return null;
  }
}

function readLocalStoredUser(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(STORAGE_USER_KEY);
  } catch {
    return null;
  }
}

function hasSessionPreviewOverride(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return isShellVersion(window.sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

function hasPersistedPreRolloutSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !SUPABASE_AUTH_KEY_RE.test(key)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as {
        access_token?: unknown;
        user?: { is_anonymous?: unknown; created_at?: unknown };
        currentSession?: {
          access_token?: unknown;
          user?: { is_anonymous?: unknown; created_at?: unknown };
        };
      } | null;
      const session = parsed?.currentSession ?? parsed;
      if (!session?.access_token) continue;
      if (session.user?.is_anonymous === true) continue;
      const createdAt = typeof session.user?.created_at === 'string' ? session.user.created_at : null;
      const createdMs = createdAt ? Date.parse(createdAt) : Number.NaN;
      if (!Number.isFinite(createdMs) || createdMs < ROLLOUT_MS) {
        return true;
      }
    }
  } catch {
    // Ignore storage / JSON parsing errors.
  }
  return false;
}

/**
 * Returns true when an authenticated account predates the new-shell rollout
 * and should remain on Classic until they explicitly choose to switch.
 */
export function isExistingAccountForRollout(opts: {
  userCreatedAt?: string | null;
  onboardingCompletedAt?: string | null;
  threadCount?: number;
  isAnonymous?: boolean;
}): boolean {
  if (opts.isAnonymous) return false;
  if (opts.userCreatedAt) {
    const createdMs = Date.parse(opts.userCreatedAt);
    if (Number.isFinite(createdMs)) {
      return createdMs < ROLLOUT_MS;
    }
  }
  return Boolean(opts.onboardingCompletedAt) || (opts.threadCount ?? 0) > 0;
}

/**
 * Returns true when this browser already holds a deliberate layout choice for
 * the given user (via query override, session preview, or saved selection).
 */
export function hasExplicitChoiceForUser(userId?: string | null): boolean {
  if (hasSessionPreviewOverride() || bootParamChoice !== null) return true;
  if (readRawLocalShellVersion() === null) return false;
  const storedUser = readLocalStoredUser();
  if (!userId || !storedUser) return true;
  return storedUser === userId;
}

function readStoredShellVersion(): ShellVersion {
  if (typeof window === 'undefined') return 'desktop';
  try {
    const sess = window.sessionStorage.getItem(STORAGE_KEY);
    if (isShellVersion(sess)) return sess;
  } catch {
    // Storage unavailable in hardened browser contexts.
  }
  const local = readRawLocalShellVersion();
  if (local) return local;
  return hasPersistedPreRolloutSession() ? 'classic' : 'desktop';
}

function readNoticeDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeLocalShellVersion(next: ShellVersion, previewOnly = false, userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (previewOnly) {
      window.sessionStorage.setItem(STORAGE_KEY, next);
      return;
    }
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.localStorage.setItem(STORAGE_KEY, next);
    if (userId) {
      window.localStorage.setItem(STORAGE_USER_KEY, userId);
    }
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

function applyVersionDom(next: ShellVersion): void {
  syncClassicFonts(next);
  useThemeStore.getState().applyCurrentToDom();
}

function syncClassicFonts(version: ShellVersion): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (version === 'classic') {
    for (const sheet of CLASSIC_FONT_SHEETS) {
      const existing = document.head.querySelector<HTMLLinkElement>(
        `link[data-classic-fonts="${sheet.id}"]`,
      );
      if (existing) continue;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = sheet.href;
      link.setAttribute('data-classic-fonts', sheet.id);
      document.head.appendChild(link);
    }
    return;
  }
  document.head.querySelectorAll('link[data-classic-fonts]').forEach((node) => {
    node.remove();
  });
}

async function persistShellVersionToServer(next: ShellVersion): Promise<void> {
  try {
    const { supabase } = await import('@/integrations/supabase/client');
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    try {
      window.localStorage.setItem(STORAGE_USER_KEY, user.id);
    } catch {
      // Ignore storage quota / privacy mode errors.
    }

    const { data: existing, error: readErr } = await supabase
      .from('user_settings')
      .select('onboarding_preferences')
      .eq('user_id', user.id)
      .maybeSingle();

    if (readErr) return;

    const existingPrefs = existing?.onboarding_preferences;
    const base: Record<string, unknown> =
      existingPrefs && typeof existingPrefs === 'object' && !Array.isArray(existingPrefs)
        ? { ...(existingPrefs as Record<string, unknown>) }
        : {};
    const merged = { ...base, shell_version: next } as NonNullable<Json>;

    if (existing) {
      await supabase
        .from('user_settings')
        .update({ onboarding_preferences: merged })
        .eq('user_id', user.id);
    } else {
      await supabase
        .from('user_settings')
        .upsert(
          { user_id: user.id, onboarding_preferences: merged },
          { onConflict: 'user_id' },
        );
    }
  } catch {
    // Silent no-op when unauthenticated or offline; localStorage holds the choice.
  }
}

/**
 * Synchronously determines the active shell version at boot.
 * Supports `?ui=classic|new` (writes `sessionStorage` when `?preview=1`, else
 * `localStorage['polyphonic:shellVersion']`), strips `ui` via `replaceState`,
 * defaults signed-out visitors and post-rollout accounts to `'desktop'`, and
 * boots persisted pre-rollout signed-in sessions straight into `'classic'` with
 * zero flash of the new shell until they opt in.
 */
export function readBootShellVersion(): ShellVersion {
  bootParamChoice = null;
  if (typeof window === 'undefined') return 'desktop';
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get('ui');
    if (param === 'classic' || param === 'new') {
      const resolved: ShellVersion = param === 'classic' ? 'classic' : 'desktop';
      const isPreview = params.get('preview') === '1';
      bootParamChoice = resolved;
      writeLocalShellVersion(resolved, isPreview);
      params.delete('ui');
      const query = params.toString();
      const clean = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
      try {
        window.history.replaceState(window.history.state, '', clean);
      } catch {
        // Ignore restricted history contexts.
      }
      return resolved;
    }
  } catch {
    // Fall through to stored preference.
  }
  return readStoredShellVersion();
}

export interface ResolveShellForUserOptions {
  userId: string;
  rawPrefs: unknown;
  settingsLoaded?: boolean;
  userCreatedAt?: string | null;
  onboardingCompletedAt?: string | null;
  threadCount?: number;
  isAnonymous?: boolean;
}

export interface ShellVersionState {
  version: ShellVersion;
  hasExplicitChoice: boolean;
  serverHydratedForUserId: string | null;
  noticeDismissed: boolean;
  init: () => void;
  setVersion: (
    next: ShellVersion,
    opts?: { syncServer?: boolean; previewOnly?: boolean; userId?: string | null },
  ) => Promise<void>;
  hydrateFromServer: (raw: unknown) => void;
  resolveForUser: (opts: ResolveShellForUserOptions) => void;
  resetForSignedOut: () => void;
  dismissNotice: () => void;
}

export const useShellVersionStore = create<ShellVersionState>((set, get) => ({
  version: readStoredShellVersion(),
  hasExplicitChoice: hasExplicitChoiceForUser(),
  serverHydratedForUserId: null,
  noticeDismissed: readNoticeDismissed(),

  init: () => {
    const resolved = readBootShellVersion();
    set({
      version: resolved,
      hasExplicitChoice: hasExplicitChoiceForUser(),
      noticeDismissed: readNoticeDismissed(),
    });
    applyVersionDom(resolved);
  },

  setVersion: async (next, opts) => {
    const previewOnly = Boolean(opts?.previewOnly);
    const syncServer = opts?.syncServer ?? !previewOnly;
    writeLocalShellVersion(next, previewOnly, opts?.userId);
    set({ version: next, hasExplicitChoice: true });
    applyVersionDom(next);
    if (syncServer) {
      await persistShellVersionToServer(next);
    }
  },

  hydrateFromServer: (raw) => {
    if (hasSessionPreviewOverride()) return;
    const parsed = parseShellVersion(raw);
    if (!parsed) return;
    const sameVersion = parsed === get().version;
    writeLocalShellVersion(parsed, false);
    set({ version: parsed, hasExplicitChoice: true });
    if (!sameVersion) {
      applyVersionDom(parsed);
    }
  },

  resolveForUser: (opts) => {
    if (hasSessionPreviewOverride()) {
      set({ hasExplicitChoice: true, serverHydratedForUserId: opts.userId });
      return;
    }

    const fromServer = parseShellVersion(opts.rawPrefs);
    if (fromServer) {
      writeLocalShellVersion(fromServer, false, opts.userId);
      set({
        version: fromServer,
        hasExplicitChoice: true,
        serverHydratedForUserId: opts.userId,
      });
      applyVersionDom(fromServer);
      return;
    }

    if (bootParamChoice) {
      const chosen = bootParamChoice;
      writeLocalShellVersion(chosen, false, opts.userId);
      set({
        version: chosen,
        hasExplicitChoice: true,
        serverHydratedForUserId: opts.userId,
      });
      applyVersionDom(chosen);
      return;
    }

    const local = readRawLocalShellVersion();
    const storedUser = readLocalStoredUser();
    if (local && storedUser === opts.userId) {
      set({
        version: local,
        hasExplicitChoice: true,
        serverHydratedForUserId: opts.userId,
      });
      applyVersionDom(local);
      return;
    }

    if (isExistingAccountForRollout(opts)) {
      // Hold undecided pre-rollout accounts safely on Classic in memory so the
      // quiet opt-in prompt renders until they explicitly pick a design.
      set({
        version: 'classic',
        hasExplicitChoice: false,
        serverHydratedForUserId: opts.userId,
      });
      applyVersionDom('classic');
      return;
    }

    set({
      version: 'desktop',
      hasExplicitChoice: false,
      serverHydratedForUserId: opts.userId,
    });
    applyVersionDom('desktop');
    if (opts.settingsLoaded && !opts.isAnonymous && autoPersistedNewUserId !== opts.userId) {
      autoPersistedNewUserId = opts.userId;
      writeLocalShellVersion('desktop', false, opts.userId);
      void persistShellVersionToServer('desktop');
    }
  },

  resetForSignedOut: () => {
    autoPersistedNewUserId = null;
    if (hasSessionPreviewOverride()) {
      set({ serverHydratedForUserId: null });
      return;
    }
    const local = readRawLocalShellVersion();
    const next: ShellVersion = local ?? 'desktop';
    set({
      version: next,
      hasExplicitChoice: local !== null,
      serverHydratedForUserId: null,
    });
    applyVersionDom(next);
  },

  dismissNotice: () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(NOTICE_KEY, '1');
      } catch {
        // Ignore storage errors.
      }
    }
    set({ noticeDismissed: true });
  },
}));
