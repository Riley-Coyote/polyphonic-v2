export const IMESSAGE_LINK_CODE_PATTERN = /^[23456789A-HJKMNP-Z]{4}-?[23456789A-HJKMNP-Z]{4}$/i;

export function formatIMessageLinkCode(value: string): string {
  const code = value.trim().toUpperCase();
  if (!IMESSAGE_LINK_CODE_PATTERN.test(code)) return code;
  const compact = code.replace('-', '');
  return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}

const ERROR_MESSAGES: Record<string, string> = {
  expired: 'This code has expired.',
  already_used: 'This code was already used.',
  too_many_attempts: 'Too many tries on this code.',
  not_found: "That code doesn't look right.",
  invalid_code: "That code doesn't look right.",
};

export function imessageLinkErrorMessage(reason?: string): string {
  return (reason && ERROR_MESSAGES[reason]) || "We couldn't link this code. Try again.";
}

const GLYPH_TINTS = ['var(--luca-full)', 'var(--vektor-full)', 'var(--anima-full)'];

export function imessageGlyphTint(glyphSeed: string): string {
  let hash = 0;
  for (let index = 0; index < glyphSeed.length; index += 1) {
    hash = ((hash << 5) - hash + glyphSeed.charCodeAt(index)) | 0;
  }
  return GLYPH_TINTS[Math.abs(hash) % GLYPH_TINTS.length];
}
