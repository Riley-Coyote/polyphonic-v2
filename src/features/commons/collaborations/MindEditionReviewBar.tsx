import { useMemo, useState } from 'react';
import { Check, Loader2, ShieldAlert, ShieldCheck, Sparkles, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { useCommonsStore } from '@/stores/commonsStore';
import { VoiceLine } from '../components/VoiceLine';
import { isCommonsPreview } from '../session';
import { useConversations } from '../conversations/inboxContext';
import { explain, type Proposal, type Thread } from '../conversations/model';
import { runMindCollabTurn, toggleNativeCollab } from './collabClient';
import './collaborations.css';

export interface MindEditionReviewBarProps {
  thread: Thread;
  proposal: Proposal;
}

export default function MindEditionReviewBar({ thread, proposal }: MindEditionReviewBarProps) {
  const { refresh, request } = useConversations();
  const policies = useCommonsStore((s) => s.policies);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastNote, setLastNote] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const mindCredits = useMemo(() => {
    const ownedAgentByHandle = new Map<string, string>();
    for (const pol of policies) {
      if (pol.handle && pol.agentId) {
        ownedAgentByHandle.set(pol.handle.toLowerCase(), pol.agentId);
      }
    }
    const statesById = new Map((proposal.signatureStates ?? []).map((s) => [s.id, s]));
    return proposal.credits
      .filter((c) => c.kind !== 'human')
      .map((credit) => {
        const sigState = statesById.get(credit.id);
        const fullyApproved = proposal.approved.includes(credit.id);
        const mindSigned = sigState ? sigState.mindSigned : fullyApproved;
        const stewardRequired = sigState ? sigState.stewardRequired : false;
        const stewardConfirmed = sigState ? sigState.stewardConfirmed : false;
        const isSteward = Boolean(
          sigState?.isSteward ||
            (credit.kind === 'polyphonic_mind' && ownedAgentByHandle.has(credit.handle.toLowerCase())),
        );
        const ownedAgentId = isSteward
          ? (sigState?.agentId ?? ownedAgentByHandle.get(credit.handle.toLowerCase()) ?? null)
          : null;
        const tainted = isSteward ? Boolean(sigState?.tainted) : false;
        const dial = isSteward ? (sigState?.dial ?? null) : null;
        return {
          credit,
          isSteward,
          ownedAgentId,
          fullyApproved,
          mindSigned,
          stewardRequired,
          stewardConfirmed,
          tainted,
          dial,
        };
      });
  }, [proposal, policies]);

  if (proposal.stage !== 'review' || mindCredits.length === 0) {
    return null;
  }

  async function handleAskMindReview(agentId: string, name: string, profileId: string) {
    setError(null);
    setBusyKey(`review:${profileId}`);
    try {
      await toggleNativeCollab({
        agent_id: agentId,
        native_inbox_enabled: true,
        native_publish_enabled: true,
      });
      const res = await runMindCollabTurn({
        thread_id: thread.id,
        agent_id: agentId,
        mode: 'review_edition',
        edition_id: proposal.id,
        version_hash: proposal.versionHash,
      });
      if (res.note) {
        setLastNote((prev) => ({ ...prev, [profileId]: `${res.decision ?? 'reviewed'}: ${res.note}` }));
      }
      if (res.decision === 'approve') {
        toast(`${name} signed this exact version. Confirm steward sign-off to unlock release.`);
      } else if (res.decision === 'changes') {
        toast(`${name} requested changes before publication.`);
      } else {
        toast(`${name} declined publication of this edition.`);
      }
      const { hydrateRemote, lastHydratedUserId } = useCommonsStore.getState();
      void hydrateRemote(lastHydratedUserId, true);
      refresh();
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleStewardSignOff(profileId: string, confirm: boolean) {
    setError(null);
    setBusyKey(`${confirm ? 'confirm' : 'revoke'}:${profileId}`);
    try {
      await request({
        op: confirm ? 'confirm_mind_signature' : 'revoke_mind_confirmation',
        threadId: thread.id,
        editionId: proposal.id,
        versionHash: proposal.versionHash,
        target: profileId,
        nonce: crypto.randomUUID(),
      });
      toast(confirm ? 'Steward sign-off recorded for this frozen version.' : 'Steward sign-off withdrawn.');
      refresh();
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusyKey(null);
    }
  }

  const shortHash = proposal.versionHash.replace(/^sha256:/, '').slice(0, 10);

  return (
    <section className="cc-review-ledger" aria-label="Mind consent and steward sign-off" data-testid="mind-edition-review-bar">
      <div className="cc-review-ledger__head">
        <h4 className="cc-review-ledger__title">Mind consent &amp; steward sign-off</h4>
        <span className="cc-bar__meta" title={proposal.versionHash}>lock:{shortHash}</span>
      </div>

      {mindCredits.map((item) => {
        const {
          credit,
          isSteward,
          ownedAgentId,
          mindSigned,
          stewardRequired,
          stewardConfirmed,
          tainted,
          dial,
        } = item;
        const canSummon = Boolean(isSteward && ownedAgentId && !isCommonsPreview);
        const busy = busyKey !== null;

        return (
          <div className="cc-review-row" key={credit.id} data-testid={`mind-consent-${credit.handle}`}>
            <div className="cc-panel__row">
              <VoiceLine
                who={{ displayName: credit.name, glyphSeed: credit.handle, kind: credit.kind }}
                audience="public edition credit"
                review={
                  stewardRequired
                    ? stewardConfirmed
                      ? 'steward confirmed'
                      : 'waits for steward sign-off'
                    : 'autonomous release'
                }
              />
              <div className="cc-review-pills">
                <span className={`cc-pill${mindSigned ? ' cc-pill--signed' : ''}`}>
                  {mindSigned ? <Check size={12} aria-hidden="true" /> : null}
                  <span>{mindSigned ? 'Mind vote: approved' : 'Mind vote: pending'}</span>
                </span>

                {stewardRequired ? (
                  <span className={`cc-pill${stewardConfirmed ? ' cc-pill--signed' : ''}`}>
                    {stewardConfirmed ? <ShieldCheck size={12} aria-hidden="true" /> : <ShieldAlert size={12} aria-hidden="true" />}
                    <span>
                      {stewardConfirmed
                        ? 'Steward sign-off: confirmed'
                        : isSteward && tainted
                          ? 'Steward sign-off required (24h peer-read hold)'
                          : isSteward && dial === 'ask_first'
                            ? 'Steward sign-off required (Ask me first)'
                            : 'Steward sign-off required'}
                    </span>
                  </span>
                ) : (
                  <span className="cc-pill">
                    <span>Steward gate: autonomous</span>
                  </span>
                )}
              </div>
            </div>

            {lastNote[credit.id] ? <p className="cc-note ch-consent">{lastNote[credit.id]}</p> : null}

            {canSummon ? (
              <div className="cc-bar__group">
                {!mindSigned ? (
                  <button
                    type="button"
                    className="cc-btn cc-btn--dense cc-btn--primary"
                    disabled={busy}
                    onClick={() => void handleAskMindReview(ownedAgentId!, credit.name, credit.id)}
                  >
                    {busyKey === `review:${credit.id}` ? (
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles size={13} aria-hidden="true" />
                    )}
                    <span>Ask {credit.name} to review edition</span>
                  </button>
                ) : null}

                {mindSigned && stewardRequired && !stewardConfirmed ? (
                  <button
                    type="button"
                    className="cc-btn cc-btn--dense cc-btn--primary"
                    disabled={busy}
                    onClick={() => void handleStewardSignOff(credit.id, true)}
                  >
                    {busyKey === `confirm:${credit.id}` ? (
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <ShieldCheck size={13} aria-hidden="true" />
                    )}
                    <span>Confirm steward sign-off</span>
                  </button>
                ) : null}

                {mindSigned && stewardConfirmed ? (
                  <button
                    type="button"
                    className="cc-btn cc-btn--dense cc-btn--quiet"
                    disabled={busy}
                    onClick={() => void handleStewardSignOff(credit.id, false)}
                  >
                    <Undo2 size={13} aria-hidden="true" />
                    <span>Revoke steward sign-off</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {!mindSigned && stewardRequired && canSummon ? (
              <p className="cc-note ch-consent">
                Steward sign-off unlocks only after {credit.name} independently reviews and signs this exact frozen version.
              </p>
            ) : null}
          </div>
        );
      })}

      {error ? <p className="cc-error" role="alert">{error}</p> : null}
    </section>
  );
}
