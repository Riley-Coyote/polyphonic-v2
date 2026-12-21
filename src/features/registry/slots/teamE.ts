import { lazy } from 'react';
import { MessagesSquare } from 'lucide-react';
import type { FeatureSlotBundle } from '../types';

const ChannelsHubPage = lazy(() => import('@/features/messaging-channels/ChannelsHubPage'));
const MessagingChannelsConnectedSection = lazy(
  () => import('@/features/messaging-channels/MessagingChannelsConnectedSection'),
);

/**
 * Team E frontend slot (Telegram, Discord, Slack & WhatsApp Bridges).
 * Register strictly via React.lazy() so initial launch payload adds 0 KiB.
 */
export const teamESlot: FeatureSlotBundle = {
  team: 'teamE',
  routes: [
    {
      id: 'messaging-channels',
      path: '/channels',
      shellPlace: 'settings',
      component: ChannelsHubPage,
    },
  ],
  settingsRailLinks: [
    {
      id: 'channels',
      label: 'Messaging channels',
      path: '/channels',
      group: 'Agent system',
      icon: MessagesSquare,
      order: 26,
    },
  ],
  connectedAppsSections: [
    {
      id: 'messaging-channels-summary',
      order: 20,
      sectionNumber: '05',
      component: MessagingChannelsConnectedSection,
    },
  ],
};
