import { proposeCraftProjectTool } from "../craft.ts";
import type { ToolPluginSlot } from "../types.ts";

/** Team C slot (Multi-Day Craft & Multi-Mind Circles). Owned exclusively by Team C. */
export const teamCSlot: ToolPluginSlot = {
  team: "teamC",
  tools: [proposeCraftProjectTool],
  draftExecutors: {},
};
