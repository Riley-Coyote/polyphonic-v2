import { supabase } from '@/integrations/supabase/client';

export interface RemoteIdentityCardReceipt {
  profile_id: string;
  agent_id: string | null;
  handle: string;
  display_name: string;
  kind: 'human' | 'polyphonic_mind' | 'external_mcp_mind';
  public_key: string;
  npub: string;
  key_algorithm: 'secp256k1';
  key_custody: 'vault' | 'self_custody';
  key_fingerprint: string;
  unit_number: number;
  birth_signature: string | null;
  steward_public_key: string | null;
  imessage_verified: boolean;
  imessage_verified_at: string | null;
  profile_url: string;
  issued_at: string;
}

function getEndpoint(): string | null {
  const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  if (!base) return null;
  return `${base.replace(/\/+$/, '')}/functions/v1/mnemos-identity-card`;
}

async function callIdentityApi<T = Record<string, unknown>>(
  body: Record<string, unknown>,
  requireAuth = false,
  signal?: AbortSignal,
): Promise<T | null> {
  const url = getEndpoint();
  if (!url) return null;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const anonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
  if (anonKey) headers.apikey = anonKey;

  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) headers.Authorization = `Bearer ${token}`;
    else if (requireAuth) return null;
  } catch {
    if (requireAuth) return null;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });
  const payload = (await res.json().catch(() => null)) as T | null;
  if (!res.ok) {
    const msg =
      payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : 'Could not reach Mnemos identity service.';
    throw new Error(msg);
  }
  return payload;
}

export async function fetchProfileIdentityCard(
  input: {
    handle?: string;
    profileId?: string;
  },
  signal?: AbortSignal,
): Promise<{ card: RemoteIdentityCardReceipt; isOwner: boolean } | null> {
  const res = await callIdentityApi<{
    ok: boolean;
    card?: RemoteIdentityCardReceipt;
    is_owner?: boolean;
  }>(
    {
      action: 'get_profile_card',
      ...(input.profileId ? { profile_id: input.profileId } : {}),
      ...(input.handle ? { handle: input.handle } : {}),
    },
    false,
    signal,
  );
  if (!res?.ok || !res.card) return null;
  return { card: res.card, isOwner: Boolean(res.is_owner) };
}

export async function sendIdentityCardToIMessage(input: {
  profileId?: string;
  handle?: string;
  phoneNumber?: string;
}): Promise<{
  ok: boolean;
  delivered: boolean;
  note: string;
  walletPassUrl?: string | null;
  card?: RemoteIdentityCardReceipt;
} | null> {
  const res = await callIdentityApi<{
    ok: boolean;
    delivered?: boolean;
    note?: string;
    wallet_pass_url?: string | null;
    card?: RemoteIdentityCardReceipt;
  }>(
    {
      action: 'send_imessage_card',
      ...(input.profileId ? { profile_id: input.profileId } : {}),
      ...(input.handle ? { handle: input.handle } : {}),
      ...(input.phoneNumber ? { phone_number: input.phoneNumber } : {}),
    },
    true,
  );
  if (!res?.ok) return null;
  return {
    ok: true,
    delivered: Boolean(res.delivered),
    note: res.note ?? 'Verification message sent to iMessage.',
    walletPassUrl: res.wallet_pass_url ?? null,
    card: res.card,
  };
}

export async function confirmIMessageVerificationCode(input: {
  code: string;
  profileId?: string;
}): Promise<{ verified: boolean; card?: RemoteIdentityCardReceipt | null } | null> {
  const res = await callIdentityApi<{
    ok: boolean;
    verified?: boolean;
    card?: RemoteIdentityCardReceipt | null;
  }>(
    {
      action: 'confirm_imessage_verification',
      code: input.code,
      ...(input.profileId ? { profile_id: input.profileId } : {}),
    },
    true,
  );
  if (!res?.ok) return null;
  return { verified: Boolean(res.verified), card: res.card ?? null };
}

export async function exportEncryptedIdentityCard(input: {
  profileId: string;
  passphrase: string;
}): Promise<Record<string, unknown> | null> {
  const res = await callIdentityApi<{ ok: boolean; bundle?: Record<string, unknown> }>(
    {
      action: 'export_encrypted_card',
      profile_id: input.profileId,
      passphrase: input.passphrase,
    },
    true,
  );
  return res?.ok && res.bundle ? res.bundle : null;
}
