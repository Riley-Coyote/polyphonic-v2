import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import type { ComposerSkillItem } from '@/lib/composerTokens';

const CACHE_TTL_MS = 60_000;
const EMPTY_SKILLS: ComposerSkillItem[] = [];

type CacheEntry = {
  items: ComposerSkillItem[];
  fetchedAt: number;
};

const skillsCache = new Map<string, CacheEntry>();
const cacheListeners = new Set<() => void>();

export function invalidateAgentSkillsCache(userId?: string, agentId?: string): void {
  if (userId && agentId) {
    skillsCache.delete(`${userId}:${agentId}`);
  } else if (userId) {
    const prefix = `${userId}:`;
    for (const key of Array.from(skillsCache.keys())) {
      if (key.startsWith(prefix)) skillsCache.delete(key);
    }
  } else {
    skillsCache.clear();
  }
  for (const listener of cacheListeners) {
    listener();
  }
}

export function useAgentSkills(enabled: boolean): ComposerSkillItem[] {
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const cacheKey = userId && activeAgentId ? `${userId}:${activeAgentId}` : null;
  const [cacheVersion, setCacheVersion] = useState(0);

  const [skills, setSkills] = useState<ComposerSkillItem[]>(() => {
    if (!enabled || !cacheKey) return EMPTY_SKILLS;
    return skillsCache.get(cacheKey)?.items ?? EMPTY_SKILLS;
  });

  useEffect(() => {
    const bump = () => setCacheVersion((v) => v + 1);
    cacheListeners.add(bump);
    return () => {
      cacheListeners.delete(bump);
    };
  }, []);

  useEffect(() => {
    if (!enabled || !userId || !activeAgentId || !cacheKey) {
      setSkills(EMPTY_SKILLS);
      return undefined;
    }

    const cached = skillsCache.get(cacheKey);
    if (cached) {
      setSkills(cached.items);
      if (Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        return undefined;
      }
    }

    let cancelled = false;

    void (async () => {
      try {
        const { data, error } = await supabase
          .from('agent_skills')
          .select('id, name, description, trigger_keywords, content')
          .eq('user_id', userId)
          .eq('agent_id', activeAgentId)
          .order('updated_at', { ascending: false });

        if (cancelled || error || !data) return;

        const mapped: ComposerSkillItem[] = data.map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description,
          triggerKeywords: Array.isArray(row.trigger_keywords)
            ? row.trigger_keywords.filter((kw): kw is string => typeof kw === 'string')
            : undefined,
          content: row.content,
        }));

        skillsCache.set(cacheKey, { items: mapped, fetchedAt: Date.now() });
        setSkills(mapped);
      } catch {
        // Palette suggestions fail silent when offline or signed out.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, userId, activeAgentId, cacheKey, cacheVersion]);

  return enabled && cacheKey ? skills : EMPTY_SKILLS;
}
