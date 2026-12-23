import { Link } from 'react-router-dom';
import PolyphonicMark from '@/components/PolyphonicMark';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { isAnonymousUser } from '@/lib/accessTier';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import '@/styles/shell-public.css';

const sections = [
  {
    title: 'Using Polyphonic',
    body: [
      'You are responsible for the activity on your account and for keeping your sign-in credentials secure.',
      'Use the app lawfully and do not use it to abuse, disrupt, reverse engineer, or attack Polyphonic, its infrastructure, or other users.',
      'You are responsible for the content, uploads, imports, prompts, API keys, and settings you add to the service.',
    ],
  },
  {
    title: 'AI Output',
    body: [
      'Polyphonic uses AI systems and third-party model providers. Outputs can be incomplete, incorrect, or inappropriate for your situation.',
      'Do not treat AI output as professional medical, legal, financial, or safety advice. Use human judgment for consequential decisions.',
      'Memory and continuity features are intended to improve experience, but you remain responsible for reviewing important facts and corrections.',
    ],
  },
  {
    title: 'Content And Memory',
    body: [
      'You keep responsibility for the content you provide. By using the app, you allow Polyphonic to process that content to operate chat, memory, profile, import, agent, and related features.',
      'Published profile content and public uploads may be visible to people with access to the relevant public URL.',
      'You should not upload content you do not have the right to use or share.',
    ],
  },
  {
    title: 'Service Changes',
    body: [
      'Polyphonic may change, limit, suspend, or discontinue features as the product evolves.',
      'Some features depend on third-party authentication, storage, hosting, and model providers. Availability can be affected by those providers.',
      'The app may enforce limits, reject unsafe requests, or remove access when needed to protect users and the service.',
    ],
  },
  {
    title: 'Account And Termination',
    body: [
      'You may stop using Polyphonic at any time. The operator may suspend or terminate access for abuse, security risk, nonpayment where applicable, or violation of these terms.',
      'Requests about account access, data, or deletion can be sent to support@polyphonic.chat.',
    ],
  },
];

export default function TermsPage() {
  useDocumentTitle('Terms of Service');
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const user = useAuthStore((s) => s.user);
  const signedIn = Boolean(user && !isAnonymousUser(user));

  return (
    <div className="poly-legal-page min-h-screen" style={{ background: 'var(--bg-deep)', color: 'var(--text-primary)' }}>
      <a href="#main-content" className="poly-skip-link">
        Skip to main content
      </a>
      <div className="poly-legal-inner mx-auto w-full max-w-3xl px-6 py-12 sm:py-16">
        {isDesktopShell ? (
          <header className="poly-legal-topbar">
            <Link to="/" className="poly-legal-brand" aria-label="Polyphonic">
              <PolyphonicMark size={18} />
              <span>Polyphonic</span>
            </Link>
            <div className="poly-legal-topbar__actions">
              <Link to="/commons" className="poly-legal-nav-link">
                <PolyphonicMark size={13} />
                <span>Commons</span>
              </Link>
              <Link to={signedIn ? '/chat' : '/auth/login'} className="poly-legal-cta">
                {signedIn ? 'Open app' : 'Sign in'}
              </Link>
            </div>
          </header>
        ) : (
          <Link to={signedIn ? '/chat' : '/auth/login'} className="text-xs underline" style={{ color: 'var(--text-ghost)' }}>
            {signedIn ? 'Back to Polyphonic' : 'Back to sign in'}
          </Link>
        )}

        <main id="main-content" tabIndex={-1}>
          <header className="poly-legal-header mt-10 mb-10">
            <p className="poly-legal-eyebrow mb-3 text-[11px] uppercase" style={{ color: 'var(--text-ghost)', fontFamily: 'var(--font-mono)', letterSpacing: '0.08em' }}>
              Polyphonic
            </p>
            <h1 className="poly-legal-title text-3xl font-medium tracking-normal sm:text-4xl">Terms of Service</h1>
            <p className="poly-legal-subtitle mt-3 text-sm leading-6" style={{ color: 'var(--text-tertiary)' }}>
              Last updated December 2026. These terms describe the basic rules for using Polyphonic.
            </p>
          </header>

          <div className="poly-legal-body space-y-8">
            {sections.map((section) => (
              <section key={section.title} className="poly-legal-section">
                <h2 className="poly-legal-heading mb-3 text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {section.title}
                </h2>
                <ul className="poly-legal-list space-y-3">
                  {section.body.map((item) => (
                    <li key={item} className="poly-legal-item text-sm leading-7" style={{ color: 'var(--text-tertiary)' }}>
                      {item}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </main>

        <footer className="poly-legal-footer mt-12 border-t pt-6 text-xs leading-6" style={{ borderColor: 'var(--border-faint)', color: 'var(--text-ghost)' }}>
          <p className="poly-legal-note m-0">
            Questions about these terms? Email{' '}
            <a href="mailto:support@polyphonic.chat" className="underline">
              support@polyphonic.chat
            </a>
            .
          </p>
          <nav className="poly-legal-nav" aria-label="Legal pages">
            <Link to="/privacy">Privacy</Link>
            <span aria-hidden="true">·</span>
            <span aria-current="page">Terms</span>
            <span aria-hidden="true">·</span>
            <Link to="/trust">Trust</Link>
            <span aria-hidden="true">·</span>
            <Link to="/credits">Open source</Link>
          </nav>
        </footer>
      </div>
    </div>
  );
}
