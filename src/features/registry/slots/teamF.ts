import { lazy } from 'react';
import type { FeatureSlotBundle } from '../types';

const KnowledgeVaultsPanel = lazy(() => import('@/features/vaults/KnowledgeVaultsPanel'));
const KnowledgeVaultsConnectedSection = lazy(
  () => import('@/features/vaults/KnowledgeVaultsConnectedSection'),
);
const KnowledgeVaultsSettingsPage = lazy(
  () => import('@/features/vaults/KnowledgeVaultsSettingsPage'),
);
const DailyRhythmPanel = lazy(() => import('@/features/rhythm/DailyRhythmPanel'));
const DailyRhythmConnectedSection = lazy(
  () => import('@/features/rhythm/DailyRhythmConnectedSection'),
);
const DailyRhythmSettingsPage = lazy(() => import('@/features/rhythm/DailyRhythmSettingsPage'));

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
  routes: [
    {
      id: 'knowledge-vaults-route',
      path: '/settings/vaults',
      shellPlace: 'settings',
      component: KnowledgeVaultsSettingsPage,
    },
    {
      id: 'daily-rhythm-route',
      path: '/settings/rhythm',
      shellPlace: 'settings',
      component: DailyRhythmSettingsPage,
    },
  ],
};
