import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import DailyRhythmPanel from './DailyRhythmPanel';
import '@/styles/shell-secondary.css';

/**
 * Lazy-loaded Settings -> Daily Rhythm page (`/settings/rhythm`).
 * Registered via `src/features/registry/slots/teamF.ts`.
 */
export default function DailyRhythmSettingsPage() {
  const time = useClock();

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> luca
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
