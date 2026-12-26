/**
 * What you are reading, on disk beside the database.
 *
 * ### A package cannot add a table
 *
 * Migrations are a linear journal and the schema is core's whatever is
 * installed, so a package with state of its own keeps it in `dataDir` — the same
 * arrangement the app logo, the habit pictures and the weather reading already
 * use. This is `data/manga.json`.
 *
 * **That is comfortable for this and will not be comfortable forever.** A few
 * hundred series with four ids and a chapter number each is tens of kilobytes,
 * rewritten when you add a series or when a poll finds something — which is
 * rare. Per-*chapter* read state, written on every page turn, is the case a JSON
 * file is wrong for, and it is not in this slice. When the reader lands that is
 * the decision to revisit, and the honest options are a second file per series
 * or asking core for a table. It is written down here rather than discovered at
 * three hundred series.
 *
 * ### Nothing here is a chapter
 *
 * Titles, ids, a status, chapter *numbers* — and, once you link one, the name of
 * a source and an id within it. No page, no image, and no address: a
 * `SeriesSource` says "Suwayomi calls this 412", which is meaningless without
 * the Suwayomi you chose to run. Nothing in this repository will tell anybody
 * where to read anything, which is what keeps this half publishable.
 *
 * That is a narrower claim than the one this comment made before sources
 * existed, and it is narrower on purpose — it is the honest version.
 */
import { isQuality, type Quality } from './compress.js';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { dataDir, isGuest, writeFileAtomic } from '@everything/server/module-api';
import type { SeriesIds, SeriesStatus } from './identity.js';
import { DEFAULT_LANGUAGES, rememberLanguages, type SuwayomiMode } from './sources.js';
import { cleanHome, type HomeRow } from '../web/home-rows.js';
import { cleanRules, type RuleSet } from '../web/rules.js';

const STORE = join(dataDir, 'manga.json');

export type Series = SeriesIds & {
  id: string;
  title: string;
  /** A full URL. MangaDex cover art is public and hotlink-discouraged, so this is proxied. */
  coverUrl: string | null;
  status: SeriesStatus;
  /**
   * The newest chapter known to exist, as the source spelled it.
   *
   * A string because `220.5` and `12-2` are real chapters — see `chapterValue`.
   * Null until the first successful poll, which is also what stops adding a
   * series raising a nudge about the chapter that was already out.
   */
  latestChapter: string | null;
  /**
   * How many chapters exist, when MangaUpdates says so.
   *
   * Kept beside `latestChapter` rather than replacing it because they answer
   * different questions — what you can read, and what has been written. Showing
   * only the first is what made the screen confidently wrong; showing only the
   * second would nudge about chapters nobody has translated.
   */
  totalChapters: number | null;
  /**
   * Where this series can actually be read, when it has been pointed at one.
   *
   * Null for everything until you link it, which is the ordinary state and not a
   * gap: the library works without a source, it just reports the narrower
   * MangaUpdates number. Linked, the source becomes the authority for the
   * chapter number, because it is the thing serving the chapter.
   */
  source: SeriesSource | null;
  /** The newest chapter the source has, as of `sourceCheckedAt`. */
  sourceChapter: number | null;
  /**
   * Where its chapters are read from first (2026-11-26, Source management).
   * `kept` is the Local collection: the chapter list and pages come from this
   * PC, and `source` is still asked for new chapters. `source` is the linked
   * site, chosen by hand. **Absent means not chosen**, and a series becomes
   * `kept` by itself once every chapter is in the Local collection
   * (`promoteFullyKept` in `primary.ts`); choosing the site is stored, so it is
   * not switched back.
   */
  primary?: 'kept' | 'source';
  /**
   * Sources never used as a backup for this series, by name: left out when a
   * chapter is looked for elsewhere (the reader, the Local collection's
   * fallback and replacements) and when its source is switched by itself.
   * Optional, absent means none.
   */
  excludedSources?: string[];
  /**
   * Genres, as the linked source lists them — see `tags.ts`. Absent means not
   * asked yet; an empty list means asked, and the source has none.
   */
  tags?: string[];
  sourceCheckedAt: number | null;
  /**
   * Chapter numbers you have read.
   *
   * Numbers rather than source chapter ids, deliberately: ids belong to one
   * source, and relinking a series to a different one would otherwise lose every
   * mark. A chapter number means the same thing wherever you read it.
   *
   * Written when a chapter is **finished**, not on every page turn — which is
   * what keeps a JSON file the right shape for this. Per-page position would be
   * a write per swipe, and that is the case this file is wrong for.
   */
  readChapters: number[];
  /**
   * Where each read chapter was read — which source, and when.
   *
   * Beside `readChapters` rather than replacing it: that list is what every
   * reader of "is this read" already asks, and a chapter marked before this
   * existed has no source to report, which is an honest gap rather than one to
   * fill with a guess. Written when a chapter is finished, like the list.
   */
  readLog: ReadRecord[];
  /**
   * What you decided about a source that claimed to be ahead of the rest.
   *
   * The comparison can only suspect: a source well clear of every other one is
   * either faster or listing chapters it does not have, and the numbers cannot
   * say which. Often it is simply faster — an official release trails the
   * scanlations as a matter of course. So the flag asks, and this is the answer.
   *
   * Kept on the series, so removing it takes the reviews with it; and on the
   * server, so a verdict given on the phone holds on the PC.
   */
  reviews: SourceReview[];
  /** When MangaUpdates last answered about this series, successful or not. */
  checkedAt: number | null;
  /** Why the last check failed, if it did. Kept beside the data it could not replace. */
  error: string | null;
  /**
   * Since when its checks have been failing: set by `write` the moment `error`
   * appears and cleared the moment it goes, so every path that records a
   * failure keeps it right without knowing it exists. What the two-day rule
   * for switching sources counts from (`SWITCH_AFTER_MS`).
   */
  failingSince?: number;
  /** The last time an automatic switch was tried and found nothing, so it is tried again daily rather than every sweep. */
  switchTriedAt?: number;
  /** The source it was switched away from, when and why: said on its page for a while, so a switch is never a mystery. */
  switchedFrom?: { sourceName: string; at: number; why: string; automatic: boolean };
  addedAt: number;
  /**
   * Starred, so it can be picked out of a library of hundreds.
   *
   * **Optional, and absent means no.** Nine hundred series arrived from the
   * Manga Reader import and none of them was starred by anybody, so writing
   * `false` onto every one would be a lot of JSON saying nothing. Only `true`
   * is ever stored.
   *
   * Deliberately not the same thing as following a series. Everything here is
   * followed — that is what being in the library means — and a star is the
   * smaller set you actually keep up with.
   */
  favourite?: boolean;
  /**
   * Your rating, 1 to 10, the scale MyAnimeList and AniList use so it can be
   * compared and one day exported. Optional, and absent means unrated, like
   * `favourite`: nine hundred imported series rated nothing.
   */
  rating?: number;
  /**
   * Which edge of a page this series' scans keep plain paper on, inner (at the
   * spine) or outer, which pages mode pairs by when nothing else decides it —
   * see `MarginSide` in `web/page-layout.ts`. Learned from **Move along one**
   * in the reader. Absent means not known, and margins decide nothing.
   */
  pageMargins?: 'inner' | 'outer';
  /**
   * Its chapters are not checked for pages out of order (2026-11-28): set from
   * the reader's *Pages out of order* card, **Don't check this series**, when
   * the check is wrong about it. The reader is not warned and the Local
   * collection keeps its chapters as they come. A site's placeholder is still
   * refused. Only `true` is stored, like `favourite`. See `trustsOrder`.
   */
  trustOrder?: true;
  /**
   * Names it went by before, newest last — see `titles.ts`. Kept when linking
   * renames a series after its source, so the Library's title box still finds
   * it by the name you knew. Optional, and absent means none.
   */
  altTitles?: string[];
  /**
   * Which libraries this is on, by id.
   *
   * **Optional, and absent means none**, like `favourite` — nine hundred series
   * arrived from an import belonging to no shelf anybody had made, and writing
   * an empty array onto every one would be a lot of JSON saying nothing.
   *
   * Ids nothing answers to are ignored rather than cleaned up, the same rule
   * `hidden_providers` and the panel ids follow: a library deleted by accident
   * and recreated with the same id would find its series again.
   */
  libraries?: string[];
  /**
   * When each chapter was last marked *un*read, keyed by its number.
   *
   * A tombstone, so a device re-sending an older read cannot quietly undo
   * taking it back — see `read-marks.ts`. Optional and absent for nearly every
   * series, since almost nobody un-reads anything.
   */
  unreadAt?: Record<string, number>;
  /**
   * Where a series brought in from another app came from: the app, the site it
   * was last read on there (and every site it was read on, newest first), the
   * title it had, and the newest chapter that app knew of. `matching.ts` finds it on an installed source by the site and title;
   * the chapter stands in for the NEW badge until that source has been asked.
   * Absent on everything followed from here.
   */
  origin?: { app: string; site: string; sites?: string[]; title: string; latest: string | null };
};

/**
 * One verdict about one source's claim.
 *
 * `upTo` is the chapter the source claimed when you looked, and the verdict
 * covers that claim and nothing past it. A source that later claims more has
 * made a new claim, and it is measured from the chapter you confirmed.
 */
export type SourceReview = {
  /** `sourceName:mangaId` — the same key the comparison screen uses. */
  key: string;
  upTo: number;
  verdict: 'real' | 'fake';
  at: number;
};

/** One finished chapter: its number, where it was read, and when. */
export type ReadRecord = {
  chapter: number;
  /** The source's name as the series was linked at the time, or null if it predates this. */
  source: string | null;
  mangaId: string | null;
  at: number;
};

/**
 * Where you are inside a chapter, to start again from.
 *
 * `page` and `offset` together: a page index alone is useless for a webtoon,
 * where one "page" is a strip taller than a phone is long, so `offset` is how
 * far down that page the top of the screen was, from 0 to 1. The chapter and
 * source are stored with it because the numbers are only meaningful on the copy
 * they were measured on — another source splits the same chapter into
 * different pages.
 */
export type ReadingPosition = {
  chapter: number;
  chapterId: string;
  chapterName: string;
  source: string;
  mangaId: string;
  page: number;
  offset: number;
  pages: number;
  at: number;
};

/** A series as one source knows it. `mangaId` is opaque — Suwayomi's is numeric, another's may not be. */
export type SeriesSource = {
  adapter: string;
  mangaId: string;
  /** What the source calls it, which is often not what MangaDex calls it. */
  title: string;
  sourceName: string;
};

/** What the Dashboard card lists — see `Store.shelfShow`. */
export type ShelfShow = 'all' | 'favourites' | `shelf:${string}`;

/** What the card was asked to show, or null when that is nothing it can: a shelf has to be one there is. */
export function cleanShelfShow(value: unknown, libraries: Array<{ id: string }>): ShelfShow | null {
  if (value === 'all' || value === 'favourites') return value;
  return libraries.find((l) => value === `shelf:${l.id}`) ? (value as ShelfShow) : null;
}

/**
 * How it is ordered: the Library tab's own order on this device, or a fixed one.
 *
 * The keys mirror the Library's `SortKey` and are deliberately not imported
 * from it — that file is the browser's and this is the server's, and the server
 * only ever stores the string.
 */
export type ShelfSort = 'follow' | 'read' | 'catchup' | 'updated' | 'title' | 'added';

const SHELF_SORTS: ShelfSort[] = ['follow', 'read', 'catchup', 'updated', 'title', 'added'];

/** Anything unrecognised falls back, so a hand-edited file cannot break the card. */
export function clampShelfSort(value: unknown): ShelfSort {
  return SHELF_SORTS.includes(value as ShelfSort) ? (value as ShelfSort) : 'follow';
}

/**
 * A named shelf you put series on.
 *
 * **Membership is many-to-many**, which is a choice and not the obvious one. A
 * series could have belonged to one library like a file to a folder, and that
 * is simpler to build and to answer "which one is this in". These behave like
 * tags instead: a series can be in *Reading* and *Korean* and *Favourites* at
 * once, because that is what somebody sorting nine hundred series actually
 * wants, and a single field would have made every arrangement exclusive.
 *
 * The cost is stated rather than hidden: counts overlap, so the libraries do
 * not add up to the total, and the screen says so rather than letting the
 * arithmetic look broken.
 */
export interface MangaLibrary {
  id: string;
  name: string;
  /**
   * Keep what is on it out of *Everything*.
   *
   * For the pile you do not want to look at — dropped, finished, saved for
   * later — without unfollowing it and losing where you were. The shelf is
   * still there and still one tap away; it simply stops filling the view you
   * open by default.
   *
   * **Hidden wins over every other shelf a series is on.** With many-to-many
   * membership a series can be on a hidden shelf and a visible one at once,
   * and the two say opposite things about *Everything* — so the one that
   * answers "keep this out of my way" takes it, because the other reading
   * makes hiding unreliable and an unreliable hide is worth nothing. Picking
   * the shelf itself always shows what is on it.
   */
  hidden?: boolean;
  /**
   * A shelf that fills itself (2026-12-22): what is on it is whatever passes
   * these, worked out each time it is asked (`web/rules.ts`), and no series
   * carries its id. Absent on a shelf filled by hand. **Empty is not absent**:
   * rules that would not read leave a shelf that holds nothing and says so,
   * rather than one that quietly turned into a hand-filled one.
   */
  rules?: RuleSet;
  /**
   * A display case (2026-12-22): its series in the order they were arranged,
   * which outranks every sort. Which series are on it is still
   * `Series.libraries`, as for any shelf filled by hand, so everything that asks
   * about membership is none the wiser; this says only where each one stands.
   * One on the shelf and missing here stands last, and one here and no longer
   * followed is passed over. Never beside `rules`.
   */
  order?: string[];
}

/** A list of series as sent, down to ones there are, each once. Null when it is not a list. */
export function cleanOrder(raw: unknown, series: ReadonlyArray<{ id: string }>): string[] | null {
  if (!Array.isArray(raw)) return null;
  const known = new Set(series.map((s) => s.id));
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && known.has(id)))];
}

/** Stand exactly these in a display case, in this order: the order, and each series' own list of shelves. */
export function fillCase(shelf: MangaLibrary, order: string[], series: Array<{ id: string; libraries?: string[] }>): void {
  shelf.order = order;
  const inside = new Set(order);
  for (const s of series) {
    const on = s.libraries?.includes(shelf.id) === true;
    if (inside.has(s.id) === on) continue;
    const next = on ? s.libraries!.filter((id) => id !== shelf.id) : [...(s.libraries ?? []), shelf.id];
    if (next.length > 0) s.libraries = next;
    else delete s.libraries;
  }
}

/** After a series' shelves were set from its own page: last in each display case it joined, and out of each it left. */
export function followShelves(libraries: MangaLibrary[], series: { id: string; libraries?: string[] }): void {
  for (const l of libraries) {
    if (!l.order) continue;
    const on = series.libraries?.includes(l.id) === true;
    if (on === l.order.includes(series.id)) continue;
    l.order = on ? [...l.order, series.id] : l.order.filter((id) => id !== series.id);
  }
}

/** Which series a new chapter notifies about — see `Store.releaseNudgesFor`. */
export interface ReleaseScope {
  favourites: boolean;
  shelves: string[];
}

/** What a library that never chose notifies about: its favourites. */
export const DEFAULT_RELEASE_SCOPE: ReleaseScope = { favourites: true, shelves: [] };

/**
 * The scope as stored: null (every series) when nothing is chosen, and shelves
 * that no longer exist dropped. Choosing nothing reads as "every series"
 * rather than "none", because none is what the off switch beside it is for.
 */
export function cleanReleaseScope(raw: unknown, libraries: Array<{ id: string }>): ReleaseScope | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { favourites?: unknown; shelves?: unknown };
  const known = new Set(libraries.map((l) => l.id));
  const shelves = Array.isArray(r.shelves) ? [...new Set(r.shelves.filter((id): id is string => typeof id === 'string' && known.has(id)))] : [];
  const favourites = r.favourites === true;
  return favourites || shelves.length ? { favourites, shelves } : null;
}

/** Whether a series' chapters are left unchecked for pages out of order (`Series.trustOrder`), followed or a glimpse. */
export function trustsOrder(seriesId: string): boolean {
  const store = read();
  return (store.series.find((s) => s.id === seriesId) ?? store.glimpses.find((g) => g.id === seriesId))?.trustOrder === true;
}

/**
 * Something you read without following it.
 *
 * Opening a chapter from Browse used to record nothing at all — no history, no
 * place kept — so dipping into something and coming back to it a week later
 * meant finding it again and remembering where you were. These rows exist for
 * exactly that and nothing else.
 *
 * **Deliberately not a `Series` with a flag.** 87 places in this module read
 * `store.series`, and every one of them — the release sweep, the counts, the
 * library grid, the matcher, the archive — would have had to learn to skip a
 * kind of series it had never heard of. A list of its own is a list nothing
 * reads unless it means to.
 *
 * The fields are named to match `Series` where they overlap, which is not
 * tidiness either: `/api/manga/:id/read` and the two position routes then work
 * on one of these unchanged, because they only ever touch these fields.
 */
export interface Glimpse {
  id: string;
  title: string;
  coverUrl: string | null;
  source: SeriesSource;
  readChapters: number[];
  readLog: ReadRecord[];
  /** As on `Series` — see `read-marks.ts`. */
  unreadAt?: Record<string, number>;
  addedAt: number;
  /** As on `Series`. */
  pageMargins?: 'inner' | 'outer';
  /** As on `Series`. */
  trustOrder?: true;
}

export type Store = {
  /**
   * Where Suwayomi is, when it is anywhere.
   *
   * Kept here rather than in core `settings` because core must not learn that a
   * package exists — the same rule that keeps `hidden_providers` an opaque slug.
   * Null means "not configured", which is distinct from the default URL being
   * unreachable: one is a thing you have not done, the other is a thing that is
   * broken, and they have different fixes.
   */
  suwayomiUrl: string | null;
  /**
   * Where a kept series is written, when it should not be the default.
   *
   * Null means the app's own data folder, which is the right answer until a
   * library outgrows the drive the app is installed on — an archive is the one
   * thing here that can reach hundreds of gigabytes, and the disk it belongs on
   * is a fact about the machine rather than about the app.
   *
   * An absolute path, and validated as one: a relative path would resolve
   * against the server's working directory, which Task Scheduler sets to
   * `C:\Windows\System32` — the exact trap `paths.ts` exists to describe.
   */
  archiveFolder: string | null;
  /**
   * The Suwayomi jar this app may start, when you have pointed it at one.
   *
   * Separate from `suwayomiUrl` because they are different claims: a URL says
   * where to talk to one, a jar says we may run one. Somebody with Suwayomi
   * already running as a service wants the first and not the second.
   */
  suwayomiJar: string | null;
  /**
   * May the app start and stop it?
   *
   * Off unless you say so. Starting a 166MB JVM is not something to do to
   * somebody as a side effect of opening a tab they were only browsing.
   */
  manageSuwayomi: boolean;
  /**
   * How eagerly to run it — see `SuwayomiMode`.
   *
   * Defaults to `on-demand`, which is the setting that respects this project's
   * own numbers: a 166MB JVM resident all day for something used in bursts is
   * the trade Electron was rejected over. `always` is offered because somebody
   * who reads daily would rather spend the memory than six seconds every time.
   */
  suwayomiMode: SuwayomiMode;
  /**
   * Languages whose sources a search asks, as extension language codes.
   *
   * English by default, since every source this library started with was
   * English, and changeable on the source card. Not local-only: it decides
   * which of your sources are *searched*, not what this machine runs.
   */
  readLanguages: string[];
  /**
   * Whether a new chapter also becomes a task, as well as a nudge.
   *
   * Off by default. The nudge is the point — it is what waits for a stopping
   * point and tells you — while a task per chapter turns the task list into a
   * reading log, and one that grows by every chapter of every series you follow.
   * Somebody who wants the chapter to sit on the Dashboard until ticked off can
   * say so; nobody should have to clear a list of chapters to find their tasks.
   */
  releaseTasks: boolean;
  /**
   * How many chapters ahead to fetch while you read, 0 to 3.
   *
   * The page cache fills *behind* you — a chapter is kept once you open it — so
   * going back was instant and going forward was not, which is the direction
   * people actually read in. One chapter ahead means the next one opens from
   * disk, through a source that may be slow and a Suwayomi that may be asleep.
   *
   * **One by default**, because that is the chapter you are nearly certainly
   * about to open, and it costs one chapter of somebody else's bandwidth for
   * one you were going to ask for anyway. Reading two ahead is a guess, and
   * three is a guess that costs three.
   *
   * **Three at most, because the cache keeps ten.** Prefetching further would
   * spend your history on chapters you have not read: at three ahead, seven of
   * the ten are still chapters you actually opened. A bound here is a bound on
   * how much of the cache a guess may take.
   *
   * **Zero is genuinely off** — nothing is fetched and nothing is queued, which
   * is the setting somebody on a metered connection is choosing.
   */
  readAheadChapters: number;
  /**
   * What the Dashboard card shows: your whole shelf, only the starred ones, or
   * one shelf (`shelf:<id>`), which reads as `all` once that shelf is removed.
   *
   * `all` by default rather than `favourites`, because a fresh install has
   * nothing starred and a card that opens empty is a card you take off again.
   */
  shelfShow: ShelfShow;
  /**
   * How the Dashboard card is ordered.
   *
   * **`follow` is the default and means "whatever the Library tab is set to on
   * this device"** — which is `localStorage`, so the PC and the phone can
   * differ, exactly as their Library tabs already do. That is one control in
   * two places, which is what "based on the current sorting" asks for.
   *
   * Pinning an order instead stores it *here*, on the server, so a pinned card
   * agrees across devices. The storage follows the wish rather than the other
   * way round: "keep these in step" is per device because the thing it follows
   * is, and "I want this one order" is shared because you said it once about
   * the card itself.
   */
  shelfSort: ShelfSort;
  /**
   * "New chapters on top" for the card — **only consulted when the sort is
   * pinned.**
   *
   * In `follow` the box comes from the Library tab on that device, along with
   * the order, because the two are one control there and reading half of it
   * from here would make the card disagree with the screen it claims to
   * follow. Pinned, the card is self-contained and this is its own answer, kept
   * on the server so every device draws it the same way.
   *
   * On by default, matching the Library's own default.
   */
  shelfNewFirst: boolean;
  /** The card's own "Favourites on top", pinned only, like the box above. Off by default. */
  shelfFavFirst: boolean;
  /** The rows on the manga screen's Home (`web/home-rows.ts`), or null while nobody has changed them. */
  home: HomeRow[] | null;
  /**
   * Whether a new chapter raises a nudge at all. On unless switched off, which
   * is what it always did. Off, chapters are still noticed and recorded — the
   * NEW badge, "last updated" and the release log all carry on — and nothing
   * waits on the Dashboard or interrupts you about them.
   */
  releaseNudges: boolean;
  /**
   * Which series a new chapter notifies about, when `releaseNudges` is on:
   * null for every one you follow, else your favourites, the series on the
   * named shelves, or both (either is enough). Asked for on 2026-11-09. Only
   * the notification is narrowed: every chapter is still recorded, and the
   * task switch is its own. A hidden shelf still wins (`isPutAway`).
   *
   * **Favourites only by default** (2026-11-28, Blake's choice): a new
   * library, or one that never had the setting, starts there; a library that
   * chose, every series included, keeps its choice, since a stored null is a
   * choice and an absent one is not.
   */
  releaseNudgesFor: ReleaseScope | null;
  /**
   * Whether installed extensions update themselves once a day while Suwayomi
   * is running. On unless switched off, which is what it always did; off, they
   * update only from the button on Manage extensions.
   */
  autoUpdateExtensions: boolean;
  /**
   * Whether a series whose source has failed for two days running is switched
   * to another source that has it (`autoSwitch` in `find-sources.ts`). On
   * unless switched off on More; asked for on 2026-11-09 when MangaHub shut
   * apps out and 192 series stopped updating at once.
   */
  autoSwitchSources: boolean;
  /**
   * Rules that add to the Local collection by themselves (`autoKeep` in
   * `index.ts`, run by the release sweep): every favourite, and anything you
   * rate this or higher. Both off unless chosen.
   */
  autoKeepFavourites: boolean;
  autoKeepMinRating: number | null;
  /**
   * Whether friends' copies on this PC see your ratings, and you theirs on the
   * same terms. Off unless chosen: what you thought of something is yours to
   * share. See `/api/manga/host/ratings`.
   */
  shareRatingsWithCopies: boolean;
  /**
   * Whether the ratings shared, with copies and with linked servers alike,
   * include series on a hidden shelf. Off unless chosen: a shelf is hidden to
   * keep it out of sight, and a rating shared by name says you read it.
   */
  shareHiddenRatings: boolean;
  /** The same for the Local collection and the chapter catalogue, with linked servers (`hidden.ts`). Off unless chosen. */
  shareHiddenCollection: boolean;
  /**
   * How the Local collection keeps pictures: as the source sent them, or made
   * smaller (`compress.ts`). Only chapters kept from then on; what is kept
   * already stays as it is. The host's, since only the host writes the store.
   */
  archiveQuality: Quality;
  /**
   * The source the Browse tab lists from, and whose results a search puts first.
   * An opaque source id; one that is no longer installed is simply not found,
   * and the tab falls back to the first source it has.
   */
  browseSource: string | null;
  /**
   * Sources left out of searching, browsing and finding imports: one that has
   * stopped working, or one you would rather not read from. By id, with the
   * name kept so the screen can say which without asking Suwayomi.
   */
  ignoredSources: Array<{ id: string; name: string }>;
  /**
   * The shelves, in the order they were made.
   *
   * No default is created: an install with none behaves exactly as it did
   * before they existed, which is one library called "everything you follow".
   */
  libraries: MangaLibrary[];
  series: Series[];
  /**
   * Read, not followed — see `Glimpse`.
   *
   * Never checked for new chapters, never counted, on no shelf. History is the
   * only place these appear, and following one moves it into `series`.
   */
  glimpses: Glimpse[];
  /** Raised-and-linked releases, so a task you deleted is never recreated. */
  links: ReleaseLink[];
};

/**
 * One chapter we have already told you about.
 *
 * Exactly the `integration_task_links` idea, kept here rather than in that
 * table because the table belongs to a different package and two modules
 * writing one table is the `cache.json` collision one level up.
 *
 * `taskId: null` means "raised once, and there is no task" — because the task
 * was deleted, or because chapters were not being made into tasks — a decision,
 * not a gap, and never acted on again. Without that, deleting the task for a chapter
 * you have read recreates it on the next poll, within the half hour, with
 * nothing on screen to explain why.
 */
export type ReleaseLink = {
  seriesId: string;
  chapter: string;
  taskId: string | null;
  /**
   * The nudge raised for it, so reading the chapter can cancel a nudge still
   * waiting. With a task, finishing the task did that; without one, this does.
   * Absent on links written before it existed.
   */
  nudgeId?: string | null;
  raisedAt: number;
};

/**
 * A fresh empty store, built anew on every call.
 *
 * It was a module-level constant copied with `{ ...EMPTY }`, and a spread is
 * shallow: the copy shared the constant's `series` array, so adding a series to
 * a library with no file yet pushed onto the *default itself*. Harmless while the
 * file then existed — and wrong the moment it was deleted with the server
 * running, when the next read handed back a library with somebody's old series
 * already in it. Test clean-up in this module did exactly that, repeatedly.
 */
/** The most chapters that may be fetched ahead — see `Store.readAheadChapters`. */
export const MAX_READ_AHEAD = 3;

/** 0 to 3, whole chapters, defaulting to one. Anything else is not a number. */
export function clampReadAhead(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  return Math.min(MAX_READ_AHEAD, Math.max(0, Math.round(value)));
}

function emptyStore(): Store {
  return {
    suwayomiUrl: null,
    archiveFolder: null,
    suwayomiJar: null,
    manageSuwayomi: false,
    suwayomiMode: 'on-demand',
    readLanguages: [...DEFAULT_LANGUAGES],
    releaseTasks: false,
    readAheadChapters: 1,
    shelfShow: 'all',
    shelfSort: 'follow',
    shelfNewFirst: true,
    shelfFavFirst: false,
    home: null,
    releaseNudges: true,
    releaseNudgesFor: { ...DEFAULT_RELEASE_SCOPE, shelves: [] },
    autoUpdateExtensions: true,
    autoSwitchSources: true,
    autoKeepFavourites: false,
    autoKeepMinRating: null,
    shareRatingsWithCopies: false,
    shareHiddenRatings: false,
    shareHiddenCollection: false,
    archiveQuality: 'original',
    browseSource: null,
    libraries: [],
    glimpses: [],
    ignoredSources: [],
    series: [],
    links: [],
  };
}

/**
 * The stand-in for a Suwayomi jar on a guest copy, which runs none.
 *
 * On a guest (plan A) the host's Suwayomi is the source, woken through
 * `HostSuwayomi` in `process.ts`. Every route already asks
 * `manageSuwayomi && suwayomiJar` before waking a source, so a guest's store
 * reads as managed with this in place of a path, and those routes wake the
 * host's without each learning about copies. Extensions never update
 * themselves from a guest: the host does that once for everyone.
 */
export const HOST_SUWAYOMI = 'host';

/** A rating: a whole number from 1 to 10. Anything else reads as unrated. */
export function isRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10;
}

export function read(): Store {
  const store = readStored();
  rememberLanguages(store.readLanguages);
  if (!isGuest) return store;
  return {
    ...store,
    suwayomiUrl: null,
    suwayomiJar: HOST_SUWAYOMI,
    manageSuwayomi: true,
    suwayomiMode: 'on-demand',
    autoUpdateExtensions: false,
  };
}

/**
 * Where the Local collection is kept, as the library last said. `archiveRoot`
 * is asked several times for every kept page and series, and answering it with
 * a whole `read()` parsed 2.5MB each time: 8ms, times two for each of 923
 * series in `promoteFullyKept`, was seven seconds with the server answering
 * nothing. Set by every good read and every write; a read that failed says
 * nothing about it, so it never moves the collection back to the default.
 */
let archiveFolder: string | null | undefined;
export function archiveFolderNow(): string | null {
  if (archiveFolder === undefined) archiveFolder = read().archiveFolder;
  return archiveFolder;
}
const folderIn = (parsed: Partial<Store>): string | null =>
  typeof parsed.archiveFolder === 'string' && parsed.archiveFolder.trim() ? parsed.archiveFolder : null;

function readStored(): Store {
  if (!existsSync(STORE)) return emptyStore();
  try {
    const parsed = JSON.parse(readFileSync(STORE, 'utf8').replace(/^\uFEFF/, '')) as Partial<Store>;
    archiveFolder = folderIn(parsed);
    return {
      suwayomiUrl: typeof parsed.suwayomiUrl === 'string' && parsed.suwayomiUrl ? parsed.suwayomiUrl : null,
      suwayomiJar: typeof parsed.suwayomiJar === 'string' && parsed.suwayomiJar ? parsed.suwayomiJar : null,
      manageSuwayomi: parsed.manageSuwayomi === true,
      suwayomiMode: parsed.suwayomiMode === 'always' ? 'always' : 'on-demand',
      readLanguages:
        Array.isArray(parsed.readLanguages) && parsed.readLanguages.every((l) => typeof l === 'string')
          ? parsed.readLanguages
          : [...DEFAULT_LANGUAGES],
      releaseTasks: parsed.releaseTasks === true,
      /*
       * Clamped on read rather than trusted. This file is the one place a
       * hand-edited manga.json is made sense of, and a 50 here would be fifty
       * chapters of somebody else's bandwidth fetched from one tap.
       */
      readAheadChapters: clampReadAhead(parsed.readAheadChapters),
      shelfShow: cleanShelfShow(parsed.shelfShow, Array.isArray(parsed.libraries) ? parsed.libraries : []) ?? 'all',
      shelfSort: clampShelfSort(parsed.shelfSort),
      shelfNewFirst: parsed.shelfNewFirst !== false,
      shelfFavFirst: parsed.shelfFavFirst === true,
      home: cleanHome(parsed.home, Array.isArray(parsed.libraries) ? parsed.libraries : []),
      archiveFolder,
      releaseNudges: parsed.releaseNudges !== false,
      releaseNudgesFor:
        'releaseNudgesFor' in parsed
          ? cleanReleaseScope(parsed.releaseNudgesFor, Array.isArray(parsed.libraries) ? parsed.libraries : [])
          : { ...DEFAULT_RELEASE_SCOPE, shelves: [] },
      autoUpdateExtensions: parsed.autoUpdateExtensions !== false,
      autoSwitchSources: parsed.autoSwitchSources !== false,
      autoKeepFavourites: parsed.autoKeepFavourites === true,
      autoKeepMinRating: isRating(parsed.autoKeepMinRating) ? parsed.autoKeepMinRating : null,
      shareRatingsWithCopies: parsed.shareRatingsWithCopies === true,
      shareHiddenRatings: parsed.shareHiddenRatings === true,
      shareHiddenCollection: parsed.shareHiddenCollection === true,
      archiveQuality: isQuality(parsed.archiveQuality) ? parsed.archiveQuality : 'original',
      browseSource: typeof parsed.browseSource === 'string' && parsed.browseSource ? parsed.browseSource : null,
      glimpses: Array.isArray(parsed.glimpses)
        ? parsed.glimpses.map((g) => ({
            ...g,
            readChapters: Array.isArray(g.readChapters) ? g.readChapters : [],
            readLog: Array.isArray(g.readLog) ? g.readLog : [],
            coverUrl: g.coverUrl ?? null,
          }))
        : [],
      libraries: Array.isArray(parsed.libraries)
        ? parsed.libraries
            .filter(
              (l: unknown): l is MangaLibrary =>
                typeof (l as MangaLibrary)?.id === 'string' && typeof (l as MangaLibrary)?.name === 'string'
            )
            .map(({ order, ...l }) => {
              if (l.rules !== undefined) return { ...l, rules: cleanRules(l.rules) ?? { match: 'all' as const, rules: [] } };
              // An order that would not read is an empty one: still a display case, in the order things joined it.
              return order === undefined ? l : { ...l, order: Array.isArray(order) ? order.filter((id): id is string => typeof id === 'string') : [] };
            })
        : [],
      ignoredSources: Array.isArray(parsed.ignoredSources)
        ? parsed.ignoredSources.filter(
            (x): x is { id: string; name: string } =>
              typeof x === 'object' && x !== null && typeof x.id === 'string' && typeof x.name === 'string'
          )
        : [],
      /*
       * Every optional field is filled in, not merely trusted.
       *
       * A row written before a field existed has it `undefined`, not `null`, and
       * the two are not interchangeable to code that tests `=== null` \u2014 which is
       * how `totalChapters` would have rendered as "ch 23 \u00B7 undefined written"
       * on a store that predated it. This file is a schema whether or not it is
       * a table, and it gains fields; normalising here is what stops every
       * reader downstream having to remember that.
       */
      series: (Array.isArray(parsed.series) ? parsed.series : []).map((s) => ({
        ...s,
        latestChapter: s.latestChapter ?? null,
        totalChapters: s.totalChapters ?? null,
        checkedAt: s.checkedAt ?? null,
        error: s.error ?? null,
        /*
         * A row already failing before `failingSince` existed counts from when its
         * source last answered: MangaHub's series had been failing for a day when
         * this shipped, and starting them all at "now" would have hidden that.
         */
        ...(s.error && typeof s.failingSince !== 'number' ? { failingSince: s.sourceCheckedAt ?? s.checkedAt ?? Date.now() } : {}),
        coverUrl: s.coverUrl ?? null,
        source: s.source ?? null,
        sourceChapter: s.sourceChapter ?? null,
        sourceCheckedAt: s.sourceCheckedAt ?? null,
        readChapters: Array.isArray(s.readChapters) ? s.readChapters : [],
        readLog: Array.isArray(s.readLog) ? s.readLog : [],
        reviews: Array.isArray(s.reviews) ? s.reviews : [],
        // Only `true` survives, so a stray `"yes"` in a hand-edited file is a no.
        ...(s.favourite === true ? { favourite: true as const } : {}),
        ...(isRating(s.rating) ? { rating: s.rating } : {}),
        ...(s.primary === 'kept' || s.primary === 'source' ? { primary: s.primary } : { primary: undefined }),
        ...(Array.isArray(s.excludedSources)
          ? { excludedSources: s.excludedSources.filter((n: unknown): n is string => typeof n === 'string') }
          : {}),
        ...(Array.isArray(s.libraries) && s.libraries.some((l: unknown) => typeof l === 'string')
          ? { libraries: s.libraries.filter((l: unknown): l is string => typeof l === 'string') }
          : {}),
      })),
      links: Array.isArray(parsed.links) ? parsed.links : [],
    };
  } catch {
    // A cache and a list, not a source of truth for anything irreplaceable.
    // Refusing to serve the screen over a stray comma would take away the only
    // place you could fix it.
    return emptyStore();
  }
}

/**
 * Written through a temporary file and renamed.
 *
 * Unlike the weather store this one holds something you built by hand, and a
 * process dying mid-write would leave a truncated file that `read` would treat
 * as empty — silently losing the library. `rename` is atomic on both Windows and
 * POSIX, so the file is either the old one or the new one.
 */
export function write(next: Store): void {
  // When each series started failing, kept here so every way of recording a failure keeps it: see `Series.failingSince`.
  const now = Date.now();
  for (const s of next.series) {
    if (s.error) {
      if (typeof s.failingSince !== 'number') s.failingSince = now;
    } else if (s.failingSince !== undefined) delete s.failingSince;
  }
  writeFileAtomic(STORE, `${JSON.stringify(next, null, 2)}\n`);
  rememberLanguages(next.readLanguages);
  archiveFolder = folderIn(next);
}

/* ---- reading positions, in a file of their own ---- */

/**
 * Where you are in each series, kept apart from the library.
 *
 * The library file is written when something is *decided* — a series added, a
 * chapter finished — and this note at the top of `readChapters` has always said
 * per-page position is the case that file is wrong for. So it is not in it: a
 * position is saved every few seconds while you read, and rewriting the whole
 * library that often would put every series you follow at risk each time for
 * the sake of a scroll offset. This file holds one small record per series, is
 * written the same atomic way, and losing it costs a place in a chapter.
 */
const POSITIONS = join(dataDir, 'manga-positions.json');

export function readPositions(): Record<string, ReadingPosition> {
  if (!existsSync(POSITIONS)) return {};
  try {
    const parsed = JSON.parse(readFileSync(POSITIONS, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, ReadingPosition>) : {};
  } catch {
    return {};
  }
}

/** Set one series' position, or clear it with null. Returns the one it replaced. */
export function writePosition(seriesId: string, position: ReadingPosition | null): ReadingPosition | null {
  const all = readPositions();
  const before = all[seriesId] ?? null;
  if (position) all[seriesId] = position;
  else delete all[seriesId];
  writeFileAtomic(POSITIONS, `${JSON.stringify(all)}\n`);
  return before;
}

export function newSeries(
  fields: Omit<
    Series,
    | 'id'
    | 'addedAt'
    | 'checkedAt'
    | 'error'
    | 'latestChapter'
    | 'totalChapters'
    | 'source'
    | 'sourceChapter'
    | 'sourceCheckedAt'
    | 'readChapters'
    | 'readLog'
    | 'reviews'
  >
): Series {
  return {
    ...fields,
    id: randomUUID(),
    latestChapter: null,
    totalChapters: null,
    source: null,
    sourceChapter: null,
    sourceCheckedAt: null,
    readChapters: [],
    readLog: [],
    reviews: [],
    checkedAt: null,
    error: null,
    addedAt: Date.now(),
  };
}

/** Already in the library? Compared on MangaDex id, which is the one we always have. */
export function findExisting(store: Store, ids: SeriesIds): Series | undefined {
  return store.series.find(
    (s) =>
      (ids.mangadexId && s.mangadexId === ids.mangadexId) ||
      (ids.muId && s.muId === ids.muId) ||
      (ids.malId && s.malId === ids.malId)
  );
}

/** Have we already raised this chapter of this series? */
export function alreadyRaised(store: Store, seriesId: string, chapter: string): boolean {
  return store.links.some((l) => l.seriesId === seriesId && l.chapter === chapter);
}

/**
 * Chapters deleted as wrong that the source has since withdrawn (2026-12-24):
 * the newest seen goes back to the newest there is, and they no longer count as
 * announced. MangaFox listed a chapter 128 beside 110 of a series and took it
 * down again; with 128 left as the newest seen, 111 to 128 would each have come
 * out in silence. A place left in one is a place nowhere, so it goes too.
 */
export function forgetRelease(seriesId: string, chapters: readonly number[], newest: number): void {
  const store = read();
  const row = store.series.find((s) => s.id === seriesId);
  if (!row) return;
  const wrong = new Set(chapters);
  if (row.latestChapter !== null && Number(row.latestChapter) > newest && wrong.has(Number(row.latestChapter))) row.latestChapter = String(newest);
  if (row.sourceChapter !== null && row.sourceChapter > newest && wrong.has(row.sourceChapter)) row.sourceChapter = newest;
  store.links = store.links.filter((l) => l.seriesId !== seriesId || !wrong.has(Number(l.chapter)));
  write(store);
  const place = readPositions()[seriesId];
  if (place && wrong.has(place.chapter)) writePosition(seriesId, null);
}
