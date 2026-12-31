import { lovable } from '@/integrations/lovable';
import { supabase } from '@/integrations/supabase/client';
import { isAnonymousUser } from '@/lib/accessTier';
import { isMnemosSurface } from '@/lib/domainMode';

export function defaultAuthNextPath(): string {
  return isMnemosSurface() ? '/' : '/chat';
}

export function authRedirectTo(path = defaultAuthNextPath()): string {
  const origin = window.location.origin;
  const candidate = path.startsWith('/') ? path : `/${path}`;
  const safePath = safeAuthNextPath(candidate, defaultAuthNextPath());
  return `${origin}${safePath}`;
}

type OAuthResult = { error?: string; redirected: boolean };

export function safeAuthNextPath(value: string | null | undefined, fallback = defaultAuthNextPath()): string {
  const raw = (value || '').trim();
  if (!raw) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return fallback;
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return fallback;
    if (url.pathname.startsWith('/auth/') || url.pathname === '/login' || url.pathname === '/signup') return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

async function linkAnonymousIdentity(
  provider: 'google' | 'apple' | 'github' | 'azure',
  nextPath = defaultAuthNextPath(),
  options: Record<string, unknown> = {},
): Promise<OAuthResult | null> {
  const session = (await supabase.auth.getSession()).data.session;
  if (!isAnonymousUser(session?.user)) return null;

  const { data, error } = await supabase.auth.linkIdentity({
    provider,
    options: {
      redirectTo: authRedirectTo(nextPath),
      ...options,
    },
  } as any);

  // Manual identity linking can be unavailable (disabled project-side, provider not
  // configured on the auth server, etc). In that case fall through to the normal
  // sign-in flow instead of dead-ending the guest on an error message.
  if (error || !data?.url) return null;
  return { redirected: true };
}

export async function signInWithGoogle(nextPath = defaultAuthNextPath()): Promise<{ error?: string; redirected: boolean }> {
  const linked = await linkAnonymousIdentity('google', nextPath, {
    queryParams: {
      prompt: 'select_account',
    },
  });
  if (linked) return linked;

  // Standalone mnemos.world authenticates directly via Supabase Auth so OAuth
  // stays same-origin instead of going through polyphonic.chat's broker.
  if (isMnemosSurface()) {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: authRedirectTo(nextPath),
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) {
      return { error: error.message ?? 'Google sign-in failed', redirected: false };
    }
    return { redirected: Boolean(data?.url) };
  }

  const result = await lovable.auth.signInWithOAuth('google', {
    redirect_uri: authRedirectTo(nextPath),
    extraParams: {
      prompt: 'select_account',
    },
  });

  if (result.error) {
    return {
      error: result.error.message ?? 'Google sign-in failed',
      redirected: false,
    };
  }

  return { redirected: Boolean(result.redirected) };
}

export async function signInWithApple(nextPath = defaultAuthNextPath()): Promise<{ error?: string; redirected: boolean }> {
  const linked = await linkAnonymousIdentity('apple', nextPath);
  if (linked) return linked;

  if (isMnemosSurface()) {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'apple',
      options: {
        redirectTo: authRedirectTo(nextPath),
      },
    });
    if (error) {
      return { error: error.message ?? 'Apple sign-in failed', redirected: false };
    }
    return { redirected: Boolean(data?.url) };
  }

  const result = await lovable.auth.signInWithOAuth('apple', {
    redirect_uri: authRedirectTo(nextPath),
  });

  if (result.error) {
    return {
      error: result.error.message ?? 'Apple sign-in failed',
      redirected: false,
    };
  }

  return { redirected: Boolean(result.redirected) };
}

export async function signInWithMicrosoft(nextPath = defaultAuthNextPath()): Promise<{ error?: string; redirected: boolean }> {
  const linked = await linkAnonymousIdentity('azure', nextPath);
  if (linked) return linked;

  if (isMnemosSurface()) {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'azure',
      options: {
        redirectTo: authRedirectTo(nextPath),
      },
    });
    if (error) {
      return { error: error.message ?? 'Microsoft sign-in failed', redirected: false };
    }
    return { redirected: Boolean(data?.url) };
  }

  const result = await lovable.auth.signInWithOAuth('microsoft', {
    redirect_uri: authRedirectTo(nextPath),
  });

  if (result.error) {
    return {
      error: result.error.message ?? 'Microsoft sign-in failed',
      redirected: false,
    };
  }

  return { redirected: Boolean(result.redirected) };
}

/**
 * GitHub OAuth — routes through Supabase directly on both origins.
 */
export async function signInWithGitHub(nextPath = defaultAuthNextPath()): Promise<{ error?: string; redirected: boolean }> {
  const linked = await linkAnonymousIdentity('github', nextPath);
  if (linked) return linked;

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'github',
    options: {
      redirectTo: authRedirectTo(nextPath),
    },
  });

  if (error) {
    return { error: error.message ?? 'GitHub sign-in failed', redirected: false };
  }

  return { redirected: Boolean(data?.url) };
}

export async function signInWithMagicLink(
  email: string,
  nextPath = defaultAuthNextPath(),
): Promise<{ error?: string }> {
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: {
      emailRedirectTo: authRedirectTo(nextPath),
    },
  });
  if (error) {
    return { error: error.message ?? 'Could not send login link' };
  }
  return {};
}
