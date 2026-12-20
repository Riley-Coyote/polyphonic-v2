/**
 * Strict SSRF-Safe Public HTTP(S) URL Validator for Team G Integrations.
 *
 * Layered on top of Wave 0's `isSafePublicUrl()` to additionally block:
 * - Trailing-dot FQDN bypasses (`http://localhost./`, `http://metadata.google.internal./`)
 * - Single-label internal DNS hostnames (`http://postgres:5432/`, `http://kong/`, `http://metadata/`)
 * - Additional internal suffixes (`.home.arpa`, `.lan`, `.corp`, `.intranet`, `.svc`, `.cluster.local`)
 * - Full IPv6 link-local (`fe80::/10`), unique-local (`fc00::/7`), and IPv4-mapped (`::ffff:`) ranges
 * - Embedded URL credentials (`https://user:pass@host`)
 *
 * Pure JS (zero Deno APIs) so both Edge Functions and browser publishing studios share it.
 */

import { isSafePublicUrl } from "../direct-url-read.ts";

const BLOCKED_EXACT_HOSTS = new Set([
  "localhost",
  "0.0.0.0",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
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
];

/**
 * Returns true iff `rawUrl` is a syntactically safe, public `http:` or `https:` URL
 * with no embedded credentials, private IP, trailing-dot local bypass, or single-label host.
 */
export function isStrictPublicHttpUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;

  const rawHost = parsed.hostname.toLowerCase();
  if (!rawHost) return false;

  // Normalize trailing DNS root dot(s) so `localhost.` and `metadata.google.internal.` cannot bypass.
  const bareHost = rawHost.replace(/\.+$/, "");
  if (!bareHost) return false;

  if (BLOCKED_EXACT_HOSTS.has(bareHost)) return false;
  if (BLOCKED_SUFFIXES.some((suffix) => bareHost.endsWith(suffix))) return false;

  // Reject single-label hostnames (e.g. `http://postgres:5432/`, `http://kong:8000/`)
  // unless it is a bracketed IPv6 literal (checked below).
  const isBracketedIpv6 = bareHost.startsWith("[") && bareHost.endsWith("]");
  if (!isBracketedIpv6 && !bareHost.includes(".")) return false;

  if (bareHost.includes(":")) {
    const ipv6 = bareHost.replace(/^\[|\]$/g, "");
    if (
      ipv6 === "::" ||
      ipv6 === "::1" ||
      ipv6.startsWith("::ffff:") ||
      /^fe[89ab][0-9a-f]:/i.test(ipv6) ||
      /^f[cd][0-9a-f]{2}:/i.test(ipv6)
    ) {
      return false;
    }
  }

  // Verify both original and dot-stripped URL against Wave 0's canonical `isSafePublicUrl`.
  if (!isSafePublicUrl(parsed.toString())) return false;
  if (bareHost !== rawHost) {
    const normalized = new URL(parsed.toString());
    normalized.hostname = bareHost;
    if (!isSafePublicUrl(normalized.toString())) return false;
  }

  return true;
}
