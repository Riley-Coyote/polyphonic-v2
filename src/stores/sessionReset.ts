import { supabase } from '@/integrations/supabase/client';
import { useAccountPortabilityStore } from '@/stores/accountPortabilityStore';
import { useAgentConsultStore } from '@/stores/agentConsultStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { useAgentSocialChannelStore } from '@/stores/agentSocialChannelStore';
import { useArtifactStore } from '@/stores/artifactStore';
import { useAttachmentStore } from '@/stores/attachmentStore';
import { useBrowserSessionStore } from '@/stores/browserSessionStore';
import { useCanvasStore } from '@/stores/canvasStore';
import { useCheckpointStore } from '@/stores/checkpointStore';
import { useCognitiveStore } from '@/stores/cognitiveStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { useCompanionShelfStore } from '@/stores/companionShelfStore';
import { useDigestStore } from '@/stores/digestStore';
import { useDrawerStore } from '@/stores/drawerStore';
import { useGenesisStore } from '@/stores/genesisStore';
import { useGroupRoomStore } from '@/stores/groupRoomStore';
import { useGroupSessionStore } from '@/stores/groupSessionStore';
import { useHandleStore } from '@/stores/handleStore';
import { useHypomnemaStore } from '@/stores/hypomnemaStore';
import { useImportStore } from '@/stores/importStore';
import { useLinkedAccountsStore } from '@/stores/linkedAccountsStore';
import { useLiveMindStore } from '@/stores/liveMindStore';
import { useMailClientStore } from '@/stores/mailClientStore';
import { useMemoryCandidatesStore } from '@/stores/memoryCandidatesStore';
import { invalidateMemoryLoads, useMemoryStore } from '@/stores/memoryStore';
import { useNotificationStore } from '@/stores/notificationStore';
import { useObservabilityStore } from '@/stores/observabilityStore';
import { useObserverStore } from '@/stores/observerStore';
import { usePermissionModalStore } from '@/stores/permissionModalStore';
import { usePortraitGateStore } from '@/stores/portraitGateStore';
import { useProfileCanvasStore } from '@/stores/profileCanvasStore';
import { useProjectStore } from '@/stores/projectStore';
import { useResearchStore } from '@/stores/researchStore';
import { defaultSettings, useSettingsStore } from '@/stores/settingsStore';
import { useSubAgentStore } from '@/stores/subAgentStore';
import { useThreadStore } from '@/stores/threadStore';
import { useTokenGateStore } from '@/stores/tokenGateStore';

const COMPANION_SHELF_STORAGE_KEY = 'polyphonic:companion-shelf:v1';

export function resetClientSessionStores(): void {
  void (supabase as unknown as { removeAllChannels?: () => Promise<unknown> }).removeAllChannels?.();

  useThreadStore.setState({
    threads: [],
    threadsById: {},
    currentThreadId: null,
    messages: [],
    messagesById: {},
    isStreaming: false,
    streamingContent: '',
    streamingThinking: '',
    hasOlderMessages: false,
    loadingOlderMessages: false,
    realtimeDegraded: false,
  });
  useProjectStore.setState({ projects: [], loading: false, error: null });
  useLinkedAccountsStore.getState().reset();
  useAttachmentStore.setState({ pending: [] });
  invalidateMemoryLoads();
  useMemoryStore.setState({
    engrams: [],
    connections: [],
    beliefs: [],
    memories: [],
    selectedEngram: null,
    loading: false,
    loadErrors: {},
    loadedKey: null,
    loadedAt: 0,
    filters: { engram_type: null, state: null, sort: 'recency', search: '' },
  });
  useHypomnemaStore.setState({ entries: [], loading: false });
  useCognitiveStore.setState({
    scope: null,
    modulators: {
      arousal: 0.5,
      resolution: 0.5,
      openness: 0.5,
      surprise_threshold: 0.5,
      social_drive: 0.5,
    },
    emotions: {
      valence: 0,
      arousal: 0.3,
      dominance: 0.5,
      certainty: 0.5,
      novelty: 0.5,
      social: 0.5,
    },
    beliefs: [],
    thoughts: [],
    recentEvents: [],
    activityLog: [],
    emotionalWeather: null,
    dreams: [],
    insights: [],
    reflections: [],
    wanderings: [],
    journalEntries: [],
    loaded: false,
    newThoughtIds: new Set(),
    memoryStats: { total_engrams: 0, active: 0, dormant: 0, archived: 0, connections: 0, beliefs_count: 0 },
  });
  useNotificationStore.setState({
    initiations: [],
    activity: [],
    lastSeenAt: null,
    readIds: new Set(),
    filter: 'all',
  });
  useDigestStore.setState({
    digest: null,
    engrams: [],
    loading: false,
    refreshing: false,
    error: null,
  });
  useCheckpointStore.setState({
    checkpoints: [],
    loading: false,
    error: null,
    expandedIds: new Set(),
    openFiles: {},
    selectedForCompare: [null, null],
    compareResult: null,
    compareLoading: false,
    compareError: null,
  });
  useImportStore.setState({
    stage: 'idle',
    fileName: '',
    fileSize: 0,
    totalConversations: 0,
    filteredCount: 0,
    processedChunks: 0,
    totalChunks: 0,
    memoriesCreated: 0,
    questionsGenerated: 0,
    conflictsDetected: 0,
    pipelineDetail: '',
    error: null,
    importId: null,
    filterStats: null,
    preparedConversations: null,
    platform: null,
    dismissed: false,
    profileData: null,
  });
  useObserverStore.setState({
    notesByThread: {},
    chatByThread: {},
    loadingThread: null,
    asking: false,
  });
  const pendingCancel = useSubAgentStore.getState().pendingCancel;
  if (pendingCancel && typeof window !== 'undefined') {
    window.clearTimeout(pendingCancel.timeoutId);
  }
  useSubAgentStore.setState({
    agents: {},
    events: [],
    overlayOpenForParent: null,
    overlayThreadId: null,
    selectedAgentId: null,
    pendingCancel: null,
  });
  useAgentConsultStore.setState({ byThread: {} });
  useAgentSettingsStore.setState({
    agents: [],
    loading: false,
    loaded: false,
    error: null,
    draftById: {},
  });
  useMemoryCandidatesStore.setState({ items: [], loading: false, error: null });
  useBrowserSessionStore.setState({ sessions: {} });
  useGroupSessionStore.getState().reset();
  const groupRoomState = useGroupRoomStore.getState() as ReturnType<
    typeof useGroupRoomStore.getState
  > & { reset?: () => void };
  if (typeof groupRoomState.reset === 'function') {
    groupRoomState.reset();
  } else {
    useGroupRoomStore.setState({
      rooms: [],
      membersByRoom: {},
      agentsByRoom: {},
      messagesByRoom: {},
      hasOlderByRoom: {},
      loadingOlderRoomId: null,
      jobsByRoom: {},
      memoryByRoom: {},
      roundtableByRoom: {},
      replyModeByRoom: {},
      loadingRooms: false,
      loadingRoomId: null,
      creatingRoom: false,
      error: null,
      inviteUrl: null,
      inviteUrlByRoom: {},
      realtimeDegraded: false,
    });
  }
  useLiveMindStore.getState().clear();
  useLiveMindStore.setState({ activeContext: null, expandedMind: null });
  useMailClientStore.getState().reset();
  const socialChannelState = useAgentSocialChannelStore.getState() as ReturnType<
    typeof useAgentSocialChannelStore.getState
  > & { reset?: () => void };
  if (typeof socialChannelState.reset === 'function') {
    socialChannelState.reset();
  } else {
    useAgentSocialChannelStore.setState({
      byAgentId: {},
      loadingByAgentId: {},
      errorByAgentId: {},
    });
  }
  useObservabilityStore.setState({
    agents: [
      { agent: 'luca', status: 'idle', tokensSinceMidnight: 0, lastActivityAt: null },
      { agent: 'vektor', status: 'idle', tokensSinceMidnight: 0, lastActivityAt: null },
      { agent: 'anima', status: 'idle', tokensSinceMidnight: 0, lastActivityAt: null },
    ],
    sparkline: new Array(24).fill(0),
    activeSubagents: [],
    updatedAt: new Date().toISOString(),
    expanded: false,
  });
  useArtifactStore.setState({ byThread: {}, current: null });
  useCanvasStore.setState({ isOpen: false, activeArtifactId: null, fullscreen: false, seenByThread: {} });
  useProfileCanvasStore.setState({
    profile: null,
    items: [],
    loading: false,
    selectedId: null,
  });
  useHandleStore.setState({ myHandle: null, myAgentHandles: [], loading: false });
  useSettingsStore.setState({ ...defaultSettings, loaded: false });
  useAgentScopeStore.setState({ activeAgentId: 'luca' });
  useDrawerStore.setState({ active: null, payload: null });
  usePermissionModalStore.setState({ active: null });
  useTokenGateStore.getState().reset();
  useAccountPortabilityStore.setState({
    exportStatus: 'idle',
    exportError: null,
    exportJobId: null,
    exportFileName: null,
    exportUrl: null,
    exportExpiresAt: null,
    exportCounts: {},
    exportWarnings: [],
    importStatus: 'idle',
    previewStatus: 'idle',
    importError: null,
    selectedFileName: null,
    archiveText: null,
    preview: null,
    importJobId: null,
    importCounts: {},
    importWarnings: [],
    rollbackStatus: 'idle',
  });
  useResearchStore.setState({
    cards: [],
    loading: false,
    saving: false,
    error: null,
    selectedCardId: null,
  });
  useCompanionShelfStore.setState({
    activeTab: 'live',
    topStage: 'mind',
    savedPrompts: [],
    savedMessagesByThread: {},
    marginNoteByThread: {},
  });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(COMPANION_SHELF_STORAGE_KEY);
    } catch {
      // Ignore storage access failures during sign-out cleanup.
    }
  }
  usePortraitGateStore.getState().reset();
  useGenesisStore.getState().dismiss();
  useGenesisStore.setState({ args: null });
  useCommonsStore.setState({
    savedPostIds: [],
    resonatedPostIds: [],
    followedHandles: [],
  });
}
