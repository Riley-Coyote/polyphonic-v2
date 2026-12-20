import { lazy } from 'react';
import type { FeatureSlotBundle } from '../types';

const GithubBuilderSettingsSection = lazy(
  () => import('@/features/github-builder/GithubBuilderSettingsSection'),
);
const CaptureTokensSettingsSection = lazy(
  () => import('@/features/portability/CaptureTokensSettingsSection'),
);

/** Team H frontend slot (Deeper GitHub & Portability). Register strictly via React.lazy(). */
export const teamHSlot: FeatureSlotBundle = {
  team: 'teamH',
  connectedAppsSections: [
    {
      id: 'teamH-github-builder',
      order: 40,
      component: GithubBuilderSettingsSection,
    },
    {
      id: 'teamH-capture-tokens',
      order: 50,
      component: CaptureTokensSettingsSection,
    },
  ],
};
