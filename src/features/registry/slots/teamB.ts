import { lazy } from 'react';
import type { FeatureSlotBundle } from '../types';

const LazySensoryMemoryRoomTab = lazy(() =>
  import('@/features/sensory-memory/SensoryMemoryGallery').then((m) => ({
    default: m.SensoryMemoryGallery,
  })),
);

/** Team B frontend slot (Visual & Audio Memory). Registered strictly via React.lazy(). */
export const teamBSlot: FeatureSlotBundle = {
  team: 'teamB',
  agentRoomTabs: [
    {
      id: 'sensory',
      label: 'Sights & sounds',
      order: 35,
      component: LazySensoryMemoryRoomTab,
    },
  ],
};
