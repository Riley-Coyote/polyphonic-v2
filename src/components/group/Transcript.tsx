import React, { useCallback, useEffect, useRef } from 'react';
import { useGroupSessionStore } from '@/stores/groupSessionStore';

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

const PIN_THRESHOLD_PX = 64;

export default function Transcript() {
  const transcript = useGroupSessionStore((s) => s.transcript);
  const ref = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef(true);

  const handleScroll = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= PIN_THRESHOLD_PX;
  }, []);

  const lastText = transcript[transcript.length - 1]?.text;

  useEffect(() => {
    const el = ref.current;
    if (!el || !pinnedRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [transcript.length, lastText]);

  return (
    <div
      className="transcript"
      ref={ref}
      role="log"
      aria-live="polite"
      onScroll={handleScroll}
    >
      {transcript.length === 0 && (
        <div className="transcript-empty">Awaiting conversation…</div>
      )}
      {transcript.map((e) => (
        <div
          key={e.id}
          className="transcript-entry"
          data-agent={e.agent}
          data-partial={e.partial ? 'true' : undefined}
        >
          <span className="transcript-time">{formatTime(e.ts)}</span>
          <span className="transcript-role">{e.agent}</span>
          <span className="transcript-body">{e.text}</span>
        </div>
      ))}
    </div>
  );
}
