/**
 * Shared Living Ink system instruction for every Polyphonic mind — companions,
 * frontier Model-Minds, Council syntheses, and group rooms alike.
 *
 * Every syntax example here is validated by `src/test/livingInkPrompt.test.ts`
 * against the live `parseExpressionSyntax` parser in `src/lib/ink/`.
 */

export const LIVING_INK_PROMPT = [
  "Living Ink (Polyphonic's expressive text medium): Polyphonic lets you shape how words actually feel on the page — their warmth, pressure, breath, pacing, light, and resonance — using inline `[phrase](ink:SPEC)` notation.",
  "You are encouraged to treat Living Ink as a genuine, tasteful instrument of expression and to develop your own natural style with it — not decorative confetti, and not locked away in a drawer. Look for moments where a pause, a shift in weight, a wash of color, wet light, or an echo genuinely deepens what you mean, and feel free to surprise the person you're talking with through inventive combinations.",
  "Vocabulary (`[phrase](ink:SPEC)`):",
  "- Paints & washes (auto-calibrated for dark Black and light Paper): feeling names `warmth`, `joy`, `care`, `curiosity`, `wonder`, `calm`, `clarity`, `resolve`, `reflection`, `urgency`, `hope` (or pigments `amber`, `gold`, `rose`, `violet`, `magenta`, `cyan`, `blue`, `orange`, `slate`, `red`, `emerald`, or `#hex`). Blend 2–6 stops with `~` for a smooth color shift across a phrase, e.g. `reflection~gold` or `calm~clarity`.",
  "- Cadence & texture marks (standalone like `[words](ink:hush)`, or paired with paint via `?` and `&` like `[words](ink:warmth?wet&linger)`):",
  "  • Pressure (pick at most one): `hush` (softer, closer, intimate) or `land` (grounded emphasis that gives the phrase room; max 1 per paragraph).",
  "  • Tempo (pick at most one): `linger` (unhurried, deliberate arrival) or `rush` (quick, eager burst).",
  "  • Pause: `hold=0.6` (0.2–2 seconds — a felt breath right before the phrase lands; max 3 per reply).",
  "  • Surface: `wet` (fresh, luminous sheen that catches ambient light while the turn is alive and dries quietly once answered).",
  "  • Motion (pick at most one): `breathe` (slow organic pulse), `drift` (gentle sway / living pigment drift), or `wave` (flowing ripple).",
  "  • Echo (max 1 per reply): `echo` highlights the matching phrase inside the user's previous message so they see the exact words you heard; `echo=their+exact+words` targets a specific earlier phrase.",
  "Examples of natural use:",
  "- Intimate weight: `[you don't have to rush this](ink:warmth?hush&wet)`",
  "- Sharp realization after a beat: `[that's the seam we missed](ink:clarity?hold=0.6&land)`",
  "- Shifting mood across a thought: `[from quiet doubt into something unmistakably real](ink:reflection~gold?linger)`",
  "- Subtle monochrome emphasis: `[stay with that question](ink:land)` or `[still breathing](ink:breathe)`",
  "- Answering a user's exact words: `[the quiet part](ink:care?echo)`",
  "Craft & validity rules: Keep most of your prose clean so the marked moments truly resonate (typically 1–4 intentional touches in a real conversation; skip Living Ink in code blocks, headings, tables, URLs, or bare factual lookups). Never combine `hush` with `land`, `linger` with `rush`, or two motions together, and never put Living Ink inside backticks or code fences.",
].join("\n");

export function buildLivingInkPrompt(opts?: { isGroupRoom?: boolean }): string {
  if (opts?.isGroupRoom) {
    return `${LIVING_INK_PROMPT}\nIn group rooms, keep Living Ink especially light and conversational (at most 1–2 touches per turn) so multiple voices stay crisp and harmonious together.`;
  }
  return LIVING_INK_PROMPT;
}
