/**
 * craft-tick (Wave 1 / Team C)
 *
 * Scheduled staggered runner for Multi-Day Background Craft projects.
 *
 * - Auth: `authorizeCronOrSelf(req, targetUserId)` (service_role cron or authenticated self).
 * - Wrapped in `trackCronJob("craft-tick", ...)`.
 * - Claims due active projects via `public.claim_due_craft_projects(p_limit)`
 *   using `FOR UPDATE SKIP LOCKED` + lease TTL.
 * - Enforces BYOK OpenRouter key gate, quiet-hours, Mac Memory Mode (zero cloud
 *   memory reads/writes), safe-tool allowlist (hard-blocking external writes and
 *   routing them through Wave 0 `createExternalDraft`), `assertCompleteAutonomousContent()`,
 *   versioned `public.artifacts` persistence, and `dispatchProactiveEngagement()`.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { authorizeCronOrSelf } from "../_shared/cronAuth.ts";
import { trackCronJob } from "../_shared/cronHealth.ts";
import { checkAndIncrement } from "../_shared/dailyQuota.ts";
import { dispatchProactiveEngagement } from "../_shared/proactive-engagement.ts";
import { loadQuietHours } from "../_shared/quiet-hours.ts";
import { executeCraftStep } from "../_shared/craft/engine.ts";
import { createCraftSafeToolExecutor } from "../_shared/craft/runtime-tools.ts";
import type {
  CraftDbClient,
  CraftProjectRow,
  CraftStepOutcome,
  CraftWorkingState,
} from "../_shared/craft/types.ts";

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
    const targetUserId = typeof body.user_id === "string" && body.user_id.trim()
      ? body.user_id.trim()
      : null;

    const auth = await authorizeCronOrSelf(req, targetUserId);
    if (!auth.ok) {
      return json(req, { error: auth.error }, auth.status);
    }

    const rawLimit = typeof body.limit === "number" && Number.isFinite(body.limit) ? body.limit : 6;
    const limit = Math.max(1, Math.min(12, Math.round(rawLimit)));

    return await trackCronJob("craft-tick", async () => {
      const admin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const db = admin as unknown as CraftDbClient;
      const safeToolExecutor = createCraftSafeToolExecutor(supabaseUrl, serviceRoleKey);

      // Flush any notifications previously deferred by quiet hours (best-effort)
      let deferredNotificationsDelivered = 0;
      if (auth.mode === "service") {
        const { data: pendingNotifRows } = await admin
          .from("craft_projects")
          .select("id, user_id, agent_id, title, working_state")
          .in("status", ["active", "awaiting_feedback", "completed"])
          .not("working_state->pending_notification", "is", null)
          .limit(10);

        for (const row of (pendingNotifRows ?? []) as Array<{
          id: string;
          user_id: string;
          agent_id: string;
          title: string;
          working_state: CraftWorkingState;
        }>) {
          const pending = row.working_state?.pending_notification;
          if (!pending) continue;
          const quiet = await loadQuietHours(admin, row.user_id);
          if (quiet.isQuiet) continue;

          await dispatchProactiveEngagement(admin, supabaseUrl, serviceRoleKey, {
            userId: row.user_id,
            agentId: row.agent_id,
            source: "background_craft",
            severity: pending.severity || "notable",
            title: pending.title,
            summary: pending.summary,
            rationale: `Delivered deferred craft update for "${row.title}" after quiet hours ended.`,
            activityType: pending.reason || "craft_update",
            content: { craft_project_id: row.id, deferred_from_quiet_hours: true },
          });

          const nextState = { ...(row.working_state ?? {}), pending_notification: null };
          await admin
            .from("craft_projects")
            .update({ working_state: nextState, updated_at: new Date().toISOString() })
            .eq("id", row.id);
          deferredNotificationsDelivered += 1;
        }
      }

      // Claim due projects via service-only FOR UPDATE SKIP LOCKED RPC
      let claimed: CraftProjectRow[] = [];
      if (auth.mode === "service" && !targetUserId) {
        const { data, error } = await admin.rpc("claim_due_craft_projects", { p_limit: limit });
        if (error) {
          throw new Error(`claim_due_craft_projects failed: ${error.message}`);
        }
        claimed = Array.isArray(data) ? (data as CraftProjectRow[]) : [];
      } else {
        // Scoped single-user invocation
        const scopedUserId = auth.userId ?? targetUserId;
        if (!scopedUserId) {
          return json(req, { ok: true, claimed: 0, results: [] });
        }
        const nowIso = new Date().toISOString();
        const { data: userRows, error: userErr } = await admin
          .from("craft_projects")
          .select("*")
          .eq("user_id", scopedUserId)
          .eq("status", "active")
          .or(`next_work_at.is.null,next_work_at.lte.${nowIso}`)
          .order("next_work_at", { ascending: true, nullsFirst: true })
          .limit(Math.min(limit, 3));
        if (userErr) throw new Error(userErr.message);

        const leaseIso = new Date(Date.now() + 15 * 60_000).toISOString();
        for (const candidate of (userRows ?? []) as CraftProjectRow[]) {
          const { data: leased } = await admin
            .from("craft_projects")
            .update({ lease_until: leaseIso, updated_at: nowIso })
            .eq("id", candidate.id)
            .eq("user_id", scopedUserId)
            .eq("status", "active")
            .or(`lease_until.is.null,lease_until.lte.${nowIso}`)
            .select("*")
            .maybeSingle();
          if (leased) claimed.push(leased as CraftProjectRow);
        }
      }

      const results: CraftStepOutcome[] = [];
      for (const project of claimed) {
        try {
          const outcome = await executeCraftStep(project, {
            db,
            trigger: "cron",
            checkDailyQuota: async (uid) => {
              await checkAndIncrement(uid, "byok-chat-message", 500);
            },
            executeSafeTool: safeToolExecutor,
            dispatchNotification: (payload) =>
              dispatchProactiveEngagement(admin, supabaseUrl, serviceRoleKey, payload),
          });
          results.push(outcome);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          console.error(`[craft-tick] project ${project.id} unexpected error:`, errMsg);
          await admin
            .from("craft_projects")
            .update({ lease_until: null, updated_at: new Date().toISOString() })
            .eq("id", project.id);
          results.push({
            ok: false,
            projectId: project.id,
            status: project.status,
            stepNumber: project.steps_completed,
            error: errMsg,
          });
        }
      }

      return json(req, {
        ok: true,
        claimed: claimed.length,
        deferred_notifications_delivered: deferredNotificationsDelivered,
        results,
      });
    });
  } catch (err) {
    console.error("[craft-tick] fatal error:", err);
    return json(req, { error: "Internal server error" }, 500);
  }
});
