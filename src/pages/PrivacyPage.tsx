import { Link } from 'react-router-dom';
import PolyphonicMark from '@/components/PolyphonicMark';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { isAnonymousUser } from '@/lib/accessTier';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import '@/styles/shell-public.css';

const sections = [
  {
    title: 'What Polyphonic Collects',
    body: [
      'Account details such as email address, sign-in provider, profile settings, and authentication events needed to keep the service secure.',
      'Conversation content, memory entries, uploads, imports, agent settings, and related metadata you create while using the app.',
      'Technical diagnostics such as timestamps, request status, browser-visible errors, quota events, and background job health signals.',
      'API keys or provider credentials you choose to add. These are used to run your requested model calls and are handled as sensitive account data.',
    ],
  },
  {
    title: 'How Data Is Used',
    body: [
      'To provide chat, memory, profile, import, agent, and workspace features.',
      'To preserve continuity between sessions and let Luca recall the material you have asked the app to carry.',
      'To protect accounts, diagnose failures, enforce quota limits, and keep scheduled or background systems observable.',
      'To route requests through third-party model, authentication, storage, and infrastructure providers when needed to deliver the service.',
    ],
  },
  {
    title: 'Memory Controls',
    body: [
      'Memory is a core product feature. You can inspect memory surfaces in the app and use available forget, edit, exclusion, and revision controls where provided.',
      'When you delete or change memory-related data, Polyphonic uses that signal to stop carrying the affected information forward in Luca continuity.',
      'Some operational logs and backups may remain for a limited period for security, debugging, or abuse-prevention purposes.',
    ],
  },
  {
    title: 'Sharing And Retention',
    body: [
      'Polyphonic does not sell your conversation content.',
      'Public profile content, published canvas items, and public upload links can be visible to people who can access the published profile URL.',
      'Data is retained while your account is active or while needed for the product, security, legal, or operational reasons described here.',
    ],
  },
  {
    title: 'Your Choices',
    body: [
      'You can sign out, reset your password, change account settings, remove memories where controls are available, and email support@polyphonic.chat for account or data help.',
      'You can avoid adding optional imports, uploads, or third-party provider keys if you do not want those systems involved.',
    ],
  },
];

export default function PrivacyPage() {
  useDocumentTitle('Privacy Policy');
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
            <h1 className="poly-legal-title text-3xl font-medium tracking-normal sm:text-4xl">Privacy Policy</h1>
            <p className="poly-legal-subtitle mt-3 text-sm leading-6" style={{ color: 'var(--text-tertiary)' }}>
              Last updated December 2026. This policy explains what Polyphonic carries, why it carries it, and the controls available to you.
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
            Questions about privacy or account data? Email{' '}
            <a href="mailto:support@polyphonic.chat" className="underline">
              support@polyphonic.chat
            </a>
            .
          </p>
          <nav className="poly-legal-nav" aria-label="Legal pages">
            <span aria-current="page">Privacy</span>
            <span aria-hidden="true">·</span>
            <Link to="/terms">Terms</Link>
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
