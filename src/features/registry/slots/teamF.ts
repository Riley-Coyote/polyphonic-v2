import { lazy } from 'react';
import type { FeatureSlotBundle } from '../types';
import { teamFRoutes } from '../routes';

const KnowledgeVaultsPanel = lazy(() => import('@/features/vaults/KnowledgeVaultsPanel'));
const KnowledgeVaultsConnectedSection = lazy(
  () => import('@/features/vaults/KnowledgeVaultsConnectedSection'),
);
const DailyRhythmPanel = lazy(() => import('@/features/rhythm/DailyRhythmPanel'));
const DailyRhythmConnectedSection = lazy(
  () => import('@/features/rhythm/DailyRhythmConnectedSection'),
);

/** Team F frontend slot (Knowledge Vaults & Daily Rhythm). Register strictly via React.lazy(). */
export const teamFSlot: FeatureSlotBundle = {
  team: 'teamF',
  importsTabSlots: [
    {
      id: 'knowledge-vaults',
      label: 'Knowledge Vaults',
      order: 10,
      component: KnowledgeVaultsPanel,
    },
  ],
  profileScheduleTabs: [
    {
      id: 'daily-rhythm',
      label: 'Daily Rhythm',
      order: 30,
      component: DailyRhythmPanel,
    },
  ],
  connectedAppsSections: [
    {
      id: 'knowledge-vaults',
      order: 30,
      sectionNumber: '06',
      component: KnowledgeVaultsConnectedSection,
    },
    {
      id: 'daily-rhythm',
      order: 40,
      sectionNumber: '07',
      component: DailyRhythmConnectedSection,
    },
  ],
  routes: teamFRoutes,
};
