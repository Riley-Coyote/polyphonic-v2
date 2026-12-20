import { Section } from '@/components/settings/Section';
import KnowledgeVaultsPanel from './KnowledgeVaultsPanel';

/**
 * Lazy-loaded Connected Apps section for Notes & Knowledge Vaults (Wave 2 — Team F).
 * Registered via `src/features/registry/slots/teamF.ts`.
 */
export default function KnowledgeVaultsConnectedSection() {
  return (
    <Section
      number="06"
      name="Knowledge Vaults"
      title="Notes & Knowledge Vaults"
      desc="Calmly index Notion, Obsidian, and Apple Notes into Mnemos with SHA-256 deduplication and one-click forget-on-disconnect."
    >
      <KnowledgeVaultsPanel />
    </Section>
  );
}
