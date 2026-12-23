import "@/styles/shell-billing.css";

const clientToken = import.meta.env.VITE_PAYMENTS_CLIENT_TOKEN;

export function PaymentTestModeBanner() {
  if (!clientToken) {
    if (!import.meta.env.DEV) return null;
    return (
      <div
        className="poly-pay-banner poly-pay-banner--unconfigured w-full border-b px-4 py-2 text-center text-sm"
        style={{
          borderColor: "var(--rose-accent)",
          color: "var(--rose-accent)",
          background: "var(--surface-1)",
        }}
      >
        Checkout is not configured in this local build. Set{" "}
        <code>VITE_PAYMENTS_CLIENT_TOKEN</code> to test Stripe checkout.
      </div>
    );
  }
  if (clientToken.startsWith("pk_test_")) {
    return (
      <div
        className="poly-pay-banner poly-pay-banner--test w-full border-b px-4 py-2 text-center text-sm"
        style={{
          borderColor: "var(--border-subtle)",
          color: "var(--amber-accent)",
          background: "var(--surface-1)",
        }}
      >
        Test mode — payments in this preview do not charge real cards.
      </div>
    );
  }
  return null;
}
