import React, { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import deepResearchImg from '@/assets/starters/deep-research.jpg';
import createImageImg from '@/assets/starters/create-image.jpg';
import buildAnalyzeImg from '@/assets/starters/build-analyze.jpg';
import raiseMindImg from '@/assets/starters/raise-mind.jpg';

export interface NewChatStarter {
  id: 'research' | 'image' | 'build' | 'mind';
  title: string;
  subtitle: string;
  prompt: string;
  image: string;
}

export const NEW_CHAT_STARTERS: readonly NewChatStarter[] = [
  {
    id: 'research',
    title: 'Deep research',
    subtitle: 'Read across live sources',
    prompt: 'Research and synthesize the strongest primary sources on ',
    image: deepResearchImg,
  },
  {
    id: 'image',
    title: 'Create an image',
    subtitle: 'Paint or imagine a scene',
    prompt: 'Create an image of ',
    image: createImageImg,
  },
  {
    id: 'build',
    title: 'Build & analyze',
    subtitle: 'Write code and make tools',
    prompt: 'Help me build and explore ',
    image: buildAnalyzeImg,
  },
  {
    id: 'mind',
    title: 'Raise a mind',
    subtitle: 'Shape a new companion',
    prompt: 'Help me raise a new companion mind focused on ',
    image: raiseMindImg,
  },
] as const;

export function getQuietTimeGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 22) return 'Good evening';
  return 'Quiet hours';
}

interface NewChatHeroProps {
  /** Gently eases presence while the person focuses the composer or types. */
  settled?: boolean;
}

/**
 * Quiet, unhurried time-of-day opening for the signed-in new chat stage —
 * free of brand billboard copy, taglines, cartoon avatars, or pinned agent names.
 */
export function NewChatHero({ settled = false }: NewChatHeroProps) {
  const greeting = useMemo(() => getQuietTimeGreeting(), []);
  return (
    <div
      className={`chat-empty-hero poly-newchat-hero${settled ? ' poly-newchat-hero--settled' : ''}`}
    >
      <h1 className="poly-newchat-greeting">{greeting}</h1>
    </div>
  );
}

interface NewChatStarterDeckProps {
  onSelect: (prompt: string, starter: NewChatStarter) => void;
  disabled?: boolean;
}

/**
 * Four tonalist painterly vignette cards positioned calmly beneath the empty
 * chat composer. Selecting a card places an editable starter into the composer
 * without sending an accidental message.
 */
export function NewChatStarterDeck({ onSelect, disabled = false }: NewChatStarterDeckProps) {
  return (
    <div className="poly-newchat-deck-wrap">
      <div
        className="poly-newchat-deck"
        role="group"
        aria-label="Ways to begin"
      >
        {NEW_CHAT_STARTERS.map((starter, index) => (
          <button
            key={starter.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(starter.prompt, starter)}
            className="poly-newchat-card"
            data-starter={starter.id}
            style={{ ['--starter-index' as string]: index }}
          >
            <img
              src={starter.image}
              alt=""
              aria-hidden="true"
              loading="eager"
              decoding="async"
              className="poly-newchat-card__img"
            />
            <span aria-hidden="true" className="poly-newchat-card__grain" />
            <span aria-hidden="true" className="poly-newchat-card__scrim" />
            <span aria-hidden="true" className="poly-newchat-card__arrow">
              <ArrowUpRight size={13} strokeWidth={1.75} />
            </span>
            <span className="poly-newchat-card__copy">
              <span className="poly-newchat-card__title">{starter.title}</span>
              <span className="poly-newchat-card__sub">{starter.subtitle}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
