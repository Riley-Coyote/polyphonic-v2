import { describe, expect, it } from "vitest";
import { billingErrorReason } from "@/lib/billingErrors";

describe("billing response errors", () => {
  it("preserves the server refusal on a non-success HTTP response", async () => {
    const context = new Response(JSON.stringify({ ok: false, reason: "topup_requires_active_plan" }), { status: 403 });
    expect(await billingErrorReason({ context }, null)).toBe("topup_requires_active_plan");
    expect(context.bodyUsed).toBe(false);
  });
  it("does not invent a refusal for a network error", async () => {
    expect(await billingErrorReason(new Error("offline"), null)).toBeUndefined();
  });
});