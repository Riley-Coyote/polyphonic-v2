/**
 * Pure lazy feature route declarations (zero icon/UI runtime imports).
 *
 * `App.tsx` imports `FEATURE_ROUTES` from here instead of `./index` so the
 * entry bundle never pulls `lucide-react` (`vendor-icons`) into `index.html`
 * modulepreloads on `/` or `/commons`.
 */

import { lazy } from 'react';
import type { FeatureRouteSlot } from './types';

const MindMailSettingsPage = lazy(() => import('@/features/mind-mail/MindMailSettingsPage'));
const MailWorkspacePage = lazy(() => import('@/features/mind-mail/MailWorkspacePage'));
const ChannelsHubPage = lazy(() => import('@/features/messaging-channels/ChannelsHubPage'));
const KnowledgeVaultsSettingsPage = lazy(
  () => import('@/features/vaults/KnowledgeVaultsSettingsPage'),
);
const DailyRhythmSettingsPage = lazy(
  () => import('@/features/rhythm/DailyRhythmSettingsPage'),
);

export const teamARoutes: FeatureRouteSlot[] = [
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
];

export const teamERoutes: FeatureRouteSlot[] = [
  {
    id: 'messaging-channels',
    path: '/channels',
    shellPlace: 'settings',
    component: ChannelsHubPage,
  },
];

export const teamFRoutes: FeatureRouteSlot[] = [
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
];

export const FEATURE_ROUTES: readonly FeatureRouteSlot[] = [
  ...teamARoutes,
  ...teamERoutes,
  ...teamFRoutes,
];

export function normalizeShellRoutePrefix(routePath: string): string {
  const staticPart = routePath.split(/\/[:*]/)[0].replace(/\/+$/, '');
  return staticPart;
}
