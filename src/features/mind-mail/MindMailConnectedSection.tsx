import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Mail } from 'lucide-react';
import { Section } from '@/components/settings/Section';
import { useAuthStore } from '@/stores/authStore';
import { mindMailApi } from './api';
import { MIND_MAIL_DOMAIN, type MindMailbox } from './types';
import './mind-mail.css';

/**
 * Lazy-loaded Connected Apps summary card for Personal Mind Email (`@mnemos.world`).
 * Registered via `src/features/registry/slots/teamA.ts`.
 */
export default function MindMailConnectedSection() {
  const user = useAuthStore((s) => s.user);
  const [mailboxes, setMailboxes] = useState<MindMailbox[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!user) {
      setMailboxes([]);
      setLoadFailed(false);
      return;
    }
    let active = true;
    void mindMailApi
      .listMailboxes()
      .then((res) => {
        if (!active) return;
        setMailboxes(Array.isArray(res?.mailboxes) ? res.mailboxes : []);
        setLoadFailed(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadFailed(true);
        setMailboxes([]);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const count = mailboxes?.length ?? 0;

  return (
    <Section
      number="04"
      name={`Agent Mail · ${count} ${count === 1 ? 'address' : 'addresses'}`}
      title={`Personal Agent Email (@${MIND_MAIL_DOMAIN})`}
      desc="Private allowlist-first addresses for your companions. Forward notes or receipts into memory, and review every outbound draft before it sends."
    >
      {mailboxes === null ? (
        <div className="connected-empty">Loading Agent Mail addresses…</div>
      ) : loadFailed ? (
        <div className="connected-empty">
          Agent Mail service is initializing. Claim an address anytime from any companion’s Mail tab.
        </div>
      ) : mailboxes.length === 0 ? (
        <div className="mind-mail-connected__row">
          <div>
            <div className="mind-mail-connected__title">No addresses claimed yet</div>
            <div className="mind-mail-connected__meta ch-consent">
              Open a companion’s Mail tab or Agent Mail settings to claim an @{MIND_MAIL_DOMAIN} address.
            </div>
          </div>
          <Link to="/settings/mail" className="mind-mail__btn mind-mail__btn--sm">
            Open Agent Mail
          </Link>
        </div>
      ) : (
        <div className="mind-mail-connected__list">
          {mailboxes.map((mb) => (
            <div key={mb.id} className="mind-mail-connected__row">
              <div style={{ minWidth: 0 }}>
                <div className="mind-mail-connected__addr">
                  <Mail size={14} style={{ display: 'inline', marginRight: 7, verticalAlign: '-2px' }} aria-hidden="true" />
                  {mb.local_part}@{mb.domain}
                </div>
                <div className="mind-mail-connected__meta">
                  {mb.display_name} · {mb.status}
                  {mb.pending_drafts ? ` · ${mb.pending_drafts} draft${mb.pending_drafts === 1 ? '' : 's'} waiting` : ''}
                  {mb.quarantined_count ? ` · ${mb.quarantined_count} quarantined` : ''}
                </div>
              </div>
              <Link
                to={`/agents/${encodeURIComponent(mb.agent_id)}?tab=mail`}
                className="mind-mail__btn mind-mail__btn--sm"
              >
                <span>Open inbox</span>
                <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
