import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  onboardingPrefs: { intent: 'companion', comfort: 'medium', expectations: ['memory'] } as Record<string, unknown> | null,
  upsertCalls: [] as Array<{ payload: unknown; opts?: unknown }>,
  updateCalls: [] as Array<unknown>,
  counts: {
    psychological_profile: 0,
    chat_imports: 0,
    memories: 0,
    engrams: 0,
    beliefs: 0,
  } as Record<string, number>,
  throwTables: new Set<string>(),
  errorTables: new Set<string>(),
  selectCalls: [] as Array<{ table: string; columns: string; opts?: unknown; limit?: number }>,
}));

function makeCountBuilder(table: string, record: { table: string; columns: string; opts?: unknown; limit?: number }) {
  const resolveResult = () => {
    if (mockState.throwTables.has(table)) {
      return Promise.reject(new Error(`boom:${table}`));
    }
    if (mockState.errorTables.has(table)) {
      return Promise.resolve({ count: null, data: null, error: { message: `err:${table}` } });
    }
    const rawCount = mockState.counts[table] ?? 0;
    const capped = typeof record.limit === 'number' ? Math.min(rawCount, record.limit) : rawCount;
    const rows = Array.from({ length: capped }, (_, i) => ({ id: `${table}-${i}` }));
    return Promise.resolve({ count: rawCount, data: rows, error: null });
  };
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  builder.eq = chain;
  builder.neq = chain;
  builder.is = chain;
  builder.not = chain;
  builder.limit = (n: number) => {
    record.limit = n;
    return builder;
  };
  builder.maybeSingle = () => {
    if (mockState.throwTables.has(table)) {
      return Promise.reject(new Error(`boom:${table}`));
    }
    if (mockState.errorTables.has(table)) {
      return Promise.resolve({ data: null, error: { message: `err:${table}` } });
    }
    if (table === 'user_settings') {
      return Promise.resolve({
        data: mockState.onboardingPrefs === null ? null : { onboarding_preferences: mockState.onboardingPrefs },
        error: null,
      });
    }
    return Promise.resolve({ data: null, error: null });
  };
  builder.then = (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
    resolveResult().then(onFulfilled, onRejected);
  return builder;
}

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getUser: () => Promise.resolve({ data: { user: mockState.user } }),
    },
    from: (table: string) => ({
      select: (columns: string, opts?: unknown) => {
        const record: { table: string; columns: string; opts?: unknown; limit?: number } = { table, columns, opts };
        mockState.selectCalls.push(record);
        return makeCountBuilder(table, record);
      },
      update: (payload: unknown) => {
        mockState.updateCalls.push(payload);
        return {
          eq: () => Promise.resolve({ data: null, error: null }),
        };
      },
      upsert: (payload: unknown, opts?: unknown) => {
        mockState.upsertCalls.push({ payload, opts });
        return Promise.resolve({ data: null, error: null });
      },
    }),
  },
}));

import {
  hasExplicitChoiceForUser,
  isExistingAccountForRollout,
  NEW_SHELL_ROLLOUT_AT,
  readBootShellVersion,
  useShellVersionStore,
} from '@/stores/shellVersionStore';
import { useThemeStore } from '@/stores/themeStore';
import {
  evaluatePortraitGate,
  PORTRAIT_BELIEF_TARGET,
  PORTRAIT_ENGRAM_TARGET,
  PORTRAIT_MEMORY_TARGET,
  usePortraitGateStore,
} from '@/stores/portraitGateStore';
import { buildQuickActions, buildResults } from '@/lib/paletteSearch';
import { getGuideNavTargets, sanitizeGuideAction, targetsForPath } from '@/lib/lucaGuide';
import { useThreadStore } from '@/stores/threadStore';
import { useMemoryStore } from '@/stores/memoryStore';

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('shellVersionStore & Classic/Desktop DOM isolation', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/chat');
    document.head.querySelectorAll('link[data-classic-fonts]').forEach((el) => el.remove());
    document.documentElement.className = '';
    document.documentElement.removeAttribute('style');
    for (const attr of [
      'data-shell',
      'data-luca-shell',
      'data-luca-frame',
      'data-luca-frame-glass',
      'data-luca-backdrop',
      'data-luca-theme',
    ]) {
      document.documentElement.removeAttribute(attr);
    }
    mockState.user = { id: 'user-1' };
    mockState.onboardingPrefs = { intent: 'companion', comfort: 'medium', expectations: ['memory'] };
    mockState.upsertCalls = [];
    mockState.updateCalls = [];
    mockState.selectCalls = [];
    mockState.throwTables.clear();
    mockState.errorTables.clear();
    useShellVersionStore.setState({
      version: 'desktop',
      hasExplicitChoice: false,
      serverHydratedForUserId: null,
      noticeDismissed: false,
    });
    readBootShellVersion();
    useThemeStore.setState({
      mode: 'dark',
      darkPalette: 'vitesse-black',
      lightPalette: 'paper',
      emptyCenterpiece: 'orb',
      emptyStageBg: 'liquid',
      resolvedDark: true,
      activePaletteId: 'vitesse-black',
    });
  });

  it('defaults to desktop for signed-out visitors, anonymous guests, and post-rollout sessions', () => {
    expect(readBootShellVersion()).toBe('desktop');

    const postRollout = new Date(Date.parse(NEW_SHELL_ROLLOUT_AT) + 60_000).toISOString();
    localStorage.setItem(
      'sb-kknchdnrujzheulqzowv-auth-token',
      JSON.stringify({ access_token: 'tok', user: { id: 'new-1', created_at: postRollout } }),
    );
    expect(readBootShellVersion()).toBe('desktop');

    localStorage.setItem(
      'sb-kknchdnrujzheulqzowv-auth-token',
      JSON.stringify({ access_token: 'tok', user: { id: 'anon-1', is_anonymous: true, created_at: '2026-01-01T00:00:00Z' } }),
    );
    expect(readBootShellVersion()).toBe('desktop');
  });

  it('boots persisted pre-rollout signed-in sessions straight into Classic without locking an explicit choice', () => {
    localStorage.setItem(
      'sb-kknchdnrujzheulqzowv-auth-token',
      JSON.stringify({ access_token: 'tok', user: { id: 'old-1', created_at: '2026-10-15T12:00:00Z' } }),
    );
    useShellVersionStore.getState().init();
    expect(useShellVersionStore.getState().version).toBe('classic');
    expect(useShellVersionStore.getState().hasExplicitChoice).toBe(false);
    expect(document.documentElement.getAttribute('data-shell')).toBe('classic');
    expect(document.documentElement.hasAttribute('data-luca-shell')).toBe(false);
    expect(localStorage.getItem('polyphonic:shellVersion')).toBeNull();
  });

  it('keeps undecided pre-rollout users on Classic on fresh or shared browsers and persists explicit opt-in or opt-out', async () => {
    mockState.user = { id: 'old-user' };
    // Another user previously picked desktop on this shared browser.
    localStorage.setItem('polyphonic:shellVersion', 'desktop');
    localStorage.setItem('polyphonic:shellVersionUser', 'other-user');
    expect(hasExplicitChoiceForUser('old-user')).toBe(false);

    useShellVersionStore.getState().resolveForUser({
      userId: 'old-user',
      rawPrefs: { intent: 'companion' },
      settingsLoaded: true,
      userCreatedAt: '2026-09-01T00:00:00Z',
    });
    expect(useShellVersionStore.getState().version).toBe('classic');
    expect(useShellVersionStore.getState().hasExplicitChoice).toBe(false);
    expect(useShellVersionStore.getState().serverHydratedForUserId).toBe('old-user');
    expect(document.documentElement.getAttribute('data-shell')).toBe('classic');

    // Explicit opt-in switches immediately and syncs to account settings.
    await useShellVersionStore.getState().setVersion('desktop', { userId: 'old-user' });
    expect(useShellVersionStore.getState().version).toBe('desktop');
    expect(useShellVersionStore.getState().hasExplicitChoice).toBe(true);
    expect(localStorage.getItem('polyphonic:shellVersion')).toBe('desktop');
    expect(localStorage.getItem('polyphonic:shellVersionUser')).toBe('old-user');
    expect(mockState.updateCalls.length + mockState.upsertCalls.length).toBe(1);

    // Server-saved choice hides the prompt on another device.
    localStorage.clear();
    useShellVersionStore.setState({ version: 'classic', hasExplicitChoice: false, serverHydratedForUserId: null });
    useShellVersionStore.getState().resolveForUser({
      userId: 'old-user',
      rawPrefs: { shell_version: 'classic' },
      settingsLoaded: true,
      userCreatedAt: '2026-09-01T00:00:00Z',
    });
    expect(useShellVersionStore.getState().version).toBe('classic');
    expect(useShellVersionStore.getState().hasExplicitChoice).toBe(true);
  });

  it('keeps brand-new post-rollout accounts on desktop and persists their default once settings load', async () => {
    const postRollout = new Date(Date.parse(NEW_SHELL_ROLLOUT_AT) + 120_000).toISOString();
    useShellVersionStore.getState().resolveForUser({
      userId: 'brand-new-user',
      rawPrefs: {},
      settingsLoaded: true,
      userCreatedAt: postRollout,
    });
    expect(useShellVersionStore.getState().version).toBe('desktop');
    expect(useShellVersionStore.getState().serverHydratedForUserId).toBe('brand-new-user');
    await Promise.resolve();
    expect(localStorage.getItem('polyphonic:shellVersion')).toBe('desktop');
    expect(localStorage.getItem('polyphonic:shellVersionUser')).toBe('brand-new-user');
  });

  it('honors ?ui=new for pre-rollout accounts and restores desktop when an undecided Classic user signs out', () => {
    window.history.replaceState(null, '', '/chat?ui=new');
    useShellVersionStore.getState().init();
    useShellVersionStore.getState().resolveForUser({
      userId: 'old-user-2',
      rawPrefs: {},
      settingsLoaded: true,
      userCreatedAt: '2026-08-01T00:00:00Z',
    });
    expect(useShellVersionStore.getState().version).toBe('desktop');
    expect(useShellVersionStore.getState().hasExplicitChoice).toBe(true);

    // Undecided Classic user signing out returns the public front door to desktop.
    localStorage.clear();
    readBootShellVersion();
    useShellVersionStore.getState().resolveForUser({
      userId: 'old-user-3',
      rawPrefs: {},
      settingsLoaded: true,
      userCreatedAt: '2026-08-01T00:00:00Z',
    });
    expect(useShellVersionStore.getState().version).toBe('classic');
    useShellVersionStore.getState().resetForSignedOut();
    expect(useShellVersionStore.getState().version).toBe('desktop');
    expect(useShellVersionStore.getState().serverHydratedForUserId).toBeNull();
  });

  it('classifies existing accounts safely when created_at is absent or user is anonymous', () => {
    expect(isExistingAccountForRollout({ isAnonymous: true, userCreatedAt: '2025-01-01T00:00:00Z' })).toBe(false);
    expect(isExistingAccountForRollout({ onboardingCompletedAt: '2026-10-01T00:00:00Z' })).toBe(true);
    expect(isExistingAccountForRollout({ threadCount: 2 })).toBe(true);
    expect(isExistingAccountForRollout({ threadCount: 0 })).toBe(false);
  });

  it('reads ?ui=classic, writes localStorage, and strips only the ui param', () => {
    window.history.replaceState(null, '', '/chat?foo=bar&ui=classic#top');
    expect(readBootShellVersion()).toBe('classic');
    expect(localStorage.getItem('polyphonic:shellVersion')).toBe('classic');
    expect(sessionStorage.getItem('polyphonic:shellVersion')).toBeNull();
    expect(window.location.pathname).toBe('/chat');
    expect(window.location.search).toBe('?foo=bar');
    expect(window.location.hash).toBe('#top');
  });

  it('reads ?ui=new as desktop and clears stale sessionStorage override', () => {
    sessionStorage.setItem('polyphonic:shellVersion', 'classic');
    window.history.replaceState(null, '', '/settings/appearance?ui=new');
    expect(readBootShellVersion()).toBe('desktop');
    expect(localStorage.getItem('polyphonic:shellVersion')).toBe('desktop');
    expect(sessionStorage.getItem('polyphonic:shellVersion')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('stores ?ui=classic&preview=1 only in sessionStorage without overwriting localStorage', () => {
    localStorage.setItem('polyphonic:shellVersion', 'desktop');
    window.history.replaceState(null, '', '/chat?ui=classic&preview=1');
    expect(readBootShellVersion()).toBe('classic');
    expect(sessionStorage.getItem('polyphonic:shellVersion')).toBe('classic');
    expect(localStorage.getItem('polyphonic:shellVersion')).toBe('desktop');
    expect(window.location.search).toBe('?preview=1');

    // Subsequent boot reads pick up the preview override first.
    expect(readBootShellVersion()).toBe('classic');
  });

  it('strips desktop attributes and --mn-* inline vars and lazy-loads classic fonts in Classic', async () => {
    useThemeStore.getState().setMode('light');
    document.documentElement.setAttribute('data-luca-frame-glass', 'backdrop');
    document.documentElement.setAttribute('data-luca-backdrop', 'orbital');
    document.documentElement.style.setProperty('--mn-custom-leak', '1 2% 3%');
    expect(document.documentElement.hasAttribute('data-luca-shell')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(true);

    await useShellVersionStore.getState().setVersion('classic');

    const root = document.documentElement;
    expect(root.getAttribute('data-shell')).toBe('classic');
    expect(root.hasAttribute('data-luca-shell')).toBe(false);
    expect(root.hasAttribute('data-luca-frame')).toBe(false);
    expect(root.hasAttribute('data-luca-frame-glass')).toBe(false);
    expect(root.hasAttribute('data-luca-backdrop')).toBe(false);
    expect(root.hasAttribute('data-luca-theme')).toBe(false);
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.classList.contains('light')).toBe(false);
    expect(root.style.colorScheme).toBe('dark');
    expect(root.style.backgroundColor).toBe('rgb(8, 8, 10)');
    expect(root.style.getPropertyValue('--mn-floor')).toBe('');
    expect(root.style.getPropertyValue('--mn-surface')).toBe('');
    expect(root.style.getPropertyValue('--mn-ink')).toBe('');
    expect(root.style.getPropertyValue('--mn-custom-leak')).toBe('');

    const switzer = document.head.querySelector('link[data-classic-fonts="switzer"]');
    const serif = document.head.querySelector('link[data-classic-fonts="instrument-serif"]');
    expect(switzer?.getAttribute('href')).toContain('api.fontshare.com/v2/css?f[]=switzer');
    expect(serif?.getAttribute('href')).toContain('fonts.googleapis.com/css2?family=Instrument+Serif');

    // Switching back to desktop removes classic font links and restores Paper glass theme.
    await useShellVersionStore.getState().setVersion('desktop', { syncServer: false });
    expect(root.getAttribute('data-shell')).toBe('desktop');
    expect(root.hasAttribute('data-luca-shell')).toBe(true);
    expect(root.classList.contains('light')).toBe(true);
    expect(root.style.backgroundColor).toBe('');
    expect(root.style.getPropertyValue('--mn-surface')).not.toBe('');
    expect(document.head.querySelectorAll('link[data-classic-fonts]').length).toBe(0);
  });

  it('merges shell_version inside user_settings.onboarding_preferences preserving existing keys', async () => {
    await useShellVersionStore.getState().setVersion('classic');
    expect(mockState.updateCalls.length + mockState.upsertCalls.length).toBe(1);
    const written = (mockState.updateCalls[0] ?? mockState.upsertCalls[0]?.payload) as {
      onboarding_preferences: Record<string, unknown>;
    };
    expect(written.onboarding_preferences).toEqual({
      intent: 'companion',
      comfort: 'medium',
      expectations: ['memory'],
      shell_version: 'classic',
    });
  });

  it('skips server sync and localStorage when previewOnly is true', async () => {
    localStorage.setItem('polyphonic:shellVersion', 'desktop');
    await useShellVersionStore.getState().setVersion('classic', { previewOnly: true });
    expect(sessionStorage.getItem('polyphonic:shellVersion')).toBe('classic');
    expect(localStorage.getItem('polyphonic:shellVersion')).toBe('desktop');
    expect(mockState.updateCalls).toHaveLength(0);
    expect(mockState.upsertCalls).toHaveLength(0);
  });

  it('hydrates from server preferences unless a sessionStorage preview override is active', () => {
    useShellVersionStore.getState().hydrateFromServer({ shell_version: 'classic' });
    expect(useShellVersionStore.getState().version).toBe('classic');
    expect(document.documentElement.getAttribute('data-shell')).toBe('classic');

    sessionStorage.setItem('polyphonic:shellVersion', 'classic');
    useShellVersionStore.getState().hydrateFromServer('desktop');
    expect(useShellVersionStore.getState().version).toBe('classic');

    sessionStorage.removeItem('polyphonic:shellVersion');
    useShellVersionStore.getState().hydrateFromServer('desktop');
    expect(useShellVersionStore.getState().version).toBe('desktop');
    expect(document.documentElement.getAttribute('data-shell')).toBe('desktop');
  });

  it('persists notice dismissal in localStorage', () => {
    expect(useShellVersionStore.getState().noticeDismissed).toBe(false);
    useShellVersionStore.getState().dismissNotice();
    expect(useShellVersionStore.getState().noticeDismissed).toBe(true);
    expect(localStorage.getItem('polyphonic:shellNoticeDismissed')).toBe('1');
  });

  it('persists emptyStageBg in localStorage and theme cache', () => {
    expect(useThemeStore.getState().emptyStageBg).toBe('liquid');
    useThemeStore.getState().setEmptyStageBg('contours');
    expect(useThemeStore.getState().emptyStageBg).toBe('contours');
    expect(localStorage.getItem('polyphonic:emptyStageBg')).toBe('contours');
    const cache = JSON.parse(localStorage.getItem('polyphonic-theme-cache') || '{}');
    expect(cache.emptyStageBg).toBe('contours');
    useThemeStore.getState().setEmptyStageBg('quiet');
    expect(localStorage.getItem('polyphonic:emptyStageBg')).toBe('quiet');
  });
});

describe('portraitGateStore thresholds & safety', () => {
  beforeEach(() => {
    mockState.counts = {
      psychological_profile: 0,
      chat_imports: 0,
      memories: 0,
      engrams: 0,
      beliefs: 0,
    };
    mockState.selectCalls = [];
    mockState.throwTables.clear();
    mockState.errorTables.clear();
    usePortraitGateStore.getState().reset();
  });

  it('evaluates exact unlock thresholds', () => {
    expect(PORTRAIT_MEMORY_TARGET).toBe(25);
    expect(PORTRAIT_ENGRAM_TARGET).toBe(30);
    expect(PORTRAIT_BELIEF_TARGET).toBe(5);

    expect(
      evaluatePortraitGate({
        hasProfile: false,
        completedImports: 0,
        validMemories: 24,
        activeEngrams: 29,
        activeBeliefs: 5,
      }),
    ).toBe(false);

    expect(
      evaluatePortraitGate({
        hasProfile: false,
        completedImports: 0,
        validMemories: 24,
        activeEngrams: 30,
        activeBeliefs: 4,
      }),
    ).toBe(false);

    expect(
      evaluatePortraitGate({
        hasProfile: true,
        completedImports: 0,
        validMemories: 0,
        activeEngrams: 0,
        activeBeliefs: 0,
      }),
    ).toBe(true);

    expect(
      evaluatePortraitGate({
        hasProfile: false,
        completedImports: 1,
        validMemories: 0,
        activeEngrams: 0,
        activeBeliefs: 0,
      }),
    ).toBe(true);

    expect(
      evaluatePortraitGate({
        hasProfile: false,
        completedImports: 0,
        validMemories: 25,
        activeEngrams: 0,
        activeBeliefs: 0,
      }),
    ).toBe(true);

    expect(
      evaluatePortraitGate({
        hasProfile: false,
        completedImports: 0,
        validMemories: 0,
        activeEngrams: 30,
        activeBeliefs: 5,
      }),
    ).toBe(true);
  });

  it('short-circuits on profile/import existence and otherwise uses bounded limit probes', async () => {
    mockState.counts.psychological_profile = 1;
    const fastUnlocked = await usePortraitGateStore.getState().check('user-1');
    expect(fastUnlocked).toBe(true);
    expect(mockState.selectCalls.map((c) => ({ table: c.table, limit: c.limit, opts: c.opts }))).toEqual([
      { table: 'psychological_profile', limit: 1, opts: undefined },
      { table: 'chat_imports', limit: 1, opts: undefined },
    ]);

    usePortraitGateStore.getState().reset();
    mockState.counts.psychological_profile = 0;
    mockState.counts.memories = 25;
    mockState.selectCalls = [];

    const unlocked = await usePortraitGateStore.getState().check('user-1');
    expect(unlocked).toBe(true);
    expect(usePortraitGateStore.getState().memoryCount).toBe(25);
    expect(mockState.selectCalls.length).toBe(5);
    for (const call of mockState.selectCalls) {
      expect(call.opts).toBeUndefined();
      expect(typeof call.limit).toBe('number');
    }
  });

  it('fails safe to locked on query errors without throwing', async () => {
    mockState.throwTables.add('memories');
    mockState.errorTables.add('psychological_profile');
    const unlocked = await usePortraitGateStore.getState().check('user-1');
    expect(unlocked).toBe(false);
    expect(usePortraitGateStore.getState().unlocked).toBe(false);
  });

  it('unlocks immediately on markUnlocked and stays unlocked across refresh', async () => {
    await usePortraitGateStore.getState().check('user-1');
    expect(usePortraitGateStore.getState().unlocked).toBe(false);

    mockState.selectCalls = [];
    usePortraitGateStore.getState().markUnlocked();
    expect(usePortraitGateStore.getState().unlocked).toBe(true);
    await vi.waitFor(() => {
      expect(mockState.selectCalls.length).toBe(5);
    });
    expect(usePortraitGateStore.getState().unlocked).toBe(true);
  });
});

describe('paletteSearch & lucaGuide profile gates', () => {
  const navigated: string[] = [];
  const handlers = {
    navigate: (path: string) => navigated.push(path),
    openSettings: () => {},
    openDrawer: () => {},
    createThread: () => {},
  };

  beforeEach(() => {
    navigated.length = 0;
    useThreadStore.setState({ threads: [] });
    useMemoryStore.setState({ memories: [] });
    useShellVersionStore.setState({
      version: 'desktop',
      hasExplicitChoice: false,
      serverHydratedForUserId: null,
      noticeDismissed: false,
    });
    readBootShellVersion();
    usePortraitGateStore.getState().reset();
  });

  it('opens Commons from global search and keeps its pages out of chat-only results', () => {
    buildQuickActions(handlers).find(r => r.id === 'qa-commons')?.onActivate();
    buildResults('library', 'all', handlers).find(r => r.scope === 'commons')?.onActivate();
    buildResults('inbox', 'all', handlers).find(r => r.scope === 'commons')?.onActivate();
    expect(navigated).toEqual(['/commons', '/commons/library', '/commons/inbox']);
    expect(buildResults('library', 'threads', handlers)).toEqual([]);
  });

  it('repoints "Profile · Your account" to /settings/account and gates "Your portrait"', () => {
    const locked = buildResults('', 'settings', handlers);
    const account = locked.find((r) => r.id === 'settings-profile');
    expect(account?.title).toBe('Profile');
    expect(account?.subtitle).toBe('Your account');
    account?.onActivate();
    expect(navigated).toEqual(['/settings/account']);

    const pub = locked.find((r) => r.id === 'settings-public-profile');
    expect(pub).toBeDefined();
    pub?.onActivate();
    expect(navigated[1]).toBe('/settings/public-profile');

    expect(locked.find((r) => r.id === 'settings-portrait')).toBeUndefined();

    usePortraitGateStore.setState({ unlocked: true });
    const unlocked = buildResults('', 'settings', handlers);
    const portrait = unlocked.find((r) => r.id === 'settings-portrait');
    expect(portrait?.title).toBe('Your portrait');
    portrait?.onActivate();
    expect(navigated[2]).toBe('/profile');

    // Classic shell keeps Your portrait reachable even when gate is locked.
    usePortraitGateStore.setState({ unlocked: false });
    useShellVersionStore.setState({ version: 'classic' });
    expect(buildResults('', 'settings', handlers).find((r) => r.id === 'settings-portrait')).toBeDefined();
  });

  it('filters /profile, rail-profile, and help-profile-section in desktop mode while locked', () => {
    const lockedIds = targetsForPath('/settings/help').map((t) => t.id);
    expect(lockedIds).not.toContain('rail-profile');
    expect(lockedIds).not.toContain('help-profile-section');
    expect(getGuideNavTargets().map((t) => t.id)).not.toContain('/profile');
    expect(sanitizeGuideAction({ type: 'navigate', target: '/profile' })).toBeNull();
    expect(sanitizeGuideAction({ type: 'highlight', target: 'rail-profile' })).toBeNull();

    usePortraitGateStore.setState({ unlocked: true });
    const unlockedIds = targetsForPath('/settings/help').map((t) => t.id);
    expect(unlockedIds).toContain('rail-profile');
    expect(unlockedIds).toContain('help-profile-section');
    expect(getGuideNavTargets().map((t) => t.id)).toContain('/profile');
    expect(sanitizeGuideAction({ type: 'navigate', target: '/profile' })).toEqual({
      type: 'navigate',
      target: '/profile',
    });
  });
});

describe('CSS isolation & lazy shell boot guards', () => {
  it('checks shellVersion in index.html before setting data-luca-shell', () => {
    const html = readRepoFile('index.html');
    const checkIdx = html.indexOf('polyphonic:shellVersion');
    const attrIdx = html.indexOf("setAttribute('data-luca-shell'");
    expect(checkIdx).toBeGreaterThan(-1);
    expect(attrIdx).toBeGreaterThan(checkIdx);
    expect(html).toContain("setAttribute('data-shell', 'classic')");
    expect(html).toContain('#08080a');
  });

  it('removes eager desktop frame/chat/places CSS imports from main.tsx and inits shell version first', () => {
    const main = readRepoFile('src/main.tsx');
    expect(main).toContain('./styles/shell-tokens.css');
    expect(main).not.toContain('./styles/shell-frame.css');
    expect(main).not.toContain('./styles/shell-chat.css');
    expect(main).not.toContain('./styles/shell-places.css');
    expect(main.indexOf('useShellVersionStore.getState().init()')).toBeLessThan(
      main.indexOf('useThemeStore.getState().init()'),
    );
  });

  it('scopes shell-tokens.css under data-luca-shell with classic fallback & zero-blue focus', () => {
    const css = readRepoFile('src/styles/shell-tokens.css');
    expect(css).not.toMatch(/^:root\s*\{/m);
    expect(css).not.toMatch(/^:root:not\(\.dark\)\s*\{/m);
    expect(css).not.toMatch(/^html\s*\{/m);
    expect(css).not.toMatch(/^body\s*\{/m);
    expect(css).toContain(':root[data-luca-shell]');
    expect(css).toContain(':root[data-shell="classic"]');
    expect(css).not.toContain('outline: 1.5px solid hsl(var(--mn-act))');
    expect(css).toContain('outline-offset: 7px');
    expect(css).toContain(':not(.t-own)');
    expect(css).toContain('--accent-soft: hsl(var(--mn-act));');
    expect(css).toContain('--blue-accent: hsl(var(--mn-act));');
  });

  it('omits /research from lightPrimaryNavPaths idle prefetch', () => {
    const prefetch = readRepoFile('src/lib/routePrefetch.ts');
    const block = prefetch.slice(
      prefetch.indexOf('const lightPrimaryNavPaths'),
      prefetch.indexOf('const heavyPrimaryNavPaths'),
    );
    expect(block).not.toContain("'/research'");
  });

  it('keeps Classic Rail /agents mapping and switcher entry points wired across both shells', () => {
    const rail = readRepoFile('src/components/Rail.tsx');
    expect(rail).toContain("if (path.startsWith('/agents')) return SidebarSettings;");
    expect(rail).toContain('Try new interface');

    const places = readRepoFile('src/components/shell/ShellPlaces.tsx');
    const primaryBlock = places.slice(
      places.indexOf('const PRIMARY_PLACES'),
      places.indexOf('const PROFILE_PLACE'),
    );
    expect(primaryBlock).not.toContain("id: 'research'");
    expect(primaryBlock).not.toContain("id: 'profile'");
    expect(places).toContain('/settings/account');
    expect(places).toContain('/settings/public-profile');
    expect(places).toContain('/import');
    expect(places).toContain('Switch to Classic');

    const bottomBar = readRepoFile('src/components/mobile/MobileBottomBar.tsx');
    expect(bottomBar).not.toContain('/research');
    expect(bottomBar).toContain('usePortraitGateStore');

    const appearance = readRepoFile('src/pages/settings/AppearanceSettings.tsx');
    expect(appearance).toContain('New (Desktop shell)');
    expect(appearance).toContain('Empty stage backdrop');
    expect(appearance).toContain('appearance-stage-bg-');
  });
});
