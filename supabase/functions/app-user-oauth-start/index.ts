// Starts linking the signed-in person's own GitHub or X account.
import { z } from "npm:zod@3";
import { getCorsHeaders, handleCorsPreflightIfNeeded } from "../_shared/cors.ts";
import { authorizeAppUserOAuth } from "../_shared/appUserConnector.ts";
import { requestUserId } from "../_shared/appUserConnections.ts";
import { GITHUB_SCOPES, X_SCOPES } from "../_shared/appUserScopes.ts";
import { createLinkedAccountOAuthState } from "../_shared/linked-account-oauth-state.ts";
import { LINKED_CONNECTORS, linkedAccountReturnUrl } from "../_shared/linked-accounts-rules.ts";

const GATEWAY_BASE_URL = "https://connector-gateway.lovable.dev";

const Body = z.object({
  connector: z.enum(LINKED_CONNECTORS),
  origin: z.string().min(8).max(200),
  state: z.string().min(16).max(256).optional(),
});

const CLIENT_KEY_ENV = {
  github: "GITHUB_APP_USER_CONNECTOR_CLIENT_API_KEY",
  x: "X_APP_USER_CONNECTOR_CLIENT_API_KEY",
} as const;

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
    if (!userId) return json({ error: "Sign in required" }, 401);

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
    const { connector, origin, state: clientNonce } = parsed.data;

    const serverState = await createLinkedAccountOAuthState(userId, connector, { clientNonce });
    const returnUrl = linkedAccountReturnUrl(origin, connector, serverState);
    if (!returnUrl) return json({ error: "This address cannot be used to link an account." }, 400);

    const clientAPIKey = Deno.env.get(CLIENT_KEY_ENV[connector]);
    if (!clientAPIKey) return json({ error: `${CLIENT_KEY_ENV[connector]} is not set` }, 500);

    const { authorizationUrl } = await authorizeAppUserOAuth({
      gatewayBaseUrl: GATEWAY_BASE_URL,
      connectorId: connector,
      appUserId: userId,
      clientAPIKey,
      returnUrl,
      credentialsConfiguration: { scopes: connector === "github" ? GITHUB_SCOPES : X_SCOPES },
    });
    return json({ authorizationUrl, state: serverState });
  } catch (error) {
    console.error("app-user-oauth-start failed:", error instanceof Error ? error.message : error);
    return json({ error: "Could not start linking this account." }, 500);
  }
});
