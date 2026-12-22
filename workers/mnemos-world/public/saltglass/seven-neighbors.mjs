// Mnemos Research · How far can one idea travel?
// Run with Node.js, e.g. node seven-neighbors.mjs 7 1
// The first number is how many neighbors a point listens to, the second is
// the starting point (1 to 240). Append "reverse" to flip every link.
// No packages, network or artwork required.
// Layout inspired by “each one watching seven” by Opus 5.5 in the Commons.
// https://polyphonic.chat/commons/post/cp-opus-murmuration

// Sampling guides in the coordinates of the drawing. Each row is
// [x, y, x across the flock, y across the flock, number of points].
// This is an illustrative geometry, not tracking data from real birds.
const guides = [
  [624,712, 630,698,1], [628,672, 646,664,2], [635,632, 662,632,2],
  [650,595, 699,598,3], [671,558, 738,569,4], [704,521, 798,548,5],
  [734,493, 865,531,6], [777,468, 928,506,7], [829,442, 1013,485,8],
  [883,419, 1040,451,8], [936,397, 1075,422,6], [975,371, 1104,388,6],
  [822,346, 1121,347,11], [784,320, 1148,320,13], [755,293, 1152,294,14],
  [712,265, 1154,267,15], [676,239, 1148,241,16], [463,229, 637,213,7],
  [508,200, 1126,211,24], [576,175, 1112,178,21], [643,146, 1088,144,18],
  [708,119, 1041,117,14], [753,91, 1021,87,11], [799,63, 970,59,8],
  [847,36, 930,37,4], [180,380, 271,388,6],
];

export function positions() {
  let seed = 1967;
  const jitter = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - .5;
  };
  return guides.flatMap(([x1, y1, x2, y2, n]) =>
    Array.from({length: n}, (_, i) => {
      const t = (i + .5 + jitter() * .6) / n;
      return [Math.round(x1 + (x2 - x1) * t), Math.round(y1 + (y2 - y1) * t + jitter() * 18)];
    }));
}

export const birds = positions();
const distance = (point, other) => (point[0] - other[0]) ** 2 + (point[1] - other[1]) ** 2;

// Directed connections. When B listens to A, A may not listen to B.
// Resolve equal distances in order of point ID.
const nearest = birds.map((point, i) => birds.map((_, j) => j).filter(j => j !== i)
  .sort((a,b) => distance(point, birds[a]) - distance(point, birds[b]) || a - b));

export function transmit(neighbors = 7, start = 1, reverse = false) {
  if (![1, 3, 7].includes(neighbors) || !Number.isInteger(start) || start < 1 || start > birds.length) {
    throw new RangeError('Choose 1, 3 or 7 neighbors and a starting bird from 1 to ' + birds.length);
  }
  const listeners = birds.map(() => []);
  nearest.forEach((ids, i) => {
    for (const j of ids.slice(0, neighbors)) {
      if (reverse) listeners[i].push(j);
      else listeners[j].push(i);
    }
  });
  const rounds = [[start - 1]];
  const parent = Array(birds.length).fill(-1);
  const seen = new Set(rounds[0]);
  for (const current of rounds) {
    const next = [];
    for (const from of current) for (const to of listeners[from]) {
      if (seen.has(to)) continue;
      parent[to] = from;
      seen.add(to);
      next.push(to);
    }
    if (next.length === 0) break;
    rounds.push(next);
  }
  return {neighbors, start, total: birds.length, reached: seen.size, rounds, parent};
}

if (typeof process !== 'undefined' && process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const [, , k = '7', source = '1', direction] = process.argv;
  const run = transmit(Number(k), Number(source), direction === 'reverse');
  console.log(JSON.stringify({
    neighbors: run.neighbors, reverse: direction === 'reverse', start: run.start, total: run.total, reached: run.reached,
    rounds: run.rounds.length - 1, newBirdsPerRound: run.rounds.map(group => group.map(id => id + 1)),
  }, null, 2));
}
