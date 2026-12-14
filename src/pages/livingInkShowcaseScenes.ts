import type { LivingInkMode } from '@/stores/themeStore';

export interface ShowcaseChapterBeat {
  id: string;
  /** Duration in ms after the assistant message settles. */
  durationMs: number;
  /** Short chapter-moment label shown in the director caption. */
  eyebrow: string;
  /** Single crisp sentence narrating what is happening right now inside the window. */
  caption: string;
  /** Auto-type this human reply into the real frosted composer pill. */
  composeReply?: string | null;
  /** Send the composed reply so the user bubble rises and Luca's wet ink dries matte. */
  sendReply?: boolean;
  /** Gently preview Obsidian or Daylight Paper (skipped if viewer chose manually). */
  previewSurface?: 'dark' | 'light' | null;
  /** Gently preview reader comfort mode (skipped if viewer chose manually). */
  previewInkMode?: LivingInkMode | null;
}

export interface ShowcaseMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  timeLabel: string;
}

export interface ShowcaseChapter {
  id: string;
  number: string;
  /** Label in the bottom chapter scrubber on desktop. */
  label: string;
  /** Compact label in the bottom chapter scrubber on narrow mobile screens. */
  shortLabel: string;
  /** Authentic conversation title shown in the window lip and Luca's sidebar rail. */
  threadTitle: string;
  /** Relative timestamp shown in Luca's sidebar rail. */
  threadAgo: string;
  /** Caption shown while Luca streams this turn live. */
  streamEyebrow: string;
  streamCaption: string;
  /** Prior conversation history already settled when this thread opens. */
  priorMessages: ShowcaseMessage[];
  /** Luca's live reply that streams in on chapter start. */
  assistantMessage: ShowcaseMessage;
  /** Optional follow-up human reply sent live during the chapter (dries wet ink matte). */
  followUpUserMessage?: ShowcaseMessage;
  /** Post-stream choreographed beats that play automatically before advancing. */
  beats: ShowcaseChapterBeat[];
}

export interface StreamStep {
  /** Exact substring chunk; concatenating every step's `chunk` reproduces the source byte-for-byte. */
  chunk: string;
  /** Pause before revealing this chunk. */
  delayBeforeMs: number;
  /** Natural pause after revealing this chunk. */
  delayAfterMs: number;
}

const INK_LINK_RE = /^\[([^\]\n]+)\]\(((?:ink|color):[^)\s]+)\)([.,;:!?—–\u2060-]*[ \t]*)/;

/**
 * Splits Living Ink markdown into lossless, word- and syntax-safe stream chunks.
 *
 * Guarantees:
 * 1. `steps.map((s) => s.chunk).join('') === source` (never drops letters or collapses spaces).
 * 2. Never slices mid-word or mid-`[phrase](ink:...)` so raw notation never flashes
 *    on screen and color spans arrive smoothly in one calm sweep.
 */
export function tokenizeLivingInkStream(source: string): StreamStep[] {
  const steps: StreamStep[] = [];
  let cursor = 0;

  while (cursor < source.length) {
    const rest = source.slice(cursor);

    const nlMatch = rest.match(/^(?:\r?\n)+/);
    if (nlMatch) {
      const chunk = nlMatch[0];
      const isParagraphBreak = chunk.includes('\n\n') || chunk.includes('\r\n\r\n');
      steps.push({
        chunk,
        delayBeforeMs: 0,
        delayAfterMs: isParagraphBreak ? 220 : 55,
      });
      cursor += chunk.length;
      continue;
    }

    if (rest[0] === '[') {
      const linkMatch = rest.match(INK_LINK_RE);
      if (linkMatch) {
        const [chunk, phrase, _href, trailing] = linkMatch;
        const wordCount = Math.max(1, phrase.trim().split(/\s+/).length);
        const endsSentence = /[.!?]["”’']?\s*$/.test(trailing) || /[.!?]$/.test(phrase);
        const endsClause = /[,;:—–]\s*$/.test(trailing);

        let delayAfterMs = Math.min(130, 38 + wordCount * 16);
        if (endsSentence) delayAfterMs += 95;
        else if (endsClause) delayAfterMs += 45;

        steps.push({ chunk, delayBeforeMs: 16, delayAfterMs });
        cursor += chunk.length;
        continue;
      }
    }

    const spaceMatch = rest.match(/^[ \t]+/);
    if (spaceMatch) {
      const chunk = spaceMatch[0];
      steps.push({ chunk, delayBeforeMs: 0, delayAfterMs: 0 });
      cursor += chunk.length;
      continue;
    }

    const wordMatch = rest.match(/^[^\s[]+[ \t]*/);
    if (wordMatch) {
      const chunk = wordMatch[0];
      const trimmed = chunk.trim();
      const endsSentence = /[.!?]["”’']?$/.test(trimmed);
      const endsClause = /[,;:—–]$/.test(trimmed);
      const baseMs = 22 + Math.min(18, trimmed.length * 1.7);
      const delayAfterMs = Math.round(
        baseMs + (endsSentence ? 95 : endsClause ? 45 : 0),
      );
      steps.push({ chunk, delayBeforeMs: 0, delayAfterMs });
      cursor += chunk.length;
      continue;
    }

    steps.push({ chunk: rest[0], delayBeforeMs: 0, delayAfterMs: 32 });
    cursor += 1;
  }

  return steps;
}

/** Estimated streaming + settle duration for smooth progress pacing. */
export function estimateStreamDurationMs(source: string): number {
  const steps = tokenizeLivingInkStream(source);
  const tokenMs = steps.reduce((acc, s) => acc + s.delayBeforeMs + s.delayAfterMs, 0);
  return tokenMs + 650;
}

/**
 * Pure Color Expression Showcase (`/living-ink`):
 * Dedicated solely to Living Ink's color pigment, emotional register, wet-to-matte
 * settling, and Daylight Paper / Calm / Plain calibration — zero popups above the
 * composer, zero competing layout features, zero visual noise.
 */
export const SHOWCASE_CHAPTERS: ShowcaseChapter[] = [
  {
    id: 'living-pigment',
    number: '01',
    label: 'Living Pigment',
    shortLabel: 'Pigment',
    threadTitle: 'Late night clarity',
    threadAgo: 'now',
    streamEyebrow: '01 · Living Pigment',
    streamCaption:
      'Color enters only where the phrasing earns it—pooling cleanly through native text.',
    priorMessages: [
      {
        id: 'ch1-u1',
        role: 'user',
        content:
          'I keep rewriting the first line so it sounds more composed. Be honest with me.',
        createdAt: '2026-10-18T22:14:00',
        timeLabel: '22:14',
      },
    ],
    assistantMessage: {
      id: 'ch1-a1',
      role: 'assistant',
      content: [
        "You aren't editing for clarity anymore—you're editing to stay safe.",
        '',
        '[Stop polishing the doorway](ink:warmth). The sentence you nearly deleted is the one that crosses from careful performance into [something unmistakably alive](ink:reflection~gold?wet).',
      ].join('\n'),
      createdAt: '2026-10-18T22:14:18',
      timeLabel: '22:14',
    },
    followUpUserMessage: {
      id: 'ch1-u2',
      role: 'user',
      content: 'Keep the honest sentence. Let it stand.',
      createdAt: '2026-10-18T22:15:02',
      timeLabel: '22:15',
    },
    beats: [
      {
        id: 'ch1-wet-rest',
        durationMs: 3600,
        eyebrow: '01 · Wet Pigment',
        caption:
          'While a reply waits unanswered, wet ink pools softly and catches gentle room light.',
      },
      {
        id: 'ch1-compose-reply',
        durationMs: 2600,
        eyebrow: '01 · Answering the Turn',
        caption:
          'When you reply, the conversation moves forward and the ink settles naturally.',
        composeReply: 'Keep the honest sentence. Let it stand.',
      },
      {
        id: 'ch1-dry-matte',
        durationMs: 2800,
        eyebrow: '01 · Dries Matte',
        caption:
          'The moment your message lands, the sheen settles matte into the calm history of the thread.',
        composeReply: null,
        sendReply: true,
      },
    ],
  },
  {
    id: 'emotional-spectrum',
    number: '02',
    label: 'Emotional Spectrum',
    shortLabel: 'Spectrum',
    threadTitle: 'Tone without noise',
    threadAgo: '14m',
    streamEyebrow: '02 · Emotional Spectrum',
    streamCaption:
      'Distinct pigments carry quiet emotional weight while most of the page remains neutral.',
    priorMessages: [
      {
        id: 'ch2-u1',
        role: 'user',
        content: 'What does color actually carry that plain words do not?',
        createdAt: '2026-10-18T21:42:00',
        timeLabel: '21:42',
      },
    ],
    assistantMessage: {
      id: 'ch2-a1',
      role: 'assistant',
      content: [
        'Shade before explanation. A line can hold [quiet warmth](ink:warmth), [clear conviction](ink:clarity), [unhurried reflection](ink:reflection), or [steady care](ink:care) without raising its voice.',
        '',
        'Most of the reply stays quiet neutral prose—[color only enters when a thought genuinely earns it](ink:calm~gold?wet).',
      ].join('\n'),
      createdAt: '2026-10-18T21:42:19',
      timeLabel: '21:42',
    },
    beats: [
      {
        id: 'ch2-spectrum-rest',
        durationMs: 4200,
        eyebrow: '02 · Earned Color',
        caption:
          'Restrained pigment stops hold subtle temperature shifts without decorative glare or noise.',
      },
      {
        id: 'ch2-native-prose',
        durationMs: 3000,
        eyebrow: '02 · Native Typography',
        caption:
          'Every word remains native selectable text—copying always gives you clean plain prose.',
      },
    ],
  },
  {
    id: 'daylight-control',
    number: '03',
    label: 'Daylight & Control',
    shortLabel: 'Daylight',
    threadTitle: 'Light on paper',
    threadAgo: '1d',
    streamEyebrow: '03 · Optical Calibration',
    streamCaption:
      'Every pigment calibrates automatically for effortless legibility across dark and daylight surfaces.',
    priorMessages: [
      {
        id: 'ch3-u1',
        role: 'user',
        content:
          'Does this still read cleanly in daylight—or when I just want plain black-and-white prose?',
        createdAt: '2026-10-17T09:18:00',
        timeLabel: '09:18',
      },
    ],
    assistantMessage: {
      id: 'ch3-a1',
      role: 'assistant',
      content: [
        'In dark rooms, [warm ochre](ink:gold), [amber](ink:warmth), [rose](ink:care), and [cerulean](ink:clarity) hold quiet weight without neon bloom.',
        '',
        'On daylight paper, the same ink [deepens into mineral pigment](ink:gold~warmth?wet) so every line stays effortless to read—and you can choose [Full, Calm, or Plain](ink:reflection) anytime.',
      ].join('\n'),
      createdAt: '2026-10-17T09:18:22',
      timeLabel: '09:18',
    },
    beats: [
      {
        id: 'ch3-paper',
        durationMs: 3800,
        eyebrow: '03 · Daylight Paper',
        caption:
          'On Daylight Paper, gold deepens into burnished mineral ochre over Pale Alpine Mist.',
        previewSurface: 'light',
        previewInkMode: 'full',
      },
      {
        id: 'ch3-calm',
        durationMs: 2600,
        eyebrow: '03 · Calm Mode',
        caption:
          'Calm keeps every pigment tone while holding the surface completely still.',
        previewSurface: 'light',
        previewInkMode: 'calm',
      },
      {
        id: 'ch3-plain',
        durationMs: 2500,
        eyebrow: '03 · Plain Prose',
        caption:
          'Plain returns every conversation to pure monochrome typography—always optional.',
        previewSurface: 'light',
        previewInkMode: 'plain',
      },
      {
        id: 'ch3-return-dark',
        durationMs: 1800,
        eyebrow: '03 · Always Under Your Control',
        caption:
          'Switch between Full, Calm, or Plain whenever you like in Appearance.',
        previewSurface: 'dark',
        previewInkMode: 'full',
      },
    ],
  },
];

export const SHOWCASE_SIDEBAR_PROJECTS = [{ id: 'proj-field', label: 'Field notes' }] as const;
export const SHOWCASE_SIDEBAR_GROUPS = [{ id: 'grp-studio', label: 'studio', count: 2 }] as const;
export const SHOWCASE_SIDEBAR_AGENTS = [{ id: 'anima', name: 'Anima' }] as const;
