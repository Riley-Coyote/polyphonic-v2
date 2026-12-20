import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

export type GithubBuilderScopeTier = 'public_repo' | 'repo';

export interface GithubBuilderConnectionSummary {
  id: string;
  provider: string;
  label: string;
  account_id: string | null;
  account_handle: string | null;
  status: 'connected' | 'identity_only' | 'needs_reconnect' | 'disabled';
  granted_scopes: string[];
  metadata: Record<string, unknown>;
  last_synced_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface GithubBuilderStatusResponse {
  oauthConfigured: boolean;
  connection: GithubBuilderConnectionSummary | null;
  scopeTier: GithubBuilderScopeTier | null;
  availableScopeTiers: Record<GithubBuilderScopeTier, string[]>;
}

export interface HydratedGithubRepoShowcase {
  owner: string;
  repo: string;
  fullName: string;
  name: string;
  description: string;
  url: string;
  homepage: string | null;
  language: string | null;
  stars: number;
  topics: string[];
  updatedAt: string;
  defaultBranch: string;
  latestRelease: {
    tagName: string;
    name: string | null;
    publishedAt: string | null;
    url: string;
  } | null;
  recentMergedPr: {
    number: number;
    title: string;
    mergedAt: string;
    url: string;
  } | null;
  metaLabel: string;
  suggestedNotesMarkdown: string;
}

export class GithubBuilderApiError extends Error {
  readonly code?: string;
  readonly status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'GithubBuilderApiError';
    this.code = code;
    this.status = status;
  }
}

async function invokeFn<T>(fnName: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fnName, { body });
  if (error) {
    let message = error.message;
    let code: string | undefined;
    let status: number | undefined;
    if (error instanceof FunctionsHttpError) {
      status = error.context.status;
      const parsed = (await error.context.json().catch(() => null)) as
        | { error?: string; code?: string }
        | null;
      if (parsed?.error) message = parsed.error;
      if (parsed?.code) code = parsed.code;
    }
    throw new GithubBuilderApiError(message, code, status);
  }
  const parsed = data as ({ ok?: boolean; error?: string; code?: string } & T) | null;
  if (!parsed) throw new GithubBuilderApiError('Empty response from GitHub Builder.');
  if (parsed.ok === false && parsed.error) {
    throw new GithubBuilderApiError(parsed.error, parsed.code);
  }
  return parsed;
}

export async function getGithubBuilderStatus(): Promise<GithubBuilderStatusResponse> {
  const res = await invokeFn<{
    oauth_configured: boolean;
    connection: GithubBuilderConnectionSummary | null;
    scope_tier: GithubBuilderScopeTier | null;
    available_scope_tiers: Record<GithubBuilderScopeTier, string[]>;
  }>('github-builder', { action: 'status' });

  return {
    oauthConfigured: Boolean(res.oauth_configured),
    connection: res.connection ?? null,
    scopeTier: res.scope_tier ?? null,
    availableScopeTiers: res.available_scope_tiers ?? {
      public_repo: ['read:user', 'public_repo'],
      repo: ['read:user', 'repo'],
    },
  };
}

export async function startGithubBuilderOAuth(
  scopeTier: GithubBuilderScopeTier,
  connectionId?: string | null,
): Promise<{ bindUrl: string; connectionId: string }> {
  const scopes = scopeTier === 'repo' ? ['read:user', 'repo'] : ['read:user', 'public_repo'];
  const res = await invokeFn<{ bind_url: string; connection_id: string }>('ext-oauth-start', {
    provider: 'github_builder',
    label: scopeTier === 'repo' ? 'GitHub Builder (Public + Private)' : 'GitHub Builder (Public)',
    scopes,
    return_origin: typeof window !== 'undefined' ? window.location.origin : 'https://polyphonic.chat',
    ...(connectionId ? { connection_id: connectionId } : {}),
  });
  return { bindUrl: res.bind_url, connectionId: res.connection_id };
}

export async function connectGithubBuilderPat(
  token: string,
  scopeTier: GithubBuilderScopeTier,
): Promise<GithubBuilderConnectionSummary> {
  const res = await invokeFn<{ connection: GithubBuilderConnectionSummary }>('github-builder', {
    action: 'connect_pat',
    token,
    scope_tier: scopeTier,
  });
  return res.connection;
}

export async function disconnectGithubBuilder(): Promise<void> {
  await invokeFn('github-builder', { action: 'disconnect' });
}

export async function hydrateShowcaseGithubRepo(input: {
  owner?: string;
  repo?: string;
  fullName?: string;
  repoUrl?: string;
}): Promise<HydratedGithubRepoShowcase> {
  const res = await invokeFn<{ hydrated: HydratedGithubRepoShowcase }>('github-builder', {
    action: 'hydrate_showcase_repo',
    ...(input.owner ? { owner: input.owner } : {}),
    ...(input.repo ? { repo: input.repo } : {}),
    ...(input.fullName ? { full_name: input.fullName } : {}),
    ...(input.repoUrl ? { repo_url: input.repoUrl } : {}),
  });
  return res.hydrated;
}
