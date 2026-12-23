import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useToast } from '@/hooks/use-toast';
import { invalidateAgentSkillsCache } from '@/hooks/useAgentSkills';
import type { AgentRoomTabComponentProps } from '@/features/registry/types';
import { approveSkillCandidate, rejectSkillCandidate } from './habitsClient';
import TeachByExampleDrawer from './TeachByExampleDrawer';
import SkillStudioPanel from './SkillStudioPanel';
import './habits.css';

interface RoomSkillRow {
  id: string;
  name: string;
  description: string;
  trigger_keywords: string[] | null;
  content: string;
  use_count: number;
}

interface RoomCandidateRow {
  id: string;
  name: string;
  description: string;
  trigger_keywords: string[] | null;
  content: string;
}

/**
 * Lazy-loaded Agent Room tab registered via `src/features/registry/slots/teamD.ts`.
 */
export default function AgentHabitsTab({ agentId, agentName, isPreview }: AgentRoomTabComponentProps) {
  const user = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const [skills, setSkills] = useState<RoomSkillRow[]>([]);
  const [candidates, setCandidates] = useState<RoomCandidateRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyCandidateId, setBusyCandidateId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const loadSkills = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    if (!user || isPreview) {
      setLoading(false);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [skillsRes, candidatesRes] = await Promise.all([
        supabase
          .from('agent_skills')
          .select('id, name, description, trigger_keywords, content, use_count')
          .eq('user_id', user.id)
          .eq('agent_id', agentId)
          .order('updated_at', { ascending: false })
          .limit(40),
        supabase
          .from('agent_skill_candidates')
          .select('id, name, description, trigger_keywords, content')
          .eq('user_id', user.id)
          .eq('agent_id', agentId)
          .eq('status', 'pending')
          .order('updated_at', { ascending: false })
          .limit(20),
      ]);
      if (seq !== requestSeqRef.current) return;
      const errMsg = skillsRes.error?.message || candidatesRes.error?.message || null;
      if (errMsg) {
        setLoadError(errMsg);
        setLoading(false);
        return;
      }
      setSkills((skillsRes.data ?? []) as RoomSkillRow[]);
      setCandidates((candidatesRes.data ?? []) as RoomCandidateRow[]);
      setLoadError(null);
      setLoading(false);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setLoadError(err instanceof Error ? err.message : 'Could not load habits.');
      setLoading(false);
    }
  }, [user, agentId, isPreview]);

  useEffect(() => {
    setSelectedId(null);
    setSkills([]);
    setCandidates([]);
    setLoadError(null);
    setLoading(!isPreview && Boolean(user));
    void loadSkills();
  }, [agentId, isPreview, user, loadSkills]);

  const handleHabitsChanged = useCallback(() => {
    invalidateAgentSkillsCache(user?.id, agentId);
    void loadSkills();
  }, [user?.id, agentId, loadSkills]);

  async function handleCandidateDecision(candidate: RoomCandidateRow, decision: 'approve' | 'reject') {
    setBusyCandidateId(candidate.id);
    try {
      if (decision === 'approve') {
        await approveSkillCandidate(candidate.id);
        toast({ title: `Approved "${candidate.name}"`, description: `Active now for ${agentName}.` });
      } else {
        await rejectSkillCandidate(candidate.id);
        toast({ title: `Rejected "${candidate.name}"` });
      }
      invalidateAgentSkillsCache(user?.id, agentId);
      await loadSkills();
    } catch (err) {
      toast({
        title: 'Could not update habit draft',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyCandidateId(null);
    }
  }

  return (
    <section className="hb-root">
      <div>
        <h3 className="hb-heading">Habits for {agentName}</h3>
        <p className="hb-consent ch-consent" style={{ margin: '4px 0 0' }}>
          Teach repeatable workflows by example, dry-run triggers, manage version history, or export SKILL.md.
        </p>
        {!isPreview ? (
          <TeachByExampleDrawer
            agentId={agentId}
            agentName={agentName}
            onCreated={handleHabitsChanged}
          />
        ) : null}
      </div>

      {loadError ? (
        <div
          className="hb-drawer"
          role="alert"
          style={{ marginTop: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
        >
          <span style={{ color: 'hsl(var(--destructive))', fontSize: 13 }}>
            Could not load habits: {loadError}
          </span>
          <button
            type="button"
            className="hb-btn hb-btn--dense"
            onClick={() => void loadSkills()}
          >
            Retry
          </button>
        </div>
      ) : null}

      {candidates.length > 0 ? (
        <div className="hb-list" data-testid="agent-habits-pending">
          <span className="hb-label">Pending review ({candidates.length})</span>
          {candidates.map((cand) => {
            const busy = busyCandidateId === cand.id;
            return (
              <div key={cand.id} className="hb-drawer" style={{ marginTop: 0 }}>
                <div className="hb-foot">
                  <div>
                    <div className="hb-item-title">{cand.name}</div>
                    <div className="hb-change-note">{cand.description}</div>
                  </div>
                  <div className="hb-toolbar" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      className="hb-btn hb-btn--dense hb-btn--primary"
                      disabled={busyCandidateId !== null}
                      onClick={() => void handleCandidateDecision(cand, 'approve')}
                    >
                      {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      className="hb-btn hb-btn--dense"
                      disabled={busyCandidateId !== null}
                      onClick={() => void handleCandidateDecision(cand, 'reject')}
                    >
                      <X size={13} aria-hidden="true" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {loading ? (
        <p className="hb-meta" role="status">Loading habits…</p>
      ) : loadError ? null : skills.length === 0 ? (
        <p className="hb-meta">No active habits yet for {agentName}.</p>
      ) : (
        <div className="hb-list">
          {skills.map((skill) => {
            const isOpen = selectedId === skill.id;
            return (
              <div key={skill.id} className="hb-drawer" style={{ marginTop: 0 }}>
                <div className="hb-foot">
                  <div>
                    <div className="hb-item-title">{skill.name}</div>
                    <div className="hb-change-note">{skill.description}</div>
                  </div>
                  <button
                    type="button"
                    className="hb-btn hb-btn--dense"
                    aria-expanded={isOpen}
                    onClick={() => setSelectedId(isOpen ? null : skill.id)}
                  >
                    {isOpen ? 'Close studio' : 'Open studio'}
                  </button>
                </div>
                {isOpen ? (
                  <SkillStudioPanel skill={skill} agentName={agentName} onChanged={handleHabitsChanged} />
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
