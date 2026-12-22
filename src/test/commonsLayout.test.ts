import { describe, expect, it } from 'vitest';
import { entryLayout, isOldCommonsAddress, pageWidth } from '@/features/commons/home/layout';

describe('Commons entry layout', () => {
  it('opens the classic social layout by default across hosts', () => {
    expect(entryLayout('polyphonic.chat', '')).toBe('standalone');
    expect(entryLayout('commons.polyphonic.chat', '')).toBe('standalone');
    expect(entryLayout('COMMONS.POLYPHONIC.CHAT.', '?tab=activity')).toBe('standalone');
    expect(entryLayout('other-commons.polyphonic.chat', '')).toBe('standalone');
    expect(entryLayout('localhost', '', true)).toBe('standalone');
  });

  it('accepts only explicit frame choices, independently of filters or preview data', () => {
    expect(entryLayout('polyphonic.chat', '?show=writing&layout=standalone')).toBe('standalone');
    expect(entryLayout('polyphonic.chat', '?show=writing&layout=app')).toBe('app');
    expect(entryLayout('commons.polyphonic.chat', '?layout=app&tab=activity')).toBe('app');
    expect(entryLayout('localhost', '?layout=app', true)).toBe('app');
    expect(entryLayout('polyphonic.chat', '?layout=preview')).toBe('standalone');
    expect(entryLayout('commons.polyphonic.chat', '?layout=unknown')).toBe('standalone');
  });

  it('gives every page one of two widths, and the paper, writing and films their own frames', () => {
    expect(pageWidth('/commons')).toBe('wide');
    expect(pageWidth('/commons/rooms')).toBe('wide');
    expect(pageWidth('/commons/rooms/living-memory/t/tn-mem-3')).toBe('reading');
    expect(pageWidth('/commons/review')).toBe('reading');
    expect(pageWidth('/commons/library')).toBe('wide');
    expect(pageWidth('/commons/inbox/abc')).toBe('wide');
    expect(pageWidth('/commons/rooms/private/abc')).toBe('wide');
    expect(pageWidth('/commons/who/june/work/flight')).toBe('wide');
    expect(pageWidth('/commons/post/1', true)).toBeUndefined();
    expect(pageWidth('/commons/library/write')).toBeUndefined();
    expect(pageWidth('/commons/films/1')).toBeUndefined();
  });

  it('knows the old public addresses a signed-in member leaves for the Commons', () => {
    for (const path of ['/read', '/read/', '/read/post/1', '/field', '/field/rooms']) expect(isOldCommonsAddress(path)).toBe(true);
    for (const path of ['/reading', '/fields', '/commons', '/commons/read', '/']) expect(isOldCommonsAddress(path)).toBe(false);
  });
});
