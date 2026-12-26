/**
 * Deleting a kept chapter by hand, against a real collection in a throwaway
 * folder and a source that is a few pictures on loopback (2026-12-24):
 *
 *   npm run archive-check -w @everything/server
 *
 * Its own script rather than part of `manga-check`, because the collection is
 * wherever `DATA_DIR` says and that is read as the modules load, so it has to be
 * set before any of them is imported.
 */
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { crc32, deflateSync } from 'node:zlib';

const dir = mkdtempSync(join(tmpdir(), 'manga-archive-check-'));
process.env.DATA_DIR = dir;
// In memory: a file would still be open when the folder is deleted, which Windows refuses.
process.env.DATABASE_URL = ':memory:';

let failures = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failures += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `: ${detail}`}`);
};

/** A small picture, a different one for every seed. */
function png(seed: number): Buffer {
  const [w, h] = [16, 16 + (seed % 7)];
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let i = 0; i < raw.length; i++) raw[i] = i % (w * 3 + 1) === 0 ? 0 : (i * 31 + seed * 97) % 251;
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Called as each page is asked for, so a delete can land in the middle of a chapter. */
let onPage: (path: string) => void = () => undefined;
const site = createServer((request, reply) => {
  onPage(request.url ?? '');
  const m = /manga\/(\d+)\/chapter\/(\d+)\/page\/(\d+)$/.exec(request.url ?? '');
  const body = m ? png(Number(m[1]) * 1000 + Number(m[2]) * 10 + Number(m[3])) : Buffer.alloc(0);
  reply.writeHead(m ? 200 : 404, { 'content-type': 'image/png' }).end(body);
});

try {
  await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  const a = await import('../archive.js');

  // Two sources of one series. An id is `<source><chapter>`: 101 is chapter 1 on the first, 201 on the second.
  const source = (n: number) => ({ adapter: 'suwayomi', mangaId: String(n), sourceName: `Source ${n}`, title: 'Test' });
  const listed = (n: number, upTo = 3) => Array.from({ length: upTo }, (_, i) => ({ id: String(n * 100 + i + 1), number: i + 1, name: `Chapter ${i + 1}`, uploadedAt: 1 }));
  const asked: string[] = [];
  const tools = {
    connect: async () => url,
    pages: async (id: string) => {
      asked.push(id);
      return [0, 1, 2].map((p) => `/api/v1/manga/${id[0]}/chapter/${Number(id.slice(1))}/page/${p}`);
    },
  };
  const series = (n: number) => ({ id: 'one', title: 'Test', source: source(n) });
  const folder = () => join(a.archiveRoot(), a.folderOf('one')!);
  const at = (n: number) => a.readManifest(a.folderOf('one')!)!.chapters.find((c) => c.number === n)!;
  const files = (n: number) => existsSync(join(folder(), a.chapterFolder(n)));
  const progress = () => a.seriesProgress('one')!;

  console.log('\nDeleting a kept chapter');
  a.startArchive(series(1), listed(1));
  await a.runQueue(tools);
  check('three chapters kept', progress().complete === 3 && files(2), JSON.stringify(progress()));

  const gone = a.deleteKeptChapter('one', 2);
  check('deleted: its files, its pages and its place in the count go', gone?.cleared === true && !files(2) && a.archivedPageList('one', '102') === null && progress().complete === 2 && progress().chapters === 2);
  check('  ...it says which ids it answered to', gone?.ids.join() === '102', gone?.ids.join());
  check('  ...and the others stay', files(1) && files(3) && a.archivedPageList('one', '101')?.length === 3);
  check('  ...listed as deleted, not failed or waiting', progress().deleted.join() === '2' && progress().failed === 0 && progress().queued === 0);
  check('a chapter not kept is not deleted', a.deleteKeptChapter('one', 9) === null);

  asked.length = 0;
  const sweep = a.startArchive(series(1), listed(1, 4));
  await a.runQueue(tools);
  check('the same source does not bring it back, and what is new is still kept', sweep.queued === 1 && asked.join() === '104' && !files(2), asked.join());
  check('  ...nor does a flag to find a better one', !a.flagReplacement('one', 2) && !a.refetchKeptChapter('one', '102'));

  a.startArchive(series(2), listed(2, 4));
  asked.length = 0;
  await a.runQueue(tools);
  check('another source does: that chapter only, from there', asked.join() === '202' && at(2).done && at(2).chapterId === '202' && progress().deleted.length === 0, asked.join());
  check('  ...its pages are the new source’s', a.archivedPageList('one', '202')?.every((p) => p.startsWith('/api/v1/manga/2/')) === true);
  check('  ...and the wrong one’s id no longer answers', a.archivedPageList('one', '102') === null);

  // The series was switched first, and the wrong copy found after: it is the old source's, so it is fetched at once.
  check('switched first, chapter 3 is still the old source’s copy, for both ids', at(3).chapterId === '103' && a.archivedPageList('one', '203')?.[0]?.startsWith('/api/v1/manga/1/') === true);
  check('  ...and deleting it answers for both', a.deleteKeptChapter('one', 3)?.ids.sort().join() === '103,203');
  a.startArchive(series(2), listed(2, 4));
  await a.runQueue(tools);
  check('  ...then it is the new source’s', at(3).chapterId === '203' && a.archivedPageList('one', '203')?.[0]?.startsWith('/api/v1/manga/2/') === true);

  a.deleteKeptChapter('one', 1);
  check('kept again when asked', a.keepDeletedChapter('one', 1) && progress().queued === 1);
  await a.runQueue(tools);
  check('  ...it is back', at(1).done && files(1) && progress().deleted.length === 0);
  check('  ...and only a deleted one can be', !a.keepDeletedChapter('one', 1));

  console.log('\nA deleted chapter the source has since taken down');
  // Source 2 lists a chapter 28 beside its 4, then does not: what MangaFox did with a 128 beside 110.
  const lib = await import('../library.js');
  const place = (chapter: number) => lib.writePosition('one', { chapter, chapterId: '228', chapterName: 'Chapter 28', source: 'Source 2', mangaId: '2', page: 0, offset: 0, pages: 3, at: 1 });
  const shown = () => a.keptChapterList('one')!.map((c) => c.number).join();
  const row = () => lib.read().series.find((s) => s.id === 'one')!;
  {
    const store = lib.read();
    store.series.push({ ...lib.newSeries({ title: 'Test' } as Parameters<typeof lib.newSeries>[0]), id: 'one', source: source(2), latestChapter: '28', sourceChapter: 4 });
    store.links.push({ seriesId: 'one', chapter: '28', taskId: null, nudgeId: null, raisedAt: 1 }, { seriesId: 'one', chapter: '4', taskId: null, nudgeId: null, raisedAt: 1 });
    lib.write(store);
  }
  const wrong = { id: '228', number: 28, name: 'Chapter 28', uploadedAt: 1 };
  a.startArchive(series(2), [...listed(2, 4), wrong]);
  await a.runQueue(tools);
  a.deleteKeptChapter('one', 28);
  place(28);
  check('still listed there: it stays, as deleted', a.startArchive(series(2), [...listed(2, 4), wrong]).gone === 0 && shown() === '1,2,3,4,28' && progress().deleted.join() === '28', shown());
  check('  ...and an empty answer takes nothing away', a.startArchive(series(2), []).gone === 0 && shown() === '1,2,3,4,28');
  check('no longer listed: it leaves the list', a.startArchive(series(2), listed(2, 4)).gone === 1 && shown() === '1,2,3,4' && progress().deleted.length === 0, shown());
  check('  ...the newest seen is the newest there is, so 5 will be news', row().latestChapter === '4' && !lib.alreadyRaised(lib.read(), 'one', '28') && lib.alreadyRaised(lib.read(), 'one', '4'), String(row().latestChapter));
  check('  ...and the place left in it goes', lib.readPositions()['one'] === undefined);
  const back = a.startArchive(series(2), [...listed(2, 4), wrong]);
  check('the same copy put back is not saved again', back.queued === 0 && at(28).removed !== undefined && progress().deleted.join() === '28');
  a.startArchive(series(2), listed(2, 4));
  a.startArchive(series(2), [...listed(2, 4), { ...wrong, id: '229' }]);
  await a.runQueue(tools);
  check('the real one, when it comes out, is', at(28).done && at(28).chapterId === '229' && shown() === '1,2,3,4,28');

  console.log('\nWhile the worker is saving');
  a.startArchive({ id: 'two', title: 'Busy', source: source(3) }, listed(3, 2));
  const busy = (n: number) => a.readManifest(a.folderOf('two')!)!.chapters.find((c) => c.number === n)!;
  onPage = (path) => {
    // Chapter 1 kept; chapter 2 is on its second page.
    if (path.endsWith('chapter/2/page/1')) a.deleteKeptChapter('two', 1);
  };
  await a.runQueue(tools);
  check('another chapter deleted meanwhile stays deleted', busy(1).removed !== undefined && busy(1).pages.length === 0 && busy(2).done, JSON.stringify(busy(1)));

  a.startArchive({ id: 'two', title: 'Busy', source: source(3) }, listed(3, 3));
  onPage = (path) => {
    if (path.endsWith('chapter/3/page/1')) a.deleteKeptChapter('two', 3);
  };
  await a.runQueue(tools);
  const left = existsSync(join(a.archiveRoot(), a.folderOf('two')!, a.chapterFolder(3)));
  check('the chapter being saved can be deleted, and stays deleted', busy(3).removed !== undefined && busy(3).pages.length === 0 && !left, `${JSON.stringify(busy(3))} files: ${left}`);
  check('  ...with nothing left waiting', a.readIndex().queue.length === 0);

  // Only a copy picked by hand goes in the place of a deleted one.
  onPage = () => undefined;
  check('a copy picked from another source goes in its place', a.flagReplacement('two', 3, null, { sourceName: 'Source 4', chapterId: '403' }));
  await a.runQueue(tools);
  check('  ...kept, and no longer deleted', busy(3).done && busy(3).removed === undefined && busy(3).from?.sourceName === 'Source 4' && a.archivedPageList('two', '303')?.length === 3, JSON.stringify(busy(3)));

  // The half-hourly pass over a whole library, most of it not kept (2026-12-26).
  const { promoteFullyKept } = await import('../primary.js');
  const linked = (id: string, mangaId: string) => ({ ...lib.newSeries({ title: id } as never), id, source: { ...source(1), mangaId } });
  const kept = a.readIndex().series.find((s) => s.seriesId === 'one')!;
  const manifest = a.readManifest(kept.folder)!;
  a.writeManifest(kept.folder, { ...manifest, chapters: manifest.chapters.filter((c) => c.done) });
  lib.write({ ...lib.read(), series: [linked('one', kept.mangaId ?? '1'), ...Array.from({ length: 900 }, (_, i) => linked(`x${i}`, String(5000 + i)))] as never });
  const began = performance.now();
  const promoted = promoteFullyKept();
  const took = performance.now() - began;
  check('only the series kept whole is read from the collection', promoted === 1 && lib.read().series.filter((s) => s.primary === 'kept').map((s) => s.id).join() === 'one', `${promoted}`);
  check('  ...without opening a file for each of the rest', took < 1000, `${Math.round(took)}ms`);
  const elsewhere = join(dir, 'moved');
  lib.write({ ...lib.read(), archiveFolder: elsewhere });
  check('a collection moved to another folder is followed at once', a.archiveRoot() === elsewhere);
  writeFileSync(join(dir, 'manga.json'), '{ damaged');
  lib.read();
  check('  ...and a library that will not read does not move it back', a.archiveRoot() === elsewhere);

  // A cover its site does not have is asked for once a day, and the test series' never.
  const { warmCovers } = await import('../cover-cache.js');
  let covers = 0;
  const none = async () => ((covers += 1), Promise.reject(new Error('404')));
  const want = [{ coverUrl: 'https://x/1', source: null }, { coverUrl: 'https://x/2', source: { adapter: 'suwayomi', mangaId: '990000001' } }];
  await warmCovers(want, null, none, 1e12);
  await warmCovers(want, null, none, 1e12 + 30 * 60_000);
  check('a cover that is not there is left for a day', covers === 1, `${covers}`);
  await warmCovers(want, null, none, 1e12 + 25 * 60 * 60_000);
  check('  ...and then asked for again', covers === 2, `${covers}`);

  const { lastLines, rollLog } = await import('../process.js');
  const log = join(dir, 'suwayomi.log');
  writeFileSync(log, Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n'));
  check('the end of a log, from its end only', lastLines(log, 3, 100).join() === 'line 497,line 498,line 499' && lastLines(log, 1000).length === 500);
  check('a log is put aside once it is big, and one is kept', !rollLog(log, 1e6) && rollLog(log, 100) && !existsSync(log) && readFileSync(join(dir, 'suwayomi.prev.log'), 'utf8').startsWith('line 0'));
} finally {
  site.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

console.log(failures === 0 ? '\nAll good' : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
