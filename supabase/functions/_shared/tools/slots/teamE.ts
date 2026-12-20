/**
 * Team E Tool & Draft-Executor Slot (More Everyday Messaging Bridges:
 * Telegram, Discord, Slack, WhatsApp).
 *
 * Owned exclusively by Team E. Exposes a strictly read-only status tool so a
 * companion can tell its steward which messaging channels are paired and
 * whether DM-only / quiet-hours policies are active (zero secrets exposed).
 */

import type { ToolPluginSlot } from "../types.ts";

interface ToolQuery {
  select(columns: string): ToolQuery;
  eq(column: string, value: unknown): ToolQuery;
  neq(column: string, value: unknown): ToolQuery;
  order(column: string, opts?: { ascending?: boolean }): ToolQuery;
  limit(count: number): PromiseLike<{ data: unknown; error: unknown }>;
}

export const teamESlot: ToolPluginSlot = {
  team: "teamE",
  tools: [
    {
      name: "list_messaging_channels",
      aliases: ["messaging_channels_status"],
      schema: {
        type: "function",
        function: {
          name: "list_messaging_channels",
          description:
            "List the owner's paired everyday messaging bridges (Telegram, Discord, Slack, WhatsApp) and their status and privacy policies (read-only; never exposes credentials).",
          parameters: {
            type: "object",
            properties: {
              platform: {
                type: "string",
                enum: ["telegram", "discord", "slack", "whatsapp"],
                description: "Optional filter for a single messaging platform.",
              },
            },
          },
        },
      },
      promptLine:
        "- `list_messaging_channels(platform?)`: Check which Telegram, Discord, Slack, or WhatsApp channels are paired and their DM-only / quiet-hours settings.",
      isEnabled: async ({ supabase, userId }) => {
        if (!userId) return false;
        try {
          const table = supabase.from("messaging_channel_links") as ToolQuery;
          const { data, error } = await table
            .select("id")
            .eq("user_id", userId)
            .neq("status", "revoked")
            .limit(1);
          return !error && Array.isArray(data) && data.length > 0;
        } catch {
          return false;
        }
      },
      execute: async (args, ctx) => {
        if (!ctx.userId) {
          return { ok: false, error: "Authentication required" };
        }
        const platformFilter = typeof args.platform === "string" ? args.platform.trim().toLowerCase() : "";
        let query = (ctx.supabase.from("messaging_channel_links") as ToolQuery)
          .select(
            "id, platform, agent_id, external_username, status, dm_only, allow_group_mentions, proactive_delivery_enabled, quiet_hours_respected, updated_at",
          )
          .eq("user_id", ctx.userId)
          .neq("status", "revoked");

        if (["telegram", "discord", "slack", "whatsapp"].includes(platformFilter)) {
          query = query.eq("platform", platformFilter);
        }

        const { data, error } = await query.order("updated_at", { ascending: false }).limit(25);
        if (error) {
          return { ok: false, error: "Could not read messaging channel links" };
        }
        return {
          ok: true,
          channels: Array.isArray(data) ? data : [],
        };
      },
    },
  ],
  draftExecutors: {},
};
