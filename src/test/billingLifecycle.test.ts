import { describe, expect, it } from "vitest";
import { billingReturnOrigin, billingPortalReturn, canPurchaseTopups, hasExistingSubscription, receiptState, upgradeCreditDifference } from "../../supabase/functions/_shared/billing-lifecycle";
import { PORTAL_POLICY } from "../../supabase/functions/_shared/billing-portal-policy";

describe("billing lifecycle safeguards", () => {
  it("grants the full 550-credit difference for a paid Plus-to-Pro upgrade", () => {
    expect(upgradeCreditDifference(700, 1800)).toBe(1100);
    expect(upgradeCreditDifference(1800, 700)).toBe(0);
  });
  it("invoices upgrades immediately and schedules decreasing-price downgrades", () => {
    expect(PORTAL_POLICY.subscription_update.proration_behavior).toBe("always_invoice");
    expect(PORTAL_POLICY.subscription_update.schedule_at_period_end.conditions).toEqual([{ type: "decreasing_item_amount" }]);
  });
  it("cancels renewal only at the paid period end", () => {
    expect(PORTAL_POLICY.subscription_cancel.mode).toBe("at_period_end");
    expect(PORTAL_POLICY.subscription_cancel.proration_behavior).toBe("none");
  });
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
  it("keeps canceled-plan access only through the paid period end", () => {
    const now = Date.parse("2026-12-10T00:00:00Z");
    const wallet = { plan: "plus", status: "canceled", founding_byok_free: false };
    expect(canPurchaseTopups({ ...wallet, current_period_end: "2026-12-11T00:00:00Z" }, now)).toBe(true);
    expect(canPurchaseTopups({ ...wallet, current_period_end: "2026-12-09T00:00:00Z" }, now)).toBe(false);
    expect(canPurchaseTopups({ ...wallet, current_period_end: null }, now)).toBe(false);
  });
  it("keeps an incomplete subscription out of duplicate checkout", () => {
    expect(hasExistingSubscription({ plan: "plus", status: "incomplete", current_period_end: null, founding_byok_free: false, stripe_subscription_id: "sub_existing" })).toBe(true);
  });
});