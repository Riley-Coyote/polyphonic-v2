import { describe, expect, it } from 'vitest';
import {
  extractBrandMarkCells,
  extractGridCells,
  MNEMOS_BRAND_MARK_PALETTE,
  MNEMOS_BRAND_MARK_ROWS,
  MNEMOS_BRAND_MARK_STEP_ROWS,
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

  it('defines both mirrored multicolor frames of the canonical Mnemos brand creature (5c01d6) matching the mnemos.world favicon on an exact 9x8 grid', () => {
    const expectedPaletteHexes = new Set(Object.values(MNEMOS_BRAND_MARK_PALETTE));
    for (const rows of [MNEMOS_BRAND_MARK_ROWS, MNEMOS_BRAND_MARK_STEP_ROWS]) {
      expect(rows).toHaveLength(CREATURE_ROWS);
      for (const row of rows) {
        expect(row).toHaveLength(CREATURE_COLS);
        for (let x = 0; x < CREATURE_COLS; x += 1) {
          expect(row[x]).toBe(row[CREATURE_COLS - 1 - x]);
        }
      }
      const cells = extractBrandMarkCells(rows);
      expect(cells).toHaveLength(42);
      const usedHexes = new Set(cells.map((c) => c.hex));
      expect(usedHexes).toEqual(expectedPaletteHexes);
    }
    // Upper body (rows 0..4) and feet (row 7) stay anchored while rows 5..6 perform the two-step move
    for (const y of [0, 1, 2, 3, 4, 7]) {
      expect(MNEMOS_BRAND_MARK_STEP_ROWS[y]).toBe(MNEMOS_BRAND_MARK_ROWS[y]);
    }
    expect(MNEMOS_BRAND_MARK_STEP_ROWS[5]).not.toBe(MNEMOS_BRAND_MARK_ROWS[5]);
    expect(MNEMOS_BRAND_MARK_STEP_ROWS[6]).not.toBe(MNEMOS_BRAND_MARK_ROWS[6]);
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
