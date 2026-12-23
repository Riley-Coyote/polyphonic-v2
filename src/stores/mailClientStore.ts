import { create } from 'zustand';
import type { MindMailbox } from '@/features/mind-mail/types';

export interface MailComposePreset {
  mailboxId?: string;
  to?: string;
  subject?: string;
  body?: string;
}

interface MailClientState {
  mailboxes: MindMailbox[];
  workerConfigured: boolean;
  loaded: boolean;
  refreshNonce: number;
  composeOpen: boolean;
  composePreset: MailComposePreset | null;
  setMailboxes: (mailboxes: MindMailbox[], workerConfigured?: boolean) => void;
  bumpRefresh: () => void;
  openCompose: (preset?: MailComposePreset) => void;
  closeCompose: () => void;
  reset: () => void;
}

export const useMailClientStore = create<MailClientState>((set) => ({
  mailboxes: [],
  workerConfigured: true,
  loaded: false,
  refreshNonce: 0,
  composeOpen: false,
  composePreset: null,
  setMailboxes: (mailboxes, workerConfigured) =>
    set((prev) => ({
      mailboxes,
      workerConfigured: workerConfigured ?? prev.workerConfigured,
      loaded: true,
    })),
  bumpRefresh: () => set((prev) => ({ refreshNonce: prev.refreshNonce + 1 })),
  openCompose: (preset) => set({ composeOpen: true, composePreset: preset ?? null }),
  closeCompose: () => set({ composeOpen: false, composePreset: null }),
  reset: () =>
    set({
      mailboxes: [],
      workerConfigured: true,
      loaded: false,
      refreshNonce: 0,
      composeOpen: false,
      composePreset: null,
    }),
}));

export function selectMailAttentionCount(state: MailClientState): number {
  let total = 0;
  for (const mb of state.mailboxes) {
    total += (mb.unread_count ?? 0) + (mb.pending_drafts ?? 0);
  }
  return total;
}
