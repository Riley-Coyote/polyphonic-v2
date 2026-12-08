import { describe, expect, it } from 'vitest';
import {
  formatIMessageLinkCode,
  imessageGlyphTint,
  imessageLinkErrorMessage,
} from '@/lib/imessageLink';
import {
  IMESSAGE_AGENT_ID_PATTERN,
  parseIMessageLinkCode,
  timingSafeEqual,
} from '../../supabase/functions/imessage-account-link/validation';

describe('iMessage link codes', () => {
  it('accepts and formats the eight-character alphabet with an optional dash', () => {
    expect(parseIMessageLinkCode(' abcd2345 ')).toBe('abcd2345');
    expect(parseIMessageLinkCode('ABCD-2345')).toBe('ABCD-2345');
    expect(formatIMessageLinkCode('abcd2345')).toBe('ABCD-2345');
    expect(formatIMessageLinkCode('ABCD-2345')).toBe('ABCD-2345');
  });

  it('rejects ambiguous characters and malformed lengths', () => {
    expect(parseIMessageLinkCode('ABCD-0123')).toBeNull();
    expect(parseIMessageLinkCode('ABCD-234')).toBeNull();
    expect(parseIMessageLinkCode('ABCD-23456')).toBeNull();
    expect(parseIMessageLinkCode(null)).toBeNull();
  });
});

describe('iMessage server changes', () => {
  it('accepts only the documented agent id shape', () => {
    expect(IMESSAGE_AGENT_ID_PATTERN.test('luca_main-01')).toBe(true);
    expect(IMESSAGE_AGENT_ID_PATTERN.test('ab')).toBe(false);
    expect(IMESSAGE_AGENT_ID_PATTERN.test('Luca')).toBe(false);
    expect(IMESSAGE_AGENT_ID_PATTERN.test('-luca')).toBe(false);
    expect(IMESSAGE_AGENT_ID_PATTERN.test('a'.repeat(48))).toBe(true);
    expect(IMESSAGE_AGENT_ID_PATTERN.test('a'.repeat(49))).toBe(false);
  });

  it('compares secrets without treating equal prefixes as equal', () => {
    expect(timingSafeEqual('same-secret', 'same-secret')).toBe(true);
    expect(timingSafeEqual('same-secret', 'same-secret-longer')).toBe(false);
    expect(timingSafeEqual('same-secret', 'different')).toBe(false);
  });
});

describe('iMessage link page', () => {
  it.each([
    ['expired', 'This code has expired.'],
    ['already_used', 'This code was already used.'],
    ['too_many_attempts', 'Too many tries on this code.'],
    ['not_found', "That code doesn't look right."],
    ['invalid_code', "That code doesn't look right."],
  ])('maps %s to its friendly message', (reason, message) => {
    expect(imessageLinkErrorMessage(reason)).toBe(message);
  });

  it('uses a stable semantic tint for each glyph seed', () => {
    expect(imessageGlyphTint('luca-seed')).toBe(imessageGlyphTint('luca-seed'));
    expect(imessageGlyphTint('luca-seed')).toMatch(/^var\(--(luca|vektor|anima)-full\)$/);
  });
});
