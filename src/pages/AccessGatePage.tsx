import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useTokenGateStore } from '@/stores/tokenGateStore';
import LandingParticleField from '@/components/LandingParticleField';
import { AlpinePaintingCanvas } from '@/components/frontdoor/AlpinePaintingCanvas';
import PolyphonicMark from '@/components/PolyphonicMark';
import { AuthCard, AuthCardSubtitle, AuthCardTitle } from '@/components/auth/AuthCard';
import '@/styles/shell-public.css';
import {
  connectAndSign,
  detectWallets,
  getWalletDownloadUrl,
  type DetectedWallet,
  type WalletId,
} from '@/lib/solanaWallet';

const MIN_USD = 50;
const MNEMOS_MINT = 'BMcReKHFc5KssDgDisZBq3YmJe5RdjnBUumxpXpRpump';
const JUP_SWAP_URL = `https://jup.ag/swap/USDC-${MNEMOS_MINT}`;

type Phase = 'idle' | 'signing' | 'verifying' | 'denied' | 'error';

export default function AccessGatePage() {
  useDocumentTitle('Access verification');
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const navigate = useNavigate();
  const location = useLocation();
  const { session, signOut } = useAuthStore();
  const { status, hydrate, setResult } = useTokenGateStore();
  const [wallets, setWallets] = useState<DetectedWallet[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [activeWalletId, setActiveWalletId] = useState<WalletId | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');
  const [lastResult, setLastResult] = useState<{
    balance: number;
    usdValue: number;
    price: number;
    shortfall: number;
  } | null>(null);
  const cardElRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setWallets(detectWallets());
    if (session && status === 'unknown') hydrate();
    const handler = () => setWallets(detectWallets());
    window.addEventListener('focus', handler);
    return () => window.removeEventListener('focus', handler);
  }, [session, status, hydrate]);

  const routeState = (location.state || {}) as { from?: string; reason?: string };
  const returnPath = typeof routeState.from === 'string' ? routeState.from : '/chat';
  const agentLimitFlow = routeState.reason === 'agent_limit';

  useEffect(() => {
    if (status === 'verified' || status === 'bypass') {
      navigate(returnPath, { replace: true });
    }
  }, [status, navigate, returnPath]);

  const supportedFallback = useMemo(
    () =>
      (['phantom', 'solflare', 'backpack', 'glow', 'okx'] as WalletId[])
        .filter((id) => !wallets.find((w) => w.id === id))
        .map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), url: getWalletDownloadUrl(id) })),
    [wallets],
  );

  if (!session) return <Navigate to="/" replace />;

  const verify = async (w: DetectedWallet) => {
    setPhase('signing');
    setActiveWalletId(w.id);
    setError('');
    let succeeded = false;
    try {
      const { data: nonceData, error: nonceErr } = await supabase.functions.invoke('token-gate-nonce', {
        body: {},
      });
      if (nonceErr) throw nonceErr;
      const { nonce, message } = nonceData as { nonce: string; message: string };

      const { address, signatureBase58 } = await connectAndSign(w.provider, message);

      setPhase('verifying');
      const { data, error: vErr } = await supabase.functions.invoke('verify-token-gate', {
        body: { walletAddress: address, signature: signatureBase58, nonce },
      });
      if (vErr) throw vErr;

      const result = data as {
        allowed: boolean;
        balance: number;
        usdValue: number;
        price: number;
        shortfall: number;
      };
      setLastResult(result);

      if (result.allowed) {
        succeeded = true;
        setResult({
          status: 'verified',
          walletAddress: address,
          balance: result.balance,
          usdValue: result.usdValue,
          priceUsed: result.price,
        });
      } else {
        setPhase('denied');
      }
    } catch (e: unknown) {
      console.error('[access] verify failed', e);
      setError(e instanceof Error ? e.message : 'Verification failed. Try again.');
      setPhase('error');
    } finally {
      if (!succeeded) setActiveWalletId(null);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setError('');
    try {
      await signOut();
      navigate('/', { replace: true });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not sign out right now.');
      setSigningOut(false);
    }
  };

  const isBusy = phase === 'signing' || phase === 'verifying';

  return (
    <div
      className="poly-auth-page poly-access-page relative min-h-screen w-full overflow-x-hidden overflow-y-auto"
      style={{ background: 'var(--floor)' }}
    >
      <a href="#main-content" className="poly-skip-link">
        Skip to main content
      </a>
      {isDesktopShell ? (
        <AlpinePaintingCanvas state="auth" intensity="subtle" />
      ) : (
        <LandingParticleField state="auth" cardRef={cardElRef} />
      )}

      {/* Top chrome — POLYPHONIC wordmark + Sign out */}
      <header
        className="poly-auth-header absolute top-0 left-0 right-0 flex items-center justify-between px-6 md:px-10 py-5"
        style={{ zIndex: 3 }}
      >
        <Link
          to="/"
          aria-label="Polyphonic"
          className="poly-auth-wordmark-link poly-auth-header__brand"
          style={isDesktopShell ? undefined : { display: 'inline-flex', alignItems: 'center', gap: 9, textDecoration: 'none' }}
        >
          <PolyphonicMark size={14} strokeWidth={6} style={{ color: 'var(--text-soft)', flexShrink: 0 }} />
          <span
            className="poly-auth-header__wordmark"
            style={
              isDesktopShell
                ? undefined
                : {
                    fontFamily:
                      "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Helvetica Neue', sans-serif",
                    fontSize: 12,
                    fontWeight: 200,
                    letterSpacing: '0.22em',
                    color: 'var(--text-body)',
                  }
            }
          >
            {isDesktopShell ? 'Polyphonic' : 'POLYPHONIC'}
          </span>
        </Link>
        <button
          type="button"
          disabled={signingOut}
          onClick={() => void handleSignOut()}
          className="poly-auth-ghost-pill transition-colors"
          style={
            isDesktopShell
              ? undefined
              : {
                  fontFamily: 'var(--font-sans)',
                  fontSize: 13,
                  fontWeight: 400,
                  letterSpacing: 'var(--track-body)',
                  color: 'var(--text-body)',
                  padding: '8px 16px',
                  background: 'transparent',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-pill)',
                  cursor: signingOut ? 'default' : 'pointer',
                  opacity: signingOut ? 0.55 : 1,
                }
          }
          onMouseEnter={(e) => {
            if (isDesktopShell || signingOut) return;
            (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border)';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-primary)';
          }}
          onMouseLeave={(e) => {
            if (isDesktopShell) return;
            (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border-subtle)';
            (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-body)';
          }}
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="poly-auth-main relative min-h-screen w-full flex items-center justify-center px-6 py-20"
        style={{ zIndex: 1 }}
      >
        <div ref={cardElRef} className="poly-auth-frame relative w-full" style={{ maxWidth: 440 }}>
          <AuthCard
            brandLabel={isDesktopShell ? 'Early access' : 'EARLY ACCESS'}
            showBrandMark={false}
          >
            <AuthCardTitle>
              {agentLimitFlow ? 'Unlock additional agents' : 'Verify $MNEMOS access'}
            </AuthCardTitle>
            <AuthCardSubtitle>
              {agentLimitFlow ? (
                <>
                  Every user can create one custom agent. Connect a Solana wallet holding at least $
                  {MIN_USD} USD of $MNEMOS and sign a message, or upgrade your plan anytime in{' '}
                  <Link to="/settings/account" className="underline">
                    Account Settings
                  </Link>
                  .
                </>
              ) : (
                `Connect a Solana wallet holding at least $${MIN_USD} USD of $MNEMOS to unlock temporary advanced entitlements. Re-verified once every 24 hours.`
              )}
            </AuthCardSubtitle>

            <div style={{ marginTop: 20 }}>
              {phase === 'denied' && lastResult && (
                <div
                  className="poly-access-denied"
                  style={
                    isDesktopShell
                      ? undefined
                      : {
                          marginBottom: 18,
                          padding: 14,
                          borderRadius: 12,
                          background: 'rgba(10, 10, 13, 0.55)',
                          border: '1px solid rgba(255,255,255,0.06)',
                        }
                  }
                >
                  <p
                    className="poly-access-denied__title"
                    style={
                      isDesktopShell
                        ? undefined
                        : {
                            fontFamily: 'var(--font-sans)',
                            fontSize: 12.5,
                            color: 'var(--text-primary)',
                            marginBottom: 10,
                          }
                    }
                  >
                    Not enough $MNEMOS in this wallet.
                  </p>
                  <div className="poly-access-denied__rows">
                    <Row label="Balance" value={`${formatNumber(lastResult.balance)} $MNEMOS`} isDesktopShell={isDesktopShell} />
                    <Row label="USD value" value={`$${formatUsd(lastResult.usdValue)}`} isDesktopShell={isDesktopShell} />
                    <Row label="Required" value={`$${MIN_USD.toFixed(2)}`} isDesktopShell={isDesktopShell} />
                    <Row label="Shortfall" value={`$${formatUsd(lastResult.shortfall)}`} accent isDesktopShell={isDesktopShell} />
                  </div>
                  <a
                    href={JUP_SWAP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="poly-auth-btn poly-auth-btn--primary"
                    style={
                      isDesktopShell
                        ? { marginTop: 14 }
                        : {
                            display: 'block',
                            marginTop: 14,
                            height: 40,
                            lineHeight: '40px',
                            textAlign: 'center',
                            background: 'linear-gradient(180deg, #f4f3f0 0%, #e8e6e1 100%)',
                            border: '1px solid rgba(255,255,255,0.5)',
                            borderRadius: 10,
                            fontFamily: 'var(--font-sans)',
                            fontSize: 13.5,
                            fontWeight: 500,
                            color: '#1a1a1f',
                            boxShadow:
                              'inset 0 1px 0 rgba(255,255,255,0.7), 0 1px 0 rgba(0,0,0,0.4), 0 8px 20px -8px rgba(0,0,0,0.6)',
                            textDecoration: 'none',
                          }
                    }
                  >
                    Buy $MNEMOS on Jupiter
                  </a>
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="poly-auth-alert poly-auth-alert--error"
                  style={
                    isDesktopShell
                      ? { marginBottom: 14 }
                      : {
                          fontFamily: 'var(--font-sans)',
                          fontSize: 12,
                          lineHeight: 1.5,
                          color: '#c97c7c',
                          marginBottom: 14,
                        }
                  }
                >
                  {error}
                </p>
              )}

              <div className="flex flex-col gap-2.5">
                {wallets.length === 0 && (
                  <p
                    className="poly-access-empty"
                    style={
                      isDesktopShell
                        ? undefined
                        : {
                            fontFamily: 'var(--font-mono)',
                            fontSize: 11,
                            color: 'var(--text-whisper)',
                            marginBottom: 4,
                          }
                    }
                  >
                    No Solana wallets detected in this browser.
                  </p>
                )}
                {wallets.map((w, i) => {
                  const isPrimary = i === 0;
                  const isActive = activeWalletId === w.id && isBusy;
                  const statusLabel = isActive
                    ? phase === 'signing'
                      ? (isDesktopShell ? 'Sign in wallet…' : 'sign in wallet…')
                      : (isDesktopShell ? 'Verifying…' : 'verifying…')
                    : (isDesktopShell ? 'Connect' : 'connect');
                  return (
                    <WalletButton
                      key={w.id}
                      label={w.name}
                      statusLabel={statusLabel}
                      primary={isPrimary}
                      disabled={isBusy}
                      isDesktopShell={isDesktopShell}
                      onClick={() => void verify(w)}
                    />
                  );
                })}

                {supportedFallback.length > 0 && (
                  <div className="poly-access-fallback" style={{ marginTop: 18 }}>
                    <p
                      className="poly-access-fallback__label"
                      style={
                        isDesktopShell
                          ? undefined
                          : {
                              fontFamily: 'var(--font-mono)',
                              fontSize: 10,
                              letterSpacing: 'var(--track-meta)',
                              textTransform: 'uppercase',
                              color: 'var(--text-whisper)',
                              marginBottom: 10,
                            }
                      }
                    >
                      Don&apos;t have a wallet?
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                      {supportedFallback.map((w) => (
                        <a
                          key={w.id}
                          href={w.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="poly-access-fallback__link"
                          style={
                            isDesktopShell
                              ? undefined
                              : {
                                  fontFamily: 'var(--font-sans)',
                                  fontSize: 12,
                                  color: 'var(--text-tertiary)',
                                  textDecoration: 'underline',
                                  textDecorationColor: 'rgba(255,255,255,0.15)',
                                  textUnderlineOffset: 3,
                                }
                          }
                        >
                          {w.name}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </AuthCard>
        </div>
      </main>

      <footer
        className="poly-auth-footer relative flex items-center justify-center pb-6"
        style={{ zIndex: 3 }}
      >
        <div
          className="poly-auth-footer__links flex items-center gap-3"
          style={
            isDesktopShell
              ? undefined
              : {
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  letterSpacing: 'var(--track-meta)',
                  textTransform: 'uppercase',
                  color: 'var(--text-whisper)',
                }
          }
        >
          <Link to="/privacy" className="hover:underline">Privacy</Link>
          <span aria-hidden="true">·</span>
          <Link to="/terms" className="hover:underline">Terms</Link>
          <span aria-hidden="true">·</span>
          <Link to="/trust" className="hover:underline">Trust</Link>
          <span aria-hidden="true">·</span>
          <Link to="/credits" className="hover:underline">Open source</Link>
        </div>
      </footer>
    </div>
  );
}

function WalletButton({
  label,
  statusLabel,
  primary,
  disabled,
  isDesktopShell,
  onClick,
}: {
  label: string;
  statusLabel: string;
  primary?: boolean;
  disabled?: boolean;
  isDesktopShell: boolean;
  onClick: () => void;
}) {
  if (primary) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="poly-auth-btn poly-auth-btn--primary poly-auth-wallet"
        style={
          isDesktopShell
            ? undefined
            : {
                width: '100%',
                height: 44,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 18px',
                background: 'linear-gradient(180deg, #f4f3f0 0%, #e8e6e1 100%)',
                border: '1px solid rgba(255,255,255,0.5)',
                borderRadius: 10,
                fontFamily: 'var(--font-sans)',
                fontSize: 14,
                fontWeight: 500,
                letterSpacing: '-0.005em',
                color: '#1a1a1f',
                cursor: disabled ? 'default' : 'pointer',
                opacity: disabled ? 0.55 : 1,
                boxShadow:
                  'inset 0 1px 0 rgba(255,255,255,0.7), 0 1px 0 rgba(0,0,0,0.4), 0 8px 20px -8px rgba(0,0,0,0.6)',
                transition: 'transform 220ms cubic-bezier(0.22,1,0.36,1)',
              }
        }
      >
        <span>{label}</span>
        <span
          className="poly-auth-wallet__status"
          style={
            isDesktopShell
              ? undefined
              : { fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'rgba(26,26,31,0.55)' }
          }
        >
          {statusLabel}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="poly-auth-btn poly-auth-btn--secondary poly-auth-wallet"
      style={
        isDesktopShell
          ? undefined
          : {
              width: '100%',
              height: 44,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 18px',
              background:
                'linear-gradient(180deg, rgba(255,255,255,0.025) 0%, rgba(255,255,255,0) 100%)',
              border: '1px solid rgba(255,255,255,0.075)',
              borderRadius: 10,
              fontFamily: 'var(--font-sans)',
              fontSize: 13.5,
              fontWeight: 450,
              color: 'var(--text-body)',
              cursor: disabled ? 'default' : 'pointer',
              opacity: disabled ? 0.55 : 1,
              boxShadow:
                'inset 0 1px 0 rgba(255,255,255,0.025), 0 1px 0 rgba(0,0,0,0.25)',
              transition:
                'border-color 220ms cubic-bezier(0.22,1,0.36,1), color 220ms cubic-bezier(0.22,1,0.36,1)',
            }
      }
      onMouseEnter={(e) => {
        if (disabled || isDesktopShell) return;
        (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(255,255,255,0.13)';
        (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-primary)';
      }}
      onMouseLeave={(e) => {
        if (isDesktopShell) return;
        (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(255,255,255,0.075)';
        (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-body)';
      }}
    >
      <span>{label}</span>
      <span
        className="poly-auth-wallet__status"
        style={
          isDesktopShell
            ? undefined
            : { fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--text-whisper)' }
        }
      >
        {statusLabel}
      </span>
    </button>
  );
}

function Row({
  label,
  value,
  accent,
  isDesktopShell,
}: {
  label: string;
  value: string;
  accent?: boolean;
  isDesktopShell: boolean;
}) {
  return (
    <div className="poly-access-row flex items-center justify-between" style={{ padding: '3px 0' }}>
      <span
        className="poly-access-row__label"
        style={
          isDesktopShell
            ? undefined
            : { fontSize: 11, color: 'var(--text-whisper)', fontFamily: 'var(--font-mono)' }
        }
      >
        {label}
      </span>
      <span
        className={`poly-access-row__value${accent ? ' is-accent' : ''}`}
        style={
          isDesktopShell
            ? undefined
            : {
                fontSize: 11,
                color: accent ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontFamily: 'var(--font-mono)',
              }
        }
      >
        {value}
      </span>
    </div>
  );
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
}
function formatUsd(n: number): string {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}
