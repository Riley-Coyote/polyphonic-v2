import { Section } from '@/components/settings/Section';
import DailyRhythmPanel from './DailyRhythmPanel';

/**
 * Lazy-loaded Connected Apps section for Daily Rhythm & Follow-Through (Wave 2 — Team F).
 * Registered via `src/features/registry/slots/teamF.ts`.
 */
export default function DailyRhythmConnectedSection() {
  return (
    <Section
      number="07"
      name="Daily Rhythm"
      title="Daily Rhythm & Follow-Through"
      desc="Read-only calendar, inbox, and task context with version-locked draft-first actions for Google, Microsoft, Linear, Todoist, and Apple."
    >
      <DailyRhythmPanel />
    </Section>
  );
}
