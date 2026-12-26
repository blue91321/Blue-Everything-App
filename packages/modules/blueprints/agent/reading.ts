/**
 * Reading what a window says, on the PC: the words in it, where each is and
 * what colour it is written in.
 *
 * Read by Windows' own text reader (`read-text.ps1`), which is part of Windows
 * 10 and 11, needs no internet and nothing installed. The picture goes to it
 * through a pipe and is never written down, the rule `pictures.ts` keeps;
 * **the words it finds do go to the server**, because a blueprint asked for
 * them, and are kept there in memory only.
 *
 * The reader is a PowerShell of its own, about a second to start, so it is
 * kept for a few minutes after it is used and then let go: nothing of it is
 * there for a blueprint that never reads.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { barsIn, colorsOf, findShapes, hexOf, isOnColor, LAYOUTS, oneOfEach, scaled, vote, writeOut, type Heard, type On, type Only, type Sheet } from '../web/letters.js';
import { cleanItems, readingOrder, type ListItem } from '../web/lists.js';
import type { Trim } from '../web/pictures.js';
import { pixelsOf } from './pictures.js';

export interface ReadOptions {
  /** The window of one of these programs, or whichever is in front for none. */
  exes?: string[];
  /** Or a picture already taken, by its name. */
  picture?: string;
  trim: Trim;
  /** One thing for each word, each line, or each letter on its own. */
  each: 'word' | 'line' | 'letter';
  only: Only;
  /** Looked at this many times as large. */
  scale: number;
  /** Only what is written on this colour. Absent from a server older than it. */
  on?: On;
}

/** Let go of after this long with nothing to read. */
const KEPT_MS = 3 * 60_000;
/** Starting it, the first time after the PC has been on, can take a few seconds. */
const ANSWER_MS = 15_000;
/** The largest side Windows' reader takes is 10,000. */
const MOST_SIDE = 9_900;

interface Word extends Heard {
  line: number;
}

let reader: ChildProcessWithoutNullStreams | null = null;
let letGo: NodeJS.Timeout | null = null;
let waiting: { done: (words: Word[]) => void; failed: (error: Error) => void } | null = null;
let said = '';

export function stopReading(): void {
  if (letGo) clearTimeout(letGo);
  letGo = null;
  const was = reader;
  reader = null;
  said = '';
  was?.kill();
  waiting?.failed(new Error('reading was stopped'));
  waiting = null;
}

function start(): ChildProcessWithoutNullStreams {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('./read-text.ps1', import.meta.url))], { windowsHide: true });
  let trouble = '';
  const ended = (why: string) => {
    if (reader !== child) return;
    reader = null;
    waiting?.failed(new Error(why));
    waiting = null;
  };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    if (reader !== child) return;
    said += chunk;
    const end = said.indexOf('\n');
    if (end < 0) return;
    const line = said.slice(0, end);
    said = said.slice(end + 1);
    const asked = waiting;
    waiting = null;
    try {
      const answer = JSON.parse(line) as { error?: string; words?: Word[] };
      if (answer.error === 'no-language') asked?.failed(new Error('Windows has no text reader for your language: Settings → Time & language → Language adds one'));
      else if (answer.error) asked?.failed(new Error(`Windows could not read it: ${answer.error.slice(0, 200)}`));
      else asked?.done(answer.words ?? []);
    } catch {
      asked?.failed(new Error('the text reader said something that made no sense'));
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => (trouble = (trouble + chunk).slice(-300)));
  // Writing to one that has just ended: said by `exit`.
  child.stdin.on('error', () => undefined);
  child.on('error', (error) => ended(`the text reader would not start: ${error.message}`));
  child.on('exit', () => ended(`the text reader stopped${trouble.trim() ? `: ${trouble.trim().split('\n')[0]}` : ''}`));
  // Nothing to read is no reason to keep the agent from closing.
  child.unref();
  return child;
}

/** One picture read. Only ever one at a time, which `readText` sees to. */
function ask(sheet: Sheet): Promise<Word[]> {
  if (letGo) clearTimeout(letGo);
  reader ??= start();
  const child = reader;
  return new Promise<Word[]>((resolve, reject) => {
    const late = setTimeout(() => {
      stopReading();
      reject(new Error('the text reader took too long'));
    }, ANSWER_MS);
    const over = () => {
      clearTimeout(late);
      letGo = setTimeout(stopReading, KEPT_MS);
      letGo.unref();
    };
    waiting = {
      done: (words) => (over(), resolve(words)),
      failed: (error) => (clearTimeout(late), reject(error)),
    };
    const head = Buffer.alloc(8);
    head.writeInt32LE(sheet.width, 0);
    head.writeInt32LE(sheet.height, 4);
    child.stdin.write(head);
    child.stdin.write(Buffer.from(sheet.pixels.buffer, sheet.pixels.byteOffset, sheet.pixels.byteLength));
  });
}

let last: Promise<unknown> = Promise.resolve();

/** What a window, part of one, or a picture says, the way it would be read. */
export function readText(options: ReadOptions): Promise<ListItem[]> {
  // Looked at now, though another may still be being read.
  return readPixels(pixelsOf(options), options);
}

export function readPixels({ pixels, area, client }: ReturnType<typeof pixelsOf>, options: ReadOptions): Promise<ListItem[]> {
  const next = last.then(async () => {
    const sheet = { pixels, width: area.width, height: area.height };
    const found = options.each === 'letter' ? await letters(sheet, options.only, options.on) : await words(sheet, options.scale, options.each === 'line');
    const percent = (n: number, of: number) => (n / of) * 100;
    return readingOrder(
      cleanItems(
        found.filter((w) => isOnColor(w.behind, options.on)).map((w) => ({
          text: w.text,
          x: percent(area.x + w.x + w.width / 2, client.width),
          y: percent(area.y + w.y + w.height / 2, client.height),
          width: percent(w.width, client.width),
          height: percent(w.height, client.height),
          color: w.color,
          behind: w.behind,
        }))
      )
    );
  });
  last = next.catch(() => undefined);
  return next;
}

type Found = Heard & { color?: string; behind?: string };

async function words(sheet: Sheet, scale: number, lines: boolean): Promise<Found[]> {
  const by = Math.min(scale, MOST_SIDE / sheet.width, MOST_SIDE / sheet.height);
  const heard = (await ask(scaled(sheet.pixels, sheet.width, sheet.height, by))).map((w) => ({ ...w, x: w.x / by, y: w.y / by, width: w.width / by, height: w.height / by }));
  const found = lines ? joinLines(heard) : heard;
  return found.map((w) => ({ ...w, ...colorsOf(sheet.pixels, sheet.width, sheet.height, w) }));
}

function joinLines(heard: Word[]): Heard[] {
  const lines = new Map<number, Heard>();
  for (const w of heard) {
    const line = lines.get(w.line);
    if (!line) {
      lines.set(w.line, { text: w.text, x: w.x, y: w.y, width: w.width, height: w.height });
      continue;
    }
    const x = Math.min(line.x, w.x);
    const y = Math.min(line.y, w.y);
    const right = Math.max(line.x + line.width, w.x + w.width);
    const bottom = Math.max(line.y + line.height, w.y + w.height);
    Object.assign(line, { text: `${line.text} ${w.text}`, x, y, width: right - x, height: bottom - y });
  }
  return [...lines.values()];
}

async function letters(sheet: Sheet, only: Only, on?: On): Promise<Found[]> {
  const shapes = findShapes(sheet.pixels, sheet.width, sheet.height, on);
  if (shapes.length === 0) return [];
  const readings = [];
  // One after another: they are read in turn anyway, and this leaves the agent its moments between.
  for (const layout of LAYOUTS) {
    const heard: Word[] = [];
    // No more lines on one sheet than the reader takes.
    const each = Math.floor(MOST_SIDE / writeOut(shapes.slice(0, 1), layout).height);
    for (let from = 0; from < shapes.length; from += each) {
      const written = writeOut(shapes.slice(from, from + each), layout);
      const line = written.height / Math.min(each, shapes.length - from);
      heard.push(...(await ask(written)).map((w) => ({ ...w, y: w.y + from * line })));
    }
    readings.push({ layout, words: heard });
  }
  const read = oneOfEach(shapes, barsIn(shapes, vote(shapes.length, readings, only), only));
  return shapes.flatMap((s, i) => (read[i] ? [{ text: read[i].text, x: s.x, y: s.y, width: s.width, height: s.height, color: s.color, behind: hexOf(s.behind) }] : []));
}
