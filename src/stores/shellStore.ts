import type { ReactNode } from 'react';
import { create } from 'zustand';
import { FEATURE_SHELL_PLACES } from '@/features/registry';

export type ShellPlaceId =
  | 'chats'
  | 'agents'
  | 'mail'
  | 'memory'
  | 'commons'
  | 'research'
  | 'profile'
  | 'settings';

export type SplitSecondaryKind = 'picker' | 'thread' | 'group';

export interface SplitPaneState {
  enabled: boolean;
  focusedPane: 'primary' | 'secondary';
  secondaryKind: SplitSecondaryKind;
  secondaryId: string | null;
  secondaryTitle: string;
  /** Fraction (0.25–0.75) for primary left pane width. */
  ratio: number;
}

export interface LipOverride {
  /** Plain page title when centerNode isn't provided. */
  title?: string;
  /** Optional parent home crumb shown as `home / title`. */
  parent?: string;
  /** Optional custom centered interactive node (e.g. ChatTargetPicker). */
  centerNode?: ReactNode;
  /** Quiet 15px icon actions pinned to the lip's right end. */
  actionsNode?: ReactNode;
  /** Secondary actions / presence glyph left of actionsNode. */
  presenceNode?: ReactNode;
  /** Route pathname that set this override; prevents stale parent clears wiping child mounts. */
  ownerPath?: string;
}

interface ShellState {
  lip: LipOverride;
  rightCardWidth: number;
  railPeeking: boolean;
  split: SplitPaneState;
  researchQuerySeed: { query: string; family?: string | null; nonce: number } | null;
  historyEntries: string[];
  historyIndex: number;

  setLip: (next: LipOverride) => void;
  clearLip: () => void;
  setRightCardWidth: (width: number) => void;
  setRailPeeking: (peeking: boolean) => void;

  toggleSplit: () => void;
  closeSplit: () => void;
  setSplitFocused: (pane: 'primary' | 'secondary') => void;
  openInSecondaryPane: (kind: SplitSecondaryKind, id: string | null, title?: string) => void;
  setSplitRatio: (ratio: number) => void;

  seedResearchQuery: (query: string, family?: string | null) => void;
  clearResearchQuerySeed: () => void;

  recordRoute: (key: string, action?: 'PUSH' | 'POP' | 'REPLACE') => void;
  stepHistory: (delta: -1 | 1) => void;
}

export function resolveShellPlace(pathname: string): ShellPlaceId {
  if (
    pathname.startsWith('/chat')
    || pathname.startsWith('/groups')
    || pathname.startsWith('/group')
    || pathname.startsWith('/projects')
    || pathname.startsWith('/canvas')
    || pathname.startsWith('/workspace')
    || pathname.startsWith('/checkpoints')
  ) {
    return 'chats';
  }
  if (
    pathname.startsWith('/agents')
    || pathname.startsWith('/settings/agents/')
    || pathname.startsWith('/profile/identity')
    || pathname.startsWith('/profile/revisions')
    || pathname.startsWith('/imessage')
  ) {
    return 'agents';
  }
  if (pathname === '/mail' || pathname.startsWith('/mail/')) {
    return 'mail';
  }
  if (
    pathname.startsWith('/memory')
    || pathname.startsWith('/journal')
    || pathname.startsWith('/notebook')
    || pathname.startsWith('/mind')
    || pathname.startsWith('/dashboard')
    || pathname.startsWith('/import')
  ) {
    return 'memory';
  }
  if (
    pathname.startsWith('/commons')
    || pathname.startsWith('/u/')
    || pathname.startsWith('/@')
  ) {
    return 'commons';
  }
  if (pathname.startsWith('/research')) {
    return 'research';
  }
  if (pathname === '/profile') {
    return 'profile';
  }
  if (
    pathname.startsWith('/settings')
    || pathname.startsWith('/profile/skills')
    || pathname.startsWith('/profile/schedule')
  ) {
    return 'settings';
  }
  for (const entry of FEATURE_SHELL_PLACES) {
    if (entry.prefix && (pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`))) {
      return entry.place;
    }
  }
  return 'chats';
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return true;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

export function formatShortcut(mac: string, other: string): string {
  return isMacPlatform() ? mac : other;
}

export const SHELL_FRAME_RAIL_WIDTH = 220;
export const SHELL_FRAME_PLACES_WIDTH = 44;
export const SHELL_FRAME_LIP_HEIGHT = 36;
export const SHELL_FRAME_EDGE = 6;

const DEFAULT_SPLIT: SplitPaneState = {
  enabled: false,
  focusedPane: 'primary',
  secondaryKind: 'picker',
  secondaryId: null,
  secondaryTitle: 'Choose a conversation',
  ratio: 0.5,
};

export const useShellStore = create<ShellState>((set) => ({
  lip: {},
  rightCardWidth: 0,
  railPeeking: false,
  split: DEFAULT_SPLIT,
  researchQuerySeed: null,
  historyEntries: [],
  historyIndex: -1,

  setLip: (lip) =>
    set({
      lip: {
        ...lip,
        ownerPath: lip.ownerPath ?? (typeof window !== 'undefined' ? window.location.pathname : undefined),
      },
    }),
  clearLip: () => set({ lip: {} }),
  setRightCardWidth: (rightCardWidth) =>
    set((s) => (s.rightCardWidth === rightCardWidth ? s : { rightCardWidth })),
  setRailPeeking: (railPeeking) =>
    set((s) => (s.railPeeking === railPeeking ? s : { railPeeking })),

  toggleSplit: () =>
    set((s) => ({
      split: s.split.enabled
        ? { ...s.split, enabled: false, focusedPane: 'primary' }
        : { ...s.split, enabled: true },
    })),
  closeSplit: () =>
    set((s) => ({
      split: { ...s.split, enabled: false, focusedPane: 'primary' },
    })),
  setSplitFocused: (focusedPane) =>
    set((s) => (s.split.focusedPane === focusedPane ? s : { split: { ...s.split, focusedPane } })),
  openInSecondaryPane: (secondaryKind, secondaryId, secondaryTitle) =>
    set((s) => ({
      split: {
        ...s.split,
        enabled: true,
        focusedPane: 'secondary',
        secondaryKind,
        secondaryId,
        secondaryTitle: secondaryTitle ?? (secondaryKind === 'picker' ? 'Choose a conversation' : 'Conversation'),
      },
    })),
  setSplitRatio: (ratio) =>
    set((s) => ({
      split: { ...s.split, ratio: Math.min(0.75, Math.max(0.25, ratio)) },
    })),

  seedResearchQuery: (query, family = null) =>
    set({ researchQuerySeed: { query, family, nonce: Date.now() } }),
  clearResearchQuerySeed: () => set({ researchQuerySeed: null }),

  recordRoute: (key, action = 'POP') =>
    set((s) => {
      if (s.historyEntries[s.historyIndex] === key) return s;
      if (action === 'REPLACE' && s.historyIndex >= 0) {
        const historyEntries = [...s.historyEntries];
        historyEntries[s.historyIndex] = key;
        return { historyEntries };
      }
      if (action === 'POP') {
        const index = s.historyEntries.lastIndexOf(key);
        if (index >= 0) return { historyIndex: index };
      }
      const next = [...s.historyEntries.slice(0, s.historyIndex + 1), key].slice(-80);
      return { historyEntries: next, historyIndex: next.length - 1 };
    }),
  stepHistory: (delta) =>
    set((s) => {
      const nextIdx = s.historyIndex + delta;
      if (nextIdx < 0 || nextIdx >= s.historyEntries.length) return s;
      return { historyIndex: nextIdx };
    }),
}));
