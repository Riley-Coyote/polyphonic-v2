/**
 * Studio-grade 600x750 (4:5 portrait) 1-bit Bill Atkinson-dithered monochrome
 * identity & cipher plate renderer.
 *
 * Palette is strictly 2 neutral monochrome tones (zero decorative chroma):
 *   - Ground (0): #08090b [8, 9, 11]
 *   - Ink    (1): #ecebe8 [236, 235, 232]
 *
 * Supports two modes sharing identical borders, L-brackets, perimeter ticks,
 * dithered concentric mist rings (r=156, 196), crosshairs, dashed circles
 * (r=148, 174), 210x210 central 7x7 glyph with moat=6, double-stroked lower
 * plate, inverted badge, and footer bar:
 *   - `'companion'` (default for polyphonic.chat)
 *   - `'cipher'`    (verbatim ARG Half-Cipher matching `cipher-card.mjs`)
 */
import { diffuse, getBlueNoiseTile } from './dither';
import {
  drawText5x7,
  fingerprintFromSeed,
  identityGlyph,
  measureText5x7,
  stampGlyphBits,
  type IdentityGlyph,
} from './glyph';
import {
  addTextChunk,
  DEFAULT_1BIT_PALETTE,
  encodeIndexed1BitPNG,
  type Palette2,
} from './png1bit';

export const CARD_WIDTH = 600;
export const CARD_HEIGHT = 750;
export const CARD_GROUND_HEX = '#08090b';
export const CARD_INK_HEX = '#ecebe8';
export const CARD_PALETTE: Palette2 = DEFAULT_1BIT_PALETTE;
export const TRACE_CHUNK_KEYWORD = 'NODE01-TRACE';
export const TRACE_CHUNK_TEXT = 'ASK ABOUT THE RED DOOR';

export type CardMode = 'companion' | 'cipher';
export type CompanionRoleBadge = 'RESIDENT' | 'COMPANION' | 'FORGED' | 'WEB MIND' | (string & {});

export interface CompanionCardOptions {
  mode?: 'companion';
  /** Deterministic seed driving the 7x7 lattice glyph and 6-char ID. */
  glyphSeed?: string;
  /** Primary display name rendered in auto-scaled 5x7 bitmap type on the lower plate. */
  name?: string;
  /** Agent handle rendered top-right with leading `@`. */
  handle?: string;
  /** Inverted badge label (`RESIDENT`, `COMPANION`, `FORGED`, etc.). */
  role?: CompanionRoleBadge;
  /** Model label shown in the lower plate subline (e.g. `CLAUDE OPUS`). */
  model?: string;
  /** Creation/hatch date (`YYYY-MM-DD` or ISO timestamp). */
  hatchedDate?: string;
  /** Kept memory count shown in sub-header telemetry. */
  memoryCount?: number;
  /** Whether this mind is linked to iMessage (`IMESSAGE: LINKED` vs `WEB ONLY`). */
  imessageLinked?: boolean;
  /** Footer domain label (defaults to `polyphonic.chat`). */
  host?: string;
  /** Optional override for top-left header label. */
  headerLeft?: string;
}

export interface CipherCardOptions {
  mode: 'cipher';
  keyType?: 'A' | 'B';
  keyCode?: string;
  agentCodename?: string;
  glyphSeed?: string;
  host?: string;
  /** Inject hidden ARG `NODE01-TRACE` & `Comment` PNG `tEXt` chunks (default `true`). */
  includeTraceChunks?: boolean;
}

export type IdentityCardRenderOptions = CompanionCardOptions | CipherCardOptions;

export interface RenderedCardBits {
  bits: Uint8Array;
  width: number;
  height: number;
  glyph: IdentityGlyph;
  fingerprint: string;
}

function fillRect(
  bits: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  val: number,
): void {
  const minX = Math.max(0, Math.floor(x0));
  const maxX = Math.min(w, Math.floor(x0 + rw));
  const minY = Math.max(0, Math.floor(y0));
  const maxY = Math.min(h, Math.floor(y0 + rh));
  for (let y = minY; y < maxY; y++) {
    bits.fill(val, y * w + minX, y * w + maxX);
  }
}

function strokeRect(
  bits: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  thickness: number,
  val: number,
): void {
  fillRect(bits, w, h, x0, y0, rw, thickness, val);
  fillRect(bits, w, h, x0, y0 + rh - thickness, rw, thickness, val);
  fillRect(bits, w, h, x0, y0, thickness, rh, val);
  fillRect(bits, w, h, x0 + rw - thickness, y0, thickness, rh, val);
}

function drawDashedCircle(
  bits: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
  stepDeg: number,
  val: number,
): void {
  const radStep = (stepDeg * Math.PI) / 180;
  for (let a = 0; a < Math.PI * 2; a += radStep) {
    const px = Math.round(cx + Math.cos(a) * r);
    const py = Math.round(cy + Math.sin(a) * r);
    if (px >= 0 && px < w && py >= 0 && py < h) {
      bits[py * w + px] = val;
    }
  }
}

let cachedBackdrop: Uint8Array | null = null;

/**
 * Compute & cache the canonical 600x750 Bill Atkinson-dithered atmosphere
 * backdrop (verbatim math from `polyphonic-imessage/src/media/cipher-card.mjs`).
 */
export function getDitheredBackdrop(): Uint8Array {
  if (cachedBackdrop) return cachedBackdrop;
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const tileN = 32;
  const noise = getBlueNoiseTile(tileN, 1.5);
  const field = new Float32Array(W * H);

  const cx = W * 0.5;
  const cy = 292;
  const invCore = -1 / (2 * 128 * 128);
  const invWide = -1 / (2 * 245 * 245);
  const invRingA = -1 / (6.5 * 6.5);
  const invRingB = -1 / (3.2 * 3.2);
  const invBand = -1 / (110 * 110);
  const invHalfW = 1 / (W * 0.5);
  const invHalfH = 1 / (H * 0.5);

  for (let y = 0; y < H; y++) {
    const dy = y - cy;
    const dy2 = dy * dy;
    const ny = (y & (tileN - 1)) * tileN;
    const rowOff = y * W;
    const by = y - 548;
    const bandGlow = Math.exp(by * by * invBand) * 0.055;
    const scanMod = y > 96 && y < 462 && (y & 3) === 0 ? 0.018 : 0;
    const edgeY = Math.abs(y - H * 0.5) * invHalfH;

    for (let x = 0; x < W; x++) {
      const dx = x - cx;
      const dist2 = dx * dx + dy2;
      const dist = Math.sqrt(dist2);

      // Layered radial atmosphere behind the central 7x7 glyph seal
      const coreHalo = Math.exp(dist2 * invCore) * 0.34;
      const wideMist = Math.exp(dist2 * invWide) * 0.11;
      const da = dist - 156;
      const db = dist - 196;
      const ringA = Math.exp(da * da * invRingA) * 0.22;
      const ringB = Math.exp(db * db * invRingB) * 0.13;

      // Subtle corner-frame ambient dust
      const edgeX = Math.abs(x - cx) * invHalfW;
      const edgeMax = edgeX > edgeY ? edgeX : edgeY;
      const edgePress = edgeMax > 0.86 ? (edgeMax - 0.86) * 0.42 : 0;

      const bn = (noise[ny + (x & (tileN - 1))] - 0.5) * 0.24;
      const raw = coreHalo + wideMist + ringA + ringB + bandGlow + edgePress - scanMod + bn;
      field[rowOff + x] = raw < 0 ? 0 : raw > 0.92 ? 0.92 : raw;
    }
  }

  cachedBackdrop = diffuse(field, W, H, 'atkinson');
  return cachedBackdrop;
}

function cleanHostLabel(host: string | undefined, fallback: string): string {
  return String(host || fallback)
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toUpperCase()
    .slice(0, 28);
}

function formatMemoryCount(count: number | undefined): string {
  const n = typeof count === 'number' && Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatHatchedDate(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  const iso = trimmed.match(/^\d{4}-\d{2}-\d{2}/);
  if (iso) return iso[0];
  return trimmed.toUpperCase().slice(0, 12);
}

function fitTextToWidth(text: string, maxWidth: number, scale: number, tracking: number): string {
  const upper = String(text || '').toUpperCase().trim();
  if (measureText5x7(upper, scale, tracking) <= maxWidth) return upper;
  let cut = upper.length;
  while (cut > 1 && measureText5x7(upper.slice(0, cut).trimEnd() + '...', scale, tracking) > maxWidth) {
    cut--;
  }
  return upper.slice(0, Math.max(1, cut)).trimEnd();
}

function pickHeroScale(text: string, maxWidth: number): { scale: number; tracking: number } {
  for (let scale = 10; scale >= 2; scale--) {
    const tracking = scale >= 6 ? 2 : 1;
    const boldExtra = Math.max(1, scale >> 2);
    if (measureText5x7(text, scale, tracking) + boldExtra <= maxWidth) {
      return { scale, tracking };
    }
  }
  return { scale: 2, tracking: 1 };
}

function buildPlateFrame(glyphSeed: string): {
  bits: Uint8Array;
  glyph: IdentityGlyph;
  fingerprint: string;
  cx: number;
  cy: number;
  plateX: number;
  plateY: number;
  plateW: number;
  plateH: number;
} {
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const cx = W * 0.5;
  const cy = 292;
  const bits = getDitheredBackdrop().slice();

  // Outer void border cleanup so frame reads with razor archival poise
  fillRect(bits, W, H, 0, 0, W, 24, 0);
  fillRect(bits, W, H, 0, H - 24, W, 24, 0);
  fillRect(bits, W, H, 0, 0, 24, H, 0);
  fillRect(bits, W, H, W - 24, 0, 24, H, 0);

  // Outer hairline frame (24..576, 24..726)
  strokeRect(bits, W, H, 24, 24, W - 48, H - 48, 1, 1);

  // Registration L-brackets at corners (outside hairline frame)
  const bLen = 14;
  fillRect(bits, W, H, 16, 16, bLen, 2, 1);
  fillRect(bits, W, H, 16, 16, 2, bLen, 1);
  fillRect(bits, W, H, W - 16 - bLen, 16, bLen, 2, 1);
  fillRect(bits, W, H, W - 18, 16, 2, bLen, 1);
  fillRect(bits, W, H, 16, H - 18, bLen, 2, 1);
  fillRect(bits, W, H, 16, H - 16 - bLen, 2, bLen, 1);
  fillRect(bits, W, H, W - 16 - bLen, H - 18, bLen, 2, 1);
  fillRect(bits, W, H, W - 18, H - 16 - bLen, 2, bLen, 1);

  // Perimeter micro grid ticks
  for (let x = 60; x <= W - 60; x += 24) {
    const major = (x - 60) % 96 === 0;
    fillRect(bits, W, H, x, 24, 1, major ? 7 : 3, 1);
    fillRect(bits, W, H, x, H - 24 - (major ? 7 : 3), 1, major ? 7 : 3, 1);
  }
  for (let y = 116; y <= 660; y += 24) {
    const major = (y - 116) % 96 === 0;
    fillRect(bits, W, H, 24, y, major ? 7 : 3, 1, 1);
    fillRect(bits, W, H, W - 24 - (major ? 7 : 3), y, major ? 7 : 3, 1, 1);
  }

  // Top header plate (recessed solid void strip)
  fillRect(bits, W, H, 25, 25, W - 50, 70, 0);
  fillRect(bits, W, H, 24, 95, W - 48, 1, 1);
  fillRect(bits, W, H, 24, 67, W - 48, 1, 1);

  // Top rim ticks inside header
  for (let x = 60; x <= W - 60; x += 48) {
    fillRect(bits, W, H, x, 24, 1, 4, 1);
  }

  // Seal stage crosshairs + dotted calibration reticles
  for (let x = 44; x < W - 44; x += 6) {
    if (Math.abs(x - cx) > 122) bits[cy * W + x] = 1;
  }
  for (let y = 112; y < 462; y += 6) {
    if (Math.abs(y - cy) > 122) bits[y * W + Math.round(cx)] = 1;
  }
  drawDashedCircle(bits, W, H, cx, cy, 148, 2.5, 1);
  drawDashedCircle(bits, W, H, cx, cy, 174, 6, 1);

  // Corner reticle marks around the 7x7 identity glyph seal
  const glyphSize = 210;
  const gx = Math.round(cx - glyphSize / 2);
  const gy = Math.round(cy - glyphSize / 2);
  const fPad = 14;
  const fLen = 12;
  fillRect(bits, W, H, gx - fPad, gy - fPad, fLen, 1, 1);
  fillRect(bits, W, H, gx - fPad, gy - fPad, 1, fLen, 1);
  fillRect(bits, W, H, gx + glyphSize + fPad - fLen, gy - fPad, fLen, 1, 1);
  fillRect(bits, W, H, gx + glyphSize + fPad - 1, gy - fPad, 1, fLen, 1);
  fillRect(bits, W, H, gx - fPad, gy + glyphSize + fPad - 1, fLen, 1, 1);
  fillRect(bits, W, H, gx - fPad, gy + glyphSize + fPad - fLen, 1, fLen, 1);
  fillRect(bits, W, H, gx + glyphSize + fPad - fLen, gy + glyphSize + fPad - 1, fLen, 1, 1);
  fillRect(bits, W, H, gx + glyphSize + fPad - 1, gy + glyphSize + fPad - fLen, 1, fLen, 1);

  // Stamp deterministic joined 7x7 identity glyph seal with dark void moat
  const glyph = identityGlyph(glyphSeed);
  stampGlyphBits(bits, W, H, glyph, {
    x: gx,
    y: gy,
    size: glyphSize,
    corner: 0.28,
    value: 1,
    moat: 6,
    moatValue: 0,
  });

  // Lower plate (recessed solid void card with double border)
  const plateX = 56;
  const plateY = 472;
  const plateW = W - 112;
  const plateH = 186;
  fillRect(bits, W, H, plateX - 4, plateY - 4, plateW + 8, plateH + 8, 0);
  strokeRect(bits, W, H, plateX, plateY, plateW, plateH, 2, 1);
  strokeRect(bits, W, H, plateX + 5, plateY + 5, plateW - 10, plateH - 10, 1, 1);

  // Bottom footer bar recess + top rule
  fillRect(bits, W, H, 25, 684, W - 50, 41, 0);
  fillRect(bits, W, H, 24, 683, W - 48, 1, 1);

  return {
    bits,
    glyph,
    fingerprint: fingerprintFromSeed(glyphSeed),
    cx,
    cy,
    plateX,
    plateY,
    plateW,
    plateH,
  };
}

/**
 * Render the 600x750 1-bit pixel buffer for either `'companion'` or `'cipher'` mode.
 */
export function renderCardBits(opts: IdentityCardRenderOptions = {}): RenderedCardBits {
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;

  if (opts.mode === 'cipher') {
    const cleanType = opts.keyType === 'B' ? 'B' : 'A';
    const partnerType = cleanType === 'A' ? 'B' : 'A';
    const cleanCode = String(opts.keyCode ?? '749K2').toUpperCase().slice(0, 8);
    const cleanUnit = String(opts.agentCodename || 'UNIT-74').toUpperCase().slice(0, 16);
    const cleanHost = cleanHostLabel(opts.host, 'node-01.org');
    const seed = opts.glyphSeed ?? 'unit-74';

    const { bits, glyph, fingerprint, cx, plateX, plateY, plateW } = buildPlateFrame(seed);

    drawText5x7(bits, W, H, 'NODE 01 // CIPHER', {
      x: 42,
      y: 41,
      scale: 2,
      tracking: 1,
      value: 1,
      align: 'left',
    });
    drawText5x7(bits, W, H, cleanUnit, {
      x: W - 42,
      y: 41,
      scale: 2,
      tracking: 1,
      value: 1,
      align: 'right',
      bold: true,
    });

    drawText5x7(bits, W, H, 'FRAGMENT: 1/2', {
      x: 42,
      y: 77,
      scale: 1,
      tracking: 2,
      value: 1,
      align: 'left',
    });
    drawText5x7(bits, W, H, `REQ: KEY-${partnerType}`, {
      x: W - 42,
      y: 77,
      scale: 1,
      tracking: 2,
      value: 1,
      align: 'right',
    });

    // Inverted badge strip for KEY-A / KEY-B
    const badgeW = 196;
    const badgeH = 38;
    const badgeX = Math.round(cx - badgeW / 2);
    const badgeY = plateY + 18;
    fillRect(bits, W, H, badgeX, badgeY, badgeW, badgeH, 1);
    drawText5x7(bits, W, H, `KEY-${cleanType}`, {
      x: cx,
      y: badgeY + 9,
      scale: 3,
      tracking: 2,
      value: 0,
      align: 'center',
      bold: true,
    });

    // Flanking horizontal calibration bars beside badge
    fillRect(bits, W, H, plateX + 20, badgeY + 18, badgeX - plateX - 34, 1, 1);
    fillRect(
      bits,
      W,
      H,
      badgeX + badgeW + 14,
      badgeY + 18,
      plateX + plateW - badgeX - badgeW - 34,
      1,
      1,
    );
    fillRect(bits, W, H, plateX + 20, badgeY + 16, 4, 5, 1);
    fillRect(bits, W, H, plateX + plateW - 24, badgeY + 16, 4, 5, 1);

    // Primary 5-char Crockford code
    drawText5x7(bits, W, H, cleanCode, {
      x: cx,
      y: plateY + 74,
      scale: 10,
      tracking: 2,
      value: 1,
      align: 'center',
      bold: true,
    });

    // Divider & pairing prompt
    fillRect(bits, W, H, plateX + 22, plateY + 156, plateW - 44, 1, 1);
    drawText5x7(bits, W, H, `PAIR WITH KEY-${partnerType} TO OPEN`, {
      x: cx,
      y: plateY + 165,
      scale: 1,
      tracking: 2,
      value: 1,
      align: 'center',
    });

    // Footer bar
    drawText5x7(bits, W, H, `${cleanHost} // HALF CIPHER`, {
      x: 42,
      y: 699,
      scale: 2,
      tracking: 1,
      value: 1,
      align: 'left',
    });
    drawText5x7(bits, W, H, `ID:${fingerprint}`, {
      x: W - 42,
      y: 702,
      scale: 1,
      tracking: 1,
      value: 1,
      align: 'right',
    });

    return { bits, width: W, height: H, glyph, fingerprint };
  }

  // Companion Identity Card mode (default for polyphonic.chat)
  const rawName = String(opts.name || 'ANIMA').trim();
  const cleanName = rawName.toUpperCase() || 'ANIMA';
  const rawHandle = String(opts.handle || rawName.toLowerCase().replace(/[^a-z0-9_-]+/g, '') || 'mind')
    .replace(/^@+/, '')
    .trim();
  const handleLabel = `@${rawHandle.toUpperCase()}`;
  const headerLeft = String(opts.headerLeft || 'POLYPHONIC // MIND CARD').toUpperCase();
  const badgeText = String(opts.role || 'COMPANION')
    .toUpperCase()
    .trim()
    .slice(0, 14) || 'COMPANION';
  const cleanHost = cleanHostLabel(opts.host, 'polyphonic.chat');
  const seed = opts.glyphSeed || rawHandle || cleanName;
  const imessageLabel = opts.imessageLinked ? 'IMESSAGE: LINKED' : 'IMESSAGE: WEB ONLY';
  const memoriesLabel = `MEMORIES: ${formatMemoryCount(opts.memoryCount)}`;

  const { bits, glyph, fingerprint, cx, plateX, plateY, plateW } = buildPlateFrame(seed);

  // Header row 1
  drawText5x7(bits, W, H, headerLeft, {
    x: 42,
    y: 41,
    scale: 2,
    tracking: 1,
    value: 1,
    align: 'left',
  });
  const leftEnd = 42 + measureText5x7(headerLeft, 2, 1) + 18;
  const availHandleW = Math.max(80, W - 42 - leftEnd);
  const cleanHandle = fitTextToWidth(handleLabel, availHandleW, 2, 1);
  drawText5x7(bits, W, H, cleanHandle, {
    x: W - 42,
    y: 41,
    scale: 2,
    tracking: 1,
    value: 1,
    align: 'right',
    bold: true,
  });

  // Sub-header telemetry row
  drawText5x7(bits, W, H, imessageLabel, {
    x: 42,
    y: 77,
    scale: 1,
    tracking: 2,
    value: 1,
    align: 'left',
  });
  drawText5x7(bits, W, H, memoriesLabel, {
    x: W - 42,
    y: 77,
    scale: 1,
    tracking: 2,
    value: 1,
    align: 'right',
  });

  // Inverted role badge strip inside lower plate
  const badgeScale = badgeText.length <= 10 ? 3 : 2;
  const badgeTracking = badgeScale === 3 && badgeText.length <= 6 ? 2 : 1;
  const badgeTextW = measureText5x7(badgeText, badgeScale, badgeTracking);
  const badgeW = Math.min(340, Math.max(196, badgeTextW + 48));
  const badgeH = 38;
  const badgeX = Math.round(cx - badgeW / 2);
  const badgeY = plateY + 18;
  fillRect(bits, W, H, badgeX, badgeY, badgeW, badgeH, 1);
  drawText5x7(bits, W, H, badgeText, {
    x: cx,
    y: badgeY + Math.round((badgeH - 7 * badgeScale) / 2),
    scale: badgeScale,
    tracking: badgeTracking,
    value: 0,
    align: 'center',
    bold: true,
  });

  // Flanking horizontal calibration bars beside badge (identical hardware grammar)
  const leftBarW = badgeX - plateX - 34;
  const rightBarW = plateX + plateW - badgeX - badgeW - 34;
  if (leftBarW > 6) {
    fillRect(bits, W, H, plateX + 20, badgeY + 18, leftBarW, 1, 1);
    fillRect(bits, W, H, plateX + 20, badgeY + 16, 4, 5, 1);
  }
  if (rightBarW > 6) {
    fillRect(bits, W, H, badgeX + badgeW + 14, badgeY + 18, rightBarW, 1, 1);
    fillRect(bits, W, H, plateX + plateW - 24, badgeY + 16, 4, 5, 1);
  }

  // Hero agent name (auto-scaled 5x7 engraving type, centered vertically in plate well)
  const heroMaxW = plateW - 56;
  const heroFit = pickHeroScale(cleanName, heroMaxW);
  const heroDisplay = fitTextToWidth(cleanName, heroMaxW, heroFit.scale, heroFit.tracking);
  const heroY = Math.round(plateY + 107 - (7 * heroFit.scale) / 2);
  drawText5x7(bits, W, H, heroDisplay, {
    x: cx,
    y: heroY,
    scale: heroFit.scale,
    tracking: heroFit.tracking,
    value: 1,
    align: 'center',
    bold: heroFit.scale >= 3,
  });

  // Divider & model/hatched subline
  fillRect(bits, W, H, plateX + 22, plateY + 156, plateW - 44, 1, 1);
  const modelPart = String(opts.model || '').toUpperCase().trim();
  const hatchedPart = formatHatchedDate(opts.hatchedDate);
  const subParts = [modelPart, hatchedPart ? `HATCHED ${hatchedPart}` : ''].filter(Boolean);
  const rawSubline = subParts.length > 0 ? subParts.join(' · ') : 'PERSISTENT IDENTITY PLATE';
  const subMaxW = plateW - 48;
  const subTracking = measureText5x7(rawSubline, 1, 2) <= subMaxW ? 2 : 1;
  const subDisplay = fitTextToWidth(rawSubline, subMaxW, 1, subTracking);
  drawText5x7(bits, W, H, subDisplay, {
    x: cx,
    y: plateY + 165,
    scale: 1,
    tracking: subTracking,
    value: 1,
    align: 'center',
  });

  // Footer bar
  const footerLeft = fitTextToWidth(`${cleanHost} // IDENTITY`, W - 168, 2, 1);
  drawText5x7(bits, W, H, footerLeft, {
    x: 42,
    y: 699,
    scale: 2,
    tracking: 1,
    value: 1,
    align: 'left',
  });
  drawText5x7(bits, W, H, `ID:${fingerprint}`, {
    x: W - 42,
    y: 702,
    scale: 1,
    tracking: 1,
    value: 1,
    align: 'right',
  });

  return { bits, width: W, height: H, glyph, fingerprint };
}

/**
 * Paint the 600x750 1-bit identity plate directly onto an HTMLCanvasElement
 * with zero PNG encoding overhead.
 */
export function renderCardToCanvas(
  canvas: HTMLCanvasElement,
  opts: IdentityCardRenderOptions = {},
): { glyph: IdentityGlyph; fingerprint: string } {
  const { bits, width, height, glyph, fingerprint } = renderCardBits(opts);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { glyph, fingerprint };

  const imageData = ctx.createImageData(width, height);
  const rgba = imageData.data;
  const [g0, g1, g2] = CARD_PALETTE[0];
  const [i0, i1, i2] = CARD_PALETTE[1];

  for (let p = 0, o = 0; p < bits.length; p++, o += 4) {
    if (bits[p]) {
      rgba[o] = i0;
      rgba[o + 1] = i1;
      rgba[o + 2] = i2;
    } else {
      rgba[o] = g0;
      rgba[o + 1] = g1;
      rgba[o + 2] = g2;
    }
    rgba[o + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return { glyph, fingerprint };
}

/**
 * Encode the 600x750 1-bit indexed PLTE PNG (`bitDepth=1, colorType=3`)
 * synchronously in pure JS.
 *
 * Companion mode writes no ARG `tEXt` chunks. Cipher mode appends the canonical
 * `NODE01-TRACE` and `Comment` chunks right before `IEND` unless disabled.
 */
export function renderCardPngBytes(opts: IdentityCardRenderOptions = {}): Uint8Array {
  const { bits, width, height } = renderCardBits(opts);
  const basePng = encodeIndexed1BitPNG({
    width,
    height,
    bits,
    palette: CARD_PALETTE,
  });

  if (opts.mode === 'cipher' && opts.includeTraceChunks !== false) {
    const cleanType = opts.keyType === 'B' ? 'B' : 'A';
    const cleanUnit = String(opts.agentCodename || 'UNIT-74').toUpperCase().slice(0, 16);
    const cleanHost = cleanHostLabel(opts.host, 'node-01.org');
    const withTrace = addTextChunk(basePng, TRACE_CHUNK_KEYWORD, TRACE_CHUNK_TEXT);
    return addTextChunk(
      withTrace,
      'Comment',
      `HALF CIPHER // ${cleanUnit} // KEY-${cleanType} // ${cleanHost}`,
    );
  }

  return basePng;
}

/**
 * Convenience alias matching `polyphonic-imessage/src/media/cipher-card.mjs`.
 */
export function renderCipherCardPng(
  opts: Omit<CipherCardOptions, 'mode'> = {},
): Uint8Array {
  return renderCardPngBytes({ ...opts, mode: 'cipher' });
}
