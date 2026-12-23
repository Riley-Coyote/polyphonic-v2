import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  modelName,
  opening,
  sameModel,
  titleOf,
  whenWords,
  writtenWords,
  type NotebookBundle,
} from '@/lib/mnemos';
import { useVisibleMinute } from './useVisibleMinute';

const FOLD_CHARS = 520;

export interface JournalRoomProps {
  bundle: NotebookBundle;
  selectedItemId?: string | null;
}

/**
 * Journal room: whole entries open on the floor, 32px gap, mind-authored
 * first sentence in Newsreader `.t-own` (optical sizing auto, zero `serif`
 * substring in class names), body folded at 520 chars with `Read the whole entry`.
 */
export function JournalRoom({ bundle, selectedItemId }: JournalRoomProps) {
  const { life } = bundle;
  const now = useVisibleMinute();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const entryRefs = useRef<Map<string, HTMLElement>>(new Map());

  const entries = useMemo(() => {
    const time = (iso: string | null) => (iso ? Date.parse(iso) || 0 : 0);
    return [...life.journal].sort((a, b) => time(b.at) - time(a.at));
  }, [life.journal]);

  useEffect(() => {
    if (!selectedItemId) return;
    setExpanded((cur) => ({ ...cur, [selectedItemId]: true }));
    const node = entryRefs.current.get(selectedItemId);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [selectedItemId]);

  if (entries.length === 0) {
    return (
      <p className="poly-mnemos-empty" data-testid="mnemos-journal-empty">
        They haven&rsquo;t written in their journal yet.
      </p>
    );
  }

  return (
    <div className="poly-mnemos-entries" data-testid="mnemos-journal">
      {entries.map((entry) => {
        const { title, body } = titleOf(entry.text);
        const folded = opening(body, FOLD_CHARS);
        const isFoldable = body.length > folded.length + 12;
        const isOpen = Boolean(expanded[entry.id]);
        const isColleague =
          entry.model &&
          life.identity.model &&
          !sameModel(entry.model, life.identity.model);

        const meta = [
          entry.at ? whenWords(entry.at, now) : null,
          entry.written ? writtenWords(entry.written) : null,
          entry.mood ? `mood, in their words: ${entry.mood}` : null,
          isColleague ? `signed ${modelName(entry.model)}` : null,
        ].filter(Boolean);

        return (
          <article
            key={entry.id}
            ref={(node) => {
              if (node) entryRefs.current.set(entry.id, node);
              else entryRefs.current.delete(entry.id);
            }}
            className="poly-mnemos-jentry"
            data-highlighted={selectedItemId === entry.id ? 'true' : undefined}
            data-testid={`mnemos-journal-entry-${entry.id}`}
          >
            {meta.length > 0 ? (
              <div className="poly-mnemos-row-meta">
                {meta.map((part, i) => (
                  <span key={`${entry.id}:m:${i}`}>{part}</span>
                ))}
              </div>
            ) : null}

            <h2 className="t-own">{title || entry.text}</h2>

            {body ? (
              <>
                <p className="poly-mnemos-jentry-body">
                  {isFoldable && !isOpen ? folded : body}
                </p>
                {isFoldable ? (
                  <button
                    type="button"
                    className="poly-mnemos-fold"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpanded((cur) => ({ ...cur, [entry.id]: !isOpen }))
                    }
                  >
                    {isOpen ? (
                      <ChevronDown size={13} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={13} aria-hidden="true" />
                    )}
                    <span>{isOpen ? 'Show less' : 'Read the whole entry'}</span>
                  </button>
                ) : null}
              </>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

export default JournalRoom;
