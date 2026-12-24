import { lazy } from 'react';
import { Mail } from 'lucide-react';
import type { FeatureSlotBundle } from '../types';
import { teamARoutes } from '../routes';

const MindMailTab = lazy(() => import('@/features/mind-mail/MindMailTab'));
const MindMailConnectedSection = lazy(
  () => import('@/features/mind-mail/MindMailConnectedSection'),
);

/** Team A frontend slot (Personal Mind Email: @mnemos.world). Strictly React.lazy(). */
export const teamASlot: FeatureSlotBundle = {
  team: 'teamA',
  agentRoomTabs: [
    {
      id: 'mail',
      label: 'Mail',
      order: 10,
      component: MindMailTab,
    },
  ],
  connectedAppsSections: [
    {
      id: 'mind-mail-summary',
      order: 10,
      sectionNumber: '04',
      component: MindMailConnectedSection,
    },
  ],
  routes: teamARoutes,
  settingsRailLinks: [
    {
      id: 'mind-mail',
      label: 'Agent Mail',
      path: '/settings/mail',
      group: 'Agent system',
      icon: Mail,
      order: 25,
    },
  ],
};
