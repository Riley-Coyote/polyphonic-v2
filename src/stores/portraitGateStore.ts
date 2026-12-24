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

async function safeBoundedRowCount(
  query: () => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<number> {
  try {
    const res = await query();
    if (res.error) return 0;
    return Array.isArray(res.data) ? res.data.length : 0;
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
      // Stage 1: cheap 1-row existence checks. Most established accounts already
      // have a portrait or completed import, so skip scanning memory tables entirely.
      const [profileHits, completedImports] = await Promise.all([
        safeBoundedRowCount(() =>
          supabase
            .from('psychological_profile')
            .select('id')
            .eq('user_id', userId)
            .not('updated_at', 'is', null)
            .limit(1),
        ),
        safeBoundedRowCount(() =>
          supabase
            .from('chat_imports')
            .select('id')
            .eq('user_id', userId)
            .eq('status', 'completed')
            .limit(1),
        ),
      ]);

      if (profileHits >= 1 || completedImports >= 1) {
        set({
          unlocked: true,
          loading: false,
          checkedUserId: userId,
        });
        return true;
      }

      // Stage 2: bounded probes capped at each unlock threshold instead of
      // running full-table exact counts across thousands of records.
      const [validMemories, activeEngrams, activeBeliefs] = await Promise.all([
        safeBoundedRowCount(() =>
          supabase
            .from('memories')
            .select('id')
            .eq('user_id', userId)
            .eq('is_deleted', false)
            .is('content_hidden_at', null)
            .neq('content_integrity_status', 'rejected')
            .limit(PORTRAIT_MEMORY_TARGET),
        ),
        safeBoundedRowCount(() =>
          supabase
            .from('engrams')
            .select('id')
            .eq('user_id', userId)
            .eq('state', 'active')
            .is('content_hidden_at', null)
            .neq('content_integrity_status', 'rejected')
            .limit(PORTRAIT_ENGRAM_TARGET),
        ),
        safeBoundedRowCount(() =>
          supabase
            .from('beliefs')
            .select('id')
            .eq('user_id', userId)
            .eq('active', true)
            .is('content_hidden_at', null)
            .neq('content_integrity_status', 'rejected')
            .limit(PORTRAIT_BELIEF_TARGET),
        ),
      ]);

      const evaluated = evaluatePortraitGate({
        hasProfile: false,
        completedImports: 0,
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
