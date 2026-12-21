/**
 * Pure zero-dependency BIP-340 secp256k1 Schnorr & Nostr NIP-19 (`npub`) module.
 *
 * Uses native BigInt + WebCrypto SHA-256 so the exact same cryptographic
 * identity layer runs identically in Deno (Supabase Edge Functions), Node
 * (Vitest), and browsers — matching Polyphonic Desktop's Rust Nostr keypairs
 * (`secp256k1` 32-byte x-only public keys) 1:1.
 *
 * Verified against official BIP-340 test vectors in `src/test/mnemosIdentity.test.ts`.
 */

const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const GX = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
const GY = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;
const SQRT_EXP = (P + 1n) >> 2n;

interface AffinePoint {
  x: bigint;
  y: bigint;
}

interface JacobianPoint {
  x: bigint;
  y: bigint;
  z: bigint;
}

const ZERO_J: JacobianPoint = { x: 0n, y: 1n, z: 0n };
const G_J: JacobianPoint = { x: GX, y: GY, z: 1n };

function mod(a: bigint, m = P): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modPow(base: bigint, exp: bigint, m = P): bigint {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

function modInv(a: bigint, m = P): bigint {
  const v = mod(a, m);
  if (v === 0n) throw new Error("Cannot invert zero");
  // Extended Euclidean algorithm
  let t = 0n;
  let newT = 1n;
  let r = m;
  let newR = v;
  while (newR !== 0n) {
    const q = r / newR;
    [t, newT] = [newT, t - q * newT];
    [r, newR] = [newR, r - q * newR];
  }
  if (r > 1n) throw new Error("Value is not invertible");
  return t < 0n ? t + m : t;
}

function jDouble(p: JacobianPoint): JacobianPoint {
  if (p.z === 0n || p.y === 0n) return ZERO_J;
  const x1 = p.x;
  const y1 = p.y;
  const z1 = p.z;
  const a = mod(x1 * x1);
  const b = mod(y1 * y1);
  const c = mod(b * b);
  const d = mod(2n * (mod((x1 + b) * (x1 + b)) - a - c));
  const e = mod(3n * a);
  const f = mod(e * e);
  const x3 = mod(f - 2n * d);
  const y3 = mod(e * (d - x3) - 8n * c);
  const z3 = mod(2n * y1 * z1);
  return { x: x3, y: y3, z: z3 };
}

function jAdd(p: JacobianPoint, q: JacobianPoint): JacobianPoint {
  if (p.z === 0n) return q;
  if (q.z === 0n) return p;
  const z1z1 = mod(p.z * p.z);
  const z2z2 = mod(q.z * q.z);
  const u1 = mod(p.x * z2z2);
  const u2 = mod(q.x * z1z1);
  const s1 = mod(p.y * q.z * z2z2);
  const s2 = mod(q.y * p.z * z1z1);
  const h = mod(u2 - u1);
  const r = mod(s2 - s1);
  if (h === 0n) {
    return r === 0n ? jDouble(p) : ZERO_J;
  }
  const hh = mod(h * h);
  const hhh = mod(h * hh);
  const v = mod(u1 * hh);
  const x3 = mod(r * r - hhh - 2n * v);
  const y3 = mod(r * (v - x3) - s1 * hhh);
  const z3 = mod(h * p.z * q.z);
  return { x: x3, y: y3, z: z3 };
}

function jMul(k: bigint, point: JacobianPoint): JacobianPoint {
  let scalar = mod(k, N);
  if (scalar === 0n || point.z === 0n) return ZERO_J;
  let acc = ZERO_J;
  let addend = point;
  while (scalar > 0n) {
    if (scalar & 1n) acc = jAdd(acc, addend);
    addend = jDouble(addend);
    scalar >>= 1n;
  }
  return acc;
}

function toAffine(p: JacobianPoint): AffinePoint | null {
  if (p.z === 0n) return null;
  const zInv = modInv(p.z, P);
  const zInv2 = mod(zInv * zInv);
  const zInv3 = mod(zInv2 * zInv);
  return {
    x: mod(p.x * zInv2),
    y: mod(p.y * zInv3),
  };
}

function liftX(x: bigint): AffinePoint | null {
  if (x < 0n || x >= P) return null;
  const c = mod(mod(x * x * x) + 7n);
  const y = modPow(c, SQRT_EXP, P);
  if (mod(y * y) !== c) return null;
  return { x, y: (y & 1n) === 0n ? y : P - y };
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[a-f0-9]*$/.test(clean)) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let out = 0n;
  for (let i = 0; i < bytes.length; i += 1) {
    out = (out << 8n) | BigInt(bytes[i]);
  }
  return out;
}

function bigIntToBytes32(num: bigint): Uint8Array {
  if (num < 0n) throw new Error("Negative integer");
  const out = new Uint8Array(32);
  let v = num;
  for (let i = 31; i >= 0; i -= 1) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return new Uint8Array(digest);
}

const tagHashCache = new Map<string, Uint8Array>();

async function taggedHash(tag: string, msg: Uint8Array): Promise<Uint8Array> {
  let tagDigest = tagHashCache.get(tag);
  if (!tagDigest) {
    tagDigest = await sha256(new TextEncoder().encode(tag));
    tagHashCache.set(tag, tagDigest);
  }
  return sha256(concatBytes(tagDigest, tagDigest, msg));
}

export function isValidPublicKeyHex(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const clean = value.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(clean)) return false;
  try {
    return liftX(bytesToBigInt(hexToBytes(clean))) !== null;
  } catch {
    return false;
  }
}

/** Generate a cryptographically random secp256k1 private key (32 bytes, 1 <= d < N) and x-only public key. */
export function generateSecp256k1Keypair(): { privateKeyHex: string; publicKeyHex: string } {
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const d = bytesToBigInt(raw);
    if (d >= 1n && d < N) {
      const pub = toAffine(jMul(d, G_J));
      if (pub) {
        return {
          privateKeyHex: bytesToHex(bigIntToBytes32(d)),
          publicKeyHex: bytesToHex(bigIntToBytes32(pub.x)),
        };
      }
    }
  }
  throw new Error("Could not generate valid secp256k1 keypair");
}

/** Derive BIP-340 x-only 64-char hex public key from a 64-char hex private key. */
export function getPublicKeyHex(privateKeyHex: string): string {
  const d = bytesToBigInt(hexToBytes(privateKeyHex));
  if (d < 1n || d >= N) throw new Error("Invalid private key scalar");
  const pub = toAffine(jMul(d, G_J));
  if (!pub) throw new Error("Invalid public key point");
  return bytesToHex(bigIntToBytes32(pub.x));
}

/**
 * Sign a 32-byte message digest using BIP-340 Schnorr over secp256k1.
 * Returns a 128-char lowercase hex signature (64 bytes).
 */
export async function signBip340(
  msgBytes: Uint8Array,
  privateKeyHex: string,
  auxRandBytes?: Uint8Array,
): Promise<string> {
  const d0 = bytesToBigInt(hexToBytes(privateKeyHex));
  if (d0 < 1n || d0 >= N) throw new Error("Invalid private key");
  const PPoint = toAffine(jMul(d0, G_J));
  if (!PPoint) throw new Error("Invalid key point");

  const d = (PPoint.y & 1n) === 0n ? d0 : N - d0;
  const pxBytes = bigIntToBytes32(PPoint.x);
  const aux = auxRandBytes ?? crypto.getRandomValues(new Uint8Array(32));
  if (aux.length !== 32) throw new Error("auxRandBytes must be 32 bytes");

  const auxHash = await taggedHash("BIP0340/aux", aux);
  const dBytes = bigIntToBytes32(d);
  const t = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) t[i] = dBytes[i] ^ auxHash[i];

  const rand = await taggedHash("BIP0340/nonce", concatBytes(t, pxBytes, msgBytes));
  const k0 = mod(bytesToBigInt(rand), N);
  if (k0 === 0n) throw new Error("Nonce generation failed");

  const R = toAffine(jMul(k0, G_J));
  if (!R) throw new Error("Invalid nonce point");
  const k = (R.y & 1n) === 0n ? k0 : N - k0;
  const rxBytes = bigIntToBytes32(R.x);

  const eBytes = await taggedHash("BIP0340/challenge", concatBytes(rxBytes, pxBytes, msgBytes));
  const e = mod(bytesToBigInt(eBytes), N);
  const s = mod(k + e * d, N);

  return bytesToHex(concatBytes(rxBytes, bigIntToBytes32(s)));
}

/**
 * Verify a BIP-340 Schnorr signature (128-char hex) against a message and 64-char x-only public key.
 */
export async function verifyBip340(
  signatureHex: string,
  msgBytes: Uint8Array,
  publicKeyHex: string,
): Promise<boolean> {
  try {
    const cleanSig = signatureHex.trim().toLowerCase();
    const cleanPub = publicKeyHex.trim().toLowerCase();
    if (!/^[a-f0-9]{128}$/.test(cleanSig) || !/^[a-f0-9]{64}$/.test(cleanPub)) return false;

    const pubBytes = hexToBytes(cleanPub);
    const PPoint = liftX(bytesToBigInt(pubBytes));
    if (!PPoint) return false;

    const sigBytes = hexToBytes(cleanSig);
    const rBytes = sigBytes.subarray(0, 32);
    const r = bytesToBigInt(rBytes);
    const s = bytesToBigInt(sigBytes.subarray(32, 64));
    if (r >= P || s >= N) return false;

    const eBytes = await taggedHash("BIP0340/challenge", concatBytes(rBytes, pubBytes, msgBytes));
    const e = mod(bytesToBigInt(eBytes), N);

    // R = s*G - e*P = s*G + (N - e)*P
    const negE = e === 0n ? 0n : N - e;
    const sG = jMul(s, G_J);
    const negEP = jMul(negE, { x: PPoint.x, y: PPoint.y, z: 1n });
    const R = toAffine(jAdd(sG, negEP));
    if (!R) return false;
    if ((R.y & 1n) !== 0n) return false;
    return R.x === r;
  } catch {
    return false;
  }
}

/* ────────────────────── Nostr NIP-19 Bech32 (`npub`) ────────────────────── */

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i += 1) {
      if ((top >>> i) & 1) chk ^= BECH32_GEN[i];
    }
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < hrp.length; i += 1) out.push(hrp.charCodeAt(i) >>> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i += 1) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

function convertBits(data: Uint8Array | number[], fromBits: number, toBits: number, pad: boolean): number[] {
  let acc = 0;
  let bits = 0;
  const ret: number[] = [];
  const maxv = (1 << toBits) - 1;
  for (const value of data) {
    if (value < 0 || value >> fromBits !== 0) throw new Error("Invalid bit group");
    acc = (acc << fromBits) | value;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      ret.push((acc >>> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) ret.push((acc << (toBits - bits)) & maxv);
  } else if (bits >= fromBits || ((acc << (toBits - bits)) & maxv) !== 0) {
    throw new Error("Invalid Bech32 padding");
  }
  return ret;
}

/** Encode a 64-char x-only secp256k1 hex public key as a Nostr NIP-19 `npub1...` string. */
export function encodeNpub(publicKeyHex: string): string {
  const bytes = hexToBytes(publicKeyHex);
  if (bytes.length !== 32) throw new Error("Public key must be 32 bytes");
  const hrp = "npub";
  const words = convertBits(bytes, 8, 5, true);
  const polymod = bech32Polymod([...bech32HrpExpand(hrp), ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum: number[] = [];
  for (let i = 0; i < 6; i += 1) checksum.push((polymod >>> (5 * (5 - i))) & 31);
  return `${hrp}1${[...words, ...checksum].map((w) => BECH32_CHARSET[w]).join("")}`;
}

/** Decode a Nostr NIP-19 `npub1...` string into a lowercase 64-char hex x-only public key. */
export function decodeNpub(npub: string): string | null {
  try {
    const clean = npub.trim().toLowerCase();
    if (!clean.startsWith("npub1")) return null;
    const dataPart = clean.slice(5);
    if (dataPart.length < 6) return null;
    const values: number[] = [];
    for (let i = 0; i < dataPart.length; i += 1) {
      const idx = BECH32_CHARSET.indexOf(dataPart[i]);
      if (idx === -1) return null;
      values.push(idx);
    }
    if (bech32Polymod([...bech32HrpExpand("npub"), ...values]) !== 1) return null;
    const words = values.slice(0, -6);
    const bytes = new Uint8Array(convertBits(words, 5, 8, false));
    if (bytes.length !== 32) return null;
    const hex = bytesToHex(bytes);
    return isValidPublicKeyHex(hex) ? hex : null;
  } catch {
    return null;
  }
}

/** Accept either a 64-char hex pubkey or an `npub1...` string and return normalized 64-char hex. */
export function parsePublicKeyInput(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().startsWith("npub1")) {
    return decodeNpub(trimmed);
  }
  const lower = trimmed.toLowerCase();
  return isValidPublicKeyHex(lower) ? lower : null;
}

/** Canonical 6-char uppercase FNV-1a fingerprint matching `src/lib/identity/glyph.ts`. */
export function fingerprintFromSeed(seed: string): string {
  const s = String(seed || "0000");
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, "0").slice(0, 6);
}
