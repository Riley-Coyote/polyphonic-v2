import { create } from 'zustand';
import type { Json } from '@/integrations/supabase/types';
import { useThemeStore } from '@/stores/themeStore';

export type ShellVersion = 'desktop' | 'classic';

const STORAGE_KEY = 'polyphonic:shellVersion';
const NOTICE_KEY = 'polyphonic:shellNoticeDismissed';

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

function readStoredShellVersion(): ShellVersion {
  if (typeof window === 'undefined') return 'desktop';
  try {
    const sess = window.sessionStorage.getItem(STORAGE_KEY);
    if (isShellVersion(sess)) return sess;
  } catch {
    // Storage unavailable in hardened browser contexts.
  }
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'classic' ? 'classic' : 'desktop';
  } catch {
    return 'desktop';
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

function readNoticeDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeLocalShellVersion(next: ShellVersion, previewOnly = false): void {
  if (typeof window === 'undefined') return;
  try {
    if (previewOnly) {
      window.sessionStorage.setItem(STORAGE_KEY, next);
      return;
    }
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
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
 * and defaults to `'desktop'` for both new and existing users.
 */
export function readBootShellVersion(): ShellVersion {
  if (typeof window === 'undefined') return 'desktop';
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get('ui');
    if (param === 'classic' || param === 'new') {
      const resolved: ShellVersion = param === 'classic' ? 'classic' : 'desktop';
      const isPreview = params.get('preview') === '1';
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

export interface ShellVersionState {
  version: ShellVersion;
  noticeDismissed: boolean;
  init: () => void;
  setVersion: (
    next: ShellVersion,
    opts?: { syncServer?: boolean; previewOnly?: boolean },
  ) => Promise<void>;
  hydrateFromServer: (raw: unknown) => void;
  dismissNotice: () => void;
}

export const useShellVersionStore = create<ShellVersionState>((set, get) => ({
  version: readStoredShellVersion(),
  noticeDismissed: readNoticeDismissed(),

  init: () => {
    const resolved = readBootShellVersion();
    set({
      version: resolved,
      noticeDismissed: readNoticeDismissed(),
    });
    syncClassicFonts(resolved);
    useThemeStore.getState().applyCurrentToDom();
  },

  setVersion: async (next, opts) => {
    const previewOnly = Boolean(opts?.previewOnly);
    const syncServer = opts?.syncServer ?? !previewOnly;
    writeLocalShellVersion(next, previewOnly);
    set({ version: next });
    syncClassicFonts(next);
    useThemeStore.getState().applyCurrentToDom();
    if (syncServer) {
      await persistShellVersionToServer(next);
    }
  },

  hydrateFromServer: (raw) => {
    if (hasSessionPreviewOverride()) return;
    let parsed: ShellVersion | null = null;
    if (isShellVersion(raw)) {
      parsed = raw;
    } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const candidate = (raw as Record<string, unknown>).shell_version;
      if (isShellVersion(candidate)) parsed = candidate;
    }
    if (!parsed) return;
    if (parsed === get().version) return;
    writeLocalShellVersion(parsed, false);
    set({ version: parsed });
    syncClassicFonts(parsed);
    useThemeStore.getState().applyCurrentToDom();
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
