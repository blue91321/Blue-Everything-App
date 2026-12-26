/**
 * Talking to this package's own endpoints.
 *
 * Its own thin client rather than entries on `api` in core, because core must
 * not know a package exists — the same rule that keeps `hidden_providers` an
 * opaque slug and `tasks.source` an unvalidated string. What it borrows from
 * core is `getToken`, since every `/api/` call needs the bearer token and there
 * is no sense keeping a second copy of where it is stored.
 */
import { apiRequest, getToken } from '@app/api';
import { cachedResponse, fetchPage, removeChapter, replaceSavedPage, savedPages } from './offline-store';
import { blobOriginal, noteOriginal, objectUrlFor, readOriginalSize } from './original-size';
import { blobIsWholeImage } from './image-bytes';
import { beginTransfer, readingLevel, withQuality } from './quality';
import { keptBlob } from '@app/offline-sync';
import type { HomeRow } from './home-rows';
import type { RuleSet, ShelfDef } from './rules';

export type SeriesStatus = 'ongoing' | 'completed' | 'hiatus' | 'cancelled' | 'unknown';

export interface SeriesSummary {
  id: string;
  title: string;
  /** Names it went by before linking renamed it. Optional: an older server does not send them. */
  altTitles?: string[];
  status: SeriesStatus;
  latestChapter: string | null;
  totalChapters: number | null;
  chapterLabel: string;
  chapterTitle: string;
  checkedAt: number | null;
  error: string | null;
  /** Since when its checks have failed. Optional: an older server does not send it. */
  failingSince?: number | null;
  /** When an automatic switch last found no other source. */
  switchTriedAt?: number | null;
  /** The source it was last switched away from, when and why. */
  switchedFrom?: { sourceName: string; at: number; why: string; automatic: boolean } | null;
  addedAt: number;
  /** Starred. Optional: an older server does not send it. */
  favourite?: boolean;
  /** Your rating, 1 to 10, or null. Absent from an older server. */
  rating?: number | null;
  /** Which shelves it is on, by id. Absent means none — see `Series.libraries`. */
  libraries?: string[];
  coverPath: string | null;
  url: string | null;
  malId: number | null;
  anilistId: number | null;
  watching: boolean;
  notWatchingBecause: string | null;
  source: { adapter: string; sourceName: string; title: string; mangaId: string } | null;
  /** Your verdicts on sources that claimed to be ahead. Optional: an older server does not send them. */
  reviews?: SourceReview[];
  /** Where it is read from first: the Local collection, or its source. Optional: an older server does not send it. */
  primary?: 'kept' | 'source' | null;
  /** Sources left out as backups. Optional: an older server does not send them. */
  excludedSources?: string[];
  /** Where you are in it, on the library list. Optional for the same reason. */
  position?: ReadingPosition | null;
  /** The newest chapter as a number — the bar under each cover. The rest are for the grid's badge and sorting. */
  latestNumber?: number | null;
  /** The furthest chapter finished. */
  readUpTo?: number | null;
  /** When its newest chapter came out: its source's date, else when this app noticed it. */
  lastReleaseAt?: number | null;
  /** Days between its recent releases, or null when too few are dated. Absent from an older server, as are the days. */
  updateGap?: number | null;
  /** The weekdays it usually lands on, 0 for Sunday. */
  updateDays?: number[];
  /** When you last read any of it. */
  lastReadAt?: number | null;
  /** Brought in from another app: which, and the site it was last read on there. */
  origin?: { app: string; site: string };
  /** Genres from its source. Absent until they have been asked for. */
  tags?: string[];
  /** Kept on the PC, every chapter: by any copy, since the PC keeps one store for all. Absent from an older server. */
  kept?: boolean;
}

/** What was read in Manga Reader, from the backup — see `old-history.ts` on the server. */
export interface OldHistorySearch {
  available: boolean;
  total: number;
  matches: Array<{
    title: string;
    sites: string[];
    chaptersRead: number;
    furthest: number | null;
    lastChapter: string | null;
    lastReadAt: number | null;
    favourite: boolean;
    /** The series in your library now, if it is. */
    following: string | null;
  }>;
}

/** The chapter catalogue — see `catalogue.ts` on the server. */
export interface CatalogueCopyProfile {
  entries: number;
  distinct: number;
  first: number | null;
  latest: number | null;
  missing: number;
  newestUpload: number | null;
}

/** A linked server, as Browse lists it: whether it shares its Local collection with this one, and copying. */
export interface LinkedPeer {
  id: string;
  name: string;
  collection: boolean;
  copy: boolean;
  problem: string | null;
}
export interface LinkedSeriesRow {
  mangaId: string;
  title: string;
  sourceName: string;
  complete: number;
  copied: boolean;
}
export interface LinkedChapter {
  id: string;
  number: number;
  name: string;
  pages: number;
}
export interface LinkedSeriesPage {
  peer: { id: string; name: string; copy: boolean };
  title: string;
  sourceName: string;
  chapters: LinkedChapter[];
  /** This server's copy of it, if one was made. */
  copy: { chapters: number; complete: number } | null;
}
export interface CopiedSeries {
  seriesId: string;
  title: string;
  of: { id: string; name: string; mangaId: string; sourceName: string };
  chapters: number;
  complete: number;
  stillLinked: boolean;
}

export interface KnownCopy {
  mangaId: string;
  sourceId: string;
  sourceName: string;
  lang: string;
  title: string;
  current: boolean;
  profile: CatalogueCopyProfile | null;
  countedAt: number | null;
  /** Counted by a linked server, by its name. */
  via?: string | null;
}

export interface CatalogueState {
  state: {
    running: boolean;
    kind: 'check' | 'map' | null;
    phase: 'starting' | 'seeding' | 'naming' | 'searching' | 'counting' | 'mapping' | 'done';
    total: number;
    done: number;
    found: number;
    ahead: number;
    sources: number;
    startedAt: number | null;
    finishedAt: number | null;
    problem: string | null;
    stopping: boolean;
    held: { source: string; until: number; why: string }[];
    dropped: { source: string; why: string }[];
    automatic: boolean;
  };
  settings: { nudge: boolean; background: boolean; automatic: boolean };
  /** False on a friend's copy, which does not check by itself. */
  automaticHere: boolean;
  /** Stopped by hand: the automatic check waits until then. */
  autoPausedUntil: number | null;
  sources: Array<{
    id: string;
    name: string;
    series: number;
    mapped: boolean;
    mappedAt: number | null;
    mapping: { pages: number } | null;
    why: string | null;
    latestAt: number | null;
  }>;
  /** Copies with a chapter count. */
  counted: number;
  /** Series with a source. */
  library: number;
  /** Of those, how many have another source's count known. */
  withOthers: number;
  ahead: Array<{
    id: string;
    title: string;
    own: number | null;
    ownSource: string | null;
    best: { source: string; mangaId: string; latest: number | null; distinct: number; at: number; via?: string };
    others: number;
  }>;
  seededAt: number | null;
}

/** Finding a source for every series without one — see `find-sources.ts` on the server. */
export interface FindSourcesState {
  running: boolean;
  /** Absent from a server older than switching. */
  mode?: 'unlinked' | 'gone';
  total: number;
  done: number;
  linked: number;
  notFound: number;
  failed: number;
  recent: string[];
  finishedAt: number | null;
  problem: string | null;
  unlinked: number;
  /** Series whose source has lost them. Absent from a server older than switching. */
  gone?: number;
}

/** FlareSolverr on this PC: installed or not, running or not, and how a download is going. */
/** The test series' switch, and how Test B fails: its pages, its source, or the series gone. */
export interface TestSourceState {
  on: boolean;
  bMode: 'pages' | 'down' | 'gone';
  /** False off this PC, or on a friend's copy: the card is not shown. */
  available: boolean;
}

export interface FlareState {
  installed: boolean;
  version: string | null;
  bytes: number | null;
  running: boolean;
  lastUsedAt: number | null;
  installing: { step: string; received: number; total: number | null } | null;
  problem: string | null;
  unavailable: string | null;
}

/** A source left out of searching and browsing. */
export interface IgnoredSource {
  id: string;
  name: string;
}

/** One line of the History tab — a chapter finished, or the one you are partway through. */
export interface HistoryEntry {
  seriesId: string;
  title: string;
  coverPath: string | null;
  chapter: number;
  chapterName: string | null;
  source: string | null;
  at: number;
  kind: 'read' | 'reading';
  page: number | null;
  pages: number | null;
  /** Whether it is in your library. Optional: an older server sends only followed ones. */
  following?: boolean;
  /** The source's own id, on a not-following row — enough to open its details card. */
  sourceMangaId?: string;
}

/** Your place inside a chapter — see `ReadingPosition` on the server. */
export interface ReadingPosition {
  chapter: number;
  chapterId: string;
  chapterName: string;
  source: string;
  mangaId: string;
  page: number;
  /** How far down that page, 0 to 1. */
  offset: number;
  pages: number;
  at: number;
}

/** One verdict about one source's claim to be ahead — see `SourceReview` on the server. */
export interface SourceReview {
  key: string;
  upTo: number;
  verdict: 'real' | 'fake';
  at: number;
}

export interface SourceHealth {
  reachable: boolean;
  sources: string[];
  /** Languages the installed sources cover, most sources first. Optional: older servers omit it. */
  languages?: Array<{ code: string; count: number }>;
  problem: string | null;
}

/** What one source search asked, as well as what it found. */
export interface SourceSearch {
  results: SourceMatch[];
  /** How many sources were asked. Optional: an older server does not say. */
  searched?: number;
  /** How many were left out by language. */
  skipped?: number;
  /** The languages the search was limited to, or null when it asked every one. */
  languages?: string[] | null;
  /** The saved setting, which a one-off wide search does not change. */
  readLanguages?: string[];
  /** Every language the installed sources cover, most sources first. */
  available?: Array<{ code: string; count: number }>;
  /** Every name the series was searched under (its title, then others such as the English one). An older server does not say. */
  queries?: string[];
}

/**
 * How eagerly the app runs a source it manages.
 *
 * `on-demand` keeps a 166MB JVM off the machine for the hours you are not
 * reading, at six seconds when you are. `always` spends the memory to make
 * opening a chapter instant.
 */
export type SuwayomiMode = 'on-demand' | 'always';

export interface SourceExtension {
  pkg: string;
  name: string;
  lang: string;
  version: string;
  installed: boolean;
  hasUpdate: boolean;
  nsfw: boolean;
  iconUrl: string | null;
}

export interface ExtensionList {
  extensions: SourceExtension[];
  repos: string[];
  /** Offered by name, because a fresh Suwayomi has none and finds nothing. */
  suggestedRepo: string;
  /** By package: series linked to its sources, chapters read there, and the sources. Absent from an older server. */
  usage?: Record<string, ExtensionUsage>;
  /** Packages flagged to install later: asked for by a guest copy, or flagged from before any device could install. */
  flagged?: string[];
  /** By package, which guest copies asked for it (plan A). The host's screen lists them. */
  askedBy?: Record<string, string[]>;
  /** This is a guest copy: it asks the host for sources rather than managing them. */
  onHost?: boolean;
  readLanguages?: string[];
  /** Whether they update themselves once a day. Absent from an older server. */
  autoUpdate?: boolean;
  /** When they last updated, by themselves or from the button, and what that did. */
  lastCheck?: { at: number; note: string } | null;
}

export interface ExtensionUsage {
  series: number;
  chapters: number;
  sources: Array<{ id: string; name: string; lang: string }>;
}

/** How "Set up manga" is getting on — see `server/setup.ts`. */
export interface SetupState {
  running: boolean;
  step: string | null;
  received: number;
  total: number | null;
  done: boolean;
  problem: string | null;
  /** What the last run did, in words. Absent from an older server. */
  result?: string | null;
  /** When extensions last updated themselves (once a day while Suwayomi runs), and what it did. */
  lastExtensionCheck?: { at: number; note: string } | null;
}

/** What the app's own Suwayomi process is doing, when it is managing one. */
export type ManagedState =
  | { state: 'off' }
  | { state: 'starting'; since: number }
  | { state: 'running'; since: number; pid: number | null }
  | { state: 'failed'; problem: string };

export interface SourceState {
  configured: boolean;
  url: string | null;
  defaultUrl: string;
  /** Languages whose sources a search asks. Optional: an older server does not send it. */
  readLanguages?: string[];
  /** The jar this app may run, when one has been chosen. */
  jar: string | null;
  /** May the app start and stop it? */
  manage: boolean;
  /** How eagerly, when it does. */
  mode: SuwayomiMode;
  managed: ManagedState;
  /** Jars found lying around, offered only while none is chosen. */
  foundJars: string[];
  /**
   * Null when nothing is configured **or** when we manage it and it is simply
   * off — the resting state, which is not the same as unreachable.
   */
  health: SourceHealth | null;
  /**
   * A guest copy (plan A): it reads through the host's Suwayomi, which the host
   * sets up, starts and updates. Absent from an older server.
   */
  onHost?: boolean;
}

export interface SourceChapter {
  id: string;
  number: number;
  name: string;
  uploadedAt: number | null;
  scanlator: string | null;
  read: boolean;
  /** The source it was read on, when that was recorded. */
  readOn?: string | null;
  /** In a list read from the Local collection: whether this one is kept (else it is read from the source). */
  kept?: boolean;
  /** In a list read from the Local collection: when this one was kept. */
  keptAt?: number | null;
  /** The PC's reading cache has pictures of it. Absent from an older server. */
  cached?: boolean;
}

export interface ChapterList {
  seriesTitle: string;
  sourceName: string;
  /** The linked copy's id, to tell whether a saved place was measured on it. */
  mangaId?: string;
  position?: ReadingPosition | null;
  /** `kept` when the list is the Local collection's, which is read from first (Source management). */
  primary?: 'kept';
  chapters: SourceChapter[];
}

export interface SourceMatch {
  id: string;
  title: string;
  sourceName: string;
  /** The source's language code. Optional: an older server does not send it. */
  lang?: string | null;
  url: string | null;
  thumbnailUrl: string | null;
  /** How well the title answers the search, 0–100. Optional for the same reason. */
  score?: number;
}

/** The shape of one source's chapter list — see `profileChapters` on the server. */
export interface ChapterProfile {
  entries: number;
  distinct: number;
  first: number | null;
  latest: number | null;
  latestChapterId: string | null;
  missing: number;
  missingSample: number[];
  newestUpload: number | null;
}

/** Whether a chapter's pages are real — see `judgePages` on the server. */
export interface PageCheck {
  pages: number;
  state: 'fine' | 'suspicious' | 'broken';
  problem: string | null;
}

/* ---- browsing: see `server/browse.ts` for why each of these is shaped so ---- */

export interface BrowseSource {
  id: string;
  name: string;
  lang: string;
  /** Not every source keeps a list of recent releases. */
  supportsLatest: boolean;
}

export interface BrowseState {
  /** The sources in the languages you read. */
  sources: BrowseSource[];
  selected: string | null;
  readLanguages: string[];
  /** Every source installed, whatever its language. */
  installed: number;
}

export interface BrowseResult extends SourceMatch {
  sourceId?: string;
  coverPath: string | null;
  /** The id of a series you follow that this is — by this copy, or by name. */
  following: string | null;
  /** That series has no source yet, so reading this copy would link it. */
  unlinked?: boolean;
  /**
   * How many chapters it has, as Suwayomi has stored them; null when it has
   * not fetched them yet (ask `browse.chapters`). Absent from an older server.
   */
  chapters?: number | null;
}

/** A filter as a source declares it. Redeclared by hand, as `api.ts` does, since the PWA imports nothing from the server. */
export type SourceFilter =
  | { kind: 'checkbox'; name: string; default: boolean }
  | { kind: 'tristate'; name: string; default: TriState }
  | { kind: 'select'; name: string; values: string[]; default: number }
  | { kind: 'sort'; name: string; values: string[]; default: { index: number; ascending: boolean } | null }
  | { kind: 'text'; name: string; default: string }
  | { kind: 'group'; name: string; filters: SourceFilter[] }
  | { kind: 'header'; name: string }
  | { kind: 'separator' };

export type TriState = 'ignore' | 'include' | 'exclude';

export type FilterChange = {
  position: number;
  inner?: number;
  checkbox?: boolean;
  tristate?: TriState;
  select?: number;
  sort?: { index: number; ascending: boolean };
  text?: string;
};

export interface ResultGroup {
  key: string;
  title: string;
  score: number;
  /** Whether the source you browse from has it. */
  preferred: boolean;
  entries: BrowseResult[];
  following: string | null;
}

export interface GroupedSearch {
  groups: ResultGroup[];
  searched: number;
  skipped: number;
  preferred: { id: string; name: string } | null;
  preferredProblem: string | null;
  filtersApplied: number;
  filtersDropped: number;
  onlyPreferred: boolean;
  languages: string[] | null;
}

/** A source's series, for its detail page — see the route of the same path. */
export interface SeriesDetailPage {
  id: string;
  title: string;
  author: string | null;
  artist: string | null;
  description: string | null;
  genres: string[];
  status: 'ongoing' | 'completed' | 'hiatus' | 'cancelled' | 'licensed' | 'unknown';
  url: string | null;
  sourceId: string | null;
  sourceName: string;
  lang: string | null;
  /** The site would not answer; this is Suwayomi's stored copy. */
  stale: boolean;
  coverPath: string | null;
  following: string | null;
  unlinked?: boolean;
  /** Newest first, with your read marks when you follow the series or have read it. */
  chapters: Array<Omit<SourceChapter, 'read'> & { read?: boolean }>;
  /** Your place, when you follow it or have read it, and it was measured on this copy. */
  position?: ReadingPosition | null;
  /** Your record of it when you read it without following — see `Glimpse`. */
  glimpseId?: string | null;
  profile: ChapterProfile;
  chaptersProblem: string | null;
}

export interface Candidate {
  mangadexId: string | null;
  malId: number | null;
  anilistId: number | null;
  muId: number | null;
  title: string;
  subtitle: string | null;
  status: SeriesStatus;
  year: number | null;
  coverUrl: string | null;
  coverPath: string | null;
  trackable: boolean;
  already: boolean;
}

export interface RecentRelease {
  seriesId: string;
  title: string;
  chapter: string;
  raisedAt: number;
  coverPath: string | null;
  url: string | null;
}

export interface Library {
  series: SeriesSummary[];
  /** What landed lately, which is what the panel draws. */
  recent: RecentRelease[];
  credit: string;
  watching: number;
  /** Whether a new chapter also becomes a task. Optional: an older server does not send it. */
  releaseTasks?: boolean;
  /** Whether a new chapter raises a notification at all. Optional for the same reason. */
  releaseNudges?: boolean;
  /** Which series notify: null for every one. Absent from an older server. */
  releaseNudgesFor?: { favourites: boolean; shelves: string[] } | null;
  /** Whether a source failing for two days is switched to another. Absent from an older server. */
  autoSwitchSources?: boolean;
  /** Chapters fetched ahead while reading. Optional: an older server sends neither. */
  readAheadChapters?: number;
  maxReadAhead?: number;
  /** What the Dashboard card lists and how. Optional: an older server sends neither. */
  shelfShow?: ShelfShow;
  /** Whether the card can show one shelf. Absent from an older server. */
  shelfPicks?: boolean;
  shelfSort?: 'follow' | 'read' | 'catchup' | 'updated' | 'title' | 'added';
  shelfNewFirst?: boolean;
  shelfFavFirst?: boolean;
  /** The shelves, with how many series are on each. Counts overlap. */
  libraries?: Array<ShelfDef & { count: number }>;
  /** Whether shelves can fill themselves from filters. Absent from an older server. */
  dynamicShelves?: boolean;
  /** Whether it keeps display cases, shelves in an order of your own. Absent from an older server. */
  displayCases?: boolean;
  /** The rows on Home, or null while nobody has changed them. Absent from an older server. */
  home?: HomeRow[] | null;
}

/** What the Dashboard card lists: everything, the favorites, or one shelf by id. */
export type ShelfShow = 'all' | 'favourites' | `shelf:${string}`;

export interface SweepResult {
  checked: number;
  raised: number;
  failed: number;
  series: SeriesSummary[];
}

/**
 * Through core's request rather than a fetch of its own, which is what makes
 * this package work offline like the rest of the app: your library and chapter
 * lists open offline, and changes that cannot be queued say they need the PC.
 * Same token, the server's own words in errors, and the same "unreachable".
 */
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  return apiRequest<T>(path, init);
}

/** One archived series, as the server counts it. */
export interface ArchiveProgress {
  seriesId: string;
  title: string;
  folder: string;
  addedAt: number;
  chapters: number;
  complete: number;
  /** Tried and could not be finished. Reported, never hidden. */
  failed: number;
  pages: number;
  bytes: number;
  queued: number;
  updatedAt: number;
  /** Chapter numbers complete on the PC — see the server's `archive.ts`. */
  savedChapters: number[];
  /** Deleted by hand, and not fetched again from the source they came from. Absent from an older server. */
  deleted?: number[];
  /** Who asked for it to be kept: `you`, or friends' copies by name. Absent from an older server. */
  /** Chapters saved from another source because the series' own would not give them whole. */
  fromElsewhere?: Array<{ sourceName: string; count: number }>;
  /** Parts (3.1) kept as the whole chapter they are in (3), from another source. */
  asWhole?: Array<{ number: number; whole: number; sourceName: string }>;
  /** Flagged to be replaced by a better copy, and what the last look found. Absent from an older server. */
  replacing?: Array<{ number: number; pages: number; note: string | null; tried: number | null }>;
  /** Replaced in the last month. */
  replaced?: Array<{ number: number; was: number; pages: number; by: string; at: number }>;
  keptFor?: string[];
}

/** A chapter in the Local collection, by number, as the reader asks about it. */
export interface KeptChapter {
  pages: number;
  done: boolean;
  /** Deleted by hand: there is no copy to better, but another source's can go in its place. */
  deleted?: boolean;
  replace: { at: number; note: string | null; tried: number | null } | null;
  replaced: { at: number; was: number; by: string } | null;
}

/** Extensions that might have a series, from Manage extensions opened by the comparison. */
export interface LikelySources {
  title: string;
  suggestions: Array<{ pkg: string; why: string[]; score: number }>;
  /** Installed already, and named by the evidence: the comparison asked them. */
  installed: string[];
  /** Groups and sites named by the evidence that no extension answers to. */
  unmatched: string[];
}

export interface ArchiveOverview {
  series: ArchiveProgress[];
  queued: number;
  working: { seriesId: string; number: number; name: string } | null;
  bytes: number;
  root: string;
  /** What the last background measure found; null until the first has finished. */
  disk?: { bytes: number; files: number } | null;
  /** A friend's copy: this is the host's store, which it reads and adds to but does not manage. */
  onHost?: boolean;
}

/** What adds to the Local collection by itself, and who sees your ratings. */
export interface CollectionRules {
  autoKeepFavourites: boolean;
  autoKeepMinRating: number | null;
  shareRatingsWithCopies: boolean;
  /** Whether those, and what linked servers see, include series on hidden shelves. Absent on a server from before it. */
  shareHiddenRatings?: boolean;
  /** The same for the Local collection and the chapter catalogue, with linked servers. */
  shareHiddenCollection?: boolean;
  /** How the collection keeps pictures; absent on a friend's copy, where the host decides. */
  archiveQuality?: 'original' | 'smaller' | 'smallest';
  /** Whether the PC can make pictures smaller at all (`server/compress.ts`). */
  compressionAvailable?: boolean;
}

export const manga = {
  list: () => call<Library>('/api/manga'),
  history: () => call<{ entries: HistoryEntry[] }>('/api/manga/history'),
  /** Manga Reader's history, searched by title — see `old-history.ts` on the server. */
  oldHistory: (q: string) => call<OldHistorySearch>(`/api/manga/old-history?q=${encodeURIComponent(q)}`),
  search: (q: string) => call<{ results: Candidate[] }>(`/api/manga/search?q=${encodeURIComponent(q)}`),
  add: (candidate: Candidate) =>
    call<SeriesSummary>('/api/manga', { method: 'POST', body: JSON.stringify(candidate) }),
  remove: (id: string) => call<{ ok: true }>(`/api/manga/${id}`, { method: 'DELETE' }),
  checkNow: () => call<SweepResult>('/api/manga/check', { method: 'POST' }),
  setReleaseScope: (scope: { favourites: boolean; shelves: string[] } | null) =>
    call<{ releaseNudgesFor: { favourites: boolean; shelves: string[] } | null }>('/api/manga/release-nudges/scope', {
      method: 'PUT',
      body: JSON.stringify({ scope }),
    }),
  setAutoSwitch: (on: boolean) => call<{ autoSwitchSources: boolean }>('/api/manga/auto-switch', { method: 'PUT', body: JSON.stringify({ on }) }),
  /** A new source for one series, now. About fifteen seconds. */
  switchSource: (id: string) =>
    call<{
      outcome: { kind: 'switched'; from: string; to: string; chapters: number } | { kind: 'notFound'; from: string } | { kind: 'failed'; problem: string } | { kind: 'skipped' };
      series: SeriesSummary | null;
    }>(`/api/manga/${encodeURIComponent(id)}/switch-source`, {
      method: 'POST',
      // Searches every source and asks the best few for their chapters: often past the 15s a change normally gets.
      signal: AbortSignal.timeout(120_000),
    }),
  /**
   * Start (or find) the record for something being read but not followed.
   *
   * Asked for by the reader, not by Browse: looking at a cover is not reading
   * it, and a history of everything glanced at would be worth less than none.
   */
  glimpse: (body: { adapter: string; mangaId: string; sourceName: string; title: string; coverUrl?: string | null }) =>
    call<{ id: string; following: boolean }>('/api/manga/glimpse', { method: 'POST', body: JSON.stringify(body) }),
  forgetGlimpse: (id: string) => call<{ ok: true }>(`/api/manga/glimpse/${id}`, { method: 'DELETE' }),
  libraries: {
    /** With `rules`, one that fills itself; with `order`, a display case; with neither, one filled by hand. */
    create: (name: string, kind: { rules?: RuleSet; order?: string[] } = {}) =>
      call<{ id: string; name: string }>('/api/manga/libraries', { method: 'POST', body: JSON.stringify({ name, ...kind }) }),
    /** Rename, hide, change its filters, or what stands in a display case and in what order — each field optional, so one leaves the others alone. */
    update: (id: string, change: { name?: string; hidden?: boolean; rules?: RuleSet; order?: string[] }) =>
      call<{ id: string; name: string; hidden?: boolean }>(`/api/manga/libraries/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(change),
      }),
    remove: (id: string) => call<{ ok: true; seriesKept: number }>(`/api/manga/libraries/${id}`, { method: 'DELETE' }),
    /** The whole set for one series, not one added or removed. */
    set: (seriesId: string, libraries: string[]) =>
      call<{ libraries: string[] }>(`/api/manga/${seriesId}/libraries`, {
        method: 'PUT',
        body: JSON.stringify({ libraries }),
      }),
  },
  /** Rate a series 1 to 10, or null to take the rating off. */
  setRating: (id: string, rating: number | null) =>
    call<{ rating: number | null }>(`/api/manga/${id}/rating`, { method: 'PUT', body: JSON.stringify({ rating }) }),
  /** What friends on this PC who share their ratings gave it. */
  ratingsOf: (id: string) => call<{ others: Array<{ who: string; rating: number }> }>(`/api/manga/${id}/ratings`),
  /** The Local collection's rules, and whether your ratings are shared. */
  collectionRules: {
    get: () => call<CollectionRules>('/api/manga/collection-rules'),
    set: (rules: Partial<CollectionRules>) =>
      call<CollectionRules>('/api/manga/collection-rules', { method: 'PUT', body: JSON.stringify(rules) }),
  },
  setFavourite: (id: string, on: boolean) =>
    call<{ favourite: boolean }>(`/api/manga/${id}/favourite`, { method: 'PUT', body: JSON.stringify({ on }) }),
  setShelf: (body: { show?: ShelfShow; sort?: string; newFirst?: boolean; favFirst?: boolean }) =>
    call<{ shelfShow: string; shelfSort: string }>('/api/manga/shelf', { method: 'PUT', body: JSON.stringify(body) }),
  /** The whole of Home: which rows, in what order. */
  setHome: (rows: HomeRow[]) => call<{ home: HomeRow[] | null }>('/api/manga/home', { method: 'PUT', body: JSON.stringify({ rows }) }),
  setReadAhead: (chapters: number) =>
    call<{ readAheadChapters: number }>('/api/manga/read-ahead', {
      method: 'PUT',
      body: JSON.stringify({ chapters }),
    }),
  catalogue: {
    get: () => call<CatalogueState>('/api/manga/catalogue'),
    check: () => call<CatalogueState['state']>('/api/manga/catalogue/check', { method: 'POST' }),
    map: () => call<CatalogueState['state']>('/api/manga/catalogue/map', { method: 'POST' }),
    stop: () => call<CatalogueState['state']>('/api/manga/catalogue/stop', { method: 'POST' }),
    settings: (patch: Partial<CatalogueState['settings']>) =>
      call<CatalogueState['settings']>('/api/manga/catalogue/settings', { method: 'PUT', body: JSON.stringify(patch) }),
    retry: (sourceId: string) => call<CatalogueState>(`/api/manga/catalogue/sources/${encodeURIComponent(sourceId)}/retry`, { method: 'POST' }),
    /** What the catalogue knows of one series' copies: no site asked. */
    known: (id: string) => call<{ copies: KnownCopy[] }>(`/api/manga/${id}/source/known`),
  },
  findSources: {
    get: () => call<FindSourcesState>('/api/manga/find-sources'),
    start: (mode: 'unlinked' | 'gone' = 'unlinked') => call<FindSourcesState>('/api/manga/find-sources', { method: 'POST', body: JSON.stringify({ mode }) }),
  },
  setReleaseTasks: (on: boolean) =>
    call<{ releaseTasks: boolean }>('/api/manga/release-tasks', { method: 'PUT', body: JSON.stringify({ on }) }),


  /**
   * Keeping a series for good — see the server's `archive.ts`.
   *
   * `start` is also "catch up" and "try the failed ones again": the server
   * queues only what is not already complete, so pressing it twice costs
   * nothing.
   */
  /** Browse's "On this PC": everything kept on the PC, by any copy. */
  kept: () => call<{ results: Array<BrowseResult & { keptFor?: string[] }> }>('/api/manga/kept'),
  archive: {
    overview: () => call<ArchiveOverview>('/api/manga/archive'),
    of: (id: string) => call<ArchiveProgress>(`/api/manga/${id}/archive`),
    start: (id: string) =>
      call<{ queued: number; already: number; progress: ArchiveProgress | null }>(`/api/manga/${id}/archive`, {
        method: 'POST',
      }),
    /** Keeps what is saved unless `deleteFiles` — two different decisions. */
    stop: (id: string, deleteFiles = false) =>
      call<{ removed: boolean; deleted: boolean }>(
        `/api/manga/${id}/archive${deleteFiles ? '?files=delete' : ''}`,
        { method: 'DELETE' }
      ),
    run: () => call<ArchiveOverview>('/api/manga/archive/run', { method: 'POST' }),
    /** A kept chapter by number; `kept` is null when it is not in the Local collection. */
    chapter: (id: string, number: number) => call<{ kept: KeptChapter | null }>(`/api/manga/${id}/kept/chapter?number=${encodeURIComponent(String(number))}`),
    /** Replace a kept chapter with a better copy: the one given (`from`), or one the PC finds. */
    replace: (id: string, number: number, from?: { sourceName: string; chapterId: string }) =>
      call<{ kept: KeptChapter | null }>(`/api/manga/${id}/kept/replace`, { method: 'POST', body: JSON.stringify({ number, ...(from ? { from } : {}) }) }),
    /** Keep a chapter deleted by hand after all, from the series' own source. */
    keepAgain: (id: string, number: number) => call<{ ok: true }>(`/api/manga/${id}/kept/again`, { method: 'POST', body: JSON.stringify({ number }) }),
    unreplace: (id: string, number: number) =>
      call<{ kept: KeptChapter | null }>(`/api/manga/${id}/kept/replace?number=${encodeURIComponent(String(number))}`, { method: 'DELETE' }),
  },

  ignored: {
    list: () => call<{ ignoredSources: IgnoredSource[] }>('/api/manga/ignored-sources'),
    set: (id: string, name: string, ignored: boolean) =>
      call<{ ignoredSources: IgnoredSource[] }>('/api/manga/ignored-sources', {
        method: 'PUT',
        body: JSON.stringify({ id, name, ignored }),
      }),
  },

  /** The Cloudflare helper — see `flaresolverr.ts` on the server. Installing and removing it are for the PC. */
  /** Test A and Test B, on the PC that runs the app only (`server/test-source.ts`). */
  testSource: {
    get: () => call<TestSourceState>('/api/manga/test-source'),
    set: (patch: Partial<Pick<TestSourceState, 'on' | 'bMode'>>) =>
      call<TestSourceState>('/api/manga/test-source', { method: 'PUT', body: JSON.stringify(patch) }),
  },

  flaresolverr: {
    get: () => call<FlareState>('/api/manga/flaresolverr'),
    install: () => call<FlareState>('/api/manga/flaresolverr/install', { method: 'POST' }),
    remove: () => call<FlareState>('/api/manga/flaresolverr', { method: 'DELETE' }),
  },

  source: {
    get: () => call<SourceState>('/api/manga/source'),
    set: (url: string) => call<SourceState>('/api/manga/source', { method: 'PUT', body: JSON.stringify({ url }) }),
    setJar: (jar: string) => call<SourceState>('/api/manga/source', { method: 'PUT', body: JSON.stringify({ jar }) }),
    setManage: (manage: boolean) =>
      call<SourceState>('/api/manga/source', { method: 'PUT', body: JSON.stringify({ manage }) }),
    setMode: (mode: SuwayomiMode) =>
      call<SourceState>('/api/manga/source', { method: 'PUT', body: JSON.stringify({ mode }) }),
    start: () => call<ManagedState>('/api/manga/source/start', { method: 'POST' }),
    stop: () => call<ManagedState>('/api/manga/source/stop', { method: 'POST' }),
    /** One press: Java and Suwayomi into the app's folder, started, extension list added. */
    setup: () => call<SetupState>('/api/manga/source/setup', { method: 'POST' }),
    setupState: () => call<SetupState>('/api/manga/source/setup'),
    /** The end of Suwayomi's log, for the card. */
    log: () => call<{ lines: string[]; path: string }>('/api/manga/source/log'),
    /** The whole log, in Notepad on the PC. */
    openLog: () => call<{ ok: true }>('/api/manga/source/log/open', { method: 'POST' }),
    /** `allLanguages` is a one-off wider search; it does not change the setting. */
    search: (id: string, q?: string, allLanguages = false) => {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (allLanguages) params.set('all', '1');
      const query = params.toString();
      return call<SourceSearch>(`/api/manga/${id}/source/search${query ? `?${query}` : ''}`);
    },
    setLanguages: (languages: string[]) =>
      call<{ languages: string[] }>('/api/manga/languages', { method: 'PUT', body: JSON.stringify({ languages }) }),
    count: (id: string, mangaId: string) =>
      call<{ chapters: number; latest: number | null; profile?: ChapterProfile }>(
        `/api/manga/${id}/source/count?mangaId=${encodeURIComponent(mangaId)}`
      ),
    check: (id: string, chapterId: string) =>
      call<PageCheck>(`/api/manga/${id}/source/check?chapterId=${encodeURIComponent(chapterId)}`),
    /** `primary`: chosen as the primary on Source management, so it is read from first. */
    link: (id: string, match: Pick<SourceMatch, 'id' | 'title' | 'sourceName'>, primary = false) =>
      call<SeriesSummary>(`/api/manga/${id}/source`, {
        method: 'PUT',
        body: JSON.stringify({ mangaId: match.id, title: match.title, sourceName: match.sourceName, ...(primary ? { primary: true } : {}) }),
      }),
    /** Read from the Local collection first, or from the linked source. */
    setPrimary: (id: string, primary: 'kept' | 'source') =>
      call<SeriesSummary>(`/api/manga/${id}/primary`, { method: 'PUT', body: JSON.stringify({ primary }) }),
    /** Leave a source out as a backup for this series, or put it back. */
    exclude: (id: string, sourceName: string, excluded: boolean) =>
      call<SeriesSummary>(`/api/manga/${id}/excluded-sources`, { method: 'PUT', body: JSON.stringify({ sourceName, excluded }) }),
    /** `verdict: null` takes a review back. */
    review: (id: string, key: string, upTo: number, verdict: 'real' | 'fake' | null) =>
      call<{ reviews: SourceReview[] }>(`/api/manga/${id}/review`, {
        method: 'PUT',
        body: JSON.stringify({ key, upTo, verdict }),
      }),
    unlink: (id: string) => call<SeriesSummary>(`/api/manga/${id}/source`, { method: 'DELETE' }),
  },

  /** Linked servers' Local collections, and copies of theirs kept here. See `routes/peers.ts`. */
  linked: {
    peers: () => call<{ peers: LinkedPeer[] }>('/api/manga/peers'),
    collection: (peer: string) => call<{ name: string; copy: boolean; series: LinkedSeriesRow[] }>(`/api/manga/peers/${peer}/collection`),
    series: (peer: string, manga: string) => call<LinkedSeriesPage>(`/api/manga/peers/${peer}/series/${manga}`),
    copy: (peer: string, manga: string) =>
      call<{ seriesId: string; queued: number; already: number }>(`/api/manga/peers/${peer}/series/${manga}/copy`, { method: 'POST' }),
    copies: () => call<{ copies: CopiedSeries[] }>('/api/manga/copies'),
    copied: (seriesId: string) =>
      call<{ title: string; of: CopiedSeries['of']; chapters: LinkedChapter[]; waiting: number }>(`/api/manga/copies/${seriesId}`),
  },

  browse: {
    get: () => call<BrowseState>('/api/manga/browse'),
    setSource: (id: string) =>
      call<{ selected: string }>('/api/manga/browse/source', { method: 'PUT', body: JSON.stringify({ id }) }),
    /**
     * `hide` names the tags to leave out; `hidden`, `hiddenBy` and `unchecked`
     * say what that did. Older servers send none of them.
     */
    list: (source: string, type: 'popular' | 'latest', page: number, hide: readonly string[] = [], only: readonly string[] = [], any = false) =>
      call<{
        results: BrowseResult[];
        hasNextPage: boolean;
        page: number;
        hidden?: number;
        hiddenBy?: Record<string, number>;
        unchecked?: number;
        /** Left out for not having the tags in `only`, and for tags not known in time. */
        missing?: number;
        uncheckedOut?: number;
      }>(
        `/api/manga/browse/list?source=${encodeURIComponent(source)}&type=${type}&page=${page}` +
          hide.map((t) => `&hide=${encodeURIComponent(t)}`).join('') +
          only.map((t) => `&only=${encodeURIComponent(t)}`).join('') +
          (any && only.length > 1 ? '&any=1' : '')
      ),
    /** Chapter counts for results whose count was not stored: a dozen at most, fetched from the site. */
    chapters: (ids: string[]) =>
      call<{ counts: Record<string, number | null> }>('/api/manga/browse/chapters', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    filters: (source: string) =>
      call<{ filters: SourceFilter[] }>(`/api/manga/browse/filters?source=${encodeURIComponent(source)}`),
    search: (body: {
      query: string;
      source: string | null;
      changes: FilterChange[];
      allLanguages: boolean;
      only: string[] | null;
    }) => call<GroupedSearch>('/api/manga/browse/search', { method: 'POST', body: JSON.stringify(body) }),
    detail: (mangaId: string) => call<SeriesDetailPage>(`/api/manga/browse/manga/${encodeURIComponent(mangaId)}`),
    /**
     * A chapter's page list for the reader's preview. A linked server's series
     * (`peer:<link>:<their id>`) and a copy of one (`copy:<entry id>`) go to
     * their own routes; see `Linked.tsx`.
     */
    pages: (mangaId: string, chapterId: string) => {
      const peer = /^peer:([0-9a-f]{8}):(\d+)$/.exec(mangaId);
      if (peer) return call<{ pages: string[] }>(`/api/manga/peers/${peer[1]}/series/${peer[2]}/chapters/${encodeURIComponent(chapterId)}/pages`);
      const copy = /^copy:([A-Za-z0-9-]+)$/.exec(mangaId);
      if (copy) return call<{ pages: string[] }>(`/api/manga/copies/${copy[1]}/chapters/${encodeURIComponent(chapterId)}/pages`);
      return call<{ pages: string[] }>(
        `/api/manga/browse/manga/${encodeURIComponent(mangaId)}/chapters/${encodeURIComponent(chapterId)}/pages`
      );
    },
    follow: (result: BrowseResult) =>
      call<{ series: SeriesSummary; matchedOn: 'mangadex' | 'existing' | null }>('/api/manga/follow-source', {
        method: 'POST',
        body: JSON.stringify({
          mangaId: result.id,
          title: result.title,
          sourceName: result.sourceName,
          // A followed series with no source: link this copy to it.
          ...(result.unlinked && result.following ? { seriesId: result.following } : {}),
        }),
      }),
  },

  ui: {
    /** Mint the frame cookie, and get the path to point it at. */
    session: () => call<{ path: string }>('/api/manga/ui-session', { method: 'POST' }),
  },

  extensions: {
    list: (refresh = false) => call<ExtensionList>(`/api/manga/extensions${refresh ? '?refresh=1' : ''}`),
    likely: (seriesId: string) => call<LikelySources>(`/api/manga/${seriesId}/likely-sources`),
    install: (pkg: string, install = true) =>
      call<{ extensions: SourceExtension[] }>(`/api/manga/extensions/${encodeURIComponent(pkg)}`, {
        method: 'PUT',
        body: JSON.stringify({ install }),
      }),
    update: (pkg: string) =>
      call<{ extensions: SourceExtension[] }>(`/api/manga/extensions/${encodeURIComponent(pkg)}`, {
        method: 'PUT',
        body: JSON.stringify({ update: true }),
      }),
    updateAll: () =>
      call<{ note: string; extensions: SourceExtension[] }>('/api/manga/extensions/update', { method: 'POST', body: '{}' }),
    setAutoUpdate: (on: boolean) =>
      call<{ autoUpdate: boolean }>('/api/manga/extensions/auto-update', { method: 'PUT', body: JSON.stringify({ on }) }),
    setRepos: (repos: string[]) =>
      call<ExtensionList>('/api/manga/extensions/repos', { method: 'PUT', body: JSON.stringify({ repos }) }),
    /** Unflag one flagged before any device could install. */
    flag: (pkg: string, flagged: boolean) =>
      call<{ flagged: string[] }>(`/api/manga/extensions/${encodeURIComponent(pkg)}/flag`, {
        method: 'PUT',
        body: JSON.stringify({ flagged }),
      }),
  },

  reader: {
    chapters: (id: string, refresh = false) =>
      call<ChapterList>(`/api/manga/${id}/chapters${refresh ? '?refresh=1' : ''}`),
    /** The source's description, people and genres, for the chapter list's head. */
    about: (id: string) =>
      call<{ description: string | null; author: string | null; artist: string | null; genres: string[]; url: string | null }>(
        `/api/manga/${id}/about`
      ),
    /**
     * A saved chapter's pages come from this device — no request, no Suwayomi,
     * no PC needed. Otherwise the server is asked.
     */
    pages: async (
      id: string,
      chapterId: string
    ): Promise<{ pages: string[]; readAhead?: number; pageMargins?: 'inner' | 'outer' | null; saved?: true; refused?: string | null; checkOrder?: boolean }> => {
      const saved = await savedPages(id, chapterId);
      if (saved) return { pages: saved, saved: true };
      // Fetched while the chapter before it was read: see `holdNext`.
      if (held?.key === heldKey(id, chapterId)) {
        // Opened: the reader fetches the rest itself from here, three at a time.
        held.opened = true;
        const list = await held.list.catch(() => null);
        if (list) return list;
      }
      return call<{ pages: string[]; readAhead?: number; pageMargins?: 'inner' | 'outer' | null; refused?: string | null; checkOrder?: boolean }>(
        `/api/manga/${id}/chapters/${chapterId}/pages`
      );
    },
    /**
     * Whether the chapter's pages are in their own order, asked once every page
     * is in: the PC waits for its own copy of the chapter to fill, then looks.
     * `refused` is why not, or null. See the route.
     */
    order: (id: string, chapterId: string) => call<{ refused: string | null }>(`/api/manga/${id}/chapters/${chapterId}/order`),
    /**
     * "Wrong pages? Fetch this chapter again": every copy of the chapter is let
     * go of, on this device (saved, held ahead) and on the PC (its reading cache
     * and the Local collection), and its page list asked afresh of the source by
     * its id. See the route.
     */
    refetch: async (id: string, chapterId: string) => {
      dropHeld(id);
      await removeChapter(id, chapterId).catch(() => undefined);
      return call<{ pages: string[]; cached: boolean; kept: boolean; hostKeeps: boolean }>(
        `/api/manga/${id}/chapters/${chapterId}/refetch`,
        { method: 'POST' }
      );
    },
    /**
     * Delete the copies of a chapter without fetching it again: this device's
     * (`saved`, its ids here), the PC's reading cache, and with `kept` the Local
     * collection's. The PC first, so a refusal there leaves everything as it was.
     */
    deleteCopies: async (id: string, chapter: { id: string; number: number }, options: { kept: boolean; saved: string[]; also: string[] }) => {
      const query = new URLSearchParams({ number: String(chapter.number) });
      if (options.kept) query.set('kept', '1');
      if (options.also.length > 0) query.set('also', options.also.join(','));
      const answer = await call<{ cached: number; kept: boolean; cleared: boolean }>(`/api/manga/${id}/chapters/${chapter.id}/copies?${query}`, { method: 'DELETE' });
      dropHeld(id);
      for (const saved of options.saved) await removeChapter(id, saved);
      return answer;
    },
    /**
     * Stop (false) or start again (true) checking this series' chapters for
     * pages out of order, for a series the check is wrong about. See the route.
     */
    setOrderCheck: (id: string, check: boolean) =>
      call<{ checkOrder: boolean }>(`/api/manga/${id}/order-check`, { method: 'PUT', body: JSON.stringify({ check }) }),
    /** Which edge this series keeps its margins on, learned in the reader — see `MarginSide` in `page-layout.ts`. */
    setPageMargins: (id: string, side: 'inner' | 'outer' | null) =>
      call<{ pageMargins: 'inner' | 'outer' | null }>(`/api/manga/${id}/page-margins`, { method: 'PUT', body: JSON.stringify({ side }) }),
    /** Forget the saved place — the other half of removing a History row. */
    clearPosition: (id: string) => call<{ ok: true }>(`/api/manga/${id}/position`, { method: 'DELETE' }),
    markRead: (id: string, chapter: number, read = true) =>
      call<{ readChapters: number[] }>(`/api/manga/${id}/read`, {
        method: 'PUT',
        body: JSON.stringify({ chapter, read }),
      }),

    /**
     * One page's bytes as an object URL.
     *
     * Not cached here, unlike covers: a chapter's images are tens of megabytes
     * that nothing asks for again once you have moved on, and the caller revokes
     * them on unmount. A cache would turn reading into a memory leak measured in
     * chapters.
     */
    /** This chapter, by number, on your other sources with the same series. See the route. */
    elsewhere: (id: string, number: number) =>
      call<{
        options: Array<{ sourceName: string; lang: string | null; mangaId: string; chapterId: string; chapterName: string }>;
        searched: number;
      }>(`/api/manga/${id}/elsewhere?number=${encodeURIComponent(String(number))}`),
    page: async (path: string, options: { fresh?: boolean } = {}): Promise<string> => {
      /*
       * Saved on this device first: that is what makes a downloaded chapter
       * read on the train, and read faster at home — but only a saved copy
       * that is a whole picture. A damaged one falls through to the server as
       * though it were not saved, and `fresh` (tap to try again) skips the
       * saved copy outright, since retrying the thing that just failed would
       * fail the same way forever.
       */
      if (!options.fresh) {
        // Fetched ahead onto this device: handed over once, and then it is the caller's.
        const ahead = held?.blobs.get(path);
        if (ahead) {
          held?.blobs.delete(path);
          const blob = await ahead;
          if (blob) return objectUrlFor(blob);
        }
        const saved = await cachedResponse(path);
        if (saved) {
          const blob = noteOriginal(await saved.blob(), readOriginalSize(saved.headers.get('x-original-size')));
          if (await blobIsWholeImage(blob)) return objectUrlFor(blob);
        }
      }
      // `fresh` reaches the server too: its own page cache could hold the bad copy.
      let blob: Blob;
      // As big as reading asks for now: smaller over a slow connection, if chosen (`quality.ts`).
      const asked = withQuality(path, readingLevel());
      if (options.fresh) {
        const finish = beginTransfer();
        const response = await fetch(`${asked}&fresh=1`, { headers: { authorization: `Bearer ${getToken()}` } }).catch((e: unknown) => {
          finish(0, 0);
          throw e;
        });
        if (!response.ok) {
          finish(0, 0);
          throw new Error(`page failed (${response.status})`);
        }
        blob = noteOriginal(await response.blob(), readOriginalSize(response.headers.get('x-original-size')));
        finish(blob.size, Number(response.headers.get('x-made-in')) || 0);
      } else {
        // The same request as the download's, when this chapter is saving as you read it.
        blob = await fetchPage(asked);
      }
      if (!(await blobIsWholeImage(blob))) throw new Error('the page arrived damaged');
      // Mend a saved chapter with the good copy, if this page was one.
      void replaceSavedPage(path, await blob.arrayBuffer(), blob.type || 'image/jpeg', blobOriginal(blob));
      return objectUrlFor(blob);
    },
  },
};

/**
 * The next chapter, fetched onto this device while you read the one before it.
 *
 * The server's read-ahead (`readAhead` in `routes/reading.ts`) puts the next
 * chapters on the PC's disk, which is the slow half when the source is a site.
 * The other half is the PC to this device, and it was paid only at the moment
 * the next chapter opened: a page is often 3 to 5MB, so over Tailscale to a
 * phone the next chapter's first pages took seconds, in carrying on as well as
 * with Next. Found in the server's log on *As Written In the Lewd Notebook*:
 * chapter 10's page list answered in 29ms and each page in 14ms from disk, and
 * still the page asked for first arrived seconds after the open.
 *
 * So once the chapter being read has every page, the reader asks for the next
 * one here (`holdNext`): its page list, then its pages one at a time, in order,
 * so it never competes with anything you are looking at. Opening that chapter
 * takes them (`manga.reader.pages` and `.page`), each handed over once.
 *
 * - **One chapter, and only up to `HOLD_BYTES` of it.** These are held in
 *   memory, beside the chapter on screen and any carried above it, and a phone
 *   is where that matters. The pages past the cap load the ordinary way, three
 *   at a time from the moment the chapter opens, which keeps ahead of reading.
 * - **The same setting as the server's.** "Fetch ahead while reading" at 0 is
 *   off here too: the page list says what it is (`readAhead`).
 * - **Not for a chapter saved on this device**, which opens from here anyway.
 * - **Silent when it fails**, like the server's: that page loads as before.
 */
const HOLD_BYTES = 32 * 1024 * 1024;

let held: {
  key: string;
  list: Promise<{ pages: string[]; readAhead?: number; pageMargins?: 'inner' | 'outer' | null }>;
  blobs: Map<string, Promise<Blob | null>>;
  opened: boolean;
} | null = null;
const heldKey = (seriesId: string, chapterId: string) => `${seriesId}/${chapterId}`;

export async function holdNext(seriesId: string, chapterId: string): Promise<void> {
  const key = heldKey(seriesId, chapterId);
  if (held?.key === key) return;
  dropHeld();
  if (await savedPages(seriesId, chapterId)) return;
  const me = {
    key,
    list: call<{ pages: string[]; readAhead?: number; pageMargins?: 'inner' | 'outer' | null }>(`/api/manga/${seriesId}/chapters/${chapterId}/pages`),
    blobs: new Map<string, Promise<Blob | null>>(),
    opened: false,
  };
  held = me;
  let pages: string[];
  try {
    pages = (await me.list).pages;
  } catch {
    if (held === me) held = null;
    return;
  }
  let bytes = 0;
  for (const path of pages) {
    if (held !== me || me.opened || bytes >= HOLD_BYTES) return;
    const got = fetchPage(withQuality(path, readingLevel())).then(
      async (blob) => ((await blobIsWholeImage(blob)) ? blob : null),
      () => null
    );
    me.blobs.set(path, got);
    const blob = await got;
    if (blob) bytes += blob.size;
  }
}

/** Let go of the chapter held ahead, unless it is the one named. */
export function dropHeld(seriesId?: string, chapterId?: string): void {
  if (held && (seriesId === undefined || chapterId === undefined || held.key !== heldKey(seriesId, chapterId))) held = null;
}

/**
 * A cover, fetched with the token and handed back as an object URL.
 *
 * An `img src` sends no Authorization header, and these sit behind `/api/`
 * because a picture in your reading list is your data — the same bind the habit
 * pictures are in, solved the same way.
 *
 * Cached by series id rather than by URL, because a series' cover never changes
 * without the series changing. The promise is cached, not the result, so two
 * rows rendering at once share one request rather than racing.
 */
const covers = new Map<string, Promise<string>>();

/**
 * `path` is always built by the server — a library row's `coverPath` or a search
 * candidate's — so the browser never assembles one from a URL it took apart.
 */
/**
 * A cover saved on this device, at the asked-for width or else as it is: a
 * downloaded chapter saves its series' cover by the plain path, and a tile asks
 * for its own width (`sizedCoverPath`), so offline the plain one stands in.
 */
async function savedCover(path: string): Promise<Response | undefined> {
  return (await cachedResponse(path)) ?? (await cachedResponse(path.replace(/[?&]w=\d+$/, '')));
}

export function coverFor(path: string): Promise<string> {
  const known = covers.get(path);
  if (known) return known;

  const loading = (async () => {
    /*
     * Library covers are kept for offline like every other read, so the list
     * still has its pictures on the train. Browse's thumbnails are not — they
     * are hundreds of pictures of things you do not follow, and keeping them
     * would fill the phone for nothing.
     */
    if (/^\/api\/manga\/[^/?]+\/cover(\?w=\d+)?$/.test(path)) {
      try {
        return URL.createObjectURL(await keptBlob(path, getToken()));
      } catch (error) {
        const saved = await savedCover(path);
        if (saved) return URL.createObjectURL(await saved.blob());
        throw error;
      }
    }
    let response: Response;
    try {
      response = await fetch(path, {
        headers: { authorization: `Bearer ${getToken()}` },
      });
    } catch (error) {
      // Offline: the cover saved with a downloaded chapter, if there is one.
      const saved = await savedCover(path);
      if (saved) return URL.createObjectURL(await saved.blob());
      throw error;
    }
    if (!response.ok) throw new Error(`no cover (${response.status})`);
    return URL.createObjectURL(await response.blob());
  })();

  covers.set(path, loading);
  // A failure must not be cached, or one flaky fetch means a row with no
  // picture for the rest of the session.
  loading.catch(() => covers.delete(path));
  return loading;
}

/** How long ago, in the words the rest of the app uses. */
export function ageOf(at: number | null, now: number): string | null {
  if (at === null) return null;
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
