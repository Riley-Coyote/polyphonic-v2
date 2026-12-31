import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('selected security warning fixes', () => {
  it('room files follow current room membership, even for the uploader', () => {
    const src = read('supabase/functions/_shared/attachments.ts');
    expect(src).toContain('typeof row.room_id === "string" ? memberRoomIds.has(row.room_id) : row.user_id === userId');
    expect(src).not.toContain('row.user_id === userId || (typeof row.room_id');
  });

  it('custom agent creation keeps post-create entitlement hook wired with legacy token gate retired', () => {
    const shared = read('supabase/functions/_shared/custom-agent-entitlements.ts');
    expect(shared).toContain('export async function enforceCustomAgentLimitAfterCreate');
    for (const fn of ['agent-config-save', 'agent-forge']) {
      const src = read(`supabase/functions/${fn}/index.ts`);
      expect(src).toMatch(/await enforceCustomAgentLimitAfterCreate\(admin, userId, /);
    }
  });

  it('direct callers cannot send instruction roles or system text to the tool planner', () => {
    const src = read('supabase/functions/anima-tool-execute/index.ts');
    expect(src).toContain('new Set(["user", "assistant", "tool"])');
    expect(src).toContain('const isServiceRole = await isValidServiceRoleBearer(authHeader);');
    expect(src).toContain('const trustedInternalCaller = isServiceRole;');
    expect(src).not.toContain("Additional context about the user's preferences");
  });

  it('peer consultations keep the question and context out of the instructions', () => {
    const src = read('supabase/functions/agent-consult/index.ts');
    expect(src).toMatch(/question: "",\s*conversationContext: "",/);
    expect(src).not.toContain('`${question}${attachmentBundle.promptContext}`');
  });

  it('Moltbook refuses guest sessions and non-slug community names', () => {
    const src = read('supabase/functions/anima-social-moltbook/index.ts');
    expect(src).toContain('claimsData.claims.is_anonymous === true');
    expect(src).toContain('/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/');
  });
});
