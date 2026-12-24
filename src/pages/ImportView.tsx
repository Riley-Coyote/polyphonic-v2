import { useRef, useCallback, useState, useEffect, type CSSProperties } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { useThreadStore } from '@/stores/threadStore';
import { IMPORT_CHUNK_SIZE, useImportStore, type PipelineStage } from '@/stores/importStore';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { supabase } from '@/integrations/supabase/client';
import ConnectOpenRouter from '@/components/ConnectOpenRouter';
import EchoField from '@/components/EchoField';
import AccountPortabilityPanel from '@/components/AccountPortabilityPanel';
import { MobileSubTabs } from '@/components/shell/MobileSubTabs';
import { ALL_SETTINGS_ITEMS } from '@/components/shell/rails/SettingsRail';
import '@/styles/import-portability.css';
import '@/styles/shell-secondary.css';
import { buildOnboardingHandoffPrompt } from '@/lib/interfaceMode';
import { stashChatHandoff } from '@/lib/guestChat';
import {
  asProfileRecord,
  isProfileRecord,
  profileNumber,
  profileRankedValues,
  profileStringList,
  profileText,
} from '@/lib/profileData';

type ImportRecord = {
  id: string;
  agent_id: string;
  status: string;
  source_platform: string | null;
  total_conversations: number | null;
  processed_conversations: number | null;
  memories_created: number | null;
  file_size_bytes: number | null;
  pipeline_stage: string | null;
  created_at: string;
  completed_at: string | null;
};

const STAGE_LABELS: Record<PipelineStage, string> = {
  idle: 'Ready',
  filtering: 'Analyzing conversations',
  parsing: 'Parsing conversations',
  extracting: 'Extracting memories',
  synthesizing: 'Synthesizing narrative',
  profiling: 'Deep psychological analysis',
  complete: 'Analysis complete',
  error: 'Error',
};

const STAGE_ORDER: PipelineStage[] = ['extracting', 'synthesizing', 'profiling', 'complete'];

export default function ImportView() {
  const user = useAuthStore((s) => s.user);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const sectionLabelStyle: CSSProperties = isDesktopShell
    ? { fontSize: '0.6875rem', fontWeight: 500, textTransform: 'none', letterSpacing: '0.01em', color: 'hsl(var(--mn-ink-faint))', marginBottom: 16 }
    : { fontSize: 10, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-ghost)', marginBottom: 16 };
  const navigate = useNavigate();
  const location = useLocation();
  const isSettingsPortability = location.pathname.startsWith('/settings/');
  const createThread = useThreadStore((s) => s.createThread);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [companionLaunching, setCompanionLaunching] = useState(false);
  const [modelKeyPreview, setModelKeyPreview] = useState<string | null>(null);
  const [modelKeyLoading, setModelKeyLoading] = useState(true);

  const {
    stage, fileName, fileSize, totalConversations, filteredCount,
    processedChunks, totalChunks, memoriesCreated, conflictsDetected,
    pipelineDetail, error, importId, filterStats, profileData,
    parseAndFilter, startImport, syncImportStatus, reset,
  } = useImportStore();

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) parseAndFilter(file);
  }, [parseAndFilter]);

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) parseAndFilter(file);
  }, [parseAndFilter]);

  const [pastImports, setPastImports] = useState<ImportRecord[]>([]);

  const refreshImports = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from('chat_imports')
      .select('id, agent_id, status, source_platform, total_conversations, processed_conversations, memories_created, file_size_bytes, pipeline_stage, created_at, completed_at')
      .eq('user_id', user.id)
      .eq('agent_id', activeAgentId)
      .order('created_at', { ascending: false })
      .limit(20);
    if (data) setPastImports(data as ImportRecord[]);
  }, [activeAgentId, user]);

  const isProcessing = ['extracting', 'synthesizing', 'profiling'].includes(stage);
  const showPreAnalysis = stage === 'idle' && filterStats !== null;
  const showUpload = stage === 'idle' && filterStats === null;
  const hasActiveImport = pastImports.some((imp) => imp.status === 'processing');
  const showImportHistory = pastImports.length > 0 && !showPreAnalysis;
  const completedProfile = asProfileRecord(profileData);
  const completedPersonality = asProfileRecord(completedProfile.personality_dimensions);
  const completedBigFive = asProfileRecord(completedPersonality.big_five);
  const completedValues = asProfileRecord(completedProfile.values_hierarchy);
  const completedRankedValues = profileRankedValues(completedValues.ranked_values);
  const completedShadow = asProfileRecord(completedProfile.shadow_patterns);
  const completedBlindSpots = profileStringList(completedShadow.blind_spots);
  const completedContradictions = profileStringList(completedShadow.contradictions);
  const completedGrowth = profileStringList(asProfileRecord(completedProfile.growth_edges).active_growth);
  const modelKeyConnected = Boolean(modelKeyPreview);

  const startCompanionMigration = useCallback(async () => {
    if (!user || companionLaunching) return;
    if (!modelKeyConnected) return;
    setCompanionLaunching(true);
    try {
      const threadId = await createThread(user.id, 'luca', null, { runtimeMode: 'agent' });
      stashChatHandoff(buildOnboardingHandoffPrompt({
        intent: 'bring_existing',
        comfort: 'medium',
        expectations: ['migration', 'memory', 'companion'],
      }), { hidden: true });
      navigate(`/chat/${threadId}`);
    } catch (err) {
      console.error('[ImportView] companion migration handoff failed', err);
      setCompanionLaunching(false);
    }
  }, [companionLaunching, createThread, modelKeyConnected, navigate, user]);

  useEffect(() => {
    let cancelled = false;
    const loadKey = async () => {
      if (!user) {
        if (!cancelled) {
          setModelKeyPreview(null);
          setModelKeyLoading(false);
        }
        return;
      }
      setModelKeyLoading(true);
      const { data } = await supabase
        .from('user_api_keys')
        .select('key_preview')
        .eq('user_id', user.id)
        .maybeSingle();
      if (!cancelled) {
        setModelKeyPreview(data?.key_preview ?? null);
        setModelKeyLoading(false);
      }
    };
    loadKey();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    refreshImports();
  }, [refreshImports, stage]);

  useEffect(() => {
    if (!user || (!isProcessing && !hasActiveImport)) return;
    const interval = window.setInterval(refreshImports, 5000);
    return () => window.clearInterval(interval);
  }, [user, isProcessing, hasActiveImport, refreshImports]);

  useEffect(() => {
    if (!user || !importId || stage !== 'profiling') return;
    const refresh = () => {
      void syncImportStatus(user.id, activeAgentId);
    };
    refresh();
    const interval = window.setInterval(refresh, 5000);
    return () => window.clearInterval(interval);
  }, [activeAgentId, importId, stage, syncImportStatus, user]);

  return (
    <div
      className={isDesktopShell ? 'flex-1 flex flex-col min-h-0 overflow-hidden poly-sec poly-sec--import' : 'flex-1 flex flex-col min-h-0 overflow-hidden'}
      style={{ animation: 'viewFadeIn var(--dur-normal) var(--ease-out) both' }}
    >
      {isDesktopShell && isSettingsPortability ? (
        <MobileSubTabs
          ariaLabel="Settings sections"
          items={ALL_SETTINGS_ITEMS.map((it) => ({ id: it.path, label: it.label }))}
          activeId="/settings/portability"
          onSelect={(nextPath) => navigate(nextPath)}
        />
      ) : null}
      {!isDesktopShell ? (
        <div className="flex items-center flex-shrink-0" style={{ height: 44, padding: '0 24px', borderBottom: '1px solid var(--border-subtle)' }}>
          <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)', letterSpacing: '0.02em' }}>Import & export</span>
        </div>
      ) : null}

      <div className={isDesktopShell ? 'poly-sec-scroll' : 'flex-1 overflow-y-auto'} style={isDesktopShell ? undefined : { padding: '48px 24px' }}>
        <div className={isDesktopShell ? 'poly-sec-inner' : undefined} style={isDesktopShell ? undefined : { maxWidth: 900, margin: '0 auto' }}>
          {isDesktopShell ? (
            <div className="poly-sec-head">
              <h1 className="poly-sec-title">Import &amp; export</h1>
              <p className="poly-sec-sub">
                Back up or transfer your encrypted archive, migrate an existing companion, or import conversation exports from ChatGPT and Claude.
              </p>
            </div>
          ) : null}
          <AccountPortabilityPanel />

          <div
            className="import-companion-card"
          >
            <div>
              <div className="import-companion-kicker">
                {isDesktopShell ? 'Companion migration' : 'companion migration'}
              </div>
              <h2>Bring an existing digital companion into Polyphonic.</h2>
              <p>
                If you already have a companion somewhere else, start with Luca.
                They will stage the source material, ask what must be preserved,
                and turn it into a Forge proposal before anything becomes live memory.
              </p>
            </div>
            <div className="import-companion-actions">
              {modelKeyConnected ? (
                <>
                  <div className="import-key-status connected">OpenRouter connected · {modelKeyPreview}</div>
                  <button type="button" onClick={startCompanionMigration} disabled={companionLaunching}>
                    {companionLaunching ? 'Opening Luca…' : 'Start with Luca'}
                  </button>
                </>
              ) : (
                <>
                  <div className="import-key-status">
                    {modelKeyLoading ? 'Checking OpenRouter…' : 'Connect OpenRouter before migration.'}
                  </div>
                  <ConnectOpenRouter
                    variant="ghost"
                    label="Connect OpenRouter"
                    onConnected={(preview) => setModelKeyPreview(preview)}
                  />
                </>
              )}
            </div>
          </div>

          {/* ── IDLE: Upload Zone ── */}
          {showUpload && (
            <div style={{ animation: 'viewFadeIn 0.6s var(--ease-out) both' }}>
              <div style={{ textAlign: 'center', marginBottom: isDesktopShell ? 24 : 48, paddingTop: isDesktopShell ? 8 : 0 }}>
                <EchoField size={isDesktopShell ? 124 : 160} particleCount={6000} state="idle" style={{ margin: isDesktopShell ? '0 auto 16px' : '0 auto 24px' }} />
                {isDesktopShell ? (
                  <h2 style={{ fontSize: 'var(--text-title)', fontWeight: 600, letterSpacing: '-0.01em', color: 'hsl(var(--mn-ink))', margin: '0 0 6px' }}>
                    Import your history
                  </h2>
                ) : (
                  <h1
                    style={{ fontSize: 24, fontWeight: 280, letterSpacing: '0.1em', color: 'var(--text-tertiary)', textTransform: 'lowercase', marginBottom: 12 }}
                  >
                    import your history
                  </h1>
                )}
                <p style={{ fontSize: 'var(--text-ui)', color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : 'var(--text-ghost)', maxWidth: 440, margin: '0 auto', lineHeight: 1.55 }}>
                  Upload your conversation exports to build continuity from past chats. Large datasets are automatically filtered for signal.
                </p>
              </div>

              <button
                type="button"
                aria-label="Choose ChatGPT or Claude JSON export file"
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={isDesktopShell ? 'poly-sec-dropzone import-dropzone-btn' : 'import-dropzone-btn cursor-pointer'}
                data-drag={dragOver ? 'true' : undefined}
                style={
                  isDesktopShell
                    ? undefined
                    : {
                        border: `1px dashed ${dragOver ? 'var(--border-focus)' : 'var(--border)'}`,
                        borderRadius: 'var(--radius-md)',
                        padding: '48px 24px',
                        textAlign: 'center',
                        background: dragOver ? 'var(--bg-surface)' : 'var(--bg-elevated)',
                        transition: 'all var(--dur-fast) var(--ease-out)',
                        marginBottom: 32,
                      }
                }
              >
                <div style={{ fontSize: isDesktopShell ? 24 : 32, color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : 'var(--text-ghost)', marginBottom: 8, fontWeight: 300 }} aria-hidden="true">↑</div>
                <div style={{ fontSize: isDesktopShell ? 'var(--text-ui)' : 14, fontWeight: isDesktopShell ? 500 : undefined, color: isDesktopShell ? 'hsl(var(--mn-ink))' : 'var(--text-secondary)', marginBottom: 4 }}>Drop your export file here</div>
                <div style={{ fontSize: isDesktopShell ? 'var(--text-meta)' : 12, color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : 'var(--text-ghost)' }}>Supports ChatGPT and Claude JSON exports</div>
              </button>
              <input ref={fileInputRef} type="file" accept=".json" onChange={handleFileSelect} style={{ display: 'none' }} aria-hidden="true" tabIndex={-1} />

              <div
                className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--pad' : undefined}
                style={
                  isDesktopShell
                    ? { fontSize: 'var(--text-meta)', color: 'hsl(var(--mn-ink-muted))', lineHeight: 1.55 }
                    : { fontSize: 12, color: 'var(--text-ghost)', lineHeight: 1.6, padding: '0 8px' }
                }
              >
                <div
                  className={isDesktopShell ? 'poly-sec-label' : undefined}
                  style={
                    isDesktopShell
                      ? { marginBottom: 6 }
                      : { fontWeight: 500, color: 'var(--text-tertiary)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: 10 }
                  }
                >
                  How to export
                </div>
                <div style={{ marginBottom: 4 }}>
                  <span style={{ color: isDesktopShell ? 'hsl(var(--mn-ink))' : 'var(--text-secondary)', fontWeight: isDesktopShell ? 500 : undefined }}>ChatGPT:</span> Settings → Data Controls → Export Data → extract conversations.json from the .zip
                </div>
                <div>
                  <span style={{ color: isDesktopShell ? 'hsl(var(--mn-ink))' : 'var(--text-secondary)', fontWeight: isDesktopShell ? 500 : undefined }}>Claude:</span> Settings → Account → Export Data → use the conversations .json file
                </div>
              </div>
            </div>
          )}

          {/* ── IMPORT HISTORY ── */}
          {showImportHistory && (
            <div style={
              isDesktopShell
                ? { marginTop: 28 }
                : {
                    marginTop: stage === 'complete' ? 48 : 40,
                    paddingTop: 32,
                    borderTop: '1px solid var(--border-subtle)',
                    animation: 'viewFadeIn 0.6s var(--ease-out) both',
                  }
            }>
              <div
                className={isDesktopShell ? 'poly-sec-label' : undefined}
                style={
                  isDesktopShell
                    ? undefined
                    : { fontSize: 10, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-ghost)', marginBottom: 20 }
                }
              >
                <span>{isDesktopShell ? 'Import history' : 'Import History'}</span>
                {isDesktopShell && <span className="poly-sec-count">{pastImports.length}</span>}
              </div>
              <div
                className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--rows' : undefined}
                style={isDesktopShell ? undefined : { display: 'flex', flexDirection: 'column', gap: 0 }}
              >
                {pastImports.map((imp, i) => {
                  const platform = (imp.source_platform ?? 'unknown').toLowerCase();
                  const isGpt = platform === 'chatgpt';
                  const isClaude = platform === 'claude';
                  const platformLabel = isGpt ? 'GPT' : isClaude ? 'CL' : '?';
                  const platformColor = isGpt ? 'rgba(228, 178, 98, 0.8)' : isClaude ? 'rgba(135, 165, 200, 0.8)' : 'var(--text-ghost)';
                  const platformBg = isGpt ? 'rgba(228, 178, 98, 0.12)' : isClaude ? 'rgba(135, 165, 200, 0.10)' : 'rgba(244, 243, 240, 0.06)';

                  const date = new Date(imp.created_at);
                  const dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                  const timeStr = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

                  const sizeStr = imp.file_size_bytes
                    ? imp.file_size_bytes > 1_000_000
                      ? `${(imp.file_size_bytes / 1_000_000).toFixed(1)} MB`
                      : `${Math.round(imp.file_size_bytes / 1_000)} KB`
                    : null;

                  const isActive = imp.status === 'processing';
                  const isError = imp.status === 'error' || imp.status === 'failed';
                  const isCompleted = imp.status === 'completed';

                  let duration: string | null = null;
                  if (imp.completed_at && imp.created_at) {
                    const ms = new Date(imp.completed_at).getTime() - new Date(imp.created_at).getTime();
                    const mins = Math.floor(ms / 60000);
                    const secs = Math.round((ms % 60000) / 1000);
                    duration = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
                  }

                  const rawStatus = isCompleted
                    ? 'completed'
                    : isActive
                      ? formatImportStageLabel(imp.pipeline_stage)
                      : isError
                        ? 'error'
                        : imp.status;

                  if (isDesktopShell) {
                    const dotTone = isCompleted ? 'ok' : isActive ? 'warn' : isError ? 'err' : 'idle';
                    return (
                      <div key={imp.id} className="poly-sec-import-row">
                        <div className="poly-sec-import-badge">{platformLabel}</div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                            <span className="poly-sec-tabular" style={{ fontSize: 'var(--text-ui)', color: 'hsl(var(--mn-ink))', fontWeight: 500 }}>
                              {dateStr}
                            </span>
                            <span className="poly-sec-tabular" style={{ fontSize: 'var(--text-meta)', color: 'hsl(var(--mn-ink-faint))' }}>
                              {timeStr}
                            </span>
                          </div>
                          <div
                            className="poly-sec-tabular"
                            style={{
                              fontSize: 'var(--text-meta)',
                              color: 'hsl(var(--mn-ink-muted))',
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: '2px 10px',
                              marginTop: 2,
                            }}
                          >
                            {imp.total_conversations != null && (
                              <span>{imp.total_conversations} conversations</span>
                            )}
                            {imp.memories_created != null && imp.memories_created > 0 && (
                              <span>{imp.memories_created} memories</span>
                            )}
                            {sizeStr && <span>{sizeStr}</span>}
                            {duration && <span>{duration}</span>}
                          </div>
                        </div>
                        <span className={`poly-sec-status${isError ? ' poly-sec-status--err' : ''}`}>
                          <span className={`poly-sec-dot poly-sec-dot--${dotTone}`} aria-hidden="true" />
                          {capitalizeSentence(rawStatus)}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div key={imp.id}>
                      {/* Timeline connector */}
                      {i > 0 && (
                        <div style={{ display: 'flex', paddingLeft: 15 }}>
                          <div style={{ width: 1, height: 12, background: 'var(--border-subtle)' }} />
                        </div>
                      )}
                      <div style={{
                        display: 'flex', alignItems: 'flex-start', gap: 14,
                        padding: '12px 0',
                      }}>
                        {/* Platform icon */}
                        <div style={{
                          width: 30, height: 30, borderRadius: '50%',
                          background: platformBg,
                          border: `1px solid ${isActive ? platformColor : 'transparent'}`,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 9, fontFamily: 'var(--font-mono)', fontWeight: 600,
                          color: platformColor,
                          letterSpacing: '0.04em',
                          flexShrink: 0,
                          animation: isActive ? 'breathe 2s ease-in-out infinite' : undefined,
                        }}>
                          {platformLabel}
                        </div>

                        {/* Details */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 4 }}>
                            <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 420 }}>
                              {dateStr}
                            </span>
                            <span style={{ fontSize: 11, color: 'var(--text-ghost)', fontFamily: 'var(--font-mono)' }}>
                              {timeStr}
                            </span>
                          </div>
                          <div style={{
                            fontSize: 11, color: 'var(--text-ghost)', fontFamily: 'var(--font-mono)',
                            letterSpacing: '0.02em', display: 'flex', flexWrap: 'wrap', gap: '2px 12px',
                          }}>
                            {imp.total_conversations != null && (
                              <span>{imp.total_conversations} conversations</span>
                            )}
                            {imp.memories_created != null && imp.memories_created > 0 && (
                              <span>{imp.memories_created} memories</span>
                            )}
                            {sizeStr && <span>{sizeStr}</span>}
                            {duration && <span>{duration}</span>}
                          </div>
                        </div>

                        {/* Status badge */}
                        <div style={{
                          fontSize: 9, fontFamily: 'var(--font-mono)',
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          padding: '3px 8px', borderRadius: 999,
                          fontWeight: 500,
                          background: isCompleted ? 'rgba(74, 222, 128, 0.10)'
                            : isActive ? 'rgba(228, 178, 98, 0.10)'
                            : isError ? 'rgba(248, 113, 113, 0.10)'
                            : 'rgba(244, 243, 240, 0.06)',
                          color: isCompleted ? 'rgba(74, 222, 128, 0.8)'
                            : isActive ? 'rgba(228, 178, 98, 0.8)'
                            : isError ? 'rgba(248, 113, 113, 0.8)'
                            : 'var(--text-ghost)',
                          flexShrink: 0,
                        }}>
                          {rawStatus}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── FILTERING ── */}
          {stage === 'filtering' && (
            <div style={{ animation: 'viewFadeIn 0.6s var(--ease-out) both', textAlign: 'center' }}>
              <EchoField size={160} particleCount={8000} state="thinking" style={{ margin: '0 auto 24px' }} />
              <h2
                style={
                  isDesktopShell
                    ? { fontSize: '1.125rem', fontWeight: 500, letterSpacing: '-0.015em', color: 'hsl(var(--mn-ink))', textTransform: 'none' }
                    : { fontSize: 18, fontWeight: 300, letterSpacing: '0.08em', color: 'var(--text-secondary)', textTransform: 'lowercase' }
                }
              >
                {isDesktopShell ? 'Analyzing conversations' : 'analyzing conversations'}
              </h2>
              <div style={{ fontSize: isDesktopShell ? '0.75rem' : 12, color: 'var(--text-ghost)', marginTop: 8 }}>Scoring for signal quality...</div>
            </div>
          )}

          {/* ── PRE-ANALYSIS SUMMARY ── */}
          {showPreAnalysis && filterStats && (
            <div style={{ animation: 'viewFadeIn 0.6s var(--ease-out) both' }}>
              <div style={{ textAlign: 'center', marginBottom: 40 }}>
                <EchoField size={140} particleCount={6000} state="idle" style={{ margin: '0 auto 24px' }} />
                <h2
                  style={
                    isDesktopShell
                      ? { fontSize: '1.25rem', fontWeight: 500, letterSpacing: '-0.015em', color: 'hsl(var(--mn-ink))', textTransform: 'none', marginBottom: 8 }
                      : { fontSize: 20, fontWeight: 280, letterSpacing: '0.1em', color: 'var(--text-secondary)', textTransform: 'lowercase', marginBottom: 8 }
                  }
                >
                  {isDesktopShell ? 'Ready to analyze' : 'ready to analyze'}
                </h2>
                <div style={{ fontSize: isDesktopShell ? '0.8125rem' : 13, color: 'var(--text-ghost)' }}>{fileName}</div>
              </div>

              {/* Filter stats */}
              <div className={isDesktopShell ? 'poly-sec-stat-grid' : 'grid gap-3'} style={isDesktopShell ? { marginBottom: 16 } : { gridTemplateColumns: 'repeat(3, 1fr)', marginBottom: 32 }}>
                <StatCard label="Total conversations" value={String(filterStats.rawCount)} />
                <StatCard label="Selected (high signal)" value={String(filterStats.filteredCount)} highlight />
                <StatCard label="Estimated time" value={`~${filterStats.estimatedMinutes} min`} />
              </div>

              {/* Breakdown */}
              <div
                className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--pad' : undefined}
                style={
                  isDesktopShell
                    ? { marginBottom: 20 }
                    : {
                        padding: '20px 24px',
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-md)',
                        marginBottom: 32,
                      }
                }
              >
                <div className={isDesktopShell ? 'poly-sec-label' : undefined} style={isDesktopShell ? undefined : sectionLabelStyle}>
                  {isDesktopShell ? 'Filtering summary' : 'Filtering Summary'}
                </div>
                <div className="flex flex-col gap-2 poly-sec-tabular" style={{ fontSize: 13, color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : 'var(--text-secondary)' }}>
                  <div className="flex justify-between gap-3">
                    <span>Skipped (too short, &lt;6 messages)</span>
                    <span style={{ color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)' }}>{filterStats.skippedShort}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>Skipped (minimal user text)</span>
                    <span style={{ color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)' }}>{filterStats.skippedLowText}</span>
                  </div>
                  <div className="flex justify-between gap-3" style={{ paddingTop: 8, borderTop: isDesktopShell ? '0.5px solid var(--luca-plate-rule)' : '1px solid var(--border-subtle)' }}>
                    <span style={{ fontWeight: 500, color: isDesktopShell ? 'hsl(var(--mn-ink))' : undefined }}>Substantial conversations</span>
                    <span style={{ color: isDesktopShell ? 'hsl(var(--mn-ink))' : 'var(--text-primary)', fontWeight: isDesktopShell ? 500 : undefined }}>{filterStats.filteredCount}</span>
                  </div>
                  {filterStats.dateRange && (
                    <div className="flex justify-between gap-3" style={{ fontSize: 12, color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)' }}>
                      <span>Date range</span>
                      <span>{filterStats.dateRange.earliest} — {filterStats.dateRange.latest}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Empty-filter notice */}
              {filterStats.filteredCount === 0 && (
                <div
                  role="status"
                  className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--pad' : undefined}
                  style={{
                    marginBottom: 20,
                    padding: isDesktopShell ? undefined : '14px 16px',
                    borderRadius: isDesktopShell ? undefined : 'var(--radius-md)',
                    border: isDesktopShell ? undefined : '1px solid var(--amber-border, rgba(217, 167, 68, 0.28))',
                    background: isDesktopShell ? undefined : 'var(--amber-bg, rgba(217, 167, 68, 0.08))',
                    fontSize: 13,
                    color: 'var(--amber-accent)',
                    lineHeight: 1.5,
                  }}
                >
                  No conversations met the signal threshold (at least 6 messages and 500 characters of your writing).
                  Cancel and choose a fuller export file to continue.
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center flex-wrap gap-2">
                <button
                  type="button"
                  disabled={filterStats.filteredCount === 0 || !user}
                  onClick={() => {
                    if (!user || filterStats.filteredCount === 0) return;
                    startImport(user.id, activeAgentId);
                  }}
                  className={isDesktopShell ? 'poly-sec-btn-primary' : 'cursor-pointer'}
                  style={
                    isDesktopShell
                      ? {
                          opacity: filterStats.filteredCount === 0 || !user ? 0.45 : undefined,
                          cursor: filterStats.filteredCount === 0 || !user ? 'not-allowed' : undefined,
                        }
                      : {
                          height: 40, padding: '0 28px',
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius-md)',
                          color: 'var(--text-primary)',
                          fontSize: 13, fontFamily: 'var(--font-sans)', fontWeight: 500,
                          opacity: filterStats.filteredCount === 0 || !user ? 0.45 : 1,
                          cursor: filterStats.filteredCount === 0 || !user ? 'not-allowed' : 'pointer',
                        }
                  }
                >
                  {isDesktopShell ? 'Begin analysis' : 'Begin Analysis'}
                </button>
                <button
                  type="button"
                  onClick={reset}
                  className={isDesktopShell ? 'poly-sec-btn' : 'cursor-pointer'}
                  style={
                    isDesktopShell
                      ? undefined
                      : {
                          height: 40, padding: '0 20px',
                          background: 'transparent',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-md)',
                          color: 'var(--text-tertiary)',
                          fontSize: 13, fontFamily: 'var(--font-sans)',
                        }
                  }
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* ── PROCESSING: Pipeline Visualization ── */}
          {isProcessing && (
            <div style={{ animation: 'viewFadeIn 0.6s var(--ease-out) both' }}>
              <div style={{ textAlign: 'center', marginBottom: 48 }}>
                <EchoField size={200} particleCount={14000} state="thinking" style={{ margin: '0 auto 24px' }} />
                <h2
                  style={
                    isDesktopShell
                      ? { fontSize: '1.125rem', fontWeight: 500, letterSpacing: '-0.015em', color: 'hsl(var(--mn-ink))', textTransform: 'none', marginBottom: 8 }
                      : { fontSize: 18, fontWeight: 300, letterSpacing: '0.08em', color: 'var(--text-secondary)', textTransform: 'lowercase', marginBottom: 8 }
                  }
                >
                  {STAGE_LABELS[stage]}
                </h2>
                {pipelineDetail && (
                  <div style={{ fontSize: isDesktopShell ? '0.75rem' : 12, color: 'var(--text-ghost)', fontFamily: 'var(--font-mono)' }}>
                    {pipelineDetail}
                  </div>
                )}
              </div>

              {/* Pipeline Steps */}
              <div style={{ marginBottom: 40 }}>
                {STAGE_ORDER.slice(0, -1).map((s, i) => {
                  const currentIdx = STAGE_ORDER.indexOf(stage);
                  const isDone = currentIdx > i;
                  const isActive = currentIdx === i;
                  return (
                    <div key={s} className="flex items-center gap-3" style={{ padding: '10px 0', opacity: isDone ? 0.5 : isActive ? 1 : 0.25, transition: 'opacity var(--dur-normal) var(--ease-out)' }}>
                      <div style={{
                        width: 20, height: 20, borderRadius: '50%',
                        border: isDesktopShell ? 'none' : `1.5px solid ${isDone ? 'var(--text-ghost)' : isActive ? 'var(--text-secondary)' : 'var(--border)'}`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: isDesktopShell ? '0.6875rem' : 10,
                        color: isDesktopShell
                          ? (isActive ? 'hsl(var(--mn-surface))' : 'hsl(var(--mn-ink-muted))')
                          : (isDone ? 'var(--text-ghost)' : 'var(--text-tertiary)'),
                        background: isDesktopShell
                          ? (isActive ? 'hsl(var(--mn-ink))' : 'hsl(var(--mn-hover))')
                          : (isDone ? 'var(--bg-surface)' : 'transparent'),
                      }}>
                        {isDone ? '✓' : i + 1}
                      </div>
                      <span style={{ fontSize: 13, color: isActive ? 'var(--text-primary)' : 'var(--text-tertiary)', fontWeight: isActive ? 450 : 400 }}>
                        {STAGE_LABELS[s]}
                      </span>
                      {isActive && <div style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--luca)', animation: 'pulse-thread 1.5s ease-in-out infinite', marginLeft: 4 }} />}
                    </div>
                  );
                })}
              </div>

              {/* Live Counters */}
              <div className={isDesktopShell ? 'poly-sec-stat-grid' : 'grid gap-4'} style={isDesktopShell ? undefined : { gridTemplateColumns: 'repeat(3, 1fr)' }}>
                <StatCard
                  label="Conversations"
                  value={stage === 'extracting' ? `${Math.min(processedChunks * IMPORT_CHUNK_SIZE, filteredCount)}/${filteredCount}` : String(filteredCount)}
                />
                <StatCard label="Memories" value={String(memoriesCreated)} />
                <StatCard label="Patterns" value={String(conflictsDetected)} />
              </div>

              <div style={{ marginTop: 24, textAlign: 'center', fontSize: 12, color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : 'var(--text-ghost)' }}>
                You can navigate away — progress will continue in the background
              </div>
            </div>
          )}

          {/* ── ERROR ── */}
          {stage === 'error' && (
            <div style={{ animation: 'viewFadeIn 0.6s var(--ease-out) both', textAlign: 'center', padding: isDesktopShell ? '24px 0' : undefined }}>
              <div className={isDesktopShell ? 'poly-sec-alert' : undefined} style={isDesktopShell ? { textAlign: 'left' } : { fontSize: 14, color: '#f87171', marginBottom: 8 }}>
                {error}
              </div>
              <button
                type="button"
                onClick={reset}
                className={isDesktopShell ? 'poly-sec-btn' : 'cursor-pointer'}
                style={
                  isDesktopShell
                    ? undefined
                    : {
                        height: 36,
                        padding: '0 20px',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)',
                        color: 'var(--text-secondary)',
                        fontSize: 13,
                        fontFamily: 'var(--font-sans)',
                        marginTop: 16,
                      }
                }
              >
                Try again
              </button>
            </div>
          )}

          {/* ── COMPLETE: Results ── */}
          {stage === 'complete' && (
            <div style={{ animation: 'viewFadeIn 0.8s var(--ease-out) both' }}>
              <div style={{ textAlign: 'center', marginBottom: 48 }}>
                <EchoField size={160} particleCount={8000} state="idle" style={{ margin: '0 auto 24px' }} />
                <h2
                  style={
                    isDesktopShell
                      ? { fontSize: '1.25rem', fontWeight: 500, letterSpacing: '-0.015em', color: 'hsl(var(--mn-ink))', textTransform: 'none', marginBottom: 8 }
                      : { fontSize: 20, fontWeight: 280, letterSpacing: '0.1em', color: 'var(--text-secondary)', textTransform: 'lowercase', marginBottom: 8 }
                  }
                >
                  {isDesktopShell ? 'Analysis complete' : 'analysis complete'}
                </h2>
                <div style={{ fontSize: isDesktopShell ? '0.75rem' : 12, color: 'var(--text-ghost)' }}>
                  {filteredCount} conversations → {memoriesCreated} memories extracted
                </div>
              </div>

              {/* Identity Portrait */}
              {profileText(completedProfile.identity_narrative) && (
                <div
                  style={{
                    marginBottom: 40,
                    padding: '28px 24px',
                    background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--bg-elevated)',
                    border: isDesktopShell ? 'none' : '1px solid var(--border-subtle)',
                    borderRadius: isDesktopShell ? 12 : 'var(--radius-md)',
                  }}
                >
                  <div style={sectionLabelStyle}>Portrait</div>
                  <p style={{ fontSize: 14, color: 'var(--text-primary)', lineHeight: 1.8, fontWeight: 350, fontStyle: 'italic' }}>
                    {profileText(completedProfile.identity_narrative)}
                  </p>
                </div>
              )}

              {/* Big Five */}
              {Object.keys(completedBigFive).length > 0 && (
                <div style={{ marginBottom: 32 }}>
                  <div style={sectionLabelStyle}>Personality Dimensions</div>
                  <div className="flex flex-col gap-3">
                    {Object.entries(completedBigFive).map(([key, val]) => (
                      <DimensionBar
                        key={key}
                        label={key}
                        score={profileNumber(isProfileRecord(val) ? val.score : val, 50)}
                        evidence={isProfileRecord(val) ? profileText(val.evidence) : undefined}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Communication */}
              {Object.keys(asProfileRecord(completedProfile.communication_patterns)).length > 0 && (
                <InsightSection title="Communication Style" data={asProfileRecord(completedProfile.communication_patterns)} />
              )}

              {/* Values */}
              {completedRankedValues.length > 0 && (
                <div style={{ marginBottom: 32 }}>
                  <div style={sectionLabelStyle}>Core Values</div>
                  <div className="flex flex-col gap-2">
                    {completedRankedValues.slice(0, 8).map((v, i: number) => (
                      <div
                        key={i}
                        className="flex items-start gap-3"
                        style={{
                          padding: '8px 12px',
                          background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--bg-elevated)',
                          borderRadius: isDesktopShell ? 8 : 'var(--radius-sm)',
                          border: isDesktopShell ? 'none' : '1px solid var(--border-subtle)',
                        }}
                      >
                        <span style={{ fontSize: isDesktopShell ? '0.6875rem' : 11, color: 'var(--text-ghost)', fontFamily: 'var(--font-mono)', minWidth: 16 }}>{i + 1}</span>
                        <div>
                          <div style={{ fontSize: isDesktopShell ? '0.8125rem' : 13, color: 'var(--text-primary)', fontWeight: 450 }}>{v.value}</div>
                          {v.evidence && <div style={{ fontSize: isDesktopShell ? '0.75rem' : 12, color: 'var(--text-tertiary)', lineHeight: 1.4, marginTop: 2 }}>{v.evidence}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Shadow Patterns */}
              {(completedBlindSpots.length > 0 || completedContradictions.length > 0) && (
                <div style={{ marginBottom: 32 }}>
                  <div style={sectionLabelStyle}>Hidden Patterns</div>
                  {completedBlindSpots.length > 0 && (
                    <div style={{ marginBottom: 16 }}>
                      <div style={{ fontSize: isDesktopShell ? '0.6875rem' : 11, color: 'var(--text-tertiary)', marginBottom: 8, fontWeight: 450 }}>Blind Spots</div>
                      {completedBlindSpots.map((b: string, i: number) => (
                        <div key={i} style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, padding: '6px 0', borderBottom: '1px solid var(--border-subtle)' }}>{b}</div>
                      ))}
                    </div>
                  )}
                  {completedContradictions.length > 0 && (
                    <div style={{ marginBottom: 16 }}>
                      <div style={{ fontSize: isDesktopShell ? '0.6875rem' : 11, color: 'var(--text-tertiary)', marginBottom: 8, fontWeight: 450 }}>Contradictions</div>
                      {completedContradictions.map((c: string, i: number) => (
                        <div key={i} style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, padding: '6px 0', borderBottom: '1px solid var(--border-subtle)' }}>{c}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Growth Edges */}
              {completedGrowth.length > 0 && (
                <div style={{ marginBottom: 32 }}>
                  <div style={sectionLabelStyle}>Growth Edges</div>
                  {completedGrowth.map((g: string, i: number) => (
                    <div key={i} style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, padding: '6px 0' }}>→ {g}</div>
                  ))}
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center flex-wrap gap-2" style={{ marginTop: 32, paddingTop: 20, borderTop: isDesktopShell ? '0.5px solid var(--luca-plate-rule)' : '1px solid var(--border-subtle)' }}>
                <button
                  type="button"
                  onClick={() => navigate('/chat')}
                  className={isDesktopShell ? 'poly-sec-btn-primary' : 'cursor-pointer'}
                  style={
                    isDesktopShell
                      ? undefined
                      : {
                          height: 38,
                          padding: '0 20px',
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius-md)',
                          color: 'var(--text-primary)',
                          fontSize: 13,
                          fontFamily: 'var(--font-sans)',
                        }
                  }
                >
                  Start chatting
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  className={isDesktopShell ? 'poly-sec-btn' : 'cursor-pointer'}
                  style={
                    isDesktopShell
                      ? undefined
                      : {
                          height: 38,
                          padding: '0 20px',
                          background: 'transparent',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-md)',
                          color: 'var(--text-tertiary)',
                          fontSize: 13,
                          fontFamily: 'var(--font-sans)',
                        }
                  }
                >
                  View full profile
                </button>
                <button
                  type="button"
                  onClick={reset}
                  className={isDesktopShell ? 'poly-sec-btn' : 'cursor-pointer'}
                  style={
                    isDesktopShell
                      ? undefined
                      : {
                          height: 38,
                          padding: '0 20px',
                          background: 'transparent',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-md)',
                          color: 'var(--text-tertiary)',
                          fontSize: 13,
                          fontFamily: 'var(--font-sans)',
                        }
                  }
                >
                  Import more
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── Sub-components ── */

function capitalizeSentence(value: string) {
  return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : value;
}

function formatImportStageLabel(pipelineStage: string | null) {
  if (!pipelineStage) return 'processing';
  if (pipelineStage === 'profiling' || pipelineStage.startsWith('profiling:')) return 'background profiling';
  return pipelineStage.replace(/_/g, ' ');
}

function StatCard({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  if (isDesktopShell) {
    return (
      <div className="poly-sec-stat-card" data-highlight={highlight ? 'true' : undefined}>
        <div className="poly-sec-stat-val">{value}</div>
        <div className="poly-sec-stat-label">{label}</div>
      </div>
    );
  }
  return (
    <div style={{
      background: 'var(--bg-elevated)',
      border: `1px solid ${highlight ? 'var(--border)' : 'var(--border-subtle)'}`,
      borderRadius: 'var(--radius-md)',
      padding: '16px 20px',
      textAlign: 'center',
    }}>
      <div style={{ fontSize: 22, fontWeight: 300, color: highlight ? 'var(--text-primary)' : 'var(--text-secondary)', fontFamily: 'var(--font-mono)', letterSpacing: '0.02em' }}>{value}</div>
      <div style={{
        fontSize: 10,
        color: 'var(--text-ghost)',
        textTransform: 'uppercase',
        letterSpacing: '0.06em',
        marginTop: 4,
      }}>
        {label}
      </div>
    </div>
  );
}

function DimensionBar({ label, score, evidence }: { label: string; score: number; evidence?: string }) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const safeScore = Math.max(0, Math.min(100, profileNumber(score, 50)));
  return (
    <div style={{
      padding: '10px 12px',
      background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--bg-elevated)',
      borderRadius: isDesktopShell ? 8 : 'var(--radius-sm)',
      border: isDesktopShell ? 'none' : '1px solid var(--border-subtle)',
    }}>
      <div className="flex justify-between items-center" style={{ marginBottom: 6 }}>
        <span style={{ fontSize: isDesktopShell ? '0.75rem' : 12, color: isDesktopShell ? 'hsl(var(--mn-ink))' : 'var(--text-secondary)', textTransform: 'capitalize', fontWeight: isDesktopShell ? 500 : 450 }}>{label}</span>
        <span className="poly-sec-tabular" style={{ fontSize: isDesktopShell ? '0.6875rem' : 11, color: isDesktopShell ? 'hsl(var(--mn-ink-faint))' : 'var(--text-ghost)', fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)' }}>{safeScore}/100</span>
      </div>
      <div style={{ height: 3, background: isDesktopShell ? 'hsl(var(--mn-ink) / 0.08)' : 'var(--bg-surface)', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ width: `${safeScore}%`, height: '100%', background: isDesktopShell ? 'hsl(var(--mn-ink) / 0.55)' : 'var(--text-ghost)', borderRadius: 2, transition: 'width var(--motion-duration-line, 600ms) var(--motion-ease-standard, var(--ease-out))' }} />
      </div>
      {evidence && <div style={{ fontSize: isDesktopShell ? '0.6875rem' : 11, color: isDesktopShell ? 'hsl(var(--mn-ink-muted))' : 'var(--text-ghost)', marginTop: 6, lineHeight: 1.45 }}>{evidence}</div>}
    </div>
  );
}

function InsightSection({ title, data }: { title: string; data: Record<string, unknown> }) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const displayKeys = Object.entries(data)
    .map(([key, value]) => [key, profileText(value)] as const)
    .filter(([, value]) => value.length > 0);
  if (displayKeys.length === 0) return null;
  return (
    <div style={{ marginBottom: 32 }}>
      <div style={{
        fontSize: isDesktopShell ? '0.6875rem' : 10,
        fontWeight: 500,
        textTransform: isDesktopShell ? 'none' : 'uppercase',
        letterSpacing: isDesktopShell ? '0.01em' : '0.06em',
        color: 'var(--text-ghost)',
        marginBottom: 16,
      }}>
        {title}
      </div>
      <div className="flex flex-col gap-2">
        {displayKeys.map(([key, value]) => (
          <div
            key={key}
            style={{
              padding: '10px 12px',
              background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--bg-elevated)',
              borderRadius: isDesktopShell ? 8 : 'var(--radius-sm)',
              border: isDesktopShell ? 'none' : '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ fontSize: isDesktopShell ? '0.6875rem' : 11, color: 'var(--text-ghost)', textTransform: 'capitalize', marginBottom: 4 }}>{key.replace(/_/g, ' ')}</div>
            <div style={{ fontSize: isDesktopShell ? '0.8125rem' : 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
