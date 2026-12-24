import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import LandingParticleField from '@/components/LandingParticleField';
import { AlpinePaintingCanvas } from '@/components/frontdoor/AlpinePaintingCanvas';
import PolyphonicMark from '@/components/PolyphonicMark';
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from '@/components/auth/AuthCard';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import '@/styles/connector.css';
import '@/styles/shell-public.css';
import { supabase } from '@/integrations/supabase/client';
import { isAnonymousUser } from '@/lib/accessTier';
import { imessageHomeUrl, imessageWebUrl } from '@/lib/imessageBilling';
import {
  formatIMessageLinkCode,
  IMESSAGE_LINK_CODE_PATTERN,
  imessageGlyphTint,
  imessageLinkErrorMessage,
} from '@/lib/imessageLink';
import { useAuthStore } from '@/stores/authStore';

interface LinkedMind {
  agentId: string;
  handle: string;
  displayName: string;
  kind: string;
  glyphSeed: string;
  tagline: string;
}

interface LinkSuccess {
  ok: true;
  linkedAt: string;
  minds: LinkedMind[];
}

async function invokeErrorReason(error: unknown): Promise<string | undefined> {
  const response = (error as { context?: unknown } | null)?.context;
  if (!(response instanceof Response)) return undefined;
  try {
    const body = await response.json() as { reason?: unknown };
    return typeof body.reason === 'string' ? body.reason : undefined;
  } catch {
    return undefined;
  }
}

export default function LinkIMessagePage() {
  const isDesktopShell = useShellVersionStore((state) => state.version === 'desktop');
  const user = useAuthStore((state) => state.user);
  const [params] = useSearchParams();
  const code = params.get('code')?.trim() ?? '';
  const [busy, setBusy] = useState(false);
  const [errorReason, setErrorReason] = useState<string | null | undefined>(undefined);
  const [linked, setLinked] = useState<LinkSuccess | null>(null);
  const guest = !!user && isAnonymousUser(user);
  const nextPath = `/link-imessage${code ? `?code=${encodeURIComponent(code)}` : ''}`;

  const linkAccount = async () => {
    if (!user || guest || busy || !code) return;
    if (!IMESSAGE_LINK_CODE_PATTERN.test(code)) {
      setErrorReason('invalid_code');
      return;
    }

    setBusy(true);
    setErrorReason(undefined);
    try {
      const { data, error } = await supabase.functions.invoke<LinkSuccess>('imessage-account-link', {
        body: { code },
      });
      if (error) {
        setErrorReason((await invokeErrorReason(error)) ?? null);
        return;
      }
      if (!data?.ok || !Array.isArray(data.minds)) {
        setErrorReason((data as unknown as { reason?: string } | null)?.reason ?? null);
        return;
      }
      setLinked(data);
    } catch {
      setErrorReason(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="poly-auth-page poly-imessage-page relative min-h-screen w-full overflow-x-hidden" style={{ background: 'var(--floor)' }}>
      {isDesktopShell ? (
        <AlpinePaintingCanvas state="auth" intensity="subtle" />
      ) : (
        <LandingParticleField state="auth" />
      )}

      <header className="poly-auth-header absolute top-0 left-0 right-0 px-6 md:px-10 py-5" style={{ zIndex: 3 }}>
        <Link to={user ? '/chat' : '/'} aria-label="Polyphonic" className="poly-auth-wordmark-link consent-wordmark">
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

      <main className="poly-auth-main relative min-h-screen w-full flex items-center justify-center px-4 sm:px-6 pt-20 pb-12" style={{ zIndex: 1 }}>
        <div className="poly-auth-frame relative w-full" style={{ maxWidth: 440 }}>
          <AuthCard>
            {guest ? (
              <>
                <AuthCardEyebrow>iMessage · Account link</AuthCardEyebrow>
                <AuthCardTitle>Sign in to link your minds.</AuthCardTitle>
                <AuthCardSubtitle>
                  Your minds belong with your lasting Polyphonic account. Sign in or create one, and you'll come right back here.
                </AuthCardSubtitle>
                <div className="consent-actions">
                  <Link to={`/auth/login?next=${encodeURIComponent(nextPath)}`} className="consent-allow">
                    Sign in <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </>
            ) : linked ? (
              <>
                <AuthCardEyebrow>iMessage · Account link</AuthCardEyebrow>
                <AuthCardTitle>Linked.</AuthCardTitle>
                <AuthCardSubtitle>Your iMessage minds now belong to this Polyphonic account.</AuthCardSubtitle>
                <ul aria-label="Linked minds" className="poly-linked-minds" style={{ listStyle: 'none', padding: 0, margin: '24px 0 0', display: 'grid', gap: 10 }}>
                  {linked.minds.map((mind) => {
                    const tint = imessageGlyphTint(mind.glyphSeed);
                    return (
                      <li
                        key={mind.agentId}
                        className="poly-linked-mind"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          padding: '12px 14px',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-lg)',
                          background: 'var(--surface-1)',
                        }}
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            width: 12,
                            height: 12,
                            flexShrink: 0,
                            borderRadius: '50%',
                            background: isDesktopShell ? 'hsl(var(--mn-ink) / 0.16)' : `color-mix(in srgb, ${tint} 32%, transparent)`,
                            border: isDesktopShell ? `1.5px solid color-mix(in srgb, ${tint} 72%, hsl(var(--mn-ink)))` : `1px solid ${tint}`,
                          }}
                        />
                        <span style={{ minWidth: 0 }}>
                          <span className="poly-linked-mind__name" style={{ display: 'block', color: 'var(--ink)', fontSize: 14, fontWeight: 500 }}>{mind.displayName}</span>
                          {mind.tagline && <span className="poly-linked-mind__tagline" style={{ display: 'block', color: 'var(--text-tertiary)', fontSize: 12.5, lineHeight: 1.45, marginTop: 2 }}>{mind.tagline}</span>}
                        </span>
                        <Check size={15} className="poly-linked-mind__check" style={{ marginLeft: 'auto', color: 'var(--green-accent)', flexShrink: 0 }} aria-hidden="true" />
                      </li>
                    );
                  })}
                </ul>
                <div className="consent-actions flex-col items-center gap-2">
                  <Link to={imessageWebUrl()} className="consent-allow">
                    Open iMessage in Polyphonic <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                  <Link to="/chat" className="consent-quiet underline">
                    Start chatting
                  </Link>
                  <a href={imessageHomeUrl('keys')} className="consent-quiet underline">
                    Open standalone mobile Home
                  </a>
                </div>
              </>
            ) : !code ? (
              <>
                <AuthCardEyebrow>iMessage · Account link</AuthCardEyebrow>
                <AuthCardTitle>Start over iMessage.</AuthCardTitle>
                <AuthCardSubtitle>
                  Text 'link' to Polyphonic in Messages — or generate a one-time code under Keys in iMessage Home — then tap the link back here or enter the code in your iMessage hub.
                </AuthCardSubtitle>
                <div className="consent-actions">
                  <Link to={imessageWebUrl()} className="consent-allow">
                    Open iMessage hub <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </>
            ) : (
              <>
                <AuthCardEyebrow>iMessage · Account link</AuthCardEyebrow>
                <div
                  aria-label={`Link code ${formatIMessageLinkCode(code)}`}
                  className="poly-link-code"
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 'clamp(27px, 8vw, 36px)',
                    fontWeight: 400,
                    letterSpacing: '0.08em',
                    lineHeight: 1.2,
                    color: 'var(--ink)',
                    fontVariantNumeric: 'tabular-nums',
                    marginBottom: 16,
                  }}
                >
                  {formatIMessageLinkCode(code)}
                </div>
                <AuthCardSubtitle>Link the minds you talk to over iMessage to this account.</AuthCardSubtitle>

                {errorReason !== undefined && (
                  <div style={{ marginTop: 18 }}>
                    <p className="consent-error" role="alert">{imessageLinkErrorMessage(errorReason || undefined)}</p>
                    <p className="consent-quiet" style={{ marginTop: 7 }}>Text 'link' again for a fresh code.</p>
                  </div>
                )}

                <div className="consent-actions">
                  <button type="button" className="consent-allow" onClick={() => void linkAccount()} disabled={busy}>
                    {busy ? 'Linking…' : 'Link'}
                    {!busy && <ArrowRight size={14} aria-hidden="true" />}
                  </button>
                </div>
                <p className="consent-meta">Signed in as {user?.email ?? 'your Polyphonic account'}.</p>
              </>
            )}
          </AuthCard>
        </div>
      </main>
    </div>
  );
}
