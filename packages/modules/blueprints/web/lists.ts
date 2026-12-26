/**
 * Lists: several things under one name, and what can be done with them.
 *
 * **No imports**, so the server, the board and `blueprints-check` share it.
 *
 * Each thing on a list has its `text`. One read off the screen ("Read text")
 * also says where it was and what colour it was written in. Where is in
 * percent of the window, so it means the same after the window is resized, and
 * the same as a "Leave out, left (%)" does.
 *
 * Nothing here changes a list it is given: each hands back a new one.
 */
export interface ListItem {
  text: string;
  /** Its middle, in percent across and down the window. */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  /** What it is written in, `#rrggbb`. */
  color?: string;
  /** What it is written on, the same way. */
  behind?: string;
  /** What else is known of it, by name: what a word file says about a word. */
  info?: Info;
  /** That in a few words: what is out of the ordinary about it. */
  note?: string;
}

export type Info = Record<string, string | number>;

/** As many as a list holds. What would go past it is left off, and said. */
export const MOST_ITEMS = 2000;
/** One thing's text, at most. */
const MOST_TEXT = 500;

const NUMBERS = ['x', 'y', 'width', 'height'] as const;
type NumberPart = (typeof NUMBERS)[number];

/** `info` is a detail that is a number, and `says` one that is words. */
export type ItemPart = 'text' | 'length' | 'color' | 'behind' | 'info' | 'says' | NumberPart;

/** As many details as one thing has. */
const MOST_INFO = 60;

/** A detail's name as it is kept, to write as `{item_attack_interval}`: "attackInterval", "Attack interval" and "attack-interval" are one. */
export const infoName = (raw: string): string =>
  raw
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

/** A list as something sent it, kept to what a list is. */
export function cleanItems(raw: unknown): ListItem[] {
  const out: ListItem[] = [];
  for (const each of Array.isArray(raw) ? raw.slice(0, MOST_ITEMS) : []) {
    const from = (each && typeof each === 'object' ? each : {}) as Record<string, unknown>;
    if (typeof from.text !== 'string' || !from.text.trim()) continue;
    const item: ListItem = { text: from.text.trim().slice(0, MOST_TEXT) };
    for (const key of NUMBERS) {
      const n = from[key];
      if (typeof n === 'number' && Number.isFinite(n)) item[key] = Math.round(n * 100) / 100;
    }
    if (from.info && typeof from.info === 'object') {
      const info: Info = {};
      for (const [raw, value] of Object.entries(from.info).slice(0, MOST_INFO)) {
        const name = infoName(raw);
        if (name && typeof value === 'number' && Number.isFinite(value)) info[name] = value;
        else if (name && typeof value === 'string' && value.trim()) info[name] = value.trim().slice(0, MOST_TEXT);
      }
      if (Object.keys(info).length) item.info = info;
    }
    if (typeof from.note === 'string' && from.note.trim()) item.note = from.note.trim().slice(0, MOST_TEXT);
    for (const key of ['color', 'behind'] as const) {
      const hex = from[key];
      if (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex)) item[key] = hex.toLowerCase();
    }
    out.push(item);
  }
  return out;
}

/* ---- Colours ---- */

const NAMED: Array<[string, number, number]> = [
  // Name, then the hues it runs between, round the wheel.
  ['red', 345, 15],
  ['orange', 15, 42],
  ['yellow', 42, 68],
  ['green', 68, 165],
  ['cyan', 165, 195],
  ['blue', 195, 255],
  ['purple', 255, 290],
  ['pink', 290, 345],
];

/** The names a colour can be picked by, in the order of the rainbow. */
export const COLOR_NAMES = [...NAMED.map(([name]) => name), 'brown', 'white', 'grey', 'black'];

/** A colour in a word: "red", "grey". What somebody looking at it would most likely say. */
export function colorName(hex: string | undefined): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '');
  if (!m) return '';
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((h) => parseInt(h, 16)) as [number, number, number];
  const most = Math.max(r, g, b);
  const range = most - Math.min(r, g, b);
  if (most < 48) return 'black';
  // How strong the colour is for how bright it is: pale cream is white, not yellow.
  if (range / most < 0.25) return most > 205 ? 'white' : 'grey';
  const turn = most === r ? ((g - b) / range) % 6 : most === g ? (b - r) / range + 2 : (r - g) / range + 4;
  const hue = (turn * 60 + 360) % 360;
  const name = NAMED.find(([, from, to]) => (from < to ? hue >= from && hue < to : hue >= from || hue < to))![0];
  return (name === 'orange' || name === 'red') && most < 150 && hue >= 10 && hue < 60 ? 'brown' : name;
}

/* ---- The parts of one thing ---- */

function partOf(item: ListItem, part: ItemPart, detail?: Detail): string | number | undefined {
  if (part === 'length') return [...item.text].length;
  if (part === 'info') {
    const value = detail?.(item);
    return typeof value === 'string' && value.trim() && Number.isFinite(Number(value)) ? Number(value) : value;
  }
  if (part === 'says') {
    const value = detail?.(item);
    return value === undefined ? undefined : String(value);
  }
  return item[part];
}

/** Something worked out from one thing on a list, or nothing when it does not say. */
export type Detail = (item: ListItem) => string | number | undefined;
/** A sum read once, then worked out from some words. Throws when one of them is not there. The caller's `maths.ts`, since nothing is imported here. */
export type ReadSum = (sum: string) => (words: Record<string, string | number>) => number;

/**
 * What to go by, as it is typed: a detail's name ("damage", "attack interval"),
 * or a sum of them in `{}` ("{damage} / {attack_interval}"). `length` and a
 * thing's place are there to be used as well.
 */
export function detailOf(typed: string, readSum: ReadSum): Detail {
  const by = typed.trim();
  // Worked out only when asked for: most sums ask for none of them.
  const spelt = [...detailsIn(by)].filter(isSpelling);
  const known = (item: ListItem): Info => {
    const out: Info = { length: [...item.text].length };
    for (const name of spelt) out[name] = spelling(item.text, name)!;
    for (const key of NUMBERS) if (item[key] !== undefined) out[key] = item[key]!;
    return { ...out, ...item.info };
  };
  const name = infoName(by.replace(/^\{(.*)\}$/, '$1'));
  if (/^\{?[\p{L}\d_ -]+\}?$/u.test(by) && !/^\d+$/.test(by)) return (item) => {
    if (name === 'text') return item.text;
    const about = known(item);
    return Object.hasOwn(about, name) ? about[name] : undefined;
  };
  const sum = readSum(by);
  return (item) => {
    try {
      return sum(known(item));
    } catch {
      return undefined;
    }
  };
}

/**
 * What a thing's spelling says, which every list has whatever it came from:
 * `vowels` (a, e, i, o and u), `consonants` (the other letters but y),
 * `letter_e` (how many e's), `most_repeated` (most times one letter is in it),
 * `repeated_letters` (how many different letters are in it twice or more),
 * `same_ends` and `palindrome` (1 or 0), and `first_letter` and `last_letter`,
 * which are letters. Capitals make no difference.
 */
const SPELLING = new Set(['vowels', 'consonants', 'most_repeated', 'repeated_letters', 'same_ends', 'palindrome', 'first_letter', 'last_letter']);
export const isSpelling = (name: string): boolean => SPELLING.has(name) || /^letter_\p{L}$/u.test(name);

export function spelling(text: string, name: string): number | string | undefined {
  const letters = [...text.toLowerCase()].filter((c) => /\p{L}/u.test(c));
  const counts = new Map<string, number>();
  for (const c of letters) counts.set(c, (counts.get(c) ?? 0) + 1);
  const vowel = (c: string) => 'aeiou'.includes(c);
  if (name.startsWith('letter_')) return isSpelling(name) ? (counts.get(name.slice(7)) ?? 0) : undefined;
  switch (name) {
    case 'vowels':
      return letters.filter(vowel).length;
    case 'consonants':
      return letters.filter((c) => !vowel(c) && c !== 'y').length;
    case 'most_repeated':
      return Math.max(0, ...counts.values());
    case 'repeated_letters':
      return [...counts.values()].filter((n) => n >= 2).length;
    case 'same_ends':
      return letters.length > 0 && letters[0] === letters[letters.length - 1] ? 1 : 0;
    case 'first_letter':
      return letters[0] ?? '';
    case 'last_letter':
      return letters[letters.length - 1] ?? '';
    case 'palindrome':
      return letters.length > 1 && letters.join('') === [...letters].reverse().join('') ? 1 : 0;
  }
  return undefined;
}

/** Every detail that what is typed goes by, by name: "{health} * {armor|0}; length" is health, armor and length. */
export function detailsIn(typed: string): Set<string> {
  const names = typed.split(';').flatMap((way) => (way.includes('{') ? [...way.matchAll(/\{\s*(\w+)/g)].map((m) => m[1]!) : [way]));
  return new Set(names.map(infoName).filter(Boolean));
}

/**
 * Whether one thing has everything asked for, one to a line, as it is typed: a
 * detail it has to have ("slow"), a comparison ("{range} > 4"), or what one
 * says ("kind = tower"). Several with `;` between are any one of them, except
 * after a `~`, which takes the rest of the line as it is: a sentence has them.
 */
export function having(typed: string, readSum: ReadSum): (item: ListItem) => boolean {
  const asked = typed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .map((line) => (NEARLY.test(line) ? [line] : line.split(';')).filter((one) => one.trim()).map((one) => oneNeed(one.trim(), readSum)))
    .filter((any) => any.length > 0);
  return (item) => asked.every((any) => any.some((need) => need(item)));
}

/** `meaning ~ a charred substance`: says nearly that. */
const NEARLY = /^\{?([\p{L}\d_ -]+)\}?\s*~\s*(.+)$/u;

/** Whether two words are the same but for one letter wrong, missing or extra. */
function oneOff(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  const rest = (word: string, skip: number) => word.slice(at + skip);
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1);
}

/**
 * Whether something has nearly all of some words in it, in any order: 7 in 10
 * of those of three letters or more. So part of a sentence finds it, and so
 * does one read off a screen with a letter or a word wrong.
 */
export function nearlySays(said: string, typed: string): boolean {
  const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
  const all = wordsOf(typed);
  const long = all.filter((word) => word.length > 2);
  const asked = [...new Set(long.length ? long : all)];
  if (!asked.length) return false;
  const here = new Set(wordsOf(said));
  const has = (word: string) =>
    here.has(word) || (word.length > 3 && [...here].some((each) => each.startsWith(word) || (word.length > 4 && oneOff(word, each))));
  return asked.filter(has).length >= Math.ceil(asked.length * 0.7);
}

function oneNeed(typed: string, readSum: ReadSum): (item: ListItem) => boolean {
  const plain = (text: unknown) => String(text ?? '').toLowerCase().replace(/[_\s]+/g, ' ').trim();
  const nearly = NEARLY.exec(typed);
  if (nearly) {
    const detail = detailOf(nearly[1]!, readSum);
    return (item) => nearlySays(String(detail(item) ?? ''), nearly[2]!);
  }
  // Says exactly: `text == banana` is that word and not "bananas".
  const exactly = /^\{?([\p{L}\d_ -]+)\}?\s*==\s*([^{}<>=]+)$/u.exec(typed);
  if (exactly) {
    const detail = detailOf(exactly[1]!, readSum);
    return (item) => plain(detail(item)) === plain(exactly[2]);
  }
  const says = /^\{?([\p{L}\d_ -]+)\}?\s*=\s*(\p{L}[^{}<>=]*)$/u.exec(typed);
  const detail = detailOf(says ? says[1]! : typed, readSum);
  if (says) return (item) => plain(detail(item)).includes(plain(says[2]));
  return (item) => {
    const value = detail(item);
    return typeof value === 'number' ? Number.isFinite(value) && value !== 0 : Boolean(value);
  };
}

/** One thing as the `{words}` that say it: `{item}`, `{item_x}`, `{item_color}`… Nothing it does not know is left over from the last. */
export function wordsOf(item: ListItem): Record<string, string> {
  const out: Record<string, string> = { item: item.text, item_length: String([...item.text].length) };
  for (const key of NUMBERS) out[`item_${key}`] = item[key] === undefined ? '' : String(item[key]);
  out.item_color = item.color ?? '';
  out.item_color_name = colorName(item.color);
  out.item_behind = item.behind ?? '';
  out.item_behind_name = colorName(item.behind);
  out.item_note = item.note ?? '';
  for (const [name, value] of Object.entries(item.info ?? {})) out[`item_${name}`] ??= String(value);
  return out;
}

const ofItem = (word: string) => word === 'item' || word.startsWith('item_');

/** Put one thing's words in place of the last one's, all of them: a detail only the last one had is not this one's. */
export function setItem(vars: Record<string, string>, item: ListItem): void {
  for (const word of Object.keys(vars)) if (ofItem(word)) delete vars[word];
  Object.assign(vars, wordsOf(item));
}

/** The words of whichever thing is out now, to put back after a list inside a list. */
export const itemWords = (vars: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(vars).filter(([word]) => ofItem(word)));

/* ---- Making one ---- */

export type Split = 'lines' | 'commas' | 'spaces' | 'letters';

/** Words made into a list, cut where asked. What is empty is left out. */
export function listFrom(words: string, split: Split): ListItem[] {
  const parts =
    split === 'letters'
      ? [...words].filter((c) => /\S/.test(c))
      : words.split(split === 'lines' ? /\r?\n/ : split === 'commas' ? /[,\n]/ : /\s+/);
  return cleanItems(parts.map((text) => ({ text })));
}

/* ---- Keeping some of one ---- */

export const TEXT_TESTS = [
  { id: 'has', label: 'has in it' },
  { id: 'is', label: 'is exactly' },
  { id: 'starts', label: 'starts with' },
  { id: 'ends', label: 'ends with' },
  { id: 'among', label: 'is one of' },
  { id: 'number', label: 'is a number' },
  { id: 'word', label: 'is only letters' },
  { id: 'capitals', label: 'is in capitals' },
];

/** The ones that ask about the text itself, with nothing to look for. */
export const ALONE_TESTS = ['number', 'word', 'capitals'];

export const NUMBER_TESTS = [
  { id: 'least', label: 'is at least' },
  { id: 'most', label: 'is at most' },
  { id: 'between', label: 'is between' },
];

export interface Keep {
  part: ItemPart;
  /** One of `TEXT_TESTS` for the text, or of `NUMBER_TESTS` for a number. A colour is always by its name. */
  test: string;
  value?: string;
  from?: number;
  to?: number;
  /** Keep the ones it is not true of instead. */
  not?: boolean;
  /** For part `info`: which detail, or a sum of them. */
  detail?: Detail;
}

const fold = (text: string) => text.trim().toLowerCase();

/** Whether a text passes one of `TEXT_TESTS`. Capitals make no difference, but to the one that asks. */
export function textPasses(text: string, test: string, value: string): boolean {
  const a = fold(text);
  const b = fold(value);
  switch (test) {
    case 'is':
      return a === b;
    case 'starts':
      return a.startsWith(b);
    case 'ends':
      return a.endsWith(b);
    case 'among':
      return b.split(/[,\n]/).some((each) => each.trim() === a && a !== '');
    case 'number':
      return /^[-+]?[\d,]*\.?\d+%?$/.test(a);
    case 'word':
      return /^\p{L}+$/u.test(a);
    case 'capitals':
      return /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);
  }
  return a.includes(b);
}

/** Whether one thing is what is asked for. What it does not say (a typed word has no place) is never. */
function passes(item: ListItem, keep: Keep): boolean {
  const value = partOf(item, keep.part, keep.detail);
  if (value === undefined) return false;
  if (keep.part === 'color' || keep.part === 'behind') return colorName(String(value)) === keep.value;
  if (keep.part === 'text' || keep.part === 'says') return textPasses(String(value), keep.test, keep.value ?? '');
  // A detail asked for as a number and written in words.
  if (typeof value === 'string') return false;
  const from = keep.from ?? 0;
  const to = keep.to ?? 0;
  if (keep.test === 'most') return value <= from;
  if (keep.test === 'between') return value >= Math.min(from, to) && value <= Math.max(from, to);
  return value >= from;
}

export function keepSome(items: ListItem[], keep: Keep): ListItem[] {
  return items.filter((item) => passes(item, keep) !== Boolean(keep.not));
}

/* ---- Putting one in order ---- */

/**
 * The way a page is read: rows from the top, each from the left. A row is
 * whatever overlaps the first thing in it by half a height, since letters of
 * one word are rarely at exactly the same height.
 */
export function readingOrder(items: ListItem[]): ListItem[] {
  const placed = items.filter((i) => i.x !== undefined && i.y !== undefined).sort((a, b) => a.y! - b.y!);
  const rows: ListItem[][] = [];
  for (const item of placed) {
    const first = rows.at(-1)?.[0];
    const reach = Math.max(item.height ?? 0, first?.height ?? 0) / 2;
    if (first && item.y! - first.y! <= reach) rows.at(-1)!.push(item);
    else rows.push([item]);
  }
  // Words that were typed have no place, so they keep their order at the end.
  return [...rows.flatMap((row) => row.sort((a, b) => a.x! - b.x!)), ...items.filter((i) => i.x === undefined || i.y === undefined)];
}

export type Order = 'read' | 'shuffle' | 'up' | 'down';

/** In order by one of its parts. Numbers written as text ("9", "10") go by size, and what does not say goes last. */
export function inOrder(items: ListItem[], order: Order, part: ItemPart = 'text', random: () => number = Math.random, detail?: Detail): ListItem[] {
  if (order === 'read') return readingOrder(items);
  const out = [...items];
  // Worked out once each, not at every comparison.
  if (detail) {
    const known = new Map(items.map((item) => [item, detail!(item)]));
    detail = (item) => known.get(item);
  }
  if (order === 'shuffle') {
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }
  const way = order === 'down' ? -1 : 1;
  const key = (item: ListItem) => (part === 'color' || part === 'behind' ? colorName(item[part]) || undefined : partOf(item, part, detail));
  return out.sort((a, b) => {
    const [p, q] = [key(a), key(b)];
    if (p === undefined || q === undefined) return p === q ? 0 : p === undefined ? 1 : -1;
    if (typeof p === 'number' && typeof q === 'number') return (p - q) * way;
    return String(p).localeCompare(String(q), undefined, { numeric: true, sensitivity: 'base' }) * way;
  });
}

/** Each text once, the first of it. */
export function eachOnce(items: ListItem[]): ListItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = fold(item.text);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Put something in, or take it out if it is there already. Capitals make no difference. */
export function flipped(items: ListItem[], text: string): ListItem[] {
  const left = items.filter((item) => fold(item.text) !== fold(text));
  return left.length < items.length ? left : [...items, ...cleanItems([{ text }])];
}

/**
 * A key of a table as a pattern: * is any words, # a number, and the rest as it
 * is. What it gives for some words that fit is what each * and # was, or
 * undefined for some that do not.
 *
 * Matched by hand, remembering what has been tried: as one expression, a key
 * with six * in it took longer than anybody would wait, and this runs on the
 * server, which answers nothing else meanwhile.
 */
function patternOf(key: string): (words: string) => string[] | undefined {
  const parts = key.replace(/\*+/g, '*').split(/([*#])/).filter(Boolean).map((part) => (part === '*' || part === '#' ? part : new RegExp(part.replace(/[.+?^$|()[\]{}\\]/g, '\\$&'), 'iuy')));
  return (words) => {
    const failed = new Set<number>();
    const from = (part: number, at: number): string[] | undefined => {
      const now = parts[part];
      if (now === undefined) return at === words.length ? [] : undefined;
      const spot = part * (words.length + 1) + at;
      if (failed.has(spot)) return undefined;
      if (now instanceof RegExp) {
        now.lastIndex = at;
        const rest = now.test(words) ? from(part + 1, now.lastIndex) : undefined;
        if (rest) return rest;
      } else {
        // The least a * can be, and the most a # can, as an expression would have it.
        const ends = now === '*' ? undefined : numberEnds(words, at);
        for (let i = 0; i < (ends?.length ?? words.length - at + 1); i++) {
          const end = ends ? ends[i]! : at + i;
          const rest = from(part + 1, end);
          if (rest) return [words.slice(at, end), ...rest];
        }
      }
      failed.add(spot);
      return undefined;
    };
    return from(0, 0);
  };
}

/** Everywhere a number starting here could end, the longest first: 12.5 is also 12. and 1 as far as what follows is concerned. */
function numberEnds(words: string, at: number): number[] {
  const digits = (from: number) => {
    let end = from;
    while (/\d/.test(words[end] ?? '')) end += 1;
    return end;
  };
  const whole = digits(at);
  if (whole === at) return [];
  const ends: number[] = [];
  if (/[.,]/.test(words[whole] ?? '')) for (let end = digits(whole + 1); end > whole + 1; end--) ends.push(end);
  for (let end = whole; end > at; end--) ends.push(end);
  return ends;
}

/** What a table ("red: stop", one a line) says about each of some words, with what is not in it left out, or kept as it is. */
export function lookedUp(words: string[], table: string, keep = false): string[] {
  // Read alike however it was written: one space, and one sort of quote. A pattern ignores capitals, and keeps them in what it gives back.
  const even = (text: string) => text.trim().replace(/\s+/g, ' ').replace(/[‘’‚‛`´"“”„]/g, "'");
  const plain = (text: string) => fold(even(text));
  const rows: { key: string; test?: ReturnType<typeof patternOf>; answer: string }[] = [];
  for (const line of table.split(/\r?\n/)) {
    const cut = line.indexOf(':');
    if (cut <= 0) continue;
    const key = plain(line.slice(0, cut));
    const answer = line.slice(cut + 1).trim();
    if (!/[*#]/.test(key)) rows.push({ key, answer });
    // A pattern: * is any words, # a number, and $1 in the answer is what the first of them matched.
    else rows.push({ key, answer, test: patternOf(key) });
  }
  return words.flatMap((word) => {
    const said = plain(word);
    const asIs = even(word);
    for (const row of rows) {
      if (!row.test) {
        if (row.key === said) return [row.answer];
        continue;
      }
      const match = row.test(asIs);
      if (match) return [row.answer.replace(/\$(\d)/g, (_, n: string) => (n === '0' ? asIs : (match[Number(n) - 1] ?? '')).trim())];
    }
    return keep ? [word] : [];
  });
}

/* ---- Getting something out of one ---- */

export type Which = 'first' | 'last' | 'random' | 'number';

export function oneOf(items: ListItem[], which: Which, number = 1, random: () => number = Math.random): ListItem | undefined {
  if (which === 'last') return items.at(-1);
  if (which === 'random') return items[Math.floor(random() * items.length)];
  return items[which === 'number' ? Math.round(number) - 1 : 0];
}

export const BETWEEN: Record<string, string> = { nothing: '', space: ' ', comma: ', ', line: '\n' };

export const joined = (items: ListItem[], between: string, each: (item: ListItem, at: number) => string = (i) => i.text): string => items.map(each).join(BETWEEN[between] ?? ' ');

/** A list in a few words for a run's log: how many, and the start of it. */
export function inShort(items: ListItem[]): string {
  if (items.length === 0) return 'nothing';
  const shown = items.slice(0, 8).map((i) => (i.text.length > 24 ? `${i.text.slice(0, 23)}…` : i.text));
  return `${items.length}: ${shown.join(', ')}${items.length > shown.length ? '…' : ''}`;
}
