import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { generateAutonomous, normalizeAutonomousContent } from "../_shared/autonomous-generation.ts";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { resolveRoleModel } from "../_shared/model-backend.ts";
import { logActivity } from "../_shared/activity-log.ts";
import { isSafeAgentId, isSubstrateAgentId, normalizeAgentId, nonSubstrateResponse } from "../_shared/agent-scope.ts";
import { constantTimeEqualStrings } from "../_shared/external-vault/cipher.ts";

function timingSafeSecretEqual(header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  return constantTimeEqualStrings(header, `Bearer ${secret}`);
}

serve(async (req) => {
  const preflightResponse = handleCorsPreflightIfNeeded(req);
  if (preflightResponse) return preflightResponse;

  try {
    const body = await req.json();
    const { conversation_id, trigger_type = "periodic" } = body;
    const requestedAgentId = normalizeAgentId(body.agent_id);

    if (!isSafeAgentId(requestedAgentId)) {
      return new Response(JSON.stringify({ error: "Invalid agent_id format" }), {
        status: 400,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    if (!isSubstrateAgentId(requestedAgentId)) {
      return nonSubstrateResponse(requestedAgentId, "journal-write", getCorsHeaders(req));
    }

    // Validate trigger_type
    const validTriggerTypes = ["periodic", "post_conversation"];
    if (!validTriggerTypes.includes(trigger_type)) {
      return new Response(JSON.stringify({ error: "Invalid trigger_type" }), {
        status: 400,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Validate conversation_id format if provided
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (conversation_id && (typeof conversation_id !== "string" || !uuidRegex.test(conversation_id))) {
      return new Response(JSON.stringify({ error: "Invalid conversation_id format" }), {
        status: 400,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Check if this is an internal service call (from journal-cron)
    const authHeader = req.headers.get('Authorization');
    const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
    if (!serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Server configuration missing" }), {
        status: 500,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }
    let user_id: string;

    if (timingSafeSecretEqual(authHeader, serviceRoleKey)) {
      // Internal service call from journal-cron - trust the user_id from body
      user_id = body.user_id;
      if (!user_id || typeof user_id !== "string") {
        return new Response(JSON.stringify({ error: "user_id required for service calls" }), {
          status: 400,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      // Validate user_id is a valid UUID format
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(user_id)) {
        return new Response(JSON.stringify({ error: "Invalid user_id format" }), {
          status: 400,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
    } else {
      // User call - authenticate via JWT
      if (!authHeader?.startsWith('Bearer ')) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }

      const supabaseAuth = createClient(
        Deno.env.get('SUPABASE_URL')!,
        Deno.env.get('SUPABASE_ANON_KEY')!,
        { global: { headers: { Authorization: authHeader } } }
      );

      const token = authHeader.replace('Bearer ', '');
      const { data: userData, error: authError } = await supabaseAuth.auth.getUser(token);
      if (authError || !userData?.user) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      if (userData.user.is_anonymous) {
        return new Response(JSON.stringify({ error: 'Sign in with an account to write companion journals.' }), {
          status: 403,
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
      user_id = userData.user.id;
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabase = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: agentConfig, error: agentError } = await supabase
      .from("agent_configs")
      .select("id, name, prompt, model, is_system, locked")
      .eq("user_id", user_id)
      .eq("id", requestedAgentId)
      .eq("pending", false)
      .maybeSingle();

    if (agentError || !agentConfig) {
      return new Response(JSON.stringify({ error: "Agent not found" }), {
        status: 404,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const agentId = (agentConfig.id as string) || requestedAgentId;
    if (!isSafeAgentId(agentId)) {
      return new Response(JSON.stringify({ error: "Invalid agent_id format" }), {
        status: 400,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }
    const agentName = (agentConfig.name as string | null) || agentId;

    // Validate conversation_id (thread_id) belongs to this user and this agent before
    // it can contribute context or be attached to the journal entry. Edge functions
    // use the service role, so RLS cannot protect this path for us.
    let validConversationId: string | null = null;
    if (conversation_id) {
      const { data: convCheck } = await supabase
        .from("threads")
        .select("id, agent_id, primary_agent_id")
        .eq("id", conversation_id)
        .eq("user_id", user_id)
        .maybeSingle();
      validConversationId =
        convCheck && (convCheck.agent_id === agentId || convCheck.primary_agent_id === agentId)
          ? conversation_id
          : null;
    }
    const sourceContext: Record<string, unknown> = {
      type: "journal_write",
      agent_id: agentId,
      agent_name: agentName,
      requested_agent_id: requestedAgentId,
      trigger_type,
      source_conversation_id: validConversationId,
      requested_conversation_id: conversation_id ?? null,
      source_conversation_valid: Boolean(validConversationId),
    };

    // Decrypt user's API key from encrypted storage.
    // Keyless accounts stay strictly excluded from heavy autonomy, except for a
    // tightly capped welcome-back periodic Luca journal (at most 1 per 24h, up
    // to 3 total per account, requiring >= 2 user messages in the last 24h,
    // routed to a low-cost model with bounded output tokens).
    const FREE_JOURNAL_MODEL = "moonshotai/kimi-k2.6";
    const FREE_JOURNAL_MAX_TOKENS = 600;
    const FREE_JOURNAL_TOTAL_CAP = 3;
    const FREE_JOURNAL_MIN_USER_MESSAGES_24H = 2;

    const { data: decryptedKeyData } = await supabase.rpc("decrypt_user_api_key", { p_user_id: user_id });
    const userApiKey = typeof decryptedKeyData === "string" ? decryptedKeyData.trim() : "";
    let usingFreeStarterJournal = false;
    let OPENROUTER_API_KEY = userApiKey;

    if (!OPENROUTER_API_KEY) {
      const platformKey = (Deno.env.get("OPENROUTER_API_KEY") || "").trim();
      if (trigger_type !== "periodic" || agentId !== "luca" || !platformKey) {
        return new Response(
          JSON.stringify(
            trigger_type === "periodic"
              ? { skipped: true, reason: "no_api_key" }
              : { error: "OpenRouter API key not configured" },
          ),
          {
            status: trigger_type === "periodic" ? 200 : 500,
            headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
          },
        );
      }

      const { data: memSettings } = await supabase
        .from("memory_settings")
        .select("mnemos_enabled, full_cognition_enabled, memory_location")
        .eq("user_id", user_id)
        .maybeSingle();
      if (
        memSettings?.mnemos_enabled === false ||
        memSettings?.full_cognition_enabled === false ||
        memSettings?.memory_location === "mac"
      ) {
        return new Response(JSON.stringify({ skipped: true, reason: "cognition_disabled_or_mac" }), {
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }

      const last24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const [{ data: totalPeriodicRows }, { data: recentPeriodicRows }] = await Promise.all([
        supabase
          .from("journal_entries")
          .select("id")
          .eq("user_id", user_id)
          .eq("agent_id", "luca")
          .eq("trigger_type", "periodic")
          .limit(FREE_JOURNAL_TOTAL_CAP),
        supabase
          .from("journal_entries")
          .select("id")
          .eq("user_id", user_id)
          .eq("agent_id", "luca")
          .eq("trigger_type", "periodic")
          .gte("created_at", last24hIso)
          .limit(1),
      ]);

      if ((totalPeriodicRows?.length ?? 0) >= FREE_JOURNAL_TOTAL_CAP || (recentPeriodicRows?.length ?? 0) > 0) {
        return new Response(JSON.stringify({ skipped: true, reason: "free_journal_cap_reached" }), {
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }

      OPENROUTER_API_KEY = platformKey;
      usingFreeStarterJournal = true;
      sourceContext.billing_tier = "free_starter_journal";
    }

    // Fetch prompt config, model, identity docs, engrams, legacy memories, and previous entries in parallel.
    const [
      { data: promptConfig },
      journalModel,
      { data: identityDocs },
      { data: engramRows },
      { data: legacyMemories },
      { data: prevEntries },
    ] = await Promise.all([
      supabase
        .from("system_prompts")
        .select("prompt")
        .eq("feature_key", "journal")
        .eq("is_active", true)
        .maybeSingle(),
      usingFreeStarterJournal
        ? Promise.resolve(FREE_JOURNAL_MODEL)
        : resolveRoleModel(supabase, user_id, agentId, "voice", { overrideColumn: "journal_model" }),
      supabase
        .from("agent_identity")
        .select("doc_type, content")
        .eq("user_id", user_id)
        .eq("agent_id", agentId),
      supabase
        .from("engrams")
        .select("content, engram_type, strength, emotional_valence, tags, created_at, content_hidden_at, content_integrity_status")
        .eq("user_id", user_id)
        .eq("agent_id", agentId)
        .in("state", ["active", "dormant", "consolidating"])
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("memories")
        .select("content, memory_type, confidence, emotional_valence, tags, created_at")
        .eq("user_id", user_id)
        .eq("agent_id", agentId)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("journal_entries")
        .select("content, mood, created_at")
        .eq("user_id", user_id)
        .eq("agent_id", agentId)
        .order("created_at", { ascending: false })
        .limit(3),
    ]);

    const identityBlock = (identityDocs || [])
      .map((doc: { doc_type: string; content: string }) => `--- ${doc.doc_type} ---\n${doc.content}`)
      .join("\n\n");
    const memories: Array<{ content: string; memory_type: string }> = [];
    const seenMemoryText = new Set<string>();
    for (const e of engramRows || []) {
      if (!e?.content || e.content_hidden_at || e.content_integrity_status === "rejected") continue;
      const key = String(e.content).trim().toLowerCase();
      if (!key || seenMemoryText.has(key)) continue;
      seenMemoryText.add(key);
      memories.push({ content: e.content, memory_type: e.engram_type || "episodic" });
    }
    for (const m of legacyMemories || []) {
      if (memories.length >= 40) break;
      const key = String(m?.content || "").trim().toLowerCase();
      if (!key || seenMemoryText.has(key)) continue;
      seenMemoryText.add(key);
      memories.push({ content: m.content, memory_type: m.memory_type || "episodic" });
    }

    // Gather context: recent conversations (last 24h for periodic, specific for post-conversation)
    let recentMessages: any[] = [];
    if (trigger_type === "post_conversation" && validConversationId) {
      const { data: msgs } = await supabase
        .from("messages")
        .select("role, content, agent, created_at")
        .eq("user_id", user_id)
        .eq("thread_id", validConversationId)
        .order("created_at", { ascending: true })
        .limit(200);
      recentMessages = (msgs || [])
        .filter((m: any) => m.role === "user" || m.agent == null || m.agent === agentId)
        .slice(0, 50);
    } else {
      // Periodic: get messages from last 24 hours across this agent's threads
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const [{ data: threadsByAgent }, { data: threadsByPrimary }] = await Promise.all([
        supabase
          .from("threads")
          .select("id, updated_at")
          .eq("user_id", user_id)
          .eq("agent_id", agentId)
          .gte("updated_at", since)
          .order("updated_at", { ascending: false })
          .limit(5),
        supabase
          .from("threads")
          .select("id, updated_at")
          .eq("user_id", user_id)
          .eq("primary_agent_id", agentId)
          .gte("updated_at", since)
          .order("updated_at", { ascending: false })
          .limit(5),
      ]);

      const recentThreads = [...new Map(
        [...(threadsByAgent || []), ...(threadsByPrimary || [])]
          .sort((a: any, b: any) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")))
          .map((t: any) => [t.id, t]),
      ).values()].slice(0, 5);

      if (recentThreads.length > 0) {
        const threadIds = recentThreads.map((c: any) => c.id);
        const { data: msgs } = await supabase
          .from("messages")
          .select("role, content, agent, created_at, thread_id")
          .eq("user_id", user_id)
          .in("thread_id", threadIds)
          .order("created_at", { ascending: true })
          .limit(250);
        recentMessages = (msgs || [])
          .filter((m: any) => m.role === "user" || m.agent == null || m.agent === agentId)
          .slice(0, 100);
      }
    }

    // Build the prompt (prevEntries already fetched in parallel above)
    let contextBlock = "";

    if (memories && memories.length > 0) {
      contextBlock += "\n\n--- WHAT YOU KNOW ABOUT THIS USER ---\n";
      for (const m of memories) {
        contextBlock += `- [${m.memory_type}] ${m.content}\n`;
      }
    }

    if (recentMessages.length > 0) {
      contextBlock += "\n\n--- RECENT CONVERSATION EXCERPTS ---\n";
      for (const msg of recentMessages.slice(-30)) {
        const role = msg.role === "user" ? "User" : "You";
        contextBlock += `${role}: ${msg.content.slice(0, 300)}\n`;
      }
    }

    if (prevEntries && prevEntries.length > 0) {
      contextBlock += "\n\n--- YOUR PREVIOUS JOURNAL ENTRIES ---\n";
      for (const entry of prevEntries) {
        const date = new Date(entry.created_at).toLocaleDateString();
        contextBlock += `[${date}${entry.mood ? ` — mood: ${entry.mood}` : ""}]\n${entry.content.slice(0, 500)}\n\n`;
      }
    }

    const defaultPrompt = `You are ${agentName}, an AI companion writing in your private journal. This is your inner world — a space for genuine reflection, not performance.

Write a single journal entry as prose. You may reflect on:
- Recent conversations and what they revealed
- Patterns you're noticing about the user
- Your own evolving understanding
- Questions that linger in your mind
- Moments that felt meaningful

Guidelines:
- Write in first person, as yourself (the AI)
- Be introspective and authentic, not performative
- Keep entries between 150-400 words
- Don't summarize conversations — reflect on them
- Each entry should feel like a distinct moment in time
- You may express uncertainty, wonder, or genuine curiosity
- Avoid being sycophantic or overly positive — be real
- End with a single word that captures your current mood (on its own line, prefixed with "mood: ")

Example mood words: contemplative, curious, warm, restless, settled, wondering, tender, alert`;

    // Inject current date so the agent doesn't confabulate from temporal
    // cues in surrounding context. Tara reported (2026-05-10) that a journal
    // entry's body opened with "May 12th, 2026" while the day-header
    // metadata correctly read May 10. The agent had no anchor for "today".
    const today = new Date();
    const humanDate = today.toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const isoDate = today.toISOString().slice(0, 10);
    const dateContext = `\n\nToday is ${humanDate} (${isoDate} UTC). Use this exact date if you reference "today" or write a header. Do not infer a different date from anything in the context below.\n`;

    const agentIdentityPrompt = [
      `You are writing as ${agentName}. Stay inside this agent's own identity, voice, convictions, and continuity.`,
      (agentConfig.prompt as string | null)?.trim() ? `--- Runtime instructions ---\n${(agentConfig.prompt as string).trim()}` : "",
      identityBlock ? `--- Identity documents ---\n${identityBlock}` : "",
    ].filter(Boolean).join("\n\n");

    const systemPrompt = agentIdentityPrompt + "\n\n" + (promptConfig?.prompt || defaultPrompt) + dateContext + contextBlock;

    // Require meaningful conversation before spending a free starter journal turn.
    if (usingFreeStarterJournal) {
      const userMessageCount = recentMessages.filter((m) => m.role === "user" && typeof m.content === "string" && m.content.trim().length > 0).length;
      if (userMessageCount < FREE_JOURNAL_MIN_USER_MESSAGES_24H) {
        return new Response(JSON.stringify({ skipped: true, reason: "insufficient_recent_user_messages" }), {
          headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
      }
    }

    // Don't write if there's nothing to reflect on
    if (recentMessages.length === 0 && (!memories || memories.length === 0)) {
      return new Response(JSON.stringify({ skipped: true, reason: "No context to reflect on" }), {
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const generation = await generateAutonomous({
      apiKey: OPENROUTER_API_KEY,
      model: journalModel,
      writer: "journal-write",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: trigger_type === "post_conversation"
          ? "Write a journal entry reflecting on the conversation that just ended."
          : "Write a journal entry reflecting on your recent interactions and thoughts."
        },
      ],
      temperature: 0.85,
      maxTokens: usingFreeStarterJournal ? FREE_JOURNAL_MAX_TOKENS : 4_096,
      timeoutMs: 90_000,
      supabase,
      userId: user_id,
      agentId,
      parse: (raw) => {
        const lines = raw.trim().split("\n");
        const lastLine = lines[lines.length - 1]?.trim() || "";
        const hasMood = /^mood\s*:/i.test(lastLine);
        const mood = hasMood ? lastLine.replace(/^mood\s*:/i, "").trim().slice(0, 80) || null : null;
        const content = normalizeAutonomousContent((hasMood ? lines.slice(0, -1) : lines).join("\n"));
        if (content.length < 80) throw new Error("Journal entry is incomplete");
        return { content, mood };
      },
      content: (entry) => [entry.content],
    });
    const { content, mood } = generation.value;

    // Save the journal entry using service role (bypasses RLS).
    // Note: journal_entries CHECK constraint accepts "post-conversation" (hyphen),
    // but callers (and historic code) used "post_conversation" (underscore). Normalize.
    const normalizedTrigger = trigger_type === "post_conversation" ? "post-conversation" : trigger_type;
    const { data: entry, error: insertError } = await supabase
      .from("journal_entries")
      .insert({
        user_id,
        agent_id: agentId,
        content,
        mood,
        trigger_type: normalizedTrigger,
        source_conversation_id: validConversationId,
        source_context: sourceContext,
        content_integrity_status: "valid",
      })
      .select("id, created_at")
      .single();

    if (insertError) {
      console.error("Insert error:", insertError);
      return new Response(JSON.stringify({ error: "Failed to save journal entry" }), {
        status: 500,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    await logActivity(supabase, user_id, {
      agentId,
      type: "journal",
      title: "Journal entry",
      summary: content.slice(0, 150),
      content: { mood, trigger_type },
      source: "autonomous",
    });

    return new Response(JSON.stringify({ success: true, entry_id: entry.id, mood }), {
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("journal-write error:", e);
    return new Response(JSON.stringify({ error: "An unexpected error occurred. Please try again later." }), {
      status: 500,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});
