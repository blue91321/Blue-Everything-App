/**
 * Finding words in a word file on the PC: the process that does it
 * (`word-child.mjs`), started when it is first wanted and ended when it has
 * not been for a while.
 *
 * It reads the files a blueprint names and nothing else, and writes nothing.
 * The words found go to the server, as what is read off a window does.
 */
import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Deal } from '../web/letter-odds.js';
import type { ListItem } from '../web/lists.js';
import { localWordPath } from '../web/word-file.js';
import { localMeaningsPath } from '../web/word-vectors.js';

/** Two lists of words, to be told which go together by what they mean. */
export interface Match {
  list: string[];
  others: string[];
  /** Files of word meanings: how near two words are is said for each. */
  files: string[];
  /** A file of pairs known to go together. */
  pairs?: string;
  /** A detail in the word list: a word is ranked among those that say the same there. */
  alike: string;
  /** At most this many for each of the first list. */
  each: number;
}

export interface FindOptions {
  /** The word list. Nothing only for `match`, which can do without. */
  path: string;
  /** Another file, of words to leave out. */
  skip?: string;
  /** Another file: only its words. Absent from a server older than it. */
  within?: string;
  letters: string;
  all: boolean;
  least: number;
  /** What to put them in order by: a detail, or a sum of them. Longest first for none. */
  by: string;
  /** Only the ones where this detail says one of these. Absent from a server older than it. */
  where?: string;
  has?: string[];
  /** Only the ones that begin with these letters, and have all of these in them. Absent from a server older than them. */
  first?: string;
  holds?: string;
  /** Only the ones of this shape (`shapedLike`), each with the letters that went in its spaces as `fill`; with it, no letters is any word. Likewise. */
  shape?: string;
  /** Only the ones that have everything in this, one to a line (`having`). Likewise. */
  needs?: string;
  smallest: boolean;
  most: number;
  /** Details not worth saying in a note. */
  hide: string[];
  /** Asked instead for the letters to keep, when the rest are swapped for ones dealt like this. Absent from a server older than it. */
  keep?: Deal;
  /** With `keep`: the ones that most often leave a hand some words use up, and not the best word. Likewise. */
  clear?: boolean;
  /** Asked instead for the words that use up every letter. Likewise. */
  cover?: boolean;
  /** Asked instead which words of one list go with which of another. Likewise. */
  match?: Match;
}

/** Ended after this long with nothing to find, with the file it was holding. */
const KEPT_MS = 5 * 60_000;
const ANSWER_MS = 20_000;

/** `now` and `best` are the best word there is already, and how good, for which letters to keep; `alone` the words nothing goes with, for `match`. */
type Found = { items: ListItem[]; total: number; now?: string; best?: number; alone?: string };

let child: ChildProcess | null = null;
let letGo: NodeJS.Timeout | null = null;
let last = 0;
const waiting = new Map<number, (answer: Found | Error) => void>();

export function stopFinding(why = 'finding words was stopped'): void {
  if (letGo) clearTimeout(letGo);
  letGo = null;
  const was = child;
  child = null;
  was?.kill();
  for (const answer of [...waiting.values()]) answer(new Error(why));
  waiting.clear();
}

function start(): ChildProcess {
  // With this process's own flags, which are how it reads TypeScript when it is run through tsx.
  const finder = fork(fileURLToPath(new URL('./word-child.mjs', import.meta.url)), [], { execArgv: [...process.execArgv, '--expose-gc'], windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] } as Parameters<typeof fork>[2]);
  // Neither it nor the line to it is a reason to keep the agent from closing.
  finder.unref();
  finder.channel?.unref();
  finder.on('message', (message) => {
    const said = message as { id: number; error?: string } & Found;
    waiting.get(said.id)?.(said.error ? new Error(said.error) : said);
  });
  const ended = (why: string) => {
    if (child === finder) stopFinding(why);
  };
  finder.on('error', (error: Error) => ended(`the word finder stopped: ${error.message}`));
  finder.on('exit', () => ended('the word finder stopped'));
  return finder;
}

export function findWords(options: FindOptions): Promise<Found> {
  // Checked again here: the server is one more thing that could be wrong about it.
  const path = options.match && !options.path ? '' : localWordPath(options.path);
  const skip = options.skip ? localWordPath(options.skip) : undefined;
  const within = options.within ? localWordPath(options.within) : undefined;
  if (path === null || skip === null || within === null) return Promise.reject(new Error("only a .txt, .csv, .tsv or .json file on one of this PC's own drives can be read"));
  if (options.match && [...options.match.files, ...(options.match.pairs ? [options.match.pairs] : [])].some((file) => localMeaningsPath(file) === null)) return Promise.reject(new Error('word meanings are read only out of a file on one of this PC\'s own drives'));
  if (letGo) clearTimeout(letGo);
  letGo = null;
  child ??= start();
  const id = ++last;
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => stopFinding('looking through the file took too long'), ANSWER_MS);
    waiting.set(id, (answer) => {
      clearTimeout(late);
      waiting.delete(id);
      if (child && waiting.size === 0) {
        if (letGo) clearTimeout(letGo);
        letGo = setTimeout(() => stopFinding(), KEPT_MS);
        letGo.unref();
      }
      if (answer instanceof Error) reject(answer);
      else resolve(answer);
    });
    // Its own number last: what is handed in is a task with an id of its own, which took its place and left the answer nobody's.
    child!.send({ ...options, path, skip, within, id });
  });
}
