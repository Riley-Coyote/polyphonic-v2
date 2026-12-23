import { useId, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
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

export default function SignupPage() {
  useDocumentTitle('Create account');
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);
  const emailId = useId();
  const passwordId = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawNext = searchParams.get('next');
  const nextPath = safeAuthNextPath(rawNext);
  const loginLink = rawNext ? `/auth/login?next=${encodeURIComponent(nextPath)}` : '/auth/login';

  if (!authLoading && user && !isAnonymousUser(user)) {
    return <Navigate to={nextPath} replace />;
  }

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!acceptedTerms) {
      setError('Please accept the Terms and Privacy Policy to continue.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      const currentSession = (await supabase.auth.getSession()).data.session;
      const currentUser = currentSession?.user;
      const { error: signupError } =
        currentUser && isAnonymousUser(currentUser)
          ? await supabase.auth.updateUser(
              { email, password },
              { emailRedirectTo: authRedirectTo(nextPath) },
            )
          : await supabase.auth.signUp({
              email,
              password,
              options: { emailRedirectTo: authRedirectTo(nextPath) },
            });
      if (signupError) setError(signupError.message);
      else setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create your account right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    if (!acceptedTerms) {
      setError('Please accept the Terms and Privacy Policy to continue.');
      return;
    }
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
    if (!acceptedTerms) {
      setError('Please accept the Terms and Privacy Policy to continue.');
      return;
    }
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

  if (sent) {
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
                <AuthCardEyebrow>Confirm your email</AuthCardEyebrow>
                <AuthCardTitle>Check your email</AuthCardTitle>
                <AuthCardSubtitle>We sent a confirmation link to {email}.</AuthCardSubtitle>
                <div className="poly-auth-form">
                  <Link to={loginLink} className="poly-auth-btn poly-auth-btn--secondary">
                    Back to sign in
                  </Link>
                </div>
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
        <main id="main-content" tabIndex={-1} className="w-full max-w-sm p-8 text-center">
          <h1 className="text-sm mb-2 font-medium" style={{ color: 'var(--text-primary)' }}>Check your email</h1>
          <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>We sent a confirmation link to {email}</p>
          <Link to={loginLink} className="block mt-6 text-xs underline" style={{ color: 'var(--text-ghost)' }}>
            Back to sign in
          </Link>
        </main>
      </div>
    );
  }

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
              <AuthCardEyebrow>Get started</AuthCardEyebrow>
              <AuthCardTitle>Create account</AuthCardTitle>
              <AuthCardSubtitle>
                Create your Polyphonic account to keep your companions and memory together.
              </AuthCardSubtitle>

              <form onSubmit={handleSignup} className="poly-auth-form">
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
                <div className="poly-auth-field">
                  <label htmlFor={passwordId} className="poly-auth-label">
                    Password
                  </label>
                  <input
                    id={passwordId}
                    type="password"
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="poly-auth-input"
                    minLength={8}
                    autoComplete="new-password"
                    required
                  />
                </div>

                <label className="poly-auth-terms">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => {
                      setAcceptedTerms(e.target.checked);
                      if (e.target.checked) setError('');
                    }}
                  />
                  <span>
                    I agree to the{' '}
                    <Link to="/terms" className="underline">Terms</Link>{' '}
                    and{' '}
                    <Link to="/privacy" className="underline">Privacy Policy</Link>.
                  </span>
                </label>

                {error && <p role="alert" className="poly-auth-alert poly-auth-alert--error">{error}</p>}
                <button
                  type="submit"
                  disabled={loading || !acceptedTerms}
                  className="poly-auth-btn poly-auth-btn--primary"
                >
                  {loading ? 'Creating…' : 'Create account'}
                </button>
              </form>

              <div aria-hidden="true" className="poly-auth-divider" style={{ margin: '14px 0' }}>
                <span />
                <span>or</span>
                <span />
              </div>

              <div className="flex flex-col gap-2.5">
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
              </div>

              <p className="poly-auth-switch">
                Already have an account?{' '}
                <Link to={loginLink}>Sign in</Link>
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
            Polyphonic — Create account
          </h1>
        </div>

        <form onSubmit={handleSignup} className="flex flex-col gap-4">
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
              style={{ background: 'var(--bg-void)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontFamily: 'var(--font-sans)' }}
              autoComplete="email"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={passwordId} className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Password
            </label>
            <input
              id={passwordId}
              type="password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="poly-classic-auth-input w-full h-10 px-3.5 text-sm rounded-[var(--radius-md)] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
              style={{ background: 'var(--bg-void)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontFamily: 'var(--font-sans)' }}
              minLength={8}
              autoComplete="new-password"
              required
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => {
                setAcceptedTerms(e.target.checked);
                if (e.target.checked) setError('');
              }}
              style={{ marginTop: 2, accentColor: 'var(--ink)' }}
            />
            <span>
              I agree to the{' '}
              <Link to="/terms" className="underline" style={{ color: 'var(--text-primary)' }}>Terms</Link>{' '}
              and{' '}
              <Link to="/privacy" className="underline" style={{ color: 'var(--text-primary)' }}>Privacy Policy</Link>.
            </span>
          </label>

          {error && <p role="alert" className="text-xs" style={{ color: '#c97c7c' }}>{error}</p>}
          <button
            type="submit"
            disabled={loading || !acceptedTerms}
            className="h-10 text-sm font-medium rounded-[var(--radius-md)] cursor-pointer"
            style={{
              background: 'var(--bg-surface-hover)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-sans)',
              opacity: loading || !acceptedTerms ? 0.55 : 1,
            }}
          >
            {loading ? 'Creating…' : 'Create account'}
          </button>
        </form>

        <div
          aria-hidden="true"
          className="my-4 flex items-center gap-3"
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
          className="h-10 w-full text-sm font-medium rounded-[var(--radius-md)] cursor-pointer flex items-center justify-center gap-2.5"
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
          className="h-10 w-full mt-3 text-sm font-medium rounded-[var(--radius-md)] cursor-pointer flex items-center justify-center gap-2.5"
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

        <p className="mt-6 text-xs text-center" style={{ color: 'var(--text-ghost)' }}>
          Already have an account?{' '}
          <Link to={loginLink} className="underline" style={{ color: 'var(--text-tertiary)' }}>Sign in</Link>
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
