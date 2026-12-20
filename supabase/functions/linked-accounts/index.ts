// Linked GitHub and X accounts: a person's own list, what a published profile
// shows, their public GitHub repositories, and sharing a post to X.
import { z } from "npm:zod@3";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { disconnectAppUser } from "../_shared/appUserConnector.ts";
import {
  adminClient,
  deleteConnectionKeyForUser,
  getConnectionKeyForUser,
  requestUserId,
} from "../_shared/appUserConnections.ts";
import {
  LINKED_CONNECTORS,
  X_POST_LIMIT,
  projectGithubRepos,
  xPostLength,
} from "../_shared/linked-accounts-rules.ts";
import { GATEWAY_BASE_URL, ProviderError, providerCall } from "../_shared/linked-accounts.ts";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("public"), handle: z.string().min(1).max(64) }),
  z.object({ action: z.literal("set_visibility"), connector: z.enum(LINKED_CONNECTORS), show: z.boolean() }),
  z.object({ action: z.literal("disconnect"), connector: z.enum(LINKED_CONNECTORS) }),
  z.object({ action: z.literal("github_repos") }),
  z.object({ action: z.literal("share_to_x"), text: z.string().min(1).max(1200) }),
]);

const PUBLIC_COLUMNS = "connector_id, username, display_name, profile_url, avatar_url";

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const cors = getCorsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
    const input = parsed.data;
    const db = adminClient();

    // Anyone may ask what a published profile shows. Nothing else is public.
    if (input.action === "public") {
      const handle = input.handle.replace(/^@/, "").trim().toLowerCase();
      const [{ data: owner }, { data: profile }, { data: commonsProf }] = await Promise.all([
        db.from("handles").select("owner_user_id").eq("handle", handle).eq("owner_kind", "user").maybeSingle(),
        db.from("profiles_public").select("published").eq("handle", handle).maybeSingle(),
        db
          .from("commons_profiles")
          .select("owner_user_id, is_public")
          .eq("handle", handle)
          .eq("kind", "human")
          .maybeSingle(),
      ]);
      const publicOwnerId =
        owner?.owner_user_id && profile?.published === true
          ? owner.owner_user_id
          : commonsProf?.owner_user_id && commonsProf.is_public === true
            ? commonsProf.owner_user_id
            : null;
      if (!publicOwnerId) return json({ accounts: [] });
      const { data, error } = await db
        .from("linked_accounts")
        .select(PUBLIC_COLUMNS)
        .eq("user_id", publicOwnerId)
        .eq("show_on_profile", true)
        .order("connector_id");
      if (error) throw error;
      return json({ accounts: (data ?? []).map(toPublic) });
    }

    const userId = await requestUserId(req);
    if (!userId) return json({ error: "Sign in required" }, 401);

    if (input.action === "status") {
      const { data, error } = await db
        .from("linked_accounts")
        .select(`${PUBLIC_COLUMNS}, show_on_profile, reconnect_required`)
        .eq("user_id", userId)
        .order("connector_id");
      if (error) throw error;
      return json({
        accounts: (data ?? []).map((row) => ({
          ...toPublic(row),
          showOnProfile: row.show_on_profile,
          reconnectRequired: row.reconnect_required,
        })),
      });
    }

    if (input.action === "set_visibility") {
      const { error } = await db
        .from("linked_accounts")
        .update({ show_on_profile: input.show, updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("connector_id", input.connector);
      if (error) throw error;
      return json({ ok: true });
    }

    if (input.action === "disconnect") {
      const key = await getConnectionKeyForUser(userId, input.connector);
      if (key) {
        await disconnectAppUser({
          gatewayBaseUrl: GATEWAY_BASE_URL,
          connectionAPIKey: key,
          connectorId: input.connector,
        });
        await deleteConnectionKeyForUser(userId, input.connector);
      }
      const { error } = await db
        .from("linked_accounts")
        .delete()
        .eq("user_id", userId)
        .eq("connector_id", input.connector);
      if (error) throw error;
      return json({ ok: true });
    }

    const connector = input.action === "github_repos" ? "github" : "x";
    const key = await getConnectionKeyForUser(userId, connector);
    if (!key) return json({ connected: false });

    if (input.action === "github_repos") {
      const raw = await providerCall(
        userId,
        "github",
        key,
        "/user/repos?per_page=100&sort=updated&visibility=public&affiliation=owner",
        { method: "GET", headers: { Accept: "application/vnd.github+json" } },
      );
      return json({ connected: true, repos: projectGithubRepos(raw) });
    }

    // share_to_x
    if (xPostLength(input.text) > X_POST_LIMIT) {
      return json({ error: `That is longer than X allows (${X_POST_LIMIT} characters).` }, 400);
    }
    const posted = (await providerCall(userId, "x", key, "/tweets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: input.text }),
    })) as { data?: { id?: unknown } };
    const id = typeof posted.data?.id === "string" ? posted.data.id : "";
    const { data: account } = await db
      .from("linked_accounts")
      .select("username")
      .eq("user_id", userId)
      .eq("connector_id", "x")
      .maybeSingle();
    return json({
      connected: true,
      url: id ? `https://x.com/${account?.username ?? "i"}/status/${id}` : null,
    });
  } catch (error) {
    if (error instanceof ProviderError) {
      if (error.reconnectRequired) return json({ connected: false, reconnectRequired: true });
      return json(
        { error: "Provider request failed", status: error.status, details: error.details },
        error.status >= 400 && error.status < 600 ? error.status : 502,
      );
    }
    console.error("linked-accounts failed:", error instanceof Error ? error.message : error);
    return json({ error: "Something went wrong with linked accounts." }, 500);
  }
});

function toPublic(row: {
  connector_id: string;
  username: string;
  display_name: string | null;
  profile_url: string;
  avatar_url: string | null;
}) {
  return {
    connector: row.connector_id,
    username: row.username,
    displayName: row.display_name,
    profileUrl: row.profile_url,
    avatarUrl: row.avatar_url,
  };
}
