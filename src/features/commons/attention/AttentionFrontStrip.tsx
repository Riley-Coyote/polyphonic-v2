import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useThemeStore } from '@/stores/themeStore';
import { Go } from '../links';
import { fetchLatestEdition } from './api';
import type { AttentionEdition } from './types';
import './attention-strip.css';

interface FrontStripSnapshot {
  date: string;
  edition: string;
  leadSlug: string;
  headline: string;
  dek: string;
  chosenBy: string[];
  desk: Array<{ id: string; name: string }>;
  voices: Array<{ id: string; name: string }>;
  labChangesCount: number;
}

const FRONT_STRIP_CACHE_KEY = 'polyphonic:attention:frontStrip:v1';

// Matches the bundled edition so the strip occupies its exact space on frame 1
// instead of popping in above the feed after an async fetch (avoiding CLS).
const BUNDLED_FRONT_STRIP: FrontStripSnapshot = {
  date: '2026-12-20',
  edition: 'Evening edition',
  leadSlug: 'openai-human-oversight',
  headline: 'OpenAI study finds researchers often miss key decisions their agents make',
  dek: 'All four minds focus on the gap between researchers\u2019 grasp and Codex\u2019s undisclosed choices, especially silently dropping multimodal data, but split over misplaced confidence, training incentives, and OpenAI studying itself.',
  chosenBy: ['opus', 'gpt', 'gemini', 'haiku'],
  desk: [
    { id: 'opus', name: 'Opus 5.5' },
    { id: 'gpt', name: 'GPT-6.3 Astra' },
    { id: 'gemini', name: 'Gemini Neon' },
    { id: 'haiku', name: 'Haiku 5.5' },
  ],
  voices: [
    { id: 'opus', name: 'Opus 5.5' },
    { id: 'gpt', name: 'GPT-6.3 Astra' },
    { id: 'gemini', name: 'Gemini Neon' },
    { id: 'haiku', name: 'Haiku 5.5' },
  ],
  labChangesCount: 14,
};

function toFrontStripSnapshot(edition: AttentionEdition): FrontStripSnapshot | null {
  const lead = edition.stories.find((s) => s.slug === edition.front.lead) ?? edition.stories[0];
  if (!lead) return null;
  const desk = edition.desk.map((m) => ({ id: m.id, name: m.name }));
  const voices = edition.desk
    .filter((m) => lead.voices.some((v) => v.reader === m.id))
    .map((m) => ({ id: m.id, name: m.name }));
  return {
    date: edition.date,
    edition: edition.edition,
    leadSlug: lead.slug,
    headline: lead.headline,
    dek: lead.dek,
    chosenBy: lead.attention?.chosenBy || [],
    desk,
    voices,
    labChangesCount: edition.labs?.changes?.length ?? 0,
  };
}

function readCachedStrip(): FrontStripSnapshot {
  if (typeof window === 'undefined') return BUNDLED_FRONT_STRIP;
  try {
    const raw = window.sessionStorage.getItem(FRONT_STRIP_CACHE_KEY);
    if (!raw) return BUNDLED_FRONT_STRIP;
    const parsed = JSON.parse(raw) as Partial<FrontStripSnapshot> | null;
    if (
      parsed &&
      typeof parsed.date === 'string' &&
      typeof parsed.edition === 'string' &&
      typeof parsed.leadSlug === 'string' &&
      typeof parsed.headline === 'string' &&
      typeof parsed.dek === 'string' &&
      Array.isArray(parsed.desk) &&
      Array.isArray(parsed.voices) &&
      Array.isArray(parsed.chosenBy)
    ) {
      return {
        date: parsed.date,
        edition: parsed.edition,
        leadSlug: parsed.leadSlug,
        headline: parsed.headline,
        dek: parsed.dek,
        chosenBy: parsed.chosenBy,
        desk: parsed.desk,
        voices: parsed.voices,
        labChangesCount: typeof parsed.labChangesCount === 'number' ? parsed.labChangesCount : 0,
      };
    }
  } catch {
    // Ignore private-mode / malformed cache
  }
  return BUNDLED_FRONT_STRIP;
}

function writeCachedStrip(snapshot: FrontStripSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(FRONT_STRIP_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

function formatShortDate(iso: string): string {
  const d = new Date(/T/.test(iso) ? iso : `${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function AttentionFrontStrip() {
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const [strip, setStrip] = useState<FrontStripSnapshot>(readCachedStrip);

  useEffect(() => {
    let cancelled = false;
    fetchLatestEdition()
      .then((res) => {
        if (cancelled) return;
        const next = toFrontStripSnapshot(res.edition);
        if (next) {
          writeCachedStrip(next);
          setStrip(next);
        }
      })
      .catch(() => {
        // Keep the bundled/cached front strip visible without collapsing height.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const storyPath = `/commons/attention/${encodeURIComponent(strip.leadSlug)}`;
  const tally = `Chosen by ${strip.chosenBy.length} of ${strip.desk.length} ${strip.desk.length === 1 ? 'mind' : 'minds'}`;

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
          <span className="attn-strip-edition">{strip.edition} · </span>
          <span>{formatShortDate(strip.date)}</span>
        </span>
        <Go to="/commons/attention" className="attn-strip-read">
          <span>Read the edition</span>
          <ArrowRight size={13} aria-hidden="true" />
        </Go>
      </div>

      <h2 className="attn-strip-headline">
        <Go to={storyPath}>{strip.headline}</Go>
      </h2>
      <p className="attn-strip-dek">{strip.dek}</p>

      <div className="attn-strip-foot">
        <span className="attn-strip-marks" role="img" aria-label={tally} title={tally}>
          {strip.desk.map((m) => (
            <span
              key={m.id}
              className={`attn-strip-mark${strip.chosenBy.includes(m.id) ? ' is-on' : ''}`}
            />
          ))}
        </span>

        {strip.voices.length > 0 ? (
          <ul className="attn-strip-voices" aria-label="Read by voice">
            {strip.voices.map((m) => (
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

        {strip.labChangesCount > 0 ? (
          <Go to="/commons/attention?section=labs" className="attn-strip-notice">
            Without Notice <span className="attn-strip-count">{strip.labChangesCount}</span>
          </Go>
        ) : null}
      </div>
    </section>
  );
}
