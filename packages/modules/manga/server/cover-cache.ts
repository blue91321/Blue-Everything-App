/**
 * Library covers kept on this PC (2026-11-26), `data/manga-covers/`.
 *
 * Reported as the Local collection's covers taking a while on the PC the
 * server runs on. Nothing was kept: a MangaDex cover was fetched from MangaDex
 * on every request, and a source's from Suwayomi, which in on-demand mode had
 * to be started first, so a grid of covers waited on a JVM. Only the browser's
 * own cache made a second visit quick, and a phone or a fresh window has none.
 *
 * Now a cover is answered from disk whenever there is a copy, however old, and
 * a copy older than a week is fetched again in the background, so the old
 * picture shows until the new one has arrived (asked for in those words). A
 * source's cover is refreshed only while Suwayomi is already up: it is never
 * started to check a picture. Only covers of series in the library are kept, so
 * the folder is bounded by the library, not by every Browse page ever opened.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir, writeFileAtomic } from '@everything/server/module-api';
import { shrinkTo } from './compress.js';
import { isTestMangaId } from './test-source.js';

const DIR = join(dataDir, 'manga-covers');
/** A copy older than this is fetched again in the background; it is still served meanwhile. */
const FRESH_MS = 7 * 24 * 60 * 60_000;
/** Anything larger is not a cover, and is served without keeping it. */
const MAX_BYTES = 4 * 1024 * 1024;

export interface Cover {
  body: Buffer;
  contentType: string;
}

const refreshing = new Set<string>();

const fileFor = (key: string) => join(DIR, createHash('sha1').update(key).digest('hex'));

/** The kept copy, and when it was kept, or null. */
function kept(key: string): (Cover & { at: number }) | null {
  const file = fileFor(key);
  try {
    if (!existsSync(file)) return null;
    const meta = JSON.parse(readFileSync(`${file}.json`, 'utf8')) as { contentType?: string };
    return { body: readFileSync(file), contentType: meta.contentType ?? 'image/jpeg', at: statSync(file).mtimeMs };
  } catch {
    return null;
  }
}

function keep(key: string, cover: Cover): void {
  if (cover.body.length === 0 || cover.body.length > MAX_BYTES) return;
  try {
    mkdirSync(DIR, { recursive: true });
    const file = fileFor(key);
    writeFileAtomic(`${file}.json`, JSON.stringify({ contentType: cover.contentType, key }));
    writeFileAtomic(file, cover.body);
  } catch {
    // A cover not kept is fetched again next time; nothing else depends on it.
  }
}

/**
 * The cover for `key`: the kept copy at once when there is one (fetched again
 * behind it when a week old and `mayRefresh()` says so), else fetched now and
 * kept. Throws only when there is no copy and the fetch fails.
 */
export async function keptCover(
  key: string,
  fetchIt: () => Promise<Cover>,
  mayRefresh: () => boolean = () => true
): Promise<Cover & { at?: number }> {
  const copy = kept(key);
  if (copy) {
    if (Date.now() - copy.at > FRESH_MS && !refreshing.has(key) && mayRefresh()) {
      refreshing.add(key);
      void fetchIt()
        .then((fresh) => keep(key, fresh))
        .catch(() => undefined)
        .finally(() => refreshing.delete(key));
    }
    return copy;
  }
  const fresh = await fetchIt();
  keep(key, fresh);
  return fresh;
}

/**
 * The cover shrunk to `width` (`shrinkTo`, the library's tiles asking for
 * their own size), kept beside it as `<key>|w<width>` so it is made once. A
 * shrunk copy older than the cover it came from is made again, so a refreshed
 * cover is not shown at its old picture. Null `width` is the cover as it is.
 */
export async function sizedCover(key: string, cover: Cover & { at?: number }, width: number | null): Promise<Cover> {
  if (width === null) return cover;
  const sizedKey = `${key}|w${width}`;
  const have = kept(sizedKey);
  if (have && cover.at !== undefined && have.at >= cover.at) return have;
  const small = await shrinkTo({ body: cover.body, type: cover.contentType }, width);
  // Not shrunk (already small, or no sharp): the cover itself, and nothing kept.
  if (small.body === cover.body) return cover;
  const made = { body: small.body, contentType: small.type };
  keep(sizedKey, made);
  return made;
}

/** Whether a copy of `key` is kept, for filling the folder ahead of the screen (`warmCovers`). */
export const hasKeptCover = (key: string) => existsSync(fileFor(key));

/** Covers fetched ahead of the screen per sweep, one at a time: each is a request to a site or to Suwayomi. */
const WARM_PER_SWEEP = 40;
/**
 * A cover that could not be fetched is left a day before the sweep asks again.
 * Some sites have none to give, and those were asked for every half hour for
 * ever. In memory: a restart asking once more costs one request each.
 */
const AGAIN_AFTER_MS = 24 * 60 * 60_000;
const refusedAt = new Map<string, number>();

/**
 * Keeps the covers of library series that have no copy yet, a few each sweep,
 * so the library opens with every picture already here. A source's cover only
 * while Suwayomi is up (`suwayomiUrl` is null otherwise); a MangaDex cover
 * through `mangadex`. Covers already kept are left to `keptCover`'s weekly
 * refresh. Returns how many were kept.
 */
export async function warmCovers(
  series: ReadonlyArray<{ coverUrl: string | null; source: { adapter: string; mangaId: string } | null }>,
  suwayomiUrl: string | null,
  mangadex: (url: string) => Promise<Cover>,
  now = Date.now()
): Promise<number> {
  let warmed = 0;
  const resting = (key: string) => now - (refusedAt.get(key) ?? 0) < AGAIN_AFTER_MS;
  for (const s of series) {
    if (warmed >= WARM_PER_SWEEP) break;
    // The test series are drawn by this app, so Suwayomi has no cover for them.
    if (isTestMangaId(s.source?.mangaId)) continue;
    let key = '';
    try {
      if (s.coverUrl) {
        key = `mangadex:${s.coverUrl}`;
        if (hasKeptCover(key) || resting(key)) continue;
        await keptCover(key, () => mangadex(s.coverUrl!));
        warmed += 1;
      } else if (suwayomiUrl && s.source?.adapter === 'suwayomi' && /^\d+$/.test(s.source.mangaId)) {
        key = `thumb:${s.source.mangaId}`;
        if (hasKeptCover(key) || resting(key)) continue;
        await keptCover(key, async () => {
          const response = await fetch(`${suwayomiUrl}/api/v1/manga/${s.source!.mangaId}/thumbnail`, { signal: AbortSignal.timeout(30_000) });
          if (!response.ok) throw new Error(`the source answered ${response.status}`);
          return { body: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get('content-type') ?? 'image/jpeg' };
        });
        warmed += 1;
      }
    } catch {
      // Tried again tomorrow; the screen asks for it meanwhile as before.
      refusedAt.set(key, now);
    }
  }
  return warmed;
}
