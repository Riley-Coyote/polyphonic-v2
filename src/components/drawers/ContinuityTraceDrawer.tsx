import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, Copy, Waypoints } from 'lucide-react';
import {
  DrawerBody,
  DrawerCloseBtn,
  DrawerCrumb,
  DrawerEscChip,
  DrawerHeader,
  DrawerSection,
  DrawerSectionLabel,
  DrawerTitle,
} from '@/components/ui/luca';
import { SkeletonBar } from '@/components/shell/LoadingLanguage';
import { supabase } from '@/integrations/supabase/client';
import { getChatModelLabel } from '@/lib/chatRuntime';
import { formatMonthDayTime, formatRelativeWords } from '@/lib/formatTime';
import { useDrawerStore } from '@/stores/drawerStore';
import {
  burstFromTraceRow,
  useLiveMindStore,
  type RawContinuityTraceRow,
} from '@/stores/liveMindStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';

type TraceStatus =
  | 'available'
  | 'retrieved'
  | 'written_after_turn'
  | 'queued'
  | 'skipped'
  | 'failed'
  | 'empty';

interface TraceItem {
  id?: string | null;
  status?: TraceStatus;
  excerpt?: string | null;
  score?: number | null;
  confidence?: number | null;
  activation?: number | null;
  timestamp?: string | null;
  agent_id?: string | null;
  thread_id?: string | null;
  source_message_id?: string | null;
  metadata?: Record<string, unknown>;
}

interface TraceLayer {
  key: string;
  label: string;
  status: TraceStatus;
  count: number;
  rendered?: number;
  note?: string | null;
  items: TraceItem[];
}

interface TraceContextSummary {
  schema_version?: number;
  generated_at?: string;
  agent_id?: string;
  thread_id?: string | null;
  focus?: string | null;
  safety_note?: string;
  layers?: TraceLayer[];
  diagnostics?: Array<{
    layer: string;
    status: string;
    count?: number | null;
    rendered?: number | null;
    message?: string | null;
    duration_ms?: number;
  }>;
}

interface TraceWriteOperation {
  name: string;
  status: TraceStatus;
  reason?: string | null;
  detail?: Record<string, unknown> | null;
  recorded_at?: string;
}

interface TraceWriteSummary {
  operations?: TraceWriteOperation[];
}

export interface TraceRow {
  id: string;
  user_id: string;
  thread_id: string | null;
  user_message_id: string | null;
  assistant_message_id: string | null;
  agent_id: string;
  model: string | null;
  runtime_mode: string | null;
  status: string;
  context_summary: TraceContextSummary | null;
  write_summary: TraceWriteSummary | null;
  created_at: string;
  updated_at: string;
}

export interface ContinuityTraceDrawerProps {
  /** Dev-only fixture override when rendering inside ShellPreviewHarness. */
  previewTrace?: TraceRow | null;
  onCloseOverride?: () => void;
}

const LAYER_ORDER = [
  'thread_history',
  'hypomnema',
  'mnemos_recall',
  'functional_memory',
  'autonomous_context',
  'beliefs',
];

function statusLabel(status: TraceStatus | string | undefined, agentId?: string | null): string {
  const actor = agentId === 'luca' || !agentId ? 'Luca' : 'agent';
  if (status === 'available') return `Available to ${actor}`;
  if (status === 'retrieved') return 'Retrieved';
  if (status === 'written_after_turn') return 'Written after turn';
  if (status === 'queued') return 'Queued';
  if (status === 'skipped') return 'Skipped';
  if (status === 'failed') return 'Failed';
  return 'Empty';
}

function shortId(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.length <= 12) return value;
  return `${value.slice(0, 8)}…`;
}

function formatTime(value: string | null | undefined): string | null {
  if (!value) return null;
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function relativeAge(value: string | null | undefined): string | null {
  if (!value) return null;
  const diff = Math.max(0, Date.now() - new Date(value).getTime());
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  return `${days}d`;
}

function metric(value: number | null | undefined): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value.toFixed(value >= 10 ? 0 : 2);
}

function metadataTags(metadata: Record<string, unknown> | null | undefined): string[] {
  if (!metadata) return [];
  const tags = metadata.tags || metadata.labels;
  if (!Array.isArray(tags)) return [];
  return tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0).slice(0, 4);
}

function metadataLine(item: TraceItem): string {
  const parts = [
    item.agent_id ? `agent ${item.agent_id}` : null,
    item.thread_id ? `thread ${shortId(item.thread_id)}` : null,
    item.source_message_id ? `message ${shortId(item.source_message_id)}` : null,
    item.timestamp ? `${relativeAge(item.timestamp)} ago` : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

function orderedLayers(layers: TraceLayer[]): TraceLayer[] {
  return [...layers].sort((a, b) => {
    const ai = LAYER_ORDER.indexOf(a.key);
    const bi = LAYER_ORDER.indexOf(b.key);
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
  });
}

function TraceBadge({ status, agentId }: { status: TraceStatus | string | undefined; agentId?: string | null }) {
  return (
    <span className={`continuity-trace-badge continuity-trace-badge--${status || 'empty'}`}>
      {statusLabel(status, agentId)}
    </span>
  );
}

function friendlyAgentName(agentId: string | null | undefined): string {
  if (!agentId) return 'Agent';
  if (agentId.toLowerCase() === 'luca') return 'Luca';
  if (agentId.toLowerCase() === 'anima') return 'Anima';
  if (agentId.toLowerCase() === 'atlas') return 'Atlas';
  if (agentId.toLowerCase() === 'heron') return 'Heron';
  if (agentId.toLowerCase() === 'vektor') return 'Vektor';
  return agentId.charAt(0).toUpperCase() + agentId.slice(1);
}

function friendlyRuntimeLabel(mode: string | null | undefined): string | null {
  if (!mode) return null;
  const key = mode.toLowerCase();
  if (key === 'openrouter_agent_sdk' || key === 'agent_sdk' || key === 'agent') return 'Agent runtime';
  if (key === 'classic' || key === 'chat') return 'Direct chat';
  return mode
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}

function friendlyWriteName(name: string): string {
  const key = name.toLowerCase();
  if (key === 'mnemos_encode' || key === 'encode_memory') return 'Save memory';
  if (key === 'hypomnema_append' || key === 'hypomnema_update') return 'Update journal note';
  if (key === 'functional_memory_extract') return 'Extract reliable fact';
  if (key === 'belief_check' || key === 'belief_update') return 'Check standing beliefs';
  return name.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function friendlyLayerLabel(layer: TraceLayer): string {
  const key = layer.key.toLowerCase();
  if (key === 'hypomnema') return 'Journal notes';
  if (key === 'mnemos_recall') return 'Recalled memories';
  if (key === 'thread_history') return 'Earlier in this chat';
  if (key === 'functional_memory') return 'Reliable facts';
  if (key === 'autonomous_context') return 'Background context';
  if (key === 'beliefs') return 'Standing beliefs';
  return layer.label;
}

function desktopStatusLabel(status: TraceStatus | string | undefined, agentId?: string | null): string {
  if (status === 'available') return `Available to ${friendlyAgentName(agentId)}`;
  return statusLabel(status, agentId);
}

interface TraceFigure {
  label: string;
  value: string;
}

function TraceFiguresColumn({ figures }: { figures: TraceFigure[] }) {
  if (figures.length === 0) return null;
  return (
    <div className="poly-trace-figures">
      {figures.map((fig) => (
        <div key={fig.label} className="poly-trace-figure">
          <span className="poly-trace-figure__label">{fig.label}</span>
          <span className="poly-trace-figure__value">{fig.value}</span>
        </div>
      ))}
    </div>
  );
}

function CopyIdButton({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(id);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <button
      type="button"
      className="poly-trace-copy-id"
      data-copied={copied ? 'true' : undefined}
      aria-label="Copy item ID"
      title={copied ? 'Copied' : 'Copy ID'}
      onClick={() => { void handleCopy(); }}
    >
      {copied ? (
        <Check size={11} strokeWidth={2} aria-hidden="true" />
      ) : (
        <Copy size={11} strokeWidth={1.75} aria-hidden="true" />
      )}
      <span aria-live="polite">{copied ? 'Copied' : 'Copy ID'}</span>
    </button>
  );
}

function TraceItemRow({
  item,
  agentId,
  desktop,
}: {
  item: TraceItem;
  agentId?: string | null;
  desktop: boolean;
}) {
  const tags = metadataTags(item.metadata);
  const figures: TraceFigure[] = [
    item.activation != null ? { label: 'Activation', value: metric(item.activation) ?? '' } : null,
    item.score != null ? { label: 'Match', value: metric(item.score) ?? '' } : null,
    item.confidence != null ? { label: 'Confidence', value: metric(item.confidence) ?? '' } : null,
  ].filter((entry): entry is TraceFigure => Boolean(entry && entry.value));
  const values = figures.map((entry) => `${entry.label} ${entry.value}`);

  if (desktop) {
    const age = item.timestamp ? formatRelativeWords(item.timestamp) : null;
    const status = item.status || 'available';
    const isFailed = status === 'failed';
    return (
      <div className="continuity-trace-item">
        <div className="poly-trace-item-row">
          <div className="poly-trace-item-main">
            {item.excerpt && <div className="continuity-trace-excerpt">{item.excerpt}</div>}
            {tags.length > 0 && (
              <div className="continuity-trace-chips">
                {tags.map((tag) => <span key={tag} className="continuity-trace-chip">{tag}</span>)}
              </div>
            )}
          </div>
          <TraceFiguresColumn figures={figures} />
        </div>
        <div className="poly-trace-item-foot" title={item.timestamp ? formatMonthDayTime(item.timestamp) : undefined}>
          <span className="poly-trace-item-status">
            {isFailed && <span className="poly-status-dot poly-status-dot--failed" aria-hidden="true" />}
            <span>{desktopStatusLabel(status, agentId)}</span>
            {age && age !== '—' && <span>· {age}</span>}
          </span>
          {item.id && <CopyIdButton id={item.id} />}
        </div>
      </div>
    );
  }

  return (
    <div className="continuity-trace-item">
      <div className="continuity-trace-item-head">
        <TraceBadge status={item.status || 'available'} agentId={agentId} />
        {item.id && <span className="continuity-trace-id">{shortId(item.id)}</span>}
      </div>
      {item.excerpt && <div className="continuity-trace-excerpt">{item.excerpt}</div>}
      <div className="continuity-trace-meta" title={formatTime(item.timestamp) || undefined}>
        {metadataLine(item)}
      </div>
      {(values.length > 0 || tags.length > 0) && (
        <div className="continuity-trace-chips">
          {values.map((value) => <span key={value} className="continuity-trace-chip">{value}</span>)}
          {tags.map((tag) => <span key={tag} className="continuity-trace-chip">{tag}</span>)}
        </div>
      )}
    </div>
  );
}

function TraceLayerSection({
  layer,
  agentId,
  desktop,
}: {
  layer: TraceLayer;
  agentId?: string | null;
  desktop: boolean;
}) {
  const [expanded, setExpanded] = useState(layer.items.length > 0);
  const countLabel = layer.rendered != null
    ? `${layer.rendered} of ${layer.count}`
    : String(layer.count);

  if (desktop) {
    return (
      <DrawerSection className="continuity-trace-section">
        <button
          type="button"
          className="poly-trace-layer-trigger"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          <span className="poly-trace-layer-title-group">
            <ChevronRight
              size={14}
              strokeWidth={1.75}
              className="poly-chevron"
              data-open={expanded ? 'true' : undefined}
              aria-hidden="true"
            />
            <span className="poly-trace-layer-title">{friendlyLayerLabel(layer)}</span>
          </span>
          <span className="poly-trace-layer-right">
            {layer.status === 'failed' && (
              <>
                <span className="poly-status-dot poly-status-dot--failed" aria-hidden="true" />
                <span>Failed ·</span>
              </>
            )}
            <span>{countLabel}</span>
          </span>
        </button>
        {expanded && layer.note && <p className="continuity-trace-note">{layer.note}</p>}
        {expanded && (
          layer.items.length > 0 ? (
            <div className="continuity-trace-list">
              {layer.items.map((item, index) => (
                <TraceItemRow key={`${item.id || layer.key}-${index}`} item={item} agentId={agentId} desktop />
              ))}
            </div>
          ) : (
            <div className="continuity-trace-empty">Nothing surfaced from this layer.</div>
          )
        )}
      </DrawerSection>
    );
  }

  const classicCountLabel = layer.rendered != null
    ? `${layer.rendered}/${layer.count}`
    : String(layer.count);

  return (
    <DrawerSection className="continuity-trace-section">
      <div className="continuity-trace-layer-head">
        <div>
          <DrawerSectionLabel>{layer.label}</DrawerSectionLabel>
          {layer.note && <p className="continuity-trace-note">{layer.note}</p>}
        </div>
        <div className="continuity-trace-layer-state">
          <TraceBadge status={layer.status} agentId={agentId} />
          <span className="continuity-trace-count">{classicCountLabel}</span>
        </div>
      </div>
      {layer.items.length > 0 ? (
        <div className="continuity-trace-list">
          {layer.items.map((item, index) => (
            <TraceItemRow key={`${item.id || layer.key}-${index}`} item={item} agentId={agentId} desktop={false} />
          ))}
        </div>
      ) : (
        <div className="continuity-trace-empty">No surfaced items for this layer.</div>
      )}
    </DrawerSection>
  );
}

function WriteOperationRow({
  operation,
  agentId,
  desktop,
}: {
  operation: TraceWriteOperation;
  agentId?: string | null;
  desktop: boolean;
}) {
  const detail = operation.detail || {};
  const detailValues = [
    typeof detail.salience === 'number' ? `Salience ${metric(detail.salience)}` : null,
    typeof detail.skip_reason === 'string' ? `Skipped: ${detail.skip_reason.replace(/_/g, ' ')}` : null,
    typeof detail.force_reason === 'string' ? detail.force_reason.replace(/_/g, ' ') : null,
    Array.isArray(detail.engram_ids) && detail.engram_ids.length > 0 ? `Memory ${shortId(String(detail.engram_ids[0]))}` : null,
  ].filter(Boolean);

  if (desktop) {
    const salienceVal = typeof detail.salience === 'number' ? metric(detail.salience) : null;
    const writeFigures: TraceFigure[] = salienceVal ? [{ label: 'Salience', value: salienceVal }] : [];
    const writeTags = [
      typeof detail.skip_reason === 'string' ? `Skipped: ${detail.skip_reason.replace(/_/g, ' ')}` : null,
      typeof detail.force_reason === 'string' ? detail.force_reason.replace(/_/g, ' ') : null,
    ].filter((value): value is string => Boolean(value));
    const writeItemId =
      Array.isArray(detail.engram_ids) && detail.engram_ids.length > 0
        ? String(detail.engram_ids[0])
        : null;
    const isFailed = operation.status === 'failed';
    const recordedLabel = operation.recorded_at ? formatMonthDayTime(operation.recorded_at) : null;

    return (
      <div className="continuity-trace-item">
        <div className="poly-trace-item-row">
          <div className="poly-trace-item-main">
            <div className="poly-trace-write-title">{friendlyWriteName(operation.name)}</div>
            {operation.reason && <div className="continuity-trace-excerpt">{operation.reason}</div>}
            {writeTags.length > 0 && (
              <div className="continuity-trace-chips">
                {writeTags.map((value) => <span key={value} className="continuity-trace-chip">{value}</span>)}
              </div>
            )}
          </div>
          <TraceFiguresColumn figures={writeFigures} />
        </div>
        <div className="poly-trace-item-foot">
          <span className="poly-trace-item-status">
            {isFailed && <span className="poly-status-dot poly-status-dot--failed" aria-hidden="true" />}
            <span>{desktopStatusLabel(operation.status, agentId)}</span>
            {recordedLabel && recordedLabel !== '—' && <span>· {recordedLabel}</span>}
          </span>
          {writeItemId && <CopyIdButton id={writeItemId} />}
        </div>
      </div>
    );
  }

  return (
    <div className="continuity-trace-item">
      <div className="continuity-trace-item-head">
        <TraceBadge status={operation.status} agentId={agentId} />
        <span className="continuity-trace-id">{operation.name.replace(/_/g, ' ')}</span>
      </div>
      {operation.reason && <div className="continuity-trace-excerpt">{operation.reason}</div>}
      {operation.recorded_at && (
        <div className="continuity-trace-meta">{formatTime(operation.recorded_at)}</div>
      )}
      {detailValues.length > 0 && (
        <div className="continuity-trace-chips">
          {detailValues.map((value) => <span key={value} className="continuity-trace-chip">{value}</span>)}
        </div>
      )}
    </div>
  );
}

function TraceSkeleton({ desktop }: { desktop: boolean }) {
  if (desktop) {
    return (
      <DrawerSection>
        <div className="poly-trace-skeleton-stack">
          <SkeletonBar style={{ width: '42%', height: 12 }} />
          <SkeletonBar style={{ width: '100%', height: 76, borderRadius: 10 }} />
          <SkeletonBar style={{ width: '100%', height: 76, borderRadius: 10 }} />
          <SkeletonBar style={{ width: '78%', height: 54, borderRadius: 10 }} />
        </div>
      </DrawerSection>
    );
  }
  return (
    <DrawerSection>
      <div className="continuity-trace-skeleton" />
      <div className="continuity-trace-skeleton short" />
      <div className="continuity-trace-skeleton" />
    </DrawerSection>
  );
}

export default function ContinuityTraceDrawer({
  previewTrace,
  onCloseOverride,
}: ContinuityTraceDrawerProps = {}) {
  const storeClose = useDrawerStore((s) => s.close);
  const openDrawer = useDrawerStore((s) => s.open);
  const close = onCloseOverride ?? storeClose;
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop' || previewTrace !== undefined;
  const payload = useDrawerStore((s) => s.payload);
  const messageId = typeof payload?.messageId === 'string' ? payload.messageId : null;
  const [trace, setTrace] = useState<TraceRow | null>(previewTrace ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (previewTrace !== undefined) {
      setTrace(previewTrace);
      setError(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setTrace(null);
    setError(null);
    if (!messageId) return;
    setLoading(true);
    (async () => {
      try {
        const { data, error: traceError } = await supabase
          .from('continuity_turn_traces')
          .select('id,user_id,thread_id,user_message_id,assistant_message_id,agent_id,model,runtime_mode,status,context_summary,write_summary,created_at,updated_at')
          .eq('assistant_message_id', messageId)
          .maybeSingle();
        if (!alive) return;
        if (traceError) {
          setError(traceError.message || 'Trace could not be loaded.');
        } else {
          const loaded = (data as TraceRow | null) || null;
          setTrace(loaded);
          if (loaded) {
            const burst = burstFromTraceRow(loaded as RawContinuityTraceRow, {
              kind: 'replay',
              animate: true,
            });
            if (burst) {
              useLiveMindStore.getState().pushBurst(burst);
            }
          }
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Trace could not be loaded.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [messageId, previewTrace]);


  const context = trace?.context_summary || null;
  const layers = useMemo(() => orderedLayers(context?.layers || []), [context?.layers]);
  const recalledCount = useMemo(
    () => layers.find((l) => l.key === 'mnemos_recall')?.items?.length ?? 0,
    [layers],
  );
  const writes = trace?.write_summary?.operations || [];
  const agentId = trace?.agent_id || context?.agent_id || null;
  const modelLabel = trace?.model ? getChatModelLabel(trace.model) : null;
  const runtimeLabel = friendlyRuntimeLabel(trace?.runtime_mode);
  const createdLabel = trace?.created_at
    ? (isDesktopShell ? formatMonthDayTime(trace.created_at) : formatTime(trace.created_at))
    : null;

  return (
    <>
      <DrawerHeader>
        <div className="drawer-header-col">
          {!isDesktopShell && <DrawerCrumb label="Continuity" />}
          <DrawerTitle>Continuity Trace</DrawerTitle>
        </div>
        <DrawerEscChip />
        <DrawerCloseBtn onClick={close} ariaLabel="Close Continuity Trace" />
      </DrawerHeader>
      <DrawerBody>
        <DrawerSection className="continuity-trace-intro">
          <p>
            {isDesktopShell
              ? `What ${friendlyAgentName(agentId)} drew on to write this reply. It does not show private reasoning.`
              : 'Shows sanitized continuity context available for this response and memory writes recorded after the turn. It does not show private reasoning, raw prompts, hidden instructions, or API keys.'}
          </p>
          {trace && (
            isDesktopShell ? (
              <div className="poly-trace-meta-line">
                <span>{friendlyAgentName(agentId)}</span>
                {modelLabel && (
                  <span className="poly-trace-meta-chunk" title={trace.model || undefined}>
                    <span className="poly-trace-meta-sep" aria-hidden="true">·</span>
                    <span>{modelLabel}</span>
                  </span>
                )}
                {runtimeLabel && (
                  <span className="poly-trace-meta-chunk">
                    <span className="poly-trace-meta-sep" aria-hidden="true">·</span>
                    <span>{runtimeLabel}</span>
                  </span>
                )}
                {createdLabel && (
                  <span className="poly-trace-meta-chunk">
                    <span className="poly-trace-meta-sep" aria-hidden="true">·</span>
                    <span>{createdLabel}</span>
                  </span>
                )}
              </div>
            ) : (
              <div className="continuity-trace-summary-row">
                <span>{agentId || 'agent'}</span>
                {trace.model && <span>{trace.model}</span>}
                {trace.runtime_mode && <span>{trace.runtime_mode}</span>}
                <span>{createdLabel}</span>
              </div>
            )
          )}
          {trace && isDesktopShell && recalledCount > 0 && !previewTrace && (
            <button
              type="button"
              className="poly-trace-watch-mind"
              data-testid="trace-watch-on-mind"
              onClick={() =>
                openDrawer('live-mind', {
                  messageId: trace.assistant_message_id ?? messageId ?? undefined,
                  threadId: trace.thread_id ?? undefined,
                  agentId: trace.agent_id || 'luca',
                })
              }
            >
              <Waypoints size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Watch on live mind</span>
            </button>
          )}
        </DrawerSection>

        {loading && <TraceSkeleton desktop={isDesktopShell} />}

        {!loading && error && (
          <DrawerSection>
            <div className="continuity-trace-empty">Continuity Trace could not load: {error}</div>
          </DrawerSection>
        )}

        {!loading && !error && !trace && (
          <DrawerSection>
            <div className="continuity-trace-empty">
              No Continuity Trace was captured for this message. Older turns and duplicate replays may not have trace rows.
            </div>
          </DrawerSection>
        )}

        {!loading && trace && layers.map((layer) => (
          <TraceLayerSection key={layer.key} layer={layer} agentId={agentId} desktop={isDesktopShell} />
        ))}

        {!loading && trace && (
          <DrawerSection className="continuity-trace-section">
            {isDesktopShell ? (
              <>
                <div className="poly-trace-layer-heading">
                  <span className="poly-trace-layer-title">After-turn writes</span>
                  <span className="poly-trace-layer-right">{writes.length}</span>
                </div>
                <p className="continuity-trace-note">
                  Memory updates saved after this reply completed.
                </p>
              </>
            ) : (
              <div className="continuity-trace-layer-head">
                <div>
                  <DrawerSectionLabel>After-Turn Writes</DrawerSectionLabel>
                  <p className="continuity-trace-note">
                    Memory jobs queued after the response. Encodes may update after chat has already completed.
                  </p>
                </div>
                <span className="continuity-trace-count">{writes.length}</span>
              </div>
            )}
            {writes.length > 0 ? (
              <div className="continuity-trace-list">
                {writes.map((operation, index) => (
                  <WriteOperationRow
                    key={`${operation.name}-${operation.recorded_at || index}`}
                    operation={operation}
                    agentId={agentId}
                    desktop={isDesktopShell}
                  />
                ))}
              </div>
            ) : (
              <div className="continuity-trace-empty">No after-turn write results recorded yet.</div>
            )}
          </DrawerSection>
        )}
      </DrawerBody>
    </>
  );
}
