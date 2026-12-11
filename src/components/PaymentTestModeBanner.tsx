import "@/styles/shell-billing.css";

const clientToken = import.meta.env.VITE_PAYMENTS_CLIENT_TOKEN;

export function PaymentTestModeBanner() {
  if (!clientToken) {
    return (
      <div className="poly-pay-banner poly-pay-banner--unconfigured w-full border-b px-4 py-2 text-center text-sm" style={{ borderColor: "var(--rose-accent)", color: "var(--rose-accent)", background: "var(--surface-1)" }}>
        Production checkout is not configured. Complete Stripe go-live in your Lovable project to accept real payments.
      </div>
    );
  }
  if (clientToken.startsWith("pk_test_")) {
    return (
      <div className="poly-pay-banner poly-pay-banner--test w-full border-b px-4 py-2 text-center text-sm" style={{ borderColor: "var(--border-subtle)", color: "var(--amber-soft)", background: "var(--surface-1)" }}>
        All payments made in the preview are in test mode.{" "}
        <a href="https://docs.lovable.dev/features/payments#test-and-live-environments" target="_blank" rel="noopener noreferrer" className="underline font-medium">
          Read more
        </a>
      </div>
    );
  }
  return null;
}
