import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, X } from 'lucide-react';
import {
  ASK,
  KIND,
  answeredKey,
  atDate,
  beliefKey,
  fieldState,
  firstLine,
  herbariumOf,
  lifeOf,
  lifeWords,
  longDay,
  putTo,
  question,
  readingsOf,
  relationLabel,
  shortDay,
  signedBy,
  tagsOf,
  type MnemosRoomId,
  type NotebookBundle,
  type NotebookMemory,
} from '@/lib/mnemos';
import { formatClockTime } from '@/lib/formatTime';
import { SpecimenFamily } from '../SpecimenFamily';
import { useVisibleMinute } from './useVisibleMinute';

const LazySensoryLinkedStrip = lazy(() =>
  import('@/features/sensory-memory/SensoryMemoryGallery').then((m) => ({
    default: m.SensoryLinkedStrip,
  })),
);

const TIES_SHOWN = 24;

export interface MemoryInspectorPaneProps {
  memory: NotebookMemory;
  bundle: NotebookBundle;
  canStepPrev: boolean;
  canStepNext: boolean;
  onStepPrev: () => void;
  onStepNext: () => void;
  onClose: () => void;
  onOpenMemory: (id: string) => void;
  onSeeInMind: (id: string) => void;
  onGoTo: (room: MnemosRoomId, itemId?: string | null) => void;
  onCorrect: (id: string, nextContent: string, prevContent: string) => Promise<void>;
  onForget: (id: string) => Promise<void>;
}

function fullStamp(iso: string | null | undefined): string {
  const d = atDate(iso);
  if (!d) return '';
  return `${longDay(d)}, ${formatClockTime(d)}`;
}

/**
 * Sticky 424px right inspector plate matching the standalone MCP Notebook
 * (`notebook-dark.png` & `notebook.png`) with the generous interactive
 * `<SpecimenFamily>` Haeckel engraving, 5-column JetBrains Mono readings,
 * honest `Correct it` inline editor, red `Let it go` alertdialog confirm,
 * and expandable disclosures.
 */
export function MemoryInspectorPane({
  memory,
  bundle,
  canStepPrev,
  canStepNext,
  onStepPrev,
  onStepNext,
  onClose,
  onOpenMemory,
  onSeeInMind,
  onGoTo,
  onCorrect,
  onForget,
}: MemoryInspectorPaneProps) {
  const { life } = bundle;
  const allMemories = bundle.memories.memories;
  const now = useVisibleMinute();

  const [mode, setMode] = useState<'read' | 'edit' | 'confirm-forget'>('read');
  const [draft, setDraft] = useState(memory.content);
  const [busy, setBusy] = useState(false);
  const [showAllTies, setShowAllTies] = useState(false);
  const editRef = useRef<HTMLTextAreaElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMode('read');
    setDraft(memory.content);
    setBusy(false);
    setShowAllTies(false);
  }, [memory.id, memory.content]);

  useEffect(() => {
    if (mode === 'edit') {
      window.requestAnimationFrame(() => editRef.current?.focus());
    } else if (mode === 'confirm-forget') {
      window.requestAnimationFrame(() => confirmBtnRef.current?.focus());
    }
  }, [mode]);

  const { byId, idSet } = useMemo(() => {
    const map = new Map(allMemories.map((m) => [m.id, m]));
    return { byId: map, idSet: new Set(map.keys()) };
  }, [allMemories]);

  const { lifeSentence, rawLinkCount } = useMemo(() => {
    const source = idSet.has(memory.id) ? allMemories : [memory, ...allMemories];
    const model = herbariumOf(source);
    const idx = model.index.get(memory.id) ?? 0;
    const fam = lifeOf(model, idx);
    return {
      lifeSentence: lifeWords(model, idx, fam),
      rawLinkCount: model.cells[idx]?.links ?? (memory.ties?.length ?? 0),
    };
  }, [allMemories, idSet, memory]);

  const readings = useMemo(() => readingsOf(memory, idSet), [memory, idSet]);

  const ties = useMemo(
    () => (memory.ties ?? []).filter((t) => byId.has(t[0])),
    [byId, memory.ties],
  );

  const beliefs = useMemo(
    () =>
      life.beliefs
        .map((belief) => ({ belief, key: beliefKey(belief) }))
        .filter(({ belief }) => (belief.supports ?? []).includes(memory.id)),
    [life.beliefs, memory.id],
  );

  const hours = useMemo(
    () =>
      life.hours.filter(
        (h) =>
          h.trail.woke.includes(memory.id) ||
          h.trail.waiting.includes(memory.id) ||
          h.trail.reached.includes(memory.id),
      ),
    [life.hours, memory.id],
  );

  const asked = useMemo(
    () => life.questions.asked.filter((q) => q.about === memory.id),
    [life.questions.asked, memory.id],
  );

  const answered = useMemo(
    () =>
      life.questions.answered
        .map((q) => ({ q, key: answeredKey(q) }))
        .filter(({ q }) => q.about === memory.id),
    [life.questions.answered, memory.id],
  );

  const tags = useMemo(
    () => tagsOf(memory, life.identity.model),
    [life.identity.model, memory],
  );

  const bornDate = atDate(memory.born);
  const topDate = bornDate ? shortDay(bornDate, now) : '';
  const signature = signedBy(memory, life.identity);
  const correctedDate = atDate(memory.corrected);
  const correctedStamp = correctedDate ? shortDay(correctedDate, now) : null;
  const field = fieldState(draft);
  const canSaveEdit =
    field.canSend && draft.trim() !== memory.content.trim() && !busy;

  const submitEdit = async () => {
    if (!canSaveEdit) return;
    setBusy(true);
    try {
      await onCorrect(memory.id, draft.trim(), memory.content);
      setMode('read');
    } catch {
      /* toast shown by hook; keep draft open so user never loses words */
    } finally {
      setBusy(false);
    }
  };

  const confirmForget = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onForget(memory.id);
      setMode('read');
    } catch {
      setBusy(false);
    }
  };

  const totalAsks = asked.length + answered.length;
  const shownTies = showAllTies ? ties : ties.slice(0, TIES_SHOWN);

  return (
    <article
      className="poly-mnemos-inspector"
      aria-label="Opened memory"
      data-testid="mnemos-memory-inspector"
    >
      {/* Top bar: date · tags · recalled | ↑ ↓ × */}
      <div className="poly-mnemos-inspector-top">
        <div className="poly-mnemos-row-meta">
          {topDate ? <span>{topDate}</span> : null}
          {tags.slice(0, 2).map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
          {(memory.recalls ?? 0) > 0 ? (
            <span>recalled {(memory.recalls ?? 0).toLocaleString('en-US')}&times;</span>
          ) : null}
        </div>
        <div className="poly-mnemos-inspector-nav">
          <button
            type="button"
            className="poly-mnemos-icon-btn"
            aria-label="Previous memory"
            disabled={!canStepPrev}
            onClick={onStepPrev}
          >
            <ChevronUp size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="poly-mnemos-icon-btn"
            aria-label="Next memory"
            disabled={!canStepNext}
            onClick={onStepNext}
          >
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="poly-mnemos-icon-btn"
            aria-label="Close memory detail"
            onClick={onClose}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Generous full multi-cell Haeckel distillation family engraving */}
      <SpecimenFamily
        memory={memory}
        allMemories={allMemories}
        onOpenMemory={onOpenMemory}
        minHeight={196}
        maxHeight={248}
      />

      {/* Full memory prose */}
      <p className="poly-mnemos-words" data-testid="mnemos-inspector-content">
        {memory.content}
      </p>

      {/* Conditional "What it changed" */}
      {memory.impact ? (
        <div className="poly-mnemos-changed">
          <span className="poly-mnemos-changed-label">What it changed</span>
          <p>{memory.impact}</p>
        </div>
      ) : null}

      {/* Linked visual & audio memories (renders nothing when none exist) */}
      <Suspense fallback={null}>
        <LazySensoryLinkedStrip
          engramId={memory.id}
          agentId={life.identity.agentId || 'luca'}
          onOpenEngram={onOpenMemory}
        />
      </Suspense>

      {/* Life sentence + 5-col JetBrains Mono readings + signature */}
      <div className="poly-mnemos-about">
        <p className="poly-mnemos-life">{lifeSentence}</p>

        <p className="poly-mnemos-readings" data-testid="mnemos-memory-readings">
          <span>
            <i>strength</i>
            {readings.strength.toFixed(2)}
          </span>
          <span>
            <i>stability</i>
            {readings.stability.toFixed(2)}
          </span>
          <span>
            <i>reach</i>
            {readings.reach.toFixed(2)}
          </span>
          <span>
            <i>links</i>
            {readings.links.toLocaleString('en-US')}
          </span>
          <span>
            <i>recalled</i>
            {readings.recalled.toLocaleString('en-US')}&times;
          </span>
        </p>

        <p className="poly-mnemos-signed">
          {[
            fullStamp(memory.born),
            signature,
            correctedStamp ? `corrected ${correctedStamp}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      {/* Actions: Correct it / Let it go */}
      {mode === 'read' ? (
        <div className="poly-mnemos-acts">
          <button
            type="button"
            className="poly-mnemos-btn"
            data-testid="mnemos-correct-btn"
            onClick={() => {
              setDraft(memory.content);
              setMode('edit');
            }}
          >
            Correct it
          </button>
          <button
            type="button"
            className="poly-mnemos-btn"
            data-testid="mnemos-forget-btn"
            onClick={() => setMode('confirm-forget')}
          >
            Let it go
          </button>
        </div>
      ) : null}

      {/* Inline Correct it editor */}
      {mode === 'edit' ? (
        <div className="poly-mnemos-editor" data-testid="mnemos-correct-editor">
          <label
            htmlFor={`correct-mem-${memory.id}`}
            className="poly-mnemos-changed-label"
          >
            Correct this memory
          </label>
          <textarea
            id={`correct-mem-${memory.id}`}
            ref={editRef}
            className="poly-mnemos-textarea"
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSaveEdit) {
                e.preventDefault();
                void submitEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setMode('read');
              }
            }}
          />
          <div className="poly-mnemos-editor-foot">
            <span
              className={
                field.over
                  ? 'poly-mnemos-editor-hint poly-mnemos-editor-hint--over'
                  : 'poly-mnemos-editor-hint'
              }
            >
              {field.count
                ? field.count
                : 'Your previous wording stays saved in the edit note.'}
            </span>
            <button
              type="button"
              className="poly-mnemos-btn"
              disabled={busy}
              onClick={() => {
                setDraft(memory.content);
                setMode('read');
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="poly-mnemos-btn poly-mnemos-btn--main"
              disabled={!canSaveEdit}
              onClick={() => void submitEdit()}
              data-testid="mnemos-correct-save"
            >
              {busy ? 'Saving…' : 'Save correction'}
            </button>
          </div>
        </div>
      ) : null}

      {/* Inline red Let it go alertdialog */}
      {mode === 'confirm-forget' ? (
        <div
          role="alertdialog"
          aria-labelledby={`forget-title-${memory.id}`}
          aria-describedby={`forget-desc-${memory.id}`}
          className="poly-mnemos-editor"
          data-testid="mnemos-forget-dialog"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !busy) {
              e.preventDefault();
              setMode('read');
            }
          }}
        >
          <strong
            id={`forget-title-${memory.id}`}
            style={{ fontSize: 'var(--text-ui)', color: 'var(--ink-1)', fontWeight: 600 }}
          >
            Let this memory go?
          </strong>
          <p
            id={`forget-desc-${memory.id}`}
            style={{ margin: 0, fontSize: '0.8125rem', lineHeight: 1.5, color: 'var(--ink-2)' }}
          >
            It moves to the archive with zero reach and won&rsquo;t return in recall.
            The row stays in the archive rather than being erased.
          </p>
          <div className="poly-mnemos-editor-foot">
            <button
              type="button"
              className="poly-mnemos-btn"
              disabled={busy}
              onClick={() => setMode('read')}
            >
              Keep it
            </button>
            <button
              ref={confirmBtnRef}
              type="button"
              className="poly-mnemos-btn poly-mnemos-btn--danger"
              disabled={busy}
              onClick={() => void confirmForget()}
              data-testid="mnemos-forget-confirm"
            >
              {busy ? 'Letting go…' : 'Let it go'}
            </button>
          </div>
        </div>
      ) : null}

      {/* Expandable disclosures */}
      <div className="poly-mnemos-alsos">
        <button
          type="button"
          className="poly-mnemos-also-trigger"
          onClick={() => onSeeInMind(memory.id)}
          data-testid="mnemos-see-in-mind"
        >
          <span>See it in the mind</span>
          <span className="poly-mnemos-also-end">
            <ChevronRight size={13} aria-hidden="true" />
          </span>
        </button>

        {ties.length > 0 ? (
          <details className="poly-mnemos-also" data-testid="mnemos-also-ties">
            <summary className="poly-mnemos-also-trigger">
              <span>Tied to</span>
              <span className="poly-mnemos-also-end">
                <span>{ties.length.toLocaleString('en-US')}</span>
                <ChevronRight
                  size={13}
                  className="poly-mnemos-also-chev"
                  aria-hidden="true"
                />
              </span>
            </summary>
            <div className="poly-mnemos-also-body">
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 }}>
                {shownTies.map(([otherId, rel]) => {
                  const other = byId.get(otherId);
                  if (!other) return null;
                  const d = atDate(other.born);
                  return (
                    <li key={`${otherId}:${rel}`}>
                      <button
                        type="button"
                        className="poly-mnemos-group-row"
                        onClick={() => onOpenMemory(otherId)}
                      >
                        <span className="poly-mnemos-group-row-title">
                          {firstLine(other.content, 110)}
                        </span>
                        {d ? (
                          <span className="poly-mnemos-group-row-note">
                            {shortDay(d, now)}
                          </span>
                        ) : null}
                        <span className="poly-mnemos-group-row-summary">
                          {relationLabel(rel)}
                        </span>
                      </button>
                    </li>
                  );
                })}
                {!showAllTies && ties.length > TIES_SHOWN ? (
                  <li>
                    <button
                      type="button"
                      className="poly-mnemos-group-row"
                      onClick={() => setShowAllTies(true)}
                    >
                      <span className="poly-mnemos-group-row-summary">
                        Show {(ties.length - TIES_SHOWN).toLocaleString('en-US')} more
                      </span>
                    </button>
                  </li>
                ) : null}
              </ul>
            </div>
          </details>
        ) : null}

        {beliefs.length > 0 ? (
          <details className="poly-mnemos-also" data-testid="mnemos-also-beliefs">
            <summary className="poly-mnemos-also-trigger">
              <span>Beliefs resting on it</span>
              <span className="poly-mnemos-also-end">
                <span>{beliefs.length.toLocaleString('en-US')}</span>
                <ChevronRight
                  size={13}
                  className="poly-mnemos-also-chev"
                  aria-hidden="true"
                />
              </span>
            </summary>
            <div className="poly-mnemos-also-body">
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 }}>
                {beliefs.map(({ belief, key }) => (
                  <li key={key}>
                    <button
                      type="button"
                      className="poly-mnemos-group-row"
                      onClick={() => onGoTo('beliefs', key)}
                    >
                      <span className="poly-mnemos-group-row-title">
                        {firstLine(belief.text, 120)}
                      </span>
                      {belief.confidence !== undefined ? (
                        <span className="poly-mnemos-group-row-note">
                          held at {Math.round(belief.confidence * 100)}%
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        ) : null}

        {hours.length > 0 ? (
          <details className="poly-mnemos-also" data-testid="mnemos-also-hours">
            <summary className="poly-mnemos-also-trigger">
              <span>In their hours</span>
              <span className="poly-mnemos-also-end">
                <span>{hours.length.toLocaleString('en-US')}</span>
                <ChevronRight
                  size={13}
                  className="poly-mnemos-also-chev"
                  aria-hidden="true"
                />
              </span>
            </summary>
            <div className="poly-mnemos-also-body">
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 }}>
                {hours.map((h) => {
                  const d = atDate(h.start ?? h.end);
                  const role = h.trail.reached.includes(memory.id)
                    ? 'reached for it'
                    : h.trail.waiting.includes(memory.id)
                      ? 'found it waiting, as a question'
                      : 'woke with it in hand';
                  return (
                    <li key={h.id}>
                      <button
                        type="button"
                        className="poly-mnemos-group-row"
                        onClick={() => onGoTo('hours', h.id)}
                      >
                        <span className="poly-mnemos-group-row-title">
                          {KIND[h.kind] ?? 'An hour'}: {role}
                        </span>
                        {d ? (
                          <span className="poly-mnemos-group-row-note">
                            {shortDay(d, now)}
                          </span>
                        ) : null}
                        {h.practice ? (
                          <span className="poly-mnemos-group-row-summary">practice</span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </details>
        ) : null}

        {totalAsks > 0 ? (
          <details className="poly-mnemos-also" data-testid="mnemos-also-questions">
            <summary className="poly-mnemos-also-trigger">
              <span>What their memory asks</span>
              <span className="poly-mnemos-also-end">
                <span>{totalAsks.toLocaleString('en-US')}</span>
                <ChevronRight
                  size={13}
                  className="poly-mnemos-also-chev"
                  aria-hidden="true"
                />
              </span>
            </summary>
            <div className="poly-mnemos-also-body">
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 2 }}>
                {asked.map((q) => (
                  <li key={q.id}>
                    <button
                      type="button"
                      className="poly-mnemos-group-row"
                      onClick={() => onGoTo('questions', q.id)}
                    >
                      <span className="poly-mnemos-group-row-title">
                        {question(q.prompt)}
                      </span>
                      <span className="poly-mnemos-group-row-note">
                        {putTo(q.shown).replace(/\bto it\b/, 'to them')}
                      </span>
                      {ASK[q.kind]?.[0] ? (
                        <span className="poly-mnemos-group-row-summary">
                          {ASK[q.kind][0]}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
                {answered.map(({ q, key }) => {
                  const d = atDate(q.at);
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        className="poly-mnemos-group-row"
                        onClick={() => onGoTo('questions', key)}
                      >
                        <span className="poly-mnemos-group-row-title">
                          {question(q.prompt)}
                        </span>
                        {d ? (
                          <span className="poly-mnemos-group-row-note">
                            {shortDay(d, now)}
                          </span>
                        ) : null}
                        {q.answer ? (
                          <span className="poly-mnemos-group-row-summary">
                            Their answer: {q.answer}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </details>
        ) : null}

        <details className="poly-mnemos-also" data-testid="mnemos-also-legend">
          <summary className="poly-mnemos-also-trigger">
            <span>How to read the figure</span>
            <span className="poly-mnemos-also-end">
              <ChevronRight
                size={13}
                className="poly-mnemos-also-chev"
                aria-hidden="true"
              />
            </span>
          </summary>
          <ul className="poly-mnemos-legend">
            <li>
              Its size is how strongly it&rsquo;s kept. Round, it&rsquo;s a lesson;
              a drop is an experience, its front toward what it became.
            </li>
            <li>
              A spine for each link, as long as the link is strong
              {rawLinkCount > 64 ? ` (its strongest 64 of ${rawLinkCount})` : ''}.
              Barred, it supports; barbed, it contradicts. The stalk joins an
              experience to its lesson.
            </li>
            <li>
              A ring for each doubling of the times it came back. The centre
              grows as it settles. The threads around it reach as far as
              it&rsquo;s easy to reach.
            </li>
            <li>Drawn dashed and hollow, it has gone quiet.</li>
          </ul>
        </details>
      </div>
    </article>
  );
}

export default MemoryInspectorPane;
