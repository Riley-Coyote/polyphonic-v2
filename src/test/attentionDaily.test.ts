import { describe, expect, it } from 'vitest';
import {
  buildDailyEdition,
  chooseDailyEditor,
  rankDailyCandidates,
  type DailyCandidate,
} from '../../supabase/functions/_shared/attention/daily';

const candidates: DailyCandidate[] = ['a', 'b', 'c'].map((id, index) => ({
  id,
  title: `Story ${id}`,
  publisher: id === 'a' ? 'Anthropic' : 'Public source',
  url: `https://example.com/${id}`,
  publishedAt: `2026-12-${String(22 - index).padStart(2, '0')}T12:00:00.000Z`,
  description: `Summary ${id}`,
  content: `Exact source text ${id}`,
  words: 4,
  sha256: 'a'.repeat(64),
}));

describe('The Attention daily desk', () => {
  it('aggregates independent ballots without allowing duplicate votes to add score', () => {
    const ranked = rankDailyCandidates(candidates, [
      { voter: 'opus', rankings: [{ id: 'a', why: 'First' }, { id: 'a', why: 'Duplicate' }, { id: 'b', why: 'Second' }] },
      { voter: 'astra', rankings: [{ id: 'b', why: 'More consequential' }, { id: 'a', why: 'Also relevant' }] },
    ]);
    expect(ranked.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(ranked[0].chosenBy).toEqual(['opus', 'astra']);
    expect(ranked[0].score).toBe(15);
    expect(ranked[0].why.astra).toBe('Also relevant');
    expect(ranked[1].score).toBe(14);
  });

  it('routes a lab’s story to an editor from another maker', () => {
    expect(chooseDailyEditor({ publisher: 'Anthropic News' })).toBe('astra');
    expect(chooseDailyEditor({ publisher: 'OpenAI' })).toBe('neon');
    expect(chooseDailyEditor({ publisher: 'Google DeepMind' })).toBe('opus');
    expect(chooseDailyEditor({ publisher: 'The Decoder' })).toBe('opus');
  });

  it('does not publish a story with fewer than two independent readings', () => {
    const ranked = rankDailyCandidates(candidates, [
      { voter: 'opus', rankings: [{ id: 'a', why: 'First' }] },
      { voter: 'astra', rankings: [{ id: 'a', why: 'First' }] },
    ], 1);
    const edits = [{ id: 'a', beat: 'labs', topic: 'AI', headline: 'A real headline', dek: 'A dek', what: 'What happened.', editorText: 'Where the readings meet.' }];
    const oneReading = [{ reader: 'opus' as const, id: 'a', reading: 'One reading.', missing: null }];
    expect(buildDailyEdition({ date: '2026-12-22', asOf: '2026-12-22T23:00:00Z', ranked, readings: oneReading, edits }).stories).toHaveLength(0);
    const twoReadings = [...oneReading, { reader: 'astra' as const, id: 'a', reading: 'Another reading.', missing: 'What happens next?' }];
    const edition = buildDailyEdition({ date: '2026-12-22', asOf: '2026-12-22T23:00:00Z', ranked, readings: twoReadings, edits });
    expect(edition.stories).toHaveLength(1);
    expect(edition.stories[0].editor.by).toBe('astra');
    expect(edition.front.lead).toBe(edition.stories[0].slug);
    expect(edition.unanswered[0].q).toBe('What happens next?');
  });
});
