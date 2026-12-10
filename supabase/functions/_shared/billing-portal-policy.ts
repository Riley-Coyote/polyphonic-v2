export const PORTAL_POLICY = {
  invoice_history: { enabled: true },
  payment_method_update: { enabled: true },
  customer_update: { enabled: true, allowed_updates: ["address", "name", "tax_id"] as ("address" | "name" | "tax_id")[] },
  subscription_cancel: { enabled: true, mode: "at_period_end" as const, proration_behavior: "none" as const },
  subscription_update: {
    enabled: true, default_allowed_updates: ["price"] as "price"[], proration_behavior: "always_invoice" as const,
    schedule_at_period_end: { conditions: [{ type: "decreasing_item_amount" as const }] },
  },
};