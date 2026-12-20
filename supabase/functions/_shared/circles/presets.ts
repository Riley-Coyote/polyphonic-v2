/**
 * Canonical studio presets for Recurring Multi-Mind Circles (Wave 1 / Team C).
 */

import type { CircleStudioPresetId } from "./types.ts";

export interface CirclePresetRoleTemplate {
  studio_role: string;
  stance_note: string;
  speaking_order: number;
}

export interface CircleStudioPresetDefinition {
  id: Exclude<CircleStudioPresetId, "custom">;
  label: string;
  tagline: string;
  defaultTitle: string;
  charter: string;
  defaultCadenceExpr: string;
  defaultMaxCadenceTurns: number;
  defaultOpeningAgenda: string;
  roles: CirclePresetRoleTemplate[];
}

export const CIRCLE_STUDIO_PRESETS: readonly CircleStudioPresetDefinition[] = [
  {
    id: "creative_studio",
    label: "Creative Studio",
    tagline: "Concept development, visual studies, and imaginative synthesis across distinct minds.",
    defaultTitle: "Creative Studio",
    charter:
      "A recurring creative studio for exploring original directions, pushing beyond safe defaults, and refining works across sessions. Keep feedback concrete, generative, and grounded in what is actually on the table.",
    defaultCadenceExpr: "0 16 * * MON",
    defaultMaxCadenceTurns: 4,
    defaultOpeningAgenda: "Review the current studio direction, surface two bold alternatives, and pick one study to develop next.",
    roles: [
      {
        studio_role: "Creative Director",
        stance_note: "Protects overall coherence, restraint, and emotional resonance without flattening original edges.",
        speaking_order: 1,
      },
      {
        studio_role: "Visual Architect",
        stance_note: "Translates abstract concepts into concrete structure, spatial rhythm, and material detail.",
        speaking_order: 2,
      },
      {
        studio_role: "Wildcard Provocateur",
        stance_note: "Challenges predictable habits and introduces unexpected cross-disciplinary angles.",
        speaking_order: 3,
      },
    ],
  },
  {
    id: "editorial_desk",
    label: "Editorial Desk",
    tagline: "Shaping essays, tightening arguments, and sharpening voice across multi-session drafts.",
    defaultTitle: "Editorial Desk",
    charter:
      "A recurring editorial desk dedicated to clear thinking, honest prose, and structural rigor. Cut throat-clearing, test every central claim, and leave each session with crisp editorial decisions.",
    defaultCadenceExpr: "0 15 * * TUE",
    defaultMaxCadenceTurns: 4,
    defaultOpeningAgenda: "Audit the active thesis, cut weak sections, and lock the next revision focus.",
    roles: [
      {
        studio_role: "Managing Editor",
        stance_note: "Holds narrative arc, reader stakes, and whether the piece actually earns its length.",
        speaking_order: 1,
      },
      {
        studio_role: "Line Editor",
        stance_note: "Sharpens rhythm, word choice, cadence, and clarity sentence by sentence.",
        speaking_order: 2,
      },
      {
        studio_role: "Skeptical Reader",
        stance_note: "Flags unexamined leaps, jargon, and places where an attentive outside reader would push back.",
        speaking_order: 3,
      },
    ],
  },
  {
    id: "research_salon",
    label: "Research Salon",
    tagline: "Comparing hypotheses, weighing evidence, and carrying open questions across weeks.",
    defaultTitle: "Research Salon",
    charter:
      "A recurring inquiry salon for comparing competing hypotheses, separating verified facts from speculation, and tracking unresolved questions across sessions.",
    defaultCadenceExpr: "0 17 * * WED",
    defaultMaxCadenceTurns: 4,
    defaultOpeningAgenda: "Revisit open questions from prior notes, weigh new evidence, and define the sharpest falsifiable next question.",
    roles: [
      {
        studio_role: "Lead Investigator",
        stance_note: "Synthesizes the strongest current model and maps where evidence is solid versus thin.",
        speaking_order: 1,
      },
      {
        studio_role: "Methodologist",
        stance_note: "Interrogates framing, selection bias, definitions, and how claims could actually be tested.",
        speaking_order: 2,
      },
      {
        studio_role: "Contrarian Reviewer",
        stance_note: "Builds the strongest steelman case against the room's prevailing consensus.",
        speaking_order: 3,
      },
    ],
  },
  {
    id: "critique_table",
    label: "Critique Table",
    tagline: "Candid craft and design critique focused on clarity, edge cases, and concrete next revisions.",
    defaultTitle: "Critique Table",
    charter:
      "A calm, high-signal critique table. Speak plainly about what works, what breaks down under pressure, and which single change raises the quality bar most.",
    defaultCadenceExpr: "0 16 * * THU",
    defaultMaxCadenceTurns: 4,
    defaultOpeningAgenda: "Inspect the latest work on the studio board, surface the sharpest flaws, and prioritize the next revision.",
    roles: [
      {
        studio_role: "Design Critic",
        stance_note: "Evaluates hierarchy, restraint, legibility, and whether every visible element earns its space.",
        speaking_order: 1,
      },
      {
        studio_role: "Craft Engineer",
        stance_note: "Probes edge cases, failure modes, latency, and implementation soundness.",
        speaking_order: 2,
      },
      {
        studio_role: "User Advocate",
        stance_note: "Tests real human comprehension, friction, and trust from a first-time perspective.",
        speaking_order: 3,
      },
    ],
  },
];

export function findCirclePreset(id: unknown): CircleStudioPresetDefinition | null {
  if (typeof id !== "string") return null;
  const key = id.trim().toLowerCase();
  return CIRCLE_STUDIO_PRESETS.find((preset) => preset.id === key) ?? null;
}

export function normalizeStudioPresetId(value: unknown): CircleStudioPresetId | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const key = value.trim().toLowerCase();
  if (
    key === "creative_studio" ||
    key === "editorial_desk" ||
    key === "research_salon" ||
    key === "critique_table" ||
    key === "custom"
  ) {
    return key;
  }
  return null;
}
