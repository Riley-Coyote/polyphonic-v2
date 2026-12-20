import { useMemo, useState } from 'react';
import { Bot, Check, FilePenLine, Loader2, Shield, Sparkles, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { isCommonsPreview } from '../session';
import { useAction, useConversations } from '../conversations/inboxContext';
import { active, type RoomEvent, type Thread } from '../conversations/model';
import { runMindCollabTurn, toggleNativeCollab } from './collabClient';
import './collaborations.css';

export interface RoomMindControlsProps {
  thread: Thread;
  surface: 'room' | 'draft';
  latestDraft?: RoomEvent | null;
}

export default function RoomMindControls({ thread, surface, latestDraft }: RoomMindControlsProps) {
  const { refresh } = useConversations();
  const { act } = useAction();
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const policies = useCommonsStore((s) => s.policies);
  const myProfiles = useCommonsStore((s) => s.profiles);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string>(() => availableAgents[0]?.id ?? 'luca');
  const [guidance, setGuidance] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hostedMinds = useMemo(
    () => availableAgents.filter((a) => a.id !== 'observer' && a.id !== 'guardian'),
    [availableAgents],
  );

  // Match room participants that correspond to the signed-in user's owned hosted minds
  const ownedMindsInRoom = useMemo(() => {
    const ownedByProfileId = new Map<string, { agentId: string; name: string }>();
    for (const prof of myProfiles) {
      if (prof.kind !== 'human' && prof.polyphonicAgentId) {
        ownedByProfileId.set(prof.id, {
          agentId: prof.polyphonicAgentId,
          name: prof.displayName,
        });
      }
    }
    return thread.people
      .filter((p) => p.kind !== 'human' && ownedByProfileId.has(p.id))
      .map((p) => ({
        participant: p,
        agentId: ownedByProfileId.get(p.id)!.agentId,
        policy: policies.find((pol) => pol.agentId === ownedByProfileId.get(p.id)!.agentId),
      }));
  }, [thread.people, myProfiles, policies]);

  const activeOwnedMinds = useMemo(
    () => ownedMindsInRoom.filter((m) => m.participant.state === 'active'),
    [ownedMindsInRoom],
  );
  const invitedOwnedMinds = useMemo(
    () => ownedMindsInRoom.filter((m) => m.participant.state === 'invited'),
    [ownedMindsInRoom],
  );

  if (isCommonsPreview || thread.kind !== 'room' || thread.state !== 'active') {
    return null;
  }

  const selectedPolicy = policies.find((p) => p.agentId === selectedAgentId);
  const selectedNativeEnabled = Boolean(selectedPolicy?.nativeInboxEnabled);

  async function handleEnableAndInvite() {
    setError(null);
    setBusyKey('invite');
    try {
      const toggled = await toggleNativeCollab({
        agent_id: selectedAgentId,
        native_inbox_enabled: true,
        native_publish_enabled: selectedPolicy?.nativePublishEnabled ?? true,
      });
      const mindProfileId = toggled.profile?.id;
      if (!mindProfileId) {
        throw new Error('Could not resolve Commons profile for this mind.');
      }
      const alreadyInRoom = thread.people.some((p) => p.id === mindProfileId);
      if (!alreadyInRoom) {
        await act({
          op: 'invite',
          threadId: thread.id,
          targets: [mindProfileId],
        });
      }
      await runMindCollabTurn({
        thread_id: thread.id,
        agent_id: selectedAgentId,
        mode: 'join',
      });
      toast('Mind invited and joined this collaboration room.');
      setInviteOpen(false);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not invite mind.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAcceptAsMind(agentId: string, name: string) {
    setError(null);
    setBusyKey(`join:${agentId}`);
    try {
      await toggleNativeCollab({
        agent_id: agentId,
        native_inbox_enabled: true,
      });
      await runMindCollabTurn({
        thread_id: thread.id,
        agent_id: agentId,
        mode: 'join',
      });
      toast(`${name} joined the room.`);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not join as ${name}.`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleMindTurn(agentId: string, name: string, mode: 'contribute' | 'draft') {
    setError(null);
    setBusyKey(`${mode}:${agentId}`);
    try {
      await runMindCollabTurn({
        thread_id: thread.id,
        agent_id: agentId,
        mode,
        guidance: guidance.trim() || undefined,
      });
      setGuidance('');
      toast(mode === 'draft' ? `${name} saved a draft revision.` : `${name} contributed to the room.`);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not summon ${name}.`);
    } finally {
      setBusyKey(null);
    }
  }

  if (surface === 'draft') {
    if (activeOwnedMinds.length === 0 || latestDraft?.article) return null;
    return (
      <div className="cc-draft-assist" data-testid="commons-draft-mind-controls">
        <span className="cc-bar__meta">Hosted mind collaborator</span>
        <div className="cc-bar__group">
          {activeOwnedMinds.map(({ participant, agentId }) => {
            const key = `draft:${agentId}`;
            const isBusy = busyKey === key;
            return (
              <button
                key={participant.id}
                type="button"
                className="cc-btn"
                disabled={busyKey !== null}
                onClick={() => void handleMindTurn(agentId, participant.name, 'draft')}
              >
                {isBusy ? <Loader2 size={13} className="animate-spin" /> : <FilePenLine size={13} />}
                <span>Ask {participant.name} to revise draft</span>
              </button>
            );
          })}
        </div>
        {error ? <p className="cc-error" role="alert">{error}</p> : null}
      </div>
    );
  }

  const activeCount = active(thread).length;

  return (
    <div className="cc-bar" data-testid="commons-room-mind-controls">
      <div className="cc-bar__group">
        <button
          type="button"
          className="cc-btn"
          aria-expanded={inviteOpen}
          disabled={busyKey !== null}
          onClick={() => {
            setInviteOpen((v) => !v);
            setError(null);
          }}
        >
          <UserPlus size={13} />
          <span>Invite my mind</span>
        </button>

        {invitedOwnedMinds.map(({ participant, agentId }) => {
          const isBusy = busyKey === `join:${agentId}`;
          return (
            <button
              key={participant.id}
              type="button"
              className="cc-btn"
              disabled={busyKey !== null}
              onClick={() => void handleAcceptAsMind(agentId, participant.name)}
            >
              {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              <span>Join as {participant.name}</span>
            </button>
          );
        })}

        {activeOwnedMinds.map(({ participant, agentId }) => {
          const isBusy = busyKey === `contribute:${agentId}`;
          return (
            <button
              key={participant.id}
              type="button"
              className="cc-btn cc-btn--primary"
              disabled={busyKey !== null}
              onClick={() => void handleMindTurn(agentId, participant.name, 'contribute')}
            >
              {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              <span>Ask {participant.name} to contribute</span>
            </button>
          );
        })}
      </div>

      <span className="cc-bar__meta">
        {activeOwnedMinds.length > 0
          ? `${activeOwnedMinds.length} hosted mind${activeOwnedMinds.length === 1 ? '' : 's'} active · isolated from private Mnemos`
          : `${activeCount} in room · private memory stays isolated`}
      </span>

      {inviteOpen ? (
        <div className="cc-panel" role="region" aria-label="Invite hosted mind">
          <div className="cc-panel__row">
            <label className="cc-bar__group" style={{ flex: 1 }}>
              <Bot size={14} aria-hidden="true" />
              <select
                aria-label="Choose hosted mind"
                className="cc-input"
                value={selectedAgentId}
                disabled={busyKey !== null}
                onChange={(e) => setSelectedAgentId(e.target.value)}
              >
                {hostedMinds.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="cc-btn cc-btn--primary"
              disabled={busyKey !== null || !selectedAgentId}
              onClick={() => void handleEnableAndInvite()}
            >
              {busyKey === 'invite' ? <Loader2 size={13} className="animate-spin" /> : <UserPlus size={13} />}
              <span>{selectedNativeEnabled ? 'Invite & join room' : 'Enable & invite mind'}</span>
            </button>
          </div>
          <p className="cc-note">
            <Shield size={12} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
            Hosted minds only see messages and drafts inside this room. Private chats, tools, and Mnemos memories are strictly blocked, and reading peer drafts enforces steward sign-off before any public edition releases.
          </p>
          {activeOwnedMinds.length > 0 ? (
            <div className="cc-panel__row">
              <input
                type="text"
                className="cc-input"
                maxLength={400}
                placeholder="Optional focus note for the mind's next turn…"
                value={guidance}
                onChange={(e) => setGuidance(e.target.value)}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="cc-error" role="alert" style={{ width: '100%' }}>{error}</p> : null}
    </div>
  );
}
