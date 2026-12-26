/**
 * Which words go together, by what they mean: a file of word meanings read,
 * and the words of one list matched to those of another.
 *
 * **No imports**, so the process that reads the files (`agent/word-child.mjs`)
 * can load it by itself, and `blueprints-check` can too.
 *
 * A word's meaning in such a file is a row of numbers, and two words used in
 * the same company have rows alike. Two kinds are read, told apart by how they
 * begin: the text one most word vectors come as (`word 0.1 -0.2 …`, a word a
 * line), and a packed one that starts `SSV1` or `SSV2`: how many words, how
 * many numbers each, then for each word its length, its letters, for `SSV2` a
 * byte whose first bit says it is a common word, and its numbers a byte apiece.
 */

export interface Vectors {
  words: string[];
  /** Where each word is. */
  at: Map<string, number>;
  dims: number;
  /** Every word's numbers one after another, 127 being 1. */
  rows: Int8Array;
  /** 1 for each word the file marks as a common one, when it marks any. */
  common?: Uint8Array;
}

const isPacked = (bytes: Uint8Array) => bytes.length > 12 && bytes[0] === 83 && bytes[1] === 83 && bytes[2] === 86 && (bytes[3] === 49 || bytes[3] === 50);

/** Read a file of meanings. Throws in words when it is not one. */
export function readVectors(bytes: Uint8Array): Vectors {
  return isPacked(bytes) ? unpacked(bytes) : fromText(bytes);
}

function unpacked(bytes: Uint8Array): Vectors {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(4, true);
  const dims = view.getUint32(8, true);
  const marked = bytes[3] === 50;
  // Asked before any room is made for it: a damaged file can claim any number.
  if (dims < 1 || dims > 4096 || count * (dims + 1) > bytes.length) throw new Error('it is cut short');
  const words: string[] = [];
  const at = new Map<string, number>();
  const rows = new Int8Array(count * dims);
  const common = marked ? new Uint8Array(count) : undefined;
  const decode = new TextDecoder();
  const signed = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  for (let i = 0; i < count; i++) {
    const length = bytes[pos] ?? 0;
    const start = pos + 1 + length + (marked ? 1 : 0);
    if (start + dims > bytes.length) throw new Error('it is cut short');
    const word = decode.decode(bytes.subarray(pos + 1, pos + 1 + length)).toLowerCase();
    words.push(word);
    at.set(word, i);
    if (common) common[i] = bytes[pos + 1 + length]! & 1;
    rows.set(signed.subarray(start, start + dims), i * dims);
    pos = start + dims;
  }
  return { words, at, dims, rows, ...(common ? { common } : {}) };
}

function fromText(bytes: Uint8Array): Vectors {
  const words: string[] = [];
  const at = new Map<string, number>();
  const all: Int8Array[] = [];
  const decode = new TextDecoder();
  let dims = 0;
  for (let from = 0; from < bytes.length; ) {
    let end = bytes.indexOf(10, from);
    if (end < 0) end = bytes.length;
    const [word = '', ...said] = decode.decode(bytes.subarray(from, end)).trim().split(/\s+/);
    from = end + 1;
    const numbers = said.map(Number);
    // The first line of some is only how many there are.
    if (numbers.length < 2 || numbers.some((n) => !Number.isFinite(n)) || (dims && numbers.length !== dims) || at.has(word.toLowerCase())) continue;
    dims ||= numbers.length;
    // Alike is which way a row points and not how long it is.
    const size = Math.hypot(...numbers) || 1;
    at.set(word.toLowerCase(), words.length);
    words.push(word.toLowerCase());
    all.push(Int8Array.from(numbers, (n) => Math.round((n / size) * 127)));
  }
  if (!words.length) throw new Error('there are no word meanings in it');
  const rows = new Int8Array(words.length * dims);
  for (const [i, row] of all.entries()) rows.set(row, i * dims);
  return { words, at, dims, rows };
}

/** Pairs somebody wrote down: a word, then after a tab, comma or colon the ones that go with it. */
export function readPairs(text: string): Map<string, Set<string>> {
  const pairs = new Map<string, Set<string>>();
  for (const line of text.toLowerCase().split(/\r?\n/)) {
    const cut = line.search(/[\t,:;]/);
    if (cut <= 0) continue;
    const word = line.slice(0, cut).trim();
    const has = pairs.get(word) ?? new Set<string>();
    for (const each of line.slice(cut + 1).split(/[\s,;]+/)) if (each) has.add(each);
    pairs.set(word, has);
  }
  return pairs;
}

/** The places of the words a word is ranked among, by what sort of word they are. */
export type Groups = Map<string, Int32Array>;

/** Every word of a file by its sort, `sortOf` saying which that is. The ones it marks as common only, when it marks any. */
export function groupsOf(vectors: Vectors, sortOf: (word: string) => string | undefined): Groups {
  const groups = new Map<string, number[]>();
  for (const [i, word] of vectors.words.entries()) {
    if (vectors.common && !vectors.common[i]) continue;
    const sort = sortOf(word);
    if (sort === undefined) continue;
    const group = groups.get(sort);
    if (group) group.push(i);
    else groups.set(sort, [i]);
  }
  return new Map([...groups].map(([sort, places]) => [sort, Int32Array.from(places)]));
}

function alike(vectors: Vectors, a: number, b: number): number {
  const { rows, dims } = vectors;
  let sum = 0;
  for (let k = 0, p = a * dims, q = b * dims; k < dims; k++) sum += rows[p + k]! * rows[q + k]!;
  return sum;
}

/** How alike two words are in meaning, 100 being the same and 0 nothing to do with each other. */
export function closeness(vectors: Vectors, a: string, b: string): number | undefined {
  const [p, q] = [vectors.at.get(a), vectors.at.get(b)];
  return p === undefined || q === undefined ? undefined : Math.round((alike(vectors, p, q) / (127 * 127)) * 1000) / 10;
}

/**
 * How near each word of a group is to one word, 1 being the nearest, by where
 * it is in the file. All of them at once, since a list asks about many.
 */
export function ranksFor(vectors: Vectors, word: string, group: Int32Array): Map<number, number> | undefined {
  const me = vectors.at.get(word);
  if (me === undefined) return undefined;
  // The likeness and the place in one number, so sorting is of plain numbers: a hundred words against five thousand is twenty milliseconds each way otherwise.
  const keys = new Float64Array(group.length);
  for (let i = 0; i < group.length; i++) keys[i] = -alike(vectors, me, group[i]!) * 0x100000 + i;
  keys.sort();
  const ranks = new Map<number, number>();
  for (let i = 0; i < keys.length; i++) ranks.set(group[((keys[i]! % 0x100000) + 0x100000) % 0x100000]!, i + 1);
  return ranks;
}

/** Whether some letters spell two words at once, each letter used once. A `?` is any letter. */
export function spellsBoth(letters: string): (a: string, b: string) => boolean {
  const have = new Map<string, number>();
  for (const c of letters.toLowerCase().replace(/\s+/g, '')) have.set(c === '*' ? '?' : c, (have.get(c === '*' ? '?' : c) ?? 0) + 1);
  const blanks = have.get('?') ?? 0;
  return (a, b) => {
    const used = new Map<string, number>();
    let spare = blanks;
    for (const c of a + b) {
      const n = (used.get(c) ?? 0) + 1;
      used.set(c, n);
      if (n > (have.get(c) ?? 0) && --spare < 0) return false;
    }
    return true;
  };
}

/**
 * A file of meanings, or of pairs, as a box may name one: a full path on one
 * of the PC's own drives, never a network path. One kept inside a Unity game's
 * file is `C:\Game\resources.assets#its_name`.
 */
export function localMeaningsPath(raw: unknown): string | null {
  const typed = String(raw ?? '').trim().replace(/^"(.*)"$/, '$1');
  if (!/^[A-Za-z]:[\\/]/.test(typed) || /["\0]/.test(typed) || typed.length > 400) return null;
  return /\.(txt|csv|tsv|vec|bytes)$/i.test(typed) || /\.assets#[\w.-]{1,80}$/i.test(typed) ? typed : null;
}

/** What such a path names: the file, and what in it. */
export function insideFile(path: string): { file: string; name?: string } {
  const [, file, name] = /^(.*\.assets)#([\w.-]+)$/i.exec(path) ?? [];
  return file && name ? { file, name } : { file: path };
}
