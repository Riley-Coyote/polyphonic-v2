import { parseExpressionColor } from "./expressionColorMath";
import {
  EXPRESSION_IMPULSES,
  parseExpressionSyntax,
  type ExpressionImpulse,
  type ExpressionSpec,
} from "./expressionSyntax";
import { buildExpressionTree, type ExpressionNode } from "./expressionTree";
import { decorateLandNeighbours, decorateLivingInk } from "./livingInkTree";

/** Text-fill vocabulary shared by finalized and streaming Markdown. */
export const EXPRESSION_COLORS = {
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
} as const;

export type ExpressionColorName = keyof typeof EXPRESSION_COLORS;

const MEANINGS: Record<string, ExpressionColorName> = {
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

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

/** Resolve only published vocabulary entries, never arbitrary CSS or URLs. */
export function expressionColor(value: string): string | undefined {
  const name = value.toLowerCase();
  if (hasOwn(EXPRESSION_COLORS, name)) return name;
  return hasOwn(MEANINGS, name) ? MEANINGS[name] : undefined;
}

/** The link schemes that make a coloured phrase: `[words](ink:warmth)`. */
export const EXPRESSION_SCHEMES = ["ink:", "color:"] as const;

/**
 * The expression a link address carries, or undefined when the address is not
 * a coloured phrase. The one definition: the renderer and the plain-text
 * reading (`plainExpressionText`) both decide by it. Both schemes carry the
 * same expression value.
 */
export function expressionValue(url = ""): string | undefined {
  for (const scheme of EXPRESSION_SCHEMES)
    if (url.startsWith(scheme)) return url.slice(scheme.length);
  return undefined;
}

/** Inline content's nearest block, where one land per paragraph is counted. */
const BLOCKS = ["paragraph", "listItem", "heading", "tableCell"];
const HOLDS_PER_MESSAGE = 3;
const ECHOES_PER_MESSAGE = 1;
const IMPULSES_PER_MESSAGE = 2;
const FADES_PER_MESSAGE = 1;
const REGISTERS_PER_KIND = 2;

const IMPULSE_SET = new Set<string>(EXPRESSION_IMPULSES);

type Spent = {
  holds: number;
  echoes: number;
  impulses: number;
  fades: number;
  openRegisters: number;
  drawnRegisters: number;
  lands: Set<ExpressionNode>;
};

/** Marks over a message's limits are dropped in reading order; the rest stays. */
function withinLimits(
  spec: ExpressionSpec,
  block: ExpressionNode,
  spent: Spent,
): ExpressionSpec {
  const kept = { ...spec };
  if (kept.hold !== undefined && ++spent.holds > HOLDS_PER_MESSAGE)
    kept.hold = undefined;
  if (kept.pressure === "land") {
    if (spent.lands.has(block)) kept.pressure = undefined;
    spent.lands.add(block);
  }
  if (kept.echo !== undefined && ++spent.echoes > ECHOES_PER_MESSAGE)
    kept.echo = undefined;
  if (
    kept.motion &&
    IMPULSE_SET.has(kept.motion as ExpressionImpulse) &&
    ++spent.impulses > IMPULSES_PER_MESSAGE
  ) {
    kept.motion = undefined;
  }
  if (kept.fade && ++spent.fades > FADES_PER_MESSAGE) kept.fade = undefined;
  if (kept.register === "open" && ++spent.openRegisters > REGISTERS_PER_KIND)
    kept.register = undefined;
  if (kept.register === "drawn" && ++spent.drawnRegisters > REGISTERS_PER_KIND)
    kept.register = undefined;
  return kept;
}

/** Parse expressive Markdown links while keeping code and escaped notation literal. */
export default function remarkExpressionColors(options?: { living?: boolean }) {
  return (tree: ExpressionNode) => {
    const budget = { remaining: 512 };
    const spent: Spent = {
      holds: 0,
      echoes: 0,
      impulses: 0,
      fades: 0,
      openRegisters: 0,
      drawnRegisters: 0,
      lands: new Set(),
    };
    let enhancements = 0;
    function transform(node: ExpressionNode, block: ExpressionNode) {
      const value =
        node.type === "link" ? expressionValue(node.url) : undefined;
      if (value !== undefined) {
        const color = expressionColor(value);
        if (color) {
          node.type = "expressionColor";
          delete node.url;
          node.data = {
            hName: "span",
            hProperties: { "data-expression-color": color },
          };
          if (options?.living)
            decorateLivingInk(
              node,
              {
                stops: [
                  parseExpressionColor(
                    EXPRESSION_COLORS[color as ExpressionColorName],
                  ) ?? [0, 0, 0],
                ],
                axis: "flow",
                duration: 0,
              },
              budget,
            );
        } else {
          const spec = parseExpressionSyntax(value, (name) => {
            const key = expressionColor(name) as
              | ExpressionColorName
              | undefined;
            return key ? EXPRESSION_COLORS[key] : undefined;
          });
          if (spec && enhancements++ < 64) {
            const kept = withinLimits(spec, block, spent);
            buildExpressionTree(node, kept, budget);
            if (options?.living) {
              decorateLivingInk(node, kept, budget);
              const props = node.data?.hProperties;
              if (props && (kept.motion || kept.pressure === "land"))
                props["data-ink-gesture"] = "pending";
            }
          } else {
            node.type = "expressionColor";
            delete node.url;
            node.data = { hName: "span", hProperties: {} };
          }
        }
        return;
      }
      const inner = BLOCKS.includes(node.type) ? node : block;
      for (const child of node.children ?? []) transform(child, inner);
    }
    transform(tree, tree);
    if (options?.living) decorateLandNeighbours(tree, budget);
  };
}
