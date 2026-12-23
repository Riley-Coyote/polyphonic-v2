import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ErrorInfo, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/authStore';
import { supabase } from '@/integrations/supabase/client';
import { useNavigate, useLocation } from 'react-router-dom';
import { FEATURE_PROFILE_VIEW_SLOTS } from '@/features/registry';
import ProfileChatPanel from '@/components/ProfileChatPanel';
import PortraitMind from '@/components/profile/PortraitMind';
import CommunicationMind from '@/components/profile/CommunicationMind';
import CognitionMind from '@/components/profile/CognitionMind';
import EmotionsMind from '@/components/profile/EmotionsMind';
import ValuesMind from '@/components/profile/ValuesMind';
import RelationshipsMind from '@/components/profile/RelationshipsMind';
import GrowthMind from '@/components/profile/GrowthMind';
import ShadowMind from '@/components/profile/ShadowMind';
import {
  TraitTrace,
  InsightPlate,
  PhaseDiagram,
  StatusStrip,
  SectionEyebrow,
  SectionDivider,
  TabColophon,
} from '@/components/profile/viz';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { useViewTabStore, type ProfileTab } from '@/stores/viewTabStore';
import { useShellStore } from '@/stores/shellStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { usePortraitGateStore } from '@/stores/portraitGateStore';
import { MobileSubTabs } from '@/components/shell/MobileSubTabs';
import { BusyMark, LOADING_REVEAL_DELAY_MS } from '@/components/shell/LoadingLanguage';
import { PROFILE_TABS } from '@/components/shell/rails/ProfileRail';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import {
  asProfileRecord,
  isProfileRecord,
  profileNumber,
  profileRankedValues,
  profileStringList,
  profileText,
} from '@/lib/profileData';

type Profile = {
  identity_narrative: string | null;
  personality_dimensions: any;
  communication_patterns: any;
  emotional_landscape: any;
  values_hierarchy: any;
  relational_dynamics: any;
  cognitive_tendencies: any;
  growth_edges: any;
  shadow_patterns: any;
  raw_analysis?: any;
  updated_at: string;
  version: number;
};

type MemoryStats = {
  total: number;
  byType: Record<string, number>;
  avgConfidence: number;
  avgSharpness: number;
  topTags: string[];
  topTagsWithCount: Array<{ tag: string; count: number; avgConfidence: number }>;
  arrivals: Array<{ at: string; magnitude: number; memoryType?: string }>;
  byTagNorm: Record<string, number>;
  hourBuckets: number[];
  dowBuckets: number[];
  byTypeHour: Record<string, number[]>;
  confidenceTiers: { low: number; mid: number; high: number };
  topThreads: Array<{
    thread: string;
    count: number;
    events: Array<{ at: string; magnitude: number; memoryType?: string }>;
  }>;
  affectiveTrajectory: Array<{ at: string; valence: number; intensity: number }>;
};

type EmotionalState = {
  valence?: number;
  arousal?: number;
  dominance?: number;
  certainty?: number;
  social?: number;
  temporal?: number;
  recorded_at?: string;
};

type EmotionalSeries = {
  current: EmotionalState | null;
  history: Array<EmotionalState & { recorded_at: string }>;
};

type EngramSummary = {
  total: number;
  avgStrength: number;
  avgAccessibility: number;
  byType: Record<string, number>;
};

const TABS = ['Portrait', 'Personality', 'Communication', 'Emotions', 'Values', 'Relationships', 'Cognition', 'Growth', 'Shadow'] as const;
type Tab = typeof TABS[number];

function desktopMetaLabel(isDesktopShell: boolean, base: CSSProperties): CSSProperties {
  if (!isDesktopShell) return base;
  return {
    ...base,
    fontSize: '0.6875rem',
    letterSpacing: '0.01em',
    textTransform: 'none',
  };
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve(false);
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

class ProfileTabBoundary extends Component<
  { tab: Tab; isDesktopShell: boolean; onRetry: () => void; children: ReactNode },
  { error: Error | null }
> {
  state = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[profile-tab]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: { tab: Tab }) {
    if (prevProps.tab !== this.props.tab && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const { isDesktopShell } = this.props;
    return (
      <div
        style={{
          margin: 24,
          padding: 24,
          border: isDesktopShell ? 'none' : '1px solid var(--border-subtle)',
          borderRadius: isDesktopShell ? 12 : 'var(--radius-md)',
          background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--bg-elevated)',
          color: 'var(--text-secondary)',
        }}
      >
        <div
          style={desktopMetaLabel(isDesktopShell, {
            fontSize: 10,
            fontFamily: 'var(--font-mono)',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: 'var(--text-ghost)',
            marginBottom: 10,
          })}
        >
          Profile tab unavailable
        </div>
        <p style={{ fontSize: isDesktopShell ? '0.8125rem' : 13, lineHeight: 1.6, margin: '0 0 16px' }}>
          This tab hit an unexpected profile data shape. The rest of the profile is still available.
        </p>
        <button
          type="button"
          onClick={this.props.onRetry}
          style={{
            height: 34,
            padding: '0 14px',
            background: isDesktopShell ? 'hsl(var(--mn-hover))' : 'var(--bg-surface)',
            border: isDesktopShell ? 'none' : '1px solid var(--border)',
            borderRadius: isDesktopShell ? 8 : 'var(--radius-md)',
            color: 'var(--text-primary)',
            fontSize: isDesktopShell ? '0.75rem' : 12,
            cursor: 'pointer',
          }}
        >
          Refresh profile
        </button>
      </div>
    );
  }
}

export default function ProfileView() {
  const user = useAuthStore((s) => s.user);
  const userId = user?.id;
  const location = useLocation();
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [memoryStats, setMemoryStats] = useState<MemoryStats | null>(null);
  const [emotionalSeries, setEmotionalSeries] = useState<EmotionalSeries | null>(null);
  const [engramSummary, setEngramSummary] = useState<EngramSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const activeTab = useViewTabStore((s) => s.profileTab);
  const [chatOpen, setChatOpen] = useState(false);
  const setProfileTab = useViewTabStore((s) => s.setProfileTab);
  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const pollAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    const ownerPath = location.pathname;
    setLip({
      parent: 'You',
      title: activeTab,
      ownerPath,
      actionsNode: (
        <button
          type="button"
          className="luca-lip-pill"
          aria-expanded={chatOpen}
          onClick={() => setChatOpen((v) => !v)}
        >
          {chatOpen ? 'Close chat' : 'Ask about profile'}
        </button>
      ),
    });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [activeTab, chatOpen, location.pathname, setLip, clearLip]);

  const navigate = useNavigate();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const portraitUnlocked = usePortraitGateStore((s) => s.unlocked);
  const gateMemoryCount = usePortraitGateStore((s) => s.memoryCount);
  const gateTarget = usePortraitGateStore((s) => s.target);
  const markPortraitUnlocked = usePortraitGateStore((s) => s.markUnlocked);

  const starterPrompts = useMemo(() => {
    const prompts: string[] = [];
    const personality = asProfileRecord(profile?.personality_dimensions);
    const bigFive = asProfileRecord(personality.big_five);
    if (Object.keys(bigFive).length) {
      const traits = Object.entries(bigFive) as [string, any][];
      const top = traits.sort((a, b) => profileNumber(b[1]?.score ?? b[1], 0) - profileNumber(a[1]?.score ?? a[1], 0))[0];
      if (top) prompts.push(`Why did you score me high on ${top[0]}?`);
    }
    const blindSpots = profileStringList(asProfileRecord(profile?.shadow_patterns).blind_spots);
    if (blindSpots.length) {
      prompts.push('Which blind spot should I sit with first, and why?');
    }
    const rankedValues = profileRankedValues(asProfileRecord(profile?.values_hierarchy).ranked_values);
    if (rankedValues.length) {
      const v = rankedValues[0]?.value;
      if (v) prompts.push(`What evidence shows that "${v}" is one of my core values?`);
    }
    const attachmentStyle = profileText(asProfileRecord(personality.attachment_style).primary);
    if (attachmentStyle) {
      prompts.push(`What memories made you conclude my attachment style is ${attachmentStyle}?`);
    }
    prompts.push('What is one thing about me you think I would be surprised to hear?');
    prompts.push('Based on my patterns, what should I focus on this month?');
    return prompts.slice(0, 6);
  }, [profile]);

  const loadData = useCallback(async () => {
    if (!userId) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);

    const [profileRes, memoriesRes, emotionalRes, engramsRes] = await Promise.allSettled([
      supabase
        .from('psychological_profile')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('memories')
        .select('memory_type, confidence, sharpness, tags, created_at, narrative_thread, emotional_valence, emotional_intensity, content_integrity_status, content_hidden_at')
        .eq('user_id', userId)
        .eq('agent_id', activeAgentId)
        .eq('is_deleted', false)
        .is('content_hidden_at', null)
        .neq('content_integrity_status', 'rejected')
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase
        .from('mnemos_emotional_state')
        .select('valence, arousal, dominance, certainty, social, temporal, recorded_at')
        .eq('user_id', userId)
        .eq('agent_id', activeAgentId)
        .order('recorded_at', { ascending: false })
        .limit(180),
      supabase
        .from('engrams')
        .select('engram_type, strength, accessibility, state, content_integrity_status, content_hidden_at')
        .eq('user_id', userId)
        .eq('agent_id', activeAgentId)
        .eq('state', 'active')
        .is('content_hidden_at', null)
        .neq('content_integrity_status', 'rejected')
        .limit(500),
    ]);

    if (!mountedRef.current || seq !== loadSeqRef.current) return;

    if (profileRes.status === 'fulfilled' && profileRes.value.data) {
      const loadedProfile = profileRes.value.data as any;
      setProfile(loadedProfile);
      if (loadedProfile.updated_at != null) {
        markPortraitUnlocked();
      }
    }

    if (memoriesRes.status === 'fulfilled' && memoriesRes.value.data) {
      const rows = memoriesRes.value.data as any[];
      const byType: Record<string, number> = {};
      let totalConf = 0;
      let totalSharp = 0;
      let sharpCount = 0;
      const tagCounts: Record<string, number> = {};
      const tagConf: Record<string, number> = {};
      const arrivals: Array<{ at: string; magnitude: number; memoryType?: string }> = [];
      const hourBuckets = new Array<number>(24).fill(0);
      const dowBuckets = new Array<number>(7).fill(0);
      const confTiers = { low: 0, mid: 0, high: 0 };
      const threadCounts: Record<string, number> = {};
      const threadEvents: Record<string, Array<{ at: string; magnitude: number; memoryType?: string }>> = {};
      const byTypeHour: Record<string, number[]> = {};
      const affectiveTrajectory: Array<{ at: string; valence: number; intensity: number }> = [];
      for (const m of rows) {
        const type = m.memory_type;
        byType[type] = (byType[type] || 0) + 1;
        const conf = m.confidence ?? 0;
        totalConf += conf;
        if (typeof m.sharpness === 'number') {
          totalSharp += m.sharpness;
          sharpCount += 1;
        }
        if (conf < 0.5) confTiers.low += 1;
        else if (conf < 0.8) confTiers.mid += 1;
        else confTiers.high += 1;
        if (m.tags) {
          for (const t of m.tags as string[]) {
            tagCounts[t] = (tagCounts[t] || 0) + 1;
            tagConf[t] = (tagConf[t] || 0) + conf;
          }
        }
        if (m.narrative_thread) {
          threadCounts[m.narrative_thread] = (threadCounts[m.narrative_thread] || 0) + 1;
          if (m.created_at) {
            if (!threadEvents[m.narrative_thread]) threadEvents[m.narrative_thread] = [];
            threadEvents[m.narrative_thread].push({
              at: m.created_at,
              magnitude: Math.max(0.1, conf || 0.5),
              memoryType: type,
            });
          }
        }
        if (m.created_at) {
          const dt = new Date(m.created_at);
          if (!isNaN(dt.getTime())) {
            const h = dt.getHours();
            hourBuckets[h] += 1;
            dowBuckets[dt.getDay()] += 1;
            if (type) {
              if (!byTypeHour[type]) byTypeHour[type] = new Array<number>(24).fill(0);
              byTypeHour[type][h] += 1;
            }
          }
          arrivals.push({ at: m.created_at, magnitude: Math.max(0.1, conf || 0.5), memoryType: type });
          if (typeof m.emotional_valence === 'number') {
            affectiveTrajectory.push({
              at: m.created_at,
              valence: m.emotional_valence,
              intensity: typeof m.emotional_intensity === 'number' ? m.emotional_intensity : 0.5,
            });
          }
        }
      }
      const sortedTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]);
      const topTagsWithCount = sortedTags.slice(0, 12).map(([tag, count]) => ({
        tag,
        count,
        avgConfidence: tagConf[tag] / count,
      }));
      const topTags = topTagsWithCount.map((t) => t.tag);
      const maxTagCount = sortedTags[0]?.[1] || 1;
      const byTagNorm: Record<string, number> = Object.fromEntries(
        sortedTags.map(([t, c]) => [t.toLowerCase(), c / maxTagCount]),
      );
      const topThreads = Object.entries(threadCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([thread, count]) => ({
          thread,
          count,
          events: (threadEvents[thread] ?? []).slice().sort(
            (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
          ),
        }));

      affectiveTrajectory.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

      setMemoryStats({
        total: rows.length,
        byType,
        avgConfidence: rows.length ? totalConf / rows.length : 0,
        avgSharpness: sharpCount ? totalSharp / sharpCount : 0,
        topTags,
        topTagsWithCount,
        arrivals,
        byTagNorm,
        hourBuckets,
        dowBuckets,
        byTypeHour,
        confidenceTiers: confTiers,
        topThreads,
        affectiveTrajectory,
      });
    }

    if (emotionalRes.status === 'fulfilled' && emotionalRes.value.data) {
      const rows = emotionalRes.value.data as any[];
      const current = rows[0] ?? null;
      const history = [...rows].reverse();
      setEmotionalSeries({ current, history });
    } else {
      setEmotionalSeries({ current: null, history: [] });
    }

    if (engramsRes.status === 'fulfilled' && engramsRes.value.data) {
      const rows = engramsRes.value.data as any[];
      const byType: Record<string, number> = {};
      let totalStrength = 0;
      let totalAccess = 0;
      for (const e of rows) {
        byType[e.engram_type] = (byType[e.engram_type] || 0) + 1;
        totalStrength += e.strength ?? 0;
        totalAccess += e.accessibility ?? 0;
      }
      setEngramSummary({
        total: rows.length,
        avgStrength: rows.length ? totalStrength / rows.length : 0,
        avgAccessibility: rows.length ? totalAccess / rows.length : 0,
        byType,
      });
    } else {
      setEngramSummary({ total: 0, avgStrength: 0, avgAccessibility: 0, byType: {} });
    }

    setLoading(false);
  }, [userId, activeAgentId, markPortraitUnlocked]);

  useEffect(() => {
    if (!userId) return;
    void loadData();
  }, [userId, activeAgentId, loadData]);

  async function generateProfile() {
    if (!user) return;
    pollAbortRef.current?.abort();
    const controller = new AbortController();
    pollAbortRef.current = controller;

    setGenerating(true);
    setGenError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (controller.signal.aborted || !mountedRef.current) return;
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error('Not authenticated');

      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/profile-deep-analysis`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ agent_id: activeAgentId }),
        signal: controller.signal,
      });
      if (controller.signal.aborted || !mountedRef.current) return;
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || `Failed (${res.status})`);
      }

      if (res.status !== 202 && res.status !== 200) {
        throw new Error(`Unexpected response (${res.status})`);
      }

      // Backend runs the analysis asynchronously. Poll psychological_profile until completion or unmount.
      const startedAt = Date.now();
      const baselineUpdatedAt = profile?.updated_at ?? null;
      const MAX_WAIT_MS = 10 * 60 * 1000;
      const POLL_INTERVAL_MS = 8000;

      while (Date.now() - startedAt < MAX_WAIT_MS) {
        const slept = await abortableSleep(POLL_INTERVAL_MS, controller.signal);
        if (!slept || controller.signal.aborted || !mountedRef.current) return;
        const { data: latest } = await supabase
          .from('psychological_profile')
          .select('updated_at')
          .eq('user_id', user.id)
          .maybeSingle();
        if (controller.signal.aborted || !mountedRef.current) return;
        if (latest?.updated_at && latest.updated_at !== baselineUpdatedAt) {
          await loadData();
          return;
        }
      }

      if (mountedRef.current && !controller.signal.aborted) {
        throw new Error('Analysis is still running in the background. Give it a few minutes, then click Refresh.');
      }
    } catch (e: unknown) {
      const err = e as { name?: string; message?: string } | null;
      if (err?.name === 'AbortError' || controller.signal.aborted || !mountedRef.current) return;
      setGenError(err?.message || 'Profile generation failed');
    } finally {
      if (pollAbortRef.current === controller) {
        pollAbortRef.current = null;
      }
      if (mountedRef.current) {
        setGenerating(false);
      }
    }
  }

  if (loading && user) {
    return (
      <div className="flex-1 flex items-center justify-center" style={{ color: 'var(--text-tertiary)' }}>
        <div className="text-center">
          {isDesktopShell ? (
            <BusyMark label="Loading profile…" delayMs={LOADING_REVEAL_DELAY_MS} />
          ) : (
            <div className="text-xs" style={{ fontFamily: 'var(--font-mono)' }}>Loading profile...</div>
          )}
        </div>
      </div>
    );
  }

  if (!profile) {
    const isDesktopLocked = isDesktopShell && !portraitUnlocked;
    if (isDesktopLocked) {
      const observedCount = Math.max(gateMemoryCount, memoryStats?.total ?? 0);
      const clampedPct = Math.min(100, Math.round((observedCount / gateTarget) * 100));
      return (
        <div className="flex-1 flex items-center justify-center px-6 py-12">
          <div
            style={{
              width: '100%',
              maxWidth: 420,
              padding: '28px 26px',
              borderRadius: 12,
              background: 'hsl(var(--mn-raised))',
              border: 'none',
            }}
            data-testid="portrait-gate-plate"
          >
            <div
              style={{
                fontSize: '0.6875rem',
                fontWeight: 500,
                letterSpacing: '0.01em',
                textTransform: 'none',
                color: 'hsl(var(--mn-ink-faint))',
                marginBottom: 10,
              }}
            >
              Your portrait
            </div>
            <h1
              style={{
                fontSize: '1.125rem',
                fontWeight: 550,
                letterSpacing: '-0.015em',
                color: 'hsl(var(--mn-ink))',
                margin: '0 0 8px',
              }}
            >
              Waiting for enough real evidence
            </h1>
            <p
              style={{
                fontSize: '0.84rem',
                lineHeight: 1.6,
                color: 'hsl(var(--mn-ink-muted))',
                margin: '0 0 20px',
              }}
            >
              Your psychological portrait opens once you have {gateTarget} saved memories
              or complete a conversation import. Until then, keep talking or bring past chats in.
            </p>
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                fontSize: '0.78rem',
                fontVariantNumeric: 'tabular-nums',
                color: 'hsl(var(--mn-ink-muted))',
                marginBottom: 8,
              }}
            >
              <span style={{ color: 'hsl(var(--mn-ink))', fontWeight: 500 }}>
                {observedCount} / {gateTarget} memories
              </span>
              <span>{clampedPct}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Portrait unlock progress"
              aria-valuemin={0}
              aria-valuemax={gateTarget}
              aria-valuenow={Math.min(observedCount, gateTarget)}
              style={{
                width: '100%',
                height: 6,
                borderRadius: 999,
                overflow: 'hidden',
                background: 'hsl(var(--mn-ink) / 0.08)',
                marginBottom: 22,
              }}
            >
              <div
                style={{
                  width: `${clampedPct}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: 'hsl(var(--mn-ink) / 0.72)',
                  transition: 'width 240ms cubic-bezier(0.25, 1, 0.5, 1)',
                }}
              />
            </div>
            <button
              type="button"
              onClick={() => navigate('/import')}
              style={{
                width: '100%',
                height: 36,
                borderRadius: 8,
                border: 'none',
                background: 'hsl(var(--mn-ink))',
                color: 'hsl(var(--mn-surface))',
                fontSize: '0.8125rem',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Import conversations
            </button>
          </div>
        </div>
      );
    }

    const hasMemories = (memoryStats?.total ?? 0) >= 3;
    return (
      <div className="flex-1 flex items-center justify-center" style={{ color: 'var(--text-tertiary)' }}>
        <div className="text-center" style={{ maxWidth: 460 }}>
          <div className="text-sm mb-2" style={{ color: 'var(--text-secondary)' }}>
            {hasMemories ? 'Profile not yet generated' : 'No profile data yet'}
          </div>
          <div className="text-xs mb-5" style={{ color: 'var(--text-ghost)', lineHeight: 1.6 }}>
            {hasMemories ? (
              <>
                You have <span style={{ color: 'var(--text-soft)' }}>{memoryStats?.total}</span> memories ready for analysis.
                Generate your deep psychological profile — a 5-pass synthesis across linguistics, psychology,
                relationships, values, and shadow patterns. This takes 2–5 minutes.
              </>
            ) : (
              'Import your conversation data to generate a deep psychological profile.'
            )}
          </div>
          {genError && (
            <div
              className={isDesktopShell ? 'text-[0.6875rem] mb-3 px-3 py-2 rounded' : 'text-[11px] mb-3 px-3 py-2 rounded'}
              style={
                isDesktopShell
                  ? { background: 'rgba(220,80,80,0.12)', border: 'none', color: '#e88' }
                  : { background: 'rgba(220,80,80,0.08)', border: '1px solid rgba(220,80,80,0.2)', color: '#e88' }
              }
            >
              {genError}
            </div>
          )}
          <div className="flex gap-2 justify-center">
            {hasMemories ? (
              <button
                type="button"
                onClick={() => void generateProfile()}
                disabled={generating}
                className="text-xs px-4 py-2 rounded"
                style={{
                  background: isDesktopShell
                    ? (generating ? 'hsl(var(--mn-hover))' : 'hsl(var(--mn-ink))')
                    : (generating ? 'var(--bg-surface)' : 'var(--text-secondary)'),
                  border: isDesktopShell ? 'none' : '1px solid var(--border)',
                  color: isDesktopShell
                    ? (generating ? 'hsl(var(--mn-ink-faint))' : 'hsl(var(--mn-surface))')
                    : (generating ? 'var(--text-ghost)' : 'var(--bg-deep)'),
                  cursor: generating ? 'wait' : 'pointer',
                  opacity: generating ? 0.7 : 1,
                }}
              >
                {generating ? 'Analyzing... (3–6 min)' : 'Generate Profile'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/import')}
                className="text-xs px-4 py-2 rounded"
                style={{
                  background: isDesktopShell ? 'hsl(var(--mn-hover))' : 'var(--bg-surface)',
                  border: isDesktopShell ? 'none' : '1px solid var(--border)',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                Import Conversations
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden profile-page">
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <MobileSubTabs
          ariaLabel="Profile sections"
          items={[
            ...PROFILE_TABS.map((t) => ({ id: t.id, label: t.label })),
            { id: '__public', label: 'Public profile' },
          ]}
          activeId={activeTab}
          onSelect={(id) => {
            if (id === '__public') {
              navigate('/settings/public-profile');
              return;
            }
            setProfileTab(id as ProfileTab);
            navigate(`/profile?tab=${id.toLowerCase()}`);
          }}
        />
        {/* Header */}
        <div className="shrink-0" style={{ padding: '16px 24px 0', borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center justify-between">
            <h1 className="text-sm font-medium" style={{ color: 'var(--text-primary)', letterSpacing: '0.01em' }}>Psychological Profile</h1>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setChatOpen((v) => !v)}
                className={isDesktopShell ? 'md:hidden text-[0.6875rem] px-3 py-1.5 rounded' : 'md:hidden text-[10px] px-3 py-1.5 rounded'}
                style={{
                  background: isDesktopShell
                    ? (chatOpen ? 'hsl(var(--mn-hover))' : 'hsl(var(--mn-raised))')
                    : (chatOpen ? 'var(--bg-surface)' : 'hsl(var(--mn-ink) / 0.04)'),
                  border: isDesktopShell
                    ? 'none'
                    : `1px solid ${chatOpen ? 'var(--border)' : 'hsl(var(--mn-ink) / 0.12)'}`,
                  color: chatOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
                title="Chat about your profile — your mind can pull memories that informed each insight"
              >
                {chatOpen ? 'Close chat' : 'Ask about profile'}
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Profile actions"
                    className={isDesktopShell ? 'text-[0.6875rem] px-2 py-1.5 rounded' : 'text-[10px] px-2 py-1.5 rounded'}
                    style={{
                      background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'transparent',
                      border: isDesktopShell ? 'none' : '1px solid var(--border-subtle)',
                      color: 'var(--text-ghost)',
                      cursor: 'pointer',
                      lineHeight: 1,
                      letterSpacing: '0.1em',
                    }}
                    title="More profile actions"
                  >
                    ⋯
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className={isDesktopShell ? 'text-xs' : 'text-[11px]'}>
                  <DropdownMenuItem
                    onSelect={() => void generateProfile()}
                    disabled={generating}
                  >
                    {generating ? 'Regenerating…' : 'Regenerate analysis'}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void loadData()}>
                    Refresh data
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          {/* Status strip — always visible across tabs */}
          <div style={{ marginTop: 8, marginBottom: 4 }}>
            <StatusStrip
              items={[
                { label: 'version', value: `v${profile.version ?? 1}` },
                { label: 'updated', value: profile.updated_at ? new Date(profile.updated_at).toLocaleDateString() : '—' },
                { label: 'memories', value: String(memoryStats?.total ?? 0) },
                { label: 'confidence', value: `${((memoryStats?.avgConfidence ?? 0) * 100).toFixed(0)}%` },
                { label: 'memory types', value: String(Object.keys(memoryStats?.byType ?? {}).length) },
                { label: 'themes', value: String(memoryStats?.topTags.length ?? 0) },
                { label: 'engrams', value: String(engramSummary?.total ?? 0) },
              ]}
            />
          </div>
        </div>

        {/* Content (tabs handled by sidebar) */}
        <div
          className="flex-1 overflow-y-auto"
          style={{
            padding: ['Portrait', 'Communication', 'Cognition', 'Emotions', 'Values', 'Relationships', 'Growth', 'Shadow'].includes(activeTab) ? 0 : '8px 24px 24px',
            scrollbarWidth: 'thin',
            scrollbarColor: 'var(--border) transparent',
          }}
        >
          <div key={activeTab} className="tab-transition-panel">
            <ProfileTabBoundary tab={activeTab} isDesktopShell={isDesktopShell} onRetry={() => void loadData()}>
              {activeTab === 'Portrait' && (
                <PortraitMind profile={profile as any} memoryStats={memoryStats} engramSummary={engramSummary} />
              )}
              {activeTab === 'Personality' && <PersonalityTab data={profile.personality_dimensions} />}
              {activeTab === 'Communication' && (
                <CommunicationMind
                  data={profile.communication_patterns}
                  updatedAt={profile.updated_at}
                  version={profile.version}
                />
              )}
              {activeTab === 'Emotions' && (
                <EmotionsMind
                  data={profile.emotional_landscape}
                  emotionalSeries={emotionalSeries}
                  memoryStats={memoryStats}
                  updatedAt={profile.updated_at}
                  version={profile.version}
                />
              )}
              {activeTab === 'Values' && (
                <ValuesMind
                  data={profile.values_hierarchy}
                  memoryStats={memoryStats}
                  updatedAt={profile.updated_at}
                  version={profile.version}
                />
              )}
              {activeTab === 'Relationships' && (
                <RelationshipsMind
                  data={profile.relational_dynamics}
                  updatedAt={profile.updated_at}
                  version={profile.version}
                />
              )}
              {activeTab === 'Cognition' && (
                <CognitionMind
                  data={profile.cognitive_tendencies}
                  byType={memoryStats?.byType}
                  engramTotal={engramSummary?.total}
                  updatedAt={profile.updated_at}
                  version={profile.version}
                />
              )}
              {activeTab === 'Growth' && (
                <GrowthMind
                  data={profile.growth_edges}
                  updatedAt={profile.updated_at}
                  version={profile.version}
                />
              )}
              {activeTab === 'Shadow' && (
                <ShadowMind
                  data={profile.shadow_patterns}
                  memoryStats={memoryStats}
                  updatedAt={profile.updated_at}
                  version={profile.version}
                />
              )}
              {FEATURE_PROFILE_VIEW_SLOTS.length > 0 && activeTab === 'Portrait' ? (
                <Suspense fallback={null}>
                  {FEATURE_PROFILE_VIEW_SLOTS.map((slot) => {
                    const SlotComponent = slot.component;
                    return (
                      <section key={slot.id} aria-label={slot.label}>
                        <SlotComponent agentId={activeAgentId} />
                      </section>
                    );
                  })}
                </Suspense>
              ) : null}
            </ProfileTabBoundary>
          </div>
        </div>
      </div>

      {chatOpen && (
        <div className="profile-split-chat flex flex-col min-h-0" data-profile-chat="true">
          <ProfileChatPanel onClose={() => setChatOpen(false)} starterPrompts={starterPrompts} agentId={activeAgentId} />
        </div>
      )}
    </div>
  );
}

/* ─── Personality Tab ─── */
function PersonalityTab({ data }: { data: any }) {
  const record = asProfileRecord(data);
  if (!Object.keys(record).length) return <EmptySection label="personality dimensions" />;
  const bigFive = asProfileRecord(record.big_five);
  const attachmentStyle = asProfileRecord(record.attachment_style);
  const cognitiveStyle = profileText(asProfileRecord(record.cognitive_style).prose) || profileText(record.cognitive_style);
  const locusOfControl = profileText(record.locus_of_control);

  const attachmentMap: Record<string, { x: number; y: number }> = {
    'secure': { x: 25, y: 75 },
    'anxious-preoccupied': { x: 80, y: 75 },
    'anxious': { x: 80, y: 75 },
    'preoccupied': { x: 80, y: 75 },
    'dismissive-avoidant': { x: 25, y: 25 },
    'dismissive': { x: 25, y: 25 },
    'avoidant': { x: 50, y: 25 },
    'fearful-avoidant': { x: 80, y: 25 },
    'disorganized': { x: 80, y: 25 },
  };
  const attachmentPrimary = profileText(attachmentStyle.primary).toLowerCase();
  const attachmentCoords = Object.entries(attachmentMap).find(([k]) => attachmentPrimary.includes(k))?.[1] ?? null;

  return (
    <div>
      {Object.keys(bigFive).length > 0 && (
        <>
          <SectionEyebrow
            index="§ I"
            label="Traces"
            lede="Big Five projected as oscilloscope traces. Each marker's deflection from the bell-curve mean is the deviation from population baseline."
          />
          <div style={{ paddingTop: 6 }}>
            {Object.entries(bigFive).map(([trait, info]: [string, any]) => (
              <TraitTrace
                key={trait}
                label={trait}
                value={profileNumber(isProfileRecord(info) ? info.score : info, 50)}
                max={100}
                evidence={isProfileRecord(info) ? profileText(info.evidence) : undefined}
              />
            ))}
          </div>
        </>
      )}

      {Object.keys(attachmentStyle).length > 0 && (
        <>
          <SectionDivider />
          <SectionEyebrow
            index="§ II"
            label="Attachment"
            lede="Attachment style placed inside the anxiety × closeness phase diagram. The dot is your position; the quadrant labels name the archetype."
          />
          <div className="grid grid-cols-1 md:grid-cols-[minmax(240px,300px)_1fr] gap-8 md:gap-10 items-center" style={{ padding: '8px 0 12px' }}>
            <PhaseDiagram
              xLabel="Anxiety"
              yLabel="Comfort with Closeness"
              xValue={attachmentCoords?.x ?? 50}
              yValue={attachmentCoords?.y ?? 50}
              regions={[
                { label: 'Secure', x: 0, y: 50, w: 50, h: 50 },
                { label: 'Preoccupied', x: 50, y: 50, w: 50, h: 50 },
                { label: 'Dismissive', x: 0, y: 0, w: 50, h: 50 },
                { label: 'Fearful', x: 50, y: 0, w: 50, h: 50 },
              ]}
              size={260}
            />
            <div>
              <div style={{ fontSize: 18, fontFamily: 'var(--font-sans)', fontStyle: 'italic', color: 'var(--text-primary)', marginBottom: 14, textTransform: 'capitalize', letterSpacing: '0.005em' }}>
                {profileText(attachmentStyle.primary) || 'Attachment pattern'}
              </div>
              {profileText(attachmentStyle.evidence) && (
                <p style={{ fontSize: 13, color: 'var(--text-body)', lineHeight: 1.75, margin: 0 }}>
                  {profileText(attachmentStyle.evidence)}
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {(cognitiveStyle || locusOfControl) && (
        <>
          <SectionDivider />
          <SectionEyebrow
            index="§ III"
            label="Orientation"
            lede="Where your mind defaults: cognitive style and locus of control patterns observed across the corpus."
          />
          {cognitiveStyle && <InsightPlate label="Cognitive style" text={cognitiveStyle} prominence="lead" />}
          {locusOfControl && <InsightPlate label="Locus of control" text={locusOfControl} prominence="lead" />}
        </>
      )}

      <TabColophon name="Personality" page={2} />
    </div>
  );
}

function EmptySection({ label }: { label: string }) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <div className="flex items-center justify-center py-16">
      <div className={isDesktopShell ? 'text-xs' : 'text-[11px]'} style={{ color: 'var(--text-ghost)' }}>
        No {label} data available yet. Import conversations to generate insights.
      </div>
    </div>
  );
}
