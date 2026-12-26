/**
 * What the shelves need to know about a series, and the two questions the
 * server asks of them: is it put away, and does a new chapter of it notify.
 *
 * The rules themselves are `web/rules.ts`, the same code the Library screen
 * runs. This gathers what they read, from the library, the saved places, the
 * chapter catalogue and the Local collection, and is what the Library screen is
 * sent too, so both halves decide on the same facts.
 */
import { isGuest } from '@everything/server/module-api';
import { isAway, onShelf, type RuleRow } from '../web/rules.js';
import { keptMangaIds } from './archive.js';
import { chapterValue } from './identity.js';
import { readPositions, type MangaLibrary, type ReadingPosition, type ReleaseScope, type Series, type Store } from './library.js';
import { readableChapter } from './sources.js';

/** What the catalogue knows about when a copy updates. */
export interface UploadFacts {
  newestUpload: number | null;
  gap: number | null;
  days: number[];
  /** When it was counted. */
  at: number;
}

let uploadsOf: (mangaId: string) => UploadFacts | null = () => null;

/** Called once by the catalogue as it loads, which imports this file. */
export function provideUploads(fn: (mangaId: string) => UploadFacts | null): void {
  uploadsOf = fn;
}

/** The Local collection as a guest copy last heard it from the host, which it can only ask over HTTP. */
let hostKept: Set<string> = new Set();
export function rememberHostKept(ids: Set<string>): void {
  hostKept = ids;
}

interface Gathered {
  now: number;
  positions: Record<string, ReadingPosition>;
  raised: Map<string, number>;
  kept: Set<string>;
}

/** Read once per copy of the library in hand, since a sweep asks about hundreds of series. */
const gathered = new WeakMap<object, Gathered>();

function gather(store: Pick<Store, 'links'>): Gathered {
  const had = gathered.get(store);
  if (had) return had;
  const raised = new Map<string, number>();
  for (const l of store.links) raised.set(l.seriesId, Math.max(raised.get(l.seriesId) ?? 0, l.raisedAt));
  const g = { now: Date.now(), positions: readPositions(), raised, kept: isGuest ? hostKept : keptMangaIds() };
  gathered.set(store, g);
  return g;
}

/** Everything the Library sorts, filters and draws by that is worked out rather than stored. */
export function factsOf(store: Pick<Store, 'links'>, s: Series) {
  const { positions, raised, kept } = gather(store);
  const place = positions[s.id] ?? null;
  const uploads = s.source ? uploadsOf(s.source.mangaId) : null;
  const told = raised.get(s.id) ?? null;
  /*
   * When its newest chapter came out. The source's own date, once it has been
   * counted since the last chapter was noticed; else when it was noticed, which
   * is all there was before the catalogue kept dates, and only for a series that
   * had updated while followed: 325 of 930, the rest sorted as never updated.
   */
  const dated = uploads?.newestUpload ? Math.min(uploads.newestUpload, uploads.at) : null;
  const lastReleaseAt = dated !== null && (told === null || uploads!.at >= told) ? dated : (told ?? dated);
  const shown = readableChapter(s.sourceChapter, s.latestChapter).chapter;
  return {
    position: place,
    kept: s.source !== null && kept.has(s.source.mangaId),
    /*
     * An import's own newest chapter stands in only while there is no
     * source at all. Once linked, it is another site's numbering: Colorist
     * read to 61 on topmanhua showed 63 and NEW over a source that has 49.
     */
    latestNumber: chapterValue(shown) ?? (s.source ? null : chapterValue(s.origin?.latest ?? null)),
    readUpTo: s.readChapters.length > 0 ? Math.max(...s.readChapters) : null,
    lastReleaseAt,
    lastReadAt: Math.max(0, place?.at ?? 0, ...s.readLog.map((r) => r.at)) || null,
    updateGap: uploads?.gap ?? null,
    updateDays: uploads?.days ?? [],
  };
}

type Shelved = { libraries: MangaLibrary[]; links?: Store['links'] };
type Row = { favourite?: boolean; libraries?: string[] };

/** The series as the rules read it. Only the shelves it was put on when no shelf has rules, which is most of the time and all they need. */
function rowOf(store: Shelved, series: Row): RuleRow {
  if (!store.libraries.some((l) => l.rules)) return series as unknown as RuleRow;
  const s = series as Series;
  return { ...s, ...factsOf(store as Pick<Store, 'links'>, s) };
}

/**
 * On a hidden shelf, and so kept out of everything that shows the library
 * without being asked to: *Everything* on the Library tab, the Dashboard's
 * shelf card and its "landed lately", and the task and reminder a new chapter
 * raises. Hidden wins over any visible shelf it is also on.
 */
export function isPutAway(store: Shelved, series: Row): boolean {
  if (!store.libraries.some((l) => l.hidden)) return false;
  return isAway(rowOf(store, series), store.libraries, Date.now());
}

/**
 * The series whose ratings friends may be told, by whichever way they are
 * shared. The one place that decides it, so a copy on this PC and a linked
 * server are never told different things. Hidden shelves stay out unless
 * `shareHiddenRatings` says otherwise.
 */
export function ratedToShare(store: Pick<Store, 'series' | 'libraries' | 'links' | 'shareHiddenRatings'>): Array<Series & { rating: number }> {
  return store.series.filter(
    (s): s is Series & { rating: number } => s.rating !== undefined && (store.shareHiddenRatings || !isPutAway(store, s))
  );
}

/** Whether a new chapter of this series notifies, by the scope alone (the off switch and hidden shelves are asked separately). */
export function inReleaseScope(scope: ReleaseScope | null, series: Row, store: Shelved): boolean {
  if (!scope) return true;
  if (scope.favourites && series.favourite === true) return true;
  if (scope.shelves.length === 0) return false;
  const row = rowOf(store, series);
  return scope.shelves.some((id) => onShelf(row, id, store.libraries, Date.now()));
}
