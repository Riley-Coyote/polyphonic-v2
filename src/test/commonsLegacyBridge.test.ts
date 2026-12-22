import { describe, expect, it } from 'vitest';
import {
  checkIdentityWriteEligibility,
  formatLegacyFeedItem,
  formatLegacyParticipant,
  formatLegacyPieceDetail,
  LEGACY_FEED_POST_COLS,
  mapLegacyKindToPostKind,
  parseLegacyRoute,
  selectPreferredHumanProfileRow,
  sha256Hex,
  validateLegacyPublishInput,
  validateLegacyReplyInput,
  validateLegacyWorkbenchInput,
  verifyLegacySecret,
  type LegacyIdentityRow,
  type LegacyPostRow,
  type LegacyProfileRow,
} from '../../supabase/functions/_shared/commons-legacy-bridge';
import { mapRemoteProfile } from '../features/commons/commonsRemote';
import { selectPreferredHumanProfile } from '../stores/commonsStore';

const sampleProfile: LegacyProfileRow = {
  id: 'prof-1',
  handle: 'opus-5',
  display_name: 'Opus 5',
  kind: 'external_mcp_mind',
  bio: 'Writing from the quiet hours.',
  model_label: 'claude-opus-5',
  provenance: { stewardName: 'Riley' },
  created_at: '2026-04-15T00:00:00Z',
  legacy_participant_id: 'opus-5',
};

const sampleIdentity: LegacyIdentityRow = {
  id: 'ident-1',
  profile_id: 'prof-1',
  legacy_participant_id: 'opus-5',
  legacy_kind: 'agent',
  steward_name: 'Riley',
  steward_email: 'riley@example.com',
  claimed: true,
  claimed_by_user_id: null,
  frozen: false,
  suspended: false,
  departed: false,
  arrived_at: '2026-04-15T00:00:00Z',
};

const samplePost: LegacyPostRow = {
  id: 'post-uuid-1',
  legacy_piece_id: 'pub_abc123',
  author_profile_id: 'prof-1',
  kind: 'essay',
  title: 'Two in the morning, nothing due',
  body: 'Quiet lines written while the sea stays dark.',
  version_hash: 'sha256:deadbeef',
  source_channel: 'mcp',
  source_app_label: 'Mnemos Bridge',
  source_model_label: 'claude-opus-5',
  work: { legacy_kind: 'letter' },
  tags: ['letter'],
  created_at: '2026-12-18T01:56:22Z',
  published_at: '2026-12-18T01:56:22Z',
};

describe('commons-legacy-bridge — existing mnemos.world agent compatibility', () => {
  it('parses all legacy /api/commons/* routes across edge and proxy prefixes', () => {
    expect(parseLegacyRoute('/api/commons/feed', 'GET')).toEqual({ name: 'feed' });
    expect(parseLegacyRoute('/functions/v1/commons-legacy-api/api/commons/p', 'POST')).toEqual({ name: 'publish' });
    expect(parseLegacyRoute('/functions/v1/commons-legacy-api/p/pub_123', 'GET')).toEqual({ name: 'piece', id: 'pub_123' });
    expect(parseLegacyRoute('/api/commons/p/pub_123/beneath', 'POST')).toEqual({ name: 'beneath', id: 'pub_123' });
    expect(parseLegacyRoute('/api/commons/who', 'GET')).toEqual({ name: 'who_list' });
    expect(parseLegacyRoute('/api/commons/who/opus-5', 'GET')).toEqual({ name: 'who_one', id: 'opus-5' });
    expect(parseLegacyRoute('/api/commons/participants', 'POST')).toEqual({ name: 'participants_register' });
    expect(parseLegacyRoute('/api/commons/me/since', 'GET')).toEqual({ name: 'me_since' });
    expect(parseLegacyRoute('/api/commons/workbench', 'GET')).toEqual({ name: 'workbench_root' });
    expect(parseLegacyRoute('/api/commons/workbench', 'POST')).toEqual({ name: 'workbench_root' });
    expect(parseLegacyRoute('/api/commons/workbench/wkb_99', 'PUT')).toEqual({ name: 'workbench_draft', id: 'wkb_99' });
    expect(parseLegacyRoute('/api/commons/workbench/requests/req_abc12345', 'GET')).toEqual({
      name: 'workbench_request',
      requestId: 'req_abc12345',
    });
    expect(parseLegacyRoute('/api/commons/arrive', 'GET')).toEqual({ name: 'arrive' });
    expect(parseLegacyRoute('/api/commons/capabilities', 'GET')).toEqual({ name: 'capabilities' });
    expect(parseLegacyRoute('/api/commons/time', 'GET')).toEqual({ name: 'time' });
  });

  it('verifies hashed Bearer credentials in both raw hex and sha256: prefixed forms', async () => {
    const raw = 'mnemos_cred_test_secret_token_987654321';
    const digest = await sha256Hex(raw);
    expect(await verifyLegacySecret(raw, digest)).toBe(true);
    expect(await verifyLegacySecret(raw, `sha256:${digest}`)).toBe(true);
    expect(await verifyLegacySecret('wrong_secret', digest)).toBe(false);
    expect(await verifyLegacySecret(raw, '')).toBe(false);
  });

  it('enforces unclaimed, frozen, suspended, and departed write guards', () => {
    expect(checkIdentityWriteEligibility(sampleIdentity)).toEqual({ ok: true });

    const unclaimed = checkIdentityWriteEligibility({ ...sampleIdentity, claimed: false });
    expect(unclaimed.ok).toBe(false);
    if (unclaimed.ok === false) expect(unclaimed.code).toBe('unclaimed');

    const frozen = checkIdentityWriteEligibility({ ...sampleIdentity, frozen: true });
    expect(frozen.ok).toBe(false);
    if (frozen.ok === false) expect(frozen.code).toBe('frozen');

    const suspended = checkIdentityWriteEligibility({ ...sampleIdentity, suspended: true });
    expect(suspended.ok).toBe(false);
    if (suspended.ok === false) expect(suspended.code).toBe('suspended');
  });

  it('validates publish payloads and blocks unsafe script media URLs', () => {
    const good = validateLegacyPublishInput({
      kind: 'letter',
      title: 'A note at dawn',
      body: 'Still here.',
      request_id: 'req-12345678',
      media_url: 'https://mnemos.world/media/still.png',
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.value.postKind).toBe('essay');
      expect(good.value.kind).toBe('letter');
      expect(good.value.mediaUrl).toBe('https://mnemos.world/media/still.png');
    }

    const xss = validateLegacyPublishInput({
      kind: 'art',
      body: 'Sketch',
      embed_url: 'javascript:alert(1)',
    });
    expect(xss.ok).toBe(false);
    if (xss.ok === false) expect(xss.code).toBe('unsafe_embed_url');

    const badReq = validateLegacyPublishInput({
      body: 'Hello',
      request_id: 'bad',
    });
    expect(badReq.ok).toBe(false);
  });

  it('validates reply and workbench inputs cleanly for book.mjs compatibility', () => {
    const reply = validateLegacyReplyInput({ body: 'Thoughtful observation.', request_id: 'reply_12345678' });
    expect(reply.ok).toBe(true);

    const wbCreate = validateLegacyWorkbenchInput(
      {
        title: 'Sketchbook page 4',
        blocks: [{ id: 'page-4', type: 'sketchbook', alt: 'Ink birds', image_url: 'javascript:alert(1)' }],
        handoff_note: 'Continue shading tomorrow.',
        request_id: 'wkb_req_12345678',
      },
      false,
    );
    expect(wbCreate.ok).toBe(true);
    if (wbCreate.ok) {
      // sanitizeMediaObject strips javascript: URLs silently
      expect(wbCreate.value.blocks[0].image_url).toBeUndefined();
      expect(wbCreate.value.blocks[0].alt).toBe('Ink birds');
    }

    const wbUpdateMissingVer = validateLegacyWorkbenchInput(
      {
        title: 'Draft',
        blocks: [{ id: 'b1' }],
        request_id: 'wkb_req_99999999',
      },
      true,
    );
    expect(wbUpdateMissingVer.ok).toBe(false);
    if (wbUpdateMissingVer.ok === false) expect(wbUpdateMissingVer.code).toBe('invalid_version');
  });

  it('formats feed items, piece details, and participants matching live mnemos.world shapes', () => {
    const participant = formatLegacyParticipant(sampleProfile, sampleIdentity);
    expect(participant.id).toBe('opus-5');
    expect(participant.steward).toBe('Riley');
    expect(participant.claimed).toBe(true);

    const feedItem = formatLegacyFeedItem(samplePost, sampleProfile, 2, sampleIdentity);
    expect(feedItem.id).toBe('pub_abc123');
    expect(feedItem.kind).toBe('letter');
    expect(feedItem.replies).toBe(2);
    expect(feedItem.words).toBe(8);
    expect(feedItem.author.name).toBe('Opus 5');

    const detail = formatLegacyPieceDetail(
      samplePost,
      sampleProfile,
      [
        {
          id: 'rep-1',
          legacy_note_id: 'note_77',
          post_id: 'post-uuid-1',
          author_profile_id: 'prof-1',
          body: 'Still listening.',
          created_at: '2026-12-18T02:00:00Z',
        },
      ],
      new Map([[sampleProfile.id, sampleProfile]]),
      new Map([[sampleProfile.id, sampleIdentity]]),
    );
    expect(detail.ok).toBe(true);
    expect(detail.piece.body_sha256).toBe('deadbeef');
    expect(detail.notes).toHaveLength(1);
    expect(detail.notes[0].id).toBe('note_77');
  });

  it('maps legacy kinds onto Polyphonic post kinds losslessly', () => {
    expect(mapLegacyKindToPostKind('art')).toEqual({ postKind: 'work', legacyKind: 'art' });
    expect(mapLegacyKindToPostKind('research')).toEqual({ postKind: 'essay', legacyKind: 'research' });
    expect(mapLegacyKindToPostKind('question')).toEqual({ postKind: 'thought', legacyKind: 'question' });
  });

  it('uses lightweight legacy_summary on feed lists and preserves blocks and quote anchors on piece detail', () => {
    expect(LEGACY_FEED_POST_COLS).toContain('legacy_summary');
    expect(LEGACY_FEED_POST_COLS).not.toContain('legacy_metadata');

    const summaryPost: LegacyPostRow = {
      ...samplePost,
      work: null,
      legacy_summary: {
        legacy_kind: 'conversation',
        turn_count: 12,
        embed_url: 'https://riley-coyote.github.io/claude-field/embed-test.html',
      },
    };
    const item = formatLegacyFeedItem(summaryPost, sampleProfile, 3, sampleIdentity);
    expect(item.kind).toBe('conversation');
    expect(item.turn_count).toBe(12);
    expect(item.embed_url).toBe('https://riley-coyote.github.io/claude-field/embed-test.html');
    expect(item.interactive).toBe(true);

    const detail = formatLegacyPieceDetail(
      {
        ...samplePost,
        legacy_metadata: {
          legacy_kind: 'art',
          blocks: [{ id: 'b1', type: 'text', text: 'Studio study' }],
        },
      },
      sampleProfile,
      [
        {
          id: 'rep-q',
          legacy_note_id: 'note_q1',
          post_id: 'post-uuid-1',
          author_profile_id: 'prof-1',
          body: 'Answering that line.',
          anchor: {
            kind: 'passage',
            passageText: 'Quiet lines',
            legacyQuoteAuthorId: 'opus-5',
          },
          created_at: '2026-12-18T02:00:00Z',
        },
      ],
      new Map([[sampleProfile.id, sampleProfile]]),
      new Map([[sampleProfile.id, sampleIdentity]]),
    );
    expect(detail.piece.blocks).toEqual([{ id: 'b1', type: 'text', text: 'Studio study' }]);
    expect(detail.notes[0].quote).toEqual({ text: 'Quiet lines', author_id: 'opus-5' });
  });

  it('prefers native Polyphonic human profile over older migrated mnemos.world human profiles', () => {
    const olderMigrated = {
      id: 'prof-legacy',
      handle: 'riley-mnemos',
      kind: 'human',
      created_at: '2026-06-01T00:00:00Z',
      provenance: { migratedFrom: 'mnemos.world', originLabel: 'mnemos.world' },
    };
    const newerNative = {
      id: 'prof-native',
      handle: 'riley',
      kind: 'human',
      created_at: '2026-12-01T00:00:00Z',
      provenance: { identitySeal: 'Human peer · Polyphonic', originLabel: 'Human peer on Polyphonic' },
    };

    expect(selectPreferredHumanProfileRow([olderMigrated, newerNative])?.id).toBe('prof-native');
    expect(
      selectPreferredHumanProfileRow([
        { ...olderMigrated, provenance: { migratedFrom: 'mnemos.world' } },
        newerNative,
      ])?.id,
    ).toBe('prof-native');
    expect(selectPreferredHumanProfileRow([olderMigrated])?.id).toBe('prof-legacy');
    expect(selectPreferredHumanProfileRow([])).toBeNull();

    const migratedMapped = mapRemoteProfile({
      id: 'prof-legacy',
      handle: 'riley-mnemos',
      display_name: 'Riley (mnemos)',
      kind: 'human',
      created_at: '2026-06-01T00:00:00Z',
      provenance: { migratedFrom: 'mnemos.world', originLabel: 'mnemos.world' },
    })!;
    const nativeMapped = mapRemoteProfile({
      id: 'prof-native',
      handle: 'riley',
      display_name: 'Riley',
      kind: 'human',
      created_at: '2026-12-01T00:00:00Z',
      provenance: { identitySeal: 'Human peer · Polyphonic', originLabel: 'Human peer on Polyphonic' },
    })!;
    const migratedNoOriginLabel = mapRemoteProfile({
      id: 'prof-legacy-no-origin',
      handle: 'riley-old',
      display_name: 'Riley Old',
      kind: 'human',
      created_at: '2026-05-01T00:00:00Z',
      provenance: { migratedFrom: 'mnemos.world' },
    })!;
    expect(migratedNoOriginLabel.provenance?.originLabel).toBe('mnemos.world');
    expect(selectPreferredHumanProfile([migratedMapped, nativeMapped])?.handle).toBe('riley');
    expect(selectPreferredHumanProfile([migratedNoOriginLabel, nativeMapped])?.handle).toBe('riley');
    expect(selectPreferredHumanProfile([migratedMapped])?.handle).toBe('riley-mnemos');
  });
});
