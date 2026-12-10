import { useEffect, useMemo, useState } from "react";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { Link, useSearchParams } from "react-router-dom";
import LandingParticleField from "@/components/LandingParticleField";
import { PaymentTestModeBanner } from "@/components/PaymentTestModeBanner";
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from "@/components/auth/AuthCard";
import { supabase } from "@/integrations/supabase/client";
import { getStripe } from "@/lib/stripe";

export default function BillingCheckoutPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError("This checkout link is incomplete. Ask Luca for a fresh upgrade link.");
      return;
    }
    let cancelled = false;
    void supabase.functions.invoke<{ clientSecret?: string; reason?: string }>("billing-checkout", {
      body: { action: "create", token },
    }).then(({ data, error: invokeError }) => {
      if (cancelled) return;
      if (invokeError || !data?.clientSecret) {
        setError(data?.reason === "checkout_expired"
          ? "This checkout link expired. Ask Luca for a fresh one."
          : "Checkout could not open. Ask Luca for a fresh upgrade link.");
        return;
      }
      setClientSecret(data.clientSecret);
    }).catch(() => {
      if (!cancelled) setError("Checkout could not open. Check your connection and try again.");
    });
    return () => { cancelled = true; };
  }, [token]);

  const options = useMemo(() => clientSecret ? { clientSecret } : null, [clientSecret]);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden" style={{ background: "var(--floor)" }}>
      <LandingParticleField state="auth" />
      <PaymentTestModeBanner />
      <header className="relative px-6 md:px-10 py-5" style={{ zIndex: 3 }}>
        <Link to="/" aria-label="Polyphonic" className="consent-wordmark">POLYPHONIC</Link>
      </header>
      <main className="relative mx-auto w-full px-4 sm:px-6 pb-12" style={{ zIndex: 1, maxWidth: 760 }}>
        {!clientSecret ? (
          <div className="mx-auto pt-8" style={{ maxWidth: 440 }}>
            <AuthCard>
              <AuthCardEyebrow>Polyphonic · Subscription</AuthCardEyebrow>
              <AuthCardTitle>{error ? "This link needs a refresh." : "Opening secure checkout…"}</AuthCardTitle>
              <AuthCardSubtitle>{error ?? "Your plan and credits will be attached to your iMessage account."}</AuthCardSubtitle>
            </AuthCard>
          </div>
        ) : options ? (
          <div id="checkout" className="rounded-2xl overflow-hidden" style={{ background: "var(--surface-1)", border: "1px solid var(--border-subtle)" }}>
            <EmbeddedCheckoutProvider stripe={getStripe()} options={options}>
              <EmbeddedCheckout />
            </EmbeddedCheckoutProvider>
          </div>
        ) : null}
      </main>
    </div>
  );
}
