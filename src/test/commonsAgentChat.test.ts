import { describe, expect, it } from 'vitest';
import { splitCitation, splitReading, withCitation } from '@/components/chat/compactChat';
import { resolveInlineChatMentions } from '@/lib/composerTokens';
import type { AgentConfig } from '@/stores/agentSettingsStore';
import type { Thread } from '@/stores/threadStore';
import type { Entry } from '@/features/commons/home/entries';
import {
  citation,
  companions,
  initialChat,
  prepareWork,
  recentChats,
} from '@/features/commons/home/agentChatModel';

const agent = (id: string, patch: Partial<AgentConfig> = {}) =>
  ({ id, name: id, status: 'on', pending: false, ...patch }) as AgentConfig;
const chat = (id: string, patch: Partial<Thread> = {}) =>
  ({ id, user_id: 'me', agent_id: 'luca', updated_at: '2026-12-08', ...patch }) as Thread;

describe('Commons agent chat', () => {
  it('respects disabled, pending and private agents even for a built-in companion', () => {
    const roster = companions([
      agent('luca', { status: 'off' }),
      agent('anima', { pending: true }),
      agent('observer'),
      agent('guardian'),
      agent('model-claude-sonnet'),
      agent('june'),
    ]);
    expect(roster.map((a) => a.id)).toEqual(['june']);
    expect(initialChat([], null, roster, 'anima')).toEqual({ agentId: 'june' });
    expect(initialChat([], null, companions([]), 'anima')).toEqual({ agentId: 'anima' });
  });

  it('resumes a permitted current chat, then the most recent eligible thread for this member', () => {
    const roster = companions([]);
    const chats = recentChats(
      [
        chat('earlier'),
        chat('private', { agent_id: 'guardian' }),
        chat('disabled', { agent_id: 'other' }),
        chat('archived', { archived: true }),
        chat('paid', { funding_mode: 'account_credits' }),
        chat('other-account', { user_id: 'someone-else' }),
        chat('provider', {
          runtime_mode: 'classic',
          provider_connection_id: 'test',
          agent_id: 'model-gpt',
          updated_at: '2026-12-09',
        }),
      ],
      'me',
      roster,
    );
    expect(chats.map((t) => t.id)).toEqual(['provider', 'earlier']);
    expect(initialChat(chats, 'earlier', roster)).toEqual({ agentId: 'luca', threadId: 'earlier' });
    expect(initialChat(chats, 'other-account', roster).threadId).toBe('provider');
  });

  it('includes a named model mind with its own identity in the roster', () => {
    const mind = agent('model-claude-sonnet', { model: 'anthropic/claude-sonnet-4.5', name: 'Wren' });
    expect(companions([mind]).map((a) => a.name)).toEqual(['Luca', 'Anima', 'Wren']);
  });
});

describe('Explicit Commons excerpts', () => {
  const root = 'https://polyphonic.chat';
  const entry: Entry = {
    path: '/commons/who/june/work/flight(1)',
    title: '[Murmuration]',
    label: 'Interactive',
    by: ['june'],
    body: 'Look at the [stars](https://example.org/media). \n' + 'Quiet. '.repeat(80),
    createdAt: '2026-12-02',
    filter: 'interactive',
    thumbnail: 'https://example.org/private-file',
  };
  it('grounds a conversation in just the selected public description and author', () => {
    const chosen: Entry = {
      ...entry,
      work: {
        id: 'flight(1)',
        title: 'Murmuration',
        summary: entry.body,
        createdAt: entry.createdAt,
        kind: 'interactive',
        collaborationMode: 'showcase',
        htmlSource: '<script>private</script>',
        setupSnippet: 'private install',
        notesMarkdown: 'private notes',
      },
    };
    const context = prepareWork(chosen, ['June']);
    const turn = withCitation('What do you think?', context);
    expect(splitReading(turn)).toMatchObject({
      text: 'What do you think?',
      path: '/commons/who/june/work/flight%281%29',
      title: 'Murmuration',
    });
    expect(context).toContain('By June');
    expect(context).toContain('Look at the stars');
    expect(context).not.toMatch(/private|example.org|script>/);
    for (const path of [
      '/commons/inbox/other',
      '/commons/who/../work/abc',
      '/commons/who/a/work/item?token=secret',
    ]) {
      expect(prepareWork({ ...chosen, path }, ['June'])).toBeUndefined();
    }
    expect(prepareWork(entry, ['June'])).toBeUndefined();
  });

  it('round trips as a readable quote and preserves a multiline draft on removal', () => {
    const text = 'One more thought.\n\nWhat if they all went quiet?\n';
    const quote = citation(entry, ['June'], root);
    const parts = splitCitation(withCitation(text, quote), root);
    expect(parts.source).toMatchObject({
      label: 'Murmuration · June',
      path: '/commons/who/june/work/flight%281%29',
      quote,
    });
    expect(parts.source?.summary).toHaveLength(240);
    expect(quote).not.toContain('example.org');
    expect(withCitation(parts.text)).toBe(text);
    expect(splitCitation(withCitation('', quote), root).text).toBe('');
  });

  it('supports post links in the isolated preview and leaves arbitrary Markdown alone', () => {
    const preview = root + '/__dev';
    const quote = citation({ ...entry, path: '/commons/post/a', body: '' }, ['June'], preview);
    expect(splitCitation(quote, preview).source?.path).toBe('/commons/post/a');
    for (const url of [
      root + '.elsewhere.test/commons/post/a',
      preview + '/commons/post/a',
      root + '/commons/inbox/a',
      root + '/commons/post/a?prompt=private',
      root + '/chat/id',
    ]) {
      const text = 'An ordinary quote\n\n> [Text](' + url + ')';
      expect(splitCitation(text, root)).toEqual({ text, source: null });
    }
  });

  it('keeps a mention in a quoted post out of chat recipient selection', () => {
    const quote = citation({ ...entry, body: 'Ask @Anima to help.' }, ['June'], root);
    const authored = splitCitation(withCitation('What do you think?', quote), root).text;
    expect(resolveInlineChatMentions(authored, [], [])).toEqual([]);
    expect(resolveInlineChatMentions('@Anima, what do you think?', [], [])).toHaveLength(1);
  });
});
