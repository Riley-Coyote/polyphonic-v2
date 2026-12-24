import { useEffect, useMemo, useRef, useState } from "react";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import LandingParticleField from "@/components/LandingParticleField";
import { AlpinePaintingCanvas } from "@/components/frontdoor/AlpinePaintingCanvas";
import PolyphonicMark from "@/components/PolyphonicMark";
import { PaymentTestModeBanner } from "@/components/PaymentTestModeBanner";
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from "@/components/auth/AuthCard";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useShellVersionStore } from "@/stores/shellVersionStore";
import "@/styles/connector.css";
import { supabase } from "@/integrations/supabase/client";
import { getStripeEnvironmentSafe, getStripeSafe } from "@/lib/stripe";
import { billingErrorReason } from "@/lib/billingErrors";
import "@/styles/shell-billing.css";

export default function BillingCheckoutPage() {
  useDocumentTitle("Checkout");
  const isDesktopShell = useShellVersionStore((s) => s.version === "desktop");
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token") ?? "";
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cardElRef = useRef<HTMLDivElement>(null);
  const stripeEnv = getStripeEnvironmentSafe();

  useEffect(() => {
    if (!stripeEnv) {
      setError(
        "Online checkout is temporarily unavailable. Contact support@polyphonic.chat if you need help with your plan.",
      );
      return;
    }
    if (!token) {
      setError("This checkout link is incomplete. Open a fresh checkout from Account Settings.");
      return;
    }
    let cancelled = false;
    void supabase.functions
      .invoke<{ clientSecret?: string; reason?: string; environment?: string }>("billing-checkout", {
        body: { action: "create", token },
      })
      .then(async ({ data, error: invokeError }) => {
        if (cancelled) return;
        if (invokeError || !data?.clientSecret) {
          const reason = await billingErrorReason(invokeError, data);
          if (cancelled) return;
          if (reason === "checkout_complete") {
            navigate(`/billing/return?token=${encodeURIComponent(token)}`, { replace: true });
            return;
          }
          setError(
            reason === "checkout_expired"
              ? "This checkout link expired. Return to Account Settings to open a fresh one."
              : reason === "use_portal_to_change_plan"
                ? "You already have a subscription. Open Manage subscription in Account Settings."
                : reason === "subscription_checkout_in_progress"
                  ? "Another subscription checkout is already open. Finish it or wait 30 minutes for it to expire."
                  : "Checkout could not open. Return to Account Settings or open a fresh link.",
          );
          return;
        }
        if (data.environment !== stripeEnv) {
          setError("This checkout link belongs to a different payment environment. Open a fresh checkout from this app.");
          return;
        }
        setClientSecret(data.clientSecret);
      })
      .catch(() => {
        if (!cancelled) setError("Checkout could not open. Check your connection and try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [token, navigate, stripeEnv]);

  const options = useMemo(() => (clientSecret ? { clientSecret } : null), [clientSecret]);
  const stripePromise = useMemo(() => (clientSecret ? getStripeSafe() : null), [clientSecret]);

  return (
    <div
      className="poly-billing-standalone poly-billing-standalone--checkout relative min-h-screen w-full overflow-x-hidden"
      style={{ background: "var(--floor)" }}
    >
      <a href="#main-content" className="poly-skip-link">
        Skip to main content
      </a>
      {isDesktopShell ? (
        <AlpinePaintingCanvas state="auth" intensity="subtle" />
      ) : (
        <LandingParticleField state="auth" cardRef={cardElRef} />
      )}
      <PaymentTestModeBanner />
      <header className="poly-billing-standalone__header relative px-6 md:px-10 py-5" style={{ zIndex: 3 }}>
        <Link to="/" aria-label="Polyphonic" className="consent-wordmark inline-flex items-center gap-2">
          <PolyphonicMark size={14} strokeWidth={5.5} />
          <span>{isDesktopShell ? "Polyphonic" : "POLYPHONIC"}</span>
        </Link>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="poly-billing-standalone__main relative mx-auto w-full px-4 sm:px-6 pb-12"
        style={{ zIndex: 1, maxWidth: 760 }}
      >
        {!clientSecret || !stripePromise ? (
          <div ref={cardElRef} className="poly-billing-card mx-auto pt-8" style={{ maxWidth: 440 }}>
            <AuthCard>
              <AuthCardEyebrow>Polyphonic · Subscription</AuthCardEyebrow>
              <AuthCardTitle>
                {!stripeEnv
                  ? "Checkout is unavailable."
                  : error
                    ? "This link needs a refresh."
                    : "Opening secure checkout…"}
              </AuthCardTitle>
              <AuthCardSubtitle>
                {error ?? "Your purchase will be attached to the account that opened this checkout."}
              </AuthCardSubtitle>
              {(error || !stripeEnv) && (
                <Link to="/settings/account" className="consent-quiet">
                  Back to Account Settings
                </Link>
              )}
            </AuthCard>
          </div>
        ) : options ? (
          <div
            id="checkout"
            className="poly-billing-checkout-frame rounded-2xl overflow-hidden"
            style={{ background: "var(--surface-1)", border: "1px solid var(--border-subtle)" }}
          >
            <EmbeddedCheckoutProvider stripe={stripePromise} options={options}>
              <EmbeddedCheckout />
            </EmbeddedCheckoutProvider>
          </div>
        ) : null}
      </main>
    </div>
  );
}
