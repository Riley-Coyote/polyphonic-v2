/**
 * MindView — renders `MnemosNotebookShell` at `room="mind"` in `'desktop'`
 * shell mode, and preserves the classic Round-2 Mind streams view untouched
 * when `shellVersion === 'classic'`.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { useCognitiveStore } from '@/stores/cognitiveStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useViewTabStore, type MindTab } from '@/stores/viewTabStore';
import { useShellStore } from '@/stores/shellStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { MobileSubTabs } from '@/components/shell/MobileSubTabs';
import { resolveMnemosRoomFromLocation } from '@/components/shell/rails/MemoryRail';
import {
  MnemosNotebookShell,
  type MnemosShellRoom,
} from '@/components/memory/notebook/MnemosNotebookShell';
import MindOverview from '@/components/mind/MindOverview';
import MindStreamShell, {
  StreamFilter,
  applyStreamFilter,
} from '@/components/mind/MindStreamShell';

function timeAgoLong(date: string): string {
  const diff = Date.now() - new Date(date).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function DesktopMindView() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const activeAgentName = useAgentScopeStore(
    (s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca',
  );

  const room = resolveMnemosRoomFromLocation(location.pathname, location.search);
  const selectedItemId = searchParams.get('id');

  useEffect(() => {
    const ownerPath = location.pathname;
    setLip({ title: 'Mnemos', ownerPath });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [location.pathname, setLip, clearLip]);

  const handleRoomChange = useCallback(
    (nextRoom: MnemosShellRoom, itemId?: string | null) => {
      const next = new URLSearchParams();
      next.set('room', nextRoom);
      if (itemId) next.set('id', itemId);
      navigate(`/memory?${next.toString()}`);
    },
    [navigate],
  );

  return (
    <MnemosNotebookShell
      room={room}
      onRoomChange={handleRoomChange}
      agentId={activeAgentId}
      agentName={activeAgentName}
      selectedItemId={selectedItemId}
    />
  );
}

/* ─── Classic generic stream tab (Thoughts / Dreams / Wanderings / Insights / Reflections) ─── */
interface StreamTabConfig {
  num: string;
  label: string;
  title: string;
  subtitle: (n: number) => string;
  searchPlaceholder: string;
  empty: string;
  poetic?: boolean;
  kindLabel: string;
}

function StreamTab<
  T extends {
    id: string;
    content: string;
    created_at: string;
    salience?: number;
    strength?: number;
    tags?: string[];
    content_integrity_status?: string;
  },
>({ items, cfg }: { items: T[]; cfg: StreamTabConfig }) {
  const [filter, setFilter] = useState<StreamFilter>('all');
  const [query, setQuery] = useState('');

  const visible = applyStreamFilter(items, filter, query);

  return (
    <MindStreamShell
      num={cfg.num}
      streamLabel={cfg.label}
      title={cfg.title}
      subtitle={cfg.subtitle(items.length)}
      searchPlaceholder={cfg.searchPlaceholder}
      filter={filter}
      onFilterChange={setFilter}
      query={query}
      onQueryChange={setQuery}
    >
      {visible.length === 0 ? (
        <div className="s-empty">{cfg.empty}</div>
      ) : (
        <div className="s-list">
          {visible.map((item) => {
            const score = item.salience ?? item.strength;
            return (
              <article key={item.id} className="s-row">
                <div className="s-row-meta">
                  <span className="dot" />
                  <span className="kind">{cfg.kindLabel}</span>
                  <span className="time">{timeAgoLong(item.created_at)}</span>
                  {typeof score === 'number' && (
                    <span className="salience">{score.toFixed(2)}</span>
                  )}
                  {item.content_integrity_status === 'suspect' && (
                    <span className="integrity-suspect">review</span>
                  )}
                </div>
                <div className={`s-row-content${cfg.poetic ? ' poetic' : ''}`}>
                  {item.content}
                </div>
                {item.tags && item.tags.length > 0 && (
                  <div className="s-row-tags">
                    {item.tags
                      .filter((t) => !['inner-life', 'consolidation'].includes(t))
                      .slice(0, 6)
                      .map((t) => (
                        <span key={t} className="s-row-tag">
                          {t}
                        </span>
                      ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </MindStreamShell>
  );
}

/* ─── Classic Beliefs tab ─── */
function BeliefsTab() {
  const { beliefs, memoryStats } = useCognitiveStore();
  const activeAgentName = useAgentScopeStore(
    (s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca',
  );
  const [filter, setFilter] = useState<StreamFilter>('all');
  const [query, setQuery] = useState('');

  const filtered = beliefs
    .filter((b) => {
      if (filter === 'today') {
        const date = b.updated_at || b.created_at;
        if (!date) return false;
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        return new Date(date) >= start;
      }
      if (filter === 'salient') return b.strength >= 0.6;
      return true;
    })
    .filter((b) => !query || b.text.toLowerCase().includes(query.toLowerCase()));

  return (
    <MindStreamShell
      num="06"
      streamLabel="BELIEFS"
      title="Beliefs"
      subtitle={`${memoryStats.beliefs_count || beliefs.length} beliefs. What ${activeAgentName} holds true — ranked by confidence.`}
      searchPlaceholder="Search beliefs…"
      filter={filter}
      onFilterChange={setFilter}
      query={query}
      onQueryChange={setQuery}
    >
      {filtered.length === 0 ? (
        <div className="s-empty">No beliefs formed yet.</div>
      ) : (
        <div className="s-belief-list">
          {filtered.map((b) => {
            const timestamp = b.updated_at || b.created_at;
            const detail = b.domain || b.confidence_tier || 'belief';
            return (
              <div key={b.id || b.text} className="s-belief">
                <div className="s-belief-head">
                  <span className="s-belief-domain">{detail}</span>
                  {b.content_integrity_status === 'suspect' && (
                    <span
                      className="integrity-suspect"
                      title={b.content_integrity_reason || 'Possible legacy truncation'}
                    >
                      review
                    </span>
                  )}
                  <span className="s-belief-conf">{b.strength.toFixed(2)}</span>
                </div>
                <p className="s-belief-content">{b.text}</p>
                <div className="s-belief-foot">
                  <div className="s-belief-bar">
                    <div
                      className="s-belief-bar-fill"
                      style={{ width: `${Math.round(b.strength * 100)}%` }}
                    />
                  </div>
                  <span
                    className={`s-belief-revised${timestamp && timeAgoLong(timestamp) === 'now' ? ' fresh' : ''}`}
                  >
                    {timestamp ? `updated · ${timeAgoLong(timestamp)}` : 'current'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </MindStreamShell>
  );
}

/* ─── Classic Activity tab ─── */
function ActivityTab() {
  const { activityLog } = useCognitiveStore();
  const activeAgentName = useAgentScopeStore(
    (s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca',
  );
  const [filter, setFilter] = useState<StreamFilter>('all');
  const [query, setQuery] = useState('');

  const filtered = activityLog
    .filter((ev) => {
      if (filter === 'today') {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        return new Date(ev.created_at) >= start;
      }
      return true;
    })
    .filter(
      (ev) =>
        !query ||
        (ev.title || ev.summary || '').toLowerCase().includes(query.toLowerCase()),
    );

  return (
    <MindStreamShell
      num="07"
      streamLabel="ACTIVITY"
      title="Activity"
      subtitle={`${activityLog.length} events. Everything ${activeAgentName} did between conversations.`}
      searchPlaceholder="Search activity…"
      filter={filter}
      onFilterChange={setFilter}
      query={query}
      onQueryChange={setQuery}
    >
      {filtered.length === 0 ? (
        <div className="s-empty">Quiet. No autonomous activity yet.</div>
      ) : (
        <div className="s-activity-list">
          {filtered.map((ev) => {
            const cls = activityClass(ev.activity_type);
            return (
              <div key={ev.id} className={`m-activity-row ${cls}`}>
                <div className="m-activity-rail">
                  <div className="m-activity-dot" />
                  <div className="m-activity-line" />
                </div>
                <div className="m-activity-body">
                  <div className="m-activity-type">
                    {cls}
                    {ev.content_integrity_status === 'suspect' && (
                      <span
                        className="integrity-suspect"
                        title={
                          ev.content_integrity_reason || 'Possible legacy truncation'
                        }
                      >
                        review
                      </span>
                    )}
                  </div>
                  <div className="m-activity-summary">
                    {ev.summary || ev.title || ev.activity_type.replace(/_/g, ' ')}
                  </div>
                </div>
                <div className="m-activity-time">{timeAgoLong(ev.created_at)}</div>
              </div>
            );
          })}
        </div>
      )}
    </MindStreamShell>
  );
}

function activityClass(
  t: string,
): 'thought' | 'dream' | 'insight' | 'reflection' | 'belief' | 'consolidate' {
  if (t.includes('dream')) return 'dream';
  if (t.includes('insight')) return 'insight';
  if (t.includes('reflect')) return 'reflection';
  if (t.includes('belief')) return 'belief';
  if (t.includes('consolidat')) return 'consolidate';
  return 'thought';
}

const MOBILE_MIND_TABS: Array<{ id: MindTab; label: string }> = [
  { id: 'Overview', label: 'Overview' },
  { id: 'Thoughts', label: 'Thoughts' },
  { id: 'Dreams', label: 'Dreams' },
  { id: 'Wanderings', label: 'Wanderings' },
  { id: 'Insights', label: 'Insights' },
  { id: 'Reflections', label: 'Reflections' },
  { id: 'Beliefs', label: 'Beliefs' },
  { id: 'Activity', label: 'Activity' },
];

function ClassicMindView() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeTab = useViewTabStore((s) => s.mindTab);
  const setMindTab = useViewTabStore((s) => s.setMindTab);
  const user = useAuthStore((s) => s.user);
  const {
    load,
    loadMindData,
    subscribe,
    loaded,
    scope,
    thoughts,
    dreams,
    insights,
    reflections,
    wanderings,
  } = useCognitiveStore();
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const activeAgentName = useAgentScopeStore(
    (s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca',
  );

  const tabParam = searchParams.get('tab');
  useEffect(() => {
    if (!tabParam) return;
    const match = MOBILE_MIND_TABS.find((t) => t.id.toLowerCase() === tabParam.toLowerCase());
    if (match && match.id !== activeTab) {
      setMindTab(match.id);
    }
  }, [tabParam, activeTab, setMindTab]);

  useEffect(() => {
    if (user) {
      load(user.id, activeAgentId);
      loadMindData(user.id, activeAgentId);
      const unsub = subscribe(user.id, activeAgentId);
      return unsub;
    }
  }, [user, activeAgentId, load, loadMindData, subscribe]);

  const isLoadingScope = Boolean(
    user && (!loaded || scope?.userId !== user.id || scope?.agentId !== activeAgentId),
  );

  return (
    <div
      className="flex flex-col flex-1 min-h-0 overflow-hidden"
      style={{ animation: 'viewFadeIn var(--dur-normal) var(--ease-out) both' }}
    >
      <MobileSubTabs
        ariaLabel="Inner life streams"
        items={MOBILE_MIND_TABS}
        activeId={activeTab}
        onSelect={(id) => {
          setMindTab(id as MindTab);
          navigate(`/mind?tab=${id.toLowerCase()}`);
        }}
      />
      <div className="flex-1 overflow-y-auto" style={{ padding: 0 }}>
        {isLoadingScope ? (
          <div
            role="status"
            aria-label={`Loading ${activeAgentName}'s mind`}
            style={{
              padding: '40px 28px',
              display: 'grid',
              gap: 14,
              maxWidth: 720,
              color: 'var(--text-ghost)',
              fontSize: 13,
            }}
          >
            <div>Loading {activeAgentName}&apos;s inner life…</div>
          </div>
        ) : (
        <div key={activeTab} className="tab-transition-panel">
          {activeTab === 'Overview' && <MindOverview />}
          {activeTab === 'Thoughts' && (
            <StreamTab
              items={thoughts}
              cfg={{
                num: '01',
                label: 'THOUGHTS STREAM',
                title: 'Thoughts',
                kindLabel: 'thought',
                subtitle: (n) =>
                  `${n} thoughts. Live working stream — reflections, questions, observations as they happen.`,
                searchPlaceholder: 'Search thoughts…',
                empty: 'No thoughts yet.',
              }}
            />
          )}
          {activeTab === 'Dreams' && (
            <StreamTab
              items={dreams}
              cfg={{
                num: '02',
                label: 'DREAMS STREAM',
                title: 'Dreams',
                kindLabel: 'dream',
                poetic: true,
                subtitle: (n) =>
                  `${n} dreams. Memory consolidations that surface overnight.`,
                searchPlaceholder: 'Search dreams…',
                empty: 'No dreams yet.',
              }}
            />
          )}
          {activeTab === 'Wanderings' && (
            <StreamTab
              items={wanderings}
              cfg={{
                num: '03',
                label: 'WANDERINGS STREAM',
                title: 'Wanderings',
                kindLabel: 'wandering',
                subtitle: (n) =>
                  `${n} wanderings. Untethered drifts during idle.`,
                searchPlaceholder: 'Search wanderings…',
                empty: 'No wanderings yet.',
              }}
            />
          )}
          {activeTab === 'Insights' && (
            <StreamTab
              items={insights}
              cfg={{
                num: '04',
                label: 'INSIGHTS STREAM',
                title: 'Insights',
                kindLabel: 'insight',
                subtitle: (n) =>
                  `${n} insights. Patterns ${activeAgentName} crystallized across conversations.`,
                searchPlaceholder: 'Search insights…',
                empty: 'No insights crystallized yet.',
              }}
            />
          )}
          {activeTab === 'Reflections' && (
            <StreamTab
              items={reflections}
              cfg={{
                num: '05',
                label: 'REFLECTIONS STREAM',
                title: 'Reflections',
                kindLabel: 'reflection',
                subtitle: (n) =>
                  `${n} reflections. Deeper, persistent ideas about self and relationships.`,
                searchPlaceholder: 'Search reflections…',
                empty: 'No reflections yet.',
              }}
            />
          )}
          {activeTab === 'Beliefs' && <BeliefsTab />}
          {activeTab === 'Activity' && <ActivityTab />}
        </div>
        )}
      </div>
    </div>
  );
}

export default function MindView() {
  const shellVersion = useShellVersionStore((s) => s.version);
  if (shellVersion === 'classic') return <ClassicMindView />;
  return <DesktopMindView />;
}
