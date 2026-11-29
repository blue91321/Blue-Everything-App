/**
 * The evidence for which sites might have a series (2026-11-26), for Manage
 * extensions opened from the comparison: "Find sources to install". The
 * matching and ranking are `web/likely-sources.ts`; this gathers what is
 * known, each part best-effort and none of it waking Suwayomi:
 *
 * - **The groups on its chapters.** An aggregator names the scanlator of every
 *   chapter (Atsumaru lists QI, Asura, Kayn, Vortex, Delta and Alpha for
 *   Prismatic Mage), and most groups post on a site of their own first, which
 *   often has an extension named after them. From Suwayomi's stored list of the
 *   series' own source, only while Suwayomi is already up.
 * - **Linked servers' catalogues** (`peerCopiesFor`): a source a friend's
 *   server counted the series on, by its name there.
 * - **Linked servers' Local collections**: the source a friend kept it from.
 * - **MangaUpdates' groups**, when the series has a MangaUpdates id.
 */
import { freshPeer, linkedPeers, peerJson } from '@everything/server/module-api';
import { read } from './library.js';
import { nameKeys } from './names.js';
import { groupsOf } from './mangaupdates.js';
import { peerCopiesFor } from './peer-catalogue.js';
import { suwayomiProcess } from './process.js';
import { effectiveUrl } from './sources.js';
import { DEFAULT_BASE_URL, SuwayomiAdapter } from './suwayomi.js';
import { titleKey } from './titles.js';
import type { Hint } from '../web/likely-sources.js';

const chapterText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export async function likelyHints(seriesId: string): Promise<{ title: string; hints: Hint[] } | null> {
  const store = read();
  const series = store.series.find((s) => s.id === seriesId);
  if (!series) return null;
  const hints: Hint[] = [];
  const keys = nameKeys([series.title, series.source?.title, ...(series.altTitles ?? [])].filter((x): x is string => !!x));

  // The groups on its own source's chapter list.
  const url = effectiveUrl(store, DEFAULT_BASE_URL);
  const up = url && (!store.manageSuwayomi || suwayomiProcess.state.state === 'running');
  if (up && series.source) {
    const list = await new SuwayomiAdapter(url).chapters(series.source.mangaId, false).catch(() => []);
    const counts = new Map<string, number>();
    for (const c of list) if (c.scanlator?.trim()) counts.set(c.scanlator.trim(), (counts.get(c.scanlator.trim()) ?? 0) + 1);
    for (const [group, n] of counts) {
      hints.push({ name: group, why: `${group} posts its chapters (${n} on ${series.source.sourceName})`, weight: 2 });
    }
  }

  // Linked servers' catalogues: a source they counted it on.
  for (const c of peerCopiesFor(keys)) {
    hints.push({
      name: c.sourceName,
      why: `${c.via}'s server counted it on ${c.sourceName}${c.p.latest !== null ? `, up to ch. ${chapterText(c.p.latest)}` : ''}`,
      weight: 3,
    });
  }

  // Linked servers' Local collections: the source a friend kept it from.
  for (const link of linkedPeers()) {
    const fresh = await freshPeer(link.id).catch(() => null);
    if (!fresh?.theirs?.share.collection) continue;
    const got = await peerJson<{ series?: unknown }>(fresh, '/api/peer/manga/collection', { timeoutMs: 15_000 });
    if ('error' in got || !Array.isArray(got.series)) continue;
    for (const x of got.series as Array<{ title?: unknown; sourceName?: unknown }>) {
      if (typeof x.title !== 'string' || typeof x.sourceName !== 'string' || !keys.has(titleKey(x.title))) continue;
      hints.push({ name: x.sourceName, why: `${fresh.name} keeps it in their Local collection, from ${x.sourceName}`, weight: 3 });
    }
  }

  // MangaUpdates' list of the groups that translate it.
  if (series.muId) {
    for (const group of await groupsOf(series.muId).catch(() => [] as string[])) {
      hints.push({ name: group, why: `${group} translates it (MangaUpdates)`, weight: 2 });
    }
  }
  return { title: series.title, hints };
}
