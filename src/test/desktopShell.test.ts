import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, beforeEach } from 'vitest';
import { resolveShellPlace, useShellStore } from '@/stores/shellStore';
import {
  DARK_PALETTES,
  LEGACY_THEME_STORAGE_KEY,
  LIGHT_PALETTES,
  THEME_STORAGE_KEY,
  readPersistedTheme,
  resolveActivePalette,
  useThemeStore,
} from '@/stores/themeStore';
import { HorizonStageCanvas } from '@/components/chat/HorizonStageCanvas';
import { AgentFace } from '@/components/shell/AgentFace';

function bareHslToRgb(triplet: string): [number, number, number] {
  const m = /^\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*$/.exec(triplet);
  if (!m) throw new Error(`Invalid bare HSL triplet: "${triplet}"`);
  const h = ((Number(m[1]) % 360) + 360) % 360;
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m0 = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return [
    Math.round((r1 + m0) * 255),
    Math.round((g1 + m0) * 255),
    Math.round((b1 + m0) * 255),
  ];
}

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
    expect(resolveShellPlace('/settings/agents')).toBe('settings');
    expect(resolveShellPlace('/settings/agents/luca')).toBe('agents');
    expect(resolveShellPlace('/profile/identity')).toBe('agents');
    expect(resolveShellPlace('/profile/revisions')).toBe('agents');

    expect(resolveShellPlace('/memory')).toBe('memory');
    expect(resolveShellPlace('/journal')).toBe('memory');
    expect(resolveShellPlace('/notebook')).toBe('memory');
    expect(resolveShellPlace('/mind')).toBe('memory');
    expect(resolveShellPlace('/import')).toBe('memory');

    expect(resolveShellPlace('/research')).toBe('research');
    expect(resolveShellPlace('/workspace')).toBe('chats');
    expect(resolveShellPlace('/checkpoints')).toBe('chats');

    expect(resolveShellPlace('/profile')).toBe('profile');
    expect(resolveShellPlace('/settings/public-profile')).toBe('settings');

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

  it('keeps distinct visits to the same chat and follows browser jumps in either direction', () => {
    const { recordRoute } = useShellStore.getState();
    recordRoute('first-chat', 'POP');
    recordRoute('commons', 'PUSH');
    recordRoute('same-chat-new-key', 'PUSH');
    recordRoute('same-chat-new-key', 'PUSH');
    expect(useShellStore.getState().historyIndex).toBe(2);
    recordRoute('first-chat', 'POP');
    expect(useShellStore.getState().historyIndex).toBe(0);
    recordRoute('same-chat-new-key', 'POP');
    expect(useShellStore.getState().historyIndex).toBe(2);
  });

  it('replaces an entry in place without swallowing the next Forward step', () => {
    const { recordRoute } = useShellStore.getState();
    recordRoute('first', 'POP');
    recordRoute('second', 'PUSH');
    recordRoute('first', 'POP');
    recordRoute('replaced', 'REPLACE');
    expect(useShellStore.getState().historyEntries).toEqual(['replaced', 'second']);
    expect(useShellStore.getState().historyIndex).toBe(0);
    recordRoute('other', 'PUSH');
    expect(useShellStore.getState().historyEntries).toEqual(['replaced', 'other']);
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
    expect(document.documentElement.hasAttribute('data-luca-frame-glass')).toBe(false);
    expect(document.documentElement.hasAttribute('data-luca-backdrop')).toBe(false);
    useThemeStore.getState().setMode('dark');
  });

  it('eliminates brownish warm casts (R - B <= 0) across all dark neutral palettes and tokens', () => {
    for (const palette of Object.values(DARK_PALETTES)) {
      for (const [token, triplet] of Object.entries(palette.vars)) {
        const [r, , b] = bareHslToRgb(triplet);
        expect(
          r - b,
          `${palette.id} ${token} (${triplet} -> rgb(${r}, *, ${b})) must not lean brown/warm`,
        ).toBeLessThanOrEqual(0);
      }
    }

    const tokensCss = readFileSync(join(process.cwd(), 'src/styles/shell-tokens.css'), 'utf8');
    const desktopRootBlock = tokensCss.slice(
      tokensCss.indexOf(':root[data-luca-shell]'),
      tokensCss.indexOf(':root[data-luca-shell]:not(.dark)'),
    );
    expect(desktopRootBlock).not.toMatch(/--mn-(?:ink|border|surface|raised|hover)[^;]*\b4[0-9]\s+/);
  });

  it('defaults empty stage to Horizon + companion eyes and migrates legacy persisted glass/orb/liquid', () => {
    localStorage.clear();
    const fresh = readPersistedTheme();
    expect(fresh.emptyStageBg).toBe('horizon');
    expect(fresh.emptyCenterpiece).toBe('eyes');

    // Legacy persisted glass/dusk/orb/liquid entries migrate cleanly to solid + eyes + horizon
    localStorage.setItem(
      THEME_STORAGE_KEY,
      JSON.stringify({
        mode: 'dark',
        darkPalette: 'vitesse-black',
        lightPalette: 'paper',
        frame: 'glass',
        backdrop: 'dusk',
        emptyCenterpiece: 'orb',
        emptyStageBg: 'liquid',
        schemaVersion: 3,
      }),
    );
    localStorage.setItem('polyphonic:emptyStageBg', 'liquid');
    const migrated = readPersistedTheme();
    expect(migrated.emptyCenterpiece).toBe('eyes');
    expect(migrated.emptyStageBg).toBe('horizon');
    expect('frame' in migrated).toBe(false);
    expect('backdrop' in migrated).toBe(false);

    // Distinct light palettes preserve visibly different surface/frame previews
    expect(LIGHT_PALETTES.paper.preview.card).not.toBe(LIGHT_PALETTES.alabaster.preview.card);
    expect(LIGHT_PALETTES.alabaster.preview.card).not.toBe(LIGHT_PALETTES['warm-paper'].preview.card);

    // Legacy v1 storage key also migrates cleanly when v2 key is absent
    localStorage.removeItem('polyphonic:emptyStageBg');
    localStorage.removeItem(THEME_STORAGE_KEY);
    localStorage.setItem(
      LEGACY_THEME_STORAGE_KEY,
      JSON.stringify({
        mode: 'dark',
        darkPalette: 'vitesse-black',
        lightPalette: 'paper',
        frame: 'solid',
        backdrop: 'dusk',
        emptyCenterpiece: 'orb',
        emptyStageBg: 'liquid',
      }),
    );
    const fromLegacy = readPersistedTheme();
    expect(fromLegacy.emptyCenterpiece).toBe('eyes');
    expect(fromLegacy.emptyStageBg).toBe('horizon');
    expect('frame' in fromLegacy).toBe(false);
    expect('backdrop' in fromLegacy).toBe(false);

    // Explicit contours / quiet preferences are preserved intact.
    localStorage.setItem('polyphonic:emptyStageBg', 'contours');
    expect(readPersistedTheme().emptyStageBg).toBe('contours');
    localStorage.setItem('polyphonic:emptyStageBg', 'quiet');
    expect(readPersistedTheme().emptyStageBg).toBe('quiet');

    // Malformed JSON falls back safely without throwing.
    localStorage.removeItem('polyphonic:emptyStageBg');
    localStorage.setItem(THEME_STORAGE_KEY, '{corrupt-json');
    expect(readPersistedTheme().emptyStageBg).toBe('horizon');
  });

  it('retires ExpressiveField particle orb from Desktop Shell while preserving Classic mode', () => {
    const appearance = readFileSync(
      join(process.cwd(), 'src/pages/settings/AppearanceSettings.tsx'),
      'utf8',
    );
    expect(appearance).not.toContain('Particle orb');
    expect(appearance).not.toContain('Presence style');
    expect(appearance).toContain("{ id: 'horizon', label: 'Horizon' }");

    const chatView = readFileSync(join(process.cwd(), 'src/pages/ChatView.tsx'), 'utf8');
    expect(chatView).toContain('<LazyAlpinePaintingCanvas');
    expect(chatView).toContain('<NewChatHero');
    expect(chatView).toContain('<NewChatStarterDeck');
    expect(chatView).not.toContain('<TuringStageCanvas');

    // Verify optical horizon plate asset exists and stays compact (< 40 KB).
    const plate = readFileSync(
      join(process.cwd(), 'public/beta/assets/stage/optical-horizon-caustic.jpg'),
    );
    expect(plate.byteLength).toBeGreaterThan(4000);
    expect(plate.byteLength).toBeLessThan(40_000);
  });

  it('mounts and unmounts HorizonStageCanvas and hero AgentFace safely in jsdom', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    act(() => {
      root.render(
        React.createElement(
          'div',
          null,
          React.createElement(HorizonStageCanvas, { strength: 1 }),
          React.createElement(AgentFace, { id: 'luca', name: 'Luca', size: 66, variant: 'hero' }),
          React.createElement(AgentFace, { id: 'anima', name: 'Anima', size: 66, variant: 'hero' }),
        ),
      );
    });

    expect(host.querySelector('canvas.poly-horizon-canvas')).not.toBeNull();
    // Luca keeps the interactive eyes; every other mind's hero is their living ink orb.
    expect(host.querySelectorAll('.poly-eyes-drop').length).toBe(1);
    expect(host.querySelector('.poly-agent-orb[data-agent-orb="anima"]')).not.toBeNull();

    act(() => {
      root.unmount();
    });
    host.remove();
  });
});
