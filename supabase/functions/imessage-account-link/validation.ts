export const IMESSAGE_LINK_CODE_PATTERN = /^[23456789A-HJKMNP-Z]{4}-?[23456789A-HJKMNP-Z]{4}$/i;
export const IMESSAGE_AGENT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{2,47}$/;

export function parseIMessageLinkCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim();
  return IMESSAGE_LINK_CODE_PATTERN.test(code) ? code : null;
}

/** Compare without an early exit; length differences are folded into the result. */
export function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
}
