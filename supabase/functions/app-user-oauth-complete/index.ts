// Finishes linking: swaps the one-time code for the person's connection key,
// stores it encrypted, and records the confirmed account name.
import { z } from "npm:zod@3";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { exchangeAppUserOAuthCode } from "../_shared/appUserConnector.ts";
import { requestUserId, saveConnectionKeyForUser } from "../_shared/appUserConnections.ts";
import { LINKED_CONNECTORS, isLinkedConnector } from "../_shared/linked-accounts-rules.ts";
import { GATEWAY_BASE_URL, fetchLinkedIdentity, saveLinkedIdentity } from "../_shared/linked-accounts.ts";

const Body = z.object({
  connector: z.enum(LINKED_CONNECTORS),
  code: z.string().min(8).max(2000),
});

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const cors = getCorsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    const userId = await requestUserId(req);
    if (!userId) {
      console.warn("app-user-oauth-complete: request had no signed-in user");
      return json({ error: "Sign in required" }, 401);
    }

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);

    const { connectionAPIKey, connectorId } = await exchangeAppUserOAuthCode(GATEWAY_BASE_URL, parsed.data.code);
    if (!isLinkedConnector(connectorId) || connectorId !== parsed.data.connector) {
      return json({ error: "The link came back for a different service." }, 400);
    }
    await saveConnectionKeyForUser(userId, connectorId, connectionAPIKey);

    const identity = await fetchLinkedIdentity(userId, connectorId, connectionAPIKey);
    await saveLinkedIdentity(userId, connectorId, identity);
    return json({ ok: true, username: identity.username });
  } catch (error) {
    console.error("app-user-oauth-complete failed:", error instanceof Error ? error.message : error);
    return json({ error: "Could not finish linking this account." }, 500);
  }
});
