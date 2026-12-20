/**
 * Team H Tool & Draft-Executor Slot (Deeper GitHub Presence & Portability).
 *
 * Owned exclusively by Team H. Consumed automatically by:
 * - `anima-tool-execute/index.ts` (bounded GitHub read tools + draft-only issue/PR review + showcase hydrator)
 * - `ext-draft-action/index.ts` (`github_builder:create_issue`, `github_builder:create_pr_review`)
 */

import {
  createGithubCreateIssueExecutor,
  createGithubCreatePrReviewExecutor,
} from "../../github-builder/client.ts";
import { createGithubBuilderTools } from "../github.ts";
import type { ToolPluginSlot } from "../types.ts";

export const teamHSlot: ToolPluginSlot = {
  team: "teamH",
  tools: createGithubBuilderTools(),
  draftExecutors: {
    "github_builder:create_issue": createGithubCreateIssueExecutor(),
    "github_builder:create_pr_review": createGithubCreatePrReviewExecutor(),
  },
};
