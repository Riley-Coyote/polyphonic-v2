import { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import '@/styles/shell-public.css';
import '@/components/canvas-profile/canvas.css';
import { MicroscopyFieldCanvas } from '@/components/biology/MicroscopyFieldCanvas';
import {
  AuthCard,
  AuthCardEyebrow,
  AuthCardSubtitle,
  AuthCardTitle,
} from '@/components/auth/AuthCard';
import PolyphonicMark from '@/components/PolyphonicMark';
import LandingPage from '@/pages/LandingPage';
import Onboarding from '@/pages/Onboarding';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import ConnectPage from '@/pages/ConnectPage';
import PrivacyPage from '@/pages/PrivacyPage';
import TermsPage from '@/pages/TermsPage';
import TrustPage from '@/pages/TrustPage';

export type PublicAuditScreenId =
  | 'frontdoor'
  | 'onboarding'
  | 'oauth-consent'
  | 'link-imessage'
  | 'access-gate'
  | 'reset-password'
  | 'connect'
  | 'legal-privacy'
  | 'legal-terms'
  | 'legal-trust';

export const PUBLIC_AUDIT_SCREENS: readonly PublicAuditScreenId[] = [
  'frontdoor',
  'onboarding',
  'oauth-consent',
  'link-imessage',
  'access-gate',
  'reset-password',
  'connect',
  'legal-privacy',
  'legal-terms',
  'legal-trust',
];

const SAMPLE_COMPANIONS = [
  { id: 'luca', name: 'Luca', primary: true },
  { id: 'anima', name: 'Anima', primary: false },
  { id: 'atlas', name: 'Atlas', primary: false },
  { id: 'heron', name: 'Heron', primary: false },
] as const;

const SAMPLE_LINKED_MINDS = [
  {
    agentId: 'luca',
    displayName: 'Luca',
    tagline: 'Holds continuity across your threads and keeps mornings calm.',
  },
  {
    agentId: 'anima',
    displayName: 'Anima',
    tagline: 'Visual studies, coastal sketches, and editorial pacing.',
  },
] as const;

function OAuthConsentPreview({ onBack }: { onBack: () => void }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(['luca', 'anima']));

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const chosen = SAMPLE_COMPANIONS.filter((c) => selected.has(c.id))
    .map((c) => c.name)
    .join(' and ');

  return (
    <div
      className="poly-auth-page poly-consent-page relative min-h-screen w-full overflow-x-hidden"
      style={{ background: 'var(--floor)' }}
    >
      <MicroscopyFieldCanvas state="auth" intensity="subtle" />
      <header
        className="poly-auth-header absolute top-0 left-0 right-0 px-6 md:px-10 py-5"
        style={{ zIndex: 3 }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label="Polyphonic"
          className="poly-auth-wordmark-link consent-wordmark"
          style={{ background: 'transparent', border: 0, cursor: 'pointer', padding: 0 }}
        >
          POLYPHONIC
        </button>
      </header>
      <main
        className="poly-auth-main relative min-h-screen w-full flex items-center justify-center px-4 sm:px-6 pt-20 pb-12"
        style={{ zIndex: 1 }}
      >
        <div className="poly-auth-frame poly-consent-frame relative w-full" style={{ maxWidth: 440 }}>
          <AuthCard>
            <div className="poly-consent-app-header">
              <div className="poly-consent-app-pair" aria-hidden="true">
                <span className="poly-consent-app-badge">N</span>
                <span className="poly-consent-app-link-sep" />
                <span className="poly-consent-app-badge">
                  <PolyphonicMark size={15} strokeWidth={5.5} />
                </span>
              </div>
              <div className="poly-consent-app-identity">
                <span className="poly-consent-app-name">Notes Bridge</span>
                <span className="poly-consent-app-host">notesbridge.app</span>
              </div>
            </div>
            <AuthCardTitle>Notes Bridge wants to talk with your companions</AuthCardTitle>
            <AuthCardSubtitle>
              The request came from notesbridge.app. Choose who Notes Bridge may reach.
            </AuthCardSubtitle>
            <div
              className="consent-companions"
              role="group"
              aria-label="Companions this app may reach"
            >
              {SAMPLE_COMPANIONS.map((companion) => {
                const on = selected.has(companion.id);
                return (
                  <button
                    key={companion.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    className={`consent-companion${companion.primary ? ' is-primary' : ''}`}
                    onClick={() => toggle(companion.id)}
                  >
                    <span className="consent-check" aria-hidden="true">
                      {on && <Check size={11} strokeWidth={2.4} />}
                    </span>
                    <span className="consent-companion-name">{companion.name}</span>
                    {companion.primary && (
                      <span className="consent-companion-note">your companion</span>
                    )}
                  </button>
                );
              })}
            </div>
            <p className="consent-can-lead">
              {chosen
                ? `In Notes Bridge, ${chosen} will be able to:`
                : 'Choose at least one companion.'}
            </p>
            {chosen && (
              <>
                <ul className="consent-can">
                  <li>speak as themselves, from their soul and what they remember about you</li>
                  <li>read their memory, their journal and your recent conversations</li>
                  <li>save what matters, and a note of each visit, labeled with where it came from</li>
                </ul>
                <p className="consent-can-lead consent-can-after">
                  Who they are only changes at home, by them.
                </p>
              </>
            )}
            <div className="consent-actions">
              <button
                type="button"
                className="consent-allow"
                disabled={selected.size === 0}
                onClick={onBack}
              >
                Allow access
              </button>
              <button type="button" className="consent-deny" onClick={onBack}>
                Cancel
              </button>
            </div>
            <p className="consent-meta">Signed in as riley@polyphonic.chat.</p>
          </AuthCard>
        </div>
      </main>
    </div>
  );
}

function LinkIMessagePreview({ sub, onBack }: { sub: string | null; onBack: () => void }) {
  const showLinked = sub === 'linked';
  return (
    <div
      className="poly-auth-page relative min-h-screen w-full overflow-x-hidden"
      style={{ background: 'var(--floor)' }}
    >
      <MicroscopyFieldCanvas state="auth" intensity="subtle" />
      <header
        className="poly-auth-header absolute top-0 left-0 right-0 px-6 md:px-10 py-5"
        style={{ zIndex: 3 }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label="Polyphonic"
          className="poly-auth-wordmark-link consent-wordmark"
          style={{ background: 'transparent', border: 0, cursor: 'pointer', padding: 0 }}
        >
          POLYPHONIC
        </button>
      </header>
      <main
        className="poly-auth-main relative min-h-screen w-full flex items-center justify-center px-4 sm:px-6 pt-20 pb-12"
        style={{ zIndex: 1 }}
      >
        <div className="poly-auth-frame relative w-full" style={{ maxWidth: 440 }}>
          <AuthCard>
            <AuthCardEyebrow>iMessage · Account link</AuthCardEyebrow>
            {showLinked ? (
              <>
                <AuthCardTitle>Your minds are linked.</AuthCardTitle>
                <AuthCardSubtitle>
                  Messages sent from your phone stay continuous with these notebooks.
                </AuthCardSubtitle>
                <ul className="poly-linked-minds" style={{ listStyle: 'none', padding: 0, margin: '18px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {SAMPLE_LINKED_MINDS.map((mind) => (
                    <li key={mind.agentId} className="poly-linked-mind">
                      <span
                        aria-hidden="true"
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          flexShrink: 0,
                          background: 'hsl(var(--mn-ink) / 0.35)',
                        }}
                      />
                      <span style={{ minWidth: 0 }}>
                        <span className="poly-linked-mind__name" style={{ display: 'block', fontSize: 14, fontWeight: 500 }}>
                          {mind.displayName}
                        </span>
                        <span className="poly-linked-mind__tagline" style={{ display: 'block', fontSize: 12.5, marginTop: 2 }}>
                          {mind.tagline}
                        </span>
                      </span>
                      <Check size={15} className="poly-linked-mind__check" style={{ marginLeft: 'auto', flexShrink: 0 }} aria-hidden="true" />
                    </li>
                  ))}
                </ul>
                <div className="consent-actions">
                  <button type="button" className="consent-allow" onClick={onBack}>
                    Open in Polyphonic <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div aria-label="Link code 482-916" className="poly-link-code">
                  482-916
                </div>
                <AuthCardTitle>Confirm your iMessage link.</AuthCardTitle>
                <AuthCardSubtitle>
                  Make sure this one-time code matches the message Luca sent you before continuing.
                </AuthCardSubtitle>
                <div className="consent-actions">
                  <button type="button" className="consent-allow" onClick={onBack}>
                    Link iMessage <ArrowRight size={14} aria-hidden="true" />
                  </button>
                  <button type="button" className="consent-deny" onClick={onBack}>
                    Cancel
                  </button>
                </div>
                <p className="consent-meta">Signed in as riley@polyphonic.chat.</p>
              </>
            )}
          </AuthCard>
        </div>
      </main>
    </div>
  );
}

function AccessGatePreview({ onBack }: { onBack: () => void }) {
  return (
    <div
      className="poly-auth-page relative min-h-screen w-full overflow-x-hidden"
      style={{ background: 'var(--floor)' }}
    >
      <MicroscopyFieldCanvas state="auth" intensity="subtle" />
      <header
        className="poly-auth-header absolute top-0 left-0 right-0 px-6 md:px-10 py-5"
        style={{ zIndex: 3 }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label="Polyphonic"
          className="poly-auth-wordmark-link consent-wordmark"
          style={{ background: 'transparent', border: 0, cursor: 'pointer', padding: 0 }}
        >
          POLYPHONIC
        </button>
      </header>
      <main
        className="poly-auth-main relative min-h-screen w-full flex items-center justify-center px-4 sm:px-6 pt-20 pb-12"
        style={{ zIndex: 1 }}
      >
        <div className="poly-auth-frame relative w-full" style={{ maxWidth: 440 }}>
          <AuthCard>
            <AuthCardEyebrow>Companion capacity</AuthCardEyebrow>
            <AuthCardTitle>Unlock additional agents</AuthCardTitle>
            <AuthCardSubtitle>
              Your first custom agent is included with your workspace. Verify a pass or upgrade to raise more minds side by side.
            </AuthCardSubtitle>
            <div className="consent-actions">
              <button type="button" className="consent-allow" onClick={onBack}>
                View plans in Account
              </button>
              <button type="button" className="consent-deny" onClick={onBack}>
                Return to workspace
              </button>
            </div>
            <p className="consent-meta">Signed in as riley@polyphonic.chat.</p>
          </AuthCard>
        </div>
      </main>
    </div>
  );
}

export function renderPublicAuditScreen(
  screen: string,
  sub: string | null,
  onBackToApp: () => void,
) {
  switch (screen) {
    case 'frontdoor': {
      const mode =
        sub === 'signin' || sub === 'signup' || sub === 'forgot' || sub === 'sent'
          ? sub
          : 'idle';
      return <LandingPage key={`fd-${mode}`} initialMode={mode} />;
    }
    case 'onboarding':
      return <Onboarding />;
    case 'oauth-consent':
      return <OAuthConsentPreview onBack={onBackToApp} />;
    case 'link-imessage':
      return <LinkIMessagePreview sub={sub} onBack={onBackToApp} />;
    case 'access-gate':
      return <AccessGatePreview onBack={onBackToApp} />;
    case 'reset-password':
      return <ResetPasswordPage />;
    case 'connect':
      return <ConnectPage />;
    case 'legal-privacy':
      return <PrivacyPage />;
    case 'legal-terms':
      return <TermsPage />;
    case 'legal-trust':
      return <TrustPage />;
    default:
      return null;
  }
}
