import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Calendar,
  CheckSquare,
  Laptop,
  ListTodo,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import ExternalDraftCard, {
  type ExternalDraftCardData,
} from '@/components/drafts/ExternalDraftCard';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useAuthStore } from '@/stores/authStore';
import { safeRedirectHttps } from '@/lib/safeUrl';
import {
  rhythmApi,
  type RhythmConnection,
  type RhythmPairedDevice,
  type RhythmPreferences,
} from './api';
import './DailyRhythmPanel.css';

export interface DailyRhythmPanelProps {
  agentId?: string;
  agentName?: string;
}

interface OAuthCardMeta {
  provider: string;
  name: string;
  desc: string;
  icon: 'calendar' | 'mail' | 'tasks';
}

const OAUTH_PROVIDERS: OAuthCardMeta[] = [
  {
    provider: 'google_calendar',
    name: 'Google Calendar',
    desc: 'Read upcoming events and stage new event drafts for approval.',
    icon: 'calendar',
  },
  {
    provider: 'gmail',
    name: 'Gmail',
    desc: 'Read unread inbox summaries. Approved replies save strictly into Gmail Drafts — never silently sent.',
    icon: 'mail',
  },
  {
    provider: 'microsoft_graph',
    name: 'Microsoft Outlook & Calendar',
    desc: 'Read Outlook inbox & calendar. Approved replies save strictly into Outlook Drafts.',
    icon: 'mail',
  },
  {
    provider: 'linear',
    name: 'Linear',
    desc: 'Read assigned issues & cycles. Stage issue or comment drafts for review.',
    icon: 'tasks',
  },
  {
    provider: 'todoist',
    name: 'Todoist',
    desc: 'Read today and overdue tasks. Stage task creation or completion drafts.',
    icon: 'tasks',
  },
];

const HOURS = Array.from({ length: 24 }, (_, i) => i);

function formatHour(hour: number): string {
  const padded = String(hour).padStart(2, '0');
  return `${padded}:00`;
}

function normalizeRhythmPreferences(
  loaded: Partial<RhythmPreferences> | null | undefined,
  agentId: string,
): RhythmPreferences {
  const rawTz = typeof loaded?.timezone === 'string' ? loaded.timezone : '';
  const resolvedTimezone = loaded?.updated_at
    ? (rawTz || 'UTC')
    : (rawTz && rawTz !== 'UTC' ? rawTz : browserTimezone());
  const morningHour =
    typeof loaded?.morning_hour === 'number' && Number.isFinite(loaded.morning_hour)
      ? Math.max(0, Math.min(23, Math.floor(loaded.morning_hour)))
      : 8;
  const eveningHour =
    typeof loaded?.evening_hour === 'number' && Number.isFinite(loaded.evening_hour)
      ? Math.max(0, Math.min(23, Math.floor(loaded.evening_hour)))
      : 18;
  return {
    ...loaded,
    agent_id: agentId,
    morning_enabled: Boolean(loaded?.morning_enabled),
    morning_hour: morningHour,
    evening_enabled: Boolean(loaded?.evening_enabled),
    evening_hour: eveningHour,
    timezone: resolvedTimezone,
    ics_feed_urls: Array.isArray(loaded?.ics_feed_urls)
      ? loaded.ics_feed_urls.filter((u): u is string => typeof u === 'string')
      : [],
    include_calendar: loaded?.include_calendar ?? true,
    include_mail: loaded?.include_mail ?? true,
    include_tasks: loaded?.include_tasks ?? true,
  };
}

function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export default function DailyRhythmPanel({
  agentId: propAgentId,
  agentName: propAgentName,
}: DailyRhythmPanelProps) {
  const user = useAuthStore((s) => s.user);
  const storeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const storeAgentName = useAgentScopeStore(
    (s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca',
  );
  const agentId = propAgentId || storeAgentId || 'luca';
  const agentName = propAgentName || storeAgentName || 'Luca';

  const [prefs, setPrefs] = useState<RhythmPreferences>({
    agent_id: agentId,
    morning_enabled: false,
    morning_hour: 8,
    evening_enabled: false,
    evening_hour: 18,
    timezone: browserTimezone(),
    ics_feed_urls: [],
    include_calendar: true,
    include_mail: true,
    include_tasks: true,
  });
  const [connections, setConnections] = useState<RhythmConnection[]>([]);
  const [oauthConfigured, setOAuthConfigured] = useState<Record<string, boolean>>({});
  const [devices, setDevices] = useState<RhythmPairedDevice[]>([]);
  const [drafts, setDrafts] = useState<ExternalDraftCardData[]>([]);
  const [newIcsUrl, setNewIcsUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [latestBrief, setLatestBrief] = useState<{
    headline: string;
    brief: string;
    period: string;
    sources: string[];
  } | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [prefRes, draftRes] = await Promise.allSettled([
        rhythmApi.getPreferences(agentId),
        rhythmApi.listDrafts(agentId),
      ]);
      if (prefRes.status === 'fulfilled' && prefRes.value.ok && prefRes.value.preferences) {
        setPrefs(normalizeRhythmPreferences(prefRes.value.preferences, agentId));
        setConnections(Array.isArray(prefRes.value.connections) ? prefRes.value.connections : []);
        setOAuthConfigured(prefRes.value.oauth_configured ?? {});
        setDevices(Array.isArray(prefRes.value.paired_mac_devices) ? prefRes.value.paired_mac_devices : []);
      } else {
        const msg =
          prefRes.status === 'rejected'
            ? (prefRes.reason instanceof Error ? prefRes.reason.message : 'Could not load Daily Rhythm preferences.')
            : 'Could not load Daily Rhythm preferences.';
        setNotice({ kind: 'error', text: msg });
      }
      if (draftRes.status === 'fulfilled' && draftRes.value.ok) {
        setDrafts(draftRes.value.drafts ?? []);
      } else if (draftRes.status === 'rejected') {
        setNotice((prev) =>
          prev ?? {
            kind: 'error',
            text: draftRes.reason instanceof Error ? draftRes.reason.message : 'Could not load pending drafts.',
          },
        );
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not load Daily Rhythm state.',
      });
    } finally {
      setLoading(false);
    }
  }, [agentId, user]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleConnect = async (provider: string) => {
    setBusyKey(`connect-${provider}`);
    setNotice(null);
    try {
      const res = await rhythmApi.startOAuth(provider);
      if (res.bind_url) {
        window.location.assign(safeRedirectHttps(res.bind_url));
        return;
      }
      setNotice({
        kind: 'error',
        text: res.error || `${provider} OAuth is not configured on this server yet.`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : `Could not start ${provider} OAuth.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDisconnect = async (conn: RhythmConnection) => {
    setBusyKey(`disconnect-${conn.id}`);
    setNotice(null);
    try {
      await rhythmApi.disconnectConnection(conn.id);
      setNotice({ kind: 'info', text: `Disconnected ${conn.label}.` });
      await load();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not disconnect provider.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddIcs = () => {
    const trimmed = newIcsUrl.trim();
    if (!trimmed) return;
    if (!/^https?:\/\//i.test(trimmed)) {
      setNotice({ kind: 'error', text: 'Calendar .ics feed URL must start with https:// or http://.' });
      return;
    }
    if (prefs.ics_feed_urls.includes(trimmed)) {
      setNewIcsUrl('');
      return;
    }
    if (prefs.ics_feed_urls.length >= 8) {
      setNotice({ kind: 'error', text: 'At most 8 .ics calendar feeds are supported.' });
      return;
    }
    setPrefs((prev) => ({ ...prev, ics_feed_urls: [...prev.ics_feed_urls, trimmed] }));
    setNewIcsUrl('');
    setNotice(null);
  };

  const handleRemoveIcs = (url: string) => {
    setPrefs((prev) => ({
      ...prev,
      ics_feed_urls: prev.ics_feed_urls.filter((u) => u !== url),
    }));
  };

  const handleSavePreferences = async () => {
    setBusyKey('save-prefs');
    setNotice(null);
    try {
      const res = await rhythmApi.savePreferences({ ...prefs, agent_id: agentId });
      if (res.ok) {
        setPrefs(normalizeRhythmPreferences(res.preferences, agentId));
        setNotice({ kind: 'info', text: 'Daily Rhythm schedule saved.' });
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not save rhythm preferences.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunBriefNow = async () => {
    setBusyKey('run-brief');
    setNotice(null);
    try {
      const res = await rhythmApi.runBriefNow(agentId);
      if (!res.ok) {
        setNotice({
          kind: res.skipped ? 'info' : 'error',
          text: res.error || 'Could not generate Daily Rhythm brief.',
        });
      } else {
        setLatestBrief({
          headline: res.headline || 'Daily Rhythm',
          brief: res.brief || '',
          period: res.period || 'morning',
          sources: res.sources_used ?? [],
        });
        if (Array.isArray(res.staged_drafts) && res.staged_drafts.length > 0) {
          setDrafts((prev) => {
            const incoming = res.staged_drafts ?? [];
            const incomingIds = new Set(incoming.map((d) => d.id));
            return [...incoming, ...prev.filter((d) => !incomingIds.has(d.id))];
          });
        }
        setNotice({
          kind: 'info',
          text: `Prepared ${res.period ?? 'daily'} brief (${res.staged_drafts?.length ?? 0} follow-up draft${res.staged_drafts?.length === 1 ? '' : 's'} staged).`,
        });
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not run Daily Rhythm brief.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleAppleBridge = async (kind: 'apple_calendar_sync' | 'apple_reminders_sync') => {
    setBusyKey(kind);
    setNotice(null);
    try {
      const res = await rhythmApi.syncAppleBridge(kind, agentId);
      if (!res.ok) {
        setNotice({
          kind: 'error',
          text: res.error || 'Pair your Mac companion bridge first to sync Apple Calendar & Reminders.',
        });
      } else {
        setNotice({
          kind: 'info',
          text: `Queued ${kind === 'apple_calendar_sync' ? 'Apple Calendar' : 'Apple Reminders'} sync on your paired Mac.`,
        });
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not queue Apple EventKit bridge sync.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const renderIcon = (kind: OAuthCardMeta['icon']) => {
    if (kind === 'calendar') return <Calendar size={15} aria-hidden="true" />;
    if (kind === 'mail') return <Mail size={15} aria-hidden="true" />;
    return <CheckSquare size={15} aria-hidden="true" />;
  };

  const pendingCount = drafts.filter((d) => d.status === 'pending').length;

  return (
    <div className="rhythm-panel" data-testid="daily-rhythm-panel">
      <header className="rhythm-panel__head">
        <div>
          <h2 className="rhythm-panel__title">Daily Rhythm &amp; Follow-Through</h2>
          <p className="rhythm-panel__sub ch-consent">
            Connect calendars, inboxes, and task lists for {agentName}. External content is always
            isolated as untrusted data, and every external action stays draft-first until you approve it.
          </p>
        </div>
        <button
          type="button"
          className="rhythm-panel__btn"
          onClick={() => void load()}
          disabled={loading || busyKey !== null}
        >
          <RefreshCw size={13} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </header>

      {notice ? (
        <div
          className={`rhythm-panel__notice${notice.kind === 'error' ? ' rhythm-panel__notice--error' : ''}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      ) : null}

      {/* Connected Rhythm Sources */}
      <section aria-label="Rhythm integrations">
        <div className="rhythm-panel__section-label">
          <span>Calendars, Mail &amp; Tasks</span>
          <span>Draft-first writes</span>
        </div>
        <div className="rhythm-panel__grid">
          {OAUTH_PROVIDERS.map((meta) => {
            const conn = connections.find((c) => c.provider === meta.provider);
            const configured = oauthConfigured[meta.provider] !== false;
            return (
              <article key={meta.provider} className="rhythm-panel__card">
                <div className="rhythm-panel__card-top">
                  <span className="rhythm-panel__card-name">
                    {renderIcon(meta.icon)}
                    <span>{meta.name}</span>
                  </span>
                  <span className="rhythm-panel__chip">
                    {conn ? conn.status : configured ? 'Ready' : 'Keys pending'}
                  </span>
                </div>
                <p className="rhythm-panel__card-desc ch-consent">
                  {conn?.account_handle ? `Connected as ${conn.account_handle}. ` : ''}
                  {meta.desc}
                </p>
                <div className="rhythm-panel__card-actions">
                  {conn ? (
                    <button
                      type="button"
                      className="rhythm-panel__btn rhythm-panel__btn--danger"
                      disabled={busyKey !== null}
                      onClick={() => void handleDisconnect(conn)}
                    >
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="rhythm-panel__btn rhythm-panel__btn--primary"
                      disabled={busyKey !== null || !configured}
                      onClick={() => void handleConnect(meta.provider)}
                    >
                      {busyKey === `connect-${meta.provider}` ? (
                        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                      ) : null}
                      <span>{configured ? 'Connect' : 'OAuth setup pending'}</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}

          {/* Apple Calendar */}
          <article className="rhythm-panel__card">
            <div className="rhythm-panel__card-top">
              <span className="rhythm-panel__card-name">
                <Calendar size={15} aria-hidden="true" />
                <span>Apple Calendar</span>
              </span>
              <span className="rhythm-panel__chip">
                {prefs.ics_feed_urls.length > 0
                  ? `${prefs.ics_feed_urls.length} .ics`
                  : devices.length > 0
                    ? 'Mac ready'
                    : '.ics + Mac'}
              </span>
            </div>
            <p className="rhythm-panel__card-desc ch-consent">
              Add read-only public .ics calendar URLs below, or sync &amp; stage EventKit events via your paired Mac bridge.
            </p>
            <div className="rhythm-panel__card-actions">
              <button
                type="button"
                className="rhythm-panel__btn"
                disabled={busyKey !== null}
                onClick={() => void handleAppleBridge('apple_calendar_sync')}
              >
                <Laptop size={13} aria-hidden="true" />
                <span>Sync via Mac bridge</span>
              </button>
            </div>
          </article>

          {/* Apple Reminders */}
          <article className="rhythm-panel__card">
            <div className="rhythm-panel__card-top">
              <span className="rhythm-panel__card-name">
                <ListTodo size={15} aria-hidden="true" />
                <span>Apple Reminders</span>
              </span>
              <span className="rhythm-panel__chip">
                {devices.length > 0 ? 'Mac ready' : 'Mac bridge'}
              </span>
            </div>
            <p className="rhythm-panel__card-desc ch-consent">
              Sync reminder lists and dispatch approved reminder drafts directly to macOS EventKit.
            </p>
            <div className="rhythm-panel__card-actions">
              <button
                type="button"
                className="rhythm-panel__btn"
                disabled={busyKey !== null}
                onClick={() => void handleAppleBridge('apple_reminders_sync')}
              >
                <Bell size={13} aria-hidden="true" />
                <span>Sync via Mac bridge</span>
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* Morning & Evening Rhythm Schedule + .ics feeds */}
      <section aria-label="Morning and evening rhythm schedule">
        <div className="rhythm-panel__section-label">
          <span>Morning &amp; Evening Brief</span>
          <span>Opt-in · BYOK</span>
        </div>
        <div className="rhythm-panel__surface">
          <div className="rhythm-panel__row">
            <label className="rhythm-panel__toggle">
              <input
                type="checkbox"
                checked={Boolean(prefs.morning_enabled)}
                onChange={(e) => setPrefs((p) => ({ ...p, morning_enabled: e.target.checked }))}
              />
              <span>Morning brief</span>
            </label>
            <select
              aria-label="Morning brief hour"
              className="rhythm-panel__select"
              value={prefs.morning_hour ?? 8}
              onChange={(e) => setPrefs((p) => ({ ...p, morning_hour: Number(e.target.value) }))}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>{formatHour(h)}</option>
              ))}
            </select>
          </div>

          <div className="rhythm-panel__row">
            <label className="rhythm-panel__toggle">
              <input
                type="checkbox"
                checked={Boolean(prefs.evening_enabled)}
                onChange={(e) => setPrefs((p) => ({ ...p, evening_enabled: e.target.checked }))}
              />
              <span>Evening brief</span>
            </label>
            <select
              aria-label="Evening brief hour"
              className="rhythm-panel__select"
              value={prefs.evening_hour ?? 18}
              onChange={(e) => setPrefs((p) => ({ ...p, evening_hour: Number(e.target.value) }))}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>{formatHour(h)}</option>
              ))}
            </select>
          </div>

          <div className="rhythm-panel__row">
            <label className="rhythm-panel__toggle" htmlFor="rhythm-tz-input">
              <span>Timezone (IANA)</span>
            </label>
            <input
              id="rhythm-tz-input"
              type="text"
              className="rhythm-panel__input rhythm-panel__input--mono"
              value={prefs.timezone ?? ''}
              onChange={(e) => setPrefs((p) => ({ ...p, timezone: e.target.value }))}
              placeholder="America/Los_Angeles"
            />
          </div>

          <div className="rhythm-panel__checks" role="group" aria-label="Included brief sources">
            <label className="rhythm-panel__toggle">
              <input
                type="checkbox"
                checked={Boolean(prefs.include_calendar)}
                onChange={(e) => setPrefs((p) => ({ ...p, include_calendar: e.target.checked }))}
              />
              <span>Calendar</span>
            </label>
            <label className="rhythm-panel__toggle">
              <input
                type="checkbox"
                checked={Boolean(prefs.include_mail)}
                onChange={(e) => setPrefs((p) => ({ ...p, include_mail: e.target.checked }))}
              />
              <span>Inbox summary</span>
            </label>
            <label className="rhythm-panel__toggle">
              <input
                type="checkbox"
                checked={Boolean(prefs.include_tasks)}
                onChange={(e) => setPrefs((p) => ({ ...p, include_tasks: e.target.checked }))}
              />
              <span>Tasks &amp; issues</span>
            </label>
          </div>

          <div>
            <div className="rhythm-panel__section-label" style={{ marginBottom: 6 }}>
              <span>Read-only .ics calendar URLs (SSRF-guarded)</span>
            </div>
            <div className="rhythm-panel__ics-form">
              <input
                type="url"
                aria-label="Add .ics calendar feed URL"
                className="rhythm-panel__input rhythm-panel__input--mono"
                value={newIcsUrl}
                onChange={(e) => setNewIcsUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddIcs();
                  }
                }}
                placeholder="https://calendar.example.com/public.ics"
              />
              <button
                type="button"
                className="rhythm-panel__btn"
                onClick={handleAddIcs}
                disabled={!newIcsUrl.trim()}
              >
                <Plus size={13} aria-hidden="true" />
                <span>Add feed</span>
              </button>
            </div>
            {prefs.ics_feed_urls.length > 0 ? (
              <div className="rhythm-panel__ics-list" style={{ marginTop: 8 }}>
                {prefs.ics_feed_urls.map((url) => (
                  <div key={url} className="rhythm-panel__ics-item">
                    <span>{url}</span>
                    <button
                      type="button"
                      className="rhythm-panel__btn rhythm-panel__btn--dense rhythm-panel__btn--icon"
                      aria-label={`Remove ${url}`}
                      onClick={() => handleRemoveIcs(url)}
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="rhythm-panel__card-actions">
            <button
              type="button"
              className="rhythm-panel__btn rhythm-panel__btn--primary"
              disabled={busyKey !== null}
              onClick={() => void handleSavePreferences()}
            >
              {busyKey === 'save-prefs' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
              <span>Save schedule</span>
            </button>
            <button
              type="button"
              className="rhythm-panel__btn"
              disabled={busyKey !== null}
              onClick={() => void handleRunBriefNow()}
            >
              {busyKey === 'run-brief' ? (
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={13} aria-hidden="true" />
              )}
              <span>Run brief now</span>
            </button>
          </div>

          {latestBrief ? (
            <div className="rhythm-panel__brief" role="region" aria-label="Latest rhythm brief">
              <h3 className="rhythm-panel__brief-title">{latestBrief.headline}</h3>
              <p className="rhythm-panel__brief-body">{latestBrief.brief}</p>
            </div>
          ) : null}
        </div>
      </section>

      {/* Live Draft Review Queue */}
      <section aria-label="Draft review queue">
        <div className="rhythm-panel__section-label">
          <span>Draft Review Queue</span>
          <span>{pendingCount} pending</span>
        </div>
        {loading ? (
          <div className="rhythm-panel__empty">Loading pending drafts…</div>
        ) : drafts.length === 0 ? (
          <div className="rhythm-panel__empty">
            No staged drafts waiting. When {agentName} prepares a calendar event, email draft, Linear issue,
            Todoist task, or Apple Reminder, it will appear here locked to its reviewed payload hash.
          </div>
        ) : (
          <div className="rhythm-panel__drafts">
            {drafts.map((draft) => (
              <ExternalDraftCard
                key={draft.id}
                draft={draft}
                onUpdated={(updated) =>
                  setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)))
                }
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
