/**
 * Blueprints: boxes and wires that make the app do things, run here.
 *
 * A blueprint starts from an event (a match ending, a habit ticked, a time of
 * day), asks questions (am I in a game, is it the weekend) and does things
 * (nudge me, add a task). The boxes are `web/catalogue.ts` and the walk is
 * `web/engine.ts`; this file listens for the events, does the asking and the
 * doing, and keeps a log of every run.
 *
 * ### What it listens to costs nothing when nobody is listening
 *
 * Events come from core's `happenings`, which says a thing once when it
 * happens: no polling, and the attention heartbeat only says anything when the
 * state actually changed. The one timer is for "at a time of day": a single
 * timeout to the next one due, re-armed after each change, the shape Trips'
 * flight watching takes, and nothing at all with no such box. *Every so often*
 * shares it.
 *
 * ### A blueprint cannot run away with itself
 *
 * "When a habit is ticked, tick a habit" would go round for ever. Two guards:
 * a run started by another run's action is counted as one deeper, and past
 * three deep it is not started; and a blueprint that runs more than twenty
 * times in ten minutes switches itself off and says why on its card.
 *
 * ### A Notification is not a nudge
 *
 * The Notification box (its type is still `nudge`, so saved blueprints keep
 * it) shows the app's popup the moment the box runs, in a game or not
 * (`showNotice`). It does not go through the nudge queue, so quiet hours and
 * reminders being off do not hold it. It did until 2026-11-07; holding
 * something for a good moment is the nudge engine's job, and a hotkey's
 * "toggled" waiting for the game to close was the result.
 *
 * ### Keys are the agent's
 *
 * This server cannot hear a key or press one, and must not try: it is meant to
 * move to Docker, where there is no keyboard. So the blueprints half of the
 * agent long-polls `/api/blueprints/agent` for the hotkeys to listen for and
 * the keys to press, presses them, and says so on its next ask; a hotkey it
 * hears comes back as `/api/blueprints/hotkey`. "Press keys" waits for the
 * agent to say it pressed them, so a run never claims a press that did not
 * happen.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  changes,
  config,
  currentQuietReason,
  db,
  games,
  getSettings,
  habitProgress,
  happenings,
  isGuest,
  moduleIsRunning,
  notes,
  provideSpokenCommands,
  recordHabitDone,
  saveNote,
  spokenChanged,
  tasks,
  type ChangeScope,
  type Happenings,
  type SpokenCommand,
  type SpokenHeard,
} from '@everything/server/module-api';
import { isOpenableUrl } from '@everything/shared';
import { isLaunchUrl } from '@everything/shared/games';
import { noteKey } from '@everything/shared/notes';
import { TONES, isToneName } from '@everything/shared/sound';
import { designLength, designOf, localSoundPath, type SoundLine } from '../web/sound-design.js';
import { dayMatches, fill, HELD_BECAUSE, isBetween, MEDIA_OPTIONS, phrasesOf, specOf, type NodeSpec } from '../web/catalogue.js';
import { ALONE_TESTS, BETWEEN, cleanItems, detailOf, eachOnce, flipped, inOrder, inShort, type ItemPart, joined, keepSome, listFrom, type ListItem, lookedUp, MOST_ITEMS, oneOf, type Order, setItem, type Split, textPasses, type Which, wordsOf } from '../web/lists.js';
import { asNumber, evaluator, formatNumber, MathError } from '../web/maths.js';
import { convertVoiceCommands } from './convert-voice.js';
import { cleanGraph, RunStopped, walk, type Blueprint, type Effects, type GraphNode, type Inputs, type Step } from '../web/engine.js';
import { normalKeys, parseTimeline, playable, timelineLength, type TimelineBar } from '../web/keys.js';
import {
  folderName,
  readBlueprints,
  readFolders,
  readPlaces,
  readRuns,
  readVariables,
  StoreError,
  variableName,
  writeBlueprints,
  writePlaces,
  writeRuns,
  writeVariables,
  type Folder,
  type Run,
} from './store.js';
import { gameName, newId, staysFor, TEMPLATES } from './rules.js';
import { forWait } from './fine-timer.js';
import { localWordPath } from '../web/word-file.js';
import { localMeaningsPath } from '../web/word-vectors.js';
import { colorsIn } from '../web/letters.js';
import { oddsOf, type Deal } from '../web/letter-odds.js';
import { BUTTON_ROWS, buttonsIn, placeOf, takenBy, type ButtonRow, type Place, type Trim } from '../web/pictures.js';
import { lastDue, nextDue } from '../web/schedule.js';

const MINUTE = 60_000;
const RUN_WINDOW_MS = 10 * MINUTE;
const RUNS_PER_WINDOW = 20;
const MAX_DEPTH = 3;
/** A time-of-day box more than this late (the PC asleep through it) is skipped. */
const LATE_MS = 10 * MINUTE;

/*
 * Not one of core's scopes, deliberately: core must not name a package. A
 * scope nobody lists reaches only the readers that ask for it, which is this
 * screen, so a run does not refetch every other screen on every device.
 */
const SCOPE = 'blueprints' as ChangeScope;

/* ---- What is known ------------------------------------------------- */

let list: Blueprint[] = [];
let folders: Folder[] = [];
let loadError: string | null = null;
let runs: Run[] = [];

function load(): void {
  try {
    list = readBlueprints();
    folders = readFolders();
    loadError = null;
  } catch (error) {
    list = [];
    folders = [];
    loadError = error instanceof StoreError ? error.message : String(error);
  }
  runs = readRuns().map((r) => (r.waiting ? { ...r, waiting: false, steps: [...r.steps, restartStep(r)] } : r));
  variables = readVariables();
}

function restartStep(run: Run): Step {
  return { node: run.steps.at(-1)?.node ?? run.from, result: 'stopped', said: 'The app restarted while it was still going, so this run stopped there.' };
}

function save(): void {
  if (loadError) throw new StoreError(loadError);
  writeBlueprints(list, folders);
}

/** The attention state as last said, for "Am I…". Null until the PC has reported. */
let attention: { state: string; away: boolean; game: string | null; games: string[] } | null = null;

/**
 * "Flip a switch" and "Is a switch on?", by name, shared by every blueprint so
 * one hotkey can turn another's behaviour on and off. In memory, so they are
 * all off when the app starts, as a script's variables are when it is run.
 */
const switches = new Map<string, boolean>();
const switchName = (node: GraphNode) => String(node.fields.name ?? '').trim().toLowerCase().slice(0, 60);

/**
 * "Set a variable", by name, shared by every blueprint and read anywhere as a
 * `{word}`. Unlike the switches these are kept on disk, written a second after
 * the last change like the run log, since a running total that empties itself
 * whenever the app restarts is not much of a total.
 */
let variables = new Map<string, number | string>();
let variablesTimer: NodeJS.Timeout | null = null;

/**
 * Where a variable starts before any "Set a variable" has changed it: the
 * "Starts at" of a Variable box with its name, this blueprint's own first,
 * then any other's. Undefined when no box names it.
 */
function startOf(name: string, prefer?: string): number | undefined {
  const own = list.find((b) => b.id === prefer);
  for (const bp of own ? [own, ...list.filter((b) => b !== own)] : list) {
    for (const n of bp.graph.nodes) {
      if (n.type !== 'variable' || variableName(n.fields.name) !== name) continue;
      const start = Number(n.fields.start);
      if (Number.isFinite(start)) return start;
    }
  }
  return undefined;
}

/** Every named variable's start, for filling in `{words}`; this blueprint's own win. */
function starts(prefer?: string): Map<string, number> {
  const out = new Map<string, number>();
  const own = list.find((b) => b.id === prefer);
  for (const bp of own ? [...list.filter((b) => b !== own), own] : list) {
    for (const n of bp.graph.nodes) {
      const name = n.type === 'variable' ? variableName(n.fields.name) : '';
      const start = Number(n.fields.start);
      if (name && Number.isFinite(start)) out.set(name, start);
    }
  }
  return out;
}

function setVariable(name: string, value: number | string | null): void {
  if (value === null) variables.delete(name);
  else variables.set(name, value);
  if (variablesTimer) return;
  variablesTimer = setTimeout(flushVariables, 1000);
  variablesTimer.unref?.();
}

function flushVariables(): void {
  if (variablesTimer) clearTimeout(variablesTimer);
  variablesTimer = null;
  try {
    writeVariables(variables);
  } catch (error) {
    console.warn('[blueprints] could not write the variables:', (error as Error).message);
  }
  changes.emitChange(SCOPE);
}

/** A variable as a word in a sentence: 12, not 12.000000001. */
const asWord = (value: number | string) => (typeof value === 'number' ? formatNumber(value) : value);

/**
 * Lists, by name, shared by every blueprint as variables are. In memory only:
 * one read off the screen is whatever the screen said, which is nobody's
 * business once the app has closed.
 */
const lists = new Map<string, ListItem[]>();
/** How many of one are sent to the screen to look at. */
const LIST_SHOWN = 60;
/** The oldest goes past this many. */
const MOST_LISTS = 100;
const NO_NAME = (box: string) => `"${box}" has no list named yet.`;

/** A list's name as it is kept: "Found " and "found" are one. */
function listName(raw: unknown, box: string): string {
  const name = String(raw ?? '').trim().toLowerCase().slice(0, 40);
  if (!name) throw new Error(NO_NAME(box));
  return name;
}

function setList(name: string, items: ListItem[]): void {
  lists.delete(name);
  lists.set(name, items);
  if (lists.size > MOST_LISTS) lists.delete(lists.keys().next().value!);
}

/** Those with anything read off the screen in them, which is what has a place on it. */
function forgetReadLists(): void {
  let any = false;
  for (const [name, items] of [...lists]) if (items.some((i) => i.x !== undefined)) any = lists.delete(name) || any;
  if (any) changes.emitChange(SCOPE);
}

/** "Every so many times": how far each box has counted, and to what. Also in memory. */
const counters = new Map<string, { count: number; target: number; from: 'field' | 'wire'; times: number }>();

/* ---- Running -------------------------------------------------------- */

/** Which run, how deep: read when an action's own write announces something. */
/** `hand`: started by a person (a hotkey, Run), so what it sets off is a person's doing too. */
const context = new AsyncLocalStorage<{ depth: number; blueprint: string; hand: boolean }>();

/**
 * Real runs still going, so a hotkey pressed again, Stop, or changing or
 * removing the blueprint can end them. Most last milliseconds; one inside a
 * Wait or a Repeat can last hours.
 */
const active = new Map<string, { blueprint: string; from: string; abort: AbortController }>();

function clock(at = new Date()): string {
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

/** Why a run was stopped, as its last step will say it. */
function stopReason(signal: AbortSignal): string {
  return typeof signal.reason === 'string' ? signal.reason : 'Stopped: the blueprint was changed or the app closed.';
}

/**
 * A wait, on time to the millisecond: see `fine-timer.ts` for why Windows
 * needed asking, and for the close check at the end that stands in where it
 * cannot be asked.
 */
/*
 * A notification is shown the moment its box runs, in a game or not
 * (2026-11-11). It once waited for "the next good break" or for you to be free,
 * which made it a nudge by another name: one set to wait held a hotkey's
 * "toggled" until the game was closed. Holding things for a good moment is the
 * nudge engine's job; this is the box for something to show now.
 */
interface Notice {
  title: string;
  body: string;
  color: string;
  sound: string;
  volume: number;
  /** How long the popup stays up once shown, in seconds; 0 until it is closed. */
  seconds: number;
}

/** The app's popup, now, silent unless the notification has a sound. */
async function showNotice(n: Notice): Promise<void> {
  await agentDo(
    { do: 'popup', title: n.title, body: n.body, color: n.color, seconds: n.seconds, sound: n.sound, volume: n.volume },
    'show the notification'
  );
}

/** A drawn sound in a few words, for the run log: a beep, a sweep, or so many lines. */
function soundWords(lines: SoundLine[]): string {
  if (lines.length === 0) return 'a drawn sound with no lines';
  const only = lines.length === 1 ? lines[0]!.points : null;
  const first = only?.[0];
  const last = only?.[only.length - 1];
  if (only && first && last && only.length === 2 && first.hz === last.hz) return `a ${formatNumber(first.hz)} Hz beep`;
  if (only && first && last && only.length === 2) return `a sweep from ${formatNumber(first.hz)} to ${formatNumber(last.hz)} Hz`;
  return `a drawn sound of ${lines.length === 1 ? 'one line' : `${lines.length} lines`}`;
}

/** How long one of the app's tones lasts, in ms. */
function toneLength(tone: string): number {
  return isToneName(tone) ? TONES[tone].reduce((n, b) => n + b.ms, 0) : 0;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new RunStopped(stopReason(signal)));
    const due = performance.now() + ms;
    const { closeMs, release } = forWait(ms);
    let over = false;
    let timer: NodeJS.Timeout | null = null;
    // Taken off again when the wait ends: a repeat "every second, until
    // stopped" waits on the one signal thousands of times.
    const onAbort = () => {
      over = true;
      if (timer) clearTimeout(timer);
      release();
      reject(new RunStopped(stopReason(signal)));
    };
    const check = () => {
      if (over) return;
      if (performance.now() < due) {
        // Early by a whisker, or in the close part at the end: look again after everything else.
        setImmediate(check);
        return;
      }
      over = true;
      signal.removeEventListener('abort', onAbort);
      release();
      resolve();
    };
    const coarse = ms - closeMs;
    if (coarse > 0) {
      timer = setTimeout(check, coarse);
      timer.unref?.();
    } else setImmediate(check);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Stop every run of a blueprint (or only those from one box, or all `but` one), saying why. */
function stopRuns(blueprint: string, reason: string, from?: string, but?: string): number {
  let stopped = 0;
  for (const [id, run] of active) {
    if (id === but || run.blueprint !== blueprint || (from && run.from !== from) || run.abort.signal.aborted) continue;
    run.abort.abort(reason);
    stopped += 1;
  }
  return stopped;
}

/* ---- The agent: hotkeys heard, keys pressed ------------------------- */

/** The agent asked within this long ago, so a press has somewhere to go. */
const AGENT_FRESH_MS = 45_000;
const PRESS_TIMEOUT_MS = 5000;
/**
 * A hotkey heard this soon after a blueprint pressed those very keys is the
 * blueprint's own press coming back, not you. Without this, a blueprint that
 * presses its own hotkey would start itself for ever.
 */
const ECHO_MS = 500;

let agentSeenAt = 0;
let agentProblems: string[] = [];
/** Long polls parked until there is something to say. */
const parked = new Set<() => void>();
/**
 * Something only the PC can do, carried out by the agent half. A launch
 * arrives resolved from the games list (a path or a `steam://` address), never
 * as whatever the box said, so what one can start is bounded by what the PC
 * has run by itself.
 */
export type AgentTask =
  /** `into`: press only with one of these exes in front, else skip (the agent answers `false`). */
  | { do: 'keys'; keys: string; hold: number; into?: string[] }
  | { do: 'url'; url: string }
  | { do: 'media'; action: string }
  | { do: 'launch'; name: string; path?: string; url?: string }
  /** Played by the agent, so the gaps between presses are the PC's own timing. */
  | { do: 'timeline'; bars: TimelineBar[]; totalMs: number; into?: string[] }
  /** Check in now: a nudge was just queued, and shows on the agent's next report. */
  | { do: 'check' }
  /** Is this key or button down right now? Answered with true or false. */
  | { do: 'held'; keys: string }
  /** The app's popup, now, in its own colour (empty for the app's accent). */
  | { do: 'popup'; title: string; body: string; color: string; seconds: number; sound?: string; volume?: number }
  /** One of the app's tones, by name, at a volume from 0 to 100. */
  | { do: 'tone'; tone: string; volume?: number }
  /** A sound made by `sound-design.ts` from a box's fields, which the agent draws the same way. */
  | { do: 'sound'; fields: Record<string, string | number> }
  /** A .wav or .mp3 on the PC, by a path `localSoundPath` allows. Answered with how long it lasts, in ms. */
  | { do: 'sound-file'; path: string; volume?: number }
  /**
   * A popup with a box to type in. Answered on `/api/blueprints/answer`, not
   * on the next poll, which may be parked for twenty seconds.
   */
  | { do: 'ask'; ask: string; title: string; body: string; placeholder: string; color: string; seconds: number }
  /** Take a question away: the run that asked it was stopped. */
  | { do: 'unask'; ask: string }
  /**
   * Pictures of windows, kept by name on the PC (`agent/pictures.ts`): taken of
   * the one in front, or one of `exes`. Nothing here is ever handed one.
   */
  | {
      do: 'picture-take';
      name: string;
      exes?: string[];
      still: boolean;
      normal: boolean;
      trim: Trim;
    }
  /** Keep what is in one and not another. Answered with how much, in percent. */
  | { do: 'picture-keep'; a: string; b: string; into: string; add: boolean }
  /** Only how much differs. */
  | { do: 'picture-differ'; a: string; b: string }
  /** Where it was taken, or in a box, at `place` if it has been put somewhere. */
  | { do: 'picture-show'; name: string; show: string; opacity: number; place?: Place }
  /** Its box put up from the board to be placed, or done with. Answered with whether the game was open to go by. */
  | { do: 'picture-box'; name: string; on: boolean; opacity: number; place?: Place; exes?: string[]; trim: Trim; write?: PictureWords }
  /** Every one, for no name. */
  | { do: 'picture-forget'; name: string }
  /** Words made into a picture, to be shown by the window of one of `exes`, or the one in front. */
  | ({ do: 'picture-write'; name: string; exes?: string[]; } & PictureWords)
  /** Words some letters make, out of a file on the PC. Answered on `/api/blueprints/read` too. */
  | { do: 'find-words'; path: string; skip?: string; letters: string; all: boolean; least: number; by: string; where: string; has: string[]; first?: string; holds?: string; shape?: string; needs?: string; smallest: boolean; most: number; hide: string[]; keep?: Deal; clear?: boolean; cover?: boolean; match?: { list: string[]; others: string[]; files: string[]; pairs?: string; alike: string; each: number } }
  /** What a window, or a picture already taken, says. Answered on `/api/blueprints/read`. */
  | { do: 'read-text'; exes?: string[]; picture?: string; trim: Trim; each: string; only: string; scale: number; on?: { color: string; near: number; also?: string[] } }
  /** A sheet over a window to drag out the part a box looks at. Answered on `/api/blueprints/read` when let go of. */
  | { do: 'draw-area'; exes?: string[]; picture?: string; trim: Trim }
  | { do: 'draw-stop' };

/** What "Write a picture" hands the PC: the agent's `Written`. */
interface PictureWords {
  words: string;
  wide: number;
  wrap: boolean;
  color: string;
  behind: string;
  title: string;
  corner: string[];
  buttons: string[];
  lit: number;
  buttons2: string[];
  lit2: number;
  buttons3: string[];
  litAre: string[];
  marked: string[];
}

interface Job {
  id: string;
  task: AgentTask;
  sent: boolean;
  done: (error?: string, value?: unknown) => void;
}
const jobs: Job[] = [];
const lastPressed = new Map<string, number>();

/**
 * Where a hotkey box counts a press (2026-11-16): anywhere, only with a game
 * in front, or only with the game it names in front. A watched key is always
 * for one game. A box from before "Only when" that names a game means it.
 */
type HotkeyOnly = 'anywhere' | 'any-game' | 'game';
function hotkeyOnly(node: GraphNode): HotkeyOnly {
  if (node.fields.listen === 'watch') return 'game';
  const only = String(node.fields.only ?? '');
  if (only === 'any-game' || only === 'game') return only;
  return only === 'anywhere' ? 'anywhere' : node.fields.game ? 'game' : 'anywhere';
}

/**
 * Whether a hotkey box is listening now: for a game, only while that game is
 * open; for any game, only while one is. So a hotkey for Warframe costs
 * nothing at all, not even a registration, until Warframe is being played, and
 * takes its keys from nobody meanwhile.
 */
function listening(node: GraphNode): boolean {
  switch (hotkeyOnly(node)) {
    case 'anywhere':
      return true;
    case 'any-game':
      return anyGameOpen();
    case 'game': {
      const game = String(node.fields.game ?? '');
      return !!game && gameOpen(game);
    }
  }
}

/** Whether any game is open, by the heartbeat. */
function anyGameOpen(): boolean {
  return !!attention && (attention.state === 'in-game' || attention.games.length > 0);
}

/**
 * Whether a press counts where it was made: the window in front at that
 * moment, which the agent sends (`front`, its exe). A registered key is taken
 * while its game is open, so with the game behind a browser it is still heard
 * here, and this is what makes "in front" mean in front. An agent older than
 * this sends nothing, and the heartbeat's answer stands in, a few seconds late.
 */
function pressCounts(node: GraphNode, front: string | null): boolean {
  const only = hotkeyOnly(node);
  if (only === 'anywhere') return true;
  const playing = attention?.state === 'in-game' ? (attention.game?.toLowerCase() ?? null) : null;
  if (only === 'game') {
    const game = String(node.fields.game ?? '').toLowerCase();
    return !!game && (front !== null ? front === game : playing === game);
  }
  if (front === null) return playing !== null;
  return front === playing || (attention?.games ?? []).includes(front);
}

/** Whether a game is open: running, in front or not. The list is the heartbeat's. */
function gameOpen(exe: string): boolean {
  const want = exe.toLowerCase();
  return !!attention && (attention.games.includes(want) || (attention.state === 'in-game' && attention.game?.toLowerCase() === want));
}

/* ---- Can it run? ----------------------------------------------------- */

/**
 * Whether a blueprint can start, which is not the same as switched on
 * (2026-11-03). One whose only "When" is a phrase, with voice off, cannot run
 * at all, and reading "on" in green beside it was a claim it could; one that
 * waits for Warframe cannot run until Warframe is open. So each "When" box
 * says whether it could fire now (`live`), could once something it waits for
 * happens (`idle`: the game opening, voice coming off pause, the agent on the
 * PC), or cannot as things are set (`dead`: voice switched off, no keys,
 * no phrases). The blueprint is **on** if any can fire, **idle** if the best
 * is waiting, and **disabled** if none can.
 *
 * Nothing that cannot fire is listened for already: a disabled or idle
 * hotkey is not registered or watched, and a phrase nothing hears costs
 * nothing. This is what the screen says about it.
 */
export type BlueprintState = 'on' | 'idle' | 'disabled' | 'off' | 'stopped';

interface VoiceFacts {
  installed: boolean;
  enabled: boolean;
  paused: boolean;
  /** The listen shortcut works while voice is off. */
  borrowed: boolean;
}

let voiceFacts: VoiceFacts = { installed: false, enabled: false, paused: false, borrowed: false };

async function readVoiceFacts(): Promise<VoiceFacts> {
  const settings = await getSettings();
  const until = settings.voicePausedUntil;
  voiceFacts = {
    installed: moduleIsRunning('voice'),
    enabled: Boolean(settings.voiceEnabled),
    paused: until === -1 || (typeof until === 'number' && until > Date.now()),
    borrowed: Boolean(settings.voiceListenHotkeyWhileOff) && Boolean(settings.voiceListenHotkey),
  };
  return voiceFacts;
}

function triggerState(node: GraphNode, voice: VoiceFacts, seen: ReadonlySet<string>): { state: 'live' | 'idle' | 'dead'; why: string } {
  switch (node.type) {
    case 'on-voice': {
      if (phrasesOf(node.fields).length === 0) return { state: 'dead', why: '"When I say" has no phrases yet' };
      if (!voice.installed) return { state: 'dead', why: 'Voice is not running' };
      if (!voice.enabled) {
        return voice.borrowed
          ? { state: 'live', why: 'voice is off, so only from its listen shortcut' }
          : { state: 'dead', why: 'voice is switched off' };
      }
      if (voice.paused) return { state: 'idle', why: 'voice is paused' };
      return { state: 'live', why: 'listening for its phrases' };
    }
    case 'on-hotkey': {
      const watching = node.fields.listen === 'watch';
      const keys = String((watching ? node.fields.watch : node.fields.keys) ?? '');
      const only = hotkeyOnly(node);
      const game = only === 'game' ? String(node.fields.game ?? '') : '';
      if (!keys) return { state: 'dead', why: 'the hotkey box has no keys set' };
      if (watching && !game) return { state: 'dead', why: 'a watched key needs a game to watch in' };
      if (only === 'game' && !game) return { state: 'dead', why: 'the hotkey box has no game picked' };
      if (agentProblems.some((p) => p.startsWith(`${keys} `))) return { state: 'dead', why: `${keys} is taken by another program` };
      if (!agentAround()) return { state: 'idle', why: 'waiting for the app on the PC' };
      const named = gameName(game).replace(/\b\w/g, (c) => c.toUpperCase());
      if (game && !gameOpen(game)) return { state: 'idle', why: `waiting for ${named} to be open` };
      if (only === 'any-game' && !anyGameOpen()) return { state: 'idle', why: 'waiting for a game to be open' };
      return { state: 'live', why: game ? `${keys} in ${named}` : only === 'any-game' ? `${keys} in a game` : keys };
    }
    case 'on-picture-button': {
      const name = pictureNamed(node);
      if (!name) return { state: 'dead', why: 'the button box has no picture named' };
      const writers = list.filter((b) => b.enabled).flatMap((b) => b.graph.nodes.filter((n) => n.type === 'picture-write' && pictureNamed(n) === name && ['buttons', 'buttons2', 'buttons3', 'corner'].some((key) => String(n.fields[key] ?? '').trim())));
      if (writers.length === 0) return { state: 'dead', why: `nothing puts buttons on a picture called "${name}"` };
      if (!agentAround()) return { state: 'idle', why: 'waiting for the app on the PC' };
      // Its window closing takes it off the screen, which the PC does not say.
      const open = writers.some((n) => n.fields.which !== 'game' || gameOpen(String(n.fields.game ?? '')));
      return pictureOf.has(name) && open ? { state: 'live', why: `buttons on "${name}"` } : { state: 'idle', why: `waiting for "${name}" to be showing` };
    }
    case 'on-switch':
      return switchState(node, voice, seen);
    case 'on-stop':
    case 'on-game-start':
    case 'on-away':
    case 'on-back':
      return attention ? { state: 'live', why: 'watching what you are doing' } : { state: 'idle', why: 'waiting for the PC to say what you are doing' };
    default:
      return { state: 'live', why: '' };
  }
}

/**
 * "A switch turns on or off" can start only when something flips that switch,
 * and only "Flip a switch" does (2026-11-16, asked for as: if the only way for
 * the switch to be flipped is in a game, idle the blueprint). So the box is as
 * able to start as the best of the switched-on blueprints that flip it the
 * right way, this one included: a Warframe loop whose switch only a Warframe
 * hotkey flips is idle until Warframe is open, and with nothing to flip it at
 * all it cannot start. A switch already on is live: what it started is going.
 *
 * `seen` holds the switches being asked about, so two that flip each other
 * (or a blueprint whose switch only its own switch box flips) end the asking
 * rather than going round: a switch cannot be the thing that turns itself on.
 */
/** The picture a box names, as it is kept, or nothing. */
const pictureNamed = (node: GraphNode) => String(node.fields.name ?? '').trim().toLowerCase().slice(0, 40);

function switchState(node: GraphNode, voice: VoiceFacts, seen: ReadonlySet<string>): { state: 'live' | 'idle' | 'dead'; why: string } {
  const name = switchName(node);
  if (!name) return { state: 'dead', why: 'the switch box has no switch named' };
  const to = String(node.fields.to ?? 'on');
  if (switches.get(name) && to !== 'off') return { state: 'live', why: `"${name}" is on` };
  if (seen.has(name)) return { state: 'dead', why: `"${name}" only flips itself` };
  // Turning a switch on needs a box that can turn it on, and off one that can turn it off.
  const turns = (n: GraphNode) => {
    const way = String(n.fields.to ?? 'flip');
    return way === 'flip' || to === 'either' || way === to;
  };
  const flippers = list.filter((b) => b.enabled && !b.stopped && b.graph.nodes.some((n) => n.type === 'set-switch' && switchName(n) === name && turns(n)));
  if (flippers.length === 0) return { state: 'dead', why: `nothing flips "${name}"` };
  const next = new Set(seen).add(name);
  const states = flippers.map((b) => ({ b, s: statusOf(b, voice, next) }));
  if (states.some(({ s }) => s.state === 'on')) return { state: 'live', why: `waiting for "${name}" to be flipped` };
  const idle = states.find(({ s }) => s.state === 'idle');
  if (idle) return { state: 'idle', why: idle.s.why };
  return { state: 'dead', why: `nothing that flips "${name}" can start: ${states[0]!.s.why}` };
}

function statusOf(bp: Blueprint, voice: VoiceFacts, seen: ReadonlySet<string> = new Set()): { state: BlueprintState; why: string } {
  if (!bp.enabled) return { state: 'off', why: 'switched off' };
  if (bp.stopped) return { state: 'stopped', why: bp.stopped };
  const events = bp.graph.nodes.filter((n) => specOf(n.type)?.kind === 'event').map((n) => triggerState(n, voice, seen));
  if (events.length === 0) return { state: 'disabled', why: 'it has no "When" box, so nothing starts it' };
  const live = events.find((e) => e.state === 'live');
  if (live) return { state: 'on', why: live.why };
  const idle = events.find((e) => e.state === 'idle');
  if (idle) return { state: 'idle', why: idle.why };
  return { state: 'disabled', why: events[0]!.why };
}

async function statuses(): Promise<Record<string, { state: BlueprintState; why: string }>> {
  const voice = await readVoiceFacts();
  return Object.fromEntries(list.map((bp) => [bp.id, statusOf(bp, voice)]));
}

/** The states, for telling the screen when one moves. Voice from its last reading. */
const statusKey = () => list.map((bp) => `${bp.id}:${statusOf(bp, voiceFacts).state}`).join('|');

function hotkeyNodes(): GraphNode[] {
  const out: GraphNode[] = [];
  for (const bp of list) {
    if (!bp.enabled || bp.stopped) continue;
    for (const node of bp.graph.nodes) if (node.type === 'on-hotkey' && listening(node)) out.push(node);
  }
  return out;
}

/** Every hotkey to register (it takes the keys), once each, in one spelling. */
function hotkeyList(): string[] {
  const out = new Set<string>();
  for (const node of hotkeyNodes()) if (node.fields.listen !== 'watch' && node.fields.keys) out.add(String(node.fields.keys));
  return [...out].sort();
}

/**
 * Every key or button to watch, with the game it is for: the agent checks the
 * game is in front at the moment of the press, as the script's
 * `IsWarframeActive` did, since this list follows the game a heartbeat late.
 */
function watchList(): Array<{ keys: string; game: string }> {
  const out = new Map<string, { keys: string; game: string }>();
  for (const node of hotkeyNodes()) {
    if (node.fields.listen !== 'watch' || !node.fields.watch || !node.fields.game) continue;
    const entry = { keys: String(node.fields.watch), game: String(node.fields.game) };
    out.set(`${entry.keys}@${entry.game}`, entry);
  }
  return [...out.values()].sort((a, b) => `${a.keys}@${a.game}`.localeCompare(`${b.keys}@${b.game}`));
}

const hotkeyVersion = () => [hotkeyList().join('|'), watchList().map((w) => `${w.keys}@${w.game}`).join('|')].join('#');

function wakeAgent(): void {
  for (const resolve of parked) resolve();
  parked.clear();
}

function agentAround(): boolean {
  return parked.size > 0 || Date.now() - agentSeenAt < AGENT_FRESH_MS;
}

/** The keys a task presses, for the echo guard: a hotkey heard just after is the task's own press. */
function pressedBy(task: AgentTask): string[] {
  if (task.do === 'keys') return [task.keys];
  if (task.do !== 'timeline') return [];
  return task.bars.map((b) => b.keys);
}

/**
 * Which windows a "Press keys" box may press into (its "Only into"), as the
 * exes the agent compares with the window in front at the moment of the
 * press. Null for whatever is in front. For any game, the games open now by
 * the heartbeat; none open means nothing to press into, so it is skipped.
 */
async function pressInto(node: GraphNode): Promise<{ exes: string[]; label: string } | null> {
  const only = String(node.fields.only ?? 'anywhere');
  if (only === 'game') {
    const game = String(node.fields.game ?? '').toLowerCase();
    if (!game) throw new Error('"Press keys" is set to press only into a game, and has no game picked.');
    return { exes: [game], label: await gameLabel(game) };
  }
  if (only === 'any-game') {
    const open = new Set([...(attention?.games ?? []), ...(attention?.state === 'in-game' && attention.game ? [attention.game.toLowerCase()] : [])]);
    return { exes: [...open], label: 'a game' };
  }
  return null;
}

/** Reading starts Windows' text reader the first time, and a window full of shapes takes a moment. */
const READ_MS = 25_000;
/** The agent gives a drawing up after three minutes; a little longer, so its answer is heard. */
const DRAW_MS = 3 * 60_000 + 10_000;

/**
 * Ask the agent to do something on the PC, and wait until it says it has. A
 * refusal it gives (nothing is playing, a game gone from disk) is the step's
 * failure, in its words.
 */
function agentDo(task: AgentTask, what: string): Promise<unknown> {
  if (!agentAround()) {
    return Promise.reject(new Error(`Nothing on the PC can ${what}: the agent isn't running there.`));
  }
  const hold =
    task.do === 'keys' ? task.hold : task.do === 'timeline' ? task.totalMs : task.do === 'ask' ? task.seconds * 1000 + 10_000 : task.do === 'read-text' || task.do === 'find-words' ? READ_MS : task.do === 'draw-area' ? DRAW_MS : 0;
  return new Promise((resolve, reject) => {
    const job: Job = {
      id: newId(),
      task,
      sent: false,
      done: (error, value) => {
        clearTimeout(timeout);
        for (const keys of pressedBy(task)) lastPressed.set(keys, Date.now());
        if (error) reject(new Error(error));
        else resolve(value);
      },
    };
    const timeout = setTimeout(() => {
      const at = jobs.indexOf(job);
      if (at !== -1) jobs.splice(at, 1);
      reject(new Error(`The agent did not ${what} within ${Math.round((PRESS_TIMEOUT_MS + hold) / 1000)} seconds.`));
    }, PRESS_TIMEOUT_MS + hold);
    timeout.unref?.();
    jobs.push(job);
    wakeAgent();
  });
}

/**
 * From the side of the agent: this PC, the agent's own key, or, on a friend's
 * copy, any of their devices. The rule voice's agent routes follow.
 */
function agentSide(request: FastifyRequest): boolean {
  return (
    request.isLocal ||
    request.deviceKind === 'windows-agent' ||
    (isGuest && request.deviceId !== null && request.deviceKind !== 'instance')
  );
}

/**
 * A game by the games list's name for it ("Warframe"), which is what the
 * picker shows, or tidied from the file name for one not on it. `{game}` was
 * the file name, so "Played {game}" wrote "Played warframe".
 */
async function gameLabel(exe: string): Promise<string> {
  const [row] = await db.select({ label: games.label }).from(games).where(eq(games.exe, exe.toLowerCase()));
  return row?.label ?? gameName(exe).replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Whose each picture is, by its name. A run is over the moment its picture is
 * taken, so switching the blueprint off has no run to end and would leave what
 * it shows on the screen.
 */
const pictureOf = new Map<string, string>();
/** Where each picture's box was left, kept whether or not there is a picture now. */
const places = readPlaces();

/** Let go of a blueprint's pictures, or of all of them. The PC away is fine: it lets go by itself. */
function forgetPictures(blueprint?: string): void {
  for (const [name, owner] of [...pictureOf]) {
    if (blueprint && owner !== blueprint) continue;
    pictureOf.delete(name);
    agentDo({ do: 'picture-forget', name }, 'forget a picture').catch(() => undefined);
  }
}

/** A picture's name as it is kept: "Now " and "now" are one. */
function pictureName(raw: unknown, box: string): string {
  const name = String(raw ?? '').trim().toLowerCase().slice(0, 40);
  if (!name) throw new Error(`"${box}" has no picture named yet.`);
  return name;
}

/** What a "Take a picture" leaves out, which is nothing unless it says part of the window. */
function trimOf(fields: GraphNode['fields']): Trim {
  const out = (key: string) => (fields.area === 'part' ? Number(fields[key]) || 0 : 0);
  return { left: out('left'), right: out('right'), top: out('top'), bottom: out('bottom') };
}

/** Everything a "Write a picture" box says and how it looks, with each of its texts filled in by `say`. */
/** Names with commas between. */
const namesIn = (words: string): string[] => words.split(/[,\n]/).map((name) => name.trim()).filter(Boolean);

const writtenAs = (fields: GraphNode['fields'], say: (key: string) => string): Omit<PictureWords, 'words'> => ({
  wide: Number(fields.wide) || 40,
  wrap: fields.long === 'wrap',
  color: String(fields.color ?? ''),
  behind: String(fields.behind ?? ''),
  title: say('title').trim().slice(0, 200),
  corner: buttonsIn(say('corner')).slice(0, 8),
  buttons: buttonsIn(say('buttons')),
  lit: Math.round(Number(fields.lit)) || 0,
  buttons2: buttonsIn(say('buttons2')),
  lit2: Math.round(Number(fields.lit2)) || 0,
  buttons3: buttonsIn(say('buttons3')),
  litAre: namesIn(say('litAre')),
  marked: namesIn(say('marked')),
});

/** A sum of a list's details, read by the same maths as every other sum here. */
const readSum = (sum: string) => {
  const work = evaluator(sum);
  return (words: Record<string, string | number>) => work({ letter: () => undefined, word: (name) => (Object.hasOwn(words, name) ? words[name] : undefined) });
};

/** The rule for anything that looks at a window: it obeys "Notice what I'm doing", and says so. */
async function mayLook(): Promise<void> {
  if ((await getSettings()).noticeActivity) return;
  throw new Error('The PC app is set not to look at what you are doing, so it will not take a picture of a window. Settings → Notifications switches that.');
}

/** Ends when the run is stopped, so a wait on somebody else can be cut short. */
function untilStopped(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) return reject(new RunStopped(stopReason(signal)));
    signal.addEventListener('abort', () => reject(new RunStopped(stopReason(signal))), { once: true });
  });
}

/** The real asking and doing, or, for a test, the real asking and only saying. */
function effectsFor(run: Run, vars: Record<string, string>, signal: AbortSignal): Effects {
  const dry = run.dry;
  let shownAt = 0;
  let breathedAt = performance.now();
  /**
   * What a test set its variables to, so the boxes after a Set read what it
   * would have set, and nothing real changes. Null is forgotten.
   */
  const rehearsed = new Map<string, number | string | null>();
  const variable = (name: string): number | string | undefined => {
    // Forgotten in a test is back to its start, as it is for real.
    if (rehearsed.has(name)) return rehearsed.get(name) ?? startOf(name, run.blueprint);
    return variables.get(name) ?? startOf(name, run.blueprint);
  };
  /** What a test made its lists, so the boxes after it work on those and the real ones are left alone. */
  const rehearsedLists = new Map<string, ListItem[]>();
  const listNamed = (name: string) => rehearsedLists.get(name) ?? lists.get(name);
  const listIn = (node: GraphNode, box: string): { name: string; items: ListItem[] } => {
    const name = listName(node.fields.list, box);
    const items = listNamed(name);
    if (!items) throw new Error(`There is no list called "${name}" yet: "Read text" or "Make a list" makes one.`);
    return { name, items };
  };
  /** Which detail of its things a list box goes by, when it goes by one. */
  const detailIn = (node: GraphNode, part: ItemPart, box: string) => {
    if (part !== 'info' && part !== 'says') return undefined;
    const by = text(node, 'by', vars).trim();
    if (!by) throw new Error(`"${box}" goes by a detail, and none is named yet.`);
    return detailOf(by, readSum);
  };
  /** Keep what a box made, and say it. An empty name is the list it came from. */
  const keepList = (name: string, items: ListItem[]): string => {
    (dry ? rehearsedLists.set.bind(rehearsedLists) : setList)(name, items);
    vars.how_many = String(items.length);
    return `"${name}" has ${inShort(items)}`;
  };
  /** What a box that goes through a word list asks for, whichever one it is. */
  const wordTask = (node: GraphNode, words: Record<string, string>, box: string) => {
    const path = localWordPath(text(node, 'path', words));
    const skipped = text(node, 'skip', words).trim();
    const skip = skipped ? localWordPath(skipped) : undefined;
    const kept = text(node, 'within', words).trim();
    const within = kept ? localWordPath(kept) : undefined;
    if (!text(node, 'path', words).trim()) throw new Error(`"${box}" has no word list yet: the full path of one on your PC.`);
    if (!path || skip === null || within === null) throw new Error("A word list is a .txt, .csv, .tsv or .json file on one of your PC's own drives, by its full path.");
    const [first, holds, shape] = ['first', 'holds', 'shape'].map((key) => known(node, key, words).slice(0, 2000));
    const letters = text(node, 'letters', words).replace(/\s+/g, '').slice(0, 200);
    // A shape is enough on its own: the letters only say which words can be made, and without them any can.
    const anyWord = Boolean(shape) && node.type === 'find-words' && !letters;
    if (!anyWord && (!letters || /\{\w+\}/.test(letters))) throw new Error(`"${box}" has no letters to make words from.`);
    // A comparison has {details} in it, which are the word's and not the run's.
    const needs = text(node, 'needs', words).slice(0, 5000);
    return {
      do: 'find-words' as const,
      path,
      ...(skip ? { skip } : {}),
      ...(within ? { within } : {}),
      letters,
      least: Number(node.fields.least),
      by: text(node, 'by', words),
      where: text(node, 'where', words).trim(),
      has: text(node, 'has', words).split(',').map((h) => h.trim()).filter(Boolean),
      ...(first ? { first } : {}),
      ...(holds ? { holds } : {}),
      ...(shape ? { shape } : {}),
      ...(needs ? { needs } : {}),
      most: Number(node.fields.most),
    };
  };

  /** A text box with its `{words}` filled in: the run's own, then the variables. */
  const text = (node: GraphNode, key: string, words: Record<string, string>): string => {
    const named: Record<string, string> = {};
    const from = starts(run.blueprint);
    for (const [name, value] of from) named[name] = asWord(value);
    for (const [name, value] of variables) named[name] = asWord(value);
    for (const [name, value] of rehearsed) {
      if (value !== null) named[name] = asWord(value);
      else if (from.has(name)) named[name] = asWord(from.get(name)!);
      else delete named[name];
    }
    return fill(String(node.fields[key] ?? ''), { ...named, ...words }).trim();
  };
  /** The same, where a variable nothing has set yet is nothing, and not its own name. */
  const known = (node: GraphNode, key: string, words: Record<string, string>): string => text(node, key, words).replace(/\{\w+\}/g, '').trim();
  /** Said once, the first time a run settles in to wait, so the screen shows it going. */
  const settle = () => {
    if (dry || run.waiting) return;
    run.waiting = true;
    record(run);
  };
  return {
    rehearsal: dry,

    variable,

    list(node: GraphNode) {
      const name = listName(node.fields.list, specOf(node.type)!.label);
      return { name, items: listNamed(name) };
    },

    async pause(ms: number) {
      if (dry) return;
      settle();
      await sleep(ms, signal);
    },

    // Nothing in a long list waits on anything, so without this the server
    // answers nobody, the press on Stop included, until the list is done.
    breathe() {
      if (performance.now() - breathedAt < 20) return undefined;
      return new Promise<void>((resolve) =>
        setImmediate(() => {
          breathedAt = performance.now();
          resolve();
        })
      );
    },

    alive() {
      if (signal.aborted) throw new RunStopped(stopReason(signal));
    },

    // A long repeat is shown as it goes, but not more than every two seconds:
    // each showing rewrites the run log and refetches the screen.
    progress() {
      if (dry || Date.now() - shownAt < 2000) return;
      shownAt = Date.now();
      record(run);
    },

    async check(node: GraphNode, spec: NodeSpec, inputs: Inputs) {
      const now = new Date();
      switch (spec.type) {
        case 'if-doing': {
          const want = String(node.fields.state);
          const label = spec.fields[0]!.options!.find((o) => o.id === want)?.label ?? want;
          if (!attention) return { yes: false, said: 'Not known yet: the PC has not reported since the app started.' };
          const yes = want === 'away' ? attention.away || attention.state === 'away' : !attention.away && attention.state === want;
          // "In a game" can name one: then it is that game in front, not any.
          const game = want === 'in-game' ? String(node.fields.game ?? '') : '';
          if (game) {
            const playing = yes && attention.game ? attention.game.toLowerCase() : '';
            const named = await gameLabel(game);
            if (playing === game) return { yes: true, said: `Yes, in ${named}` };
            return { yes: false, said: playing ? `No, in ${await gameLabel(playing)}, not ${named}` : `No, not in ${named}` };
          }
          return { yes, said: yes ? `Yes, ${label}` : `No, not ${label}` };
        }
        case 'if-time': {
          const from = String(node.fields.from);
          const to = String(node.fields.to);
          const yes = isBetween(now.getHours() * 60 + now.getMinutes(), from, to);
          return { yes, said: `It is ${clock(now)}, ${yes ? 'between' : 'not between'} ${from} and ${to}` };
        }
        case 'if-day': {
          const yes = dayMatches(String(node.fields.days), now.getDay());
          const weekend = now.getDay() === 0 || now.getDay() === 6;
          return { yes, said: `It is a ${weekend ? 'weekend' : 'weekday'}` };
        }
        case 'if-held': {
          const keys = String(node.fields.keys);
          if (!keys) throw new Error('"Am I holding a key?" has no key set yet.');
          // Asked for real in a Test too, like every check: it changes nothing.
          const yes = (await agentDo({ do: 'held', keys }, `see whether ${keys} is held`)) === true;
          return { yes, said: `${keys} is ${yes ? 'held down' : 'not held'}` };
        }
        case 'if-picture': {
          const a = pictureName(node.fields.a, 'Do pictures differ?');
          const b = pictureName(node.fields.b, 'Do pictures differ?');
          const least = Number(node.fields.least);
          // A test takes no pictures, so there are none to ask about.
          if (dry) return { yes: false, said: `Would compare "${a}" with "${b}"` };
          const by = Number(await agentDo({ do: 'picture-differ', a, b }, 'compare two pictures')) || 0;
          return { yes: by >= least, said: `"${a}" is ${formatNumber(by)}% different from "${b}"` };
        }
        case 'if-list': {
          const name = listName(node.fields.list, 'Is it in a list?');
          const items = listNamed(name);
          if (!items) return { yes: false, said: `There is no list called "${name}" yet` };
          if (node.fields.ask === 'any') return { yes: items.length > 0, said: `"${name}" has ${inShort(items)}` };
          const test = String(node.fields.test);
          const value = text(node, 'value', vars);
          if (!value && !ALONE_TESTS.includes(test)) throw new Error('"Is it in a list?" has no text to look for yet.');
          const hit = items.find((i) => textPasses(i.text, test, value));
          return { yes: !!hit, said: hit ? `"${hit.text}" is in "${name}"` : `None of the ${items.length} in "${name}"` };
        }
        case 'if-switch': {
          const name = switchName(node);
          if (!name) throw new Error('"Is a switch on?" has no switch named yet.');
          const yes = switches.get(name) ?? false;
          return { yes, said: `"${name}" is ${yes ? 'on' : 'off'}` };
        }
        case 'counter': {
          const key = `${run.blueprint}:${node.id}`;
          const times = Number(node.fields.times);
          const was = counters.get(key);
          /*
           * X is read when a count starts, so a Random number wired in picks a
           * new target each time round rather than every run. A typed number is
           * read afresh when it changes, so editing it takes at once.
           */
          const fresh = !was || (was.from === 'field' && was.times !== times);
          let state = was && !fresh ? { ...was } : null;
          if (!state) {
            const wired = await inputs.number('x');
            const target = Math.max(1, Math.min(10_000, Math.round(wired ?? times)));
            state = { count: 0, target, from: wired === null ? 'field' : 'wire', times };
          }
          state.count += 1;
          const yes = state.count >= state.target;
          const said = `${state.count} of ${state.target}: ${yes ? 'yes, counting from 1 again' : 'not yet'}`;
          // A test counts in a copy, so pressing Test does not move the real count.
          if (!dry) {
            if (yes) counters.delete(key);
            else counters.set(key, state);
          }
          return { yes, said };
        }
        case 'if-habit': {
          const id = String(node.fields.habit);
          if (!id) throw new Error('Pick a habit for "Is this habit done?"');
          const progress = await habitProgress(id);
          if (!progress) throw new Error('That habit is not there any more.');
          /*
           * A gauge is never finished (it is draining the moment it is full),
           * so for one the question is the one its reminders ask: is it above
           * the line where it starts asking.
           */
          const yes = progress.habit.mode === 'gauge' ? !progress.wantsDoing : progress.met;
          return { yes, said: `${progress.say}: ${yes ? 'done for now' : 'wants doing'}` };
        }
      }
      throw new Error(`Nothing knows how to check "${spec.label}".`);
    },

    async act(node: GraphNode, spec: NodeSpec) {
      switch (spec.type) {
        case 'nudge': {
          // "Notification": the app's popup, on its own, not through the nudge queue.
          const title = text(node, 'title', vars);
          if (!title) throw new Error('"Notification" has nothing to say yet.');
          const note: Notice = {
            title,
            body: text(node, 'body', vars),
            color: String(node.fields.color ?? ''),
            sound: String(node.fields.sound ?? 'none'),
            volume: Number(node.fields.volume ?? 50),
            seconds: staysFor(node.fields),
          };
          if (dry) return `Would show: ${title}`;
          await showNotice(note);
          return `Showed: ${title}`;
        }
        case 'add-task': {
          const title = text(node, 'title', vars);
          if (!title) throw new Error('"Add a task" has no task written in it.');
          const dueIn = Number(node.fields.dueIn);
          if (dry) return `Would add the task "${title}"${dueIn ? `, due in ${dueIn} minutes` : ''}`;
          const [created] = await db
            .insert(tasks)
            .values({ title, dueAt: dueIn ? Date.now() + dueIn * MINUTE : null, source: 'blueprints' })
            .returning();
          changes.emitChange('tasks');
          if (created) happenings.say('task-added', { taskId: created.id, title: created.title });
          return `Added the task "${title}"`;
        }
        case 'tick-habit': {
          const id = String(node.fields.habit);
          if (!id) throw new Error('Pick a habit for "Tick a habit".');
          // "As many as I said" reads `{amount}`, which only "I say" gives; from
          // anywhere else it is one.
          const said = vars.amount === 'max' ? 'max' : Math.max(1, Math.min(20, Number(vars.amount) || 1));
          const amount = node.fields.howMany === 'said' ? said : Number(node.fields.amount);
          if (dry) {
            const progress = await habitProgress(id);
            if (!progress) throw new Error('That habit is not there any more.');
            return `Would tick ${progress.habit.name}${amount === 'max' ? ' to full' : amount > 1 ? ` ${amount} times` : ''}`;
          }
          const progress = await recordHabitDone(id, amount);
          if (!progress) throw new Error('That habit is not there any more.');
          changes.emitChange('habits');
          return `Ticked: ${progress.say}`;
        }
        case 'note-line': {
          const title = text(node, 'note', vars) || 'Blueprint log';
          const line = text(node, 'line', vars);
          if (!line) throw new Error('"Write in a note" has no line written in it.');
          if (dry) return `Would write "${line}" in ${title}`;
          const [existing] = await db
            .select({ id: notes.id, title: notes.title, folder: notes.folder, body: notes.body })
            .from(notes)
            .where(eq(notes.titleKey, noteKey(title)))
            .limit(1);
          // The title and folder go back with the body: `saveNote` writes the
          // whole note, and a missing title is taken from the first line, so a
          // log appended without it renamed itself "tick 1" and the next run
          // could not find it.
          if (existing) {
            await saveNote(
              { title: existing.title, folder: existing.folder, body: `${existing.body.replace(/\s+$/, '')}\n${line}\n` },
              existing.id
            );
          }
          else await saveNote({ title, body: `${line}\n` });
          changes.emitChange('notes');
          return `Wrote "${line}" in ${title}`;
        }
        case 'wait': {
          const amount = Number(node.fields.minutes);
          const unit = node.fields.unit === 'ms' ? 'millisecond' : node.fields.unit === 'seconds' ? 'second' : 'minute';
          const said = `${formatNumber(amount)} ${unit}${amount === 1 ? '' : 's'}`;
          if (dry) return `Would wait ${said}`;
          settle();
          // At least a millisecond, so a loop always gives way; at most a day, which is what a wait is for.
          const ms = amount * (unit === 'millisecond' ? 1 : unit === 'second' ? 1000 : MINUTE);
          await sleep(Math.min(24 * 60 * MINUTE, Math.max(1, ms)), signal);
          return `Waited ${said}`;
        }
        case 'stop-others': {
          if (dry) return 'Would stop anything else this blueprint is still doing';
          const ended = stopRuns(run.blueprint, 'Stopped: a newer run took over.', undefined, run.id);
          return ended ? `Stopped ${ended} other run${ended === 1 ? '' : 's'}` : 'Nothing else was going';
        }
        case 'set-variable': {
          const name = variableName(node.fields.name);
          if (!name) throw new Error('"Set a variable" needs a name: letters, numbers and _, like score or hp_left.');
          const how = String(node.fields.how);
          let to: number | string | null;
          if (how === 'forget') to = null;
          else if (how === 'text') to = text(node, 'words', vars);
          else {
            // The sum was worked out by the walk; here it is only applied.
            const n = Number(node.fields.value);
            const was = variable(name);
            let base = 0;
            if (how !== 'set' && was !== undefined) {
              try {
                base = asNumber(was, name);
              } catch (error) {
                if (error instanceof MathError) throw new Error(`${error.message} So it cannot be added to or multiplied.`);
                throw error;
              }
            }
            if (how === 'div' && n === 0) throw new Error(`That would divide {${name}} by zero.`);
            // A percentage up or down: by 10 is ×1.1 or ×0.9, so 50 becomes 55 or 45.
            const pct = Number(node.fields.percent);
            to =
              how === 'add'
                ? base + n
                : how === 'sub'
                  ? base - n
                  : how === 'mul'
                    ? base * n
                    : how === 'div'
                      ? base / n
                      : how === 'pctup'
                        ? base * (1 + pct / 100)
                        : how === 'pctdown'
                          ? base * (1 - pct / 100)
                          : n;
            if (!Number.isFinite(to)) throw new Error(`{${name}} would not be a number.`);
          }
          const shown = to === null ? 'forgotten' : typeof to === 'number' ? formatNumber(to) : `"${to}"`;
          if (dry) {
            rehearsed.set(name, to);
            return to === null ? `Would forget {${name}}` : `Would set {${name}} to ${shown}`;
          }
          setVariable(name, to);
          return to === null ? `Forgot {${name}}` : `Set {${name}} to ${shown}`;
        }
        case 'play-sound': {
          const fields = specOf('play-sound')!.fields;
          const labelOf = (key: string, id: unknown) => fields.find((f) => f.key === key)?.options?.find((o) => o.id === id)?.label ?? String(id);
          const kind = String(node.fields.sound || 'tone');
          const quiet = await currentQuietReason();
          if (quiet && node.fields.quiet === 'skip') return `Not played: ${HELD_BECAUSE[quiet] ?? 'reminders are being held'}`;
          let what: string;
          let lasts = 0;
          let task: AgentTask;
          if (kind === 'file') {
            const path = localSoundPath(text(node, 'path', vars));
            if (!path) throw new Error('"Play a sound" needs the full path of a .wav or .mp3 file on this PC, like C:\\Sounds\\ding.mp3.');
            what = path.split(/[\\/]/).pop()!;
            task = { do: 'sound-file', path, volume: Number(node.fields.volume ?? 50) };
          } else if (kind === 'tone') {
            const tone = String(node.fields.tone || 'chime');
            what = labelOf('tone', tone);
            lasts = toneLength(tone);
            task = { do: 'tone', tone, volume: Number(node.fields.volume ?? 50) };
          } else {
            // The words are filled in here, {game} and the rest, so the PC says what the run knows.
            const fields = kind === 'speech' ? { ...node.fields, say: text(node, 'say', vars) } : node.fields;
            const design = designOf(fields)!;
            what =
              design.kind === 'speech'
                ? `"${String(fields.say).slice(0, 80)}" spoken`
                : design.kind === 'click'
                  ? labelOf('click', design.click).split(':')[0]!.toLowerCase() + ' click'
                  : soundWords(design.lines);
            if (design.kind === 'speech' && !String(fields.say).trim()) throw new Error('"Play a sound" has no words to say yet.');
            if (design.times > 1) what += ` ${design.times} times`;
            lasts = designLength(design);
            task = { do: 'sound', fields };
          }
          if (dry) return `Would play ${what}`;
          const answered = await agentDo(task, `play ${what}`);
          // A file says how long it is once the PC has opened it.
          if (kind === 'file' && typeof answered === 'number') lasts = Math.min(10 * MINUTE, Math.max(0, answered));
          if (node.fields.then === 'after' && lasts > 0) {
            settle();
            await sleep(lasts, signal);
          }
          return `Played ${what}`;
        }
        case 'show-popup': {
          const title = text(node, 'title', vars);
          if (!title) throw new Error('"Show a popup" has nothing to say yet.');
          const quiet = await currentQuietReason();
          if (quiet && node.fields.quiet === 'skip') return `Not shown: ${HELD_BECAUSE[quiet] ?? 'reminders are being held'}`;
          if (dry) return `Would show: ${title}`;
          const seconds = Number(node.fields.seconds);
          await agentDo({ do: 'popup', title, body: text(node, 'body', vars), color: String(node.fields.color ?? ''), seconds }, 'show the popup');
          return `Showed: ${title}`;
        }
        case 'ask': {
          const title = text(node, 'title', vars) || 'A question';
          const quiet = await currentQuietReason();
          if (quiet && node.fields.quiet === 'skip') {
            return { said: `Not asked: ${HELD_BECAUSE[quiet] ?? 'reminders are being held'}`, pin: 'none' };
          }
          const saveAs = variableName(node.fields.saveAs);
          if (dry) {
            vars.answer = 'what you typed';
            if (saveAs) rehearsed.set(saveAs, vars.answer);
            return { said: `Would ask: ${title}, and go on as if it were answered`, pin: 'answered' };
          }
          settle();
          const ask = newId();
          const seconds = Number(node.fields.seconds);
          const asking = agentDo(
            {
              do: 'ask',
              ask,
              title,
              body: text(node, 'body', vars),
              placeholder: text(node, 'placeholder', vars),
              color: String(node.fields.color ?? ''),
              seconds,
            },
            'ask'
          );
          // Stopped while it waits: the question comes off the screen too.
          const takeBack = () => void agentDo({ do: 'unask', ask }, 'take the question away').catch(() => undefined);
          signal.addEventListener('abort', takeBack, { once: true });
          let answer: unknown;
          try {
            answer = await Promise.race([asking, untilStopped(signal)]);
          } finally {
            signal.removeEventListener('abort', takeBack);
          }
          const typed = typeof answer === 'string' ? answer.trim().slice(0, 500) : '';
          if (!typed) return { said: 'No answer', pin: 'none' };
          vars.answer = typed;
          if (saveAs) {
            const n = Number(typed.replace(/,/g, ''));
            setVariable(saveAs, Number.isFinite(n) && /\d/.test(typed) ? n : typed);
          }
          return { said: `Answered "${typed}"${saveAs ? `, kept as {${saveAs}}` : ''}`, pin: 'answered' };
        }
        case 'press-keys': {
          const into = await pressInto(node);
          const where = into ? ` (only into ${into.label})` : '';
          const skipped = (what: string) => `Skipped ${what}: ${into!.label} was not in front`;
          if (node.fields.mode === 'timeline') {
            const bars = playable(parseTimeline(node.fields.timeline));
            if (bars.length === 0) throw new Error('"Press keys" has no keys on its timeline yet.');
            const totalMs = timelineLength(bars);
            const what = `${bars.map((b) => b.keys).join(', ')} over ${totalMs} ms`;
            if (dry) return `Would play ${what}${where}`;
            const played = await agentDo({ do: 'timeline', bars, totalMs, ...(into ? { into: into.exes } : {}) }, 'play the timeline');
            return into && played === false ? skipped(what) : `Played ${what}`;
          }
          const keys = String(node.fields.keys);
          if (!keys) throw new Error('"Press keys" has no keys set yet.');
          const hold = Number(node.fields.hold);
          if (dry) return `Would press ${keys}${hold ? `, held ${hold} ms` : ''}${where}`;
          const pressed = await agentDo({ do: 'keys', keys, hold, ...(into ? { into: into.exes } : {}) }, `press ${keys}`);
          return into && pressed === false ? skipped(keys) : `Pressed ${keys}`;
        }
        case 'picture-take': {
          const name = pictureName(node.fields.name, 'Take a picture');
          const exe = node.fields.which === 'game' ? String(node.fields.game) : '';
          if (node.fields.which === 'game' && !exe) throw new Error('"Take a picture" has no game picked yet.');
          const what = exe ? await gameLabel(exe) : 'the window in front';
          await mayLook();
          if (dry) return `Would take a picture of ${what}, called "${name}"`;
          await agentDo(
            {
              do: 'picture-take',
              name,
              ...(exe ? { exes: [exe] } : {}),
              still: node.fields.when === 'still',
              normal: node.fields.as === 'normal',
              trim: trimOf(node.fields),
            },
            `take a picture of ${what}`
          );
          pictureOf.set(name, run.blueprint);
          return `Took a picture of ${what}, called "${name}"`;
        }
        case 'picture-write': {
          const name = pictureName(node.fields.name, 'Write a picture');
          const exe = node.fields.which === 'game' ? String(node.fields.game ?? '') : '';
          if (node.fields.which === 'game' && !exe) throw new Error('"Write a picture" has no game picked yet.');
          const words = text(node, 'words', vars).slice(0, 20_000);
          const look = writtenAs(node.fields, (key) => text(node, key, vars));
          if (!words.trim() && !look.title && look.buttons.length + look.buttons2.length + look.buttons3.length + look.corner.length === 0) throw new Error('"Write a picture" has nothing to say yet.');
          const lines = words.split('\n').length;
          if (dry) return `Would write ${lines} line${lines === 1 ? '' : 's'} as the picture "${name}"`;
          await agentDo({ do: 'picture-write', name, ...(exe ? { exes: [exe] } : {}), words, ...look }, 'write a picture');
          pictureOf.set(name, run.blueprint);
          return `Wrote ${lines} line${lines === 1 ? '' : 's'} as the picture "${name}"`;
        }
        case 'find-words': {
          const into = listName(node.fields.into, 'Find words');
          const task = wordTask(node, vars, 'Find words');
          // Only a file is read, so a test does it too, and has something to go on with.
          const answer = (await agentDo({ ...task, all: node.fields.use === 'all', smallest: node.fields.order === 'up', hide: String(node.fields.hide ?? '').split(',').map((h) => h.trim()).filter(Boolean) }, 'look through a word list')) as
            | { items?: unknown; total?: unknown }
            | undefined;
          const items = cleanItems(answer?.items);
          const total = Number(answer?.total) || items.length;
          vars.found = String(total);
          return `${total} word${total === 1 ? '' : 's'} from ${task.letters}. ${keepList(into, items)}`;
        }
        case 'words-match': {
          const box = 'Words that go together';
          const { items: first } = listIn(node, box);
          const { items: second } = listIn({ ...node, fields: { ...node.fields, list: node.fields.others } }, box);
          const into = listName(node.fields.into, box);
          const files = text(node, 'files', vars).split(';').map((f) => f.trim()).filter(Boolean).slice(0, 3);
          const pairs = text(node, 'pairs', vars);
          const [path, skip] = ['path', 'skip'].map((key) => text(node, key, vars)) as [string, string];
          if (!files.length) throw new Error(`"${box}" has no word meanings yet: the full path of a file of them on your PC.`);
          if ([...files, ...(pairs ? [pairs] : [])].some((f) => localMeaningsPath(f) === null)) throw new Error("Word meanings are a .txt, .vec, .csv, .tsv or .bytes file on one of your PC's own drives, or in a Unity game's: resources.assets#its_name.");
          if ([path, skip].some((f) => f && localWordPath(f) === null)) throw new Error("A word list is a .txt, .csv, .tsv or .json file on one of your PC's own drives, by its full path.");
          vars.found = '0';
          vars.alone = first.map((i) => i.text).join(', ');
          // Nothing on one of the lists is nothing to match, and not worth reading the files for.
          if (!first.length || !second.length) return { said: `There is nothing to match: ${keepList(into, [])}`, pin: 'none' };
          const answer = (await agentDo(
            {
              do: 'find-words',
              path: path ? localWordPath(path)! : '',
              ...(skip ? { skip: localWordPath(skip)! } : {}),
              letters: known(node, 'letters', vars).replace(/\s+/g, '').slice(0, 200),
              all: false,
              least: 1,
              by: text(node, 'by', vars),
              where: '',
              has: [],
              needs: text(node, 'needs', vars).slice(0, 5000),
              smallest: false,
              most: Number(node.fields.most),
              hide: String(node.fields.hide ?? '').split(',').map((h) => h.trim()).filter(Boolean),
              match: {
                list: first.slice(0, 200).map((i) => i.text),
                others: second.map((i) => i.text),
                files: files.map((f) => localMeaningsPath(f)!),
                ...(pairs ? { pairs: localMeaningsPath(pairs)! } : {}),
                alike: text(node, 'alike', vars).trim(),
                each: Number(node.fields.each),
              },
            },
            'match words'
          )) as { items?: unknown; total?: unknown; alone?: unknown } | undefined;
          const items = cleanItems(answer?.items);
          vars.found = String(Number(answer?.total) || items.length);
          vars.alone = typeof answer?.alone === 'string' ? answer.alone.slice(0, 2000) : '';
          if (!items.length) return { said: `None of ${second.length} go with any of ${first.length}. ${keepList(into, [])}`, pin: 'none' };
          return { said: `${vars.found} pair${vars.found === '1' ? '' : 's'}. ${keepList(into, items)}`, pin: 'then' };
        }
        case 'letters-keep': {
          const into = listName(node.fields.into, 'Best letters to keep');
          const clear = node.fields.aim === 'clear';
          // How good a word is has no say in whether the letters can be used up.
          const task = { ...wordTask(node, vars, 'Best letters to keep'), ...(clear ? { by: '', clear } : {}) };
          const odds = text(node, 'odds', vars).trim();
          if (!oddsOf(odds)) throw new Error('"Best letters to keep" needs how often each letter comes like this: A 9, B 2, C 2.');
          const even = node.fields.deal === 'even';
          const keep = { odds, vowels: even ? Number(node.fields.vowels) : 0, evens: Number(node.fields.evens), fewest: Number(node.fields.fewest), most: Number(node.fields.highest) };
          const answer = (await agentDo({ ...task, all: false, smallest: false, hide: [], keep }, 'work out which letters to keep')) as { items?: unknown; now?: unknown; best?: unknown } | undefined;
          const items = cleanItems(answer?.items);
          const top = items[0];
          if (!top) return { said: clear ? `No swap of ${task.letters} leaves letters that can all be used` : 'No word in that list fits what was asked for', pin: 'none' };
          vars.keep = top.text;
          vars.swap = String(top.info?.swap ?? '');
          vars.average = String(top.info?.average ?? 0);
          vars.chance = String(top.info?.chance ?? 0);
          vars.hopes = String(top.info?.hopes ?? '');
          vars.best_word = typeof answer?.now === 'string' ? answer.now : 'nothing';
          vars.best_now = String(Number(answer?.best) || 0);
          if (clear) return { said: `Keep ${vars.keep}, swap ${vars.swap}: all of them can be used ${vars.chance}% of the time. ${keepList(into, items)}`, pin: 'then' };
          return { said: `Keep ${vars.keep}, swap ${vars.swap}: ${vars.average} on average, from ${vars.best_now} now (${vars.best_word}). ${keepList(into, items)}`, pin: 'then' };
        }
        case 'letters-use': {
          const [into, others] = [listName(node.fields.into, 'Use up the letters'), listName(node.fields.others, 'Use up the letters')];
          if (into === others) throw new Error('"Use up the letters" keeps two lists, so they need two names.');
          const task = wordTask(node, vars, 'Use up the letters');
          const answer = (await agentDo({ ...task, all: false, smallest: false, hide: String(node.fields.hide ?? '').split(',').map((h) => h.trim()).filter(Boolean), cover: true }, 'work out how to use up the letters')) as
            | { items?: unknown; total?: unknown }
            | undefined;
          const items = cleanItems(answer?.items);
          const many = Number(answer?.total) || 0;
          const words = items.slice(0, many);
          const ways = items.slice(many);
          const best = ways[0];
          if (!best || words.length === 0) return { said: `No word in that list can be made from ${task.letters}`, pin: 'none' };
          vars.words = best.text;
          vars.total = String(best.info?.by ?? 0);
          vars.left = String(best.info?.left ?? '');
          vars.left_over = String([...vars.left].length);
          keepList(others, ways);
          const said = `${vars.words}: ${vars.left ? `${vars.left} left over` : `all of ${task.letters}`}. ${keepList(into, words)}`;
          return { said, pin: vars.left ? 'some' : 'then' };
        }
        case 'picture-keep': {
          const [a, b, into] = ['a', 'b', 'into'].map((key) => pictureName(node.fields[key], 'Keep the difference')) as [string, string, string];
          if (into === a || into === b) throw new Error(`"Keep the difference" would write over "${into}": keep it under another name.`);
          vars.different = '0';
          if (dry) return `Would keep what is different in "${a}" from "${b}", as "${into}"`;
          const changed = Number(await agentDo({ do: 'picture-keep', a, b, into, add: node.fields.how !== 'fresh' }, 'compare two pictures')) || 0;
          pictureOf.set(into, run.blueprint);
          vars.different = formatNumber(changed);
          return changed === 0 ? `"${a}" is no different from "${b}"` : `Kept what is different in "${a}" from "${b}" (${vars.different}%), as "${into}"`;
        }
        case 'picture-show': {
          const name = pictureName(node.fields.name, 'Show a picture');
          if (dry) return `Would show the picture "${name}"`;
          await agentDo(
            { do: 'picture-show', name, show: String(node.fields.show), opacity: Number(node.fields.opacity), place: places.get(name) },
            'show a picture'
          );
          return `Showing the picture "${name}"`;
        }
        case 'read-text': {
          const into = listName(node.fields.into, 'Read text');
          const which = String(node.fields.which);
          const exe = which === 'game' ? String(node.fields.game ?? '') : '';
          if (which === 'game' && !exe) throw new Error('"Read text" has no game picked yet.');
          const picture = which === 'picture' ? pictureName(node.fields.picture, 'Read text') : undefined;
          const what = picture ? `the picture "${picture}"` : exe ? await gameLabel(exe) : 'the window in front';
          const also = colorsIn(text(node, 'also', vars));
          const on = node.fields.on === 'color' ? { color: String(node.fields.behind), near: Number(node.fields.near), ...(also.length ? { also } : {}) } : undefined;
          if (on && !on.color) throw new Error('"Read text" is to read only what is on one color, and has none picked yet.');
          await mayLook();
          if (dry) {
            const last = listNamed(into);
            vars.how_many = String(last?.length ?? 0);
            // What it read last stands in, so the boxes after it can be tried on something real.
            return last ? `Would read ${what}. Going by what is in "${into}" now: ${inShort(last)}` : `Would read ${what}, into "${into}"`;
          }
          const items = cleanItems(
            await agentDo(
              {
                do: 'read-text',
                ...(picture ? { picture } : exe ? { exes: [exe] } : {}),
                trim: trimOf(node.fields),
                each: String(node.fields.each),
                only: String(node.fields.only),
                scale: node.fields.each === 'letter' ? 1 : Number(node.fields.size) || 1,
                ...(on ? { on } : {}),
              },
              `read ${what}`
            )
          );
          return `Read ${what}: ${keepList(into, items)}`;
        }
        case 'list-make': {
          const into = listName(node.fields.into, 'Make a list');
          const made = listFrom(known(node, 'words', vars), node.fields.split as Split);
          const was = node.fields.how === 'add' ? (listNamed(into) ?? []) : [];
          const full = was.length + made.length > MOST_ITEMS;
          return `${keepList(into, [...was, ...made].slice(0, MOST_ITEMS))}${full ? `, which is as many as a list holds` : ''}`;
        }
        case 'list-flip': {
          const name = listName(node.fields.list, 'Put in or take out');
          const what = known(node, 'value', vars);
          if (!what) throw new Error('"Put in or take out" has nothing to put in yet.');
          const was = listNamed(name) ?? [];
          const now = flipped(was, what).slice(0, MOST_ITEMS);
          return `${now.length > was.length ? 'Put in' : 'Took out'} "${what}". ${keepList(name, now)}`;
        }
        case 'look-up': {
          const words = namesIn(known(node, 'words', vars));
          const found = lookedUp(words, text(node, 'table', vars), node.fields.missing === 'keep');
          const said = found.join(BETWEEN[String(node.fields.between)] ?? ', ');
          vars.looked_up = said;
          vars.how_many = String(found.length);
          const saveAs = variableName(node.fields.saveAs);
          if (saveAs) {
            if (dry) rehearsed.set(saveAs, said);
            else setVariable(saveAs, said);
          }
          return `${found.length} of ${words.length} in the table${said ? `: "${said.length > 120 ? `${said.slice(0, 119)}…` : said}"` : ''}${saveAs ? `, kept as {${saveAs}}` : ''}`;
        }
        case 'list-keep': {
          const { name, items } = listIn(node, 'Filter a list');
          const part = node.fields.part as ItemPart;
          const value = part === 'color' || part === 'behind' ? String(node.fields.colorIs) : text(node, 'value', vars);
          const wordy = part === 'text' || part === 'says';
          const test = String(wordy ? node.fields.textTest : node.fields.numberTest);
          const detail = detailIn(node, part, 'Filter a list');
          if (wordy && !value && !ALONE_TESTS.includes(test)) throw new Error('"Filter a list" has no text to look for yet.');
          const left = keepSome(items, { part, test, value, from: Number(node.fields.from), to: Number(node.fields.to), not: node.fields.not === 'drop', detail });
          const into = String(node.fields.into ?? '').trim() ? listName(node.fields.into, 'Filter a list') : name;
          return `Kept ${left.length} of ${items.length}. ${keepList(into, left)}`;
        }
        case 'list-sort': {
          const { name, items } = listIn(node, 'Sort a list');
          const order = String(node.fields.order);
          let out = order === 'same' ? items : inOrder(items, order as Order, node.fields.part as ItemPart, undefined, order === 'up' || order === 'down' ? detailIn(node, node.fields.part as ItemPart, 'Sort a list') : undefined);
          if (node.fields.repeats === 'drop') out = eachOnce(out);
          const most = Number(node.fields.most);
          if (most > 0) out = out.slice(0, most);
          const into = String(node.fields.into ?? '').trim() ? listName(node.fields.into, 'Sort a list') : name;
          return keepList(into, out);
        }
        case 'list-get': {
          const { name, items } = listIn(node, 'Get one from a list');
          const item = oneOf(items, node.fields.which as Which, Number(node.fields.number));
          if (!item) return { said: `"${name}" has ${items.length === 0 ? 'nothing in it' : `only ${items.length}`}`, pin: 'none' };
          setItem(vars, item);
          return { said: `Got "${item.text}" from "${name}"`, pin: 'then' };
        }
        case 'list-words': {
          const { items } = listIn(node, 'List to words');
          const each = String(node.fields.each || '{item}');
          // A detail this one does not have is nothing, and not its own name.
          const words = joined(items, String(node.fields.between), (item, at) => fill(each, { ...Object.fromEntries(variables), ...Object.fromEntries(rehearsed), ...vars, ...wordsOf(item), count: String(at + 1) } as Record<string, string>).replace(/\{item_\w+\}/g, '')).slice(0, 20_000);
          vars.list = words;
          vars.how_many = String(items.length);
          const saveAs = variableName(node.fields.saveAs);
          if (saveAs) {
            if (dry) rehearsed.set(saveAs, words);
            else setVariable(saveAs, words);
          }
          return `${words ? `"${words.length > 120 ? `${words.slice(0, 119)}…` : words}"` : 'Nothing in it'}${saveAs ? `, kept as {${saveAs}}` : ''}`;
        }
        case 'picture-forget': {
          const name = String(node.fields.name ?? '').trim() ? pictureName(node.fields.name, 'Forget a picture') : '';
          const what = name ? `the picture "${name}"` : 'every picture';
          if (dry) return `Would forget ${what}`;
          await agentDo({ do: 'picture-forget', name }, 'forget a picture');
          if (name) pictureOf.delete(name);
          else pictureOf.clear();
          return `Forgot ${what}`;
        }
        case 'open-url': {
          const url = text(node, 'url', vars);
          // Only http and https: anything else hands the shell a `file:` path or
          // somebody's protocol handler. The agent checks again.
          if (!isOpenableUrl(url)) throw new Error(`"${url || 'nothing'}" is not an http or https address.`);
          if (dry) return `Would open ${url}`;
          await agentDo({ do: 'url', url }, `open ${url}`);
          return `Opened ${url}`;
        }
        case 'media': {
          const action = String(node.fields.action);
          const label = MEDIA_OPTIONS.find((o) => o.id === action)?.label ?? action;
          if (dry) return `Would press ${label}`;
          // Whether anything is playing is the agent's to say: only it can see
          // the output meter, and it refuses when nothing is.
          await agentDo({ do: 'media', action }, `press ${label}`);
          return label;
        }
        case 'launch-game': {
          const exe = String(node.fields.game);
          if (!exe) throw new Error('Pick a game for "Start a game".');
          const [row] = await db.select().from(games).where(eq(games.exe, exe));
          // Three failures, told apart, because they have three different fixes.
          if (!row) throw new Error(`${exe} is not on the games list.`);
          const target = row.launchUrl && isLaunchUrl(row.launchUrl) ? { url: row.launchUrl } : row.launchPath ? { path: row.launchPath } : null;
          if (!target) throw new Error(`Not sure how to start ${row.label} yet: run it once and the PC will know.`);
          if (dry) return `Would start ${row.label}`;
          await agentDo({ do: 'launch', name: row.label, ...target }, `start ${row.label}`);
          return `Started ${row.label}`;
        }
        case 'play-music': {
          const what = String(node.fields.what);
          const label = what === 'stop' ? 'Stopped adding songs' : what === 'random' ? 'Playing random music' : 'Playing shuffled music';
          if (dry) return `Would: ${label.toLowerCase()}`;
          const done =
            what === 'stop'
              ? await musicRequest('/api/integrations/spotify/shuffle/stop', {})
              : await musicRequest('/api/integrations/spotify/shuffle', { mode: 'play', order: what === 'random' ? 'random' : 'shuffle' });
          if (!done.ok) throw new Error(done.why);
          return label;
        }
        case 'set-switch': {
          const name = switchName(node);
          if (!name) throw new Error('"Flip a switch" has no switch named yet.');
          const was = switches.get(name) ?? false;
          const to = node.fields.to === 'on' ? true : node.fields.to === 'off' ? false : !was;
          vars.switch = to ? 'on' : 'off';
          if (dry) return `Would turn "${name}" ${vars.switch}`;
          switches.set(name, to);
          changes.emitChange(SCOPE);
          if (was !== to) switchChanged(name, to);
          return `Turned "${name}" ${vars.switch}`;
        }
        case 'new-note': {
          const body = text(node, 'text', vars);
          if (!body || /^\{said\}$/.test(body)) throw new Error('Nothing to write down.');
          if (dry) return `Would note: ${body}`;
          // Through `saveNote`, so it is titled, tagged and linkable like any note.
          await saveNote({ body });
          changes.emitChange('notes');
          return `Noted: ${body}`;
        }
      }
      throw new Error(`Nothing knows how to do "${spec.label}".`);
    },
  };
}

/**
 * Keep a run in the log and tell the screen, at most once a second: a hotkey
 * on the left mouse button is a run per click, and a file written and every
 * open screen refetching per click is the cost a macro must not have.
 */
let logTimer: NodeJS.Timeout | null = null;

function record(run: Run): void {
  const at = runs.findIndex((r) => r.id === run.id);
  if (at === -1) runs.push(run);
  else runs[at] = run;
  runs = runs.slice(-100);
  if (logTimer) return;
  logTimer = setTimeout(flushLog, 1000);
  logTimer.unref?.();
}

function flushLog(): void {
  if (logTimer) clearTimeout(logTimer);
  logTimer = null;
  try {
    writeRuns(runs);
  } catch (error) {
    console.warn('[blueprints] could not write the run log:', (error as Error).message);
  }
  changes.emitChange(SCOPE);
}

/**
 * Recent real runs of one blueprint, for the runaway guard. Runs started by a
 * hotkey are not counted: a person pressing a key twenty times in ten minutes
 * is using a macro, not a blueprint starting itself.
 */
function recentRuns(id: string, now: number): number {
  return runs.filter((r) => r.blueprint === id && !r.dry && !r.hand && now - r.at < RUN_WINDOW_MS).length;
}

async function start(
  bp: Blueprint,
  from: string,
  vars: Record<string, string>,
  dry: boolean,
  depth = 0,
  hand = false,
  /** Written in the run log. Not for a voice test, which is asked per phrase typed. */
  log = true
): Promise<Run> {
  const run: Run = { id: newId(), blueprint: bp.id, at: Date.now(), from, dry, steps: [], ...(hand ? { hand } : {}) };
  const filled = { time: clock(), ...vars };
  const abort = new AbortController();
  if (!dry) active.set(run.id, { blueprint: bp.id, from, abort });
  try {
    // The walk writes into `run.steps` as it goes, so a run recorded while it
    // waits shows how far it got.
    await context.run({ depth, blueprint: bp.id, hand }, () =>
      walk(bp.graph, from, { ...effectsFor(run, filled, abort.signal), halt: () => abort.abort(new RunStopped('The run ended.')) }, run.steps, filled)
    );
  } finally {
    active.delete(run.id);
    run.waiting = false;
  }
  if (log) record(run);
  return run;
}

/**
 * Ask the Music feature, over HTTP to this same server: integrations is
 * another package and may not be imported. Loopback with no forwarding
 * headers is what local trust lets through, and a 404 is that package being
 * switched off or gone. The voice package did exactly this before its
 * commands became blueprints.
 */
async function musicRequest(path: string, body: unknown): Promise<{ ok: true } | { ok: false; why: string }> {
  try {
    const response = await fetch(`http://127.0.0.1:${config.PORT}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (response.status === 404) return { ok: false, why: "Music isn't installed" };
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      return { ok: false, why: data.error ?? `Music answered ${response.status}` };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, why: error instanceof Error ? error.message : 'Music did not answer' };
  }
}

/* ---- Spoken commands, for voice ------------------------------------- */

/*
 * Voice matches a sentence against these and asks for the one it chose to be
 * run, through core's spoken port: voice and blueprints may not import each
 * other. One per "When I say" box. Voice keeps what is about hearing (the
 * matching, chains, "did you mean", the follow-up window); a blueprint keeps
 * what is about doing.
 */
function spokenList(): SpokenCommand[] {
  const out: SpokenCommand[] = [];
  for (const bp of list) {
    const words = JSON.stringify(bp.graph.nodes.filter((n) => specOf(n.type)?.kind === 'action').map((n) => n.fields));
    const habits = [...new Set(bp.graph.nodes.filter((n) => n.type === 'tick-habit' && n.fields.habit).map((n) => String(n.fields.habit)))];
    for (const node of bp.graph.nodes) {
      if (node.type !== 'on-voice') continue;
      out.push({
        id: `${bp.id}:${node.id}`,
        phrases: phrasesOf(node.fields),
        label: bp.name,
        allowFollowUp: node.fields.keep !== 'no',
        // A box that writes down what was said after the phrase must have all of
        // it, so voice never splits it as one half of "this and that".
        takesRest: words.includes('{said}'),
        enabled: bp.enabled && !bp.stopped,
        habits,
        edit: { screen: 'blueprints', focus: bp.id },
      });
    }
  }
  return out;
}

/** What a run did, in one line for the popup: its Do boxes, or why it stopped. */
function summarise(run: Run, name: string): { ok: boolean; say: string } {
  const last = run.steps.at(-1);
  if (last && (last.result === 'failed' || last.result === 'stopped')) return { ok: false, say: last.said };
  const done = run.steps.filter((s) => s.result === 'done' && s.pin === 'then').map((s) => s.said);
  if (done.length) return { ok: true, say: done.join(' · ') };
  const answer = [...run.steps].reverse().find((s) => s.result === 'yes' || s.result === 'no');
  return { ok: true, say: answer ? `${name}: ${answer.said}, so nothing to do` : `${name} has nothing after "I say" yet` };
}

/**
 * Longer than any ordinary run and short enough for a popup. A run still going
 * past it (a Wait, a Repeat) carries on, and voice is told it started.
 */
const SPOKEN_WAIT_MS = 4000;

async function runSpoken(id: string, heard: SpokenHeard, dry = false): Promise<{ ok: boolean; say: string }> {
  const [bpId, nodeId] = id.split(':');
  const bp = list.find((b) => b.id === bpId);
  if (!bp || !bp.graph.nodes.some((n) => n.id === nodeId && n.type === 'on-voice')) {
    return { ok: false, say: 'That voice command is not there any more' };
  }
  if (!dry && (!bp.enabled || bp.stopped)) return { ok: false, say: `${bp.name} is switched off` };
  const vars = { said: heard.rest, amount: String(heard.amount) };
  // A person said it, so the runaway guard does not count it; and a test from
  // the Voice screen's "Try a phrase" is not written in the run log, or every
  // phrase tried would be a run of somebody's blueprint.
  const running = start(bp, nodeId!, vars, dry, 0, true, !dry);
  const settled = await Promise.race([running, new Promise<null>((resolve) => setTimeout(() => resolve(null), SPOKEN_WAIT_MS).unref?.())]);
  if (!settled) return { ok: true, say: `${bp.name}: started, and still going` };
  return summarise(settled, bp.name);
}

/** Which keys a hotkey box answers to, by how it listens. */
function hotkeyOf(node: GraphNode, watched: boolean): string {
  const watching = node.fields.listen === 'watch';
  return watching === watched ? String(watching ? node.fields.watch : node.fields.keys) : '';
}

/** A watched key let go: stop what it started, where its box says letting go does. */
function hotkeyReleased(keys: string): void {
  for (const bp of list) {
    for (const node of bp.graph.nodes) {
      if (node.type === 'on-hotkey' && node.fields.release === 'stop' && hotkeyOf(node, true) === keys) {
        stopRuns(bp.id, `Stopped: ${keys} was let go.`, node.id);
      }
    }
  }
}

/** A hotkey the agent heard: start, stop or restart what listens for it. */
function hotkeyPressed(keys: string, watched = false, front: string | null = null): void {
  // The blueprint's own press of these keys, coming back.
  if (Date.now() - (lastPressed.get(keys) ?? 0) < ECHO_MS) return;
  for (const bp of list) {
    if (!bp.enabled || bp.stopped) continue;
    for (const node of bp.graph.nodes) {
      if (node.type !== 'on-hotkey' || hotkeyOf(node, watched) !== keys) continue;
      // A watched press was checked against the window in front by the agent at
      // that moment, which is fresher than the heartbeat `listening` reads.
      if (!watched && (!listening(node) || !pressCounts(node, front))) continue;
      const going = [...active.values()].some((r) => r.blueprint === bp.id && r.from === node.id && !r.abort.signal.aborted);
      const again = String(node.fields.again);
      if (going && again === 'ignore') continue;
      if (going && again === 'stop') {
        stopRuns(bp.id, `Stopped: ${keys} was pressed again.`, node.id);
        continue;
      }
      if (going && again === 'restart') stopRuns(bp.id, `Started again: ${keys} was pressed again.`, node.id);
      setImmediate(() => {
        void start(bp, node.id, {}, false, 0, true).catch((error) =>
          console.warn(`[blueprints] ${bp.name} failed:`, (error as Error).message)
        );
      });
    }
  }
}

/** A button on a picture was pressed: start what listens for it, over again if it was still going. Says how many did. */
function buttonPressed(name: string, number: number, button: string, row: ButtonRow, right: boolean): number {
  let started = 0;
  for (const bp of list) {
    if (!bp.enabled || bp.stopped) continue;
    for (const node of bp.graph.nodes) {
      if (node.type !== 'on-picture-button' || pictureNamed(node) !== name) continue;
      const from = String(node.fields.row ?? 'any');
      if (from !== 'any' && from !== row) continue;
      const mouse = String(node.fields.mouse ?? 'left');
      if (mouse !== 'either' && (mouse === 'right') !== right) continue;
      const want = String(node.fields.button ?? '').trim().toLowerCase();
      if (want && want !== button.toLowerCase()) continue;
      started += 1;
      stopRuns(bp.id, `Started again: "${button}" was pressed.`, node.id);
      setImmediate(() => {
        void start(bp, node.id, { button, button_number: String(number) }, false, 0, true).catch((error) =>
          console.warn(`[blueprints] ${bp.name} failed:`, (error as Error).message)
        );
      });
    }
  }
  return started;
}

/**
 * A switch changed: end what "A switch turns on" started where its box says
 * turning off does, then start what listens for this change. Only on a real
 * change, so turning on a switch already on starts nothing a second time.
 */
function switchChanged(name: string, on: boolean): void {
  if (!on) {
    for (const bp of list) {
      for (const node of bp.graph.nodes) {
        if (node.type === 'on-switch' && switchName(node) === name && String(node.fields.to ?? 'on') === 'on' && node.fields.off !== 'keep') {
          stopRuns(bp.id, `Stopped: "${name}" was turned off.`, node.id);
        }
      }
    }
  }
  const now = on ? 'on' : 'off';
  fire('on-switch', (n) => switchName(n) === name && (n.fields.to === 'either' || String(n.fields.to ?? 'on') === now), { switch: now }, true);
}

/**
 * An event happened: start every switched-on blueprint with a box that matches.
 * `own` lets a blueprint's own Do box start it: a switch is how one half of a
 * blueprint (the hotkey) talks to the other (the loop), and the depth limit
 * still bounds a switch box that flips its own switch.
 */
function fire(type: string, matches: (node: GraphNode) => boolean, vars: Record<string, string>, own = false): void {
  const parent = context.getStore();
  const depth = parent ? parent.depth + 1 : 0;
  if (depth > MAX_DEPTH) return;
  const now = Date.now();
  for (const bp of list) {
    if (!bp.enabled || bp.stopped) continue;
    // A blueprint's own action does not start that same blueprint again.
    if (parent?.blueprint === bp.id && !own) continue;
    for (const node of bp.graph.nodes) {
      if (node.type !== type || !matches(node)) continue;
      if (recentRuns(bp.id, now) >= RUNS_PER_WINDOW) {
        bp.stopped = `Switched itself off: it ran ${RUNS_PER_WINDOW} times in ten minutes. Check it is not starting itself, then switch it back on.`;
        try {
          save();
        } catch {
          /* the store is refusing writes; the in-memory stop still holds */
        }
        changes.emitChange(SCOPE);
        break;
      }
      // Handed off: a listener must not hold up the request that said it.
      setImmediate(() => {
        // Set off by a hotkey or Run, it is a person's doing, so the runaway guard does not count it.
        void start(bp, node.id, vars, false, depth, parent?.hand ?? false).catch((error) =>
          console.warn(`[blueprints] ${bp.name} failed:`, (error as Error).message)
        );
      });
    }
  }
}

function listen(): Array<() => void> {
  const contains = (node: GraphNode, title: string) => {
    const want = String(node.fields.contains ?? '').trim().toLowerCase();
    return !want || title.toLowerCase().includes(want);
  };
  // "Notice what I'm doing" switched off while there are pictures, or lists of
  // what a window said: let go of them now. Not from `attention`, which is said only when something moved.
  const settingsChanged = (event: { scope: string }) => {
    if ((pictureOf.size === 0 && lists.size === 0) || (event.scope !== 'settings' && event.scope !== 'all')) return;
    void mayLook().catch(() => {
      forgetPictures();
      forgetReadLists();
    });
  };
  changes.on('change', settingsChanged);
  return [
    () => void changes.off('change', settingsChanged),
    happenings.hear('attention', (a: Happenings['attention']) => {
      // Kept before it is replaced: going straight from one game to another is a start too.
      const wasPlaying = attention?.state === 'in-game' ? attention.game : null;
      const heard = hotkeyVersion();
      const was = statusKey();
      attention = { state: a.state, away: a.away, game: a.game, games: a.games ?? [] };
      // A game opening or closing moves a blueprint between on and idle: say so.
      if (statusKey() !== was) changes.emitChange(SCOPE);
      // A hotkey for one game starts or stops being listened for: tell the agent now.
      if (hotkeyVersion() !== heard) wakeAgent();
      const stop = a.stoppingPoint;
      const started = a.state === 'in-game' && (a.previous !== 'in-game' || a.game !== wasPlaying);
      if (stop || started) {
        // The name is a lookup, so these two fire a moment after the rest.
        void (a.game ? gameLabel(a.game) : Promise.resolve(''))
          .catch(() => gameName(a.game ?? ''))
          .then((game) => {
            if (stop) fire('on-stop', (n) => n.fields.quality === 'any' || stop.quality === 'prime', { game });
            if (started) {
              const exe = a.game?.toLowerCase() ?? '';
              fire('on-game-start', (n) => !n.fields.game || n.fields.game === exe, { game });
            }
          });
      }
      if (a.away && a.previousAway === false) fire('on-away', () => true, {});
      if (!a.away && a.previousAway === true) fire('on-back', () => true, {});
    }),
    happenings.hear('habit-done', (h) => fire('on-habit', (n) => !n.fields.habit || n.fields.habit === h.habitId, { habit: h.name })),
    happenings.hear('task-done', (t) => fire('on-task-done', (n) => contains(n, t.title), { task: t.title })),
    happenings.hear('task-added', (t) => fire('on-task-added', (n) => contains(n, t.title), { task: t.title })),
  ];
}

/* ---- Timed boxes ---------------------------------------------------- */

/*
 * *At a time of day* and *Every so often* share one timeout: to whichever is
 * next due, re-armed after every change and at least every six hours, and
 * nothing at all with neither box switched on. The arithmetic is
 * `web/schedule.ts`, the same the screen shows under the box.
 */
let timer: NodeJS.Timeout | null = null;
let armedAt = Date.now();
const LONGEST_SLEEP = 6 * 60 * MINUTE;
const TIMED = new Set(['on-time', 'on-every']);

/**
 * When each blueprint's count began, for *Every so often* counted from the
 * start: the app starting, or the blueprint being switched on or its timed
 * boxes changed. Moving a box about does not restart it.
 */
const bases = new Map<string, number>();
const bootAt = Date.now();

function baseOf(bp: Blueprint): number {
  return bases.get(bp.id) ?? bootAt;
}

/** A graph without where its boxes sit: what it does, for telling a change from a tidy-up. */
function behaviour(graph: Blueprint['graph']): string {
  return JSON.stringify({
    nodes: graph.nodes.map(({ x: _x, y: _y, color: _color, folded: _folded, ...rest }) => rest),
    wires: graph.wires.map(({ id: _id, ...rest }) => rest),
  });
}

/** What the timed boxes of a graph say, so a change to anything else is not one. */
function timing(bp: Blueprint): string {
  return JSON.stringify(bp.graph.nodes.filter((n) => TIMED.has(n.type)).map((n) => [n.id, n.type, n.fields]));
}

/** A count starts: note when, and run what was asked to run straight away. */
function startCount(bp: Blueprint, at = Date.now()): void {
  bases.set(bp.id, at);
  if (!bp.enabled || bp.stopped) return;
  for (const node of bp.graph.nodes) {
    if (node.type === 'on-every' && node.fields.from === 'start' && node.fields.first === 'now') {
      fire('on-every', (n) => n.id === node.id, { time: clock() });
    }
  }
}

function arm(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  armedAt = Date.now();
  let soonest: number | null = null;
  for (const bp of list) {
    if (!bp.enabled || bp.stopped) continue;
    for (const node of bp.graph.nodes) {
      if (!TIMED.has(node.type)) continue;
      const due = nextDue(node.type, node.fields, armedAt, baseOf(bp));
      if (due !== null && (soonest === null || due < soonest)) soonest = due;
    }
  }
  if (soonest === null) return;
  timer = setTimeout(tick, Math.min(Math.max(soonest - Date.now(), 1000), LONGEST_SLEEP));
  timer.unref?.();
}

function tick(): void {
  const now = Date.now();
  const since = armedAt;
  for (const bp of list) {
    if (!bp.enabled || bp.stopped) continue;
    for (const node of bp.graph.nodes) {
      if (!TIMED.has(node.type)) continue;
      const due = lastDue(node.type, node.fields, now, baseOf(bp));
      // Come round since the last look, and not so long ago that the PC was
      // plainly asleep through it. Only the latest counts: what was missed
      // while asleep is not made up in a burst.
      if (due !== null && due > since && now - due < LATE_MS) {
        fire(node.type, (n) => n.id === node.id, { time: clock(new Date(due)) });
      }
    }
  }
  arm();
}

/* ---- Routes --------------------------------------------------------- */

/** A new blueprint from a template. Off: it does things, and should start because you said so. */
function newBlueprint(templateId: unknown, name: unknown): Blueprint {
  const template = TEMPLATES.find((t) => t.id === templateId) ?? TEMPLATES[0]!;
  const now = Date.now();
  const bp: Blueprint = {
    id: newId(),
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : template.name === 'Empty' ? 'New blueprint' : template.name,
    enabled: false,
    graph: template.graph(),
    stopped: null,
    createdAt: now,
    updatedAt: now,
  };
  bases.set(bp.id, now);
  return bp;
}

/** What a test fills the `{words}` with, since nothing happened to give them. */
async function sampleVars(bp: Blueprint, from: string): Promise<Record<string, string>> {
  const node = bp.graph.nodes.find((n) => n.id === from);
  return {
    game: attention?.game ? await gameLabel(attention.game) : 'a game',
    habit: 'a habit',
    task: 'a task',
    count: '1',
    ...(node?.type === 'on-time' ? { time: String(node.fields.at) } : {}),
    ...(node?.type === 'on-every' ? { time: clock() } : {}),
    ...(node?.type === 'on-picture-button' ? { button: String(node.fields.button || 'a button'), button_number: '1' } : {}),
  };
}

function present() {
  return {
    blueprints: list,
    folders,
    runs: runs.slice(-60),
    /** Runs still going: in a Wait or a Repeat. */
    waiting: [...active.keys()].filter((id) => runs.some((r) => r.id === id)),
    templates: TEMPLATES.map(({ id, name, blurb }) => ({ id, name, blurb })),
    error: loadError,
    /** What "Am I…" would see now, so the screen can say it. */
    attention,
    /** Whether the agent is there to hear hotkeys and press keys, and what it could not register. */
    agent: { around: agentAround(), problems: agentProblems },
    /** Switches that are on, so the screen can say so: a script's GUI showed "ON". */
    switchesOn: [...switches].filter(([, on]) => on).map(([name]) => name).sort(),
    /** Every variable and what it holds, for the side column and the maths boxes' previews. */
    variables: Object.fromEntries([...variables].sort(([a], [b]) => a.localeCompare(b))),
    /** Every list, how many are in it, and the first of them to look at. */
    lists: [...lists].map(([name, items]) => ({ name, count: items.length, first: items.slice(0, LIST_SHOWN).map(({ info: _info, width: _w, height: _h, ...seen }) => seen) })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export async function routes(app: FastifyInstance): Promise<void> {
  load();
  void readVoiceFacts().catch(() => undefined);
  // Voice's own commands from before they were blueprints, made into one each,
  // once. A store that cannot be read is left alone, as everything else is.
  if (!loadError) {
    try {
      const { made, commit } = await convertVoiceCommands();
      if (made.length) {
        list.push(...made);
        save();
        console.log(`[blueprints] made ${made.length} voice command${made.length === 1 ? '' : 's'} into blueprints`);
      }
      commit();
    } catch (error) {
      console.warn('[blueprints] could not convert the voice commands:', (error as Error).message);
    }
  }
  provideSpokenCommands({
    list: spokenList,
    run: runSpoken,
    async create(preset) {
      const bp = newBlueprint('voice', preset?.name ? `Say: ${preset.name}` : 'New voice command');
      // From a habit's editor: "When I say" already leads to ticking it, as
      // many as was said, so what is left is the phrases.
      if (preset?.habit) {
        const say = bp.graph.nodes[0]!;
        const tick = { id: newId(), type: 'tick-habit', x: say.x + 280, y: say.y, fields: { habit: preset.habit, howMany: 'said', amount: 1 } };
        bp.graph = cleanGraph({ nodes: [...bp.graph.nodes, tick], wires: [{ id: newId(), from: say.id, pin: 'then', to: tick.id }] });
      }
      list.push(bp);
      save();
      spokenChanged();
      changes.emitChange(SCOPE);
      return { edit: { screen: 'blueprints', focus: bp.id } };
    },
  });
  const unlisten = listen();
  // The app starting is where a count "from the start" begins.
  for (const bp of list) startCount(bp, bootAt);
  arm();
  app.addHook('onClose', async () => {
    unlisten.forEach((off) => off());
    if (timer) clearTimeout(timer);
    for (const [, run] of active) run.abort.abort('Stopped: the app closed.');
    if (logTimer) flushLog();
    if (variablesTimer) flushVariables();
    wakeAgent();
  });

  /*
   * The agent's three routes say nothing to the change stream by themselves:
   * the long poll ends every twenty seconds and a watched key is a request per
   * click, and announcing either reloaded every open screen, the phone's
   * included, on that timer (found in the log as the reader's chapter list
   * refetched every 20s while reading). They announce under SCOPE when
   * something others should see did change: the agent coming back, its
   * problems, a run.
   */
  const QUIET = { config: { announce: false } };

  /** A question on the PC answered, or given up on (null), from the agent's popup. */
  app.post('/api/blueprints/answer', QUIET, async (request, reply) => {
    if (!agentSide(request)) return reply.code(403).send({ error: 'Only the agent says this.' });
    const body = (request.body ?? {}) as { ask?: unknown; answer?: unknown };
    agentSeenAt = Date.now();
    const at = jobs.findIndex((j) => j.task.do === 'ask' && j.task.ask === body.ask);
    if (at === -1) return { ok: false };
    const [job] = jobs.splice(at, 1);
    job!.done(undefined, typeof body.answer === 'string' ? body.answer.slice(0, 500) : null);
    return { ok: true };
  });

  /**
   * "Show it on my PC" on a "Show a picture" box: its box put up, so it can be
   * placed before there is anything to show in it. The shape is the picture's,
   * so it is worked back to the box that takes it.
   */
  app.post('/api/blueprints/picture-box', QUIET, async (request, reply) => {
    const body = (request.body ?? {}) as { name?: unknown; on?: unknown; opacity?: unknown };
    const on = body.on === true;
    try {
      const name = pictureName(body.name, 'Show a picture');
      if (name.includes('{')) throw new Error('This name is filled in as the blueprint runs, so there is no one box to place yet.');
      const take = takenBy(list.flatMap((b) => b.graph.nodes), name);
      const written = take?.type === 'picture-write';
      const game = take?.fields.which === 'game' ? String(take.fields.game ?? '') : '';
      // Not to look at anything: the box is placed by the main screen instead.
      const look = (await getSettings()).noticeActivity;
      const over = await agentDo(
        {
          do: 'picture-box',
          name,
          on,
          opacity: Math.min(100, Math.max(10, Number(body.opacity) || 75)),
          place: places.get(name),
          ...(game && look ? { exes: [game] } : {}),
          // One of words is shown as words, so the box is the shape it will be.
          ...(written ? { write: { words: ['# Your words go here', ...Array.from({ length: 10 }, (_, i) => `Line ${i + 1} | and what goes beside it`)].join('\n'), ...writtenAs(take.fields, (key) => String(take.fields[key] ?? '')) } } : {}),
          trim: take ? trimOf(take.fields) : { left: 0, right: 0, top: 0, bottom: 0 },
        },
        'show the box'
      );
      // Nobody's, but let go of with the rest when "Notice what I'm doing" goes off.
      if (on && !pictureOf.has(name)) pictureOf.set(name, '');
      return { ok: true, byGame: over === true };
    } catch (error) {
      return reply.code(409).send({ error: (error as Error).message });
    }
  });

  /**
   * "Draw it on my PC" under a box's "part of it": a sheet over the window it
   * looks at, to drag out the part. Waits for the drawing, and answers with
   * what to leave out, or `drawn: null` if it was given up. `stop` takes a
   * sheet that is up away again.
   */
  app.post('/api/blueprints/draw-area', QUIET, async (request, reply) => {
    const body = (request.body ?? {}) as { which?: unknown; game?: unknown; picture?: unknown; trim?: unknown; stop?: unknown };
    try {
      if (body.stop === true) {
        await agentDo({ do: 'draw-stop' }, 'take the sheet away');
        return { ok: true };
      }
      await mayLook();
      const which = String(body.which ?? 'front');
      const game = which === 'game' ? String(body.game ?? '').trim() : '';
      if (which === 'game' && !game) throw new Error('Pick the game first, so the sheet goes over its window.');
      const picture = which === 'picture' ? pictureName(body.picture, 'Read text') : undefined;
      const given = (body.trim ?? {}) as Record<string, unknown>;
      const trim = trimOf({ area: 'part', left: Number(given.left) || 0, right: Number(given.right) || 0, top: Number(given.top) || 0, bottom: Number(given.bottom) || 0 });
      const answer = await agentDo({ do: 'draw-area', ...(picture ? { picture } : game ? { exes: [game] } : {}), trim }, 'put up a sheet to draw on');
      const drawn = answer && typeof answer === 'object' ? (answer as { trim?: Record<string, unknown>; byWindow?: unknown }) : null;
      if (!drawn?.trim) return { drawn: null };
      const side = (key: string) => Math.round(Math.min(95, Math.max(0, Number(drawn.trim![key]) || 0)) * 10) / 10;
      return { drawn: { trim: { left: side('left'), right: side('right'), top: side('top'), bottom: side('bottom') }, byWindow: drawn.byWindow === true } };
    } catch (error) {
      return reply.code(409).send({ error: (error as Error).message });
    }
  });

  /** A picture's box was dragged somewhere. */
  app.post('/api/blueprints/picture-place', QUIET, async (request, reply) => {
    if (!agentSide(request)) return reply.code(403).send({ error: 'Only the agent says this.' });
    const body = (request.body ?? {}) as { name?: unknown; place?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim().toLowerCase().slice(0, 40) : '';
    const place = placeOf(body.place);
    if (!name || !place) return reply.code(400).send({ error: 'Not a place for a box.' });
    places.delete(name);
    places.set(name, place);
    writePlaces(places);
    return { ok: true };
  });

  /** What a window said, or why it could not be read. Its own route, as an answer's is: the next ask may sit for twenty seconds. */
  app.post('/api/blueprints/read', { ...QUIET, bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
    if (!agentSide(request)) return reply.code(403).send({ error: 'Only the agent says this.' });
    const body = (request.body ?? {}) as { id?: unknown; items?: unknown; total?: unknown; now?: unknown; best?: unknown; alone?: unknown; error?: unknown };
    agentSeenAt = Date.now();
    const at = jobs.findIndex((j) => (j.task.do === 'read-text' || j.task.do === 'find-words' || j.task.do === 'draw-area') && j.id === body.id);
    if (at === -1) return { ok: false };
    const [job] = jobs.splice(at, 1);
    job!.done(typeof body.error === 'string' && body.error ? body.error.slice(0, 300) : undefined, job!.task.do === 'find-words' ? { items: body.items, total: body.total, now: body.now, best: body.best, alone: body.alone } : job!.task.do === 'draw-area' ? (body as { drawn?: unknown }).drawn : body.items);
    return { ok: true };
  });

  /** Forget a list, from the side column. */
  app.delete('/api/blueprints/lists/:name', async (request, reply) => {
    const name = String((request.params as { name: string }).name).trim().toLowerCase();
    if (!lists.delete(name)) return reply.code(404).send({ error: 'There is no such list.' });
    changes.emitChange(SCOPE);
    return reply.code(204).send();
  });

  /** Forget a variable, from the side column. */
  app.delete('/api/blueprints/variables/:name', async (request, reply) => {
    const name = variableName((request.params as { name: string }).name);
    if (!name || !variables.has(name)) return reply.code(404).send({ error: 'There is no such variable.' });
    setVariable(name, null);
    flushVariables();
    return reply.code(204).send();
  });

  /**
   * The agent's half: what to listen for and what to press, held open until
   * there is something to say, and answered with what it has done since.
   */
  app.post('/api/blueprints/agent', QUIET, async (request, reply) => {
    if (!agentSide(request)) return reply.code(403).send({ error: 'Only the agent asks this.' });
    const body = (request.body ?? {}) as { version?: unknown; waitMs?: unknown; problems?: unknown; done?: unknown };
    const wasAround = agentAround();
    agentSeenAt = Date.now();
    // The app on the PC coming back moves hotkey blueprints from idle to on.
    if (!wasAround) changes.emitChange(SCOPE);
    for (const d of Array.isArray(body.done) ? body.done : []) {
      const done = d as { id?: unknown; error?: unknown; value?: unknown };
      const at = jobs.findIndex((j) => j.id === done.id);
      if (at === -1) continue;
      const [job] = jobs.splice(at, 1);
      // Only a yes or no (a held key) or a number (a sound file's length) comes back this way; an answer typed has its own route.
      const value = typeof done.value === 'boolean' || (typeof done.value === 'number' && Number.isFinite(done.value)) ? done.value : undefined;
      job!.done(typeof done.error === 'string' && done.error ? done.error : undefined, value);
    }
    if (Array.isArray(body.problems)) {
      const problems = body.problems.slice(0, 20).map((p) => String(p).slice(0, 200));
      if (JSON.stringify(problems) !== JSON.stringify(agentProblems)) {
        agentProblems = problems;
        changes.emitChange(SCOPE);
      }
    }
    const waitMs = Math.min(Number(body.waitMs) || 0, 25_000);
    if (waitMs > 0 && body.version === hotkeyVersion() && !jobs.some((j) => !j.sent)) {
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timeout);
          parked.delete(done);
          resolve();
        };
        const timeout = setTimeout(done, waitMs);
        timeout.unref?.();
        parked.add(done);
      });
    }
    agentSeenAt = Date.now();
    const sending = jobs.filter((j) => !j.sent);
    for (const job of sending) {
      job.sent = true;
      // Marked now as well as when it is done: the hotkey this press sets off
      // can arrive before the agent's next ask says it pressed it.
      const until = Date.now() + (job.task.do === 'keys' ? job.task.hold : job.task.do === 'timeline' ? job.task.totalMs : 0);
      for (const keys of pressedBy(job.task)) lastPressed.set(keys, until);
    }
    return {
      version: hotkeyVersion(),
      hotkeys: hotkeyList(),
      watch: watchList(),
      tasks: sending.map(({ id, task }) => ({ id, ...task })),
    };
  });

  /** A hotkey the agent heard. */
  app.post('/api/blueprints/hotkey', QUIET, async (request, reply) => {
    if (!agentSide(request)) return reply.code(403).send({ error: 'Only the agent says this.' });
    const body = (request.body ?? {}) as { keys?: unknown; watched?: unknown; up?: unknown; front?: unknown };
    const watched = body.watched === true;
    // A watched key may be bare or a mouse button; a registered one has a modifier.
    const keys = normalKeys(String(body.keys ?? ''), !watched, watched);
    if (!keys) return reply.code(400).send({ error: 'Not a hotkey.' });
    agentSeenAt = Date.now();
    if (body.up === true) hotkeyReleased(keys);
    else hotkeyPressed(keys, watched, typeof body.front === 'string' && body.front ? body.front.toLowerCase().slice(0, 260) : null);
    return { ok: true };
  });

  /** A button on a picture in a box was pressed. */
  app.post('/api/blueprints/pressed', QUIET, async (request, reply) => {
    if (!agentSide(request)) return reply.code(403).send({ error: 'Only the agent says this.' });
    const body = (request.body ?? {}) as { name?: unknown; number?: unknown; button?: unknown; row?: unknown; right?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim().toLowerCase().slice(0, 40) : '';
    const button = typeof body.button === 'string' ? body.button.trim().slice(0, 40) : '';
    if (!name || !button || !Number.isInteger(body.number) || Number(body.number) < 1) return reply.code(400).send({ error: 'Not a button.' });
    agentSeenAt = Date.now();
    return { started: buttonPressed(name, Number(body.number), button, BUTTON_ROWS.find((row) => row === body.row) ?? 'first', body.right === true) };
  });

  /** Stop every run of this blueprint that is still going. */
  app.post('/api/blueprints/:id/stop', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!list.some((b) => b.id === id)) return reply.code(404).send({ error: 'No such blueprint.' });
    return { stopped: stopRuns(id, 'Stopped from the Blueprints screen.') };
  });

  app.get('/api/blueprints', async () => ({ ...present(), statuses: await statuses() }));

  app.post('/api/blueprints', async (request, reply) => {
    const body = (request.body ?? {}) as { template?: unknown; name?: unknown };
    const bp = newBlueprint(body.template, body.name);
    list.push(bp);
    try {
      save();
    } catch (error) {
      list.pop();
      return reply.code(409).send({ error: (error as Error).message });
    }
    spokenChanged();
    changes.emitChange(SCOPE);
    return reply.code(201).send(bp);
  });

  /*
   * Folders on the list. Removing one moves what was in it back to the top
   * rather than taking it away, the way the menu's folders do: a folder is an
   * arrangement, and deleting an arrangement should not delete the things.
   */
  const saveFolders = (reply: FastifyReply, undo: () => void): boolean => {
    try {
      save();
      changes.emitChange(SCOPE);
      return true;
    } catch (error) {
      undo();
      void reply.code(409).send({ error: (error as Error).message });
      return false;
    }
  };

  app.post('/api/blueprints/folders', async (request, reply) => {
    const body = (request.body ?? {}) as { name?: unknown };
    if (folders.length >= 100) return reply.code(400).send({ error: 'That is a hundred folders already.' });
    const folder: Folder = { id: newId(), name: folderName(body.name) };
    folders.push(folder);
    if (!saveFolders(reply, () => folders.pop())) return reply;
    return reply.code(201).send(folder);
  });

  app.put('/api/blueprints/folders/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const folder = folders.find((f) => f.id === id);
    if (!folder) return reply.code(404).send({ error: 'No such folder.' });
    const was = folder.name;
    folder.name = folderName((request.body as { name?: unknown } | null)?.name);
    if (!saveFolders(reply, () => (folder.name = was))) return reply;
    return folder;
  });

  app.delete('/api/blueprints/folders/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const at = folders.findIndex((f) => f.id === id);
    if (at === -1) return reply.code(404).send({ error: 'No such folder.' });
    const [gone] = folders.splice(at, 1);
    const moved = list.filter((b) => b.folder === id);
    for (const b of moved) b.folder = null;
    const undo = () => {
      folders.splice(at, 0, gone!);
      for (const b of moved) b.folder = id;
    };
    if (!saveFolders(reply, undo)) return reply;
    return reply.code(204).send();
  });

  app.put('/api/blueprints/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const bp = list.find((b) => b.id === id);
    if (!bp) return reply.code(404).send({ error: 'No such blueprint.' });
    const body = (request.body ?? {}) as { name?: unknown; enabled?: unknown; graph?: unknown; folder?: unknown };
    const before = JSON.stringify(bp);
    if (body.folder !== undefined) {
      if (body.folder !== null && !folders.some((f) => f.id === body.folder)) return reply.code(400).send({ error: 'There is no such folder.' });
      bp.folder = body.folder as string | null;
      // Where it is listed is not what it does: moving it is not an edit, and starts and stops nothing.
      if (body.name === undefined && body.enabled === undefined && body.graph === undefined) {
        try {
          save();
        } catch (error) {
          Object.assign(bp, JSON.parse(before));
          return reply.code(409).send({ error: (error as Error).message });
        }
        changes.emitChange(SCOPE);
        return bp;
      }
    }
    const wasOn = bp.enabled && !bp.stopped;
    const timedBefore = timing(bp);
    if (typeof body.name === 'string') bp.name = body.name.trim().slice(0, 80) || 'Untitled';
    if (typeof body.enabled === 'boolean') {
      bp.enabled = body.enabled;
      if (body.enabled) bp.stopped = null;
    }
    if (body.graph !== undefined) {
      const graph = cleanGraph(body.graph);
      // A wait in progress is a run of the old graph; carrying on would do
      // what the blueprint no longer says. Where the boxes sit is not what it
      // says, so dragging one about leaves a running repeat alone.
      if (behaviour(graph) !== behaviour(bp.graph)) stopRuns(bp.id, 'Stopped: the blueprint was changed while it was going.');
      bp.graph = graph;
    }
    if (!bp.enabled) {
      stopRuns(bp.id, 'Stopped: the blueprint was switched off.');
      forgetPictures(bp.id);
    }
    bp.updatedAt = Date.now();
    try {
      save();
    } catch (error) {
      Object.assign(bp, JSON.parse(before));
      return reply.code(409).send({ error: (error as Error).message });
    }
    // Switched on, or its timed boxes changed: a count from the start begins again.
    if ((bp.enabled && !wasOn) || timing(bp) !== timedBefore) startCount(bp);
    arm();
    wakeAgent();
    spokenChanged();
    changes.emitChange(SCOPE);
    return bp;
  });

  app.delete('/api/blueprints/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const at = list.findIndex((b) => b.id === id);
    if (at === -1) return reply.code(404).send({ error: 'No such blueprint.' });
    const [gone] = list.splice(at, 1);
    try {
      save();
    } catch (error) {
      list.splice(at, 0, gone!);
      return reply.code(409).send({ error: (error as Error).message });
    }
    stopRuns(id, 'Stopped: the blueprint was deleted.');
    forgetPictures(id);
    bases.delete(id);
    // Its runs go with it: a log of a blueprint that is not there explains nothing.
    runs = runs.filter((r) => r.blueprint !== id);
    try {
      writeRuns(runs);
    } catch (error) {
      console.warn('[blueprints] could not write the run log:', (error as Error).message);
    }
    arm();
    wakeAgent();
    spokenChanged();
    changes.emitChange(SCOPE);
    return reply.code(204).send();
  });

  /**
   * Test (`dry`) from any event box: checks are asked for real, nothing is
   * done, and the answer is the path it would take. A real run only from a
   * "When I press Run" box, since starting "a match ends" by hand would be a
   * match that did not end.
   */
  app.post('/api/blueprints/:id/run', async (request, reply) => {
    const { id } = request.params as { id: string };
    const bp = list.find((b) => b.id === id);
    if (!bp) return reply.code(404).send({ error: 'No such blueprint.' });
    const body = (request.body ?? {}) as { from?: unknown; dry?: unknown };
    const dry = body.dry !== false;
    const events = bp.graph.nodes.filter((n) => specOf(n.type)?.kind === 'event');
    const from = events.find((n) => n.id === body.from) ?? (dry ? events[0] : events.find((n) => n.type === 'on-button'));
    if (!from) {
      return reply.code(400).send({
        error: dry ? 'There is no "When" box to start from.' : 'Running by hand needs a "When I press Run" box.',
      });
    }
    if (!dry && from.type !== 'on-button') return reply.code(400).send({ error: 'Only a "When I press Run" box can be started by hand.' });
    if (!dry && recentRuns(bp.id, Date.now()) >= RUNS_PER_WINDOW) {
      return reply.code(429).send({ error: `It has run ${RUNS_PER_WINDOW} times in ten minutes already.` });
    }
    // A run by hand that waits or repeats would hold this request open for it,
    // so it is started and the run handed back as it stands.
    if (!dry && bp.graph.nodes.some((n) => n.type === 'wait' || n.type === 'repeat' || n.type === 'ask')) {
      void start(bp, from.id, {}, false);
      return { started: true };
    }
    return start(bp, from.id, dry ? await sampleVars(bp, from.id) : {}, dry);
  });
}
