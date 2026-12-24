/**
 * Strict SSRF-Safe Public HTTP(S) URL Validator for Team G Integrations.
 *
 * Delegates to `_shared/url-guard.ts` so all syntactic IPv4/IPv6 (including
 * hex-encoded `::ffff:`, NAT64 `64:ff9b::`, 6to4 `2002::`, trailing dots,
 * single-label hosts, and credentials) and DNS A/AAAA rebinding checks stay
 * unified across every Edge Function.
 *
 * Pure JS syntactic check (`isStrictPublicHttpUrl`) uses zero Deno APIs so
 * both Edge Functions and browser publishing studios share it.
 */

import { assertSafePublicUrl, isSafePublicHttpUrl } from "../url-guard.ts";

export { assertSafePublicUrl };

/**
 * Returns true iff `rawUrl` is a syntactically safe, public `http:` or `https:` URL
 * with no embedded credentials, private IP, trailing-dot local bypass, or single-label host.
 */
export function isStrictPublicHttpUrl(rawUrl: string): boolean {
  return isSafePublicHttpUrl(rawUrl);
}
