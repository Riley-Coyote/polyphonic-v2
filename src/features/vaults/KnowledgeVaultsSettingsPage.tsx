import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import KnowledgeVaultsPanel from './KnowledgeVaultsPanel';
import '@/styles/shell-secondary.css';

/**
 * Lazy-loaded Settings -> Knowledge Vaults page (`/settings/vaults`).
 * Registered via `src/features/registry/slots/teamF.ts`.
 */
export default function KnowledgeVaultsSettingsPage() {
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
              settings · <span className="v">knowledge vaults</span>
            </span>
          </>
        ),
        right: <span>{time}</span>,
      }}
    >
      <div className="poly-sec">
        <div className="set-body">
          <KnowledgeVaultsPanel />
        </div>
      </div>
    </SettingsPage>
  );
}
