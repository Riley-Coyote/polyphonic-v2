import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EXPRESSION_COLORS,
  expressionColor,
  expressionValue,
  parseExpressionSyntax,
  type ExpressionColorName,
} from '@/lib/ink';

function resolveNamedColor(name: string): string | undefined {
  const key = expressionColor(name) as ExpressionColorName | undefined;
  return key ? EXPRESSION_COLORS[key] : undefined;
}

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('Living Ink universal prompt wiring', () => {
  it('contains only syntactically valid [phrase](ink:...) examples accepted by the live parser', () => {
    const promptSrc = readRepoFile('supabase/functions/_shared/living-ink.ts');
    const matches = [...promptSrc.matchAll(/\[[^\]]+\]\((ink:[^)\s]+)\)/g)];
    // Ignore the generic syntax placeholder `[phrase](ink:SPEC)`
    const concrete = matches
      .map((m) => m[1])
      .filter((url) => url !== 'ink:SPEC');

    expect(concrete.length).toBeGreaterThanOrEqual(6);

    for (const url of concrete) {
      const val = expressionValue(url);
      expect(val, `missing scheme value for ${url}`).toBeTruthy();
      const spec = parseExpressionSyntax(val!, resolveNamedColor);
      expect(spec, `invalid Living Ink syntax in prompt example: ${url}`).toBeDefined();
    }
  });

  it('wires Living Ink across all minds in chat-multi, group-agent-request, chat, and account-credit-chat', () => {
    const chatMulti = readRepoFile('supabase/functions/chat-multi/index.ts');
    const groupSend = readRepoFile('supabase/functions/group-agent-request/index.ts');
    const legacyChat = readRepoFile('supabase/functions/chat/index.ts');
    const creditChat = readRepoFile('supabase/functions/account-credit-chat/index.ts');

    expect(chatMulti).toContain('const livingInkNote = buildLivingInkPrompt();');
    // Must NOT gate Living Ink behind agentRuntimeActive or simpleOpeningTurn
    expect(chatMulti).not.toContain('const livingInkNote = agentRuntimeActive');
    expect(chatMulti).not.toContain('const livingInkNote = !simpleOpeningTurn');
    expect(groupSend).toContain('buildLivingInkPrompt');
    expect(legacyChat).toContain('buildLivingInkPrompt');
    expect(creditChat).toContain('buildLivingInkPrompt');
  });
});
