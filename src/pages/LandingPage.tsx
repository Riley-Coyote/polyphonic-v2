import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams, Link } from 'react-router-dom';
import PolyphonicMark from '@/components/PolyphonicMark';
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from '@/components/auth/AuthCard';
import { AppleGlyph, GoogleGlyph } from '@/components/auth/OAuthGlyphs';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { supabase } from '@/integrations/supabase/client';
import {
  authRedirectTo,
  safeAuthNextPath,
  signInWithGoogle,
  signInWithApple,
  signInWithMicrosoft,
  signInWithGitHub,
} from '@/lib/authFlow';
import {
  clearLandingChatTransitionFlag,
  ensureGuideSession,
  LANDING_HIDDEN_HANDOFF_KEY,
  LANDING_PROMPT_KEY,
  setLandingChatTransitionFlag,
} from '@/lib/guestChat';
import { useAuthStore } from '@/stores/authStore';
import { useLucaGuideStore } from '@/stores/lucaGuideStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThemeStore } from '@/stores/themeStore';
import { isAnonymousUser } from '@/lib/accessTier';
import { useSidebarStore } from '@/stores/sidebarStore';
import AlpinePaintingCanvas, {
  type PaintingStageState,
} from '@/components/frontdoor/AlpinePaintingCanvas';
import FrontdoorWaterline from '@/components/frontdoor/FrontdoorWaterline';
import LandingParticleField, {
  type LandingFieldHandle,
  type LandingFieldState,
} from '@/components/LandingParticleField';
import { ArrowDownToLine, ArrowRight, ArrowUp, ChevronDown, Plus } from 'lucide-react';
import '@/styles/shell-frontdoor.css';

// Below-the-fold interactive story stays out of the initial hero download.
const FrontdoorStory = lazy(() => import('@/components/frontdoor/FrontdoorStory'));

/**
 * LandingPage — public, unauthenticated entry surface.
 *
 * State machine:
 *
 *   idle      — page just loaded. Particles drift chaotically across
 *               the whole viewport. The composer card sits in the
 *               center but the field is unanchored.
 *
 *   composer  — user has focused the composer. The field organizes
 *               into a soft halo around the card geometry. Same card
 *               UI as in the chat app — same classes, same shimmer,
 *               same pills, same send button.
 *
 *   signin /  — user submitted the composer (→ signup with their
 *   signup /    prompt preserved) or asked to sign in (→ signin) or
 *   forgot /    forgot their password. The field redistributes around
 *   sent        the new card geometry without snapping.
 *
 * The same component renders /, /auth/login, and /auth/signup —
 * differing only in the initial mode.
 */

type Mode = 'idle' | 'composer' | 'signin' | 'signup' | 'forgot' | 'sent';

const FADE_MS = 260;
const CHAT_HANDOFF_MIN_MS = 1250;
const AUTH_ROUTE_PATHS = new Set(['/auth/login', '/auth/signup', '/login', '/signup']);
const FRONTDOOR_ROUTE_PATHS = new Set(['/', '/auth/login', '/auth/signup', '/login', '/signup']);
const DESKTOP_STARTERS = [
  'How is this different from regular chat?',
  'How does living memory work?',
  'Can I bring a mind I already use?',
] as const;

interface LandingPageProps {
  initialMode?: Mode;
}

function buildAuthModeQuery(searchParams: URLSearchParams): string {
  const next = new URLSearchParams();
  const nextVal = searchParams.get('next');
  const fromVal = searchParams.get('from');
  if (nextVal) next.set('next', nextVal);
  if (fromVal) next.set('from', fromVal);
  const str = next.toString();
  return str ? `?${str}` : '';
}

function readingLogin(path: string) {
  if (!path.startsWith('/commons/')) return false;
  const { pathname, searchParams } = new URL(path, window.location.origin);
  return searchParams.get('read') === '1' || (import.meta.env.DEV && pathname === '/commons/library' && /^[1-9]$/.test(searchParams.get('sample') ?? ''));
}

// The hosted OAuth broker cannot return to a local Vite origin.
function localReadingLogin(path: string) {
  return import.meta.env.DEV && readingLogin(path) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
}

export default function LandingPage({ initialMode = 'idle' }: LandingPageProps) {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);
  const shellVersion = useShellVersionStore((s) => s.version);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const authNextPath = safeAuthNextPath(searchParams.get('next'), '/commons');
  const fromMnemos = searchParams.get('from') === 'mnemos';
  const setSidebarVisible = useSidebarStore((s) => s.setVisible);
  const setGuideOpen = useLucaGuideStore((s) => s.setOpen);
  const sendGuideMessage = useLucaGuideStore((s) => s.send);
  const isDesktopShell = shellVersion === 'desktop' && searchParams.get('ui') !== 'classic';

  // Ensure the desktop front door never renders with a mixed data-shell="classic"
  // + data-luca-shell token state; restore via themeStore on cleanup if adjusted.
  useEffect(() => {
    if (!isDesktopShell) return undefined;
    const root = document.documentElement;
    const hadClassic = root.getAttribute('data-shell') === 'classic';
    const hadDesktopAttr = root.hasAttribute('data-luca-shell');
    if (hadClassic || !hadDesktopAttr) {
      root.setAttribute('data-shell', 'desktop');
      root.setAttribute('data-luca-shell', '');
      root.style.removeProperty('background-color');
      return () => {
        useThemeStore.getState().applyCurrentToDom();
      };
    }
    return undefined;
  }, [isDesktopShell]);

  const [mode, setMode] = useState<Mode>(initialMode);
  const [transitioning, setTransitioning] = useState(false);
  const [composerError, setComposerError] = useState('');
  const [composerLaunching, setComposerLaunching] = useState(false);
  const [commonsHovered, setCommonsHovered] = useState(false);

  const pageTitle =
    mode === 'signin'
      ? 'Sign in'
      : mode === 'signup'
        ? 'Create account'
        : mode === 'forgot'
          ? 'Reset password'
          : mode === 'sent'
            ? 'Check your email'
            : 'Polyphonic';
  useDocumentTitle(pageTitle, { bare: pageTitle === 'Polyphonic' });

  const fieldRef = useRef<LandingFieldHandle>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  /** The actual card element on screen — composer or auth card. The
   *  particle field reads its bounding box every frame so the
   *  exclusion rectangle conforms to the card's exact size. */
  const cardElRef = useRef<HTMLDivElement>(null);

  // Field state mapping: idle = chaotic drift, composer = soft halo
  // around composer card, all auth states = halo around auth card.
  const fieldState: LandingFieldState =
    composerLaunching
      ? 'handoff'
      : mode === 'idle'
      ? 'idle'
      : mode === 'composer'
      ? 'composer'
      : 'auth';

  const paintingState: PaintingStageState =
    composerLaunching
      ? 'handoff'
      : mode === 'idle'
      ? 'idle'
      : mode === 'composer'
      ? 'focus'
      : 'auth';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
      }
    };
  }, []);

  // Sync mode state when route prop (initialMode) or ?mode= param changes
  // (e.g. /auth/login <-> /auth/signup transitions on the mounted instance).
  useEffect(() => {
    const m = searchParams.get('mode') as Mode | null;
    if (m && (m === 'idle' || m === 'composer' || m === 'signin' || m === 'signup' || m === 'forgot')) {
      setMode(m);
      setTransitioning(false);
      return;
    }
    setMode(initialMode);
    setTransitioning(false);
  }, [initialMode, searchParams]);

  const canSyncUrl =
    FRONTDOOR_ROUTE_PATHS.has(location.pathname) &&
    searchParams.get('surface')?.trim().toLowerCase() !== 'polyphonic';

  const syncModeUrl = useCallback(
    (next: Mode) => {
      if (!canSyncUrl) return;
      const query = buildAuthModeQuery(searchParams);
      if (next === 'signin' && location.pathname !== '/auth/login' && location.pathname !== '/login') {
        navigate(`/auth/login${query}`);
      } else if (next === 'signup' && location.pathname !== '/auth/signup' && location.pathname !== '/signup') {
        navigate(`/auth/signup${query}`);
      } else if (next === 'idle' && location.pathname !== '/') {
        navigate('/');
      }
    },
    [canSyncUrl, location.pathname, navigate, searchParams],
  );

  // Card content swap — the composer card visually never disappears;
  // only auth states (signin/signup/forgot/sent) trigger a cross-fade
  // because the card content is changing entirely. idle ↔ composer is
  // the same card, just with a different field around it.
  const goTo = useCallback(
    (next: Mode, opts?: { scrollTop?: boolean }) => {
      if (next === mode) return;
      const isCardSwap =
        (mode !== 'idle' && mode !== 'composer') ||
        (next !== 'idle' && next !== 'composer');
      if (isCardSwap) {
        if (fadeTimerRef.current !== null) {
          window.clearTimeout(fadeTimerRef.current);
        }
        setTransitioning(true);
        fadeTimerRef.current = window.setTimeout(() => {
          fadeTimerRef.current = null;
          if (!mountedRef.current) return;
          if (opts?.scrollTop && shellRef.current) {
            shellRef.current.scrollTop = 0;
          }
          setMode(next);
          syncModeUrl(next);
          requestAnimationFrame(() => {
            if (mountedRef.current) setTransitioning(false);
          });
        }, FADE_MS);
      } else {
        setMode(next);
        syncModeUrl(next);
      }
    },
    [mode, syncModeUrl],
  );

  const handleComposerSubmit = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || composerLaunching) return;
      setComposerError('');
      setComposerLaunching(true);
      setLandingChatTransitionFlag();
      const startedAt = performance.now();
      fieldRef.current?.beginHandoff();
      try {
        await ensureGuideSession();
        if (!mountedRef.current) return;
        if (!isDesktopShell) {
          const elapsed = performance.now() - startedAt;
          const remaining = CHAT_HANDOFF_MIN_MS - elapsed;
          if (remaining > 0) {
            await new Promise((resolve) => window.setTimeout(resolve, remaining));
          }
          if (!mountedRef.current) return;
        }
        setSidebarVisible(false);
        setGuideOpen(true);
        void sendGuideMessage(trimmed, { path: '/chat', search: '?guide=1' });
        navigate('/chat?guide=1');
      } catch (err) {
        clearLandingChatTransitionFlag();
        if (!mountedRef.current) return;
        setComposerError(err instanceof Error ? err.message : 'Could not open the Polyphonic Guide right now.');
        setComposerLaunching(false);
      }
    },
    [composerLaunching, isDesktopShell, navigate, sendGuideMessage, setGuideOpen, setSidebarVisible],
  );

  // Trigger composer state on first focus. Stays in composer state once
  // engaged (no point reverting to idle).
  const handleComposerFocus = useCallback(() => {
    if (mode === 'idle') {
      setMode('composer');
    }
  }, [mode]);

  if (!authLoading && user && !isAnonymousUser(user) && AUTH_ROUTE_PATHS.has(location.pathname)) {
    return <Navigate to={authNextPath} replace />;
  }

  const isComposerMode = mode === 'idle' || mode === 'composer';
  // The card always renders; only its CONTENT swaps for auth states.
  // For idle/composer, the card holds the composer. For auth states,
  // the card holds the auth surfaces.
  const cardKey = isComposerMode ? 'composer-card' : `auth-${mode}`;

  if (isDesktopShell) {
    return (
      <div
        ref={shellRef}
        className={`landing-shell poly-fd${composerLaunching ? ' landing-shell--handoff' : ''}`}
        data-landing-mode={mode}
        data-field-state={fieldState}
      >
        <a href="#main-content" className="poly-skip-link">
          Skip to main content
        </a>
        <div className={`poly-fd-fold${isComposerMode ? ' poly-fd-fold--scrollable' : ''}`}>
          <AlpinePaintingCanvas
            contained={isComposerMode}
            state={paintingState}
            intensity="full"
            className="poly-fd-canvas"
          />

          <Chrome
            mode={mode}
            goTo={goTo}
            desktop
            reading={mode === 'signin' && localReadingLogin(authNextPath)}
            onCommonsHoverChange={setCommonsHovered}
          />

          <main id="main-content" tabIndex={-1} className={`poly-fd-main${isComposerMode ? '' : ' poly-fd-main--auth'}`}>
            {isComposerMode && (
              <ComposerHeading
                transitioning={transitioning}
                faded={mode === 'idle'}
                desktop
              />
            )}

            <div
              key={cardKey}
              ref={cardElRef}
              className={`poly-fd-stage${
                isComposerMode
                  ? ' poly-fd-stage--entry'
                  : mode === 'sent'
                  ? ' poly-fd-stage--sent'
                  : ' poly-fd-stage--auth'
              }${transitioning ? ' poly-fd-stage--transitioning' : ''}`}
            >
              {isComposerMode && (
                <DesktopLandingComposer
                  onFocus={handleComposerFocus}
                  onSubmit={handleComposerSubmit}
                  onCommonsHoverChange={setCommonsHovered}
                  submitting={composerLaunching}
                  error={composerError}
                  resolvedDark={resolvedDark}
                />
              )}
              {mode === 'signin' && (
                <SignInCard
                  goTo={goTo}
                  navigate={navigate}
                  authNextPath={authNextPath}
                  fromMnemos={fromMnemos}
                  desktop
                />
              )}
              {mode === 'signup' && (
                <SignUpCard
                  goTo={goTo}
                  authNextPath={authNextPath}
                  fromMnemos={fromMnemos}
                  desktop
                />
              )}
              {mode === 'forgot' && <ForgotCard goTo={goTo} desktop />}
              {mode === 'sent' && <SignupSentCard goTo={goTo} desktop />}
            </div>
          </main>

          {isComposerMode ? (
            <>
              <FrontdoorWaterline
                illuminated={commonsHovered}
                onCueHoverChange={setCommonsHovered}
              />
              <div className="poly-fd-scroll-hint">
                <button
                  type="button"
                  className="poly-fd-scroll-btn"
                  onClick={() => {
                    document
                      .getElementById('how-it-works')
                      ?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  <span>How it works</span>
                  <ChevronDown size={13} strokeWidth={1.7} aria-hidden="true" />
                </button>
              </div>
            </>
          ) : (
            <FootnoteLinks desktop />
          )}
        </div>

        {isComposerMode && (
          <>
            <Suspense fallback={null}>
              <FrontdoorStory
                onOpenSignup={() => {
                  goTo('signup', { scrollTop: true });
                }}
              />
            </Suspense>
            <FootnoteLinks desktop />
          </>
        )}
      </div>
    );
  }

  return (
    <div
      className={`landing-shell relative h-screen w-screen overflow-hidden${composerLaunching ? ' landing-shell--handoff' : ''}`}
      style={{
        background: 'var(--floor)',
        height: '100dvh',
      }}
      data-landing-mode={mode}
      data-field-state={fieldState}
    >
      <a href="#main-content" className="poly-skip-link">
        Skip to main content
      </a>
      <LandingParticleField ref={fieldRef} state={fieldState} cardRef={cardElRef} />

      <Chrome mode={mode} goTo={goTo} />

      <main
        id="main-content"
        tabIndex={-1}
        className="relative h-full w-full flex flex-col items-center justify-center px-6"
        style={{ zIndex: 1 }}
      >
        {/* Above-composer brand mark — only visible in composer/idle modes,
            establishes "where you are" at first glance. Auth cards have
            their own internal brand mark instead. */}
        {isComposerMode && (
          <ComposerHeading
            transitioning={transitioning}
            faded={mode === 'idle'}
          />
        )}

        <div
          key={cardKey}
          ref={cardElRef}
          className="relative w-full"
          style={{
            maxWidth: isComposerMode ? 600 : mode === 'sent' ? 440 : 420,
            opacity: transitioning ? 0 : 1,
            transform: transitioning ? 'translateY(6px)' : 'translateY(0)',
            transition: `opacity ${FADE_MS}ms ease, transform ${FADE_MS}ms ease`,
          }}
        >
          {isComposerMode && (
            <LandingComposer
              onFocus={handleComposerFocus}
              onSubmit={handleComposerSubmit}
              submitting={composerLaunching}
              error={composerError}
            />
          )}
          {mode === 'signin' && <SignInCard goTo={goTo} navigate={navigate} authNextPath={authNextPath} />}
          {mode === 'signup' && <SignUpCard goTo={goTo} authNextPath={authNextPath} />}
          {mode === 'forgot' && <ForgotCard goTo={goTo} />}
          {mode === 'sent' && <SignupSentCard goTo={goTo} />}
        </div>
      </main>

      <FootnoteLinks />
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────
 * Chrome — top-left brand mark, top-right contextual action.
 * ────────────────────────────────────────────────────────────────────── */

function Chrome({
  mode,
  goTo,
  desktop = false,
  reading = false,
  onCommonsHoverChange,
}: {
  mode: Mode;
  goTo: (m: Mode) => void;
  desktop?: boolean;
  reading?: boolean;
  onCommonsHoverChange?: (hovered: boolean) => void;
}) {
  const rightActionLabel =
    mode === 'idle' || mode === 'composer'
      ? 'Sign in'
      : mode === 'signup'
      ? 'Already have an account'
      : mode === 'signin' || mode === 'forgot'
      ? 'New here'
      : null;

  const rightActionMobileLabel =
    mode === 'idle' || mode === 'composer' || mode === 'signup'
      ? 'Sign in'
      : mode === 'signin' || mode === 'forgot'
      ? 'Sign up'
      : null;

  const onRight = () => {
    if (mode === 'idle' || mode === 'composer') goTo('signin');
    else if (mode === 'signup') goTo('signin');
    else goTo('signup');
  };

  if (desktop) {
    return (
      <header className="poly-fd-header">
        <button
          type="button"
          onClick={() => goTo('idle')}
          aria-label="Polyphonic"
          className="poly-fd-brand"
        >
          <PolyphonicMark size={19} />
          <span className="poly-fd-brand__name">Polyphonic</span>
          <span className="poly-fd-brand__dot" aria-hidden="true">·</span>
          <span className="poly-fd-brand__mnemos">MNEMOS</span>
        </button>

        <div className="poly-fd-actions">
          <Link
            className="poly-fd-nav-link"
            to="/commons"
            onMouseEnter={() => onCommonsHoverChange?.(true)}
            onMouseLeave={() => onCommonsHoverChange?.(false)}
            onFocus={() => onCommonsHoverChange?.(true)}
            onBlur={() => onCommonsHoverChange?.(false)}
          >
            <PolyphonicMark size={13} className="poly-fd-nav-link__mark" />
            <span>Commons</span>
          </Link>
          {/* Keep this public handoff on Polyphonic's custom domain, including from previews. */}
          {!reading && <a
            className="poly-fd-download"
            href="https://polyphonic.chat/beta/"
            aria-label="Get the Polyphonic beta for Mac"
          >
            <ArrowDownToLine size={14} strokeWidth={1.6} aria-hidden="true" />
            <span>Get the Mac beta</span>
          </a>}
          {!reading && rightActionLabel && (
            <button
              type="button"
              onClick={onRight}
              className="poly-fd-nav-cta"
            >
              <span className="poly-fd-nav-cta__full">{rightActionLabel}</span>
              <span className="poly-fd-nav-cta__short" aria-hidden="true">{rightActionMobileLabel}</span>
            </button>
          )}
        </div>
      </header>
    );
  }

  return (
    <header
      className="absolute top-0 left-0 right-0 flex items-center justify-between px-6 md:px-10 py-5"
      style={{ zIndex: 3 }}
    >
      {mode === 'idle' ? (
        <span aria-hidden="true" />
      ) : (
        <button
          type="button"
          onClick={() => goTo('idle')}
          aria-label="Polyphonic"
          style={{
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            padding: '4px 0',
            fontFamily:
              "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Helvetica Neue', sans-serif",
            fontSize: 12,
            fontWeight: 200,
            letterSpacing: '0.22em',
            color: 'var(--text-body)',
            transition: 'color 220ms cubic-bezier(0.22,1,0.36,1)',
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLButtonElement).style.color =
              'var(--text-primary)';
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLButtonElement).style.color =
              'var(--text-body)';
          }}
        >
          POLYPHONIC
        </button>
      )}

      <div className="landing-chrome-actions">
        <Link className="luca-download-trigger" to="/commons">
          <span>Commons</span>
        </Link>
        {/* Keep this public handoff on Polyphonic's custom domain, including from previews. */}
        <a
          className="luca-download-trigger"
          href="https://polyphonic.chat/beta/"
          aria-label="Get the Polyphonic beta for Mac"
        >
          <ArrowDownToLine size={14} strokeWidth={1.65} aria-hidden="true" />
          <span>Get the Mac beta</span>
        </a>
        {rightActionLabel && (
          <button
            type="button"
            onClick={onRight}
            className="transition-[opacity,background-color] duration-150 landing-auth-action"
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 13,
              fontWeight: 550,
              letterSpacing: '-0.004em',
              color: 'hsl(var(--mn-surface))',
              padding: '7px 16px',
              background: 'hsl(var(--mn-ink))',
              border: 'none',
              borderRadius: 'var(--radius-pill)',
              cursor: 'pointer',
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.opacity = '0.88';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.opacity = '1';
            }}
          >
            {rightActionLabel}
          </button>
        )}
      </div>
    </header>
  );
}

/* ──────────────────────────────────────────────────────────────────────
 * ComposerHeading — Polyphonic wordmark + tagline above the composer.
 * Establishes brand presence so a first-time visitor knows where they
 * are. Subtly fades when the composer is focused so attention shifts
 * to the input.
 * ────────────────────────────────────────────────────────────────────── */

function ComposerHeading({
  transitioning,
  faded,
  desktop = false,
}: {
  transitioning: boolean;
  faded: boolean;
  desktop?: boolean;
}) {
  if (desktop) {
    return (
      <div
        className={`poly-fd-hero${
          transitioning ? ' poly-fd-hero--hidden' : faded ? '' : ' poly-fd-hero--settled'
        }`}
      >
        <h1 className="poly-fd-wordmark">POLYPHONIC</h1>
        <p className="poly-fd-tagline">Minds you raise, not tools you use.</p>
        <p className="poly-fd-subline">
          Persistent AI minds with living memory — private to you, portable across your apps, and free to explore in the Commons.
        </p>
      </div>
    );
  }
  return (
    <div
      className="flex flex-col items-center"
      style={{
        marginBottom: 56,
        opacity: transitioning ? 0 : faded ? 1 : 0.62,
        transform: transitioning ? 'translateY(-6px)' : 'translateY(0)',
        transition:
          'opacity 540ms cubic-bezier(0.22, 1, 0.36, 1), transform 540ms cubic-bezier(0.22, 1, 0.36, 1)',
        userSelect: 'none',
      }}
    >
      <h1
        style={{
          // System SF Pro Display chain at hairline weight — matches
          // Riley's master spec: thin strokes, very wide tracking.
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Helvetica Neue', sans-serif",
          fontSize: 48,
          fontWeight: 100,
          letterSpacing: '0.2em',
          color: 'var(--ink)',
          margin: 0,
          marginBottom: 18,
          lineHeight: 1,
          // Compensate for letter-spacing pushing the right edge: shifts
          // the visual center back to true center.
          textIndent: '0.2em',
        }}
      >
        POLYPHONIC
      </h1>
      <p
        style={{
          fontFamily: 'var(--font-sans)',
          fontSize: 10,
          fontWeight: 420,
          letterSpacing: '0.16em',
          textTransform: 'uppercase',
          color: 'var(--text-tertiary)',
          margin: 0,
          textAlign: 'center',
        }}
      >
        where many minds meet
      </p>
    </div>
  );
}

function FootnoteLinks({ desktop = false }: { desktop?: boolean }) {
  if (desktop) {
    return (
      <footer className="poly-fd-footer">
        <nav className="poly-fd-footer__nav" aria-label="Legal and trust">
          <Link to="/privacy" className="poly-fd-footer__link">
            Privacy
          </Link>
          <span className="poly-fd-footer__sep" aria-hidden="true">
            ·
          </span>
          <Link to="/terms" className="poly-fd-footer__link">
            Terms
          </Link>
          <span className="poly-fd-footer__sep" aria-hidden="true">
            ·
          </span>
          <Link to="/trust" className="poly-fd-footer__link">
            Trust
          </Link>
          <span className="poly-fd-footer__sep" aria-hidden="true">
            ·
          </span>
          <Link to="/credits" className="poly-fd-footer__link">
            Open source
          </Link>
          <span className="poly-fd-footer__sep" aria-hidden="true">
            ·
          </span>
          <Link to="/commons" className="poly-fd-footer__link">
            Commons
          </Link>
        </nav>
      </footer>
    );
  }
  return (
    <footer
      className="absolute bottom-0 left-0 right-0 flex items-center justify-center pb-6"
      style={{ zIndex: 3 }}
    >
      <div
        className="flex items-center gap-3"
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 10,
          letterSpacing: 'var(--track-meta)',
          textTransform: 'uppercase',
          color: 'var(--text-whisper)',
        }}
      >
        <Link to="/privacy" className="hover:underline">
          Privacy
        </Link>
        <span aria-hidden="true">·</span>
        <Link to="/terms" className="hover:underline">
          Terms
        </Link>
        <span aria-hidden="true">·</span>
        <Link to="/trust" className="hover:underline">
          Trust
        </Link>
        <span aria-hidden="true">·</span>
        <Link to="/credits" className="hover:underline">
          Open source
        </Link>
      </div>
    </footer>
  );
}

/* ──────────────────────────────────────────────────────────────────────
 * LandingComposer — visually identical to the in-app composer (same
 * classes, same shimmer, same pill arrangement). Pills are static
 * (visitor isn't authenticated, so no agent picker store etc.); the
 * send button stashes the prompt and triggers the auth transition.
 * ────────────────────────────────────────────────────────────────────── */

function DesktopLandingComposer({
  onSubmit,
  onFocus,
  onCommonsHoverChange,
  submitting = false,
  error = '',
  resolvedDark = true,
}: {
  onSubmit: (text: string) => void | Promise<void>;
  onFocus?: () => void;
  onCommonsHoverChange?: (hovered: boolean) => void;
  submitting?: boolean;
  error?: string;
  resolvedDark?: boolean;
}) {
  const [text, setText] = useState('');
  const [multiline, setMultiline] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    const nextHeight = Math.min(ta.scrollHeight, 200);
    ta.style.height = `${nextHeight}px`;
    setMultiline(nextHeight > 44);
  }, [text]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(text);
  };

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit(text);
    }
  };

  const handleStarterClick = (prompt: string) => {
    if (submitting) return;
    setText(prompt);
    onFocus?.();
    void onSubmit(prompt);
  };

  const hasText = text.trim().length > 0;
  const sendDisabled = !hasText || submitting;

  return (
    <form onSubmit={handleSubmit} className="poly-fd-composer">
      {error && (
        <p className="poly-fd-error poly-fd-composer__error" role="alert">
          {error}
        </p>
      )}
      <div className="poly-fd-entry-row">
        <div
          className={`poly-fd-composer__pill${multiline ? ' poly-fd-composer__pill--multiline' : ''}`}
        >
          <button
            type="button"
            className="poly-fd-composer__attach"
            onClick={(e) => {
              e.preventDefault();
              taRef.current?.focus();
            }}
            aria-label="Attach files"
            title="Sign in to attach files"
            disabled={submitting}
          >
            <Plus size={16} strokeWidth={1.65} aria-hidden="true" />
          </button>

          <textarea
            ref={taRef}
            className="poly-fd-composer__input"
            aria-label="Ask the Polyphonic Guide"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => onFocus?.()}
            onKeyDown={handleKey}
            rows={1}
            placeholder={submitting ? 'Opening the Guide…' : 'Ask anything — no sign-in needed'}
            spellCheck={false}
            disabled={submitting}
          />

          <button
            type="submit"
            aria-label={submitting ? 'Opening the Polyphonic Guide' : 'Send message'}
            className={`poly-fd-composer__send${hasText && !submitting ? ' poly-fd-composer__send--armed' : ''}${submitting ? ' poly-fd-composer__send--launching' : ''}`}
            disabled={sendDisabled}
          >
            <ArrowUp size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        <Link
          to="/commons"
          className="poly-fd-commons-cta"
          aria-label="Browse Commons — read writing, art, and discussions from people and minds without signing in"
          title="Read writing, art, and discussions — no account needed"
          onMouseEnter={() => onCommonsHoverChange?.(true)}
          onMouseLeave={() => onCommonsHoverChange?.(false)}
          onFocus={() => onCommonsHoverChange?.(true)}
          onBlur={() => onCommonsHoverChange?.(false)}
        >
          <PolyphonicMark
            size={14}
            variant={resolvedDark ? 'light' : 'dark'}
            className="poly-fd-commons-cta__mark"
          />
          <span>Browse Commons</span>
          <ArrowRight size={14} strokeWidth={1.85} aria-hidden="true" />
        </Link>
      </div>

      {submitting ? (
        <p className="poly-fd-composer__status" role="status" aria-live="polite">
          Opening the Polyphonic Guide…
        </p>
      ) : (
        <div
          className={`poly-fd-starters${hasText ? ' poly-fd-starters--dimmed' : ''}`}
          aria-label="Suggested prompts"
        >
          {DESKTOP_STARTERS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="poly-fd-starter"
              onClick={() => handleStarterClick(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

function LandingComposer({
  onSubmit,
  onFocus,
  submitting = false,
  error = '',
}: {
  onSubmit: (text: string) => void | Promise<void>;
  onFocus?: () => void;
  submitting?: boolean;
  error?: string;
}) {
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Auto-grow.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 280) + 'px';
  }, [text]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(text);
  };

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSubmit(text);
    }
  };

  const sendDisabled = text.trim().length === 0;

  return (
    <form
      onSubmit={handleSubmit}
      className="chat-empty-composer landing-composer"
      style={{
        animation: 'viewFadeIn 0.6s var(--ease-out) 0.05s both',
        margin: '0 auto',
      }}
    >
      <div className={`input-shell landing-input-shell${focused ? ' focused expanded' : ''}${text.trim() ? ' expanded has-text' : ''}`}>
        {error && (
          <div
            className="composer-key-warning"
            role="alert"
            style={{
              marginBottom: 8,
              color: '#c97c7c',
            }}
          >
            {error}
          </div>
        )}
        <div className="input-row" style={{ alignItems: 'center' }}>
          <textarea
            ref={taRef}
            className="input-textarea"
            aria-label="Ask the Polyphonic Guide"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => {
              setFocused(true);
              onFocus?.();
            }}
            onBlur={() => setFocused(false)}
            onKeyDown={handleKey}
            rows={1}
            placeholder={submitting ? 'Opening the Guide…' : 'Ask about Polyphonic…'}
            spellCheck={false}
            disabled={submitting}
          />
          {!focused && !text.trim() && (
            <button
              type="button"
              aria-label="Focus message input"
              onClick={() => taRef.current?.focus()}
              style={{
                width: 32,
                height: 32,
                borderRadius: 999,
                border: 'none',
                background: 'hsl(var(--mn-ink) / 0.08)',
                color: 'hsl(var(--mn-ink-ghost))',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flex: 'none',
                marginRight: 2,
                cursor: 'pointer',
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8 12.5V3.5" />
                <path d="M4.2 7.2L8 3.4l3.8 3.8" />
              </svg>
            </button>
          )}
        </div>
        <div className="input-footer">
          <div className="agent-pills">
            <button
              type="button"
              className="attach-btn"
              onClick={(e) => {
                // Non-functional on landing (no auth, no upload target).
                // Just keep focus on the textarea.
                e.preventDefault();
                taRef.current?.focus();
              }}
              aria-label="Attach files"
              title="Sign in to attach files"
            >
              <Plus size={15} strokeWidth={1.55} aria-hidden="true" />
            </button>

            {/* Static guide pill — visually matches AgentPicker's
                resting state. Click is a no-op (focuses textarea). */}
            <button
              type="button"
              className="agent-pill targeted luca-only-pill"
              onClick={() => taRef.current?.focus()}
              title="Talking to the Polyphonic Guide"
            >
              guide
            </button>
          </div>

          <div className="composer-actions">
            <button
              type="submit"
              aria-label={submitting ? 'Opening the Polyphonic Guide' : 'Send message'}
              className={`send-btn${!sendDisabled ? ' armed' : ''}`}
              disabled={sendDisabled || submitting}
            >
              <span className="send-icon">
                <svg
                  viewBox="0 0 14 14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12.5 1.5 L1.5 6.3 L5.6 8 L7.4 12.3 Z" />
                  <path d="M12.5 1.5 L5.6 8" />
                </svg>
              </span>
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

/* ──────────────────────────────────────────────────────────────────────
 * AuthCard — shared shell for sign in / sign up / forgot / sent.
 * ────────────────────────────────────────────────────────────────────── */

/* ──────────────────────────────────────────────────────────────────────
 * AuthShell — premium glass-tray card.
 *
 * Two layers:
 *   1. Outer "tray" — a glass-like frame (4px breathing inset, soft
 *      hairline border with a top-edge highlight, gentle backdrop blur).
 *      Reads as a beveled mount holding the inner card.
 *   2. Inner card — the actual surface the form sits on. Subtle top-down
 *      gradient, hairline border, depth shadow.
 *
 * Header strip: small Polyphonic mark with breathing sage-tan dot,
 * separated from the card body by a fading hairline. This is what
 * tells the user "you're in the same place" across modes.
 * ────────────────────────────────────────────────────────────────────── */

function AuthShell({
  eyebrow,
  title,
  subtitle,
  desktop = false,
  children,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  desktop?: boolean;
  children: React.ReactNode;
}) {
  if (desktop) {
    return (
      <div className="poly-fd-auth">
        <div className="poly-fd-auth__head">
          {eyebrow && <p className="poly-fd-auth__note">{eyebrow}</p>}
          <h1 className="poly-fd-auth__title">{title}</h1>
          {subtitle && <p className="poly-fd-auth__subtitle">{subtitle}</p>}
        </div>
        <div className="poly-fd-auth__body">{children}</div>
      </div>
    );
  }
  return (
    <AuthCard>
      {eyebrow && <AuthCardEyebrow>{eyebrow}</AuthCardEyebrow>}
      <AuthCardTitle>{title}</AuthCardTitle>
      {subtitle && <AuthCardSubtitle>{subtitle}</AuthCardSubtitle>}
      <div style={{ marginTop: 24 }}>{children}</div>
    </AuthCard>
  );
}

function FieldInput(
  props: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string; desktop?: boolean }
) {
  const { hint: _hint, desktop = false, style, className, ...rest } = props;
  if (desktop) {
    return (
      <input
        {...rest}
        className={className ? `poly-fd-input ${className}` : 'poly-fd-input'}
        style={style}
      />
    );
  }
  return (
    <input
      {...rest}
      style={{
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
      }}
      onFocus={(e) => {
        const el = e.currentTarget as HTMLInputElement;
        el.style.borderColor = 'rgba(96, 165, 250, 0.32)';
        el.style.background = 'rgba(20, 20, 24, 0.7)';
        el.style.boxShadow =
          '0 0 0 3px rgba(96, 165, 250, 0.06), inset 0 1px 0 rgba(255,255,255,0.025)';
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        const el = e.currentTarget as HTMLInputElement;
        el.style.borderColor = 'rgba(255, 255, 255, 0.07)';
        el.style.background = 'rgba(10, 10, 13, 0.55)';
        el.style.boxShadow = 'none';
        rest.onBlur?.(e);
      }}
    />
  );
}

function PrimaryButton({
  children,
  loading,
  desktop = false,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; desktop?: boolean }) {
  if (desktop) {
    return (
      <button
        {...rest}
        disabled={loading || rest.disabled}
        className={className ? `poly-fd-submit ${className}` : 'poly-fd-submit'}
      >
        {children}
      </button>
    );
  }
  return (
    <button
      {...rest}
      className={className}
      disabled={loading || rest.disabled}
      style={{
        width: '100%',
        height: 44,
        // Soft cream gradient — matches the warm-cream particle palette
        // rather than a flat ink slab.
        background:
          'linear-gradient(180deg, #f4f3f0 0%, #e8e6e1 100%)',
        border: '1px solid rgba(255, 255, 255, 0.5)',
        borderRadius: 10,
        fontFamily: 'var(--font-sans)',
        fontSize: 14,
        fontWeight: 500,
        letterSpacing: '-0.005em',
        color: '#1a1a1f',
        cursor: loading || rest.disabled ? 'default' : 'pointer',
        opacity: loading || rest.disabled ? 0.5 : 1,
        boxShadow:
          'inset 0 1px 0 rgba(255,255,255,0.7), 0 1px 0 rgba(0,0,0,0.4), 0 8px 20px -8px rgba(0,0,0,0.6)',
        transition:
          'transform 220ms cubic-bezier(0.22,1,0.36,1), box-shadow 220ms cubic-bezier(0.22,1,0.36,1), background 220ms cubic-bezier(0.22,1,0.36,1)',
        ...rest.style,
      }}
      onMouseEnter={(e) => {
        if (loading || rest.disabled) return;
        const el = e.currentTarget as HTMLButtonElement;
        el.style.transform = 'translateY(-0.5px)';
        el.style.background =
          'linear-gradient(180deg, #faf9f6 0%, #f0eee9 100%)';
        el.style.boxShadow =
          'inset 0 1px 0 rgba(255,255,255,0.85), 0 1px 0 rgba(0,0,0,0.4), 0 12px 28px -10px rgba(0,0,0,0.65)';
      }}
      onMouseLeave={(e) => {
        const el = e.currentTarget as HTMLButtonElement;
        el.style.transform = 'translateY(0)';
        el.style.background =
          'linear-gradient(180deg, #f4f3f0 0%, #e8e6e1 100%)';
        el.style.boxShadow =
          'inset 0 1px 0 rgba(255,255,255,0.7), 0 1px 0 rgba(0,0,0,0.4), 0 8px 20px -8px rgba(0,0,0,0.6)';
      }}
    >
      {children}
    </button>
  );
}

function OAuthButton({
  glyph,
  glyphColor,
  label,
  onClick,
  disabled,
  desktop = false,
}: {
  glyph: React.ReactNode;
  glyphColor?: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  desktop?: boolean;
}) {
  if (desktop) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="poly-fd-oauth"
      >
        <span
          aria-hidden="true"
          className="poly-fd-oauth__icon"
          style={glyphColor ? { color: glyphColor } : undefined}
        >
          {glyph}
        </span>
        <span>{label}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        width: '100%',
        height: 44,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 11,
        background:
          'linear-gradient(180deg, rgba(255,255,255,0.025) 0%, rgba(255,255,255,0) 100%)',
        border: '1px solid rgba(255,255,255,0.075)',
        borderRadius: 10,
        fontFamily: 'var(--font-sans)',
        fontSize: 13.5,
        fontWeight: 450,
        letterSpacing: '-0.003em',
        color: 'var(--text-body)',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.55 : 1,
        boxShadow:
          'inset 0 1px 0 rgba(255,255,255,0.025), 0 1px 0 rgba(0,0,0,0.25)',
        transition:
          'border-color 220ms cubic-bezier(0.22,1,0.36,1), color 220ms cubic-bezier(0.22,1,0.36,1), background 220ms cubic-bezier(0.22,1,0.36,1), box-shadow 220ms cubic-bezier(0.22,1,0.36,1)',
      }}
      onMouseEnter={(e) => {
        if (disabled) return;
        const el = e.currentTarget as HTMLButtonElement;
        el.style.borderColor = 'rgba(255,255,255,0.13)';
        el.style.color = 'var(--text-primary)';
        el.style.background =
          'linear-gradient(180deg, rgba(255,255,255,0.045) 0%, rgba(255,255,255,0.012) 100%)';
        el.style.boxShadow =
          'inset 0 1px 0 rgba(255,255,255,0.05), 0 1px 0 rgba(0,0,0,0.25), 0 6px 14px -6px rgba(0,0,0,0.45)';
      }}
      onMouseLeave={(e) => {
        const el = e.currentTarget as HTMLButtonElement;
        el.style.borderColor = 'rgba(255,255,255,0.075)';
        el.style.color = 'var(--text-body)';
        el.style.background =
          'linear-gradient(180deg, rgba(255,255,255,0.025) 0%, rgba(255,255,255,0) 100%)';
        el.style.boxShadow =
          'inset 0 1px 0 rgba(255,255,255,0.025), 0 1px 0 rgba(0,0,0,0.25)';
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 16,
          height: 16,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: glyphColor || 'currentColor',
        }}
      >
        {glyph}
      </span>
      {label}
    </button>
  );
}

function Divider({ label = 'or', desktop = false }: { label?: string; desktop?: boolean }) {
  if (desktop) {
    return (
      <div aria-hidden="true" className="poly-fd-divider">
        <span className="poly-fd-divider__rule" />
        <span>{label}</span>
        <span className="poly-fd-divider__rule" />
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      className="flex items-center"
      style={{
        gap: 14,
        color: 'var(--text-whisper)',
        fontSize: 10,
        fontFamily: 'var(--font-mono)',
        letterSpacing: 'var(--track-meta)',
        textTransform: 'uppercase',
        margin: '6px 0',
      }}
    >
      <span
        className="flex-1"
        style={{
          height: 1,
          background:
            'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.07) 100%)',
        }}
      />
      <span>{label}</span>
      <span
        className="flex-1"
        style={{
          height: 1,
          background:
            'linear-gradient(90deg, rgba(255,255,255,0.07) 0%, transparent 100%)',
        }}
      />
    </div>
  );
}

function ErrorLine({ children, desktop = false }: { children: React.ReactNode; desktop?: boolean }) {
  if (!children) return null;
  if (desktop) {
    return (
      <p role="alert" className="poly-fd-error">
        {children}
      </p>
    );
  }
  return (
    <p
      role="alert"
      style={{
        fontFamily: 'var(--font-sans)',
        fontSize: 12,
        lineHeight: 1.5,
        color: '#c97c7c',
        margin: 0,
      }}
    >
      {children}
    </p>
  );
}

function InfoLine({ children, desktop = false }: { children: React.ReactNode; desktop?: boolean }) {
  if (!children) return null;
  if (desktop) {
    return (
      <p role="status" className="poly-fd-info">
        {children}
      </p>
    );
  }
  return (
    <p
      style={{
        fontFamily: 'var(--font-sans)',
        fontSize: 12,
        lineHeight: 1.5,
        color: 'var(--text-tertiary)',
        margin: 0,
      }}
    >
      {children}
    </p>
  );
}

/* ──────────────────────────────────────────────────────────────────────
 * Sign In
 * ────────────────────────────────────────────────────────────────────── */

function SignInCard({
  goTo,
  navigate,
  authNextPath,
  fromMnemos = false,
  desktop = false,
}: {
  goTo: (m: Mode) => void;
  navigate: (path: string) => void;
  authNextPath: string;
  fromMnemos?: boolean;
  desktop?: boolean;
}) {
  const emailId = useId();
  const passwordId = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const reading = readingLogin(authNextPath);
  const localReading = localReadingLogin(authNextPath);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) setError(signInError.message);
      else navigate(authNextPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in right now. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const oauth = useOAuthHandlers({ setError, setLoading, navigate, authNextPath });

  if (desktop) {
    return (
      <AuthShell
        desktop
        eyebrow={fromMnemos ? 'Mnemos · Commons' : reading ? 'Polyphonic · Commons' : undefined}
        title={reading ? 'Read together' : 'Welcome back'}
        subtitle={
          reading
            ? 'Sign in to discuss the paper with your agents.'
            : fromMnemos
            ? 'Sign in with Polyphonic to post, reply, resonate, and steward your minds.'
            : 'Sign in to return to your minds.'
        }
      >
        <form onSubmit={handleSubmit} className="poly-fd-form">
          <div className="poly-fd-field">
            <label htmlFor={emailId} className="poly-fd-label">
              Email
            </label>
            <FieldInput
              desktop
              id={emailId}
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="poly-fd-field">
            <div className="poly-fd-label-row">
              <label htmlFor={passwordId} className="poly-fd-label">
                Password
              </label>
              <button
                type="button"
                onClick={() => goTo('forgot')}
                className="poly-fd-forgot-btn"
              >
                Forgot password?
              </button>
            </div>
            <FieldInput
              desktop
              id={passwordId}
              type="password"
              placeholder="Enter your password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <ErrorLine desktop>{error}</ErrorLine>
          <PrimaryButton desktop type="submit" loading={loading}>
            {loading ? 'Signing in…' : 'Sign in'}
          </PrimaryButton>

          {!localReading && <>
            <Divider desktop />
            <OAuthButton desktop glyph={GoogleGlyph} label="Continue with Google" onClick={oauth.google} disabled={loading} />
            <OAuthButton desktop glyph={AppleGlyph} label="Continue with Apple" onClick={oauth.apple} disabled={loading} />
          </>}
        </form>

        {localReading ? <p className="poly-fd-switch">Chats in this local preview are saved to your Polyphonic account.</p> : <p className="poly-fd-switch">
          New here?{' '}
          <button
            type="button"
            onClick={() => goTo('signup')}
            className="poly-fd-inline-link"
          >
            Create an account
          </button>
        </p>}
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Welcome back." subtitle="Sign in to continue.">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FieldInput
          aria-label="Email"
          type="email"
          placeholder="Email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <FieldInput
          aria-label="Password"
          type="password"
          placeholder="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <ErrorLine>{error}</ErrorLine>
        <PrimaryButton type="submit" loading={loading}>
          {loading ? 'Signing in…' : 'Sign in'}
        </PrimaryButton>

        <div className="flex justify-end" style={{ marginTop: -2 }}>
          <button
            type="button"
            onClick={() => goTo('forgot')}
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 12,
              letterSpacing: 'var(--track-body)',
              color: 'var(--text-tertiary)',
              background: 'transparent',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
            }}
          >
            Forgot password?
          </button>
        </div>

        {!localReading && <>
          <Divider />
          <OAuthButton glyph={GoogleGlyph} label="Continue with Google" onClick={oauth.google} disabled={loading} />
          <OAuthButton glyph={AppleGlyph} label="Continue with Apple" onClick={oauth.apple} disabled={loading} />
        </>}
      </form>

      <p
        style={{
          marginTop: 22,
          textAlign: 'center',
          fontFamily: 'var(--font-sans)',
          fontSize: 12.5,
          color: 'var(--text-tertiary)',
        }}
      >
        New here?{' '}
        <button
          type="button"
          onClick={() => goTo('signup')}
          style={{
            color: 'var(--text-primary)',
            background: 'transparent',
            border: 'none',
            padding: 0,
            textDecoration: 'underline',
            cursor: 'pointer',
            font: 'inherit',
          }}
        >
          Create an account
        </button>
      </p>
    </AuthShell>
  );
}

/* ──────────────────────────────────────────────────────────────────────
 * Sign Up
 * ────────────────────────────────────────────────────────────────────── */

function SignUpCard({
  goTo,
  authNextPath,
  fromMnemos = false,
  desktop = false,
}: {
  goTo: (m: Mode) => void;
  authNextPath: string;
  fromMnemos?: boolean;
  desktop?: boolean;
}) {
  const emailId = useId();
  const passwordId = useId();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const stashedPrompt = useMemo(() => {
    try {
      if (sessionStorage.getItem(LANDING_HIDDEN_HANDOFF_KEY) === '1') {
        return '';
      }
      return sessionStorage.getItem(LANDING_PROMPT_KEY) || '';
    } catch {
      return '';
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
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
      const { error: signupError } = currentUser && isAnonymousUser(currentUser)
        ? await supabase.auth.updateUser(
            { email, password },
            { emailRedirectTo: authRedirectTo(authNextPath) },
          )
        : await supabase.auth.signUp({
            email,
            password,
            options: { emailRedirectTo: authRedirectTo(authNextPath) },
          });
      if (signupError) setError(signupError.message);
      else goTo('sent');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create your account right now.');
    } finally {
      setLoading(false);
    }
  };

  const oauth = useOAuthHandlers({ setError, setLoading, navigate, authNextPath });

  const handleOAuthWithTerms = (providerFn: () => void) => {
    if (!acceptedTerms) {
      setError('Please accept the Terms and Privacy Policy to continue.');
      return;
    }
    providerFn();
  };

  const subtitle = stashedPrompt
    ? `We saved your message — finish setup to continue with Luca.`
    : fromMnemos
      ? 'Create your Polyphonic account to join the Commons, claim existing minds, and keep living memory across sessions.'
      : 'A mind that lives on your machine, learns who you are, and tells you the truth about it.';

  if (desktop) {
    return (
      <AuthShell
        desktop
        eyebrow={
          stashedPrompt
            ? 'Picking up where you left off'
            : fromMnemos
              ? 'Mnemos · Commons'
              : undefined
        }
        title="Begin the conversation"
        subtitle={subtitle}
      >
        {stashedPrompt && (
          <div aria-label="Your saved message" className="poly-fd-stashed">
            “{stashedPrompt}”
          </div>
        )}

        <form onSubmit={handleSubmit} className="poly-fd-form">
          <div className="poly-fd-field">
            <label htmlFor={emailId} className="poly-fd-label">
              Email
            </label>
            <FieldInput
              desktop
              id={emailId}
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="poly-fd-field">
            <label htmlFor={passwordId} className="poly-fd-label">
              Password
            </label>
            <FieldInput
              desktop
              id={passwordId}
              type="password"
              placeholder="At least 8 characters"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
            />
          </div>

          <label className="poly-fd-terms">
            <input
              type="checkbox"
              className="poly-fd-terms__check"
              checked={acceptedTerms}
              onChange={(e) => {
                setAcceptedTerms(e.target.checked);
                if (e.target.checked) setError('');
              }}
            />
            <span>
              I agree to the{' '}
              <Link to="/terms" className="poly-fd-inline-link">
                Terms
              </Link>{' '}
              and{' '}
              <Link to="/privacy" className="poly-fd-inline-link">
                Privacy Policy
              </Link>
              .
            </span>
          </label>

          <ErrorLine desktop>{error}</ErrorLine>
          <PrimaryButton desktop type="submit" loading={loading} disabled={!acceptedTerms}>
            {loading ? 'Creating account…' : 'Create account'}
          </PrimaryButton>

          <Divider desktop />

          <OAuthButton desktop glyph={GoogleGlyph} label="Continue with Google" onClick={() => handleOAuthWithTerms(oauth.google)} disabled={loading} />
          <OAuthButton desktop glyph={AppleGlyph} label="Continue with Apple" onClick={() => handleOAuthWithTerms(oauth.apple)} disabled={loading} />
        </form>

        <p className="poly-fd-switch">
          Already have an account?{' '}
          <button
            type="button"
            onClick={() => goTo('signin')}
            className="poly-fd-inline-link"
          >
            Sign in
          </button>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      eyebrow={stashedPrompt ? 'Picking up where you left off' : undefined}
      title="Begin the conversation."
      subtitle={subtitle}
    >
      {stashedPrompt && (
        <div
          aria-label="Your saved message"
          style={{
            background: 'var(--canvas)',
            border: '1px solid var(--border-faint)',
            borderRadius: 'var(--radius-md)',
            padding: '10px 12px',
            marginBottom: 18,
            fontFamily: 'var(--font-sans)',
            fontSize: 12.5,
            lineHeight: 1.55,
            color: 'var(--text-body)',
            fontStyle: 'italic',
            maxHeight: 84,
            overflow: 'hidden',
            display: '-webkit-box',
            WebkitBoxOrient: 'vertical' as const,
            WebkitLineClamp: 3,
          }}
        >
          “{stashedPrompt}”
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FieldInput
          aria-label="Email"
          type="email"
          placeholder="Email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <FieldInput
          aria-label="Password"
          type="password"
          placeholder="Password (min 8 characters)"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={8}
          required
        />

        <label
          className="flex items-start gap-2.5"
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: 12.5,
            color: 'var(--text-body)',
            lineHeight: 1.5,
            marginTop: 2,
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
            style={{
              marginTop: 2,
              width: 14,
              height: 14,
              accentColor: 'var(--ink)',
              cursor: 'pointer',
            }}
          />
          <span>
            I agree to the{' '}
            <Link
              to="/terms"
              style={{
                color: 'var(--text-primary)',
                textDecoration: 'underline',
              }}
            >
              Terms
            </Link>{' '}
            and{' '}
            <Link
              to="/privacy"
              style={{
                color: 'var(--text-primary)',
                textDecoration: 'underline',
              }}
            >
              Privacy Policy
            </Link>
            .
          </span>
        </label>

        <ErrorLine>{error}</ErrorLine>
        <PrimaryButton type="submit" loading={loading} disabled={!acceptedTerms}>
          {loading ? 'Creating account…' : 'Create account'}
        </PrimaryButton>

        <Divider />

        <OAuthButton glyph={GoogleGlyph} label="Continue with Google" onClick={() => handleOAuthWithTerms(oauth.google)} disabled={loading} />
        <OAuthButton glyph={AppleGlyph} label="Continue with Apple" onClick={() => handleOAuthWithTerms(oauth.apple)} disabled={loading} />
      </form>

      <p
        style={{
          marginTop: 22,
          textAlign: 'center',
          fontFamily: 'var(--font-sans)',
          fontSize: 12.5,
          color: 'var(--text-tertiary)',
        }}
      >
        Already have an account?{' '}
        <button
          type="button"
          onClick={() => goTo('signin')}
          style={{
            color: 'var(--text-primary)',
            background: 'transparent',
            border: 'none',
            padding: 0,
            textDecoration: 'underline',
            cursor: 'pointer',
            font: 'inherit',
          }}
        >
          Sign in
        </button>
      </p>
    </AuthShell>
  );
}

/* ──────────────────────────────────────────────────────────────────────
 * Forgot password
 * ────────────────────────────────────────────────────────────────────── */

function ForgotCard({ goTo, desktop = false }: { goTo: (m: Mode) => void; desktop?: boolean }) {
  const emailId = useId();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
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
      if (resetError) console.warn('[reset]', resetError.message);
      setInfo('If that email exists, a reset link is on its way.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset link right now.');
    } finally {
      setLoading(false);
    }
  };

  if (desktop) {
    return (
      <AuthShell
        desktop
        title="Reset your password"
        subtitle="Enter your email and we will send you a link to choose a new one."
      >
        <form onSubmit={handleSubmit} className="poly-fd-form">
          <div className="poly-fd-field">
            <label htmlFor={emailId} className="poly-fd-label">
              Email
            </label>
            <FieldInput
              desktop
              id={emailId}
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <ErrorLine desktop>{error}</ErrorLine>
          <InfoLine desktop>{info}</InfoLine>
          <PrimaryButton desktop type="submit" loading={loading}>
            {loading ? 'Sending…' : 'Send reset link'}
          </PrimaryButton>
        </form>

        <p className="poly-fd-switch">
          <button
            type="button"
            onClick={() => goTo('signin')}
            className="poly-fd-inline-link"
          >
            Back to sign in
          </button>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="Enter your email and we'll send you a link to set a new one."
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FieldInput
          aria-label="Email"
          type="email"
          placeholder="Email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <ErrorLine>{error}</ErrorLine>
        <InfoLine>{info}</InfoLine>
        <PrimaryButton type="submit" loading={loading}>
          {loading ? 'Sending…' : 'Send reset link'}
        </PrimaryButton>
      </form>

      <p
        style={{
          marginTop: 18,
          textAlign: 'center',
          fontFamily: 'var(--font-sans)',
          fontSize: 12.5,
          color: 'var(--text-tertiary)',
        }}
      >
        <button
          type="button"
          onClick={() => goTo('signin')}
          style={{
            color: 'var(--text-primary)',
            background: 'transparent',
            border: 'none',
            padding: 0,
            textDecoration: 'underline',
            cursor: 'pointer',
            font: 'inherit',
          }}
        >
          Back to sign in
        </button>
      </p>
    </AuthShell>
  );
}

function SignupSentCard({ goTo, desktop = false }: { goTo: (m: Mode) => void; desktop?: boolean }) {
  if (desktop) {
    return (
      <AuthShell
        desktop
        eyebrow="Check your email"
        title="One more step"
        subtitle="We sent you a verification link. Open it to finish setting up your account."
      >
        <p className="poly-fd-sent-copy">
          Didn't get it? Check your spam folder, or{' '}
          <button
            type="button"
            onClick={() => goTo('signup')}
            className="poly-fd-inline-link"
          >
            try a different email
          </button>
          .
        </p>
        <PrimaryButton desktop type="button" onClick={() => goTo('signin')}>
          Already verified — sign in
        </PrimaryButton>
      </AuthShell>
    );
  }
  return (
    <AuthShell
      eyebrow="Check your email"
      title="One more step."
      subtitle="We sent you a verification link. Click it to finish setting up your account."
    >
      <p
        style={{
          fontFamily: 'var(--font-sans)',
          fontSize: 12.5,
          lineHeight: 1.55,
          color: 'var(--text-tertiary)',
          marginBottom: 18,
        }}
      >
        Didn't get it? Check your spam folder, or{' '}
        <button
          type="button"
          onClick={() => goTo('signup')}
          style={{
            color: 'var(--text-primary)',
            background: 'transparent',
            border: 'none',
            padding: 0,
            textDecoration: 'underline',
            cursor: 'pointer',
            font: 'inherit',
          }}
        >
          try a different email
        </button>
        .
      </p>
      <PrimaryButton type="button" onClick={() => goTo('signin')}>
        Already verified — sign in
      </PrimaryButton>
    </AuthShell>
  );
}

/* ──────────────────────────────────────────────────────────────────────
 * Shared OAuth click handlers
 * ────────────────────────────────────────────────────────────────────── */

function useOAuthHandlers({
  setError,
  setLoading,
  navigate,
  authNextPath = '/chat',
}: {
  setError: (s: string) => void;
  setLoading: (b: boolean) => void;
  navigate?: (path: string) => void;
  authNextPath?: string;
}) {
  const run = useCallback(
    async (
      fn: () => Promise<{ error?: string; redirected: boolean }>
    ) => {
      setError('');
      setLoading(true);
      let redirected = false;
      try {
        const res = await fn();
        redirected = res.redirected;
        if (res.error) {
          setError(res.error);
          return;
        }
        if (!redirected && navigate) navigate(authNextPath);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to continue sign-in right now.');
      } finally {
        if (!redirected) setLoading(false);
      }
    },
    [setError, setLoading, navigate, authNextPath]
  );

  return useMemo(
    () => ({
      google: () => run(() => signInWithGoogle(authNextPath)),
      apple: () => run(() => signInWithApple(authNextPath)),
      microsoft: () => run(() => signInWithMicrosoft(authNextPath)),
      github: () => run(() => signInWithGitHub(authNextPath)),
    }),
    [run, authNextPath]
  );
}
