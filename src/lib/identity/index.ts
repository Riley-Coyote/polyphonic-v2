/**
 * Polyphonic 1-bit monochrome identity primitives:
 *   - 7x7 deterministic connected lattice glyph & 5x7 engraving font (`glyph.ts`)
 *   - Ulichney void-and-cluster blue-noise tile & Bill Atkinson / Floyd dithering (`dither.ts`)
 *   - Zero-dep pure-JS 1-bit indexed PLTE PNG encoder (`png1bit.ts`)
 *   - 600x750 companion & ARG half-cipher card plate renderer (`cipherCard.ts`)
 *   - 256x256 circular-crop avatar PNG & RFC 2426 vCard 3.0 builder (`avatarAndVcard.ts`)
 */

export {
  AREA,
  FONT,
  GLYPH_N,
  MAX_LIT,
  MIN_LIT,
  drawText5x7,
  fingerprintFromSeed,
  glyphLit,
  glyphToSvgPath,
  identityGlyph,
  measureText5x7,
  stampGlyphBits,
  type DrawText5x7Options,
  type GlyphSymmetry,
  type IdentityGlyph,
  type StampGlyphOptions,
  type TextAlign,
} from './glyph';

export {
  blueNoise,
  diffuse,
  getBlueNoiseTile,
  type DitherKind,
} from './dither';

export {
  DEFAULT_1BIT_PALETTE,
  PNG_SIGNATURE,
  addTextChunk,
  adler32,
  crc32,
  deflateZlibStored,
  deflateZlibSync,
  encodeIndexed1BitPNG,
  encodeIndexed1BitPNGAsync,
  isPng,
  parsePngChunks,
  pngChunk,
  readPngHeader,
  readTextChunks,
  type EncodeIndexed1BitPngOptions,
  type Palette2,
  type ParsedPngChunk,
  type ParsedPngTextChunk,
  type PngHeader,
  type PngTextChunkInput,
  type RgbTriplet,
} from './png1bit';

export {
  CARD_GROUND_HEX,
  CARD_HEIGHT,
  CARD_INK_HEX,
  CARD_PALETTE,
  CARD_WIDTH,
  TRACE_CHUNK_KEYWORD,
  TRACE_CHUNK_TEXT,
  getDitheredBackdrop,
  renderCardBits,
  renderCardPngBytes,
  renderCardToCanvas,
  renderCipherCardPng,
  type CardMode,
  type CipherCardOptions,
  type CompanionCardOptions,
  type CompanionRoleBadge,
  type IdentityCardRenderOptions,
  type RenderedCardBits,
} from './cipherCard';

export {
  AVATAR_SIZE,
  VCARD_CRLF,
  VCARD_MAX_LINE_OCTETS,
  buildAgentVCard,
  bytesToBase64,
  downloadBlob,
  escapeVCardText,
  foldVCardLine,
  renderAvatarBits,
  renderAvatarPngBytes,
  renderAvatarToCanvas,
  type AgentVCardOptions,
} from './avatarAndVcard';

/**
 * Mnemos Research Lookbook five-color colony palette (Dec 7 "Wren in six crafts"):
 * colony marks use either all 5 colors with no two alike touching, or 1 solid color —
 * never bicolor.
 */
export const LOOKBOOK_FIVE_COLORS = Object.freeze([
  '#E8A33D', // Amber
  '#E0563C', // Coral
  '#B296E8', // Lilac
  '#A8D2E0', // Ice
  '#86D8A8', // Mint
] as const);

export {
  CONTOUR_GRID_SIZE,
  CONTOUR_VIEWBOX,
  computeContourFieldDots,
  drawContourFieldToCanvas,
  type ContourCanvasOptions,
  type ContourDot,
  type ContourFieldOptions,
} from './keySignature';

export {
  CREATURE_COLS,
  CREATURE_ROWS,
  PRUSSIAN_INK,
  WALLET_CARD_HEIGHT,
  WALLET_CARD_WIDTH,
  WALLET_LOOKBOOK_COLORS,
  buildAgentCreature,
  buildCreaturePrismEdges,
  buildWalletPassBackRows,
  formatHexBlocks,
  layoutPixelWord,
  normalizeWalletCardSpec,
  renderWalletCardPngBytes,
  renderWalletCardToCanvas,
  type AgentCreature,
  type CreatureCell,
  type CreatureCompositionItem,
  type LookbookColor,
  type NormalizedWalletCardSpec,
  type PixelWordLayout,
  type PrismBevelEdges,
  type SealCell,
  type WalletCardEdition,
  type WalletCardInput,
  type WalletPassBackRow,
} from './walletCard';

export { RING_SMALL_COLORS, RING_SMALL_PATHS } from './ringMark';
