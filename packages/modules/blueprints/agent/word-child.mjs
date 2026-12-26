/**
 * Reading a word file and finding words in it, in a process of its own.
 *
 * A file can be tens of megabytes, which would hold up a hotkey or a key press
 * for a second, and takes a few hundred megabytes to take apart. A process and
 * not a thread, because ending a thread gave back 70 of 390 (measured), and
 * ending a process gives back all of it.
 *
 * Plain JavaScript, as voice's command worker is. The ones it loads have no
 * imports, so plain Node runs them too.
 *
 * In:  { id, path, skip, within, letters, all, least, by, where, has, first, holds, needs, smallest, most, hide }, and
 *      `keep` (a `Deal`) to be told which letters to keep instead of the words they make,
 *      with `clear` for using them all up and not for the best word, or
 *      `cover` to be told which words use them all up, or
 *      `match` (a `Match`) to be told which words of one list go with which of another
 * Out: { id, items, total } or { id, error }
 */
import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { detailOf, detailsIn, having, infoName, inOrder } from '../web/lists.ts';
import { clearer, covering } from '../web/letter-cover.ts';
import { keeping } from '../web/letter-odds.ts';
import { evaluator } from '../web/maths.ts';
import { noteOf, readWords, shapedLike, spelledWith, wordsFrom } from '../web/word-file.ts';
import { closeness, groupsOf, insideFile, ranksFor, readPairs, readVectors, spellsBoth } from '../web/word-vectors.ts';

/** One bigger than this is not a word list. */
const MOST_BYTES = 100 * 1024 * 1024;
/** The last few files read, by path, each read again when it has changed. A word list can have two or three small ones beside it. */
const MOST_FILES = 6;
const files = new Map();

function open(path) {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    throw new Error(`there is no file at ${path}`);
  }
  if (!stat.isFile()) throw new Error(`${path} is not a file`);
  if (stat.size > MOST_BYTES) throw new Error(`${basename(path)} is too large to be a word list`);
  const had = files.get(path);
  if (had?.at === stat.mtimeMs && had.size === stat.size) return had.file;
  files.delete(path);
  if (files.size >= MOST_FILES) files.delete(files.keys().next().value);
  try {
    const file = readWords(readFileSync(path, 'utf8'));
    files.set(path, { at: stat.mtimeMs, size: stat.size, file });
    // What it was read through is several times what is kept of it.
    setImmediate(() => globalThis.gc?.({ type: 'major', execution: 'sync', flavor: 'last-resort' }));
    return file;
  } catch (error) {
    throw new Error(`${basename(path)} could not be read: ${error.message}`);
  }
}

/** The words a task leaves out, and the only ones it keeps when it names a list of those. */
function limits(task) {
  const not = task.skip ? new Set(open(task.skip).words) : undefined;
  const only = task.within ? new Set(open(task.within).words) : undefined;
  return { not, only, allowed: (word) => !not?.has(word) && (!only || only.has(word)) };
}

const spaced = (text) => String(text).toLowerCase().replace(/[_\s]+/g, ' ').trim();

const readSum = (sum) => {
  const work = evaluator(sum);
  return (words) => work({ letter: () => undefined, word: (name) => words[name] });
};

/** Whether a word is one of those asked for. */
function wanted({ where, has }) {
  const says = detailOf(where, readSum);
  const any = has.map((each) => spaced(each));
  return (item) => {
    const what = spaced(says(item) ?? '');
    return any.some((each) => what.includes(each));
  };
}

/** Whether a word is of the sort asked for, and has every detail that was. */
function fitting(task) {
  const tests = [...(task.where && task.has?.length ? [wanted(task)] : []), ...(task.needs?.trim() ? [having(task.needs, readSum)] : [])];
  return (item) => tests.every((test) => test(item));
}

/** Each thing to go by, in turn. */
const waysBy = (by) => by.split(';').filter((way) => way.trim()).map((way) => detailOf(way, readSum));

/** How good every word in a file is, the last few times it was asked: working it out takes a second or two. */
const scores = new Map();

function* scoresOf(task) {
  const file = open(task.path);
  const skip = task.skip ? open(task.skip) : undefined;
  const within = task.within ? open(task.within) : undefined;
  const key = JSON.stringify([task.path, task.skip, task.within, task.by, task.where, task.has, task.first, task.holds, task.shape, task.needs, task.least, task.smallest]);
  const had = scores.get(key);
  if (had?.file === file && had.skip === skip && had.within === within) return had.words;
  const not = new Set(skip?.words);
  const only = within && new Set(within.words);
  const ways = task.by.trim() ? waysBy(task.by) : [(item) => item.text.length];
  const spelled = spelledWith(task.first ?? '', task.holds ?? '', task.shape ?? '');
  const fits = fitting(task);
  const groups = ways.map(() => []);
  for (const [at, word] of file.words.entries()) {
    if (at % 1000 === 0) yield;
    if (word.length < task.least || !spelled(word) || not.has(word) || (only && !only.has(word))) continue;
    const item = { text: word, info: file.about(at) };
    if (!fits(item)) continue;
    for (const [i, way] of ways.entries()) {
      const score = way(item);
      if (typeof score !== 'number' || !Number.isFinite(score)) continue;
      groups[i].push({ word, score });
      break;
    }
  }
  // They need not be the same sort of number, so an average is only ever of the first that any of them has.
  const words = groups.find((group) => group.length) ?? [];
  scores.delete(key);
  if (scores.size >= 4) scores.delete(scores.keys().next().value);
  scores.set(key, { file, skip, within, words });
  return words;
}

/** No finer than the dealing can tell. */
const near = (n) => (Math.abs(n) >= 20 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100);

function* keepers(task) {
  const words = yield* scoresOf(task);
  const { now, ways } = yield* keeping(task.letters, words, task.keep, task.most, task.clear ? clearer(words) : undefined);
  const items = ways.map(({ keep, swap, average, chance, hopes }) => ({
    text: keep.toUpperCase() || 'nothing',
    note: hopes.join(', '),
    info: { swap: swap.toUpperCase() || 'nothing', swaps: swap.length, average: near(average), chance: chance > 99 && chance < 100 ? 99 : Math.round(chance), hopes: hopes.join(', ') },
  }));
  return { items, total: items.length, ...(now ? { now: now.word, best: near(now.score) } : {}) };
}

/** A word as it is handed back: what is out of the ordinary about it as its note, and what it was put in order by. */
function telling(task, file) {
  // What went in a shape's spaces is for {item_fill}, not worth a note.
  const hidden = new Set([...task.hide.map(infoName), 'fill']);
  // What they are sorted by is always said, or a list of ordinary ones would not say why they are alike.
  const by = detailsIn(task.by);
  const usual = new Map([...file.usual].filter(([name]) => !by.has(name)));
  return ({ text, info, by }) => ({
    text,
    note: noteOf(info, usual, hidden),
    info: { ...(by === undefined ? {} : { by: typeof by === 'number' ? Math.round(by * 100) / 100 : by }), ...info },
  });
}

/**
 * The words that use up every letter between them. The ones of the best way
 * come first, `total` of them, and then each way there is as one thing.
 */
function* clearing(task) {
  const file = open(task.path);
  const { not, allowed } = limits(task);
  const spelled = spelledWith(task.first ?? '', task.holds ?? '', task.shape ?? '');
  const fits = fitting(task);
  const ways = task.by.trim() ? waysBy(task.by) : [(item) => item.text.length];
  const words = new Map();
  for (const at of wordsFrom(file, { letters: task.letters, all: false, least: task.least, not })) {
    const item = { text: file.words[at], info: file.about(at) };
    if (!allowed(item.text) || !spelled(item.text) || !fits(item)) continue;
    const by = ways.map((way) => way(item)).find((score) => typeof score === 'number' && Number.isFinite(score));
    words.set(item.text, { ...item, by: by ?? 0 });
  }
  yield;
  const covered = yield* covering(task.letters, [...words.values()].map(({ text, by }) => ({ word: text, score: by })), task.most);
  const tell = telling(task, file);
  const best = (covered.ways[0]?.words ?? []).map((word) => words.get(word)).sort((a, b) => b.by - a.by);
  const each = covered.ways.map(({ words: used, score }) => {
    let left = task.letters.toLowerCase().replace(/[^\p{L}\d?*]+/gu, '');
    for (const c of used.join('')) left = left.replace(c, '');
    return { text: used.join(', '), info: { by: Math.round(score * 100) / 100, words: used.length, left: left.toUpperCase() } };
  });
  return { items: [...best.map(tell), ...each], total: best.length };
}

/**
 * A file kept inside a Unity game's, by its name: the name's length, the name,
 * room up to the next four bytes, how long it is, and then it. Looked for a
 * piece at a time, since the whole can be hundreds of megabytes.
 */
function takeOut(path, name) {
  const mark = Buffer.alloc(4 + Buffer.byteLength(name));
  mark.writeUInt32LE(mark.length - 4);
  mark.write(name, 4);
  const size = statSync(path).size;
  const from = openSync(path, 'r');
  try {
    const piece = Buffer.alloc(8 * 1024 * 1024);
    const length = Buffer.alloc(4);
    for (let start = 0; start < size; start += piece.length - mark.length) {
      const read = readSync(from, piece, 0, piece.length, start);
      for (let at = piece.indexOf(mark); at >= 0 && at + mark.length <= read; at = piece.indexOf(mark, at + 1)) {
        const says = (start + at + mark.length + 3) & ~3;
        if (readSync(from, length, 0, 4, says) < 4) continue;
        const bytes = length.readUInt32LE();
        // The name can be written where nothing follows it: a list of what is in the file.
        if (bytes < 16 || bytes > MOST_BYTES || says + 4 + bytes > size) continue;
        const out = Buffer.alloc(bytes);
        readSync(from, out, 0, bytes, says + 4);
        return out;
      }
    }
  } finally {
    closeSync(from);
  }
  throw new Error(`there is nothing called ${name} in ${basename(path)}`);
}

/** Files of meanings and of pairs, as `open` keeps word lists. */
const MOST_MEANINGS = 3;
const meanings = new Map();

function openMeanings(path, read) {
  const { file, name } = insideFile(path);
  let stat;
  try {
    stat = statSync(file);
  } catch {
    throw new Error(`there is no file at ${file}`);
  }
  if (!name && stat.size > 3 * MOST_BYTES) throw new Error(`${basename(file)} is too large to read`);
  const had = meanings.get(path);
  if (had?.at === stat.mtimeMs && had.size === stat.size) return had.file;
  meanings.delete(path);
  if (meanings.size >= MOST_MEANINGS) meanings.delete(meanings.keys().next().value);
  let made;
  try {
    made = read(name ? takeOut(file, name) : readFileSync(file));
  } catch (error) {
    throw new Error(`${name ?? basename(file)} could not be read: ${error.message}`);
  }
  meanings.set(path, { at: stat.mtimeMs, size: stat.size, file: made });
  setImmediate(() => globalThis.gc?.({ type: 'major', execution: 'sync', flavor: 'last-resort' }));
  return made;
}

/** The words each is ranked among, the last few times it was asked: it goes through every common word there is. */
const sorted = new Map();

/** Which words of one list go with which of another: each of the first in turn, with the best of the second for it. */
function* matching(task) {
  const { list, others, files, pairs, alike, each } = task.match;
  const sources = files.map((path) => openMeanings(path, readVectors));
  yield;
  const known = pairs ? openMeanings(pairs, (bytes) => readPairs(bytes.toString('utf8'))) : undefined;
  const file = task.path ? open(task.path) : undefined;
  yield;
  const { not } = limits(task);
  const place = file && (file.places ??= new Map(file.words.map((word, at) => [word, at])));
  const about = (word) => (place?.has(word) ? file.about(place.get(word)) : {});
  // With a word list, only its words count, and each is up against those that say the same as it does.
  const sortOf = (word) => (not?.has(word) || (place && !place.has(word)) ? undefined : alike && place ? String(about(word)[infoName(alike)] ?? '') : '');
  const key = JSON.stringify([files, task.path, task.skip, alike]);
  let groups = sorted.get(key);
  if (!groups || groups.file !== file || groups.sources.some((source, i) => source !== sources[i])) {
    groups = { file, sources, by: sources.map((source) => groupsOf(source, sortOf)) };
    if (sorted.size >= 2) sorted.delete(sorted.keys().next().value);
    sorted.set(key, groups);
  }
  yield;
  const fits = fitting(task);
  const both = task.letters ? spellsBoth(task.letters) : undefined;
  const lower = (words) => [...new Set(words.map((word) => word.toLowerCase()))];
  const second = lower(others).flatMap((word) => {
    const sort = sortOf(word);
    const info = about(word);
    return sort !== undefined && fits({ text: word, info }) ? [{ word, sort, info }] : [];
  });
  const by = task.by.trim() ? waysBy(task.by)[0] : (item) => item.info.closeness;
  const say = file ? telling(task, file) : (item) => item;
  const items = [];
  const alone = [];
  let total = 0;
  for (const word of lower(list)) {
    yield;
    const ranks = groups.by.map((group, i) => new Map([...new Set(second.map((other) => other.sort))].map((sort) => [sort, group.has(sort) ? ranksFor(sources[i], word, group.get(sort)) : undefined])));
    const goes = known?.get(word);
    const found = [];
    for (const { word: other, sort, info } of second) {
      if (other === word || (both && !both(word, other))) continue;
      const near = {};
      for (const [i, source] of sources.entries()) {
        const rank = ranks[i].get(sort)?.get(source.at.get(other));
        if (rank) near[i ? `rank_${i + 1}` : 'rank'] = rank;
      }
      const close = closeness(sources[0], word, other);
      const item = { text: other, info: { ...info, ...(close === undefined ? {} : { closeness: close }), ...near, ...(goes?.has(other) ? { known: 1 } : {}) } };
      const good = by(item);
      if (typeof good === 'number' && Number.isFinite(good) && good > 0) found.push({ ...item, by: good, plain: info, near });
    }
    if (!found.length) alone.push(word);
    total += found.length;
    found.sort((a, b) => b.by - a.by);
    const withNote = file ? say({ text: word, info: about(word) }).note : '';
    for (const { text, info, by: good, plain } of found.slice(0, each)) {
      if (items.length >= task.most) break;
      // The note is about the word: how near it is, is for whoever asks for it by name.
      const said = say({ text, info: plain });
      items.push({ text, note: said.note ?? '', info: { by: Math.round(good * 100) / 100, with: word, with_note: withNote, ...info } });
    }
  }
  return { items, total, alone: alone.join(', ') };
}

function find(task) {
  const file = open(task.path);
  const { not, allowed } = limits(task);
  const spelled = spelledWith(task.first ?? '', task.holds ?? '', task.shape ?? '');
  // With a shape and no letters, any word of that shape: a crossword's answer is not made from a rack.
  const shaped = shapedLike(task.shape ?? '');
  const places = shaped && !task.letters ? file.words.map((_, at) => at) : wordsFrom(file, { letters: task.letters, all: task.all, least: task.least, not });
  const found = places
    .filter((at) => file.words[at].length >= task.least && allowed(file.words[at]) && spelled(file.words[at]))
    .map((at) => ({ text: file.words[at], info: shaped ? { ...file.about(at), fill: shaped(file.words[at]) } : file.about(at) }));
  // Longest first, then by what was asked for: alike in that, the longer one is first.
  found.sort((a, b) => b.text.length - a.text.length || (a.text < b.text ? -1 : 1));
  let best = found.filter(fitting(task));
  if (task.by) {
    /*
     * Several to go by are tried in turn, and one that has an earlier is before
     * every one that only has a later: they need not be the same sort of number.
     * One with none of them is last.
     */
    const ways = waysBy(task.by);
    const groups = [...ways, () => undefined].map(() => []);
    for (const item of best) {
      const at = ways.findIndex((way) => (item.by = way(item)) !== undefined);
      groups[at === -1 ? ways.length : at].push(item);
    }
    best = groups.flatMap((group) => inOrder(group, task.smallest ? 'up' : 'down', 'info', undefined, (item) => item.by));
  }
  return { items: best.slice(0, task.most).map(telling(task, file)), total: best.length };
}

/*
 * Which letters to keep takes a second or two, and using up a lot of them can, and a press of a button asks for
 * words meanwhile. So it is worked out in slices with messages heard between
 * them, the newest first, since an older one is most likely no longer wanted.
 */
const SLICE_MS = 15;
const MOST_WAITING = 3;
const waiting = [];

/*
 * What was worked out, by what was asked. The dealing is seeded by the hand, so
 * the same question has the same answer, and a filter or a refresh with the same
 * rack asks it again. Gone with this process, after five minutes unused.
 */
const MOST_KEPT = 32;
const worked = new Map();

function carryOn() {
  const job = waiting[waiting.length - 1];
  if (!job) return;
  try {
    const until = performance.now() + SLICE_MS;
    let step = job.work.next();
    while (!step.done && performance.now() < until) step = job.work.next();
    if (step.done) {
      waiting.pop();
      worked.set(job.key, step.value);
      if (worked.size > MOST_KEPT) worked.delete(worked.keys().next().value);
      process.send({ id: job.id, ...step.value });
    }
  } catch (error) {
    waiting.pop();
    process.send({ id: job.id, error: error.message });
  }
  if (waiting.length) setImmediate(carryOn);
}

process.on('message', (task) => {
  if (task.keep || task.cover || task.match) {
    const key = JSON.stringify({ ...task, id: 0 });
    const known = worked.get(key);
    if (known) {
      process.send({ ...known, id: task.id });
      return;
    }
    waiting.push({ id: task.id, key, work: task.keep ? keepers(task) : task.match ? matching(task) : clearing(task) });
    if (waiting.length === 1) setImmediate(carryOn);
    else if (waiting.length > MOST_WAITING) process.send({ id: waiting.shift().id, error: 'it was asked again before it was done' });
    return;
  }
  try {
    process.send({ id: task.id, ...find(task) });
  } catch (error) {
    process.send({ id: task.id, error: error.message });
  }
});

// The agent has gone, so there is nobody to find words for.
process.on('disconnect', () => process.exit(0));
