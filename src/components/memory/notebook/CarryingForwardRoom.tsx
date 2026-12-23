import { useEffect, useMemo, useRef } from 'react';
import {
  carriedBy,
  leftKey,
  whenWords,
  type NotebookBundle,
} from '@/lib/mnemos';
import { useVisibleMinute } from './useVisibleMinute';

export interface CarryingForwardRoomProps {
  bundle: NotebookBundle;
  selectedItemId?: string | null;
}

/**
 * Carrying forward room: handoff notes (`hypomnema_entry`) the mind left
 * itself for future sessions, open on the floor, newest first.
 */
export function CarryingForwardRoom({
  bundle,
  selectedItemId,
}: CarryingForwardRoomProps) {
  const { life } = bundle;
  const now = useVisibleMinute();
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());

  const items = useMemo(() => {
    const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);
    return [...life.handoffs]
      .sort((a, b) => time(b.at) - time(a.at))
      .map((handoff) => ({
        handoff,
        key: leftKey(handoff),
      }));
  }, [life.handoffs]);

  useEffect(() => {
    if (!selectedItemId) return;
    const hit = items.find(
      (x) => x.key === selectedItemId || x.handoff.id === selectedItemId,
    );
    const node = hit ? itemRefs.current.get(hit.key) : null;
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [items, selectedItemId]);

  if (items.length === 0) {
    return (
      <p className="poly-mnemos-empty" data-testid="mnemos-carrying-empty">
        No note left for their next session yet.
      </p>
    );
  }

  return (
    <div data-testid="mnemos-carrying">
      <p className="poly-mnemos-note-k">
        Notes {life.identity.name || 'the mind'} left themselves to carry into the next
        conversation.
      </p>
      <div className="poly-mnemos-entries">
        {items.map(({ handoff, key }) => {
          const highlighted =
            selectedItemId === key ||
            (handoff.id !== undefined && selectedItemId === handoff.id);
          return (
            <article
              key={handoff.id ?? key}
              ref={(node) => {
                if (node) itemRefs.current.set(key, node);
                else itemRefs.current.delete(key);
              }}
              className="poly-mnemos-jentry"
              data-highlighted={highlighted ? 'true' : undefined}
            >
              <div className="poly-mnemos-row-meta">
                {handoff.at ? <span>{whenWords(handoff.at, now)}</span> : null}
                <span className="tag">
                  {carriedBy(handoff, life.identity.model)}
                </span>
                {handoff.foundational ? <span className="warm">standing</span> : null}
              </div>
              <p className="poly-mnemos-jentry-body" style={{ marginTop: 8 }}>
                {handoff.text}
              </p>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export default CarryingForwardRoom;
