import { create } from 'zustand';

export interface CommonsBadgeSnapshot {
  userId: string | null;
  pendingCount: number;
  avatarUrl: string | null;
  avatarCleared: boolean;
}

interface CommonsBadgeState extends CommonsBadgeSnapshot {
  syncFromCommons: (patch: Partial<CommonsBadgeSnapshot>) => void;
  hydrateFromStorage: (userId: string | null) => void;
  reset: () => void;
}

const INITIAL_STATE: CommonsBadgeSnapshot = {
  userId: null,
  pendingCount: 0,
  avatarUrl: null,
  avatarCleared: false,
};

function readCachedCommonsBadge(userId: string): Partial<CommonsBadgeSnapshot> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`polyphonic:commons:state:v17:${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      posts?: Array<{ status?: string; provenanceStatus?: string }>;
      profiles?: Array<{ id?: string; avatarUrl?: string | null; avatarCleared?: boolean }>;
    } | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const pendingCount = Array.isArray(parsed.posts)
      ? parsed.posts.filter(
          (p) => p && p.status === 'pending_review' && p.provenanceStatus !== 'exhibition',
        ).length
      : 0;
    const ownProfile = Array.isArray(parsed.profiles)
      ? parsed.profiles.find((p) => p && p.id === `commons-user-${userId}`)
      : undefined;
    return {
      userId,
      pendingCount,
      avatarUrl: typeof ownProfile?.avatarUrl === 'string' ? ownProfile.avatarUrl : null,
      avatarCleared: Boolean(ownProfile?.avatarCleared),
    };
  } catch {
    return null;
  }
}

/**
 * Lightweight badge & own-avatar mirror for ShellPlaces so signed-in routes
 * (`/chat`, `/groups`, `/memory`, `/agents`) never statically pull the 167 KB
 * `commonsStore` chunk just to draw a pending dot or account avatar.
 */
export const useCommonsBadgeStore = create<CommonsBadgeState>((set, get) => ({
  ...INITIAL_STATE,
  syncFromCommons: (patch) =>
    set((prev) => ({
      userId: patch.userId !== undefined ? patch.userId : prev.userId,
      pendingCount:
        patch.pendingCount !== undefined
          ? Math.max(0, Math.floor(patch.pendingCount))
          : prev.pendingCount,
      avatarUrl: patch.avatarUrl !== undefined ? patch.avatarUrl : prev.avatarUrl,
      avatarCleared:
        patch.avatarCleared !== undefined ? Boolean(patch.avatarCleared) : prev.avatarCleared,
    })),
  hydrateFromStorage: (userId) => {
    if (!userId) {
      set(INITIAL_STATE);
      return;
    }
    if (get().userId === userId) return;
    const cached = readCachedCommonsBadge(userId);
    if (cached) {
      set({
        userId,
        pendingCount: cached.pendingCount ?? 0,
        avatarUrl: cached.avatarUrl ?? null,
        avatarCleared: Boolean(cached.avatarCleared),
      });
    } else {
      set({ ...INITIAL_STATE, userId });
    }
  },
  reset: () => set(INITIAL_STATE),
}));

export function syncCommonsBadge(patch: Partial<CommonsBadgeSnapshot>): void {
  useCommonsBadgeStore.getState().syncFromCommons(patch);
}
