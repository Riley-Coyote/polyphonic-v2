import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeGroupReplyMode, resolveEffectiveReplyMode } from '@/lib/groupRooms';

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('group rooms credits, reply modes, and reliability contract', () => {
  const migration = readRepoFile('supabase/migrations/20261224040000_group_rooms_credits_and_reply_modes.sql');
  const creditRuntime = readRepoFile('supabase/functions/_shared/credit-runtime.ts');
  const groupRoomsShared = readRepoFile('supabase/functions/_shared/group-rooms.ts');
  const agentRequest = readRepoFile('supabase/functions/group-agent-request/index.ts');
  const messageSend = readRepoFile('supabase/functions/group-message-send/index.ts');
  const roomCreate = readRepoFile('supabase/functions/group-room-create/index.ts');
  const memberUpdate = readRepoFile('supabase/functions/group-room-member-update/index.ts');
  const collabTurn = readRepoFile('supabase/functions/commons-collab-turn/index.ts');
  const storeSource = readRepoFile('src/stores/groupRoomStore.ts');
  const loginPage = readRepoFile('src/pages/LoginPage.tsx');
  const signupPage = readRepoFile('src/pages/SignupPage.tsx');

  it('resolves room reply modes cleanly for solo vs multi-human rooms', () => {
    expect(normalizeGroupReplyMode('natural')).toBe('natural');
    expect(normalizeGroupReplyMode('roundtable')).toBe('roundtable');
    expect(normalizeGroupReplyMode('mentions')).toBe('mentions');
    expect(normalizeGroupReplyMode('auto')).toBe('auto');
    expect(normalizeGroupReplyMode('unknown')).toBe('auto');

    // Auto mode: solo room -> natural, multi-human room -> mentions only
    expect(resolveEffectiveReplyMode('auto', 1)).toBe('natural');
    expect(resolveEffectiveReplyMode('auto', 2)).toBe('mentions');
    expect(resolveEffectiveReplyMode(undefined, 1)).toBe('natural');
    expect(resolveEffectiveReplyMode(undefined, 3)).toBe('mentions');

    // Explicit user override always wins regardless of human count
    expect(resolveEffectiveReplyMode('natural', 3)).toBe('natural');
    expect(resolveEffectiveReplyMode('roundtable', 2)).toBe('roundtable');
    expect(resolveEffectiveReplyMode('mentions', 1)).toBe('mentions');
  });

  it('adds reply_mode, realtime group_rooms publication, updated_at bump trigger, and service-only credit RPCs', () => {
    expect(migration).toContain("add column if not exists reply_mode text not null default 'auto'");
    expect(migration).toContain("check (reply_mode in ('auto', 'natural', 'roundtable', 'mentions'))");
    expect(migration).toMatch(/alter publication supabase_realtime add table public\.group_rooms/i);
    expect(migration).toContain('create trigger group_messages_bump_room_updated_at');
    expect(migration).toContain('create or replace function public.billing_check_user_credits');
    expect(migration).toContain('create or replace function public.billing_debit_user_credits');
    expect(migration).toContain('revoke execute on function public.billing_check_user_credits(uuid, text, integer) from public, anon, authenticated');
    expect(migration).toContain('grant execute on function public.billing_check_user_credits(uuid, text, integer) to service_role');
    expect(migration).toContain('revoke execute on function public.billing_debit_user_credits(uuid, text, text, integer, jsonb) from public, anon, authenticated');
    expect(migration).toContain('grant execute on function public.billing_debit_user_credits(uuid, text, text, integer, jsonb) to service_role');
  });

  it('rejects anonymous sessions in group rooms and supports BYOK + Polyphonic account credits safely', () => {
    expect(groupRoomsShared).toContain('isAnonymousAuthUser(data.user)');
    expect(creditRuntime).toContain('decrypt_user_api_key');
    expect(creditRuntime).toContain('isAnonymousAuthUser(ownerAuth.user)');
    expect(creditRuntime).toContain('billing_check_user_credits');
    expect(creditRuntime).toContain('billing_debit_user_credits');
    expect(agentRequest).toContain('resolveOwnerInferenceBackend');
    expect(agentRequest).toContain('chargeOwnerCredits');
    expect(agentRequest).toContain('normalizeModelId');
    expect(collabTurn).toContain('resolveOwnerInferenceBackend');
    expect(collabTurn).toContain('chargeOwnerCredits');
  });

  it('allows retrying failed jobs while keeping running and complete jobs deduplicated', () => {
    expect(agentRequest).toContain('if (existingJob && ["running", "complete"].includes(existingJob.status))');
    expect(agentRequest).not.toContain('["running", "complete", "failed"].includes(existingJob.status)');
    expect(storeSource).toContain('retryAgentJob:');
    expect(storeSource).toContain('retry: true');
  });

  it('wires natural/roundtable/mentions reply modes on send, create, and update', () => {
    expect(messageSend).toContain('effective_reply_mode');
    expect(messageSend).toContain('effectiveReplyMode === "natural"');
    expect(messageSend).toContain('effectiveReplyMode === "roundtable"');
    expect(roomCreate).toContain('reply_mode: replyMode');
    expect(roomCreate).toContain('mention_policy: "members"');
    expect(memberUpdate).toContain('if (action === "set_reply_mode")');
  });

  it('preserves ?next= invite redirects between login and signup', () => {
    expect(loginPage).toContain('`/auth/signup?next=${encodeURIComponent(nextPath)}`');
    expect(signupPage).toContain('`/auth/login?next=${encodeURIComponent(nextPath)}`');
  });
});
