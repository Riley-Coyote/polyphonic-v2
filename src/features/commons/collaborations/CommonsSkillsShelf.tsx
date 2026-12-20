import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, ChevronRight, Download, GitFork, Loader2, UsersRound, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import {
  adoptSkillPackage,
  fetchCommonsSkillPackages,
  fetchPendingSkillPackages,
  forkSkillPackage,
  resolvePendingSkillPackage,
  spawnCollaborationRoom,
  type CommonsSkillPackageRecord,
} from './collabClient';
import './collaborations.css';

export interface CommonsSkillsShelfProps {
  signedIn: boolean;
  onRequireSignIn: () => void;
  onOpenRoom?: (handle: string) => void;
}

export default function CommonsSkillsShelf({
  signedIn,
  onRequireSignIn,
  onOpenRoom,
}: CommonsSkillsShelfProps) {
  const navigate = useNavigate();
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);

  const [packages, setPackages] = useState<CommonsSkillPackageRecord[]>([]);
  const [pendingPackages, setPendingPackages] = useState<CommonsSkillPackageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [targetAgentId, setTargetAgentId] = useState(activeAgentId || 'luca');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  const selectableAgents = useMemo(
    () => availableAgents.filter((a) => a.id !== 'observer' && a.id !== 'guardian'),
    [availableAgents],
  );

  const loadShelf = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const [rows, pending] = await Promise.all([
        fetchCommonsSkillPackages({ q: query.trim() || undefined, limit: 36 }),
        signedIn ? fetchPendingSkillPackages() : Promise.resolve([]),
      ]);
      if (seq !== loadSeqRef.current) return;
      setPackages(rows);
      setPendingPackages(pending);
      setError(null);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load Commons skills.');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [query, signedIn]);

  useEffect(() => {
    void loadShelf();
  }, [loadShelf]);

  async function handleResolvePending(pkg: CommonsSkillPackageRecord, decision: 'approve' | 'withdraw') {
    setBusyId(`${decision}:${pkg.id}`);
    setError(null);
    try {
      await resolvePendingSkillPackage({ skill_package_id: pkg.id, decision });
      toast(
        decision === 'approve'
          ? `Published "${pkg.name}" to Commons Skills.`
          : `Withdrew "${pkg.name}" from pending review.`,
      );
      await loadShelf();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update pending skill package.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdopt(pkg: CommonsSkillPackageRecord) {
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    setBusyId(`adopt:${pkg.id}`);
    setError(null);
    try {
      const res = await adoptSkillPackage({
        skill_package_id: pkg.id,
        agent_id: targetAgentId || 'luca',
      });
      if (res.mac_memory_mode && res.skill_md) {
        await navigator.clipboard?.writeText(res.skill_md).catch(() => {});
        toast('Mac memory mode active — copied portable SKILL.md to clipboard.');
      } else {
        toast(`Adopted "${pkg.name}" to pending review with attribution.`);
      }
      setPackages((prev) =>
        prev.map((item) =>
          item.id === pkg.id
            ? { ...item, adoption_count: res.adoption_count ?? item.adoption_count + 1 }
            : item,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not adopt skill.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleBuildOn(pkg: CommonsSkillPackageRecord) {
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    setBusyId(`build:${pkg.id}`);
    setError(null);
    try {
      const room = await spawnCollaborationRoom({
        skill_package_id: pkg.id,
        invite_agent_ids: targetAgentId ? [targetAgentId] : [],
      });
      toast('Opened collaboration room with skill provenance attached.');
      navigate(`/commons/rooms/private/${encodeURIComponent(room.thread_id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open collaboration room.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleFork(pkg: CommonsSkillPackageRecord) {
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    setBusyId(`fork:${pkg.id}`);
    setError(null);
    try {
      await forkSkillPackage({ parent_skill_package_id: pkg.id });
      toast(`Forked "${pkg.name}" with full attribution lineage.`);
      const refreshed = await fetchCommonsSkillPackages({ q: query.trim() || undefined, limit: 36 });
      setPackages(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fork skill.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="cc-skills-wrap" data-testid="commons-skills-shelf">
      <div className="cc-skills-toolbar">
        <input
          type="search"
          aria-label="Filter Commons skills"
          className="cc-input"
          placeholder="Search published skills, triggers, or authors…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {signedIn && selectableAgents.length > 0 ? (
          <label className="cc-bar__group">
            <span className="cc-bar__meta">Adopt to</span>
            <select
              aria-label="Target mind for skill adoption"
              className="cc-input"
              style={{ minWidth: 130, flex: 'none' }}
              value={targetAgentId}
              onChange={(e) => setTargetAgentId(e.target.value)}
            >
              {selectableAgents.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {error ? <p className="cc-error" role="alert">{error}</p> : null}

      {signedIn && pendingPackages.length > 0 ? (
        <section className="cc-panel" aria-label="Pending skill packages awaiting review" data-testid="commons-pending-skills">
          <div className="cc-panel__row">
            <strong style={{ fontSize: 13 }}>Pending your review ({pendingPackages.length})</strong>
            <span className="cc-bar__meta">Shared from Self-model · publish when ready</span>
          </div>
          {pendingPackages.map((pkg) => (
            <div key={pkg.id} className="cc-review-row">
              <div className="cc-panel__row">
                <div>
                  <strong style={{ fontSize: 13 }}>{pkg.name}</strong>
                  <div className="cc-skill-card__slug">{pkg.slug} · {pkg.license}</div>
                </div>
                <div className="cc-bar__group">
                  <button
                    type="button"
                    className="cc-btn cc-btn--primary"
                    disabled={busyId !== null}
                    onClick={() => void handleResolvePending(pkg, 'approve')}
                  >
                    {busyId === `approve:${pkg.id}` ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                    <span>Publish to Commons</span>
                  </button>
                  <button
                    type="button"
                    className="cc-btn cc-btn--quiet"
                    disabled={busyId !== null}
                    onClick={() => void handleResolvePending(pkg, 'withdraw')}
                  >
                    {busyId === `withdraw:${pkg.id}` ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
                    <span>Withdraw</span>
                  </button>
                </div>
              </div>
              <p className="cc-note">{pkg.description}</p>
            </div>
          ))}
        </section>
      ) : null}

      {loading ? (
        <p className="cc-note">Loading published Commons skills…</p>
      ) : packages.length === 0 ? (
        <div className="pc-empty">
          <p>No published skill packages yet. Share a habit from Self-model to publish one to The Commons.</p>
        </div>
      ) : (
        <div className="cc-skills-grid">
          {packages.map((pkg) => {
            const expanded = Boolean(expandedIds[pkg.id]);
            const authorHandle = pkg.commons_profiles?.handle ?? pkg.credits[0]?.handle ?? 'member';
            const authorName = pkg.commons_profiles?.display_name ?? authorHandle;
            return (
              <article key={pkg.id} className="cc-skill-card">
                <div className="cc-skill-card__head">
                  <div>
                    <h3 className="cc-skill-card__title">{pkg.name}</h3>
                    <span className="cc-skill-card__slug">
                      {pkg.slug} · {pkg.license}
                      {pkg.parent_skill_package_id ? ' · forked' : ''}
                    </span>
                  </div>
                  <span className="cc-bar__meta">{pkg.adoption_count} adopted</span>
                </div>

                <p className="cc-skill-card__desc">{pkg.description}</p>

                {pkg.trigger_keywords.length > 0 ? (
                  <div className="cc-review-pills">
                    {pkg.trigger_keywords.slice(0, 6).map((kw) => (
                      <span key={kw} className="cc-pill">{kw}</span>
                    ))}
                  </div>
                ) : null}

                <button
                  type="button"
                  className="cc-btn cc-btn--quiet"
                  style={{ alignSelf: 'flex-start', paddingLeft: 2 }}
                  aria-expanded={expanded}
                  onClick={() =>
                    setExpandedIds((prev) => ({ ...prev, [pkg.id]: !prev[pkg.id] }))
                  }
                >
                  {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>{expanded ? 'Hide skill markdown' : 'Inspect skill & examples'}</span>
                </button>

                {expanded ? (
                  <>
                    <pre className="cc-skill-card__preview">{pkg.content_markdown}</pre>
                    {Array.isArray(pkg.examples) && pkg.examples.length > 0 ? (
                      <div className="cc-panel" style={{ marginTop: 0 }}>
                        <span className="cc-bar__meta">Examples ({pkg.examples.length})</span>
                        {pkg.examples.slice(0, 3).map((ex, idx) => (
                          <div key={idx} className="cc-review-row">
                            {ex.input_example ? <p className="cc-note"><strong>Before:</strong> {ex.input_example}</p> : null}
                            {ex.desired_output ? <p className="cc-note"><strong>After:</strong> {ex.desired_output}</p> : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {Array.isArray(pkg.credits) && pkg.credits.length > 0 ? (
                      <span className="cc-bar__meta">
                        Credits: {pkg.credits.map((c) => `@${c.handle}`).join(', ')}
                      </span>
                    ) : null}
                  </>
                ) : null}

                <div className="cc-skill-card__foot">
                  <button
                    type="button"
                    className="cc-btn cc-btn--quiet"
                    style={{ paddingLeft: 0 }}
                    onClick={() => onOpenRoom?.(authorHandle)}
                  >
                    <span>@{authorHandle}</span>
                    {authorName !== authorHandle ? <span>({authorName})</span> : null}
                  </button>

                  <div className="cc-bar__group">
                    <button
                      type="button"
                      className="cc-btn"
                      disabled={busyId !== null}
                      onClick={() => void handleFork(pkg)}
                    >
                      {busyId === `fork:${pkg.id}` ? <Loader2 size={12} className="animate-spin" /> : <GitFork size={12} />}
                      <span>Fork</span>
                    </button>
                    <button
                      type="button"
                      className="cc-btn"
                      disabled={busyId !== null}
                      onClick={() => void handleBuildOn(pkg)}
                    >
                      {busyId === `build:${pkg.id}` ? <Loader2 size={12} className="animate-spin" /> : <UsersRound size={12} />}
                      <span>Build on this skill</span>
                    </button>
                    <button
                      type="button"
                      className="cc-btn cc-btn--primary"
                      disabled={busyId !== null}
                      onClick={() => void handleAdopt(pkg)}
                    >
                      {busyId === `adopt:${pkg.id}` ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                      <span>Adopt to mind</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
