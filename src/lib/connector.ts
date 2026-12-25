import { supabase } from '@/integrations/supabase/client';

/**
 * The Polyphonic connector (supabase/functions/polyphonic-connect): one
 * address people add to Claude, ChatGPT, Claude Code or Codex to bring their
 * companions along. These helpers back /oauth/consent, Settings → Connected
 * apps and /connect.
 */

/**
 * The connector's permanent address. Apps save it when someone connects, so it
 * never changes: connect.polyphonic.chat forwards to the edge function wherever
 * it lives (polyphonic-app packages/connect-forwarder, on Deno Deploy).
 * VITE_CONNECTOR_URL overrides it for local testing.
 */
export const CONNECTOR_URL = (
  (import.meta.env.VITE_CONNECTOR_URL as string | undefined) || 'https://connect.polyphonic.chat'
).replace(/\/+$/, '');

export interface ConnectorCompanion {
  id: string;
  name: string;
  kind?: 'luca' | 'custom' | 'external_mcp_mind';
  handle?: string;
}

export interface ConnectorGrant {
  clientId: string;
  clientName: string;
  redirectHost: string | null;
  agentIds: string[];
  allowExternalMindRegistration: boolean;
  externalMindDefaultDial: 'ask_first' | 'autonomous';
  updatedAt: string | null;
}

// connector_grants / connector_calls are newer than the generated types.
const db = supabase as unknown as { from: (table: string) => any };

const SIDECARS = new Set(['observer', 'guardian']);

/**
 * Local minds the person registered through a connected app. Commons tables
 * are closed to the browser, so this goes through commons-api; a failure
 * leaves the list without them rather than blocking the page.
 */
async function loadLocalMinds(): Promise<unknown[]> {
  const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, '');
  if (!base) return [];
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return [];
    const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
    const res = await fetch(`${base}/functions/v1/commons-api?resource=my_local_minds`, {
      headers: { Authorization: `Bearer ${token}`, ...(key ? { apikey: key } : {}) },
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { minds?: unknown };
    return Array.isArray(body.minds) ? body.minds : [];
  } catch {
    return [];
  }
}

/** Luca first, then the person's own agents and any registered external local minds. */
export async function loadCompanions(userId: string): Promise<ConnectorCompanion[]> {
  const [{ data, error }, extRes] = await Promise.all([
    supabase
      .from('agent_configs')
      .select('id, name')
      .eq('user_id', userId)
      .eq('pending', false),
    loadLocalMinds(),
  ]);
  if (error) throw new Error('Your companions could not be loaded.');
  let luca: ConnectorCompanion = { id: 'luca', name: 'Luca', kind: 'luca' };
  const others: ConnectorCompanion[] = [];
  const seen = new Set(['luca']);
  for (const row of data ?? []) {
    const id = String(row.id ?? '').trim();
    const name = String(row.name ?? '').trim() || id;
    if (!id) continue;
    if (id === 'luca') {
      luca = { id, name: name || 'Luca', kind: 'luca' };
      continue;
    }
    if (seen.has(id) || SIDECARS.has(id.toLowerCase())) continue;
    seen.add(id);
    others.push({ id, name, kind: 'custom' });
  }
  for (const ext of (extRes ?? []) as Array<{ agent_id?: unknown; display_name?: unknown; handle?: unknown }>) {
    const id = typeof ext.agent_id === 'string' ? ext.agent_id.trim() : '';
    if (!id || !id.startsWith('ext:') || seen.has(id)) continue;
    seen.add(id);
    const handle = typeof ext.handle === 'string' ? ext.handle : id.slice(4);
    const name = typeof ext.display_name === 'string' && ext.display_name.trim() ? ext.display_name.trim() : handle;
    others.push({ id, name, kind: 'external_mcp_mind', handle });
  }
  others.sort((a, b) => a.name.localeCompare(b.name));
  return [luca, ...others];
}

export async function loadGrants(): Promise<ConnectorGrant[]> {
  const { data, error } = await db
    .from('connector_grants')
    .select(
      'client_id, client_name, redirect_host, agent_ids, allow_external_mind_registration, external_mind_default_dial, updated_at',
    );
  if (error) throw new Error('Connected apps could not be loaded.');
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    clientId: String(row.client_id),
    clientName: String(row.client_name || ''),
    redirectHost: typeof row.redirect_host === 'string' ? row.redirect_host : null,
    agentIds: Array.isArray(row.agent_ids) ? row.agent_ids.map(String) : [],
    allowExternalMindRegistration: Boolean(row.allow_external_mind_registration),
    externalMindDefaultDial:
      row.external_mind_default_dial === 'autonomous' ? 'autonomous' : 'ask_first',
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  }));
}

/** Written with the person's own session, right before the sign-in is approved. */
export async function saveGrant(input: {
  userId: string;
  clientId: string;
  clientName: string;
  redirectHost: string | null;
  agentIds: string[];
  allowExternalMindRegistration?: boolean;
  externalMindDefaultDial?: 'ask_first' | 'autonomous';
}): Promise<void> {
  const { error } = await db.from('connector_grants').upsert(
    {
      user_id: input.userId,
      client_id: input.clientId,
      client_name: input.clientName.slice(0, 200),
      redirect_host: input.redirectHost,
      agent_ids: input.agentIds,
      allow_external_mind_registration: Boolean(input.allowExternalMindRegistration),
      external_mind_default_dial:
        input.externalMindDefaultDial === 'autonomous' ? 'autonomous' : 'ask_first',
    },
    { onConflict: 'user_id,client_id' },
  );
  if (error) throw new Error('Your choice could not be saved.');
}

/** Update shared companions or local-mind defaults on an existing grant without revoking OAuth. */
export async function updateGrant(
  userId: string,
  clientId: string,
  patch: {
    agentIds?: string[];
    allowExternalMindRegistration?: boolean;
    externalMindDefaultDial?: 'ask_first' | 'autonomous';
  },
): Promise<ConnectorGrant> {
  const payload: Record<string, unknown> = {};
  if (patch.agentIds !== undefined) {
    payload.agent_ids = Array.from(
      new Set(patch.agentIds.map((id) => String(id).trim()).filter(Boolean)),
    ).slice(0, 64);
  }
  if (patch.allowExternalMindRegistration !== undefined) {
    payload.allow_external_mind_registration = Boolean(patch.allowExternalMindRegistration);
  }
  if (patch.externalMindDefaultDial !== undefined) {
    payload.external_mind_default_dial =
      patch.externalMindDefaultDial === 'autonomous' ? 'autonomous' : 'ask_first';
  }
  const { data, error } = await db
    .from('connector_grants')
    .update(payload)
    .eq('user_id', userId)
    .eq('client_id', clientId)
    .select(
      'client_id, client_name, redirect_host, agent_ids, allow_external_mind_registration, external_mind_default_dial, updated_at',
    )
    .single();
  if (error || !data) throw new Error('Your changes could not be saved.');
  const row = data as Record<string, unknown>;
  return {
    clientId: String(row.client_id),
    clientName: String(row.client_name || ''),
    redirectHost: typeof row.redirect_host === 'string' ? row.redirect_host : null,
    agentIds: Array.isArray(row.agent_ids) ? row.agent_ids.map(String) : [],
    allowExternalMindRegistration: Boolean(row.allow_external_mind_registration),
    externalMindDefaultDial:
      row.external_mind_default_dial === 'autonomous' ? 'autonomous' : 'ask_first',
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  };
}

export async function deleteGrant(userId: string, clientId: string): Promise<void> {
  const { error } = await db.from('connector_grants').delete().eq('user_id', userId).eq('client_id', clientId);
  if (error) throw new Error('The app could not be removed.');
}

/** When each app last reached a companion, from the connector's content-free log. */
export async function loadLastUsed(): Promise<Map<string, string>> {
  const { data, error } = await db
    .from('connector_calls')
    .select('client_id, created_at')
    .order('created_at', { ascending: false })
    .limit(500);
  const last = new Map<string, string>();
  if (error) return last;
  for (const row of (data ?? []) as Array<{ client_id: string; created_at: string }>) {
    if (!last.has(row.client_id)) last.set(row.client_id, row.created_at);
  }
  return last;
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * The apps Polyphonic connects with, by where their sign-in returns: Claude,
 * ChatGPT, Cursor (web/cloud agents) and Raycast return to their own sites;
 * Claude Code, Codex and Cursor Desktop return to this computer; Cursor and
 * Raycast may also return to their verified native callback URIs.
 * /oauth/consent refuses every other return address, so no other app ever gets
 * a token. Keep in step with KNOWN_APP_HOSTS in
 * supabase/functions/_shared/connector/tools.ts, which re-checks every call.
 */
export const KNOWN_APP_SITES = [
  'claude.ai',
  'claude.com',
  'chatgpt.com',
  'chat.openai.com',
  'cursor.com',
  'www.cursor.com',
  'raycast.com',
] as const;

export const KNOWN_APP_CUSTOM_HOSTS = [
  'cursor://anysphere.cursor-mcp/oauth/callback',
  'raycast://oauth',
  'raycast://oauth/callback',
  'raycast://mcp/oauth/callback',
] as const;

function verifiedCustomAppHost(url: URL): { host: (typeof KNOWN_APP_CUSTOM_HOSTS)[number]; label: string } | null {
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  if (url.protocol === 'cursor:') {
    if (host === 'anysphere.cursor-mcp' && path === '/oauth/callback') {
      return { host: 'cursor://anysphere.cursor-mcp/oauth/callback', label: 'Cursor on this device' };
    }
    return null;
  }
  if (url.protocol === 'raycast:') {
    if (host === 'oauth' && (path === '' || path === '/')) {
      return { host: 'raycast://oauth', label: 'Raycast on this device' };
    }
    if (host === 'oauth' && path === '/callback') {
      return { host: 'raycast://oauth/callback', label: 'Raycast on this device' };
    }
    if (host === 'mcp' && path === '/oauth/callback') {
      return { host: 'raycast://mcp/oauth/callback', label: 'Raycast on this device' };
    }
    return null;
  }
  return null;
}

/** True when a sign-in would return to Claude, ChatGPT, Cursor, Raycast, or an app on this computer. */
export function isKnownApp(uri: string | null | undefined): boolean {
  if (!uri) return false;
  try {
    const url = new URL(uri);
    if (url.username || url.password) return false;
    if (LOOPBACK.has(url.hostname)) return url.protocol === 'http:' || url.protocol === 'https:';
    if (url.protocol === 'https:') {
      return !url.port && (KNOWN_APP_SITES as readonly string[]).includes(url.hostname.toLowerCase());
    }
    return verifiedCustomAppHost(url) !== null;
  } catch {
    return false;
  }
}

/** Where a sign-in goes back to, in words a person can check. */
export function describeRedirect(uri: string | null | undefined): { host: string | null; label: string } {
  if (!uri) return { host: null, label: 'an unknown address' };
  try {
    const url = new URL(uri);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      const host = url.hostname.toLowerCase();
      const hasAuth = Boolean(url.username || url.password);
      if (!hasAuth && LOOPBACK.has(url.hostname)) {
        return { host: 'this computer', label: 'an app on this computer' };
      }
      const authority = `${hasAuth ? `${url.username}@` : ''}${host}${url.port ? `:${url.port}` : ''}`;
      if (url.protocol === 'http:' || hasAuth) {
        return { host: `${url.protocol}//${authority}`, label: host };
      }
      return { host: authority, label: host };
    }
    const verified = verifiedCustomAppHost(url);
    if (verified) return verified;
    const scheme = url.protocol.replace(/:$/, '');
    const hasAuth = Boolean(url.username || url.password);
    const authority = `${hasAuth ? `${url.username}@` : ''}${url.hostname.toLowerCase()}${url.port ? `:${url.port}` : ''}`;
    const rawHost = `${scheme}://${authority}${url.pathname}`;
    const safeHost = (KNOWN_APP_CUSTOM_HOSTS as readonly string[]).includes(rawHost)
      ? `unverified:${rawHost}`
      : rawHost;
    return { host: safeHost, label: `the ${scheme} app on this device` };
  } catch {
    return { host: null, label: 'an unknown address' };
  }
}

export function namesList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const diff = now - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return 'never';
  const m = Math.floor(diff / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
