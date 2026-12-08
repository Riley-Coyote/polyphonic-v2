import { create } from 'zustand';
import { useShellVersionStore } from '@/stores/shellVersionStore';

export type AppearanceMode = 'system' | 'dark' | 'light';
export type DarkPaletteId = 'vitesse-black' | 'void' | 'ash' | 'graphite' | 'slate';
export type LightPaletteId = 'paper' | 'alabaster' | 'warm-paper';
export type PaletteId = DarkPaletteId | LightPaletteId;
export type FrameMaterial = 'solid' | 'glass';
export type GlassBackdropId = 'dusk' | 'ocean' | 'orbital' | 'mist';
export type EmptyCenterpiece = 'orb' | 'eyes';
export type EmptyStageBg = 'liquid' | 'contours' | 'quiet';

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
    note: 'True black frame with lifted quiet surface',
    isDark: true,
    vars: {
      '--mn-floor': '0 0% 0%',
      '--mn-recess': '0 0% 1.6%',
      '--mn-surface': '0 0% 2.4%',
      '--mn-raised': '0 0% 4.7%',
      '--mn-hover': '0 0% 8.2%',
      '--mn-glass': '0 0% 0%',
      '--mn-border': '40 4.1% 14.3%',
      '--mn-border-strong': '40 4% 29.4%',
      '--mn-ink': '44 12% 84%',
      '--mn-ink-muted': '40 5% 63%',
      '--mn-ink-faint': '40 4% 50%',
      '--mn-ink-ghost': '40 3.5% 35%',
      '--mn-focus': '40 4% 50%',
    },
    preview: { frame: '#000000', card: '#060606', ink: '#dbd7ca', muted: '#9c9990' },
  },
  void: {
    id: 'void',
    label: 'Void',
    note: 'Cool true black with crisp neutral ink',
    isDark: true,
    vars: {
      '--mn-floor': '0 0% 0%',
      '--mn-recess': '240 12% 1%',
      '--mn-surface': '240 9% 2.2%',
      '--mn-raised': '240 7% 3.5%',
      '--mn-hover': '240 5% 6.5%',
      '--mn-glass': '0 0% 0%',
      '--mn-border': '220 5.6% 10.5%',
      '--mn-border-strong': '220 4% 17%',
      '--mn-ink': '210 11% 93%',
      '--mn-ink-muted': '210 2.5% 71%',
      '--mn-ink-faint': '200 1.5% 53%',
      '--mn-ink-ghost': '210 1.5% 39%',
      '--mn-focus': '200 1.5% 53%',
    },
    preview: { frame: '#000000', card: '#050506', ink: '#ebedef', muted: '#b4b6b8' },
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
      '--mn-glass': '0 0% 6%',
      '--mn-border': '0 0% 16.9%',
      '--mn-border-strong': '0 0% 22%',
      '--mn-ink': '45 14% 95%',
      '--mn-ink-muted': '45 4% 76%',
      '--mn-ink-faint': '50 3.5% 58%',
      '--mn-ink-ghost': '0 1% 44%',
      '--mn-focus': '50 3.5% 58%',
    },
    preview: { frame: '#0e0e0e', card: '#171717', ink: '#f4f3f0', muted: '#c4c3bf' },
  },
  graphite: {
    id: 'graphite',
    label: 'Graphite',
    note: 'Balanced deep slate for long sessions',
    isDark: true,
    vars: {
      '--mn-floor': '240 7.7% 5.1%',
      '--mn-recess': '240 6% 4.1%',
      '--mn-surface': '240 5.9% 6.7%',
      '--mn-raised': '240 4.8% 8.6%',
      '--mn-hover': '240 5.9% 10.6%',
      '--mn-glass': '240 7% 5%',
      '--mn-border': '240 2.9% 14.5%',
      '--mn-border-strong': '240 2.9% 20.6%',
      '--mn-ink': '240 14% 92.7%',
      '--mn-ink-muted': '240 2.7% 62.5%',
      '--mn-ink-faint': '240 2.2% 55.1%',
      '--mn-ink-ghost': '240 2.6% 37.5%',
      '--mn-focus': '240 2.2% 55.1%',
    },
    preview: { frame: '#0d0d0f', card: '#101012', ink: '#eaeaef', muted: '#9d9da2' },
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
      '--mn-glass': '210 5% 6%',
      '--mn-border': '216 5.6% 17.5%',
      '--mn-border-strong': '216 4.5% 21.8%',
      '--mn-ink': '0 0% 94.9%',
      '--mn-ink-muted': '0 0% 76.1%',
      '--mn-ink-faint': '0 0% 63.9%',
      '--mn-ink-ghost': '0 0% 43.9%',
      '--mn-focus': '0 0% 63.9%',
    },
    preview: { frame: '#060608', card: '#1b1c1d', ink: '#f2f2f2', muted: '#c2c2c2' },
  },
};

export const LIGHT_PALETTES: Record<LightPaletteId, PaletteDefinition> = {
  paper: {
    id: 'paper',
    label: 'Paper',
    note: 'Soft daylight sheet on stone recess',
    isDark: false,
    vars: {
      '--mn-floor': '36 8% 95.2%',
      '--mn-recess': '36 7% 91%',
      '--mn-surface': '40 28% 98.8%',
      '--mn-raised': '36 9% 94.5%',
      '--mn-hover': '36 8% 92.6%',
      '--mn-glass': '36 8% 93.8%',
      '--mn-border': '36 8% 90.8%',
      '--mn-border-strong': '36 8% 83.5%',
      '--mn-ink': '230 12.5% 9.4%',
      '--mn-ink-muted': '223.6 8.3% 26.1%',
      '--mn-ink-faint': '224 7.3% 40.6%',
      '--mn-ink-ghost': '222.9 6% 54.5%',
      '--mn-focus': '224 7.3% 40.6%',
    },
    preview: { frame: '#eceae6', card: '#fcfbf9', ink: '#15161b', muted: '#3d4048' },
  },
  alabaster: {
    id: 'alabaster',
    label: 'Alabaster',
    note: 'Crisp pure white sheet on clean grey',
    isDark: false,
    vars: {
      '--mn-floor': '220 10% 96%',
      '--mn-recess': '220 9% 92%',
      '--mn-surface': '0 0% 100%',
      '--mn-raised': '220 10% 95.2%',
      '--mn-hover': '220 9% 93%',
      '--mn-glass': '220 10% 95%',
      '--mn-border': '220 9% 90%',
      '--mn-border-strong': '220 8% 82%',
      '--mn-ink': '224 14% 9%',
      '--mn-ink-muted': '222 8% 28%',
      '--mn-ink-faint': '222 6% 43%',
      '--mn-ink-ghost': '222 5% 58%',
      '--mn-focus': '222 6% 43%',
    },
    preview: { frame: '#e9ebee', card: '#ffffff', ink: '#14161a', muted: '#42464f' },
  },
  'warm-paper': {
    id: 'warm-paper',
    label: 'Studio Paper',
    note: 'Slightly deeper contrast on cool linen',
    isDark: false,
    vars: {
      '--mn-floor': '38 14% 94%',
      '--mn-recess': '38 12% 89.2%',
      '--mn-surface': '40 28% 97.6%',
      '--mn-raised': '38 14% 92.8%',
      '--mn-hover': '38 11% 90.8%',
      '--mn-glass': '38 12% 92%',
      '--mn-border': '38 10% 87.5%',
      '--mn-border-strong': '36 10% 79%',
      '--mn-ink': '225 14% 10%',
      '--mn-ink-muted': '222 9% 25%',
      '--mn-ink-faint': '220 7% 39%',
      '--mn-ink-ghost': '220 5% 52%',
      '--mn-focus': '220 7% 39%',
    },
    preview: { frame: '#e6e3dd', card: '#faf9f6', ink: '#16181d', muted: '#3a3e46' },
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

export const GLASS_BACKDROPS: Array<{
  id: GlassBackdropId;
  label: string;
  swatch: string;
}> = [
  {
    id: 'dusk',
    label: 'Dusk',
    swatch:
      'radial-gradient(ellipse 95% 65% at 72% 24%, rgba(238, 198, 174, 0.92), transparent 68%), radial-gradient(ellipse 80% 60% at 20% 22%, rgba(208, 176, 162, 0.72), transparent 66%), linear-gradient(180deg, #b69488 0%, #7c5952 46%, #312427 100%)',
  },
  {
    id: 'ocean',
    label: 'Horizon',
    swatch:
      'radial-gradient(ellipse 92% 64% at 68% 22%, rgba(190, 212, 232, 0.9), transparent 68%), radial-gradient(ellipse 75% 58% at 18% 30%, rgba(130, 160, 186, 0.75), transparent 65%), linear-gradient(180deg, #91a9bf 0%, #4e6982 48%, #182330 100%)',
  },
  {
    id: 'orbital',
    label: 'Orbital',
    swatch:
      'radial-gradient(ellipse 95% 62% at 38% 18%, rgba(102, 152, 208, 0.88), transparent 66%), radial-gradient(ellipse 75% 55% at 84% 72%, rgba(188, 168, 146, 0.45), transparent 65%), linear-gradient(180deg, #1b3150 0%, #101e33 52%, #080d16 100%)',
  },
  {
    id: 'mist',
    label: 'Silver Mist',
    swatch:
      'radial-gradient(ellipse 90% 62% at 32% 20%, rgba(226, 228, 234, 0.88), transparent 66%), radial-gradient(ellipse 80% 56% at 78% 72%, rgba(110, 116, 126, 0.72), transparent 68%), linear-gradient(180deg, #b5b9c2 0%, #656a74 50%, #1d1f24 100%)',
  },
];

const STORAGE_KEY = 'polyphonic:theme-v2';
const FOUC_CACHE_KEY = 'polyphonic-theme-cache';
const EMPTY_STAGE_BG_KEY = 'polyphonic:emptyStageBg';

function isEmptyStageBg(value: unknown): value is EmptyStageBg {
  return value === 'liquid' || value === 'contours' || value === 'quiet';
}

interface PersistedTheme {
  mode: AppearanceMode;
  darkPalette: DarkPaletteId;
  lightPalette: LightPaletteId;
  frame: FrameMaterial;
  backdrop: GlassBackdropId;
  emptyCenterpiece: EmptyCenterpiece;
  emptyStageBg: EmptyStageBg;
}

const DEFAULT_THEME: PersistedTheme = {
  mode: 'dark',
  darkPalette: 'vitesse-black',
  lightPalette: 'paper',
  frame: 'solid',
  backdrop: 'dusk',
  emptyCenterpiece: 'orb',
  emptyStageBg: 'liquid',
};

function readPersisted(): PersistedTheme {
  try {
    const dedicatedBg = localStorage.getItem(EMPTY_STAGE_BG_KEY);
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return isEmptyStageBg(dedicatedBg)
        ? { ...DEFAULT_THEME, emptyStageBg: dedicatedBg }
        : DEFAULT_THEME;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedTheme>;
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
      frame: parsed.frame === 'glass' || parsed.frame === 'solid'
        ? parsed.frame
        : DEFAULT_THEME.frame,
      backdrop: parsed.backdrop && GLASS_BACKDROPS.some((b) => b.id === parsed.backdrop)
        ? parsed.backdrop
        : DEFAULT_THEME.backdrop,
      emptyCenterpiece: parsed.emptyCenterpiece === 'eyes' || parsed.emptyCenterpiece === 'orb'
        ? parsed.emptyCenterpiece
        : DEFAULT_THEME.emptyCenterpiece,
      emptyStageBg: isEmptyStageBg(dedicatedBg)
        ? dedicatedBg
        : isEmptyStageBg(parsed.emptyStageBg)
          ? parsed.emptyStageBg
          : DEFAULT_THEME.emptyStageBg,
    };
  } catch {
    return DEFAULT_THEME;
  }
}

function writePersisted(next: PersistedTheme, activePalette: PaletteDefinition) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    localStorage.setItem(EMPTY_STAGE_BG_KEY, next.emptyStageBg);
    localStorage.setItem(
      FOUC_CACHE_KEY,
      JSON.stringify({
        isDark: activePalette.isDark,
        theme: activePalette.id,
        frame: next.frame,
        backdrop: next.backdrop,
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

function getReduceTransparency(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

export function resolveActivePalette(
  state: Pick<PersistedTheme, 'mode' | 'darkPalette' | 'lightPalette'>,
  systemDark = getSystemDark(),
): PaletteDefinition {
  const isDark = state.mode === 'dark' ? true : state.mode === 'light' ? false : systemDark;
  return isDark ? DARK_PALETTES[state.darkPalette] : LIGHT_PALETTES[state.lightPalette];
}

export function applyThemeToDom(state: PersistedTheme): PaletteDefinition {
  const palette = resolveActivePalette(state);
  if (typeof document === 'undefined') return palette;

  const root = document.documentElement;
  const shellVersion = useShellVersionStore.getState().version;
  const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');

  if (shellVersion === 'classic') {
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

  const effectiveGlass = state.frame === 'glass' && !getReduceTransparency();
  if (effectiveGlass) {
    root.setAttribute('data-luca-frame-glass', 'backdrop');
    root.setAttribute('data-luca-backdrop', state.backdrop);
  } else {
    root.removeAttribute('data-luca-frame-glass');
    root.removeAttribute('data-luca-backdrop');
  }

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
  setFrame: (frame: FrameMaterial) => void;
  setBackdrop: (backdrop: GlassBackdropId) => void;
  setEmptyCenterpiece: (kind: EmptyCenterpiece) => void;
  setEmptyStageBg: (bg: EmptyStageBg) => void;
  applyCurrentToDom: () => void;
  toggleAppearance: () => void;
  init: () => () => void;
}

const initial = readPersisted();
const initialPalette = resolveActivePalette(initial);

export const useThemeStore = create<ThemeStoreState>((set, get) => {
  const commit = (patch: Partial<PersistedTheme>) => {
    const cur = get();
    const next: PersistedTheme = {
      mode: patch.mode ?? cur.mode,
      darkPalette: patch.darkPalette ?? cur.darkPalette,
      lightPalette: patch.lightPalette ?? cur.lightPalette,
      frame: patch.frame ?? cur.frame,
      backdrop: patch.backdrop ?? cur.backdrop,
      emptyCenterpiece: patch.emptyCenterpiece ?? cur.emptyCenterpiece,
      emptyStageBg: patch.emptyStageBg ?? cur.emptyStageBg,
    };
    const palette = applyThemeToDom(next);
    set({
      ...next,
      resolvedDark: palette.isDark,
      activePaletteId: palette.id,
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
    setFrame: (frame) => commit({ frame }),
    setBackdrop: (backdrop) => commit({ backdrop }),
    setEmptyCenterpiece: (emptyCenterpiece) => commit({ emptyCenterpiece }),
    setEmptyStageBg: (emptyStageBg) => commit({ emptyStageBg }),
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
      const transMq = window.matchMedia('(prefers-reduced-transparency: reduce)');
      const onChange = () => {
        const s = get();
        const p = applyThemeToDom(s);
        set({ resolvedDark: p.isDark, activePaletteId: p.id });
      };
      darkMq.addEventListener?.('change', onChange);
      transMq.addEventListener?.('change', onChange);
      return () => {
        darkMq.removeEventListener?.('change', onChange);
        transMq.removeEventListener?.('change', onChange);
      };
    },
  };
});
