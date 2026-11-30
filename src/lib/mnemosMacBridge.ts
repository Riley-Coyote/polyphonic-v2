/**
 * Mnemos "My Mac" bridge — the ONE place the app talks to the Polyphonic
 * connector (connect.polyphonic.chat) about Mac pairing.
 *
 * PLACEHOLDER: pairing / status / revoke routes on the connector are not
 * live yet. Each call below is a stand-in with the final signature; swap the
 * body for the real route when it ships. Connector OAuth tokens are held
 * server-side (public.mnemos_connector_tokens), never in the browser.
 */
import { supabase } from '@/integrations/supabase/client';

export type MemoryLocation = 'cloud' | 'mac';
export type MacStatus =
  | { state: 'not_paired' }
  | { state: 'connected'; deviceName: string | null; lastSeenAt: string | null }
  | { state: 'offline'; deviceName: string | null; lastSeenAt: string | null };

export interface PairingCode {
  code: string;
  expiresAt: number; // epoch ms
}

export const PAIRING_TTL_MS = 10 * 60 * 1000;

/** PLACEHOLDER for POST connector /mac/pair. */
export async function requestPairingCode(): Promise<PairingCode> {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return { code: `${raw.slice(0, 4)}-${raw.slice(4)}`, expiresAt: Date.now() + PAIRING_TTL_MS };
}

/** PLACEHOLDER for GET connector /mac/status. Reads the server-kept pairing row. */
export async function getMacStatus(userId: string): Promise<MacStatus> {
  const { data } = await supabase
    .from('mnemos_mac_pairings')
    .select('status, device_name, last_seen_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (!data || data.status === 'not_paired') return { state: 'not_paired' };
  return {
    state: data.status === 'connected' ? 'connected' : 'offline',
    deviceName: data.device_name,
    lastSeenAt: data.last_seen_at,
  };
}

/** PLACEHOLDER for POST connector /mac/revoke. */
export async function revokeMac(): Promise<void> {
  throw new Error('Disconnecting is not available yet — the connector route is still being built.');
}

export function macStatusSentence(status: MacStatus | null): string | null {
  if (!status || status.state === 'connected') return null;
  if (status.state === 'not_paired') return "Your memory is set to live on your Mac, but no Mac is paired yet. Luca won't remember past conversations until you pair one.";
  return "Your memory is on your Mac, which is offline right now. Luca won't remember past conversations until it's back.";
}
