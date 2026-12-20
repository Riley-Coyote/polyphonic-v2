import { useEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import {
  useViewTabStore,
  type MemoryTab,
  type MindTab,
  type ProfileTab,
} from '@/stores/viewTabStore';
import { useShellStore } from '@/stores/shellStore';

const MEMORY_MAP: Record<string, MemoryTab> = {
  memories: 'Memories',
  overview: 'Memories',
  engrams: 'Engrams',
  beliefs: 'Beliefs',
  graph: 'Graph',
  mind: 'Graph',
  imports: 'Imports',
  settings: 'Settings',
};

const MIND_MAP: Record<string, MindTab> = {
  overview: 'Overview',
  thoughts: 'Thoughts',
  dreams: 'Dreams',
  wanderings: 'Wanderings',
  insights: 'Insights',
  reflections: 'Reflections',
  beliefs: 'Beliefs',
  activity: 'Activity',
};

const PROFILE_MAP: Record<string, ProfileTab> = {
  portrait: 'Portrait',
  personality: 'Personality',
  communication: 'Communication',
  emotions: 'Emotions',
  values: 'Values',
  relationships: 'Relationships',
  cognition: 'Cognition',
  growth: 'Growth',
  shadow: 'Shadow',
};

/**
 * Syncs URL query params (`?tab=…`, `?mode=digest`) into `viewTabStore` and
 * records route visits for the lip's `< >` history buttons so refreshes and
 * back/forward navigation always land on the exact sub-view.
 */
export function useShellTabSync() {
  const location = useLocation();
  const action = useNavigationType();
  const setMemoryTab = useViewTabStore((s) => s.setMemoryTab);
  const setMnemosMode = useViewTabStore((s) => s.setMnemosMode);
  const setMindTab = useViewTabStore((s) => s.setMindTab);
  const setProfileTab = useViewTabStore((s) => s.setProfileTab);
  const recordRoute = useShellStore((s) => s.recordRoute);
  const clearLip = useShellStore((s) => s.clearLip);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    // Each browser entry has its own key, even on Chat → Commons → Chat.
    // Changing just the frame retains the key and never adds a history step.
    recordRoute(location.key, action);

    const rawTab = (params.get('tab') || '').toLowerCase();
    const rawMode = (params.get('mode') || '').toLowerCase();

    if (location.pathname.startsWith('/memory')) {
      if (rawMode === 'digest') {
        setMnemosMode('digest');
      } else if (rawTab && MEMORY_MAP[rawTab]) {
        setMnemosMode('browse');
        setMemoryTab(MEMORY_MAP[rawTab]);
      } else if (rawMode === 'browse') {
        setMnemosMode('browse');
      }
    } else if (location.pathname.startsWith('/mind')) {
      if (rawTab && MIND_MAP[rawTab]) {
        setMindTab(MIND_MAP[rawTab]);
      }
    } else if (location.pathname === '/profile') {
      if (rawTab && PROFILE_MAP[rawTab]) {
        setProfileTab(PROFILE_MAP[rawTab]);
      }
    }
  }, [location.key, location.pathname, location.search, action, recordRoute, setMemoryTab, setMnemosMode, setMindTab, setProfileTab]);

  // Clear stale route-level lip overrides only when they belong to a previous route.
  // Because React flushes child effects before parent effects, checking `ownerPath`
  // prevents wiping a newly mounted route's `setLip(...)` override.
  useEffect(() => {
    const currentOwner = useShellStore.getState().lip.ownerPath;
    if (currentOwner && currentOwner !== location.pathname && currentOwner !== window.location.pathname) {
      clearLip();
    }
  }, [location.pathname, clearLip]);
}
