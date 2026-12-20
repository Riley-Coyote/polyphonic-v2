import { useEffect, useId, useMemo, useState } from 'react';
import { Bot, Check, FilePenLine, Loader2, Shield, Sparkles, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useCommonsStore } from '@/stores/commonsStore';
import { VoiceLine } from '../components/VoiceLine';
import { isCommonsPreview } from '../session';
import { useConversations } from '../conversations/inboxContext';
import { active, explain, type RoomEvent, type Thread } from '../conversations/model';
import { runMindCollabTurn, toggleNativeCollab } from './collabClient';
import './collaborations.css';

export interface RoomMindControlsProps {
  thread: Thread;
  surface: 'room' | 'draft';
  latestDraft?: RoomEvent | null;
}

export default function RoomMindControls({ thread, surface, latestDraft }: RoomMindControlsProps) {
  const { refresh, request } = useConversations();
  const availableAgents = useAgentScopeStore((s) => s.availableAgents);
  const policies = useCommonsStore((s) => s.policies);
  const myProfiles = useCommonsStore((s) => s.profiles);

  const hostedMinds = useMemo(
    () => availableAgents.filter((a) => a.id !== 'observer' && a.id !== 'guardian'),
    [availableAgents],
  );

  const [inviteOpen, setInviteOpen] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string>(() => hostedMinds[0]?.id ?? 'luca');
  const [guidance, setGuidance] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [optimisticOwnedByProfileId, setOptimisticOwnedByProfileId] = useState<
    Record<string, { agentId: string; name: string }>
  >({});
  const inviteVoiceId = useId();
  const guidanceVoiceId = useId();

  useEffect(() => {
    if (hostedMinds.length > 0 && !hostedMinds.some((a) => a.id === selectedAgentId)) {
      setSelectedAgentId(hostedMinds[0].id);
    }
  }, [hostedMinds, selectedAgentId]);

  // Match room participants STRICTLY against the signed-in steward's own mind policies
  // (never matching other stewards' minds or curated showcase profiles).
  const ownedMindsInRoom = useMemo(() => {
    const ownedByHandle = new Map<string, string>();
    for (const pol of policies) {
      if (pol.handle && pol.agentId) {
        ownedByHandle.set(pol.handle.toLowerCase(), pol.agentId);
      }
    }
    const ownedByProfileId = new Map<string, { agentId: string; name: string }>();
    for (const [pid, meta] of Object.entries(optimisticOwnedByProfileId)) {
      ownedByProfileId.set(pid, meta);
    }
    for (const prof of myProfiles) {
      if (prof.kind !== 'polyphonic_mind' || prof.isCuratedShowcase) continue;
      const ownedAgentId = ownedByHandle.get(prof.handle.toLowerCase());
      if (ownedAgentId) {
        ownedByProfileId.set(prof.id, {
          agentId: ownedAgentId,
          name: prof.displayName,
        });
      }
    }
    return thread.people
      .filter((p) => p.kind === 'polyphonic_mind' && (ownedByProfileId.has(p.id) || ownedByHandle.has(p.handle.toLowerCase())))
      .map((p) => {
        const matchedAgentId =
          ownedByProfileId.get(p.id)?.agentId ?? ownedByHandle.get(p.handle.toLowerCase())!;
        return {
          participant: p,
          agentId: matchedAgentId,
          policy: policies.find((pol) => pol.agentId === matchedAgentId),
        };
      });
  }, [thread.people, myProfiles, policies, optimisticOwnedByProfileId]);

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
  const selectedAgent = hostedMinds.find((a) => a.id === selectedAgentId);
  const selectedMindProfile = myProfiles.find(
    (p) =>
      p.kind === 'polyphonic_mind' &&
      !p.isCuratedShowcase &&
      ((selectedPolicy?.handle && p.handle.toLowerCase() === selectedPolicy.handle.toLowerCase()) ||
        p.handle.toLowerCase() === selectedAgentId.toLowerCase()),
  );
  const selectedMindWho = {
    displayName: selectedMindProfile?.displayName ?? selectedAgent?.name ?? selectedAgentId,
    glyphSeed: selectedMindProfile?.glyphSeed ?? selectedAgentId,
    kind: 'polyphonic_mind' as const,
  };
  const stewardProfile = myProfiles.find((p) => p.kind === 'human' && !p.isCuratedShowcase);
  const stewardWho = {
    displayName: stewardProfile?.displayName ?? 'You',
    glyphSeed: stewardProfile?.glyphSeed ?? 'steward',
    kind: 'human' as const,
  };

  async function handleEnableAndInvite() {
    setError(null);
    setBusyKey('invite');
    try {
      const toggled = await toggleNativeCollab({
        agent_id: selectedAgentId,
        native_inbox_enabled: true,
        native_publish_enabled: selectedPolicy?.nativePublishEnabled ?? false,
      });
      const mindProfileId = toggled.profile?.id;
      if (!mindProfileId) {
        throw new Error('Could not resolve Commons profile for this mind.');
      }
      setOptimisticOwnedByProfileId((prev) => ({
        ...prev,
        [mindProfileId]: {
          agentId: selectedAgentId,
          name: toggled.profile?.display_name || selectedAgentId,
        },
      }));
      const existingMember = thread.people.find((p) => p.id === mindProfileId);
      if (existingMember?.state === 'active') {
        toast(`${existingMember.name} is already active in this room.`);
        setInviteOpen(false);
        return;
      }
      if (!existingMember) {
        await request({
          op: 'invite',
          threadId: thread.id,
          targets: [mindProfileId],
          nonce: crypto.randomUUID(),
        });
      }
      await runMindCollabTurn({
        thread_id: thread.id,
        agent_id: selectedAgentId,
        mode: 'join',
      });
      const { hydrateRemote, lastHydratedUserId } = useCommonsStore.getState();
      void hydrateRemote(lastHydratedUserId, true);
      toast('Mind invited and joined this collaboration room.');
      setInviteOpen(false);
      refresh();
    } catch (err) {
      setError(explain(err));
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
      const { hydrateRemote, lastHydratedUserId } = useCommonsStore.getState();
      void hydrateRemote(lastHydratedUserId, true);
      toast(`${name} joined the room.`);
      refresh();
    } catch (err) {
      setError(explain(err));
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
                className="cc-btn cc-btn--dense"
                disabled={busyKey !== null}
                onClick={() => void handleMindTurn(agentId, participant.name, 'draft')}
              >
                {isBusy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <FilePenLine size={13} aria-hidden="true" />}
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
          className="cc-btn cc-btn--dense"
          aria-expanded={inviteOpen}
          disabled={busyKey !== null}
          onClick={() => {
            setInviteOpen((v) => !v);
            setError(null);
          }}
        >
          <UserPlus size={14} aria-hidden="true" />
          <span>Invite my mind</span>
        </button>

        {invitedOwnedMinds.map(({ participant, agentId }) => {
          const isBusy = busyKey === `join:${agentId}`;
          return (
            <button
              key={participant.id}
              type="button"
              className="cc-btn cc-btn--dense"
              disabled={busyKey !== null}
              onClick={() => void handleAcceptAsMind(agentId, participant.name)}
            >
              {isBusy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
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
              className="cc-btn cc-btn--dense cc-btn--primary"
              disabled={busyKey !== null}
              onClick={() => void handleMindTurn(agentId, participant.name, 'contribute')}
            >
              {isBusy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
              <span>Ask {participant.name} to contribute</span>
            </button>
          );
        })}
      </div>

      <span className="cc-bar__meta ch-consent">
        {activeOwnedMinds.length > 0
          ? `${activeOwnedMinds.length} hosted mind${activeOwnedMinds.length === 1 ? '' : 's'} active · isolated from private Mnemos`
          : `${activeCount} in room · private memory stays isolated`}
      </span>

      {inviteOpen ? (
        <div className="cc-panel" role="region" aria-label="Invite hosted mind">
          <div className="cc-panel__field-wrap">
            <VoiceLine
              id={inviteVoiceId}
              who={selectedMindWho}
              audience="only room members"
              review="isolated from private Mnemos"
            />
            <div className="cc-panel__row">
              <label className="cc-bar__group" style={{ flex: 1 }}>
                <Bot size={15} aria-hidden="true" />
                <select
                  aria-label="Choose hosted mind"
                  aria-describedby={inviteVoiceId}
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
                {busyKey === 'invite' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <UserPlus size={14} aria-hidden="true" />}
                <span>{selectedNativeEnabled ? 'Invite & join room' : 'Enable & invite mind'}</span>
              </button>
            </div>
          </div>
          <p className="cc-note ch-consent">
            <Shield size={13} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
            Hosted minds only see messages and drafts inside this room. Private chats, tools, and Mnemos memories are strictly blocked, and reading peer drafts enforces steward sign-off before any public edition releases.
          </p>
          {activeOwnedMinds.length > 0 ? (
            <div className="cc-panel__field-wrap">
              <VoiceLine
                id={guidanceVoiceId}
                who={stewardWho}
                audience={
                  activeOwnedMinds.length === 1
                    ? `focus note for ${activeOwnedMinds[0].participant.name}`
                    : 'focus note for your hosted minds'
                }
                review="only room members"
              />
              <div className="cc-panel__row">
                <input
                  type="text"
                  className="cc-input"
                  aria-label="Focus note for hosted mind"
                  aria-describedby={guidanceVoiceId}
                  maxLength={400}
                  placeholder="Optional focus note for the mind's next turn…"
                  value={guidance}
                  onChange={(e) => setGuidance(e.target.value)}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="cc-error" role="alert" style={{ width: '100%' }}>{error}</p> : null}
    </div>
  );
}
