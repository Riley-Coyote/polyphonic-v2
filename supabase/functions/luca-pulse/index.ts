/**
 * luca-pulse — fast, cheap loop that runs every 15 minutes.
 *
 * Unlike anima-heartbeat (deep, every 2h) and craft-tick (multi-day workshops),
 * pulse handles lightweight inbox hygiene:
 *   1. Surface stale pending initiations sitting in 'pending' for > 4h
 *
 * Cost: zero LLM calls. Legacy `entity_task_queue` queries were retired after
 * that table was dropped and superseded by Multi-Day Background Craft (`craft-tick`).
 *
 * Auth: service_role only (called by pg_cron).
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { recordCronSuccess, recordCronFailure } from "../_shared/cronHealth.ts";
import { allowsProactiveAutonomy, normalizeAgentId } from "../_shared/agent-scope.ts";
import { isValidServiceRoleBearer } from "../_shared/secret-compare.ts";

serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const cors = getCorsHeaders(req);
  const __jobStart = Date.now();

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    if (!(await isValidServiceRoleBearer(req.headers.get("Authorization")))) {
      return new Response(JSON.stringify({ error: "service_role only" }), {
        status: 401,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(url, serviceRole);
    const internalHeaders = {
      Authorization: `Bearer ${serviceRole}`,
      "Content-Type": "application/json",
    };

    const summary = {
      tasks_processed: 0,
      reminders_fired: 0,
      stale_initiations: 0,
      cycles: 0,
    };

    // ── Surface stale pending initiations ──
    // If an initiation has been 'pending' for > 4 hours, escalate severity by
    // re-emitting an activity log entry the user will see in the welcome card.
    const fourHoursAgo = new Date(Date.now() - 4 * 3600_000).toISOString();
    const { data: staleInits } = await supabase
      .from("thought_initiations")
      .select("id, user_id, agent_id, message, created_at")
      .eq("status", "pending")
      .lt("created_at", fourHoursAgo)
      .limit(20);

    for (const init of staleInits ?? []) {
      const agentId = normalizeAgentId(init.agent_id);
      if (!(await allowsProactiveAutonomy(supabase, init.user_id, agentId))) {
        continue;
      }

      summary.stale_initiations += 1;
      // Run through the initiate gate with notable severity so it can
      // optionally fire push later (push delivery to follow in A1.x).
      try {
        await fetch(`${url}/functions/v1/luca-initiate`, {
          method: "POST",
          headers: internalHeaders,
          body: JSON.stringify({
            user_id: init.user_id,
            agent_id: agentId,
            severity: "notable",
            title: agentId === "luca" ? "Luca has been waiting" : "An agent has been waiting",
            summary: (init.message ?? "").slice(0, 200),
          }),
        });
      } catch (_) {
        // best-effort
      }
    }

    await recordCronSuccess("luca-pulse", Date.now() - __jobStart);
    return new Response(JSON.stringify({ ok: true, ...summary }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (err) {
    await recordCronFailure("luca-pulse", Date.now() - __jobStart, err);
    console.error("luca-pulse error:", err);
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "unknown", code: "internal_error" }),
      { status: 500, headers: { ...cors, "Content-Type": "application/json" } },
    );
  }
});
