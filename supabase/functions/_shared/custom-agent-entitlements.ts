import { fetchMnemosBalance, fetchMnemosPrice, meetsTokenGate } from "./token-gate.ts";

export const FREE_CUSTOM_AGENT_LIMIT = 1;

export const CUSTOM_AGENT_LIMIT_MESSAGE =
  "You can create one custom agent for free. Creating additional agents currently requires $MNEMOS access; subscriptions are coming soon.";

function normalizeEmail(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

export async function hasTokenGateAccess(admin: any, userId: string, email?: string): Promise<boolean> {
  const { data: role, error: roleError } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (roleError) console.warn("[custom-agent-entitlements] role check failed:", roleError);
  if (role) return true;

  const normalizedEmail = normalizeEmail(email);
  if (normalizedEmail) {
    const { data: emailBypass, error: emailError } = await admin
      .from("token_gate_email_allowlist")
      .select("email")
      .eq("email", normalizedEmail)
      .maybeSingle();
    if (emailError) console.warn("[custom-agent-entitlements] email bypass check failed:", emailError);
    if (emailBypass) return true;
  }

  const { data: verification, error: verificationError } = await admin
    .from("token_gate_verifications")
    .select("expires_at, wallet_address")
    .eq("user_id", userId)
    .maybeSingle();
  if (verificationError) console.warn("[custom-agent-entitlements] token verification check failed:", verificationError);

  const expiresAt = typeof verification?.expires_at === "string"
    ? new Date(verification.expires_at).getTime()
    : 0;
  if (expiresAt <= Date.now()) return false;

  // A saved verification only says the wallet qualified earlier. Check what it
  // holds now; fall back to the saved result only when the lookup itself fails.
  const wallet = typeof verification?.wallet_address === "string" ? verification.wallet_address : "";
  if (!wallet) return false;
  try {
    const [balance, price] = await Promise.all([fetchMnemosBalance(wallet), fetchMnemosPrice()]);
    return meetsTokenGate(balance * price);
  } catch (lookupError) {
    console.warn("[custom-agent-entitlements] live holding check unavailable, using saved verification:", lookupError);
    return true;
  }
}

export async function countEditableCustomAgents(admin: any, userId: string): Promise<number> {
  const { count, error } = await admin
    .from("agent_configs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_system", false)
    .eq("locked", false)
    .neq("role", "model_mind");

  if (error) {
    console.error("[custom-agent-entitlements] custom agent count failed:", error);
    throw new Error("custom_agent_count_failed");
  }

  return count ?? 0;
}

export async function ensureCanCreateCustomAgent(
  admin: any,
  userId: string,
  email?: string,
): Promise<{ ok: true; existingCount: number; tokenAccess: boolean } | { ok: false; status: number; body: Record<string, unknown> }> {
  const existingCount = await countEditableCustomAgents(admin, userId);
  if (existingCount < FREE_CUSTOM_AGENT_LIMIT) {
    return { ok: true, existingCount, tokenAccess: false };
  }

  const tokenAccess = await hasTokenGateAccess(admin, userId, email);
  if (tokenAccess) {
    return { ok: true, existingCount, tokenAccess };
  }

  return {
    ok: false,
    status: 403,
    body: {
      error: CUSTOM_AGENT_LIMIT_MESSAGE,
      code: "custom_agent_limit_requires_token",
      requires_token_gate: true,
      free_custom_agent_limit: FREE_CUSTOM_AGENT_LIMIT,
      existing_custom_agents: existingCount,
    },
  };
}

/**
 * Closes the gap between the limit check and the write: two creations sent at
 * the same moment can both pass the check. Call this right after a new custom
 * agent is written. If the account is now over the free limit without token
 * access, the new agent is removed again and the limit response is returned.
 * Failing closed means simultaneous creations can both be refused, never both kept.
 */
export async function enforceCustomAgentLimitAfterCreate(
  admin: any,
  userId: string,
  agentId: string,
  email?: string,
): Promise<{ ok: true } | { ok: false; status: number; body: Record<string, unknown> }> {
  const count = await countEditableCustomAgents(admin, userId);
  if (count <= FREE_CUSTOM_AGENT_LIMIT) return { ok: true };
  if (await hasTokenGateAccess(admin, userId, email)) return { ok: true };

  const { error } = await admin
    .from("agent_configs")
    .delete()
    .eq("user_id", userId)
    .eq("id", agentId);
  if (error) {
    console.error("[custom-agent-entitlements] could not remove over-limit agent:", error);
    throw new Error("custom_agent_limit_rollback_failed");
  }
  return {
    ok: false,
    status: 403,
    body: {
      error: CUSTOM_AGENT_LIMIT_MESSAGE,
      code: "custom_agent_limit_requires_token",
      requires_token_gate: true,
      free_custom_agent_limit: FREE_CUSTOM_AGENT_LIMIT,
      existing_custom_agents: count - 1,
    },
  };
}
