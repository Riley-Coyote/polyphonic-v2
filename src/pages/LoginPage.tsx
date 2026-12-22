import { useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { authRedirectTo, safeAuthNextPath, signInWithGoogle, signInWithApple } from '@/lib/authFlow';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { AlpinePaintingCanvas } from '@/components/frontdoor/AlpinePaintingCanvas';
import PolyphonicMark from '@/components/PolyphonicMark';
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from '@/components/auth/AuthCard';
import '@/styles/shell-public.css';

const GoogleMark = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M14.7 8.16c0-.5-.04-.97-.13-1.43H8v2.7h3.78a3.23 3.23 0 0 1-1.4 2.12v1.76h2.27c1.32-1.22 2.08-3.02 2.08-5.15zM8 15c1.89 0 3.48-.63 4.64-1.69l-2.26-1.76c-.63.42-1.43.67-2.38.67-1.83 0-3.38-1.24-3.94-2.9H1.72v1.82A7 7 0 0 0 8 15zM4.06 9.32a4.2 4.2 0 0 1 0-2.65V4.85H1.72a7 7 0 0 0 0 6.3l2.34-1.83zM8 4.07c1.04 0 1.96.36 2.69 1.06l2.01-2A7 7 0 0 0 8 1a7 7 0 0 0-6.28 3.85l2.34 1.83C4.62 5.31 6.18 4.07 8 4.07z" />
  </svg>
);

const AppleMark = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M11.95 8.42c-.02-1.85 1.51-2.74 1.58-2.78a3.4 3.4 0 0 0-2.66-1.44c-1.13-.12-2.21.66-2.78.66s-1.46-.65-2.4-.63a3.55 3.55 0 0 0-3 1.83c-1.29 2.23-.33 5.5.92 7.3.62.88 1.34 1.86 2.29 1.83.92-.04 1.27-.59 2.38-.59s1.43.59 2.4.57c.99-.02 1.62-.9 2.22-1.78a7.83 7.83 0 0 0 1-2.07 3.4 3.4 0 0 1-2.05-3.1zM10.13 3.13a3.27 3.27 0 0 0 .77-2.4 3.32 3.32 0 0 0-2.16 1.12 3.13 3.13 0 0 0-.79 2.31 2.74 2.74 0 0 0 2.18-1.03z" />
  </svg>
);

export default function LoginPage() {
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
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

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setInfo('');
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setError(error.message);
    else navigate(nextPath);
    setLoading(false);
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setInfo('');
    if (!email) { setError('Enter your email above first.'); return; }
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: authRedirectTo('/reset-password'),
    });
    setLoading(false);
    // Avoid email-enumeration: never reveal whether the address is registered.
    if (error) console.warn('[reset]', error.message);
    setInfo('If that email exists, a reset link is on its way.');
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    const { error, redirected } = await signInWithGoogle(nextPath);
    if (error) {
      setError(error);
      setLoading(false);
      return;
    }
    if (!redirected) {
      navigate(nextPath);
    }
  };

  const handleApple = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    const { error, redirected } = await signInWithApple(nextPath);
    if (error) {
      setError(error);
      setLoading(false);
      return;
    }
    if (!redirected) {
      navigate(nextPath);
    }
  };

  if (isDesktopShell) {
    return (
      <div className="poly-auth-page">
        <AlpinePaintingCanvas state="auth" intensity="subtle" />

        <header className="poly-auth-header">
          <Link to="/" aria-label="Polyphonic" className="poly-auth-wordmark-link">
            <PolyphonicMark size={14} strokeWidth={5.5} />
            <span>Polyphonic</span>
          </Link>
        </header>

        <main className="poly-auth-main">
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
                <input
                  aria-label="Email"
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="poly-auth-input"
                  autoComplete="email"
                  required
                />
                {!forgotMode && (
                  <input
                    aria-label="Password"
                    type="password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="poly-auth-input"
                    autoComplete="current-password"
                    required
                  />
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
                      {GoogleMark}
                      Continue with Google
                    </button>
                    <button
                      type="button"
                      onClick={handleApple}
                      disabled={loading}
                      aria-label="Continue with Apple"
                      className="poly-auth-btn poly-auth-btn--secondary"
                    >
                      {AppleMark}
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
            <Link to="/credits">Credits</Link>
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center h-screen" style={{ background: 'var(--bg-deep)' }}>
      <div className="w-full max-w-sm p-8">
        <div className="flex items-center gap-3 mb-8">
          <div className="w-7 h-7 rounded-full flex items-center justify-center text-xs"
            style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
            L
          </div>
          <span className="text-sm font-medium" style={{ color: 'var(--text-secondary)', letterSpacing: '0.02em' }}>Luca</span>
        </div>

        <form onSubmit={forgotMode ? handleForgot : handleLogin} className="flex flex-col gap-4">
          <input
            aria-label="Email"
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full h-10 px-3.5 text-sm rounded-[var(--radius-md)] outline-none transition-all"
            autoComplete="email"
            style={{
              background: 'var(--bg-void)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-sans)',
            }}
            required
          />
          {!forgotMode && (
            <input
              aria-label="Password"
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-10 px-3.5 text-sm rounded-[var(--radius-md)] outline-none transition-all"
              autoComplete="current-password"
              style={{
                background: 'var(--bg-void)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-sans)',
              }}
              required
            />
          )}
          {error && <p className="text-xs" style={{ color: '#c97c7c' }}>{error}</p>}
          {info && <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{info}</p>}
          <button
            type="submit"
            disabled={loading}
            className="h-10 text-sm font-medium rounded-[var(--radius-md)] transition-all cursor-pointer"
            style={{
              background: 'var(--bg-surface-hover)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-sans)',
            }}
          >
            {loading
              ? (forgotMode ? 'Sending…' : 'Signing in...')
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
                className="h-10 text-sm font-medium rounded-[var(--radius-md)] transition-all cursor-pointer flex items-center justify-center gap-2"
                style={{
                  background: 'var(--bg-void)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-sans)',
                  opacity: loading ? 0.55 : 1,
                }}
              >
                <span
                  aria-hidden="true"
                  className="flex items-center justify-center"
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    border: '1px solid var(--border)',
                    color: 'var(--text-secondary)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 11,
                  }}
                >
                  G
                </span>
                Continue with Google
              </button>
              <button
                type="button"
                onClick={handleApple}
                disabled={loading}
                aria-label="Continue with Apple"
                className="h-10 text-sm font-medium rounded-[var(--radius-md)] transition-all cursor-pointer flex items-center justify-center gap-2"
                style={{
                  background: 'var(--bg-void)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-sans)',
                  opacity: loading ? 0.55 : 1,
                }}
              >
                <span
                  aria-hidden="true"
                  className="flex items-center justify-center"
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    border: '1px solid var(--border)',
                    color: 'var(--text-secondary)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 11,
                  }}
                >
                  A
                </span>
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
        <p className="mt-4 text-[11px] text-center" style={{ color: 'var(--text-ghost)' }}>
          <Link to="/privacy" className="underline" style={{ color: 'var(--text-ghost)' }}>Privacy</Link>
          <span aria-hidden="true" className="mx-2">/</span>
          <Link to="/terms" className="underline" style={{ color: 'var(--text-ghost)' }}>Terms</Link>
          <span aria-hidden="true" className="mx-2">/</span>
          <Link to="/credits" className="underline" style={{ color: 'var(--text-ghost)' }}>Credits</Link>
        </p>
      </div>
    </div>
  );
}
