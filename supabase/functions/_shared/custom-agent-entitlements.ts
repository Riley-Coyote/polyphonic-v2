export const FREE_CUSTOM_AGENT_LIMIT = Number.MAX_SAFE_INTEGER;

export const CUSTOM_AGENT_LIMIT_MESSAGE =
  "Custom agent creation is open without a wallet token gate.";

/**
 * Legacy $50 $MNEMOS wallet token gate has been retired.
 * Kept as a no-op export so existing callers continue to work cleanly.
 */
export async function hasTokenGateAccess(_admin: any, _userId: string, _email?: string): Promise<boolean> {
  return true;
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
  _email?: string,
): Promise<{ ok: true; existingCount: number; tokenAccess: boolean } | { ok: false; status: number; body: Record<string, unknown> }> {
  const existingCount = await countEditableCustomAgents(admin, userId);
  return { ok: true, existingCount, tokenAccess: true };
}

export async function enforceCustomAgentLimitAfterCreate(
  _admin: any,
  _userId: string,
  _agentId: string,
  _email?: string,
): Promise<{ ok: true } | { ok: false; status: number; body: Record<string, unknown> }> {
  return { ok: true };
}
