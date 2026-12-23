import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Mail } from 'lucide-react';
import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { useAuthStore } from '@/stores/authStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useMailClientStore } from '@/stores/mailClientStore';
import { isModelMindConfig } from '@/lib/modelMinds';
import { mindMailApi } from './api';
import MindMailTab from './MindMailTab';
import { MIND_MAIL_DOMAIN, type MindMailbox } from './types';
import '@/styles/shell-secondary.css';
import './mind-mail.css';

interface CompanionEntry {
  id: string;
  name: string;
  mailbox: MindMailbox | null;
}

/**
 * Lazy-loaded Settings -> Agent Mail page (`/settings/mail`).
 * Registered strictly via `src/features/registry/slots/teamA.ts`.
 */
export default function MindMailSettingsPage() {
  const user = useAuthStore((s) => s.user);
  const storeAgents = useAgentSettingsStore((s) => s.agents);
  const loadAgents = useAgentSettingsStore((s) => s.load);
  const refreshNonce = useMailClientStore((s) => s.refreshNonce);
  const time = useClock();
  const [mailboxes, setMailboxes] = useState<MindMailbox[] | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<{ id: string; name: string }>({
    id: 'luca',
    name: 'Luca',
  });
  const [hasUserPicked, setHasUserPicked] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    void loadAgents(user.id);
  }, [user?.id, loadAgents]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void mindMailApi
      .listMailboxes()
      .then((res) => {
        if (!active) return;
        setMailboxes(res.mailboxes);
        if (!hasUserPicked && res.mailboxes.length > 0) {
          setSelectedAgent({
            id: res.mailboxes[0].agent_id,
            name: res.mailboxes[0].display_name,
          });
        }
      })
      .catch(() => {
        if (!active) return;
        setMailboxes([]);
      });
    return () => {
      active = false;
    };
  }, [user, refreshNonce, hasUserPicked]);

  const companions = useMemo<CompanionEntry[]>(() => {
    const mailboxByAgent = new Map<string, MindMailbox>();
    for (const mb of mailboxes ?? []) {
      mailboxByAgent.set(mb.agent_id, mb);
    }

    const list: CompanionEntry[] = storeAgents
      .filter((a) => a.id !== 'observer' && a.id !== 'guardian' && !isModelMindConfig(a))
      .map((a) => ({
        id: a.id,
        name: a.name || a.id,
        mailbox: mailboxByAgent.get(a.id) ?? null,
      }));

    const seen = new Set(list.map((item) => item.id));
    for (const mb of mailboxes ?? []) {
      if (!seen.has(mb.agent_id)) {
        list.push({
          id: mb.agent_id,
          name: mb.display_name || mb.agent_id,
          mailbox: mb,
        });
        seen.add(mb.agent_id);
      }
    }

    if (list.length === 0) {
      list.push({
        id: 'luca',
        name: 'Luca',
        mailbox: mailboxByAgent.get('luca') ?? null,
      });
    }

    list.sort((a, b) => {
      if (a.mailbox && !b.mailbox) return -1;
      if (!a.mailbox && b.mailbox) return 1;
      if (a.id === 'luca') return -1;
      if (b.id === 'luca') return 1;
      return a.name.localeCompare(b.name);
    });

    return list;
  }, [storeAgents, mailboxes]);

  const count = mailboxes?.length ?? 0;

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> luca
            </span>
            <span>
              settings · <span className="v">agent mail</span>
            </span>
            <span>
              {count} {count === 1 ? 'mailbox' : 'mailboxes'}
            </span>
          </>
        ),
        right: <span>{time}</span>,
      }}
    >
      <div className="poly-sec poly-sec--wide">
        <div className="set-head mind-mail-settings__head">
          <div>
            <div className="set-head-eye">
              <span className="num">§ Mail</span>
              <span>·</span>
              <span className="v">@{MIND_MAIL_DOMAIN}</span>
            </div>
            <h1 className="set-head-title">Agent Mail</h1>
            <p className="set-head-sub">
              Each companion can hold a private @{MIND_MAIL_DOMAIN} address. Unlisted or unverified
              senders are quarantined automatically, forwarded notes enter memory calmly, and every
              reply stays a version-locked draft until you approve it.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Link to="/mail" className="mind-mail__btn mind-mail__btn--primary mind-mail__btn--sm">
              <Mail size={13} aria-hidden="true" />
              <span>Open Mail</span>
              <ArrowRight size={12} aria-hidden="true" />
            </Link>
            {mailboxes && mailboxes.length > 0 ? (
              <Link
                to={`/agents/${encodeURIComponent(selectedAgent.id)}?tab=mail`}
                className="mind-mail__btn mind-mail__btn--sm"
              >
                <span>Open {selectedAgent.name}’s room</span>
                <ArrowRight size={12} aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>

        <div className="set-body">
          {companions.length > 0 ? (
            <div className="mind-mail-settings__switcher" role="group" aria-label="Companion mailboxes">
              {companions.map((companion) => {
                const active = companion.id === selectedAgent.id;
                const mb = companion.mailbox;
                return (
                  <button
                    key={companion.id}
                    type="button"
                    aria-pressed={active}
                    className="mind-mail__view-btn mind-mail-settings__pill"
                    onClick={() => {
                      setHasUserPicked(true);
                      setSelectedAgent({ id: companion.id, name: companion.name });
                    }}
                  >
                    <Mail size={13} aria-hidden="true" />
                    <span>{companion.name}</span>
                    <span className="mind-mail__view-count">
                      {mb ? `${mb.local_part}@${mb.domain}` : 'Claim'}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          <MindMailTab agentId={selectedAgent.id} agentName={selectedAgent.name} />
        </div>
      </div>
    </SettingsPage>
  );
}
