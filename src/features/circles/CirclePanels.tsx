import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Archive, Check, Pin, Play, Trash2 } from 'lucide-react';
import type { GroupMessage, GroupRoomAgent } from '@/lib/groupRooms';
import {
  configureCircle,
  getCircleBundle,
  pinCircleArtifact,
  saveCastRole,
  startCircleSession,
  unpinCircleArtifact,
  wrapCircleSessionApi,
} from './api';
import { CIRCLE_UI_PRESETS } from './presets';
import type {
  CircleCastRole,
  CirclePeerImpression,
  CirclePinnedArtifact,
  CircleProfile,
  CircleSession,
  CircleStudioPresetId,
} from './types';
import './CirclePanels.css';

export type CirclePanelMode = 'cast' | 'sessions' | 'board';

export interface CirclePanelsProps {
  mode: CirclePanelMode;
  roomId: string;
  isManager: boolean;
  selfUserId: string;
  roomAgents: GroupRoomAgent[];
  messages: GroupMessage[];
}

function formatDate(value: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export default function CirclePanels({
  mode,
  roomId,
  isManager,
  selfUserId,
  roomAgents,
  messages,
}: CirclePanelsProps) {
  const [profile, setProfile] = useState<CircleProfile | null>(null);
  const [castRoles, setCastRoles] = useState<CircleCastRole[]>([]);
  const [sessions, setSessions] = useState<CircleSession[]>([]);
  const [peerImpressions, setPeerImpressions] = useState<CirclePeerImpression[]>([]);
  const [pinnedArtifacts, setPinnedArtifacts] = useState<CirclePinnedArtifact[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Cast & Charter draft state
  const [charterDraft, setCharterDraft] = useState('');
  const [presetDraft, setPresetDraft] = useState<CircleStudioPresetId | ''>('');
  const [cadenceEnabled, setCadenceEnabled] = useState(false);
  const [cadenceExpr, setCadenceExpr] = useState('0 16 * * MON');
  const [maxTurns, setMaxTurns] = useState(4);
  const [applyPresetRoles, setApplyPresetRoles] = useState(false);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, { role: string; stance: string; order: number }>>({});

  // Sessions draft state
  const [newSessionTitle, setNewSessionTitle] = useState('');
  const [newSessionAgenda, setNewSessionAgenda] = useState('');

  // Studio board draft state
  const [pinTitle, setPinTitle] = useState('');
  const [pinContent, setPinContent] = useState('');
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const baseVoiceId = useId();
  const charterVoiceId = `${baseVoiceId}-charter`;
  const sessionVoiceId = `${baseVoiceId}-session`;
  const pinVoiceId = `${baseVoiceId}-pin`;

  const activeAgents = useMemo(
    () => roomAgents.filter((a) => a.state === 'active'),
    [roomAgents],
  );

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const bundle = await getCircleBundle(roomId);
      if (seq !== loadSeqRef.current) return;
      setProfile(bundle.profile);
      setCastRoles(bundle.cast_roles ?? []);
      setSessions(bundle.sessions ?? []);
      setPeerImpressions(bundle.peer_impressions ?? []);
      setPinnedArtifacts(bundle.pinned_artifacts ?? []);

      setCharterDraft(bundle.profile?.charter ?? '');
      setPresetDraft(bundle.profile?.studio_preset ?? '');
      setCadenceEnabled(Boolean(bundle.profile?.cadence_enabled));
      setCadenceExpr(bundle.profile?.cadence_expr ?? '0 16 * * MON');
      setMaxTurns(bundle.profile?.max_cadence_turns ?? 4);
      setApplyPresetRoles(false);

      const nextDrafts: Record<string, { role: string; stance: string; order: number }> = {};
      for (const r of bundle.cast_roles ?? []) {
        nextDrafts[`${r.owner_user_id}:${r.agent_id}`] = {
          role: r.studio_role,
          stance: r.stance_note,
          order: r.speaking_order,
        };
      }
      setRoleDrafts(nextDrafts);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load circle studio state.');
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [roomId]);

  useEffect(() => {
    setError(null);
    setNotice(null);
    setSelectedPinId(null);
    setNewSessionTitle('');
    setNewSessionAgenda('');
    setPinTitle('');
    setPinContent('');
    setApplyPresetRoles(false);
    void load();
  }, [load]);

  const openSession = useMemo(
    () => sessions.find((s) => s.status === 'open') ?? null,
    [sessions],
  );

  const wrappedSessions = useMemo(
    () => sessions.filter((s) => s.status === 'wrapped'),
    [sessions],
  );

  const agentLabelByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of roomAgents) {
      map.set(`${a.owner_user_id}:${a.agent_id}`, a.display_name || a.agent_id);
    }
    return map;
  }, [roomAgents]);

  const nextSessionNumber = useMemo(
    () => sessions.reduce((max, s) => Math.max(max, s.session_number), 0) + 1,
    [sessions],
  );

  const recentPinnableMessages = useMemo(
    () =>
      messages
        .filter((m) => m.state === 'visible' && (m.role === 'assistant' || m.role === 'user') && m.content.trim().length > 0)
        .slice(-5)
        .reverse(),
    [messages],
  );

  async function handleSaveCharter() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await configureCircle({
        roomId,
        charter: charterDraft,
        studioPreset: (presetDraft || null) as CircleStudioPresetId | null,
        cadenceEnabled,
        cadenceExpr: cadenceExpr.trim() || null,
        maxCadenceTurns: maxTurns,
        applyPresetRoles: Boolean(applyPresetRoles && presetDraft && presetDraft !== 'custom'),
      });
      setNotice('Circle charter and cadence saved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save circle settings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRole(agent: GroupRoomAgent) {
    const key = `${agent.owner_user_id}:${agent.agent_id}`;
    const draft = roleDrafts[key] ?? { role: '', stance: '', order: 0 };
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await saveCastRole({
        roomId,
        ownerUserId: agent.owner_user_id,
        agentId: agent.agent_id,
        studioRole: draft.role,
        stanceNote: draft.stance,
        speakingOrder: draft.order,
      });
      setNotice(`Saved role for ${agent.display_name}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save cast role.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStartSession() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await startCircleSession({
        roomId,
        title: newSessionTitle.trim() || undefined,
        agenda: newSessionAgenda.trim() || undefined,
      });
      setNewSessionTitle('');
      setNewSessionAgenda('');
      setNotice('New circle session opened.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start session.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWrapSession() {
    if (!openSession) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await wrapCircleSessionApi({ roomId, sessionId: openSession.id });
      setNotice(`Wrapped Session #${res.session.session_number} from ${res.visible_turn_count} room-visible turn(s).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not wrap session.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePinNote() {
    if (!pinTitle.trim() || !pinContent.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await pinCircleArtifact({
        roomId,
        sessionId: openSession?.id,
        title: pinTitle.trim(),
        kind: 'markdown',
        content: pinContent.trim(),
      });
      setPinTitle('');
      setPinContent('');
      setNotice('Pinned to Studio Board.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not pin artifact.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePinMessage(message: GroupMessage) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await pinCircleArtifact({
        roomId,
        sessionId: openSession?.id,
        sourceMessageId: message.id,
        kind: 'markdown',
      });
      setNotice('Pinned room turn onto Studio Board.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not pin room turn.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUnpin(pinnedId: string) {
    setBusy(true);
    setError(null);
    try {
      await unpinCircleArtifact(roomId, pinnedId);
      if (selectedPinId === pinnedId) setSelectedPinId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unpin artifact.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="circle-panel" role="status">
        <div className="circle-panel__banner">Loading studio…</div>
      </div>
    );
  }

  return (
    <div className="circle-panel" data-testid={`circle-panel-${mode}`}>
      {error ? <div className="circle-panel__banner circle-panel__banner--error" role="alert">{error}</div> : null}
      {notice ? <div className="circle-panel__banner" role="status">{notice}</div> : null}

      {mode === 'cast' ? (
        <>
          <section className="circle-panel__section">
            <div className="circle-panel__eyebrow">
              <span>Circle charter</span>
              {profile?.studio_preset ? <span className="circle-panel__pill">{profile.studio_preset.replace(/_/g, ' ')}</span> : null}
            </div>
            <select
              className="circle-panel__select"
              aria-label="Studio preset"
              value={presetDraft}
              disabled={!isManager || busy}
              onChange={(e) => {
                const next = e.target.value as CircleStudioPresetId | '';
                setPresetDraft(next);
                const found = CIRCLE_UI_PRESETS.find((p) => p.id === next);
                if (found && !charterDraft.trim()) setCharterDraft(found.charter);
              }}
            >
              <option value="">No preset</option>
              {CIRCLE_UI_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
              <option value="custom">Custom</option>
            </select>
            <p id={charterVoiceId} className="circle-panel__voice ch-consent">
              <span className="circle-panel__voice-self">Circle charter</span>
              <span className="circle-panel__voice-part">Only circle members</span>
              <span className="circle-panel__voice-part">guides every mind seated here</span>
            </p>
            <textarea
              className="circle-panel__textarea"
              aria-label="Circle charter"
              aria-describedby={charterVoiceId}
              value={charterDraft}
              disabled={!isManager || busy}
              onChange={(e) => setCharterDraft(e.target.value)}
              placeholder="Shared studio purpose, tone, and working rules injected into every mind seated here…"
            />
            <div className="circle-panel__row">
              <label className="circle-panel__check ch-consent">
                <input
                  type="checkbox"
                  checked={cadenceEnabled}
                  disabled={!isManager || busy}
                  onChange={(e) => setCadenceEnabled(e.target.checked)}
                />
                <span>Scheduled cadence</span>
              </label>
            </div>
            {cadenceEnabled ? (
              <div className="circle-panel__row">
                <input
                  className="circle-panel__input circle-panel__input--mono"
                  style={{ flex: '1 1 120px' }}
                  value={cadenceExpr}
                  disabled={!isManager || busy}
                  onChange={(e) => setCadenceExpr(e.target.value)}
                  aria-label="Cadence cron or interval"
                  placeholder="0 16 * * MON"
                />
                <input
                  type="number"
                  min={1}
                  max={8}
                  className="circle-panel__input circle-panel__input--mono"
                  style={{ width: 72 }}
                  value={maxTurns}
                  disabled={!isManager || busy}
                  onChange={(e) => setMaxTurns(Math.max(1, Math.min(8, Number(e.target.value) || 4)))}
                  aria-label="Max cadence turns"
                  title="Max cadence turns"
                />
              </div>
            ) : null}
            {isManager && presetDraft && presetDraft !== 'custom' && activeAgents.length > 0 ? (
              <div className="circle-panel__row">
                <label className="circle-panel__check ch-consent">
                  <input
                    type="checkbox"
                    checked={applyPresetRoles}
                    disabled={busy}
                    onChange={(e) => setApplyPresetRoles(e.target.checked)}
                  />
                  <span>Seed preset roles for seated cast</span>
                </label>
              </div>
            ) : null}
            {isManager ? (
              <div className="circle-panel__row">
                <button
                  type="button"
                  className="circle-panel__btn circle-panel__btn--primary"
                  disabled={busy}
                  onClick={() => void handleSaveCharter()}
                >
                  <Check size={12} aria-hidden="true" />
                  <span>Save charter</span>
                </button>
              </div>
            ) : null}
          </section>

          <section className="circle-panel__section">
            <div className="circle-panel__eyebrow">
              <span>Cast & roles</span>
              <span>{activeAgents.length}</span>
            </div>
            {activeAgents.length === 0 ? (
              <p className="circle-panel__copy">Add models or companions in the Models tab to assign studio roles.</p>
            ) : (
              activeAgents.map((agent, idx) => {
                const key = `${agent.owner_user_id}:${agent.agent_id}`;
                const existing = castRoles.find((r) => `${r.owner_user_id}:${r.agent_id}` === key);
                const draft = roleDrafts[key] ?? {
                  role: existing?.studio_role ?? '',
                  stance: existing?.stance_note ?? '',
                  order: existing?.speaking_order ?? 0,
                };
                const canEdit = isManager || agent.owner_user_id === selfUserId;
                const roleVoiceId = `${baseVoiceId}-role-${idx}`;
                return (
                  <div key={key} className="circle-panel__item">
                    <div className="circle-panel__eyebrow">
                      <span className="circle-panel__item-name">
                        {agent.display_name}
                      </span>
                      <span>seat #{draft.order || '—'}</span>
                    </div>
                    {canEdit ? (
                      <p id={roleVoiceId} className="circle-panel__voice ch-consent">
                        <span className="circle-panel__voice-self">{agent.display_name}</span>
                        <span className="circle-panel__voice-part">Only circle members</span>
                      </p>
                    ) : null}
                    <input
                      className="circle-panel__input"
                      aria-label={`Studio role for ${agent.display_name}`}
                      aria-describedby={canEdit ? roleVoiceId : undefined}
                      value={draft.role}
                      disabled={!canEdit || busy}
                      placeholder="Studio role (e.g. Creative Director)"
                      onChange={(e) =>
                        setRoleDrafts((prev) => ({
                          ...prev,
                          [key]: { ...draft, role: e.target.value },
                        }))}
                    />
                    <textarea
                      className="circle-panel__textarea"
                      style={{ minHeight: 74 }}
                      aria-label={`Stance note for ${agent.display_name}`}
                      aria-describedby={canEdit ? roleVoiceId : undefined}
                      value={draft.stance}
                      disabled={!canEdit || busy}
                      placeholder="Working stance or perspective this mind protects…"
                      onChange={(e) =>
                        setRoleDrafts((prev) => ({
                          ...prev,
                          [key]: { ...draft, stance: e.target.value },
                        }))}
                    />
                    {canEdit ? (
                      <div className="circle-panel__row">
                        <input
                          type="number"
                          min={0}
                          max={99}
                          className="circle-panel__input circle-panel__input--mono"
                          style={{ width: 68 }}
                          aria-label={`Speaking order for ${agent.display_name}`}
                          value={draft.order}
                          disabled={busy}
                          onChange={(e) =>
                            setRoleDrafts((prev) => ({
                              ...prev,
                              [key]: { ...draft, order: Math.max(0, Number(e.target.value) || 0) },
                            }))}
                        />
                        <button
                          type="button"
                          className="circle-panel__btn circle-panel__btn--dense"
                          disabled={busy}
                          onClick={() => void handleSaveRole(agent)}
                        >
                          Save role
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </section>

          {peerImpressions.length > 0 ? (
            <section className="circle-panel__section">
              <div className="circle-panel__eyebrow">
                <span>Peer impressions</span>
                <span>Room-scoped</span>
              </div>
              {peerImpressions.map((imp) => {
                const observerName =
                  agentLabelByKey.get(`${imp.observer_owner_user_id}:${imp.observer_agent_id}`) ??
                  imp.observer_agent_id;
                const subjectName =
                  agentLabelByKey.get(`${imp.subject_owner_user_id}:${imp.subject_agent_id}`) ??
                  imp.subject_agent_id;
                return (
                  <div key={imp.id} className="circle-panel__item">
                    <div className="circle-panel__eyebrow">
                      <span>{observerName} → {subjectName}</span>
                    </div>
                    <p className="circle-panel__copy">{imp.impression}</p>
                  </div>
                );
              })}
            </section>
          ) : null}
        </>
      ) : null}

      {mode === 'sessions' ? (
        <>
          <section className="circle-panel__section">
            <div className="circle-panel__eyebrow">
              <span>Current session</span>
              {openSession ? <span className="circle-panel__pill">Open</span> : null}
            </div>
            {openSession ? (
              <>
                <h4 className="circle-panel__heading">
                  Session #{openSession.session_number} · {openSession.title}
                </h4>
                {openSession.agenda ? <p className="circle-panel__copy">{openSession.agenda}</p> : null}
                <div className="circle-panel__eyebrow">
                  <span>Started {formatDate(openSession.started_at)}</span>
                </div>
                <div className="circle-panel__row">
                  <button
                    type="button"
                    className="circle-panel__btn circle-panel__btn--primary"
                    disabled={busy}
                    onClick={() => void handleWrapSession()}
                  >
                    <Archive size={12} aria-hidden="true" />
                    <span>{busy ? 'Wrapping…' : 'Wrap session'}</span>
                  </button>
                </div>
                <p className="circle-panel__note ch-consent">
                  Wrapping summarizes room-visible turns only and updates room-scoped cast impressions.
                </p>
              </>
            ) : (
              <>
                <p id={sessionVoiceId} className="circle-panel__voice ch-consent">
                  <span className="circle-panel__voice-self">Session #{nextSessionNumber}</span>
                  <span className="circle-panel__voice-part">Only circle members</span>
                  <span className="circle-panel__voice-part">stays in this studio</span>
                </p>
                <input
                  className="circle-panel__input"
                  aria-describedby={sessionVoiceId}
                  value={newSessionTitle}
                  onChange={(e) => setNewSessionTitle(e.target.value)}
                  placeholder={`Session ${nextSessionNumber} title (optional)`}
                  aria-label="New session title"
                />
                <textarea
                  className="circle-panel__textarea"
                  aria-describedby={sessionVoiceId}
                  value={newSessionAgenda}
                  onChange={(e) => setNewSessionAgenda(e.target.value)}
                  placeholder="Agenda or question for this studio session…"
                  aria-label="New session agenda"
                />
                <div className="circle-panel__row">
                  <button
                    type="button"
                    className="circle-panel__btn circle-panel__btn--primary"
                    disabled={busy}
                    onClick={() => void handleStartSession()}
                  >
                    <Play size={12} aria-hidden="true" />
                    <span>Start session</span>
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="circle-panel__section">
            <div className="circle-panel__eyebrow">
              <span>Wrapped archive</span>
              <span>{wrappedSessions.length}</span>
            </div>
            {wrappedSessions.length === 0 ? (
              <p className="circle-panel__copy">
                Wrapped sessions appear here and feed the last 3 summaries back into every mind&apos;s room context.
              </p>
            ) : (
              wrappedSessions.map((sess) => (
                <div key={sess.id} className="circle-panel__item">
                  <div className="circle-panel__eyebrow">
                    <span>#{sess.session_number} · {sess.title}</span>
                    <span>{formatDate(sess.wrapped_at)}</span>
                  </div>
                  {sess.summary ? <p className="circle-panel__copy">{sess.summary}</p> : null}
                  {Array.isArray(sess.decisions) && sess.decisions.length > 0 ? (
                    <div>
                      <div className="circle-panel__eyebrow">Decisions</div>
                      <ul className="circle-panel__list">
                        {sess.decisions.map((d, i) => <li key={i}>{d}</li>)}
                      </ul>
                    </div>
                  ) : null}
                  {Array.isArray(sess.open_threads) && sess.open_threads.length > 0 ? (
                    <div>
                      <div className="circle-panel__eyebrow">Open threads</div>
                      <ul className="circle-panel__list">
                        {sess.open_threads.map((t, i) => <li key={i}>{t}</li>)}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </section>
        </>
      ) : null}

      {mode === 'board' ? (
        <>
          <section className="circle-panel__section">
            <div className="circle-panel__eyebrow">
              <span>Studio board</span>
              <span>{pinnedArtifacts.length}</span>
            </div>
            {pinnedArtifacts.length === 0 ? (
              <p className="circle-panel__copy">
                Pin key drafts, briefs, or standout turns so the whole circle shares a visible reference board.
              </p>
            ) : (
              pinnedArtifacts.map((pin) => {
                const expanded = selectedPinId === pin.id;
                const canUnpin = isManager || pin.pinned_by_user_id === selfUserId;
                return (
                  <div key={pin.id} className="circle-panel__item">
                    <div className="circle-panel__eyebrow">
                      <span className="circle-panel__pill">{pin.kind}</span>
                      <span>{formatDate(pin.created_at)}</span>
                    </div>
                    <h4 className="circle-panel__heading">{pin.title}</h4>
                    {pin.excerpt && !expanded ? (
                      <p className="circle-panel__copy">{pin.excerpt}</p>
                    ) : null}
                    {expanded && pin.content ? (
                      <pre className="circle-panel__preview">{pin.content}</pre>
                    ) : null}
                    <div className="circle-panel__row">
                      {pin.content ? (
                        <button
                          type="button"
                          className="circle-panel__btn circle-panel__btn--dense"
                          onClick={() => setSelectedPinId(expanded ? null : pin.id)}
                        >
                          {expanded ? 'Hide full note' : 'Read full'}
                        </button>
                      ) : null}
                      {canUnpin ? (
                        <button
                          type="button"
                          className="circle-panel__btn circle-panel__btn--dense circle-panel__btn--danger"
                          disabled={busy}
                          onClick={() => void handleUnpin(pin.id)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          <span>Unpin</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </section>

          <section className="circle-panel__section">
            <div className="circle-panel__eyebrow">Pin studio note</div>
            <p id={pinVoiceId} className="circle-panel__voice ch-consent">
              <span className="circle-panel__voice-self">Studio board</span>
              <span className="circle-panel__voice-part">Only circle members</span>
              <span className="circle-panel__voice-part">shared reference for this circle</span>
            </p>
            <input
              className="circle-panel__input"
              aria-describedby={pinVoiceId}
              value={pinTitle}
              onChange={(e) => setPinTitle(e.target.value)}
              placeholder="Board item title"
              aria-label="Pin title"
            />
            <textarea
              className="circle-panel__textarea"
              aria-describedby={pinVoiceId}
              value={pinContent}
              onChange={(e) => setPinContent(e.target.value)}
              placeholder="Brief, working draft, or decision to pin…"
              aria-label="Pin content"
            />
            <div className="circle-panel__row">
              <button
                type="button"
                className="circle-panel__btn circle-panel__btn--primary"
                disabled={busy || !pinTitle.trim() || !pinContent.trim()}
                onClick={() => void handlePinNote()}
              >
                <Pin size={13} aria-hidden="true" />
                <span>Pin to board</span>
              </button>
            </div>
          </section>

          {recentPinnableMessages.length > 0 ? (
            <section className="circle-panel__section">
              <div className="circle-panel__eyebrow">Pin recent room turn</div>
              {recentPinnableMessages.map((msg) => (
                <div key={msg.id} className="circle-panel__item">
                  <p className="circle-panel__copy">{msg.content.slice(0, 140)}{msg.content.length > 140 ? '…' : ''}</p>
                  <div className="circle-panel__row">
                    <button
                      type="button"
                      className="circle-panel__btn circle-panel__btn--dense"
                      disabled={busy}
                      onClick={() => void handlePinMessage(msg)}
                    >
                      <Pin size={13} aria-hidden="true" />
                      <span>Pin turn</span>
                    </button>
                  </div>
                </div>
              ))}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
