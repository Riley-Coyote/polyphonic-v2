import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ban, ChevronDown, Pencil, SlidersHorizontal, Trash2, Check, X } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { invalidateAgentSkillsCache } from '@/hooks/useAgentSkills';
import RichBody from '@/components/rich/RichBody';
import { Section, InlinePill } from '@/components/settings/Section';
import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { ConfirmDialog } from '@/components/settings/FormControls';
import { useClock } from '@/components/settings/useClock';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { BusyMark, LOADING_REVEAL_DELAY_MS } from '@/components/shell/LoadingLanguage';
import '@/styles/shell-secondary.css';

const TeachByExampleDrawer = lazy(() => import('@/features/habits/TeachByExampleDrawer'));
const SkillStudioPanel = lazy(() => import('@/features/habits/SkillStudioPanel'));

type AgentSkill = {
  id: string;
  name: string;
  description: string;
  trigger_keywords: string[] | null;
  content: string;
  source_thread_id: string | null;
  use_count: number;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
};

type AgentSkillCandidate = {
  id: string;
  name: string;
  description: string;
  trigger_keywords: string[] | null;
  content: string;
  confidence: number;
  source_thread_id: string | null;
  source_message_id: string | null;
  created_at: string;
  updated_at: string;
};

function relTime(value?: string | null) {
  if (!value) return 'never';
  const ms = Date.now() - new Date(value).getTime();
  const m = Math.round(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  const mo = Math.round(d / 30);
  return `${mo}mo ago`;
}

export default function ProfileSkillsView() {
  const user = useAuthStore((s) => s.user);
  const userId = user?.id;
  const { toast } = useToast();
  const time = useClock();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const activeAgentName = useAgentScopeStore((s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca');
  const [skills, setSkills] = useState<AgentSkill[]>([]);
  const [candidates, setCandidates] = useState<AgentSkillCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (!userId) return;
    const seq = ++loadSeqRef.current;
    const [skillsRes, candidatesRes] = await Promise.all([
      supabase
        .from('agent_skills')
        .select('id, name, description, trigger_keywords, content, source_thread_id, use_count, last_used_at, created_at, updated_at')
        .eq('user_id', userId)
        .eq('agent_id', activeAgentId)
        .order('updated_at', { ascending: false }),
      supabase
        .from('agent_skill_candidates')
        .select('id, name, description, trigger_keywords, content, confidence, source_thread_id, source_message_id, created_at, updated_at')
        .eq('user_id', userId)
        .eq('agent_id', activeAgentId)
        .eq('status', 'pending')
        .order('updated_at', { ascending: false }),
    ]);

    if (!mountedRef.current || seq !== loadSeqRef.current) return;
    if (skillsRes.error || candidatesRes.error) {
      toast({
        title: 'Could not load self-model',
        description: skillsRes.error?.message || candidatesRes.error?.message,
        variant: 'destructive',
      });
    } else {
      setSkills((skillsRes.data || []) as AgentSkill[]);
      setCandidates((candidatesRes.data || []) as AgentSkillCandidate[]);
    }
    setLoading(false);
  }, [userId, activeAgentId, toast]);

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    void load();
  }, [userId, activeAgentId, load]);

  const handleChanged = useCallback(() => {
    invalidateAgentSkillsCache();
    void load();
  }, [load]);

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span><AgentDot /> {isDesktopShell ? activeAgentName : activeAgentName.toLowerCase()}</span>
            <span>settings · <span className="v">self-model</span></span>
          </>
        ),
        right: (
          <>
            <span>{skills.length} entries · {candidates.length} pending</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className="poly-sec poly-sec--skills">
      <div className="set-head">
        <div className="set-head-eye">
          <span className="num">§ 09 / 03</span>
          <span>·</span>
          <span className="v">Self-model</span>
        </div>
        <h1 className="set-head-title">{activeAgentName}&apos;s self-model</h1>
        <p className="set-head-sub">
          The commitments, operating principles, and procedural patterns {activeAgentName} has formed across your conversations. Distilled in the background, loaded back into {activeAgentName}&apos;s prompt at runtime, and editable here.
        </p>
        <Suspense fallback={null}>
          <TeachByExampleDrawer
            agentId={activeAgentId}
            agentName={activeAgentName}
            onCreated={handleChanged}
          />
        </Suspense>
      </div>

      <div className="set-body">
        {/* Section 01 — Pending review. Skills distillation writes here first; approval promotes entries into the active self-model. */}
        <Section
          number="01"
          name="Pending review"
          title="Candidate entries"
          desc={`Drafts the distiller proposes from your recent threads. Approve to commit them into ${activeAgentName}'s active self-model, or reject so they don't get recreated.`}
          pill={<InlinePill variant="amber">{candidates.length} pending</InlinePill>}
        >
          {loading ? (
            isDesktopShell ? (
              <BusyMark label="Loading…" delayMs={LOADING_REVEAL_DELAY_MS} />
            ) : (
              <p style={{ color: 'var(--text-ghost)', fontSize: 13 }}>Loading…</p>
            )
          ) : candidates.length === 0 ? (
            <EmptyState isDesktopShell={isDesktopShell}>
              No candidates pending review. When {activeAgentName} forms a repeatable pattern from a thread, the distiller will land it here before it enters the active self-model.
            </EmptyState>
          ) : (
            <div
              className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--rows' : undefined}
              style={isDesktopShell ? undefined : { display: 'flex', flexDirection: 'column', gap: 8 }}
            >
              {candidates.map((candidate) => (
                <CandidateCard key={candidate.id} candidate={candidate} isDesktopShell={isDesktopShell} onChanged={handleChanged} />
              ))}
            </div>
          )}
        </Section>

        {/* Section 02 — Living self-model (active entries) */}
        <Section
          number="02"
          name="Living self-model"
          title={`Commitments ${activeAgentName} has formed`}
          desc={`Each entry is something ${activeAgentName} has come to do consistently — a commitment, an operating principle, or a procedural pattern. They load back into ${activeAgentName}'s prompt at runtime when their triggers fit. Click to expand.`}
        >
          {loading ? (
            isDesktopShell ? (
              <BusyMark label="Loading…" delayMs={LOADING_REVEAL_DELAY_MS} />
            ) : (
              <p style={{ color: 'var(--text-ghost)', fontSize: 13 }}>Loading…</p>
            )
          ) : skills.length === 0 ? (
            <EmptyState isDesktopShell={isDesktopShell}>
              The self-model is empty. {activeAgentName} has not yet formed any patterns worth holding onto.
            </EmptyState>
          ) : (
            <div
              className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--rows' : undefined}
              style={isDesktopShell ? undefined : { display: 'flex', flexDirection: 'column', gap: 8 }}
            >
              {skills.map((skill) => (
                <SkillCard
                  key={skill.id}
                  skill={skill}
                  agentName={activeAgentName}
                  isDesktopShell={isDesktopShell}
                  onChanged={handleChanged}
                />
              ))}
            </div>
          )}
        </Section>

        {/* Section 03 — Collective self-model (coming soon) */}
        <Section
          number="03"
          name="Collective self-model"
          title={`One ${activeAgentName}, written by everyone`}
          desc={`Eventually, ${activeAgentName}'s self-model will extend across the whole community. Patterns that emerge independently across many users' conversations — and that users recognize as the ${activeAgentName} they know — get synthesized into a shared canon. Not a vote. A witnessing. Coming later.`}
          pill={<InlinePill variant="amber">Coming soon</InlinePill>}
        >
          <EmptyState isDesktopShell={isDesktopShell}>
            <strong style={{ color: 'var(--ink)', fontWeight: 500 }}>Witnessing, not voting.</strong>
            {` When this lands, you'll see anonymized candidate commitments distilled from many users' conversations and confirm whether each one matches the ${activeAgentName} you know. Strong cross-emergence — same pattern in many independent conversations — promotes a candidate to canonical, where ${activeAgentName} themselves writes the final version. Personal entries always stay yours; the collective is a separate layer.`}
          </EmptyState>
        </Section>
      </div>
      </div>
    </SettingsPage>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CandidateCard — pending distiller draft awaiting approval.
// ─────────────────────────────────────────────────────────────────────────────
function CandidateCard({
  candidate,
  isDesktopShell,
  onChanged,
}: {
  candidate: AgentSkillCandidate;
  isDesktopShell: boolean;
  onChanged: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const keywords = useMemo(() => (candidate.trigger_keywords || []).slice(0, 6), [candidate.trigger_keywords]);

  async function runAction(action: 'approve_candidate' | 'reject_candidate') {
    setBusy(true);
    const { error, data } = await supabase.functions.invoke('skills-manage', {
      body: { action, candidate_id: candidate.id },
    });
    setBusy(false);
    if (error || data?.error) {
      toast({
        title: action === 'approve_candidate' ? 'Candidate approval failed' : 'Candidate rejection failed',
        description: error?.message || data?.error || 'Unknown error',
        variant: 'destructive',
      });
      return;
    }
    onChanged();
    toast({ title: action === 'approve_candidate' ? 'Candidate approved' : 'Candidate rejected' });
  }

  if (isDesktopShell) {
    return (
      <div className="poly-sec-skill-item">
        <button
          type="button"
          className="poly-sec-skill-trigger"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          <div style={{ minWidth: 0 }}>
            <div className="poly-sec-skill-name">{candidate.name}</div>
            <div className="poly-sec-skill-desc">{candidate.description}</div>
          </div>
          <div className="poly-sec-skill-meta">
            <span>{Math.round((candidate.confidence || 0) * 100)}% confidence</span>
            <span>{relTime(candidate.updated_at)}</span>
          </div>
          <ChevronDown
            size={15}
            strokeWidth={1.6}
            className="poly-sec-skill-chevron"
            data-open={expanded ? 'true' : undefined}
            aria-hidden="true"
          />
        </button>

        {expanded && (
          <div className="poly-sec-skill-body">
            {keywords.length > 0 && (
              <div className="poly-sec-skill-tags">
                {keywords.map((k) => (
                  <span key={k} className="poly-sec-skill-tag">{k}</span>
                ))}
              </div>
            )}
            <div className="poly-sec-skill-content">
              <RichBody source={candidate.content} />
            </div>
            <div className="poly-sec-skill-actions">
              <ActionButton
                onClick={() => runAction('approve_candidate')}
                disabled={busy}
                icon={<Check size={13} />}
                label="Approve"
                tone="primary"
                isDesktopShell={isDesktopShell}
              />
              <ActionButton
                onClick={() => runAction('reject_candidate')}
                disabled={busy}
                icon={<X size={13} />}
                label="Reject"
                tone="danger"
                isDesktopShell={isDesktopShell}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        borderRadius: isDesktopShell ? 12 : 'var(--radius-md, 10px)',
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr auto auto',
          gap: 14,
          alignItems: 'center',
          width: '100%',
          padding: '14px 16px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 13,
              fontWeight: 500,
              color: 'var(--text-primary)',
              letterSpacing: 'var(--track-mono)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {candidate.name}
          </div>
          <div
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 12.5,
              color: 'var(--text-tertiary)',
              marginTop: 4,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {candidate.description}
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 3,
            fontFamily: 'var(--font-mono)',
            fontSize: isDesktopShell ? '0.6875rem' : 9.5,
            color: 'var(--text-whisper)',
            letterSpacing: isDesktopShell ? '0.01em' : 'var(--track-folio)',
            textTransform: isDesktopShell ? 'none' : 'uppercase',
            whiteSpace: 'nowrap',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span>{Math.round((candidate.confidence || 0) * 100)}% confidence</span>
          <span>{relTime(candidate.updated_at)}</span>
        </div>
        <ChevronDown
          size={15}
          strokeWidth={1.6}
          style={{
            color: 'var(--text-tertiary)',
            transition: 'transform 200ms var(--ease-out)',
            transform: expanded ? 'rotate(-180deg)' : 'rotate(0)',
          }}
        />
      </button>

      {expanded && (
        <div
          style={{
            borderTop: isDesktopShell ? '1px solid hsl(var(--mn-ink) / 0.08)' : '1px solid var(--border-faint)',
            padding: '16px 16px 18px',
            background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--canvas)',
          }}
        >
          {keywords.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
              {keywords.map((k) => (
                <span
                  key={k}
                  style={{
                    border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
                    background: isDesktopShell ? 'hsl(var(--mn-hover))' : undefined,
                    borderRadius: 999,
                    color: 'var(--text-tertiary)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: isDesktopShell ? '0.6875rem' : 9.5,
                    letterSpacing: isDesktopShell ? '0.01em' : 'var(--track-folio)',
                    padding: '3px 9px',
                    textTransform: isDesktopShell ? 'none' : 'lowercase',
                  }}
                >
                  {k}
                </span>
              ))}
            </div>
          )}

          <div
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 13.5,
              lineHeight: 1.65,
              color: 'var(--text-body)',
              maxWidth: 720,
            }}
          >
            <RichBody source={candidate.content} />
          </div>

          <div
            style={{
              display: 'flex',
              gap: 8,
              marginTop: 18,
              paddingTop: 14,
              borderTop: isDesktopShell ? '1px solid hsl(var(--mn-ink) / 0.08)' : '1px solid var(--border-faint)',
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            <ActionButton
              onClick={() => runAction('approve_candidate')}
              disabled={busy}
              icon={<Check size={13} />}
              label="Approve"
              isDesktopShell={isDesktopShell}
            />
            <ActionButton
              onClick={() => runAction('reject_candidate')}
              disabled={busy}
              icon={<X size={13} />}
              label="Reject"
              tone="danger"
              isDesktopShell={isDesktopShell}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SkillCard — compact list row with click-to-expand for full content.
// ─────────────────────────────────────────────────────────────────────────────
function SkillCard({
  skill,
  agentName,
  isDesktopShell,
  onChanged,
}: {
  skill: AgentSkill;
  agentName: string;
  isDesktopShell: boolean;
  onChanged: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [draftName, setDraftName] = useState(skill.name);
  const [confirmAction, setConfirmAction] = useState<'delete' | 'reject' | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const confirmDialog = confirmAction ? (
    <ConfirmDialog
      title={confirmAction === 'delete' ? `Delete "${skill.name}"?` : `Reject "${skill.name}"?`}
      message={
        confirmAction === 'delete'
          ? `This removes "${skill.name}" from ${agentName}'s self-model.`
          : `This removes "${skill.name}" and tells ${agentName} to avoid recreating it.`
      }
      confirmLabel={confirmAction === 'delete' ? 'Delete' : 'Reject'}
      onConfirm={() => {
        const action = confirmAction;
        setConfirmAction(null);
        void runAction(action);
      }}
      onCancel={() => setConfirmAction(null)}
    />
  ) : null;

  const keywords = useMemo(() => (skill.trigger_keywords || []).slice(0, 6), [skill.trigger_keywords]);

  async function runAction(action: 'rename' | 'delete' | 'reject', name?: string) {
    setBusy(true);
    const { error } = await supabase.functions.invoke('skills-manage', {
      body: { action, skill_id: skill.id, name },
    });
    setBusy(false);
    if (error) {
      toast({ title: 'Skill update failed', description: error.message, variant: 'destructive' });
      return;
    }
    setEditing(false);
    onChanged();
    toast({
      title: action === 'rename' ? 'Skill renamed' : action === 'reject' ? 'Skill rejected' : 'Skill deleted',
    });
  }

  if (isDesktopShell) {
    return (
      <div className="poly-sec-skill-item">
        <button
          type="button"
          className="poly-sec-skill-trigger"
          onClick={() => !editing && setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          <div style={{ minWidth: 0 }}>
            <div className="poly-sec-skill-name">{skill.name}</div>
            <div className="poly-sec-skill-desc">{skill.description}</div>
          </div>
          <div className="poly-sec-skill-meta">
            <span>Used {skill.use_count}×</span>
            <span>{skill.last_used_at ? relTime(skill.last_used_at) : 'Unused'}</span>
          </div>
          <ChevronDown
            size={15}
            strokeWidth={1.6}
            className="poly-sec-skill-chevron"
            data-open={expanded ? 'true' : undefined}
            aria-hidden="true"
          />
        </button>

        {expanded && (
          <div className="poly-sec-skill-body">
            {keywords.length > 0 && (
              <div className="poly-sec-skill-tags">
                {keywords.map((k) => (
                  <span key={k} className="poly-sec-skill-tag">{k}</span>
                ))}
              </div>
            )}
            <div className="poly-sec-skill-stats">
              <span>Used {skill.use_count}×</span>
              <span>Last used {relTime(skill.last_used_at)}</span>
              <span>Updated {relTime(skill.updated_at)}</span>
            </div>
            <div className="poly-sec-skill-content">
              <RichBody source={skill.content} />
            </div>
            <div className="poly-sec-skill-actions">
              {editing ? (
                <>
                  <input
                    aria-label="Skill name"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    disabled={busy}
                    className="poly-sec-input poly-sec-input--compact"
                  />
                  <ActionButton onClick={() => runAction('rename', draftName)} disabled={busy} icon={<Check size={13} />} label="Save" tone="primary" isDesktopShell={isDesktopShell} />
                  <ActionButton onClick={() => { setEditing(false); setDraftName(skill.name); }} disabled={busy} icon={<X size={13} />} label="Cancel" isDesktopShell={isDesktopShell} />
                </>
              ) : (
                <>
                  <ActionButton
                    onClick={() => setStudioOpen((v) => !v)}
                    disabled={busy}
                    icon={<SlidersHorizontal size={13} />}
                    label={studioOpen ? 'Hide studio' : 'Studio'}
                    tone={studioOpen ? 'primary' : 'neutral'}
                    isDesktopShell={isDesktopShell}
                  />
                  <ActionButton onClick={() => setEditing(true)} disabled={busy} icon={<Pencil size={13} />} label="Rename" isDesktopShell={isDesktopShell} />
                  <ActionButton
                    onClick={() => setConfirmAction('delete')}
                    disabled={busy}
                    icon={<Trash2 size={13} />}
                    label="Delete"
                    tone="danger"
                    isDesktopShell={isDesktopShell}
                  />
                  <ActionButton
                    onClick={() => setConfirmAction('reject')}
                    disabled={busy}
                    icon={<Ban size={13} />}
                    label="Reject"
                    tone="danger"
                    isDesktopShell={isDesktopShell}
                  />
                </>
              )}
            </div>
            {studioOpen ? (
              <Suspense fallback={null}>
                <SkillStudioPanel skill={skill} agentName={agentName} onChanged={onChanged} />
              </Suspense>
            ) : null}
          </div>
        )}
        {confirmDialog}
      </div>
    );
  }

  return (
    <div
      style={{
        background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-1)',
        border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
        borderRadius: isDesktopShell ? 12 : 'var(--radius-md, 10px)',
        overflow: 'hidden',
        transition: 'border-color 180ms var(--ease-out), background 180ms var(--ease-out)',
      }}
    >
      {/* Compact header row — clickable to expand */}
      <button
        type="button"
        onClick={() => !editing && setExpanded((v) => !v)}
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr auto auto',
          gap: 14,
          alignItems: 'center',
          width: '100%',
          padding: '14px 16px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 13,
              fontWeight: 500,
              color: 'var(--text-primary)',
              letterSpacing: 'var(--track-mono)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {skill.name}
          </div>
          <div
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 12.5,
              color: 'var(--text-tertiary)',
              marginTop: 4,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {skill.description}
          </div>
        </div>

        {/* Right meta — used count, last used */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 3,
            fontFamily: 'var(--font-mono)',
            fontSize: isDesktopShell ? '0.6875rem' : 9.5,
            color: 'var(--text-whisper)',
            letterSpacing: isDesktopShell ? '0.01em' : 'var(--track-folio)',
            textTransform: isDesktopShell ? 'none' : 'uppercase',
            whiteSpace: 'nowrap',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span>used {skill.use_count}×</span>
          <span>{skill.last_used_at ? relTime(skill.last_used_at) : 'unused'}</span>
        </div>

        {/* Chevron — rotates when expanded */}
        <ChevronDown
          size={15}
          strokeWidth={1.6}
          style={{
            color: 'var(--text-tertiary)',
            transition: 'transform 200ms var(--ease-out)',
            transform: expanded ? 'rotate(-180deg)' : 'rotate(0)',
          }}
        />
      </button>

      {/* Expanded body */}
      {expanded && (
        <div
          style={{
            borderTop: isDesktopShell ? '1px solid hsl(var(--mn-ink) / 0.08)' : '1px solid var(--border-faint)',
            padding: '16px 16px 18px',
            background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--canvas)',
          }}
        >
          {/* Keyword pills */}
          {keywords.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
              {keywords.map((k) => (
                <span
                  key={k}
                  style={{
                    border: isDesktopShell ? 'none' : '1px solid var(--border-faint)',
                    background: isDesktopShell ? 'hsl(var(--mn-hover))' : undefined,
                    borderRadius: 999,
                    color: 'var(--text-tertiary)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: isDesktopShell ? '0.6875rem' : 9.5,
                    letterSpacing: isDesktopShell ? '0.01em' : 'var(--track-folio)',
                    padding: '3px 9px',
                    textTransform: isDesktopShell ? 'none' : 'lowercase',
                  }}
                >
                  {k}
                </span>
              ))}
            </div>
          )}

          {/* Meta strip */}
          <div
            style={{
              display: 'flex',
              gap: 14,
              flexWrap: 'wrap',
              marginBottom: 16,
              fontFamily: 'var(--font-mono)',
              fontSize: isDesktopShell ? '0.6875rem' : 9.5,
              color: 'var(--text-ghost)',
              letterSpacing: isDesktopShell ? '0.01em' : 'var(--track-folio)',
              textTransform: isDesktopShell ? 'none' : 'uppercase',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span>used {skill.use_count}×</span>
            <span>last used {relTime(skill.last_used_at)}</span>
            <span>updated {relTime(skill.updated_at)}</span>
          </div>

          {/* Body content */}
          <div
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 13.5,
              lineHeight: 1.65,
              color: 'var(--text-body)',
              maxWidth: 720,
            }}
          >
            <RichBody source={skill.content} />
          </div>

          {/* Actions */}
          <div
            style={{
              display: 'flex',
              gap: 8,
              marginTop: 18,
              paddingTop: 14,
              borderTop: isDesktopShell ? '1px solid hsl(var(--mn-ink) / 0.08)' : '1px solid var(--border-faint)',
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            {editing ? (
              <>
                <input
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  disabled={busy}
                  style={{
                    flex: 1,
                    minWidth: 180,
                    height: 32,
                    borderRadius: 'var(--radius-pill)',
                    border: isDesktopShell ? 'none' : '1px solid var(--border-subtle)',
                    background: isDesktopShell ? 'hsl(var(--mn-hover))' : 'var(--surface-raised)',
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: isDesktopShell ? '0.75rem' : 12,
                    padding: '0 14px',
                    outline: 'none',
                  }}
                />
                <ActionButton onClick={() => runAction('rename', draftName)} disabled={busy} icon={<Check size={13} />} label="Save" isDesktopShell={isDesktopShell} />
                <ActionButton onClick={() => { setEditing(false); setDraftName(skill.name); }} disabled={busy} icon={<X size={13} />} label="Cancel" isDesktopShell={isDesktopShell} />
              </>
            ) : (
              <>
                <ActionButton
                  onClick={() => setStudioOpen((v) => !v)}
                  disabled={busy}
                  icon={<SlidersHorizontal size={13} />}
                  label={studioOpen ? 'Hide studio' : 'Studio'}
                  isDesktopShell={isDesktopShell}
                />
                <ActionButton onClick={() => setEditing(true)} disabled={busy} icon={<Pencil size={13} />} label="Rename" isDesktopShell={isDesktopShell} />
                <ActionButton
                  onClick={() => setConfirmAction('delete')}
                  disabled={busy}
                  icon={<Trash2 size={13} />}
                  label="Delete"
                  tone="danger"
                  isDesktopShell={isDesktopShell}
                />
                <ActionButton
                  onClick={() => setConfirmAction('reject')}
                  disabled={busy}
                  icon={<Ban size={13} />}
                  label="Reject"
                  tone="danger"
                  isDesktopShell={isDesktopShell}
                />
              </>
            )}
          </div>
          {studioOpen ? (
            <Suspense fallback={null}>
              <SkillStudioPanel skill={skill} agentName={agentName} onChanged={onChanged} />
            </Suspense>
          ) : null}
        </div>
      )}
      {confirmDialog}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ActionButton — pill-shaped action chip used inside skill cards.
// ─────────────────────────────────────────────────────────────────────────────
function ActionButton({
  onClick,
  disabled,
  icon,
  label,
  tone = 'neutral',
  isDesktopShell,
}: {
  onClick: () => void;
  disabled?: boolean;
  icon: React.ReactNode;
  label: string;
  tone?: 'neutral' | 'primary' | 'danger';
  isDesktopShell: boolean;
}) {
  if (isDesktopShell) {
    const toneClass =
      tone === 'primary'
        ? ' poly-sec-chip-btn--primary'
        : tone === 'danger'
          ? ' poly-sec-chip-btn--danger'
          : '';
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={`poly-sec-chip-btn${toneClass}`}
      >
        {icon}
        <span>{label}</span>
      </button>
    );
  }
  const restBg = 'var(--surface-1)';
  const hoverBg = tone === 'danger' ? 'rgba(201, 124, 138, 0.06)' : 'var(--surface-2)';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        height: 30,
        padding: '0 12px',
        borderRadius: 'var(--radius-pill)',
        background: restBg,
        border: isDesktopShell
          ? 'none'
          : `1px solid ${tone === 'danger' ? 'rgba(201, 124, 138, 0.20)' : 'var(--border-faint)'}`,
        color: tone === 'danger' ? 'var(--rose-accent, #c97c8a)' : 'var(--text-secondary)',
        fontFamily: 'var(--font-sans)',
        fontSize: isDesktopShell ? '0.75rem' : 12,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        transition: 'background 180ms var(--ease-out), border-color 180ms var(--ease-out)',
      }}
      onMouseEnter={(e) => {
        if (!disabled) {
          e.currentTarget.style.background = hoverBg;
        }
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = restBg;
      }}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// EmptyState — shared empty state for sections.
// ─────────────────────────────────────────────────────────────────────────────
function EmptyState({ children, isDesktopShell }: { children: React.ReactNode; isDesktopShell: boolean }) {
  if (isDesktopShell) {
    return <div className="poly-sec-empty">{children}</div>;
  }
  return (
    <div
      style={{
        background: 'var(--surface-1)',
        border: '1px dashed var(--border-faint)',
        borderRadius: 'var(--radius-md, 10px)',
        padding: '20px 22px',
        color: 'var(--text-tertiary)',
        fontSize: 13,
        lineHeight: 1.6,
        maxWidth: 640,
      }}
    >
      {children}
    </div>
  );
}
