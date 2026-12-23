import { describe, expect, it } from 'vitest';
import {
  extractGridCells,
  MNEMOS_BRAND_MARK_PALETTE,
  MNEMOS_BRAND_MARK_ROWS,
  MNEMOS_CREST_ROWS,
  PIXEL_MICRO_ICONS,
  resolveCommonsEnamel,
  type PixelMicroIconName,
} from '@/features/commons/components/ColonyGlyph';
import {
  buildAgentCreature,
  CREATURE_COLS,
  CREATURE_ROWS,
  resolveAgentLidAccent,
  WALLET_LOOKBOOK_COLORS,
} from '@/lib/identity/walletCard';

describe('ColonyGlyph — deterministic 9x8 Wallet Card continuity and 11x11 micro-icons', () => {
  it('defines the Mnemos crest on an exact 9x8 pixel grid', () => {
    expect(MNEMOS_CREST_ROWS).toHaveLength(CREATURE_ROWS);
    for (const row of MNEMOS_CREST_ROWS) {
      expect(row).toHaveLength(CREATURE_COLS);
    }
    expect(extractGridCells(MNEMOS_CREST_ROWS).length).toBeGreaterThan(20);
  });

  it('defines the canonical Mnemos brand creature (5c01d6 mirrored speckle with solid legs) on a symmetric 9x8 grid', () => {
    expect(MNEMOS_BRAND_MARK_ROWS).toHaveLength(CREATURE_ROWS);
    let lit = 0;
    const keys = new Set(Object.keys(MNEMOS_BRAND_MARK_PALETTE));
    const counts = new Map<string, number>();
    for (let y = 0; y < CREATURE_ROWS; y += 1) {
      const row = MNEMOS_BRAND_MARK_ROWS[y] ?? '';
      expect(row).toHaveLength(CREATURE_COLS);
      for (let x = 0; x < CREATURE_COLS; x += 1) {
        const ch = row[x];
        // Horizontally mirrored symmetry
        expect(ch).toBe(row[CREATURE_COLS - 1 - x]);
        if (ch !== '.') {
          expect(keys.has(ch)).toBe(true);
          lit += 1;
          counts.set(ch, (counts.get(ch) ?? 0) + 1);
          // No orthogonally touching cells share a color in the body or at the hip seam
          if (x + 1 < CREATURE_COLS && row[x + 1] !== '.') {
            expect(row[x + 1]).not.toBe(ch);
          }
          const isOuterLegVertical = y >= 5 && (x === 0 || x === CREATURE_COLS - 1);
          if (!isOuterLegVertical && y + 1 < CREATURE_ROWS && MNEMOS_BRAND_MARK_ROWS[y + 1][x] !== '.') {
            expect(MNEMOS_BRAND_MARK_ROWS[y + 1][x]).not.toBe(ch);
          }
        }
      }
    }
    expect(lit).toBe(42);
    // All five palette colors are represented cleanly
    expect(counts.size).toBe(5);
    // Solid outer legs (rows 5..7, cols 0 and 8)
    const outerLegColor = MNEMOS_BRAND_MARK_ROWS[5][0];
    expect(MNEMOS_BRAND_MARK_ROWS[6][0]).toBe(outerLegColor);
    expect(MNEMOS_BRAND_MARK_ROWS[7][0]).toBe(outerLegColor);
    expect(MNEMOS_BRAND_MARK_ROWS[5][8]).toBe(outerLegColor);
    expect(MNEMOS_BRAND_MARK_ROWS[6][8]).toBe(outerLegColor);
    expect(MNEMOS_BRAND_MARK_ROWS[7][8]).toBe(outerLegColor);
    // Solid inner legs (row 5 cols 3/5 and row 6 cols 2/6)
    const innerLegColor = MNEMOS_BRAND_MARK_ROWS[5][3];
    expect(MNEMOS_BRAND_MARK_ROWS[6][2]).toBe(innerLegColor);
    expect(MNEMOS_BRAND_MARK_ROWS[5][5]).toBe(innerLegColor);
    expect(MNEMOS_BRAND_MARK_ROWS[6][6]).toBe(innerLegColor);
  });

  it('defines every micro-icon on an exact 11x11 grid with non-empty geometry', () => {
    const names = Object.keys(PIXEL_MICRO_ICONS) as PixelMicroIconName[];
    expect(names.length).toBeGreaterThanOrEqual(18);
    for (const name of names) {
      const rows = PIXEL_MICRO_ICONS[name];
      expect(rows, `${name} row count`).toHaveLength(11);
      for (const row of rows) {
        expect(row, `${name} col width`).toHaveLength(11);
      }
      expect(extractGridCells(rows).length, `${name} lit cells`).toBeGreaterThan(6);
    }
  });

  it('matches the canonical Wallet Card enamel accent and creature deterministically', () => {
    const validHexes = new Set(WALLET_LOOKBOOK_COLORS.map((c) => c.hex));
    const lucaEnamel = resolveCommonsEnamel('polyphonic::luca::canonical::v1', 'luca');
    const walletLuca = resolveAgentLidAccent({ handle: 'luca', glyphSeed: 'polyphonic::luca::canonical::v1' }).hex;
    expect(lucaEnamel).toBe(walletLuca);
    expect(validHexes.has(lucaEnamel)).toBe(true);

    const a = buildAgentCreature({ seed: 'opus-5-5', handle: 'opus-5-5' });
    const b = buildAgentCreature({ seed: 'opus-5-5', handle: 'opus-5-5' });
    expect(a.bodyId).toBe(b.bodyId);
    expect(a.cells.length).toBe(b.cells.length);
  });
});
