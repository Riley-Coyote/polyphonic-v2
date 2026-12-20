import { rhythmDraftExecutors, rhythmTools } from "../rhythm.ts";
import type { ToolPluginSlot } from "../types.ts";

/** Team F slot (Knowledge Vaults & Daily Rhythm). Owned exclusively by Team F. */
export const teamFSlot: ToolPluginSlot = {
  team: "teamF",
  tools: rhythmTools,
  draftExecutors: rhythmDraftExecutors,
};
