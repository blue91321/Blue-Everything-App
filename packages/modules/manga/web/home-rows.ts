/**
 * What the manga screen's Home shows: which shelves, in what order, and what is
 * on each. `Home.tsx` draws it.
 *
 * Laid out like Steam's library home, as asked (2026-12-22): shelves stacked on
 * one screen, each sorted its own way, with what it is sorted by written on the
 * covers. The rows are kept on the server (`Store.home`), so the PC and the
 * phone show the same ones; which are folded is each device's own.
 *
 * No imports but `shelf.ts` and `rules.ts`, so the server cleans the list with
 * the code that reads it and `manga-check` asserts both.
 */
import { inCaseOrder, isAway, shelfMark, shelfShows, type RuleRow, type ShelfDef } from './rules.js';
import { hasNew, scheduleOf, SORT_LABEL, sorted, toCatchUp, type ShelfRow, type SortKey } from './shelf.js';

/** One row: something always there, or a shelf by id. Each is on Home once, so this names it too. */
export type HomeShow = 'new' | 'recent' | 'favourites' | 'all' | `shelf:${string}`;
/** `own` is a display case's order, and only a display case has one. */
export type HomeSort = SortKey | 'own';
export interface HomeRow {
  show: HomeShow;
  /** Not asked of New chapters and Recently read, which are in order of when. */
  sort: HomeSort;
  /** Every cover in rows down the page, rather than one row that goes sideways. */
  grid: boolean;
}

const BUILT_IN: Array<[HomeShow, string]> = [
  ['new', 'New chapters'],
  ['recent', 'Recently read'],
  ['favourites', 'Favorites'],
  ['all', 'Everything'],
];

/** In order of when it happened, under Today, Yesterday and so on, and so never sorted another way. */
export const byWhen = (show: HomeShow) => show === 'new' || show === 'recent';

export const shelfOf = <T extends ShelfDef>(show: HomeShow, shelves: readonly T[]): T | null => shelves.find((l) => show === `shelf:${l.id}`) ?? null;

export function homeName(show: HomeShow, shelves: readonly ShelfDef[]): string {
  const shelf = shelfOf(show, shelves);
  return shelf ? `${shelfMark(shelf)}${shelf.name}` : (BUILT_IN.find(([id]) => id === show)?.[1] ?? 'A removed shelf');
}

/** A row as it is when first put on Home. */
export function newRow(show: HomeShow, shelves: readonly ShelfDef[]): HomeRow {
  return { show, sort: shelfOf(show, shelves)?.order ? 'own' : 'read', grid: show === 'all' };
}

/** Everything that could be on Home, in the order a Home nobody has changed shows it. */
export const homeChoices = (shelves: readonly ShelfDef[]): HomeShow[] => [
  'new',
  'recent',
  'favourites',
  ...shelves.map((l): HomeShow => `shelf:${l.id}`),
  'all',
];

/** Home before anybody changes it: all of it but the hidden shelves. A new shelf joins by itself until then. */
export const defaultHome = (shelves: readonly ShelfDef[]): HomeRow[] =>
  homeChoices(shelves)
    .filter((show) => shelfOf(show, shelves)?.hidden !== true)
    .map((show) => newRow(show, shelves));

/** The list as kept, made sense of: null when it was never changed. A shelf since removed goes, and a second of the same. */
export function cleanHome(value: unknown, shelves: readonly ShelfDef[]): HomeRow[] | null {
  if (!Array.isArray(value)) return null;
  const able = new Set<unknown>(homeChoices(shelves));
  const rows: HomeRow[] = [];
  for (const row of value as Array<Partial<HomeRow> | null>) {
    if (!row || !able.delete(row.show)) continue;
    const fresh = newRow(row.show!, shelves);
    const sorts = row.sort === 'own' ? shelfOf(row.show!, shelves)?.order !== undefined : typeof row.sort === 'string' && Object.hasOwn(SORT_LABEL, row.sort);
    rows.push({ show: row.show!, sort: sorts ? row.sort! : fresh.sort, grid: typeof row.grid === 'boolean' ? row.grid : fresh.grid });
  }
  return rows;
}

/**
 * What is on a row, in its order. What is put away on a hidden shelf stays out,
 * as it does everywhere that did not ask for that shelf by name.
 */
export function onHome<T extends RuleRow & { id: string }>(row: HomeRow, series: T[], shelves: readonly ShelfDef[], now: number): T[] {
  const shelf = shelfOf(row.show, shelves);
  if (shelf) {
    const on = series.filter((s) => shelfShows(s, shelf, shelves, now));
    return row.sort === 'own' && shelf.order ? inCaseOrder(on, shelf.order) : sorted(on, row.sort === 'own' ? 'read' : row.sort, false, false, 'read', false, now);
  }
  const out = series.filter((s) => !isAway(s, shelves, now));
  switch (row.show) {
    case 'new':
      return sorted(out.filter(hasNew), 'updated', false);
    case 'recent':
      return sorted(out.filter((s) => typeof s.lastReadAt === 'number'), 'read', false);
    default:
      return sorted(row.show === 'favourites' ? out.filter((s) => s.favourite === true) : out, row.sort === 'own' ? 'read' : row.sort, false, false, 'read', false, now);
  }
}

/** When it happened, for a row in order of when. */
export const whenOf = (show: HomeShow, s: ShelfRow): number | null => (show === 'new' ? s.lastReleaseAt : s.lastReadAt) ?? null;

/** Days on the calendar between then and now: last night is yesterday, however few hours ago it was. */
function daysAgo(at: number, now: number): number {
  const day = (t: number) => {
    const d = new Date(t);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  };
  return Math.max(0, day(now) - day(at));
}

/** The heading a cover stands under: Today, Yesterday, This week, 2 weeks ago, November. */
export function heading(at: number | null, now: number): string {
  if (at === null) return 'No date';
  const days = daysAgo(at, now);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return 'This week';
  if (days < 28) return days < 14 ? '1 week ago' : `${Math.floor(days / 7)} weeks ago`;
  const then = new Date(at);
  return then.toLocaleDateString(undefined, then.getFullYear() === new Date(now).getFullYear() ? { month: 'long' } : { month: 'short', year: 'numeric' });
}

/** The same in the few words that fit on a cover. */
export function ago(at: number, now: number): string {
  const days = daysAgo(at, now);
  const of = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return of(days, 'day');
  if (days < 60) return of(Math.floor(days / 7), 'week');
  if (days < 365) return of(Math.floor(days / 30), 'month');
  return of(Math.floor(days / 365), 'year');
}

/** What a cover says about the order it is in, or null when the order says nothing (a title, an order of your own). */
export function noteOf(row: HomeRow, s: ShelfRow, now: number): string | null {
  const reached = s.position?.chapter ?? s.readUpTo;
  if (row.show === 'new') return typeof s.latestNumber === 'number' ? `Ch. ${s.latestNumber}` : null;
  if (row.show === 'recent') return typeof reached === 'number' ? `Ch. ${reached}` : null;
  switch (row.sort) {
    case 'read':
      return typeof s.lastReadAt === 'number' ? ago(s.lastReadAt, now) : 'Not read';
    case 'catchup':
      return hasNew(s) ? `${toCatchUp(s)} to read` : typeof reached === 'number' ? 'Caught up' : 'Not started';
    case 'updated':
      return typeof s.lastReleaseAt === 'number' ? ago(s.lastReleaseAt, now) : 'No date';
    case 'added':
      return ago(s.addedAt, now);
    case 'chapters':
      return typeof s.latestNumber === 'number' ? `${Math.floor(s.latestNumber)} chapters` : 'Not known';
    case 'rating':
      return typeof s.rating === 'number' ? `★ ${s.rating}` : 'Not rated';
    case 'often': {
      const pace = scheduleOf(s, now);
      if (pace === 'stopped') return 'Stopped';
      if (pace === 'unknown') return 'Not known';
      const gap = Math.max(1, Math.round(s.updateGap!));
      return gap === 1 ? 'Every day' : `Every ${gap} days`;
    }
    default:
      return null;
  }
}
