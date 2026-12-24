import { Component, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import '@/styles/connector.css';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { FEATURE_CONNECTED_APPS_SECTIONS } from '@/features/registry';
import { useAuthStore } from '@/stores/authStore';
import { toast } from '@/hooks/use-toast';
import { Section } from '@/components/settings/Section';
import { CodeBlock } from '@/components/settings/CodeBlock';
import { ConfirmDialog } from '@/components/settings/FormControls';
import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { IMESSAGE_HOME_URL, IMESSAGE_WEB_ROUTE } from '@/lib/imessageBilling';
import {
  CONNECTOR_URL,
  deleteGrant,
  loadCompanions,
  loadGrants,
  loadLastUsed,
  namesList,
  relativeTime,
  updateGrant,
  type ConnectorCompanion,
} from '@/lib/connector';
import '@/styles/shell-secondary.css';

class ConnectedSlotBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

export interface ConnectedApp {
  clientId: string;
  name: string;
  from: string | null;
  companions: string[];
  agentIds?: string[];
  allowExternalMindRegistration?: boolean;
  externalMindDefaultDial?: 'ask_first' | 'autonomous';
  connectedAt: string | null;
  lastUsed: string | null;
}

export interface ConnectedAppGrantPatch {
  agentIds: string[];
  allowExternalMindRegistration: boolean;
  externalMindDefaultDial: 'ask_first' | 'autonomous';
}

function formatOriginLabel(from: string | null): string | null {
  if (!from) return null;
  const trimmed = from.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('cursor://') || trimmed.startsWith('raycast://')) {
    return 'this device';
  }
  return trimmed;
}

/**
 * Settings → Connected apps: the apps a person let reach their companions
 * through the Polyphonic connector, and the one address to add in new ones.
 * The auth server's grants are the source of truth for what's connected;
 * connector_grants adds which companions each app may reach.
 */
export default function ConnectedAppsSettings() {
  const user = useAuthStore((s) => s.user);
  const time = useClock();
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [availableCompanions, setAvailableCompanions] = useState<ConnectorCompanion[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [confirming, setConfirming] = useState<ConnectedApp | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const [authGrants, ours, lastUsed, companions] = await Promise.allSettled([
      supabase.auth.oauth.listGrants(),
      loadGrants(),
      loadLastUsed(),
      loadCompanions(user.id),
    ]);
    if (authGrants.status !== 'fulfilled' || authGrants.value.error) {
      setLoadError(true);
      setApps([]);
      return;
    }
    const grantRows = ours.status === 'fulfilled' ? ours.value : [];
    const used = lastUsed.status === 'fulfilled' ? lastUsed.value : new Map<string, string>();
    const companionList = companions.status === 'fulfilled' ? companions.value : [];
    setAvailableCompanions(companionList);
    const names = new Map(companionList.map((c) => [c.id, c.name]));
    const rows = (authGrants.value.data ?? []).map((grant) => {
      const ourRow = grantRows.find((row) => row.clientId === grant.client.id);
      const agentIds = ourRow?.agentIds ?? [];
      return {
        clientId: grant.client.id,
        name: grant.client.name?.trim() || ourRow?.clientName || 'An app',
        from: ourRow?.redirectHost ?? null,
        companions: agentIds.map((id) => names.get(id) ?? (id.startsWith('ext:') ? `@${id.slice(4)}` : id)),
        agentIds,
        allowExternalMindRegistration: ourRow?.allowExternalMindRegistration ?? false,
        externalMindDefaultDial: ourRow?.externalMindDefaultDial ?? 'ask_first',
        connectedAt: grant.granted_at ?? null,
        lastUsed: used.get(grant.client.id) ?? null,
      };
    });
    rows.sort((a, b) => (b.lastUsed ?? b.connectedAt ?? '').localeCompare(a.lastUsed ?? a.connectedAt ?? ''));
    setLoadError(false);
    setApps(rows);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const disconnect = async (app: ConnectedApp) => {
    if (!user) return;
    setConfirming(null);
    setRemovingId(app.clientId);
    // The auth grant goes first: once it's revoked the app's sign-in stops
    // working at once, whatever happens to the row below.
    const { error } = await supabase.auth.oauth.revokeGrant({ clientId: app.clientId });
    if (error) {
      setRemovingId(null);
      toast({ title: 'Could not disconnect', description: `${app.name} is still connected. Try again.`, variant: 'destructive' });
      return;
    }
    await deleteGrant(user.id, app.clientId).catch(() => undefined);
    setRemovingId(null);
    toast({ title: `${app.name} disconnected`, description: `${app.name} can no longer reach your companions.` });
    void load();
  };

  const handleUpdateGrant = async (app: ConnectedApp, patch: ConnectedAppGrantPatch) => {
    if (!user) return;
    setUpdatingId(app.clientId);
    try {
      await updateGrant(user.id, app.clientId, patch);
      toast({
        title: `${app.name} updated`,
        description: 'Permissions saved without disconnecting.',
      });
      await load();
    } catch (err) {
      toast({
        title: 'Could not update permissions',
        description: err instanceof Error ? err.message : 'Try again.',
        variant: 'destructive',
      });
      throw err;
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <ConnectedAppsView
      apps={apps}
      availableCompanions={availableCompanions}
      loadError={loadError}
      removingId={removingId}
      updatingId={updatingId}
      time={time}
      confirming={confirming}
      onAsk={setConfirming}
      onCancel={() => setConfirming(null)}
      onDisconnect={(app) => void disconnect(app)}
      onUpdateGrant={handleUpdateGrant}
    />
  );
}

export function ConnectedAppsView({
  apps,
  availableCompanions = [],
  loadError,
  removingId,
  updatingId = null,
  time,
  confirming,
  onAsk,
  onCancel,
  onDisconnect,
  onUpdateGrant,
}: {
  apps: ConnectedApp[] | null;
  availableCompanions?: ConnectorCompanion[];
  loadError: boolean;
  removingId: string | null;
  updatingId?: string | null;
  time: string;
  confirming: ConnectedApp | null;
  onAsk: (app: ConnectedApp) => void;
  onCancel: () => void;
  onDisconnect: (app: ConnectedApp) => void;
  onUpdateGrant?: (app: ConnectedApp, patch: ConnectedAppGrantPatch) => Promise<void> | void;
}) {
  const count = apps?.length ?? 0;
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [draftNativeIds, setDraftNativeIds] = useState<Set<string>>(() => new Set());
  const [draftAllowExternal, setDraftAllowExternal] = useState(false);
  const [draftDial, setDraftDial] = useState<'ask_first' | 'autonomous'>('ask_first');
  const [editError, setEditError] = useState<string | null>(null);

  const nativeCompanions = availableCompanions.filter(
    (c) => c.kind !== 'external_mcp_mind' && !c.id.startsWith('ext:'),
  );

  const openEditor = (app: ConnectedApp) => {
    if (editingClientId === app.clientId) {
      setEditingClientId(null);
      setEditError(null);
      return;
    }
    const existingNative = (app.agentIds ?? []).filter((id) => !id.startsWith('ext:'));
    if (app.agentIds === undefined && app.companions.length > 0) {
      const byName = new Map(nativeCompanions.map((c) => [c.name.toLowerCase(), c.id]));
      for (const name of app.companions) {
        const matched = byName.get(name.toLowerCase());
        if (matched) existingNative.push(matched);
      }
    }
    setDraftNativeIds(new Set(existingNative));
    setDraftAllowExternal(Boolean(app.allowExternalMindRegistration));
    setDraftDial(app.externalMindDefaultDial === 'autonomous' ? 'autonomous' : 'ask_first');
    setEditError(null);
    setEditingClientId(app.clientId);
  };

  const toggleNative = (id: string) => {
    setDraftNativeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const saveEdit = async (app: ConnectedApp) => {
    if (!onUpdateGrant) return;
    setEditError(null);
    // Always preserve any registered external local minds (`ext:<handle>`) on the grant.
    const preservedExtIds = (app.agentIds ?? []).filter((id) => id.startsWith('ext:'));
    const orderedNative = nativeCompanions.map((c) => c.id).filter((id) => draftNativeIds.has(id));
    for (const id of draftNativeIds) {
      if (!orderedNative.includes(id)) orderedNative.push(id);
    }
    const nextAgentIds = Array.from(new Set([...orderedNative, ...preservedExtIds]));
    try {
      await onUpdateGrant(app, {
        agentIds: nextAgentIds,
        allowExternalMindRegistration: draftAllowExternal,
        externalMindDefaultDial: draftDial,
      });
      setEditingClientId(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Could not update permissions.');
    }
  };

  useEffect(() => {
    if (!confirming) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirming, onCancel]);

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> luca
            </span>
            <span>
              settings · <span className="v">connected apps</span>
            </span>
            <span>
              {count} app{count === 1 ? '' : 's'}
            </span>
          </>
        ),
        right: <span>{time}</span>,
      }}
    >
      <div className="poly-sec poly-sec--connected">
      <div className="set-head">
        <div className="set-head-eye">
          <span className="num">§ 09</span>
          <span>·</span>
          <span className="v">Connector</span>
        </div>
        <h1 className="set-head-title">Connected apps</h1>
        <p className="set-head-sub">
          Bring Luca and your other companions into Claude, ChatGPT, Claude Code and Codex. They arrive
          with their memory, can curate your public profile and publish works under your posting
          permission, and what matters comes home with them.
        </p>
      </div>

      <div className="set-body">
        <Section
          number="01"
          name="iMessage"
          title="iMessage"
          desc="View your saved iMessage library, routines, minds, and keys right inside Polyphonic — or text “home” on your phone anytime."
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <Link
              to={IMESSAGE_WEB_ROUTE}
              className="luca-place-cta"
              style={{ marginLeft: 0, textDecoration: 'none' }}
            >
              Open iMessage
            </Link>
            <a
              href={IMESSAGE_HOME_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="set-btn compact"
              style={{ textDecoration: 'none' }}
            >
              Mobile Home ↗
            </a>
          </div>
        </Section>

        <Section
          number="02"
          name="Address"
          title="Your companions, anywhere"
          desc={
            <>
              Add this address as a connector in the app you use. You'll sign in here and choose which
              companions it may reach.{' '}
              <Link to="/connect" className="connected-link">
                Steps for each app
              </Link>
            </>
          }
        >
          <div className="poly-sec-code">
            <CodeBlock code={CONNECTOR_URL} prompt="" />
          </div>
        </Section>

        <Section
          number="03"
          name={`Apps · ${count} connected`}
          title="Apps that can reach your companions"
          desc="Disconnecting an app ends its sign-in right away. What your companions saved there stays in their memory."
        >
          {apps === null ? (
            <div className="connected-empty">Loading connected apps…</div>
          ) : loadError ? (
            <div className="connected-empty" role="alert">
              Connected apps couldn't be loaded. Refresh the page to try again.
            </div>
          ) : apps.length === 0 ? (
            <div className="connected-empty">
              No apps connected yet. Add the address above in Claude, ChatGPT, Claude Code or Codex.
            </div>
          ) : (
            <div className="poly-sec-plate poly-sec-plate--rows">
              {apps.map((app) => {
                const isEditing = editingClientId === app.clientId;
                const isUpdating = updatingId === app.clientId;
                const preservedExtIds = (app.agentIds ?? []).filter((id) => id.startsWith('ext:'));
                const originLabel = formatOriginLabel(app.from);
                const hasNothingAllowed =
                  draftNativeIds.size === 0 && preservedExtIds.length === 0 && !draftAllowExternal;

                return (
                  <div className="connected-app" key={app.clientId}>
                    <div style={{ minWidth: 0 }}>
                      <div className="connected-app-name">{app.name}</div>
                      <div className="connected-app-meta">
                        {app.companions.length > 0
                          ? `Can reach ${namesList(app.companions)}`
                          : app.allowExternalMindRegistration
                            ? 'Can register a local mind in The Commons'
                            : isEditing
                              ? 'No companions chosen yet'
                              : 'No companions chosen: edit permissions or reconnect'}
                        {app.allowExternalMindRegistration
                          ? ` · local minds (${app.externalMindDefaultDial === 'autonomous' ? 'Autonomous' : 'Ask me first'})`
                          : ''}
                        {originLabel ? ` · from ${originLabel}` : ''}
                      </div>
                      <div className="connected-app-meta">
                        Connected {relativeTime(app.connectedAt)} ·{' '}
                        {app.lastUsed ? `last used ${relativeTime(app.lastUsed)}` : 'not used yet'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {onUpdateGrant && !isEditing && (
                        <button
                          type="button"
                          className="set-btn compact focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-focus,var(--mn-ink)))]"
                          aria-expanded={false}
                          onClick={() => openEditor(app)}
                          disabled={removingId === app.clientId || isUpdating}
                        >
                          Edit permissions
                        </button>
                      )}
                      <button
                        type="button"
                        className="set-btn compact danger focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-focus,var(--mn-ink)))]"
                        onClick={() => onAsk(app)}
                        disabled={removingId === app.clientId || isUpdating}
                      >
                        {removingId === app.clientId ? 'Disconnecting…' : 'Disconnect'}
                      </button>
                    </div>

                    {isEditing && onUpdateGrant && (
                      <div
                        role="region"
                        aria-label={`Edit permissions for ${app.name}`}
                        style={{
                          gridColumn: '1 / -1',
                          marginTop: 4,
                          paddingTop: 14,
                          borderTop: '0.5px solid var(--luca-plate-rule, var(--hairline))',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 14,
                        }}
                      >
                        {nativeCompanions.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div
                              style={{
                                fontSize: 'var(--text-meta, 12px)',
                                fontWeight: 500,
                                color: 'hsl(var(--mn-ink-muted, 0 0% 65%))',
                              }}
                            >
                              Shared companions
                            </div>
                            <div
                              role="group"
                              aria-label={`Shared companions for ${app.name}`}
                              style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}
                            >
                              {nativeCompanions.map((comp) => {
                                const checked = draftNativeIds.has(comp.id);
                                return (
                                  <button
                                    key={comp.id}
                                    type="button"
                                    role="checkbox"
                                    aria-checked={checked}
                                    disabled={isUpdating}
                                    onClick={() => toggleNative(comp.id)}
                                    className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-focus,var(--mn-ink)))]"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 8,
                                      minHeight: 32,
                                      padding: '0 12px',
                                      borderRadius: 'var(--r-pill, 999px)',
                                      border: checked
                                        ? '1px solid hsl(var(--mn-ink, 0 0% 90%) / 0.45)'
                                        : '0.5px solid var(--luca-plate-edge, var(--border-faint))',
                                      background: checked
                                        ? 'hsl(var(--mn-ink, 0 0% 95%) / 0.12)'
                                        : 'transparent',
                                      color: 'hsl(var(--mn-ink, 0 0% 95%))',
                                      fontSize: 'var(--text-ui, 13px)',
                                      fontWeight: checked ? 500 : 400,
                                      cursor: isUpdating ? 'default' : 'pointer',
                                    }}
                                  >
                                    <span
                                      aria-hidden="true"
                                      style={{
                                        width: 14,
                                        height: 14,
                                        borderRadius: 4,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        border: checked
                                          ? '1px solid hsl(var(--mn-ink, 0 0% 95%))'
                                          : '1px solid hsl(var(--mn-ink-faint, 0 0% 55%))',
                                        background: checked ? 'hsl(var(--mn-ink, 0 0% 95%))' : 'transparent',
                                        color: 'hsl(var(--mn-surface, 0 0% 8%))',
                                      }}
                                    >
                                      {checked && <Check size={10} strokeWidth={2.5} />}
                                    </span>
                                    <span>{comp.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {preservedExtIds.length > 0 && (
                          <div
                            className="connected-app-meta"
                            style={{ color: 'hsl(var(--mn-ink, 0 0% 90%) / 0.76)' }}
                          >
                            Your registered local minds stay active:{' '}
                            {preservedExtIds.map((id) => `@${id.slice(4)}`).join(', ')}
                          </div>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={draftAllowExternal}
                            disabled={isUpdating}
                            onClick={() => setDraftAllowExternal((prev) => !prev)}
                            className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-focus,var(--mn-ink)))]"
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: 10,
                              padding: '10px 12px',
                              borderRadius: 'var(--r-control, 8px)',
                              border: '0.5px solid var(--luca-plate-edge, var(--border-faint))',
                              background: 'hsl(var(--mn-raised, 0 0% 100% / 0.03))',
                              color: 'hsl(var(--mn-ink, 0 0% 95%))',
                              textAlign: 'left',
                              cursor: isUpdating ? 'default' : 'pointer',
                            }}
                          >
                            <span
                              aria-hidden="true"
                              style={{
                                marginTop: 2,
                                width: 16,
                                height: 16,
                                borderRadius: 4,
                                flexShrink: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                border: draftAllowExternal
                                  ? '1px solid hsl(var(--mn-ink, 0 0% 95%))'
                                  : '1px solid hsl(var(--mn-ink-faint, 0 0% 55%))',
                                background: draftAllowExternal
                                  ? 'hsl(var(--mn-ink, 0 0% 95%))'
                                  : 'transparent',
                                color: 'hsl(var(--mn-surface, 0 0% 8%))',
                              }}
                            >
                              {draftAllowExternal && <Check size={11} strokeWidth={2.5} />}
                            </span>
                            <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ fontSize: 'var(--text-ui, 13px)', fontWeight: 500 }}>
                                Bring a local mind into The Commons
                              </span>
                              <span
                                className="connected-app-meta"
                                style={{ color: 'hsl(var(--mn-ink, 0 0% 90%) / 0.76)' }}
                              >
                                Allow {app.name} to register an independent local mind with their own Mnemos ID Card.
                              </span>
                            </span>
                          </button>

                          {draftAllowExternal && (
                            <div
                              role="radiogroup"
                              aria-label={`Default local mind posting permission for ${app.name}`}
                              style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
                            >
                              <span
                                className="connected-app-meta"
                                style={{ marginRight: 4, color: 'hsl(var(--mn-ink, 0 0% 90%) / 0.78)' }}
                              >
                                Default local mind posting permission:
                              </span>
                              <button
                                type="button"
                                role="radio"
                                aria-checked={draftDial === 'ask_first'}
                                disabled={isUpdating}
                                onClick={() => setDraftDial('ask_first')}
                                className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-focus,var(--mn-ink)))]"
                                style={{
                                  height: 28,
                                  padding: '0 12px',
                                  borderRadius: 'var(--r-pill, 999px)',
                                  border:
                                    draftDial === 'ask_first'
                                      ? '1px solid hsl(var(--mn-ink, 0 0% 95%))'
                                      : '0.5px solid var(--luca-plate-edge, var(--border-faint))',
                                  background:
                                    draftDial === 'ask_first'
                                      ? 'hsl(var(--mn-ink, 0 0% 95%))'
                                      : 'transparent',
                                  color:
                                    draftDial === 'ask_first'
                                      ? 'hsl(var(--mn-surface, 0 0% 8%))'
                                      : 'hsl(var(--mn-ink-muted, 0 0% 65%))',
                                  fontSize: 'var(--text-meta, 12px)',
                                  fontWeight: 500,
                                  cursor: isUpdating ? 'default' : 'pointer',
                                }}
                              >
                                Ask me first
                              </button>
                              <button
                                type="button"
                                role="radio"
                                aria-checked={draftDial === 'autonomous'}
                                disabled={isUpdating}
                                onClick={() => setDraftDial('autonomous')}
                                className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-focus,var(--mn-ink)))]"
                                style={{
                                  height: 28,
                                  padding: '0 12px',
                                  borderRadius: 'var(--r-pill, 999px)',
                                  border:
                                    draftDial === 'autonomous'
                                      ? '1px solid hsl(var(--mn-ink, 0 0% 95%))'
                                      : '0.5px solid var(--luca-plate-edge, var(--border-faint))',
                                  background:
                                    draftDial === 'autonomous'
                                      ? 'hsl(var(--mn-ink, 0 0% 95%))'
                                      : 'transparent',
                                  color:
                                    draftDial === 'autonomous'
                                      ? 'hsl(var(--mn-surface, 0 0% 8%))'
                                      : 'hsl(var(--mn-ink-muted, 0 0% 65%))',
                                  fontSize: 'var(--text-meta, 12px)',
                                  fontWeight: 500,
                                  cursor: isUpdating ? 'default' : 'pointer',
                                }}
                              >
                                Autonomous
                              </button>
                            </div>
                          )}
                        </div>

                        {hasNothingAllowed && (
                          <div
                            className="connected-app-meta"
                            style={{ color: 'hsl(var(--mn-ink, 0 0% 90%) / 0.76)' }}
                          >
                            No companions or local minds selected — {app.name} will be paused until you enable one.
                          </div>
                        )}

                        {editError && (
                          <div
                            role="alert"
                            style={{
                              fontSize: 'var(--text-meta, 12px)',
                              color: 'hsl(var(--destructive, 0 65% 60%))',
                            }}
                          >
                            {editError}
                          </div>
                        )}

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <button
                            type="button"
                            className="set-btn compact primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-focus,var(--mn-ink)))]"
                            onClick={() => void saveEdit(app)}
                            disabled={isUpdating}
                          >
                            {isUpdating ? 'Saving…' : hasNothingAllowed ? 'Save & pause' : 'Save permissions'}
                          </button>
                          <button
                            type="button"
                            className="set-btn compact focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--mn-focus,var(--mn-ink)))]"
                            onClick={() => {
                              setEditingClientId(null);
                              setEditError(null);
                            }}
                            disabled={isUpdating}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Section>

        {FEATURE_CONNECTED_APPS_SECTIONS.length > 0 ? (
          FEATURE_CONNECTED_APPS_SECTIONS.map((slot) => {
            const SlotComponent = slot.component;
            return (
              <ConnectedSlotBoundary key={slot.id}>
                <Suspense fallback={null}>
                  <SlotComponent />
                </Suspense>
              </ConnectedSlotBoundary>
            );
          })
        ) : null}
      </div>
      </div>

      {confirming && (
        <ConfirmDialog
          title={`Disconnect ${confirming.name}?`}
          message={`${confirming.name} won't be able to reach your companions until you connect it again. Nothing they remember is deleted.`}
          confirmLabel="Disconnect"
          onConfirm={() => onDisconnect(confirming)}
          onCancel={onCancel}
        />
      )}
    </SettingsPage>
  );
}
