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
    <section style={{ padding: '0 0 16px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Habits for {agentName}</h3>
        <p className="hb-meta" style={{ marginTop: 4 }}>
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
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 500 }}>
                      {cand.name}
                    </div>
                    <div className="hb-meta" style={{ marginTop: 2 }}>{cand.description}</div>
                  </div>
                  <div className="hb-toolbar" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      className="hb-btn hb-btn--primary"
                      disabled={busyCandidateId !== null}
                      onClick={() => void handleCandidateDecision(cand, 'approve')}
                    >
                      {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      className="hb-btn"
                      disabled={busyCandidateId !== null}
                      onClick={() => void handleCandidateDecision(cand, 'reject')}
                    >
                      <X size={12} />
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
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 500 }}>
                      {skill.name}
                    </div>
                    <div className="hb-meta" style={{ marginTop: 2 }}>{skill.description}</div>
                  </div>
                  <button
                    type="button"
                    className="hb-btn"
                    onClick={() => setSelectedId(isOpen ? null : skill.id)}
                  >
                    {isOpen ? 'Close studio' : 'Open studio'}
                  </button>
                </div>
                {isOpen ? (
                  <SkillStudioPanel skill={skill} onChanged={() => void loadSkills()} />
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
