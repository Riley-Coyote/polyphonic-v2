/**
 * Shared delivery & Mnemos encoding helpers for thin platform webhook adapters.
 */

import { checkAndIncrement } from "../dailyQuota.ts";
import { MnemosEngine } from "../mnemos/engine.ts";
import type { MessagingBridgeDbClient, MessagingPlatform } from "./types.ts";

/**
 * Default daily quota checker backed by `_shared/dailyQuota.ts`.
 */
export function createBridgeQuotaChecker() {
  return async (userId: string): Promise<void> => {
    await checkAndIncrement(userId, "byok-chat-message");
  };
}

/**
 * Splits a long text reply cleanly into platform-safe chunks along paragraph
 * or whitespace boundaries.
 */
export function chunkMessageText(text: string, maxChars: number): string[] {
  const clean = text.trim();
  if (!clean) return [""];
  if (clean.length <= maxChars) return [clean];

  const chunks: string[] = [];
  let remaining = clean;
  while (remaining.length > maxChars) {
    let cut = remaining.lastIndexOf("\n\n", maxChars);
    if (cut < Math.floor(maxChars * 0.4)) {
      cut = remaining.lastIndexOf("\n", maxChars);
    }
    if (cut < Math.floor(maxChars * 0.4)) {
      cut = remaining.lastIndexOf(" ", maxChars);
    }
    if (cut <= 0) {
      cut = maxChars;
    }
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

/**
 * Default Mnemos encoder for cloud-mode messaging bridge exchanges.
 * Never called when `isMacMemoryMode()` is true (enforced in `runtime.ts`).
 */
export function createBridgeMemoryEncoder(admin: MessagingBridgeDbClient) {
  return async (input: {
    userId: string;
    agentId: string;
    apiKey: string;
    platform: MessagingPlatform;
    userContent: string;
    assistantContent: string;
    threadId: string | null;
  }): Promise<void> => {
    const summary = `[${input.platform}] User: ${input.userContent.slice(0, 600)}\nAssistant: ${input.assistantContent.slice(0, 600)}`;
    const engine = new MnemosEngine(
      admin as unknown as ConstructorParameters<typeof MnemosEngine>[0],
      input.userId,
      input.agentId,
    );
    await engine.encode(summary, {
      engram_type: "episodic",
      tags: [input.platform, "messaging_bridge"],
      source_context: {
        channel: input.platform,
        source: "messaging_bridge",
        thread_id: input.threadId,
      },
      api_key: input.apiKey,
    });
  };
}
