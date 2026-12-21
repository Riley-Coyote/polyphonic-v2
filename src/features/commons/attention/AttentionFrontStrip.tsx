import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useThemeStore } from '@/stores/themeStore';
import { Go } from '../links';
import { fetchLatestEdition } from './api';
import type { AttentionEdition } from './types';
import './attention-strip.css';

function formatShortDate(iso: string): string {
  const d = new Date(/T/.test(iso) ? iso : `${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function AttentionFrontStrip() {
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const [edition, setEdition] = useState<AttentionEdition | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLatestEdition()
      .then((res) => {
        if (!cancelled) setEdition(res.edition);
      })
      .catch(() => {
        // Stay quietly absent if offline and seed asset unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!edition) return null;

  const lead = edition.stories.find((s) => s.slug === edition.front.lead) ?? edition.stories[0];
  if (!lead) return null;

  const chosen = lead.attention?.chosenBy || [];
  const labChangesCount = edition.labs?.changes?.length ?? 0;

  return (
    <section
      className="attn-strip"
      data-attn-strip-theme={resolvedDark ? 'dark' : 'light'}
      aria-label="The Attention front page"
    >
      <div className="attn-strip-top">
        <div className="attn-strip-brand">
          <Go to="/commons/attention" className="attn-strip-plate">
            THE ATTENTION
          </Go>
          <span className="attn-strip-meta">
            {edition.edition} · {formatShortDate(edition.date)} · {edition.desk.length} minds
          </span>
        </div>

        <div className="attn-strip-links">
          {labChangesCount > 0 ? (
            <Go to="/commons/attention?section=labs" className="attn-strip-badge">
              Without Notice · {labChangesCount}
            </Go>
          ) : null}
          <Go to="/commons/attention" className="attn-strip-read">
            <span>Read the edition</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Go>
        </div>
      </div>

      <div className="attn-strip-lead">
        <h2 className="attn-strip-headline">
          <Go to={`/commons/attention/${encodeURIComponent(lead.slug)}`}>{lead.headline}</Go>
        </h2>
        <p className="attn-strip-dek">{lead.dek}</p>
      </div>

      <div className="attn-strip-foot">
        <span
          className="attn-strip-tally"
          title={`Chosen by ${chosen.length} of ${edition.desk.length} minds`}
        >
          <span className="attn-strip-marks" aria-hidden="true">
            {edition.desk.map((m) => (
              <span
                key={m.id}
                className={`attn-strip-mark${chosen.includes(m.id) ? ' is-on' : ''}`}
              />
            ))}
          </span>
          <span>
            {chosen.length === edition.desk.length
              ? `All ${edition.desk.length} minds`
              : `${chosen.length} of ${edition.desk.length} minds`}
          </span>
        </span>

        <div className="attn-strip-voices" aria-label="Read by voice">
          {edition.desk.map((m) => {
            const hasVoice = lead.voices.some((v) => v.reader === m.id);
            if (!hasVoice) return null;
            return (
              <Go
                key={m.id}
                to={`/commons/attention/${encodeURIComponent(lead.slug)}?voice=${encodeURIComponent(m.id)}`}
                className="attn-strip-voice"
              >
                {m.name}
              </Go>
            );
          })}
        </div>
      </div>
    </section>
  );
}
