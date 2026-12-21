import { lazy } from 'react';
import { Mail } from 'lucide-react';
import type { FeatureSlotBundle } from '../types';

const MindMailTab = lazy(() => import('@/features/mind-mail/MindMailTab'));
const MindMailConnectedSection = lazy(
  () => import('@/features/mind-mail/MindMailConnectedSection'),
);
const MindMailSettingsPage = lazy(() => import('@/features/mind-mail/MindMailSettingsPage'));
const MailWorkspacePage = lazy(() => import('@/features/mind-mail/MailWorkspacePage'));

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
  routes: [
    {
      id: 'mind-mail-workspace',
      path: '/mail',
      shellPlace: 'mail',
      component: MailWorkspacePage,
    },
    {
      id: 'mind-mail-settings',
      path: '/settings/mail',
      shellPlace: 'settings',
      component: MindMailSettingsPage,
    },
  ],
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
