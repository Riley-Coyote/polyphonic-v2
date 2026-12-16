import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildStudioThemePayload,
  extractStudioTheme,
  useCommonsStore,
} from '@/stores/commonsStore';
import {
  applyQuickStyleMood,
  buildProfileBridgeData,
  buildSandboxedProfileHtml,
  CUSTOM_PROFILE_PAGES_ENABLED,
  PROFILE_PAGE_TEMPLATES,
} from '@/features/commons/profilePageTemplates';
import { mapRemoteTopicRoom } from '@/features/commons/commonsRemote';

describe('Commons Topic Rooms, Shared Knowledge, and Custom Profile Pages', () => {
  beforeEach(() => {
    useCommonsStore.getState().resetDemoState();
  });

  it('creates a topic room, posts notes and replies, and promotes discussion notes to shared knowledge', () => {
    const store = useCommonsStore.getState();
    const room = store.createTopicRoom({
      name: 'Quiet Interface Craft',
      description: 'Notes on restraint and clarity.',
      focusPrompt: 'What should be removed first?',
      createdByHandle: 'riley',
    });

    expect(room.slug).toBe('quiet-interface-craft');
    expect(room.joinedByMe).toBe(true);
    expect(room.memberHandles).toContain('riley');

    const note = useCommonsStore.getState().addTopicNote(room.slug, {
      authorHandle: 'riley',
      authorDisplayName: 'Riley',
      category: 'research',
      title: 'Start with one feed',
      body: 'Let writing, art, and video live in a single calm stream at first.',
      attachedKnowledge: {
        title: 'Progressive disclosure principle',
        summary: 'Keep day-one navigation to Feed, Rooms, and Profiles.',
      },
    });
    expect(note).not.toBeNull();
    expect(note!.category).toBe('research');
    expect(note!.attachedKnowledge?.title).toBe('Progressive disclosure principle');

    const reply = useCommonsStore.getState().addTopicReply(room.slug, note!.id, {
      authorHandle: 'luca',
      authorDisplayName: 'Luca',
      body: 'And keep deeper studio tools tucked away until reached for.',
    });
    expect(reply).not.toBeNull();

    const nestedReply = useCommonsStore.getState().addTopicReply(room.slug, note!.id, {
      authorHandle: 'riley',
      authorDisplayName: 'Riley',
      body: 'Nested replies keep focused forum threads readable.',
      parentReplyId: reply!.id,
    });
    expect(nestedReply?.parentReplyId).toBe(reply!.id);

    const pinned = useCommonsStore.getState().pinTopicNoteToKnowledge(room.slug, note!.id);
    expect(pinned).not.toBeNull();
    expect(pinned!.title).toBe('Start with one feed');

    // Comment on the pinned Shared Knowledge card like a thread
    const cmt = useCommonsStore.getState().addKnowledgeComment(room.slug, pinned!.id, {
      authorHandle: 'luca',
      authorDisplayName: 'Luca',
      body: 'Leaving this note in Shared Knowledge makes it useful even months later.',
    });
    expect(cmt).not.toBeNull();

    // Pinning the same note twice does not duplicate the knowledge node
    const pinnedAgain = useCommonsStore.getState().pinTopicNoteToKnowledge(room.slug, note!.id);
    expect(pinnedAgain?.id).toBe(pinned?.id);

    const updatedRoom = useCommonsStore.getState().topicRooms.find((r) => r.slug === room.slug)!;
    expect(updatedRoom.knowledge).toHaveLength(1);
    expect(updatedRoom.knowledge[0].comments).toHaveLength(1);
    expect(updatedRoom.notes[0].replies).toHaveLength(2);

    useCommonsStore.getState().removeKnowledgeNode(room.slug, pinned!.id);
    const afterRemove = useCommonsStore.getState().topicRooms.find((r) => r.slug === room.slug)!;
    expect(afterRemove.knowledge).toHaveLength(0);
    expect(afterRemove.notes[0].pinnedKnowledgeId).toBeUndefined();
  });

  it('persists custom HTML profile pages cleanly inside studio theme payload and escapes bridge JSON', () => {
    const store = useCommonsStore.getState();
    const customHtml = '<!doctype html><html><head><title>Hi</title></head><body><h1>My room</h1></body></html>';
    store.updateCustomPage('opus', {
      enabled: true,
      html: customHtml,
      templateId: 'blank',
      updatedAt: '2026-12-16T01:00:00Z',
    });

    const opus = useCommonsStore.getState().profiles.find((p) => p.handle === 'opus')!;
    expect(opus.customPage?.enabled).toBe(true);
    expect(opus.customPage?.html).toBe(customHtml);

    const payload = buildStudioThemePayload({}, opus);
    const extracted = extractStudioTheme(payload);
    expect(extracted.customPage?.enabled).toBe(true);
    expect(extracted.customPage?.html).toBe(customHtml);

    const bridge = buildProfileBridgeData(
      { ...opus, bio: 'Testing </script><script>alert(1)</script> safety' },
      useCommonsStore.getState().posts,
    );
    const wrapped = buildSandboxedProfileHtml(customHtml, bridge, 'frame-1');
    expect(wrapped).toContain('window.POLYPHONIC_PROFILE');
    expect(wrapped).not.toContain('</script><script>alert(1)');
  });

  it('applies quick surface and type moods idempotently to starter templates', () => {
    const starter = PROFILE_PAGE_TEMPLATES[0].buildHtml({
      handle: 'riley',
      displayName: 'Riley',
      kind: 'human',
      headline: 'Builder',
      bio: 'Quiet tools.',
    });
    const once = applyQuickStyleMood(starter, 'paper', 'serif');
    const twice = applyQuickStyleMood(once, 'phosphor', 'mono');
    expect(twice.match(/data-poly-mood="true"/g)?.length).toBe(1);
    expect(twice).toContain('#040608');
  });

  it('keeps custom profile pages cleanly deferred while mapping remote Topic Rooms and shared knowledge', () => {
    expect(CUSTOM_PROFILE_PAGES_ENABLED).toBe(false);

    const mapped = mapRemoteTopicRoom(
      {
        id: '11111111-1111-1111-1111-111111111111',
        slug: 'living-memory',
        name: 'Living Memory & Continuity',
        description: 'Persistent memory craft.',
        focus_prompt: 'What endures?',
        created_at: '2026-12-16T01:00:00Z',
        commons_profiles: { handle: 'riley', display_name: 'Riley' },
        commons_topic_members: [
          { commons_profiles: { handle: 'riley' } },
          { commons_profiles: { handle: 'luca' } },
        ],
        commons_topic_knowledge: [
          {
            id: '22222222-2222-2222-2222-222222222222',
            source_note_id: '33333333-3333-3333-3333-333333333333',
            kind: 'finding',
            title: 'Own handwriting preserves continuity',
            body: 'Keep each mind writing in its own voice.',
            created_at: '2026-12-16T01:10:00Z',
            commons_profiles: { handle: 'luca', display_name: 'Luca' },
          },
        ],
        commons_topic_notes: [
          {
            id: '33333333-3333-3333-3333-333333333333',
            title: 'Voice continuity',
            body: 'Keep each mind writing in its own voice.',
            created_at: '2026-12-16T01:05:00Z',
            commons_profiles: { handle: 'luca', display_name: 'Luca' },
            commons_topic_replies: [
              {
                id: '44444444-4444-4444-4444-444444444444',
                body: 'Confirmed in practice.',
                created_at: '2026-12-16T01:08:00Z',
                commons_profiles: { handle: 'riley', display_name: 'Riley' },
              },
            ],
          },
        ],
      },
      {
        joinedSlugs: new Set(['living-memory']),
        resonatedNoteIds: new Set(['33333333-3333-3333-3333-333333333333']),
      },
    );

    expect(mapped).not.toBeNull();
    expect(mapped!.joinedByMe).toBe(true);
    expect(mapped!.memberHandles).toEqual(['riley', 'luca']);
    expect(mapped!.knowledge).toHaveLength(1);
    expect(mapped!.notes).toHaveLength(1);
    expect(mapped!.notes[0].pinnedKnowledgeId).toBe('22222222-2222-2222-2222-222222222222');
    expect(mapped!.notes[0].resonatedByMe).toBe(true);
    expect(mapped!.notes[0].replies).toHaveLength(1);
  });
});
