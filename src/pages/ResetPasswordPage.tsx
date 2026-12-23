import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import LandingParticleField, {
  type LandingFieldHandle,
} from '@/components/LandingParticleField';
import { AlpinePaintingCanvas } from '@/components/frontdoor/AlpinePaintingCanvas';
import PolyphonicMark from '@/components/PolyphonicMark';
import {
  AuthCard,
  AuthCardEyebrow,
  AuthCardSubtitle,
  AuthCardTitle,
} from '@/components/auth/AuthCard';
import '@/styles/shell-public.css';

const RECOVERY_EXCHANGE_TIMEOUT_MS = 4000;

function hasRecoveryUrlParams(): boolean {
  if (typeof window === 'undefined') return false;
  const combined = `${window.location.search}${window.location.hash}`;
  return /(?:[?&](?:code|token_hash)=|[?&#]type=recovery|#.*access_token=)/i.test(combined);
}

/**
 * Public route. Supabase recovery links land here with either a PKCE `?code=`
 * query parameter or a `#access_token=...&type=recovery` fragment; the auth
 * client exchanges or parses the session asynchronously. We then collect a new
 * password and call updateUser.
 */
export default function ResetPasswordPage() {
  useDocumentTitle('Reset password');
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const navigate = useNavigate();
  const fieldRef = useRef<LandingFieldHandle>(null);
  const cardElRef = useRef<HTMLDivElement>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const passwordId = useId();
  const confirmId = useId();
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    let fallbackTimer: number | undefined;
    const expectsRecovery = hasRecoveryUrlParams();

    const finish = (authenticated: boolean) => {
      if (!active) return;
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
      if (authenticated) setHasSession(true);
      setReady(true);
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || session) {
        finish(true);
      }
    });

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        if (data.session) {
          finish(true);
          return;
        }
        if (expectsRecovery) {
          fallbackTimer = window.setTimeout(() => finish(false), RECOVERY_EXCHANGE_TIMEOUT_MS);
        } else {
          finish(false);
        }
      })
      .catch(() => {
        if (expectsRecovery) {
          fallbackTimer = window.setTimeout(() => finish(false), RECOVERY_EXCHANGE_TIMEOUT_MS);
        } else {
          finish(false);
        }
      });

    return () => {
      active = false;
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        return;
      }
      fieldRef.current?.ripple();
      setInfo('Password updated. Redirecting…');
      redirectTimerRef.current = window.setTimeout(() => {
        redirectTimerRef.current = null;
        navigate('/chat', { replace: true });
      }, 800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="poly-auth-page relative min-h-screen w-full overflow-x-hidden overflow-y-auto"
      style={{ background: 'var(--floor)' }}
    >
      <a href="#main-content" className="poly-skip-link">
        Skip to main content
      </a>
      {isDesktopShell ? (
        <AlpinePaintingCanvas state="auth" intensity="subtle" />
      ) : (
        <LandingParticleField ref={fieldRef} state="auth" cardRef={cardElRef} />
      )}

      <header
        className="poly-auth-header absolute top-0 left-0 right-0 px-6 md:px-10 py-5"
        style={{ zIndex: 3 }}
      >
        <Link
          to="/"
          aria-label="Polyphonic"
          className="poly-auth-wordmark-link"
          style={
            isDesktopShell
              ? undefined
              : {
                  display: 'inline-block',
                  padding: '4px 0',
                  fontFamily:
                    "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Helvetica Neue', sans-serif",
                  fontSize: 12,
                  fontWeight: 200,
                  letterSpacing: '0.22em',
                  color: 'var(--text-body)',
                  textDecoration: 'none',
                  transition: 'color 220ms cubic-bezier(0.22,1,0.36,1)',
                }
          }
        >
          {isDesktopShell ? (
            <>
              <PolyphonicMark size={14} strokeWidth={5.5} />
              <span>Polyphonic</span>
            </>
          ) : (
            'POLYPHONIC'
          )}
        </Link>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="poly-auth-main relative min-h-screen w-full flex items-center justify-center px-6 py-20"
        style={{ zIndex: 1 }}
      >
        <div ref={cardElRef} className="poly-auth-frame relative w-full" style={{ maxWidth: 420 }}>
          <AuthCard>
            {!ready ? (
              <p
                role="status"
                className="poly-auth-quiet"
                style={{
                  fontFamily: 'var(--font-sans)',
                  fontSize: 13,
                  color: 'var(--text-tertiary)',
                  margin: 0,
                }}
              >
                Verifying recovery link…
              </p>
            ) : !hasSession ? (
              <>
                <AuthCardEyebrow>Recovery link</AuthCardEyebrow>
                <AuthCardTitle>This link is no longer valid.</AuthCardTitle>
                <AuthCardSubtitle>
                  It may have expired or already been used. Request a new one from the sign-in page.
                </AuthCardSubtitle>
                <div style={{ marginTop: 22 }}>
                  <Link
                    to="/auth/login"
                    className="poly-auth-btn poly-auth-btn--primary"
                    style={isDesktopShell ? undefined : primaryButtonStyle}
                  >
                    Back to sign in
                  </Link>
                </div>
              </>
            ) : (
              <>
                <AuthCardEyebrow>Almost there</AuthCardEyebrow>
                <AuthCardTitle>Set a new password.</AuthCardTitle>
                <AuthCardSubtitle>
                  One quick step to keep your account secure.
                </AuthCardSubtitle>
                <form
                  onSubmit={handleSubmit}
                  className="poly-auth-form flex flex-col gap-3"
                  style={{ marginTop: 22 }}
                >
                  <div className="poly-auth-field flex flex-col gap-1.5">
                    <label
                      htmlFor={passwordId}
                      className="poly-auth-label"
                      style={
                        isDesktopShell
                          ? undefined
                          : { fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--text-secondary)' }
                      }
                    >
                      New password
                    </label>
                    <FieldInput
                      isDesktopShell={isDesktopShell}
                      id={passwordId}
                      type="password"
                      placeholder="At least 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      minLength={8}
                      required
                      autoComplete="new-password"
                      autoFocus
                    />
                  </div>
                  <div className="poly-auth-field flex flex-col gap-1.5">
                    <label
                      htmlFor={confirmId}
                      className="poly-auth-label"
                      style={
                        isDesktopShell
                          ? undefined
                          : { fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--text-secondary)' }
                      }
                    >
                      Confirm new password
                    </label>
                    <FieldInput
                      isDesktopShell={isDesktopShell}
                      id={confirmId}
                      type="password"
                      placeholder="Re-enter your new password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      minLength={8}
                      required
                      autoComplete="new-password"
                    />
                  </div>
                  {error && (
                    <p
                      role="alert"
                      className="poly-auth-alert poly-auth-alert--error"
                      style={
                        isDesktopShell
                          ? undefined
                          : {
                              fontFamily: 'var(--font-sans)',
                              fontSize: 12,
                              lineHeight: 1.5,
                              color: '#c97c7c',
                              margin: 0,
                            }
                      }
                    >
                      {error}
                    </p>
                  )}
                  {info && (
                    <p
                      role="status"
                      className="poly-auth-alert poly-auth-alert--success"
                      style={
                        isDesktopShell
                          ? undefined
                          : {
                              fontFamily: 'var(--font-sans)',
                              fontSize: 12,
                              lineHeight: 1.5,
                              color: 'var(--text-tertiary)',
                              margin: 0,
                            }
                      }
                    >
                      {info}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="poly-auth-btn poly-auth-btn--primary"
                    style={
                      isDesktopShell
                        ? undefined
                        : {
                            ...primaryButtonStyle,
                            opacity: loading ? 0.55 : 1,
                            cursor: loading ? 'default' : 'pointer',
                          }
                    }
                  >
                    {loading ? 'Updating…' : 'Update password'}
                  </button>
                </form>
              </>
            )}
          </AuthCard>
        </div>
      </main>

      <footer
        className="poly-auth-footer absolute bottom-0 left-0 right-0 flex items-center justify-center pb-6"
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
          <Link to="/privacy" style={{ color: 'inherit' }}>
            Privacy
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/terms" style={{ color: 'inherit' }}>
            Terms
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/trust" style={{ color: 'inherit' }}>
            Trust
          </Link>
          <span aria-hidden="true">·</span>
          <Link to="/credits" style={{ color: 'inherit' }}>
            Open source
          </Link>
        </div>
      </footer>
    </div>
  );
}

/* ───── Input + button primitives (Classic fallback when desktop shell is off) ───── */

function FieldInput(
  props: React.InputHTMLAttributes<HTMLInputElement> & { isDesktopShell: boolean },
) {
  const { style, isDesktopShell, ...rest } = props;
  return (
    <input
      {...rest}
      className="poly-auth-input"
      style={
        isDesktopShell
          ? style
          : {
              width: '100%',
              height: 44,
              padding: '0 15px',
              background: 'rgba(10, 10, 13, 0.55)',
              border: '1px solid rgba(255, 255, 255, 0.07)',
              borderRadius: 10,
              outline: 'none',
              fontFamily: 'var(--font-sans)',
              fontSize: 14,
              fontWeight: 400,
              letterSpacing: 'var(--track-body)',
              color: 'var(--text-primary)',
              transition:
                'border-color 220ms cubic-bezier(0.22,1,0.36,1), background 220ms cubic-bezier(0.22,1,0.36,1), box-shadow 220ms cubic-bezier(0.22,1,0.36,1)',
              ...style,
            }
      }
      onFocus={(e) => {
        if (!isDesktopShell) {
          const el = e.currentTarget as HTMLInputElement;
          el.style.borderColor = 'rgba(96, 165, 250, 0.32)';
          el.style.background = 'rgba(20, 20, 24, 0.7)';
          el.style.boxShadow =
            '0 0 0 3px rgba(96, 165, 250, 0.06), inset 0 1px 0 rgba(255,255,255,0.025)';
        }
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        if (!isDesktopShell) {
          const el = e.currentTarget as HTMLInputElement;
          el.style.borderColor = 'rgba(255, 255, 255, 0.07)';
          el.style.background = 'rgba(10, 10, 13, 0.55)';
          el.style.boxShadow = 'none';
        }
        rest.onBlur?.(e);
      }}
    />
  );
}

const primaryButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '100%',
  height: 44,
  background: 'linear-gradient(180deg, #f4f3f0 0%, #e8e6e1 100%)',
  border: '1px solid rgba(255, 255, 255, 0.5)',
  borderRadius: 10,
  fontFamily: 'var(--font-sans)',
  fontSize: 14,
  fontWeight: 500,
  letterSpacing: '-0.005em',
  color: '#1a1a1f',
  textDecoration: 'none',
  cursor: 'pointer',
  boxShadow:
    'inset 0 1px 0 rgba(255,255,255,0.7), 0 1px 0 rgba(0,0,0,0.4), 0 8px 20px -8px rgba(0,0,0,0.6)',
  transition:
    'transform 220ms cubic-bezier(0.22,1,0.36,1), box-shadow 220ms cubic-bezier(0.22,1,0.36,1), background 220ms cubic-bezier(0.22,1,0.36,1)',
};
