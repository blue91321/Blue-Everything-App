/**
 * Where a series is read from first (2026-11-26): the Local collection once it
 * holds every chapter, or the linked source. See `Series.primary`.
 *
 * Asked for as "when a series is fully downloaded I want the source to switch
 * to local collection". So once `isFullyKept` is true the series is marked
 * `kept`, by itself and once: choosing the site by hand on Source management is
 * stored as `source` and never switched back. The site stays linked, because it
 * is still what new chapters are found on; a new one is listed (from the
 * manifest, which the archive's sweep adds it to) and read from the site until
 * it is kept too.
 *
 * Only on the PC that holds the collection: a friend's copy reads the host's
 * collection through the host, which this does not cover.
 */
import { isGuest } from '@everything/server/module-api';
import { isArchived, isFullyKept, keptLookup } from './archive.js';
import { read, write, type Series } from './library.js';

/** Whether this series' chapters are read from the Local collection first. */
export function readsFromKept(series: Pick<Series, 'id' | 'primary' | 'source'>): boolean {
  if (isGuest || series.primary !== 'kept' || !series.source) return false;
  return isArchived(series.id, series.source.mangaId);
}

/**
 * Marks every series not chosen yet whose chapters are all kept as read from
 * the Local collection, or only `ids` when given. Returns how many changed.
 */
export function promoteFullyKept(ids?: readonly string[]): number {
  if (isGuest) return 0;
  const store = read();
  // Most of a library is not kept, and is ruled out without opening a file for each.
  const isKept = keptLookup();
  let changed = 0;
  for (const s of store.series) {
    if (ids && !ids.includes(s.id)) continue;
    if (s.primary !== undefined || !s.source) continue;
    if (!isKept(s.id, s.source.mangaId)) continue;
    if (!isFullyKept(s.id, s.source.mangaId)) continue;
    s.primary = 'kept';
    changed += 1;
  }
  if (changed > 0) write(store);
  return changed;
}

/** When a series stops being kept, it is read from its source again, and may be switched by itself again later. */
export function forgetKeptPrimary(seriesId: string): void {
  const store = read();
  const row = store.series.find((s) => s.id === seriesId);
  if (row?.primary !== 'kept') return;
  delete row.primary;
  write(store);
}
