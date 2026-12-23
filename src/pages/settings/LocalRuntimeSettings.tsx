import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { toast } from '@/hooks/use-toast';
import { Section } from '@/components/settings/Section';
import { CodeBlock, PairCodeDisplay } from '@/components/settings/CodeBlock';
import { DeviceRow } from '@/components/settings/DeviceRow';
import { ConfirmDialog, GhostButton } from '@/components/settings/FormControls';
import {
  SettingsPage,
  AgentDot,
} from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import '@/styles/shell-secondary.css';

interface Device {
  id: string;
  name: string;
  platform: string | null;
  status: 'online' | 'offline' | 'revoked';
  last_seen_at: string | null;
  bridge_version: string | null;
  is_default: boolean;
  connected?: boolean;
}

interface PairingCodeResponse {
  code: string;
  expires_at: string;
}

const INSTALL_CMD = 'curl -fsSL https://get.polyphonic.dev/bridge | sh';

function fmtSeen(ts: string | null) {
  if (!ts) return 'never';
  const diff = Date.now() - new Date(ts).getTime();
  const m = Math.floor(diff / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export default function LocalRuntimeSettings() {
  const user = useAuthStore((s) => s.user);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [pairExpiresAt, setPairExpiresAt] = useState<number | null>(null);
  const [issuingCode, setIssuingCode] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [menuDeviceId, setMenuDeviceId] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<Device | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  const time = useClock();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';

  const loadDevices = useCallback(async () => {
    const { data, error } = await supabase
      .from('openclaw_devices')
      .select(
        'id, name, platform, status, last_seen_at, bridge_version, is_default',
      )
      .order('created_at', { ascending: false });
    if (error) {
      setLoadError(error.message || 'Could not load paired devices.');
      setLoading(false);
      return;
    }
    const rows = (data ?? []) as Device[];
    const withConnected = rows.map((d) => ({
      ...d,
      connected:
        d.status === 'online' &&
        !!d.last_seen_at &&
        Date.now() - new Date(d.last_seen_at).getTime() < 90_000,
    }));
    setLoadError(null);
    setDevices(withConnected);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadDevices();
    const t = setInterval(() => void loadDevices(), 8000);
    return () => clearInterval(t);
  }, [user, loadDevices]);

  useEffect(() => {
    if (!pairExpiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pairExpiresAt]);

  useEffect(() => {
    if (pairExpiresAt && now > pairExpiresAt) {
      setPairCode(null);
      setPairExpiresAt(null);
    }
  }, [now, pairExpiresAt]);

  const issuePairingCode = async () => {
    setIssuingCode(true);
    try {
      const { data, error } = await supabase.functions.invoke<PairingCodeResponse>(
        'openclaw-pair',
        { body: { action: 'issue' } },
      );
      if (error) throw error;
      if (!data) throw new Error('Pairing response was empty.');
      setNow(Date.now());
      setPairCode(data.code);
      setPairExpiresAt(new Date(data.expires_at).getTime());
      toast({
        title: 'Pairing code ready',
        description: 'Enter it in Polyphonic Bridge within 15 minutes.',
      });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      toast({
        title: 'Could not issue code',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setIssuingCode(false);
    }
  };

  const handleSetDefault = async (device: Device) => {
    if (!user) return;
    setMutatingId(device.id);
    setMenuDeviceId(null);
    try {
      const { error: clearErr } = await supabase
        .from('openclaw_devices')
        .update({ is_default: false })
        .eq('user_id', user.id)
        .neq('id', device.id);
      if (clearErr) throw clearErr;
      const { error: setErr } = await supabase
        .from('openclaw_devices')
        .update({ is_default: true })
        .eq('id', device.id);
      if (setErr) throw setErr;
      toast({ title: `${device.name} set as default` });
      await loadDevices();
    } catch (err) {
      toast({
        title: 'Could not update default device',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setMutatingId(null);
    }
  };

  const handleRevoke = async (device: Device) => {
    setConfirmRevoke(null);
    setMenuDeviceId(null);
    setMutatingId(device.id);
    try {
      const { error } = await supabase
        .from('openclaw_devices')
        .update({
          status: 'revoked',
          is_default: false,
          revoked_at: new Date().toISOString(),
        })
        .eq('id', device.id);
      if (error) throw error;
      toast({
        title: `${device.name} revoked`,
        description: 'Its bridge token has been invalidated immediately.',
      });
      await loadDevices();
    } catch (err) {
      toast({
        title: 'Could not revoke device',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setMutatingId(null);
    }
  };

  const onlineCount = devices.filter((d) => d.connected).length;

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> luca
            </span>
            <span>
              settings · <span className="v">local runtime</span>
            </span>
            <span>
              {devices.length} device{devices.length === 1 ? '' : 's'}
            </span>
          </>
        ),
        right: (
          <>
            <span>{onlineCount} online</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className="poly-sec poly-sec--runtime">
      <div className="set-head">
        <div className="set-head-eye">
          <span className="num">§ 09 / 07</span>
          <span>·</span>
          <span className="v">OpenClaw bridge</span>
        </div>
        <h1 className="set-head-title">Local runtime</h1>
        <p className="set-head-sub">
          Run agents on your own machine. Install the Polyphonic Bridge, pair
          this device, and see all connected runtimes at a glance.
        </p>
      </div>

      <div className="set-body">
        <Section
          number="01"
          name="Install"
          title="Polyphonic Bridge"
          desc="One command installs the bridge daemon on macOS, Linux, and WSL. The bridge runs in the background and connects this workspace to your local models and tools."
        >
          <div className="poly-sec-code">
            <CodeBlock code={INSTALL_CMD} prompt="$" />
          </div>
          <p
            className={isDesktopShell ? 'poly-sec-caption' : undefined}
            style={
              isDesktopShell
                ? undefined
                : {
                    margin: 0,
                    fontFamily: 'var(--font-sans)',
                    fontSize: 12,
                    color: 'var(--text-tertiary)',
                    letterSpacing: 'var(--track-body-tight)',
                    lineHeight: 1.5,
                  }
            }
          >
            Once installed, return here and use the pairing code below to
            authorize this workspace.
          </p>
        </Section>

        <Section
          number="02"
          name="Pair"
          title="Pair this device"
          desc="Enter this code in your bridge terminal to authorize. Codes expire in fifteen minutes for security."
        >
          <div className="poly-sec-pair">
            <PairCodeDisplay
              code={pairCode}
              expiresAt={pairExpiresAt}
              now={now}
              issuing={issuingCode}
              onIssue={issuePairingCode}
            />
          </div>
        </Section>

        <Section
          number="03"
          name={`Devices · ${devices.length} paired`}
          title="Connected runtimes"
          desc="All devices currently authorized to run agents on your behalf. Revoke at any time to immediately invalidate."
        >
          {loadError ? (
            <div
              role="alert"
              className={isDesktopShell ? 'poly-sec-alert' : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '14px 16px',
                borderRadius: 'var(--radius-md)',
                background: 'color-mix(in srgb, var(--red-accent, hsl(0 65% 55%)) 10%, transparent)',
                color: 'var(--red-accent, hsl(0 65% 55%))',
                fontSize: 13,
                marginBottom: devices.length > 0 ? 12 : 0,
              }}
            >
              <span>Could not load paired devices: {loadError}</span>
              <GhostButton
                label="Retry"
                onClick={() => {
                  setLoading(true);
                  setLoadError(null);
                  void loadDevices();
                }}
              />
            </div>
          ) : null}

          {loading && devices.length === 0 ? (
            <div
              className={isDesktopShell ? 'poly-sec-empty' : undefined}
              style={
                isDesktopShell
                  ? undefined
                  : {
                      padding: 32,
                      textAlign: 'center',
                      color: 'var(--text-tertiary)',
                      fontSize: 13,
                      fontFamily: 'var(--font-sans)',
                    }
              }
            >
              Loading devices…
            </div>
          ) : !loadError && devices.length === 0 ? (
            <div
              className={isDesktopShell ? 'poly-sec-empty' : undefined}
              style={
                isDesktopShell
                  ? undefined
                  : {
                      padding: 32,
                      textAlign: 'center',
                      color: 'var(--text-tertiary)',
                      fontSize: 13,
                      fontFamily: 'var(--font-sans)',
                      letterSpacing: 'var(--track-body-tight)',
                      background: 'var(--surface-1)',
                      border: '1px solid var(--border-faint)',
                      borderRadius: 'var(--radius-md)',
                    }
              }
            >
              No devices paired yet. Install the bridge above and pair your
              first device.
            </div>
          ) : devices.length > 0 ? (
            <div
              className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--rows poly-sec-devices' : undefined}
              style={isDesktopShell ? undefined : { margin: '0 -16px' }}
            >
              {devices.map((d) => {
                const canAct = d.status !== 'revoked';
                const menuOpen = menuDeviceId === d.id;
                return (
                  <div key={d.id}>
                    <DeviceRow
                      name={d.name}
                      platform={d.platform}
                      lastSeen={fmtSeen(d.last_seen_at)}
                      status={d.connected ? 'online' : d.status}
                      version={d.bridge_version}
                      isDefault={d.is_default}
                      actionLabel={`Options for ${d.name}`}
                      onAction={
                        canAct
                          ? () => setMenuDeviceId((cur) => (cur === d.id ? null : d.id))
                          : undefined
                      }
                    />
                    {menuOpen && canAct ? (
                      <div
                        role="region"
                        aria-label={`Actions for ${d.name}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'flex-end',
                          gap: 8,
                          padding: '8px 16px 12px',
                        }}
                      >
                        {!d.is_default ? (
                          <button
                            type="button"
                            className="set-btn compact"
                            disabled={mutatingId === d.id}
                            onClick={() => void handleSetDefault(d)}
                          >
                            Set as default
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="set-btn compact danger"
                          disabled={mutatingId === d.id}
                          onClick={() => setConfirmRevoke(d)}
                        >
                          Revoke device
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </Section>
      </div>
      </div>

      {confirmRevoke ? (
        <ConfirmDialog
          title={`Revoke ${confirmRevoke.name}?`}
          message="This immediately invalidates this device's bridge token. You can pair it again later with a fresh pairing code."
          confirmLabel="Revoke device"
          onConfirm={() => void handleRevoke(confirmRevoke)}
          onCancel={() => setConfirmRevoke(null)}
        />
      ) : null}
    </SettingsPage>
  );
}
