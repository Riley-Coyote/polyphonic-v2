/**
 * Frontend Feature Registry Types (Wave 0).
 *
 * Every Wave 1 and Wave 2 team registers its UI surfaces strictly inside its
 * own `src/features/registry/slots/teamX.ts` file using `React.lazy()` so:
 *   1. Parallel teams NEVER collide on `App.tsx`, `shellStore.ts`, `AgentRoomView.tsx`,
 *      `SettingsRail.tsx`, `ConnectedAppsSettings.tsx`, `ProfileScheduleView.tsx`,
 *      `ImportsTab.tsx`, `ProfileView.tsx`, or `PublishArtifactToWorksModal.tsx`.
 *   2. Initial launch payload stays strictly under 500 KiB gzip (0 KiB eager feature code).
 */

import type { ComponentType, LazyExoticComponent } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Artifact } from '@/stores/artifactStore';

export type RegistryShellPlaceId =
  | 'chats'
  | 'agents'
  | 'mail'
  | 'memory'
  | 'commons'
  | 'research'
  | 'profile'
  | 'settings';

export type SettingsRailGroupHeading =
  | 'You'
  | 'Experience'
  | 'Agent system'
  | 'Application'
  | 'Advanced';

export interface FeatureRouteSlot {
  id: string;
  path: string;
  component: LazyExoticComponent<ComponentType<Record<string, unknown>>>;
  /** Wrap in ProtectedRoute (default true). */
  protected?: boolean;
  /** Pass skipTokenGate to ProtectedRoute (default false). */
  skipTokenGate?: boolean;
  /** Wrap inside AppShell (default true). */
  shell?: boolean;
  /** Optional ShellSplitWrapper primary label. */
  splitPrimaryLabel?: string;
  /** Optional shell place mapping for resolveShellPlace(). */
  shellPlace?: RegistryShellPlaceId;
}

export interface ShellPlaceMatchSlot {
  prefix: string;
  place: RegistryShellPlaceId;
}

export interface AgentRoomTabComponentProps {
  agentId: string;
  agentName: string;
  isPreview?: boolean;
}

export interface AgentRoomTabSlot {
  id: string;
  label: string;
  order?: number;
  component: LazyExoticComponent<ComponentType<AgentRoomTabComponentProps>>;
}

export interface SettingsRailLinkSlot {
  id: string;
  label: string;
  path: string;
  group: SettingsRailGroupHeading;
  match?: string[];
  icon?: LucideIcon;
  order?: number;
}

export interface ConnectedAppsSectionSlot {
  id: string;
  order?: number;
  /** Sequential section number rendered on Settings -> Connected apps (after native 01..03). */
  sectionNumber?: string;
  component: LazyExoticComponent<ComponentType<Record<string, unknown>>>;
}

export interface ProfileScheduleTabProps {
  agentId: string;
  agentName: string;
}

export interface ProfileScheduleTabSlot {
  id: string;
  label: string;
  order?: number;
  component: LazyExoticComponent<ComponentType<ProfileScheduleTabProps>>;
}

export interface ImportsTabSlotProps {
  agentId: string;
}

export interface ImportsTabSlot {
  id: string;
  label: string;
  order?: number;
  component: LazyExoticComponent<ComponentType<ImportsTabSlotProps>>;
}

export interface ProfileViewSlotProps {
  agentId: string;
}

export interface ProfileViewSlot {
  id: string;
  label: string;
  order?: number;
  component: LazyExoticComponent<ComponentType<ProfileViewSlotProps>>;
}

export interface PublishDestinationProps {
  artifact: Artifact;
  onClose: () => void;
}

export interface PublishDestinationSlot {
  id: string;
  label: string;
  description?: string;
  order?: number;
  component: LazyExoticComponent<ComponentType<PublishDestinationProps>>;
}

export interface FeatureSlotBundle {
  team: string;
  routes?: FeatureRouteSlot[];
  shellPlaces?: ShellPlaceMatchSlot[];
  agentRoomTabs?: AgentRoomTabSlot[];
  settingsRailLinks?: SettingsRailLinkSlot[];
  connectedAppsSections?: ConnectedAppsSectionSlot[];
  profileScheduleTabs?: ProfileScheduleTabSlot[];
  importsTabSlots?: ImportsTabSlot[];
  profileViewSlots?: ProfileViewSlot[];
  publishModalDestinations?: PublishDestinationSlot[];
}
