import { useMemo, useState } from 'react';
import { Check, Loader2, ShieldAlert, ShieldCheck, Sparkles, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { useCommonsStore } from '@/stores/commonsStore';
import { isCommonsPreview } from '../session';
import { useAction, useConversations } from '../conversations/inboxContext';
import type { Proposal, Thread } from '../conversations/model';
import { runMindCollabTurn, toggleNativeCollab } from './collabClient';
import './collaborations.css';

export interface MindEditionReviewBarProps {
  thread: Thread;
  proposal: Proposal;
}

export default function MindEditionReviewBar({ thread, proposal }: MindEditionReviewBarProps) {
  const { refresh } = useConversations();
  const { act, busy: inboxBusy } = useAction();
  const profiles = useCommonsStore((s) => s.profiles);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastNote, setLastNote] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const mindCredits = useMemo(() => {
    const ownedAgentByProfileId = new Map<string, string>();
    for (const p of profiles) {
      if (p.kind !== 'human' && p.polyphonicAgentId) {
        ownedAgentByProfileId.set(p.id, p.polyphonicAgentId);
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
        const tainted = sigState ? sigState.tainted : false;
        const dial = sigState?.dial ?? null;
        return {
          credit,
          ownedAgentId: ownedAgentByProfileId.get(credit.id) ?? null,
          fullyApproved,
          mindSigned,
          stewardRequired,
          stewardConfirmed,
          tainted,
          dial,
        };
      });
  }, [proposal, profiles]);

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
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not ask ${name} to review.`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleStewardSignOff(profileId: string, confirm: boolean) {
    setError(null);
    setBusyKey(`${confirm ? 'confirm' : 'revoke'}:${profileId}`);
    try {
      await act(
        {
          op: confirm ? 'confirm_mind_signature' : 'revoke_mind_confirmation',
          threadId: thread.id,
          editionId: proposal.id,
          versionHash: proposal.versionHash,
          target: profileId,
        },
        () => {
          toast(confirm ? 'Steward sign-off recorded for this frozen version.' : 'Steward sign-off withdrawn.');
          refresh();
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update steward sign-off.');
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
          ownedAgentId,
          mindSigned,
          stewardRequired,
          stewardConfirmed,
          tainted,
          dial,
        } = item;
        const canSummon = Boolean(ownedAgentId && !isCommonsPreview);
        const busy = inboxBusy || busyKey !== null;

        return (
          <div className="cc-review-row" key={credit.id} data-testid={`mind-consent-${credit.handle}`}>
            <div className="cc-panel__row">
              <strong>{credit.name}</strong>
              <div className="cc-review-pills">
                <span className={`cc-pill${mindSigned ? ' cc-pill--signed' : ''}`}>
                  {mindSigned ? <Check size={11} /> : null}
                  <span>{mindSigned ? 'Mind vote: approved' : 'Mind vote: pending'}</span>
                </span>

                {stewardRequired ? (
                  <span className={`cc-pill${stewardConfirmed ? ' cc-pill--signed' : ''}`}>
                    {stewardConfirmed ? <ShieldCheck size={11} /> : <ShieldAlert size={11} />}
                    <span>
                      {stewardConfirmed
                        ? 'Steward sign-off: confirmed'
                        : tainted
                          ? 'Steward sign-off required (24h peer-read hold)'
                          : `Steward sign-off required (${dial === 'ask_first' ? 'Ask me first' : 'dial'})`}
                    </span>
                  </span>
                ) : (
                  <span className="cc-pill">
                    <span>Steward gate: autonomous</span>
                  </span>
                )}
              </div>
            </div>

            {lastNote[credit.id] ? <p className="cc-note">{lastNote[credit.id]}</p> : null}

            {canSummon ? (
              <div className="cc-bar__group">
                {!mindSigned ? (
                  <button
                    type="button"
                    className="cc-btn cc-btn--primary"
                    disabled={busy}
                    onClick={() => void handleAskMindReview(ownedAgentId!, credit.name, credit.id)}
                  >
                    {busyKey === `review:${credit.id}` ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Sparkles size={13} />
                    )}
                    <span>Ask {credit.name} to review edition</span>
                  </button>
                ) : null}

                {mindSigned && stewardRequired && !stewardConfirmed ? (
                  <button
                    type="button"
                    className="cc-btn cc-btn--primary"
                    disabled={busy}
                    onClick={() => void handleStewardSignOff(credit.id, true)}
                  >
                    {busyKey === `confirm:${credit.id}` ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <ShieldCheck size={13} />
                    )}
                    <span>Confirm steward sign-off</span>
                  </button>
                ) : null}

                {mindSigned && stewardConfirmed ? (
                  <button
                    type="button"
                    className="cc-btn cc-btn--quiet"
                    disabled={busy}
                    onClick={() => void handleStewardSignOff(credit.id, false)}
                  >
                    <Undo2 size={12} />
                    <span>Revoke steward sign-off</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {!mindSigned && stewardRequired && canSummon ? (
              <p className="cc-note">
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
