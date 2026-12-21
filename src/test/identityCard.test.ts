import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AVATAR_SIZE,
  blueNoise,
  buildAgentCreature,
  buildAgentVCard,
  buildWalletPassBackRows,
  CARD_HEIGHT,
  CARD_WIDTH,
  computeContourFieldDots,
  CONTOUR_GRID_SIZE,
  deflateZlibStored,
  deflateZlibSync,
  diffuse,
  fingerprintFromSeed,
  foldVCardLine,
  glyphToSvgPath,
  identityGlyph,
  isPng,
  normalizeWalletCardSpec,
  parsePngChunks,
  PNG_SIGNATURE,
  readPngHeader,
  readTextChunks,
  renderAvatarPngBytes,
  renderCardBits,
  renderCardPngBytes,
  TRACE_CHUNK_KEYWORD,
  TRACE_CHUNK_TEXT,
} from '@/lib/identity';
import { AgentIdentityCard } from '@/components/agents/AgentIdentityCard';
import { SketchbookLightbox } from '@/components/agents/SketchbookLightbox';

const IMESSAGE_MEDIA_DIR = '/Users/rileycoyote/Documents/Repositories/polyphonic-imessage/src/media';
const HAS_IMESSAGE_REPO = existsSync(path.join(IMESSAGE_MEDIA_DIR, 'glyph.mjs'));
const REPO_ROOT = path.resolve(__dirname, '../..');

const TEN_SEEDS = [
  'unit-74',
  'anima',
  'luca',
  'wren-0412',
  'node-01:A:K7M4P',
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'agt_9f2a10c4:web:anima:mnemos_anima',
  'polyphonic-resident-2026-12-08',
  '42',
  'rook·commons·01',
] as const;

function inflateIdat(pngBytes: Uint8Array): Uint8Array {
  const chunks = parsePngChunks(pngBytes);
  for (const c of chunks) {
    expect(c.crcValid, `CRC invalid on ${c.type}`).toBe(true);
  }
  const idatParts = chunks.filter((c) => c.type === 'IDAT').map((c) => c.data);
  const total = idatParts.reduce((sum, p) => sum + p.length, 0);
  const combined = new Uint8Array(total);
  let pos = 0;
  for (const p of idatParts) {
    combined.set(p, pos);
    pos += p.length;
  }
  const raw = inflateSync(combined);
  return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
}

interface CanonicalSnapshot {
  glyphs: Record<
    string,
    {
      edge: number;
      symmetry: string;
      lit: number;
      cells: number[];
      svg028: string;
      svgDefault: string;
    }
  >;
  blueNoiseTile: number[];
  atkinsonRamp: number[];
  floydRamp: number[];
  cipherPngB64: string;
  avatarPngB64: string;
}

let canonicalSnapshot: CanonicalSnapshot | null = null;

beforeAll(() => {
  if (!HAS_IMESSAGE_REPO) return;

  const script = `
    import { pathToFileURL } from 'node:url';
    import path from 'node:path';
    const dir = process.argv[1];
    const seeds = JSON.parse(process.argv[2]);
    const glyphMod = await import(pathToFileURL(path.join(dir, 'glyph.mjs')).href);
    const ditherMod = await import(pathToFileURL(path.join(dir, 'dither.mjs')).href);
    const cardMod = await import(pathToFileURL(path.join(dir, 'cipher-card.mjs')).href);
    const avatarMod = await import(pathToFileURL(path.join(dir, 'avatar.mjs')).href);

    const glyphs = {};
    for (const seed of seeds) {
      const g = glyphMod.identityGlyph(seed);
      glyphs[seed] = {
        edge: g.edge,
        symmetry: g.symmetry,
        lit: g.lit,
        cells: Array.from(g.cells),
        svg028: glyphMod.glyphToSvgPath(g, 0.28),
        svgDefault: glyphMod.glyphToSvgPath(g),
      };
    }

    const ramp = new Float32Array(64 * 48);
    for (let i = 0; i < ramp.length; i++) ramp[i] = (i % 64) / 63;

    const cipherPng = await cardMod.renderCipherCardPng({
      keyType: 'A',
      keyCode: 'K7M4P',
      agentCodename: 'UNIT-74',
      glyphSeed: 'unit-74',
      host: 'node-01.org',
    });
    const avatarPng = await avatarMod.renderAvatarPng('anima-seed-9');

    process.stdout.write(JSON.stringify({
      glyphs,
      blueNoiseTile: Array.from(ditherMod.blueNoise(32, 1.5, 7)),
      atkinsonRamp: Array.from(ditherMod.diffuse(ramp, 64, 48, 'atkinson')),
      floydRamp: Array.from(ditherMod.diffuse(ramp, 64, 48, 'floyd')),
      cipherPngB64: Buffer.from(cipherPng).toString('base64'),
      avatarPngB64: Buffer.from(avatarPng).toString('base64'),
    }));
  `;

  const raw = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script, IMESSAGE_MEDIA_DIR, JSON.stringify(TEN_SEEDS)],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  canonicalSnapshot = JSON.parse(raw) as CanonicalSnapshot;
});

describe('1-bit identity glyph parity with polyphonic-imessage', () => {
  it.skipIf(!HAS_IMESSAGE_REPO)('produces 100% pixel-identical 7x7 grids, symmetry, lit counts & SVG paths across 10 seeds', () => {
    for (const seed of TEN_SEEDS) {
      const ours = identityGlyph(seed);
      const ref = canonicalSnapshot!.glyphs[seed];

      expect(ours.edge).toBe(7);
      expect(ours.edge).toBe(ref.edge);
      expect(ours.symmetry).toBe(ref.symmetry);
      expect(ours.lit).toBe(ref.lit);
      expect(ours.lit).toBeGreaterThanOrEqual(17);
      expect(ours.lit).toBeLessThanOrEqual(23);
      expect(Array.from(ours.cells)).toEqual(ref.cells);
      expect(glyphToSvgPath(ours, 0.28)).toBe(ref.svg028);
      expect(glyphToSvgPath(ours)).toBe(ref.svgDefault);
    }
  });

  it.skipIf(!HAS_IMESSAGE_REPO)('produces identical 32x32 Ulichney blue-noise tile & Atkinson/Floyd dithering', () => {
    const ourTile = blueNoise(32, 1.5, 7);
    expect(ourTile.length).toBe(1024);
    expect(Array.from(ourTile)).toEqual(canonicalSnapshot!.blueNoiseTile);

    const ramp = new Float32Array(64 * 48);
    for (let i = 0; i < ramp.length; i++) ramp[i] = (i % 64) / 63;

    expect(Array.from(diffuse(ramp, 64, 48, 'atkinson'))).toEqual(canonicalSnapshot!.atkinsonRamp);
    expect(Array.from(diffuse(ramp, 64, 48, 'floyd'))).toEqual(canonicalSnapshot!.floydRamp);
  });

  it('produces exact FNV-1a 6-char uppercase hex fingerprints', () => {
    const fnv1aRef = (seed: string): string => {
      const s = String(seed || '0000');
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
    };

    for (const seed of [...TEN_SEEDS, '', '0000']) {
      const fp = fingerprintFromSeed(seed);
      expect(fp).toMatch(/^[0-9A-F]{6}$/);
      expect(fp).toBe(fnv1aRef(seed));
    }
  });
});

describe('pure-JS synchronous zlib deflate & 1-bit PLTE PNG encoder', () => {
  it('round-trips edge-case payloads through node:zlib inflateSync', () => {
    const empty = new Uint8Array(0);
    const single = new Uint8Array([0x42]);
    const short = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const repeated = new Uint8Array(4096).fill(0xaa);
    const mixed = new Uint8Array(2048);
    for (let i = 0; i < mixed.length; i++) {
      mixed[i] = i % 7 === 0 ? 0xff : (i * 13) & 0x3f;
    }
    // Pseudo-random incompressible payload to exercise stored-block fallback
    const noisy = new Uint8Array(1500);
    let x = 0x12345678;
    for (let i = 0; i < noisy.length; i++) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      noisy[i] = x & 0xff;
    }

    for (const payload of [empty, single, short, repeated, mixed, noisy]) {
      const zStored = deflateZlibStored(payload);
      expect(new Uint8Array(inflateSync(zStored))).toEqual(payload);

      const zSync = deflateZlibSync(payload);
      expect(new Uint8Array(inflateSync(zSync))).toEqual(payload);
    }

    // Confirm real compression on repetitive input
    expect(deflateZlibSync(repeated).length).toBeLessThan(200);
  });

  it('encodes 600x750 1-bit PLTE companion card PNG with valid signature, IHDR, PLTE, CRCs & no ARG trace', () => {
    const png = renderCardPngBytes({
      mode: 'companion',
      glyphSeed: 'anima-primary-seed',
      name: 'Anima',
      handle: 'anima',
      role: 'RESIDENT',
      model: 'Claude Opus 4.6',
      hatchedDate: '2026-09-14',
      memoryCount: 1248,
      imessageLinked: true,
    });

    expect(isPng(png)).toBe(true);
    expect(Array.from(png.subarray(0, 8))).toEqual(Array.from(PNG_SIGNATURE));

    const header = readPngHeader(png);
    expect(header).toEqual({
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      bitDepth: 1,
      colorType: 3,
    });

    const chunks = parsePngChunks(png);
    const plte = chunks.find((c) => c.type === 'PLTE');
    expect(plte).toBeDefined();
    expect(Array.from(plte!.data)).toEqual([8, 9, 11, 236, 235, 232]);

    const rawScanlines = inflateIdat(png);
    const expectedRowBytes = (CARD_WIDTH + 7) >> 3; // 75
    expect(rawScanlines.length).toBe(CARD_HEIGHT * (expectedRowBytes + 1)); // 57,000

    // Real LZ77 compression should keep companion card well under raw 57 KB
    expect(png.length).toBeLessThan(40_000);

    // Companion mode must NOT embed the ARG trace chunk
    const textChunks = readTextChunks(png);
    expect(textChunks.some((t) => t.keyword === TRACE_CHUNK_KEYWORD)).toBe(false);
  });

  it.skipIf(!HAS_IMESSAGE_REPO)('renders ARG cipher mode 100% pixel-identical to polyphonic-imessage cipher-card.mjs', () => {
    const params = {
      keyType: 'A' as const,
      keyCode: 'K7M4P',
      agentCodename: 'UNIT-74',
      glyphSeed: 'unit-74',
      host: 'node-01.org',
    };

    const refPng = new Uint8Array(Buffer.from(canonicalSnapshot!.cipherPngB64, 'base64'));
    const ourPng = renderCardPngBytes({ mode: 'cipher', ...params });

    expect(readPngHeader(ourPng)).toEqual({
      width: 600,
      height: 750,
      bitDepth: 1,
      colorType: 3,
    });

    // Inflate both IDAT streams and confirm all 57,000 packed scanline bytes (450,000 pixels) match verbatim!
    const refScanlines = inflateIdat(refPng);
    const ourScanlines = inflateIdat(ourPng);
    expect(ourScanlines.length).toBe(refScanlines.length);
    expect(Buffer.compare(Buffer.from(ourScanlines), Buffer.from(refScanlines))).toBe(0);

    // Verify hidden ARG trace chunk parity
    const texts = readTextChunks(ourPng);
    expect(texts).toContainEqual({
      type: 'tEXt',
      keyword: TRACE_CHUNK_KEYWORD,
      text: TRACE_CHUNK_TEXT,
    });
  });

  it.skipIf(!HAS_IMESSAGE_REPO)('renders 256x256 avatar PNG 100% pixel-identical to polyphonic-imessage avatar.mjs', () => {
    const refPng = new Uint8Array(Buffer.from(canonicalSnapshot!.avatarPngB64, 'base64'));
    const ourPng = renderAvatarPngBytes('anima-seed-9');

    expect(readPngHeader(ourPng)).toEqual({
      width: AVATAR_SIZE,
      height: AVATAR_SIZE,
      bitDepth: 1,
      colorType: 3,
    });

    const refScanlines = inflateIdat(refPng);
    const ourScanlines = inflateIdat(ourPng);
    expect(Buffer.compare(Buffer.from(ourScanlines), Buffer.from(refScanlines))).toBe(0);
  });

  it('auto-scales long companion agent names cleanly without throwing', () => {
    const rendered = renderCardBits({
      mode: 'companion',
      glyphSeed: 'long-name-seed',
      name: 'CONSTANTINOPLE OBSERVER',
      handle: 'very_long_resident_handle_name',
      role: 'COMPANION',
      model: 'ANTHROPIC/CLAUDE-OPUS-4.6-EXTENDED',
      hatchedDate: '2026-12-08T14:00:00Z',
      memoryCount: 987654,
      imessageLinked: false,
    });
    expect(rendered.width).toBe(600);
    expect(rendered.height).toBe(750);
    expect(rendered.fingerprint).toBe(fingerprintFromSeed('long-name-seed'));
  });
});

describe('RFC 2426 vCard 3.0 compliance', () => {
  const utf8 = new TextEncoder();

  it('enforces CRLF endings, <= 75 UTF-8 octets per folded line, and embeds valid 256x256 1-bit PNG', () => {
    const vcf = buildAgentVCard({
      displayName: 'Anima — Persistent Companion 日本語',
      orgName: 'Polyphonic Research, Inc.; Studio',
      phoneNumber: '+1 (415) 555-0199',
      glyphSeed: 'anima-vcard-seed',
      note: 'Hello, world; line1\nline2 — persistent mind across web & iMessage with café accents.',
    });

    // Must terminate with CRLF
    expect(vcf.endsWith('\r\n')).toBe(true);
    // Zero bare LF or bare CR
    const strippedCrlf = vcf.replace(/\r\n/g, '');
    expect(strippedCrlf.includes('\n')).toBe(false);
    expect(strippedCrlf.includes('\r')).toBe(false);

    const physicalLines = vcf.slice(0, -2).split('\r\n');
    expect(physicalLines[0]).toBe('BEGIN:VCARD');
    expect(physicalLines[1]).toBe('VERSION:3.0');
    expect(physicalLines[physicalLines.length - 1]).toBe('END:VCARD');

    for (const line of physicalLines) {
      const octets = utf8.encode(line).length;
      expect(octets, `Line exceeds 75 UTF-8 octets (${octets}): ${line}`).toBeLessThanOrEqual(75);
    }

    // Unfold per RFC 2426 §2.6 (`\r\n ` -> '')
    const unfolded = vcf.slice(0, -2).replace(/\r\n /g, '').split('\r\n');
    expect(unfolded.some((l) => l.startsWith('FN:Anima'))).toBe(true);
    expect(unfolded.some((l) => l.startsWith('N:Anima'))).toBe(true);
    expect(unfolded.some((l) => l === 'ORG:Polyphonic Research\\, Inc.\\; Studio')).toBe(true);
    expect(unfolded.some((l) => l === 'TEL;TYPE=CELL;TYPE=IPHONE:+14155550199')).toBe(true);
    expect(unfolded.some((l) => l.includes('line1\\nline2'))).toBe(true);

    const photoLine = unfolded.find((l) => l.startsWith('PHOTO;ENCODING=b;TYPE=PNG:'));
    expect(photoLine).toBeDefined();
    const b64 = photoLine!.slice('PHOTO;ENCODING=b;TYPE=PNG:'.length);
    const decodedPng = new Uint8Array(Buffer.from(b64, 'base64'));
    expect(isPng(decodedPng)).toBe(true);
    expect(readPngHeader(decodedPng)).toEqual({
      width: 256,
      height: 256,
      bitDepth: 1,
      colorType: 3,
    });
    expect(inflateIdat(decodedPng).length).toBe(256 * (32 + 1));
  });

  it('folds multi-byte UTF-8 text without splitting code points or exceeding maxOctets', () => {
    const raw = `FN:${'あ'.repeat(40)}🎨${'é'.repeat(20)}`;
    const folded = foldVCardLine(raw, 75);
    const lines = folded.split('\r\n');
    for (const line of lines) {
      expect(utf8.encode(line).length).toBeLessThanOrEqual(75);
      expect(line.includes('\uFFFD')).toBe(false);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(raw);
  });
});

describe('vendored sketchbook engine manifest & security invariants', () => {
  it('matches every SHA-256 hash and byte size in public/sketchbook/MANIFEST.json', () => {
    const manifestPath = path.join(REPO_ROOT, 'public/sketchbook/MANIFEST.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      files: Array<{ path: string; bytes: number; sha256: string }>;
    };

    expect(manifest.files.length).toBeGreaterThanOrEqual(9);
    for (const entry of manifest.files) {
      const fullPath = path.join(REPO_ROOT, 'public/sketchbook', entry.path);
      const buf = readFileSync(fullPath);
      expect(buf.length, `Size mismatch for ${entry.path}`).toBe(entry.bytes);
      const digest = createHash('sha256').update(buf).digest('hex');
      expect(digest, `SHA-256 mismatch for ${entry.path}`).toBe(entry.sha256);
    }
  });

  it('never calls getBoundingClientRect inside SketchbookLightbox (strict offsetWidth/offsetHeight rule)', () => {
    const src = readFileSync(
      path.join(REPO_ROOT, 'src/components/agents/SketchbookLightbox.tsx'),
      'utf8',
    );
    expect(/\.getBoundingClientRect\s*\(/.test(src)).toBe(false);
    expect(src.includes('offsetWidth')).toBe(true);
    expect(src.includes('offsetHeight')).toBe(true);
  });
});

describe('Apple Wallet agent card & Contour Field signature', () => {
  it('generates deterministic, distinct 15×15 Contour Field dot matrices per seed', () => {
    const lucaA = computeContourFieldDots('polyphonic:sample:luca:0e756a');
    const lucaB = computeContourFieldDots('polyphonic:sample:luca:0e756a');
    const anima = computeContourFieldDots('polyphonic:sample:anima:84b2c1');

    expect(lucaA.length).toBe(CONTOUR_GRID_SIZE * CONTOUR_GRID_SIZE);
    expect(lucaA).toEqual(lucaB);
    expect(lucaA.map((d) => d.r)).not.toEqual(anima.map((d) => d.r));
    expect(lucaA.some((d) => d.weight > 0.7)).toBe(true);
    expect(lucaA.some((d) => d.weight < 0.15)).toBe(true);
  });

  it('derives canonical creature bodies with non-adjacent mirrored 5-colour enamel and pass details', () => {
    const luca = buildAgentCreature({ handle: 'luca', seed: 'polyphonic:sample:luca:0e756a', sealedMemories: 418 });
    const anima = buildAgentCreature({ handle: 'anima', seed: 'polyphonic:sample:anima:84b2c1', sealedMemories: 294 });
    expect(luca.bodyId).toBe('luca-wren');
    expect(anima.bodyId).toBe('anima-moss');

    const byCoord = new Map(luca.cells.map((c) => [`${c.x},${c.y}`, c.hex]));
    for (const c of luca.cells) {
      expect(byCoord.get(`${8 - c.x},${c.y}`)).toBe(c.hex);
      const right = byCoord.get(`${c.x + 1},${c.y}`);
      const down = byCoord.get(`${c.x},${c.y + 1}`);
      if (right) expect(right).not.toBe(c.hex);
      if (down) expect(down).not.toBe(c.hex);
    }

    const spec = normalizeWalletCardSpec({
      handle: 'anima',
      displayName: 'Anima',
      glyphSeed: 'anima-ui-test',
      sealedMemories: 420,
      model: 'Claude Opus 4.6',
      createdAt: '2026-09-14T10:00:00Z',
      imessageLinked: true,
    });
    expect(spec.unitStr).toBe('0002');
    const rows = buildWalletPassBackRows(spec);
    expect(rows.some((r) => r.label === 'Ledger ID' && r.value === spec.creature.recordId)).toBe(true);
    expect(rows.some((r) => r.label === 'Birth record' && r.value.replace(/\s+/g, '').length === 64)).toBe(true);
    expect(rows.some((r) => r.label === 'Channel' && /iMessage/i.test(r.value))).toBe(true);
  });
});

describe('AgentIdentityCard & SketchbookLightbox UI contracts', () => {
  it('renders AgentIdentityCard Wallet Lid/Tag & PASS DETAILS flip on click & Enter with action pills', () => {
    const fp = fingerprintFromSeed('anima-ui-test');
    const spec = normalizeWalletCardSpec({
      agentId: 'anima-ui-test',
      handle: 'anima',
      displayName: 'Anima',
      glyphSeed: 'anima-ui-test',
      sealedMemories: 420,
    });

    render(
      React.createElement(AgentIdentityCard, {
        glyphSeed: 'anima-ui-test',
        name: 'Anima',
        handle: 'anima',
        role: 'RESIDENT',
        model: 'Claude Opus 4.6',
        hatchedDate: '2026-09-14',
        memoryCount: 420,
        imessageLinked: true,
      }),
    );

    expect(screen.getByRole('button', { name: /Download PNG/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save Contact \(\.vcf\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy ID/i })).toBeInTheDocument();
    expect(screen.getAllByText(`ID:${fp}`).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('PASS DETAILS')).toBeInTheDocument();
    expect(screen.getAllByText(spec.creature.recordId).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('img', { name: /Contour Field key signature/i }).length).toBeGreaterThanOrEqual(1);

    const stage = screen.getByRole('button', { name: /Anima identity card/i });
    expect(stage).toHaveAttribute('data-flipped', 'false');

    fireEvent.click(stage);
    expect(stage).toHaveAttribute('data-flipped', 'true');

    fireEvent.keyDown(stage, { key: 'Enter' });
    expect(stage).toHaveAttribute('data-flipped', 'false');
  });

  it('renders SketchbookLightbox SVG mode with script stripping, reflection note, chatSlot & Esc close', () => {
    let closed = false;
    render(
      React.createElement(SketchbookLightbox, {
        open: true,
        onClose: () => {
          closed = true;
        },
        item: {
          kind: 'svg',
          title: 'What holds the light',
          agentHandle: 'anima',
          date: '2026-12-07',
          stage: 'study',
          note: 'Tried letting the quiet margin carry the composition.',
          svgSource:
            '<svg viewBox="0 0 10 10"><script>alert(1)</script><circle cx="5" cy="5" r="4" onclick="evil()" /></svg>',
        },
        chatSlot: React.createElement('div', null, 'Live studio chat panel'),
      }),
    );

    expect(screen.getByText('What holds the light')).toBeInTheDocument();
    expect(
      screen.getByText('Tried letting the quiet margin carry the composition.'),
    ).toBeInTheDocument();

    // Ensure SVG renders inside an isolated scriptless <img> data URL (never injected into DOM)
    const dialog = screen.getByTestId('sketchbook-lightbox');
    expect(dialog.querySelector('script')).toBeNull();
    expect(dialog.querySelector('.sb-lb__media-svg svg')).toBeNull();
    expect(dialog.querySelector('.sb-lb__media-svg circle')).toBeNull();
    const img = dialog.querySelector('.sb-lb__media-svg img') as HTMLImageElement | null;
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    const decodedSvg = decodeURIComponent(
      (img?.getAttribute('src') ?? '').replace(/^data:image\/svg\+xml;charset=utf-8,/, ''),
    );
    expect(decodedSvg).toContain('<circle');
    expect(decodedSvg).not.toMatch(/<script/i);
    expect(decodedSvg).not.toMatch(/onclick/i);

    // Toggle collapsible right chat slot
    expect(screen.queryByText('Live studio chat panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Chat$/i }));
    expect(screen.getByText('Live studio chat panel')).toBeInTheDocument();

    // Esc closes lightbox
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toBe(true);
  });
});
