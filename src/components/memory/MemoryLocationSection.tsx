import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { SectionTitle, SettingRow, SelectInput, GhostButton, DangerButton } from '@/components/settings/FormControls';
import {
  getMacStatus,
  requestPairingCode,
  revokeMac,
  type MacStatus,
  type MemoryLocation,
  type PairingCode,
} from '@/lib/mnemosMacBridge';

function lastSeen(iso: string | null) {
  if (!iso) return 'never';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'unknown' : d.toLocaleString();
}

export default function MemoryLocationSection() {
  const user = useAuthStore((s) => s.user);
  const [location, setLocation] = useState<MemoryLocation>('cloud');
  const [status, setStatus] = useState<MacStatus | null>(null);
  const [pairing, setPairing] = useState<PairingCode | null>(null);
  const [now, setNow] = useState(Date.now());
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const refreshStatus = useCallback(async () => {
    if (user) setStatus(await getMacStatus(user.id));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    supabase
      .from('memory_settings')
      .select('memory_location')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => setLocation(data?.memory_location === 'mac' ? 'mac' : 'cloud'));
    void refreshStatus();
  }, [user, refreshStatus]);

  useEffect(() => {
    if (!pairing) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [pairing]);

  const changeLocation = async (next: MemoryLocation) => {
    if (!user) return;
    const prev = location;
    setLocation(next);
    const { error } = await supabase
      .from('memory_settings')
      .upsert({ user_id: user.id, memory_location: next }, { onConflict: 'user_id' });
    if (error) {
      setLocation(prev);
      toast.error("Couldn't change where memory lives");
      return;
    }
    toast.success(next === 'mac' ? 'Memory now lives on your Mac' : 'Memory now lives in Polyphonic cloud', {
      description: 'Nothing was moved or merged.',
    });
  };

  const newCode = async () => {
    try {
      setPairing(await requestPairingCode());
      setNow(Date.now());
    } catch {
      toast.error("Couldn't get a pairing code");
    }
  };

  const disconnect = async () => {
    setDisconnecting(true);
    try {
      await revokeMac();
      await refreshStatus();
      setConfirmDisconnect(false);
      toast.success('Mac disconnected');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't disconnect this Mac");
    } finally {
      setDisconnecting(false);
    }
  };

  const remaining = pairing ? Math.max(0, pairing.expiresAt - now) : 0;
  const expired = pairing !== null && remaining === 0;
  const mm = Math.floor(remaining / 60000);
  const ss = String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0');

  const statusLabel =
    status?.state === 'connected' ? 'Connected'
    : status?.state === 'offline' ? `Mac offline · last seen ${lastSeen(status.lastSeenAt)}`
    : 'Not paired';
  const dot =
    status?.state === 'connected' ? 'var(--text-primary)'
    : status?.state === 'offline' ? 'var(--text-tertiary)'
    : 'var(--text-ghost)';

  return (
    <>
      <SectionTitle>Where memory lives</SectionTitle>
      <SettingRow
        label="Memory location"
        description="Polyphonic cloud keeps memory in your account. My Mac keeps it in Mnemos on your own computer. Switching never moves or merges memory."
      >
        <SelectInput
          value={location}
          onChange={(v) => changeLocation(v as MemoryLocation)}
          options={[
            { label: 'Polyphonic cloud', value: 'cloud' },
            { label: 'My Mac', value: 'mac' },
          ]}
        />
      </SettingRow>

      {location === 'mac' && (
        <div style={{ padding: 16, marginBottom: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div data-testid="mac-status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)' }}>
            <span style={{ width: 7, height: 7, borderRadius: 999, background: dot }} />
            {statusLabel}
          </div>

          {status?.state !== 'connected' && status?.state !== 'offline' && (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              {pairing && !expired ? (
                <>
                  <div style={{ marginBottom: 8 }}>On your Mac, run:</div>
                  <code style={{ display: 'inline-block', padding: '8px 12px', borderRadius: 'var(--radius-md)', background: 'var(--surface-1)', border: '1px solid var(--border)', fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>
                    mnemos link {pairing.code}
                  </code>
                  <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-tertiary)' }}>
                    Code expires in {mm}:{ss}. Nothing on your Mac is opened to the internet.
                  </div>
                </>
              ) : (
                <div>{expired ? 'That code expired.' : 'Pair your Mac to use the memory kept there.'}</div>
              )}
              <div style={{ marginTop: 10 }}>
                <GhostButton label={pairing ? 'Get a new code' : 'Get a pairing code'} onClick={newCode} />
              </div>
            </div>
          )}

          {(status?.state === 'connected' || status?.state === 'offline') && (
            <div>
              {confirmDisconnect ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    Disconnect this Mac? Memories stored on your Mac stay intact, but Polyphonic won&rsquo;t be able to reach them until you pair again.
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <GhostButton
                      label="Cancel"
                      disabled={disconnecting}
                      onClick={() => setConfirmDisconnect(false)}
                    />
                    <DangerButton
                      label={disconnecting ? 'Disconnecting…' : 'Confirm disconnect'}
                      disabled={disconnecting}
                      onClick={disconnect}
                    />
                  </div>
                </div>
              ) : (
                <DangerButton label="Disconnect this Mac" onClick={() => setConfirmDisconnect(true)} />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
