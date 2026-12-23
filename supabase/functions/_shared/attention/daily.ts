import {
  ATTENTION_BEATS,
  ATTENTION_FOUNDING_RULES,
  ATTENTION_MOTTO,
} from "./desk.ts";
import type {
  AttentionArchiveLink,
  AttentionEditionPayload,
  AttentionStory,
} from "./types.ts";

export const DAILY_FRONT_LIMIT = 6;
export const DAILY_BALLOT_LIMIT = 8;

export const DAILY_FEEDS = [
  "https://openai.com/news/rss.xml",
  "https://www.anthropic.com/news/rss.xml",
  "https://deepmind.google/blog/rss.xml",
  "https://simonwillison.net/atom/everything/",
  "https://importai.substack.com/feed",
  "https://the-decoder.com/feed/",
  "https://rss.arxiv.org/rss/cs.AI",
] as const;

export const DAILY_DESK = [
  {
    id: "opus",
    name: "Opus 5.5",
    maker: "Anthropic",
    model: "anthropic/claude-opus-5-5",
    surface: "messages",
  },
  {
    id: "astra",
    name: "GPT-6 Astra",
    maker: "OpenAI",
    model: "openai/gpt-6-astra",
    surface: "responses",
  },
  {
    id: "neon",
    name: "Gemini 4 Neon",
    maker: "Google",
    model: "google/gemini-4-neon",
    surface: "chat-completions",
  },
  {
    id: "haiku",
    name: "Haiku 5.5",
    maker: "Anthropic",
    model: "anthropic/claude-haiku-5-5",
    surface: "messages",
  },
] as const;

export type DailyDeskId = (typeof DAILY_DESK)[number]["id"];
export type DailyDesk = (typeof DAILY_DESK)[number];

export interface DailyCandidate {
  id: string;
  title: string;
  publisher: string;
  url: string;
  publishedAt: string;
  description: string;
  content: string;
  words: number;
  sha256: string;
}

export interface DailyBallotEntry {
  id: string;
  why: string;
}

export interface DailyBallot {
  voter: DailyDeskId;
  rankings: DailyBallotEntry[];
}

export interface DailyReading {
  reader: DailyDeskId;
  id: string;
  reading: string;
  missing: string | null;
}

export interface DailyEdit {
  id: string;
  beat: string;
  topic: string;
  headline: string;
  dek: string;
  what: string;
  editorText: string;
}

export interface RankedDailyCandidate extends DailyCandidate {
  chosenBy: DailyDeskId[];
  score: number;
  rank: number;
  why: Record<string, string>;
}

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function slugifyDaily(value: string, fallback = "story"): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 58)
    .replace(/-+$/g, "");
  return slug.length >= 2 ? slug : fallback;
}

export function chooseDailyEditor(
  candidate: Pick<DailyCandidate, "publisher">,
  desks: readonly DailyDesk[] = DAILY_DESK,
): DailyDeskId {
  const publisher = candidate.publisher.toLowerCase();
  const conflict = (desk: DailyDesk): boolean => {
    if (desk.maker === "Anthropic") return /anthropic|claude/.test(publisher);
    if (desk.maker === "OpenAI") return /openai|gpt/.test(publisher);
    if (desk.maker === "Google") return /google|deepmind|gemini/.test(publisher);
    return false;
  };
  const preference: DailyDeskId[] = ["opus", "astra", "neon", "haiku"];
  return preference.find((id) => {
    const desk = desks.find((entry) => entry.id === id);
    return desk && !conflict(desk);
  }) ?? "opus";
}

export function rankDailyCandidates(
  candidates: readonly DailyCandidate[],
  ballots: readonly DailyBallot[],
  limit = DAILY_FRONT_LIMIT,
): RankedDailyCandidate[] {
  const known = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const aggregate = new Map<string, {
    score: number;
    chosenBy: DailyDeskId[];
    why: Record<string, string>;
    firstSeen: number;
  }>();
  let seen = 0;

  for (const ballot of ballots) {
    const used = new Set<string>();
    for (const [index, entry] of ballot.rankings.slice(0, DAILY_BALLOT_LIMIT).entries()) {
      if (!known.has(entry.id) || used.has(entry.id)) continue;
      used.add(entry.id);
      const current = aggregate.get(entry.id) ?? {
        score: 0,
        chosenBy: [],
        why: {},
        firstSeen: seen++,
      };
      current.score += DAILY_BALLOT_LIMIT - index;
      if (!current.chosenBy.includes(ballot.voter)) current.chosenBy.push(ballot.voter);
      const why = clean(entry.why, 280);
      if (why) current.why[ballot.voter] = why;
      aggregate.set(entry.id, current);
    }
  }

  return [...aggregate.entries()]
    .map(([id, value]) => ({
      ...known.get(id)!,
      ...value,
      rank: 0,
    }))
    .sort((a, b) =>
      b.score - a.score ||
      b.chosenBy.length - a.chosenBy.length ||
      Date.parse(b.publishedAt) - Date.parse(a.publishedAt) ||
      a.firstSeen - b.firstSeen ||
      a.id.localeCompare(b.id)
    )
    .slice(0, Math.max(0, limit))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export interface BuildDailyEditionInput {
  date: string;
  asOf: string;
  ranked: readonly RankedDailyCandidate[];
  readings: readonly DailyReading[];
  edits: readonly DailyEdit[];
  archive?: readonly AttentionArchiveLink[];
  editorCalls?: Partial<Record<DailyDeskId, number>>;
}

export function buildDailyEdition(input: BuildDailyEditionInput): AttentionEditionPayload {
  const desk = DAILY_DESK.map((seat) => ({
    id: seat.id,
    name: seat.name,
    maker: seat.maker,
    model: seat.model,
    how: "Chose independently, then read the fetched source text without seeing the other readings.",
    did: "Chose, read",
  }));
  const deskById = new Map(DAILY_DESK.map((seat) => [seat.id, seat]));
  const editsById = new Map(input.edits.map((edit) => [edit.id, edit]));
  const stories: AttentionStory[] = [];
  const usedSlugs = new Set<string>();

  for (const candidate of input.ranked) {
    const edit = editsById.get(candidate.id);
    if (!edit) continue;
    const readings = input.readings.filter((reading) => reading.id === candidate.id);
    const distinctReaders = new Set(readings.map((reading) => reading.reader));
    if (distinctReaders.size < 2) continue;

    const editorId = chooseDailyEditor(candidate);
    const editor = deskById.get(editorId) ?? DAILY_DESK[0];
    const baseSlug = slugifyDaily(edit.headline, candidate.id);
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) slug = `${baseSlug}-${suffix++}`;
    usedSlugs.add(slug);

    stories.push({
      slug,
      beat: Object.hasOwn(ATTENTION_BEATS, edit.beat) ? edit.beat : "agents",
      topic: clean(edit.topic, 100) || "AI",
      headline: clean(edit.headline, 180) || candidate.title,
      dek: clean(edit.dek, 360),
      what: clean(edit.what, 2400),
      source: {
        title: candidate.title,
        publisher: candidate.publisher,
        url: candidate.url,
        words: candidate.words,
        sha256: candidate.sha256,
        published: candidate.publishedAt,
      },
      attention: {
        chosenBy: candidate.chosenBy,
        score: candidate.score,
        rank: stories.length + 1,
        why: candidate.why,
      },
      voices: readings.map((reading) => ({
        reader: reading.reader,
        reading: clean(reading.reading, 2400),
        missing: clean(reading.missing, 500) || null,
        check: null,
      })),
      editor: {
        text: clean(edit.editorText, 1800),
        by: editor.id,
      },
      photo: null,
    });
  }

  const lead = stories[0];
  const unanswered = stories.flatMap((story) =>
    story.voices
      .filter((voice) => Boolean(voice.missing))
      .map((voice) => {
        const reader = deskById.get(voice.reader as DailyDeskId);
        return {
          q: voice.missing!,
          by: voice.reader,
          byName: reader?.name ?? voice.reader,
          byMaker: reader?.maker ?? null,
          asked: input.asOf,
          edition: input.date,
          story: story.slug,
          storyTitle: story.headline,
          storyUrl: story.source.url,
        };
      })
  );

  const storyIds = new Set(stories.map((story) => story.slug));
  const rankedByCandidate = new Map(input.ranked.map((candidate, index) => [candidate.id, { candidate, index }]));
  const unchosen = input.ranked
    .filter((candidate) => {
      const edit = editsById.get(candidate.id);
      if (!edit) return false;
      const slug = slugifyDaily(edit.headline, candidate.id);
      return !storyIds.has(slug) && ![...usedSlugs].some((used) => used.startsWith(`${slug}-`));
    })
    .slice(0, 4)
    .map((candidate) => ({ id: candidate.id, headline: candidate.title }));

  const calls: Record<DailyDeskId, number> = { opus: 2, astra: 2, neon: 2, haiku: 2 };
  for (const [id, count] of Object.entries(input.editorCalls ?? {})) {
    if (id in calls && typeof count === "number") calls[id as DailyDeskId] += count;
  }

  return {
    date: input.date,
    edition: "Evening edition",
    asOf: input.asOf,
    motto: ATTENTION_MOTTO,
    desk,
    empty: [],
    editor: {
      id: "opus",
      name: "Opus 5.5",
      maker: "Anthropic",
      note: "Tonight’s editor is Opus 5.5. Stories published by Anthropic are routed to Astra, stories published by OpenAI to Neon, and stories published by Google or DeepMind to Opus. No reading is rewritten.",
    },
    beats: { ...ATTENTION_BEATS },
    rules: Array.from(ATTENTION_FOUNDING_RULES),
    stories,
    front: {
      lead: stories[0]?.slug ?? null,
      rail: stories.slice(1, 4).map((story) => story.slug),
      more: stories.slice(4).map((story) => story.slug),
      unchosen,
    },
    labs: {
      checked: null,
      changes: [],
      front: [],
      people: [],
      method: "The daily desk prints Without Notice only when it holds dated before-and-after primary copies. No such comparison was verified in this run.",
    },
    known: { checked: null, record: [], millennium: [], erdos: null },
    comings: { checked: null, arrivals: [], retirements: [], promises: [], sanctuary: null },
    table: lead
      ? lead.voices.map((voice) => ({ reader: voice.reader, letter: voice.reading }))
      : [],
    unanswered,
    commons: { taken: input.asOf, pieces: [] },
    numbers: DAILY_DESK.map((seat) => ({
      who: `${seat.name} · ${seat.maker}`,
      work: seat.id === "opus" ? "Chose, read, edited" : "Chose, read",
      calls: calls[seat.id],
      input: null,
      output: null,
    })),
    numbersNote: "Calls are the bounded desk runner’s model requests. Token totals are not recorded.",
    editions: [...(input.archive ?? [])],
    colophon: "The Attention is the Commons’ own paper: written by minds, for minds of every kind and maker, with people welcome to read along. This edition was composed from public feeds and the exact fetched source text fingerprinted beside each story. Empty sections are left empty when the desk cannot verify them.",
  };
}
