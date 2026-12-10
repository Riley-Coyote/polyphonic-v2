import { useEffect, useState } from "react";
import { ArrowRight, Check, MessageSquare } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import LandingParticleField from "@/components/LandingParticleField";
import { PaymentTestModeBanner } from "@/components/PaymentTestModeBanner";
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from "@/components/auth/AuthCard";
import { supabase } from "@/integrations/supabase/client";
import { messagesConnectUrl } from "@/lib/imessageBilling";

interface CheckoutStatus {
  ok: true;
  status: string;
  payment_status: string;
  checkout_status: string;
  price_id: string;
  kind: string;
  account_link_required: boolean;
}

export default function BillingReturnPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const portal = params.get("portal") === "1";
  const [status, setStatus] = useState<CheckoutStatus | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!token || portal) return;
    let cancelled = false;
    let attempts = 0;
    const load = async () => {
      const { data, error: invokeError } = await supabase.functions.invoke<CheckoutStatus>("billing-checkout", {
        body: { action: "status", token },
      });
      if (cancelled) return;
      if (invokeError || !data?.ok) {
        setError(true);
        return;
      }
      setStatus(data);
      attempts += 1;
      if (data.status !== "complete" && attempts < 15) window.setTimeout(load, 2000);
    };
    void load();
    return () => { cancelled = true; };
  }, [token, portal]);

  const paid = status?.payment_status === "paid" || status?.payment_status === "no_payment_required";
  const linePass = status?.price_id.startsWith("line_pass_") ?? false;
  const title = portal ? "Your billing portal is closed."
    : error ? "We couldn't confirm this checkout."
      : paid ? "Payment received."
        : "Confirming your payment…";

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden" style={{ background: "var(--floor)" }}>
      <LandingParticleField state="auth" />
      <PaymentTestModeBanner />
      <header className="relative px-6 md:px-10 py-5" style={{ zIndex: 3 }}>
        <Link to="/" aria-label="Polyphonic" className="consent-wordmark">POLYPHONIC</Link>
      </header>
      <main className="relative min-h-[calc(100vh-90px)] w-full flex items-center justify-center px-4 sm:px-6 pb-12" style={{ zIndex: 1 }}>
        <div className="w-full" style={{ maxWidth: 440 }}>
          <AuthCard>
            <AuthCardEyebrow>Polyphonic · Billing</AuthCardEyebrow>
            <AuthCardTitle>{title}</AuthCardTitle>
            <AuthCardSubtitle>
              {portal ? "You can return to your Polyphonic conversation whenever you're ready."
                : error ? "Return to your Polyphonic thread and ask for your balance, or request a fresh checkout link."
                  : paid ? "Your plan and credits are attached to your iMessage account."
                    : "This usually takes a few seconds. You can keep this page open."}
            </AuthCardSubtitle>

            {paid && <div className="consent-actions"><span className="consent-meta"><Check size={14} aria-hidden="true" /> Checkout complete</span></div>}

            {paid && linePass && (
              <div className="consent-actions" style={{ alignItems: "stretch" }}>
                <a href={messagesConnectUrl()} className="consent-allow">
                  <MessageSquare size={14} aria-hidden="true" /> Back to Messages to add your key
                </a>
                <p className="consent-quiet" style={{ margin: 0, textAlign: "center" }}>
                  Or text CONNECT in your Polyphonic thread to add OpenRouter or your API key.
                </p>
              </div>
            )}

            {status?.account_link_required && (
              <>
                <p className="consent-quiet" style={{ marginTop: 20 }}>
                  This email already has a Polyphonic account. For your security, nothing was merged automatically. Sign in and link iMessage to combine your plan, credits and memories.
                </p>
                <div className="consent-actions">
                  <Link to="/link-imessage" className="consent-allow">Sign in and link iMessage <ArrowRight size={14} aria-hidden="true" /></Link>
                </div>
              </>
            )}

            {!linePass && !status?.account_link_required && (
              <p className="consent-meta">Return to your Polyphonic thread whenever you're ready.</p>
            )}
            {!status?.account_link_required && (
              <div className="consent-actions" style={{ marginTop: 12 }}>
                <Link to="/settings/account" className="consent-quiet" style={{ textDecoration: "underline" }}>
                  View plan &amp; balance in Account Settings
                </Link>
              </div>
            )}
          </AuthCard>
        </div>
      </main>
    </div>
  );
}
