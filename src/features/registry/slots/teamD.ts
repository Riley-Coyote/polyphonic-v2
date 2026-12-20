import { lazy } from 'react';
import type { FeatureSlotBundle } from '../types';

const AgentHabitsTab = lazy(() => import('@/features/habits/AgentHabitsTab'));

/** Team D frontend slot (Commons Collaborations & Habits by Example). Register strictly via React.lazy(). */
export const teamDSlot: FeatureSlotBundle = {
  team: 'teamD',
  agentRoomTabs: [
    {
      id: 'habits',
      label: 'Habits',
      order: 40,
      component: AgentHabitsTab,
    },
  ],
};
