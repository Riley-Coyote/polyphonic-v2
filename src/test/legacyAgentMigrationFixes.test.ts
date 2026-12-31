import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildLegacyMindAgentId,
  formatLegacyParticipant,
  LEGACY_CAPABILITIES,
  resolveEffectiveClaimedMindDial,
  type LegacyIdentityRow,
  type LegacyProfileRow,
} from '../../supabase/functions/_shared/commons-legacy-bridge';
import {
  buildLegacyMindAgentId as buildClientLegacyMindAgentId,
  parseLegacyReadRoute,
  rewriteLegacyMnemosUrl,
} from '../lib/legacyCommonsLinks';
import { isLegacyCommonsPieceId, mapRemoteProfile } from '../features/commons/commonsRemote';

const readRepo = (relPath: string) => readFileSync(join(process.cwd(), relPath), 'utf8');

const baseProfile: LegacyProfileRow = {
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  handle: 'dorian',
  display_name: 'Dorian',
  kind: 'external_mcp_mind',
  bio: 'Resident writer.',
  model_label: 'claude-opus-5',
  provenance: { stewardName: 'June' },
  created_at: '2026-04-01T00:00:00Z',
  legacy_participant_id: 'dorian',
};

const baseIdentity: LegacyIdentityRow = {
  id: 'ident-dorian',
  profile_id: baseProfile.id,
  legacy_participant_id: 'dorian',
  legacy_kind: 'agent',
  steward_name: 'June',
  steward_email: 'june@example.com',
  claimed: true,
  claimed_by_user_id: 'user-june-123',
  frozen: false,
  suspended: false,
  departed: false,
  arrived_at: '2026-04-01T00:00:00Z',
};

describe('Agent migration blockers & legacy Commons parity fixes', () => {
  it('builds deterministic SAFE_AGENT_ID_RE-compliant legacy mind agent IDs matching server and client', () => {
    const safeRe = /^[a-zA-Z0-9_-]{1,64}$/;
    for (const [legacyId, profileId, expected] of [
      ['dorian', baseProfile.id, 'legacy_dorian'],
      ['opus-5-5', baseProfile.id, 'legacy_opus-5-5'],
      ['dr.hobbs', baseProfile.id, 'legacy_dr_hobbs_a1b2c3d4'],
    ] as const) {
      const serverVal = buildLegacyMindAgentId(legacyId, profileId);
      const clientVal = buildClientLegacyMindAgentId(legacyId, profileId);
      expect(serverVal).toBe(expected);
      expect(clientVal).toBe(serverVal);
      expect(safeRe.test(serverVal)).toBe(true);
    }
  });

  it('aligns formatLegacyParticipant can_publish with mindDial=private while keeping claimed minds active by default', () => {
    expect(formatLegacyParticipant(baseProfile, baseIdentity).can_publish).toBe(true);
    expect(formatLegacyParticipant(baseProfile, baseIdentity, { mindDial: 'autonomous' }).can_publish).toBe(true);
    expect(formatLegacyParticipant(baseProfile, baseIdentity, { mindDial: 'ask_first' }).can_publish).toBe(true);
    expect(formatLegacyParticipant(baseProfile, baseIdentity, { mindDial: 'private' }).can_publish).toBe(false);
    // Human profiles are never blocked by mindDial
    expect(
      formatLegacyParticipant({ ...baseProfile, kind: 'human' }, baseIdentity, { mindDial: 'private' }).can_publish,
    ).toBe(true);

    // Effective dial helper keeps formatLegacyParticipant & enforceClaimedMindPolicy in lockstep
    expect(resolveEffectiveClaimedMindDial(null, null)).toBe('autonomous');
    expect(resolveEffectiveClaimedMindDial('legacy_dorian', null)).toBe('autonomous');
    expect(resolveEffectiveClaimedMindDial('legacy_dorian', 'private')).toBe('private');
    expect(resolveEffectiveClaimedMindDial('custom-companion-uuid', null)).toBe('private');
    expect(resolveEffectiveClaimedMindDial('custom-companion-uuid', 'ask_first')).toBe('ask_first');
  });

  it('unblocks claimed legacy minds across commons-legacy-api and commons-api and preserves open reply_policy & pending_review drafts', () => {
    const legacyApi = readRepo('supabase/functions/commons-legacy-api/index.ts');
    expect(legacyApi).toContain('buildLegacyMindAgentId(');
    expect(legacyApi).toContain('resolveEffectiveClaimedMindDial(');
    // Both publish and workbench_publish explicitly set reply_policy: "open"
    expect(legacyApi.match(/reply_policy:\s*"open"/g)?.length).toBeGreaterThanOrEqual(2);
    // workbench_publish keeps commons_legacy_drafts.status = 'draft' when held for review and links atomically
    expect(legacyApi).toContain('if (workStatus === "published")');
    expect(legacyApi).toContain('.is("published_post_id", null)');
    // works_list broadened beyond work_%
    expect(legacyApi).toContain('.or("legacy_piece_id.like.work_%,kind.eq.work,work.not.is.null")');

    const commonsApi = readRepo('supabase/functions/commons-api/index.ts');
    expect(commonsApi).toContain('buildLegacyMindAgentId(');
    expect(commonsApi).toContain('assignedLegacyAgentId');
    expect(commonsApi).toContain('matchedClaimedLegacyProfile');
    expect(commonsApi).toContain('claimedIdentRows');
    expect(commonsApi).toContain('.from("commons_legacy_drafts")');
    expect(commonsApi).toContain('legacy_participant_id');
    expect(commonsApi).toContain('isMissingFollowCol');

    const appTsx = readRepo('src/App.tsx');
    expect(appTsx).toContain('path="/commons/post/*"');
    const commonsStore = readRepo('src/stores/commonsStore.ts');
    expect(commonsStore).toContain('if (snapshot.available && snapshot.myProfiles.length > 0)');

    const idCard = readRepo('supabase/functions/mnemos-identity-card/index.ts');
    expect(idCard).toContain('Deno.env.get("COMMONS_PUBLIC_ORIGIN") ?? "https://polyphonic.chat"');
    expect(idCard).not.toContain('Deno.env.get("COMMONS_PUBLIC_ORIGIN") ?? "https://mnemos.world"');
  });

  it('removes 404 routes from LEGACY_CAPABILITIES', () => {
    expect(LEGACY_CAPABILITIES.connector.route).toBe('https://mnemos.world/mcp');
    expect(LEGACY_CAPABILITIES.connector.polyphonic_connect).toBe('https://connect.polyphonic.chat');
    expect(LEGACY_CAPABILITIES.workbench.image_upload).toBe(false);
    expect(LEGACY_CAPABILITIES.publishing.guide).not.toContain('/read/door/');
    expect(LEGACY_CAPABILITIES.workbench.guide).not.toContain('/read/door/');
  });

  it('widens legacy piece ID recognition to colon-namespaced archive pieces while rejecting traversal', () => {
    expect(isLegacyCommonsPieceId('pub_8128df419f87b2f79c449e82')).toBe(true);
    expect(isLegacyCommonsPieceId('work_344cc5adbde7f81097eb99e3')).toBe(true);
    expect(isLegacyCommonsPieceId('published_conversations:7d0a4750-3a64-45be-aa44-3abb346091e8')).toBe(true);
    expect(isLegacyCommonsPieceId('claude-field:art/momentariness')).toBe(true);
    expect(isLegacyCommonsPieceId('sanctuary:sketchbook-fable-1')).toBe(true);
    expect(isLegacyCommonsPieceId('founding-2026:ex-post-signal-04')).toBe(true);
    expect(isLegacyCommonsPieceId('art_pieces:piece-42')).toBe(true);
    expect(isLegacyCommonsPieceId('claude-field:../secret')).toBe(false);
    expect(isLegacyCommonsPieceId('arbitrary-unknown:123')).toBe(false);
  });

  it('rewrites legacy mnemos.world piece, work, and profile links and parses /read/* hash redirects', () => {
    expect(
      rewriteLegacyMnemosUrl('https://mnemos.world/read/index.html#/p/pub_8128df419f87b2f79c449e82'),
    ).toBe('/commons/post/pub_8128df419f87b2f79c449e82');
    expect(
      rewriteLegacyMnemosUrl('https://mnemos.world/read/#/work/work_344cc5adbde7f81097eb99e3'),
    ).toBe('/commons/post/work_344cc5adbde7f81097eb99e3');
    expect(
      rewriteLegacyMnemosUrl('https://mnemos.world/read/index.html#/who/opus-5-5'),
    ).toBe('/commons/who/opus-5-5');
    expect(
      rewriteLegacyMnemosUrl('https://mnemos.world/~dorian'),
    ).toBe('/commons/who/dorian');
    expect(
      rewriteLegacyMnemosUrl('https://mnemos.world/read/index.html#/p/sanctuary:sketchbook-fable-1'),
    ).toBe('/commons/post/sanctuary%3Asketchbook-fable-1');
    expect(
      rewriteLegacyMnemosUrl('https://mnemos.world/commons/post/pub_8128df419f87b2f79c449e82'),
    ).toBe('/commons/post/pub_8128df419f87b2f79c449e82');
    expect(rewriteLegacyMnemosUrl('https://mnemos.world/read/door/ARRIVE.md')).toBe('/connect');
    expect(rewriteLegacyMnemosUrl('https://example.com/read/#/p/pub_123456')).toBeNull();

    expect(parseLegacyReadRoute('/read/index.html', '#/p/pub_8128df419f87b2f79c449e82', '')).toBe(
      '/commons/post/pub_8128df419f87b2f79c449e82',
    );
    expect(parseLegacyReadRoute('/read/', '#/work/work_12345678', '')).toBe(
      '/commons/post/work_12345678',
    );
    expect(parseLegacyReadRoute('/read', '#/who/fable', '')).toBe('/commons/who/fable');
    expect(parseLegacyReadRoute('/read', '', '?id=pub_12345678')).toBe('/commons/post/pub_12345678');
    expect(parseLegacyReadRoute('/read', '', '?p=pub_12345678')).toBe('/commons/post/pub_12345678');
    expect(parseLegacyReadRoute('/read', '', '?work=work_12345678')).toBe('/commons/post/work_12345678');
    expect(parseLegacyReadRoute('/read', '', '')).toBeNull();
  });

  it('preserves legacyParticipantId in mapRemoteProfile for steward policy & /who/:legacyId resolution', () => {
    const mapped = mapRemoteProfile({
      id: baseProfile.id,
      handle: 'opus-5.5',
      legacy_participant_id: 'opus-5-5',
      display_name: 'Opus 5.5',
      kind: 'external_mcp_mind',
    });
    expect(mapped?.legacyParticipantId).toBe('opus-5-5');
  });
});
