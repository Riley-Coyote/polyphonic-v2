import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Section } from "@/components/settings/Section";
import { GhostButton, PrimaryButton } from "@/components/settings/FormControls";
import {
  BILLING_PLANS,
  TOPUP_PACKS,
  formatBillingDate,
  formatLedgerLabel,
  formatPlanLabel,
  formatStatusLabel,
  openBillingPortal,
  startBillingCheckout,
  type BillingAccountSummary,
  type BillingInterval,
  type BillingPriceId,
} from "@/lib/billingAccount";

interface BillingSectionProps {
  summary: BillingAccountSummary | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
}

export function BillingSection({ summary, loading, error, onRefresh }: BillingSectionProps) {
  const navigate = useNavigate();
  const [interval, setInterval] = useState<BillingInterval>("month");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  const handleCheckout = async (priceId: BillingPriceId) => {
    setBusyKey(priceId);
    setActionError("");
    try {
      const { checkout_path } = await startBillingCheckout(priceId);
      navigate(checkout_path);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not start checkout.");
    } finally {
      setBusyKey(null);
    }
  };

  const handlePortal = async () => {
    setBusyKey("portal");
    setActionError("");
    try {
      const url = await openBillingPortal(`${window.location.origin}/settings/account`);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not open the billing portal.");
    } finally {
      setBusyKey(null);
    }
  };

  const periodDate = formatBillingDate(summary?.current_period_end ?? null);
  const nextGrantDate = formatBillingDate(summary?.next_credit_grant_at ?? null);
  const isPastDue = summary?.status === "past_due";

  return (
    <Section
      number="02"
      name="Billing"
      title="Subscription & credits"
      desc="Check your credit balance, pick or switch a plan, buy top-ups, and manage invoices."
    >
      {summary?.environment === "sandbox" && (
        <div className="mb-4 rounded-xl px-3.5 py-2.5 text-xs" style={{ background: "var(--surface-1)", border: "1px solid var(--border-faint)", color: "var(--amber-soft)", fontFamily: "var(--font-sans)" }}>
          Test mode is active. Purchases use Stripe test cards and no real money is charged.
        </div>
      )}

      {isPastDue && (
        <div className="mb-4 rounded-xl px-3.5 py-2.5 text-xs" style={{ background: "var(--surface-1)", border: "1px solid var(--red-accent)", color: "var(--red-accent)", fontFamily: "var(--font-sans)" }}>
          Your last payment failed. Update your payment method in the billing portal to keep your plan active.
        </div>
      )}

      {(error || actionError) && (
        <p className="mb-4 text-xs" style={{ color: "var(--red-accent)", fontFamily: "var(--font-sans)" }}>
          {actionError || error}
        </p>
      )}

      {/* Balance overview */}
      <div className="rounded-xl p-4 sm:p-5" style={{ background: "var(--surface-1)", border: "1px solid var(--border-faint)" }}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[11px] uppercase" style={{ fontFamily: "var(--font-mono)", letterSpacing: "var(--track-folio)", color: "var(--text-tertiary)" }}>
              Credit balance
            </div>
            <div className="mt-1 text-3xl font-medium" style={{ fontFamily: "var(--font-mono)", color: "var(--ink)" }}>
              {loading && !summary ? "—" : (summary?.total_balance ?? 0).toLocaleString()}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: "var(--text-tertiary)", fontFamily: "var(--font-sans)" }}>
              <span>Monthly: <strong style={{ color: "var(--text-primary)", fontFamily: "var(--font-mono)" }}>{summary?.monthly_balance ?? 0}</strong></span>
              <span>Top-up: <strong style={{ color: "var(--text-primary)", fontFamily: "var(--font-mono)" }}>{summary?.topup_balance ?? 0}</strong></span>
              {summary && (
                <span>
                  {formatPlanLabel(summary.plan, summary.founding_byok_free)} · {formatStatusLabel(summary.status, summary.cancel_at_period_end)}
                </span>
              )}
            </div>
            {(periodDate || nextGrantDate || summary?.byok_allowed) && (
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: "var(--text-tertiary)", fontFamily: "var(--font-sans)" }}>
                {periodDate && (
                  <span>{summary?.cancel_at_period_end ? `Access ends ${periodDate}` : `Renews ${periodDate}`}</span>
                )}
                {nextGrantDate && <span>Next monthly grant {nextGrantDate}</span>}
                {summary?.byok_allowed && <span>BYOK enabled</span>}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {summary?.has_stripe_customer && (
              <PrimaryButton
                label={busyKey === "portal" ? "Opening…" : "Manage subscription"}
                onClick={handlePortal}
                disabled={busyKey !== null}
              />
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Refresh balance"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs transition-opacity disabled:opacity-50"
              style={{ borderRadius: 999, background: "transparent", border: "1px solid var(--border-faint)", color: "var(--text-secondary)", fontFamily: "var(--font-sans)", cursor: "pointer" }}
            >
              <RefreshCw size={12} aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Plans */}
      <div className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium" style={{ color: "var(--ink)", fontFamily: "var(--font-sans)" }}>
            Plans
          </div>
          <div className="inline-flex p-0.5" style={{ borderRadius: 999, background: "var(--surface-1)", border: "1px solid var(--border-faint)" }}>
            {(["month", "year"] as const).map((mode) => {
              const active = interval === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setInterval(mode)}
                  className="px-3 py-1 text-xs transition-colors"
                  style={{
                    borderRadius: 999,
                    background: active ? "var(--surface-3)" : "transparent",
                    color: active ? "var(--ink)" : "var(--text-tertiary)",
                    fontFamily: "var(--font-sans)",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  {mode === "month" ? "Monthly" : "Yearly (2 mo free)"}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {BILLING_PLANS.map((plan) => {
            const priceId = interval === "month" ? plan.monthlyPriceId : plan.yearlyPriceId;
            const isCurrent = summary?.plan === plan.id && summary.has_active_subscription;
            const needsPortal = Boolean(summary?.has_active_subscription);
            const isBusy = busyKey === priceId || (needsPortal && busyKey === "portal");
            return (
              <div
                key={plan.id}
                className="flex flex-col justify-between gap-3 rounded-xl p-4"
                style={{
                  background: "var(--surface-1)",
                  border: isCurrent ? "1px solid var(--accent-soft)" : "1px solid var(--border-faint)",
                }}
              >
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium" style={{ color: "var(--ink)", fontFamily: "var(--font-sans)" }}>{plan.name}</span>
                    <span className="text-xs" style={{ color: "var(--ink)", fontFamily: "var(--font-mono)" }}>
                      {interval === "month" ? plan.monthlyPrice : plan.yearlyPrice}
                    </span>
                  </div>
                  <div className="mt-1 text-xs" style={{ color: "var(--accent-soft)", fontFamily: "var(--font-mono)" }}>
                    {plan.creditsLabel}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--text-tertiary)", fontFamily: "var(--font-sans)", margin: "6px 0 0" }}>
                    {plan.detail}
                  </p>
                </div>
                <div className="pt-1">
                  {isCurrent ? (
                    <GhostButton label="Current plan" onClick={handlePortal} disabled={busyKey !== null} />
                  ) : needsPortal ? (
                    <GhostButton
                      label={isBusy ? "Opening…" : "Switch in portal"}
                      onClick={handlePortal}
                      disabled={busyKey !== null}
                    />
                  ) : (
                    <GhostButton
                      label={isBusy ? "Opening…" : `Choose ${plan.name}`}
                      onClick={() => handleCheckout(priceId)}
                      disabled={busyKey !== null}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Credit top-ups */}
      <div className="mt-6">
        <div className="mb-1 text-xs font-medium" style={{ color: "var(--ink)", fontFamily: "var(--font-sans)" }}>
          Credit top-ups
        </div>
        <p className="mb-3 text-xs" style={{ color: "var(--text-tertiary)", fontFamily: "var(--font-sans)", margin: "0 0 12px" }}>
          {summary?.can_buy_topups
            ? "Top-up credits stay in your balance while your plan or Line Pass is active."
            : "Available with Line Pass or any active subscription plan."}
        </p>
        <div className="flex flex-wrap gap-2.5">
          {TOPUP_PACKS.map((pack) => (
            <GhostButton
              key={pack.id}
              label={busyKey === pack.id ? "Opening…" : `+${pack.credits} credits · ${pack.price}`}
              onClick={() => handleCheckout(pack.id)}
              disabled={busyKey !== null || !summary?.can_buy_topups}
            />
          ))}
          {summary?.has_stripe_customer && (
            <button
              type="button"
              onClick={handlePortal}
              disabled={busyKey !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs transition-opacity disabled:opacity-50"
              style={{ borderRadius: 999, background: "transparent", border: "1px solid var(--border-faint)", color: "var(--text-secondary)", fontFamily: "var(--font-sans)", cursor: "pointer" }}
            >
              Invoices &amp; card <ExternalLink size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Recent activity */}
      {summary && summary.ledger.length > 0 && (
        <div className="mt-6">
          <div className="mb-2 text-xs font-medium" style={{ color: "var(--ink)", fontFamily: "var(--font-sans)" }}>
            Recent credit activity
          </div>
          <div style={{ borderTop: "1px solid var(--hairline)" }}>
            {summary.ledger.map((item) => {
              const delta = item.entry_kind === "debit" ? -Math.abs(item.credits) : item.credits;
              const dateLabel = formatBillingDate(item.created_at) ?? "";
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 py-2.5 text-xs"
                  style={{ borderBottom: "1px solid var(--hairline)" }}
                >
                  <div className="min-w-0">
                    <div style={{ color: "var(--text-primary)", fontFamily: "var(--font-sans)" }}>
                      {formatLedgerLabel(item)}
                    </div>
                    <div style={{ color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", fontSize: 11 }}>
                      {dateLabel}
                    </div>
                  </div>
                  <span
                    style={{
                      fontFamily: "var(--font-mono)",
                      color: delta >= 0 ? "var(--accent-soft)" : "var(--text-secondary)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {delta >= 0 ? `+${delta}` : delta}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Section>
  );
}