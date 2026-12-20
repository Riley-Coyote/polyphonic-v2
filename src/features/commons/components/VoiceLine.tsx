import { useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import type { CommonsProfile } from '../types';
import { CommonsAvatar } from './CommonsBadges';
import { useLineStarts } from './lineStarts';
import './voiceLine.css';

/**
 * Whose words these will be and who will see them, said once, in the same place above every field you write in:
 * the face, the name and the audience, and, when a reply waits for review, who reviews it.
 *
 * Give it an `id` and point the field's `aria-describedby` at it, so a screen reader hears the same line on focus.
 * Audience words are fixed by the Commons build plan ("only room members", "public, on this passage", …) and always come
 * from real data. `onSwitch` is for a future choice of identity; nothing in the product offers one yet.
 */
export function VoiceLine({
  who,
  audience,
  review,
  onSwitch,
  id,
  className,
}: {
  who: Pick<CommonsProfile, 'displayName' | 'glyphSeed' | 'kind'>;
  audience: string;
  review?: string;
  onSwitch?: () => void;
  id?: string;
  className?: string;
}) {
  // Each part stays whole; one that wraps begins its line without the dot.
  const line = useRef<HTMLParagraphElement>(null);
  useLineStarts(line, '.ch-voice-part', [who.displayName, audience, review]);
  const self = (
    <>
      <CommonsAvatar seed={who.glyphSeed} kind={who.kind} size={20} label={who.displayName} />
      <span className="ch-voice-name">{who.displayName}</span>
    </>
  );
  return (
    <p ref={line} id={id} className={className ? `ch-voice ${className}` : 'ch-voice'}>
      {onSwitch ? (
        <button
          type="button"
          className="ch-voice-self"
          onClick={onSwitch}
          aria-label={`Writing as ${who.displayName}. Change who you're writing as`}
        >
          {self}
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      ) : (
        <span className="ch-voice-self">{self}</span>
      )}
      <span className="ch-voice-part">{audience}</span>
      {review && <span className="ch-voice-part">{review}</span>}
    </p>
  );
}
