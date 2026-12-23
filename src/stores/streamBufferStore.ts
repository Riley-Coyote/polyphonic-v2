import { create } from 'zustand';

interface StreamBufferState {
  content: string;
  thinking: string;
  setContent: (content: string) => void;
  setThinking: (thinking: string) => void;
  setBoth: (content: string, thinking: string) => void;
  reset: () => void;
}

/**
 * Isolated high-frequency streaming buffer for active token output.
 *
 * Kept separate from `useThreadStore` so per-token updates (30–60x/s) only
 * notify leaf streaming views (`<StreamingTurnRow />`) and never trigger
 * selector evaluations across mounted `<MessageItem />` rows or sidebar rails.
 */
export const useStreamBufferStore = create<StreamBufferState>((set) => ({
  content: '',
  thinking: '',
  setContent: (content) => set((state) => (state.content === content ? state : { content })),
  setThinking: (thinking) => set((state) => (state.thinking === thinking ? state : { thinking })),
  setBoth: (content, thinking) =>
    set((state) =>
      state.content === content && state.thinking === thinking
        ? state
        : { content, thinking },
    ),
  reset: () =>
    set((state) =>
      state.content === '' && state.thinking === ''
        ? state
        : { content: '', thinking: '' },
    ),
}));
