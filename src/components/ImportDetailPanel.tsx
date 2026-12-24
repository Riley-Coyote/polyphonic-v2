import { useId, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { useIsMobile } from '@/hooks/use-mobile';

type ImportRecord = {
  id: string;
  agent_id: string;
  status: string;
  pipeline_stage: string | null;
  source_platform: string | null;
  total_conversations: number | null;
  processed_conversations: number | null;
  memories_created: number | null;
  questions_generated: number | null;
  conflicts_detected: number | null;
  file_size_bytes: number | null;
  created_at: string;
  completed_at: string | null;
};

interface Props {
  imp: ImportRecord;
  onClose: () => void;
  onDeleted: () => void;
  onReprofileStarted?: () => void;
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ImportDetailPanel({ imp, onClose, onDeleted, onReprofileStarted }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const isMobile = useIsMobile();
  const { toast } = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reprofiling, setReprofiling] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const confirmDialogRef = useRef<HTMLDivElement>(null);
  const deleteTitleId = useId();
  const deleteDescId = useId();
  const panelTitleId = useId();

  useDialogFocus({
    active: isMobile && !confirmDelete,
    containerRef: panelRef,
    onEscape: onClose,
  });

  useDialogFocus({
    active: confirmDelete,
    containerRef: confirmDialogRef,
    onEscape: () => {
      if (!deleting) setConfirmDelete(false);
    },
  });

  const startedMs = Date.now() - new Date(imp.created_at).getTime();
  const isProcessing = imp.status === 'processing';
  const isStalled = isProcessing && startedMs > 5 * 60 * 1000;

  async function handleCancel() {
    setCancelling(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error('Not authenticated');
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/import-cancel`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ import_id: imp.id }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || `Cancel failed (${res.status})`);
      }
      toast({ title: 'Import cancelled', description: 'The stuck import has been marked failed.' });
      onDeleted();
    } catch (e: unknown) {
      toast({ title: 'Cancel failed', description: e instanceof Error ? e.message : 'Cancel failed', variant: 'destructive' });
    } finally {
      setCancelling(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error('Not authenticated');

      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/delete-import`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ import_id: imp.id }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || `Delete failed (${res.status})`);
      }
      const data = await res.json();
      toast({
        title: 'Import deleted',
        description: `Removed ${data.memories_deleted} memories and ${data.questions_deleted} questions.`,
      });
      onDeleted();
    } catch (e: unknown) {
      toast({ title: 'Delete failed', description: e instanceof Error ? e.message : 'Delete failed', variant: 'destructive' });
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  async function handleReprofile() {
    setReprofiling(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error('Not authenticated');

      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/profile-deep-analysis`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ import_id: imp.id, agent_id: imp.agent_id || 'luca' }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || `Failed (${res.status})`);
      }
      toast({
        title: 'Re-analysis started',
        description: 'Deep analysis is running in the background. Check the Profile page in 3–6 minutes.',
      });
      onReprofileStarted?.();
    } catch (e: unknown) {
      toast({ title: 'Could not start analysis', description: e instanceof Error ? e.message : 'Could not start analysis', variant: 'destructive' });
    } finally {
      setReprofiling(false);
    }
  }

  const panelBody = (
    <div
      ref={panelRef}
      role={isMobile ? 'dialog' : undefined}
      aria-modal={isMobile ? 'true' : undefined}
      aria-labelledby={isMobile ? panelTitleId : undefined}
      tabIndex={isMobile ? -1 : undefined}
      onClick={isMobile ? (e) => e.stopPropagation() : undefined}
      style={{
        width: isMobile ? 'min(360px, 100vw)' : 'min(360px, 42vw)',
        minWidth: isMobile ? 0 : 280,
        maxWidth: '100%',
        height: isMobile ? '100%' : undefined,
        flexShrink: 0,
        borderLeft: isMobile ? 'none' : '1px solid var(--border-subtle)',
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--bg-elevated)',
        boxShadow: isMobile ? '0 16px 40px rgb(0 0 0 / 0.42)' : undefined,
        overflow: 'auto',
        padding: '20px 18px',
        animation: 'viewFadeIn 0.2s var(--ease-out) both',
      }}
    >
      <div className="flex items-center justify-between mb-4">
        <span
          id={panelTitleId}
          className={isDesktopShell ? 'text-[0.6875rem] font-medium' : 'text-[9px] font-semibold uppercase'}
          style={{ letterSpacing: isDesktopShell ? '0.01em' : '0.08em', color: 'var(--text-soft)' }}
        >
          {isDesktopShell
            ? `${(imp.source_platform || 'Unknown').replace(/^./, (c) => c.toUpperCase())} · Manage`
            : `${imp.source_platform || 'unknown'} · manage`}
        </span>
        <button
          type="button"
          aria-label="Close import details"
          onClick={onClose}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-ghost)',
            cursor: 'pointer',
            fontSize: 16,
            minWidth: isMobile ? 44 : 32,
            minHeight: isMobile ? 44 : 32,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 6,
          }}
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>

      <div className="space-y-2 mb-5" style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: 14 }}>
        <Row label="Status" value={imp.status} isDesktopShell={isDesktopShell} />
        <Row label="Stage" value={imp.pipeline_stage || '—'} isDesktopShell={isDesktopShell} />
        <Row label="File size" value={formatBytes(imp.file_size_bytes)} isDesktopShell={isDesktopShell} />
        <Row label="Conversations" value={imp.total_conversations ?? '—'} isDesktopShell={isDesktopShell} />
        <Row label="Memories created" value={imp.memories_created ?? 0} isDesktopShell={isDesktopShell} />
        <Row label="Questions" value={imp.questions_generated ?? 0} isDesktopShell={isDesktopShell} />
        <Row label="Conflicts" value={imp.conflicts_detected ?? 0} isDesktopShell={isDesktopShell} />
        <Row label="Started" value={new Date(imp.created_at).toLocaleString()} isDesktopShell={isDesktopShell} />
        {imp.completed_at && <Row label="Completed" value={new Date(imp.completed_at).toLocaleString()} isDesktopShell={isDesktopShell} />}
      </div>

      <div className="space-y-2">
        {isProcessing && (
          <>
            {isStalled && (
              <div
                role="alert"
                className={isDesktopShell ? 'text-xs px-3 py-2 rounded-lg' : 'text-[11px] px-3 py-2 rounded'}
                style={{
                  background: 'var(--amber-bg, rgba(217, 167, 68, 0.10))',
                  border: isDesktopShell ? 'none' : '1px solid var(--amber-border, rgba(217, 167, 68, 0.25))',
                  color: 'var(--amber-accent)',
                  lineHeight: 1.5,
                }}
              >
                This import looks stalled — no progress in over 5 minutes. Imports run inside
                the browser tab, so closing the tab or losing network stops them. Cancel and
                retry, or wait for the 5-minute auto-reaper.
              </div>
            )}
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling}
              className={isDesktopShell ? 'text-xs px-3 py-2 rounded-lg w-full' : 'text-[11px] px-3 py-2 rounded w-full'}
              style={{
                minHeight: isMobile ? 44 : 36,
                background: isDesktopShell ? 'hsl(var(--mn-hover))' : 'var(--bg-surface)',
                border: isDesktopShell ? 'none' : '1px solid var(--border)',
                color: cancelling ? 'var(--text-ghost)' : 'var(--text-primary)',
                cursor: cancelling ? 'wait' : 'pointer',
              }}
            >
              {cancelling ? 'Cancelling…' : 'Cancel this import'}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={handleReprofile}
          disabled={reprofiling}
          className={isDesktopShell ? 'text-xs px-3 py-2 rounded-lg w-full' : 'text-[11px] px-3 py-2 rounded w-full'}
          style={{
            minHeight: isMobile ? 44 : 36,
            background: isDesktopShell ? 'hsl(var(--mn-hover))' : 'var(--bg-surface)',
            border: isDesktopShell ? 'none' : '1px solid var(--border)',
            color: reprofiling ? 'var(--text-ghost)' : 'var(--text-primary)',
            cursor: reprofiling ? 'wait' : 'pointer',
            transition: 'background-color 150ms ease, color 150ms ease',
          }}
        >
          {reprofiling ? 'Starting analysis…' : 'Re-run psychological profiling'}
        </button>

        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          disabled={deleting}
          className={isDesktopShell ? 'text-xs px-3 py-2 rounded-lg w-full' : 'text-[11px] px-3 py-2 rounded w-full'}
          style={{
            minHeight: isMobile ? 44 : 36,
            background: 'hsl(var(--destructive) / 0.12)',
            border: isDesktopShell ? 'none' : '1px solid hsl(var(--destructive) / 0.30)',
            color: 'hsl(var(--destructive))',
            cursor: deleting ? 'wait' : 'pointer',
          }}
        >
          {deleting ? 'Deleting…' : 'Delete import + memories'}
        </button>

        <div className={isDesktopShell ? 'text-[0.6875rem] mt-2' : 'text-[10px] mt-2'} style={{ color: 'var(--text-ghost)', lineHeight: 1.5 }}>
          Deleting cascades: removes the import, all memories tagged with this import, and curiosity questions
          generated during it. Engrams and beliefs are preserved.
        </div>
      </div>

      {confirmDelete && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 'var(--z-modal, 150)' as unknown as number,
          }}
          onClick={() => {
            if (!deleting) setConfirmDelete(false);
          }}
        >
          <div
            ref={confirmDialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={deleteTitleId}
            aria-describedby={deleteDescId}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            style={{
              background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--bg-elevated)',
              border: isDesktopShell ? 'none' : '1px solid var(--border)',
              borderRadius: isDesktopShell ? 14 : 'var(--radius-md)',
              boxShadow: isDesktopShell ? '0 16px 40px rgb(0 0 0 / 0.42)' : undefined,
              padding: 24,
              maxWidth: 420,
              width: '90%',
            }}
          >
            <div id={deleteTitleId} style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 8 }}>
              Delete this import?
            </div>
            <div id={deleteDescId} style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: 20 }}>
              This will permanently remove the import record, all{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{imp.memories_created ?? 0}</strong> memories
              extracted from it, and any curiosity questions it generated. Engrams and beliefs are preserved.
              This cannot be undone.
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
                className="cursor-pointer"
                style={{
                  minHeight: isMobile ? 44 : 36,
                  padding: '0 16px',
                  background: isDesktopShell ? 'hsl(var(--mn-hover))' : 'var(--bg-surface)',
                  border: isDesktopShell ? 'none' : '1px solid var(--border)',
                  borderRadius: isDesktopShell ? 8 : 'var(--radius-md)',
                  fontSize: isDesktopShell ? '0.8125rem' : 13,
                  color: 'var(--text-secondary)',
                  fontFamily: 'var(--font-sans)',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="cursor-pointer"
                style={{
                  minHeight: isMobile ? 44 : 36,
                  padding: '0 16px',
                  background: 'hsl(var(--destructive))',
                  border: 'none',
                  borderRadius: isDesktopShell ? 8 : 'var(--radius-md)',
                  fontSize: 13,
                  fontWeight: 500,
                  color: 'hsl(var(--destructive-foreground, 0 0% 100%))',
                  fontFamily: 'var(--font-sans)',
                }}
              >
                {deleting ? 'Deleting…' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 80,
          background: 'rgba(0,0,0,0.45)',
          display: 'flex',
          justifyContent: 'flex-end',
        }}
      >
        {panelBody}
      </div>
    );
  }

  return panelBody;
}

function Row({ label, value, isDesktopShell }: { label: string; value: unknown; isDesktopShell: boolean }) {
  return (
    <div className="flex items-center justify-between" style={{ fontSize: isDesktopShell ? '0.75rem' : 11 }}>
      <span style={{ color: 'var(--text-ghost)' }}>{label}</span>
      <span style={{ color: 'var(--text-soft)', fontFamily: 'var(--font-mono)' }}>{String(value)}</span>
    </div>
  );
}
