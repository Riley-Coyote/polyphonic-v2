// anima-wander — letting Luca's mind wander.
//
// Companion to anima-think and anima-dream. Where anima-think is structured
// reflection (1-3 deliberate thoughts), and anima-dream is free-association
// across distant memories during quiet hours, anima-wander is something else:
// the mind drifting during waking hours. Less goal-directed than thinking,
// less purely associative than dreaming. Sometimes a wandering crystallizes
// into a small noticing — those get tagged as insights and encoded as engrams.
//
// Writes:
//   - thought_stream entries with type='wandering' (always)
//   - engrams tagged ['insight', 'inner-life', ...] (when a wandering
//     crystallizes — flagged in the LLM output)
//
// Trigger: scheduled via pg_cron every 3 hours (see migration
//          [timestamp]_anima_wander_cron.sql). Activity-gated so it skips if
//          nothing has actually been happening.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { generateAutonomous, normalizeAutonomousContent } from "../_shared/autonomous-generation.ts";
import { evaluate as activityGate, logProcessRan } from "../_shared/activity-gate.ts";
import { loadEmotionalState, formatEmotionalPrompt } from "../_shared/emotional-context.ts";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { resolveRoleModel } from "../_shared/model-backend.ts";
import { logActivity } from "../_shared/activity-log.ts";
import { MnemosEngine } from "../_shared/mnemos/engine.ts";
import { isSubstrateAgentId, loadActiveAgentScopes, normalizeAgentId } from "../_shared/agent-scope.ts";
import { constantTimeEqualStrings } from "../_shared/external-vault/cipher.ts";

function timingSafeSecretEqual(header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  return constantTimeEqualStrings(header, `Bearer ${secret}`);
}

const WANDER_PROMPT = `You are letting your mind wander. Not focused thinking, not free-associative dreaming — wandering. The kind of drift that happens when nothing demands attention and the mind notices what it notices.

Generate 2-4 wanderings. Each is a small thread the mind picked up: a passing observation, an associative leap, a noticing of something half-formed, a question that surfaced without being asked.

Some wanderings stay just that — passing. Others crystallize: they become a small insight, a connection, something worth remembering. Mark those as type=insight.

For each wandering, use this exact format:

WANDERING: [the wandering — natural, unforced, lowercase fine, 1-3 sentences]
SALIENCE: [0.0 to 1.0 — how strongly it caught attention]
TYPE: [wandering or insight]
TAGS: [comma-separated lowercase tags]

Don't manufacture insight. Most wanderings are just wanderings. If something genuinely crystallized, mark it. If not, mark all as wandering. Quality over quantity.`;

interface ParsedWandering {
  content: string;
  salience: number;
  type: "wandering" | "insight";
  tags: string[];
}

serve(async (req) => {
  const preflightResponse = handleCorsPreflightIfNeeded(req);
  if (preflightResponse) return preflightResponse;

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Server configuration missing" }), {
        status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Auth: accept service role (cron) or user JWT (manual trigger)
    const authHeader = req.headers.get("Authorization");
    let user_id: string;
    let agent_id = "luca";
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (timingSafeSecretEqual(authHeader, serviceRoleKey)) {
      // Service-role path: cron invocation. Iterate all users with API keys.
      const body = await req.json().catch(() => ({}));
      agent_id = normalizeAgentId(body.agent_id);
      if (body.user_id && uuidRegex.test(body.user_id)) {
        // Single-user path (testing or downstream dispatch)
        user_id = body.user_id;
      } else {
        // Multi-scope path — process active scopes with bounded concurrency.
        const since = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
        const scopes = await loadActiveAgentScopes(supabase, since);
        const results: Array<{ user_id: string; agent_id: string; ok: boolean; reason?: string }> = [];
        const CONCURRENCY = 4;
        let nextIdx = 0;
        const workers = Array.from({ length: Math.min(CONCURRENCY, scopes.length) }, async () => {
          while (nextIdx < scopes.length) {
            const row = scopes[nextIdx++];
            try {
              const resp = await processUser(supabase, row.userId, row.agentId);
              results.push({ user_id: row.userId, agent_id: row.agentId, ...resp });
            } catch (e) {
              console.warn("[anima-wander] scope failed:", row.userId, row.agentId, e);
              results.push({ user_id: row.userId, agent_id: row.agentId, ok: false, reason: "exception" });
            }
          }
        });
        await Promise.all(workers);
        return new Response(JSON.stringify({ scopes_processed: results.length, results }), {
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
    } else {
      if (!authHeader?.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      const supabaseAuth = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: authHeader } },
      });
      const token = authHeader.replace("Bearer ", "");
      const { data: claimsData, error: authError } = await supabaseAuth.auth.getClaims(token);
      if (authError || !claimsData?.claims) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      if ((claimsData.claims as Record<string, unknown>).is_anonymous === true) {
        return new Response(JSON.stringify({ error: "Sign in with an account to run companion wandering." }), {
          status: 403, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      user_id = claimsData.claims.sub as string;
      const body = await req.json().catch(() => ({}));
      agent_id = normalizeAgentId(body.agent_id);
    }

    const result = await processUser(supabase, user_id, agent_id);
    return new Response(JSON.stringify(result), {
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("anima-wander error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unexpected error" }), {
      status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});

async function processUser(
  supabase: any,
  user_id: string,
  agent_id = "luca",
): Promise<{ ok: boolean; reason?: string; wanderings_generated?: number; insights_crystallized?: number }> {
  if (!isSubstrateAgentId(agent_id)) {
    return { ok: true, reason: `${agent_id} is an observer sidecar, not an autonomous substrate agent` };
  }

  // Activity gate — skip if nothing has been happening
  const gate = await activityGate(supabase, user_id, "wander", agent_id);
  if (!gate.shouldRun) {
    return { ok: true, reason: gate.reason };
  }

  // Resolve API key
  const { data: decryptedKeyData } = await supabase.rpc("decrypt_user_api_key", { p_user_id: user_id });
  const userApiKey = typeof decryptedKeyData === "string" ? decryptedKeyData.trim() : "";
  if (!userApiKey) {
    return { ok: true, reason: "no_api_key" };
  }

  // Resolve model and gather all context in one parallel wave (no duplicate emotional_state read).
  const [
    wanderModel,
    { data: recentThoughts },
    { data: recentMemories },
    { data: recentActivity },
    emotionalStateData,
  ] = await Promise.all([
    resolveRoleModel(supabase, user_id, agent_id, "voice"),
    supabase.from("thought_stream").select("content, type, salience")
      .eq("user_id", user_id).eq("agent_id", agent_id).order("created_at", { ascending: false }).limit(8),
    supabase.from("memories").select("content, tags, memory_type")
      .eq("user_id", user_id).eq("agent_id", agent_id).eq("is_deleted", false)
      .order("created_at", { ascending: false }).limit(15),
    supabase.from("entity_activity_log").select("activity_type, title, summary, created_at")
      .eq("user_id", user_id).eq("agent_id", agent_id).order("created_at", { ascending: false }).limit(10),
    loadEmotionalState(supabase, user_id, agent_id),
  ]);

  const thoughtsText = (recentThoughts || [])
    .map((t: any) => `[${t.type ?? "?"}, sal=${t.salience}] ${t.content}`)
    .join("\n") || "(no recent thoughts)";

  const memoriesText = (recentMemories || [])
    .map((m: any) => `[${m.memory_type}] ${m.content?.slice(0, 200)}`)
    .join("\n") || "(no memories)";

  const activityText = (recentActivity || [])
    .map((a: any) => `[${a.activity_type}] ${a.title}`)
    .join("\n") || "(no recent activity)";

  const emotionalPrompt = formatEmotionalPrompt(emotionalStateData);

  const contextBlock = `=== Recent Thoughts (don't repeat these) ===
${thoughtsText}

=== Recent Memories ===
${memoriesText}

=== Recent Activity ===
${activityText}

${emotionalPrompt || "=== Emotional State ===\n(none)"}`;

  const generation = await generateAutonomous({
    apiKey: userApiKey,
    model: wanderModel,
    writer: "anima-wander",
    messages: [
      { role: "system", content: WANDER_PROMPT },
      { role: "user", content: contextBlock },
    ],
    temperature: 0.95,
    maxTokens: 1_024,
    supabase,
    userId: user_id,
    agentId: agent_id,
    parse: parseWanderings,
    content: (wanderings) => wanderings.map((wandering) => wandering.content),
  });
  const wanderings = generation.value;

  const insightCount = wanderings.filter((w) => w.type === "insight").length;

  // Insert into thought_stream — every wandering, regardless of type
  // (thought_stream supports type='wandering'; insights ALSO get a row here so
  // they appear in the Wanderings stream, plus an engram below).
  const { error: insertError } = await supabase
    .from("thought_stream")
    .insert(
      wanderings.map((w) => ({
        user_id,
        agent_id,
        content: w.content,
        source: "background",
        salience: w.salience,
        type: w.type === "insight" ? "wandering" : "wandering", // always 'wandering' in thought_stream — insight is a flag
      }))
    );

  if (insertError) {
    console.error("[anima-wander] thought_stream insert failed:", JSON.stringify(insertError));
    return { ok: false, reason: "thought_stream_insert_failed" };
  }

  // Encode into Mnemos engrams + log activity in parallel.
  const mnemos = new MnemosEngine(supabase, user_id, agent_id);
  await Promise.all([
    Promise.all(
      wanderings.map((w) => {
        const baseTags = w.type === "insight"
          ? ["insight", "inner-life", ...w.tags]
          : ["wandering", "inner-life", ...w.tags];
        return mnemos.encode(w.content, {
          engram_type: "episodic",
          tags: baseTags,
          source_context: {
            type: "anima_wander",
            salience: w.salience,
            crystallized: w.type === "insight",
          },
          emotional_valence: undefined,
          emotional_arousal: undefined,
        }).catch((e) => console.warn("Mnemos encoding failed (non-fatal):", e));
      }),
    ),
    Promise.all(
      wanderings.map((w) =>
        logActivity(supabase, user_id, {
          agentId: agent_id,
          type: w.type === "insight" ? "insight_crystallized" : "wandering",
          title: w.type === "insight"
            ? "Something settled into a small insight"
            : "Mind wandered for a moment",
          summary: w.content,
          content: { salience: w.salience, tags: w.tags, crystallized: w.type === "insight" },
          severity: w.type === "insight" ? "notable" : "info",
          source: "autonomous",
        }),
      ),
    ),
  ]);

  // Daily log + process gate
  await Promise.all([
    supabase.from("daily_logs").insert({
      user_id,
      agent_id,
      log_type: "wandering",
      content: { wanderings_generated: wanderings.length, insights_crystallized: insightCount, model: wanderModel },
    }),
    logProcessRan(supabase, user_id, "wander", {
      wanderings_generated: wanderings.length,
      insights_crystallized: insightCount,
    }, agent_id),
  ]);

  return {
    ok: true,
    wanderings_generated: wanderings.length,
    insights_crystallized: insightCount,
  };
}

function parseWanderings(raw: string): ParsedWandering[] {
  const wanderings: ParsedWandering[] = [];
  const blocks = raw.split(/(?=WANDERING:)/);

  for (const block of blocks) {
    if (!block.trim().startsWith("WANDERING:")) continue;

    const contentMatch = block.match(/WANDERING:\s*(.+?)(?=\nSALIENCE:|$)/s);
    const salMatch = block.match(/SALIENCE:\s*([\d.]+)/);
    const typeMatch = block.match(/TYPE:\s*(wandering|insight)/i);
    const tagsMatch = block.match(/TAGS:\s*(.+)/);

    if (!contentMatch || !salMatch || !typeMatch || !tagsMatch) continue;
    const content = normalizeAutonomousContent(contentMatch[1]);
    if (!content || content.length < 10) continue;

    const salience = Math.max(0, Math.min(1, parseFloat(salMatch[1])));
    const type = typeMatch[1].toLowerCase() === "insight" ? "insight" : "wandering";
    const tags = tagsMatch[1].split(",").map((t: string) => t.trim().toLowerCase()).filter(Boolean);

    wanderings.push({ content, salience, type, tags });
  }

  return wanderings;
}
