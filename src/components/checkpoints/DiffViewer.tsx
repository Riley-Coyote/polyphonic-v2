import React from 'react';
import { Pill } from '@/components/ui/luca';
import type { DiffHunk } from '@/stores/checkpointStore';

interface Props {
  hunks?: DiffHunk[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export default function DiffViewer({ hunks, loading, error, onRetry }: Props) {
  if (loading) {
    return <div className="diff-viewer diff-viewer--loading" role="status">Loading diff…</div>;
  }
  if (error) {
    return (
      <div
        className="diff-viewer diff-viewer--empty"
        role="alert"
        style={{ color: 'hsl(var(--destructive))', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
      >
        <span>Could not load diff: {error}</span>
        {onRetry && <Pill size="xs" variant="ghost" onClick={onRetry}>Retry</Pill>}
      </div>
    );
  }
  if (!hunks || hunks.length === 0) {
    return <div className="diff-viewer diff-viewer--empty">No diff content.</div>;
  }
  return (
    <div className="diff-viewer">
      {hunks.map((h, i) => (
        <div key={i} className="diff-hunk">
          <div className="diff-hunk-header">
            @@ -{h.oldStart} +{h.newStart} @@
          </div>
          {h.lines.map((ln, j) => (
            <div key={j} className={`diff-line diff-line--${ln.type}`}>
              <span className="diff-line__num">{ln.oldNum ?? ''}</span>
              <span className="diff-line__num">{ln.newNum ?? ''}</span>
              <span className="diff-line__gutter" aria-hidden="true" />
              <span className="diff-line__text">{ln.text}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
