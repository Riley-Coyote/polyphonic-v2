/**
 * Runtime safe-tool dispatcher for Multi-Day Background Craft.
 *
 * Strictly executes ONLY tools allowed by `isCraftToolAllowed()`:
 *   - `web_search` -> `anima-web-search`
 *   - `read_url` -> `anima-web-read`
 *   - `workspace_read` / `workspace_write` -> `anima-workspace-file`
 *   - `artifact_write` / `sketch_svg` -> handled natively by the craft engine
 *
 * Any external write tool is rejected unconditionally (defense-in-depth on top
 * of `classifyCraftTool`).
 */

import { isCraftToolAllowed } from "./policy.ts";

export function createCraftSafeToolExecutor(supabaseUrl: string, serviceRoleKey: string) {
  const internalHeaders = {
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
  };

  return async function executeSafeCraftTool(
    tool: string,
    args: Record<string, unknown>,
    ctx: { userId: string; agentId: string; projectId: string },
  ): Promise<string> {
    if (!isCraftToolAllowed(tool)) {
      throw new Error(`Tool "${tool}" is hard-blocked in background craft`);
    }

    if (tool === "artifact_write" || tool === "sketch_svg") {
      return `Artifact creation (${tool}) will be persisted directly as a versioned craft artifact.`;
    }

    if (tool === "web_search") {
      const query = typeof args.query === "string" ? args.query.trim().slice(0, 400) : "";
      if (!query) return "Empty search query skipped.";
      const resp = await fetch(`${supabaseUrl}/functions/v1/anima-web-search`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({ query, user_id: ctx.userId, agent_id: ctx.agentId }),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await resp.text().catch(() => "");
      return resp.ok ? text.slice(0, 6000) : `web_search unavailable (${resp.status})`;
    }

    if (tool === "read_url") {
      const url = typeof args.url === "string" ? args.url.trim().slice(0, 1000) : "";
      if (!url || !/^https?:\/\//i.test(url)) return "Invalid URL skipped.";
      const resp = await fetch(`${supabaseUrl}/functions/v1/anima-web-read`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({ url, user_id: ctx.userId, agent_id: ctx.agentId }),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await resp.text().catch(() => "");
      return resp.ok ? text.slice(0, 6000) : `read_url unavailable (${resp.status})`;
    }

    if (tool === "workspace_read" || tool === "workspace_write") {
      const path = typeof args.path === "string" ? args.path.trim().slice(0, 400) : "";
      if (!path) return "Missing workspace path.";
      const operation = tool === "workspace_read" ? "read" : "write";
      const resp = await fetch(`${supabaseUrl}/functions/v1/anima-workspace-file`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({
          user_id: ctx.userId,
          operation,
          path,
          ...(operation === "write" ? { content: typeof args.content === "string" ? args.content : "" } : {}),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const text = await resp.text().catch(() => "");
      return resp.ok ? text.slice(0, 6000) : `workspace ${operation} failed (${resp.status})`;
    }

    throw new Error(`Unsupported safe craft tool: ${tool}`);
  };
}
