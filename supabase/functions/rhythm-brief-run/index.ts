/**
 * rhythm-brief-run (Wave 2 — Team F, Cap #9: Morning/Evening Rhythm Brief)
 *
 * - Auth: `authorizeCronOrSelf(req, targetUserId)` (service_role cron or authenticated self).
 * - Wrapped in `trackCronJob("rhythm-brief-run", ...)`.
 * - Strictly BYOK-gated (OpenRouter key via `decrypt_user_api_key`).
 * - `isMacMemoryMode`-aware, wraps ALL external context in `<untrusted_external>`,
 *   validates prose via `assertCompleteAutonomousContent()`, stages optional
 *   follow-up drafts in `external_drafts`, and delivers via `dispatchProactiveEngagement()`.
 */

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { authorizeCronOrSelf } from "../_shared/cronAuth.ts";
import { trackCronJob } from "../_shared/cronHealth.ts";
import { assertUuid, ExternalVaultError } from "../_shared/external-vault/cipher.ts";
import {
  DEFAULT_RHYTHM_MODEL,
  getLocalHourInTimezone,
  runRhythmBriefForUser,
  type RhythmBriefDeps,
  type RhythmPreferencesRow,
} from "../_shared/integrations/rhythm-brief.ts";
import { dispatchProactiveEngagement } from "../_shared/proactive-engagement.ts";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function buildBriefDeps(
  admin: SupabaseClient,
  supabaseUrl: string,
  serviceRoleKey: string,
): RhythmBriefDeps {
  return {
    db: admin as unknown as RhythmBriefDeps["db"],
    resolveApiKey: async (userId: string) => {
      const { data, error } = await admin.rpc("decrypt_user_api_key", { p_user_id: userId });
      if (error || typeof data !== "string") return null;
      return data.trim() || null;
    },
    resolveAgentMeta: async (userId: string, agentId: string) => {
      const { data } = await admin
        .from("agent_configs")
        .select("name, model")
        .eq("user_id", userId)
        .eq("id", agentId)
        .maybeSingle();
      const row = data as { name?: string | null; model?: string | null } | null;
      return {
        name: (row?.name && row.name.trim()) || (agentId === "luca" ? "Luca" : agentId),
        model: (row?.model && row.model.trim()) || DEFAULT_RHYTHM_MODEL,
      };
    },
    dispatchNotification: async (payload) =>
      await dispatchProactiveEngagement(admin, supabaseUrl, serviceRoleKey, payload),
  };
}

function defaultPrefs(userId: string, agentId: string): RhythmPreferencesRow {
  return {
    user_id: userId,
    agent_id: agentId,
    morning_enabled: false,
    morning_hour: 8,
    evening_enabled: false,
    evening_hour: 18,
    timezone: "UTC",
    ics_feed_urls: [],
    include_calendar: true,
    include_mail: true,
    include_tasks: true,
  };
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      return json(req, { error: "Method not allowed" }, 405);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return json(req, { error: "Server configuration incomplete" }, 500);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    let targetUserId: string | null = null;
    if (typeof body.user_id === "string" && body.user_id.trim()) {
      targetUserId = assertUuid(body.user_id.trim());
    }

    const auth = await authorizeCronOrSelf(req, targetUserId);
    if (!auth.ok) {
      return json(req, { error: auth.error }, auth.status);
    }

    return await trackCronJob("rhythm-brief-run", async () => {
      const admin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const deps = buildBriefDeps(admin, supabaseUrl, serviceRoleKey);
      const now = new Date();

      // Cron batch mode: scan enabled rhythm preferences matching the current local hour
      if (auth.mode === "service" && !targetUserId) {
        const { data: rows, error: listErr } = await admin
          .from("rhythm_preferences")
          .select("*")
          .or("morning_enabled.eq.true,evening_enabled.eq.true")
          .limit(40);
        if (listErr) throw new Error(listErr.message);

        const dueRuns: Array<{ pref: RhythmPreferencesRow; period: "morning" | "evening" }> = [];
        for (const row of (rows ?? []) as RhythmPreferencesRow[]) {
          const localHour = getLocalHourInTimezone(now, row.timezone || "UTC");
          if (row.morning_enabled && localHour === row.morning_hour) {
            dueRuns.push({ pref: row, period: "morning" });
          } else if (row.evening_enabled && localHour === row.evening_hour) {
            dueRuns.push({ pref: row, period: "evening" });
          }
        }

        const dedupSinceIso = new Date(now.getTime() - 2 * 3600_000).toISOString();
        const results: Array<Record<string, unknown>> = [];
        for (const run of dueRuns.slice(0, 15)) {
          try {
            // Guard against sub-hourly cron triggers or retries firing the same
            // period brief twice in the same window (avoids duplicate BYOK spend & drafts).
            const { data: recentLogs } = await admin
              .from("entity_activity_log")
              .select("id, content")
              .eq("user_id", run.pref.user_id)
              .eq("agent_id", run.pref.agent_id)
              .eq("activity_type", "daily_rhythm_brief")
              .gte("created_at", dedupSinceIso)
              .limit(5);

            const alreadyRan = Array.isArray(recentLogs) && recentLogs.some((entry) => {
              const c = (entry as { content?: { period?: unknown } | null }).content;
              return c?.period === run.period;
            });

            if (alreadyRan) {
              results.push({
                user_id: run.pref.user_id,
                agent_id: run.pref.agent_id,
                period: run.period,
                ok: false,
                skipped: true,
                reason: "already_ran_this_window",
              });
              continue;
            }

            const outcome = await runRhythmBriefForUser(deps, {
              userId: run.pref.user_id,
              agentId: run.pref.agent_id,
              period: run.period,
              preferences: run.pref,
            });
            results.push({
              user_id: run.pref.user_id,
              agent_id: run.pref.agent_id,
              period: run.period,
              ...outcome,
            });
          } catch (err) {
            results.push({
              user_id: run.pref.user_id,
              agent_id: run.pref.agent_id,
              period: run.period,
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }

        return json(req, { ok: true, evaluated: (rows ?? []).length, ran: results.length, results });
      }

      // Single-user on-demand run
      const userId = auth.userId ?? targetUserId;
      if (!userId) return json(req, { error: "user_id required" }, 400);
      const agentId = typeof body.agent_id === "string" && body.agent_id.trim()
        ? body.agent_id.trim().slice(0, 120)
        : "luca";

      const { data: prefRow } = await admin
        .from("rhythm_preferences")
        .select("*")
        .eq("user_id", userId)
        .eq("agent_id", agentId)
        .maybeSingle();

      const preferences = (prefRow as RhythmPreferencesRow | null) ?? defaultPrefs(userId, agentId);
      const localHour = getLocalHourInTimezone(now, preferences.timezone || "UTC");
      const period: "morning" | "evening" =
        body.period === "morning" || body.period === "evening"
          ? body.period
          : localHour < 14
            ? "morning"
            : "evening";

      const outcome = await runRhythmBriefForUser(deps, {
        userId,
        agentId,
        period,
        preferences,
      });

      return json(req, outcome, 200);
    });
  } catch (err) {
    if (err instanceof ExternalVaultError) {
      return json(req, { error: err.message, code: err.code }, err.status);
    }
    console.error("[rhythm-brief-run] unexpected error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
