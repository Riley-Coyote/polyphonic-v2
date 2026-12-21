import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ChevronDown,
  KeyRound,
  MessageSquareText,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { AgentDot, SettingsPage } from '@/components/settings/SettingsPage';
import { Section } from '@/components/settings/Section';
import { ConfirmDialog } from '@/components/settings/FormControls';
import { useClock } from '@/components/settings/useClock';
import { IMESSAGE_WEB_ROUTE } from '@/lib/imessageBilling';
import { useAuthStore } from '@/stores/authStore';
import { toast } from '@/hooks/use-toast';
import { messagingChannelsApi } from './api';
import { ChannelPairDialog } from './ChannelPairDialog';
import {
  MESSAGING_PLATFORM_CATALOG,
  type ChannelMindOption,
  type MessagingChannelLink,
  type MessagingPlatform,
  type PendingPairCodeMeta,
  type PlatformDescriptor,
  type PlatformReadiness,
} from './types';
import '@/styles/shell-secondary.css';
import './channels.css';

const DEFAULT_MINDS: ChannelMindOption[] = [{ id: 'luca', name: 'Luca', role: 'Primary companion' }];

const PLATFORM_DISPLAY_NAMES: Record<MessagingPlatform, string> = {
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  whatsapp: 'WhatsApp',
};

function ChannelSwitch({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="poly-ch__switch"
      data-checked={checked ? 'true' : 'false'}
      onClick={onToggle}
    >
      <span className="poly-ch__switch-knob" aria-hidden="true" />
    </button>
  );
}

function statusLabel(status: MessagingChannelLink['status']): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'paused':
      return 'Paused';
    case 'pending_pair':
      return 'Pending';
    case 'revoked':
      return 'Revoked';
  }
}

/**
 * Lazy-loaded Everyday Messaging Channels Hub (`/channels`).
 * Registered strictly via `src/features/registry/slots/teamE.ts`.
 */
export default function ChannelsHubPage() {
  const user = useAuthStore((s) => s.user);
  const time = useClock();

  const [links, setLinks] = useState<MessagingChannelLink[] | null>(null);
  const [pendingCodes, setPendingCodes] = useState<PendingPairCodeMeta[]>([]);
  const [minds, setMinds] = useState<ChannelMindOption[]>(DEFAULT_MINDS);
  const [readiness, setReadiness] = useState<Partial<Record<MessagingPlatform, PlatformReadiness>>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyLinkId, setBusyLinkId] = useState<string | null>(null);
  const [pairingPlatform, setPairingPlatform] = useState<PlatformDescriptor | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<MessagingChannelLink | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (!user) {
      setLinks([]);
      setPendingCodes([]);
      setLoadError(null);
      return;
    }
    if (isRefresh) setRefreshing(true);
    try {
      const res = await messagingChannelsApi.listLinks();
      setLinks(Array.isArray(res?.links) ? res.links : []);
      setPendingCodes(Array.isArray(res?.pending_codes) ? res.pending_codes : []);
      setMinds(Array.isArray(res?.minds) && res.minds.length > 0 ? res.minds : DEFAULT_MINDS);
      if (res?.platforms) setReadiness(res.platforms);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load messaging channels');
      setLinks((prev) => prev ?? []);
    } finally {
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    void load(false);
  }, [load]);

  // Escape dismisses destructive disconnect confirmation modal
  useEffect(() => {
    if (!confirmRevoke) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmRevoke(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmRevoke]);

  const handleClosePairDialog = useCallback(() => {
    setPairingPlatform(null);
  }, []);

  const handlePairCodeGenerated = useCallback(() => {
    void load(false);
  }, [load]);

  const pendingCountByPlatform = useMemo(() => {
    const counts: Record<MessagingPlatform, number> = {
      telegram: 0,
      discord: 0,
      slack: 0,
      whatsapp: 0,
    };
    const now = Date.now();
    for (const code of pendingCodes) {
      if (Date.parse(code.expires_at) > now && counts[code.platform] !== undefined) {
        counts[code.platform] += 1;
      }
    }
    return counts;
  }, [pendingCodes]);

  const linksByPlatform = useMemo(() => {
    const grouped: Record<MessagingPlatform, MessagingChannelLink[]> = {
      telegram: [],
      discord: [],
      slack: [],
      whatsapp: [],
    };
    for (const link of links ?? []) {
      if (link.status !== 'revoked' && grouped[link.platform]) {
        grouped[link.platform].push(link);
      }
    }
    return grouped;
  }, [links]);

  const activeCount = useMemo(
    () => (links ?? []).filter((l) => l.status === 'active').length,
    [links],
  );

  const handleUpdateLink = async (
    link: MessagingChannelLink,
    patch: Partial<
      Pick<
        MessagingChannelLink,
        | 'agent_id'
        | 'dm_only'
        | 'allow_group_mentions'
        | 'proactive_delivery_enabled'
        | 'quiet_hours_respected'
      >
    >,
  ) => {
    setBusyLinkId(link.id);
    try {
      const res = await messagingChannelsApi.updateLink({
        link_id: link.id,
        ...patch,
      });
      setLinks((prev) =>
        (prev ?? []).map((item) => (item.id === link.id ? res.link : item)),
      );
    } catch (err) {
      toast({
        title: 'Could not save channel setting',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyLinkId(null);
    }
  };

  const handleTogglePause = async (link: MessagingChannelLink) => {
    setBusyLinkId(link.id);
    try {
      const res = link.status === 'paused'
        ? await messagingChannelsApi.resumeLink(link.id)
        : await messagingChannelsApi.pauseLink(link.id);
      setLinks((prev) =>
        (prev ?? []).map((item) => (item.id === link.id ? res.link : item)),
      );
      toast({
        title: res.link.status === 'paused' ? 'Channel paused' : 'Channel resumed',
        description:
          res.link.status === 'paused'
            ? 'Inbound messages will receive a quiet paused notice without waking your companion.'
            : 'Your companion can respond on this channel again.',
      });
    } catch (err) {
      toast({
        title: 'Could not update channel status',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyLinkId(null);
    }
  };

  const handleRevokeConfirmed = async () => {
    if (!confirmRevoke) return;
    const target = confirmRevoke;
    setConfirmRevoke(null);
    setBusyLinkId(target.id);
    try {
      await messagingChannelsApi.revokeLink(target.id);
      setLinks((prev) => (prev ?? []).filter((item) => item.id !== target.id));
      toast({
        title: 'Channel disconnected',
        description: 'This chat link has been revoked and any channel credentials were wiped.',
      });
    } catch (err) {
      toast({
        title: 'Could not disconnect channel',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyLinkId(null);
    }
  };

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> luca
            </span>
            <span>
              settings · <span className="v">messaging channels</span>
            </span>
            <span>
              {activeCount} active
            </span>
          </>
        ),
        right: <span>{time}</span>,
      }}
    >
      <div className="poly-sec poly-sec--wide poly-ch">
        <div className="set-head">
          <div className="set-head-eye">
            <span className="num">§ Channels</span>
            <span>·</span>
            <span className="v">Messaging bridges</span>
          </div>
          <h1 className="set-head-title">Messaging channels</h1>
          <p className="set-head-sub">
            Reach your companions from the messaging apps you already use. Every bridge stays
            single-agent scoped, paired with a 15-minute single-use code, and honors your quiet
            hours and Mac Memory Mode automatically.
          </p>
        </div>

        <div className="set-body">
          <Section
            number="01"
            name="Apple Messages"
            title="iMessage"
            desc="Manage your existing iMessage companion line, routines, saved library, and keys."
          >
            <div className="poly-ch__card poly-ch__card--imessage">
              <div className="poly-ch__card-head">
                <div className="poly-ch__card-title-group">
                  <div className="poly-ch__title-row">
                    <h3 className="poly-ch__platform-name">
                      <MessageSquareText
                        size={15}
                        style={{ display: 'inline', marginRight: 8, verticalAlign: '-2px' }}
                        aria-hidden="true"
                      />
                      iMessage
                    </h3>
                    <span className="poly-ch__badge" data-state="active">
                      <span className="poly-ch__dot" aria-hidden="true" />
                      Dedicated hub
                    </span>
                  </div>
                  <p className="poly-ch__tagline">
                    Full two-way continuity, media library, and daily drops over iMessage.
                  </p>
                </div>
                <div className="poly-ch__head-actions">
                  <Link to={IMESSAGE_WEB_ROUTE} className="poly-ch__btn poly-ch__btn--primary">
                    <span>Open iMessage hub</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </Section>

          <Section
            number="02"
            name={`Bridges · ${activeCount} active`}
            title="Telegram, Discord, Slack & WhatsApp"
            desc="Generate a 15-minute pairing code for any channel below. Unlinked senders never reach your memory or companions, and group channels hard-block external write tools."
          >
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
              <button
                type="button"
                className="poly-ch__btn"
                disabled={refreshing}
                onClick={() => void load(true)}
              >
                <RefreshCw size={13} aria-hidden="true" />
                <span>{refreshing ? 'Refreshing…' : 'Refresh status'}</span>
              </button>
            </div>

            {loadError ? (
              <div className="poly-ch__error" role="alert" style={{ marginBottom: 14 }}>
                {loadError}
              </div>
            ) : null}

            <div className="poly-ch__grid">
              {MESSAGING_PLATFORM_CATALOG.map((platform) => {
                const platformLinks = linksByPlatform[platform.id];
                const pendingCount = pendingCountByPlatform[platform.id];
                const hasActive = platformLinks.some((l) => l.status === 'active');
                const hasPaused = !hasActive && platformLinks.some((l) => l.status === 'paused');
                const platformReady = readiness[platform.id];

                return (
                  <article
                    key={platform.id}
                    className="poly-ch__card"
                    data-platform={platform.id}
                  >
                    <div className="poly-ch__card-head">
                      <div className="poly-ch__card-title-group">
                        <div className="poly-ch__title-row">
                          <h3 className="poly-ch__platform-name">{platform.name}</h3>
                          <span
                            className="poly-ch__badge"
                            data-state={hasActive ? 'active' : hasPaused ? 'paused' : 'idle'}
                          >
                            <span className="poly-ch__dot" aria-hidden="true" />
                            {hasActive
                              ? `${platformLinks.filter((l) => l.status === 'active').length} active`
                              : hasPaused
                                ? 'Paused'
                                : 'Not paired'}
                          </span>
                          {platformReady?.bot_handle ? (
                            <span className="poly-ch__link-meta">{platformReady.bot_handle}</span>
                          ) : null}
                          {pendingCount > 0 ? (
                            <span className="poly-ch__pending-note">
                              {pendingCount === 1
                                ? '1 pairing code waiting'
                                : `${pendingCount} pairing codes waiting`}
                            </span>
                          ) : null}
                        </div>
                        <p className="poly-ch__tagline">{platform.tagline}</p>
                      </div>

                      <div className="poly-ch__head-actions">
                        <button
                          type="button"
                          className="poly-ch__btn poly-ch__btn--primary"
                          onClick={() => setPairingPlatform(platform)}
                        >
                          <KeyRound size={13} aria-hidden="true" />
                          <span>{platformLinks.length > 0 ? 'Pair another' : 'Generate pair code'}</span>
                        </button>
                      </div>
                    </div>

                    {links === null ? (
                      <div className="poly-ch__empty">
                        <div className="poly-ch__note">Loading {platform.name} links…</div>
                      </div>
                    ) : platformLinks.length === 0 ? (
                      <div className="poly-ch__empty">
                        <div className="poly-ch__empty-title">How to connect {platform.name}</div>
                        <ol className="poly-ch__steps">
                          {platform.setupSteps.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ol>
                        {platform.policyNote ? (
                          <p className="poly-ch__note ch-consent">{platform.policyNote}</p>
                        ) : null}
                        {platformReady && !platformReady.configured ? (
                          <p className="poly-ch__note ch-consent">
                            Webhook bridge awaits deployment secrets in this environment.
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="poly-ch__links">
                        {platformLinks.map((link) => {
                          const busy = busyLinkId === link.id;
                          return (
                            <div key={link.id} className="poly-ch__link">
                              <div className="poly-ch__link-top">
                                <div className="poly-ch__link-ident">
                                  <div className="poly-ch__link-handle">
                                    {link.external_username || link.external_account_id}
                                  </div>
                                  <div className="poly-ch__link-meta">
                                    {statusLabel(link.status)}
                                    {link.external_workspace_id
                                      ? ` · workspace ${link.external_workspace_id}`
                                      : ''}
                                    {link.external_channel_id
                                      ? ` · chat ${link.external_channel_id}`
                                      : ''}
                                  </div>
                                </div>

                                <div className="poly-ch__link-actions">
                                  <button
                                    type="button"
                                    className="poly-ch__btn poly-ch__btn--dense"
                                    disabled={busy}
                                    onClick={() => void handleTogglePause(link)}
                                  >
                                    {link.status === 'paused' ? (
                                      <>
                                        <Play size={13} aria-hidden="true" />
                                        <span>Resume</span>
                                      </>
                                    ) : (
                                      <>
                                        <Pause size={13} aria-hidden="true" />
                                        <span>Pause</span>
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    className="poly-ch__btn poly-ch__btn--dense poly-ch__btn--danger"
                                    disabled={busy}
                                    onClick={() => setConfirmRevoke(link)}
                                  >
                                    <Trash2 size={13} aria-hidden="true" />
                                    <span>Disconnect</span>
                                  </button>
                                </div>
                              </div>

                              <div className="poly-ch__mind-row">
                                <label
                                  htmlFor={`mind-${link.id}`}
                                  className="poly-ch__mind-label"
                                >
                                  Assigned companion
                                </label>
                                <div className="poly-ch__select-wrap">
                                  <select
                                    id={`mind-${link.id}`}
                                    className="poly-ch__select"
                                    value={link.agent_id}
                                    disabled={busy}
                                    onChange={(e) =>
                                      void handleUpdateLink(link, { agent_id: e.target.value })
                                    }
                                  >
                                    {!minds.some((m) => m.id === link.agent_id) ? (
                                      <option value={link.agent_id}>
                                        {link.agent_id === 'anima' ? 'Anima' : link.agent_id}
                                      </option>
                                    ) : null}
                                    {minds.map((mind) => (
                                      <option key={mind.id} value={mind.id}>
                                        {mind.name}
                                      </option>
                                    ))}
                                  </select>
                                  <ChevronDown
                                    size={13}
                                    className="poly-ch__select-chevron"
                                    aria-hidden="true"
                                  />
                                </div>
                              </div>

                              <div className="poly-ch__toggles">
                                <div
                                  className="poly-ch__toggle-row"
                                  data-disabled={busy ? 'true' : 'false'}
                                >
                                  <div className="poly-ch__toggle-copy">
                                    <span className="poly-ch__toggle-label">
                                      Direct messages only
                                    </span>
                                    <span className="poly-ch__toggle-desc ch-consent">
                                      Ignore group chats and only reply in private 1:1 threads.
                                    </span>
                                  </div>
                                  <ChannelSwitch
                                    checked={link.dm_only}
                                    disabled={busy}
                                    label={`Direct messages only for ${platform.name}`}
                                    onToggle={() => {
                                      if (busy) return;
                                      void handleUpdateLink(link, {
                                        dm_only: !link.dm_only,
                                        ...(link.dm_only ? {} : { allow_group_mentions: false }),
                                      });
                                    }}
                                  />
                                </div>

                                {platform.supportsGroups ? (
                                  <div
                                    className="poly-ch__toggle-row"
                                    data-disabled={busy || link.dm_only ? 'true' : 'false'}
                                  >
                                    <div className="poly-ch__toggle-copy">
                                      <span className="poly-ch__toggle-label">
                                        Allow group mentions
                                      </span>
                                      <span className="poly-ch__toggle-desc ch-consent">
                                        Reply when explicitly @mentioned in a group. External write
                                        tools stay hard-blocked in groups.
                                      </span>
                                    </div>
                                    <ChannelSwitch
                                      checked={!link.dm_only && link.allow_group_mentions}
                                      disabled={busy || link.dm_only}
                                      label={`Allow group mentions for ${platform.name}`}
                                      onToggle={() => {
                                        if (busy || link.dm_only) return;
                                        void handleUpdateLink(link, {
                                          allow_group_mentions: !link.allow_group_mentions,
                                        });
                                      }}
                                    />
                                  </div>
                                ) : null}

                                <div
                                  className="poly-ch__toggle-row"
                                  data-disabled={busy ? 'true' : 'false'}
                                >
                                  <div className="poly-ch__toggle-copy">
                                    <span className="poly-ch__toggle-label">
                                      Respect quiet hours
                                    </span>
                                    <span className="poly-ch__toggle-desc ch-consent">
                                      Hold proactive bridge nudges during your configured quiet
                                      window.
                                    </span>
                                  </div>
                                  <ChannelSwitch
                                    checked={link.quiet_hours_respected}
                                    disabled={busy}
                                    label={`Respect quiet hours for ${platform.name}`}
                                    onToggle={() => {
                                      if (busy) return;
                                      void handleUpdateLink(link, {
                                        quiet_hours_respected: !link.quiet_hours_respected,
                                      });
                                    }}
                                  />
                                </div>

                                <div
                                  className="poly-ch__toggle-row"
                                  data-disabled={busy ? 'true' : 'false'}
                                >
                                  <div className="poly-ch__toggle-copy">
                                    <span className="poly-ch__toggle-label">
                                      Proactive delivery
                                    </span>
                                    <span className="poly-ch__toggle-desc ch-consent">
                                      Allow scheduled check-ins or milestone notes to reach this
                                      channel.
                                    </span>
                                  </div>
                                  <ChannelSwitch
                                    checked={link.proactive_delivery_enabled}
                                    disabled={busy}
                                    label={`Proactive delivery for ${platform.name}`}
                                    onToggle={() => {
                                      if (busy) return;
                                      void handleUpdateLink(link, {
                                        proactive_delivery_enabled:
                                          !link.proactive_delivery_enabled,
                                      });
                                    }}
                                  />
                                </div>
                              </div>

                              {platform.policyNote ? (
                                <p className="poly-ch__note ch-consent">{platform.policyNote}</p>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </Section>
        </div>
      </div>

      {pairingPlatform ? (
        <ChannelPairDialog
          platform={pairingPlatform}
          readiness={readiness[pairingPlatform.id]}
          minds={minds}
          onClose={handleClosePairDialog}
          onGenerated={handlePairCodeGenerated}
        />
      ) : null}

      {confirmRevoke ? (
        <ConfirmDialog
          title={`Disconnect ${PLATFORM_DISPLAY_NAMES[confirmRevoke.platform]}?`}
          message="This immediately revokes the bridge link and deletes any stored channel credential. Your companion’s existing memory and Polyphonic threads remain intact."
          confirmLabel="Disconnect"
          destructive
          onConfirm={() => void handleRevokeConfirmed()}
          onCancel={() => setConfirmRevoke(null)}
        />
      ) : null}
    </SettingsPage>
  );
}
