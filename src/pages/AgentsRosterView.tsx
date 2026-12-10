import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { MessageSquareText, Plus } from 'lucide-react';
import {
  fingerprintFromSeed,
  normalizeWalletCardSpec,
} from '@/lib/identity';
import { WalletCardFrontFace } from '@/components/agents/WalletCardFace';
import {
  formatModelDisplay,
  loadAgentsRoster,
  type AgentsRosterItem,
} from '@/lib/agentRoomData';
import { AgentDendrite } from '@/components/shell/AgentDendrite';
import { SkeletonBar, SkeletonReveal } from '@/components/shell/LoadingLanguage';
import { useAuthStore } from '@/stores/authStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useThreadStore } from '@/stores/threadStore';
import { useTokenGateStore } from '@/stores/tokenGateStore';
import { useShellStore } from '@/stores/shellStore';
import '@/styles/identity-card.css';
import '@/styles/agent-room.css';

const CreateAgentModal = lazy(() => import('@/components/settings/CreateAgentModal'));

type RosterFilter = 'all' | 'imessage' | 'web';

export interface AgentsRosterViewProps {
  /** Optional offline fixture items for DEV preview harnesses & tests. */
  previewData?: AgentsRosterItem[];
  /** Optional override handler when a mind card is selected in preview mode. */
  onSelectAgent?: (agentId: string) => void;
  /** Optional override handler for `+ New mind` in preview mode. */
  onNewMind?: () => void;
}

function RosterCard({
  item,
  onSelect,
}: {
  item: AgentsRosterItem;
  onSelect: (id: string) => void;
}) {
  const walletSpec = useMemo(
    () =>
      normalizeWalletCardSpec({
        agentId: item.id,
        handle: item.handle,
        displayName: item.name,
        glyphSeed: item.glyphSeed || item.id,
        sealedMemories: item.memoryCount,
        role: item.roleBadge,
        model: item.modelDisplay,
        createdAt: item.hatchedDate,
        imessageLinked: item.imessageLinked,
      }),
    [
      item.id,
      item.handle,
      item.name,
      item.glyphSeed,
      item.memoryCount,
      item.roleBadge,
      item.modelDisplay,
      item.hatchedDate,
      item.imessageLinked,
    ],
  );
  const isWorking = item.status === 'working';
  const statusText =
    item.status === 'working'
      ? 'working'
      : item.status === 'errored'
        ? 'issue'
        : item.status === 'off'
          ? 'off'
          : 'resting';

  return (
    <button
      type="button"
      className="poly-agents-roster__card"
      data-testid={`roster-card-${item.id}`}
      onClick={() => onSelect(item.id)}
      aria-label={`Open ${item.name}'s room (${statusText}, ID:${item.fingerprint})`}
    >
      <div className="poly-agents-roster__plate" aria-hidden="true">
        <WalletCardFrontFace
          spec={walletSpec}
          edition="auto"
          initialScale={220 / 600}
          displaySignaturePx={40}
        />
        <span className="poly-agents-roster__plate-rim" />
      </div>

      <div className="poly-agents-roster__card-body">
        <div className="poly-agents-roster__card-row">
          <span className="poly-agents-roster__name-wrap">
            <AgentDendrite
              residentKey={item.id}
              size={18}
              group="roster"
              working={isWorking}
            />
            <span className="poly-agents-roster__name t-own">{item.name}</span>
          </span>
          <span
            className="poly-agents-roster__state"
            data-state={item.status}
          >
            {statusText}
          </span>
        </div>

        {item.tagline ? (
          <p className="poly-agents-roster__tagline t-own" title={item.tagline}>
            {item.tagline}
          </p>
        ) : (
          <p className="poly-agents-roster__role" title={`${item.role} · ${item.modelDisplay}`}>
            {item.role} · {item.modelDisplay}
          </p>
        )}

        <div className="poly-agents-roster__counts">
          <span>{item.memoryCount.toLocaleString('en-US')} kept</span>
          <span>
            {item.worksCount} {item.worksCount === 1 ? 'work' : 'works'}
          </span>
        </div>
      </div>
    </button>
  );
}

export const AgentsRosterView: React.FC<AgentsRosterViewProps> = ({
  previewData,
  onSelectAgent,
  onNewMind,
}) => {
  const isPreview = Array.isArray(previewData);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const user = useAuthStore((s) => s.user);
  const storeAgents = useAgentSettingsStore((s) => s.agents);
  const loadStoreAgents = useAgentSettingsStore((s) => s.load);
  const isStreaming = useThreadStore((s) => s.isStreaming);
  const activeScopeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const tokenGateStatus = useTokenGateStore((s) => s.status);
  const hydrateTokenGate = useTokenGateStore((s) => s.hydrate);
  const setLip = useShellStore((s) => s.setLip);
  const clearLip = useShellStore((s) => s.clearLip);

  const [loadedItems, setLoadedItems] = useState<AgentsRosterItem[] | null>(null);
  const [loading, setLoading] = useState(!isPreview);
  const [filter, setFilter] = useState<RosterFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const refreshRoster = useCallback(async (userId: string) => {
    setLoading(true);
    const items = await loadAgentsRoster(userId);
    setLoadedItems(items);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isPreview || !user?.id) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    void loadStoreAgents(user.id);
    setLoading(true);
    void loadAgentsRoster(user.id).then((items) => {
      if (cancelled) return;
      setLoadedItems(items);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isPreview, user?.id, loadStoreAgents]);

  useEffect(() => {
    if (isPreview || !user?.id || tokenGateStatus !== 'unknown') return;
    void hydrateTokenGate();
  }, [isPreview, user?.id, tokenGateStatus, hydrateTokenGate]);

  const customAgentCount = useMemo(
    () => storeAgents.filter((a) => !a.locked && !a.is_system).length,
    [storeAgents],
  );
  const hasAdditionalAgentAccess =
    tokenGateStatus === 'verified' || tokenGateStatus === 'bypass';
  const checkingAccess =
    customAgentCount >= 1
    && (tokenGateStatus === 'unknown' || tokenGateStatus === 'checking');
  const canCreateAgent = customAgentCount < 1 || hasAdditionalAgentAccess;
  const newMindLabel =
    customAgentCount >= 1 && !hasAdditionalAgentAccess ? 'Unlock more' : 'New agent';

  const handleNewMind = useCallback(() => {
    if (onNewMind) {
      onNewMind();
      return;
    }
    if (isPreview) return;
    if (canCreateAgent) {
      setCreateOpen(true);
      return;
    }
    navigate('/access', { state: { from: '/agents', reason: 'agent_limit' } });
  }, [onNewMind, isPreview, canCreateAgent, navigate]);

  // Honor `?new=1` deep link from AgentsRail `+` button
  useEffect(() => {
    if (isPreview) return;
    if (searchParams.get('new') === '1') {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
      handleNewMind();
    }
  }, [isPreview, searchParams, setSearchParams, handleNewMind]);

  // Configure top ShellLip when live
  useEffect(() => {
    if (isPreview) return;
    const ownerPath = location.pathname;
    setLip({
      title: 'Agents',
      ownerPath,
      actionsNode: (
        <button
          type="button"
          className="luca-lip-pill"
          onClick={handleNewMind}
          disabled={checkingAccess}
        >
          <Plus size={13} strokeWidth={1.8} aria-hidden="true" />
          <span>{newMindLabel}</span>
        </button>
      ),
    });
    return () => {
      if (useShellStore.getState().lip.ownerPath === ownerPath) {
        clearLip();
      }
    };
  }, [isPreview, location.pathname, setLip, clearLip, handleNewMind, checkingAccess, newMindLabel]);

  // Combine enriched Supabase roster with fast immediate store fallback + live working state
  const items = useMemo<AgentsRosterItem[]>(() => {
    if (isPreview) return previewData ?? [];
    const base: AgentsRosterItem[] =
      loadedItems && loadedItems.length > 0
        ? loadedItems
        : storeAgents.map((a) => {
            const seed = `${user?.id || 'local'}:${a.id}`;
            return {
              id: a.id,
              name: a.name || a.id,
              handle: a.id.toLowerCase(),
              role: a.role || (a.id === 'luca' ? 'resident companion' : 'custom'),
              roleBadge: a.id === 'luca' || a.is_system ? 'RESIDENT' : 'WEB MIND',
              model: a.model,
              modelDisplay: formatModelDisplay(a.model),
              status: a.status === 'errored' ? 'errored' : a.status === 'off' ? 'off' : 'resting',
              glyphSeed: seed,
              fingerprint: fingerprintFromSeed(seed),
              imessageLinked: false,
              hasWebConfig: true,
              isSystem: a.is_system,
              locked: a.locked,
              memoryCount: 0,
              worksCount: 0,
              hatchedDate: new Date().toISOString(),
            };
          });

    return base.map((item) => ({
      ...item,
      status:
        isStreaming && activeScopeAgentId === item.id
          ? 'working'
          : item.status,
    }));
  }, [isPreview, previewData, loadedItems, storeAgents, user?.id, isStreaming, activeScopeAgentId]);

  const linkedCount = useMemo(
    () => items.filter((i) => i.imessageLinked).length,
    [items],
  );
  const webOnlyCount = items.length - linkedCount;

  const visibleItems = useMemo(() => {
    if (filter === 'imessage') return items.filter((i) => i.imessageLinked);
    if (filter === 'web') return items.filter((i) => !i.imessageLinked);
    return items;
  }, [items, filter]);

  const handleSelect = useCallback(
    (id: string) => {
      if (onSelectAgent) {
        onSelectAgent(id);
        return;
      }
      navigate(`/agents/${encodeURIComponent(id)}`);
    },
    [onSelectAgent, navigate],
  );

  const showFilterBar = items.length > 6 && linkedCount > 0 && webOnlyCount > 0;

  return (
    <div className="poly-agents-roster" data-testid="agents-roster-view">
      <div className="poly-agents-roster__inner">
        <header className="poly-agents-roster__head">
          <div>
            <h1 className="poly-agents-roster__title t-own">Agents</h1>
            <p className="poly-agents-roster__subtitle">
              {items.length > 0
                ? `${items.length} ${items.length === 1 ? 'agent' : 'agents'} · private rooms and notebooks`
                : 'Each agent keeps their own private room and notebook.'}
            </p>
          </div>

          <div className="poly-agents-roster__actions">
            {!isPreview ? (
              <button
                type="button"
                className="poly-agents-roster__btn"
                onClick={() => navigate('/link-imessage')}
              >
                <MessageSquareText size={14} strokeWidth={1.7} aria-hidden="true" />
                <span>Link iMessage</span>
              </button>
            ) : null}
            <button
              type="button"
              className="poly-agents-roster__btn poly-agents-roster__btn--primary"
              style={{ borderRadius: 999 }}
              onClick={handleNewMind}
              disabled={checkingAccess}
              data-testid="roster-new-mind-btn"
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              <span>{newMindLabel}</span>
            </button>
          </div>
        </header>

        {showFilterBar ? (
          <div
            className="poly-agents-roster__filters"
            role="group"
            aria-label="Filter minds"
          >
            <button
              type="button"
              className="poly-agents-roster__filter-btn"
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              <span>All</span>
              <span>{items.length}</span>
            </button>
            <button
              type="button"
              className="poly-agents-roster__filter-btn"
              aria-pressed={filter === 'imessage'}
              onClick={() => setFilter('imessage')}
            >
              <span>iMessage</span>
              <span>{linkedCount}</span>
            </button>
            <button
              type="button"
              className="poly-agents-roster__filter-btn"
              aria-pressed={filter === 'web'}
              onClick={() => setFilter('web')}
            >
              <span>Web</span>
              <span>{webOnlyCount}</span>
            </button>
          </div>
        ) : null}

        <SkeletonReveal
          loading={loading && items.length === 0}
          fallback={
            <div className="poly-agents-roster__grid" role="status" aria-label="Loading agents">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  style={{
                    background: 'hsl(var(--mn-raised))',
                    borderRadius: 12,
                    padding: 16,
                    display: 'grid',
                    gap: 12,
                  }}
                >
                  <SkeletonBar style={{ width: '100%', height: 132, borderRadius: 8 }} />
                  <SkeletonBar style={{ width: '54%', height: 14 }} />
                  <SkeletonBar style={{ width: '78%', height: 11 }} />
                </div>
              ))}
            </div>
          }
        >
          {visibleItems.length === 0 ? (
            <div className="poly-agents-roster__empty">
              <span>
                {filter === 'imessage'
                  ? 'No minds are linked over iMessage yet.'
                  : 'No minds here yet.'}
              </span>
              {filter === 'imessage' && !isPreview ? (
                <button
                  type="button"
                  className="poly-agents-roster__btn"
                  onClick={() => navigate('/link-imessage')}
                >
                  Pair over iMessage
                </button>
              ) : (
                <button
                  type="button"
                  className="poly-agents-roster__btn"
                  onClick={handleNewMind}
                >
                  Create a mind
                </button>
              )}
            </div>
          ) : (
            <div className="poly-agents-roster__grid">
              {visibleItems.map((item) => (
                <RosterCard key={item.id} item={item} onSelect={handleSelect} />
              ))}
            </div>
          )}
        </SkeletonReveal>
      </div>

      {!isPreview && createOpen ? (
        <Suspense fallback={null}>
          <CreateAgentModal
            open={createOpen}
            onClose={() => {
              setCreateOpen(false);
              if (user?.id) {
                void refreshRoster(user.id);
              }
            }}
          />
        </Suspense>
      ) : null}
    </div>
  );
};

export default AgentsRosterView;
