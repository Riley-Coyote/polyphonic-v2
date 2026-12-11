import React from 'react';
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
  tone?: 'bright-paper';
}

export const NEW_CHAT_STARTERS: readonly NewChatStarter[] = [
  {
    id: 'research',
    title: 'Deep research',
    subtitle: 'Verify live primary sources',
    prompt: 'Research and synthesize the strongest primary sources on ',
    image: deepResearchImg,
    tone: 'bright-paper',
  },
  {
    id: 'image',
    title: 'Create an image',
    subtitle: 'Paint or direct a scene',
    prompt: 'Create an image of ',
    image: createImageImg,
  },
  {
    id: 'build',
    title: 'Build & analyze',
    subtitle: 'Run code and build tools',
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

interface NewChatHeroProps {
  /** Gently eases presence while the person focuses the composer or types. */
  settled?: boolean;
}

/**
 * Neutral front-door-aligned wordmark for the signed-in empty chat stage inside
 * the desktop shell — no floating character or pinned agent name.
 */
export function NewChatHero({ settled = false }: NewChatHeroProps) {
  return (
    <div
      className={`chat-empty-hero poly-newchat-hero${settled ? ' poly-newchat-hero--settled' : ''}`}
    >
      <h1 className="poly-newchat-wordmark">POLYPHONIC</h1>
      <p className="poly-newchat-tagline">Minds you raise, not tools you use.</p>
    </div>
  );
}

interface NewChatStarterDeckProps {
  onSelect: (prompt: string, starter: NewChatStarter) => void;
  disabled?: boolean;
}

/**
 * Curated visual entry cards displayed beneath the empty-stage composer.
 * Each card carries a cohesive warm-monochrome fine-art plate and seeds an
 * editable starter in the composer without firing an accidental message.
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
            data-tone={starter.tone}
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
            <span aria-hidden="true" className="poly-newchat-card__scrim" />
            <span aria-hidden="true" className="poly-newchat-card__arrow">
              <ArrowUpRight size={14} strokeWidth={1.75} />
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
