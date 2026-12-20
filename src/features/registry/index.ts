/**
 * Central Frontend Feature Registry (Wave 0).
 *
 * Collects all 8 per-team lazy slot bundles so host surfaces wire once and
 * parallel teams never collide on shared router/shell/page files.
 */

import type {
  AgentRoomTabSlot,
  ConnectedAppsSectionSlot,
  FeatureRouteSlot,
  FeatureSlotBundle,
  ImportsTabSlot,
  ProfileScheduleTabSlot,
  ProfileViewSlot,
  PublishDestinationSlot,
  SettingsRailLinkSlot,
  ShellPlaceMatchSlot,
} from './types';
import { teamASlot } from './slots/teamA';
import { teamBSlot } from './slots/teamB';
import { teamCSlot } from './slots/teamC';
import { teamDSlot } from './slots/teamD';
import { teamESlot } from './slots/teamE';
import { teamFSlot } from './slots/teamF';
import { teamGSlot } from './slots/teamG';
import { teamHSlot } from './slots/teamH';

export type * from './types';

export const FEATURE_SLOT_BUNDLES: readonly FeatureSlotBundle[] = [
  teamASlot,
  teamBSlot,
  teamCSlot,
  teamDSlot,
  teamESlot,
  teamFSlot,
  teamGSlot,
  teamHSlot,
];

function byOrder<T extends { order?: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export const FEATURE_ROUTES: readonly FeatureRouteSlot[] =
  FEATURE_SLOT_BUNDLES.flatMap((b) => b.routes ?? []);

export function normalizeShellRoutePrefix(routePath: string): string {
  const staticPart = routePath.split(/\/[:*]/)[0].replace(/\/+$/, '');
  return staticPart;
}

export const FEATURE_SHELL_PLACES: readonly ShellPlaceMatchSlot[] = [
  ...FEATURE_SLOT_BUNDLES.flatMap((b) => b.shellPlaces ?? []).map((entry) => ({
    ...entry,
    prefix: entry.prefix.replace(/\/+$/, ''),
  })),
  ...FEATURE_ROUTES
    .filter((r): r is FeatureRouteSlot & { shellPlace: NonNullable<FeatureRouteSlot['shellPlace']> } => Boolean(r.shellPlace))
    .map((r) => ({ prefix: normalizeShellRoutePrefix(r.path), place: r.shellPlace }))
    .filter((entry) => entry.prefix.length > 0),
];

export const FEATURE_AGENT_ROOM_TABS: readonly AgentRoomTabSlot[] = byOrder(
  FEATURE_SLOT_BUNDLES.flatMap((b) => b.agentRoomTabs ?? []),
);

export const FEATURE_SETTINGS_RAIL_LINKS: readonly SettingsRailLinkSlot[] = byOrder(
  FEATURE_SLOT_BUNDLES.flatMap((b) => b.settingsRailLinks ?? []),
);

export const FEATURE_CONNECTED_APPS_SECTIONS: readonly ConnectedAppsSectionSlot[] = byOrder(
  FEATURE_SLOT_BUNDLES.flatMap((b) => b.connectedAppsSections ?? []),
);

export const FEATURE_PROFILE_SCHEDULE_TABS: readonly ProfileScheduleTabSlot[] = byOrder(
  FEATURE_SLOT_BUNDLES.flatMap((b) => b.profileScheduleTabs ?? []),
);

export const FEATURE_IMPORTS_TAB_SLOTS: readonly ImportsTabSlot[] = byOrder(
  FEATURE_SLOT_BUNDLES.flatMap((b) => b.importsTabSlots ?? []),
);

export const FEATURE_PROFILE_VIEW_SLOTS: readonly ProfileViewSlot[] = byOrder(
  FEATURE_SLOT_BUNDLES.flatMap((b) => b.profileViewSlots ?? []),
);

export const FEATURE_PUBLISH_MODAL_DESTINATIONS: readonly PublishDestinationSlot[] = byOrder(
  FEATURE_SLOT_BUNDLES.flatMap((b) => b.publishModalDestinations ?? []),
);
