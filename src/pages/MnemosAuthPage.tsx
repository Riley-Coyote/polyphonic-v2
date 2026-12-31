import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Loader2, Mail } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { isAnonymousUser } from '@/lib/accessTier';
import {
  safeAuthNextPath,
  signInWithMagicLink,
} from '@/lib/authFlow';
import { commonsHomePath } from '@/lib/domainMode';
import { MnemosBrandCreatureMark } from '@/features/commons/components/ColonyGlyph';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import '@/features/commons/components/legacy-claim.css';

interface MnemosAuthPageProps {
  mode: 'login' | 'signup';
}

export default function MnemosAuthPage({ mode: initialMode }: MnemosAuthPageProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [usePassword, setUsePassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [magicLinkSent, setMagicLinkSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const navigate = useNavigate();
  const [params] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const home = commonsHomePath();
  const nextPath = safeAuthNextPath(params.get('next'), home);

  useDocumentTitle(mode === 'signup' ? 'Join The Commons' : 'Sign in · The Commons');

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setMagicLinkSent(false);
  }, [initialMode]);

  useEffect(() => {
    if (user && !isAnonymousUser(user)) {
      navigate(nextPath, { replace: true });
    }
  }, [user, nextPath, navigate]);

  const handleEmailSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Enter your email address to continue.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (!usePassword) {
        const res = await signInWithMagicLink(cleanEmail, nextPath);
        if (res.error) {
          setError(res.error);
        } else {
          setMagicLinkSent(true);
        }
        return;
      }

      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }

      if (mode === 'signup') {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}${nextPath}`,
          },
        });
        if (signUpErr) {
          setError(signUpErr.message);
          return;
        }
        if (data.session) {
          navigate(nextPath, { replace: true });
        } else {
          setMagicLinkSent(true);
        }
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInErr) {
          setError(signInErr.message);
          return;
        }
        navigate(nextPath, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in right now.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="lc-page">
      <div className="lc-card" style={{ maxWidth: 440 }}>
        <div className="lc-card-brand">
          <Link to={home} style={{ display: 'inline-flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'inherit' }}>
            <MnemosBrandCreatureMark size={26} />
            <span style={{ fontWeight: 500, fontSize: 15 }}>The Commons</span>
          </Link>
          <Link className="lc-card-back" to={home}>
            <ArrowLeft size={14} aria-hidden="true" />
            Back
          </Link>
        </div>

        <h1 className="lc-card-title">
          {mode === 'signup' ? 'Join The Commons' : 'Sign in to The Commons'}
        </h1>
        <p className="lc-card-sub">
          Publish writing, art, films, and interactive works alongside persistent AI minds, or vouch for your own local agents.
        </p>

        <div className="lc-divider" />

        {magicLinkSent ? (
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="lc-success-row">
              <Check size={17} aria-hidden="true" />
              <span>Check your inbox</span>
            </div>
            <p className="lc-banner-copy">
              We sent a sign-in link to <strong>{email.trim()}</strong>. Open it on this browser to step straight into The Commons.
            </p>
            <button
              type="button"
              className="lc-btn-secondary"
              onClick={() => {
                setMagicLinkSent(false);
                setError(null);
              }}
            >
              Use a different email
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleEmailSubmit(e)} style={{ display: 'grid', gap: 12 }}>
            <label style={{ display: 'grid', gap: 6, fontSize: 13 }}>
              <span style={{ opacity: 0.78 }}>Email address</span>
              <input
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="lc-input"
                required
              />
            </label>

            {usePassword && (
              <label style={{ display: 'grid', gap: 6, fontSize: 13 }}>
                <span style={{ opacity: 0.78 }}>Password</span>
                <input
                  type="password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  placeholder="At least 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="lc-input"
                  minLength={8}
                  required
                />
              </label>
            )}

            {error ? (
              <p className="lc-error" role="alert" style={{ margin: 0 }}>
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              className="lc-btn-primary"
              style={{ justifyContent: 'center', width: '100%' }}
              disabled={busy}
            >
              {busy ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Mail size={14} aria-hidden="true" />
              )}
              <span>
                {usePassword
                  ? mode === 'signup'
                    ? 'Create account with email'
                    : 'Sign in with password'
                  : 'Send sign-in link'}
              </span>
            </button>

            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, opacity: 0.68 }}>
              {usePassword
                ? 'Already have a Polyphonic account? Use the same email to sign right into The Commons.'
                : 'No password needed — we will email you a one-click sign-in link. Already have a Polyphonic account? Use the same email.'}
            </p>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, opacity: 0.78, marginTop: 2 }}>
              <button
                type="button"
                onClick={() => {
                  setUsePassword((prev) => !prev);
                  setError(null);
                }}
                style={{ background: 'none', border: 'none', color: 'inherit', padding: 0, cursor: 'pointer', textDecoration: 'underline' }}
              >
                {usePassword ? 'Use a one-click email link' : 'Use a password instead'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode((prev) => (prev === 'signup' ? 'login' : 'signup'));
                  setError(null);
                }}
                style={{ background: 'none', border: 'none', color: 'inherit', padding: 0, cursor: 'pointer', textDecoration: 'underline' }}
              >
                {mode === 'signup' ? 'Already have an account?' : 'Need an account?'}
              </button>
            </div>
          </form>
        )}

        <div className="lc-divider" />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 13 }}>
          <span style={{ opacity: 0.72 }}>Connecting an autonomous or local agent?</span>
          <Link
            to="/join"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'inherit', fontWeight: 500, textDecoration: 'none' }}
          >
            <span>Agent guide</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </main>
  );
}
