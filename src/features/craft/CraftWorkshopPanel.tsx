import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Pause,
  Play,
  Plus,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { ExternalDraftCardData } from '@/components/drafts/ExternalDraftCard';
import {
  approveCraftProject,
  cancelCraftProject,
  listCraftProjects,
  pauseCraftProject,
  proposeCraftProject,
  resumeCraftProject,
  runCraftStepNow,
  steerCraftProject,
} from './api';
import type {
  CraftArtifact,
  CraftKind,
  CraftMilestone,
  CraftProject,
  CraftStatus,
  CraftWorkLog,
} from './types';
import './CraftWorkshopPanel.css';

const ExternalDraftCard = lazy(() => import('@/components/drafts/ExternalDraftCard'));

export interface CraftWorkshopPanelProps {
  agentId: string;
  agentName: string;
  isPreview?: boolean;
}

const STATUS_LABELS: Record<CraftStatus, string> = {
  proposed: 'Proposed',
  active: 'Active',
  paused: 'Paused',
  awaiting_feedback: 'Needs input',
  completed: 'Completed',
  cancelled: 'Cancelled',
  budget_paused: 'Budget cap',
};

const KIND_LABELS: Record<CraftKind, string> = {
  research: 'Research',
  art: 'Art',
  writing: 'Writing',
  build: 'Build',
  synthesis: 'Synthesis',
};

type FilterId = 'all' | 'proposed' | 'active' | 'paused' | 'completed';

const PREVIEW_PROJECTS: CraftProject[] = [
  {
    id: 'preview-craft-1',
    user_id: 'preview',
    agent_id: 'luca',
    thread_id: null,
    project_id: null,
    title: 'Field study on calm personal interfaces',
    brief: 'Collect primary architectural references, compare tonal density approaches, and deliver a concise synthesis dossier.',
    kind: 'research',
    status: 'active',
    target_days: 3,
    max_daily_steps: 2,
    max_total_steps: 12,
    steps_completed: 4,
    daily_steps_used: 1,
    daily_steps_date: '2026-12-20',
    current_milestone_index: 1,
    working_state: { notes: 'Collected 6 primary reference essays; synthesizing design constraints next.' },
    next_work_at: '2026-12-20T18:00:00.000Z',
    notify_on_milestone: false,
    notify_on_complete: true,
    lease_until: null,
    created_at: '2026-12-19T12:00:00.000Z',
    updated_at: '2026-12-20T06:00:00.000Z',
  },
];

function formatShortTime(value: string | null): string {
  if (!value) return 'Unscheduled';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Unscheduled';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export default function CraftWorkshopPanel({
  agentId,
  agentName,
  isPreview = false,
}: CraftWorkshopPanelProps) {
  const [projects, setProjects] = useState<CraftProject[]>(() => (isPreview ? PREVIEW_PROJECTS : []));
  const [milestonesByProject, setMilestonesByProject] = useState<Record<string, CraftMilestone[]>>({});
  const [logsByProject, setLogsByProject] = useState<Record<string, CraftWorkLog[]>>({});
  const [artifactsByProject, setArtifactsByProject] = useState<Record<string, CraftArtifact[]>>({});
  const [draftsByProject, setDraftsByProject] = useState<Record<string, ExternalDraftCardData[]>>({});

  const [loading, setLoading] = useState(!isPreview);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterId>('all');

  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [kind, setKind] = useState<CraftKind>('research');
  const [targetDays, setTargetDays] = useState(3);
  const [maxDailySteps, setMaxDailySteps] = useState(2);
  const [maxTotalSteps, setMaxTotalSteps] = useState(12);
  const [milestonesText, setMilestonesText] = useState('');
  const [notifyOnMilestone, setNotifyOnMilestone] = useState(false);
  const [notifyOnComplete, setNotifyOnComplete] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [openLogs, setOpenLogs] = useState<Record<string, boolean>>({});
  const [steeringId, setSteeringId] = useState<string | null>(null);
  const [steeringText, setSteeringText] = useState('');
  const [previewArtifact, setPreviewArtifact] = useState<Record<string, string | null>>({});
  const loadSeqRef = useRef(0);
  const briefVoiceId = useId();
  const steerVoiceId = useId();

  const load = useCallback(async () => {
    if (isPreview) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await listCraftProjects({ agentId });
      if (seq !== loadSeqRef.current) return;
      setProjects(res.projects ?? []);
      setMilestonesByProject(res.milestonesByProject ?? {});
      setLogsByProject(res.logsByProject ?? {});
      setArtifactsByProject(res.artifactsByProject ?? {});
      setDraftsByProject(res.draftsByProject ?? {});
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load craft projects.');
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [agentId, isPreview]);

  useEffect(() => {
    setError(null);
    setNotice(null);
    setSteeringId(null);
    setSteeringText('');
    setComposerOpen(false);
    setPreviewArtifact({});
    void load();
  }, [load]);

  const filteredProjects = useMemo(() => {
    if (filter === 'all') return projects;
    if (filter === 'active') {
      return projects.filter((p) => p.status === 'active' || p.status === 'awaiting_feedback');
    }
    if (filter === 'paused') {
      return projects.filter((p) => p.status === 'paused' || p.status === 'budget_paused');
    }
    return projects.filter((p) => p.status === filter);
  }, [filter, projects]);

  async function handlePropose(e: React.FormEvent) {
    e.preventDefault();
    if (isPreview || !title.trim() || !brief.trim()) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const parsedMilestones = milestonesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      await proposeCraftProject({
        agentId,
        title: title.trim(),
        brief: brief.trim(),
        kind,
        targetDays,
        maxDailySteps,
        maxTotalSteps,
        notifyOnMilestone,
        notifyOnComplete,
        milestones: parsedMilestones.length ? parsedMilestones : undefined,
      });
      setTitle('');
      setBrief('');
      setMilestonesText('');
      setComposerOpen(false);
      setNotice('Craft brief proposed. Approve it below when you are ready to start background steps.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not propose craft project.');
    } finally {
      setSubmitting(false);
    }
  }

  async function runAction(projectId: string, fn: () => Promise<unknown>, successMessage?: string) {
    if (isPreview) return;
    setBusyId(projectId);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (successMessage) setNotice(successMessage);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSteerSubmit(projectId: string) {
    if (!steeringText.trim()) return;
    await runAction(
      projectId,
      async () => {
        await steerCraftProject(projectId, steeringText.trim());
        setSteeringText('');
        setSteeringId(null);
      },
      'Steering note saved for the next working step.',
    );
  }

  return (
    <div className="craft-ws" data-testid="craft-workshop-panel">
      <div className="craft-ws__header">
        <div>
          <h2 className="craft-ws__title">Craft workshop</h2>
          <p className="craft-ws__sub ch-consent">
            Bounded multi-day projects carried quietly by {agentName}. Every proposal waits for your approval, honors daily step caps, and routes external writes to your Draft-First outbox.
          </p>
        </div>
        <div className="craft-ws__header-actions">
          <button
            type="button"
            className={composerOpen ? 'craft-ws__btn' : 'craft-ws__btn craft-ws__btn--primary'}
            onClick={() => setComposerOpen((open) => !open)}
            disabled={isPreview}
          >
            {composerOpen ? <X size={13} aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}
            <span>{composerOpen ? 'Close brief' : 'New craft brief'}</span>
          </button>
        </div>
      </div>

      {composerOpen ? (
        <form className="craft-ws__plate" onSubmit={handlePropose} aria-label="Propose multi-day craft project">
          <p id={briefVoiceId} className="craft-ws__voice ch-consent">
            <span className="craft-ws__voice-self">Private to {agentName}</span>
            <span className="craft-ws__voice-part">stays in this workshop</span>
            <span className="craft-ws__voice-part">waits for your approval to begin</span>
          </p>
          <div className="craft-ws__form-grid">
            <label className="craft-ws__field">
              <span className="craft-ws__label">Title</span>
              <input
                className="craft-ws__input"
                aria-describedby={briefVoiceId}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="What should be built, researched, or crafted?"
                maxLength={240}
                required
              />
            </label>
            <label className="craft-ws__field">
              <span className="craft-ws__label">Discipline</span>
              <select
                className="craft-ws__select"
                value={kind}
                onChange={(e) => setKind(e.target.value as CraftKind)}
              >
                {Object.entries(KIND_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="craft-ws__field">
            <span className="craft-ws__label">Brief</span>
            <textarea
              className="craft-ws__textarea"
              aria-describedby={briefVoiceId}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder={`Describe the scope, references, and deliverable ${agentName} should work toward across days…`}
              maxLength={8000}
              required
            />
          </label>

          <div className="craft-ws__budget-grid">
            <label className="craft-ws__field">
              <span className="craft-ws__label">Target days</span>
              <input
                type="number"
                min={1}
                max={30}
                className="craft-ws__input craft-ws__input--mono"
                value={targetDays}
                onChange={(e) => setTargetDays(Math.max(1, Math.min(30, Number(e.target.value) || 3)))}
              />
            </label>
            <label className="craft-ws__field">
              <span className="craft-ws__label">Max steps / day</span>
              <input
                type="number"
                min={1}
                max={8}
                className="craft-ws__input craft-ws__input--mono"
                value={maxDailySteps}
                onChange={(e) => setMaxDailySteps(Math.max(1, Math.min(8, Number(e.target.value) || 2)))}
              />
            </label>
            <label className="craft-ws__field">
              <span className="craft-ws__label">Max total steps</span>
              <input
                type="number"
                min={1}
                max={120}
                className="craft-ws__input craft-ws__input--mono"
                value={maxTotalSteps}
                onChange={(e) => setMaxTotalSteps(Math.max(1, Math.min(120, Number(e.target.value) || 12)))}
              />
            </label>
          </div>

          <label className="craft-ws__field">
            <span className="craft-ws__label">Milestones (optional, one per line)</span>
            <textarea
              className="craft-ws__textarea"
              aria-describedby={briefVoiceId}
              style={{ minHeight: 58 }}
              value={milestonesText}
              onChange={(e) => setMilestonesText(e.target.value)}
              placeholder="Leave blank to seed standard milestones for this discipline."
            />
          </label>

          <div className="craft-ws__checks ch-consent">
            <label className="craft-ws__check">
              <input
                type="checkbox"
                checked={notifyOnComplete}
                onChange={(e) => setNotifyOnComplete(e.target.checked)}
              />
              <span>Notify when deliverable is ready</span>
            </label>
            <label className="craft-ws__check">
              <input
                type="checkbox"
                checked={notifyOnMilestone}
                onChange={(e) => setNotifyOnMilestone(e.target.checked)}
              />
              <span>Notify on each milestone</span>
            </label>
          </div>

          <div className="craft-ws__actions">
            <button
              type="submit"
              className="craft-ws__btn craft-ws__btn--primary"
              disabled={submitting || !title.trim() || !brief.trim()}
            >
              <span>{submitting ? 'Saving proposal…' : 'Propose project'}</span>
            </button>
            <button
              type="button"
              className="craft-ws__btn"
              onClick={() => setComposerOpen(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      {error ? <div className="craft-ws__banner craft-ws__banner--error" role="alert">{error}</div> : null}
      {notice ? <div className="craft-ws__banner" role="status">{notice}</div> : null}

      <div className="craft-ws__filters" role="group" aria-label="Filter craft projects">
        {([
          { id: 'all', label: `All (${projects.length})` },
          { id: 'proposed', label: 'Proposed' },
          { id: 'active', label: 'Active' },
          { id: 'paused', label: 'Paused' },
          { id: 'completed', label: 'Completed' },
        ] as Array<{ id: FilterId; label: string }>).map((item) => (
          <button
            key={item.id}
            type="button"
            className="craft-ws__filter"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="craft-ws__empty" role="status">Loading workshop…</div>
      ) : filteredProjects.length === 0 ? (
        <div className="craft-ws__empty">
          No craft projects here yet. Propose a brief above, or ask {agentName} in chat to propose a multi-day study.
        </div>
      ) : (
        <div className="craft-ws__list">
          {filteredProjects.map((project) => {
            const milestones = milestonesByProject[project.id] ?? [];
            const logs = logsByProject[project.id] ?? [];
            const artifacts = artifactsByProject[project.id] ?? [];
            const pendingDrafts = draftsByProject[project.id] ?? [];
            const isBusy = busyId === project.id;
            const rawRecord = project as CraftProject & {
              max_steps?: number;
              daily_step_cap?: number;
              steps_today?: number;
              next_run_at?: string | null;
            };
            const maxTotalSteps = Number(project.max_total_steps ?? rawRecord.max_steps ?? 12) || 12;
            const maxDailySteps = Number(project.max_daily_steps ?? rawRecord.daily_step_cap ?? 2) || 2;
            const stepsCompleted = Number(project.steps_completed ?? 0) || 0;
            const rawPct = Math.round((stepsCompleted / Math.max(1, maxTotalSteps)) * 100);
            const progressPct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 0;
            const selectedArtId = previewArtifact[project.id] ?? null;
            const selectedArt = selectedArtId
              ? artifacts.find((a) => a.id === selectedArtId) ?? null
              : null;
            const logsExpanded = Boolean(openLogs[project.id]);

            const todayUtc = new Date().toISOString().slice(0, 10);
            const dailyUsedToday =
              project.daily_steps_date === todayUtc
                ? (project.daily_steps_used ?? 0)
                : (rawRecord.steps_today ?? 0);
            const nextWorkAt = project.next_work_at ?? rawRecord.next_run_at ?? null;
            const atHardCeiling = stepsCompleted >= 120;

            return (
              <article key={project.id} className="craft-ws__card">
                <div className="craft-ws__card-head">
                  <div style={{ minWidth: 0 }}>
                    <h3 className="craft-ws__card-title">{project.title}</h3>
                    <div className="craft-ws__meta">
                      <span>{KIND_LABELS[project.kind] ?? project.kind}</span>
                      <span>·</span>
                      <span>{stepsCompleted}/{maxTotalSteps} steps</span>
                      <span>·</span>
                      <span>{dailyUsedToday}/{maxDailySteps} today</span>
                      <span>·</span>
                      <span>{project.target_days}d target</span>
                      {nextWorkAt ? (
                        <>
                          <span>·</span>
                          <span>Next {formatShortTime(nextWorkAt)}</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <span className="craft-ws__pill" data-status={project.status}>
                    {STATUS_LABELS[project.status] ?? project.status}
                  </span>
                </div>

                <p className="craft-ws__brief">{project.brief}</p>

                {project.status === 'awaiting_feedback' && project.working_state?.feedback_question ? (
                  <div className="craft-ws__banner" role="status">
                    {agentName} paused for your input: {project.working_state.feedback_question}
                  </div>
                ) : null}

                <div className="craft-ws__meter" aria-label={`Progress ${progressPct}%`}>
                  <div className="craft-ws__meter-fill" style={{ width: `${progressPct}%` }} />
                </div>

                {milestones.length > 0 ? (
                  <div className="craft-ws__milestones" aria-label="Milestones">
                    {milestones.map((m) => (
                      <div key={m.id} className="craft-ws__milestone" data-status={m.status}>
                        <span className="craft-ws__milestone-idx">
                          {m.status === 'completed' ? '✓' : `${m.milestone_index + 1}.`}
                        </span>
                        <span>{m.title}</span>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="craft-ws__actions">
                  {project.status === 'proposed' ? (
                    <button
                      type="button"
                      className="craft-ws__btn craft-ws__btn--primary"
                      disabled={isBusy || isPreview}
                      onClick={() =>
                        void runAction(
                          project.id,
                          () => approveCraftProject(project.id),
                          `"${project.title}" approved for bounded background craft.`,
                        )}
                    >
                      <Check size={13} aria-hidden="true" />
                      <span>Approve & begin</span>
                    </button>
                  ) : null}

                  {project.status === 'active' ? (
                    <>
                      <button
                        type="button"
                        className="craft-ws__btn craft-ws__btn--primary"
                        disabled={isBusy || isPreview}
                        onClick={() =>
                          void runAction(
                            project.id,
                            async () => {
                              const res = await runCraftStepNow(project.id);
                              if (res.outcome?.skipped && res.outcome.reason) {
                                setNotice(`Step skipped: ${res.outcome.reason.replace(/_/g, ' ')}.`);
                              } else if (res.outcome?.summary) {
                                setNotice(res.outcome.summary);
                              }
                            },
                          )}
                      >
                        <Sparkles size={13} aria-hidden="true" />
                        <span>{isBusy ? 'Working…' : 'Run step now'}</span>
                      </button>
                      <button
                        type="button"
                        className="craft-ws__btn"
                        disabled={isBusy || isPreview}
                        onClick={() => void runAction(project.id, () => pauseCraftProject(project.id), 'Project paused.')}
                      >
                        <Pause size={13} aria-hidden="true" />
                        <span>Pause</span>
                      </button>
                    </>
                  ) : null}

                  {project.status === 'awaiting_feedback' ? (
                    <>
                      <button
                        type="button"
                        className="craft-ws__btn craft-ws__btn--primary"
                        disabled={isBusy || isPreview}
                        onClick={() => {
                          setSteeringId(project.id);
                          setSteeringText('');
                        }}
                      >
                        <Send size={13} aria-hidden="true" />
                        <span>Reply &amp; resume</span>
                      </button>
                      <button
                        type="button"
                        className="craft-ws__btn"
                        disabled={isBusy || isPreview}
                        onClick={() => void runAction(project.id, () => resumeCraftProject(project.id), 'Project resumed.')}
                      >
                        <Play size={13} aria-hidden="true" />
                        <span>Resume</span>
                      </button>
                    </>
                  ) : null}

                  {project.status === 'paused' || (project.status === 'budget_paused' && !atHardCeiling) ? (
                    <button
                      type="button"
                      className="craft-ws__btn craft-ws__btn--primary"
                      disabled={isBusy || isPreview}
                      onClick={() =>
                        void runAction(
                          project.id,
                          () => resumeCraftProject(project.id, project.status === 'budget_paused' ? 6 : undefined),
                          project.status === 'budget_paused' ? 'Resumed with +6 steps.' : 'Project resumed.',
                        )}
                    >
                      <Play size={13} aria-hidden="true" />
                      <span>{project.status === 'budget_paused' ? 'Add 6 steps & resume' : 'Resume'}</span>
                    </button>
                  ) : null}

                  {project.status === 'budget_paused' && atHardCeiling ? (
                    <span className="craft-ws__log-meta">Maximum 120-step ceiling reached.</span>
                  ) : null}

                  {!['completed', 'cancelled'].includes(project.status) ? (
                    <>
                      {project.status !== 'awaiting_feedback' ? (
                        <button
                          type="button"
                          className="craft-ws__btn"
                          disabled={isBusy || isPreview}
                          onClick={() => {
                            setSteeringId((cur) => (cur === project.id ? null : project.id));
                            setSteeringText('');
                          }}
                        >
                          <Send size={13} aria-hidden="true" />
                          <span>Steer</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="craft-ws__btn craft-ws__btn--danger"
                        disabled={isBusy || isPreview}
                        onClick={() => void runAction(project.id, () => cancelCraftProject(project.id), 'Project cancelled.')}
                      >
                        <X size={13} aria-hidden="true" />
                        <span>Cancel</span>
                      </button>
                    </>
                  ) : null}
                </div>

                {steeringId === project.id ? (
                  <div className="craft-ws__steer-wrap">
                    <p id={steerVoiceId} className="craft-ws__voice ch-consent">
                      <span className="craft-ws__voice-self">Private to {agentName}</span>
                      <span className="craft-ws__voice-part">stays in this workshop</span>
                      <span className="craft-ws__voice-part">applied on the next working step</span>
                    </p>
                    <div className="craft-ws__steer-box">
                      <input
                        className="craft-ws__input"
                        aria-describedby={steerVoiceId}
                        value={steeringText}
                        onChange={(e) => setSteeringText(e.target.value)}
                        placeholder="Add direction or answer a question for the next step…"
                        aria-label="Steering note"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && steeringText.trim()) {
                            e.preventDefault();
                            void handleSteerSubmit(project.id);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="craft-ws__btn craft-ws__btn--primary"
                        disabled={isBusy || !steeringText.trim()}
                        onClick={() => void handleSteerSubmit(project.id)}
                      >
                        Save note
                      </button>
                    </div>
                  </div>
                ) : null}

                {artifacts.length > 0 ? (
                  <div className="craft-ws__subblock">
                    <span className="craft-ws__label">Delivered artifacts ({artifacts.length})</span>
                    <div className="craft-ws__artifacts">
                      {artifacts.map((art) => (
                        <button
                          key={art.id}
                          type="button"
                          className="craft-ws__artifact-chip"
                          aria-pressed={selectedArtId === art.id}
                          onClick={() =>
                            setPreviewArtifact((prev) => ({
                              ...prev,
                              [project.id]: prev[project.id] === art.id ? null : art.id,
                            }))}
                        >
                          <FileText size={12} aria-hidden="true" />
                          <span>{art.title || 'Artifact'}</span>
                          <span className="craft-ws__log-meta">{art.kind} · v{art.version}</span>
                        </button>
                      ))}
                    </div>
                    {selectedArt ? (
                      <pre className="craft-ws__artifact-preview">{selectedArt.content}</pre>
                    ) : null}
                  </div>
                ) : null}

                {pendingDrafts.length > 0 ? (
                  <div className="craft-ws__subblock">
                    <span className="craft-ws__label">External actions awaiting approval ({pendingDrafts.length})</span>
                    <Suspense fallback={<div className="craft-ws__log-meta">Loading draft approval card…</div>}>
                      {pendingDrafts.map((draft) => (
                        <ExternalDraftCard
                          key={draft.id}
                          draft={draft}
                          onUpdated={() => void load()}
                        />
                      ))}
                    </Suspense>
                  </div>
                ) : null}

                {logs.length > 0 ? (
                  <div>
                    <button
                      type="button"
                      className="craft-ws__btn craft-ws__btn--dense"
                      aria-expanded={logsExpanded}
                      onClick={() =>
                        setOpenLogs((prev) => ({ ...prev, [project.id]: !prev[project.id] }))}
                    >
                      {logsExpanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                      <span>Step log ({logs.length})</span>
                    </button>
                    {logsExpanded ? (
                      <div className="craft-ws__subblock" style={{ marginTop: 8 }}>
                        <div className="craft-ws__log-list">
                          {logs.map((log) => (
                            <div key={log.id} className="craft-ws__log-row">
                              <span className="craft-ws__log-meta">
                                Step {log.step_number} · {log.action_kind} · {formatShortTime(log.created_at)}
                                {log.tools_used.length > 0 ? ` · tools: ${log.tools_used.join(', ')}` : ''}
                              </span>
                              <span>{log.summary}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
