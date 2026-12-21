import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  FileEdit,
  Inbox,
  Mail,
  PenSquare,
  Plus,
  Send,
  ShieldAlert,
  Star,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useMailClientStore } from '@/stores/mailClientStore';
import { loadAgentsRoster, type AgentsRosterItem } from '@/lib/agentRoomData';
import { isModelMindConfig, isModelMindId } from '@/lib/modelMinds';
import { mindMailApi } from '@/features/mind-mail/api';
import { MIND_MAIL_DOMAIN, type MindMailbox, type MindMailView } from '@/features/mind-mail/types';
import { AgentDendrite } from '../AgentDendrite';
import { RailGlyphMark } from './AgentsRail';
import { ShellMarksLayer } from '../ShellMarks';
import '@/features/mind-mail/mail-client.css';

interface RailMindEntry {
  id: string;
  name: string;
  hasWebConfig: boolean;
  glyphSeed: string;
  mailbox: MindMailbox | null;
}

const UNIFIED_FOLDERS: Array<{
  view: MindMailView;
  label: string;
  icon: typeof Inbox;
}> = [
  { view: 'inbox', label: 'All Inboxes', icon: Inbox },
  { view: 'drafts', label: 'Needs Approval', icon: FileEdit },
  { view: 'starred', label: 'Starred', icon: Star },
  { view: 'quarantined', label: 'Quarantined', icon: ShieldAlert },
  { view: 'sent', label: 'Sent', icon: Send },
  { view: 'archive', label: 'Archive', icon: Archive },
];

export default function MailRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const storeAgents = useAgentSettingsStore((s) => s.agents);
  const loadAgents = useAgentSettingsStore((s) => s.load);
  const mailboxes = useMailClientStore((s) => s.mailboxes);
  const setMailboxes = useMailClientStore((s) => s.setMailboxes);
  const openCompose = useMailClientStore((s) => s.openCompose);
  const refreshNonce = useMailClientStore((s) => s.refreshNonce);

  const [rosterItems, setRosterItems] = useState<AgentsRosterItem[] | null>(null);
  const [collapsedMinds, setCollapsedMinds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!user?.id) return;
    void loadAgents(user.id);
    let cancelled = false;
    void loadAgentsRoster(user.id)
      .then((items) => {
        if (!cancelled) setRosterItems(items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user?.id, loadAgents]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    void mindMailApi
      .listMailboxes()
      .then((res) => {
        if (cancelled) return;
        setMailboxes(Array.isArray(res.mailboxes) ? res.mailboxes : [], res.worker_configured);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user?.id, refreshNonce, setMailboxes]);

  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const activeMailboxId = params.get('mailbox') || null;
  const activeClaimAgent = params.get('claim') || null;
  const rawView = (params.get('view') || 'inbox').toLowerCase();
  const activeView: MindMailView =
    rawView === 'drafts' ||
    rawView === 'starred' ||
    rawView === 'quarantined' ||
    rawView === 'sent' ||
    rawView === 'archive'
      ? rawView
      : 'inbox';

  const totals = useMemo(() => {
    let inbox = 0;
    let unread = 0;
    let drafts = 0;
    let starred = 0;
    let quarantined = 0;
    let sent = 0;
    let archive = 0;
    for (const mb of mailboxes) {
      inbox += mb.inbox_count ?? 0;
      unread += mb.unread_count ?? 0;
      drafts += mb.pending_drafts ?? 0;
      starred += mb.starred_count ?? 0;
      quarantined += mb.quarantined_count ?? 0;
      sent += mb.sent_count ?? 0;
      archive += mb.archived_count ?? 0;
    }
    return { inbox, unread, drafts, starred, quarantined, sent, archive };
  }, [mailboxes]);

  const mindEntries = useMemo<RailMindEntry[]>(() => {
    const mailboxByAgent = new Map<string, MindMailbox>();
    for (const mb of mailboxes) {
      mailboxByAgent.set(mb.agent_id, mb);
    }

    const base =
      rosterItems && rosterItems.length > 0
        ? rosterItems
            .filter((item) => item.roleBadge !== 'MODEL MIND' && !isModelMindId(item.id))
            .map((item) => ({
              id: item.id,
              name: item.name || item.id,
              hasWebConfig: item.hasWebConfig,
              glyphSeed: item.glyphSeed,
              mailbox: mailboxByAgent.get(item.id) ?? null,
            }))
        : storeAgents
            .filter((a) => a.id !== 'observer' && a.id !== 'guardian' && !isModelMindConfig(a))
            .map((a) => ({
              id: a.id,
              name: a.name || a.id,
              hasWebConfig: true,
              glyphSeed: `${user?.id || 'local'}:${a.id}`,
              mailbox: mailboxByAgent.get(a.id) ?? null,
            }));

    const seen = new Set(base.map((b) => b.id));
    for (const mb of mailboxes) {
      if (!seen.has(mb.agent_id)) {
        base.push({
          id: mb.agent_id,
          name: mb.display_name || mb.agent_id,
          hasWebConfig: true,
          glyphSeed: `${user?.id || 'local'}:${mb.agent_id}`,
          mailbox: mb,
        });
      }
    }

    if (base.length === 0) {
      base.push({
        id: 'luca',
        name: 'Luca',
        hasWebConfig: true,
        glyphSeed: `${user?.id || 'local'}:luca`,
        mailbox: mailboxByAgent.get('luca') ?? null,
      });
    }

    base.sort((a, b) => {
      if (a.mailbox && !b.mailbox) return -1;
      if (!a.mailbox && b.mailbox) return 1;
      if (a.id === 'luca') return -1;
      if (b.id === 'luca') return 1;
      return a.name.localeCompare(b.name);
    });

    return base;
  }, [rosterItems, storeAgents, mailboxes, user?.id]);

  const goUnified = (view: MindMailView) => {
    navigate(view === 'inbox' ? '/mail' : `/mail?view=${view}`);
  };

  const goMailbox = (mailboxId: string, view: MindMailView) => {
    const q = new URLSearchParams();
    q.set('mailbox', mailboxId);
    if (view !== 'inbox') q.set('view', view);
    navigate(`/mail?${q.toString()}`);
  };

  const goClaim = (agentId: string, agentName: string) => {
    const q = new URLSearchParams();
    q.set('claim', agentId);
    q.set('name', agentName);
    navigate(`/mail?${q.toString()}`);
  };

  const handleComposeClick = () => {
    if (location.pathname !== '/mail') {
      navigate('/mail');
    }
    openCompose(activeMailboxId ? { mailboxId: activeMailboxId } : undefined);
  };

  const watchKey = `${location.pathname}:${activeMailboxId ?? 'all'}:${activeClaimAgent ?? ''}:${activeView}`;

  const getUnifiedCount = (view: MindMailView): number => {
    switch (view) {
      case 'inbox':
        return totals.unread > 0 ? totals.unread : totals.inbox;
      case 'drafts':
        return totals.drafts;
      case 'starred':
        return totals.starred;
      case 'quarantined':
        return totals.quarantined;
      case 'sent':
        return totals.sent;
      case 'archive':
        return totals.archive;
    }
  };

  const getMailboxCount = (mb: MindMailbox, view: MindMailView): number => {
    switch (view) {
      case 'inbox':
        return (mb.unread_count ?? 0) > 0 ? (mb.unread_count ?? 0) : (mb.inbox_count ?? 0);
      case 'drafts':
        return mb.pending_drafts ?? 0;
      case 'starred':
        return mb.starred_count ?? 0;
      case 'quarantined':
        return mb.quarantined_count ?? 0;
      case 'sent':
        return mb.sent_count ?? 0;
      case 'archive':
        return mb.archived_count ?? 0;
    }
  };

  return (
    <>
      <div className="poly-rail-scroll" data-testid="mail-rail">
        <ShellMarksLayer
          selector=".luca-rail-row[data-active='true']"
          pieceClassName="luca-mark"
          material="plate"
          watchKey={watchKey}
        />

        <div style={{ padding: '4px 6px 10px' }}>
          <button
            type="button"
            className="mail-rail__compose"
            onClick={handleComposeClick}
            disabled={mailboxes.length === 0}
            title={mailboxes.length === 0 ? 'Claim a mailbox first to compose' : 'Compose new email (C)'}
            data-testid="mail-rail-compose"
          >
            <PenSquare size={14} strokeWidth={1.7} aria-hidden="true" />
            <span>Compose</span>
          </button>
        </div>

        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Mailboxes</span>
          </div>
          {UNIFIED_FOLDERS.map((folder) => {
            const Icon = folder.icon;
            const isActive = !activeMailboxId && !activeClaimAgent && activeView === folder.view;
            const count = getUnifiedCount(folder.view);
            const highlight =
              (folder.view === 'drafts' && totals.drafts > 0) ||
              (folder.view === 'inbox' && totals.unread > 0);
            return (
              <button
                key={folder.view}
                type="button"
                className="luca-rail-row"
                data-mark-id={`mail-all-${folder.view}`}
                data-active={isActive ? 'true' : undefined}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => goUnified(folder.view)}
              >
                <span className="luca-rail-face">
                  <Icon size={14} strokeWidth={1.65} aria-hidden="true" />
                </span>
                <span className="luca-rail-label">{folder.label}</span>
                {count > 0 ? (
                  <span
                    className={`luca-rail-count${highlight ? ' mail-rail__count--accent' : ''}`}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {mindEntries.map((entry) => {
          const isCollapsed = collapsedMinds[entry.id] === true;
          const mb = entry.mailbox;
          const isClaimActive = activeClaimAgent === entry.id;
          return (
            <div key={entry.id} className="luca-rail-section mail-rail__mind-section">
              <button
                type="button"
                className="luca-rail-section-head mail-rail__mind-toggle"
                aria-expanded={!isCollapsed}
                onClick={() =>
                  setCollapsedMinds((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }))
                }
              >
                <span className="mail-rail__mind-head-left">
                  <span className="mail-rail__mind-avatar">
                    {entry.hasWebConfig ? (
                      <AgentDendrite residentKey={entry.id} size={15} />
                    ) : (
                      <RailGlyphMark seed={entry.glyphSeed} />
                    )}
                  </span>
                  <span className="mail-rail__mind-name">{entry.name}</span>
                </span>
                {isCollapsed ? (
                  <ChevronRight size={12} aria-hidden="true" />
                ) : (
                  <ChevronDown size={12} aria-hidden="true" />
                )}
              </button>

              {!isCollapsed ? (
                mb ? (
                  <>
                    <div className="mail-rail__mind-addr" title={`${mb.local_part}@${mb.domain}`}>
                      {mb.local_part}@{mb.domain}
                    </div>
                    {(
                      [
                        { view: 'inbox' as const, label: 'Inbox', icon: Inbox },
                        { view: 'drafts' as const, label: 'Drafts', icon: FileEdit },
                        { view: 'sent' as const, label: 'Sent', icon: Send },
                        { view: 'quarantined' as const, label: 'Quarantined', icon: ShieldAlert },
                        { view: 'archive' as const, label: 'Archive', icon: Archive },
                      ]
                    ).map((folder) => {
                      const Icon = folder.icon;
                      const isActive = activeMailboxId === mb.id && activeView === folder.view;
                      const count = getMailboxCount(mb, folder.view);
                      if (folder.view === 'quarantined' && count === 0 && !isActive) {
                        return null;
                      }
                      const highlight =
                        (folder.view === 'drafts' && (mb.pending_drafts ?? 0) > 0) ||
                        (folder.view === 'inbox' && (mb.unread_count ?? 0) > 0);
                      return (
                        <button
                          key={folder.view}
                          type="button"
                          className="luca-rail-row"
                          data-mark-id={`mail-${mb.id}-${folder.view}`}
                          data-active={isActive ? 'true' : undefined}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => goMailbox(mb.id, folder.view)}
                        >
                          <span className="luca-rail-face">
                            <Icon size={13} strokeWidth={1.65} aria-hidden="true" />
                          </span>
                          <span className="luca-rail-label">{folder.label}</span>
                          {count > 0 ? (
                            <span
                              className={`luca-rail-count${highlight ? ' mail-rail__count--accent' : ''}`}
                            >
                              {count}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </>
                ) : (
                  <button
                    type="button"
                    className="luca-rail-row"
                    data-mark-id={`mail-claim-${entry.id}`}
                    data-active={isClaimActive ? 'true' : undefined}
                    aria-current={isClaimActive ? 'page' : undefined}
                    onClick={() => goClaim(entry.id, entry.name)}
                  >
                    <span className="luca-rail-face">
                      <Plus size={13} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <span className="luca-rail-label">Claim @{MIND_MAIL_DOMAIN}</span>
                  </button>
                )
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="poly-rail-foot">
        <div className="poly-rail-foot-stat">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Mail size={11} aria-hidden="true" />@{MIND_MAIL_DOMAIN}
          </span>
          <strong>
            {mailboxes.length} {mailboxes.length === 1 ? 'mailbox' : 'mailboxes'}
          </strong>
        </div>
      </div>
    </>
  );
}
