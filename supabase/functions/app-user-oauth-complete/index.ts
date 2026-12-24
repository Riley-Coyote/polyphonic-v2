// Finishes linking: verifies the user-bound single-use OAuth state, swaps the
// one-time code for the person's connection key, stores it encrypted, and
// records the confirmed account name.
import { z } from "npm:zod@3";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { exchangeAppUserOAuthCode } from "../_shared/appUserConnector.ts";
import { adminClient, requestUserId, saveConnectionKeyForUser } from "../_shared/appUserConnections.ts";
import { claimIdempotencyKey } from "../_shared/idempotency.ts";
import { verifyLinkedAccountOAuthState } from "../_shared/linked-account-oauth-state.ts";
import { LINKED_CONNECTORS, isLinkedConnector } from "../_shared/linked-accounts-rules.ts";
import { GATEWAY_BASE_URL, fetchLinkedIdentity, saveLinkedIdentity } from "../_shared/linked-accounts.ts";

const Body = z.object({
  connector: z.enum(LINKED_CONNECTORS),
  code: z.string().min(8).max(2000),
  state: z.string().min(24).max(512),
});

Deno.serve(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const cors = getCorsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });

  try {
    const userId = await requestUserId(req);
    if (!userId) {
      console.warn("app-user-oauth-complete: request had no signed-in user");
      return json({ error: "Sign in required" }, 401);
    }

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);

    const stateCheck = await verifyLinkedAccountOAuthState(
      parsed.data.state,
      userId,
      parsed.data.connector,
    );
    if (!stateCheck.ok) {
      return json({ error: stateCheck.error }, 400);
    }

    // Enforce single-use consumption of the server-issued nonce before exchanging the code.
    const admin = adminClient();
    const claim = await claimIdempotencyKey(
      admin as unknown as Parameters<typeof claimIdempotencyKey>[0],
      `linked-oauth:${stateCheck.nonce}`,
      userId,
      "linked-account-oauth-state",
    );
    if (claim.status !== "claimed") {
      return json({ error: "This OAuth state was already used. Please try connecting again." }, 409);
    }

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
