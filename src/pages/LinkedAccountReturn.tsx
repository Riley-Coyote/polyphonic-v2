import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { isLinkedConnector } from '@/lib/linkedAccountRules';
import { linkedAccountChannelName } from '@/stores/linkedAccountsStore';

/** Landing page of the link-account window. Hands the one-time code to the server, then closes. */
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

    const broadcast = (payload: Record<string, unknown>) => {
      try {
        window.opener?.postMessage(payload, window.location.origin);
      } catch {
        /* Opener may be severed by COOP; fall back to same-origin BroadcastChannel. */
      }
      try {
        const channel = new BroadcastChannel(linkedAccountChannelName(connector));
        channel.postMessage(payload);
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

    if (params.get('success') !== 'true') {
      fail(params.get('error') ?? 'The account was not linked.');
      return;
    }
    const code = params.get('code');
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
        .invoke('app-user-oauth-complete', { body: { connector, code } })
        .then(({ error }) => {
          if (error) throw error;
          setIsError(false);
          setMessage('Account linked.');
          setShowReturnLink(true);
          notify('appUserConnectorOAuthComplete');
          window.setTimeout(() => {
            try {
              window.close();
            } catch {
              /* Standalone tab cannot self-close; the return link remains visible. */
            }
          }, 200);
        })
        .catch(() =>
          fail('Could not finish linking this account. Close this window and try again.', true),
        );

    // This window can open without the sign-in the page that launched it has (the
    // editor preview keeps its session apart), so the launching page finishes the
    // link. The code is single-use and only the server can exchange it.
    if (window.opener) {
      broadcast({ type: 'appUserConnectorOAuthCode', connectorId: connector, code });
      setMessage('Account linked.');
      setShowReturnLink(true);
      return;
    }
    void finishHere();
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
