import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { isAnonymousUser } from "../_shared/secret-compare.ts";

Deno.serve(async (req) => {
  const preflightResponse = handleCorsPreflightIfNeeded(req);
  if (preflightResponse) return preflightResponse;

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const anonClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: { user }, error: authError } = await anonClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }
    if (isAnonymousUser(user)) {
      return new Response(JSON.stringify({ error: "Sign in with an account to delete imports" }), {
        status: 403,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const { import_id } = await req.json();
    if (!import_id) {
      return new Response(JSON.stringify({ error: "import_id required" }), {
        status: 400,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Verify ownership
    const { data: importRecord } = await supabase
      .from("chat_imports")
      .select("id, user_id, agent_id, created_at, completed_at")
      .eq("id", import_id)
      .eq("user_id", user.id)
      .single();

    if (!importRecord) {
      return new Response(JSON.stringify({ error: "Import not found" }), {
        status: 404,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Hard-delete memories whose provenance.import_id matches
    const { count: memoriesDeleted } = await supabase
      .from("memories")
      .delete({ count: "exact" })
      .eq("user_id", user.id)
      .eq("agent_id", importRecord.agent_id || "luca")
      .filter("provenance->>import_id", "eq", import_id);

    // Hard-delete only derived rows that carry explicit import provenance.
    // Do not use time-window cleanup here: unrelated agent/user cognition can be
    // created in the same window, and full resets belong to reset-user-cognition.
    const { count: engramsDeleted } = await supabase
      .from("engrams")
      .delete({ count: "exact" })
      .eq("user_id", user.id)
      .eq("agent_id", importRecord.agent_id || "luca")
      .filter("source_context->>import_id", "eq", import_id);

    // Hard-delete the import row
    await supabase
      .from("chat_imports")
      .delete()
      .eq("id", import_id)
      .eq("user_id", user.id)
      .eq("agent_id", importRecord.agent_id || "luca");

    return new Response(
      JSON.stringify({
        success: true,
        memories_deleted: memoriesDeleted || 0,
        engrams_deleted: engramsDeleted || 0,
        note: "Only import-provenance rows were removed. Use reset-user-cognition for an explicit full cognition reset.",
      }),
      { headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } }
    );

  } catch (e) {
    console.error("[delete-import] error:", e);
    return new Response(
      JSON.stringify({ error: "Failed to delete import" }),
      {
        status: 500,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      }
    );
  }
});
