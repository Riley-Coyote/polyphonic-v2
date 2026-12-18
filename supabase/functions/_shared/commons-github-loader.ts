/**
 * Deno-only helper that loads a signed-in user's public GitHub repositories
 * through the Lovable app-user connector for AI profile curation.
 * Kept out of `_shared/commons-profile-curation.ts` so Vitest unit tests
 * can import the pure curation logic without Deno `npm:` specifiers.
 */
import { getConnectionKeyForUser } from "./appUserConnections.ts";
import { projectGithubRepos, type LinkedRepo } from "./linked-accounts-rules.ts";
import { ProviderError, providerCall } from "./linked-accounts.ts";

export async function loadUserGithubReposForCuration(
  userId: string,
): Promise<{ repos: LinkedRepo[]; note?: string }> {
  try {
    const key = await getConnectionKeyForUser(userId, "github");
    if (!key) return { repos: [] };
    const raw = await providerCall(
      userId,
      "github",
      key,
      "/user/repos?per_page=30&sort=updated&visibility=public&affiliation=owner",
      { method: "GET", headers: { Accept: "application/vnd.github+json" } },
    );
    return { repos: projectGithubRepos(raw) };
  } catch (err) {
    if (err instanceof ProviderError && err.reconnectRequired) {
      return {
        repos: [],
        note: "GitHub access needs to be reconnected from your profile settings.",
      };
    }
    return {
      repos: [],
      note: "Could not read public GitHub repositories right now.",
    };
  }
}
