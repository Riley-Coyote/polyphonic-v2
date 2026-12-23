import { useEffect } from 'react';
import { useImportStore, type PipelineStage } from '@/stores/importStore';
import { useAuthStore } from '@/stores/authStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useNavigate } from 'react-router-dom';

const STAGE_LABELS: Record<PipelineStage, string> = {
  idle: '',
  filtering: 'Analyzing conversations...',
  parsing: 'Parsing...',
  extracting: 'Extracting memories',
  synthesizing: 'Synthesizing narrative',
  profiling: 'Deep analysis',
  complete: 'Import complete',
  error: 'Import failed',
};

export default function ImportProgressBanner() {
  const { stage, processedChunks, totalChunks, memoriesCreated, pipelineDetail, error, importId, dismissed, dismiss, reset, syncImportStatus } = useImportStore();
  const user = useAuthStore((s) => s.user);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const navigate = useNavigate();

  useEffect(() => {
    if (!user || !importId || stage !== 'profiling') return;
    const refresh = () => {
      void syncImportStatus(user.id, activeAgentId);
    };
    refresh();
    const interval = window.setInterval(refresh, 5000);
    return () => window.clearInterval(interval);
  }, [activeAgentId, importId, stage, syncImportStatus, user]);

  if (stage === 'idle' || stage === 'filtering' || dismissed) return null;

  const isActive = !['complete', 'error'].includes(stage);
  const progress = stage === 'extracting' && totalChunks > 0
    ? Math.round((processedChunks / totalChunks) * 100)
    : stage === 'synthesizing' ? 85
    : stage === 'profiling' ? 92
    : stage === 'complete' ? 100
    : 0;

  return (
    <div
      role={stage === 'error' ? 'alert' : 'status'}
      style={{
        minHeight: 36,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '6px 14px',
        background: 'var(--bg-elevated)',
        borderBottom: '1px solid var(--border-subtle)',
        flexShrink: 0,
        minWidth: 0,
        overflow: 'hidden',
        animation: 'viewFadeIn 0.3s ease-out both',
      }}
    >
      {/* Pulse dot */}
      {isActive && (
        <div style={{
          width: 6, height: 6, borderRadius: '50%',
          background: 'var(--luca)',
          animation: 'pulse-thread 1.5s ease-in-out infinite',
          flexShrink: 0,
        }} />
      )}

      {/* Label */}
      <span
        style={{
          fontSize: 12,
          color: stage === 'error' ? 'hsl(var(--destructive))' : 'var(--text-secondary)',
          whiteSpace: 'nowrap',
          flexShrink: 0,
          fontWeight: stage === 'error' ? 500 : undefined,
        }}
      >
        {STAGE_LABELS[stage]}
      </span>

      {/* Error detail */}
      {stage === 'error' && error && (
        <span
          title={error}
          style={{
            fontSize: 11,
            color: 'hsl(var(--destructive))',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: '1 1 0',
          }}
        >
          {error}
        </span>
      )}

      {/* Detail */}
      {pipelineDetail && isActive && (
        <span
          title={pipelineDetail}
          style={{
            fontSize: 11,
            color: 'var(--text-ghost)',
            fontFamily: 'var(--font-mono)',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: '0 1 auto',
          }}
        >
          {pipelineDetail}
        </span>
      )}

      {/* Progress bar */}
      {isActive && (
        <div style={{ flex: '1 1 48px', minWidth: 32, maxWidth: 200, height: 3, background: 'var(--bg-surface)', borderRadius: 2, overflow: 'hidden' }}>
          <div style={{
            width: `${progress}%`,
            height: '100%',
            background: 'var(--text-ghost)',
            borderRadius: 2,
            transition: 'width 0.6s ease-out',
          }} />
        </div>
      )}

      {/* Memories counter */}
      {memoriesCreated > 0 && (
        <span
          style={{
            fontSize: 11,
            color: 'var(--text-ghost)',
            fontFamily: 'var(--font-mono)',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {memoriesCreated} memories
        </span>
      )}

      {/* Spacer */}
      {!(stage === 'error' && error) && <div style={{ flex: 1, minWidth: 0 }} />}

      {/* View details link */}
      <button
        type="button"
        onClick={() => navigate(isDesktopShell ? '/settings/portability' : '/import')}
        className="cursor-pointer"
        style={{
          fontSize: 11,
          color: 'var(--text-tertiary)',
          background: 'none',
          border: 'none',
          fontFamily: 'var(--font-sans)',
          padding: 0,
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
      >
        View details
      </button>

      {/* Dismiss */}
      {!isActive && (
        <button
          type="button"
          aria-label="Dismiss import status"
          onClick={() => { dismiss(); if (stage === 'complete') setTimeout(reset, 500); }}
          className="cursor-pointer"
          style={{
            fontSize: 14,
            color: 'var(--text-ghost)',
            background: 'none',
            border: 'none',
            padding: '0 4px',
            lineHeight: 1,
            flexShrink: 0,
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}
