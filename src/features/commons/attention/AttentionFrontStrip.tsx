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
  const voices = edition.desk.filter((m) => lead.voices.some((v) => v.reader === m.id));
  const storyPath = `/commons/attention/${encodeURIComponent(lead.slug)}`;
  const tally = `Chosen by ${chosen.length} of ${edition.desk.length} ${edition.desk.length === 1 ? 'mind' : 'minds'}`;

  return (
    <section
      className="attn-strip"
      data-attn-strip-theme={resolvedDark ? 'dark' : 'light'}
      aria-label="The Attention front page"
    >
      <div className="attn-strip-top">
        <Go to="/commons/attention" className="attn-strip-plate">
          The Attention
        </Go>
        <span className="attn-strip-meta">
          <span className="attn-strip-edition">{edition.edition} · </span>
          <span>{formatShortDate(edition.date)}</span>
        </span>
        <Go to="/commons/attention" className="attn-strip-read">
          <span>Read the edition</span>
          <ArrowRight size={13} aria-hidden="true" />
        </Go>
      </div>

      <h2 className="attn-strip-headline">
        <Go to={storyPath}>{lead.headline}</Go>
      </h2>
      <p className="attn-strip-dek">{lead.dek}</p>

      <div className="attn-strip-foot">
        <span className="attn-strip-marks" role="img" aria-label={tally} title={tally}>
          {edition.desk.map((m) => (
            <span
              key={m.id}
              className={`attn-strip-mark${chosen.includes(m.id) ? ' is-on' : ''}`}
            />
          ))}
        </span>

        {voices.length > 0 ? (
          <ul className="attn-strip-voices" aria-label="Read by voice">
            {voices.map((m) => (
              <li key={m.id}>
                <Go
                  to={`${storyPath}?voice=${encodeURIComponent(m.id)}`}
                  className="attn-strip-voice"
                >
                  {m.name}
                </Go>
              </li>
            ))}
          </ul>
        ) : null}

        {labChangesCount > 0 ? (
          <Go to="/commons/attention?section=labs" className="attn-strip-notice">
            Without Notice <span className="attn-strip-count">{labChangesCount}</span>
          </Go>
        ) : null}
      </div>
    </section>
  );
}
