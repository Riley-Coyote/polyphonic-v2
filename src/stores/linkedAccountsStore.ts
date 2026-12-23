import { create } from 'zustand';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { LinkedConnector, LinkedRepo } from '@/lib/linkedAccountRules';

export interface LinkedAccount {
  connector: LinkedConnector;
  username: string;
  displayName: string | null;
  profileUrl: string;
  avatarUrl: string | null;
  showOnProfile?: boolean;
  reconnectRequired?: boolean;
}

export const LINKED_SERVICE_NAMES: Record<LinkedConnector, string> = { github: 'GitHub', x: 'X' };

export function linkedAccountChannelName(connector: LinkedConnector): string {
  return `polyphonic.linked-account.${connector}`;
}

const LINK_POPUP_TIMEOUT_MS = 5 * 60 * 1000;

async function call<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let message = error.message;
    if (error instanceof FunctionsHttpError) {
      const payload = await error.context.json().catch(() => null);
      const detail = payload && typeof payload.details === 'string' ? payload.details : '';
      message = (payload && typeof payload.error === 'string' ? payload.error : message) + (detail ? ` ${detail}` : '');
    }
    throw new Error(message);
  }
  return data as T;
}

function waitForLinkPopup(popup: Window, connector: LinkedConnector) {
  return new Promise<void>((resolve, reject) => {
    let channel: BroadcastChannel | undefined;
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(poll);
      window.clearTimeout(timeout);
      channel?.close();
    };

    const handlePayload = (data: { type?: unknown; connectorId?: unknown; code?: unknown; reason?: unknown } | null) => {
      if (settled || !data) return;
      const type = data.type;
      if (
        data.connectorId !== connector
        || (type !== 'appUserConnectorOAuthComplete'
          && type !== 'appUserConnectorOAuthFailed'
          && type !== 'appUserConnectorOAuthCode')
      ) return;
      settled = true;
      cleanup();
      if (type === 'appUserConnectorOAuthCode') {
        // The window hands back a single-use code; this page is the signed-in one, so it finishes the link.
        const code = typeof data.code === 'string' ? data.code : '';
        call('app-user-oauth-complete', { connector, code })
          .then(() => resolve(), (error) => reject(error))
          .finally(() => {
            try { popup.close(); } catch { /* already closed */ }
          });
        return;
      }
      if (type === 'appUserConnectorOAuthComplete') {
        resolve();
        return;
      }
      try { popup.close(); } catch { /* already closed */ }
      reject(new Error(typeof data.reason === 'string' ? data.reason : 'The account was not linked.'));
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== popup) return;
      handlePayload(event.data);
    };

    window.addEventListener('message', onMessage);

    // Some identity providers (GitHub, X) sever window.opener via COOP. A same-origin
    // BroadcastChannel receives completion from LinkedAccountReturn even when opener is null.
    try {
      channel = new BroadcastChannel(linkedAccountChannelName(connector));
      channel.onmessage = (event) => handlePayload(event.data);
    } catch {
      /* postMessage remains available */
    }

    const poll = window.setInterval(() => {
      if (settled) return;
      try {
        // COOP can report a still-open popup as closed; keep the channel alive when present.
        if (!channel && popup.closed) {
          settled = true;
          cleanup();
          reject(new Error('The window was closed before linking finished.'));
        }
      } catch {
        /* Cross-origin popup is expected during authorization. */
      }
    }, 500);

    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      try { popup.close(); } catch { /* ignore */ }
      reject(new Error('Linking timed out. Please try again.'));
    }, LINK_POPUP_TIMEOUT_MS);
  });
}

interface LinkedAccountsState {
  accounts: LinkedAccount[];
  loaded: boolean;
  busy: LinkedConnector | null;
  load: (force?: boolean) => Promise<void>;
  /** Must be called directly from a click, so the browser allows the window. */
  connect: (connector: LinkedConnector) => Promise<LinkedAccount | null>;
  disconnect: (connector: LinkedConnector) => Promise<void>;
  setVisibility: (connector: LinkedConnector, show: boolean) => Promise<void>;
  reset: () => void;
}

let loading: Promise<void> | null = null;

export const useLinkedAccountsStore = create<LinkedAccountsState>((set, get) => ({
  accounts: [],
  loaded: false,
  busy: null,

  load: async (force = false) => {
    if (get().loaded && !force) return;
    if (loading) return loading;
    loading = (async () => {
      try {
        const { data: session } = await supabase.auth.getSession();
        if (!session.session) {
          set({ accounts: [], loaded: true });
          return;
        }
        const res = await call<{ accounts?: LinkedAccount[] }>('linked-accounts', { action: 'status' });
        set({ accounts: res.accounts ?? [], loaded: true });
      } catch {
        set({ loaded: true });
      } finally {
        loading = null;
      }
    })();
    return loading;
  },

  connect: async (connector) => {
    if (get().busy) {
      throw new Error('Another account link is already in progress.');
    }
    const popup = window.open('', 'polyphonic-link-account', 'width=600,height=720');
    if (!popup) throw new Error('Your browser blocked the window. Allow pop-ups and try again.');
    set({ busy: connector });
    try {
      const data = await call<{ authorizationUrl: string }>('app-user-oauth-start', {
        connector,
        origin: window.location.origin,
      });
      const completion = waitForLinkPopup(popup, connector);
      popup.location.href = data.authorizationUrl;
      await completion;
      publicCache.clear();
      await get().load(true);
      const linked = get().accounts.find((a) => a.connector === connector) ?? null;
      if (linked?.avatarUrl) {
        try {
          const [{ data: session }, { useCommonsStore }] = await Promise.all([
            supabase.auth.getSession(),
            import('@/stores/commonsStore'),
          ]);
          if (session.session?.user?.id) {
            useCommonsStore.getState().applyDefaultAvatarIfUnset(session.session.user.id, linked.avatarUrl);
          }
        } catch {
          /* non-blocking */
        }
      }
      return linked;
    } catch (error) {
      popup.close();
      throw error;
    } finally {
      set({ busy: null });
    }
  },

  disconnect: async (connector) => {
    set({ busy: connector });
    try {
      await call('linked-accounts', { action: 'disconnect', connector });
      publicCache.clear();
      set((s) => ({ accounts: s.accounts.filter((a) => a.connector !== connector) }));
    } finally {
      set({ busy: null });
    }
  },

  setVisibility: async (connector, show) => {
    const before = get().accounts;
    set({ accounts: before.map((a) => (a.connector === connector ? { ...a, showOnProfile: show } : a)) });
    try {
      await call('linked-accounts', { action: 'set_visibility', connector, show });
      publicCache.clear();
    } catch (error) {
      set({ accounts: before });
      throw error;
    }
  },

  reset: () => set({ accounts: [], loaded: false, busy: null }),
}));

const publicCache = new Map<string, Promise<LinkedAccount[]>>();

/** Accounts a published profile chose to show. Empty for anything else. */
export function fetchPublicLinkedAccounts(handle: string): Promise<LinkedAccount[]> {
  const key = handle.replace(/^@/, '').trim().toLowerCase();
  if (!key) return Promise.resolve([]);
  const cached = publicCache.get(key);
  if (cached) return cached;
  const request = call<{ accounts?: LinkedAccount[] }>('linked-accounts', { action: 'public', handle: key })
    .then((res) => res.accounts ?? [])
    .catch(() => {
      publicCache.delete(key);
      return [] as LinkedAccount[];
    });
  publicCache.set(key, request);
  return request;
}

function markReconnect(connector: LinkedConnector) {
  useLinkedAccountsStore.setState((s) => ({
    accounts: s.accounts.map((a) => (a.connector === connector ? { ...a, reconnectRequired: true } : a)),
  }));
}

export async function fetchGithubRepos(): Promise<LinkedRepo[]> {
  const res = await call<{ connected?: boolean; reconnectRequired?: boolean; repos?: LinkedRepo[] }>(
    'linked-accounts',
    { action: 'github_repos' },
  );
  if (res.reconnectRequired) {
    markReconnect('github');
    throw new Error('Your GitHub access needs to be renewed.');
  }
  if (!res.connected) throw new Error('GitHub is not linked yet.');
  return res.repos ?? [];
}

export async function shareToX(text: string): Promise<string | null> {
  const res = await call<{ connected?: boolean; reconnectRequired?: boolean; url?: string | null }>(
    'linked-accounts',
    { action: 'share_to_x', text },
  );
  if (res.reconnectRequired) {
    markReconnect('x');
    throw new Error('Your X access needs to be renewed.');
  }
  if (!res.connected) throw new Error('X is not linked yet.');
  return res.url ?? null;
}
