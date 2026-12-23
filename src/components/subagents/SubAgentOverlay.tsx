import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { useSubAgentStore } from '@/stores/subAgentStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';

function formatAgentName(name: string): string {
  if (!name) return name;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function formatTime(ts: number, now: number): string {
  const diff = Math.max(0, now - ts);
  if (diff < 1000) return 'now';
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h`;
}

function formatDuration(start: number | null, end: number | null, now: number): string {
  if (!start) return '—';
  const endT = end ?? now;
  const ms = Math.max(0, endT - start);
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms / 6000) / 10}m`;
}

export default function SubAgentOverlay() {
  const parentAgent = useSubAgentStore((s) => s.overlayOpenForParent);
  const overlayThreadId = useSubAgentStore((s) => s.overlayThreadId);
  const agents = useSubAgentStore((s) => s.agents);
  const events = useSubAgentStore((s) => s.events);
  const selectedId = useSubAgentStore((s) => s.selectedAgentId);
  const select = useSubAgentStore((s) => s.select);
  const close = useSubAgentStore((s) => s.closeOverlay);
  const cancel = useSubAgentStore((s) => s.cancel);
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const panelRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const handleEscape = useCallback(() => close(), [close]);

  useDialogFocus({
    active: !!parentAgent,
    containerRef: panelRef,
    initialFocusRef: closeButtonRef,
    onEscape: handleEscape,
  });

  const children = useMemo(
    () => Object.values(agents)
      .filter((a) => a.parentAgent === parentAgent && (!overlayThreadId || a.threadId === overlayThreadId))
      .sort((a, b) => a.family.localeCompare(b.family)),
    [agents, parentAgent, overlayThreadId],
  );

  const hasActiveChild = useMemo(
    () => Boolean(parentAgent) && children.some((a) => a.state === 'active'),
    [parentAgent, children],
  );

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!hasActiveChild) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasActiveChild]);

  const scopedEvents = useMemo(
    () =>
      events
        .filter((e) => {
          if (e.agentId) {
            const agent = agents[e.agentId];
            return Boolean(
              agent
              && agent.parentAgent === parentAgent
              && (!overlayThreadId || agent.threadId === overlayThreadId),
            );
          }
          return Boolean(
            e.parentAgent === parentAgent
            && (!overlayThreadId || e.threadId === overlayThreadId),
          );
        })
        .slice(0, 40),
    [events, agents, parentAgent, overlayThreadId],
  );

  if (!parentAgent) return null;

  const selected = selectedId ? agents[selectedId] : null;

  return (
    <aside
      ref={panelRef}
      className="overlay-panel"
      data-open="true"
      role="dialog"
      aria-modal="true"
      aria-label={`Sub-agents of ${parentAgent}`}
      tabIndex={-1}
    >
      <header className="overlay-header">
        <span className="overlay-crumb">
          {isDesktopShell ? `Sub-agents · ${formatAgentName(parentAgent)}` : `SUB-AGENTS / ${parentAgent.toUpperCase()}`}
        </span>
        <button ref={closeButtonRef} type="button" className="overlay-close-btn" onClick={close} aria-label="Close overlay">
          ×
        </button>
      </header>

      <section className="overlay-section">
        <h3 className="overlay-section-title">Lanes</h3>
        <div className="overlay-gantt">
          {children.length === 0 && <div className="overlay-empty" style={{ fontSize: 10, color: 'var(--text-ghost)' }}>No sub-agents active.</div>}
          {children.map((a) => (
            <button
              key={a.id}
              type="button"
              className={`gantt-lane${selectedId === a.id ? ' gantt-lane--selected' : ''}`}
              data-family={a.family}
              data-state={a.state}
              onClick={() => select(a.id)}
            >
              <span className="gantt-dot" aria-hidden="true" />
              <span className="gantt-name">{a.family}</span>
              <span className="gantt-track">
                <span
                  className="gantt-fill"
                  data-active={a.state === 'active' ? 'true' : undefined}
                  style={{ width: `${Math.round(a.progress * 100)}%` }}
                />
              </span>
              <span className="gantt-duration">{formatDuration(a.startedAt, a.endedAt, now)}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="overlay-section">
        <h3 className="overlay-section-title">Event log</h3>
        <ol className="overlay-events">
          {scopedEvents.map((e, idx) => {
              const age = idx < 5 ? 'fresh' : idx < 15 ? 'aged' : 'ancient';
              return (
                <li key={e.id} className="overlay-event" data-age={age}>
                  <span className="overlay-event-time">{formatTime(e.ts, now)}</span>
                  <span className="overlay-event-dot" aria-hidden="true" />
                  <span className="overlay-event-agent">{e.agentName}</span>
                  <span className="overlay-event-text" title={e.text}>{e.text}</span>
                </li>
              );
            })}
        </ol>
      </section>

      <section className="overlay-section">
        <h3 className="overlay-section-title">Selected</h3>
        {!selected ? (
          <div className="overlay-empty" style={{ fontSize: 10, color: 'var(--text-ghost)' }}>Pick a lane to see detail.</div>
        ) : (
          <div className="overlay-detail">
            <div className="overlay-detail__row"><span className="overlay-detail__k">family</span><span className="overlay-detail__v">{selected.family}</span></div>
            <div className="overlay-detail__row"><span className="overlay-detail__k">state</span><span className="overlay-detail__v">{selected.state}</span></div>
            <div className="overlay-detail__row"><span className="overlay-detail__k">task</span><span className="overlay-detail__v">{selected.task}</span></div>
            <div className="overlay-detail__row"><span className="overlay-detail__k">duration</span><span className="overlay-detail__v">{formatDuration(selected.startedAt, selected.endedAt, now)}</span></div>
            <div className="overlay-detail__row"><span className="overlay-detail__k">progress</span><span className="overlay-detail__v">{Math.round(selected.progress * 100)}%</span></div>
            {(selected.state === 'active' || selected.state === 'queued') && (
              <button type="button" className="overlay-detail__cancel" onClick={() => cancel(selected.id)}>
                Cancel {selected.family}
              </button>
            )}
          </div>
        )}
      </section>
    </aside>
  );
}
