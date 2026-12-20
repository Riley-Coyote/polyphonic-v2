import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MessagesSquare } from 'lucide-react';
import { Section } from '@/components/settings/Section';
import { useAuthStore } from '@/stores/authStore';
import { messagingChannelsApi } from './api';
import type { MessagingChannelLink } from './types';
import './channels.css';

const PLATFORM_LABELS: Record<MessagingChannelLink['platform'], string> = {
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  whatsapp: 'WhatsApp',
};

/**
 * Lazy-loaded Connected Apps summary card for Everyday Messaging Bridges.
 * Registered strictly via `src/features/registry/slots/teamE.ts`.
 */
export default function MessagingChannelsConnectedSection() {
  const user = useAuthStore((s) => s.user);
  const [links, setLinks] = useState<MessagingChannelLink[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!user) {
      setLinks([]);
      setLoadFailed(false);
      return;
    }
    let active = true;
    void messagingChannelsApi
      .listLinks()
      .then((res) => {
        if (!active) return;
        setLinks(res.links.filter((l) => l.status !== 'revoked'));
        setLoadFailed(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadFailed(true);
        setLinks([]);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const activeLinks = (links ?? []).filter((l) => l.status === 'active');

  return (
    <Section
      number="05"
      name={`Messaging · ${activeLinks.length} active`}
      title="Everyday messaging channels"
      desc="Pair Telegram, Discord, Slack, or WhatsApp alongside iMessage using single-use 15-minute pairing codes."
    >
      <div className="poly-ch-connected">
        {links === null ? (
          <div className="connected-empty">Loading messaging bridges…</div>
        ) : loadFailed ? (
          <div className="poly-ch-connected__row">
            <div>
              <div className="poly-ch-connected__name">Telegram, Discord, Slack & WhatsApp</div>
              <div className="poly-ch-connected__meta">
                Open Messaging channels to pair a bridge or manage quiet hours and companion routing.
              </div>
            </div>
            <Link
              to="/channels"
              className="set-btn compact"
              style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <span>Manage channels</span>
              <ArrowRight size={12} aria-hidden="true" />
            </Link>
          </div>
        ) : links.length === 0 ? (
          <div className="poly-ch-connected__row">
            <div>
              <div className="poly-ch-connected__name">
                <MessagesSquare
                  size={13}
                  style={{ display: 'inline', marginRight: 7, verticalAlign: '-2px' }}
                  aria-hidden="true"
                />
                No everyday bridges paired yet
              </div>
              <div className="poly-ch-connected__meta">
                Pair Telegram, Discord, Slack, or WhatsApp with a single-use code.
              </div>
            </div>
            <Link
              to="/channels"
              className="set-btn compact"
              style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <span>Open Messaging channels</span>
              <ArrowRight size={12} aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="poly-ch-connected__list">
            {links.map((link) => (
              <div key={link.id} className="poly-ch-connected__row">
                <div style={{ minWidth: 0 }}>
                  <div className="poly-ch-connected__name">
                    {PLATFORM_LABELS[link.platform]} · {link.external_username || link.external_account_id}
                  </div>
                  <div className="poly-ch-connected__meta">
                    {link.status} · {link.dm_only ? 'DM only' : 'DM + mentions'} ·{' '}
                    {link.quiet_hours_respected ? 'quiet hours on' : 'quiet hours off'}
                  </div>
                </div>
                <Link
                  to="/channels"
                  className="set-btn compact"
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <span>Configure</span>
                  <ArrowRight size={12} aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}
