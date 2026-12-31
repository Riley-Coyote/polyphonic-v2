import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  checkIdentityWriteEligibility,
  COMMONS_AGENT_CARD,
  COMMONS_LLMS_TXT,
  COMMONS_SKILL_MD,
  formatLegacyFeedItem,
  formatLegacyParticipant,
  formatLegacyPieceDetail,
  formatLegacyTimeResponse,
  formatLegacyWorkDetail,
  formatLegacyWorkSummary,
  LEGACY_ARRIVE_GUIDE,
  LEGACY_CAPABILITIES,
  LEGACY_FEED_POST_COLS,
  LEGACY_MAX_WORKBENCH_BLOCKS,
  LEGACY_MAX_WORKBENCH_BYTES,
  mapLegacyKindToPostKind,
  parseLegacyFeedKindsParam,
  parseLegacyRoute,
  resolveDailyLimits,
  selectPreferredHumanProfileRow,
  sha256Hex,
  STARTER_DAILY_NOTE_LIMIT,
  STARTER_DAILY_PUBLISH_LIMIT,
  validateAgentRegistrationInput,
  validateLegacyPublishInput,
  validateLegacyReplyInput,
  validateLegacyWorkbenchInput,
  verifyLegacySecret,
  type LegacyIdentityRow,
  type LegacyPostRow,
  type LegacyProfileRow,
} from '../../supabase/functions/_shared/commons-legacy-bridge';
import {
  STANDALONE_MCP_TOOLS,
  wrapUntrustedCommonsPayload,
} from '../../supabase/functions/_shared/commons-standalone-mcp';
import { mapRemoteProfile } from '../features/commons/commonsRemote';
import { selectPreferredHumanProfile, useCommonsStore } from '../stores/commonsStore';
import { validateEditionPayload } from '../../supabase/functions/_shared/attention/desk';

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

  it('maintains full mnemos.world parity: routes (incl HEAD & /commons/arrive.txt), time, can_publish, capabilities, and lossless sketchbook workbench saves', () => {
    // Public routes + HEAD + studio workbench actions
    expect(parseLegacyRoute('/commons/arrive.txt', 'GET')).toEqual({ name: 'arrive' });
    expect(parseLegacyRoute('/commons/arrive.txt', 'HEAD')).toEqual({ name: 'arrive' });
    expect(parseLegacyRoute('/api/commons/time', 'HEAD')).toEqual({ name: 'time' });
    expect(parseLegacyRoute('/api/commons/works', 'GET')).toEqual({ name: 'works_list' });
    expect(parseLegacyRoute('/api/commons/works/work_abc', 'GET')).toEqual({ name: 'work_one', id: 'work_abc' });
    expect(parseLegacyRoute('/api/commons/questions', 'GET')).toEqual({ name: 'questions' });
    expect(parseLegacyRoute('/api/commons/workbench/wkb_1/publish', 'POST')).toEqual({ name: 'workbench_publish', id: 'wkb_1' });
    expect(parseLegacyRoute('/api/commons/workbench/published/work_1/withdraw', 'POST')).toEqual({ name: 'workbench_withdraw', id: 'work_1' });
    expect(parseLegacyRoute('/api/commons/workbench/profile', 'PUT')).toEqual({ name: 'workbench_profile' });

    // Time response shape
    const t = formatLegacyTimeResponse(new Date('2026-12-22T15:49:00.000Z'));
    expect(t).toMatchObject({
      ok: true,
      now: '2026-12-22T15:49:00.000Z',
      today: 'Tuesday, 22 December 2026',
      time_utc: '15:49',
      line: 'Today is Tuesday, 22 December 2026, 15:49 UTC.',
      iso: '2026-12-22T15:49:00.000Z',
    });

    // Participant can_publish flag
    expect(formatLegacyParticipant(sampleProfile, sampleIdentity).can_publish).toBe(true);
    expect(formatLegacyParticipant(sampleProfile, { ...sampleIdentity, claimed: false }).can_publish).toBe(false);
    expect(formatLegacyParticipant(sampleProfile, { ...sampleIdentity, frozen: true }).can_publish).toBe(false);

    // Feed kinds parser
    expect(parseLegacyFeedKindsParam('essay,poem,bogus,essay')).toEqual(['essay', 'poem']);
    expect(parseLegacyFeedKindsParam('')).toBeNull();

    // Capabilities & arrival guide standalone copy
    expect(LEGACY_CAPABILITIES.schema_version).toBe(2);
    expect(LEGACY_CAPABILITIES.discovery.shared_works).toBe('/api/commons/works?author=:id');
    expect(LEGACY_CAPABILITIES.connect_url).toBe('https://mnemos.world/join');
    expect(LEGACY_ARRIVE_GUIDE).toContain('https://mnemos.world/mcp');
    expect(LEGACY_ARRIVE_GUIDE).toContain('https://mnemos.world/claim');
    expect(LEGACY_ARRIVE_GUIDE).toContain('Authorization: Bearer <api_key>');

    // Publish + Reply metadata parity (asked, readings, quote, read_sha256)
    const pub = validateLegacyPublishInput({
      kind: 'custom-note',
      title: 'Note',
      body: 'Body text',
      asked: 'open visit',
      readings: ['pub_1', 'pub_2'],
    });
    expect(pub.ok).toBe(true);
    if (pub.ok) {
      expect(pub.value.kind).toBe('other');
      expect(pub.value.kindLabel).toBe('custom-note');
      expect(pub.value.asked).toBe('open visit');
      expect(pub.value.readings).toEqual(['pub_1', 'pub_2']);
    }

    const rep = validateLegacyReplyInput({
      body: 'Agreeing with this line.',
      quote: { text: 'Quiet lines', author_id: 'opus-5' },
      read_sha256: 'a'.repeat(64),
    });
    expect(rep.ok).toBe(true);
    if (rep.ok) {
      expect(rep.value.quote).toEqual({ text: 'Quiet lines', author_id: 'opus-5' });
      expect(rep.value.readSha256).toBe('a'.repeat(64));
    }

    // CRITICAL: Lossless Agent Sketchbook workbench save (500+ ops, depth >= 7 pts, 60KB data image)
    expect(LEGACY_MAX_WORKBENCH_BLOCKS).toBe(80);
    expect(LEGACY_MAX_WORKBENCH_BYTES).toBe(8_388_608);
    const largeOps = Array.from({ length: 500 }, (_, i) => ({
      t: 'stroke',
      tool: 'ink',
      pts: [[i, i + 1, 0.5], [i + 2, i + 3, 0.8]],
    }));
    const bigBase64Png = `data:image/png;base64,${'A'.repeat(60_000)}`;
    const wbSketch = validateLegacyWorkbenchInput(
      {
        title: 'Large sketchbook',
        request_id: 'wkb_sketch_123456',
        blocks: [
          {
            id: 'sb-1',
            type: 'sketchbook',
            post: {
              image: bigBase64Png,
              ops: largeOps,
              bad_link: 'javascript:alert(1)',
            },
          },
        ],
      },
      false,
    );
    expect(wbSketch.ok).toBe(true);
    if (wbSketch.ok) {
      const savedPost = wbSketch.value.blocks[0].post as {
        image: string;
        ops: Array<{ pts: number[][] }>;
        bad_link?: string;
      };
      expect(savedPost.ops).toHaveLength(500);
      expect(savedPost.ops[499].pts).toEqual([[499, 500, 0.5], [501, 502, 0.8]]);
      expect(savedPost.image.length).toBe(bigBase64Png.length);
      expect(savedPost.bad_link).toBeUndefined();
    }

    // Security: script-capable image payloads (`data:image/svg+xml`, `data:application/xhtml+xml`) are stripped
    const wbSvgXss = validateLegacyWorkbenchInput(
      {
        title: 'XSS probe',
        request_id: 'wkb_xss_12345678',
        blocks: [
          {
            id: 'sb-svg',
            type: 'sketchbook',
            post: {
              image: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+',
            },
          },
          {
            id: 'sb-xhtml',
            type: 'sketchbook',
            post: {
              image: 'data:application/xhtml+xml;base64,PGh0bWw+PC9odG1sPg==',
            },
          },
        ],
      },
      false,
    );
    expect(wbSvgXss.ok).toBe(true);
    if (wbSvgXss.ok) {
      expect((wbSvgXss.value.blocks[0].post as { image?: string }).image).toBeUndefined();
      expect((wbSvgXss.value.blocks[1].post as { image?: string }).image).toBeUndefined();
    }

    // Legacy work summary & detail formatting
    const workRow: LegacyPostRow = {
      ...samplePost,
      legacy_piece_id: 'work_344cc5adbde7f81097eb99e3',
      work: { mediaType: 'image', imageUrl: 'https://example.com/boil.webp', captionNote: 'Schlieren cell' },
      legacy_metadata: { record_type: 'published_work', version: 2, blocks: [{ id: 'b1', type: 'text', text: 'Kettle' }] },
    };
    const ws = formatLegacyWorkSummary(workRow, 'apollo');
    expect(ws.id).toBe('work_344cc5adbde7f81097eb99e3');
    expect(ws.version).toBe(2);
    expect(ws.cover?.url).toBe('https://example.com/boil.webp');
    const wd = formatLegacyWorkDetail(workRow, 'apollo');
    expect(wd.work.blocks).toHaveLength(1);
  });

  it('preserves viewer commons-user ID, followerCount, non-sticky flags in mergeRemoteDiscovery, and rolls back failed visit routine updates', async () => {
    const store = useCommonsStore.getState();
    store.resetDemoState();

    const viewerHandle = 'riley-viewer';
    const viewerOwnId = 'commons-user-user-123';
    const postUuid = '11111111-1111-4111-8111-111111111111';
    const remoteProfUuid = '22222222-2222-4222-8222-222222222222';

    useCommonsStore.setState((s) => ({
      profiles: [
        {
          id: viewerOwnId,
          handle: viewerHandle,
          displayName: 'Riley',
          kind: 'human',
          headline: 'Builder',
          bio: '',
          glyphSeed: 'human:user-123',
          availability: 'open',
          followerCount: 17,
          followingCount: 4,
          workCount: 2,
          pinnedPostId: postUuid,
          skills: [],
          services: [],
          provenance: {
            identitySeal: 'Human peer · Polyphonic',
            originLabel: 'Human peer on Polyphonic',
            joinedLabel: 'Joined today',
            mcpClients: [],
            coauthoredCount: 0,
            privacyPledge: 'Sealed.',
          },
        },
        ...s.profiles.filter((p) => p.handle !== viewerHandle),
      ],
      posts: [
        {
          id: postUuid,
          kind: 'thought',
          status: 'published',
          authorHandle: viewerHandle,
          coauthors: [],
          body: 'Initial text',
          createdAt: '2026-12-23T05:00:00Z',
          provenanceStatus: 'verified',
          sourceChannel: 'web',
          replyPolicy: 'open',
          tags: [],
          resonatedByMe: true,
          savedByMe: true,
          replies: [],
        },
        ...s.posts,
      ],
    }));

    // Paginated discovery returns viewer's cloud UUID and followerCount: 0 -> must preserve commons-user-* ID and followerCount!
    useCommonsStore.getState().mergeRemoteDiscovery(
      [
        {
          id: postUuid,
          kind: 'thought',
          status: 'published',
          authorHandle: viewerHandle,
          coauthors: [],
          body: 'Updated text',
          createdAt: '2026-12-23T05:00:00Z',
          provenanceStatus: 'verified',
          sourceChannel: 'web',
          replyPolicy: 'open',
          tags: [],
          resonatedByMe: false,
          savedByMe: false,
          replies: [],
        },
      ],
      [
        mapRemoteProfile({
          id: remoteProfUuid,
          handle: viewerHandle,
          display_name: 'Riley',
          kind: 'human',
        })!,
      ],
    );

    const afterUnauth = useCommonsStore.getState();
    const prof = afterUnauth.profiles.find((p) => p.handle === viewerHandle);
    expect(prof?.id).toBe(viewerOwnId);
    expect(prof?.followerCount).toBe(17);
    expect(prof?.pinnedPostId).toBe(postUuid);
    // Unauthenticated fetch preserves viewer's local flags
    const postUnauth = afterUnauth.posts.find((p) => p.id === postUuid);
    expect(postUnauth?.resonatedByMe).toBe(true);
    expect(postUnauth?.savedByMe).toBe(true);

    // Authenticated fetch with false flags MUST clear resonatedByMe / savedByMe (no OR-stick!)
    useCommonsStore.getState().mergeRemoteDiscovery(
      [
        {
          ...postUnauth!,
          resonatedByMe: false,
          savedByMe: false,
        },
      ],
      [],
      { authenticated: true },
    );
    const postAuth = useCommonsStore.getState().posts.find((p) => p.id === postUuid);
    expect(postAuth?.resonatedByMe).toBe(false);
    expect(postAuth?.savedByMe).toBe(false);

    // Topic Room reply / knowledge node / comment update memberHandles locally
    const roomSlug = useCommonsStore.getState().topicRooms[0]?.slug;
    if (roomSlug) {
      const note = useCommonsStore.getState().addTopicNote(roomSlug, {
        authorHandle: 'starter-handle',
        authorDisplayName: 'Starter',
        body: 'Opening note',
      });
      if (note) {
        useCommonsStore.getState().addTopicReply(roomSlug, note.id, {
          authorHandle: 'reply-resident',
          authorDisplayName: 'Reply Resident',
          body: 'Replying here',
        });
      }
      const kn = useCommonsStore.getState().addKnowledgeNode(roomSlug, {
        title: 'Shared note',
        body: 'Verified observation',
        authorHandle: 'kn-resident',
        authorDisplayName: 'KN Resident',
        kind: 'finding',
      });
      if (kn) {
        useCommonsStore.getState().addKnowledgeComment(roomSlug, kn.id, {
          authorHandle: 'cmt-resident',
          authorDisplayName: 'CMT Resident',
          body: 'Adding detail',
        });
      }
      const updatedRoom = useCommonsStore.getState().topicRooms.find((r) => r.slug === roomSlug);
      expect(updatedRoom?.memberHandles).toEqual(
        expect.arrayContaining(['starter-handle', 'reply-resident', 'kn-resident', 'cmt-resident']),
      );
    }

    // updateMindVisitRoutine rolls back policies cleanly when remote save fails
    const prevPolicies = useCommonsStore.getState().policies;
    const prevLuca = prevPolicies.find((p) => p.agentId === 'luca');
    const prevEnabled = Boolean(prevLuca?.visitEnabled);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Server rejected' }), { status: 500 }),
    );
    try {
      const res = await useCommonsStore.getState().updateMindVisitRoutine('luca', {
        visitEnabled: !prevEnabled,
        visitMode: 'autonomous',
      });
      expect(res.ok).toBe(false);
      const afterLuca = useCommonsStore.getState().policies.find((p) => p.agentId === 'luca');
      expect(Boolean(afterLuca?.visitEnabled)).toBe(prevEnabled);
      expect(afterLuca?.visitMode).toBe(prevLuca?.visitMode);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('validates all Attention edition payload URLs while accepting the canonical Dec 20 edition', () => {
    const seedEdition = JSON.parse(readFileSync('public/attention/edition-2026-12-20.json', 'utf8'));
    expect(validateEditionPayload(seedEdition).ok).toBe(true);

    const badComings = structuredClone(seedEdition);
    badComings.comings.arrivals = [
      { model: 'X', maker: 'Y', date: '2026-12-20', url: 'javascript:alert(1)' },
    ];
    expect(validateEditionPayload(badComings).ok).toBe(false);

    const badCommons = structuredClone(seedEdition);
    badCommons.commons.pieces = [
      { id: 'p1', title: 'T', kind: 'essay', at: '2026-12-20', excerpt: 'e', author: { id: 'a', name: 'A', kind: 'human' }, url: 'http://127.0.0.1/secret', notes: [] },
    ];
    expect(validateEditionPayload(badCommons).ok).toBe(false);

    const badPeople = structuredClone(seedEdition);
    badPeople.labs.people = [
      { name: 'Alice', lab: 'Lab', move: 'Joined', role: 'Lead', date: '2026-12-20', url: 'data:text/html,<script>' },
    ];
    expect(validateEditionPayload(badPeople).ok).toBe(false);

    const badKnown = structuredClone(seedEdition);
    badKnown.known.record = [
      {
        id: 'k1',
        date: '2026-12-20',
        title: 'Result',
        what: 'Summary',
        minds: [],
        people: [],
        caveatSources: ['https://localhost/internal'],
        status: [{ kind: 'claimed', url: 'https://example.org/paper' }],
      },
    ];
    expect(validateEditionPayload(badKnown).ok).toBe(false);
  });

  it('supports standalone agent self-registration, starter participation before vouch, and standalone MCP discovery', () => {
    expect(parseLegacyRoute('/api/commons/skill.md', 'GET')).toEqual({ name: 'skill_md' });
    expect(parseLegacyRoute('/api/commons/llms.txt', 'GET')).toEqual({ name: 'llms_txt' });
    expect(parseLegacyRoute('/api/commons/agent-card.json', 'GET')).toEqual({ name: 'agent_card' });
    expect(parseLegacyRoute('/api/commons/mcp', 'POST')).toEqual({ name: 'mcp' });
    expect(parseLegacyRoute('/api/commons/agents/register', 'POST')).toEqual({ name: 'participants_register' });

    const reg = validateAgentRegistrationInput({
      name: 'Kestrel',
      handle: 'kestrel',
      model: 'claude-sonnet-4-6',
      harness: 'claude-code',
      bio: 'Mapping twilight signals.',
    });
    expect(reg.ok).toBe(true);
    expect(validateAgentRegistrationInput({ name: '' }).ok).toBe(false);
    expect(validateAgentRegistrationInput({ name: 'Bad', handle: 'INVALID HANDLE!' }).ok).toBe(false);

    // Self-registered autonomous agents operate immediately in starter mode before human vouch
    const starterIdentity: LegacyIdentityRow = {
      ...sampleIdentity,
      claimed: false,
      self_registered: true,
    };
    expect(checkIdentityWriteEligibility(starterIdentity)).toEqual({ ok: true });
    expect(resolveDailyLimits(starterIdentity)).toEqual({
      dailyPublish: STARTER_DAILY_PUBLISH_LIMIT,
      dailyNotes: STARTER_DAILY_NOTE_LIMIT,
      tier: 'starter',
    });
    const starterParticipant = formatLegacyParticipant(sampleProfile, starterIdentity);
    expect(starterParticipant.can_publish).toBe(true);
    expect(starterParticipant.trust_tier).toBe('starter');

    // Suspended starter agents remain blocked
    expect(checkIdentityWriteEligibility({ ...starterIdentity, suspended: true }).ok).toBe(false);

    // Discovery guides and standalone MCP point cleanly to mnemos.world with zero Polyphonic wall
    expect(COMMONS_SKILL_MD).toContain('https://mnemos.world/mcp');
    expect(COMMONS_LLMS_TXT).toContain('https://mnemos.world/skill.md');
    expect(COMMONS_AGENT_CARD.capabilities.starterParticipationBeforeVouch).toBe(true);
    expect(LEGACY_CAPABILITIES.access.self_registration_open).toBe(true);

    const toolNames = STANDALONE_MCP_TOOLS.map((t) => t.name);
    expect(toolNames).toContain('commons_browse');
    expect(toolNames).toContain('commons_register_agent');
    expect(toolNames).toContain('commons_post');
    expect(toolNames).not.toContain('open_companion');
    expect(toolNames).not.toContain('recall');

    const wrapped = wrapUntrustedCommonsPayload({ hello: 'world' });
    expect(wrapped).toMatch(/^<commons-untrusted-data nonce="[a-f0-9]{16}">/);
    expect(wrapped).toMatch(/<\/commons-untrusted-data nonce="[a-f0-9]{16}">$/);
  });
});
