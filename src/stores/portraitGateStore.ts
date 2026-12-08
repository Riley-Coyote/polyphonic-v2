import { create } from 'zustand';

export const PORTRAIT_MEMORY_TARGET = 25;
export const PORTRAIT_ENGRAM_TARGET = 30;
export const PORTRAIT_BELIEF_TARGET = 5;

export interface PortraitGateCounts {
  hasProfile: boolean;
  completedImports: number;
  validMemories: number;
  activeEngrams: number;
  activeBeliefs: number;
}

export function evaluatePortraitGate(counts: PortraitGateCounts): boolean {
  if (counts.hasProfile) return true;
  if (counts.completedImports >= 1) return true;
  if (counts.validMemories >= PORTRAIT_MEMORY_TARGET) return true;
  if (
    counts.activeEngrams >= PORTRAIT_ENGRAM_TARGET
    && counts.activeBeliefs >= PORTRAIT_BELIEF_TARGET
  ) {
    return true;
  }
  return false;
}

async function safeCount(
  query: () => PromiseLike<{ count: number | null; error: unknown }>,
): Promise<number> {
  try {
    const res = await query();
    if (res.error) return 0;
    return typeof res.count === 'number' && Number.isFinite(res.count) ? res.count : 0;
  } catch {
    return 0;
  }
}

export interface PortraitGateState {
  unlocked: boolean;
  loading: boolean;
  checkedUserId: string | null;
  memoryCount: number;
  engramCount: number;
  beliefCount: number;
  target: number;
  manuallyUnlocked: boolean;
  check: (userId: string, opts?: { force?: boolean }) => Promise<boolean>;
  markUnlocked: () => void;
  reset: () => void;
}

export const usePortraitGateStore = create<PortraitGateState>((set, get) => ({
  unlocked: false,
  loading: false,
  checkedUserId: null,
  memoryCount: 0,
  engramCount: 0,
  beliefCount: 0,
  target: PORTRAIT_MEMORY_TARGET,
  manuallyUnlocked: false,

  check: async (userId, opts) => {
    if (!userId) {
      set({
        unlocked: false,
        loading: false,
        checkedUserId: null,
        memoryCount: 0,
        engramCount: 0,
        beliefCount: 0,
        manuallyUnlocked: false,
      });
      return false;
    }

    const prev = get();
    const sameUser = prev.checkedUserId === userId;
    if (!opts?.force && sameUser && !prev.loading) {
      return prev.unlocked;
    }

    set({
      loading: true,
      ...(sameUser ? {} : { unlocked: false, manuallyUnlocked: false }),
    });

    try {
      const { supabase } = await import('@/integrations/supabase/client');
      const [profileCount, completedImports, validMemories, activeEngrams, activeBeliefs] =
        await Promise.all([
          safeCount(() =>
            supabase
              .from('psychological_profile')
              .select('id', { count: 'exact', head: true })
              .eq('user_id', userId)
              .not('updated_at', 'is', null),
          ),
          safeCount(() =>
            supabase
              .from('chat_imports')
              .select('id', { count: 'exact', head: true })
              .eq('user_id', userId)
              .eq('status', 'completed'),
          ),
          safeCount(() =>
            supabase
              .from('memories')
              .select('id', { count: 'exact', head: true })
              .eq('user_id', userId)
              .eq('is_deleted', false)
              .is('content_hidden_at', null)
              .neq('content_integrity_status', 'rejected'),
          ),
          safeCount(() =>
            supabase
              .from('engrams')
              .select('id', { count: 'exact', head: true })
              .eq('user_id', userId)
              .eq('state', 'active')
              .is('content_hidden_at', null)
              .neq('content_integrity_status', 'rejected'),
          ),
          safeCount(() =>
            supabase
              .from('beliefs')
              .select('id', { count: 'exact', head: true })
              .eq('user_id', userId)
              .eq('active', true)
              .is('content_hidden_at', null)
              .neq('content_integrity_status', 'rejected'),
          ),
        ]);

      const evaluated = evaluatePortraitGate({
        hasProfile: profileCount >= 1,
        completedImports,
        validMemories,
        activeEngrams,
        activeBeliefs,
      });
      const current = get();
      const stickyUnlock = current.manuallyUnlocked && (current.checkedUserId === userId || current.checkedUserId === null);
      const unlocked = evaluated || stickyUnlock;

      set({
        unlocked,
        loading: false,
        checkedUserId: userId,
        memoryCount: validMemories,
        engramCount: activeEngrams,
        beliefCount: activeBeliefs,
      });
      return unlocked;
    } catch {
      const current = get();
      const stickyUnlock = current.manuallyUnlocked && current.checkedUserId === userId;
      set({
        unlocked: stickyUnlock,
        loading: false,
        checkedUserId: userId,
      });
      return stickyUnlock;
    }
  },

  markUnlocked: () => {
    const userId = get().checkedUserId;
    set({ unlocked: true, loading: false, manuallyUnlocked: true });
    if (userId) {
      void get().check(userId, { force: true });
    }
  },

  reset: () => {
    set({
      unlocked: false,
      loading: false,
      checkedUserId: null,
      memoryCount: 0,
      engramCount: 0,
      beliefCount: 0,
      manuallyUnlocked: false,
    });
  },
}));
