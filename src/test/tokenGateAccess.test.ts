import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('retired token gate', () => {
  it('does not gate routes or custom-agent creation behind the legacy $50 wallet gate', () => {
    const app = readRepoFile('src/App.tsx');
    const helper = readRepoFile('supabase/functions/_shared/custom-agent-entitlements.ts');
    const agents = readRepoFile('src/pages/settings/AgentsList.tsx');
    const roster = readRepoFile('src/pages/AgentsRosterView.tsx');
    const help = readRepoFile('src/pages/settings/HelpGuide.tsx');

    expect(app).not.toContain('import AuthGate');
    expect(app).not.toContain('<AuthGate>');
    expect(app).toContain('return <>{children}</>');
    expect(helper).not.toContain('token_gate_verifications');
    expect(helper).not.toContain('requires_token_gate: true');
    expect(agents).not.toContain('Unlock more');
    expect(agents).not.toContain('/access');
    expect(roster).not.toContain('Unlock more');
    expect(roster).not.toContain('/access');
    expect(help).not.toContain('$MNEMOS access');
  });
});
