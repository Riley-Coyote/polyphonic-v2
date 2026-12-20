import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import DailyRhythmPanel from './DailyRhythmPanel';
import '@/styles/shell-secondary.css';

/**
 * Lazy-loaded Settings -> Daily Rhythm page (`/settings/rhythm`).
 * Registered via `src/features/registry/slots/teamF.ts`.
 */
export default function DailyRhythmSettingsPage() {
  const time = useClock();
  const activeAgentName = useAgentScopeStore(
    (s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'luca',
  );

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> {activeAgentName.toLowerCase()}
            </span>
            <span>
              settings · <span className="v">daily rhythm</span>
            </span>
          </>
        ),
        right: <span>{time}</span>,
      }}
    >
      <div className="poly-sec">
        <div className="set-body">
          <DailyRhythmPanel />
        </div>
      </div>
    </SettingsPage>
  );
}
