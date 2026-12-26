/**
 * Filters for the library, and shelves that fill themselves from them.
 *
 * A **rule** asks one thing of a series ("at least 20 chapters", "not tagged
 * Romance"); a **rule set** is several, all or any of them. The Library's
 * Filter panel holds one while you look, and a shelf saved with one
 * (`MangaLibrary.rules`) has no list of series: what is on it is worked out
 * each time it is asked, so a series joins and leaves by itself.
 *
 * **One engine, everywhere.** The grid, the Dashboard card and the chapter
 * list's chips ask it in the browser; the counts, the notification scope and
 * "is it put away" ask it on the server. Two copies would be two answers to
 * "is this on that shelf". No imports but `shelf.ts`, so `manga-check` asserts it.
 *
 * **A thing not known does not match.** A series with no rating is neither
 * above nor below 7, and one whose source gives no dates has no schedule; each
 * of those has a choice of its own ("not rated", "not known") instead.
 */
import { goneFromSource, hasNew, scheduleOf, sourceLabel, toCatchUp, type Schedule, type ShelfRow } from './shelf.js';

/** What a rule can ask about, beyond what sorting reads. */
export interface RuleRow extends ShelfRow {
  altTitles?: string[];
  tags?: string[];
  /** The shelves it was put on by hand, by id. */
  libraries?: string[];
  kept?: boolean;
}

export type Field =
  | 'progress'
  | 'unread'
  | 'chapters'
  | 'lastRead'
  | 'tags'
  | 'status'
  | 'title'
  | 'schedule'
  | 'weekday'
  | 'updated'
  | 'sources'
  | 'trouble'
  | 'kept'
  | 'rating'
  | 'favourite'
  | 'shelves'
  | 'added';

export type How = 'any' | 'all' | 'none' | 'range' | 'set' | 'unset' | 'within' | 'over' | 'yes' | 'no' | 'has' | 'hasnt';

export interface Rule {
  on: Field;
  how: How;
  list?: string[];
  min?: number;
  max?: number;
  days?: number;
  text?: string;
}

export interface RuleSet {
  match: 'all' | 'any';
  rules: Rule[];
}

/** A shelf, as far as this file cares. */
export interface ShelfDef {
  id: string;
  name: string;
  hidden?: boolean;
  /** Present on a shelf that fills itself. */
  rules?: RuleSet;
  /** Present on a display case: its series, in the order they stand. */
  order?: string[];
}

/** What a shelf's name wears: ◌ hidden, ✦ fills itself, ❖ a display case. */
export const shelfMark = (l: ShelfDef): string => `${l.hidden ? '◌ ' : ''}${l.rules ? '✦ ' : l.order ? '❖ ' : ''}`;

/** A display case's series in the order they stand. One it has no place for yet goes at the end. */
export function inCaseOrder<T extends { id: string }>(list: readonly T[], order: readonly string[]): T[] {
  const at = new Map(order.map((id, i) => [id, i]));
  const place = (s: T) => at.get(s.id) ?? order.length;
  return [...list].sort((a, b) => place(a) - place(b));
}

type Kind = 'list' | 'number' | 'rating' | 'days' | 'flag' | 'text';

/** Every field: its name on screen, what kind of answer it takes, the ways it can be asked, and where the menu puts it. */
export const FIELDS: Record<Field, { label: string; kind: Kind; hows: How[]; group: string; hint?: string }> = {
  progress: { label: 'Reading progress', kind: 'list', hows: ['any', 'none'], group: 'Reading' },
  unread: { label: 'Chapters left to read', kind: 'number', hows: ['range'], group: 'Reading', hint: 'From where you are to the newest. One you have not started counts every chapter.' },
  lastRead: { label: 'Last read', kind: 'days', hows: ['within', 'over'], group: 'Reading' },
  chapters: { label: 'Chapters in total', kind: 'number', hows: ['range'], group: 'The series', hint: 'The newest chapter number, as on its cover.' },
  tags: { label: 'Tags', kind: 'list', hows: ['any', 'all', 'none'], group: 'The series' },
  status: { label: 'Status', kind: 'list', hows: ['any', 'none'], group: 'The series' },
  title: { label: 'Title', kind: 'text', hows: ['has', 'hasnt'], group: 'The series' },
  schedule: { label: 'Upload schedule', kind: 'list', hows: ['any', 'none'], group: 'Uploads', hint: 'Worked out from the dates of the last dozen releases on its source. Stopped means nothing for far longer than its usual gap.' },
  weekday: { label: 'Usual upload day', kind: 'list', hows: ['any', 'none'], group: 'Uploads', hint: 'Days that carry about a third or more of its recent releases. Series that have stopped have none.' },
  updated: { label: 'Newest chapter came out', kind: 'days', hows: ['within', 'over'], group: 'Uploads' },
  sources: { label: 'Source', kind: 'list', hows: ['any', 'none'], group: 'Where it is read' },
  trouble: { label: 'State of its source', kind: 'list', hows: ['any', 'none'], group: 'Where it is read' },
  kept: { label: 'In the Local collection', kind: 'flag', hows: ['yes', 'no'], group: 'Where it is read' },
  rating: { label: 'Your rating', kind: 'rating', hows: ['range', 'set', 'unset'], group: 'Yours' },
  favourite: { label: 'Favorite', kind: 'flag', hows: ['yes', 'no'], group: 'Yours' },
  shelves: { label: 'Other shelves', kind: 'list', hows: ['any', 'all', 'none'], group: 'Yours' },
  added: { label: 'Added to your library', kind: 'days', hows: ['within', 'over'], group: 'Yours' },
};

/** The choices of the fields whose choices are fixed. Tags, sources and shelves come from the library. */
export const CHOICES: Partial<Record<Field, Array<[string, string]>>> = {
  progress: [
    ['unstarted', 'Not started'],
    ['behind', 'Chapters to read'],
    ['caught', 'Caught up'],
  ],
  status: [
    ['ongoing', 'Ongoing'],
    ['completed', 'Completed'],
    ['hiatus', 'On hiatus'],
    ['cancelled', 'Cancelled'],
    ['unknown', 'Not known'],
  ],
  schedule: [
    ['often', 'More than weekly'],
    ['weekly', 'Weekly'],
    ['biweekly', 'Every two weeks'],
    ['monthly', 'Monthly'],
    ['slow', 'Slower than monthly'],
    ['stopped', 'Stopped'],
    ['unknown', 'Not known'],
  ],
  weekday: [
    ['1', 'Mon'],
    ['2', 'Tue'],
    ['3', 'Wed'],
    ['4', 'Thu'],
    ['5', 'Fri'],
    ['6', 'Sat'],
    ['0', 'Sun'],
  ],
  trouble: [
    ['ok', 'Working'],
    ['failing', 'Not answering'],
    ['gone', 'Has nothing for it'],
    ['none', 'No source yet'],
  ],
};

/** The source of a series that has none, in a source rule. */
export const NO_SOURCE = '';

/** A new rule for a field, with its first way of asking and nothing chosen. */
export function blankRule(on: Field): Rule {
  const { kind, hows } = FIELDS[on];
  if (kind === 'list') return { on, how: hows[0]!, list: [] };
  if (kind === 'days') return { on, how: hows[0]!, days: 30 };
  if (kind === 'text') return { on, how: hows[0]!, text: '' };
  return { on, how: hows[0]! };
}

/** Whether a rule asks anything yet. One still being filled in is ignored rather than matching nothing. */
export function isComplete(r: Rule): boolean {
  switch (FIELDS[r.on].kind) {
    case 'list':
      return (r.list?.length ?? 0) > 0;
    case 'number':
      return r.min !== undefined || r.max !== undefined;
    case 'rating':
      return r.how !== 'range' || r.min !== undefined || r.max !== undefined;
    case 'days':
      return r.days !== undefined;
    case 'text':
      return Boolean(r.text?.trim());
    case 'flag':
      return true;
  }
}

export const completeRules = (set: RuleSet | null | undefined): Rule[] => (set?.rules ?? []).filter(isComplete);

export const MAX_RULES = 30;
const MAX_LIST = 100;

/**
 * A rule set made of whatever was sent or stored, with anything it does not
 * understand dropped and unfinished rules left out. Null when nothing is left.
 */
export function cleanRules(raw: unknown): RuleSet | null {
  const r = raw as { match?: unknown; rules?: unknown } | null;
  if (!r || typeof r !== 'object' || !Array.isArray(r.rules)) return null;
  const number = (v: unknown, low: number, high: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : undefined;
  const rules: Rule[] = [];
  for (const item of r.rules.slice(0, MAX_RULES)) {
    const v = item as Partial<Record<keyof Rule, unknown>> | null;
    if (!v || typeof v.on !== 'string' || !Object.hasOwn(FIELDS, v.on)) continue;
    const on = v.on as Field;
    const { kind, hows } = FIELDS[on];
    if (!hows.includes(v.how as How)) continue;
    const rule: Rule = { on, how: v.how as How };
    if (kind === 'list') {
      const allowed = CHOICES[on]?.map(([key]) => key);
      rule.list = [...new Set((Array.isArray(v.list) ? v.list : []).filter((x): x is string => typeof x === 'string' && x.length <= 120))]
        .filter((x) => !allowed || allowed.includes(x))
        .slice(0, MAX_LIST);
    } else if (kind === 'number' || (kind === 'rating' && rule.how === 'range')) {
      const [low, high] = kind === 'rating' ? [1, 10] : [0, 1_000_000];
      const min = number(v.min, low, high);
      const max = number(v.max, low, high);
      if (min !== undefined) rule.min = min;
      if (max !== undefined) rule.max = max;
    } else if (kind === 'days') {
      const days = number(v.days, 1, 36_500);
      if (days !== undefined) rule.days = days;
    } else if (kind === 'text') {
      rule.text = typeof v.text === 'string' ? v.text.trim().slice(0, 100) : '';
    }
    if (isComplete(rule)) rules.push(rule);
  }
  return rules.length ? { match: r.match === 'any' ? 'any' : 'all', rules } : null;
}

/* ---------------------------------------------------------------- asking */

const DAY = 24 * 60 * 60_000;

/** Where you are in it: nothing read, chapters past you, or up to date. Null when its newest chapter is not known. */
function progressOf(s: RuleRow): 'unstarted' | 'behind' | 'caught' | null {
  if ((s.readUpTo ?? null) === null && !s.position) return 'unstarted';
  if ((s.latestNumber ?? null) === null) return null;
  return hasNew(s) ? 'behind' : 'caught';
}

/** Chapters between you and the newest: all of them when you have not started, null when not known. */
export function chaptersLeft(s: RuleRow): number | null {
  if ((s.latestNumber ?? null) === null) return null;
  return progressOf(s) === 'unstarted' ? Math.floor(s.latestNumber!) : toCatchUp(s);
}

const troubleOf = (s: RuleRow) => (s.source === null ? 'none' : s.error === null ? 'ok' : goneFromSource(s.error) ? 'gone' : 'failing');

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The answers a list rule is asked of. */
function valuesOf(s: RuleRow, on: Field, now: number): string[] {
  switch (on) {
    case 'progress': {
      const p = progressOf(s);
      return p ? [p] : [];
    }
    case 'tags':
      return s.tags ?? [];
    case 'status':
      return [s.status ?? 'unknown'];
    case 'schedule':
      return [scheduleOf(s, now)];
    case 'weekday': {
      const pace: Schedule = scheduleOf(s, now);
      return pace === 'stopped' || pace === 'unknown' ? [] : (s.updateDays ?? []).map(String);
    }
    // By the name on the tile, so MangaDex (EN) and MangaDex (ALL) are one choice.
    case 'sources':
      return [s.source ? sourceLabel(s.source.sourceName) : NO_SOURCE];
    case 'trouble':
      return [troubleOf(s)];
    default:
      return [];
  }
}

function matchesRule(s: RuleRow, r: Rule, shelves: readonly ShelfDef[], now: number, asking: ReadonlySet<string>): boolean {
  switch (FIELDS[r.on].kind) {
    case 'list': {
      let is: (value: string) => boolean;
      if (r.on === 'shelves') is = (id) => onShelf(s, id, shelves, now, asking);
      else {
        const have = valuesOf(s, r.on, now);
        is = (value) => have.some((h) => same(h, value));
      }
      if (r.how === 'all') return r.list!.every(is);
      return r.list!.some(is) === (r.how === 'any');
    }
    case 'number':
    case 'rating': {
      const n = r.on === 'rating' ? s.rating : r.on === 'unread' ? chaptersLeft(s) : s.latestNumber;
      const known = typeof n === 'number';
      if (r.how === 'set') return known;
      if (r.how === 'unset') return !known;
      return known && (r.min === undefined || n >= r.min) && (r.max === undefined || n <= r.max);
    }
    case 'days': {
      const at = r.on === 'lastRead' ? s.lastReadAt : r.on === 'updated' ? s.lastReleaseAt : s.addedAt;
      // Never read is not read lately; a release date nobody gave says nothing either way.
      if (typeof at !== 'number') return r.on === 'lastRead' && r.how === 'over';
      return now - at <= r.days! * DAY === (r.how === 'within');
    }
    case 'flag':
      return ((r.on === 'kept' ? s.kept : s.favourite) === true) === (r.how === 'yes');
    case 'text': {
      const words = r.text!.trim().toLowerCase();
      const names = [s.title, s.source?.title, ...(s.altTitles ?? [])];
      return names.some((t) => t?.toLowerCase().includes(words)) === (r.how === 'has');
    }
  }
}

/** Whether a series passes a rule set. One with nothing asked passes everything. */
export function matches(
  s: RuleRow,
  set: RuleSet | null | undefined,
  shelves: readonly ShelfDef[],
  now: number,
  asking: ReadonlySet<string> = new Set()
): boolean {
  const rules = completeRules(set);
  if (rules.length === 0) return true;
  const ask = (r: Rule) => matchesRule(s, r, shelves, now, asking);
  return set!.match === 'any' ? rules.some(ask) : rules.every(ask);
}

/**
 * Whether a series is on a shelf: put there by hand, or by the shelf's rules.
 *
 * A shelf's rules can ask about other shelves. Two that ask about each other
 * are refused when saved (`wouldLoop`); `asking` keeps one that got through, in
 * a file edited by hand, from asking for ever. A shelf with rules that ask
 * nothing holds nothing, rather than the whole library.
 */
export function onShelf(s: RuleRow, id: string, shelves: readonly ShelfDef[], now: number, asking: ReadonlySet<string> = new Set()): boolean {
  const shelf = shelves.find((l) => l.id === id);
  if (!shelf) return false;
  if (!shelf.rules) return s.libraries?.includes(id) === true;
  if (asking.has(id) || completeRules(shelf.rules).length === 0) return false;
  return matches(s, shelf.rules, shelves, now, new Set([...asking, id]));
}

/** The shelves a rule set asks to be on, which is asking for them by name. */
export function shelvesNamed(set: RuleSet | null | undefined): Set<string> {
  return new Set(completeRules(set).flatMap((r) => (r.on === 'shelves' && r.how !== 'none' ? r.list! : [])));
}

/** On a hidden shelf, and so left out of whatever did not ask for it. `except` are shelves that were asked for. */
export function isAway(s: RuleRow, shelves: readonly ShelfDef[], now: number, except: ReadonlySet<string> = new Set()): boolean {
  return shelves.some((l) => l.hidden === true && !except.has(l.id) && onShelf(s, l.id, shelves, now));
}

/**
 * Whether a shelf shows a series when it is opened, which is also its count.
 *
 * A shelf filled by hand shows everything put on it. One that fills itself
 * leaves out what is put away on a hidden shelf, or a pile hidden to be out of
 * sight would come back through every rule it happens to pass. Unless the shelf
 * is hidden itself, or its rules ask for that hidden shelf by name.
 */
export function shelfShows(s: RuleRow, shelf: ShelfDef, shelves: readonly ShelfDef[], now: number): boolean {
  if (!onShelf(s, shelf.id, shelves, now)) return false;
  return !shelf.rules || shelf.hidden === true || !isAway(s, shelves, now, shelvesNamed(shelf.rules));
}

/** Whether giving a shelf these rules would have it ask about itself, directly or through other shelves. */
export function wouldLoop(id: string, set: RuleSet | null | undefined, shelves: readonly ShelfDef[]): boolean {
  const seen = new Set<string>();
  const next = (rules: RuleSet | null | undefined): string[] => completeRules(rules).flatMap((r) => (r.on === 'shelves' ? r.list! : []));
  const queue = next(set);
  while (queue.length) {
    const at = queue.pop()!;
    if (at === id) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    queue.push(...next(shelves.find((l) => l.id === at)?.rules));
  }
  return false;
}

/** The shelves whose rules ask about this one. */
export const askedAboutBy = (id: string, shelves: readonly ShelfDef[]): ShelfDef[] =>
  shelves.filter((l) => l.id !== id && completeRules(l.rules).some((r) => r.on === 'shelves' && r.list!.includes(id)));

/* ---------------------------------------------------------------- in words */

/** What each way of asking is called beside a field. */
export function howLabel(on: Field, how: How): string {
  switch (how) {
    case 'any':
      return on === 'shelves' ? 'on any of' : 'any of';
    case 'all':
      return on === 'shelves' ? 'on all of' : 'all of';
    case 'none':
      return on === 'shelves' ? 'on none of' : 'none of';
    case 'range':
      return 'between';
    case 'set':
      return 'rated';
    case 'unset':
      return 'not rated';
    case 'within':
      return 'in the last';
    case 'over':
      return on === 'lastRead' ? 'not in the last' : 'longer ago than';
    case 'yes':
      return 'yes';
    case 'no':
      return 'no';
    case 'has':
      return 'contains';
    case 'hasnt':
      return 'does not contain';
  }
}

export function choiceLabel(on: Field, value: string, shelves: readonly ShelfDef[]): string {
  if (on === 'shelves') return shelves.find((l) => l.id === value)?.name ?? 'a removed shelf';
  if (on === 'sources' && value === NO_SOURCE) return 'No source yet';
  return CHOICES[on]?.find(([key]) => key === value)?.[1] ?? value;
}

/** One rule in a few words: "Tags: any of Action, Fantasy". */
export function describeRule(r: Rule, shelves: readonly ShelfDef[]): string {
  const { label, kind } = FIELDS[r.on];
  switch (kind) {
    case 'list': {
      const names = r.list!.map((v) => choiceLabel(r.on, v, shelves));
      const said = names.length > 5 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', ');
      return `${label}: ${r.how === 'any' && names.length === 1 ? '' : `${howLabel(r.on, r.how)} `}${said}`;
    }
    case 'number':
    case 'rating': {
      if (r.how === 'set') return 'Rated';
      if (r.how === 'unset') return 'Not rated';
      const said =
        r.min !== undefined && r.max !== undefined
          ? r.min === r.max
            ? `exactly ${r.min}`
            : `${r.min} to ${r.max}`
          : r.min !== undefined
            ? `${r.min} or more`
            : `${r.max} or fewer`;
      return `${label}: ${kind === 'rating' ? said.replace('fewer', 'lower').replace('more', 'higher') : said}`;
    }
    case 'days':
      return `${label}: ${howLabel(r.on, r.how)} ${r.days} day${r.days === 1 ? '' : 's'}${r.how === 'over' && r.on !== 'lastRead' ? ' ago' : ''}`.replace('longer ago than', 'more than');
    case 'flag':
      return r.how === 'yes' ? label : `Not ${label === 'Favorite' ? 'a favorite' : 'in the Local collection'}`;
    case 'text':
      return `${label} ${howLabel(r.on, r.how)} “${r.text}”`;
  }
}

export function describeRules(set: RuleSet | null | undefined, shelves: readonly ShelfDef[]): string {
  const rules = completeRules(set);
  if (rules.length === 0) return 'No rules, so nothing is on it.';
  return rules.map((r) => describeRule(r, shelves)).join(set!.match === 'any' ? ' · or · ' : ' · ');
}
