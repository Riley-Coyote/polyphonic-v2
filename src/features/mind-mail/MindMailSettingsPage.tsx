import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Mail } from 'lucide-react';
import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { Section } from '@/components/settings/Section';
import { useClock } from '@/components/settings/useClock';
import { useAuthStore } from '@/stores/authStore';
import { mindMailApi } from './api';
import MindMailTab from './MindMailTab';
import { MIND_MAIL_DOMAIN, type MindMailbox } from './types';
import '@/styles/shell-secondary.css';
import './mind-mail.css';

/**
 * Lazy-loaded Settings -> Mind Mail page (`/settings/mail`).
 * Registered strictly via `src/features/registry/slots/teamA.ts`.
 */
export default function MindMailSettingsPage() {
  const user = useAuthStore((s) => s.user);
  const time = useClock();
  const [mailboxes, setMailboxes] = useState<MindMailbox[] | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<{ id: string; name: string }>({
    id: 'luca',
    name: 'Luca',
  });

  useEffect(() => {
    if (!user) return;
    let active = true;
    void mindMailApi
      .listMailboxes()
      .then((res) => {
        if (!active) return;
        setMailboxes(res.mailboxes);
        if (res.mailboxes.length > 0) {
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
  }, [user]);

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
              settings · <span className="v">mind mail</span>
            </span>
            <span>
              {count} {count === 1 ? 'mailbox' : 'mailboxes'}
            </span>
          </>
        ),
        right: <span>{time}</span>,
      }}
    >
      <div className="poly-sec">
        <div className="set-head">
          <div className="set-head-eye">
            <span className="num">§ Mail</span>
            <span>·</span>
            <span className="v">@{MIND_MAIL_DOMAIN}</span>
          </div>
          <h1 className="set-head-title">Personal Mind Email</h1>
          <p className="set-head-sub">
            Each companion can hold a private @{MIND_MAIL_DOMAIN} address. Unlisted or unverified
            senders are quarantined automatically, forwarded notes enter memory calmly, and every
            reply stays a version-locked draft until you approve it.
          </p>
        </div>

        <div className="set-body">
          {mailboxes && mailboxes.length > 0 ? (
            <Section
              number="01"
              name="Addresses"
              title="Claimed companion mailboxes"
              desc="Select a mailbox below or jump straight into that companion’s room."
            >
              <div className="mind-mail-connected__list">
                {mailboxes.map((mb) => (
                  <div key={mb.id} className="mind-mail-connected__row">
                    <div>
                      <div className="mind-mail-connected__addr">
                        <Mail size={12.5} style={{ display: 'inline', marginRight: 7, verticalAlign: '-2px' }} aria-hidden="true" />
                        {mb.local_part}@{mb.domain}
                      </div>
                      <div className="mind-mail-connected__meta">
                        {mb.display_name} · {mb.inbound_policy.replace(/_/g, ' ')} ·{' '}
                        {mb.outbound_policy.replace(/_/g, ' ')}
                      </div>
                    </div>
                    <div className="mind-mail__actions">
                      <button
                        type="button"
                        className="set-btn compact"
                        onClick={() => setSelectedAgent({ id: mb.agent_id, name: mb.display_name })}
                      >
                        Inspect here
                      </button>
                      <Link
                        to={`/agents/${encodeURIComponent(mb.agent_id)}?tab=mail`}
                        className="set-btn compact"
                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      >
                        <span>Open room</span>
                        <ArrowRight size={12} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          ) : null}

          <Section
            number={mailboxes && mailboxes.length > 0 ? '02' : '01'}
            name="Studio"
            title={`${selectedAgent.name}’s mailbox`}
          >
            <MindMailTab agentId={selectedAgent.id} agentName={selectedAgent.name} />
          </Section>
        </div>
      </div>
    </SettingsPage>
  );
}
