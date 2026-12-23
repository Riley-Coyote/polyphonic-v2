// Phase L11.b — pending revisions inspector.
//
// Lists pending revisions the active mind has been thinking about but hasn't surfaced
// yet. Power-user surface — most users won't open it, but seeing the queue
// is part of the trust positioning. Users can dismiss revisions (mark
// expired) or jump to the originating thread to let the mind surface them.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { BusyMark, LOADING_REVEAL_DELAY_MS } from '@/components/shell/LoadingLanguage';
import '@/styles/shell-secondary.css';

type RevisionType = 'correction' | 'reconsideration' | 'new_thought' | 'disagreement' | string;

type PendingRevision = {
  id: string;
  thread_id: string;
  source_message_id: string | null;
  revision_type: RevisionType;
  what_was_said: string;
  what_to_say_now: string;
  rationale: string | null;
  status: string;
  created_at: string;
  surfaced_at: string | null;
};

const TYPE_LABEL: Record<string, string> = {
  correction: 'Correction',
  reconsideration: 'Reconsideration',
  new_thought: 'New thought',
  disagreement: 'Disagreement',
};

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export default function ProfileRevisionsView() {
  const user = useAuthStore((s) => s.user);
  const userId = user?.id;
  const navigate = useNavigate();
  const { toast } = useToast();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const activeAgentName = useAgentScopeStore((s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca');
  const [revisions, setRevisions] = useState<PendingRevision[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    void (async () => {
      const { data, error } = await supabase
        .from('pending_revisions')
        .select('id, thread_id, source_message_id, revision_type, what_was_said, what_to_say_now, rationale, status, created_at, surfaced_at')
        .eq('user_id', userId)
        .eq('agent_id', activeAgentId)
        .in('status', ['pending', 'surfaced'])
        .order('created_at', { ascending: false })
        .limit(50);

      if (cancelled || seq !== loadSeqRef.current) return;
      if (error) {
        if (!error.message.toLowerCase().includes('pending_revisions')) {
          toast({ title: 'Could not load revisions', description: error.message, variant: 'destructive' });
        }
        setRevisions([]);
      } else {
        setRevisions((data || []) as PendingRevision[]);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, activeAgentId, toast]);

  async function dismissRevision(id: string) {
    if (!user) return;
    setBusyId(id);
    const { error } = await supabase
      .from('pending_revisions')
      .update({ status: 'expired' })
      .eq('id', id)
      .eq('user_id', user.id)
      .eq('agent_id', activeAgentId);
    setBusyId(null);
    if (error) {
      toast({ title: 'Could not dismiss revision', description: error.message, variant: 'destructive' });
      return;
    }
    setRevisions((prev) => prev.filter((r) => r.id !== id));
  }

  const grouped = useMemo(() => {
    const buckets: Record<'pending' | 'surfaced', PendingRevision[]> = {
      pending: [],
      surfaced: [],
    };
    for (const r of revisions) {
      if (r.status === 'pending') buckets.pending.push(r);
      else if (r.status === 'surfaced') buckets.surfaced.push(r);
    }
    return buckets;
  }, [revisions]);

  if (isDesktopShell) {
    return (
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden poly-sec poly-sec--revisions">
        <div className="poly-sec-scroll">
          <div className="poly-sec-inner">
            <div className="poly-sec-head">
              <h1 className="poly-sec-title">What {activeAgentName}&apos;s been reconsidering</h1>
              <p className="poly-sec-sub">
                Sometimes {activeAgentName} re-reads what they said earlier and wants to change something.
                Those reconsiderations live here until they&apos;re surfaced or expire.
              </p>
            </div>

            {loading ? (
              <BusyMark label="Loading revisions…" delayMs={LOADING_REVEAL_DELAY_MS} />
            ) : revisions.length === 0 ? (
              <div className="poly-sec-empty">
                Nothing pending. {activeAgentName} isn&apos;t sitting with second thoughts right now.
              </div>
            ) : (
              <>
                {grouped.pending.length > 0 && (
                  <section className="poly-sec-section">
                    <div className="poly-sec-label">
                      <span>Pending</span>
                      <span className="poly-sec-count">{grouped.pending.length}</span>
                    </div>
                    <div className="poly-sec-plate poly-sec-plate--rows">
                      {grouped.pending.map((rev) => (
                        <RevisionCard
                          key={rev.id}
                          revision={rev}
                          busy={busyId === rev.id}
                          isDesktopShell
                          onDismiss={() => void dismissRevision(rev.id)}
                          onOpenThread={() => navigate(`/chat/${rev.thread_id}`)}
                        />
                      ))}
                    </div>
                  </section>
                )}
                {grouped.surfaced.length > 0 && (
                  <section className="poly-sec-section">
                    <div className="poly-sec-label">
                      <span>Already surfaced</span>
                      <span className="poly-sec-count">{grouped.surfaced.length}</span>
                    </div>
                    <div className="poly-sec-plate poly-sec-plate--rows">
                      {grouped.surfaced.map((rev) => (
                        <RevisionCard
                          key={rev.id}
                          revision={rev}
                          busy={busyId === rev.id}
                          isDesktopShell
                          onDismiss={() => void dismissRevision(rev.id)}
                          onOpenThread={() => navigate(`/chat/${rev.thread_id}`)}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
      <div
        className="profile-page-frame"
        style={{ padding: 'clamp(20px, 4vw, 44px) clamp(16px, 4vw, 48px) 80px', maxWidth: 980 }}
      >
        <div style={{ marginBottom: 36 }}>
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 10,
              letterSpacing: 'var(--track-mono)',
              color: 'var(--text-ghost)',
              textTransform: 'uppercase',
              marginBottom: 12,
            }}
          >
            § L4 / revisions
          </div>
          <h1
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 'clamp(26px, 5vw, 42px)',
              lineHeight: 1.06,
              color: 'var(--text-primary)',
              margin: 0,
            }}
          >
            What {activeAgentName}&apos;s been reconsidering
          </h1>
          <p
            style={{
              color: 'var(--text-body)',
              fontSize: 14,
              lineHeight: 1.7,
              maxWidth: 660,
              margin: '16px 0 0',
            }}
          >
            Sometimes {activeAgentName} will re-read what they said earlier and want to change something. Those reconsiderations live here until they&apos;re surfaced or expire.
          </p>
        </div>

        {loading ? (
          <p style={{ color: 'var(--text-ghost)', fontSize: 14 }}>Loading revisions...</p>
        ) : revisions.length === 0 ? (
          <section style={{ borderTop: '1px solid var(--border-faint)', padding: '28px 0' }}>
            <p style={{ color: 'var(--text-ghost)', fontSize: 14, lineHeight: 1.7, margin: 0 }}>
              Nothing pending. {activeAgentName} isn&apos;t sitting with second thoughts right now.
            </p>
          </section>
        ) : (
          <>
            {grouped.pending.length > 0 && (
              <section>
                <div style={sectionLabelStyle}>Pending</div>
                {grouped.pending.map((rev) => (
                  <RevisionCard
                    key={rev.id}
                    revision={rev}
                    busy={busyId === rev.id}
                    onDismiss={() => void dismissRevision(rev.id)}
                    onOpenThread={() => navigate(`/chat/${rev.thread_id}`)}
                  />
                ))}
              </section>
            )}
            {grouped.surfaced.length > 0 && (
              <section style={{ marginTop: 36 }}>
                <div style={sectionLabelStyle}>Already surfaced</div>
                {grouped.surfaced.map((rev) => (
                  <RevisionCard
                    key={rev.id}
                    revision={rev}
                    busy={busyId === rev.id}
                    onDismiss={() => void dismissRevision(rev.id)}
                    onOpenThread={() => navigate(`/chat/${rev.thread_id}`)}
                  />
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function RevisionCard({
  revision,
  busy,
  isDesktopShell = false,
  onDismiss,
  onOpenThread,
}: {
  revision: PendingRevision;
  busy: boolean;
  isDesktopShell?: boolean;
  onDismiss: () => void;
  onOpenThread: () => void;
}) {
  const typeLabel = TYPE_LABEL[revision.revision_type] || revision.revision_type;
  return (
    <article
      style={
        isDesktopShell
          ? { padding: '18px 20px' }
          : { borderTop: '1px solid var(--border-faint)', padding: '24px 0 28px' }
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-start gap-4">
        <div className="min-w-0 flex-1">
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: isDesktopShell ? '0.6875rem' : 9,
              letterSpacing: isDesktopShell ? '0.01em' : 'var(--track-mono)',
              color: 'var(--text-ghost)',
              textTransform: isDesktopShell ? 'none' : 'uppercase',
              marginBottom: 10,
            }}
          >
            {typeLabel} · {formatTime(revision.created_at)}
            {revision.status === 'surfaced' && revision.surfaced_at && ` · surfaced ${formatTime(revision.surfaced_at)}`}
          </div>
          <div style={{ marginBottom: 12 }}>
            <div style={labelStyle}>What they said</div>
            <p style={quoteStyle}>{revision.what_was_said}</p>
          </div>
          <div style={{ marginBottom: 12 }}>
            <div style={labelStyle}>What they would say now</div>
            <p style={{ ...quoteStyle, color: 'var(--text-primary)' }}>{revision.what_to_say_now}</p>
          </div>
          {revision.rationale && (
            <div style={{ marginBottom: 4 }}>
              <div style={labelStyle}>Reason</div>
              <p style={{ ...quoteStyle, fontStyle: 'italic' }}>{revision.rationale}</p>
            </div>
          )}
        </div>
        <div className="flex flex-row sm:flex-col gap-2 shrink-0 sm:min-w-[140px]">
          <button
            type="button"
            onClick={onOpenThread}
            className={isDesktopShell ? 'poly-sec-btn-primary' : undefined}
            style={isDesktopShell ? undefined : primaryButtonStyle}
            disabled={busy}
          >
            Open thread
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className={isDesktopShell ? 'set-btn compact' : undefined}
            style={isDesktopShell ? undefined : ghostButtonStyle}
            disabled={busy}
          >
            {busy ? 'Dismissing…' : 'Dismiss'}
          </button>
        </div>
      </div>
    </article>
  );
}

const sectionLabelStyle: React.CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 10,
  letterSpacing: 'var(--track-mono)',
  color: 'var(--text-ghost)',
  textTransform: 'uppercase',
  marginBottom: 4,
};

const labelStyle: React.CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 9,
  letterSpacing: 'var(--track-mono)',
  color: 'var(--text-ghost)',
  textTransform: 'uppercase',
  marginBottom: 4,
};

const quoteStyle: React.CSSProperties = {
  margin: 0,
  color: 'var(--text-body)',
  fontSize: 14,
  lineHeight: 1.65,
  maxWidth: 720,
  overflowWrap: 'anywhere',
};

const primaryButtonStyle: React.CSSProperties = {
  border: '1px solid var(--border-faint)',
  borderRadius: 8,
  background: 'var(--surface-raised)',
  color: 'var(--text-primary)',
  padding: '8px 12px',
  fontSize: 12.5,
};

const ghostButtonStyle: React.CSSProperties = {
  border: '1px solid var(--border-faint)',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--text-tertiary)',
  padding: '8px 12px',
  fontSize: 12.5,
};
