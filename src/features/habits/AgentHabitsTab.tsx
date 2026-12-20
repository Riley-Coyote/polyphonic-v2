import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useToast } from '@/hooks/use-toast';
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

  const loadSkills = useCallback(async () => {
    if (!user || isPreview) {
      setLoading(false);
      return;
    }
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
    setSkills((skillsRes.data ?? []) as RoomSkillRow[]);
    setCandidates((candidatesRes.data ?? []) as RoomCandidateRow[]);
    setLoading(false);
  }, [user, agentId, isPreview]);

  useEffect(() => {
    void loadSkills();
  }, [loadSkills]);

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
            onCreated={() => void loadSkills()}
          />
        ) : null}
      </div>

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
                    <div className="hb-meta" style={{ marginTop: 2 }}>{cand.description}</div>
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
        <p className="hb-meta">Loading habits…</p>
      ) : skills.length === 0 ? (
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
                    <div className="hb-meta" style={{ marginTop: 2 }}>{skill.description}</div>
                  </div>
                  <button
                    type="button"
                    className="hb-btn hb-btn--dense"
                    onClick={() => setSelectedId(isOpen ? null : skill.id)}
                  >
                    {isOpen ? 'Close studio' : 'Open studio'}
                  </button>
                </div>
                {isOpen ? (
                  <SkillStudioPanel skill={skill} agentName={agentName} onChanged={() => void loadSkills()} />
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
