import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evaluate as activityGate, logProcessRan } from "../_shared/activity-gate.ts";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { logActivity } from "../_shared/activity-log.ts";
import { isSubstrateAgentId, normalizeAgentId, nonSubstrateResponse } from "../_shared/agent-scope.ts";
import { generateAutonomous, normalizeAutonomousContent } from "../_shared/autonomous-generation.ts";
import { resolveRoleModel } from "../_shared/model-backend.ts";
import { constantTimeEqualStrings } from "../_shared/external-vault/cipher.ts";

function timingSafeSecretEqual(header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  return constantTimeEqualStrings(header, `Bearer ${secret}`);
}

const CONNECTOR_PROMPT = `You are examining two memories from the same mind. Your job: determine if these memories are meaningfully connected.

Memory A:
{memory_a}

Memory B:
{memory_b}

Are these memories connected in a way that matters? Not every pair is connected — forced connections are worse than none.

If a genuine connection exists, respond with:
CONNECTION: [describe the connection in 1-2 sentences]
STRENGTH: [0.0 to 1.0 — how strong is this connection]
TYPE: [one of: supports, contradicts, extends, causes, parallels, synthesizes, grounds]

If no meaningful connection exists, respond with exactly:
NO_CONNECTION`;

function normalizeConnectionType(raw: string): string {
  switch (raw.trim().toLowerCase()) {
    case "supports":
      return "supports";
    case "contradicts":
      return "contradicts";
    case "causes":
      return "causes";
    case "extends":
    case "elaborates":
      return "extends";
    case "synthesizes":
      return "synthesizes";
    case "grounds":
      return "grounds";
    case "parallels":
    case "temporal":
    case "thematic":
    default:
      return "parallels";
  }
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

    // Auth
    const authHeader = req.headers.get("Authorization");
    let user_id: string;
    let agent_id = "luca";
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    let triggerContext: string | undefined;
    let cascadeDepth = 0;

    if (timingSafeSecretEqual(authHeader, serviceRoleKey)) {
      const body = await req.json();
      user_id = body.user_id;
      agent_id = normalizeAgentId(body.agent_id);
      triggerContext = body.trigger_context;
      cascadeDepth = body.cascade_depth || 0;
      if (!user_id || !uuidRegex.test(user_id)) {
        return new Response(JSON.stringify({ error: "Valid user_id required" }), {
          status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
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
        return new Response(JSON.stringify({ error: "Sign in with an account to run companion cognition." }), {
          status: 403, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      user_id = claimsData.claims.sub as string;
      const body = await req.json().catch(() => ({}));
      agent_id = normalizeAgentId(body.agent_id);
    }

    if (!isSubstrateAgentId(agent_id)) {
      return nonSubstrateResponse(agent_id, "anima-connect", getCorsHeaders(req));
    }

    // Activity gate: skip scheduled connection discovery when nothing changed.
    if (!triggerContext) {
      const gate = await activityGate(supabase, user_id, "connect", agent_id);
      if (!gate.shouldRun) {
        return new Response(JSON.stringify({ skipped: true, reason: gate.reason }), {
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
    }

    // Get API key
    const { data: decryptedKeyData } = await supabase.rpc("decrypt_user_api_key", { p_user_id: user_id });
    const userApiKey = typeof decryptedKeyData === "string" ? decryptedKeyData.trim() : "";
    const OPENROUTER_API_KEY = userApiKey;
    if (!OPENROUTER_API_KEY) {
      return new Response(JSON.stringify({ skipped: true, reason: "no_api_key" }), {
        status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Resolve model, candidate engrams, and existing connections in parallel.
    const [connectModel, { data: engramRows }, { data: existingConnections }] = await Promise.all([
      resolveRoleModel(supabase, user_id, agent_id, "reasoning"),
      supabase
        .from("engrams")
        .select("id, content, tags, engram_type, content_hidden_at, content_integrity_status")
        .eq("user_id", user_id)
        .eq("agent_id", agent_id)
        .in("state", ["active", "dormant", "consolidating"])
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("connections")
        .select("source_id, target_id")
        .eq("user_id", user_id)
        .eq("agent_id", agent_id)
        .limit(2000),
    ]);

    const memories = (engramRows || [])
      .filter((row: any) => row?.id && row?.content && !row.content_hidden_at && row.content_integrity_status !== "rejected")
      .map((row: any) => ({
        id: row.id as string,
        content: row.content as string,
        tags: Array.isArray(row.tags) ? row.tags as string[] : [],
        memory_type: (row.engram_type as string) || "episodic",
      }));

    if (memories.length < 4) {
      return new Response(JSON.stringify({ connections_found: 0, reason: "insufficient memories" }), {
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const existingPairs = new Set(
      (existingConnections || []).map((c: any) =>
        [c.source_id, c.target_id].sort().join(":")
      )
    );

    // Find pairs with shared tags (candidates for connection)
    const pairs: [typeof memories[0], typeof memories[0]][] = [];
    let attempts = 0;
    while (pairs.length < 5 && attempts < 30) {
      const a = memories[Math.floor(Math.random() * memories.length)];
      const b = memories[Math.floor(Math.random() * memories.length)];
      if (a.id === b.id) { attempts++; continue; }
      const pairKey = [a.id, b.id].sort().join(":");
      if (existingPairs.has(pairKey)) { attempts++; continue; }
      // Prefer pairs with shared tags
      const sharedTags = (a.tags || []).filter((t: string) => (b.tags || []).includes(t));
      if (sharedTags.length > 0 || Math.random() < 0.3) { // 30% chance for tagless pairs
        pairs.push([a, b]);
        existingPairs.add(pairKey); // prevent duplicate in this run
      }
      attempts++;
    }

    // Evaluate all candidate pairs in parallel (up to 5 pairs) instead of sequentially.
    const pairOutcomes = await Promise.all(
      pairs.map(async ([memA, memB]) => {
        let prompt = CONNECTOR_PROMPT
          .replace("{memory_a}", `[${memA.memory_type}] ${memA.content.slice(0, 300)}`)
          .replace("{memory_b}", `[${memB.memory_type}] ${memB.content.slice(0, 300)}`);

        if (triggerContext) {
          prompt += `\n\nContext that prompted this search: ${triggerContext}`;
        }

        try {
          const generation = await generateAutonomous({
            apiKey: OPENROUTER_API_KEY,
            model: connectModel,
            writer: "anima-connect",
            messages: [{ role: "user", content: prompt }],
            temperature: 0.5,
            maxTokens: 300,
            supabase,
            userId: user_id,
            agentId: agent_id,
            allowEmpty: (raw) => /^NO_CONNECTION\.?$/i.test(raw.trim()),
            parse: (raw) => {
              if (/^NO_CONNECTION\.?$/i.test(raw.trim())) return { description: null, strength: 0, relationType: "parallels" };
              const connectionMatch = raw.match(/CONNECTION:\s*(.+?)(?=\nSTRENGTH:|$)/s);
              const strengthMatch = raw.match(/STRENGTH:\s*([\d.]+)/);
              const typeMatch = raw.match(/TYPE:\s*(supports|contradicts|extends|elaborates|causes|parallels|synthesizes|grounds|temporal|thematic)/i);
              if (!connectionMatch || !strengthMatch || !typeMatch) return { description: null, strength: 0, relationType: "parallels" };
              return {
                description: normalizeAutonomousContent(connectionMatch[1]),
                strength: Math.max(0, Math.min(1, parseFloat(strengthMatch[1]))),
                relationType: normalizeConnectionType(typeMatch[1]),
              };
            },
            content: (connection) => connection.description ? [connection.description] : [],
          });
          const { description, strength, relationType } = generation.value;
          if (!description || strength < 0.3) return false;

          const { error: connErr } = await supabase.from("connections").insert({
            source_id: memA.id,
            target_id: memB.id,
            connection_type: relationType,
            weight: strength,
            formed_by: "classifier",
            user_id,
            agent_id,
          });
          if (connErr) {
            console.error("[anima-connect] connections insert failed:", connErr);
            return false;
          }

          const { error: insErr } = await supabase.from("thought_stream").insert({
            user_id,
            agent_id,
            content: `connection discovered: ${description}`,
            source: "background",
            salience: Math.min(strength + 0.1, 1.0),
            type: "reflection",
            content_integrity_status: "valid",
          });
          if (insErr) console.error("[anima-connect] thought_stream insert failed:", insErr);

          return true;
        } catch (e) {
          console.error("Connection check error:", e);
          return false;
        }
      }),
    );
    const connectionsFound = pairOutcomes.filter(Boolean).length;

    // Log connections to activity log
    if (connectionsFound > 0) {
      await logActivity(supabase, user_id, {
        agentId: agent_id,
        type: "connection",
        title: `Connected ${connectionsFound} memories`,
        summary: `Checked ${pairs.length} memory pairs, found ${connectionsFound} connections`,
        content: { pairs_checked: pairs.length, connections_found: connectionsFound },
        source: cascadeDepth > 0 ? "resonance_cascade" : "autonomous",
      });
    }

    // Log + activity event
    await Promise.all([
      supabase.from("daily_logs").insert({
        user_id,
        agent_id,
        log_type: "connection_discovery",
        content: { pairs_checked: pairs.length, connections_found: connectionsFound, model: connectModel, triggered_by: triggerContext ? "resonance" : "schedule" },
      }),
      logProcessRan(supabase, user_id, "connect", {
        connections_found: connectionsFound,
        cascade_depth: cascadeDepth,
      }, agent_id),
    ]);

    return new Response(JSON.stringify({
      pairs_checked: pairs.length,
      connections_found: connectionsFound,
    }), {
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("anima-connect error:", e);
    return new Response(JSON.stringify({ error: "Unexpected error" }), {
      status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});
