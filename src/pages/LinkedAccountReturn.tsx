import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { isLinkedConnector } from '@/lib/linkedAccountRules';
import {
  LINKED_ACCOUNT_STATE_RE,
  consumePendingLinkedAccountState,
  linkedAccountChannelName,
} from '@/stores/linkedAccountsStore';

const ALLOWED_OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'You declined access on the external service. Nothing was linked.',
  consent_required: 'Authorization is required before linking this account.',
  temporarily_unavailable: 'The external service is temporarily unavailable. Try again shortly.',
  server_error: 'The external service returned an error. Please try again.',
  invalid_request: 'The link request could not be completed. Start again from Polyphonic.',
  unauthorized_client: 'This connection is not available right now.',
};

function mapLinkedAccountError(rawError: string | null): string {
  if (!rawError) return 'The account was not linked.';
  const normalized = rawError.trim().toLowerCase();
  return ALLOWED_OAUTH_ERROR_MESSAGES[normalized] ?? 'The account was not linked.';
}

/** Landing page of the link-account window. Verifies CSRF state, hands the one-time code to the server, then closes. */
export default function LinkedAccountReturn() {
  const { connector } = useParams();
  const [message, setMessage] = useState('Finishing the link…');
  const [showReturnLink, setShowReturnLink] = useState(false);
  const [isError, setIsError] = useState(false);
  const handledRef = useRef(false);

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;

    const params = new URLSearchParams(window.location.search);
    window.history.replaceState(window.history.state, '', window.location.pathname);

    if (!isLinkedConnector(connector)) {
      setIsError(true);
      setMessage('This link is not recognised.');
      setShowReturnLink(true);
      return;
    }

    const state = params.get('state')?.trim() ?? '';
    const hasValidStateFormat = LINKED_ACCOUNT_STATE_RE.test(state);

    let closeTimer: number | null = null;
    let cancelled = false;
    const broadcast = (payload: Record<string, unknown>) => {
      if (!hasValidStateFormat) return;
      const stamped = { ...payload, state };
      try {
        window.opener?.postMessage(stamped, window.location.origin);
      } catch {
        /* Opener may be severed by COOP; fall back to same-origin BroadcastChannel. */
      }
      try {
        const channel = new BroadcastChannel(linkedAccountChannelName(connector, state));
        channel.postMessage(stamped);
        window.setTimeout(() => channel.close(), 150);
      } catch {
        /* BroadcastChannel may be unavailable in some environments. */
      }
    };

    const notify = (
      type: 'appUserConnectorOAuthComplete' | 'appUserConnectorOAuthFailed',
      reason?: string,
    ) => {
      broadcast({ type, connectorId: connector, reason });
    };

    const fail = (text: string, keepOpen = false) => {
      setIsError(true);
      setMessage(text);
      setShowReturnLink(true);
      notify('appUserConnectorOAuthFailed', text);
      if (!keepOpen && window.opener) {
        window.setTimeout(() => {
          try {
            window.close();
          } catch {
            /* Standalone tab cannot always self-close. */
          }
        }, 150);
      }
    };

    if (!hasValidStateFormat) {
      fail('This link request could not be verified. Return to Polyphonic and start again.', true);
      return;
    }

    if (params.get('success') !== 'true') {
      fail(mapLinkedAccountError(params.get('error')));
      return;
    }
    const code = params.get('code')?.trim() ?? '';
    if (!code) {
      if (params.get('offline_access_allowed') === 'false') {
        fail(
          'This account cannot be linked yet. The app owner needs to finish setting up this connection.',
          true,
        );
        return;
      }
      fail('The link finished without the details needed to complete it.');
      return;
    }

    const finishHere = () =>
      supabase.functions
        .invoke('app-user-oauth-complete', { body: { connector, code, state } })
        .then(({ error }) => {
          if (error) throw error;
          setIsError(false);
          setMessage('Account linked.');
          if (cancelled) return;
          setShowReturnLink(true);
          notify('appUserConnectorOAuthComplete');
          closeTimer = window.setTimeout(() => {
            try {
              window.close();
            } catch {
              /* Standalone tab cannot always self-close; the return link remains visible. */
            }
          }, 200);
        })
        .catch(() =>
          fail('Could not finish linking this account. Close this window and try again.', true),
        );

    // This window can open without the sign-in the page that launched it has (the
    // editor preview keeps its session apart), so the launching page finishes the
    // link after verifying the per-flow CSRF state.
    if (window.opener) {
      broadcast({ type: 'appUserConnectorOAuthCode', connectorId: connector, code });
      setMessage('Account linked.');
      setShowReturnLink(true);
      return;
    }

    // Standalone or COOP-severed popup: require matching per-flow CSRF state in sessionStorage
    // before exchanging any OAuth code against the signed-in user's session.
    if (!consumePendingLinkedAccountState(connector, state)) {
      fail(
        'This link request expired or did not match your session. Return to Polyphonic and start again.',
        true,
      );
      return;
    }
    void finishHere();
    return () => {
      cancelled = true;
      if (closeTimer !== null) window.clearTimeout(closeTimer);
    };
  }, [connector]);

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        textAlign: 'center',
        fontSize: 14,
        color: 'hsl(var(--foreground))',
        background: 'hsl(var(--background))',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <p role={isError ? 'alert' : 'status'}>{message}</p>
        {showReturnLink ? (
          <Link
            to="/settings/public-profile"
            style={{
              fontSize: 13,
              color: 'hsl(var(--mn-act, 210 100% 52%))',
              textDecoration: 'underline',
              textUnderlineOffset: 3,
            }}
          >
            Return to Polyphonic
          </Link>
        ) : null}
      </div>
    </div>
  );
}
