/**
 * Shared SSRF-safe URL validation, DNS A/AAAA resolution guard, redirect
 * validation, and bounded response/request readers for Edge Functions.
 *
 * Pure syntactic validators (`isSafePublicHttpUrl`, `isPrivateOrReservedIpv4`,
 * `isPrivateOrReservedIpv6`) use zero Deno APIs so they can safely be imported
 * by shared modules tested under Node/Vitest or bundled in browser code.
 *
 * `assertSafePublicUrl` additionally resolves DNS A and AAAA records when
 * running under Deno to defeat DNS rebinding / nip.io / custom A-record SSRF.
 */

const BLOCKED_EXACT_HOSTS = new Set([
  "localhost",
  "0.0.0.0",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "instance-data.ec2.internal",
]);

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home.arpa",
  ".lan",
  ".corp",
  ".intranet",
  ".svc",
  ".cluster.local",
  ".localdomain",
];

const DNS_TIMEOUT_MS = 4_000;

export interface SafeUrlOptions {
  httpsOnly?: boolean;
  /** Skip live DNS resolution (only for unit tests injecting a mock fetch). */
  skipDns?: boolean;
}

/** Returns true if `ip` is a dotted-quad IPv4 address in a private or reserved range. */
export function isPrivateOrReservedIpv4(ip: string): boolean {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return true; // malformed literal -> fail closed
  const octets = m.slice(1).map((part) => Number.parseInt(part, 10));
  if (octets.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = octets;

  if (a === 0) return true; // 0.0.0.0/8 ("this" network)
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / RFC6598
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud IMDS
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // 192.88.99.0/24 6to4 relay anycast
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved + broadcast
  return false;
}

/**
 * Parses an IPv6 literal (with or without brackets, optional zone id, optional
 * trailing dotted-quad IPv4) into 8 x 16-bit hextets, or null if malformed.
 */
function parseIpv6Hextets(raw: string): number[] | null {
  let addr = raw.trim().toLowerCase().replace(/^\[|\]$/g, "");
  // Strip IPv6 zone identifier if present (e.g. fe80::1%eth0) — always reject zoned addrs later too
  const zoneIdx = addr.indexOf("%");
  if (zoneIdx !== -1) addr = addr.slice(0, zoneIdx);
  if (!addr) return null;

  // Handle embedded trailing IPv4 dotted quad (e.g. ::ffff:127.0.0.1 or 64:ff9b::169.254.169.254)
  const lastColon = addr.lastIndexOf(":");
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes(".")) {
    const v4Part = addr.slice(lastColon + 1);
    const m = v4Part.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return null;
    const octets = m.slice(1).map((n) => Number.parseInt(n, 10));
    if (octets.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = addr.split("::");
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
  const right = doubleColonParts.length === 2 && doubleColonParts[1]
    ? doubleColonParts[1].split(":")
    : [];

  if (doubleColonParts.length === 1 && left.length !== 8) return null;
  if (doubleColonParts.length === 2 && left.length + right.length >= 8) return null;

  const missing = doubleColonParts.length === 2 ? 8 - (left.length + right.length) : 0;
  const full = [...left, ...Array(missing).fill("0"), ...right];
  if (full.length !== 8) return null;

  const hextets: number[] = [];
  for (const part of full) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    hextets.push(Number.parseInt(part, 16));
  }
  return hextets;
}

/** Returns true if `rawIp` is an IPv6 address in any private, loopback, mapped, NAT64, or reserved range. */
export function isPrivateOrReservedIpv6(rawIp: string): boolean {
  if (rawIp.includes("%")) return true; // link-local scoped address
  const h = parseIpv6Hextets(rawIp);
  if (!h) return true; // fail closed on unparseable IPv6

  // ::/128 (unspecified) and ::1/128 (loopback)
  const firstSevenZero = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0 && h[6] === 0;
  if (firstSevenZero && (h[7] === 0 || h[7] === 1)) return true;

  // ::ffff:0:0/96 (IPv4-mapped IPv6 — blocks both ::ffff:127.0.0.1 and ::ffff:7f00:1)
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
    return true;
  }

  // ::ffff:0:0:0/96 (IPv4-translated)
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
    return true;
  }

  // ::/96 (deprecated IPv4-compatible IPv6)
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
    return true;
  }

  // 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64 — embeds IPv4 in low 32 bits)
  if (h[0] === 0x0064 && h[1] === 0xff9b) {
    return true;
  }

  // 100::/64 (RFC6666 discard-only)
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;

  // 2001::/32 (Teredo), 2001:db8::/32 (documentation), 2001:10::/28, 2001:20::/28
  if (h[0] === 0x2001) {
    if (h[1] === 0x0000 || h[1] === 0x0db8) return true;
    if ((h[1] & 0xfff0) === 0x0010 || (h[1] & 0xfff0) === 0x0020) return true;
  }

  // 2002::/16 (6to4 — embeds IPv4 in hextets 1 and 2)
  if (h[0] === 0x2002) {
    const v4 = `${(h[1] >> 8) & 0xff}.${h[1] & 0xff}.${(h[2] >> 8) & 0xff}.${h[2] & 0xff}`;
    if (isPrivateOrReservedIpv4(v4)) return true;
  }

  // fc00::/7 (Unique Local Addresses)
  if ((h[0] & 0xfe00) === 0xfc00) return true;

  // fe80::/10 (Link-Local) and fec0::/10 (Site-Local)
  if ((h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xffc0) === 0xfec0) return true;

  // ff00::/8 (Multicast)
  if ((h[0] & 0xff00) === 0xff00) return true;

  return false;
}

export function isIpv4Literal(host: string): boolean {
  return /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

export function isIpv6Literal(host: string): boolean {
  return host.includes(":");
}

/**
 * Pure syntactic SSRF validation for public HTTP(S) URLs.
 * Blocks non-http(s) schemes, credentials, control characters, trailing-dot
 * internal hostnames, single-label internal DNS names, and all private/reserved
 * IPv4 & IPv6 literals (including hex-encoded IPv4-mapped IPv6 and NAT64).
 */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isSafePublicHttpUrl(rawUrl: string, opts: SafeUrlOptions = {}): boolean {
  if (typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (hasControlChars(trimmed)) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (opts.httpsOnly) {
    if (parsed.protocol !== "https:") return false;
  } else if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }

  if (parsed.username || parsed.password) return false;

  const rawHost = parsed.hostname.toLowerCase();
  if (!rawHost) return false;

  const bareHost = rawHost.replace(/\.+$/, "");
  if (!bareHost) return false;

  if (BLOCKED_EXACT_HOSTS.has(bareHost)) return false;
  if (BLOCKED_SUFFIXES.some((suffix) => bareHost.endsWith(suffix))) return false;

  const isBracketedIpv6 = bareHost.startsWith("[") && bareHost.endsWith("]");
  if (isBracketedIpv6 || isIpv6Literal(bareHost)) {
    return !isPrivateOrReservedIpv6(bareHost);
  }

  if (isIpv4Literal(bareHost)) {
    return !isPrivateOrReservedIpv4(bareHost);
  }

  // Reject single-label hostnames (e.g. http://postgres:5432/, http://kong:8000/)
  if (!bareHost.includes(".")) return false;

  // Reject purely numeric last label (catches decimal/octal/hex IPv4 tricks)
  const labels = bareHost.split(".");
  if (labels.some((label) => !label) || /^\d+$/.test(labels[labels.length - 1])) {
    return false;
  }

  return true;
}

type ResolveDnsFn = (
  query: string,
  recordType: "A" | "AAAA",
) => Promise<string[]>;

function getDenoResolveDns(): ResolveDnsFn | null {
  const fn = (globalThis as { Deno?: { resolveDns?: unknown } }).Deno?.resolveDns;
  return typeof fn === "function" ? (fn as ResolveDnsFn) : null;
}

async function resolveWithTimeout(
  resolveDns: ResolveDnsFn,
  host: string,
  recordType: "A" | "AAAA",
): Promise<{ ok: true; records: string[] } | { ok: false; notFound: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      resolveDns(host, recordType),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("dns_timeout")), DNS_TIMEOUT_MS);
      }),
    ]);
    return { ok: true, records: Array.isArray(records) ? records : [] };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    const notFound = name === "NotFound" || msg.includes("no records") || msg.includes("nxdomain") || msg.includes("nodata");
    return { ok: false, notFound };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Validates `rawUrl` syntactically AND resolves DNS A/AAAA records (under Deno)
 * to block domains resolving to loopback, RFC1918, CGNAT, link-local / IMDS,
 * or private IPv6 addresses. Throws an Error if unsafe.
 */
export async function assertSafePublicUrl(
  rawUrl: string,
  opts: SafeUrlOptions = {},
): Promise<URL> {
  if (!isSafePublicHttpUrl(rawUrl, opts)) {
    throw new Error(
      opts.httpsOnly
        ? "URL must be a public https address"
        : "URL must be a public http(s) address",
    );
  }

  const parsed = new URL(rawUrl.trim());
  const bareHost = parsed.hostname.toLowerCase().replace(/\.+$/, "");

  if (opts.skipDns || isIpv4Literal(bareHost) || isIpv6Literal(bareHost)) {
    return parsed;
  }

  const resolveDns = getDenoResolveDns();
  if (!resolveDns) {
    return parsed;
  }

  const [v4, v6] = await Promise.all([
    resolveWithTimeout(resolveDns, bareHost, "A"),
    resolveWithTimeout(resolveDns, bareHost, "AAAA"),
  ]);

  const aRecords = v4.ok ? v4.records : [];
  const aaaaRecords = v6.ok ? v6.records : [];

  for (const ip of aRecords) {
    if (isPrivateOrReservedIpv4(ip)) {
      throw new Error("URL resolves to a private or reserved IPv4 address");
    }
  }
  for (const ip of aaaaRecords) {
    if (isPrivateOrReservedIpv6(ip)) {
      throw new Error("URL resolves to a private or reserved IPv6 address");
    }
  }

  if (aRecords.length === 0 && aaaaRecords.length === 0) {
    throw new Error("URL hostname did not resolve to any public IP address");
  }

  return parsed;
}

export function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/**
 * Reads a Response body as UTF-8 text up to `maxBytes`, cancelling the stream
 * immediately if the limit is exceeded so large/slowloris responses cannot OOM
 * the isolate.
 */
export async function readResponseTextBounded(
  response: Response,
  maxBytes: number,
  opts: { throwOnOverflow?: boolean } = {},
): Promise<{ text: string; bytesRead: number; truncated: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    const bytesRead = new TextEncoder().encode(text).byteLength;
    if (bytesRead > maxBytes) {
      if (opts.throwOnOverflow) throw new Error(`Response exceeded ${maxBytes} byte limit`);
      return { text: text.slice(0, maxBytes), bytesRead: maxBytes, truncated: true };
    }
    return { text, bytesRead, truncated: false };
  }

  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = "";
  let truncated = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;

    const remaining = maxBytes - bytesRead;
    if (remaining <= 0) {
      truncated = true;
      await reader.cancel().catch(() => {});
      if (opts.throwOnOverflow) throw new Error(`Response exceeded ${maxBytes} byte limit`);
      break;
    }

    if (value.byteLength > remaining) {
      if (opts.throwOnOverflow) {
        await reader.cancel().catch(() => {});
        throw new Error(`Response exceeded ${maxBytes} byte limit`);
      }
      text += decoder.decode(value.slice(0, remaining), { stream: true });
      bytesRead += remaining;
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }

    text += decoder.decode(value, { stream: true });
    bytesRead += value.byteLength;
  }

  text += decoder.decode();
  return { text, bytesRead, truncated };
}

/**
 * Reads a Request body as raw bytes with a hard byte cap BEFORE HMAC/Ed25519
 * verification or JSON parsing, preventing oversized payloads from exhausting
 * isolate memory.
 */
export async function readRequestBytesBounded(
  req: Request,
  maxBytes: number,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: 413; error: string }> {
  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, status: 413, error: "Request body too large" };
  }

  const reader = req.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      return { ok: false, status: 413, error: "Request body too large" };
    }
    return { ok: true, bytes };
  }

  const chunks: Uint8Array[] = [];
  let bytesRead = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    bytesRead += value.byteLength;
    if (bytesRead > maxBytes) {
      await reader.cancel().catch(() => {});
      return { ok: false, status: 413, error: "Request body too large" };
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(bytesRead);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: combined };
}

/**
 * Reads a Request body as UTF-8 text with a hard byte cap BEFORE parsing JSON,
 * preventing oversized webhook or API payloads from exhausting isolate memory.
 */
export async function readRequestTextBounded(
  req: Request,
  maxBytes: number,
): Promise<{ ok: true; text: string; bytesRead: number } | { ok: false; status: 413; error: string }> {
  const res = await readRequestBytesBounded(req, maxBytes);
  if ("error" in res) {
    return { ok: false, status: res.status, error: res.error };
  }
  return { ok: true, text: new TextDecoder().decode(res.bytes), bytesRead: res.bytes.byteLength };
}
