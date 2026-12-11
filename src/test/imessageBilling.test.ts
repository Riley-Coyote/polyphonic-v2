import { describe, expect, it } from "vitest";
import {
  PRICE_CATALOG,
  calculateDebitCost,
  defaultModelForPlan,
  isOpaqueIMessageAccountId,
  messagesConnectUrl,
} from "../../supabase/functions/_shared/imessage-billing";

describe("iMessage billing rules", () => {
  it("charges one credit for a Sonnet reply and two for Opus", () => {
    expect(calculateDebitCost({ model: "sonnet-5.5" })).toBe(1);
    expect(calculateDebitCost({ model: "opus-5.5" })).toBe(2);
  });

  it("charges heavy turns and each replying mind", () => {
    expect(calculateDebitCost({ model: "opus-5.5", replying_minds: 3, heavy_turn: true })).toBe(9);
  });

  it("adds voice and generated-image charges once per turn", () => {
    expect(calculateDebitCost({ model: "sonnet-5.5", voice: "elevenlabs", ai_images: 2 })).toBe(7);
    expect(calculateDebitCost({ model: "sonnet-5.5", voice: "openai_tts" })).toBe(2);
  });

  it("grants annual plans the same monthly credit amount as monthly plans", () => {
    expect(PRICE_CATALOG.starter_yearly.credits).toBe(120);
    expect(PRICE_CATALOG.plus_yearly.credits).toBe(300);
    expect(PRICE_CATALOG.pro_yearly.credits).toBe(1800);
    expect(PRICE_CATALOG.plus_yearly.interval).toBe("year");
  });

  it("uses the locked model defaults", () => {
    expect(defaultModelForPlan("trial")).toBe("opus-5.5");
    expect(defaultModelForPlan("starter")).toBe("sonnet-5.5");
    expect(defaultModelForPlan("plus")).toBe("sonnet-5.5");
    expect(defaultModelForPlan("pro")).toBe("opus-5.5");
  });

  it("accepts opaque account IDs and rejects raw phone numbers", () => {
    expect(isOpaqueIMessageAccountId("acct_7f29ac-42:Luca")).toBe(true);
    expect(isOpaqueIMessageAccountId("+1 (415) 823-4581")).toBe(false);
    expect(isOpaqueIMessageAccountId("14158234581")).toBe(false);
  });

  it("links Line Pass success back to Messages with CONNECT prefilled", () => {
    expect(messagesConnectUrl()).toBe("sms:+14158234581?&body=CONNECT");
  });
});
