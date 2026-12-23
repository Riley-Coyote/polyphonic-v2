import { useId, useState } from 'react';
import { useNavigate, Link, Navigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { authRedirectTo, safeAuthNextPath, signInWithGoogle, signInWithApple } from '@/lib/authFlow';
import { isAnonymousUser } from '@/lib/accessTier';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { AlpinePaintingCanvas } from '@/components/frontdoor/AlpinePaintingCanvas';
import PolyphonicMark from '@/components/PolyphonicMark';
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from '@/components/auth/AuthCard';
import { AppleGlyph, GoogleGlyph } from '@/components/auth/OAuthGlyphs';
import '@/styles/shell-public.css';

export default function LoginPage() {
  useDocumentTitle('Sign in');
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);
  const emailId = useId();
  const passwordId = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawNext = searchParams.get('next');
  const nextPath = safeAuthNextPath(rawNext);
  const signupLink = rawNext ? `/auth/signup?next=${encodeURIComponent(nextPath)}` : '/auth/signup';

  if (!authLoading && user && !isAnonymousUser(user)) {
    return <Navigate to={nextPath} replace />;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) setError(signInError.message);
      else navigate(nextPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in right now. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email) {
      setError('Enter your email above first.');
      return;
    }
    setLoading(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: authRedirectTo('/reset-password'),
      });
      // Avoid email-enumeration: never reveal whether the address is registered.
      if (resetError) console.warn('[reset]', resetError.message);
      setInfo('If that email exists, a reset link is on its way.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset link right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    let redirected = false;
    try {
      const res = await signInWithGoogle(nextPath);
      redirected = res.redirected;
      if (res.error) {
        setError(res.error);
        return;
      }
      if (!redirected) {
        navigate(nextPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to continue with Google right now.');
    } finally {
      if (!redirected) setLoading(false);
    }
  };

  const handleApple = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    let redirected = false;
    try {
      const res = await signInWithApple(nextPath);
      redirected = res.redirected;
      if (res.error) {
        setError(res.error);
        return;
      }
      if (!redirected) {
        navigate(nextPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to continue with Apple right now.');
    } finally {
      if (!redirected) setLoading(false);
    }
  };

  if (isDesktopShell) {
    return (
      <div className="poly-auth-page">
        <a href="#main-content" className="poly-skip-link">
          Skip to main content
        </a>
        <AlpinePaintingCanvas state="auth" intensity="subtle" />

        <header className="poly-auth-header">
          <Link to="/" aria-label="Polyphonic" className="poly-auth-wordmark-link">
            <PolyphonicMark size={14} strokeWidth={5.5} />
            <span>Polyphonic</span>
          </Link>
        </header>

        <main id="main-content" tabIndex={-1} className="poly-auth-main">
          <div className="poly-auth-frame">
            <AuthCard>
              <AuthCardEyebrow>{forgotMode ? 'Password recovery' : 'Welcome back'}</AuthCardEyebrow>
              <AuthCardTitle>{forgotMode ? 'Reset your password' : 'Sign in to Polyphonic'}</AuthCardTitle>
              <AuthCardSubtitle>
                {forgotMode
                  ? 'Enter your email address and we will send you a link to pick a new password.'
                  : 'Continue with your account and pick up where you left off.'}
              </AuthCardSubtitle>

              <form onSubmit={forgotMode ? handleForgot : handleLogin} className="poly-auth-form">
                <div className="poly-auth-field">
                  <label htmlFor={emailId} className="poly-auth-label">
                    Email
                  </label>
                  <input
                    id={emailId}
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="poly-auth-input"
                    autoComplete="email"
                    required
                  />
                </div>
                {!forgotMode && (
                  <div className="poly-auth-field">
                    <label htmlFor={passwordId} className="poly-auth-label">
                      Password
                    </label>
                    <input
                      id={passwordId}
                      type="password"
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="poly-auth-input"
                      autoComplete="current-password"
                      required
                    />
                  </div>
                )}
                {error && <p role="alert" className="poly-auth-alert poly-auth-alert--error">{error}</p>}
                {info && <p role="status" className="poly-auth-alert">{info}</p>}
                <button
                  type="submit"
                  disabled={loading}
                  className="poly-auth-btn poly-auth-btn--primary"
                >
                  {loading
                    ? (forgotMode ? 'Sending…' : 'Signing in…')
                    : (forgotMode ? 'Send reset link' : 'Sign in')}
                </button>
                {!forgotMode && (
                  <>
                    <div aria-hidden="true" className="poly-auth-divider">
                      <span />
                      <span>or</span>
                      <span />
                    </div>
                    <button
                      type="button"
                      onClick={handleGoogle}
                      disabled={loading}
                      aria-label="Continue with Google"
                      className="poly-auth-btn poly-auth-btn--secondary"
                    >
                      {GoogleGlyph}
                      Continue with Google
                    </button>
                    <button
                      type="button"
                      onClick={handleApple}
                      disabled={loading}
                      aria-label="Continue with Apple"
                      className="poly-auth-btn poly-auth-btn--secondary"
                    >
                      {AppleGlyph}
                      Continue with Apple
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => { setForgotMode((v) => !v); setError(''); setInfo(''); }}
                  className="poly-auth-text-btn"
                >
                  {forgotMode ? 'Back to sign in' : 'Forgot password?'}
                </button>
              </form>

              <p className="poly-auth-switch">
                No account?{' '}
                <Link to={signupLink}>Sign up</Link>
              </p>
            </AuthCard>
          </div>
        </main>

        <footer className="poly-auth-footer">
          <div className="poly-auth-footer__links">
            <Link to="/privacy">Privacy</Link>
            <span aria-hidden="true">·</span>
            <Link to="/terms">Terms</Link>
            <span aria-hidden="true">·</span>
            <Link to="/trust">Trust</Link>
            <span aria-hidden="true">·</span>
            <Link to="/credits">Open source</Link>
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center min-h-screen" style={{ background: 'var(--bg-deep)' }}>
      <a href="#main-content" className="poly-skip-link">
        Skip to main content
      </a>
      <main id="main-content" tabIndex={-1} className="w-full max-w-sm p-8">
        <div className="flex items-center gap-2.5 mb-8">
          <PolyphonicMark size={18} />
          <h1 className="text-sm font-medium m-0" style={{ color: 'var(--text-primary)', letterSpacing: '0.02em' }}>
            {forgotMode ? 'Reset your password' : 'Polyphonic'}
          </h1>
        </div>

        <form onSubmit={forgotMode ? handleForgot : handleLogin} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={emailId} className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Email
            </label>
            <input
              id={emailId}
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="poly-classic-auth-input w-full h-10 px-3.5 text-sm rounded-[var(--radius-md)] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
              autoComplete="email"
              style={{
                background: 'var(--bg-void)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-sans)',
              }}
              required
            />
          </div>
          {!forgotMode && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={passwordId} className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Password
              </label>
              <input
                id={passwordId}
                type="password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="poly-classic-auth-input w-full h-10 px-3.5 text-sm rounded-[var(--radius-md)] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
                autoComplete="current-password"
                style={{
                  background: 'var(--bg-void)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-sans)',
                }}
                required
              />
            </div>
          )}
          {error && <p role="alert" className="text-xs" style={{ color: '#c97c7c' }}>{error}</p>}
          {info && <p role="status" className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{info}</p>}
          <button
            type="submit"
            disabled={loading}
            className="h-10 text-sm font-medium rounded-[var(--radius-md)] transition-colors cursor-pointer"
            style={{
              background: 'var(--bg-surface-hover)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-sans)',
            }}
          >
            {loading
              ? (forgotMode ? 'Sending…' : 'Signing in…')
              : (forgotMode ? 'Send reset link' : 'Sign in')}
          </button>
          {!forgotMode && (
            <>
              <div
                aria-hidden="true"
                className="flex items-center gap-3"
                style={{ color: 'var(--text-ghost)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
              >
                <span className="h-px flex-1" style={{ background: 'var(--border-faint)' }} />
                <span>or</span>
                <span className="h-px flex-1" style={{ background: 'var(--border-faint)' }} />
              </div>
              <button
                type="button"
                onClick={handleGoogle}
                disabled={loading}
                aria-label="Continue with Google"
                className="h-10 text-sm font-medium rounded-[var(--radius-md)] transition-colors cursor-pointer flex items-center justify-center gap-2.5"
                style={{
                  background: 'var(--bg-void)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-sans)',
                  opacity: loading ? 0.55 : 1,
                }}
              >
                {GoogleGlyph}
                Continue with Google
              </button>
              <button
                type="button"
                onClick={handleApple}
                disabled={loading}
                aria-label="Continue with Apple"
                className="h-10 text-sm font-medium rounded-[var(--radius-md)] transition-colors cursor-pointer flex items-center justify-center gap-2.5"
                style={{
                  background: 'var(--bg-void)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-sans)',
                  opacity: loading ? 0.55 : 1,
                }}
              >
                {AppleGlyph}
                Continue with Apple
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => { setForgotMode((v) => !v); setError(''); setInfo(''); }}
            className="text-xs underline self-center cursor-pointer"
            style={{ color: 'var(--text-ghost)', background: 'transparent', border: 'none' }}
          >
            {forgotMode ? 'Back to sign in' : 'Forgot password?'}
          </button>
        </form>

        <p className="mt-6 text-xs text-center" style={{ color: 'var(--text-ghost)' }}>
          No account?{' '}
          <Link to={signupLink} className="underline" style={{ color: 'var(--text-tertiary)' }}>
            Sign up
          </Link>
        </p>
        <footer className="mt-4 text-[11px] text-center" style={{ color: 'var(--text-ghost)' }}>
          <Link to="/privacy" className="underline" style={{ color: 'var(--text-ghost)' }}>Privacy</Link>
          <span aria-hidden="true" className="mx-2">·</span>
          <Link to="/terms" className="underline" style={{ color: 'var(--text-ghost)' }}>Terms</Link>
          <span aria-hidden="true" className="mx-2">·</span>
          <Link to="/trust" className="underline" style={{ color: 'var(--text-ghost)' }}>Trust</Link>
          <span aria-hidden="true" className="mx-2">·</span>
          <Link to="/credits" className="underline" style={{ color: 'var(--text-ghost)' }}>Open source</Link>
        </footer>
      </main>
    </div>
  );
}
