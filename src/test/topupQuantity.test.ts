import { describe, expect, it } from 'vitest';
import { topupQuote } from '@/lib/topupQuantity';

describe('flexible top-ups preserve existing pack prices', () => {
  it('charges $15 for each 500-credit pack', () => {
    expect(topupQuote('topup_500', 3)).toEqual({ credits: 1500, cents: 4500 });
  });
  it('charges $25 for each 1,000-credit pack', () => {
    expect(topupQuote('topup_1000', 2)).toEqual({ credits: 2000, cents: 5000 });
  });
  it('rejects fractional pack quantities', () => {
    expect(() => topupQuote('topup_500', 1.5)).toThrow();
  });
  it('rejects zero or negative pack quantities', () => {
    expect(() => topupQuote('topup_500', 0)).toThrow();
    expect(() => topupQuote('topup_500', -1)).toThrow();
  });
});
