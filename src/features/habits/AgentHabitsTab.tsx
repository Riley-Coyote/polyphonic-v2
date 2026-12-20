import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import type { AgentRoomTabComponentProps } from '@/features/registry/types';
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

/**
 * Lazy-loaded Agent Room tab registered via `src/features/registry/slots/teamD.ts`.
 */
export default function AgentHabitsTab({ agentId, agentName, isPreview }: AgentRoomTabComponentProps) {
  const user = useAuthStore((s) => s.user);
  const [skills, setSkills] = useState<RoomSkillRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSkills = useCallback(async () => {
    if (!user || isPreview) {
      setLoading(false);
      return;
    }
    const { data } = await supabase
      .from('agent_skills')
      .select('id, name, description, trigger_keywords, content, use_count')
      .eq('user_id', user.id)
      .eq('agent_id', agentId)
      .order('updated_at', { ascending: false })
      .limit(40);
    setSkills((data ?? []) as RoomSkillRow[]);
    setLoading(false);
  }, [user, agentId, isPreview]);

  useEffect(() => {
    void loadSkills();
  }, [loadSkills]);

  return (
    <section style={{ padding: '16px 0', display: 'flex', flexDirection: 'column', gap: 16 }}>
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
