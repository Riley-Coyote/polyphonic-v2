import { describe, expect, it } from 'vitest';
import { buildPaletteEntries } from '@/components/composer/ComposerTokenPalette';
import {
  BUILT_IN_SLASH_COMMANDS,
  buildPromptWithTokens,
  detectComposerTrigger,
  filterSlashCommands,
  replaceTriggerRange,
  type ComposerAttachedToken,
  type ComposerMentionAgent,
} from '@/lib/composerTokens';

describe('detectComposerTrigger', () => {
  it('detects slash at start of line', () => {
    expect(detectComposerTrigger('/', 1)).toEqual({
      kind: 'slash',
      query: '',
      start: 0,
      end: 1,
    });
  });

  it('detects slash after whitespace', () => {
    expect(detectComposerTrigger('please /img', 11)).toEqual({
      kind: 'slash',
      query: 'img',
      start: 7,
      end: 11,
    });
  });

  it('detects mention after a newline', () => {
    expect(detectComposerTrigger('hello\n@lu', 9)).toEqual({
      kind: 'mention',
      query: 'lu',
      start: 6,
      end: 9,
    });
  });

  it('ignores URLs, file paths, email addresses, and repeated sigils', () => {
    expect(detectComposerTrigger('https://foo.com/bar', 19)).toBeNull();
    expect(detectComposerTrigger('a/b', 3)).toBeNull();
    expect(detectComposerTrigger('riley@polyphonic.chat', 21)).toBeNull();
    expect(detectComposerTrigger('@@', 2)).toBeNull();
    expect(detectComposerTrigger('//', 2)).toBeNull();
    expect(detectComposerTrigger('/image/foo', 10)).toBeNull();
  });

  it('respects a mid-sentence caret and returns null after a trailing space', () => {
    const mid = 'Draft @an for the Friday review';
    expect(detectComposerTrigger(mid, 9)).toEqual({
      kind: 'mention',
      query: 'an',
      start: 6,
      end: 9,
    });
    expect(detectComposerTrigger('/image ', 7)).toBeNull();
    expect(detectComposerTrigger('@luca ', 6)).toBeNull();
  });

  it('ignores queries longer than 40 characters', () => {
    const longQuery = `/${'a'.repeat(41)}`;
    expect(detectComposerTrigger(longQuery, longQuery.length)).toBeNull();
    const maxQuery = `/${'a'.repeat(40)}`;
    expect(detectComposerTrigger(maxQuery, maxQuery.length)?.query).toHaveLength(40);
  });
});

describe('replaceTriggerRange', () => {
  it('preserves text before and after the active trigger range', () => {
    const source = 'Ask @lu about the release notes';
    const trigger = detectComposerTrigger(source, 7);
    expect(trigger).not.toBeNull();
    expect(replaceTriggerRange(source, trigger!, '@Luca ')).toEqual({
      value: 'Ask @Luca  about the release notes',
      caret: 10,
    });
  });
});

describe('filterSlashCommands', () => {
  it('hides clear and details when unavailable', () => {
    const bare = filterSlashCommands(BUILT_IN_SLASH_COMMANDS, '', {
      hasTokens: false,
      hasThread: false,
    });
    expect(bare.map((c) => c.id)).not.toContain('clear');
    expect(bare.map((c) => c.id)).not.toContain('details');

    const full = filterSlashCommands(BUILT_IN_SLASH_COMMANDS, '', {
      hasTokens: true,
      hasThread: true,
    });
    expect(full.map((c) => c.id)).toContain('clear');
    expect(full.map((c) => c.id)).toContain('details');
  });

  it('ranks prefix matches ahead of substring matches', () => {
    const sample = [
      { ...BUILT_IN_SLASH_COMMANDS[0], id: 'reimage', command: '/reimage', label: '/reimage' },
      BUILT_IN_SLASH_COMMANDS[0], // /image
    ];
    const ranked = filterSlashCommands(sample, 'im', { hasTokens: false, hasThread: false });
    expect(ranked.map((c) => c.id)).toEqual(['image', 'reimage']);
  });

  it('excludes /video and its aliases while keeping active commands and /img intact', () => {
    const opts = { hasTokens: true, hasThread: true };
    expect(filterSlashCommands(BUILT_IN_SLASH_COMMANDS, '/video', opts)).toEqual([]);
    expect(filterSlashCommands(BUILT_IN_SLASH_COMMANDS, '/vid', opts)).toEqual([]);
    expect(filterSlashCommands(BUILT_IN_SLASH_COMMANDS, 'clip', opts)).toEqual([]);
    expect(filterSlashCommands(BUILT_IN_SLASH_COMMANDS, 'movie', opts)).toEqual([]);
    expect(filterSlashCommands(BUILT_IN_SLASH_COMMANDS, 'motion', opts)).toEqual([]);

    const ids = filterSlashCommands(BUILT_IN_SLASH_COMMANDS, '', opts).map((c) => c.id);
    expect(ids).toEqual([
      'image',
      'edit',
      'search',
      'remember',
      'observer',
      'details',
      'split',
      'new',
      'clear',
    ]);
    expect(filterSlashCommands(BUILT_IN_SLASH_COMMANDS, '/img', opts).map((c) => c.id)).toEqual(['image']);
  });
});

describe('buildPromptWithTokens', () => {
  it('returns the raw text unchanged when there are no attached tokens', () => {
    expect(buildPromptWithTokens('Just a thought', [])).toBe('Just a thought');
  });

  it('prepends command, skill, and context tokens without duplicating an existing @Luca mention', () => {
    const tokens: ComposerAttachedToken[] = [
      { id: 'command:image', kind: 'command', label: '/image', subtitle: 'Create', value: 'image' },
      { id: 'skill:1', kind: 'skill', label: 'Quiet Light', value: 'Quiet Light' },
      { id: 'context:project:p1', kind: 'context', label: 'Launch Film', subtitle: 'project', value: 'p1' },
      { id: 'agent:luca', kind: 'agent', label: 'Luca', value: 'Luca', agentId: 'luca' },
    ];
    const result = buildPromptWithTokens('@Luca frame a desk near a rainy window', tokens);
    expect(result).toBe(
      'Generate an image: [Skill: Quiet Light] [Context: Launch Film] @Luca frame a desk near a rainy window',
    );
    expect(result.match(/@Luca/g)).toHaveLength(1);
  });

  it('includes an attached agent mention when it is not already written in the draft', () => {
    const tokens: ComposerAttachedToken[] = [
      { id: 'agent:mira', kind: 'agent', label: 'Mira', value: 'Mira', agentId: 'mira' },
    ];
    expect(buildPromptWithTokens('check the pacing', tokens)).toBe('@Mira check the pacing');
  });
});

describe('buildPaletteEntries', () => {
  it('orders agents ahead of members when mixed, preserving relative order before context items', () => {
    const mixed: ComposerMentionAgent[] = [
      { id: 'member:sam', name: 'Sam', kind: 'member', role: 'Member' },
      { id: 'luca', name: 'Luca', kind: 'agent', role: 'Agent' },
      { id: 'member:maya', name: 'Maya Lin', kind: 'member', role: 'Owner' },
      { id: 'anima', name: 'Anima', role: 'Agent' },
    ];
    const entries = buildPaletteEntries({
      kind: 'mention',
      query: '',
      agents: mixed,
      contextItems: [{ id: 'p1', kind: 'project', label: 'Launch Film' }],
    });
    expect(entries.map((entry) => entry.key)).toEqual([
      'agent:luca',
      'agent:anima',
      'agent:member:sam',
      'agent:member:maya',
      'context:project:p1',
    ]);
    expect(
      entries
        .filter((entry): entry is Extract<typeof entry, { type: 'agent' }> => entry.type === 'agent')
        .map((entry) => entry.agent.kind ?? 'agent'),
    ).toEqual(['agent', 'agent', 'member', 'member']);
  });

  it('keeps agents-only mention lists unchanged with no members', () => {
    const agentsOnly: ComposerMentionAgent[] = [
      { id: 'luca', name: 'Luca', role: 'Resident' },
      { id: 'mira', name: 'Mira', kind: 'agent', role: 'Resident' },
    ];
    const entries = buildPaletteEntries({
      kind: 'mention',
      query: '',
      agents: agentsOnly,
    });
    expect(entries.map((entry) => entry.key)).toEqual(['agent:luca', 'agent:mira']);
    expect(entries.some((entry) => entry.type === 'agent' && entry.agent.kind === 'member')).toBe(false);
  });

  it('matches both agents and members by query while keeping agents ordered first', () => {
    const mixed: ComposerMentionAgent[] = [
      { id: 'member:maya', name: 'Maya Lin', kind: 'member', role: 'Member' },
      { id: 'anima', name: 'Anima', kind: 'agent', role: 'Agent' },
      { id: 'luca', name: 'Luca', kind: 'agent', role: 'Agent' },
      { id: 'member:sam', name: 'Sam', kind: 'member', role: 'Member' },
    ];
    const entries = buildPaletteEntries({
      kind: 'mention',
      query: 'ma',
      agents: mixed,
    });
    expect(entries.map((entry) => (entry.type === 'agent' ? entry.agent.id : entry.key))).toEqual([
      'anima',
      'member:maya',
    ]);

    const memberOnly = buildPaletteEntries({
      kind: 'mention',
      query: 'sam',
      agents: mixed,
    });
    expect(memberOnly.map((entry) => (entry.type === 'agent' ? entry.agent.id : entry.key))).toEqual([
      'member:sam',
    ]);
  });
});
