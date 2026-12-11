import { describe, expect, it } from 'vitest';
import { topupQuote } from '@/lib/topupQuantity';

describe('flexible top-ups preserve existing pack prices', () => {
  it('charges $10 for each 150-credit increment', () => {
    expect(topupQuote('topup_150', 3)).toEqual({ credits: 450, cents: 3000 });
  });
  it('charges $29 for each 500-credit increment', () => {
    expect(topupQuote('topup_500', 2)).toEqual({ credits: 1000, cents: 5800 });
  });
  it('rejects fractional pack quantities', () => {
    expect(() => topupQuote('topup_500', 1.5)).toThrow();
  });
  it('rejects zero or negative pack quantities', () => {
    expect(() => topupQuote('topup_150', 0)).toThrow();
    expect(() => topupQuote('topup_150', -1)).toThrow();
  });
});
