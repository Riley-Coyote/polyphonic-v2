/**
 * 256x256 monochrome deterministic 7x7 glyph avatar PNG + RFC 2426 vCard 3.0
 * generator (CRLF line endings, 75-octet UTF-8 line folding, embedded base64
 * `PHOTO;ENCODING=b;TYPE=PNG:...`) + browser `downloadBlob` helper.
 *
 * Byte-for-byte algorithmic port of `polyphonic-imessage/src/media/avatar.mjs`
 * and `polyphonic-imessage/src/media/vcard.mjs`.
 */
import { CARD_PALETTE } from './cipherCard';
import { diffuse, getBlueNoiseTile } from './dither';
import { identityGlyph, stampGlyphBits } from './glyph';
import { encodeIndexed1BitPNG } from './png1bit';

export const AVATAR_SIZE = 256;
export const VCARD_CRLF = '\r\n';
export const VCARD_MAX_LINE_OCTETS = 75;

const textEncoder = new TextEncoder();

export interface AgentVCardOptions {
  agentCodename?: string;
  displayName?: string;
  orgName?: string;
  phoneNumber?: string;
  glyphSeed?: string;
  keyType?: 'A' | 'B' | '';
  keyCode?: string;
  host?: string;
  mode?: 'companion' | 'arg';
  note?: string;
  avatarPngBytes?: Uint8Array | null;
}

/**
 * Render the 256x256 1-bit pixel buffer for the circular-crop contact avatar.
 */
export function renderAvatarBits(glyphSeed?: string): Uint8Array {
  const S = AVATAR_SIZE;
  const cx = S * 0.5;
  const cy = S * 0.5;
  const tileN = 32;
  const noise = getBlueNoiseTile(tileN, 1.5);
  const field = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const dy = y - cy;
    const ny = (y & (tileN - 1)) * tileN;
    const rowOff = y * S;
    for (let x = 0; x < S; x++) {
      const dx = x - cx;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const halo = Math.exp(-(dist * dist) / (2 * 76 * 76)) * 0.28;
      const ring = Math.exp(-Math.pow((dist - 108) / 3.0, 2)) * 0.22;
      const bn = (noise[ny + (x & (tileN - 1))] - 0.5) * 0.22;
      const v = halo + ring + bn;
      field[rowOff + x] = v < 0 ? 0 : v > 0.85 ? 0.85 : v;
    }
  }

  const bits = diffuse(field, S, S, 'atkinson');

  // Crisp subtle circular hairline guide at r = 114
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 180) {
    const px = Math.round(cx + Math.cos(a) * 114);
    const py = Math.round(cy + Math.sin(a) * 114);
    if (px >= 0 && px < S && py >= 0 && py < S) {
      bits[py * S + px] = 1;
    }
  }

  const glyphSize = 140;
  const offset = Math.round((S - glyphSize) / 2);
  const glyph = identityGlyph(glyphSeed || 'node-01');
  stampGlyphBits(bits, S, S, glyph, {
    x: offset,
    y: offset,
    size: glyphSize,
    corner: 0.28,
    value: 1,
    moat: 5,
    moatValue: 0,
  });

  return bits;
}

/**
 * Synchronously encode a 256x256 1-bit indexed PLTE PNG contact avatar.
 */
export function renderAvatarPngBytes(glyphSeed?: string): Uint8Array {
  const bits = renderAvatarBits(glyphSeed);
  return encodeIndexed1BitPNG({
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    bits,
    palette: CARD_PALETTE,
  });
}

/**
 * Paint the 256x256 1-bit contact avatar directly onto a canvas element.
 */
export function renderAvatarToCanvas(canvas: HTMLCanvasElement, glyphSeed?: string): void {
  const S = AVATAR_SIZE;
  const bits = renderAvatarBits(glyphSeed);
  if (canvas.width !== S) canvas.width = S;
  if (canvas.height !== S) canvas.height = S;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const imageData = ctx.createImageData(S, S);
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
}

const B64_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Standard base64 encoder with zero `Buffer` dependency.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === 'function') {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return globalThis.btoa(binary);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64_ALPHA[(n >>> 18) & 63];
    out += B64_ALPHA[(n >>> 12) & 63];
    out += i + 1 < bytes.length ? B64_ALPHA[(n >>> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64_ALPHA[n & 63] : '=';
  }
  return out;
}

export function escapeVCardText(value: unknown): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/**
 * Fold a single vCard content line at 75 UTF-8 octets per RFC 2426 Section 2.6,
 * inserting CRLF followed by a single ASCII space (`\r\n `). Never splits a
 * multi-byte UTF-8 code point.
 */
export function foldVCardLine(line: string, maxOctets = VCARD_MAX_LINE_OCTETS): string {
  if (textEncoder.encode(line).length <= maxOctets) return line;

  const out: string[] = [];
  let current = '';
  let currentOctets = 0;

  for (const ch of line) {
    const chBytes = textEncoder.encode(ch).length;
    if (currentOctets + chBytes > maxOctets && current.length > 0) {
      out.push(current);
      current = ` ${ch}`;
      currentOctets = 1 + chBytes;
    } else {
      current += ch;
      currentOctets += chBytes;
    }
  }
  if (current.length > 0) out.push(current);
  return out.join(VCARD_CRLF);
}

/**
 * Build an RFC 2426 vCard 3.0 document string with an embedded 256x256
 * deterministic 1-bit monochrome glyph PNG avatar (`\r\n` CRLF, ≤75 octets/line).
 */
export function buildAgentVCard({
  agentCodename,
  displayName = '',
  orgName = '',
  phoneNumber,
  glyphSeed,
  keyType = '',
  keyCode = '',
  host = 'polyphonic.chat',
  mode = 'companion',
  note,
  avatarPngBytes = null,
}: AgentVCardOptions = {}): string {
  const isArg = mode === 'arg';
  const rawName = isArg ? agentCodename || 'UNIT-00' : displayName || agentCodename || 'Polyphonic';
  const fn = escapeVCardText(rawName);
  const org = escapeVCardText(orgName || (isArg ? 'NODE 01' : 'Polyphonic'));
  const cleanHost = String(host || (isArg ? 'node-01.org' : 'polyphonic.chat'))
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  const noteText =
    typeof note === 'string' && note.trim().length > 0
      ? note.trim()
      : isArg
        ? keyType && keyCode
          ? `HALF CIPHER // KEY-${keyType}: ${keyCode} // ${cleanHost}`
          : `NODE 01 CONTACT // ${cleanHost}`
        : 'Your persistent Polyphonic agent. Save this contact to pick up anytime.';

  const pngBytes = avatarPngBytes || renderAvatarPngBytes(glyphSeed || rawName);
  const photoB64 = bytesToBase64(pngBytes);

  const lines: string[] = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    foldVCardLine(`FN:${fn}`),
    foldVCardLine(`N:${fn};;;;`),
    foldVCardLine(`ORG:${org}`),
  ];

  const cleanTel = typeof phoneNumber === 'string' ? phoneNumber.replace(/[^\d+]/g, '') : '';
  if (cleanTel) {
    lines.push(foldVCardLine(`TEL;TYPE=CELL;TYPE=IPHONE:${cleanTel}`));
  }

  lines.push(foldVCardLine(`NOTE:${escapeVCardText(noteText)}`));
  lines.push(foldVCardLine(`PHOTO;ENCODING=b;TYPE=PNG:${photoB64}`));
  lines.push('END:VCARD');

  return lines.join(VCARD_CRLF) + VCARD_CRLF;
}

/**
 * Trigger a client-side file download for a binary buffer or string payload.
 */
export function downloadBlob(
  data: Uint8Array | string | Blob,
  filename: string,
  mimeType: string,
): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob =
    data instanceof Blob
      ? data
      : typeof data === 'string'
        ? new Blob([data], { type: mimeType })
        : new Blob([new Uint8Array(data)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
