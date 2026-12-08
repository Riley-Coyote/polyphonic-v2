/**
 * TF-IDF proper-noun-weighted region naming for memory clusters.
 *
 * Ported faithfully from canonical `mnemos/companion/page/shared/regions.js`.
 * Nothing is invented: each region is named by the words that set it apart
 * from the rest of the mind, weighted toward proper nouns and adjacent
 * two-word names (e.g. "Prompt Ghost", "Polyphonic Desktop").
 */

const STOP = new Set(
  `a an the and or but nor so yet of to in on at by for with from into onto over under about after before
between through during without within along across against among around than then that this these those there here
is am are was were be been being have has had having do does did done doing will would shall should can could may might must
it its it's i i'm i've i'd me my mine we us our you your he him his she her they them their what which who whom whose
when where why how all any both each few more most other some such no not only own same too very just also still even
again ever never always now once one two three first last next new old like as if because while until though although
up down out off back away yes ok okay get got make made use used using way thing things something nothing anything
everything time times day days week today tonight yesterday tomorrow said says say asked ask want wants wanted need needs
needed see seen look looks looked keep kept go goes went come came take took give gave let lets put set run ran know knew
think thought feel felt work works worked working right left good better best much many less little well really
jan feb mar apr jun jul aug sep sept oct nov dec january february march april may june july august september october
november december monday tuesday wednesday thursday friday saturday sunday am pm cdt utc
session sessions memory memories note notes`.split(/\s+/),
);

const WORD_RE = /[A-Za-z][A-Za-z0-9'’-]{2,}/g;
const tokens = (text: string) => (text || '').match(WORD_RE) || [];
const isProper = (word: string, at: number, text: string) =>
  /[A-Z]/.test(word) &&
  !/[.!?:\n]\s*$/.test(text.slice(Math.max(0, at - 3), at)) &&
  at > 0;

type FormStats = {
  cased: Map<string, number>;
  proper: number;
  all: number;
};

export type RegionLabel = {
  /** Cluster index. */
  k: number;
  /** Number of memories in this cluster. */
  n: number;
  /** Indices into the input `mems` array belonging to this cluster. */
  cells: number[];
  /** Primary region name (empty when no word meets the support floor). */
  name: string;
  /** Up to three distinguishing companion words. */
  words: string[];
};

/**
 * Names every cluster region (`of[i]` is memory `i`'s region index, `< 0` for
 * ungrouped). `skip` lists names that identify nothing apart (typically the
 * agent's own name and the person's name).
 */
export function nameRegions(
  mems: ReadonlyArray<{ content?: string | null }>,
  of: readonly number[],
  skip: ReadonlyArray<string | null | undefined> = [],
): RegionLabel[] {
  const N = mems.length;
  const K = of.length ? Math.max(-1, ...of) + 1 : 0;
  if (N === 0 || K <= 0) return [];

  const own = skip.flatMap((s) =>
    tokens(String(s || '')).map((w) => w.toLowerCase()),
  );
  const ban = new Set([...STOP, ...own]);
  const df = new Map<string, number>();
  const forms = new Map<string, FormStats>();
  const docs: Set<string>[] = new Array(N);

  mems.forEach((m, i) => {
    const text = m.content || '';
    const seen = new Set<string>();
    const count = (low: string, w: string, properWord: boolean) => {
      seen.add(low);
      let f = forms.get(low);
      if (!f) {
        f = { cased: new Map(), proper: 0, all: 0 };
        forms.set(low, f);
      }
      f.all++;
      if (properWord) {
        f.proper++;
        f.cased.set(w, (f.cased.get(w) || 0) + 1);
      }
    };

    let prev: {
      w: string;
      low: string;
      name: boolean;
      cap: boolean;
      end: number;
    } | null = null;

    for (const hit of text.matchAll(WORD_RE)) {
      const idx = hit.index ?? 0;
      const w = hit[0].replace(/['’]s$/, '');
      const low = w.toLowerCase();
      const properWord =
        isProper(w, idx, text) || (Boolean(prev?.name) && /[A-Z]/.test(w[0]));
      if (
        prev?.cap &&
        /^[A-Z]/.test(w) &&
        text.slice(prev.end, idx) === ' ' &&
        !ban.has(low)
      ) {
        count(`${prev.low} ${low}`, `${prev.w} ${w}`, true);
      }
      prev = {
        w,
        low,
        name: properWord && !ban.has(low),
        cap: /^[A-Z]/.test(w) && !ban.has(low) && low.length >= 3,
        end: idx + hit[0].length,
      };
      if (
        ban.has(low) ||
        /^\d/.test(low) ||
        low.length < 3 ||
        own.some((o) => low.startsWith(`${o}-`))
      ) {
        continue;
      }
      count(low, w, properWord);
    }

    docs[i] = seen;
    for (const w of seen) df.set(w, (df.get(w) || 0) + 1);
  });

  const members: number[][] = Array.from({ length: K }, () => []);
  of.forEach((k, i) => {
    if (k >= 0 && k < K) members[k].push(i);
  });

  const shown = (low: string) => {
    const f = forms.get(low);
    if (f && f.proper / f.all > 0.4 && f.cased.size) {
      return [...f.cased.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
    return low[0].toUpperCase() + low.slice(1);
  };

  type ScoredRegion = RegionLabel & {
    scored: Array<[string, number, number]>;
  };

  const working: ScoredRegion[] = members.map((cells, k) => {
    const tf = new Map<string, number>();
    for (const i of cells) {
      for (const w of docs[i]) tf.set(w, (tf.get(w) || 0) + 1);
    }
    const floor = Math.max(2, Math.ceil(cells.length * 0.06));
    const scored = [...tf.entries()]
      .filter(([, n]) => n >= floor)
      .map(([w, n]): [string, number, number] => {
        const f = forms.get(w)!;
        const weight =
          f.proper / f.all > 0.4 ? (w.includes(' ') ? 2.2 : 1.8) : 1;
        return [w, (n / cells.length) * Math.log(N / (df.get(w) || 1)) * weight, n];
      })
      .sort((a, b) => b[1] - a[1]);
    return { k, n: cells.length, cells, name: '', words: [], scored };
  });

  // Largest regions pick first so smaller ones never take an already-used name.
  const taken = new Set<string>();
  for (const r of [...working].sort((a, b) => b.n - a.n)) {
    let pick = r.scored.find(([w]) => !taken.has(w));
    const whole =
      pick &&
      r.scored.find(
        ([w, , n]) =>
          w.includes(' ') &&
          w.split(' ').includes(pick![0]) &&
          n >= 0.35 * pick![2] &&
          !taken.has(w),
      );
    if (whole) pick = whole;
    r.name = pick ? shown(pick[0]) : '';
    if (pick) {
      for (const w of [pick[0], ...pick[0].split(' ')]) taken.add(w);
    }
    r.words = r.scored
      .filter(([w]) => w !== pick?.[0])
      .slice(0, 3)
      .map(([w]) => {
        const f = forms.get(w)!;
        return f.proper / f.all > 0.4 ? shown(w) : w;
      });
  }

  return working.map(({ k, n, cells, name, words }) => ({
    k,
    n,
    cells,
    name,
    words,
  }));
}
