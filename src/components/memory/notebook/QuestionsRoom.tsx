import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ASK,
  ASK_ORDER,
  answeredKey,
  askLabel,
  atDate,
  putTo,
  question,
  shortDay,
  type MnemosRoomId,
  type NotebookBundle,
} from '@/lib/mnemos';
import {
  useMemoryCandidatesStore,
  type MemoryCandidate,
} from '@/stores/memoryCandidatesStore';
import { useVisibleMinute } from './useVisibleMinute';

export interface QuestionsRoomProps {
  bundle: NotebookBundle;
  selectedItemId?: string | null;
  onGoTo: (room: MnemosRoomId, itemId?: string | null) => void;
}

const DEFAULT_KINDS = ['lesson', 'fact', 'impact', 'reaffirm'] as const;
const EMPTY_CANDIDATES: MemoryCandidate[] = [];

/**
 * Questions room:
 * - 4-column `.kinds` toggle plate grid
 * - Pending cloud memory candidate suggestions (when present)
 * - Open questions the mind's memory asked it (not the person)
 * - Answered questions history
 */
export function QuestionsRoom({
  bundle,
  selectedItemId,
  onGoTo,
}: QuestionsRoomProps) {
  const { life } = bundle;
  const q = life.questions;
  const now = useVisibleMinute();
  const [activeKind, setActiveKind] = useState<string | null>(null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const rawCandidates = useMemoryCandidatesStore((s) => s.items);
  const scopedAgentId = life.identity.agentId || 'luca';
  const candidates = useMemo(
    () =>
      bundle.source === 'sample'
        ? EMPTY_CANDIDATES
        : rawCandidates.filter(
            (c) => (c.agent_id || 'luca') === scopedAgentId && c.status === 'pending',
          ),
    [bundle.source, rawCandidates, scopedAgentId],
  );
  const pinCandidate = useMemoryCandidatesStore((s) => s.pin);
  const commitCandidate = useMemoryCandidatesStore((s) => s.commit);
  const rejectCandidate = useMemoryCandidatesStore((s) => s.reject);

  useEffect(() => {
    if (!selectedItemId) return;
    setActiveKind(null);
    const frame = window.requestAnimationFrame(() => {
      const node = rowRefs.current.get(selectedItemId);
      node?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedItemId, q.asked, q.answered]);

  const kindCards = useMemo(() => {
    const keys = new Set<string>(DEFAULT_KINDS);
    for (const [k, n] of Object.entries(q.byKind)) {
      if (n > 0) keys.add(k);
    }
    return [...keys]
      .sort((a, b) => (ASK_ORDER[a] ?? 9) - (ASK_ORDER[b] ?? 9))
      .map((kind) => ({
        kind,
        count: q.byKind[kind] ?? q.asked.filter((item) => item.kind === kind).length,
        title: askLabel(kind)[0],
        description: askLabel(kind)[1],
      }));
  }, [q.asked, q.byKind]);

  const openList = useMemo(
    () => (activeKind ? q.asked.filter((item) => item.kind === activeKind) : q.asked),
    [activeKind, q.asked],
  );

  const answeredList = useMemo(
    () =>
      activeKind
        ? q.answered.filter((item) => item.kind === activeKind)
        : q.answered,
    [activeKind, q.answered],
  );

  const toggleKind = (kind: string) => {
    setActiveKind((cur) => (cur === kind ? null : kind));
  };

  const hasNothing =
    q.asked.length === 0 && q.answered.length === 0 && candidates.length === 0;

  return (
    <div data-testid="mnemos-questions">
      <p className="poly-mnemos-note-k">
        Questions the memory puts to {life.identity.name || 'the mind'} as memories
        fade or settle &mdash; not questions for you.
        {activeKind && ASK[activeKind]?.[1] ? ` ${ASK[activeKind][1]}` : ''}
      </p>

      {/* 4-column toggle plate grid */}
      <div className="poly-mnemos-kinds" role="group" aria-label="Filter by question kind">
        {kindCards.map((card) => (
          <button
            key={card.kind}
            type="button"
            className="poly-mnemos-kindb"
            aria-pressed={activeKind === card.kind}
            onClick={() => toggleKind(card.kind)}
            data-testid={`mnemos-kind-${card.kind}`}
          >
            <b>{card.count.toLocaleString('en-US')}</b>
            <span>{card.title}</span>
          </button>
        ))}
      </div>

      {/* Pending cloud memory candidate review queue (when present) */}
      {candidates.length > 0 ? (
        <section style={{ marginBottom: 32 }} aria-label="Suggested memories to keep">
          <h2 className="poly-mnemos-group-label">
            <span>Suggested memories for your review</span>
            <span className="poly-mnemos-group-count">
              {candidates.length.toLocaleString('en-US')}
            </span>
          </h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {candidates.map((cand) => {
              const d = atDate(cand.created_at);
              return (
                <div key={cand.id} className="poly-mnemos-plate" style={{ gap: 8 }}>
                  <div className="poly-mnemos-row-meta">
                    <span className="tag">
                      {cand.candidate_type === 'pin' ? 'standing' : cand.memory_type}
                    </span>
                    {d ? <span>{shortDay(d, now)}</span> : null}
                    <span>{Math.round((cand.confidence ?? 0) * 100)}%</span>
                  </div>
                  <p className="poly-mnemos-words" style={{ fontSize: '0.9rem' }}>
                    {cand.content}
                  </p>
                  {cand.rationale ? (
                    <p className="poly-mnemos-faint" style={{ margin: 0 }}>
                      {cand.rationale}
                    </p>
                  ) : null}
                  <div className="poly-mnemos-acts" style={{ marginTop: 4 }}>
                    <button
                      type="button"
                      className="poly-mnemos-btn poly-mnemos-btn--main"
                      onClick={() => void commitCandidate(cand.id)}
                    >
                      Keep
                    </button>
                    <button
                      type="button"
                      className="poly-mnemos-btn"
                      onClick={() => void pinCandidate(cand.id)}
                    >
                      Keep standing
                    </button>
                    <button
                      type="button"
                      className="poly-mnemos-btn"
                      onClick={() => void rejectCandidate(cand.id)}
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {hasNothing ? (
        <p className="poly-mnemos-empty">
          Nothing is open. As memories age, questions gather here to ask what stayed
          true or what they taught.
        </p>
      ) : (
        <>
          {/* Open asks */}
          <section aria-label="Open questions">
            <h2 className="poly-mnemos-group-label">
              <span>Open</span>
              {openList.length > 0 ? (
                <span className="poly-mnemos-group-count">
                  {openList.length.toLocaleString('en-US')}
                </span>
              ) : null}
            </h2>
            {openList.length === 0 ? (
              <p className="poly-mnemos-quiet" style={{ margin: '8px 0 0' }}>
                {activeKind ? 'None open in this kind.' : 'No open questions.'}
              </p>
            ) : (
              <ul className="poly-mnemos-rows">
                {openList.map((item) => {
                  const d = atDate(item.at);
                  const isSelected = selectedItemId === item.id;
                  const canOpen = Boolean(item.about);
                  return (
                    <li key={item.id}>
                      <button
                        ref={(node) => {
                          if (node) rowRefs.current.set(item.id, node);
                          else rowRefs.current.delete(item.id);
                        }}
                        type="button"
                        className="poly-mnemos-rowb"
                        disabled={!canOpen}
                        aria-current={isSelected ? 'true' : undefined}
                        style={!canOpen ? { cursor: 'default' } : undefined}
                        onClick={() => {
                          if (item.about) onGoTo('memories', item.about);
                        }}
                      >
                        <span className="poly-mnemos-row-meta">
                          <span className="tag">{askLabel(item.kind)[0]}</span>
                          <span>{putTo(item.shown)}</span>
                          {d ? <span>{shortDay(d, now)}</span> : null}
                        </span>
                        <span
                          className="poly-mnemos-row-words"
                          style={{ WebkitLineClamp: 3 }}
                        >
                          {question(item.prompt)}
                        </span>
                        {item.excerpt ? (
                          <span
                            className="poly-mnemos-faint"
                            style={{ display: 'block', marginTop: 4 }}
                          >
                            {item.excerpt}
                          </span>
                        ) : null}
                        {item.proposedContent ? (
                          <span
                            className="poly-mnemos-faint"
                            style={{
                              display: 'block',
                              marginTop: 4,
                              color: 'var(--ink-2)',
                            }}
                          >
                            Suggested wording: {item.proposedContent}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Answered asks */}
          {answeredList.length > 0 ? (
            <section style={{ marginTop: 36 }} aria-label="Answered questions">
              <h2 className="poly-mnemos-group-label">
                <span>Answered</span>
                <span className="poly-mnemos-group-count">
                  {answeredList.length.toLocaleString('en-US')}
                </span>
              </h2>
              <ul className="poly-mnemos-rows">
                {answeredList.map((item, i) => {
                  const key = answeredKey(item);
                  const d = atDate(item.at);
                  const canOpen = Boolean(item.about);
                  return (
                    <li key={`${key}:${i}`}>
                      <button
                        ref={(node) => {
                          if (node) rowRefs.current.set(key, node);
                          else rowRefs.current.delete(key);
                        }}
                        type="button"
                        className="poly-mnemos-rowb"
                        disabled={!canOpen}
                        aria-current={selectedItemId === key ? 'true' : undefined}
                        style={!canOpen ? { cursor: 'default' } : undefined}
                        onClick={() => {
                          if (item.about) onGoTo('memories', item.about);
                        }}
                      >
                        <span className="poly-mnemos-row-meta">
                          <span className="tag">{askLabel(item.kind)[0]}</span>
                          {d ? <span>{shortDay(d, now)}</span> : null}
                        </span>
                        <span className="poly-mnemos-row-words">
                          {question(item.prompt)}
                        </span>
                        {item.answer ? (
                          <span
                            style={{
                              display: 'block',
                              marginTop: 4,
                              fontSize: '0.84375rem',
                              lineHeight: 1.5,
                              color: 'var(--ink-2)',
                            }}
                          >
                            {item.answer}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

export default QuestionsRoom;
