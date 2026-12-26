/**
 * The last ten chapters opened, kept on this machine's disk.
 *
 * Going back to check something — a name, a panel, where a fight started — was
 * a round trip to the source for every page, through a Suwayomi that may be
 * asleep, to a site that may be slow or down. Now the page list and every image
 * of the ten chapters most recently opened are in `data/manga-pages/`, and the
 * reader is served from there before anything else is asked. A cached chapter
 * opens with Suwayomi stopped.
 *
 * ### Filled behind you, not before you
 *
 * A chapter is remembered the moment its page list is fetched, and its images
 * are downloaded one at a time in the background while you read — the reader's
 * own requests are not held up, and a page it asks for before the fill reaches
 * it is fetched as before and kept then.
 *
 * ### Ten, by when they were opened
 *
 * Opening a chapter puts it at the front; the eleventh pushes the oldest out
 * and its folder is deleted. That bounds the disk by chapters rather than
 * bytes, and a long webtoon chapter can be tens of megabytes, so ten is a few
 * hundred at most.
 *
 * `index.json` is the only record. A folder it does not name is removed on the
 * next write, so a crash mid-eviction cannot leave strays for good.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir, writeFileAtomic } from '@everything/server/module-api';
import { isWholeImage } from '../web/image-bytes.js';
import { sharedPage } from './page-fetch.js';
import { currentPagePath } from './page-path.js';
import { sameChapterTwice } from '../web/duplicate-pages.js';
import { SCRAMBLED_MESSAGE, chapterOrder } from './page-order.js';

export const KEEP_CHAPTERS = 10;

const ROOT = join(dataDir, 'manga-pages');
const INDEX = join(ROOT, 'index.json');

/** The one shape Suwayomi publishes, and what the page route already checks. */
const PAGE = /^\/api\/v1\/manga\/(\d+)\/chapter\/(\d+)\/page\/(\d+)$/;

type Entry = {
  seriesId: string;
  chapterId: string;
  /** Suwayomi page paths, in order. */
  pages: string[];
  /** Page path → content type, for the ones on disk. */
  stored: Record<string, string>;
  at: number;
  /**
   * Whether its pages are in their own order, once every page is here
   * (`chapterRefusal`): null when they are, the reason when they are not,
   * absent until looked at. Forgotten when the source's page list changes.
   */
  order?: string | null;
  /** Which `ORDER_RULE` made `order`: one made by an older rule is looked at again. */
  orderRule?: number;
};

/**
 * Bumped whenever `judgeOrder` changes what it refuses, so verdicts kept in the
 * index are made again. 2 (2026-11-28): one misplaced cut is no longer enough,
 * which had refused a printed manga's chapters (see `web/page-order.ts`).
 */
const ORDER_RULE = 2;

/** The kept verdict, or undefined when there is none or an older rule made it. */
const keptOrder = (e: Entry): string | null | undefined => ((e.orderRule ?? 1) === ORDER_RULE ? e.order : undefined);

type Index = { chapters: Entry[] };

const folderOf = (e: Pick<Entry, 'seriesId' | 'chapterId'>) =>
  join(ROOT, `${e.seriesId.replace(/[^A-Za-z0-9-]/g, '')}-${e.chapterId.replace(/[^0-9]/g, '')}`);

function fileOf(e: Entry, path: string): string | null {
  const m = PAGE.exec(path);
  return m ? join(folderOf(e), `${m[3]}.img`) : null;
}

function readIndex(): Index {
  try {
    const parsed = JSON.parse(readFileSync(INDEX, 'utf8')) as Index;
    return Array.isArray(parsed.chapters) ? parsed : { chapters: [] };
  } catch {
    return { chapters: [] };
  }
}

function writeIndex(index: Index): void {
  writeFileAtomic(INDEX, JSON.stringify(index));
  // Anything the index does not name goes: an evicted chapter, or a stray.
  const keep = new Set(index.chapters.map((e) => folderOf(e)));
  for (const name of readdirSync(ROOT)) {
    const full = join(ROOT, name);
    if (name === 'index.json' || name === 'index.json.tmp' || keep.has(full)) continue;
    rmSync(full, { recursive: true, force: true });
  }
}

/** The page list of a chapter kept on disk, or null. */
export function cachedPageList(seriesId: string, chapterId: string): string[] | null {
  const e = readIndex().chapters.find((c) => c.seriesId === seriesId && c.chapterId === chapterId);
  return e && e.pages.length > 0 ? e.pages : null;
}

/**
 * A page's bytes from disk, or null.
 *
 * By its chapter when the chapter is known: an address names a chapter by its
 * position in the list, and two chapters can hold the same address once a
 * source posts one late (`page-path.ts`). Without a chapter, the first that has
 * it, which is what a page asked for by an older screen gets.
 */
export function cachedPage(seriesId: string, path: string, chapterId?: string | null): { body: Buffer; type: string } | null {
  for (const e of readIndex().chapters) {
    if (e.seriesId !== seriesId || !(path in e.stored)) continue;
    if (chapterId && e.chapterId !== chapterId) continue;
    const file = fileOf(e, path);
    if (file && existsSync(file)) return { body: readFileSync(file), type: e.stored[path] };
  }
  return null;
}

/**
 * A page's bytes by its chapter and path, whichever series it was cached under.
 *
 * For the archive: a chapter just read and then kept is in this cache already,
 * so its pages are copied from here rather than asked of the site again. The
 * chapter id is Suwayomi's, so it names one chapter whatever series id this
 * copy filed it under; the archive files a series kept for a friend under
 * `kept-<id>`, which no cache entry has. **The path alone is not enough**: it
 * names a chapter by its position in the list, and that moves (`page-path.ts`),
 * which is how chapter 60's pictures could have been copied in as chapter 59's.
 * Only a whole picture counts, as everywhere a page is kept.
 */
export function cachedPageAnywhere(path: string, chapterId: string): { body: Buffer; type: string } | null {
  for (const e of readIndex().chapters) {
    if (e.chapterId !== chapterId || !(path in e.stored)) continue;
    const file = fileOf(e, path);
    if (!file || !existsSync(file)) continue;
    const body = readFileSync(file);
    if (isWholeImage(body.subarray(0, 32), body.subarray(Math.max(0, body.length - 1024)), body.length)) {
      return { body, type: e.stored[path]! };
    }
  }
  return null;
}

/**
 * Put a chapter at the front, keeping ten. Returns whether it still needs pages
 * fetched.
 *
 * `at` exists for read-ahead, and the ordering it buys is load-bearing. The ten
 * are evicted by when they were opened, and a chapter fetched *ahead* of you
 * was never opened at all — recorded with `Date.now()` it would sit in front of
 * the chapter you are reading, so the one in your hands would be thrown out
 * before three you have not looked at. Read-ahead passes a moment just behind
 * the current chapter instead, which puts them exactly where they belong: ahead
 * of your older history, behind what you are reading.
 */
export function rememberChapter(seriesId: string, chapterId: string, pages: string[], at = Date.now()): boolean {
  const index = readIndex();
  const had = index.chapters.find((c) => c.seriesId === seriesId && c.chapterId === chapterId);
  const entry: Entry = had ? { ...had, pages, at } : { seriesId, chapterId, pages, stored: {}, at };
  // A new page list is a new chapter as far as its order goes.
  if (had && had.pages.join('\n') !== pages.join('\n')) {
    delete entry.order;
    delete entry.orderRule;
  }
  // Sorted rather than unshifted, because `at` is no longer always "now".
  index.chapters = [entry, ...index.chapters.filter((c) => c !== had)]
    .sort((a, b) => b.at - a.at)
    .slice(0, KEEP_CHAPTERS);
  writeIndex(index);
  return pages.some((p) => !(p in entry.stored));
}

/**
 * Where the nth chapter fetched ahead sits in the order.
 *
 * Named and exported so it can be asserted, because getting it wrong is silent:
 * the cache still works, it just evicts the chapter in your hands first.
 *
 * **`openedAt`, never `Date.now()`.** This is computed while the prefetch runs,
 * which is however long the current chapter took to download — so a value taken
 * now is *newer* than the chapter being read, not older. That was the bug.
 */
export function readAheadAt(openedAt: number, nth: number): number {
  return openedAt - 1 - nth;
}

/** Forget a chapter and its pictures: "Wrong pages? Fetch this chapter again" in the reader. */
export function forgetChapter(seriesId: string, chapterId: string): boolean {
  const index = readIndex();
  const had = index.chapters.find((c) => c.seriesId === seriesId && c.chapterId === chapterId);
  if (!had) return false;
  index.chapters = index.chapters.filter((c) => c !== had);
  // The index no longer names its folder, so writing it removes the pictures.
  writeIndex(index);
  return true;
}

/** The chapters of one series the reading cache has any pictures of, by id. */
export function cachedChapterIds(seriesId: string): Set<string> {
  return new Set(readIndex().chapters.filter((c) => c.seriesId === seriesId && Object.keys(c.stored).length > 0).map((c) => c.chapterId));
}

/** Is this chapter in the ten, with every page already on disk? */
export function chapterIsComplete(seriesId: string, chapterId: string): boolean {
  const e = readIndex().chapters.find((c) => c.seriesId === seriesId && c.chapterId === chapterId);
  return Boolean(e && e.pages.length > 0 && e.pages.every((page) => page in e.stored));
}

/** Keep one page's bytes, if its chapter is still one of the ten. By its chapter when known, as `cachedPage` reads it. */
export function keepPage(seriesId: string, path: string, body: Buffer, type: string, chapterId?: string | null): void {
  const index = readIndex();
  const e = index.chapters.find(
    (c) => c.seriesId === seriesId && (!chapterId || c.chapterId === chapterId) && c.pages.includes(path)
  );
  const file = e ? fileOf(e, path) : null;
  if (!e || !file) return;
  // A damaged page is passed through but never kept: kept, it would be served
  // in place of the source every time that chapter was opened again.
  if (!isWholeImage(body.subarray(0, 32), body.subarray(Math.max(0, body.length - 1024)), body.length)) return;
  mkdirSync(folderOf(e), { recursive: true });
  writeFileSync(file, body);
  e.stored[path] = type;
  writeIndex(index);
}

/** Fills under way, by series and chapter, so `chapterRefusal` can wait for one. */
const filling = new Map<string, Promise<void>>();

/**
 * Fetch the pages of a remembered chapter that are not on disk yet, one at a
 * time. Stops if the chapter is pushed out meanwhile.
 *
 * A page that will not come is passed over rather than ending the whole fill —
 * it used to stop at the first refusal, so one Cloudflare blip left the rest
 * of the chapter to be fetched while you read it. Three in a row means the
 * source is down rather than flaky, and it stops then.
 */
export function fillChapter(baseUrl: string, seriesId: string, chapterId: string): Promise<void> {
  const key = `${seriesId}:${chapterId}`;
  const already = filling.get(key);
  if (already) return already;
  const fill = fillPages(baseUrl, seriesId, chapterId).finally(() => {
    filling.delete(key);
    dropDuplicateCopies(seriesId);
  });
  filling.set(key, fill);
  // Judged as soon as it is whole, beside reading ahead rather than before it, so a reader opening it again is told at once.
  void fill.then(() => chapterRefusal(seriesId, chapterId, 0)).catch(() => undefined);
  return fill;
}

async function fillPages(baseUrl: string, seriesId: string, chapterId: string): Promise<void> {
  try {
    const passed = new Set<string>();
    let failedInARow = 0;
    for (;;) {
      const e = readIndex().chapters.find((c) => c.seriesId === seriesId && c.chapterId === chapterId);
      const next = e?.pages.find((p) => !(p in e.stored) && !passed.has(p));
      if (!e || !next) return;
      try {
        // Shared with the reader asking for the same page meanwhile: see `sharedPage`.
        // By the chapter's address now, not the one kept: see `page-path.ts`.
        const { body, type } = await sharedPage(`${baseUrl}${await currentPagePath(baseUrl, chapterId, next)}`);
        keepPage(seriesId, next, body, type, chapterId);
        failedInARow = 0;
      } catch {
        passed.add(next);
        if (++failedInARow >= 3) return;
      }
    }
  } catch {
    // The rest is fetched as the reader asks for it, and kept then.
  }
}

/**
 * Why a cached chapter's pages are refused, or null (2026-11-23): out of order
 * at the source (`judgeOrder`). Waits up to `waitMs` for a fill under way,
 * then judges once every page is here, once per page list. Null too while it
 * cannot tell: pages still missing, or no way to read them.
 *
 * Reading is not stopped on the PC's side: the reader asks this once it has
 * every page and says so on screen, with the chapter's other sources.
 */
export async function chapterRefusal(seriesId: string, chapterId: string, waitMs = 90_000): Promise<string | null> {
  const fill = filling.get(`${seriesId}:${chapterId}`);
  if (fill && waitMs > 0) await Promise.race([fill, new Promise((r) => setTimeout(r, waitMs))]);
  const find = () => readIndex().chapters.find((c) => c.seriesId === seriesId && c.chapterId === chapterId);
  const e = find();
  if (!e) return null;
  const kept = keptOrder(e);
  if (kept !== undefined) return kept;
  if (e.pages.length === 0 || !e.pages.every((p) => p in e.stored)) return null;
  const verdict = await chapterOrder(
    e.pages.map((path) => () => {
      const file = fileOf(e, path);
      try {
        return file && existsSync(file) ? readFileSync(file) : null;
      } catch {
        return null;
      }
    })
  );
  if (!verdict) return null;
  const why = verdict.scrambled ? SCRAMBLED_MESSAGE : null;
  // Written onto the entry as it is now: the index may have moved on meanwhile.
  const index = readIndex();
  const now = index.chapters.find((c) => c.seriesId === seriesId && c.chapterId === chapterId);
  if (now && now.pages.join('\n') === e.pages.join('\n')) {
    now.order = why;
    now.orderRule = ORDER_RULE;
    writeIndex(index);
  }
  return why;
}

/** What is known of a cached chapter's order without looking: see `chapterRefusal`. */
export function knownRefusal(seriesId: string, chapterId: string): string | null {
  const e = readIndex().chapters.find((c) => c.seriesId === seriesId && c.chapterId === chapterId);
  return (e && keptOrder(e)) ?? null;
}

/**
 * Two kept chapters of one series with the same pictures: both are dropped, to
 * be fetched again by their chapters' addresses now.
 *
 * Which of the two is wrong cannot be told from the bytes, and fetching both
 * again costs two chapters, which is cheap beside reading the wrong one. Run
 * after a chapter is filled and once at startup (`seriesId` omitted). Returns
 * the chapters dropped. See `sameChapterTwice` for what counts as the same.
 */
export function dropDuplicateCopies(seriesId?: string): string[] {
  const index = readIndex();
  const bySeries = new Map<string, Entry[]>();
  for (const e of index.chapters) {
    if (seriesId && e.seriesId !== seriesId) continue;
    bySeries.set(e.seriesId, [...(bySeries.get(e.seriesId) ?? []), e]);
  }
  const dropped: string[] = [];
  for (const entries of bySeries.values()) {
    const sizes = (e: Entry): number[] =>
      e.pages.map((path) => {
        if (!(path in e.stored)) return -1;
        const file = fileOf(e, path);
        try {
          return file && existsSync(file) ? readFileSync(file).length : -1;
        } catch {
          return -1;
        }
      });
    const twice = sameChapterTwice(entries.map((e) => ({ id: e.chapterId, sizes: sizes(e) })));
    for (const e of entries) {
      if (!twice.has(e.chapterId)) continue;
      rmSync(folderOf(e), { recursive: true, force: true });
      e.stored = {};
      dropped.push(e.chapterId);
    }
  }
  if (dropped.length > 0) writeIndex(index);
  return dropped;
}
