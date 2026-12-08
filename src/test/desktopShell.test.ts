import { describe, expect, it, beforeEach } from 'vitest';
import { resolveShellPlace, useShellStore } from '@/stores/shellStore';
import {
  DARK_PALETTES,
  LIGHT_PALETTES,
  resolveActivePalette,
  useThemeStore,
} from '@/stores/themeStore';

describe('Desktop L-frame shell navigation & theme store', () => {
  beforeEach(() => {
    useShellStore.setState({
      lip: {},
      rightCardWidth: 0,
      railPeeking: false,
      split: {
        enabled: false,
        focusedPane: 'primary',
        secondaryKind: 'picker',
        secondaryId: null,
        secondaryTitle: 'Choose a conversation',
        ratio: 0.5,
      },
      researchQuerySeed: null,
      historyEntries: [],
      historyIndex: -1,
    });
  });

  it('maps every authenticated web route into the 5 primary places + settings', () => {
    expect(resolveShellPlace('/chat')).toBe('chats');
    expect(resolveShellPlace('/chat/abc')).toBe('chats');
    expect(resolveShellPlace('/groups')).toBe('chats');
    expect(resolveShellPlace('/groups/room-1')).toBe('chats');
    expect(resolveShellPlace('/projects')).toBe('chats');
    expect(resolveShellPlace('/projects/p-1')).toBe('chats');

    expect(resolveShellPlace('/agents')).toBe('agents');
    expect(resolveShellPlace('/agents/anima')).toBe('agents');
    expect(resolveShellPlace('/settings/agents')).toBe('agents');
    expect(resolveShellPlace('/settings/agents/luca')).toBe('agents');
    expect(resolveShellPlace('/profile/identity')).toBe('agents');
    expect(resolveShellPlace('/profile/revisions')).toBe('agents');

    expect(resolveShellPlace('/memory')).toBe('memory');
    expect(resolveShellPlace('/journal')).toBe('memory');
    expect(resolveShellPlace('/notebook')).toBe('memory');
    expect(resolveShellPlace('/mind')).toBe('memory');
    expect(resolveShellPlace('/import')).toBe('memory');

    expect(resolveShellPlace('/research')).toBe('research');
    expect(resolveShellPlace('/workspace')).toBe('research');
    expect(resolveShellPlace('/checkpoints')).toBe('research');

    expect(resolveShellPlace('/profile')).toBe('profile');
    expect(resolveShellPlace('/settings/public-profile')).toBe('profile');

    expect(resolveShellPlace('/settings/appearance')).toBe('settings');
    expect(resolveShellPlace('/settings/models')).toBe('settings');
    expect(resolveShellPlace('/settings/connected-apps')).toBe('settings');
    expect(resolveShellPlace('/settings/help')).toBe('settings');
  });

  it('clamps split-pane ratio safely to 25%–75% and tracks focused pane', () => {
    const store = useShellStore.getState();
    store.openInSecondaryPane('group', 'room-42', 'do octopuses dream?');
    expect(useShellStore.getState().split.enabled).toBe(true);
    expect(useShellStore.getState().split.focusedPane).toBe('secondary');
    expect(useShellStore.getState().split.secondaryTitle).toBe('do octopuses dream?');

    store.setSplitRatio(0.05);
    expect(useShellStore.getState().split.ratio).toBe(0.25);
    store.setSplitRatio(0.95);
    expect(useShellStore.getState().split.ratio).toBe(0.75);

    store.closeSplit();
    expect(useShellStore.getState().split.enabled).toBe(false);
    expect(useShellStore.getState().split.focusedPane).toBe('primary');
  });

  it('tracks route history back/forward cleanly', () => {
    const s = useShellStore.getState();
    s.recordRoute('/chat');
    s.recordRoute('/memory?tab=graph');
    s.recordRoute('/profile?tab=portrait');
    expect(useShellStore.getState().historyIndex).toBe(2);

    s.stepHistory(-1);
    expect(useShellStore.getState().historyIndex).toBe(1);
    s.recordRoute('/memory?tab=graph');
    expect(useShellStore.getState().historyIndex).toBe(1);

    s.recordRoute('/research?q=turbulence');
    expect(useShellStore.getState().historyEntries).toEqual([
      '/chat',
      '/memory?tab=graph',
      '/research?q=turbulence',
    ]);
  });

  it('resolves paired Black & Paper palettes cleanly across dark/light/system modes', () => {
    expect(
      resolveActivePalette({ mode: 'dark', darkPalette: 'vitesse-black', lightPalette: 'paper' }, false),
    ).toBe(DARK_PALETTES['vitesse-black']);
    expect(
      resolveActivePalette({ mode: 'light', darkPalette: 'vitesse-black', lightPalette: 'paper' }, true),
    ).toBe(LIGHT_PALETTES.paper);
    expect(
      resolveActivePalette({ mode: 'system', darkPalette: 'void', lightPalette: 'alabaster' }, false),
    ).toBe(LIGHT_PALETTES.alabaster);
    expect(
      resolveActivePalette({ mode: 'system', darkPalette: 'void', lightPalette: 'alabaster' }, true),
    ).toBe(DARK_PALETTES.void);

    useThemeStore.getState().setMode('dark');
    useThemeStore.getState().toggleAppearance();
    expect(useThemeStore.getState().mode).toBe('light');
    expect(useThemeStore.getState().resolvedDark).toBe(false);
    useThemeStore.getState().setFrame('glass');
    expect(useThemeStore.getState().frame).toBe('glass');
    useThemeStore.getState().setFrame('solid');
    useThemeStore.getState().setMode('dark');
  });
});
