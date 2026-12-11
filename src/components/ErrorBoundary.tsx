import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from '@/lib/observability';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Optional override for the fallback UI. */
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Top-level error boundary. Catches render errors in the React tree, reports
 * them through `reportError`, and renders a minimal fallback that lets the
 * user reload without losing the rest of the chrome.
 *
 * This is intentionally tiny — it covers the launch-gate requirement that one
 * component crash does not tank the whole app. Per-route boundaries can be
 * layered on later if a specific surface needs custom recovery UX. The
 * profile-tab boundary in ProfileView.tsx is one example.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportError(error, 'react', { extras: { componentStack: info.componentStack } });
  }

  handleReload = (): void => {
    if (typeof window !== 'undefined') window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback) return this.props.fallback;

    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: 'var(--mn-bg, var(--floor, #000000))',
          color: 'var(--mn-ink, var(--text-body, #f2f2f2))',
          fontFamily: 'var(--mn-font-sans, var(--font-sans, -apple-system, BlinkMacSystemFont, sans-serif))',
        }}
      >
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 500,
              letterSpacing: '0.02em',
              color: 'var(--mn-ink-muted, var(--text-ghost, rgba(242, 242, 242, 0.54)))',
              marginBottom: 10,
            }}
          >
            Unexpected error
          </div>
          <h1
            style={{
              fontSize: 22,
              fontWeight: 500,
              letterSpacing: '-0.022em',
              margin: '0 0 10px 0',
              color: 'var(--mn-ink, var(--text-primary, #f2f2f2))',
            }}
          >
            Something went wrong.
          </h1>
          <p
            style={{
              fontSize: 14,
              lineHeight: 1.55,
              color: 'var(--mn-ink-secondary, var(--text-secondary, rgba(242, 242, 242, 0.7)))',
              margin: '0 0 24px 0',
            }}
          >
            The issue has been noted. Reloading usually restores your place.
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            style={{
              padding: '10px 22px',
              background: 'var(--mn-ink, var(--text-primary, #f2f2f2))',
              border: 'none',
              borderRadius: 999,
              color: 'var(--mn-bg, var(--floor, #000000))',
              fontFamily: 'inherit',
              fontSize: 13.5,
              fontWeight: 500,
              letterSpacing: '-0.006em',
              cursor: 'pointer',
            }}
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}
