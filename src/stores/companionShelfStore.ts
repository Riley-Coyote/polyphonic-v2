import { create } from 'zustand';

export type CompanionShelfTab = 'live' | 'state' | 'creations' | 'saved';
export type CompanionTopStage = 'mind' | 'collapsed';

export interface SavedPromptItem {
  id: string;
  title: string;
  body: string;
  createdAt: string;
}

export interface SavedMessageItem {
  id: string;
  role: 'user' | 'assistant';
  excerpt: string;
  savedAt: string;
}

interface PersistedShelf {
  activeTab: CompanionShelfTab;
  topStage: CompanionTopStage;
  savedPrompts: SavedPromptItem[];
  savedMessagesByThread: Record<string, SavedMessageItem[]>;
  marginNoteByThread: Record<string, string>;
}

const STORAGE_KEY = 'polyphonic:companion-shelf:v1';

const DEFAULT_PERSISTED: PersistedShelf = {
  activeTab: 'live',
  topStage: 'mind',
  savedPrompts: [],
  savedMessagesByThread: {},
  marginNoteByThread: {},
};

function readPersisted(): PersistedShelf {
  if (typeof window === 'undefined') return DEFAULT_PERSISTED;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedShelf>;
    const tab = parsed.activeTab;
    const activeTab: CompanionShelfTab =
      tab === 'live' || tab === 'state' || tab === 'creations' || tab === 'saved' ? tab : 'live';
    const topStage: CompanionTopStage = parsed.topStage === 'collapsed' ? 'collapsed' : 'mind';
    return {
      activeTab,
      topStage,
      savedPrompts: Array.isArray(parsed.savedPrompts) ? parsed.savedPrompts.slice(0, 60) : [],
      savedMessagesByThread:
        parsed.savedMessagesByThread && typeof parsed.savedMessagesByThread === 'object'
          ? parsed.savedMessagesByThread
          : {},
      marginNoteByThread:
        parsed.marginNoteByThread && typeof parsed.marginNoteByThread === 'object'
          ? parsed.marginNoteByThread
          : {},
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

function persist(state: PersistedShelf): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode errors cleanly.
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

interface CompanionShelfState extends PersistedShelf {
  setActiveTab: (tab: CompanionShelfTab) => void;
  setTopStage: (stage: CompanionTopStage) => void;
  toggleTopStage: () => void;
  addSavedPrompt: (title: string, body: string) => void;
  removeSavedPrompt: (id: string) => void;
  toggleSaveMessage: (threadId: string, item: Omit<SavedMessageItem, 'savedAt'>) => void;
  removeSavedMessage: (threadId: string, messageId: string) => void;
  setMarginNote: (threadId: string, text: string) => void;
}

const initial = readPersisted();

function snapshotOf(s: CompanionShelfState): PersistedShelf {
  return {
    activeTab: s.activeTab,
    topStage: s.topStage,
    savedPrompts: s.savedPrompts,
    savedMessagesByThread: s.savedMessagesByThread,
    marginNoteByThread: s.marginNoteByThread,
  };
}

export const useCompanionShelfStore = create<CompanionShelfState>((set) => ({
  ...initial,

  setActiveTab: (activeTab) =>
    set((s) => {
      const next = { ...s, activeTab };
      persist(snapshotOf(next));
      return { activeTab };
    }),

  setTopStage: (topStage) =>
    set((s) => {
      const next = { ...s, topStage };
      persist(snapshotOf(next));
      return { topStage };
    }),

  toggleTopStage: () =>
    set((s) => {
      const topStage: CompanionTopStage = s.topStage === 'mind' ? 'collapsed' : 'mind';
      const next = { ...s, topStage };
      persist(snapshotOf(next));
      return { topStage };
    }),

  addSavedPrompt: (title, body) =>
    set((s) => {
      const cleanBody = body.trim();
      if (!cleanBody) return s;
      const cleanTitle = title.trim() || cleanBody.slice(0, 44);
      const item: SavedPromptItem = {
        id: makeId('prm'),
        title: cleanTitle,
        body: cleanBody,
        createdAt: new Date().toISOString(),
      };
      const savedPrompts = [item, ...s.savedPrompts].slice(0, 60);
      const next = { ...s, savedPrompts };
      persist(snapshotOf(next));
      return { savedPrompts };
    }),

  removeSavedPrompt: (id) =>
    set((s) => {
      const savedPrompts = s.savedPrompts.filter((p) => p.id !== id);
      const next = { ...s, savedPrompts };
      persist(snapshotOf(next));
      return { savedPrompts };
    }),

  toggleSaveMessage: (threadId, item) =>
    set((s) => {
      if (!threadId || !item.id) return s;
      const cur = s.savedMessagesByThread[threadId] ?? [];
      const exists = cur.some((m) => m.id === item.id);
      const updated = exists
        ? cur.filter((m) => m.id !== item.id)
        : [{ ...item, savedAt: new Date().toISOString() }, ...cur].slice(0, 40);
      const savedMessagesByThread = { ...s.savedMessagesByThread, [threadId]: updated };
      const next = { ...s, savedMessagesByThread };
      persist(snapshotOf(next));
      return { savedMessagesByThread };
    }),

  removeSavedMessage: (threadId, messageId) =>
    set((s) => {
      const cur = s.savedMessagesByThread[threadId] ?? [];
      const updated = cur.filter((m) => m.id !== messageId);
      const savedMessagesByThread = { ...s.savedMessagesByThread, [threadId]: updated };
      const next = { ...s, savedMessagesByThread };
      persist(snapshotOf(next));
      return { savedMessagesByThread };
    }),

  setMarginNote: (threadId, text) =>
    set((s) => {
      if (!threadId) return s;
      const marginNoteByThread = { ...s.marginNoteByThread, [threadId]: text };
      const next = { ...s, marginNoteByThread };
      persist(snapshotOf(next));
      return { marginNoteByThread };
    }),
}));

/** Dispatches a clean custom event that inserts a saved prompt straight into the active composer. */
export function dispatchInsertPrompt(text: string): void {
  if (typeof window === 'undefined' || !text.trim()) return;
  window.dispatchEvent(new CustomEvent('polyphonic:insert-prompt', { detail: { text } }));
}

/** Dispatches a clean custom event to jump smoothly to a saved message inside the active chat. */
export function dispatchJumpToMessage(messageId: string): void {
  if (typeof window === 'undefined' || !messageId) return;
  window.dispatchEvent(new CustomEvent('polyphonic:jump-message', { detail: { messageId } }));
}
