import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { isLinkedConnector } from '@/lib/linkedAccountRules';

/** Landing page of the link-account window. Hands the one-time code to the server, then closes. */
export default function LinkedAccountReturn() {
  const { connector } = useParams();
  const [message, setMessage] = useState('Finishing the link…');

  useEffect(() => {
    if (!isLinkedConnector(connector)) {
      setMessage('This link is not recognised.');
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const notify = (type: 'appUserConnectorOAuthComplete' | 'appUserConnectorOAuthFailed', reason?: string) => {
      window.opener?.postMessage({ type, connectorId: connector, reason }, window.location.origin);
    };
    const fail = (text: string, keepOpen = false) => {
      setMessage(text);
      notify('appUserConnectorOAuthFailed', text);
      if (!keepOpen) window.close();
    };

    if (params.get('success') !== 'true') {
      fail(params.get('error') ?? 'The account was not linked.');
      return;
    }
    const code = params.get('code');
    if (!code) {
      if (params.get('offline_access_allowed') === 'false') {
        fail('This account cannot be linked yet. The app owner needs to finish setting up this connection.', true);
        return;
      }
      fail('The link finished without the details needed to complete it.');
      return;
    }
    void supabase.functions
      .invoke('app-user-oauth-complete', { body: { connector, code } })
      .then(({ error }) => {
        if (error) throw error;
        notify('appUserConnectorOAuthComplete');
        window.close();
      })
      .catch(() => fail('Could not finish linking this account. Close this window and try again.', true));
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
      <p role="status">{message}</p>
    </div>
  );
}
