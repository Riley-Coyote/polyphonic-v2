/**
 * Central Tool & Draft-Executor Plugin Registry (Wave 0).
 *
 * Aggregates all 8 per-team slots (`slots/teamA.ts`..`slots/teamH.ts`) and
 * exposes clean helpers consumed once by `anima-tool-execute/index.ts` and
 * `ext-draft-action/index.ts`.
 */

import {
  draftExecutorKey,
  getRuntimeDraftExecutor,
  type DraftExecutor,
} from "../external-vault/drafts.ts";
import type {
  ToolPluginDefinition,
  ToolPluginEnableContext,
  ToolPluginSlot,
} from "./types.ts";
import { teamASlot } from "./slots/teamA.ts";
import { teamBSlot } from "./slots/teamB.ts";
import { teamCSlot } from "./slots/teamC.ts";
import { teamDSlot } from "./slots/teamD.ts";
import { teamESlot } from "./slots/teamE.ts";
import { teamFSlot } from "./slots/teamF.ts";
import { teamGSlot } from "./slots/teamG.ts";
import { teamHSlot } from "./slots/teamH.ts";

export type {
  ToolFunctionSchema,
  ToolPluginDefinition,
  ToolPluginEnableContext,
  ToolPluginExecutionContext,
  ToolPluginSlot,
} from "./types.ts";

export const TOOL_PLUGIN_SLOTS: readonly ToolPluginSlot[] = [
  teamASlot,
  teamBSlot,
  teamCSlot,
  teamDSlot,
  teamESlot,
  teamFSlot,
  teamGSlot,
  teamHSlot,
];

export const ALL_TOOL_PLUGINS: readonly ToolPluginDefinition[] =
  TOOL_PLUGIN_SLOTS.flatMap((slot) => slot.tools);

const pluginLookup = new Map<string, ToolPluginDefinition>();
for (const plugin of ALL_TOOL_PLUGINS) {
  pluginLookup.set(plugin.name, plugin);
  for (const alias of plugin.aliases ?? []) {
    pluginLookup.set(alias, plugin);
  }
}

const slotDraftExecutors = new Map<string, DraftExecutor>();
for (const slot of TOOL_PLUGIN_SLOTS) {
  if (!slot.draftExecutors) continue;
  for (const [key, executor] of Object.entries(slot.draftExecutors)) {
    slotDraftExecutors.set(key.trim().toLowerCase(), executor);
  }
}

export function findToolPlugin(name: string): ToolPluginDefinition | null {
  return pluginLookup.get(name) ?? null;
}

export async function getEnabledToolPlugins(
  ctx: ToolPluginEnableContext,
): Promise<ToolPluginDefinition[]> {
  if (ALL_TOOL_PLUGINS.length === 0) return [];
  const enabled: ToolPluginDefinition[] = [];
  for (const plugin of ALL_TOOL_PLUGINS) {
    if (!plugin.isEnabled) {
      enabled.push(plugin);
      continue;
    }
    try {
      if (await plugin.isEnabled(ctx)) {
        enabled.push(plugin);
      }
    } catch (err) {
      console.warn(`[tools-registry] isEnabled failed for ${plugin.name}:`, err);
    }
  }
  return enabled;
}

export function getPluginPromptLines(plugins: readonly ToolPluginDefinition[]): string {
  return plugins
    .map((p) => p.promptLine.trim())
    .filter(Boolean)
    .join("\n");
}

export function getPluginPromptRules(plugins: readonly ToolPluginDefinition[]): string {
  return plugins
    .map((p) => (p.promptRule ?? "").trim())
    .filter(Boolean)
    .join("\n");
}

export function getRegisteredDraftExecutor(
  provider: string,
  actionKind: string,
): DraftExecutor | null {
  const key = draftExecutorKey(provider, actionKind);
  return getRuntimeDraftExecutor(provider, actionKind) ?? slotDraftExecutors.get(key) ?? null;
}
