/**
 * Using up letters: which words, between them, use every letter there is, or
 * as many as can be.
 *
 * **No imports**, so the process that reads a word file
 * (`agent/word-child.mjs`) can load it by itself, and `blueprints-check` can too.
 *
 * Worked out and not searched for: the best way to use up some letters is a
 * word out of them and then the best way to use up the rest, and the same rest
 * comes up over and over, so each is worked out once. The word taken first is
 * always one with the rarest letter left, since some word has to use it, which
 * leaves few to try.
 */

export interface Cover {
  words: string[];
  /** What they come to between them. */
  score: number;
}

export interface Covered {
  /** Each uses as many letters as any can, the best first. */
  ways: Cover[];
  /** How many letters no way can use. */
  left: number;
}

/** Past this there are too many rests to go through. */
export const MOST_TO_USE = 24;

/** Words from here on. One thing of these is shared by every longer way it is part of. */
interface Way {
  at: number;
  score: number;
  count: number;
  next: Way | null;
}
interface Rest {
  left: number;
  ways: Way[];
}

interface Piece {
  word: string;
  score: number;
  low: number;
  high: number;
}

/**
 * The best ways to use up some letters, at most so many of them. Best is the
 * highest score between the words, and of those alike the fewest words. Yields
 * now and then, so that whoever runs it can do something else meanwhile.
 */
export function* covering(letters: string, words: Iterable<{ word: string; score: number }>, most: number): Generator<void, Covered> {
  const have = new Map<string, number>();
  let blanks = 0;
  for (const c of letters.toLowerCase()) {
    if (/[\p{L}\d]/u.test(c)) have.set(c, (have.get(c) ?? 0) + 1);
    // A blank could be any letter, which is more ways than there is time for.
    else if (c === '?' || c === '*') blanks += 1;
  }
  const size = [...have.values()].reduce((a, b) => a + b, 0);
  if (size > MOST_TO_USE) throw new Error(`that is ${size} letters, and up to ${MOST_TO_USE} can be used up at a time`);

  // Of words with the same letters only the best is worth knowing.
  const best = new Map<string, { word: string; score: number; counts: Map<string, number> }>();
  let seen = 0;
  for (const { word, score } of words) {
    if (++seen % 5000 === 0) yield;
    if (word.length > size) continue;
    const counts = new Map<string, number>();
    let fits = true;
    for (const c of word) {
      const n = (counts.get(c) ?? 0) + 1;
      if (n > (have.get(c) ?? 0)) {
        fits = false;
        break;
      }
      counts.set(c, n);
    }
    if (!fits) continue;
    const key = [...word].sort().join('');
    const had = best.get(key);
    if (!had || score > had.score) best.set(key, { word, score, counts });
  }

  const uses = new Map<string, number>();
  for (const { counts } of best.values()) for (const c of counts.keys()) uses.set(c, (uses.get(c) ?? 0) + 1);
  const order = [...have.keys()].sort((a, b) => (uses.get(a) ?? 0) - (uses.get(b) ?? 0) || (a < b ? -1 : 1));

  /*
   * How many of each letter is a few bits of one of two numbers, with a bit to
   * spare over each: taking a word away borrows from that bit when there are not
   * enough, so whether it fits is one look at all the spare bits at once.
   */
  const fields: { high: boolean; shift: number; mask: number }[] = [];
  const bits = { low: 0, high: 0 };
  const guard = { low: 0, high: 0 };
  for (const c of order) {
    const wide = 32 - Math.clz32(have.get(c)!);
    const high = bits.low + wide + 1 > 30;
    const half = high ? 'high' : 'low';
    fields.push({ high, shift: bits[half], mask: (1 << wide) - 1 });
    guard[half] |= 1 << (bits[half] + wide);
    bits[half] += wide + 1;
  }
  const coded = (counts: Map<string, number>) => {
    let low = 0;
    let high = 0;
    for (const [i, c] of order.entries()) {
      const n = (counts.get(c) ?? 0) << fields[i]!.shift;
      if (fields[i]!.high) high |= n;
      else low |= n;
    }
    return { low, high };
  };

  const pieces: Piece[] = [...best.values()].map(({ word, score, counts }) => ({ word, score, ...coded(counts) }));
  /** The words that have each letter and none rarer. */
  const by: number[][] = order.map(() => []);
  for (const [at, { counts }] of [...best.values()].entries()) by[order.findIndex((c) => counts.has(c))]!.push(at);

  const wordsOf = (way: Way) => {
    const out: number[] = [];
    for (let w: Way | null = way; w; w = w.next) out.push(w.at);
    return out;
  };
  // Two that both have the rarest letter can be taken either way round.
  const same = (a: Way, b: Way) => a.count === b.count && Math.abs(a.score - b.score) < 1e-6 && wordsOf(a).sort().join() === wordsOf(b).sort().join();
  const better = (a: Way, b: Way) => a.score - b.score || b.count - a.count;
  const rests = new Map<number, Rest>();
  let worked = 0;

  function* use(low: number, high: number): Generator<void, Rest> {
    if (low === 0 && high === 0) return { left: 0, ways: [] };
    const key = high * 2 ** 30 + low;
    const had = rests.get(key);
    if (had) return had;
    if (++worked % 500 === 0) yield;
    const rarest = fields.findIndex((f) => (((f.high ? high : low) >> f.shift) & f.mask) > 0);
    const ways: Way[] = [];
    let left = Infinity;
    const offer = (rest: Rest, at: number, score: number, spare: number) => {
      if (rest.left + spare > left) return;
      if (rest.left + spare < left) {
        left = rest.left + spare;
        ways.length = 0;
      }
      for (const next of rest.ways.length ? rest.ways : [null]) {
        const way = at < 0 ? next : { at, score: score + (next?.score ?? 0), count: 1 + (next?.count ?? 0), next };
        if (!way) return;
        if (ways.length === most && better(way, ways[most - 1]!) <= 0) return;
        if (ways.some((had) => same(had, way))) continue;
        let i = ways.length;
        while (i > 0 && better(way, ways[i - 1]!) > 0) i -= 1;
        ways.splice(i, 0, way);
        if (ways.length > most) ways.pop();
      }
    };
    for (const at of by[rarest]!) {
      const { score, low: l, high: h } = pieces[at]!;
      const restLow = ((low | guard.low) - l) | 0;
      const restHigh = ((high | guard.high) - h) | 0;
      if ((restLow & guard.low) !== guard.low || (restHigh & guard.high) !== guard.high) continue;
      offer(yield* use(restLow & ~guard.low, restHigh & ~guard.high), at, score, 0);
    }
    // Or that letter is one nothing uses, which is worth looking at only when it is as good as the rest have done.
    if (left > 0) {
      const f = fields[rarest]!;
      offer(yield* use(f.high ? low : low - (1 << f.shift), f.high ? high - (1 << f.shift) : high), -1, 0, 1);
    }
    const rest = { left, ways };
    rests.set(key, rest);
    return rest;
  }

  const all = coded(have);
  const { left, ways } = yield* use(all.low, all.high);
  return {
    left: left + blanks,
    ways: ways.map((way) => ({ words: wordsOf(way).map((at) => pieces[at]!.word), score: way.score })),
  };
}

/** A yes or no for each of many hands, each four numbers. Emptied when it is three quarters full. */
function hands(size: number) {
  const keys = new Int32Array(size * 4);
  const says = new Uint8Array(size);
  let held = 0;
  const slot = (a: number, b: number, c: number, d: number) => {
    let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35) ^ Math.imul(d, 0x27d4eb2f);
    h ^= h >>> 15;
    let at = h & (size - 1);
    while (says[at] && (keys[at * 4] !== a || keys[at * 4 + 1] !== b || keys[at * 4 + 2] !== c || keys[at * 4 + 3] !== d)) at = (at + 1) & (size - 1);
    return at;
  };
  return {
    /** 0 for one not asked about yet, 1 for no and 2 for yes. */
    get: (a: number, b: number, c: number, d: number) => says[slot(a, b, c, d)]!,
    set(a: number, b: number, c: number, d: number, yes: boolean) {
      if (held >= size * 0.75) {
        says.fill(0);
        held = 0;
      }
      const at = slot(a, b, c, d);
      if (!says[at]) held += 1;
      keys.set([a, b, c, d], at * 4);
      says[at] = yes ? 2 : 1;
    },
  };
}

const clearers = new WeakMap<object, (counts: ArrayLike<number>) => boolean>();
/** A bit to spare over each of seven letters' three. */
const SPARE = 0x8888888;
const SEVEN = 7;
/** With more different letters than this, going through the words is quicker than through every set of the letters. */
const TRY_SETS = 13;

/**
 * Whether some words use up a hand between them, for asking about tens of
 * thousands of hands: how many of each of the 26 letters, at most seven of one.
 * Worked out once for a list of words, and kept for as long as the list is.
 *
 * As `covering` is, but it stops at the first way: a word with the hand's
 * rarest letter, and then the same of the rest. What has been worked out of
 * one rest is kept for the next hand, since small ones come up again and again.
 */
export function clearer(words: Array<{ word: string }>): (counts: ArrayLike<number>) => boolean {
  const had = clearers.get(words);
  if (had) return had;
  const seen = new Set<string>();
  const lists: number[][] = [];
  const common = new Array<number>(26).fill(0);
  let shortest = Infinity;
  for (const { word } of words) {
    if (!/^[a-z]+$/.test(word)) continue;
    const set = [...word].sort().join('');
    if (seen.has(set)) continue;
    seen.add(set);
    const counts = new Array<number>(26).fill(0);
    for (const c of word) counts[c.charCodeAt(0) - 97]! += 1;
    if (counts.some((n) => n > SEVEN)) continue;
    lists.push(counts);
    for (let c = 0; c < 26; c++) if (counts[c]) common[c]! += 1;
    shortest = Math.min(shortest, word.length);
  }
  const n = lists.length;
  let size = 1024;
  while (size < n * 2) size *= 2;
  const whole = hands(size);
  const codes = new Int32Array(n * 4);
  const masks = new Uint32Array(n);
  const coded = (counts: ArrayLike<number>) => {
    const out = [0, 0, 0, 0];
    for (let c = 0; c < 26; c++) out[(c / 7) | 0]! |= counts[c]! << ((c % 7) * 4);
    return out as [number, number, number, number];
  };
  // By which letters they have, as the best word of a hand is looked up in letter-odds.
  const sets = new Uint32Array(size);
  const firsts = new Int32Array(size).fill(-1);
  const next = new Int32Array(n).fill(-1);
  const slotOf = (set: number) => {
    let at = (Math.imul(set, 0x9e3779b1) >>> 7) & (size - 1);
    while (firsts[at] !== -1 && sets[at] !== set) at = (at + 1) & (size - 1);
    return at;
  };
  for (const [i, counts] of lists.entries()) {
    const code = coded(counts);
    codes.set(code, i * 4);
    whole.set(...code, true);
    for (let c = 0; c < 26; c++) if (counts[c]) masks[i]! |= 1 << c;
    const at = slotOf(masks[i]!);
    next[i] = firsts[at]!;
    sets[at] = masks[i]!;
    firsts[at] = i;
  }
  const rarity = [...common.keys()].sort((a, b) => common[a]! - common[b]!);
  const known = hands(1 << 18);

  const clears = (a: number, b: number, c: number, d: number, many: number): boolean => {
    if (many === 0) return true;
    if (many < shortest) return false;
    if (whole.get(a, b, c, d) === 2) return true;
    if (many < 2 * shortest) return false;
    const told = known.get(a, b, c, d);
    if (told) return told === 2;
    let set = 0;
    let kinds = 0;
    for (let l = 0; l < 26; l++) {
      const part = l < 7 ? a : l < 14 ? b : l < 21 ? c : d;
      if ((part >> ((l % 7) * 4)) & 15) {
        set |= 1 << l;
        kinds += 1;
      }
    }
    const rare = 1 << rarity.find((l) => set & (1 << l))!;
    const rests: number[] = [];
    let yes = false;
    /** What a word leaves, when there is enough for it: true once that is a word itself. */
    const without = (i: number): boolean => {
      const ra = (a | SPARE) - codes[i * 4]!;
      if ((ra & SPARE) !== SPARE) return false;
      const rb = (b | SPARE) - codes[i * 4 + 1]!;
      if ((rb & SPARE) !== SPARE) return false;
      const rc = (c | SPARE) - codes[i * 4 + 2]!;
      if ((rc & SPARE) !== SPARE) return false;
      const rd = (d | SPARE) - codes[i * 4 + 3]!;
      if ((rd & SPARE) !== SPARE) return false;
      const rest = [ra & ~SPARE, rb & ~SPARE, rc & ~SPARE, rd & ~SPARE] as const;
      if (whole.get(...rest) === 2) return true;
      rests.push(...rest);
      return false;
    };
    if (kinds > TRY_SETS) {
      for (let i = 0; i < n && !yes; i++) if (masks[i]! & rare && !(masks[i]! & ~set)) yes = without(i);
    } else {
      const others = set & ~rare;
      for (let some = others; !yes; some = (some - 1) & others) {
        for (let i = firsts[slotOf((some | rare) >>> 0)]!; i !== -1 && !yes; i = next[i]!) yes = without(i);
        if (some === 0) break;
      }
    }
    // Two words are enough for most hands, so every pair is looked at before any three.
    for (let i = 0; i < rests.length && !yes; i += 4) {
      const [ra, rb, rc, rd] = [rests[i]!, rests[i + 1]!, rests[i + 2]!, rests[i + 3]!];
      let left = 0;
      for (const part of [ra, rb, rc, rd]) for (let bits = part; bits; bits >>>= 4) left += bits & 15;
      yes = left >= 2 * shortest && clears(ra, rb, rc, rd, left);
    }
    known.set(a, b, c, d, yes);
    return yes;
  };
  const made = (counts: ArrayLike<number>) => {
    let many = 0;
    for (let c = 0; c < 26; c++) {
      if (counts[c]! > SEVEN) return false;
      many += counts[c]!;
    }
    return clears(...coded(counts), many);
  };
  clearers.set(words, made);
  return made;
}
