import { lazy } from 'react';
import type { FeatureSlotBundle } from '../types';

const CraftWorkshopPanel = lazy(() => import('@/features/craft/CraftWorkshopPanel'));

/** Team C frontend slot (Multi-Day Craft & Multi-Mind Circles). Register strictly via React.lazy(). */
export const teamCSlot: FeatureSlotBundle = {
  team: 'teamC',
  profileScheduleTabs: [
    {
      id: 'craft',
      label: 'Craft',
      order: 20,
      component: CraftWorkshopPanel,
    },
  ],
  agentRoomTabs: [
    {
      id: 'craft',
      label: 'Craft',
      order: 20,
      component: CraftWorkshopPanel,
    },
  ],
};
