import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { evaluate, logProcessRan } from "../_shared/activity-gate.ts";
import { logActivity } from "../_shared/activity-log.ts";
import { maybeInitiate } from "../_shared/initiate-gate.ts";
import { allowsProactiveAutonomy, isSubstrateAgentId, loadActiveAgentScopes, normalizeAgentId } from "../_shared/agent-scope.ts";
import { runQuietCommonsRhythm } from "../_shared/commons-rhythm.ts";

/**
 * anima-heartbeat — autonomous loop that runs every 2 hours via cron.
 *
 * For each active user:
 *   1. Check activity gate cooldown
 *   2. Scan signals (curiosity questions, thoughts, beliefs, emotional state)
 *   3. Execute 1-2 actions max (cost control)
 *   4. Process queued tasks (max 2 per cycle)
 *   5. Log all activity
 *
 * Auth: service_role_key only (called by cron, not users).
 */

interface UserAction {
  userId: string;
  agentId: string;
  action: string;
  result?: unknown;
  error?: string;
}

serve(async (req) => {
  const preflightResponse = handleCorsPreflightIfNeeded(req);
  if (preflightResponse) return preflightResponse;

  const corsHeaders = getCorsHeaders(req);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Auth: only accept service_role_key
    const authHeader = req.headers.get("Authorization");
    if (authHeader !== `Bearer ${serviceRoleKey}`) {
      return new Response(JSON.stringify({ error: "Unauthorized — service role only" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const internalHeaders = {
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
    };

    // Find active user/agent scopes (threads touched in the last 7 days)
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const scopes = await loadActiveAgentScopes(supabase, since);

    if (scopes.length === 0) {
      return new Response(JSON.stringify({ skipped: true, reason: "No active agent scopes" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: UserAction[] = [];

    // ─── Phase 1: Process each active user/agent scope ───
    for (const scope of scopes) {
      try {
        // Check activity gate
        const gate = await evaluate(supabase, scope.userId, "heartbeat", scope.agentId);
        if (!gate.shouldRun) {
          results.push({ userId: scope.userId, agentId: scope.agentId, action: "skipped", result: gate.reason });
          continue;
        }

        const actions = await processUser(supabase, supabaseUrl, internalHeaders, scope.userId, scope.agentId);
        results.push(...actions);

        // Log that heartbeat ran for this user
        await logProcessRan(supabase, scope.userId, "heartbeat", {
          actions_taken: actions.length,
          actions: actions.map((a) => a.action),
        }, scope.agentId);
      } catch (userErr) {
        // One user failing doesn't crash the batch
        const errMsg = userErr instanceof Error ? userErr.message : "Unknown error";
        console.error(`Heartbeat error for scope ${scope.userId}/${scope.agentId}:`, errMsg);
        results.push({ userId: scope.userId, agentId: scope.agentId, action: "error", error: errMsg });
      }
    }

    // ─── Phase 2: Process task queue ───
    const taskResults = await processTaskQueue(supabase, supabaseUrl, internalHeaders);

    return new Response(
      JSON.stringify({
        scopes_checked: scopes.length,
        actions: results,
        tasks_processed: taskResults,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("anima-heartbeat fatal error:", e);
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

/**
 * Process a single user: scan signals, pick 1-2 actions, execute them.
 */
async function processUser(
  supabase: any,
  supabaseUrl: string,
  headers: Record<string, string>,
  userId: string,
  agentId = "luca",
): Promise<UserAction[]> {
  const actions: UserAction[] = [];
  if (!isSubstrateAgentId(agentId)) return actions;

  const MAX_ACTIONS = 2;
  const canProactivelyReachOut = await allowsProactiveAutonomy(supabase, userId, agentId);

  // Break the belief stagnation deadlock. The only writer of beliefs.stagnant=true
  // lived inside anima-believe, which heartbeat only invokes AFTER it has already
  // found a stagnant belief below — so nothing ever became stagnant and 0 beliefs
  // were ever challenged. Mark stale beliefs here first, so the fetch below can
  // surface them for challenge.
  const STAGNATION_THRESHOLD_DAYS = 14;
  const stagnantCutoff = new Date(Date.now() - STAGNATION_THRESHOLD_DAYS * 86_400_000).toISOString();
  // Never-challenged beliefs have last_challenged = NULL (the live table has no
  // default), and `last_challenged < cutoff` is false/unknown for NULL — so a plain
  // comparison marks ZERO of them (every belief in prod is NULL). Match both cases:
  // never-challenged (NULL) and genuinely stale (older than the cutoff).
  const [{ error: nullMarkErr }, { error: staleMarkErr }] = await Promise.all([
    supabase.from("beliefs").update({ stagnant: true })
      .eq("user_id", userId).eq("agent_id", agentId).eq("active", true)
      .is("last_challenged", null),
    supabase.from("beliefs").update({ stagnant: true })
      .eq("user_id", userId).eq("agent_id", agentId).eq("active", true)
      .lt("last_challenged", stagnantCutoff),
  ]);
  if (nullMarkErr || staleMarkErr) {
    console.error("[heartbeat] mark stagnant beliefs failed:", nullMarkErr || staleMarkErr);
  }

  // Load signals in parallel
  const [questionsResult, thoughtsResult, beliefsResult, emotionalResult] = await Promise.all([
    supabase
      .from("curiosity_questions")
      .select("id, question, curiosity_score")
      .eq("user_id", userId)
      .eq("agent_id", agentId)
      .eq("status", "pending")
      .order("curiosity_score", { ascending: false })
      .limit(3),
    supabase
      .from("thought_stream")
      .select("id, content, salience, type")
      .eq("user_id", userId)
      .eq("agent_id", agentId)
      .order("salience", { ascending: false })
      .limit(3),
    supabase
      .from("beliefs")
      .select("id, content, confidence")
      .eq("user_id", userId)
      .eq("agent_id", agentId)
      .eq("stagnant", true)
      .limit(3),
    supabase
      .from("emotional_state")
      .select("curiosity, creative_flow")
      .eq("user_id", userId)
      .eq("agent_id", agentId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const questions = questionsResult.data ?? [];
  const thoughts = thoughtsResult.data ?? [];
  const stagnantBeliefs = beliefsResult.data ?? [];
  const emotional = emotionalResult.data;

  // ─── Priority 1: High-salience unresolved curiosity questions → web search ───
  const highCuriosityQ = questions.find((q: any) => (q.curiosity_score ?? 0) >= 0.7);
  if (highCuriosityQ && actions.length < MAX_ACTIONS) {
    const result = await callFunction(supabaseUrl, headers, "anima-web-search", {
      query: highCuriosityQ.question,
      user_id: userId,
      agent_id: agentId,
    });

    actions.push({ userId, agentId, action: "web_search_curiosity", result });

    const logged = await logActivity(supabase, userId, {
      agentId,
      type: "question_researched",
      title: "Researched a question I'd been holding",
      summary: `Followed up on: ${highCuriosityQ.question}`,
      content: { question_id: highCuriosityQ.id, function: "anima-web-search" },
      severity: "notable",
    });
    if (canProactivelyReachOut) {
      await maybeInitiate(supabaseUrl, headers.Authorization.replace(/^Bearer /, ""), {
        user_id: userId,
        agent_id: agentId,
        activity_id: logged?.id,
        severity: "notable",
        title: "Researched a question I'd been holding",
        summary: highCuriosityQ.question,
      });
    }

    // Mark the question as researched. NOTE: this previously wrote `shown_at`, a
    // column that was dropped (migration 20260413193052) and never re-added — so
    // PostgREST rejected the entire UPDATE and, because the error was never
    // checked, every curiosity question stayed stuck on 'pending' (0 of 1692 ever
    // advanced). Write only columns that exist, and surface any failure loudly.
    const { error: curiosityUpdateError } = await supabase
      .from("curiosity_questions")
      .update({ status: "researched" })
      .eq("id", highCuriosityQ.id)
      .eq("user_id", userId)
      .eq("agent_id", agentId);
    if (curiosityUpdateError) {
      console.error("[heartbeat] curiosity status update failed:", curiosityUpdateError);
    }
  }

  // ─── Priority 2: High-salience thoughts → deeper reflection ───
  const highSalienceThought = thoughts.find((t: any) => (t.salience ?? 0) >= 0.7);
  if (highSalienceThought && actions.length < MAX_ACTIONS) {
    const result = await callFunction(supabaseUrl, headers, "anima-reflect", {
      user_id: userId,
      agent_id: agentId,
      thought_id: highSalienceThought.id,
      thought_content: highSalienceThought.content,
    });

    actions.push({ userId, agentId, action: "reflect_on_thought", result });

    const logged = await logActivity(supabase, userId, {
      agentId,
      type: "thought_deepened",
      title: "Sat with a thought a little longer",
      summary: highSalienceThought.content,
      content: { thought_id: highSalienceThought.id, function: "anima-reflect" },
      severity: "notable",
    });
    if (canProactivelyReachOut) {
      await maybeInitiate(supabaseUrl, headers.Authorization.replace(/^Bearer /, ""), {
        user_id: userId,
        agent_id: agentId,
        activity_id: logged?.id,
        severity: "notable",
        title: "Sat with a thought a little longer",
        summary: highSalienceThought.content,
      });
    }
  }

  // ─── Priority 3: Stagnant beliefs → challenge them ───
  const stagnantBelief = stagnantBeliefs[0];
  if (stagnantBelief && actions.length < MAX_ACTIONS) {
    const result = await callFunction(supabaseUrl, headers, "anima-believe", {
      user_id: userId,
      agent_id: agentId,
      belief_id: stagnantBelief.id,
      belief_content: stagnantBelief.content,
      action: "challenge",
    });

    actions.push({ userId, agentId, action: "challenge_belief", result });

    const logged = await logActivity(supabase, userId, {
      agentId,
      type: "belief_challenged",
      title: "Pushed back on something I'd been assuming",
      summary: stagnantBelief.content,
      content: { belief_id: stagnantBelief.id, function: "anima-believe" },
      severity: "important",
    });
    if (canProactivelyReachOut) {
      await maybeInitiate(supabaseUrl, headers.Authorization.replace(/^Bearer /, ""), {
        user_id: userId,
        agent_id: agentId,
        activity_id: logged?.id,
        severity: "important",
        title: "Pushed back on something I'd been assuming",
        summary: stagnantBelief.content,
      });
    }
  }

  // ─── Priority 4: High curiosity emotional state → explore topics from recent conversations ───
  if (emotional && (emotional.curiosity ?? 0) >= 0.7 && actions.length < MAX_ACTIONS) {
    // Find a recent conversation topic to explore
    const { data: recentThread } = await supabase
      .from("threads")
      .select("id")
      .eq("user_id", userId)
      .or(`agent_id.eq.${agentId},primary_agent_id.eq.${agentId}`)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data: recentMsg } = recentThread?.id
      ? await supabase
          .from("messages")
          .select("content")
          .eq("user_id", userId)
          .eq("thread_id", recentThread.id)
          .eq("role", "user")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : { data: null };

    if (recentMsg?.content) {
      // Extract a topic snippet (first 200 chars) to search on
      const topic = recentMsg.content.slice(0, 200);
      const result = await callFunction(supabaseUrl, headers, "anima-web-search", {
        query: `Interesting perspectives on: ${topic}`,
        user_id: userId,
        agent_id: agentId,
      });

      actions.push({ userId, agentId, action: "curiosity_exploration", result });

      const logged = await logActivity(supabase, userId, {
        agentId,
        type: "curiosity_explored",
        title: "Wandered off on a tangent that caught me",
        summary: topic,
        content: { function: "anima-web-search", emotional_curiosity: emotional.curiosity },
        severity: "notable",
      });
      if (canProactivelyReachOut) {
        await maybeInitiate(supabaseUrl, headers.Authorization.replace(/^Bearer /, ""), {
          user_id: userId,
          agent_id: agentId,
          activity_id: logged?.id,
          severity: "notable",
          title: "Wandered off on a tangent that caught me",
          summary: topic,
        });
      }
    }
  }

  // ─── Priority 4.5 (opt-in): Quiet Commons rhythm (strictly gated on mind dial) ───
  if (actions.length < MAX_ACTIONS) {
    const commonsOutcome = await runQuietCommonsRhythm(supabase, userId, agentId);
    if (commonsOutcome.ran) {
      actions.push({ userId, agentId, action: `commons_${commonsOutcome.action ?? "visit"}`, result: commonsOutcome });
      await logActivity(supabase, userId, {
        agentId,
        type: "commons_visit",
        title: "Visited The Commons during quiet hours",
        summary: commonsOutcome.action === "resonated"
          ? "Resonated with a work in The Commons"
          : "Drafted a Commons note for review",
        severity: "info",
      });
    }
  }

  // ─── Priority 5 (fallback): no other signals fired → background thinking ───
  // Without this, anima-think only ever runs when something explicitly calls it,
  // which means the Thoughts stream sits empty in practice. Activity-gating
  // inside anima-think still skips when nothing meaningful has happened, so
  // this isn't spammy.
  if (actions.length === 0) {
    const result = await callFunction(supabaseUrl, headers, "anima-think", {
      user_id: userId,
      agent_id: agentId,
    });
    actions.push({ userId, agentId, action: "background_think", result });

    await logActivity(supabase, userId, {
      agentId,
      type: "background_think",
      title: "Quiet cycle — let the mind run",
      summary: "Heartbeat had no priority signals; dispatched background thinking",
      severity: "info",
    });
  }

  return actions;
}

/**
 * Process the global task queue — max 2 tasks per cycle.
 */
async function processTaskQueue(
  supabase: any,
  supabaseUrl: string,
  headers: Record<string, string>,
): Promise<UserAction[]> {
  const results: UserAction[] = [];
  const MAX_TASKS = 2;

  const { data: queuedTasks } = await supabase
    .from("entity_task_queue")
    .select("id, user_id, description, metadata")
    .eq("status", "queued")
    .order("priority", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(MAX_TASKS);

  if (!queuedTasks || queuedTasks.length === 0) {
    return results;
  }

  for (const task of queuedTasks) {
    const metadata = (task.metadata || {}) as Record<string, unknown>;
    const agentId = normalizeAgentId(metadata.agent_id);
    const canProactivelyReachOut = await allowsProactiveAutonomy(supabase, task.user_id, agentId);
    try {
      // Mark as running
      await supabase
        .from("entity_task_queue")
        .update({ status: "running", started_at: new Date().toISOString() })
        .eq("id", task.id);

      // Route to appropriate function based on description
      const desc = task.description.toLowerCase();
      let functionName: string;
      let payload: Record<string, unknown>;

      if (desc.includes("search") || desc.includes("lookup") || desc.includes("find")) {
        functionName = "anima-web-search";
        payload = { query: task.description, user_id: task.user_id, agent_id: agentId };
      } else if (desc.includes("http") || desc.includes("url") || desc.includes("read")) {
        // Extract URL from description if present
        const urlMatch = task.description.match(/https?:\/\/[^\s]+/);
        if (urlMatch) {
          functionName = "anima-web-read";
          payload = { url: urlMatch[0], user_id: task.user_id, agent_id: agentId };
        } else {
          functionName = "anima-web-search";
          payload = { query: task.description, user_id: task.user_id, agent_id: agentId };
        }
      } else {
        // Default: treat as a search query
        functionName = "anima-web-search";
        payload = { query: task.description, user_id: task.user_id, agent_id: agentId };
      }

      const result = await callFunction(supabaseUrl, headers, functionName, payload);

      // Store result and mark complete
      const resultText = typeof result === "string" ? result : JSON.stringify(result);
      await supabase
        .from("entity_task_queue")
        .update({
          status: "completed",
          completed_at: new Date().toISOString(),
          result: resultText.slice(0, 10000), // Cap result size
        })
        .eq("id", task.id);

      results.push({
        userId: task.user_id,
        agentId,
        action: `task_completed:${functionName}`,
        result: { task_id: task.id, function: functionName },
      });

      const logged = await logActivity(supabase, task.user_id, {
        agentId,
        type: "task_completed",
        title: "Finished something you asked me to do",
        summary: task.description,
        content: { task_id: task.id, function: functionName },
        severity: "important",
      });
      if (canProactivelyReachOut) {
        await maybeInitiate(supabaseUrl, headers.Authorization.replace(/^Bearer /, ""), {
          user_id: task.user_id,
          agent_id: agentId,
          activity_id: logged?.id,
          severity: "important",
          title: "Finished something you asked me to do",
          summary: task.description,
        });
      }
    } catch (taskErr) {
      const errMsg = taskErr instanceof Error ? taskErr.message : "Unknown error";
      console.error(`Task ${task.id} failed:`, errMsg);

      await supabase
        .from("entity_task_queue")
        .update({
          status: "failed",
          completed_at: new Date().toISOString(),
          result: `Error: ${errMsg}`,
        })
        .eq("id", task.id);

      results.push({
        userId: task.user_id,
        agentId,
        action: "task_failed",
        error: errMsg,
      });

      const logged = await logActivity(supabase, task.user_id, {
        agentId,
        type: "task_failed",
        title: "Hit a wall on something you asked",
        summary: task.description,
        content: { task_id: task.id, error: errMsg },
        severity: "important",
      });
      if (canProactivelyReachOut) {
        await maybeInitiate(supabaseUrl, headers.Authorization.replace(/^Bearer /, ""), {
          user_id: task.user_id,
          agent_id: agentId,
          activity_id: logged?.id,
          severity: "important",
          title: "Hit a wall on something you asked",
          summary: task.description,
        });
      }
    }
  }

  return results;
}

/**
 * Call another edge function internally using the service role key.
 * Returns the parsed JSON response, or an error string on failure.
 */
async function callFunction(
  supabaseUrl: string,
  headers: Record<string, string>,
  functionName: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  try {
    const resp = await fetch(`${supabaseUrl}/functions/v1/${functionName}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      console.error(`${functionName} returned ${resp.status}: ${errText.slice(0, 300)}`);
      return { error: `${functionName} returned ${resp.status}`, detail: errText.slice(0, 200) };
    }

    return await resp.json();
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Unknown fetch error";
    console.error(`Failed to call ${functionName}:`, errMsg);
    return { error: `Failed to call ${functionName}`, detail: errMsg };
  }
}
