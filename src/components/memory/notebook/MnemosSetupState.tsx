import type { MacStatus } from '@/lib/mnemosMacBridge';
import { possessive, whenWords } from '@/lib/mnemos';

export interface MnemosSetupStateProps {
  agentName: string;
  variant: 'mac-offline' | 'mac-unpaired' | 'empty';
  macStatus?: MacStatus | null;
  onOpenSettings?: () => void;
  onOpenImports?: () => void;
  onRefresh?: () => void;
}

/**
 * Calm, monochrome guided state when Mac memory is disconnected/unpaired
 * or when a mind has no memories stored yet. Zero spinners, zero accent rails.
 */
export function MnemosSetupState({
  agentName,
  variant,
  macStatus,
  onOpenSettings,
  onOpenImports,
  onRefresh,
}: MnemosSetupStateProps) {
  if (variant === 'mac-unpaired') {
    return (
      <section className="poly-mnemos-setup" data-testid="mnemos-setup-unpaired">
        <span className="poly-mnemos-mark">MNEMOS</span>
        <h2 className="poly-mnemos-setup-title">
          {possessive(agentName)} memory is set to My Mac
        </h2>
        <p className="poly-mnemos-setup-body">
          No Mac is paired with this account yet. Open Settings to request a
          one-time pairing code, then run it on your Mac with{' '}
          <code style={{ fontFamily: 'var(--mn-mono)', fontSize: '0.82em' }}>
            mnemos link
          </code>
          . Nothing on your computer is exposed to the internet.
        </p>
        <div className="poly-mnemos-acts" style={{ marginTop: 4 }}>
          {onOpenSettings ? (
            <button
              type="button"
              className="poly-mnemos-btn poly-mnemos-btn--main"
              onClick={onOpenSettings}
            >
              Open Settings
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  if (variant === 'mac-offline') {
    const lastSeenAt =
      macStatus && 'lastSeenAt' in macStatus ? macStatus.lastSeenAt : null;
    const seen = lastSeenAt ? whenWords(lastSeenAt) : null;
    return (
      <section className="poly-mnemos-setup" data-testid="mnemos-setup-offline">
        <span className="poly-mnemos-mark">MNEMOS</span>
        <h2 className="poly-mnemos-setup-title">Your Mac is unreachable</h2>
        <p className="poly-mnemos-setup-body">
          {possessive(agentName)} memory lives on your Mac and the bridge isn&rsquo;t
          answering right now{seen ? ` (last seen ${seen})` : ''}. Wake your Mac
          or check that Mnemos is running there, then read again.
        </p>
        <div className="poly-mnemos-acts" style={{ marginTop: 4 }}>
          {onRefresh ? (
            <button
              type="button"
              className="poly-mnemos-btn poly-mnemos-btn--main"
              onClick={onRefresh}
            >
              Read again
            </button>
          ) : null}
          {onOpenSettings ? (
            <button
              type="button"
              className="poly-mnemos-btn"
              onClick={onOpenSettings}
            >
              Storage settings
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section className="poly-mnemos-setup" data-testid="mnemos-setup-empty">
      <span className="poly-mnemos-mark">MNEMOS</span>
      <h2 className="poly-mnemos-setup-title">Nothing kept yet</h2>
      <p className="poly-mnemos-setup-body">
        As {agentName} talks with you, learns what matters, and writes in their
        journal, their memories, links, and beliefs gather here. You can also bring
        in past conversations to give them a head start.
      </p>
      <div className="poly-mnemos-acts" style={{ marginTop: 4 }}>
        {onOpenImports ? (
          <button
            type="button"
            className="poly-mnemos-btn poly-mnemos-btn--main"
            onClick={onOpenImports}
          >
            Import conversations
          </button>
        ) : null}
        {onOpenSettings ? (
          <button
            type="button"
            className="poly-mnemos-btn"
            onClick={onOpenSettings}
          >
            Settings
          </button>
        ) : null}
      </div>
    </section>
  );
}

export default MnemosSetupState;
