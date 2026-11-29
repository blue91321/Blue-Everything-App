/**
 * Source management: one series across every source you have installed.
 *
 * ### What it is read from first, and what it may fall back on (2026-11-26)
 *
 * The ⋯ menu's "Other sources" became this, asked for as "source management
 * where you can decide what is the primary source and exclude some sources as
 * backup sources". At the top, **Read from first**: the Local collection, when
 * it keeps the series (and by itself once it keeps every chapter: see
 * `primary.ts` on the server), or the linked site. Each row can be made the
 * primary (it is linked, and read from first) or **excluded as a backup**
 * (`Series.excludedSources`): never offered by "read from another source",
 * never used to fill a chapter in the Local collection, and never switched to
 * when the site stops answering.
 *
 * The view the old reader called "related": the same title side by side, used
 * to find a source that is further ahead, one whose pages are broken, and one
 * listing chapters it does not have. The first is a comparison of numbers; the
 * other two are why this screen does more than show numbers.
 *
 * ### Reachable from anywhere a source matters
 *
 * From a series row — linked or not — and from the chapter list, which is where
 * you are when a chapter turns out to be broken and you want it from somewhere
 * else. Switching keeps your place: read state is stored as chapter *numbers*,
 * not as one source's ids, which was decided for exactly this.
 *
 * ### Same title, and other titles
 *
 * Results that match the title are compared against each other. Results that do
 * not — a source calling it something else entirely — are listed below and left
 * out of the comparison, because one might be the same series under another
 * name and might be a different series altogether, and folding an unrelated
 * series' chapter count into "which source is furthest" would be exactly the
 * confident wrongness this screen exists to catch.
 *
 * ### Known counts first, then every copy asked again (2026-11-21, 11-23)
 *
 * The chapter catalogue (`server/catalogue.ts`) already knows many copies and
 * their counts, so the screen opens on those at once, while the sites are asked.
 * Each says when it was counted. What the search finds is merged in as it
 * arrives, and **every copy of the series is then counted again**, the known
 * ones too, each with a turning ring while it is asked ("checking for new
 * chapters"): somebody opening this screen is asking where the newest chapter
 * is, and a week-old count cannot answer that. It was asked for after chapter
 * 15 of a series had reached three other sources in the two days since the
 * catalogue counted them. A line at the top says which sources are further
 * than yours, or as far, as the answers come (`news`).
 *
 * ### Counts arrive late, checks only when asked
 *
 * Each count is a scrape of that series on that site, so the list arrives ranked
 * and immediately and the counts fill in behind it. Checking pages costs more
 * again — a page list and three images — so it is a button per source, for the
 * one that looks too good rather than for all of them.
 */
import { useEffect, useRef, useState } from 'react';
import { FloatingBack } from '@app/FloatingBack';
import { useAsync } from '@app/useAsync';
import {
  manga,
  type KnownCopy,
  type ChapterProfile,
  type PageCheck,
  type SeriesSummary,
  type SourceMatch,
  type SourceReview,
  type SourceSearch,
} from './manga-api';
import { chapterText, judgeSources, languageName, orderSources, type Flag, type SourceRow } from './judge';

/** At or above this, a result's title is the title searched for. See `titleScore`. */
const SAME_TITLE = 60;

/** Each count is a real page load on somebody else's server. */
const COUNTED = 24;
const AT_ONCE = 2;

/**
 * How many of the furthest copies have their newest chapter's pages checked by
 * themselves, once every count has answered (2026-11-26). Each check is a page
 * list and three pictures from that site, so only the copies you would switch
 * to, one at a time; the rest keep the button.
 */
const AUTO_CHECKED = 3;

type Row = SourceMatch & {
  profile?: ChapterProfile;
  /** When the catalogue counted it, for a count not asked of the site just now. */
  countedAt?: number;
  /** Counted by a linked server, by its name. */
  countedBy?: string;
  counting?: boolean;
  /** Has a count from the catalogue, and is being counted again now. */
  updating?: boolean;
  /** The catalogue's newest chapter before it was counted again, when the new count went further. */
  grewFrom?: number | null;
  /** Counted again and the site did not answer: the catalogue's count stands. */
  updateFailed?: boolean;
  /**
   * A count from the catalogue shown before the search has answered, waiting
   * to be asked again (2026-11-26). Shown as what it was, never as the answer,
   * since the answer may be one chapter further a second later.
   */
  pending?: boolean;
  countFailed?: boolean;
  check?: PageCheck;
  checking?: boolean;
};

const keyOf = (m: { sourceName: string; id: string }) => `${m.sourceName}:${m.id}`;

/** A catalogue count is trusted for a week; older, the site is asked again. */
const KNOWN_FRESH_MS = 7 * 24 * 60 * 60 * 1000;

/** A copy the catalogue knows, as a row: an exact name, so the same title, with its count if fresh. */
function fromKnown(c: KnownCopy): Row {
  const fresh = c.profile && c.countedAt !== null && Date.now() - c.countedAt < KNOWN_FRESH_MS;
  return {
    id: c.mangaId,
    title: c.title,
    sourceName: c.sourceName,
    lang: c.lang || null,
    url: null,
    thumbnailUrl: null,
    ...(fresh
      ? {
          profile: { ...c.profile!, latestChapterId: null, missingSample: [] },
          countedAt: c.countedAt!,
          pending: true,
          ...(c.via ? { countedBy: c.via } : {}),
        }
      : {}),
  };
}

/** The search's results, each given the catalogue's count where it has a fresh one, then the known copies it did not find. */
function merge(results: Row[], known: Row[]): Row[] {
  const byId = new Map(known.map((k) => [k.id, k]));
  const out = results.map((r) => {
    const k = byId.get(r.id);
    byId.delete(r.id);
    return k?.profile ? { ...r, profile: k.profile, countedAt: k.countedAt, pending: true, ...(k.countedBy ? { countedBy: k.countedBy } : {}) } : r;
  });
  return [...out, ...byId.values()];
}

/** A server from before scoring sends none; every result is then treated as the same title. */
const isSameTitle = (r: Row) => r.score === undefined || r.score >= SAME_TITLE;

/** Its number is still being asked of the site: shown as what it was, and not yet an answer. */
const isProvisional = (r: Row) => r.counting === true || r.updating === true || r.pending === true;

/** Counted, and has nothing — not merely still counting, and not a count that failed. */
const isEmpty = (r: Row) => r.profile !== undefined && !r.counting && r.profile.latest === null;

/**
 * Sources with no chapters go to the bottom; everything else keeps its ranking.
 *
 * The ranking is by how well the title matched, so an exact title with nothing
 * behind it sat at the top, above the sources you could actually read from.
 * Sorting at render rather than when the count lands means a row moves once,
 * when its answer arrives. `sort` is stable, so the rest stay in order.
 *
 * A failed count stays where it is. "We could not ask" is not "it has none",
 * and sinking it would read as the second.
 */
const sinkEmpty = (list: Row[]) => [...list].sort((a, b) => Number(isEmpty(a)) - Number(isEmpty(b)));

/**
 * What the other copies have that yours does not, said at the top (2026-11-23):
 * the sources further than yours, by their newest chapter. Yours is the copy
 * you follow, as counted now, else the library's newest. Only counts that
 * answered: a copy still being asked is left out until it is. Nothing when none
 * is further, since the summary under it already names who is furthest.
 */
function sourceNews(
  rows: readonly Row[],
  isCurrent: (r: Row) => boolean,
  libraryLatest: number | null
): { text: string } | null {
  const mine = rows.find(isCurrent);
  const yours = mine?.profile && !isProvisional(mine) ? mine.profile.latest : libraryLatest;
  // Only answers from the site: a number still being checked may be one short (2026-11-26).
  const counted = rows.filter((r) => !isCurrent(r) && r.profile && !isProvisional(r) && r.profile.latest !== null);
  if (yours === null || counted.length === 0) return null;
  const byLatest = (list: Row[]) =>
    [...list]
      .sort((a, b) => b.profile!.latest! - a.profile!.latest!)
      .map((r) => `${r.sourceName} (${chapterText(r.profile!.latest!)})`)
      .join(', ');
  const ahead = counted.filter((r) => r.profile!.latest! > yours);
  return ahead.length > 0 ? { text: `Further than yours (${chapterText(yours)}): ${byLatest(ahead)}.` } : null;
}

/** `confirmedOnly`: a count still being checked is left out, as one not counted, for what the screen claims. */
function toSourceRow(r: Row, reviews: readonly SourceReview[], confirmedOnly = false): SourceRow {
  const review = reviews.find((v) => v.key === keyOf(r));
  return {
    review: review ? { verdict: review.verdict, upTo: review.upTo } : null,
    key: keyOf(r),
    sourceName: r.sourceName,
    lang: r.lang ?? null,
    latest: r.profile?.latest ?? null,
    distinct: r.profile?.distinct ?? 0,
    missing: r.profile?.missing ?? 0,
    missingSample: r.profile?.missingSample ?? [],
    newestUpload: r.profile?.newestUpload ?? null,
    failed: r.countFailed === true,
    // A count that failed is left out rather than read as zero — "we could not
    // ask" and "it has none" are different answers, and only one rules it out.
    counted: r.profile !== undefined && !r.counting && !(confirmedOnly && isProvisional(r)),
  };
}

const GLYPH: Record<Flag['tone'], string> = { good: '✓', warn: '!', bad: '✕', info: '' };

function Flags({ flags }: { flags: Flag[] | undefined }) {
  if (!flags?.length) return null;
  return (
    <span className="manga-flags">
      {flags.map((f) => (
        // The glyph carries the tone as well as the colour, so it still reads
        // for anybody who cannot tell the green from the red.
        <span key={f.text} className={`manga-flag ${f.tone}`}>
          {GLYPH[f.tone] && <span aria-hidden="true">{GLYPH[f.tone]} </span>}
          {f.text}
        </span>
      ))}
    </span>
  );
}

/** A small turning ring beside a word: something is being asked right now. */
const Spinner = () => <span className="manga-spinner" aria-hidden="true" />;

function Stats({ row }: { row: Row }) {
  if (row.counting)
    return (
      <span className="meta manga-looking">
        <Spinner /> counting…
      </span>
    );
  if (row.countFailed) return <span className="meta">count unknown</span>;
  const p = row.profile;
  if (!p) return null;
  const when = row.countedAt !== undefined ? ` · counted ${new Date(row.countedAt).toLocaleDateString()}${row.countedBy ? ` by ${row.countedBy}'s server` : ''}` : '';
  /*
   * Still being asked: the old number is said as the old number, beside the
   * ring, and not in bold as the answer (2026-11-26). It read "up to 103" a
   * second before the site said 104, and that was taken as the answer.
   */
  if (row.updating || row.pending)
    return (
      <span className="meta manga-looking">
        <Spinner /> checking for new chapters… last counted {p.latest === null ? 'with none' : `up to ${chapterText(p.latest)}`}
        {row.countedAt !== undefined ? ` on ${new Date(row.countedAt).toLocaleDateString()}` : ''}
        {row.countedBy ? ` by ${row.countedBy}'s server` : ''}
      </span>
    );
  const asking = row.updateFailed ? ' · could not check for new chapters' : null;
  if (p.latest === null)
    return (
      <span className="meta urgent">
        no chapters{when}
        {asking}
      </span>
    );
  return (
    <span className="meta">
      <span className="strong">up to {chapterText(p.latest)}</span>
      {row.grewFrom !== undefined && row.grewFrom !== null && <span className="manga-flag good"> new: was up to {chapterText(row.grewFrom)}</span>}
      {p.first !== null && p.first > 1 ? ` · starts at ${chapterText(p.first)}` : ''}
      {p.newestUpload !== null ? ` · last upload ${new Date(p.newestUpload).toLocaleDateString()}` : ''}
      {when}
      {asking}
    </span>
  );
}

function CheckResult({ check }: { check: PageCheck | undefined }) {
  if (!check) return null;
  if (check.state === 'fine') {
    return <span className="manga-flag good">✓ newest chapter: {check.pages} pages, all loading</span>;
  }
  return (
    <span className={`manga-flag ${check.state === 'broken' ? 'bad' : 'warn'}`}>
      {check.state === 'broken' ? '✕' : '!'} newest chapter: {check.problem}
    </span>
  );
}

/**
 * The answer to a flag, given by somebody who looked.
 *
 * Offered only against a claim the comparison is asking about, and after that
 * an Undo — a verdict given by mistake has to be as easy to take back as it was
 * to give, or it quietly decides every comparison after it.
 */
function ReviewControls({
  awaiting,
  given,
  busy,
  onReview,
}: {
  awaiting: number | undefined;
  given: SourceReview | undefined;
  busy: boolean;
  onReview: (upTo: number, verdict: 'real' | 'fake' | null) => void;
}) {
  if (awaiting !== undefined) {
    return (
      <span className="manga-flags">
        <button className="btn subtle" disabled={busy} onClick={() => onReview(awaiting, 'real')}>
          They're real
        </button>
        <button className="btn subtle" disabled={busy} onClick={() => onReview(awaiting, 'fake')}>
          They're not
        </button>
      </span>
    );
  }
  if (given) {
    return (
      <span className="manga-flags">
        <button className="btn subtle" disabled={busy} onClick={() => onReview(given.upTo, null)}>
          Undo my verdict
        </button>
      </span>
    );
  }
  return null;
}

export function Compare({
  series,
  onClose,
  onLinked,
  onChanged,
  onFindSources,
}: {
  series: SeriesSummary;
  onClose: () => void;
  onLinked: () => void;
  /** The series changed without leaving the screen (its primary, a source left out): the library reloads. */
  onChanged?: () => void;
  /**
   * Manage extensions, with the sources not installed that might have this
   * series first (2026-11-26): from the groups on its chapters, linked servers
   * and MangaUpdates (`likely-sources.ts`).
   */
  onFindSources?: () => void;
}) {
  const [query, setQuery] = useState(series.title);
  // Watched by the Back beside the ☰, shown once this one has scrolled away.
  const backRef = useRef<HTMLButtonElement>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** A one-off search across every language, without changing the setting. */
  const [wide, setWide] = useState(false);
  /** What the last search asked, so the screen can say what it left out. */
  const [scope, setScope] = useState<Omit<SourceSearch, 'results'> | null>(null);
  const [savingLanguages, setSavingLanguages] = useState(false);
  /**
   * Your verdicts, held here once the screen is open so a click shows at once.
   * Seeded from the series; every answer from the server replaces it whole.
   */
  const [reviews, setReviews] = useState<SourceReview[]>(series.reviews ?? []);
  const [reviewing, setReviewing] = useState<string | null>(null);

  /* ---- Source management ---- */
  // The overview, not one series: the chapter list reads the same call and `api.ts` shares it.
  const archive = useAsync(() => manga.archive.overview());
  const kept = archive.data && !archive.data.onHost ? (archive.data.series.find((a) => a.seriesId === series.id) ?? null) : null;
  const [primary, setPrimaryState] = useState<'kept' | 'source' | null>(series.primary ?? null);
  const [excluded, setExcluded] = useState<string[]>(series.excludedSources ?? []);

  // The library's copy is reloaded after a change and after a series switches by itself: followed here.
  useEffect(() => {
    setPrimaryState(series.primary ?? null);
    setExcluded(series.excludedSources ?? []);
  }, [series.primary, series.excludedSources]);
  const fromKept = primary === 'kept' && kept !== null;
  const fullyKept = kept !== null && kept.chapters > 0 && kept.complete === kept.chapters && kept.failed === 0 && kept.queued === 0;

  /*
   * Each choice is drawn the moment it is tapped (2026-11-26), then the
   * server's answer replaces it; one that fails puts the old state back.
   */
  async function manage(run: () => Promise<SeriesSummary>) {
    const before = { primary, excluded };
    setProblem(null);
    try {
      const next = await run();
      setPrimaryState(next.primary ?? null);
      setExcluded(next.excludedSources ?? []);
      onChanged?.();
    } catch (error) {
      setPrimaryState(before.primary);
      setExcluded(before.excluded);
      setProblem(error instanceof Error ? error.message : 'could not save that');
    }
  }
  const choosePrimary = (choice: 'kept' | 'source') => {
    setPrimaryState(choice);
    void manage(() => manga.source.setPrimary(series.id, choice));
  };
  const setExcludedSource = (name: string, out: boolean) => {
    setExcluded((now) => (out ? [...now.filter((n) => n !== name), name] : now.filter((n) => n !== name)));
    void manage(() => manga.source.exclude(series.id, name, out));
  };

  async function review(row: Row, upTo: number, verdict: 'real' | 'fake' | null) {
    setReviewing(keyOf(row));
    setProblem(null);
    try {
      setReviews((await manga.source.review(series.id, keyOf(row), upTo, verdict)).reviews);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'could not save that');
    } finally {
      setReviewing(null);
    }
  }

  const patch = (key: string, change: Partial<Row>) =>
    setRows((current) => (current ?? []).map((r) => (keyOf(r) === key ? { ...r, ...change } : r)));

  async function count(found: Row[]) {
    /*
     * The results that are this series, and only those (2026-11-12). Each
     * count is a page load on that site, and with the other titles after
     * them, a long title's search spent 14 of 16 counts on series that shared
     * a word with it. The rest are counted when "Other titles" is opened.
     */
    /*
     * A count the catalogue already had is asked again too (`updating`): its
     * number stays on screen meanwhile, with a ring, and is replaced when the
     * site answers. Those first, being copies known to be this series.
     */
    const known = found.filter((r) => r.profile && r.countedAt !== undefined && !r.updating);
    const unknown = found.filter((r) => !r.profile && !r.counting && !r.countFailed);
    const order = [...known, ...unknown].slice(0, COUNTED);
    for (const r of order) patch(keyOf(r), r.profile ? { updating: true, updateFailed: false, pending: false } : { counting: true });
    // A known count past the limit is not asked now: it stands, said with its date.
    const asking = new Set(order.map(keyOf));
    for (const r of found) if (r.pending && !asking.has(keyOf(r))) patch(keyOf(r), { pending: false });

    let next = 0;
    const worker = async () => {
      while (next < order.length) {
        const r = order[next++];
        try {
          const answer = await manga.source.count(series.id, r.id);
          /*
           * An older server sends only `chapters` and `latest`. A profile is
           * built from those two so the row still shows how far the source goes;
           * it simply cannot be checked for gaps or pages until the server
           * catches up.
           */
          const profile: ChapterProfile = answer.profile ?? {
            entries: answer.chapters,
            distinct: answer.chapters,
            first: null,
            latest: answer.latest,
            latestChapterId: null,
            missing: 0,
            missingSample: [],
            newestUpload: null,
          };
          const before = r.profile?.latest ?? null;
          patch(keyOf(r), {
            profile,
            counting: false,
            updating: false,
            pending: false,
            countedAt: undefined,
            countedBy: undefined,
            grewFrom: r.profile && profile.latest !== null && (before === null || profile.latest > before) ? before : undefined,
          });
        } catch {
          // A count the catalogue had stands; one that never was is unknown.
          patch(keyOf(r), r.profile ? { updating: false, updateFailed: true } : { countFailed: true, counting: false });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, order.length) }, worker));
  }

  /** The catalogue's copies of this series, read once on opening: no site asked. */
  const known = useRef<Row[]>([]);

  async function find(q: string, allLanguages = wide) {
    setSearching(true);
    setProblem(null);
    // The series' own title shows what the catalogue knows straight away; a typed search starts empty.
    const own = q === series.title;
    setRows(own && known.current.length ? known.current : null);
    try {
      const { results, ...asked } = await manga.source.search(series.id, q, allLanguages);
      const found = own ? merge(results, known.current) : results;
      setRows(found);
      setScope(asked);
      otherCounted.current = false;
      void count(found.filter(isSameTitle));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'the search failed');
      // Nothing will ask the known counts again now: they stand, with their dates.
      setRows((current) => current?.map((r) => (r.pending ? { ...r, pending: false } : r)) ?? null);
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    void manga.catalogue
      .known(series.id)
      .then(
        ({ copies }) => {
          known.current = copies.map(fromKnown);
          // Shown at once if the search has not answered yet.
          setRows((current) => current ?? (known.current.length ? known.current : null));
        },
        () => undefined
      );
    void find(series.title);
    // Once, on opening. A later search is the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series.id]);

  async function checkPages(row: Row) {
    let chapterId = row.profile?.latestChapterId;
    // A count from the catalogue carries no chapter id: asked of the site first.
    if (!chapterId) {
      try {
        const answer = await manga.source.count(series.id, row.id);
        if (answer.profile) patch(keyOf(row), { profile: answer.profile, countedAt: undefined });
        chapterId = answer.profile?.latestChapterId ?? null;
      } catch {
        chapterId = null;
      }
    }
    if (!chapterId) return;
    patch(keyOf(row), { checking: true });
    try {
      patch(keyOf(row), { check: await manga.source.check(series.id, chapterId), checking: false });
    } catch (error) {
      patch(keyOf(row), {
        checking: false,
        check: { pages: 0, state: 'broken', problem: error instanceof Error ? error.message : 'the check failed' },
      });
    }
  }

  async function use(row: Row) {
    setLinking(keyOf(row));
    setProblem(null);
    try {
      await manga.source.link(series.id, row, true);
      onLinked();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'could not switch to that source');
      setLinking(null);
    }
  }

  /** Whether the other titles have been counted, once "Other titles" was opened. */
  const otherCounted = useRef(false);
  const countOthers = () => {
    if (otherCounted.current || !rows) return;
    otherCounted.current = true;
    void count(rows.filter((r) => !isSameTitle(r)));
  };
  const sameRows = (rows ?? []).filter(isSameTitle);
  const other = sinkEmpty((rows ?? []).filter((r) => !isSameTitle(r)));
  /*
   * Two verdicts. What the screen *says* (the summary and each row's flags) is
   * from answers only, so nothing is claimed about a count still being checked;
   * the order uses the old numbers too, so rows do not jump about while they
   * are asked.
   */
  const verdict = judgeSources(sameRows.map((r) => toSourceRow(r, reviews, true)));
  const orderVerdict = judgeSources(sameRows.map((r) => toSourceRow(r, reviews)));
  // Furthest first — see `orderSources`, which is also what keeps MangaDex off
  // the top unless it is genuinely ahead.
  const byKey = new Map(sameRows.map((r) => [keyOf(r), r]));
  const same = orderSources(sameRows.map((r) => toSourceRow(r, reviews)), orderVerdict).map((s) => byKey.get(s.key)!);
  const isCurrent = (r: Row) => series.source?.mangaId === r.id && series.source?.sourceName === r.sourceName;
  const asked = sameRows.filter(isProvisional).length;
  const news = sourceNews(sameRows, isCurrent, series.latestNumber ?? null);

  /*
   * The furthest copies' pages, checked once the counts are in, rather than a
   * button pressed on each: "is it real?" is the next question about a source
   * that is furthest along, and asking it then costs a page list and three
   * pictures per copy. Not while counts are still arriving (the furthest may
   * change), not on a copy left out as a backup or with nothing, and each copy
   * once per visit, whatever it answered.
   */
  const autoChecked = useRef(new Set<string>());
  const autoChecking = useRef(false);
  useEffect(() => {
    if (searching || asked > 0 || autoChecking.current) return;
    const due = same
      .filter((r) => r.profile?.latest != null && r.profile.latestChapterId && !r.check && !r.checking)
      .filter((r) => !excluded.includes(r.sourceName) && !autoChecked.current.has(keyOf(r)))
      .slice(0, Math.max(0, AUTO_CHECKED - autoChecked.current.size));
    if (due.length === 0) return;
    autoChecking.current = true;
    void (async () => {
      for (const r of due) {
        autoChecked.current.add(keyOf(r));
        await checkPages(r);
      }
      autoChecking.current = false;
    })();
    // Run as the counts settle; `same` is rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, asked, rows]);

  const renderRow = (r: Row, flags: Flag[] | undefined) => (
    <div
      key={keyOf(r)}
      className={`manga-compare-row${isCurrent(r) ? ' current' : ''}${excluded.includes(r.sourceName) ? ' excluded' : ''}`}
    >
      <div className="manga-row-text">
        <span className="title truncate">
          {r.title}
          {isCurrent(r) && <span className="manga-flag good">{fromKept ? ' · linked: new chapters come from here' : ' · primary'}</span>}
          {!isCurrent(r) && excluded.includes(r.sourceName) && <span className="manga-flag bad"> · excluded as a backup</span>}
        </span>
        <span className="meta">{r.sourceName}</span>
        <Stats row={r} />
        <Flags flags={flags} />
        <ReviewControls
          awaiting={verdict.awaiting[keyOf(r)]}
          given={reviews.find((v) => v.key === keyOf(r))}
          busy={reviewing === keyOf(r)}
          onReview={(upTo, answer) => void review(r, upTo, answer)}
        />
        <CheckResult check={r.check} />
      </div>
      <div className="manga-row-actions">
        {r.profile && r.profile.latest !== null && (r.profile.latestChapterId || r.countedAt !== undefined) && (
          <button className="btn subtle" disabled={r.checking} onClick={() => void checkPages(r)}>
            {r.checking ? 'Checking…' : r.check ? 'Check again' : 'Check pages'}
          </button>
        )}
        {!isCurrent(r) && (
          <button
            className="btn"
            disabled={linking !== null || r.profile?.latest === null}
            title="Link the series to this copy and read from it first"
            onClick={() => void use(r)}
          >
            {linking === keyOf(r) ? 'Switching…' : 'Make primary'}
          </button>
        )}
        {!isCurrent(r) && series.source && r.sourceName !== series.source.sourceName && (
          <button
            className="btn subtle manga-exclude"
            aria-pressed={excluded.includes(r.sourceName)}
            title={
              excluded.includes(r.sourceName)
                ? 'Excluded: tap to let a chapter be read or kept from here again when the primary cannot give it'
                : 'Never read or keep a chapter of this series from here, and never switch to it by itself'
            }
            onClick={() => setExcludedSource(r.sourceName, !excluded.includes(r.sourceName))}
          >
            Exclude as a backup
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="card">
      <div className="row between">
        <button ref={backRef} className="btn subtle" onClick={onClose}>
          ‹ Back
        </button>
        <FloatingBack target={backRef} onBack={onClose} />
        <span className="meta">Source management · {series.title}</span>
      </div>

      {series.source && (
        <>
          <h3>Read from first</h3>
          <div className="manga-primary" role="radiogroup" aria-label="Read from first">
            {kept && (
              <button
                role="radio"
                aria-checked={fromKept}
                className={fromKept ? 'btn primary' : 'btn subtle'}
                onClick={() => !fromKept && choosePrimary('kept')}
              >
                <span>Local collection</span>
                <span className="meta">
                  {kept.complete} of {kept.chapters} chapters kept on this PC
                </span>
              </button>
            )}
            <button
              role="radio"
              aria-checked={!fromKept}
              className={!fromKept ? 'btn primary' : 'btn subtle'}
              onClick={() => fromKept && choosePrimary('source')}
            >
              <span>{series.source.sourceName}</span>
              <span className="meta">read from the site</span>
            </button>
          </div>
          <p className="meta">
            {archive.loading
              ? ''
              : !kept
              ? 'Keep every chapter in the Local collection (from the chapter list\'s ⋯) and it can be read from this PC first, with no site asked. Once every chapter is kept it switches by itself.'
              : fromKept
                ? `New chapters are still found on ${series.source.sourceName}, and read from there until they are kept.`
                : primary === 'source'
                  ? `Chosen by you, so it stays on ${series.source.sourceName} when every chapter is kept.`
                  : fullyKept
                    ? 'Every chapter is kept: it switches to the Local collection at the next check, or choose it now.'
                    : `Switches to the Local collection by itself once every chapter is kept (${kept.complete} of ${kept.chapters} so far).`}{' '}
            A chapter it cannot give is looked for on your other sources, except those excluded as backups below.
          </p>
          {excluded.length > 0 && (
            <p className="meta">
              Excluded as backups:{' '}
              {excluded.map((name) => (
                <button key={name} className="btn subtle" title="Use as a backup again" onClick={() => setExcludedSource(name, false)}>
                  {name} ✕
                </button>
              ))}
            </p>
          )}
          <h3>Every source with it</h3>
        </>
      )}

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          void find(query);
        }}
      >
        <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Title to look for" />
        <button className="btn" type="submit" disabled={searching}>
          {searching ? 'Searching…' : 'Search'}
        </button>
      </form>

      {problem && <p className="banner">{problem}</p>}

      {/*
        * What the search asked, said out loud. A search limited to your
        * languages that did not say so would read as every other source lacking
        * the series — the silent cap that hid MangaFire's English source behind
        * twenty empty MangaDex languages, arriving by a different door.
        */}
      {scope?.searched !== undefined && (
        <p className="meta">
          {scope.languages
            ? `Searched ${scope.searched} source${scope.searched === 1 ? '' : 's'} in ${scope.languages
                .map(languageName)
                .join(', ')}${scope.skipped ? ` — ${scope.skipped} in other languages left out` : ''}. `
            : `Searched every installed source (${scope.searched}). `}
          {/* Every name it was looked for under: a source listing it in English is the same series. */}
          {scope.queries && scope.queries.length > 1 && `Looked for it as ${scope.queries.map((q) => `"${q}"`).join(', ')}. `}
          <button
            className="btn subtle"
            disabled={searching}
            onClick={() => {
              setWide(!wide);
              void find(query, !wide);
            }}
          >
            {wide ? 'Only my languages' : 'Include other languages'}
          </button>
        </p>
      )}

      {/*
        * The setting, where it matters. Offered from the languages your sources
        * actually cover, so there is nothing here that cannot be searched.
        */}
      {scope?.available && scope.available.length > 1 && (
        <details className="manga-compare-other">
          <summary>Languages I read: {(scope.readLanguages ?? []).map(languageName).join(', ') || 'every language'}</summary>
          <div className="manga-flags">
            {scope.available
              .filter((l) => l.code !== 'all' && l.code !== 'localsourcelang')
              .map((l) => {
                const on = (scope.readLanguages ?? []).includes(l.code);
                return (
                  <button
                    key={l.code}
                    className={on ? 'btn primary' : 'btn subtle'}
                    disabled={savingLanguages}
                    onClick={async () => {
                      const current = scope.readLanguages ?? [];
                      const next = on ? current.filter((c) => c !== l.code) : [...current, l.code];
                      setSavingLanguages(true);
                      try {
                        await manga.source.setLanguages(next);
                        setWide(false);
                        await find(query, false);
                      } finally {
                        setSavingLanguages(false);
                      }
                    }}
                  >
                    {languageName(l.code)} · {l.count}
                  </button>
                );
              })}
          </div>
          <p className="meta">
            Sources that serve every language, and your own files, are always searched. Choosing none searches
            everything.
          </p>
        </details>
      )}
      {searching && !rows && <p className="empty">Asking every installed source…</p>}
      {searching && rows && <p className="meta">Showing what is already known while every installed source is asked…</p>}

      {asked > 0 && (
        <p className="meta manga-compare-checking manga-looking">
          <Spinner /> Still checking {asked} source{asked === 1 ? '' : 's'} for new chapters. Their numbers may go up, so
          wait for this to finish before deciding.
        </p>
      )}
      {news && (
        <p className="manga-compare-news">
          {asked > 0 ? 'So far: ' : ''}
          {news.text}
        </p>
      )}

      {verdict.summary && (
        <p className={`manga-compare-summary${asked > 0 ? ' provisional' : ''}`}>
          {asked > 0 ? 'So far: ' : ''}
          {verdict.summary}
        </p>
      )}

      {onFindSources && (
        <p className="meta">
          Not on these, or not far enough?{' '}
          <button className="btn subtle" onClick={onFindSources}>
            Find sources to install
          </button>
        </p>
      )}

      {rows && same.length === 0 && (
        <p className="empty">
          No source lists a title matching this. Try a shorter title, or the name a site uses — or look under other
          titles below.
        </p>
      )}

      {same.map((r) => renderRow(r, verdict.flags[keyOf(r)]))}

      {other.length > 0 && (
        <details className="manga-compare-other" onToggle={(e) => e.currentTarget.open && countOthers()}>
          <summary>
            Other titles ({other.length}) — possibly this series under another name, left out of the comparison
          </summary>
          {other.map((r) => renderRow(r, undefined))}
        </details>
      )}

      {rows && rows.length > 0 && (
        <p className="meta">
          Counts come from each site, so they fill in as they arrive. Once they are in, the {AUTO_CHECKED} furthest
          have their newest chapter's pages checked to see whether it is real; "Check pages" does the same for any other.
        </p>
      )}
    </div>
  );
}
