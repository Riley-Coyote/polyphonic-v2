import { create } from 'zustand';
import { useShellVersionStore } from '@/stores/shellVersionStore';

export type AppearanceMode = 'system' | 'dark' | 'light';
export type DarkPaletteId = 'vitesse-black' | 'void' | 'ash' | 'graphite' | 'slate';
export type LightPaletteId = 'paper' | 'alabaster' | 'warm-paper';
export type PaletteId = DarkPaletteId | LightPaletteId;
export type EmptyCenterpiece = 'orb' | 'eyes';
export type EmptyStageBg = 'horizon' | 'liquid' | 'contours' | 'quiet';
export type LivingInkMode = 'full' | 'calm' | 'plain';

export interface PaletteDefinition {
  id: PaletteId;
  label: string;
  note: string;
  isDark: boolean;
  /** Bare HSL triplets (`h s% l%`) consumed as `hsl(var(--mn-*))`. */
  vars: {
    '--mn-floor': string;
    '--mn-recess': string;
    '--mn-surface': string;
    '--mn-raised': string;
    '--mn-hover': string;
    '--mn-glass': string;
    '--mn-border': string;
    '--mn-border-strong': string;
    '--mn-ink': string;
    '--mn-ink-muted': string;
    '--mn-ink-faint': string;
    '--mn-ink-ghost': string;
    '--mn-focus': string;
  };
  /** Swatch previews for Appearance tiles (hex). */
  preview: {
    frame: string;
    card: string;
    ink: string;
    muted: string;
  };
}

export const DARK_PALETTES: Record<DarkPaletteId, PaletteDefinition> = {
  'vitesse-black': {
    id: 'vitesse-black',
    label: 'Black',
    note: 'Pure true black canvas with clean borderless matte cards and crisp white ink',
    isDark: true,
    vars: {
      '--mn-floor': '0 0% 0%',
      '--mn-recess': '0 0% 0%',
      '--mn-surface': '0 0% 0%',
      '--mn-raised': '0 0% 9.4%',
      '--mn-hover': '0 0% 13.3%',
      '--mn-glass': '0 0% 7.8%',
      '--mn-border': '0 0% 12.5%',
      '--mn-border-strong': '0 0% 18.5%',
      '--mn-ink': '0 0% 95.3%',
      '--mn-ink-muted': '0 0% 68%',
      '--mn-ink-faint': '0 0% 49%',
      '--mn-ink-ghost': '0 0% 35%',
      '--mn-focus': '0 0% 56%',
    },
    preview: { frame: '#000000', card: '#181818', ink: '#f3f3f3', muted: '#adadad' },
  },
  void: {
    id: 'void',
    label: 'Void',
    note: 'Pure black canvas with whisper-close matte black separation',
    isDark: true,
    vars: {
      '--mn-floor': '0 0% 0%',
      '--mn-recess': '0 0% 0%',
      '--mn-surface': '0 0% 0.8%',
      '--mn-raised': '0 0% 3.1%',
      '--mn-hover': '0 0% 5.5%',
      '--mn-glass': '0 0% 0%',
      '--mn-border': '0 0% 8.5%',
      '--mn-border-strong': '0 0% 13%',
      '--mn-ink': '0 0% 92.5%',
      '--mn-ink-muted': '0 0% 70.6%',
      '--mn-ink-faint': '0 0% 53.1%',
      '--mn-ink-ghost': '0 0% 38.4%',
      '--mn-focus': '0 0% 53.1%',
    },
    preview: { frame: '#000000', card: '#020202', ink: '#ececec', muted: '#b4b4b4' },
  },
  ash: {
    id: 'ash',
    label: 'Ash',
    note: 'Pure neutral charcoal, zero chroma',
    isDark: true,
    vars: {
      '--mn-floor': '0 0% 5.5%',
      '--mn-recess': '0 0% 6.3%',
      '--mn-surface': '0 0% 9%',
      '--mn-raised': '0 0% 12.5%',
      '--mn-hover': '0 0% 15.7%',
      '--mn-glass': '0 0% 3.5%',
      '--mn-border': '0 0% 16.9%',
      '--mn-border-strong': '0 0% 22%',
      '--mn-ink': '0 0% 97.6%',
      '--mn-ink-muted': '0 0% 75.8%',
      '--mn-ink-faint': '0 0% 57.4%',
      '--mn-ink-ghost': '0 0% 42.2%',
      '--mn-focus': '0 0% 57.4%',
    },
    preview: { frame: '#0e0e0e', card: '#171717', ink: '#f9f9f9', muted: '#c1c1c1' },
  },
  graphite: {
    id: 'graphite',
    label: 'Graphite',
    note: 'Balanced deep slate for long sessions',
    isDark: true,
    vars: {
      '--mn-floor': '240 7.1% 5.5%',
      '--mn-recess': '240 4.8% 4.1%',
      '--mn-surface': '240 5.9% 6.7%',
      '--mn-raised': '240 4.6% 8.6%',
      '--mn-hover': '240 5.9% 10%',
      '--mn-glass': '240 8.3% 4.7%',
      '--mn-border': '240 2.7% 14.5%',
      '--mn-border-strong': '240 2.9% 20.6%',
      '--mn-ink': '240 6% 95.2%',
      '--mn-ink-muted': '240 5% 75%',
      '--mn-ink-faint': '240 4% 57.8%',
      '--mn-ink-ghost': '240 4% 42.9%',
      '--mn-focus': '240 4% 57.8%',
    },
    preview: { frame: '#0d0d0f', card: '#101012', ink: '#f2f2f5', muted: '#bcbcc2' },
  },
  slate: {
    id: 'slate',
    label: 'Slate',
    note: 'Classic cool grey card on deep floor',
    isDark: true,
    vars: {
      '--mn-floor': '240 14.3% 2.7%',
      '--mn-recess': '210 5% 7.8%',
      '--mn-surface': '210 3.6% 11%',
      '--mn-raised': '210 2.1% 18.4%',
      '--mn-hover': '210 1.8% 22%',
      '--mn-glass': '210 10% 3.9%',
      '--mn-border': '216 5.6% 17.5%',
      '--mn-border-strong': '216 4.5% 21.8%',
      '--mn-ink': '0 0% 98.5%',
      '--mn-ink-muted': '0 0% 77.7%',
      '--mn-ink-faint': '0 0% 59.5%',
      '--mn-ink-ghost': '0 0% 43.6%',
      '--mn-focus': '0 0% 59.5%',
    },
    preview: { frame: '#060608', card: '#1b1c1d', ink: '#fbfbfb', muted: '#c6c6c6' },
  },
};

export const LIGHT_PALETTES: Record<LightPaletteId, PaletteDefinition> = {
  paper: {
    id: 'paper',
    label: 'Paper',
    note: 'Crisp pure white canvas with whisper-light rail and clean matte grey cards',
    isDark: false,
    vars: {
      '--mn-floor': '0 0% 97.6%',
      '--mn-recess': '0 0% 97.6%',
      '--mn-surface': '0 0% 100%',
      '--mn-raised': '0 0% 95.7%',
      '--mn-hover': '0 0% 92.2%',
      '--mn-glass': '0 0% 100%',
      '--mn-border': '0 0% 91%',
      '--mn-border-strong': '0 0% 82%',
      '--mn-ink': '0 0% 5.1%',
      '--mn-ink-muted': '0 0% 36.5%',
      '--mn-ink-faint': '0 0% 54.5%',
      '--mn-ink-ghost': '0 0% 66%',
      '--mn-focus': '0 0% 42%',
    },
    preview: { frame: '#f9f9f9', card: '#ffffff', ink: '#0d0d0d', muted: '#5d5d5d' },
  },
  alabaster: {
    id: 'alabaster',
    label: 'Alabaster',
    note: 'Cool mineral stone sheet on pale slate mist',
    isDark: false,
    vars: {
      '--mn-floor': '218 32% 89.5%',
      '--mn-recess': '218 32% 89.5%',
      '--mn-surface': '218 40% 97.3%',
      '--mn-raised': '218 34% 93.2%',
      '--mn-hover': '218 30% 88.6%',
      '--mn-glass': '218 34% 93.2%',
      '--mn-border': '218 24% 86.5%',
      '--mn-border-strong': '218 20% 77.5%',
      '--mn-ink': '220 16% 9%',
      '--mn-ink-muted': '220 14% 25.5%',
      '--mn-ink-faint': '220 12% 39.8%',
      '--mn-ink-ghost': '220 10% 55%',
      '--mn-focus': '220 12% 39.8%',
    },
    preview: { frame: '#d5dfee', card: '#f2f6fc', ink: '#13161c', muted: '#383f4b' },
  },
  'warm-paper': {
    id: 'warm-paper',
    label: 'Studio Paper',
    note: 'Warm archival ivory sheet on stone linen',
    isDark: false,
    vars: {
      '--mn-floor': '38 34% 85.5%',
      '--mn-recess': '38 34% 85.5%',
      '--mn-surface': '38 56% 95.6%',
      '--mn-raised': '38 40% 90.2%',
      '--mn-hover': '38 34% 85.4%',
      '--mn-glass': '38 40% 90.2%',
      '--mn-border': '38 28% 83.2%',
      '--mn-border-strong': '36 22% 74.5%',
      '--mn-ink': '32 16% 7.7%',
      '--mn-ink-muted': '32 14% 23%',
      '--mn-ink-faint': '32 12% 36%',
      '--mn-ink-ghost': '32 10% 50.6%',
      '--mn-focus': '32 12% 36%',
    },
    preview: { frame: '#e1d4be', card: '#f9f2e4', ink: '#171410', muted: '#433b32' },
  },
};

export const PAIRED_THEMES: Array<{
  id: string;
  label: string;
  dark: DarkPaletteId;
  light: LightPaletteId;
}> = [
  { id: 'black-paper', label: 'Black & Paper', dark: 'vitesse-black', light: 'paper' },
  { id: 'void-alabaster', label: 'Void & Alabaster', dark: 'void', light: 'alabaster' },
  { id: 'ash-studio', label: 'Ash & Studio Paper', dark: 'ash', light: 'warm-paper' },
  { id: 'graphite-alabaster', label: 'Graphite & Alabaster', dark: 'graphite', light: 'alabaster' },
];

export const THEME_STORAGE_KEY = 'polyphonic:theme-v2';
export const LEGACY_THEME_STORAGE_KEY = 'polyphonic-desktop-theme-v1';
export const THEME_FOUC_CACHE_KEY = 'polyphonic-theme-cache';
export const EMPTY_STAGE_BG_KEY = 'polyphonic:emptyStageBg';
export const LIVING_INK_MODE_KEY = 'polyphonic:livingInkMode';
export const THEME_SCHEMA_VERSION = 4;

function isLivingInkMode(value: unknown): value is LivingInkMode {
  return value === 'full' || value === 'calm' || value === 'plain';
}

function isEmptyStageBg(value: unknown): value is EmptyStageBg {
  return value === 'horizon' || value === 'liquid' || value === 'contours' || value === 'quiet';
}

function normalizePersistedStageBg(value: unknown): EmptyStageBg | null {
  if (!isEmptyStageBg(value)) return null;
  // Migrate yesterday's Turing 'liquid' default to the Optical Horizon stage.
  return value === 'liquid' ? 'horizon' : value;
}

interface PersistedTheme {
  mode: AppearanceMode;
  darkPalette: DarkPaletteId;
  lightPalette: LightPaletteId;
  emptyCenterpiece: EmptyCenterpiece;
  emptyStageBg: EmptyStageBg;
  livingInkMode: LivingInkMode;
  schemaVersion?: number;
}

const DEFAULT_THEME: PersistedTheme = {
  mode: 'dark',
  darkPalette: 'vitesse-black',
  lightPalette: 'paper',
  emptyCenterpiece: 'eyes',
  emptyStageBg: 'horizon',
  livingInkMode: 'full',
  schemaVersion: THEME_SCHEMA_VERSION,
};

export function readPersistedTheme(): PersistedTheme {
  try {
    const dedicatedBg = normalizePersistedStageBg(localStorage.getItem(EMPTY_STAGE_BG_KEY));
    const dedicatedInkRaw = localStorage.getItem(LIVING_INK_MODE_KEY);
    const dedicatedInk = isLivingInkMode(dedicatedInkRaw) ? dedicatedInkRaw : null;
    const raw =
      localStorage.getItem(THEME_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_THEME,
        ...(dedicatedBg ? { emptyStageBg: dedicatedBg } : {}),
        ...(dedicatedInk ? { livingInkMode: dedicatedInk } : {}),
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedTheme>;
    const parsedBg = normalizePersistedStageBg(parsed.emptyStageBg);
    const parsedInk = isLivingInkMode(parsed.livingInkMode) ? parsed.livingInkMode : null;

    return {
      mode: parsed.mode === 'system' || parsed.mode === 'dark' || parsed.mode === 'light'
        ? parsed.mode
        : DEFAULT_THEME.mode,
      darkPalette: parsed.darkPalette && parsed.darkPalette in DARK_PALETTES
        ? parsed.darkPalette
        : DEFAULT_THEME.darkPalette,
      lightPalette: parsed.lightPalette && parsed.lightPalette in LIGHT_PALETTES
        ? parsed.lightPalette
        : DEFAULT_THEME.lightPalette,
      // Particle sphere is retired in Desktop Shell; always resolve to companion presence.
      emptyCenterpiece: 'eyes',
      emptyStageBg: dedicatedBg ?? parsedBg ?? DEFAULT_THEME.emptyStageBg,
      livingInkMode: dedicatedInk ?? parsedInk ?? DEFAULT_THEME.livingInkMode,
      schemaVersion: THEME_SCHEMA_VERSION,
    };
  } catch {
    return DEFAULT_THEME;
  }
}

function writePersisted(next: PersistedTheme, activePalette: PaletteDefinition) {
  try {
    const payload: PersistedTheme = { ...next, schemaVersion: THEME_SCHEMA_VERSION };
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(payload));
    localStorage.setItem(EMPTY_STAGE_BG_KEY, next.emptyStageBg);
    localStorage.setItem(LIVING_INK_MODE_KEY, next.livingInkMode);
    localStorage.setItem(
      THEME_FOUC_CACHE_KEY,
      JSON.stringify({
        version: THEME_SCHEMA_VERSION,
        isDark: activePalette.isDark,
        theme: activePalette.id,
        emptyStageBg: next.emptyStageBg,
        bg: activePalette.isDark
          ? activePalette.vars['--mn-floor']
          : activePalette.vars['--mn-recess'],
      }),
    );
  } catch {
    // Storage unavailable in hardened browser contexts.
  }
}

function clearInlineMnProperties(root: HTMLElement, palette: PaletteDefinition) {
  const toRemove = new Set<string>(Object.keys(palette.vars));
  for (let i = 0; i < root.style.length; i += 1) {
    const name = root.style.item(i);
    if (name && name.startsWith('--mn-')) {
      toRemove.add(name);
    }
  }
  for (const prop of toRemove) {
    root.style.removeProperty(prop);
  }
}

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveActivePalette(
  state: Pick<PersistedTheme, 'mode' | 'darkPalette' | 'lightPalette'>,
  systemDark = getSystemDark(),
): PaletteDefinition {
  const isDark = state.mode === 'dark' ? true : state.mode === 'light' ? false : systemDark;
  return isDark ? DARK_PALETTES[state.darkPalette] : LIGHT_PALETTES[state.lightPalette];
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => {
    ready?: Promise<void>;
    updateCallbackDone?: Promise<void>;
    finished: Promise<void>;
  };
};

/**
 * Changes the theme the way the light in a room changes. Where the browser has
 * view transitions, the old page and the new crossfade (shell-motion.css sets
 * the timing); elsewhere, and under reduced motion, the page changes in one
 * frame. Either way <html> carries data-theme-switching until the change has
 * landed, so no control runs its own colour transition halfway through it.
 */
function changeThemeGently(apply: () => void): void {
  if (typeof document === 'undefined') {
    apply();
    return;
  }
  const root = document.documentElement;
  const nextFrame =
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : (cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 16);
  const settle = () => {
    nextFrame(() => nextFrame(() => root.removeAttribute('data-theme-switching')));
  };
  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const doc = document as ViewTransitionDocument;

  root.setAttribute('data-theme-switching', '');
  if (
    reduceMotion ||
    document.readyState === 'loading' ||
    document.visibilityState === 'hidden' ||
    typeof doc.startViewTransition !== 'function'
  ) {
    apply();
    settle();
    return;
  }
  const transition = doc.startViewTransition(apply);
  transition.ready?.catch(() => {});
  transition.updateCallbackDone?.catch(() => {});
  transition.finished.then(settle, settle);
}

export function applyThemeToDom(state: PersistedTheme): PaletteDefinition {
  const palette = resolveActivePalette(state);
  if (typeof document === 'undefined') return palette;

  const root = document.documentElement;
  const shellVersion = useShellVersionStore.getState().version;
  const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
  root.setAttribute('data-living-ink-mode', state.livingInkMode);

  if (shellVersion === 'classic' && !root.hasAttribute('data-commons-page')) {
    root.removeAttribute('data-luca-shell');
    root.removeAttribute('data-luca-frame');
    root.removeAttribute('data-luca-frame-glass');
    root.removeAttribute('data-luca-backdrop');
    root.removeAttribute('data-luca-theme');
    clearInlineMnProperties(root, palette);
    root.setAttribute('data-shell', 'classic');
    root.classList.add('dark');
    root.classList.remove('light');
    root.style.colorScheme = 'dark';
    root.style.backgroundColor = '#08080a';
    if (metaTheme) metaTheme.content = '#08080a';
    writePersisted(state, palette);
    return palette;
  }

  root.setAttribute('data-shell', 'desktop');
  root.classList.toggle('dark', palette.isDark);
  root.classList.toggle('light', !palette.isDark);
  root.style.colorScheme = palette.isDark ? 'dark' : 'light';
  root.style.removeProperty('background-color');
  root.setAttribute('data-luca-shell', '');
  root.setAttribute('data-luca-frame', 'solid');
  root.setAttribute('data-luca-theme', palette.id);
  root.removeAttribute('data-luca-frame-glass');
  root.removeAttribute('data-luca-backdrop');

  for (const [key, value] of Object.entries(palette.vars)) {
    root.style.setProperty(key, value);
  }

  // Keep mobile status bar / browser chrome aligned with the frame floor.
  const floorHex = palette.preview.frame;
  if (metaTheme) metaTheme.content = floorHex;

  writePersisted(state, palette);
  return palette;
}

interface ThemeStoreState extends PersistedTheme {
  resolvedDark: boolean;
  activePaletteId: PaletteId;
  setMode: (mode: AppearanceMode) => void;
  setDarkPalette: (id: DarkPaletteId) => void;
  setLightPalette: (id: LightPaletteId) => void;
  setPairedTheme: (dark: DarkPaletteId, light: LightPaletteId) => void;
  setEmptyCenterpiece: (kind: EmptyCenterpiece) => void;
  setEmptyStageBg: (bg: EmptyStageBg) => void;
  setLivingInkMode: (mode: LivingInkMode) => void;
  applyCurrentToDom: () => void;
  toggleAppearance: () => void;
  init: () => () => void;
}

const initial = readPersistedTheme();
const initialPalette = resolveActivePalette(initial);

export const useThemeStore = create<ThemeStoreState>((set, get) => {
  const commit = (patch: Partial<PersistedTheme>) => {
    changeThemeGently(() => {
      const cur = get();
      const next: PersistedTheme = {
        mode: patch.mode ?? cur.mode,
        darkPalette: patch.darkPalette ?? cur.darkPalette,
        lightPalette: patch.lightPalette ?? cur.lightPalette,
        emptyCenterpiece: patch.emptyCenterpiece ?? cur.emptyCenterpiece,
        emptyStageBg: patch.emptyStageBg ?? cur.emptyStageBg,
        livingInkMode: patch.livingInkMode ?? cur.livingInkMode,
      };
      const palette = applyThemeToDom(next);
      set({
        ...next,
        resolvedDark: palette.isDark,
        activePaletteId: palette.id,
      });
    });
  };

  return {
    ...initial,
    resolvedDark: initialPalette.isDark,
    activePaletteId: initialPalette.id,
    setMode: (mode) => commit({ mode }),
    setDarkPalette: (darkPalette) => commit({ darkPalette }),
    setLightPalette: (lightPalette) => commit({ lightPalette }),
    setPairedTheme: (darkPalette, lightPalette) => commit({ darkPalette, lightPalette }),
    setEmptyCenterpiece: (emptyCenterpiece) => commit({ emptyCenterpiece }),
    setEmptyStageBg: (emptyStageBg) => commit({ emptyStageBg }),
    setLivingInkMode: (livingInkMode) => {
      const cur = get();
      const next: PersistedTheme = {
        mode: cur.mode,
        darkPalette: cur.darkPalette,
        lightPalette: cur.lightPalette,
        emptyCenterpiece: cur.emptyCenterpiece,
        emptyStageBg: cur.emptyStageBg,
        livingInkMode,
      };
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-living-ink-mode', livingInkMode);
      }
      const palette = resolveActivePalette(next);
      writePersisted(next, palette);
      set({ livingInkMode });
    },
    applyCurrentToDom: () => {
      const palette = applyThemeToDom(get());
      set({ resolvedDark: palette.isDark, activePaletteId: palette.id });
    },
    toggleAppearance: () => {
      const cur = get();
      commit({ mode: cur.resolvedDark ? 'light' : 'dark' });
    },
    init: () => {
      const cur = get();
      const palette = applyThemeToDom(cur);
      set({ resolvedDark: palette.isDark, activePaletteId: palette.id });

      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return () => {};
      }
      const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => {
        changeThemeGently(() => {
          const p = applyThemeToDom(get());
          set({ resolvedDark: p.isDark, activePaletteId: p.id });
        });
      };
      darkMq.addEventListener?.('change', onChange);
      return () => {
        darkMq.removeEventListener?.('change', onChange);
      };
    },
  };
});
