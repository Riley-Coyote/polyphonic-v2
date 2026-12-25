import { describe, expect, it } from "vitest";
import {
  BILLING_PLANS,
  TOPUP_PACKS,
  formatLedgerLabel,
  formatPlanLabel,
  formatStatusLabel,
} from "@/lib/billingAccount";

describe("billingAccount catalog and formatting", () => {
  it("matches the locked subscription tiers and top-up packs", () => {
    expect(BILLING_PLANS.map((p) => [p.id, p.monthlyPrice, p.yearlyPrice])).toEqual([
      ["line_pass", "$5/mo", "$49/yr"],
      ["starter", "$10/mo", "$100/yr"],
      ["plus", "$20/mo", "$200/yr"],
      ["pro", "$50/mo", "$500/yr"],
    ]);
    expect(TOPUP_PACKS).toEqual([
      { id: "topup_500", credits: 500, price: "$15" },
      { id: "topup_1000", credits: 1000, price: "$25" },
    ]);
  });

  it("formats plan and status labels clearly", () => {
    expect(formatPlanLabel("trial", true)).toBe("Founding 50");
    expect(formatPlanLabel("trial", false)).toBe("Trial");
    expect(formatPlanLabel("line_pass")).toBe("Line Pass");
    expect(formatPlanLabel("none")).toBe("No plan");
    expect(formatStatusLabel("active", true)).toBe("Canceling at period end");
    expect(formatStatusLabel("past_due", false)).toBe("Payment past due");
  });

  it("formats ledger entries for grants, top-ups, and model debits", () => {
    expect(formatLedgerLabel({
      id: "1",
      entry_kind: "debit",
      payment_source: "promo",
      credits: 2,
      monthly_delta: -2,
      topup_delta: 0,
      breakdown: { model: "opus-5.5" },
      created_at: "2026-12-10T00:00:00Z",
    })).toBe("Reply (opus-5.5)");
    expect(formatLedgerLabel({
      id: "2",
      entry_kind: "topup",
      payment_source: "stripe",
      credits: 150,
      monthly_delta: 0,
      topup_delta: 150,
      breakdown: {},
      created_at: "2026-12-10T00:00:00Z",
    })).toBe("Credit top-up");
    expect(formatLedgerLabel({
      id: "3",
      entry_kind: "debit",
      payment_source: "stripe",
      credits: -500,
      monthly_delta: 0,
      topup_delta: -500,
      breakdown: { refund: true, dispute: false },
      created_at: "2026-12-25T00:00:00Z",
    })).toBe("Refunded credit adjustment");
    expect(formatLedgerLabel({
      id: "4",
      entry_kind: "debit",
      payment_source: "stripe",
      credits: -500,
      monthly_delta: 0,
      topup_delta: -500,
      breakdown: { refund: true, dispute: true },
      created_at: "2026-12-25T00:00:00Z",
    })).toBe("Payment dispute adjustment");
  });
});