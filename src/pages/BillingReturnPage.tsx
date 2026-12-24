import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, MessageSquare, RefreshCw } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import LandingParticleField from "@/components/LandingParticleField";
import { AlpinePaintingCanvas } from "@/components/frontdoor/AlpinePaintingCanvas";
import PolyphonicMark from "@/components/PolyphonicMark";
import { PaymentTestModeBanner } from "@/components/PaymentTestModeBanner";
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from "@/components/auth/AuthCard";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useShellVersionStore } from "@/stores/shellVersionStore";
import "@/styles/connector.css";
import { supabase } from "@/integrations/supabase/client";
import { isAnonymousUser } from "@/lib/accessTier";
import { imessageHomeUrl, imessageWebUrl, messagesConnectUrl } from "@/lib/imessageBilling";
import { useAuthStore } from "@/stores/authStore";
import { receiptState } from "../../supabase/functions/_shared/billing-lifecycle";
import "@/styles/shell-billing.css";

interface CheckoutStatus {
  ok: true;
  status: string;
  payment_status: string;
  checkout_status: string;
  price_id: string;
  kind: string;
  account_link_required: boolean;
  checkout_origin: "account" | "imessage";
}

export default function BillingReturnPage() {
  useDocumentTitle("Billing confirmation");
  const isDesktopShell = useShellVersionStore((s) => s.version === "desktop");
  const user = useAuthStore((s) => s.user);
  const signedIn = Boolean(user && !isAnonymousUser(user));
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const portal = params.get("portal") === "1";
  const [status, setStatus] = useState<CheckoutStatus | null>(null);
  const [error, setError] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [retry, setRetry] = useState(0);
  const cardElRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token || portal) return;
    let cancelled = false;
    let attempts = 0;
    let timer: number | undefined;
    setError(false);
    setWaiting(false);
    setChecking(true);
    const load = async () => {
      try {
        const { data, error: invokeError } = await supabase.functions.invoke<CheckoutStatus>(
          "billing-checkout",
          { body: { action: "status", token } },
        );
        if (cancelled) return;
        if (invokeError || !data?.ok) {
          setError(true);
          setChecking(false);
          return;
        }
        setStatus(data);
        attempts += 1;
        const state = receiptState(data);
        if (["complete", "failed", "expired"].includes(state)) {
          setChecking(false);
          return;
        }
        if (attempts < 15) {
          timer = window.setTimeout(() => void load(), 2000);
        } else {
          setWaiting(true);
          setChecking(false);
        }
      } catch {
        if (!cancelled) {
          setError(true);
          setChecking(false);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [token, portal, retry]);

  const state = receiptState(status);
  const complete = state === "complete";
  const macPurchase = status?.checkout_origin === "imessage";
  const linePass = macPurchase && (status?.price_id.startsWith("line_pass_") ?? false);
  const missing = !token && !portal;
  const title = portal
    ? "Your billing portal is closed."
    : missing
      ? "No checkout to confirm."
      : error
        ? "We couldn't confirm this checkout."
        : complete
          ? "Your purchase is ready."
          : state === "failed"
            ? "Your payment didn't complete."
            : state === "expired"
              ? "This checkout expired."
              : state === "fulfilling"
                ? "Payment received. Updating your account…"
                : "Confirming your payment…";
  const subtitle = portal
    ? "Return to Account Settings to see your latest plan and balance."
    : missing
      ? "Open your plan or credit checkout from Account Settings."
      : error
        ? "Check again or return to Account Settings. Don't make another purchase just to refresh this receipt."
        : complete
          ? macPurchase
            ? "Your plan and credits are available in your linked iMessage account."
            : "Your plan and credits are available in your Polyphonic account."
          : state === "failed"
            ? "No credits were granted for this payment. Open a fresh checkout when you're ready."
            : state === "expired"
              ? "No payment was completed. Open a fresh checkout from your account."
              : state === "fulfilling"
                ? "Your payment is confirmed. We're waiting for your plan and credits to finish updating."
                : waiting
                  ? "Some payment methods take longer to settle. Check again later; there is no need to pay twice."
                  : "This usually takes a few seconds. You can keep this page open.";

  return (
    <div
      className="poly-billing-standalone poly-billing-standalone--return relative min-h-screen w-full overflow-x-hidden"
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
      <header className="poly-billing-standalone__header relative z-10 px-6 py-5 md:px-10">
        <Link to="/" aria-label="Polyphonic" className="consent-wordmark inline-flex items-center gap-2">
          <PolyphonicMark size={14} strokeWidth={5.5} />
          <span>{isDesktopShell ? "Polyphonic" : "POLYPHONIC"}</span>
        </Link>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="poly-billing-standalone__main relative z-10 flex min-h-[calc(100vh-90px)] w-full items-center justify-center px-4 pb-12 sm:px-6"
      >
        <div ref={cardElRef} className="poly-billing-card w-full max-w-md">
          <AuthCard>
            <AuthCardEyebrow>Polyphonic · Billing</AuthCardEyebrow>
            <AuthCardTitle>{title}</AuthCardTitle>
            <AuthCardSubtitle>{subtitle}</AuthCardSubtitle>
            {complete && (
              <div className="consent-actions">
                <span className="consent-meta">
                  <Check size={14} aria-hidden="true" /> Plan and credits updated
                </span>
              </div>
            )}
            {(error || waiting) && token && (
              <div className="consent-actions">
                <button
                  type="button"
                  className="consent-retry inline-flex items-center justify-center gap-2 px-4"
                  disabled={checking}
                  onClick={() => setRetry((value) => value + 1)}
                >
                  <RefreshCw size={14} className={checking ? "animate-spin" : undefined} aria-hidden="true" />
                  <span>{checking ? "Checking…" : "Check again"}</span>
                </button>
              </div>
            )}
            {complete && !macPurchase && (
              <div className="consent-actions">
                <Link to="/settings/account" className="consent-allow">
                  Return to Account Settings <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            )}
            {complete && linePass && (
              <div className="consent-actions flex-col items-stretch gap-2">
                <a href={imessageHomeUrl("keys")} className="consent-allow">
                  Open iMessage Home to add your key <ArrowRight size={14} aria-hidden="true" />
                </a>
                <a
                  href={messagesConnectUrl()}
                  className="consent-quiet text-center underline inline-flex items-center justify-center gap-1.5"
                >
                  <MessageSquare size={13} aria-hidden="true" /> Or text CONNECT in Messages
                </a>
                <p className="consent-quiet text-center">
                  You can add your chat key and an optional separate image and video key anytime.
                </p>
                {signedIn && (
                  <Link to={imessageWebUrl("setup")} className="consent-quiet text-center underline">
                    Open iMessage in Polyphonic
                  </Link>
                )}
              </div>
            )}
            {complete && macPurchase && !linePass && (
              <div className="consent-actions flex-col items-center gap-2">
                <a href={imessageHomeUrl("plan")} className="consent-allow">
                  Return to iMessage Home <ArrowRight size={14} aria-hidden="true" />
                </a>
                {signedIn && (
                  <Link to={imessageWebUrl()} className="consent-quiet underline">
                    Open iMessage in Polyphonic
                  </Link>
                )}
              </div>
            )}
            {complete && status?.account_link_required && (
              <>
                <p className="consent-quiet mt-5">
                  This email already has a Polyphonic account. Nothing was merged automatically. Sign in and
                  link iMessage to combine your plan and credits.
                </p>
                <div className="consent-actions">
                  <Link to="/link-imessage" className="consent-allow">
                    Sign in and link iMessage <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </>
            )}
            {!(complete && !macPurchase) && (
              <div className="consent-actions mt-3 flex-col items-center gap-2">
                <Link to="/settings/account" className="consent-quiet underline">
                  View plan &amp; balance in Account Settings
                </Link>
                {portal && (
                  <a href={imessageHomeUrl("plan")} className="consent-quiet underline">
                    Return to iMessage Home
                  </a>
                )}
              </div>
            )}
          </AuthCard>
        </div>
      </main>
    </div>
  );
}
