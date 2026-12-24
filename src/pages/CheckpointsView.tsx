import React, { useEffect } from 'react';
import '@/styles/workspace-features.css';
import { useLocation } from 'react-router-dom';
import { EmptyState, Pill } from '@/components/ui/luca';
import CheckpointTimeline from '@/components/checkpoints/CheckpointTimeline';
import CompareBar from '@/components/checkpoints/CompareBar';
import { useAuthStore } from '@/stores/authStore';
import { useCheckpointStore } from '@/stores/checkpointStore';
import { useShellStore } from '@/stores/shellStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';

export default function CheckpointsView() {
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const load = useCheckpointStore((s) => s.load);
  const subscribe = useCheckpointStore((s) => s.subscribe);
  const loading = useCheckpointStore((s) => s.loading);
  const error = useCheckpointStore((s) => s.error);
  const checkpoints = useCheckpointStore((s) => s.checkpoints);
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);

  useEffect(() => {
    if (!user) return;
    void load(user.id);
    const unsub = subscribe(user.id);
    return unsub;
  }, [user, load, subscribe]);

  const showCompareBar = checkpoints.length >= 2;

  useEffect(() => {
    if (!isDesktopShell) return;
    const ownerPath = location.pathname;
    setLip({
      title: 'Checkpoints',
      ownerPath,
      actionsNode: showCompareBar ? <CompareBar /> : null,
    });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [isDesktopShell, location.pathname, setLip, clearLip, showCompareBar]);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden" style={{ animation: 'viewFadeIn var(--dur-normal) var(--ease-out) both' }}>
      {isDesktopShell ? (
        <h1 className="sr-only">Checkpoints</h1>
      ) : (
        <header className="cp-page-header">
          <h1 className="cp-page-title">Checkpoints</h1>
          <div style={{ flex: 1 }} />
          {showCompareBar ? <CompareBar /> : null}
        </header>
      )}
      <div className="cp-page-body">
        {loading && <div role="status" style={{ color: 'var(--text-secondary)', fontSize: 12 }}>Loading checkpoints…</div>}
        {!loading && error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '12px 14px',
              borderRadius: 10,
              background: 'hsl(var(--mn-raised, 0 0% 10%))',
              color: 'hsl(var(--destructive))',
              fontSize: 13,
              marginBottom: 14,
            }}
          >
            <span>Could not load checkpoints: {error}</span>
            {user && (
              <Pill size="xs" variant="ghost" onClick={() => void load(user.id)}>
                Retry
              </Pill>
            )}
          </div>
        )}
        {!loading && !error && checkpoints.length === 0 && (
          <EmptyState
            text="No checkpoints yet"
            hint="They'll appear here as work progresses."
          />
        )}
        {!loading && checkpoints.length > 0 && <CheckpointTimeline />}
      </div>
    </div>
  );
}
