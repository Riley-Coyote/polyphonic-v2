import type { CircleStudioPresetId } from './types';

export interface CircleUiPreset {
  id: Exclude<CircleStudioPresetId, 'custom'>;
  label: string;
  tagline: string;
  defaultTitle: string;
  charter: string;
  defaultCadenceExpr: string;
  defaultOpeningAgenda: string;
  starterSeats: Array<{ id: string; kind: 'model' | 'agent' }>;
  roleLabels: string[];
}

export const CIRCLE_UI_PRESETS: readonly CircleUiPreset[] = [
  {
    id: 'creative_studio',
    label: 'Creative Studio',
    tagline: 'Concept development, visual studies, and imaginative synthesis across distinct minds.',
    defaultTitle: 'Creative Studio',
    charter:
      'A recurring creative studio for exploring original directions, pushing beyond safe defaults, and refining works across sessions.',
    defaultCadenceExpr: '0 16 * * MON',
    defaultOpeningAgenda: 'Review the current studio direction, surface two bold alternatives, and pick one study to develop next.',
    starterSeats: [
      { id: 'anthropic/claude-opus-5.5', kind: 'model' },
      { id: 'openai/gpt-6.3-astra', kind: 'model' },
      { id: 'luca', kind: 'agent' },
    ],
    roleLabels: ['Creative Director', 'Visual Architect', 'Wildcard Provocateur'],
  },
  {
    id: 'editorial_desk',
    label: 'Editorial Desk',
    tagline: 'Shaping essays, tightening arguments, and sharpening voice across multi-session drafts.',
    defaultTitle: 'Editorial Desk',
    charter:
      'A recurring editorial desk dedicated to clear thinking, honest prose, and structural rigor across drafts.',
    defaultCadenceExpr: '0 15 * * TUE',
    defaultOpeningAgenda: 'Audit the active thesis, cut weak sections, and lock the next revision focus.',
    starterSeats: [
      { id: 'anthropic/claude-opus-5.5', kind: 'model' },
      { id: 'google/gemini-4-neon', kind: 'model' },
      { id: 'luca', kind: 'agent' },
    ],
    roleLabels: ['Managing Editor', 'Line Editor', 'Skeptical Reader'],
  },
  {
    id: 'research_salon',
    label: 'Research Salon',
    tagline: 'Comparing hypotheses, weighing evidence, and carrying open questions across weeks.',
    defaultTitle: 'Research Salon',
    charter:
      'A recurring inquiry salon for comparing competing hypotheses, separating verified facts from speculation, and tracking unresolved questions.',
    defaultCadenceExpr: '0 17 * * WED',
    defaultOpeningAgenda: 'Revisit open questions from prior notes, weigh new evidence, and define the sharpest falsifiable next question.',
    starterSeats: [
      { id: 'openai/gpt-6.3-astra', kind: 'model' },
      { id: 'google/gemini-4-neon', kind: 'model' },
      { id: 'anthropic/claude-opus-5.5', kind: 'model' },
    ],
    roleLabels: ['Lead Investigator', 'Methodologist', 'Contrarian Reviewer'],
  },
  {
    id: 'critique_table',
    label: 'Critique Table',
    tagline: 'Candid craft and design critique focused on clarity, edge cases, and concrete revisions.',
    defaultTitle: 'Critique Table',
    charter:
      'A calm, high-signal critique table. Speak plainly about what works, what breaks down under pressure, and which single change raises the bar most.',
    defaultCadenceExpr: '0 16 * * THU',
    defaultOpeningAgenda: 'Inspect the latest work on the studio board, surface the sharpest flaws, and prioritize the next revision.',
    starterSeats: [
      { id: 'anthropic/claude-opus-5.5', kind: 'model' },
      { id: 'x-ai/grok-4.7', kind: 'model' },
      { id: 'openai/gpt-6.3-astra', kind: 'model' },
    ],
    roleLabels: ['Design Critic', 'Craft Engineer', 'User Advocate'],
  },
];
