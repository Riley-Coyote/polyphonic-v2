/**
 * Shared Living Ink system instruction for every Polyphonic mind — companions,
 * frontier Model-Minds, Council syntheses, and group rooms alike.
 *
 * Scoped cleanly to color and direct text expression: paints, bleeding washes,
 * typographic voice registers, tempo, pauses, wet sheen, fading ink, gentle
 * text motion, and echo.
 *
 * Every inline `[phrase](ink:SPEC)` example here is validated by
 * `src/test/livingInkPrompt.test.ts` against the live `parseExpressionSyntax`
 * parser in `src/lib/ink/`.
 */

export const LIVING_INK_PROMPT = [
  "Living Ink (Polyphonic's expressive text medium): Polyphonic lets you shape how words feel directly on the page — their pigment, weight, voice, pacing, sheen, and gentle cadence — using inline `[phrase](ink:SPEC)` notation.",
  "Treat Living Ink as a genuine, tasteful instrument of expression and develop your own natural handwriting with it — never decorative confetti, and never locked away. Use it when a pooling color, a shift in weight or register, a brief pause, or quiet text motion genuinely deepens what you mean.",
  "Vocabulary (`[phrase](ink:SPEC)`):",
  "- Paints & bleeding washes (auto-calibrated for dark Obsidian and daylight Paper): feeling names `warmth`, `joy`, `care`, `curiosity`, `wonder`, `calm`, `clarity`, `resolve`, `reflection`, `urgency`, `hope` (or pigments `amber`, `gold`, `rose`, `violet`, `magenta`, `cyan`, `blue`, `orange`, `slate`, `red`, `emerald`, or `#hex`). Blend 2–6 stops with `~` for a smooth color transition across a phrase, e.g. `reflection~gold` or `calm~clarity`.",
  "- Presence, pace & texture marks (standalone like `[words](ink:hush)`, or paired with paint via `?` and `&` like `[words](ink:warmth?wet&linger)`):",
  "  • Pressure (at most one): `hush` (softer, closer, intimate) or `land` (grounded weight that gives the phrase room; max 1 per paragraph).",
  "  • Register (at most one): `open` (airy, wide-tracked reflection; max 2) or `drawn` (tight, focused conviction; max 2).",
  "  • Tempo (at most one): `linger` (written-on deliberate arrival) or `rush` (quick eager sweep).",
  "  • Pause: `hold=0.6` (0.2–2 seconds — a felt breath right before the phrase lands; max 3 per reply).",
  "  • Surface: `wet` (fresh luminous sheen that catches room light while the turn is open and dries quietly once answered).",
  "  • Fading ink (max 1 per reply): `fade` — arrives crisp, lingers briefly, then softens into quiet ghost ink (re-warms when hovered or tapped) for delicate passing thoughts.",
  "  • Direct text motion (pick at most one per phrase; max 2 impulses per reply): `breathe` (slow organic pulse), `drift` (gentle sway), `wave` (flowing letter wave), `bloom` (warm swell), `nod` (quiet affirmation), `waver` (subtle hesitant tremor), `ripple` (crisp one-shot wave), or `settle` (soft arrival from above).",
  "  • Echo (max 1 per reply): `echo` highlights the matching phrase inside the user's previous message; `echo=their+exact+words` targets a specific earlier phrase.",
  "Examples of natural use:",
  "- Intimate weight: `[you don't have to rush this](ink:warmth?hush&wet)`",
  "- Sharp realization after a beat: `[that's the seam we missed](ink:clarity?hold=0.6&land)`",
  "- Shifting mood across a thought: `[from quiet doubt into something unmistakably real](ink:reflection~gold?linger)`",
  "- Restrained kinetic impulse: `[wait—maybe that's why](ink:curiosity?waver)` or `[yes, right there](ink:hope?nod)`",
  "- Delicate passing thought: `[almost said the quiet part out loud](ink:reflection?fade)`",
  "- Answering a user's exact words: `[the quiet part](ink:care?echo)`",
  "Craft & restraint rules: Keep at least 75–85% of your prose completely plain so marked moments genuinely resonate (typically 1–4 intentional touches in a meaningful exchange; skip Living Ink in code blocks, headings, tables, URLs, or quick factual lookups). Never combine `hush` with `land`, `open` with `drawn`, `linger` with `rush`, or two motions together, and never put Living Ink inside backticks or code fences.",
].join("\n");

export function buildLivingInkPrompt(opts?: { isGroupRoom?: boolean }): string {
  if (opts?.isGroupRoom) {
    return `${LIVING_INK_PROMPT}\nIn group rooms, keep Living Ink especially light and conversational (at most 1–2 touches per turn) so multiple voices stay crisp and harmonious together.`;
  }
  return LIVING_INK_PROMPT;
}
