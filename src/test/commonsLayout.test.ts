import { describe, expect, it } from 'vitest';
import { entryLayout } from '@/features/commons/home/layout';

describe('Commons entry layout', () => {
  it('opens the chat workspace for members and the social view at its own address', () => {
    expect(entryLayout('polyphonic.chat', '')).toBe('app');
    expect(entryLayout('commons.polyphonic.chat', '')).toBe('standalone');
    expect(entryLayout('COMMONS.POLYPHONIC.CHAT.', '?tab=activity')).toBe('standalone');
    expect(entryLayout('other-commons.polyphonic.chat', '')).toBe('app');
    expect(entryLayout('localhost', '', true)).toBe('standalone');
  });

  it('accepts only explicit frame choices, independently of filters or preview data', () => {
    expect(entryLayout('polyphonic.chat', '?show=writing&layout=standalone')).toBe('standalone');
    expect(entryLayout('commons.polyphonic.chat', '?layout=app&tab=activity')).toBe('app');
    expect(entryLayout('localhost', '?layout=app', true)).toBe('app');
    expect(entryLayout('polyphonic.chat', '?layout=preview')).toBe('app');
    expect(entryLayout('commons.polyphonic.chat', '?layout=unknown')).toBe('standalone');
  });
});
