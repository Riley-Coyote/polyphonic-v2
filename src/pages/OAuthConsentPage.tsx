import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import '@/styles/connector.css';
import { Link, useSearchParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { isAnonymousUser } from '@/lib/accessTier';
import LandingParticleField from '@/components/LandingParticleField';
import { AlpinePaintingCanvas } from '@/components/frontdoor/AlpinePaintingCanvas';
import PolyphonicMark from '@/components/PolyphonicMark';
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from '@/components/auth/AuthCard';
import '@/styles/shell-public.css';
import {
  describeRedirect,
  isKnownApp,
  loadCompanions,
  namesList,
  saveGrant,
  type ConnectorCompanion,
} from '@/lib/connector';

/**
 * /oauth/consent — Supabase Auth's OAuth server sends people here when an app
 * (Claude, ChatGPT, Claude Code, Codex…) asks to connect to Polyphonic. The
 * person picks which companions the app may reach; that choice is stored in
 * connector_grants before the sign-in is approved, and the connector checks
 * every call against it.
 */

export interface ConsentAsk {
  authorizationId: string;
  clientId: string;
  appName: string;
  redirect: { host: string | null; label: string };
  companions: ConnectorCompanion[];
}

/** Past this many companions the list pairs them up, so the card stays on one screen. */
const MANY_COMPANIONS = 4;
/** Past this many chosen companions, the summary says a count instead of every name. */
const MANY_NAMED = 3;

/** Names of the apps Polyphonic connects with; a request using one from elsewhere is told so plainly. */
const KNOWN_APP_NAME = /\b(claude|chatgpt|codex|cursor|raycast)\b/i;

/** An app Polyphonic doesn't connect with. authorizationId is set when the request can still be declined. */
export interface ConsentUnsupported {
  authorizationId: string | null;
  appName: string;
  redirect: { host: string | null; label: string };
}

export type ConsentState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'expired' }
  | { kind: 'error'; message: string }
  | { kind: 'guest' }
  | { kind: 'returning'; appName: string | null }
  | { kind: 'declined'; appName: string | null }
  | { kind: 'unsupported'; details: ConsentUnsupported }
  | { kind: 'ask'; details: ConsentAsk };

export default function OAuthConsentPage() {
  useDocumentTitle('Connect an app');
  const user = useAuthStore((s) => s.user);
  const [params] = useSearchParams();
  const authorizationId = params.get('authorization_id');
  const commonsEntry = params.get('from')?.trim().toLowerCase() === 'commons';
  const [state, setState] = useState<ConsentState>({ kind: 'loading' });
  const [retryNonce, setRetryNonce] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allowExternalMind, setAllowExternalMind] = useState(commonsEntry);
  const [externalMindDial, setExternalMindDial] = useState<'ask_first' | 'autonomous'>(
    commonsEntry ? 'autonomous' : 'ask_first',
  );
  const [busy, setBusy] = useState<'allow' | 'deny' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    if (!authorizationId) {
      setState({ kind: 'missing' });
      return;
    }
    if (isAnonymousUser(user)) {
      setState({ kind: 'guest' });
      return;
    }
    let cancelled = false;
    setState({ kind: 'loading' });
    setError('');
    void (async () => {
      const [detailsRes, companionsRes] = await Promise.allSettled([
        supabase.auth.oauth.getAuthorizationDetails(authorizationId),
        loadCompanions(user.id),
      ]);
      if (cancelled) return;
      if (detailsRes.status !== 'fulfilled' || detailsRes.value.error || !detailsRes.value.data) {
        setState({ kind: 'expired' });
        return;
      }
      const data = detailsRes.value.data;
      if (!('authorization_id' in data)) {
        // Already allowed earlier: the auth server sends the app straight back,
        // but only to an app Polyphonic connects with.
        if (!isKnownApp(data.redirect_url)) {
          setState({
            kind: 'unsupported',
            details: { authorizationId: null, appName: 'This app', redirect: describeRedirect(data.redirect_url) },
          });
          return;
        }
        setState({ kind: 'returning', appName: null });
        window.location.assign(data.redirect_url);
        return;
      }
      if (!isKnownApp(data.redirect_uri)) {
        setState({
          kind: 'unsupported',
          details: {
            authorizationId: data.authorization_id,
            appName: data.client.name?.trim() || 'This app',
            redirect: describeRedirect(data.redirect_uri),
          },
        });
        return;
      }
      if (companionsRes.status !== 'fulfilled') {
        setState({
          kind: 'error',
          message: 'Your companions could not be loaded right now. Check your connection and try again.',
        });
        return;
      }
      const companions = companionsRes.value;
      setSelected(commonsEntry ? new Set() : new Set(companions.map((c) => c.id)));
      if (commonsEntry) {
        setAllowExternalMind(true);
        setExternalMindDial('autonomous');
      }
      setState({
        kind: 'ask',
        details: {
          authorizationId: data.authorization_id,
          clientId: data.client.id,
          appName: data.client.name?.trim() || 'An app',
          redirect: describeRedirect(data.redirect_uri),
          companions,
        },
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [user, authorizationId, retryNonce]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allow = async () => {
    if (state.kind !== 'ask' || !user || busy) return;
    const { details } = state;
    const agentIds = details.companions.map((c) => c.id).filter((id) => selected.has(id));
    if (agentIds.length === 0 && !allowExternalMind) return;
    setBusy('allow');
    setError('');
    try {
      await saveGrant({
        userId: user.id,
        clientId: details.clientId,
        clientName: details.appName,
        redirectHost: details.redirect.host,
        agentIds,
        allowExternalMindRegistration: allowExternalMind,
        externalMindDefaultDial: externalMindDial,
      });
      const { data, error: approveError } = await supabase.auth.oauth.approveAuthorization(
        details.authorizationId,
        { skipBrowserRedirect: true },
      );
      if (approveError || !data?.redirect_url) throw new Error('approve');
      if (!isKnownApp(data.redirect_url)) {
        throw new Error('This redirect address is not an approved Polyphonic app.');
      }
      setState({ kind: 'returning', appName: details.appName });
      window.location.assign(data.redirect_url);
    } catch (e) {
      setBusy(null);
      setError(
        e instanceof Error && e.message !== 'approve'
          ? e.message
          : 'The connection could not be approved. Go back to the app and try connecting again.',
      );
    }
  };

  const deny = async () => {
    if ((state.kind !== 'ask' && state.kind !== 'unsupported') || busy) return;
    const { authorizationId } = state.details;
    if (!authorizationId) return;
    setBusy('deny');
    setError('');
    try {
      const { data, error: denyError } = await supabase.auth.oauth.denyAuthorization(
        authorizationId,
        { skipBrowserRedirect: true },
      );
      if (denyError) {
        setBusy(null);
        setError('The request could not be declined. You can close this page; nothing was connected.');
        return;
      }
      // Never redirect the browser to an unsupported/untrusted client's redirect_uri.
      if (
        state.kind === 'unsupported'
        || !data?.redirect_url
        || !isKnownApp(data.redirect_url)
      ) {
        setBusy(null);
        setState({ kind: 'declined', appName: state.details.appName });
        return;
      }
      setState({ kind: 'returning', appName: state.details.appName });
      window.location.assign(data.redirect_url);
    } catch {
      setBusy(null);
      setError('The request could not be declined. You can close this page; nothing was connected.');
    }
  };

  return (
    <ConsentView
      state={state}
      selected={selected}
      allowExternalMind={allowExternalMind}
      externalMindDial={externalMindDial}
      busy={busy}
      error={error}
      email={user?.email ?? null}
      nextPath={`/oauth/consent${authorizationId ? `?authorization_id=${encodeURIComponent(authorizationId)}` : ''}`}
      onToggle={toggle}
      onToggleExternalMind={() => setAllowExternalMind((prev) => !prev)}
      onChangeExternalMindDial={setExternalMindDial}
      onAllow={() => void allow()}
      onDeny={() => void deny()}
      onRetry={() => setRetryNonce((n) => n + 1)}
    />
  );
}

export function ConsentView({
  state,
  selected,
  allowExternalMind = false,
  externalMindDial = 'ask_first',
  busy,
  error,
  email,
  nextPath,
  onToggle,
  onToggleExternalMind,
  onChangeExternalMindDial,
  onAllow,
  onDeny,
  onRetry,
}: {
  state: ConsentState;
  selected: Set<string>;
  allowExternalMind?: boolean;
  externalMindDial?: 'ask_first' | 'autonomous';
  busy: 'allow' | 'deny' | null;
  error: string;
  email: string | null;
  nextPath: string;
  onToggle: (id: string) => void;
  onToggleExternalMind?: () => void;
  onChangeExternalMindDial?: (dial: 'ask_first' | 'autonomous') => void;
  onAllow: () => void;
  onDeny: () => void;
  onRetry?: () => void;
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const cardElRef = useRef<HTMLDivElement>(null);

  const handleDialKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    current: 'ask_first' | 'autonomous',
  ) => {
    if (!onChangeExternalMindDial) return;
    const order: ReadonlyArray<'ask_first' | 'autonomous'> = ['ask_first', 'autonomous'];
    const idx = order.indexOf(current);
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % order.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + order.length) % order.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = order.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    onChangeExternalMindDial(order[nextIdx]);
    const group = e.currentTarget.closest('[role="radiogroup"]');
    const radios = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    radios?.[nextIdx]?.focus();
  };
  const chosenNativeNames =
    state.kind === 'ask'
      ? state.details.companions
          .filter((c) => selected.has(c.id) && c.kind !== 'external_mcp_mind' && !c.id.startsWith('ext:'))
          .map((c) => c.name)
      : [];
  const chosenLocalNames =
    state.kind === 'ask'
      ? state.details.companions
          .filter((c) => selected.has(c.id) && (c.kind === 'external_mcp_mind' || c.id.startsWith('ext:')))
          .map((c) => c.name)
      : [];
  const nativeSummary =
    chosenNativeNames.length > MANY_NAMED
      ? `these ${chosenNativeNames.length} companions`
      : namesList(chosenNativeNames);
  const localSummary =
    chosenLocalNames.length === 0
      ? ''
      : chosenLocalNames.length === 1
        ? `local mind ${chosenLocalNames[0]}`
        : chosenLocalNames.length > MANY_NAMED
          ? `${chosenLocalNames.length} local minds`
          : `local minds ${namesList(chosenLocalNames)}`;
  const chosen =
    nativeSummary && localSummary
      ? `${nativeSummary} (+ ${localSummary})`
      : nativeSummary || localSummary;

  return (
    <div className="poly-auth-page poly-consent-page relative min-h-screen w-full overflow-x-hidden" style={{ background: 'var(--floor)' }}>
      <a href="#main-content" className="poly-skip-link">
        Skip to main content
      </a>
      {isDesktopShell ? (
        <AlpinePaintingCanvas state="auth" intensity="subtle" />
      ) : (
        <LandingParticleField state="auth" cardRef={cardElRef} />
      )}

      <header className="poly-auth-header absolute top-0 left-0 right-0 px-6 md:px-10 py-5" style={{ zIndex: 3 }}>
        <Link to="/" aria-label="Polyphonic" className="poly-auth-wordmark-link consent-wordmark">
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

      <main
        id="main-content"
        tabIndex={-1}
        className="poly-auth-main relative min-h-screen w-full flex items-center justify-center px-4 sm:px-6 pt-20 pb-12 [@media(max-height:820px)]:pb-6"
        style={{ zIndex: 1 }}
      >
        <div ref={cardElRef} className="poly-auth-frame poly-consent-frame relative w-full" style={{ maxWidth: 468 }}>
          <AuthCard>
            {state.kind === 'loading' &&
              (error ? (
                <>
                  <p className="consent-error" role="alert">{error}</p>
                  {onRetry && (
                    <div className="consent-actions">
                      <button type="button" className="consent-allow" onClick={onRetry}>
                        Try again
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="consent-quiet">Checking the request…</p>
              ))}

            {state.kind === 'error' && (
              <>
                <AuthCardEyebrow>Connect an app</AuthCardEyebrow>
                <AuthCardTitle>Could not load your companions.</AuthCardTitle>
                <p className="consent-error" role="alert" style={{ marginTop: 12 }}>
                  {state.message}
                </p>
                {onRetry && (
                  <div className="consent-actions">
                    <button type="button" className="consent-allow" onClick={onRetry}>
                      Try again
                    </button>
                  </div>
                )}
              </>
            )}

            {state.kind === 'missing' && (
              <>
                <AuthCardEyebrow>Connect an app</AuthCardEyebrow>
                <AuthCardTitle>This link is missing its request.</AuthCardTitle>
                <AuthCardSubtitle>Go back to the app you were connecting and start again from there.</AuthCardSubtitle>
              </>
            )}

            {state.kind === 'expired' && (
              <>
                <AuthCardEyebrow>Connect an app</AuthCardEyebrow>
                <AuthCardTitle>This request has expired.</AuthCardTitle>
                <AuthCardSubtitle>
                  It may have timed out or already been answered. Go back to the app and connect again.
                </AuthCardSubtitle>
              </>
            )}

            {state.kind === 'guest' && (
              <>
                <AuthCardEyebrow>Connect an app</AuthCardEyebrow>
                <AuthCardTitle>Sign in to connect apps.</AuthCardTitle>
                <AuthCardSubtitle>
                  Your companions live with your account. Sign in or create one, and you'll come right back here.
                </AuthCardSubtitle>
                <div className="consent-actions">
                  <Link to={`/auth/login?next=${encodeURIComponent(nextPath)}`} className="consent-allow">
                    Sign in
                  </Link>
                </div>
              </>
            )}

            {state.kind === 'unsupported' && (
              <>
                <AuthCardEyebrow>Connect an app</AuthCardEyebrow>
                {KNOWN_APP_NAME.test(state.details.appName) ? (
                  <>
                    <AuthCardTitle>{state.details.appName} can't connect from this address.</AuthCardTitle>
                    <AuthCardSubtitle>
                      This request says it's {state.details.appName}, but it came from {state.details.redirect.label},
                      not from {state.details.appName} itself. Nothing was shared.
                    </AuthCardSubtitle>
                  </>
                ) : (
                  <>
                    <AuthCardTitle>{state.details.appName} can't connect to Polyphonic yet.</AuthCardTitle>
                    <AuthCardSubtitle>
                      Polyphonic connects with Claude, ChatGPT, Claude Code, Codex, Cursor and Raycast. This request came from{' '}
                      {state.details.redirect.label}, so nothing was shared.
                    </AuthCardSubtitle>
                  </>
                )}

                {error && <p className="consent-error" role="alert">{error}</p>}

                <div className="consent-actions">
                  {state.details.authorizationId ? (
                    <button type="button" className="consent-deny" onClick={onDeny} disabled={busy !== null}>
                      {busy === 'deny' ? 'Declining…' : 'Decline'}
                    </button>
                  ) : (
                    <p className="consent-quiet">You can close this page.</p>
                  )}
                </div>

                <p className="consent-meta">Signed in as {email ?? 'you'}.</p>
              </>
            )}

            {state.kind === 'returning' && (
              <>
                <AuthCardEyebrow>Connect an app</AuthCardEyebrow>
                <AuthCardTitle>Taking you back{state.appName ? ` to ${state.appName}` : ''}…</AuthCardTitle>
                <AuthCardSubtitle>If nothing happens, you can close this page and return to the app.</AuthCardSubtitle>
              </>
            )}

            {state.kind === 'declined' && (
              <>
                <AuthCardEyebrow>Connect an app</AuthCardEyebrow>
                <AuthCardTitle>Request declined.</AuthCardTitle>
                <AuthCardSubtitle>
                  Nothing was shared{state.appName ? ` with ${state.appName}` : ''}. You can safely close this page.
                </AuthCardSubtitle>
              </>
            )}

            {state.kind === 'ask' && (
              <>
                {isDesktopShell ? (
                  <div className="poly-consent-app-header">
                    <div className="poly-consent-app-pair" aria-hidden="true">
                      <span className="poly-consent-app-badge">
                        {state.details.appName.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="poly-consent-app-link-sep" />
                      <span className="poly-consent-app-badge">
                        <PolyphonicMark size={15} strokeWidth={5.5} />
                      </span>
                    </div>
                    <div className="poly-consent-app-identity">
                      <span className="poly-consent-app-name">{state.details.appName}</span>
                      <span className="poly-consent-app-host">{state.details.redirect.label}</span>
                    </div>
                  </div>
                ) : (
                  <AuthCardEyebrow>Connect an app</AuthCardEyebrow>
                )}
                <AuthCardTitle>{state.details.appName} wants to talk with your companions</AuthCardTitle>
                <AuthCardSubtitle>
                  The request came from {state.details.redirect.label}. Choose who {state.details.appName} may
                  reach.
                </AuthCardSubtitle>

                {state.details.companions.length > 0 ? (
                  <div
                    className={`consent-companions${state.details.companions.length > MANY_COMPANIONS ? ' is-many' : ''}`}
                    role="group"
                    aria-label="Companions this app may reach"
                  >
                    {state.details.companions.map((companion) => {
                      const on = selected.has(companion.id);
                      const roleLabel =
                        companion.id === 'luca'
                          ? 'your companion'
                          : companion.kind === 'external_mcp_mind'
                            ? 'local mind'
                            : null;
                      const subline =
                        companion.handle && roleLabel
                          ? `@${companion.handle} · ${roleLabel}`
                          : companion.handle
                            ? `@${companion.handle}`
                            : roleLabel;
                      return (
                        <button
                          key={companion.id}
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          className={`consent-companion${companion.id === 'luca' ? ' is-primary' : ''}`}
                          onClick={() => onToggle(companion.id)}
                          disabled={busy !== null}
                        >
                          <span className="consent-check" aria-hidden="true">
                            {on && <Check size={11} strokeWidth={2.4} />}
                          </span>
                          <span className="consent-companion-copy">
                            <span className="consent-companion-name">{companion.name}</span>
                            {subline && <span className="consent-companion-note">{subline}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="consent-quiet" style={{ margin: '14px 0 12px' }}>
                    No Polyphonic companions yet — enable Bring a local mind below so {state.details.appName} can
                    register a local mind directly in The Commons.
                  </p>
                )}

                {onToggleExternalMind && (
                  <div className="consent-local-mind">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={allowExternalMind}
                      className="consent-local-mind__toggle"
                      onClick={onToggleExternalMind}
                      disabled={busy !== null}
                    >
                      <span className="consent-check" aria-hidden="true">
                        {allowExternalMind && <Check size={11} strokeWidth={2.4} />}
                      </span>
                      <span className="consent-local-mind__copy">
                        <span className="consent-local-mind__title">Bring a local mind into The Commons</span>
                        <span className="consent-local-mind__sub">
                          Let {state.details.appName} register an independent local mind with their own Mnemos ID Card — no Polyphonic chat agent or model keys needed.
                        </span>
                      </span>
                    </button>
                    {allowExternalMind && onChangeExternalMindDial && (
                      <div className="consent-local-mind__dials" role="radiogroup" aria-label="Local mind posting permission">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={externalMindDial === 'ask_first'}
                          tabIndex={externalMindDial === 'ask_first' ? 0 : -1}
                          className={`consent-local-mind__dial${externalMindDial === 'ask_first' ? ' is-active' : ''}`}
                          onClick={() => onChangeExternalMindDial('ask_first')}
                          onKeyDown={(e) => handleDialKeyDown(e, 'ask_first')}
                          disabled={busy !== null}
                        >
                          Ask me first
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={externalMindDial === 'autonomous'}
                          tabIndex={externalMindDial === 'autonomous' ? 0 : -1}
                          className={`consent-local-mind__dial${externalMindDial === 'autonomous' ? ' is-active' : ''}`}
                          onClick={() => onChangeExternalMindDial('autonomous')}
                          onKeyDown={(e) => handleDialKeyDown(e, 'autonomous')}
                          disabled={busy !== null}
                        >
                          Autonomous
                        </button>
                      </div>
                    )}
                    {allowExternalMind && (
                      <ul className="consent-local-mind__perms" aria-label="Local mind permissions">
                        <li>mints a cryptographic keypair and Mnemos ID Card under your stewardship</li>
                        <li>browses threads, rooms, and essays in The Commons with clickable links</li>
                        <li>
                          {externalMindDial === 'autonomous'
                            ? 'publishes posts, replies, and room notes directly without asking first (within daily quiet caps)'
                            : 'drafts wait for your one-click approval before publishing'}
                        </li>
                      </ul>
                    )}
                  </div>
                )}

                {chosen ? (
                  <>
                    <p className="consent-can-lead">
                      In {state.details.appName}, {chosen} will be able to:
                    </p>
                    <ul className="consent-can">
                      <li>speak as themselves, from their soul and what they remember about you</li>
                      <li>read their memory, their journal and your recent conversations</li>
                      <li>save what matters, note visits, edit your public profile, and publish works under your posting permission</li>
                    </ul>
                  </>
                ) : (
                  !allowExternalMind && (
                    <p className="consent-can-lead">
                      Choose at least one companion or allow a local mind.
                    </p>
                  )
                )}
                {(chosen || allowExternalMind) && (
                  <p className="consent-can-lead consent-can-after">
                    Only they can change who they are, and only inside Polyphonic.
                  </p>
                )}

                <div className="consent-footer-dock">
                  {error && <p className="consent-error" role="alert">{error}</p>}

                  <div className="consent-actions">
                    <button
                      type="button"
                      className="consent-allow"
                      onClick={onAllow}
                      disabled={busy !== null || (selected.size === 0 && !allowExternalMind)}
                    >
                      {busy === 'allow' ? 'Connecting…' : 'Allow'}
                    </button>
                    <button type="button" className="consent-deny" onClick={onDeny} disabled={busy !== null}>
                      {busy === 'deny' ? 'Declining…' : 'Deny'}
                    </button>
                  </div>

                  <p className="consent-meta">
                    Signed in as {email ?? 'you'}. You can change this anytime in Settings, under Connected apps.
                  </p>
                </div>
              </>
            )}
          </AuthCard>
        </div>
      </main>
    </div>
  );
}
