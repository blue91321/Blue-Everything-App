/**
 * Keeping a series, for good, on this machine's disk.
 *
 * ### This is the third thing called "download", and the only one that keeps
 *
 * The other two already exist and neither of them is a backup:
 *
 *   - `page-cache.ts` keeps **the last ten chapters opened**. It is a cache and
 *     behaves like one — the eleventh pushes the oldest out and deletes its
 *     folder. It exists so going back to check a panel is not a round trip.
 *   - the browser's downloads (`offline-store.ts`) live in **that device's**
 *     storage, which is why the manga screen says so in as many words: iOS
 *     clears a web app's storage when the phone runs short of space.
 *
 * An archive is neither. It is on the server's own disk, it is complete rather
 * than recent, **nothing evicts it**, and it is the copy that is still there
 * when the site is not. That is the whole point, so the one rule this file must
 * never break is: it does not delete anything it was not explicitly asked to.
 *
 * ### It has to survive this app
 *
 * A backup that can only be read by the program that made it is a hostage, not
 * a backup — and the scenario being planned for is the one where things go
 * away. So the folder is laid out for a person with a file manager:
 *
 * ```
 * data/manga-archive/
 *   Solo Eating (5b4d8657)/
 *     series.json          <- what it is, where it came from, what is here
 *     Chapter 0001/
 *       001.jpg  002.jpg  003.jpg  ...
 *     Chapter 0012.5/
 *       ...
 * ```
 *
 * Pages are **zero-padded and carry their real extension**, so every file
 * manager and image viewer on earth sorts and opens them in the right order
 * without being told. Chapter folders are named by *number*, not by the
 * source's chapter id, because a number means the same thing wherever you read
 * it — which is the reasoning `readChapters` already follows one level up. The
 * id is recorded in `series.json`, where it belongs: it is a fact about one
 * source rather than about the chapter.
 *
 * ### One page at a time, and the queue is on disk
 *
 * Archiving a long series is thousands of images from somebody else's server.
 * So it is strictly sequential with a pause between chapters — the same bargain
 * `matching.ts` struck for its searches — and the queue is written down, so
 * closing the app halfway through a nine-hundred-chapter series resumes rather
 * than starts again.
 *
 * ### Nothing here runs on a timer
 *
 * New chapters are caught by `sweepArchive`, which the release sweep already
 * running every half hour calls when it is done. This project requires anything
 * on a timer to justify itself against the attention loop's numbers, and a
 * second interval for something the first one is already awake for cannot.
 *
 * ### A gap is reported, never hidden
 *
 * The failure this app is built against is stale data presented as fact, and an
 * archive with holes in it presented as complete is exactly that — you would
 * find out the day the site went down. So every chapter records how many pages
 * were expected against how many are on disk, a failure is kept beside the
 * chapter it could not fetch, and the overview counts what is missing rather
 * than reporting the happy number.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { readdir, stat } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { dataDir, nameFor, writeFileAtomic } from '@everything/server/module-api';
import { archiveFolderNow, forgetRelease, read, trustsOrder } from './library.js';
import { sharedPage } from './page-fetch.js';
import { cachedPageAnywhere } from './page-cache.js';
import { sameChapterTwice } from '../web/duplicate-pages.js';
import { compress } from './compress.js';
import { SCRAMBLED_MESSAGE, chapterOrder, placeholderMessage, placeholderOf } from './page-order.js';
import { rankReplacements, typicalPages, type Candidate } from '../web/likely-sources.js';

/** Where an archive goes when nothing else has been chosen. */
export const DEFAULT_ARCHIVE_ROOT = join(dataDir, 'manga-archive');

/**
 * Where the archive is, asked each time rather than resolved once.
 *
 * A constant would be read at import and could never follow the setting, which
 * is the same trap `features.ts` describes about resolving the feature set at
 * module load — except this one has an obvious fix, because nothing here is
 * structural. What the library last said (`archiveFolderNow`), not a read of
 * it: the library file grew to 2.5MB, and this is asked for every kept page.
 *
 * The setting is only honoured when it is absolute. A relative path would
 * resolve against the server's working directory, and Task Scheduler starts
 * this process in `C:\Windows\System32` — so a plausible-looking `manga`
 * would quietly build an archive somewhere nobody would ever look.
 */
export function archiveRoot(): string {
  const chosen = archiveFolderNow();
  return chosen && isAbsolute(chosen) ? chosen : DEFAULT_ARCHIVE_ROOT;
}

const indexPath = (): string => join(archiveRoot(), 'index.json');

/**
 * How many times a chapter is retried before it is left alone.
 *
 * Not forever: a chapter the source has lost would otherwise sit at the head of
 * the queue retrying for the life of the app, and nothing behind it would ever
 * be fetched. It stays in the manifest with its error, which is what makes it
 * findable later rather than silently absent.
 */
export const MAX_TRIES = 3;

/** A breath between chapters. The source is somebody else's server. */
export const CHAPTER_PAUSE_MS = 1_500;

/** The shape Suwayomi publishes, which is also what the page route checks. */
const PAGE_PATH = /^\/api\/v1\/manga\/\d+\/chapter\/\d+\/page\/(\d+)$/;

export interface ArchivePage {
  /** The source path this page came from — how the reader asks for it again. */
  path: string;
  /** Relative to the chapter folder, e.g. `003.jpg`. */
  file: string;
  type: string;
  bytes: number;
}

export interface ArchiveChapter {
  number: number;
  name: string;
  /** The linked source's id for it. Meaningless without that source; see `library.ts`. */
  chapterId: string;
  /** Relative to the series folder, e.g. `Chapter 0012.5`. */
  folder: string;
  pages: ArchivePage[];
  /** How many the source said there were, so a short chapter is visible as short. */
  expected: number | null;
  done: boolean;
  /** Why the last attempt failed, kept beside the chapter it could not fill. */
  error: string | null;
  at: number;
  /**
   * When the source says the chapter came out (2026-12-14), for the dates on a
   * list read from the Local collection. Taken as the chapter is listed, and
   * filled in by the sweep on chapters kept before this was recorded.
   */
  uploadedAt?: number | null;
  /**
   * The source's other entries for this number, which are not fetched: see
   * `pickEdition`. Kept so a reader that opened one of those still reads this
   * one from disk.
   */
  sameAs?: string[];
  /**
   * Saved from another source than the series', because the series' own would
   * not give it whole (`ArchiveTools.elsewhere`): that source's name, and its
   * chapter id. The pages are that source's throughout; a chapter is never
   * half one scan and half another.
   */
  from?: ElsewhereChapter;
  /**
   * When its pages were thrown away and fetched again for being another
   * chapter's (`mendDuplicates`). Found the same again after that, the source
   * itself gives the same pages, and it is left with an error saying so rather
   * than fetched round and round.
   */
  twiceAt?: number;
  /**
   * Being fetched again over its own pages, which may be another chapter's
   * (`mendDuplicates`, `refetchKeptChapter`). Its files are **overwritten as the
   * new pages arrive, never deleted first**: if the source has since lost the
   * chapter, the copy here is all there is, and keeping it is the point of the
   * collection. Meanwhile it is not served (`archivedPageList`, `archivedPage`),
   * so the reader asks the source by the chapter's id instead.
   */
  refetch?: boolean;
  /**
   * Why its pages are refused (2026-11-23): out of order, or a site's
   * placeholder picture in place of the chapter (`refusal`). The files stay,
   * as with `refetch`, but are never served, and the chapter is looked for on
   * another source. Cleared when it is kept whole and in order.
   */
  refused?: string;
  /** Looked at by `reviewKept` or as it was kept, so it is not decoded again at every start. */
  reviewed?: boolean;
  /**
   * Flagged by hand as cut short or otherwise wrong, to be replaced by a
   * better copy (2026-11-26, `flagReplacement`). **The copy here is still
   * served meanwhile**, since it may be all there is. The worker looks for a
   * copy with more pages: the series' own source again (its other editions of
   * the number too), your other sources, and linked servers' Local
   * collections (`replaceChapter`). `from` is a copy picked by hand, taken
   * as it is. `tried` and `note` say what the last look found; the sweep
   * looks again a day later, until it is replaced or unflagged.
   */
  replace?: { at: number; from?: ElsewhereChapter; tried?: number; note?: string | null };
  /** Replaced by `replaceChapter`: when, how many pages it had, and from where the new copy came. */
  replaced?: { at: number; was: number; by: string };
  /**
   * Deleted by hand (2026-12-24, `deleteKeptChapter`), for a chapter that was
   * the wrong one. The entry stays, with no pages, so the sweep does not fetch
   * the same wrong chapter back: it is left alone for as long as the source
   * still lists `chapterId`. A source that does not is another source, the
   * series having been switched, and it is fetched from there (`startArchive`).
   *
   * `gone` once the source followed lists no chapter of this number at all: it
   * leaves every list then, being nowhere to read, while the entry goes on
   * keeping that same copy out should the source put it back.
   */
  removed?: { at: number; gone?: boolean };
}

export interface PeerCopyOf {
  /** This server's id for the link. */
  id: string;
  /** What they were called when it was copied, kept for when the link is gone. */
  name: string;
  /** Their Suwayomi's id for the series. */
  mangaId: string;
  sourceName: string;
}

/** The entry id of a series copied from a linked server. */
export const peerCopyId = (linkId: string, mangaId: string) => `peer-${linkId}-${mangaId}`;
const isPeerCopy = (seriesId: string) => seriesId.startsWith('peer-');

/**
 * Where a chapter was saved from instead. `whole`: the whole chapter that a
 * part (3.1) is in (3). `peer`: a linked server's Local collection, whose
 * Suwayomi `chapterId` is, rather than a source here.
 */
export interface ElsewhereChapter {
  sourceName: string;
  chapterId: string;
  whole?: number;
  peer?: PeerCopyOf;
}

export interface ArchiveManifest {
  seriesId: string;
  title: string;
  source: { adapter: string; mangaId: string; sourceName: string; title: string } | null;
  /**
   * Copied from a linked server's Local collection (`peer-copy` in `routes/peers.ts`),
   * not kept from a source here: whose, and their Suwayomi's id for it. Such a
   * series has no `source`, deliberately: their Suwayomi's ids mean nothing to
   * this one, so nothing that looks a kept series up by Suwayomi id (Browse's
   * Local collection, the sweep, a friend's copy) can mistake it for one of its
   * own. Its entry id is `peer-<link>-<their id>`.
   */
  peer?: PeerCopyOf;
  startedAt: number;
  updatedAt: number;
  chapters: ArchiveChapter[];
}

export interface QueueItem {
  seriesId: string;
  chapterId: string;
  number: number;
  name: string;
  tries: number;
  error: string | null;
  /** Fetched from another source's chapter instead: see `ArchiveChapter.from`. */
  from?: ElsewhereChapter;
  /** Look for a better copy to replace the one kept: see `ArchiveChapter.replace`. */
  replace?: true;
}

export interface ArchiveIndexEntry {
  seriesId: string;
  folder: string;
  title: string;
  addedAt: number;
  /**
   * Suwayomi's id for it, which is what every copy on this PC means by "this
   * series" (plan A). A series id is one copy's own: your copy and a friend's
   * call the same series by different ids, and only the Suwayomi they share
   * agrees with itself. Absent from an entry written before copies; read from
   * its manifest when needed (`mangaIdOf`).
   */
  mangaId?: string;
  /** Who asked for it to be kept: `you`, or a friend's copy by name. */
  keptFor?: string[];
}

export interface ArchiveIndex {
  series: ArchiveIndexEntry[];
  queue: QueueItem[];
}

/* ------------------------------------------------------------------ *
 * Paths
 * ------------------------------------------------------------------ */

/**
 * A series id is put into a path, so it is checked rather than trusted.
 *
 * The habit picture route is the cautionary tale this repeats the guard from:
 * `habit-${id}.png` made `habit-` its own path segment, so a `..` after it
 * climbed out of the data folder and read a file that was none of its business.
 * The same shape of mistake is available here, one directory deeper.
 */
const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;

/** What a person should see in a file manager, with nothing a path can use. */
function titleSlug(title: string): string {
  const cleaned = title
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    // Windows refuses a name ending in a dot or a space, silently, at write time.
    .replace(/[. ]+$/, '');
  return cleaned || 'Untitled';
}

/** `Solo Eating (5b4d8657)` — readable, and unique even for two of one name. */
export function folderFor(seriesId: string, title: string): string {
  if (!SAFE_ID.test(seriesId)) throw new Error('not a series id');
  return `${titleSlug(title)} (${seriesId.slice(0, 8)})`;
}

/**
 * `Chapter 0012.5` — padded so a file manager sorts it the way you read it.
 *
 * Unpadded was the first version and puts chapter 10 before chapter 2 in every
 * listing on every platform, which for a nine-hundred-chapter series makes the
 * folder unusable for exactly the person this is for.
 */
export function chapterFolder(number: number): string {
  const whole = Math.floor(Math.abs(number));
  const padded = String(whole).padStart(4, '0');
  // The decimal part as the number is written: `2.1 % 1` is 0.10000000000000009,
  // and that was a folder name.
  const written = String(Math.abs(number));
  const dot = written.indexOf('.');
  const sign = number < 0 ? '-' : '';
  return `Chapter ${sign}${padded}${dot >= 0 ? written.slice(dot) : ''}`;
}

/** `image/webp` → `webp`. Unknown types keep their bytes under a plain name. */
export function extensionFor(type: string): string {
  const known: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
  };
  return known[type.split(';')[0].trim().toLowerCase()] ?? 'img';
}

/* ------------------------------------------------------------------ *
 * The index, and each series' manifest
 * ------------------------------------------------------------------ */

/**
 * Written whole and renamed into place (`writeFileAtomic`, which tries the
 * rename again when Windows refuses it). A manifest is rewritten after every
 * page, and OneDrive holding the file an instant stopped a download with
 * EPERM: seen on Eleceed, mid-chapter, with the app in a OneDrive folder.
 */
function writeJson(path: string, value: unknown): void {
  writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function readIndex(): ArchiveIndex {
  try {
    const parsed = JSON.parse(readFileSync(indexPath(), 'utf8').replace(/^﻿/, '')) as Partial<ArchiveIndex>;
    return {
      series: Array.isArray(parsed.series) ? parsed.series : [],
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
    };
  } catch {
    return { series: [], queue: [] };
  }
}

export function writeIndex(index: ArchiveIndex): void {
  writeJson(indexPath(), index);
}

export function manifestPath(folder: string): string {
  return join(archiveRoot(), folder, 'series.json');
}

export function readManifest(folder: string): ArchiveManifest | null {
  try {
    return JSON.parse(readFileSync(manifestPath(folder), 'utf8').replace(/^﻿/, '')) as ArchiveManifest;
  } catch {
    return null;
  }
}

export function writeManifest(folder: string, manifest: ArchiveManifest): void {
  writeJson(manifestPath(folder), { ...manifest, updatedAt: Date.now() });
}

/** The archived series' folder, or null if it is not archived. */
export function folderOf(seriesId: string, mangaId?: string | null): string | null {
  return entryFor(readIndex(), seriesId, mangaId)?.folder ?? null;
}

export function isArchived(seriesId: string, mangaId?: string | null): boolean {
  return folderOf(seriesId, mangaId) !== null;
}

/** An entry's Suwayomi id: recorded, or read from its manifest for an older entry. */
function mangaIdOf(entry: ArchiveIndexEntry): string | null {
  return entry.mangaId ?? readManifest(entry.folder)?.source?.mangaId ?? null;
}

/**
 * The entry for a series: by this copy's id, or by the Suwayomi id every copy
 * shares, which is how your copy finds a series a friend asked to keep and a
 * friend finds one you keep. One series is kept once, whoever asked.
 */
function entryFor(index: ArchiveIndex, seriesId: string, mangaId?: string | null): ArchiveIndexEntry | undefined {
  return (
    index.series.find((s) => s.seriesId === seriesId) ??
    (mangaId ? index.series.find((s) => mangaIdOf(s) === mangaId) : undefined)
  );
}

/**
 * What a kept series is and where it came from, by its entry's own id: for a
 * series kept for a friend's copy (`kept-<id>`), which is in no library here.
 */
export function keptEntry(seriesId: string): { title: string; source: NonNullable<ArchiveManifest['source']> } | null {
  const entry = readIndex().series.find((s) => s.seriesId === seriesId);
  const manifest = entry ? readManifest(entry.folder) : null;
  return manifest?.source ? { title: manifest.title, source: manifest.source } : null;
}

/** Whether each of many series is kept, from one read of the index: `isArchived` reads it for every one asked. */
export function keptLookup(): (seriesId: string, mangaId?: string | null) => boolean {
  const ids = new Set(readIndex().series.map((s) => s.seriesId));
  const mangas = keptMangaIds();
  return (seriesId, mangaId) => ids.has(seriesId) || (!!mangaId && mangas.has(mangaId));
}

/** The Suwayomi ids of everything kept, for the library's "On this PC" filter. */
export function keptMangaIds(): Set<string> {
  const ids = new Set<string>();
  for (const entry of readIndex().series) {
    const id = mangaIdOf(entry);
    if (id) ids.add(id);
  }
  return ids;
}

/** One kept series by its Suwayomi id, from the index alone: `keptSeries` reads every manifest, 55ms for 20 series, too slow to ask for each page. */
export function keptByMangaId(mangaId: string): { seriesId: string; mangaId: string; title: string } | null {
  const entry = readIndex().series.find((e) => mangaIdOf(e) === mangaId);
  return entry ? { seriesId: entry.seriesId, mangaId, title: entry.title } : null;
}

/**
 * Everything kept, as Browse's "On this PC" lists it: what it is, where it came
 * from, and how many chapters are complete.
 */
export function keptSeries(asking = 'you'): Array<{
  seriesId: string;
  mangaId: string;
  sourceName: string;
  title: string;
  complete: number;
  keptFor: string[];
}> {
  const out = [];
  for (const entry of readIndex().series) {
    const manifest = readManifest(entry.folder);
    const mangaId = entry.mangaId ?? manifest?.source?.mangaId;
    if (!mangaId || !manifest?.source) continue;
    out.push({
      seriesId: entry.seriesId,
      mangaId,
      sourceName: manifest.source.sourceName,
      title: manifest.title,
      complete: manifest.chapters.filter((c) => c.done).length,
      keptFor: (entry.keptFor ?? ['you']).map((who) => nameFor(who, asking)),
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

/* ------------------------------------------------------------------ *
 * Reading it back
 * ------------------------------------------------------------------ */

/**
 * A kept series' whole chapters, by Suwayomi id, for a linked server reading
 * this collection: only what is done, since a half-kept chapter is not one to
 * hand anybody.
 */
export function keptChapters(mangaId: string): Array<{ chapterId: string; number: number; name: string; pages: number }> | null {
  const folder = folderOf('', mangaId);
  const manifest = folder ? readManifest(folder) : null;
  if (!manifest?.source) return null;
  return manifest.chapters
    .filter((c) => c.done && !c.refetch && !c.refused)
    .map((c) => ({ chapterId: c.chapterId, number: c.number, name: c.name, pages: c.pages.length }));
}

/**
 * Every chapter a kept series' manifest lists, done or not, for a series read
 * from the Local collection first (`Series.primary`): what is done is read from
 * here, and a new chapter not kept yet is read from the source by its id, as
 * before. Null when the series is not kept.
 */
export function keptChapterList(
  seriesId: string,
  mangaId?: string | null
): Array<{ chapterId: string; number: number; name: string; done: boolean; uploadedAt: number | null; keptAt: number | null }> | null {
  const folder = folderOf(seriesId, mangaId);
  const manifest = folder ? readManifest(folder) : null;
  if (!manifest) return null;
  return manifest.chapters.filter((c) => !c.removed?.gone).map((c) => {
    const done = c.done && !c.refetch && !c.refused;
    return {
      chapterId: c.chapterId,
      number: c.number,
      name: c.name,
      done,
      uploadedAt: c.uploadedAt ?? null,
      // When it was last written: kept, or fetched again over a copy found wanting.
      keptAt: done && c.at > 0 ? c.at : null,
    };
  });
}

/**
 * Whether every chapter the source listed is in the Local collection: some, all
 * done, none waiting and none failed. What switches a series to reading from it
 * (`promoteFullyKept`).
 */
export function isFullyKept(seriesId: string, mangaId?: string | null): boolean {
  const p = seriesProgress(seriesId, mangaId);
  return p !== null && p.chapters > 0 && p.complete === p.chapters && p.queued === 0 && p.failed === 0;
}

/**
 * The page list of an archived chapter, in the source's own path form.
 *
 * Deliberately the same shape `cachedPageList` returns, so the route that
 * serves a chapter gains one `if` rather than a second way of doing things.
 */
export function archivedPageList(seriesId: string, chapterId: string, mangaId?: string | null): string[] | null {
  const folder = folderOf(seriesId, mangaId);
  if (!folder) return null;
  // The edition kept, whichever of the source's entries for that number was opened.
  const chapter = readManifest(folder)?.chapters.find((c) => c.chapterId === chapterId || c.sameAs?.includes(chapterId));
  if (!chapter || chapter.pages.length === 0 || chapter.refetch || chapter.refused) return null;
  return chapter.pages.map((p) => p.path);
}

/**
 * One archived page's bytes, looked up by the path the reader asks for, in the
 * chapter it asks for when it says (`chapterId`, or one of its `sameAs`).
 *
 * **The path alone is ambiguous.** It names a chapter by its position in the
 * series' list, which moves when a source posts a chapter late (`page-path.ts`),
 * so two kept chapters can hold the same path. Looked up by path alone, the
 * first of them answered for both: S-Class Hunter's 60 was served 59's pages
 * from a collection that held both correctly. Without a chapter (an older
 * screen), the first that has it, as before.
 */
export function archivedPage(
  seriesId: string,
  path: string,
  mangaId?: string | null,
  chapterId?: string | null
): { body: Buffer; type: string } | null {
  const folder = folderOf(seriesId, mangaId);
  if (!folder) return null;
  const manifest = readManifest(folder);
  if (!manifest) return null;

  for (const chapter of manifest.chapters) {
    if (chapterId && chapter.chapterId !== chapterId && !chapter.sameAs?.includes(chapterId)) continue;
    if (chapter.refetch || chapter.refused) continue;
    const page = chapter.pages.find((p) => p.path === path);
    if (!page) continue;
    const file = join(archiveRoot(), folder, chapter.folder, page.file);
    if (!existsSync(file)) return null;
    return { body: readFileSync(file), type: page.type };
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Starting, and stopping
 * ------------------------------------------------------------------ */

export interface ChapterToArchive {
  id: string;
  number: number;
  name: string;
  uploadedAt?: number | null;
}

/**
 * Which of a source's entries for one chapter number is kept.
 *
 * Sources list some numbers twice: two scanlations, or a re-upload. MangaFire
 * does it for most of Eleceed. Both are the same chapter, so keeping both is the
 * series on disk twice, and it was worse than that: the folder is named by
 * number, so the second copy wrote its pages over the first's. The rule is the
 * chapter list's (`pickOnePerNumber`): the newest upload, which is usually the
 * corrected one, else whichever the source listed first.
 */
export function pickEdition<T extends ChapterToArchive>(group: readonly T[]): T {
  return [...group].sort((a, b) => (b.uploadedAt ?? 0) - (a.uploadedAt ?? 0))[0]!;
}

/**
 * Archive this series, and queue everything not already on disk.
 *
 * Safe to call again: it is how "catch up on what is missing" works, and how a
 * series whose archive failed halfway is resumed. Nothing already complete is
 * fetched twice.
 */
export function startArchive(
  series: { id: string; title: string; source: { adapter: string; mangaId: string; sourceName: string; title: string } | null },
  chapters: readonly ChapterToArchive[],
  keptFor = 'you'
): { queued: number; already: number; gone: number } {
  if (!SAFE_ID.test(series.id)) throw new Error('not a series id');

  const index = readIndex();
  // Already kept, by this id or for another copy by Suwayomi's: kept once.
  let entry = entryFor(index, series.id, series.source?.mangaId);
  if (!entry) {
    entry = { seriesId: series.id, folder: folderFor(series.id, series.title), title: series.title, addedAt: Date.now() };
    index.series.push(entry);
  }
  if (series.source?.mangaId) entry.mangaId = series.source.mangaId;
  entry.keptFor = [...new Set([...(entry.keptFor ?? ['you']), keptFor])];
  // The queue and the manifest are the entry's, whichever copy's id asked.
  const entryId = entry.seriesId;

  const manifest: ArchiveManifest = readManifest(entry.folder) ?? {
    seriesId: entryId,
    title: series.title,
    source: series.source,
    startedAt: Date.now(),
    updatedAt: Date.now(),
    chapters: [],
  };
  // The source can be relinked after archiving started; the newest answer wins,
  // and what is already on disk is untouched by that.
  manifest.source = series.source ?? manifest.source;
  manifest.title = series.title;

  let queued = 0;
  let already = 0;

  // One copy of each chapter number; see `pickEdition`.
  const byNumber = new Map<number, ChapterToArchive[]>();
  for (const chapter of chapters) {
    const group = byNumber.get(chapter.number);
    if (group) group.push(chapter);
    else byNumber.set(chapter.number, [chapter]);
  }

  for (const [number, group] of byNumber) {
    let have = manifest.chapters.find((c) => c.number === number);
    if (!have) {
      const pick = pickEdition(group);
      have = {
        number,
        name: pick.name,
        chapterId: pick.id,
        uploadedAt: pick.uploadedAt ?? null,
        folder: chapterFolder(number),
        pages: [],
        expected: null,
        done: false,
        error: null,
        at: 0,
      };
      manifest.chapters.push(have);
    } else if (have.removed) {
      // Deleted by hand: not from the source that still lists the one deleted.
      if (group.some((c) => c.id === have!.chapterId)) {
        delete have.removed.gone;
        continue;
      }
      const pick = pickEdition(group);
      have.chapterId = pick.id;
      have.name = pick.name;
      have.uploadedAt = pick.uploadedAt ?? null;
      delete have.sameAs;
      delete have.removed;
    } else if (!have.done && !group.some((c) => c.id === have!.chapterId)) {
      // The edition it was fetching has gone from the source. Its half-fetched
      // pages were never a whole chapter; one that is there is fetched instead.
      for (const page of have.pages) rmSync(join(archiveRoot(), entry.folder, have.folder, page.file), { force: true });
      const pick = pickEdition(group);
      have.chapterId = pick.id;
      have.name = pick.name;
      have.pages = [];
      have.expected = null;
    }
    const kept = have;
    // Kept before release dates were recorded, or listed without one then.
    if (kept.uploadedAt == null) {
      const listed = group.find((c) => c.id === kept.chapterId) ?? pickEdition(group);
      if (listed.uploadedAt != null) kept.uploadedAt = listed.uploadedAt;
    }
    const others = group.map((c) => c.id).filter((id) => id !== kept.chapterId);
    if (others.length > 0) kept.sameAs = [...new Set([...(kept.sameAs ?? []), ...others])];

    if (kept.done) {
      already += 1;
      continue;
    }
    const waiting = index.queue.find((q) => q.seriesId === entryId && q.chapterId === kept.chapterId);
    if (waiting) {
      // Asked for again by hand: a chapter that had given up gets its tries back.
      waiting.tries = 0;
      waiting.error = null;
      continue;
    }
    // Another edition of this number queued earlier is replaced by this one.
    index.queue = index.queue.filter((q) => !(q.seriesId === entryId && q.number === number));
    index.queue.push({
      seriesId: entryId,
      chapterId: kept.chapterId,
      number,
      name: kept.name,
      tries: 0,
      error: null,
      ...(kept.from ? { from: kept.from } : {}),
    });
    queued += 1;
  }

  /*
   * Deleted by hand, and the source has no chapter of that number: it leaves
   * the list (`removed.gone`). Never from an empty answer, which is a source
   * failing rather than a series with no chapters.
   */
  const gone = byNumber.size === 0 ? [] : manifest.chapters.filter((c) => c.removed && !c.removed.gone && !byNumber.has(c.number));
  for (const c of gone) c.removed!.gone = true;

  manifest.chapters.sort((a, b) => a.number - b.number);
  writeManifest(entry.folder, manifest);
  writeIndex(index);
  if (gone.length > 0) forgetRelease(series.id, gone.map((c) => c.number), Math.max(...byNumber.keys()));
  return { queued, already, gone: gone.length };
}

/**
 * Copy a series from a linked server's Local collection into this one: queued
 * like any kept series, its pages fetched from their server (`ArchiveTools.peer`).
 * Safe to call again, which is how a copy catches up with what they kept since.
 */
export function startPeerCopy(
  of: PeerCopyOf,
  title: string,
  chapters: readonly ChapterToArchive[]
): { seriesId: string; queued: number; already: number } {
  const seriesId = peerCopyId(of.id, of.mangaId);
  const added = startArchive({ id: seriesId, title, source: null }, chapters);
  const folder = folderOf(seriesId);
  const manifest = folder ? readManifest(folder) : null;
  if (folder && manifest) {
    manifest.peer = of;
    writeManifest(folder, manifest);
  }
  return { seriesId, ...added };
}

/** Every series copied from a linked server, for Browse's Local collection. */
export function peerCopies(): Array<{ seriesId: string; title: string; of: PeerCopyOf; chapters: number; complete: number }> {
  const out = [];
  for (const entry of readIndex().series) {
    if (!isPeerCopy(entry.seriesId)) continue;
    const manifest = readManifest(entry.folder);
    if (!manifest?.peer) continue;
    out.push({
      seriesId: entry.seriesId,
      title: manifest.title,
      of: manifest.peer,
      chapters: manifest.chapters.length,
      complete: manifest.chapters.filter((c) => c.done).length,
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

/** A copied series' chapters, as kept here. */
export function copiedChapters(seriesId: string): Array<{ chapterId: string; number: number; name: string; pages: number; done: boolean }> | null {
  if (!isPeerCopy(seriesId)) return null;
  const folder = folderOf(seriesId);
  const manifest = folder ? readManifest(folder) : null;
  if (!manifest?.peer) return null;
  return manifest.chapters.map((c) => ({ chapterId: c.chapterId, number: c.number, name: c.name, pages: c.pages.length, done: c.done }));
}

/**
 * One series' manifest with each chapter number down to one edition, and the
 * pages the dropped editions wrote taken off the disk.
 *
 * What keeping both did, before `pickEdition`: the two shared a folder, so the
 * one fetched second wrote `001.jpg` and on over the first's. So the edition
 * kept is the one whose every page on disk is still the size it recorded, which
 * is whole; if neither is, the one written last, with any page it lost dropped
 * so it is fetched again. A size match is the test because an overwritten page
 * is another picture, and two pictures the same size to the byte is not a thing
 * that happens.
 *
 * Exported with the folder passed in, so `manga-check` can drive it on a
 * throwaway one.
 */
export function mendManifest(
  seriesDir: string,
  manifest: ArchiveManifest
): { dropped: string[]; refetch: string[]; freed: number } {
  const sizeOf = (chapter: ArchiveChapter, file: string): number | null => {
    try {
      return statSync(join(seriesDir, chapter.folder, file)).size;
    } catch {
      return null;
    }
  };
  const intact = (c: ArchiveChapter) =>
    c.done && c.pages.length > 0 && c.pages.every((p) => sizeOf(c, p.file) === p.bytes);

  const byNumber = new Map<number, ArchiveChapter[]>();
  for (const c of manifest.chapters) {
    const group = byNumber.get(c.number);
    if (group) group.push(c);
    else byNumber.set(c.number, [c]);
  }

  const dropped: string[] = [];
  const refetch: string[] = [];
  let freed = 0;
  const keep: ArchiveChapter[] = [];
  for (const group of byNumber.values()) {
    if (group.length === 1) {
      keep.push(group[0]!);
      continue;
    }
    const kept = group.find(intact) ?? [...group].sort((a, b) => b.at - a.at)[0]!;
    if (!intact(kept)) {
      kept.pages = kept.pages.filter((p) => sizeOf(kept, p.file) === p.bytes);
      if (kept.done) {
        kept.done = false;
        kept.error = null;
      }
      refetch.push(kept.chapterId);
    }
    const ownFiles = new Set(kept.pages.map((p) => join(kept.folder, p.file)));
    for (const other of group) {
      if (other === kept) continue;
      dropped.push(other.chapterId);
      kept.sameAs = [...new Set([...(kept.sameAs ?? []), other.chapterId, ...(other.sameAs ?? [])])];
      // Only files this edition recorded, and none the kept one is using.
      for (const page of other.pages) {
        const file = join(other.folder, page.file);
        if (ownFiles.has(file)) continue;
        const size = sizeOf(other, page.file);
        if (size === null) continue;
        rmSync(join(seriesDir, file), { force: true });
        freed += size;
      }
    }
    kept.sameAs = kept.sameAs?.filter((id) => id !== kept.chapterId);
    keep.push(kept);
  }
  manifest.chapters = keep.sort((a, b) => a.number - b.number);
  return { dropped, refetch, freed };
}

/**
 * Every kept series mended, once at startup: see `mendManifest`. Does nothing
 * on a series with one edition per number, which after the first run is all of
 * them.
 */
export function mendEditions(): { series: number; dropped: number; refetch: number; freed: number } {
  const total = { series: 0, dropped: 0, refetch: 0, freed: 0 };
  if (running) return total;
  const index = readIndex();
  let indexChanged = false;
  for (const entry of index.series) {
    const manifest = readManifest(entry.folder);
    if (!manifest) continue;
    const numbers = new Set(manifest.chapters.map((c) => c.number));
    if (numbers.size === manifest.chapters.length) continue;

    const result = mendManifest(join(archiveRoot(), entry.folder), manifest);
    writeManifest(entry.folder, manifest);
    total.series += 1;
    total.dropped += result.dropped.length;
    total.refetch += result.refetch.length;
    total.freed += result.freed;

    // The queue: nothing for a dropped edition, and the kept one if it lost pages.
    const gone = new Set(result.dropped);
    index.queue = index.queue.filter((q) => !(q.seriesId === entry.seriesId && gone.has(q.chapterId)));
    for (const id of result.refetch) {
      const chapter = manifest.chapters.find((c) => c.chapterId === id)!;
      if (index.queue.some((q) => q.seriesId === entry.seriesId && q.chapterId === id)) continue;
      index.queue.push({ seriesId: entry.seriesId, chapterId: id, number: chapter.number, name: chapter.name, tries: 0, error: null });
    }
    indexChanged = true;
  }
  if (indexChanged) writeIndex(index);
  return total;
}

/**
 * Stop archiving it.
 *
 * **The files are kept unless deleting them is asked for**, and that default is
 * the whole character of this feature: "stop following what comes next" and
 * "throw away what I already saved" are different decisions, and only one of
 * them can be undone. The same distinction the notes folder menu draws between
 * removing a folder and removing the notes in it.
 */
export function stopArchive(
  seriesId: string,
  options: { deleteFiles?: boolean; mangaId?: string | null } = {}
): { removed: boolean; deleted: boolean } {
  const index = readIndex();
  const entry = entryFor(index, seriesId, options.mangaId);
  if (!entry) return { removed: false, deleted: false };

  index.series = index.series.filter((s) => s !== entry);
  index.queue = index.queue.filter((q) => q.seriesId !== entry.seriesId);
  writeIndex(index);

  if (!options.deleteFiles) return { removed: true, deleted: false };

  // Resolved from the index rather than rebuilt from the id, so this can only
  // ever remove a folder this file wrote down.
  rmSync(join(archiveRoot(), entry.folder), { recursive: true, force: true });
  return { removed: true, deleted: true };
}

/* ------------------------------------------------------------------ *
 * What is actually there
 * ------------------------------------------------------------------ */

export interface SeriesProgress {
  seriesId: string;
  title: string;
  folder: string;
  addedAt: number;
  chapters: number;
  complete: number;
  /** Chapters that were tried and could not be finished — the honest number. */
  failed: number;
  pages: number;
  bytes: number;
  queued: number;
  updatedAt: number;
  /**
   * The chapter *numbers* that are complete on disk.
   *
   * Numbers rather than the source's chapter ids, for the reason `readChapters`
   * already gives one level up: an id belongs to one source and a relink loses
   * every mark, while a number means the same thing wherever you read it.
   *
   * It exists because the chapter list needs to say which copies of a chapter
   * exist. The ✓ there means "saved on this device", and with a series being
   * archived that read as broken — the chapter plainly *had* been downloaded,
   * just onto the PC rather than into the browser. Reported that way, and the
   * answer is for the screen to name both rather than for one mark to cover
   * two different places.
   */
  savedChapters: number[];
  /** Deleted by hand, and so not fetched again from the source they came from. */
  deleted: number[];
  /** Who asked for it to be kept, by display name, or "you". See `nameFor`. */
  keptFor: string[];
  /** Chapters saved from another source than the series' own, by source. */
  fromElsewhere: Array<{ sourceName: string; count: number }>;
  /** Parts (3.1) saved as the whole chapter they are in (3), from another source. */
  asWhole: Array<{ number: number; whole: number; sourceName: string }>;
  /** Flagged to be replaced by a better copy, and what the last look found. */
  replacing: Array<{ number: number; pages: number; note: string | null; tried: number | null }>;
  /** Replaced in the last month: from how many pages to how many, and from where. */
  replaced: Array<{ number: number; was: number; pages: number; by: string; at: number }>;
}

/** `asking` is who is looking: `you` on the host, or the copy asking it. */
export function seriesProgress(seriesId: string, mangaId?: string | null, asking = 'you'): SeriesProgress | null {
  const index = readIndex();
  const entry = entryFor(index, seriesId, mangaId);
  if (!entry) return null;
  const manifest = readManifest(entry.folder);
  const chapters = manifest?.chapters ?? [];

  let pages = 0;
  let bytes = 0;
  for (const chapter of chapters) {
    for (const page of chapter.pages) {
      pages += 1;
      bytes += page.bytes;
    }
  }

  return {
    seriesId,
    title: manifest?.title ?? entry.title,
    folder: entry.folder,
    addedAt: entry.addedAt,
    // One deleted by hand is not one that is missing.
    chapters: chapters.filter((c) => !c.removed).length,
    deleted: chapters.filter((c) => c.removed && !c.removed.gone).map((c) => c.number),
    complete: chapters.filter((c) => c.done).length,
    failed: chapters.filter((c) => !c.done && c.error !== null).length,
    pages,
    bytes,
    queued: index.queue.filter((q) => q.seriesId === entry.seriesId).length,
    updatedAt: manifest?.updatedAt ?? entry.addedAt,
    savedChapters: chapters.filter((c) => c.done).map((c) => c.number),
    keptFor: (entry.keptFor ?? ['you']).map((who) => nameFor(who, asking)),
    fromElsewhere: [...chapters.reduce((m, c) => (c.from ? m.set(c.from.sourceName, (m.get(c.from.sourceName) ?? 0) + 1) : m), new Map<string, number>())].map(
      ([sourceName, count]) => ({ sourceName, count })
    ),
    asWhole: chapters.flatMap((c) =>
      c.from?.whole !== undefined ? [{ number: c.number, whole: c.from.whole, sourceName: c.from.sourceName }] : []
    ),
    replacing: chapters.flatMap((c) =>
      c.replace ? [{ number: c.number, pages: c.pages.length, note: c.replace.note ?? null, tried: c.replace.tried ?? null }] : []
    ),
    replaced: chapters.flatMap((c) =>
      c.replaced && Date.now() - c.replaced.at < 30 * DAY_MS
        ? [{ number: c.number, was: c.replaced.was, pages: c.pages.length, by: c.replaced.by, at: c.replaced.at }]
        : []
    ),
  };
}

/** Everything archived, plus what the worker is doing. */
export function overview(asking = 'you'): {
  series: SeriesProgress[];
  queued: number;
  working: { seriesId: string; number: number; name: string } | null;
  bytes: number;
  root: string;
} {
  const index = readIndex();
  const series = index.series.map((s) => seriesProgress(s.seriesId, null, asking)).filter((s): s is SeriesProgress => s !== null);
  return {
    series,
    queued: index.queue.length,
    working: working ? { seriesId: working.seriesId, number: working.number, name: working.name } : null,
    bytes: series.reduce((sum, s) => sum + s.bytes, 0),
    root: archiveRoot(),
  };
}

/* ------------------------------------------------------------------ *
 * The worker
 * ------------------------------------------------------------------ */

/** The one chapter being fetched, if any. One at a time, on purpose. */
let working: QueueItem | null = null;
let running = false;

/** When each series last had a chapter fetched, for `nextInQueue`. */
const lastServed = new Map<string, number>();

/**
 * The next chapter: the first waiting for whichever series has gone longest
 * without one. Strictly in order, a series kept today waited behind every
 * chapter of one kept yesterday (The Shepherd Wizard, 0 of 41, behind a hundred
 * of Eleceed's). Within a series it is still in order.
 */
export function nextInQueue(queue: readonly QueueItem[], served: ReadonlyMap<string, number> = lastServed): QueueItem | undefined {
  let best: QueueItem | undefined;
  const seen = new Set<string>();
  for (const item of queue) {
    if (seen.has(item.seriesId)) continue;
    seen.add(item.seriesId);
    if (!best || (served.get(item.seriesId) ?? 0) < (served.get(best.seriesId) ?? 0)) best = item;
  }
  return best;
}

export function isRunning(): boolean {
  return running;
}

/** What the worker needs from the outside, so this file talks to no source. */
export interface ArchiveTools {
  /** Suwayomi's base URL, starting it if that is allowed. Null if unavailable. */
  connect: () => Promise<string | null>;
  /** A chapter's page paths, in order. */
  pages: (chapterId: string) => Promise<string[]>;
  /**
   * The same chapter on another source, for one the series' own would not give
   * whole after `MAX_TRIES`: matched by title, and ranked by how many of the
   * chapters around it that source numbers the same way (`around`). Null when
   * nothing fits.
   */
  elsewhere?: (
    series: { seriesId: string; title: string; source: ArchiveManifest['source'] },
    number: number,
    around: number[]
  ) => Promise<ElsewhereChapter | null>;
  /**
   * A linked server's kept chapter, for a series copied from it: its page list
   * and each page, checked whole before they are handed back. Without this, a
   * copy waits in the queue.
   */
  peer?: {
    pages: (of: PeerCopyOf, chapterId: string) => Promise<string[]>;
    page: (of: PeerCopyOf, chapterId: string, path: string) => Promise<{ body: Buffer; type: string }>;
  };
  /**
   * Every copy of a kept chapter that could replace it (`replaceChapter`): the
   * series' own source's editions of that number, other sources, linked
   * servers' collections. Each with its page list, so it can be ranked by
   * pages; `kept` is how many the kept copy has, so a linked server's copy is
   * only asked for its list when it has more.
   */
  replacements?: (
    series: { seriesId: string; title: string; source: ArchiveManifest['source'] },
    chapter: { number: number; chapterId: string; sameAs: string[] },
    kept: number
  ) => Promise<Replacement[]>;
}

/** A copy that could replace a kept chapter. `edition`: the series' own source's other entry for the number. */
export interface Replacement extends Candidate {
  from: ElsewhereChapter;
  paths: string[];
  edition?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Work the queue until it is empty.
 *
 * Re-entrant by design — every caller that might have added something calls it,
 * and a second call while one is running simply returns. That is the same
 * arrangement `fillChapter` uses, one level up.
 */
export async function runQueue(tools: ArchiveTools): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const index = readIndex();
      const next = nextInQueue(index.queue);
      if (!next) return;

      // A copy from a linked server asks that server, not Suwayomi.
      const fromPeer = isPeerCopy(next.seriesId);
      if (fromPeer && !tools.peer) return;
      const url = fromPeer ? '' : await tools.connect();
      if (!fromPeer && !url) {
        /*
         * Nothing to fetch from. Left in the queue rather than failed: "the
         * source is not running" is not a fact about this chapter, and marking
         * it as a failure would put a permanent hole in an archive over a JVM
         * that was asleep.
         */
        return;
      }

      working = next;
      lastServed.set(next.seriesId, Date.now());
      if (next.replace) {
        // Never a failure of the chapter: the copy kept stands whatever happens here.
        try {
          await replaceChapter(url ?? '', next, tools);
        } catch (error) {
          console.warn('manga archive: replacing a chapter failed', error);
        } finally {
          dequeue(next);
          working = null;
        }
        await sleep(CHAPTER_PAUSE_MS);
        continue;
      }
      try {
        await fetchChapter(url ?? '', next, tools);
        dequeue(next);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'could not fetch the chapter';
        // Asking the same source again gets the same pages: straight to another source.
        const gaveUp = noteFailure(next, message, error instanceof RefusedChapter);
        if (gaveUp && !next.from && !fromPeer && tools.elsewhere) await tryElsewhere(next, tools);
      } finally {
        working = null;
      }

      await sleep(CHAPTER_PAUSE_MS);
    }
  } finally {
    running = false;
    working = null;
  }
}

function dequeue(item: QueueItem): void {
  const index = readIndex();
  index.queue = index.queue.filter((q) => !(q.seriesId === item.seriesId && q.chapterId === item.chapterId));
  writeIndex(index);
}

/**
 * Record a failed attempt, and give up after `MAX_TRIES`.
 *
 * Giving up moves it out of the queue and **leaves it in the manifest with its
 * reason**, which is the difference between an archive that knows it has a hole
 * and one that quietly pretends it does not.
 */
function noteFailure(item: QueueItem, full: string, final = false): boolean {
  // Suwayomi's errors carry the whole Java stack; the first line is the reason.
  const first = full.split(/\r?\n/)[0]!.trim().slice(0, 300);
  const message = item.from ? `${item.from.sourceName}: ${first}` : first;
  const index = readIndex();
  const waiting = index.queue.find((q) => q.seriesId === item.seriesId && q.chapterId === item.chapterId);
  let gaveUp = false;
  if (waiting) {
    waiting.tries += 1;
    waiting.error = message;
    if (waiting.tries >= MAX_TRIES || final) {
      index.queue = index.queue.filter((q) => q !== waiting);
      gaveUp = true;
    } else {
      // To the back, so one bad chapter cannot block the rest of the series.
      index.queue = [...index.queue.filter((q) => q !== waiting), waiting];
    }
  }
  writeIndex(index);

  const folder = folderOf(item.seriesId);
  if (!folder) return gaveUp;
  const manifest = readManifest(folder);
  const chapter = manifest?.chapters.find((c) => c.chapterId === item.chapterId);
  if (!manifest || !chapter || chapter.removed) return gaveUp;
  chapter.error = message;
  chapter.at = Date.now();
  writeManifest(folder, manifest);
  return gaveUp;
}

/**
 * The series' own source would not give this chapter whole, three times
 * running: look for it on another, and queue it from there.
 *
 * Found first in real use: two pages of Eleceed 3.1 on MangaFire are PNGs of
 * more than 10MB, and both arrived cut off at 10MB every time, so the chapter
 * stayed at 36 of 38 however often it was asked for. Asking again could never
 * mend that; another source's copy can.
 *
 * `around` is the chapter numbers kept either side of it, so a source that
 * numbers them the same way is preferred: one that has 3, 3.1 and 4 is far
 * likelier to be the same series split the same way than one that has 3.1 and
 * nothing near it.
 */
async function tryElsewhere(item: QueueItem, tools: ArchiveTools): Promise<void> {
  const index = readIndex();
  const entry = entryFor(index, item.seriesId);
  const manifest = entry ? readManifest(entry.folder) : null;
  if (!entry || !manifest) return;
  const around = manifest.chapters
    .map((c) => c.number)
    .filter((n) => n !== item.number && Math.abs(n - item.number) <= 2);
  let found: ElsewhereChapter | null = null;
  try {
    found = await tools.elsewhere!({ seriesId: item.seriesId, title: manifest.title, source: manifest.source }, item.number, around);
  } catch {
    found = null;
  }
  if (!found) return;
  const fresh = readIndex();
  if (fresh.queue.some((q) => q.seriesId === item.seriesId && q.chapterId === item.chapterId)) return;
  fresh.queue.push({ ...item, tries: 0, error: null, from: found });
  writeIndex(fresh);
}

/**
 * Write one chapter being fetched into its series' manifest as it is **now**.
 *
 * Fetching a chapter takes minutes, and it used to write back the manifest it
 * read at the start, so anything done to the series meanwhile was undone by the
 * next page: another chapter flagged for replacing, or deleted (2026-12-24).
 * False when this chapter has itself been deleted or listed under another id
 * since; what was fetched of it goes, and the caller stops.
 */
function saveFetched(folder: string, chapter: ArchiveChapter): boolean {
  const fresh = readManifest(folder);
  const at = fresh?.chapters.findIndex((c) => c.chapterId === chapter.chapterId) ?? -1;
  const now = fresh?.chapters[at];
  if (!fresh || !now || now.removed) {
    if (now?.removed) clearFolder(join(archiveRoot(), folder, chapter.folder));
    return false;
  }
  const merged: ArchiveChapter = { ...chapter, uploadedAt: chapter.uploadedAt ?? now.uploadedAt };
  // Flagged or unflagged by hand while it was being fetched.
  if (now.replace) merged.replace = now.replace;
  else delete merged.replace;
  const sameAs = [...new Set([...(chapter.sameAs ?? []), ...(now.sameAs ?? [])])];
  if (sameAs.length > 0) merged.sameAs = sameAs;
  fresh.chapters[at] = merged;
  writeManifest(folder, fresh);
  return true;
}

/** One chapter: its page list, then its images, one at a time. */
async function fetchChapter(baseUrl: string, item: QueueItem, tools: ArchiveTools): Promise<void> {
  const folder = folderOf(item.seriesId);
  if (!folder) return; // Stopped while it was queued; nothing to do.

  // A copy from a linked server, the whole series or (`from.peer`) this one chapter.
  const peer = readManifest(folder)?.peer ?? item.from?.peer ?? null;
  const peerChapter = item.from?.peer ? item.from.chapterId : item.chapterId;
  if (peer && !tools.peer) return;
  const paths = peer ? await tools.peer!.pages(peer, peerChapter) : await tools.pages(item.from?.chapterId ?? item.chapterId);
  if (paths.length === 0) throw new Error(peer ? `${peer.name}'s server listed no pages for this chapter` : 'the source listed no pages for this chapter');

  const manifest = readManifest(folder);
  const chapter = manifest?.chapters.find((c) => c.chapterId === item.chapterId);
  if (!manifest || !chapter || chapter.removed) return;

  /*
   * From another source: that source's pages only. What the series' own source
   * gave is another scan, split differently, so it goes rather than being
   * mixed in; it was never a whole chapter.
   */
  if (item.from && chapter.from?.chapterId !== item.from.chapterId) {
    for (const page of chapter.pages) rmSync(join(archiveRoot(), folder, chapter.folder, page.file), { force: true });
    chapter.pages = [];
    chapter.from = item.from;
    chapter.sameAs = [...new Set([...(chapter.sameAs ?? []), item.from.chapterId])];
  }

  chapter.expected = paths.length;
  const dir = join(archiveRoot(), folder, chapter.folder);
  mkdirSync(dir, { recursive: true });

  for (const path of paths) {
    /*
     * A page kept on an earlier attempt is matched by its page number, not its
     * path: the path names the chapter's position in the list, which may have
     * moved since (`page-path.ts`), while the number of a page in this chapter
     * does not. Its path is brought up to date, so the list served is current.
     */
    // Not while it is being fetched again: every page is asked for, over the one here.
    const already = chapter.refetch ? undefined : chapter.pages.find((p) => samePage(p.path, path) && existsSync(join(dir, p.file)));
    if (already) {
      already.path = path;
      continue;
    }

    /*
     * From the reading cache when it is there: a chapter read and then kept
     * is already on this disk (`cachedPageAnywhere`), so copying it costs the
     * site nothing. Otherwise through `sharedPage`, so a page somebody is
     * reading as it is kept is fetched once, with the reader's retries. Both
     * refuse a page that is not a whole picture, which matters most here: a
     * cut-off page archived is a gap that would be served in preference to the
     * source forever.
     */
    // A linked server's paths name its own Suwayomi's chapters, so this disk's caches are never asked for them.
    const fromCache = peer ? null : cachedPageAnywhere(path, item.from?.chapterId ?? item.chapterId);
    /*
     * Made smaller first when the collection is set to (`archiveQuality`,
     * `compress.ts`). Read per page, so changing it takes effect on the next
     * page rather than the next chapter; a page that would not come out
     * smaller is kept as it came.
     */
    const { body, type } = await compress(
      fromCache ?? (peer ? await tools.peer!.page(peer, peerChapter, path) : await sharedPage(`${baseUrl}${path}`)),
      read().archiveQuality
    );

    /*
     * Numbered from the source's own page path rather than from the loop, so a
     * page fetched out of order — a resumed chapter filling its gaps — still
     * lands on the right filename. A path that does not match falls back to its
     * position, which is the ordinary case for a source that numbers
     * differently.
     */
    const matched = PAGE_PATH.exec(path);
    const position = matched ? Number.parseInt(matched[1], 10) + 1 : paths.indexOf(path) + 1;
    const file = `${String(position).padStart(3, '0')}.${extensionFor(type)}`;

    writeFileAtomic(join(dir, file), body);

    chapter.pages = [...chapter.pages.filter((p) => !samePage(p.path, path)), { path, file, type, bytes: body.length }].sort(
      (a, b) => a.file.localeCompare(b.file)
    );
    chapter.at = Date.now();
    // Written per page, so an interrupted chapter resumes at the page it
    // reached rather than starting the chapter again.
    if (!saveFetched(folder, chapter)) return;
  }

  chapter.done = chapter.pages.length >= paths.length;
  chapter.error = chapter.done ? null : 'some pages are still missing';
  chapter.at = Date.now();
  if (chapter.done) {
    /*
     * Whole, but is it the chapter? A site's placeholder, or its pages out of
     * order (`refusal`), is refused rather than kept as done: its files stay,
     * unserved, and the worker looks for it on another source.
     */
    const why = await refusal(chapter, dir, item.seriesId);
    chapter.reviewed = true;
    if (why) {
      chapter.done = false;
      chapter.refused = why;
      chapter.error = why;
      if (!saveFetched(folder, chapter)) return;
      throw new RefusedChapter(why);
    }
    delete chapter.refused;
    delete chapter.refetch;
  }
  if (!saveFetched(folder, chapter)) return;
  // A chapter that came out the same as another is fetched again: see `mendDuplicates`.
  if (chapter.done) mendDuplicates(item.seriesId);
}

/** A chapter kept whole whose pages are not the chapter: straight to another source, not asked again. */
export class RefusedChapter extends Error {}

/**
 * Why a chapter kept whole is not the chapter, or null when it is (2026-11-23).
 *
 * - **One picture that is a site's placeholder**, by fingerprint
 *   (`placeholderOf`). Not "the same single picture as another chapter":
 *   that was tried and caught an uploader's goodbye note Eleceed's source
 *   posted twice, as 211.1 and 223.1, which then went to another source and
 *   came back as whole chapters 211 and 223 over again.
 * - **Pages out of order** (`chapterOrder`, `judgeOrder`): decodes every page
 *   once, about a second a chapter, which is little beside fetching it. Not
 *   for a series you said the check is wrong about (`Series.trustOrder`).
 */
export async function refusal(chapter: ArchiveChapter, dir: string, seriesId: string): Promise<string | null> {
  const bytesOf = (file: string): Buffer | null => {
    try {
      return readFileSync(join(dir, file));
    } catch {
      return null;
    }
  };
  if (chapter.pages.length === 1) {
    const body = bytesOf(chapter.pages[0]!.file);
    const site = body ? placeholderOf(body) : null;
    return site ? placeholderMessage(site) : null;
  }
  if (trustsOrder(seriesId)) return null;
  const verdict = await chapterOrder(chapter.pages.map((p) => () => bytesOf(p.file)));
  return verdict?.scrambled ? SCRAMBLED_MESSAGE : null;
}

/** Kept from this day on, a chapter is looked at by `reviewKept`: the day before Atsumaru's shuffled chapters were first kept. */
const REVIEW_SINCE = Date.parse('2026-11-19T00:00:00Z');

/**
 * Once at startup, in the background: chapters kept before chapters were
 * checked as they were kept (`refusal`). Every one-page chapter, which is
 * cheap, and every chapter kept since `REVIEW_SINCE`, which decodes it; once
 * each (`reviewed`). One refused is queued again to be fetched afresh, over its
 * own files, and goes from there to another source if the series' own still
 * sends it broken. Returns the chapters refused.
 */
export async function reviewKept(): Promise<Array<{ series: string; chapter: number; why: string }>> {
  const refused: Array<{ series: string; chapter: number; why: string }> = [];
  for (const entry of readIndex().series) {
    const before = readManifest(entry.folder);
    if (!before || before.peer) continue;
    for (const kept of before.chapters) {
      if (!kept.done || kept.reviewed || kept.refused || kept.from) continue;
      if (kept.pages.length !== 1 && kept.at < REVIEW_SINCE) continue;
      const why = await refusal(kept, join(archiveRoot(), entry.folder, kept.folder), entry.seriesId);
      // Read again after the await: the worker may have written meanwhile.
      const manifest = readManifest(entry.folder);
      const chapter = manifest?.chapters.find((c) => c.chapterId === kept.chapterId);
      if (!manifest || !chapter || !chapter.done) continue;
      chapter.reviewed = true;
      if (why) {
        chapter.done = false;
        chapter.refused = why;
        chapter.refetch = true;
        chapter.error = why;
        chapter.at = Date.now();
        refused.push({ series: manifest.title, chapter: chapter.number, why });
        const index = readIndex();
        if (!index.queue.some((q) => q.seriesId === entry.seriesId && q.chapterId === chapter.chapterId)) {
          index.queue.push({ seriesId: entry.seriesId, chapterId: chapter.chapterId, number: chapter.number, name: chapter.name, tries: 0, error: null });
          writeIndex(index);
        }
      }
      writeManifest(entry.folder, manifest);
    }
  }
  return refused;
}

/** The same page of a chapter: the same page number, whatever position the path gave the chapter. */
function samePage(a: string, b: string): boolean {
  if (a === b) return true;
  const x = PAGE_PATH.exec(a);
  const y = PAGE_PATH.exec(b);
  return Boolean(x && y && x[1] === y[1]);
}

/**
 * Kept chapters of one series with the same pictures (`sameChapterTwice`), the
 * mark of pages fetched by an address gone stale (`page-path.ts`): their pages
 * are thrown away and they are queued again, to be fetched by their chapter ids
 * now. Which of two is wrong cannot be told from the bytes, so both go.
 *
 * Once only per chapter (`twiceAt`): one found the same again after being
 * fetched afresh is the source's own doing, and it keeps its pages with an
 * error saying so. A chapter saved from another source is left out, being
 * another scan. Run after each chapter is kept and once at startup over every
 * series. Returns the chapters queued again.
 */
export function mendDuplicates(seriesId?: string): string[] {
  const index = readIndex();
  const queued: string[] = [];
  let queueChanged = false;
  for (const entry of index.series) {
    if (seriesId && entry.seriesId !== seriesId) continue;
    const manifest = readManifest(entry.folder);
    if (!manifest) continue;
    const pageNumber = (p: ArchivePage) => Number.parseInt(PAGE_PATH.exec(p.path)?.[1] ?? '-1', 10);
    const candidates = manifest.chapters.filter((c) => c.done && !c.from);
    const sizes = (c: ArchiveChapter): number[] => {
      const out: number[] = Array.from({ length: Math.max(c.expected ?? 0, c.pages.length) }, () => -1);
      for (const p of c.pages) {
        const at = pageNumber(p);
        if (at >= 0 && at < out.length) out[at] = p.bytes;
      }
      return out;
    };
    const twice = sameChapterTwice(candidates.map((c) => ({ id: c.chapterId, sizes: sizes(c) })));
    if (twice.size === 0) continue;
    for (const chapter of candidates) {
      if (!twice.has(chapter.chapterId)) continue;
      const partner = candidates.find((o) => o !== chapter && twice.has(o.chapterId) && sameChapterTwice([
        { id: 'a', sizes: sizes(chapter) },
        { id: 'b', sizes: sizes(o) },
      ]).size > 0);
      if (chapter.twiceAt) {
        chapter.error = `the source gives the same pages as chapter ${partner?.number ?? '?'}`;
        continue;
      }
      // Over its own files as the new ones come, never deleted first: see `refetch`.
      chapter.refetch = true;
      chapter.done = false;
      chapter.error = null;
      chapter.twiceAt = Date.now();
      chapter.at = Date.now();
      queued.push(chapter.chapterId);
      if (!index.queue.some((q) => q.seriesId === entry.seriesId && q.chapterId === chapter.chapterId)) {
        index.queue.push({ seriesId: entry.seriesId, chapterId: chapter.chapterId, number: chapter.number, name: chapter.name, tries: 0, error: null });
        queueChanged = true;
      }
    }
    writeManifest(entry.folder, manifest);
  }
  if (queueChanged) writeIndex(index);
  return queued;
}

/**
 * Throw away a kept chapter's pages and fetch it again, asked for by hand from
 * the reader ("Wrong pages? Fetch this chapter again") for when the automatic
 * check above did not see it. By its id or one of its `sameAs`. Returns whether
 * it was kept here at all.
 */
export function refetchKeptChapter(seriesId: string, chapterId: string, mangaId?: string | null): boolean {
  const index = readIndex();
  const entry = entryFor(index, seriesId, mangaId);
  if (!entry) return false;
  const manifest = readManifest(entry.folder);
  const chapter = manifest?.chapters.find((c) => c.chapterId === chapterId || c.sameAs?.includes(chapterId));
  if (!manifest || !chapter || chapter.removed) return false;
  // Over its own files as the new ones come, never deleted first: see `refetch`.
  chapter.refetch = true;
  chapter.done = false;
  chapter.error = null;
  chapter.at = Date.now();
  // Asked for by hand: the automatic check may look again once it is back.
  delete chapter.twiceAt;
  writeManifest(entry.folder, manifest);
  const waiting = index.queue.filter((q) => !(q.seriesId === entry.seriesId && q.chapterId === chapter.chapterId));
  // To the front: somebody is waiting on it. From where its pages came, if not the series' own source.
  index.queue = [
    { seriesId: entry.seriesId, chapterId: chapter.chapterId, number: chapter.number, name: chapter.name, tries: 0, error: null, ...(chapter.from ? { from: chapter.from } : {}) },
    ...waiting,
  ];
  writeIndex(index);
  return true;
}

/* ------------------------------------------------------------------ *
 * Deleting a kept chapter by hand (2026-12-24)
 * ------------------------------------------------------------------ */

/** A chapter's folder off the disk, waiting out OneDrive or a virus scanner. False when Windows still refused. */
function clearFolder(dir: string): boolean {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete one chapter from the collection, by number: asked for as a way out of
 * a wrong chapter already downloaded, which switching sources did not give,
 * since what is done is kept by number whatever source the series follows.
 *
 * Recorded first (`ArchiveChapter.removed`) and the files after, so a delete
 * Windows refuses partway leaves strays rather than a chapter that claims pages
 * it does not have. `ids` is every id it answered to, for the reading cache.
 * Null when there is no such chapter here.
 */
export function deleteKeptChapter(seriesId: string, number: number, mangaId?: string | null): { ids: string[]; cleared: boolean } | null {
  const index = readIndex();
  const entry = entryFor(index, seriesId, mangaId);
  const manifest = entry ? readManifest(entry.folder) : null;
  const chapter = manifest?.chapters.find((c) => c.number === number);
  if (!entry || !manifest || !chapter) return null;
  const ids = [...new Set([chapter.chapterId, ...(chapter.from && !chapter.from.peer ? [chapter.from.chapterId] : []), ...(chapter.sameAs ?? [])])];

  chapter.removed = { at: Date.now() };
  chapter.pages = [];
  chapter.expected = null;
  chapter.done = false;
  chapter.error = null;
  chapter.at = Date.now();
  if (chapter.from) chapter.sameAs = chapter.sameAs?.filter((id) => id !== chapter.from!.chapterId);
  delete chapter.from;
  delete chapter.refetch;
  delete chapter.refused;
  delete chapter.reviewed;
  delete chapter.twiceAt;
  delete chapter.replace;
  delete chapter.replaced;
  writeManifest(entry.folder, manifest);
  index.queue = index.queue.filter((q) => !(q.seriesId === entry.seriesId && q.chapterId === chapter.chapterId));
  writeIndex(index);

  // Named by the chapter's number when it was kept (`chapterFolder`), and nothing else is in it.
  const cleared = chapter.folder === chapterFolder(number) && clearFolder(join(archiveRoot(), entry.folder, chapter.folder));
  return { ids, cleared };
}

/** Keep a deleted chapter after all, from the series' own source: to the front of the queue. */
export function keepDeletedChapter(seriesId: string, number: number, mangaId?: string | null): boolean {
  const index = readIndex();
  const entry = entryFor(index, seriesId, mangaId);
  const manifest = entry ? readManifest(entry.folder) : null;
  const chapter = manifest?.chapters.find((c) => c.number === number);
  if (!entry || !manifest || !chapter?.removed) return false;
  delete chapter.removed;
  writeManifest(entry.folder, manifest);
  index.queue = [
    { seriesId: entry.seriesId, chapterId: chapter.chapterId, number, name: chapter.name, tries: 0, error: null },
    ...index.queue.filter((q) => !(q.seriesId === entry.seriesId && q.chapterId === chapter.chapterId)),
  ];
  writeIndex(index);
  return true;
}

/** Whether anything of a kept series was deleted by hand, and so may be waiting for another source. */
export function hasDeletedChapters(seriesId: string, mangaId?: string | null): boolean {
  const folder = folderOf(seriesId, mangaId);
  return (folder ? readManifest(folder) : null)?.chapters.some((c) => c.removed) ?? false;
}

/* ------------------------------------------------------------------ *
 * Replacing a kept chapter by hand (2026-11-26)
 * ------------------------------------------------------------------ */

const DAY_MS = 24 * 60 * 60 * 1000;

/** A kept chapter by number, as the reader asks about it: how many pages, and whether it is waiting to be replaced. */
export function keptChapterInfo(
  seriesId: string,
  number: number,
  mangaId?: string | null
): {
  pages: number;
  done: boolean;
  /** Deleted by hand; a copy from another source can still be kept in its place. */
  deleted: boolean;
  replace: { at: number; note: string | null; tried: number | null } | null;
  replaced: ArchiveChapter['replaced'] | null;
} | null {
  const folder = folderOf(seriesId, mangaId);
  const chapter = folder ? readManifest(folder)?.chapters.find((c) => c.number === number) : undefined;
  if (!chapter) return null;
  return {
    pages: chapter.pages.length,
    done: chapter.done,
    deleted: chapter.removed !== undefined,
    replace: chapter.replace ? { at: chapter.replace.at, note: chapter.replace.note ?? null, tried: chapter.replace.tried ?? null } : null,
    replaced: chapter.replaced ?? null,
  };
}

/**
 * Flag a kept chapter to be replaced by a better copy, and queue the look at
 * the front (`ArchiveChapter.replace`). `from` is a copy picked by hand (the
 * one the reader has open from another source), taken as it is. Returns false
 * when the chapter is not kept here.
 */
export function flagReplacement(seriesId: string, number: number, mangaId?: string | null, from?: ElsewhereChapter): boolean {
  const index = readIndex();
  const entry = entryFor(index, seriesId, mangaId);
  if (!entry) return false;
  const manifest = readManifest(entry.folder);
  const chapter = manifest?.chapters.find((c) => c.number === number);
  // One deleted has no copy to better: only a copy picked by hand goes in its place.
  if (!manifest || !chapter || (chapter.removed && !from)) return false;
  chapter.replace = { at: Date.now(), ...(from ? { from } : {}), note: null };
  writeManifest(entry.folder, manifest);
  const rest = index.queue.filter((q) => !(q.seriesId === entry.seriesId && q.chapterId === chapter.chapterId && q.replace));
  index.queue = [{ seriesId: entry.seriesId, chapterId: chapter.chapterId, number, name: chapter.name, tries: 0, error: null, replace: true }, ...rest];
  writeIndex(index);
  return true;
}

/** Stop looking for a better copy. The copy kept stays as it is. */
export function unflagReplacement(seriesId: string, number: number, mangaId?: string | null): boolean {
  const index = readIndex();
  const entry = entryFor(index, seriesId, mangaId);
  if (!entry) return false;
  const manifest = readManifest(entry.folder);
  const chapter = manifest?.chapters.find((c) => c.number === number);
  if (!manifest || !chapter?.replace) return false;
  delete chapter.replace;
  writeManifest(entry.folder, manifest);
  index.queue = index.queue.filter((q) => !(q.seriesId === entry.seriesId && q.chapterId === chapter.chapterId && q.replace));
  writeIndex(index);
  return true;
}

/** From the sweep: a flagged chapter whose last look found nothing is looked for again a day later. */
function requeueReplacements(now = Date.now()): void {
  const index = readIndex();
  let changed = false;
  for (const entry of index.series) {
    const manifest = readManifest(entry.folder);
    for (const chapter of manifest?.chapters ?? []) {
      if (!chapter.replace || now - (chapter.replace.tried ?? 0) < DAY_MS) continue;
      if (index.queue.some((q) => q.seriesId === entry.seriesId && q.chapterId === chapter.chapterId)) continue;
      index.queue.push({ seriesId: entry.seriesId, chapterId: chapter.chapterId, number: chapter.number, name: chapter.name, tries: 0, error: null, replace: true });
      changed = true;
    }
  }
  if (changed) writeIndex(index);
}

/** A rename Windows may refuse for a moment (OneDrive, a virus scanner): tried for about three seconds. */
function renameRetrying(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 10 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (attempt + 1));
    }
  }
}

/**
 * Look for a better copy of a flagged chapter and, found, put it in the kept
 * one's place (`ArchiveChapter.replace`).
 *
 * **The kept copy is never thrown away first.** The new pages go into a
 * folder beside it (`<chapter>.replacing`); only once every page is there and
 * the chapter passes the checks every kept chapter passes (`refusal`) is the
 * old folder moved aside, the new one moved into its place, and the old one
 * deleted. A copy that fails partway leaves the kept chapter exactly as it
 * was, and the next candidate is tried.
 *
 * The candidates are ranked by `rankReplacements`: more pages than kept;
 * of those that look whole beside the neighbours, the series' own source
 * first. One from the series' own source (another edition of the number,
 * or the same entry with more pages now) becomes the chapter's own id; one
 * from elsewhere is recorded as `from`, as a chapter saved from another source
 * always has been.
 */
async function replaceChapter(baseUrl: string, item: QueueItem, tools: ArchiveTools): Promise<void> {
  const folder = folderOf(item.seriesId);
  const manifest = folder ? readManifest(folder) : null;
  const chapter = manifest?.chapters.find((c) => c.chapterId === item.chapterId);
  if (!folder || !manifest || !chapter?.replace) return;
  const kept = chapter.done ? chapter.pages.length : 0;


  const note = (text: string) => {
    const fresh = readManifest(folder);
    const now = fresh?.chapters.find((c) => c.chapterId === item.chapterId);
    if (!fresh || !now?.replace) return;
    now.replace = { ...now.replace, tried: Date.now(), note: text };
    writeManifest(folder, fresh);
  };

  let candidates: Replacement[] = [];
  const picked = chapter.replace.from;
  try {
    if (picked) {
      const paths = picked.peer ? await tools.peer!.pages(picked.peer, picked.chapterId) : await tools.pages(picked.chapterId);
      // The series' own source picked by hand is its own source: another edition of the number becomes the chapter kept.
      const own = !picked.peer && picked.sourceName === manifest.source?.sourceName;
      candidates =
        paths.length > 0
          ? [{ label: picked.sourceName, pages: paths.length, own, from: picked, paths, ...(own && picked.chapterId !== chapter.chapterId ? { edition: picked.chapterId } : {}) }]
          : [];
    } else if (tools.replacements) {
      // What its neighbours usually have, from the same source as the rest: a copy near that looks whole.
      const typical = typicalPages(
        manifest.chapters.filter((c) => c.done && !c.from && !c.replace).map((c) => ({ number: c.number, pages: c.pages.length })),
        chapter.number
      );
      candidates = rankReplacements(
        await tools.replacements({ seriesId: item.seriesId, title: manifest.title, source: manifest.source }, { number: chapter.number, chapterId: chapter.chapterId, sameAs: chapter.sameAs ?? [] }, kept),
        kept,
        typical
      );
    }
  } catch (error) {
    note(`could not look: ${error instanceof Error ? error.message.split(/\r?\n/)[0] : 'no answer'}`);
    return;
  }
  if (candidates.length === 0) {
    note(picked ? `${picked.sourceName} listed no pages for it` : `nothing with more than ${kept} page${kept === 1 ? '' : 's'} found yet, looked again daily`);
    return;
  }

  const seriesDir = join(archiveRoot(), folder);
  const dir = join(seriesDir, chapter.folder);
  const staging = `${dir}.replacing`;
  const problems: string[] = [];
  for (const candidate of candidates) {
    rmSync(staging, { recursive: true, force: true });
    mkdirSync(staging, { recursive: true });
    const pages: ArchivePage[] = [];
    try {
      const from = candidate.from;
      for (const path of candidate.paths) {
        const got = from.peer
          ? await tools.peer!.page(from.peer, from.chapterId, path)
          : (cachedPageAnywhere(path, from.chapterId) ?? (await sharedPage(`${baseUrl}${path}`)));
        const { body, type } = await compress(got, read().archiveQuality);
        const matched = PAGE_PATH.exec(path);
        const position = matched ? Number.parseInt(matched[1], 10) + 1 : candidate.paths.indexOf(path) + 1;
        const file = `${String(position).padStart(3, '0')}.${extensionFor(type)}`;
        writeFileAtomic(join(staging, file), body);
        pages.push({ path, file, type, bytes: body.length });
      }
      pages.sort((a, b) => a.file.localeCompare(b.file));
      const why = await refusal({ ...chapter, pages }, staging, item.seriesId);
      if (why) throw new Error(why);
    } catch (error) {
      problems.push(`${candidate.label}: ${error instanceof Error ? error.message.split(/\r?\n/)[0] : 'failed'}`);
      continue;
    }

    // Whole and checked: into the kept one's place, the old copy last of all.
    const fresh = readManifest(folder);
    const now = fresh?.chapters.find((c) => c.chapterId === item.chapterId);
    if (!fresh || !now?.replace) break; // Unflagged meanwhile: leave it be.
    const old = `${dir}.old`;
    rmSync(old, { recursive: true, force: true });
    if (existsSync(dir)) renameRetrying(dir, old);
    try {
      renameRetrying(staging, dir);
    } catch (error) {
      if (existsSync(old)) renameRetrying(old, dir);
      throw error;
    }
    rmSync(old, { recursive: true, force: true });

    const was = now.done ? now.pages.length : 0;
    // The copy it was kept from before, if another source's, is not what is kept now.
    const before = now.from && !now.from.peer ? now.from.chapterId : null;
    if (before && before !== candidate.from.chapterId) now.sameAs = (now.sameAs ?? []).filter((id) => id !== before);
    if (candidate.edition) {
      // The series' own source's other entry for this number becomes the chapter kept.
      now.sameAs = [...new Set([...(now.sameAs ?? []), now.chapterId])].filter((id) => id !== candidate.edition);
      now.chapterId = candidate.edition;
      delete now.from;
    } else if (candidate.own) {
      delete now.from;
    } else {
      now.from = candidate.from;
      now.sameAs = [...new Set([...(now.sameAs ?? []), ...(candidate.from.peer ? [] : [candidate.from.chapterId])])];
    }
    now.pages = pages;
    now.expected = pages.length;
    now.done = true;
    now.error = null;
    now.at = Date.now();
    now.reviewed = true;
    delete now.refetch;
    delete now.refused;
    delete now.replace;
    delete now.removed;
    now.replaced = { at: Date.now(), was, by: candidate.label };
    writeManifest(folder, fresh);
    // The queue still names the old id for anything else waiting on it.
    if (candidate.edition) {
      const index = readIndex();
      for (const q of index.queue) if (q.seriesId === item.seriesId && q.chapterId === item.chapterId && !q.replace) q.chapterId = candidate.edition;
      writeIndex(index);
    }
    return;
  }
  rmSync(staging, { recursive: true, force: true });
  note(`the ${candidates.length} longer cop${candidates.length === 1 ? 'y' : 'ies'} found would not keep: ${problems.slice(0, 3).join('; ')}`);
}

/* ------------------------------------------------------------------ *
 * Catching what comes out next
 * ------------------------------------------------------------------ */

/**
 * Queue anything new for every archived series.
 *
 * Called by the release sweep when it has finished, rather than on an interval
 * of its own — the process is already awake at that moment, and this project
 * requires a timer to justify itself.
 *
 * It re-lists chapters per archived series, which is one request each. That is
 * affordable precisely because archiving is deliberate: the list is the handful
 * you chose to keep, not the nine hundred you follow.
 */
export async function sweepArchive(
  tools: ArchiveTools & { chapters: (mangaId: string) => Promise<ChapterToArchive[]> }
): Promise<{ checked: number; queued: number; gone: number }> {
  const index = readIndex();
  if (index.series.length === 0) return { checked: 0, queued: 0, gone: 0 };

  const url = await tools.connect();
  if (!url) return { checked: 0, queued: 0, gone: 0 };
  requeueReplacements();

  let checked = 0;
  let queued = 0;
  let gone = 0;
  const library = read().series;

  for (const entry of index.series) {
    const manifest = readManifest(entry.folder);
    if (!manifest?.source) continue;
    /*
     * Asked of the source the series is linked to now, not the one it was kept
     * from (2026-12-13). Ultimate Shut-in was kept from MangaFire, switched to
     * MangaFox when MangaFire stopped answering, and its manifest went on asking
     * MangaFire, whose stored list ended at 107: read from the Local collection,
     * it showed 107 chapters while everything else said 109. Chapters are kept
     * by number, so what is already done stays as it is.
     */
    const linked = library.find((s) => s.id === entry.seriesId)?.source;
    const source = linked?.adapter === manifest.source.adapter ? linked : manifest.source;
    try {
      const chapters = await tools.chapters(source.mangaId);
      checked += 1;
      const added = startArchive(
        { id: entry.seriesId, title: manifest.title, source },
        chapters
      );
      queued += added.queued;
      gone += added.gone;
    } catch {
      // A source that will not answer is the ordinary case for one sweep. The
      // chapter is not marked failed for it — nothing was attempted.
    }
  }

  return { checked, queued, gone };
}

/* ------------------------------------------------------------------ *
 * Disk
 * ------------------------------------------------------------------ */

/**
 * What the archive actually occupies, measured rather than summed.
 *
 * The manifest's byte counts are what this app wrote; this is what is on the
 * disk. They should agree, and the one that answers "will my drive fill up" is
 * this one.
 */
/*
 * Measured in the background, and the last measure answered at once
 * (2026-11-26). It walked every kept page synchronously on each read of the
 * overview: about 5.5 seconds for this PC's collection, in a OneDrive folder,
 * during which the server answered nothing, and every chapter list and Source
 * management screen reads the overview after each change. So a tap that saved
 * in 15ms looked like it took six seconds. Now the walk is asynchronous, runs at
 * most every ten minutes, and the overview says what the last one found (null
 * until the first has finished, which the screen covers with the manifests'
 * own sum).
 */
const DISK_STALE_MS = 10 * 60_000;
let disk: { bytes: number; files: number; at: number } | null = null;
let measuring = false;

export function diskUsage(): { bytes: number; files: number } | null {
  if (!measuring && (!disk || Date.now() - disk.at > DISK_STALE_MS)) void measureDisk();
  return disk ? { bytes: disk.bytes, files: disk.files } : null;
}

async function measureDisk(): Promise<void> {
  measuring = true;
  let bytes = 0;
  let files = 0;
  const walk = async (dir: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else {
        try {
          bytes += (await stat(full)).size;
          files += 1;
        } catch {
          // Removed between the listing and the stat; not an error worth raising.
        }
      }
    }
  };
  try {
    await walk(archiveRoot());
    disk = { bytes, files, at: Date.now() };
  } finally {
    measuring = false;
  }
}
