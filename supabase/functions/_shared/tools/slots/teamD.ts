import { approveHabitDraftExecutor, teachHabitTool } from "../habits.ts";
import type { ToolPluginSlot } from "../types.ts";

/** Team D slot (Commons Collaborations & Habits by Example). Owned exclusively by Team D. */
export const teamDSlot: ToolPluginSlot = {
  team: "teamD",
  tools: [teachHabitTool],
  draftExecutors: {
    "polyphonic_habits:approve_habit": approveHabitDraftExecutor,
  },
};
