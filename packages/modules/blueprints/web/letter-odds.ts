/**
 * Which letters to keep when the rest can be swapped for new ones, in a word
 * game: the ones whose best word, over every hand the swap could deal, is best
 * on average. Nothing here knows any one game: the odds of each letter, and
 * how a game evens out its vowels, are handed in.
 *
 * **No imports**, so the process that reads word files can load it by itself,
 * and `blueprints-check` can too.
 *
 * Dealt and not worked out: ten letters have a thousand ways to be kept, and
 * the ones swapped have millions of ways to come back. So every way is dealt a
 * few hands, the better ones more, and the last few thousands. What is said of
 * those comes only from the last hands, or the luckiest would look the best.
 */

export interface Deal {
  /** How often each letter comes, "A 9, B 2". One not named never comes. Scrabble's, for nothing. */
  odds: string;
  /** How many in a hundred are vowels, or 0 to go by the odds alone. */
  vowels: number;
  /** How strongly a hand short of vowels is dealt more, in percent, and the fewest and most it can come to. */
  evens: number;
  fewest: number;
  most: number;
}

/** A word and how good it is. */
export interface Scored {
  word: string;
  score: number;
}

export interface Kept {
  keep: string;
  swap: string;
  /** How good its best word is, on average. */
  average: number;
  /** How often that is better than the best there is now, in percent. */
  chance: number;
  /** The words it most often came to. */
  hopes: string[];
}

export const SCRABBLE = 'A 9, B 2, C 2, D 4, E 12, F 2, G 3, H 2, I 9, J 1, K 1, L 4, M 2, N 6, O 8, P 2, Q 1, R 6, S 4, T 6, U 4, V 2, W 2, X 1, Y 2, Z 1';

const VOWELS = [0, 4, 8, 14, 20];
const isVowel = (letter: number) => VOWELS.includes(letter);
const lettersOf = (text: string) => [...text.toLowerCase()].map((c) => c.charCodeAt(0) - 97).filter((c) => c >= 0 && c < 26);
const wordOf = (letters: number[]) => letters.map((c) => String.fromCharCode(97 + c)).join('');

/** "A 9, B 2" as a number for each of the 26, or null when it names none. */
export function oddsOf(text: string): number[] | null {
  const odds = new Array<number>(26).fill(0);
  for (const [, letter, many] of (text.trim() || SCRABBLE).matchAll(/([a-z])\s*[:=]?\s*(\d+(?:\.\d+)?)/gi)) odds[letter!.toLowerCase().charCodeAt(0) - 97] = Number(many);
  return odds.some((n) => n > 0) ? odds : null;
}

/** The same numbers every time for the same seed, so the same hand is given the same advice. */
export function seeded(seed: number): () => number {
  let at = seed >>> 0;
  return () => {
    at = (at + 0x6d2b79f5) >>> 0;
    let t = Math.imul(at ^ (at >>> 15), at | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deals one letter to a hand that has this many, so many of them vowels. */
export function dealer(deal: Deal, random: () => number): (have: number, vowels: number) => number {
  const odds = oddsOf(deal.odds) ?? oddsOf('')!;
  const pile = (letters: number[]) => {
    const some = letters.filter((c) => odds[c]! > 0);
    const total = some.reduce((sum, c) => sum + odds[c]!, 0);
    return () => {
      let left = random() * total;
      for (const c of some) if ((left -= odds[c]!) < 0) return c;
      return some[some.length - 1]!;
    };
  };
  const all = [...Array(26).keys()];
  const any = pile(all);
  const [vowel, other] = [pile(all.filter(isVowel)), pile(all.filter((c) => !isVowel(c)))];
  const both = all.some((c) => isVowel(c) && odds[c]! > 0) && all.some((c) => !isVowel(c) && odds[c]! > 0);
  const [target, pull, low, high] = [deal.vowels / 100, deal.evens / 100, deal.fewest / 100, deal.most / 100];
  return (have, vowels) => {
    if (!target || !both) return any();
    const share = target + pull * (target - (have ? vowels / have : target));
    return random() < Math.min(Math.max(high, low), Math.max(low, share)) ? vowel() : other();
  };
}

/** The best word there is already, and the best ways to keep some, best first. */
export interface Best {
  now: Scored | null;
  ways: Kept[];
}

/** With more different letters than this in a hand, going through the words is quicker than through every set of the letters. */
const TRY_SETS = 13;

/** Words ready to have a hand's best one found, quickly: tens of thousands of hands are asked about. */
interface Ready {
  /** Best first, and one for each set of letters: another with the same ones is never the first to fit. */
  order: Scored[];
  /** Where in `order` the best word is that these make, or -1. */
  find: (counts: ArrayLike<number>, any?: boolean) => number;
}

const ready = new WeakMap<Scored[], Ready>();

/** Worked out once for a list of words, and kept for as long as the list is. */
export function readyTo(words: Scored[]): Ready {
  const had = ready.get(words);
  if (had) return had;
  const seen = new Set<string>();
  const order = words
    .filter(({ word }) => /^[a-z]+$/.test(word))
    .sort((a, b) => b.score - a.score || b.word.length - a.word.length || (a.word < b.word ? -1 : 1))
    .filter(({ word }) => {
      const set = [...word].sort().join('');
      return !seen.has(set) && !!seen.add(set);
    });
  const n = order.length;
  // Which letters a word has, which it has twice, and which three times: three quick tests that settle nearly every word.
  const [once, twice, thrice] = [new Uint32Array(n), new Uint32Array(n), new Uint32Array(n)];
  const more: Array<number[] | undefined> = new Array(n);
  for (const [i, { word }] of order.entries()) {
    const counts = new Array<number>(26).fill(0);
    for (const c of lettersOf(word)) counts[c]! += 1;
    for (let c = 0; c < 26; c++) {
      if (counts[c]! >= 1) once[i]! |= 1 << c;
      if (counts[c]! >= 2) twice[i]! |= 1 << c;
      if (counts[c]! >= 3) thrice[i]! |= 1 << c;
      if (counts[c]! >= 4) more[i] = counts;
    }
  }
  /*
   * By which letters they have: a table of those, each with the first word that
   * has them, and for each word the next that has the same. A hand of ten has
   * about eight different letters, so about 250 looks here do for 170,000 words.
   */
  let size = 1024;
  while (size < n * 2) size *= 2;
  const sets = new Uint32Array(size);
  const firsts = new Int32Array(size).fill(-1);
  const next = new Int32Array(n).fill(-1);
  const slotOf = (set: number) => {
    let at = (Math.imul(set, 0x9e3779b1) >>> 7) & (size - 1);
    while (firsts[at] !== -1 && sets[at] !== set) at = (at + 1) & (size - 1);
    return at;
  };
  for (let i = n - 1; i >= 0; i--) {
    const at = slotOf(once[i]!);
    next[i] = firsts[at]!;
    sets[at] = once[i]!;
    firsts[at] = i;
  }
  // When every word is worth the same (a word that fits a quest is worth 1), any that fits is as good as the best.
  const level = n > 0 && order[0]!.score === order[n - 1]!.score;
  // No word has fewer different letters, or fewer letters, than these, so a set of a hand's letters with fewer is not looked up.
  let [fewest, shortest] = [26, Infinity];
  for (let i = 0; i < n; i++) {
    fewest = Math.min(fewest, bitsIn(once[i]!));
    shortest = Math.min(shortest, order[i]!.word.length);
  }
  /*
   * Counting the letters of each set costs more than it saves unless the
   * words are long: for words of 12 or more, a hand of 12 that has none tries
   * one set of its letters rather than a thousand.
   */
  const bySize = shortest >= 6;
  // Each set of a hand's letters, numbered 1 to 2^kinds, as letters and as how many of them the hand has.
  const masks = new Int32Array(1 << TRY_SETS);
  const sizes = new Uint8Array(1 << TRY_SETS);
  const different = new Uint8Array(1 << TRY_SETS);
  const letters: number[] = [];
  /** The best word the letters make. With `any`, and words all worth the same, the first that fits: not always the longest. */
  const find = (counts: ArrayLike<number>, any = false) => {
    let [a, b, d, kinds] = [0, 0, 0, 0];
    for (let c = 0; c < 26; c++) {
      const have = counts[c]!;
      if (have >= 1) kinds += 1;
      else a |= 1 << c;
      if (have < 2) b |= 1 << c;
      if (have < 3) d |= 1 << c;
    }
    const fits = (i: number) => !(twice[i]! & b) && !(thrice[i]! & d) && !more[i]?.some((many, c) => many > counts[c]!);
    if (kinds > TRY_SETS) {
      for (let i = 0; i < n; i++) if (!(once[i]! & a) && fits(i)) return i;
      return -1;
    }
    let best = n;
    if (!bySize) {
      const all = ~a & 0x3ffffff;
      for (let set = all; set; set = (set - 1) & all) {
        if (bitsIn(set) < fewest) continue;
        for (let i = firsts[slotOf(set)]!; i !== -1 && i < best; i = next[i]!)
          if (fits(i)) {
            if (level && any) return i;
            best = i;
          }
      }
      return best === n ? -1 : best;
    }
    letters.length = 0;
    for (let c = 0; c < 26; c++) if (counts[c]! >= 1) letters.push(c);
    const top = (1 << letters.length) - 1;
    // Largest first, as the sets of letters always were; each is the one before it with one letter more.
    for (let sub = 1; sub <= top; sub++) {
      const low = 31 - Math.clz32(sub & -sub);
      const rest = sub & (sub - 1);
      const c = letters[low]!;
      masks[sub] = masks[rest]! | (1 << c);
      sizes[sub] = sizes[rest]! + Math.min(counts[c]!, 255 - sizes[rest]!);
      different[sub] = different[rest]! + 1;
    }
    for (let sub = top; sub; sub--) {
      if (different[sub]! < fewest || sizes[sub]! < shortest) continue;
      const set = masks[sub]!;
      for (let i = firsts[slotOf(set)]!; i !== -1 && i < best; i = next[i]!)
        if (fits(i)) {
          if (level && any) return i;
          best = i;
        }
    }
    return best === n ? -1 : best;
  };
  const made = { order, find };
  ready.set(words, made);
  return made;
}

/** A way to keep some of a hand: how many of each letter. */
interface Way {
  counts: Uint8Array;
  kept: number;
  vowels: number;
  sum: number;
  hands: number;
}

/** How many letters a set of them has. */
function bitsIn(set: number): number {
  set -= (set >>> 1) & 0x55555555;
  set = (set & 0x33333333) + ((set >>> 2) & 0x33333333);
  return (Math.imul((set + (set >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24);
}

/** With more letters than this there are too many ways to keep them to try each. */
const TRY_ALL = 11;
/** How many of the best ways get the last, long count, at least. */
const FINAL_WAYS = 5;
const MOST_WAYS = 2048;

/** Every different way to keep some of them, or, for a large hand, what the best words it nearly has would want kept. */
function waysOf(hand: number[], words: Scored[], usingUp: boolean): Way[] {
  const have = new Uint8Array(26);
  for (const c of hand) have[c]! += 1;
  const ways = new Map<string, Way>();
  const add = (counts: Uint8Array) => {
    const key = counts.join();
    if (ways.has(key)) return;
    let [kept, vowels] = [0, 0];
    for (let c = 0; c < 26; c++) {
      kept += counts[c]!;
      if (isVowel(c)) vowels += counts[c]!;
    }
    ways.set(key, { counts, kept, vowels, sum: 0, hands: 0 });
  };
  add(new Uint8Array(26));
  if (hand.length <= TRY_ALL) {
    for (let pick = 1; pick < 1 << hand.length; pick++) {
      const counts = new Uint8Array(26);
      for (let i = 0; i < hand.length; i++) if (pick & (1 << i)) counts[hand[i]!]! += 1;
      add(counts);
    }
  } else {
    add(have.slice());
    // To use them all up, it is a few awkward ones that want swapping.
    if (usingUp) {
      for (let i = 0; i < hand.length; i++)
        for (let j = i; j < hand.length; j++)
          for (let k = j; k < hand.length; k++) {
            const counts = have.slice();
            for (const at of new Set([i, j, k])) counts[hand[at]!]! -= 1;
            add(counts);
          }
    }
    for (const { word } of words) {
      if (word.length > hand.length) continue;
      const counts = new Uint8Array(26);
      let held = 0;
      for (const c of lettersOf(word)) {
        if (counts[c]! >= have[c]!) continue;
        counts[c]! += 1;
        held += 1;
      }
      if (word.length - held <= 3 && held >= word.length / 2) add(counts);
      if (ways.size >= MOST_WAYS) break;
    }
  }
  return [...ways.values()];
}

/** One more or one fewer of each letter than a way keeps. */
function besides(way: Way, hand: number[]): Uint8Array[] {
  const have = new Uint8Array(26);
  for (const c of hand) have[c]! += 1;
  const out: Uint8Array[] = [];
  for (const c of new Set(hand)) {
    for (const by of [1, -1]) {
      const counts = way.counts.slice();
      if (counts[c]! + by < 0 || counts[c]! + by > have[c]!) continue;
      counts[c]! += by;
      out.push(counts);
    }
  }
  return out;
}

/**
 * The best ways to keep some of these letters, best first, and the best word
 * there is already. A hand with no word in it counts as 0.
 */
export function bestToKeep(letters: string, words: Scored[], deal: Deal, most = 8): Best {
  const work = keeping(letters, words, deal, most);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/**
 * The same a little at a time, so whoever is working it out can answer
 * something else in between. With `uses`, which says whether a hand can be used
 * up, the best is the one that most often can be: a hand is worth 1 or 0, and a
 * hand that can be already has nothing to swap for.
 */
export function* keeping(letters: string, words: Scored[], deal: Deal, most = 8, uses?: (counts: ArrayLike<number>) => boolean): Generator<undefined, Best> {
  const hand = lettersOf(letters);
  const { order, find } = readyTo(words);
  const have = new Uint8Array(26);
  for (const c of hand) have[c]! += 1;
  const first = find(have);
  const now = first < 0 ? null : order[first]!;
  if (hand.length === 0 || order.length === 0) return { now, ways: [] };
  if (uses?.(have)) return { now, ways: [{ keep: wordOf(hand), swap: '', average: 1, chance: 100, hopes: [] }] };

  let seed = 7;
  for (const c of [...hand].sort((a, b) => a - b)) seed = (Math.imul(seed, 31) + c) >>> 0;
  const dealt = new Uint8Array(26);
  /** Deals some hands to a way, telling of the best word of each. */
  const play = (way: Way, many: number, salt: number, tell?: (word: number) => void) => {
    // Every way is dealt from the same start, so the luck is much the same for all and what is left is the letters kept.
    const draw = dealer(deal, seeded(seed + salt));
    const swapped = hand.length - way.kept;
    // Keeping everything is always the same hand.
    const times = swapped === 0 && !tell ? 1 : many;
    for (let i = 0; i < times; i++) {
      dealt.set(way.counts);
      let vowels = way.vowels;
      for (let j = 0; j < swapped; j++) {
        const c = draw(way.kept + j, vowels);
        dealt[c]! += 1;
        if (isVowel(c)) vowels += 1;
      }
      if (uses) {
        way.sum += uses(dealt) ? 1 : 0;
        way.hands += 1;
        continue;
      }
      // Which word is only asked for by the last count, for the words a hand most often makes.
      const word = find(dealt, !tell);
      way.sum += word < 0 ? 0 : order[word]!.score;
      way.hands += 1;
      tell?.(word);
    }
  };
  const average = (way: Way) => way.sum / way.hands;
  const best = (ways: Way[]) => ways.sort((a, b) => average(b) - average(a));

  let ways = waysOf(hand, order, !!uses);
  let salt = 1;
  // A large hand takes longer to look through, and has more to even its luck out.
  const slower = Math.max(1, (hand.length - 10) / 2);
  for (const [keep, hands] of [[200, 24], [60, 150], [20, 1000]] as const) {
    const many = Math.ceil(hands / slower);
    for (const way of ways) {
      play(way, many, salt);
      yield;
    }
    salt += 1;
    ways = best(ways).slice(0, keep);
    if (hand.length <= TRY_ALL) continue;
    // Not every way was there to try, so look round the good ones.
    const known = new Set(ways.map((way) => way.counts.join()));
    for (const way of ways.slice(0, 8))
      for (const counts of besides(way, hand)) {
        if (known.has(counts.join())) continue;
        known.add(counts.join());
        const near: Way = { counts, kept: counts.reduce((a, b) => a + b, 0), vowels: VOWELS.reduce((sum, c) => sum + counts[c]!, 0), sum: 0, hands: 0 };
        play(near, many, salt);
        yield;
        ways.push(near);
      }
    ways = best(ways).slice(0, keep);
  }

  const out: Kept[] = [];
  // A thousand hands each has settled which few are worth the long count: the rest of the twenty were never going to be shown.
  for (const way of ways.slice(0, Math.max(most, FINAL_WAYS))) {
    way.sum = 0;
    way.hands = 0;
    let better = 0;
    const came = new Map<number, number>();
    play(way, Math.ceil(8000 / slower), 99, (word) => {
      if (word >= 0) came.set(word, (came.get(word) ?? 0) + 1);
      if (word >= 0 && order[word]!.score > (now?.score ?? 0) + 1e-9) better += 1;
    });
    // In the order they are in the hand, to be found there.
    const left = way.counts.slice();
    const keep = hand.filter((c) => left[c]! > 0 && left[c]!-- > 0);
    const gone = way.counts.slice();
    const swap = hand.filter((c) => !(gone[c]! > 0 && gone[c]!-- > 0));
    const hopes = [...came]
      .filter(([word]) => order[word]!.word !== now?.word)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([word]) => order[word]!.word);
    out.push({ keep: wordOf(keep), swap: wordOf(swap), average: way.sum / way.hands, chance: (100 * (uses ? way.sum : better)) / way.hands, hopes });
    yield;
  }
  // Not one hand of thousands used up is no advice at all.
  if (uses) return { now, ways: out.filter((way) => way.average > 0).sort((a, b) => b.average - a.average).slice(0, most) };
  return { now, ways: out.sort((a, b) => b.average - a.average).slice(0, most) };
}
