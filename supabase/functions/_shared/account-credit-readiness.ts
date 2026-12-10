import { ACCOUNT_CREDIT_MODELS, creditRequestBudget } from "./account-credit-models.ts";
let checkedAt = 0;
let available = false;

// Avoid selling access to an unavailable provider, without disclosing its key or balance.
export async function accountCreditChatAvailable(): Promise<boolean> {
  if (Date.now() - checkedAt < 60_000) return available;
  checkedAt = Date.now();
  const key = Deno.env.get("OPENROUTER_API_KEY")?.trim();
  if (!key) return available = false;
  try {
    const options = { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) };
    const [response, keyResponse, modelsResponse] = await Promise.all([fetch("https://openrouter.ai/api/v1/credits", options), fetch("https://openrouter.ai/api/v1/key", options), fetch("https://openrouter.ai/api/v1/models", { signal: options.signal })]);
    if (!response.ok || !keyResponse.ok || !modelsResponse.ok) return available = false;
    const [{ data }, { data: keyData }, { data: models }] = await Promise.all([response.json(), keyResponse.json(), modelsResponse.json()]);
    const budgets = Object.values(ACCOUNT_CREDIT_MODELS).map(model => {
      const match = Array.isArray(models) ? models.find(item => item.id === model.id) : undefined;
      return match ? creditRequestBudget(match.pricing ?? {}) : Infinity;
    });
    const minimum = Math.max(...budgets);
    if (typeof keyData?.limit_remaining === "number" && keyData.limit_remaining < minimum) return available = false;
    return available = Number.isFinite(minimum) && typeof data?.total_credits === "number" && typeof data?.total_usage === "number" && data.total_credits - data.total_usage >= minimum;
  } catch { return available = false; }
}