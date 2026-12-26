/**
 * Word files: a list of words on the PC, with whatever it says about each, and
 * finding the words that can be made from some letters.
 *
 * **No imports**, so the process that reads one (`agent/word-child.mjs`) can
 * load it by itself, and `blueprints-check` can too.
 *
 * Two kinds are read, told apart by how they begin: JSON with a list of words
 * or of things that have a word in them, wherever in it that is; and plain
 * text with one word a line, where anything after a tab, comma or semicolon is
 * about the word. Nothing here knows any one game's file.
 */

export type Info = Record<string, string | number>;

export interface WordFile {
  words: string[];
  /** Which of a to z are in each, a bit apiece: most words are ruled out by this alone. */
  masks: Uint32Array;
  /** What it says of each, as written. Read only for the words found. */
  about: (at: number) => Info;
  /** Details most words say the same of, by name, and what that is: left out of a note. */
  usual: Map<string, string | number>;
}

/** The names a word goes by in a file of things, first choice first. */
const WORD_KEYS = ['word', 'w', 'text', 'name', 'term', 'title'];

/** `attackInterval` as `attack_interval`. The same rule as `infoName` in `lists.ts`, which `blueprints-check` holds it to. */
const named = (raw: string) =>
  raw
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

/** The longest list in it, up to two deep. */
function longestList(value: unknown, deep = 2): unknown[] {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object' || deep === 0) return [];
  return Object.values(value)
    .map((v) => longestList(v, deep - 1))
    .reduce((a, b) => (b.length > a.length ? b : a), []);
}

/**
 * What a thing says, flat. A list of words is those words; a list of things
 * each with a number is a detail apiece, named by the words in it: `{ stat:
 * "range", op: "add", value: 7 }` is `range_add: 7`. Said twice in one list, the
 * two are added up.
 */
export function flat(thing: Record<string, unknown>, wordKey: string): Info {
  const out: Info = {};
  for (const [key, value] of Object.entries(thing)) {
    if (key === wordKey) continue;
    if (typeof value === 'number' || typeof value === 'string') out[named(key)] = value;
    else if (typeof value === 'boolean') out[named(key)] = value ? 'yes' : 'no';
    else if (Array.isArray(value) && value.length) {
      if (value.every((v) => typeof v === 'string' || typeof v === 'number')) out[named(key)] = value.join(', ');
      else {
        const said = new Set<string>();
        for (const each of value) {
          if (!each || typeof each !== 'object') continue;
          const parts = Object.values(each as object);
          const name = named(parts.filter((p) => typeof p === 'string').join('_'));
          const number = parts.find((p) => typeof p === 'number');
          if (!name || number === undefined) continue;
          out[name] = said.has(name) ? Math.round(((out[name] as number) + (number as number)) * 1e6) / 1e6 : (number as number);
          said.add(name);
        }
      }
    }
  }
  return out;
}

const A = 97;

function maskOf(word: string): number {
  let mask = 0;
  for (let i = 0; i < word.length; i++) {
    const at = word.charCodeAt(i) - A;
    if (at >= 0 && at < 26) mask |= 1 << at;
  }
  return mask >>> 0;
}

/** What more than half the words that say a thing say of it, or, for words rather than numbers, very nearly all of them. */
function usualOf(all: Info[]): Map<string, string | number> {
  const counts = new Map<string, Map<string | number, number>>();
  for (const info of all)
    for (const key in info) {
      const of = counts.get(key) ?? counts.set(key, new Map()).get(key)!;
      of.set(info[key]!, (of.get(info[key]!) ?? 0) + 1);
    }
  const usual = new Map<string, string | number>();
  for (const [key, of] of counts) {
    let total = 0;
    let most: [string | number, number] = ['', 0];
    for (const each of of) {
      total += each[1];
      if (each[1] > most[1]) most = each;
    }
    if (total > 20 && most[1] / total > (typeof most[0] === 'number' ? 0.5 : 0.98)) usual.set(key, most[0]);
  }
  return usual;
}

/** Read a file. Throws in words when there are none in it. */
export function readWords(text: string): WordFile {
  const words: string[] = [];
  const infos: Info[] = [];
  const seen = new Set<string>();
  const add = (raw: unknown, info: Info) => {
    const word = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!word || word.length > 60 || seen.has(word)) return;
    seen.add(word);
    words.push(word);
    infos.push(info);
  };
  const body = text.replace(/^\uFEFF/, '');
  if (/^\s*[[{]/.test(body)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new Error('it looks like JSON and cannot be read as it');
    }
    const list = longestList(parsed);
    const first = list.find((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown> | undefined;
    const key = first && (WORD_KEYS.find((k) => typeof first[k] === 'string') ?? Object.keys(first).find((k) => typeof first[k] === 'string'));
    for (const each of list) {
      if (typeof each === 'string') add(each, {});
      else if (key && each && typeof each === 'object') add((each as Record<string, unknown>)[key], flat(each as Record<string, unknown>, key));
    }
  } else {
    for (const line of body.split(/\r?\n/)) {
      if (!line.trim() || line.startsWith('#')) continue;
      const cut = line.search(/[\t,;]/);
      const rest = cut < 0 ? '' : line.slice(cut + 1).trim();
      add(cut < 0 ? line : line.slice(0, cut), rest ? { about: rest } : {});
    }
  }
  if (words.length === 0) throw new Error('there are no words in it');
  const usual = usualOf(infos);
  // Kept as bytes: 200,000 things with twelve details each are a hundred megabytes as objects.
  const starts = new Uint32Array(infos.length + 1);
  const encode = new TextEncoder();
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const [i, info] of infos.entries()) {
    const bytes = encode.encode(JSON.stringify(info));
    parts.push(bytes);
    starts[i + 1] = at += bytes.length;
  }
  const bytes = new Uint8Array(at);
  for (const [i, part] of parts.entries()) bytes.set(part, starts[i]);
  const decode = new TextDecoder();
  return {
    words,
    masks: Uint32Array.from(words, maskOf),
    about: (i) => JSON.parse(decode.decode(bytes.subarray(starts[i], starts[i + 1]))) as Info,
    usual,
  };
}

export interface Find {
  /** What there is to make them from. `?` is a blank, which is any letter. */
  letters: string;
  /** Every letter, or any of them. */
  all: boolean;
  /** At least this long. */
  least: number;
  /** Not these. */
  not?: ReadonlySet<string>;
}

/**
 * Whether a word begins with some letters and has all of some others in it,
 * wherever they are, as many times as they are written. Either may be empty.
 * Several beginnings with commas between are any one of them, and a shape is
 * what `shapedLike` says.
 */
export function spelledWith(first: string, holds: string, shape = ''): (word: string) => boolean {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\d]+/gu, '');
  const begins = first.split(',').map(plain);
  const needs = [...plain(holds)].sort().join('');
  const counts = [...needs.matchAll(/(.)\1*/gu)].map(([run, letter]) => ({ letter: letter!, times: [...run].length }));
  const shaped = shapedLike(shape);
  return (word) => begins.some((one) => word.startsWith(one)) && counts.every(({ letter, times }) => word.split(letter).length > times) && (!shaped || shaped(word) !== undefined);
}

/**
 * A shape a word has to have, as a crossword asks: letters where they are, `?`
 * for any one letter, `*` for any number of them (none too), and `[aeiou]` for
 * one of those. Several with commas between are any one of them. What it gives
 * for a word that fits is the letters that went where the shape left a space,
 * in order; undefined for one that does not, and no test at all for no shape.
 */
export function shapedLike(shape: string): ((word: string) => string | undefined) | undefined {
  const shapes = shape
    .toLowerCase()
    .split(',')
    .map((one) => one.replace(/\s+/g, '').replace(/\*+/g, '*'))
    .filter(Boolean)
    .slice(0, 64)
    .map((one) => {
      let pattern = '';
      for (const part of one.match(/\[\^?[\p{L}\d]*\]|[?*]|[\p{L}\d]/gu) ?? []) {
        if (part === '?') pattern += '(.)';
        else if (part === '*') pattern += '(.*)';
        else if (part.startsWith('[')) pattern += part === '[]' || part === '[^]' ? '(.)' : `(${part})`;
        else pattern += part;
      }
      return new RegExp(`^${pattern}$`, 'u');
    });
  if (!shapes.length) return undefined;
  return (word) => {
    for (const one of shapes) {
      const fits = one.exec(word);
      if (fits) return fits.slice(1).join('');
    }
    return undefined;
  };
}

/** Where in the file each word is that the letters make, each letter used as many times as it is there. */
export function wordsFrom(file: WordFile, { letters, all, least, not }: Find): number[] {
  const have = new Map<string, number>();
  let blanks = 0;
  let count = 0;
  for (const c of letters.toLowerCase()) {
    if (c === '?' || c === '*') blanks += 1;
    else if (/\p{L}|\d/u.test(c)) have.set(c, (have.get(c) ?? 0) + 1);
    else continue;
    count += 1;
  }
  const mask = maskOf([...have.keys()].join(''));
  const out: number[] = [];
  const used = new Map<string, number>();
  for (let i = 0; i < file.words.length; i++) {
    // With no blanks, one letter that is not there is enough to say no.
    if (blanks === 0 && file.masks[i]! & ~mask) continue;
    const word = file.words[i]!;
    if (word.length < least || word.length > count || (all && word.length !== count)) continue;
    used.clear();
    let spare = blanks;
    let fits = true;
    for (const c of word) {
      const n = (used.get(c) ?? 0) + 1;
      used.set(c, n);
      if (n > (have.get(c) ?? 0) && --spare < 0) {
        fits = false;
        break;
      }
    }
    if (fits && !not?.has(word)) out.push(i);
  }
  return out;
}

const spaced = (name: string) => name.replace(/_/g, ' ');
/** Details that say what a word is by themselves, with no name in front. */
const PLAIN = new Set(['kind', 'type', 'about', 'meaning', 'definition']);

/** What a change to something else is, said as one: `range_add` 7 is "+7 range". */
const CHANGES: Record<string, (name: string, value: number) => string> = {
  add: (name, value) => `${value < 0 ? '' : '+'}${value} ${name}`,
  mult: (name, value) => `×${value} ${name}`,
  grant: (name, value) => `gives ${name} ${value}`,
};

function said(name: string, value: number): string {
  const [, what, how] = /^(.+)_(add|mult|grant)$/.exec(name) ?? [];
  // A multiplier of 1.04 said to a tenth would be one that does nothing.
  const near = how === 'mult' ? Math.round(value * 100) / 100 : Math.round(value * 10) / 10;
  return how ? CHANGES[how]!(spaced(what!), near) : `${spaced(name)} ${near}`;
}

/** What is out of the ordinary about a word, in a line: "tower, armor 43". What nearly every word says is left out. */
export function noteOf(info: Info, usual: ReadonlyMap<string, string | number>, hidden: ReadonlySet<string> = new Set()): string {
  return Object.entries(info)
    .filter(([name, value]) => !hidden.has(name) && usual.get(name) !== value)
    .map(([name, value]) => (typeof value === 'number' ? said(name, value) : PLAIN.has(name) ? (/\s/.test(value) ? value : spaced(value).toLowerCase()) : `${spaced(name)} ${value}`))
    .join(', ');
}

/**
 * A word file as a box may name one: a full path on one of the PC's own
 * drives. Never a network path, for the reason `localSoundPath` gives.
 */
export function localWordPath(raw: unknown): string | null {
  const path = String(raw ?? '').trim().replace(/^"(.*)"$/, '$1');
  if (!/^[A-Za-z]:[\\/]/.test(path) || /["\0]/.test(path) || !/\.(txt|csv|tsv|json)$/i.test(path) || path.length > 400) return null;
  return path;
}
