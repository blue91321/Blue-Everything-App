/**
 * What a linked server is not told about: the series on your hidden shelves
 * (2026-12-26). A shelf is hidden to keep it out of sight, so its series stay
 * out of the Local collection and the chapter catalogue shared over a link
 * unless `shareHiddenCollection` says otherwise. Ratings have their own switch
 * and `ratedToShare` (`shelves.ts`).
 *
 * Neither the Local collection nor the catalogue is the library: a kept folder
 * may carry an older id, and the catalogue knows a series by the names other
 * sources give it. So a hidden series is known by its id, its source's id and
 * every name on record for it, and matching any of them hides. A series by the
 * same name on a visible shelf is hidden with it, which is the safer mistake.
 *
 * Every route that hands out any of it asks here, not the list alone: a page
 * is asked for by number, and leaving it out of the list would not refuse it.
 */
import { read, type Store } from './library.js';
import { nameKeys, namesOnRecord } from './names.js';
import { isPutAway } from './shelves.js';
import { titleKey } from './titles.js';

export interface KeptBack {
  /** Whether a kept series stays out. */
  kept(series: { seriesId: string; mangaId: string; title: string }): boolean;
  /** Whether one source's copy, by Suwayomi's id and the name it has there, stays out. */
  copy(mangaId: string, title: string): boolean;
}

const NOTHING: KeptBack = { kept: () => false, copy: () => false };

export function keptBack(store: Pick<Store, 'series' | 'libraries' | 'links' | 'shareHiddenCollection'> = read()): KeptBack {
  if (store.shareHiddenCollection || !store.libraries.some((l) => l.hidden)) return NOTHING;
  const seriesIds = new Set<string>();
  const mangaIds = new Set<string>();
  const names: string[] = [];
  for (const s of store.series) {
    if (!isPutAway(store, s)) continue;
    seriesIds.add(s.id);
    if (s.source) mangaIds.add(s.source.mangaId);
    names.push(s.title, ...(s.source?.title ? [s.source.title] : []), ...(s.altTitles ?? []), ...namesOnRecord(s.title));
  }
  const keys = nameKeys(names);
  const copy = (mangaId: string, title: string) => mangaIds.has(mangaId) || keys.has(titleKey(title));
  return { kept: (k) => seriesIds.has(k.seriesId) || copy(k.mangaId, k.title), copy };
}
