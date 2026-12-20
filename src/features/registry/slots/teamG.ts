import { lazy } from 'react';
import type { FeatureSlotBundle } from '../types';

const TastePanel = lazy(() => import('@/features/taste/TastePanel'));
const TasteConnectedSection = lazy(() => import('@/features/taste/TasteConnectedSection'));
const FigmaAndPublishingConnectedSection = lazy(
  () => import('@/features/publishing/FigmaAndPublishingConnectedSection'),
);
const XThreadStudio = lazy(() => import('@/features/publishing/XThreadStudio'));
const BlogDraftStudio = lazy(() => import('@/features/publishing/BlogDraftStudio'));
const SubstackDraftKitStudio = lazy(
  () => import('@/features/publishing/SubstackDraftKitStudio'),
);

/**
 * Team G frontend slot (Creative, Cultural & Publishing Life: Cap #10).
 * Registered strictly via React.lazy() so initial launch payload adds 0 KiB.
 */
export const teamGSlot: FeatureSlotBundle = {
  team: 'teamG',
  profileViewSlots: [
    {
      id: 'taste-culture',
      label: 'Taste & Culture',
      order: 20,
      component: TastePanel,
    },
  ],
  connectedAppsSections: [
    {
      id: 'taste-culture-sources',
      order: 50,
      sectionNumber: '08',
      component: TasteConnectedSection,
    },
    {
      id: 'figma-and-publishing',
      order: 60,
      sectionNumber: '09',
      component: FigmaAndPublishingConnectedSection,
    },
  ],
  publishModalDestinations: [
    {
      id: 'x-threads',
      label: 'X Thread',
      description: 'Multi-post X thread with 280-char validation & draft-first approval',
      order: 10,
      component: XThreadStudio,
    },
    {
      id: 'blog-draft',
      label: 'Ghost & Blog',
      description: 'Draft-only post for Ghost, WordPress, or GitHub Markdown blog',
      order: 20,
      component: BlogDraftStudio,
    },
    {
      id: 'substack-kit',
      label: 'Substack Kit',
      description: 'Rich-text copy, .html/.md export & direct Substack New Draft',
      order: 30,
      component: SubstackDraftKitStudio,
    },
  ],
};
