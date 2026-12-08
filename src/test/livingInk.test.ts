import { act, fireEvent, render as renderDom, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { MemoryRouter } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      }),
    }),
    auth: {
      getUser: () => Promise.resolve({ data: { user: null }, error: null }),
    },
  },
}));

import EffortControl from "@/components/composer/EffortControl";
import { mountPhosphorEffort } from "@/components/composer/phosphor-effort.js";
import MessageItem from "@/components/messages/MessageItem";
import { ThinkingCells } from "@/components/messages/ThinkingCells";
import ThinkingDots from "@/components/messages/ThinkingDots";
import RichBody from "@/components/rich/RichBody";
import { SandpileActivityIndicator } from "@/components/ui/SandpileActivityIndicator";
import { useShellVersionStore } from "@/stores/shellVersionStore";
import { useThreadStore } from "@/stores/threadStore";
import {
  createStreamingWordSchedule,
  DEFAULT_STREAMING_TEXT_EFFECT,
  EXPRESSION_COLORS,
  EXPRESSION_SCHEMES,
  expressionColor,
  expressionValue,
  formatExpressionColor,
  fromLab,
  INK_LIGHT_IDLE_MS,
  INK_LIGHT_SLOPE,
  inkAnnotations,
  inkContrast,
  inkGestureKey,
  InkGestureLedger,
  inkHeardEqual,
  inkHeardOf,
  inkLightAlong,
  inkLightTarget,
  inkMayHold,
  inkNoise,
  legibleInk,
  LIVING_INK,
  livingInkColor,
  livingInkGive,
  livingInkPhase,
  livingInkPress,
  livingInkRate,
  livingInkSeed,
  livingInkSheen,
  livingInkTake,
  mixExpressionColors,
  openInkLinkStart,
  parseExpressionColor,
  parseExpressionSyntax,
  plainExpressionTail,
  plainExpressionText,
  rehypeInkHeard,
  rehypeStreamingWords,
  remarkExpressionColors,
  resetInkHeardFreshness,
  stepInkLight,
  STREAMING_BLOCK_PAUSE_MS,
  STREAMING_LINGER_LETTER_MS,
  STREAMING_RUSH_GAP_MS,
  STREAMING_WORD_ANIMATIONS,
  STREAMING_WORD_ATTRIBUTE,
  STREAMING_WORD_STILL,
  streamingTailShown,
  streamingWordGapMs,
  streamingWordProgress,
  toLab,
  writeOnWord,
  type InkHeard,
  type RGB,
} from "@/lib/ink";

const resolveNamed = (name: string): string | undefined => {
  const key = expressionColor(name) as
    | keyof typeof EXPRESSION_COLORS
    | undefined;
  return key ? EXPRESSION_COLORS[key] : undefined;
};

function renderMarkdown(
  source: string,
  options?: {
    living?: boolean;
    heard?: readonly InkHeard[];
    streamWords?: boolean;
  },
): string {
  const remarkPlugins = [
    remarkGfm,
    [remarkExpressionColors, { living: options?.living ?? true }],
  ] as unknown as React.ComponentProps<typeof ReactMarkdown>["remarkPlugins"];

  const rehypePlugins: unknown[] = [];
  if (options?.heard?.length) {
    rehypePlugins.push([rehypeInkHeard, { heard: options.heard }]);
  }
  if (options?.streamWords) {
    rehypePlugins.push(rehypeStreamingWords);
  }

  return renderToStaticMarkup(
    React.createElement(
      ReactMarkdown,
      {
        remarkPlugins,
        rehypePlugins: rehypePlugins as React.ComponentProps<
          typeof ReactMarkdown
        >["rehypePlugins"],
      },
      source,
    ),
  );
}

const PAPER_GROUND = parseExpressionColor("#fcfbf9") as RGB;
const BLACK_GROUND = parseExpressionColor("#060606") as RGB;

describe("Living Ink v2 vocabulary & color math", () => {
  it("resolves all 11 named paints and all 11 feeling aliases case-insensitively", () => {
    const expectedPaints: Record<string, string> = {
      amber: "#ffad1f",
      gold: "#ffd21f",
      rose: "#ff4f91",
      violet: "#a65cff",
      magenta: "#ed3cda",
      cyan: "#16ccef",
      blue: "#4285ff",
      orange: "#ff742e",
      slate: "#899bb8",
      red: "#f83e50",
      emerald: "#18bd79",
    };
    expect(EXPRESSION_COLORS).toEqual(expectedPaints);
    expect(Object.keys(EXPRESSION_COLORS)).toHaveLength(11);

    const aliases: Record<string, keyof typeof EXPRESSION_COLORS> = {
      warmth: "amber",
      joy: "gold",
      care: "rose",
      curiosity: "violet",
      wonder: "magenta",
      calm: "cyan",
      clarity: "blue",
      resolve: "orange",
      reflection: "slate",
      urgency: "red",
      hope: "emerald",
    };
    for (const [paint, hex] of Object.entries(expectedPaints)) {
      expect(expressionColor(paint)).toBe(paint);
      expect(expressionColor(paint.toUpperCase())).toBe(paint);
      expect(resolveNamed(paint)).toBe(hex);
    }
    for (const [feeling, paint] of Object.entries(aliases)) {
      expect(expressionColor(feeling)).toBe(paint);
      expect(expressionColor(feeling.toUpperCase())).toBe(paint);
    }
    // Rejects unknown names and Object.prototype keys.
    for (const bad of ["chartreuse", "toString", "constructor", "__proto__"]) {
      expect(expressionColor(bad)).toBeUndefined();
    }
    expect(EXPRESSION_SCHEMES).toEqual(["ink:", "color:"]);
    expect(expressionValue("ink:warmth?hush")).toBe("warmth?hush");
    expect(expressionValue("color:calm")).toBe("calm");
    expect(expressionValue("https://example.com")).toBeUndefined();
  });

  it("parses #rgb, #rrggbb and strict ASCII hsl() while rejecting CSS functions", () => {
    expect(formatExpressionColor(parseExpressionColor("#f0a") as RGB)).toBe(
      "#ff00aa",
    );
    expect(formatExpressionColor(parseExpressionColor("#4285ff") as RGB)).toBe(
      "#4285ff",
    );
    const hslBlue = parseExpressionColor("hsl(210,100%,50%)") as RGB;
    expect(hslBlue).toBeDefined();
    expect(hslBlue[2]).toBeCloseTo(1, 3);
    expect(hslBlue[0]).toBeCloseTo(0, 3);

    for (const bad of [
      "hsl(361,50%,50%)",
      "hsl(120,101%,50%)",
      "hsl(120,50%,101%)",
      "hsl(120, 50%, 50%)",
      "rgb(255,0,0)",
      "var(--mn-ink)",
      "#12345",
      "red",
    ]) {
      expect(parseExpressionColor(bad)).toBeUndefined();
    }

    const amber = parseExpressionColor("#ffad1f") as RGB;
    const roundTrip = fromLab(toLab(amber));
    expect(roundTrip[0]).toBeCloseTo(amber[0], 4);
    expect(roundTrip[1]).toBeCloseTo(amber[1], 4);
    expect(roundTrip[2]).toBeCloseTo(amber[2], 4);

    const rose = parseExpressionColor("#ff4f91") as RGB;
    const mid = mixExpressionColors([amber, rose], 0.5);
    expect(mid[0]).toBeGreaterThan(0.8);
    expect(mixExpressionColors([amber], 0.5)).toEqual(amber);
  });

  it("enforces legibleInk() >= 4.5:1 on BOTH Paper (#fcfbf9) and Black (#060606) for all 11 paints", () => {
    for (const [name, hex] of Object.entries(EXPRESSION_COLORS)) {
      const rgb = parseExpressionColor(hex) as RGB;
      const lab = toLab(rgb);
      for (const [label, ground] of [
        ["Paper #fcfbf9", PAPER_GROUND],
        ["Black #060606", BLACK_GROUND],
      ] as const) {
        for (const opacity of [1, 0.6]) {
          const adapted = legibleInk(lab, ground, opacity);
          expect(
            adapted.every((c) => Number.isFinite(c) && c >= 0 && c <= 1),
          ).toBe(true);
          expect(
            inkContrast(adapted, ground, opacity),
            `${name} (${hex}) on ${label} at opacity ${opacity}`,
          ).toBeGreaterThanOrEqual(4.4999);
        }
        // Full livingInkColor (including wet + hushed + drifting pigment noise)
        for (const hush of [false, true]) {
          for (const wet of [false, true]) {
            for (const phase of [0, 36, 120]) {
              const sampled = livingInkColor(
                [rgb],
                2.5,
                0.8,
                phase,
                0.42,
                0.5,
                ground,
                hush,
                wet,
                1,
              );
              expect(
                inkContrast(sampled, ground, hush ? 0.6 : 1),
                `livingInkColor ${name} on ${label} hush=${hush} wet=${wet} phase=${phase}`,
              ).toBeGreaterThanOrEqual(4.4999);
            }
          }
        }
      }
    }
    // Raw un-adapted gold fails badly on Paper, confirming legibleInk does real work.
    expect(
      inkContrast(parseExpressionColor("#ffd21f") as RGB, PAPER_GROUND),
    ).toBeLessThan(2);
  });
});

describe("Living Ink v2 syntax validation & cross-surface touch", () => {
  it("parses PAINT, PAINT?MARKS, ?MARKS and bare MARKS shapes", () => {
    const painted = parseExpressionSyntax(
      "warmth~care?hush&linger&wet&hold=1.2&echo=your+words",
      resolveNamed,
    );
    expect(painted).toBeDefined();
    expect(painted?.stops).toHaveLength(2);
    expect(painted?.pressure).toBe("hush");
    expect(painted?.tempo).toBe("linger");
    expect(painted?.wet).toBe(true);
    expect(painted?.hold).toBe(1.2);
    expect(painted?.echo).toBe("your words");

    const queryOnly = parseExpressionSyntax("?hold&echo", resolveNamed);
    expect(queryOnly?.stops).toHaveLength(0);
    expect(queryOnly?.hold).toBe(0.7);
    expect(queryOnly?.echo).toBe("");

    const bareMarks = parseExpressionSyntax("land&rush&breathe", resolveNamed);
    expect(bareMarks?.stops).toHaveLength(0);
    expect(bareMarks?.pressure).toBe("land");
    expect(bareMarks?.tempo).toBe("rush");
    expect(bareMarks?.motion).toBe("breathe");
    expect(bareMarks?.duration).toBe(3.6);

    const legacy = parseExpressionSyntax(
      "calm?axis=letters&pace=medium&weight=500&tracking=0.04",
      resolveNamed,
    );
    expect(legacy?.axis).toBe("letters");
    expect(legacy?.duration).toBe(2.4);
    expect(legacy?.weight).toBe(500);
    expect(legacy?.tracking).toBe(0.04);

    // 6 stops allowed; 7 rejected.
    expect(
      parseExpressionSyntax(
        "amber~gold~rose~violet~cyan~emerald",
        resolveNamed,
      )?.stops,
    ).toHaveLength(6);
    expect(
      parseExpressionSyntax(
        "amber~gold~rose~violet~cyan~emerald~blue",
        resolveNamed,
      ),
    ).toBeUndefined();
  });

  it("rejects empty payloads, conflicts, duplicate flags, valued bare flags, and out-of-range numbers", () => {
    const rejected = [
      "",
      "?",
      "?&",
      "warmth?hush&land",
      "hush&land",
      "warmth?linger&rush",
      "linger&rush",
      "warmth?wet&wet",
      "warmth?hush&hush",
      "warmth?hold=0.5&hold=0.8",
      "warmth?echo=a&echo=b",
      "warmth?breathe&breathe",
      "warmth?breathe&drift",
      "warmth?motion=breathe&drift",
      "warmth?pulse&spark",
      "warmth?pulse&pulse",
      "warmth?hush=1",
      "warmth?land=true",
      "warmth?wet=true",
      "warmth?linger=1",
      "warmth?rush=1",
      "warmth?breathe=1",
      "warmth?touch=pulse",
      "touch=pulse",
      "warmth?hold=0.19",
      "warmth?hold=2.01",
      "warmth?hold=abc",
      "warmth?weight=299",
      "warmth?weight=751",
      "warmth?tracking=-0.03",
      "warmth?tracking=0.13",
      "warmth?unknown=1",
      "warmth?hush?extra",
      "warmth?HUSH",
      `warmth?echo=${"a".repeat(512)}`,
    ];
    for (const input of rejected) {
      expect(
        parseExpressionSyntax(input, resolveNamed),
        `expected rejection for "${input.slice(0, 40)}"`,
      ).toBeUndefined();
    }
  });

  it("silently accepts cross-surface touch flags (pulse|spark|swell|waver|knock)", () => {
    for (const touch of [
      "pulse",
      "spark",
      "swell",
      "waver",
      "knock",
    ] as const) {
      const bare = parseExpressionSyntax(touch, resolveNamed);
      expect(bare?.touch).toBe(touch);
      expect(bare?.stops).toHaveLength(0);

      const combined = parseExpressionSyntax(
        `warmth?${touch}&hush`,
        resolveNamed,
      );
      expect(combined?.touch).toBe(touch);
      expect(combined?.pressure).toBe("hush");
      expect(combined?.stops).toHaveLength(1);

      // Renders as painted ink span (does not degrade to plain text or clickable link).
      const html = renderMarkdown(`[softly](ink:warmth?${touch}&hush)`);
      expect(html).toContain('data-expression-pressure="hush"');
      expect(html).toContain("data-ink-field=");
      expect(html).not.toContain("<a ");
    }
  });
});

describe("remarkExpressionColors budgets & AST decoration", () => {
  it("enforces 64 enhanced passages cap while excluding bare named paints", () => {
    const bareNamed = Array.from(
      { length: 10 },
      (_, i) => `[b${i}](ink:warmth)`,
    ).join(" ");
    const enhanced = Array.from(
      { length: 66 },
      (_, i) => `[e${i}](ink:warmth?hush)`,
    ).join(" ");
    const html = renderMarkdown(`${bareNamed} ${enhanced}`, { living: false });
    const hushedMatches = html.match(/data-expression-pressure="hush"/g) ?? [];
    const bareMatches = html.match(/data-expression-color="amber"/g) ?? [];
    expect(bareMatches).toHaveLength(10);
    expect(hushedMatches).toHaveLength(64);
    expect(html).toContain("<span>e64</span>");
    expect(html).toContain("<span>e65</span>");
  });

  it("enforces 512 generated spans budget (wave falls back to drift past cap)", () => {
    const huge = "x".repeat(520);
    const html = renderMarkdown(`[${huge}](ink:calm?wave)`, { living: false });
    expect(html).toContain('data-expression-motion="drift"');
    expect(html).not.toContain("data-expression-glyph");

    const joining = renderMarkdown("[مرحبا](ink:calm?wave)", { living: false });
    expect(joining).toContain('data-expression-motion="drift"');
    expect(joining).not.toContain("data-expression-glyph");
  });

  it("enforces 3 holds/message, 1 echo/message, and 1 land per nearest block", () => {
    const source = [
      "[h1](ink:warmth?hold) [h2](ink:calm?hold=0.5) [h3](ink:care?hold=1.2) [h4](ink:hope?hold=0.8)",
      "",
      "[e1](ink:warmth?echo) [e2](ink:calm?echo=second)",
      "",
      "Before [l1](ink:resolve?land) middle [l2](ink:clarity?land) after.",
      "",
      "Next [l3](ink:hope?land) paragraph.",
    ].join("\n");

    const html = renderMarkdown(source, { living: true });
    expect(html.match(/data-expression-hold=/g) ?? []).toHaveLength(3);
    expect(html.match(/data-expression-echo=/g) ?? []).toHaveLength(1);
    expect(html.match(/data-expression-pressure="land"/g) ?? []).toHaveLength(2);
    // 4th hold keeps its tone even though hold dropped.
    expect(html).toContain("h4");
    // Immediate plain neighbours around active `land` passages get data-ink-give.
    expect(html).toMatch(/data-ink-give="before">Before<\/span>/);
    expect(html).toMatch(/data-ink-give="after">middle<\/span>/);
    expect(html).toMatch(/data-ink-give="before">Next<\/span>/);
    expect(html).toMatch(/data-ink-give="after">paragraph\.<\/span>/);
  });

  it("produces 33-stop OKLab flow gradients and leaves code & regular links intact", () => {
    const html = renderMarkdown(
      "[blend](color:warmth~care) `[code](ink:calm)` [web](https://example.com) [bad](ink:nope?bad=1)",
      { living: false },
    );
    const gradientMatch = html.match(
      /--expression-gradient:linear-gradient\(90deg,([^)]+)\)/,
    );
    expect(gradientMatch).not.toBeNull();
    expect(gradientMatch?.[1].split(",")).toHaveLength(33);
    expect(html).toContain("<code>[code](ink:calm)</code>");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain("<span>bad</span>");
    expect(html).not.toContain('href="ink:');
  });
});

describe("livingInkMath drift, triangle fold, FNV-1a seed & springs", () => {
  it("preserves Oct 27 16% resting drift and 10_000 triangle wave fold", () => {
    expect(LIVING_INK.resting).toBe(0.16);
    expect(LIVING_INK.turn).toBe(10_000);
    expect(LIVING_INK.frameRate).toBe(12);
    expect(LIVING_INK.restRate).toBe(3);

    expect(livingInkPhase(0)).toBe(0);
    expect(livingInkPhase(60)).toBeCloseTo(36, 8);
    expect(livingInkRate(99)).toBe(12);
    expect(livingInkRate(100)).toBe(3);

    // At rest, phase advances by pace * resting = 0.6 * 0.16 = 0.096 / s.
    expect(livingInkPhase(1000) - livingInkPhase(999)).toBeCloseTo(0.096, 8);

    // Verify triangle fold right around drifted = 10_000 (~103_812s).
    const foldAge = (10_000 / 0.6 - 60 - 0.84 * 8) / 0.16 + 60;
    const before = livingInkPhase(foldAge - 10);
    const peak = livingInkPhase(foldAge);
    const after = livingInkPhase(foldAge + 10);
    expect(peak).toBeCloseTo(10_000, 3);
    expect(before).toBeLessThan(peak);
    expect(after).toBeLessThan(peak);
    expect(before).toBeCloseTo(after, 3);

    for (const age of [-5, 0, 60, 100, 86_400, 200_000, 1e10]) {
      const p = livingInkPhase(age);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(10_000);
      expect(livingInkPhase(age, true)).toBe(0);
    }
    expect(livingInkPhase(Number.NaN)).toBe(0);
    expect(livingInkPhase(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("computes deterministic 96-Unicode-scalar FNV-1a seeds, continuous noise, sheen & springs", () => {
    expect(livingInkSeed("a")).toBe(
      Number(0xaf63dc4c8601ec8cn % 10_000n) / 10_000,
    );
    expect(livingInkSeed(`${"a".repeat(96)}left`)).toBe(
      livingInkSeed(`${"a".repeat(96)}right`),
    );
    expect(livingInkSeed("👋a")).not.toBe(livingInkSeed("a"));

    expect(inkNoise(0, 0)).toBe(0);
    for (let i = -10; i <= 10; i++) {
      const a = inkNoise(i / 3, i / 7);
      const b = inkNoise(i / 3 + 1e-5, i / 7);
      expect(Number.isFinite(a)).toBe(true);
      expect(Math.abs(a - b)).toBeLessThan(0.001);
    }

    const sheen = livingInkSheen(1.2, 0.4, 5, 0.25);
    expect(sheen.every((c) => c >= 0.5 && c <= 1)).toBe(true);

    expect(livingInkPress(0)).toBe(0);
    expect(livingInkPress(0.9)).toBe(0);
    expect(livingInkPress(0.09)).toBeCloseTo(0.061522, 4);
    expect(livingInkGive(0.09)).toBeCloseTo(0.034927, 4);
    expect(livingInkTake(0.06)).toBeGreaterThan(0.2);
    expect(livingInkTake(0.9)).toBe(0);
  });

  it("bounds gesture playback ledger via LRU and omits raw transcript text from keys", () => {
    const ledger = new InkGestureLedger(2);
    ledger.mark("a");
    ledger.mark("b");
    ledger.mark("a");
    ledger.mark("c");
    expect(ledger.has("a")).toBe(true);
    expect(ledger.has("b")).toBe(false);
    ledger.replay("a");
    expect(ledger.has("a")).toBe(false);
    ledger.clear();
    expect(ledger.has("c")).toBe(false);

    const key = inkGestureKey("msg-1", 0, "Secret phrase", "breathe", "");
    expect(key).not.toContain("Secret");
    expect(key).toBe(inkGestureKey("msg-1", 0, "Secret phrase", "breathe", ""));
    expect(key).not.toBe(
      inkGestureKey("msg-2", 0, "Secret phrase", "breathe", ""),
    );
  });
});

describe("progressiveMarkdown openInkLinkStart() streaming withholding", () => {
  it("withholds incomplete ink: and color: links including nested hsl(...) parentheses", () => {
    expect(openInkLinkStart("Hello [wor")).toBe(6);
    expect(openInkLinkStart("Hello [words]")).toBe(6);
    expect(openInkLinkStart("Hello [words](")).toBe(6);
    expect(openInkLinkStart("Hello [words](in")).toBe(6);
    expect(openInkLinkStart("Hello [words](col")).toBe(6);
    expect(openInkLinkStart("Hello [words](ink:warm")).toBe(6);
    expect(openInkLinkStart("Hello [words](color:calm?hu")).toBe(6);

    // Nested parens for hsl(...) must stay withheld until the OUTER `)` arrives.
    expect(openInkLinkStart("See [glow](ink:hsl(210,80%,60%")).toBe(4);
    expect(openInkLinkStart("See [glow](ink:hsl(210,80%,60%)")).toBe(4);
    expect(openInkLinkStart("See [glow](ink:hsl(210,80%,60%)?wet")).toBe(4);
    expect(openInkLinkStart("See [glow](ink:hsl(210,80%,60%)?wet)")).toBe(-1);

    // Non-ink links, closed links, images, escaped brackets, and inline code are not withheld.
    expect(openInkLinkStart("Done [warm](ink:warmth) ok")).toBe(-1);
    expect(openInkLinkStart("Visit [docs](https://example.com")).toBe(-1);
    expect(openInkLinkStart("Pic ![alt](ink:warm")).toBe(-1);
    expect(openInkLinkStart("Escaped \\[words](ink:warm")).toBe(-1);
    expect(openInkLinkStart("Code `[words](ink:warm` ok")).toBe(-1);
    expect(openInkLinkStart("Space [words](ink:warm th")).toBe(-1);

    // streamingTailShown slices cleanly at the open ink link boundary.
    expect(streamingTailShown("Hold on [quiet](ink:hsl(10,50%,50%)")).toBe(
      "Hold on ",
    );
    expect(streamingTailShown("Hold on [quiet](ink:hsl(10,50%,50%))")).toBe(
      "Hold on [quiet](ink:hsl(10,50%,50%))",
    );
  });
});

describe("plainExpressionText() & plainExpressionTail() linear-pass stripper", () => {
  it("strips finished ink:/color: links while leaving ordinary markdown intact", () => {
    expect(
      plainExpressionText(
        "[Good to see you.](ink:warmth?hush) Visit [site](https://example.com) and `[keep](ink:calm)` and ![img](ink:red) and **[bold](color:hsl(200,80%,50%))**.",
      ),
    ).toBe(
      "Good to see you. Visit [site](https://example.com) and `[keep](ink:calm)` and ![img](ink:red) and **bold**.",
    );
    expect(plainExpressionText("Escaped \\[lit](ink:warmth)")).toBe(
      "Escaped \\[lit](ink:warmth)",
    );
  });

  it("strips truncated preview tails only once the scheme is complete", () => {
    expect(plainExpressionTail("…[Good to see](ink:war…")).toBe(
      "…Good to see…",
    );
    expect(plainExpressionTail("[Good to see](color:calm?hu...")).toBe(
      "Good to see...",
    );
    expect(plainExpressionTail("[Good to see](ink:")).toBe("Good to see");
    expect(plainExpressionTail("[Good to see](in…")).toBe("[Good to see](in…");
    expect(plainExpressionTail("[Site](https://ex…")).toBe("[Site](https://ex…");
  });

  it("handles hostile 200,000-character bracket/paren input in linear time", () => {
    const hostile = "[(".repeat(50_000) + "])".repeat(50_000);
    const start = performance.now();
    const out = plainExpressionText(hostile);
    const elapsedMs = performance.now() - start;
    expect(out.length).toBe(hostile.length);
    expect(elapsedMs).toBeLessThan(1000);
  });
});

describe("inkHeard & web inkAnnotations (role: 'user' | 'assistant')", () => {
  beforeEach(() => {
    resetInkHeardFreshness();
  });

  it("extracts explicit and bare echoes, resolves paint/gradient midpoint, and highlights user words", () => {
    expect(inkHeardOf("plain reply")).toBeNull();
    expect(inkHeardOf("`[code](ink:warmth?echo)`")).toBeNull();
    expect(inkHeardOf("[The stairs](ink:care?echo) went up.")).toEqual({
      phrase: "The stairs",
      colour: "#ff4f91",
    });
    expect(inkHeardOf("[Line one\nline two](ink:echo)")).toEqual({
      phrase: "Line one line two",
      colour: null,
    });
    expect(inkHeardOf("[yes](ink:calm?echo=the+small+things)")).toEqual({
      phrase: "the small things",
      colour: "#16ccef",
    });

    const gradEcho = inkHeardOf("[both](ink:warmth~care?echo)");
    expect(gradEcho?.phrase).toBe("both");
    expect(gradEcho?.colour).toMatch(/^#[0-9a-f]{6}$/);
    expect(
      inkHeardEqual(
        [{ phrase: "a", colour: "#ff4f91", fresh: false }],
        [{ phrase: "a", colour: "#ff4f91" }],
      ),
    ).toBe(true);

    // Whole-word case-insensitive match; skips substring & inline code.
    const html = renderMarkdown("`stairs` upstairs The STAIRS and stairs", {
      living: false,
      heard: [{ phrase: "stairs", colour: "#ff4f91", fresh: true }],
    });
    expect(html).toContain("<code>stairs</code>");
    expect(html).toContain("upstairs");
    expect(html).toMatch(
      /<span data-ink-heard="fresh" style="--ink-heard:#ff4f91">STAIRS<\/span>/,
    );
    expect(html.match(/data-ink-heard=/g) ?? []).toHaveLength(1);
  });

  it("builds answered drying set and heard map keyed by role: 'user' | 'assistant'", () => {
    const nowMs = 1_750_000_000_000;
    const oldIso = new Date(nowMs - 600_000).toISOString();
    const recentIso = new Date(nowMs - 10_000).toISOString();

    const empty = inkAnnotations(
      [{ id: "a1", role: "assistant", content: "[open](ink:wet)", created_at: recentIso }],
      nowMs,
    );
    expect(empty.answered.size).toBe(0);
    expect(empty.heard.size).toBe(0);

    const { answered, heard } = inkAnnotations(
      [
        {
          id: "u1",
          role: "user",
          content: "The small things matter here.",
          created_at: oldIso,
        },
        {
          id: "s1",
          role: "system",
          content: "[ignored](ink:echo=small)",
          created_at: oldIso,
        },
        {
          id: "a1",
          role: "assistant",
          content: "[Worth keeping](ink:care?echo=small+things) [maybe](ink:wet)",
          created_at: oldIso,
        },
        {
          id: "u2",
          role: "user",
          content: "So calming.",
          created_at: recentIso,
        },
        {
          id: "a2",
          role: "assistant",
          content: "[So calming](ink:echo) [still open](ink:wet)",
          createdAt: Math.floor((nowMs - 5_000) / 1000),
        },
      ],
      nowMs,
    );

    // Every message strictly before the latest user message ("u2") has dried.
    expect([...answered]).toEqual(["u1", "s1", "a1"]);
    expect(answered.has("u2")).toBe(false);
    expect(answered.has("a2")).toBe(false);

    // Old echo is not fresh; recent first-seen echo is fresh, then expires after 1500ms.
    expect(heard.get("u1")).toEqual([
      { phrase: "small things", colour: "#ff4f91", fresh: false },
    ]);
    expect(heard.get("u2")).toEqual([
      { phrase: "So calming", colour: null, fresh: true },
    ]);

    const later = inkAnnotations(
      [
        { id: "u2", role: "user", content: "So calming.", created_at: recentIso },
        {
          id: "a2",
          role: "assistant",
          content: "[So calming](ink:echo)",
          createdAt: Math.floor((nowMs - 5_000) / 1000),
        },
      ],
      nowMs + 2_000,
    );
    expect(later.heard.get("u2")?.[0]?.fresh).toBe(false);
  });
});

describe("markdownStreamingText word clock, bloom/diffusion, linger/rush & hold", () => {
  it("defaults to bloom with zero blur filter and disables diffusion blur on ink words", () => {
    expect(DEFAULT_STREAMING_TEXT_EFFECT).toBe("bloom");
    expect(inkMayHold("[wait](ink:hold)")).toBe(true);
    expect(inkMayHold("hold on")).toBe(false);

    const prose = document.createElement("span");
    prose.setAttribute(STREAMING_WORD_ATTRIBUTE, "");
    STREAMING_WORD_ANIMATIONS.bloom.apply(prose, 0.5);
    expect(prose.style.filter).toBe("none");
    expect(prose.style.transform).toContain("scale(");
    STREAMING_WORD_ANIMATIONS.bloom.apply(prose, 1);
    expect(prose.style.transform).toBe("none");
    expect(prose.style.opacity).toBe("");

    STREAMING_WORD_ANIMATIONS.diffusion.apply(prose, 0.2);
    expect(prose.style.filter).toContain("blur(");

    const inkWord = document.createElement("span");
    inkWord.setAttribute(STREAMING_WORD_ATTRIBUTE, "plain");
    STREAMING_WORD_ANIMATIONS.diffusion.apply(inkWord, 0.2);
    expect(inkWord.style.filter).toBe("none");

    writeOnWord(inkWord, 0.5);
    expect(inkWord.style.getPropertyValue("mask-image")).toContain(
      "linear-gradient(90deg",
    );
    writeOnWord(inkWord, 1);
    expect(inkWord.style.getPropertyValue("mask-image")).toBe("");
  });

  it("paces linger at 48ms/letter, rush at 8ms, and keeps hold under Reduce Motion", () => {
    expect(streamingWordGapMs(0)).toBe(44);
    expect(streamingWordGapMs(10)).toBe(26);
    expect(streamingWordGapMs(0, 500)).toBe(4);
    expect(streamingWordProgress(100, 100, 320)).toBe(0);
    expect(streamingWordProgress(100, 420, 320)).toBe(1);

    const schedule = createStreamingWordSchedule();
    const t0 = schedule.startAtMs(0, "slow", false, 1000, 100, {
      tempo: "linger",
      letters: 4,
    });
    const t1 = schedule.startAtMs(1, "fast", false, 1000, 100, {
      tempo: "rush",
      letters: 4,
    });
    const t2 = schedule.startAtMs(2, "next", true, 1000, 1);
    expect(t0).toBe(1000);
    expect(t1 - t0).toBe((4 + 1) * STREAMING_LINGER_LETTER_MS);
    expect(schedule.assignedDurationMs(0)).toBe(
      (4 + 1) * STREAMING_LINGER_LETTER_MS,
    );
    expect(t2 - t1).toBe(STREAMING_RUSH_GAP_MS + STREAMING_BLOCK_PAUSE_MS);

    // Reduce Motion (STREAMING_WORD_STILL): instant words, hold preserved.
    const stillSchedule = createStreamingWordSchedule();
    const s0 = stillSchedule.startAtMs(
      0,
      "Wait",
      false,
      500,
      1,
      undefined,
      STREAMING_WORD_STILL,
    );
    const s1 = stillSchedule.startAtMs(
      1,
      "now",
      false,
      500,
      1,
      { holdMs: 700, letters: 3 },
      STREAMING_WORD_STILL,
    );
    expect(s0).toBe(500);
    expect(s1).toBe(1200);
    expect(streamingWordProgress(s1, 1199, 0)).toBe(0);
    expect(streamingWordProgress(s1, 1200, 0)).toBe(1);

    const html = renderMarkdown(
      "Hi [solid](ink:warmth) [grad](ink:warmth~care) `code`",
      { living: false, streamWords: true },
    );
    expect(html).toContain('data-md-stream-word="">Hi</span>');
    expect(html).toContain('data-md-stream-word="plain">solid</span>');
    expect(html).toContain('data-md-stream-word="clip">grad</span>');
    expect(html).toContain("<code>code</code>");
  });

  it("computes wet-ink room light pointer tracking, idle wander & 104deg slope", () => {
    const light = { x: 100, y: 100, targetX: 400, targetY: 200, at: 1000 };
    expect(inkLightTarget(light, 1000 + INK_LIGHT_IDLE_MS, 1000, 800)).toEqual({
      x: 400,
      y: 200,
    });
    const wander = inkLightTarget(
      light,
      1000 + INK_LIGHT_IDLE_MS + 100,
      1000,
      800,
    );
    expect(wander.x).not.toBe(400);

    stepInkLight(light, { x: 400, y: 200 }, 0.1);
    expect(light.x).toBe(250);
    expect(light.y).toBe(150);
    expect(inkLightAlong({ x: 200, y: 150 }, { left: 120, top: 50 })).toBeCloseTo(
      80 + 100 * INK_LIGHT_SLOPE,
      6,
    );
  });
});

describe("ThinkingCells, SandpileActivityIndicator, phosphor-effort & CSS contracts", () => {
  it("renders ThinkingCells 16x8 SVG goo metaball with 3 circles and resting state", () => {
    const { container, rerender } = renderDom(
      React.createElement(ThinkingCells),
    );
    const svg = container.querySelector("svg[data-testid='thinking-cells']");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 16 8");
    expect(svg?.getAttribute("data-resting")).toBeNull();
    const circles = container.querySelectorAll("circle");
    expect(circles).toHaveLength(3);
    expect(circles[0].getAttribute("r")).toBe("2.2");
    expect(
      container.querySelector("feGaussianBlur")?.getAttribute("stdDeviation"),
    ).toBe("0.8");

    rerender(React.createElement(ThinkingCells, { resting: true }));
    expect(svg?.getAttribute("data-resting")).toBe("true");
  });

  it("renders a 32x32 circular Abelian sandpile canvas in dark and paper palettes", () => {
    const frames: Uint8ClampedArray[] = [];
    const putImageData = vi.fn((img: { data: Uint8ClampedArray }) => {
      frames.push(new Uint8ClampedArray(img.data));
    });
    const rectSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 32,
        bottom: 32,
        width: 32,
        height: 32,
        toJSON: () => ({}),
      });
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation(
        () =>
          ({
            imageSmoothingEnabled: true,
            createImageData: (width: number, height: number) => ({
              width,
              height,
              data: new Uint8ClampedArray(width * height * 4),
            }),
            putImageData,
          }) as unknown as CanvasRenderingContext2D,
      );
    document.documentElement.classList.add("dark");
    document.documentElement.classList.remove("light");
    const { container, unmount } = renderDom(
      React.createElement(SandpileActivityIndicator, {
        seed: "luca",
        active: false,
      }),
    );
    const canvas = container.querySelector("canvas[data-sandpile-activity]");
    expect(canvas?.getAttribute("data-sandpile-grid-size")).toBe("32");
    expect(canvas?.getAttribute("data-sandpile-backing-size")).toBe("32");
    expect(canvas?.getAttribute("data-sandpile-palette")).toBe("dark");
    expect(putImageData).toHaveBeenCalledTimes(1);
    const darkData = frames[0];
    // Corner pixel is outside the circular mask (alpha = 0); centre is opaque dark field (0..14).
    expect(darkData[3]).toBe(0);
    const centerOffset = (16 * 32 + 16) * 4;
    expect(darkData[centerOffset + 3]).toBe(255);
    expect(darkData[centerOffset]).toBeLessThanOrEqual(14);

    // Explicit paper mode renders warm stone field values (226..248).
    unmount();
    const paperRender = renderDom(
      React.createElement(SandpileActivityIndicator, {
        seed: "luca",
        active: false,
        palette: "paper",
      }),
    );
    const paperCanvas = paperRender.container.querySelector(
      "canvas[data-sandpile-activity]",
    );
    expect(paperCanvas?.getAttribute("data-sandpile-palette")).toBe("paper");
    const paperData = frames[1];
    expect(paperData[centerOffset + 3]).toBe(255);
    expect(paperData[centerOffset]).toBeGreaterThanOrEqual(226);
    paperRender.unmount();
    getContextSpy.mockRestore();
    rectSpy.mockRestore();
  });

  it("validates range bounds and mounts/destroys phosphor-effort cleanly", () => {
    const canvas = document.createElement("canvas");
    const badInput = document.createElement("input");
    badInput.type = "range";
    badInput.min = "0";
    badInput.max = "10";
    expect(() => mountPhosphorEffort({ canvas, input: badInput })).toThrow();

    const fillRect = vi.fn();
    const mockCtx = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fillRect,
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillStyle: "",
      globalAlpha: 1,
    };
    vi.spyOn(canvas, "getContext").mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    );
    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = "3";
    input.step = "0.001";
    input.value = "2";
    const themeRoot = document.createElement("div");
    themeRoot.dataset.theme = "paper";

    const mounted = mountPhosphorEffort({ canvas, input, themeRoot });
    expect(canvas.width).toBe(472);
    expect(canvas.height).toBe(56);
    expect(fillRect).toHaveBeenCalled();

    themeRoot.dataset.theme = "inverse";
    mounted.refreshTheme();
    mounted.setActive(false);
    mounted.destroy();
  });

  it("ships required Living Ink v2 CSS guards and tight 0.12em @ 30% breathe halo", () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), "src/styles/living-ink.css"),
      "utf8",
    );
    expect(css).toContain("0 0 0.12em");
    expect(css).toContain("30%, transparent");
    expect(css).not.toContain("0.35em");
    expect(css).toContain(":root:not(.dark) [data-expression-pressure=\"land\"]");
    expect(css).toContain("--ink-take-polarity: -0.3;");
    expect(css).toContain('content: attr(data-ink-text) / "";');
    expect(css).toContain(
      "[data-ink-painted] .md-stream-word[data-md-stream-word]",
    );
    expect(css).toContain("@keyframes ink-heard-warm");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");

    const cellsCss = fs.readFileSync(
      path.resolve(process.cwd(), "src/styles/thinking-cells.css"),
      "utf8",
    );
    expect(cellsCss).toContain("1.7s");
    expect(cellsCss).toContain("2.3s");
    expect(cellsCss).toContain("2.9s");
  });
});

describe("Wave 2B live integration: RichBody, ThinkingDots, MessageItem & EffortControl", () => {
  it("renders ink:/color: in <RichBody> without broken <a> tags and preserves https links & code", () => {
    const { container } = renderDom(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RichBody, {
          messageId: "rich-1",
          source:
            "Hello [warm](ink:warmth?hush) and [blend](color:calm~care) and [bad](ink:nope?x=1) and [upper](INK:warmth) and `[code](ink:red)` and [docs](https://example.com).",
        }),
      ),
    );

    const links = Array.from(container.querySelectorAll("a"));
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("https://example.com");
    expect(
      links.some((a) => /^(?:ink|color):/i.test(a.getAttribute("href") ?? "")),
    ).toBe(false);

    expect(
      container.querySelector('[data-expression-pressure="hush"]')?.textContent,
    ).toBe("warm");
    expect(
      container.querySelector("[data-expression-gradient]")?.textContent,
    ).toBe("blend");
    expect(container.querySelectorAll("[data-ink-field]").length).toBe(2);
    expect(container.querySelector("code")?.textContent).toBe(
      "[code](ink:red)",
    );
    expect(container.textContent).toContain("bad");
    expect(container.textContent).toContain("upper");
    expect(
      container.querySelector(".rich-body")?.getAttribute("data-message-id"),
    ).toBe("rich-1");
  });

  it("highlights echoed user words in <RichBody> via inkHeard and emits bloom word spans while streaming", () => {
    const { container, rerender } = renderDom(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RichBody, {
          source: "`stairs` upstairs The STAIRS stay quiet.",
          inkHeard: [{ phrase: "stairs", colour: "#ff4f91", fresh: true }],
        }),
      ),
    );

    const lit = container.querySelectorAll("[data-ink-heard]");
    expect(lit).toHaveLength(1);
    expect(lit[0].textContent).toBe("STAIRS");
    expect(lit[0].getAttribute("data-ink-heard")).toBe("fresh");
    expect(lit[0].getAttribute("style")).toMatch(/--ink-heard:\s*#ff4f91/i);

    // Simulate mid-stream openInkLinkStart withholding before closing `)`.
    const partial = "Wait for [glow](ink:hsl(210,80%,60%)";
    const openAt = openInkLinkStart(partial);
    expect(openAt).toBe(9);
    rerender(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RichBody, {
          source: partial.slice(0, openAt),
          streaming: true,
        }),
      ),
    );
    expect(container.textContent).toBe("Wait for");
    expect(container.textContent).not.toContain("ink:");
    expect(
      container.querySelector(".rich-body")?.getAttribute("data-md-stream-effect"),
    ).toBe("bloom");
    expect(
      container.querySelectorAll("[data-md-stream-word]").length,
    ).toBeGreaterThanOrEqual(2);

    // Once `)` arrives, the full painted span appears without raw notation.
    const closed = `${partial})`;
    expect(openInkLinkStart(closed)).toBe(-1);
    rerender(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(RichBody, {
          source: closed,
          streaming: true,
        }),
      ),
    );
    expect(container.textContent).toBe("Wait for glow");
    expect(container.querySelector("[data-ink-field]")).not.toBeNull();
    expect(container.querySelector("a")).toBeNull();
  });

  it("renders ThinkingCells inside ThinkingDots with backwards-compatible agent prop", () => {
    const { container } = renderDom(
      React.createElement(ThinkingDots, { agent: "luca", resting: true }),
    );
    const wrap = container.querySelector(".mc-thinking");
    expect(wrap?.getAttribute("data-agent")).toBe("luca");
    const svg = container.querySelector('svg[data-testid="thinking-cells"]');
    expect(svg?.getAttribute("viewBox")).toBe("0 0 16 8");
    expect(svg?.getAttribute("data-resting")).toBe("true");
    expect(svg?.querySelectorAll("circle")).toHaveLength(3);
  });

  it("mounts phosphor-effort in EffortControl popover with Shift+Arrow micro-step & release-to-commit", () => {
    const fillRect = vi.fn();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation(
        () =>
          ({
            clearRect: vi.fn(),
            save: vi.fn(),
            restore: vi.fn(),
            beginPath: vi.fn(),
            rect: vi.fn(),
            clip: vi.fn(),
            fillRect,
            createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
            fillStyle: "",
            globalAlpha: 1,
          }) as unknown as CanvasRenderingContext2D,
      );

    const onChange = vi.fn();
    const { unmount } = renderDom(
      React.createElement(EffortControl, {
        value: "medium",
        options: ["low", "medium", "high", "max"],
        onChange,
        agentLabel: "Luca",
      }),
    );

    const trigger = screen.getByRole("button", { name: /Thinking effort/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Thinking effort" });
    expect(dialog).toBeInTheDocument();
    expect(dialog.textContent).toContain("Luca");
    expect(dialog.textContent).toContain("Thinking effort");
    expect(dialog.textContent).toContain("Medium");
    expect(dialog.textContent).toContain("Selected for next message");

    const canvas = screen.getByTestId(
      "phosphor-effort-canvas",
    ) as HTMLCanvasElement;
    expect(canvas.width).toBe(472);
    expect(canvas.height).toBe(56);
    expect(fillRect).toHaveBeenCalled();

    const range = screen.getByTestId("thinking-effort") as HTMLInputElement;
    expect(range.type).toBe("range");
    expect(range.min).toBe("0");
    expect(range.max).toBe("3");
    // 4 stops -> index 1 ("medium") sits at position 1.
    expect(Number(range.value)).toBeCloseTo(1, 3);

    // Shift+ArrowRight performs a 0.03 micro-step without changing detent.
    fireEvent.keyDown(range, { key: "ArrowRight", shiftKey: true });
    expect(Number(range.value)).toBeCloseTo(1.03, 2);
    expect(onChange).not.toHaveBeenCalled();

    // Plain ArrowRight steps to next detent (2 -> "high"); commits on keyUp.
    fireEvent.keyDown(range, { key: "ArrowRight" });
    expect(Number(range.value)).toBeCloseTo(2, 3);
    expect(dialog.textContent).toContain("Release to select effort");
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.keyUp(range, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("high");

    // Escape closes popover and returns focus to trigger.
    fireEvent.keyDown(range, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Thinking effort" })).toBeNull();
    expect(document.activeElement).toBe(trigger);

    unmount();
    getContextSpy.mockRestore();
  });

  it("wires data-message-id, data-ink-answered, HarnessLogo, plain clipboard copy & Replay ink in MessageItem", async () => {
    const prevMessages = useThreadStore.getState().messages;
    const prevThreadId = useThreadStore.getState().currentThreadId;
    const prevVersion = useShellVersionStore.getState().version;

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    useShellVersionStore.setState({ version: "desktop" });
    useThreadStore.setState({
      currentThreadId: "thread-ink-1",
      messages: [
        {
          id: "msg-ink-1",
          thread_id: "thread-ink-1",
          user_id: "user-1",
          role: "assistant",
          content: "A [warm](ink:warmth?wet&breathe) reply for you.",
          model: "anthropic/claude-opus-4.6",
          agent: "luca",
          thinking_content: null,
          tokens_used: null,
          bookmarked: false,
          created_at: "2026-12-08T12:00:00.000Z",
        },
      ],
    });

    try {
      const { container, unmount } = renderDom(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(MessageItem, {
            messageId: "msg-ink-1",
            nextCreatedAt: null,
            isLast: true,
            inkAnswered: true,
          }),
        ),
      );

      const row = container.querySelector(".msg-row");
      expect(row?.getAttribute("data-message-id")).toBe("msg-ink-1");
      expect(row?.hasAttribute("data-ink-answered")).toBe(true);
      expect(
        row?.querySelector('.luca-message-runtime[data-harness="claude"]'),
      ).not.toBeNull();

      // Copy strips Living Ink syntax cleanly.
      const copyBtn = screen.getByRole("button", { name: "Copy message" });
      await act(async () => {
        fireEvent.click(copyBtn);
      });
      expect(writeText).toHaveBeenCalledWith("A warm reply for you.");

      // Replay ink appears because Living Ink field attached to msg-ink-1.
      const replayBtn = screen.getByRole("button", {
        name: "Replay living ink for this response",
      });
      expect(replayBtn).toBeInTheDocument();
      fireEvent.click(replayBtn);

      // Existing Trace button stays intact.
      expect(
        screen.getByRole("button", {
          name: "Open Continuity Trace for this response",
        }),
      ).toBeInTheDocument();

      unmount();
    } finally {
      useThreadStore.setState({
        messages: prevMessages,
        currentThreadId: prevThreadId,
      });
      useShellVersionStore.setState({ version: prevVersion });
    }
  });
});
