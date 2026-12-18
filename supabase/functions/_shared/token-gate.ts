// Live $MNEMOS holding lookup, shared by the wallet verification and by
// checks that must not trust a saved verification on its own.
export const MNEMOS_MINT = "BMcReKHFc5KssDgDisZBq3YmJe5RdjnBUumxpXpRpump";
export const TOKEN_GATE_MIN_USD = 50;
const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const PRICE_CACHE_TTL_MS = 60 * 60 * 1000;

let priceCache: { price: number; fetchedAt: number } | null = null;

export function meetsTokenGate(usdValue: number): boolean {
  return Number.isFinite(usdValue) && usdValue >= TOKEN_GATE_MIN_USD;
}

/** Throws when no balance lookup succeeded, so a failed lookup is never read as "holds nothing". */
export async function fetchMnemosBalance(owner: string): Promise<number> {
  const rpc = Deno.env.get("SOLANA_RPC_URL") || "https://api.mainnet-beta.solana.com";
  let total = 0;
  let answered = false;
  // The mint filter already covers both token programs; the second pass is a retry.
  for (const _program of [SPL_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    let data: any;
    try {
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getTokenAccountsByOwner",
          params: [owner, { mint: MNEMOS_MINT }, { encoding: "jsonParsed", commitment: "confirmed" }],
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) continue;
      data = await res.json();
    } catch {
      continue;
    }
    if (data?.error || !Array.isArray(data?.result?.value)) continue;
    answered = true;
    for (const a of data.result.value) {
      const amt = a?.account?.data?.parsed?.info?.tokenAmount?.uiAmount;
      if (typeof amt === "number") total += amt;
    }
    if (total > 0) break;
  }
  if (!answered) throw new Error("token_balance_lookup_failed");
  return total;
}

export async function fetchMnemosPrice(): Promise<number> {
  const now = Date.now();
  if (priceCache && now - priceCache.fetchedAt < PRICE_CACHE_TTL_MS) return priceCache.price;
  const res = await fetch(`https://lite-api.jup.ag/price/v3?ids=${MNEMOS_MINT}`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Jupiter price fetch failed: ${res.status}`);
  const data = await res.json();
  const entry = data?.[MNEMOS_MINT] ?? data?.data?.[MNEMOS_MINT];
  const price = Number(entry?.usdPrice ?? entry?.price ?? 0);
  if (!price || !Number.isFinite(price)) throw new Error("Invalid price returned from Jupiter");
  priceCache = { price, fetchedAt: now };
  return price;
}
