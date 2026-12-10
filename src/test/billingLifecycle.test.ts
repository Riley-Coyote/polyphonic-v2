import { describe, expect, it } from "vitest";
import { billingReturnOrigin, billingPortalReturn, canPurchaseTopups, hasExistingSubscription, receiptState } from "../../supabase/functions/_shared/billing-lifecycle";

describe("billing lifecycle safeguards", () => {
  it("keeps test checkout in preview but never sends live checkout to localhost", () => {
    expect(billingReturnOrigin("http://localhost:8080/billing/return", "sandbox")).toBe("http://localhost:8080");
    expect(() => billingReturnOrigin("http://localhost:8080", "live")).toThrow("invalid_return_origin");
  });
  it("rejects external portal return destinations", () => {
    expect(() => billingPortalReturn("https://attacker.example", "sandbox")).toThrow("invalid_return_origin");
    expect(billingPortalReturn("https://polyphonic.chat/anything", "live")).toBe("https://polyphonic.chat/settings/account");
  });
  it("does not call a paid checkout fulfilled before the wallet is updated", () => {
    expect(receiptState({ status: "open", payment_status: "paid", checkout_status: "complete" })).toBe("fulfilling");
    expect(receiptState({ status: "complete", payment_status: "paid", checkout_status: "complete" })).toBe("complete");
  });
  it("preserves failed and expired receipt outcomes", () => {
    expect(receiptState({ status: "failed", payment_status: "unpaid", checkout_status: "complete" })).toBe("failed");
    expect(receiptState({ status: "open", payment_status: "unpaid", checkout_status: "expired" })).toBe("expired");
  });
  it("rejects top-ups for an expired active plan", () => {
    expect(canPurchaseTopups({ plan: "plus", status: "active", current_period_end: "2026-12-01T00:00:00Z", founding_byok_free: false }, Date.parse("2026-12-10T00:00:00Z"))).toBe(false);
  });
  it("keeps an incomplete subscription out of duplicate checkout", () => {
    expect(hasExistingSubscription({ plan: "plus", status: "incomplete", current_period_end: null, founding_byok_free: false, stripe_subscription_id: "sub_existing" })).toBe(true);
  });
});