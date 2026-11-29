/**
 * The More tab: everything about the library that is not reading it.
 *
 * Following a series by name, where the chapters come from, and what happens
 * when a new one lands. These sat above the library when it was a list, which
 * put three cards of setup between you and the thing you open the screen for;
 * they are set once and visited rarely, which is what a More tab is for.
 *
 * One card is new: **series that cannot be watched**, with why. Those reasons
 * were printed on each row of the old list, and a grid of covers has no room
 * for a sentence — so they are gathered here rather than dropped, because a
 * series that silently never nudges looks exactly like a broken feature.
 *
 * Series brought in from another app and not yet found on a source are the
 * exception: there can be hundreds, and a row each would bury the handful that
 * genuinely need a look. The Library's "No source yet" filter lists them, and
 * a cover there opens the search for one.
 *
 * **Four sections, not one long page** (2026-11-28, asked for as "separate
 * the stuff in the more tab to make it easier to navigate"): Follow (finding
 * a series, and the ones that need a look), Notifications (new chapters and
 * what they do), Reading (privately, the log, fetching ahead, shelves, the
 * Dashboard card) and Sources (setup, switching when one fails, the chapter
 * catalogue, the Cloudflare helper, the test series). It had grown to eleven
 * cards, with shelves and the Dashboard card inside "New chapters". The
 * section is remembered per device; setup that needs doing opens Sources, and
 * the Dashboard card's button opens Reading.
 */
import { thePc } from '@app/device';
import { Editable } from '@app/ui-text';
import { NotifyKinds } from '@app/NotifyKinds';
import { useEffect, useRef, useState } from 'react';
import { Cover } from './Cover';
import { isIncognito, setIncognito } from './incognito';
import { logCsv, logSize, syncLog, unsentCount } from './reading-log';
import { SourceCard } from './SourceCard';
import { Catalogue } from './Catalogue';
import { manga, type Candidate, type FlareState, type Library, type SeriesSummary, type TestSourceState } from './manga-api';

type Section = 'follow' | 'notifications' | 'reading' | 'sources';
const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: 'follow', label: 'Follow' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'reading', label: 'Reading' },
  { id: 'sources', label: 'Sources' },
];
const SECTION_KEY = 'manga.more.section';
/** Manga's kinds of notification (`server/nudge-kinds.ts`), shown under Notifications. */
const MANGA_KINDS = ['manga-release', 'manga-elsewhere'];

function storedSection(): Section | null {
  try {
    const v = localStorage.getItem(SECTION_KEY);
    return SECTIONS.some((s) => s.id === v) ? (v as Section) : null;
  } catch {
    return null;
  }
}

const STATUS_LABEL: Record<SeriesSummary['status'], string> = {
  ongoing: 'ongoing',
  completed: 'finished',
  hiatus: 'on hiatus',
  cancelled: 'cancelled',
  unknown: 'status unknown',
};

/**
 * Reading without it being written down — see `incognito.ts`.
 *
 * Its own card rather than a line inside "New chapters", which is about what
 * gets *announced*: this is about what gets *recorded*, and folding them
 * together would put a switch about your reading history under a heading about
 * notifications.
 *
 * `useState` seeded once from storage rather than read on every render: it is
 * a device setting that only this control changes, and `localStorage` on a
 * render path is a synchronous read nobody needs.
 */
/**
 * The Cloudflare helper, FlareSolverr: for a source that answers with an "are
 * you human" check, which Suwayomi cannot pass alone ("Cloudflare bypass
 * currently disabled"). Installed once, from the PC; it only runs while a site
 * is asking for a check to be solved, and stops ten minutes after.
 */
function FlareCard({ local }: { local: boolean }) {
  const [state, setState] = useState<FlareState | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      manga.flaresolverr.get().then(
        (s) => {
          if (stop) return;
          setState(s);
          if (s.installing) timer = setTimeout(ask, 1500);
        },
        () => {}
      );
    void ask();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [state?.installing !== null]);
  if (!state) return null;
  const mb = (n: number) => `${Math.round(n / 1_000_000)} MB`;
  const act = async (fn: () => Promise<FlareState>) => {
    setProblem('');
    try {
      setState(await fn());
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  return (
    <div className="card">
      <div className="row between" style={{ alignItems: 'center', gap: 8 }}>
        <div className="grow">
          <div className="title">Cloudflare helper (FlareSolverr)</div>
          <div className="meta">
            {state.unavailable
              ? state.unavailable
              : state.installing
                ? `${state.installing.step}${state.installing.total ? `: ${mb(state.installing.received)} of ${mb(state.installing.total)}` : ''}`
                : state.installed
                  ? `Installed${state.version ? `, ${state.version}` : ''}${state.bytes ? `, ${mb(state.bytes)}` : ''}. ${state.running ? 'Running now, solving a check for a source; it stops ten minutes after the last one.' : 'Not running: it starts only when a source asks for a check to be solved, and stops ten minutes after.'}${state.lastUsedAt ? ` Last used ${new Date(state.lastUsedAt).toLocaleString()}.` : ''}`
                  : 'For sources behind a Cloudflare "are you human" check, which Suwayomi cannot pass by itself (they read "Cloudflare bypass currently disabled"). It solves the check in a hidden browser. About a 380 MB download; it runs only while a check is being solved, on this PC only.'}
          </div>
        </div>
        {!state.unavailable && !state.installing && (
          <button
            className={`btn${state.installed ? '' : ' primary'}`}
            disabled={!local}
            title={local ? undefined : 'Installing or removing a program is done from the PC'}
            onClick={() => void act(state.installed ? manga.flaresolverr.remove : manga.flaresolverr.install)}
          >
            {state.installed ? 'Remove' : 'Install'}
          </button>
        )}
      </div>
      {state.installing?.total ? <progress max={state.installing.total} value={state.installing.received} style={{ width: '100%', marginTop: 8 }} /> : null}
      {(problem || state.problem) && <p className="banner">{problem || state.problem}</p>}
    </div>
  );
}

/**
 * Test A and Test B (`server/test-source.ts`): two made-up series for trying
 * the screens, on this PC only. Not shown anywhere else.
 */
function TestSeriesCard({ local }: { local: boolean }) {
  const [state, setState] = useState<TestSourceState | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!local) return;
    manga.testSource.get().then(setState, () => setState(null));
  }, [local]);
  if (!local || !state?.available) return null;
  const set = async (patch: Partial<Pick<TestSourceState, 'on' | 'bMode'>>) => {
    setProblem('');
    try {
      setState(await manga.testSource.set(patch));
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  return (
    <div className="card">
      <div className="row between" style={{ alignItems: 'center', gap: 8 }}>
        <div className="grow">
          <div className="title">Test series (this PC only)</div>
          <div className="meta">
            {state.on
              ? 'Test A and Test B are in your Library, each on a made-up source of its own. They are one series under two names, so Source management, reading a chapter from another source and Switch sources lead from one to the other. Nothing is fetched from anywhere, and Suwayomi need not be running.'
              : 'Adds Test A and Test B to your Library: made-up series on made-up sources, for trying the screens. Test A always works; Test B fails the way you pick, so you can use the app’s own ways round it to read Test A. Only on this PC, and switching off takes both out again.'}
          </div>
        </div>
        <button className={`btn${state.on ? '' : ' primary'}`} onClick={() => void set({ on: !state.on })}>
          {state.on ? 'Remove' : 'Add'}
        </button>
      </div>
      {state.on && (
        <label className="row wrap" style={{ gap: 8, marginTop: 10, alignItems: 'center' }}>
          <span className="meta">Test B</span>
          <select value={state.bMode} onChange={(e) => void set({ bMode: e.target.value as TestSourceState['bMode'] })}>
            <option value="pages">opens, but its pages will not load</option>
            <option value="down">its source does not answer</option>
            <option value="gone">its source has taken it down</option>
          </select>
        </label>
      )}
      {problem && <p className="banner">{problem}</p>}
    </div>
  );
}

function Incognito() {
  const [on, setOn] = useState(isIncognito);

  return (
    <div className="card">
      <h3>Reading privately</h3>
      <label className="meta">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setIncognito(e.target.checked);
            setOn(e.target.checked);
          }}
        />{' '}
        Do not record what I read on this device
      </label>
      <p className="meta">
        Chapters you open are not marked read and your place is not saved, so nothing new reaches History. What is
        already there is untouched — History&apos;s ✕ is what removes that, one row at a time.
      </p>
      <p className="meta">
        {/* The honest boundary, said rather than left to be found. */}
        Saving a chapter for offline still writes it to this device: a file is a file whatever this switch says. It is
        per device, so turning it on here leaves your phone as it was.
      </p>
    </div>
  );
}

/**
 * This device's reading log — see `reading-log.ts`.
 *
 * Here so the log is something you can see rather than something you take on
 * trust: how many reads it holds, how many the PC has not acknowledged, a way
 * to send them now, and the file itself. The download is a plain CSV, which is
 * what was asked for and what a spreadsheet opens without being told how.
 */
function ReadingLog() {
  const [, bump] = useState(0);
  const [note, setNote] = useState('');
  const rows = logSize();
  const unsent = unsentCount();

  const download = () => {
    const url = URL.createObjectURL(new Blob([logCsv()], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `reading-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    // Revoked a moment later rather than at once: some browsers start the
    // download asynchronously and find a revoked URL.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <div className="card">
      <h3>Reading log</h3>
      <p className="meta">
        Every chapter finished on this device is written down here first and then sent to {thePc()}, so a read is
        not lost to a dropped connection or to the app being closed. The last month is sent again whenever Manga
        opens, which puts back anything {thePc()} lost.
      </p>
      <p className="meta">
        {rows === 0
          ? 'Nothing logged on this device yet.'
          : `${rows} ${rows === 1 ? 'entry' : 'entries'} · ${unsent === 0 ? `all on ${thePc()}` : `${unsent} not sent yet`}`}
      </p>
      <div className="row wrap" style={{ gap: '.35rem' }}>
        <button
          className="btn subtle"
          disabled={rows === 0}
          onClick={async () => {
            setNote('Sending…');
            const { sent } = await syncLog({ resend: true });
            bump((n) => n + 1);
            setNote(unsentCount() === 0 ? `Sent ${sent}.` : `Could not reach ${thePc()} — it will go when it can.`);
          }}
        >
          {unsent > 0 ? 'Send now' : 'Send again'}
        </button>
        <button className="btn subtle" disabled={rows === 0} onClick={download}>
          Download as CSV
        </button>
      </div>
      {note && <p className="meta">{note}</p>}
    </div>
  );
}

/**
 * Making, renaming and removing shelves.
 *
 * **Removing one keeps every series on it**, which the button says in full
 * rather than relying on the word "remove" — a file manager's "delete folder"
 * takes the contents, and nothing here does. The only thing deleted is a name
 * and a set of memberships.
 */
function Shelves({
  libraries,
  onChanged,
}: {
  libraries: Array<{ id: string; name: string; count: number; hidden?: boolean }>;
  onChanged: () => void;
}) {
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const run = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setProblem('');
    try {
      await what();
      onChanged();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'that did not work');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="title">Shelves</div>
      <div className="meta" style={{ marginTop: 4 }}>
        Group your library however you like. A series can be on as many shelves as you want — so the counts
        below overlap and will not add up to your total. <strong>Hide</strong> keeps a shelf's series out of
        the Everything view; they are still there when you pick that shelf.
      </div>

      {libraries.map((l) => (
        <div className="row" key={l.id} style={{ alignItems: 'center', gap: '.4rem', marginTop: 8 }}>
          <span className="grow">
            {l.name} <span className="meta">— {l.count === 1 ? '1 series' : `${l.count} series`}</span>
          </span>
          <button
            className="btn subtle"
            disabled={busy}
            onClick={() => {
              const name = prompt('Rename this shelf', l.name);
              if (name && name.trim() && name.trim() !== l.name)
                void run(() => manga.libraries.update(l.id, { name: name.trim() }));
            }}
          >
            rename
          </button>
          {/*
            Hiding is a property of the shelf, not of each series on it — put
            something on the hidden shelf and it is out of the way; take it off
            and it is back. One switch rather than a flag per series.
          */}
          <button
            className={l.hidden ? 'btn' : 'btn subtle'}
            disabled={busy}
            aria-pressed={l.hidden === true}
            title={
              l.hidden
                ? 'Hidden from Everything — only shown when you pick this shelf'
                : 'Keep what is on this shelf out of the Everything view'
            }
            onClick={() => void run(() => manga.libraries.update(l.id, { hidden: !l.hidden }))}
          >
            {l.hidden ? '◌ hidden' : 'hide'}
          </button>
          <button
            className="btn subtle"
            disabled={busy}
            title="The series stay in your library; only the shelf goes"
            onClick={() => {
              if (confirm(`Remove the shelf “${l.name}”? The ${l.count} series on it stay in your library.`)) {
                void run(() => manga.libraries.remove(l.id));
              }
            }}
          >
            remove
          </button>
        </div>
      ))}

      <form
        className="row"
        style={{ marginTop: 10, gap: '.4rem' }}
        onSubmit={(e) => {
          e.preventDefault();
          const name = adding.trim();
          if (!name) return;
          void run(async () => {
            await manga.libraries.create(name);
            setAdding('');
          });
        }}
      >
        <input
          className="grow"
          value={adding}
          placeholder="New shelf"
          aria-label="Name a new shelf"
          onChange={(e) => setAdding(e.target.value)}
        />
        <button className="btn" type="submit" disabled={busy || !adding.trim()}>
          Add
        </button>
      </form>

      {problem && <div className="meta warn" style={{ marginTop: 8 }}>{problem}</div>}
    </div>
  );
}

type ReleaseScope = { favourites: boolean; shelves: string[] };

/**
 * Which series a new chapter notifies about (`Store.releaseNudgesFor`): every
 * one, or only your favourites and the shelves you pick, either being enough.
 * Asked for on 2026-11-09. "Only some" with nothing ticked is not saved, since
 * saving it would mean every series again; the line under it says so.
 */
function NotifyScope({
  scope,
  libraries,
  series,
  onChanged,
}: {
  scope: ReleaseScope | null;
  libraries: Array<{ id: string; name: string; count: number; hidden?: boolean }>;
  series: SeriesSummary[];
  onChanged: () => void;
}) {
  const key = JSON.stringify(scope);
  const [some, setSome] = useState(scope !== null);
  const [draft, setDraft] = useState<ReleaseScope>(scope ?? { favourites: false, shelves: [] });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // The server's copy wins once it comes back, or after another device changed it.
  useEffect(() => {
    setSome(scope !== null);
    setDraft(scope ?? { favourites: false, shelves: [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const save = async (next: ReleaseScope | null) => {
    setBusy(true);
    setProblem('');
    try {
      await manga.setReleaseScope(next);
      onChanged();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'that did not save');
    } finally {
      setBusy(false);
    }
  };
  const change = (next: ReleaseScope) => {
    setDraft(next);
    if (next.favourites || next.shelves.length) void save(next);
  };

  const hidden = new Set(libraries.filter((l) => l.hidden).map((l) => l.id));
  const putAway = (s: SeriesSummary) => s.libraries?.some((id) => hidden.has(id)) === true;
  const inScope = (s: SeriesSummary) =>
    !some || (draft.favourites && s.favourite === true) || draft.shelves.some((id) => s.libraries?.includes(id) === true);
  const notifying = series.filter((s) => inScope(s) && !putAway(s)).length;
  const favourites = series.filter((s) => s.favourite === true).length;
  const nothing = some && !draft.favourites && draft.shelves.length === 0;

  return (
    <div className="manga-notify-scope">
      <label className="meta">
        <input type="radio" name="manga-notify-scope" checked={!some} disabled={busy} onChange={() => { setSome(false); void save(null); }} /> For every series
        I follow
      </label>
      <label className="meta">
        <input type="radio" name="manga-notify-scope" checked={some} disabled={busy} onChange={() => setSome(true)} /> Only for some of them
      </label>
      {some && (
        <div className="manga-notify-picks">
          <label className="meta">
            <input
              type="checkbox"
              checked={draft.favourites}
              disabled={busy}
              onChange={(e) => change({ ...draft, favourites: e.target.checked })}
            />{' '}
            ★ Favorites ({favourites})
          </label>
          {libraries.map((l) => (
            <label key={l.id} className="meta">
              <input
                type="checkbox"
                checked={draft.shelves.includes(l.id)}
                disabled={busy || l.hidden === true}
                onChange={(e) =>
                  change({ ...draft, shelves: e.target.checked ? [...draft.shelves, l.id] : draft.shelves.filter((id) => id !== l.id) })
                }
              />{' '}
              {l.name} ({l.count}){l.hidden ? ' · hidden, so it never notifies' : ''}
            </label>
          ))}
          {libraries.length === 0 && <span className="meta">Shelves you make below can be picked here too.</span>}
        </div>
      )}
      <span className={`meta${nothing ? ' urgent' : ''}`}>
        {nothing
          ? 'Tick at least one. Until you do, every series still notifies; to have none, untick the box above.'
          : `${notifying} of ${series.length} series will notify. The rest still get the NEW badge and the count${
              some ? '; a series on a hidden shelf never notifies.' : '.'
            }`}
      </span>
      {problem && <span className="meta urgent">{problem}</span>}
    </div>
  );
}

export function More({
  data,
  local,
  query,
  onQuery,
  onChanged,
  onExtensions,
  onOpenUi,
  onCompare,
  setupFocus = 0,
  shelfFocus = 0,
  setupFirst = false,
}: {
  data: Library | undefined;
  local: boolean;
  /** Held by the screen so a search survives switching tabs. */
  query: string;
  onQuery: (q: string) => void;
  onChanged: () => void;
  onExtensions: () => void;
  onOpenUi: () => void;
  onCompare: (s: SeriesSummary) => void;
  /** Bumped by the screen's setup banner: open the setup card and scroll to it. */
  setupFocus?: number;
  /** Bumped when the Dashboard card's button asked for these settings. */
  shelfFocus?: number;
  /** Manga is not set up, or not starting: the card that fixes it goes first rather than under three others. */
  setupFirst?: boolean;
}) {
  const sourceCard = (
    <SourceCard local={local} onExtensions={onExtensions} onOpenUi={onOpenUi} focus={setupFocus} />
  );

  const [results, setResults] = useState<Candidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [sweep, setSweep] = useState<string | null>(null);
  const [savingReleaseTasks, setSavingReleaseTasks] = useState(false);
  const [savingAhead, setSavingAhead] = useState(false);
  const [savingShelf, setSavingShelf] = useState(false);
  const shelfRef = useRef<HTMLDivElement | null>(null);
  // Setup that needs doing is the one thing on this tab that matters, so it opens there.
  const [section, setSection] = useState<Section>(() => (setupFirst ? 'sources' : storedSection() ?? 'follow'));
  const pick = (next: Section) => {
    setSection(next);
    try {
      localStorage.setItem(SECTION_KEY, next);
    } catch {
      // A private window: the section is simply not remembered.
    }
  };
  // The setup banner and the Dashboard card each ask for a card in one section.
  useEffect(() => {
    if (setupFocus) setSection('sources');
  }, [setupFocus]);

  /*
   * Bring the shelf settings into view when the Dashboard card asked for them,
   * and say so with a moment of highlight — otherwise arriving here is
   * indistinguishable from the More tab happening to look like this.
   *
   * `setTimeout`, not `requestAnimationFrame`: this screen is behind a tab and
   * a `useAsync`, and rAF does not fire at all when the page is not
   * compositing. Written down at length on the Settings screen, which took
   * three goes to learn it.
   */
  useEffect(() => {
    if (!shelfFocus) return;
    setSection('reading');
    const id = setTimeout(() => {
      const el = shelfRef.current;
      if (!el) return;
      el.scrollIntoView({ block: 'center' });
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 1400);
    }, 60);
    return () => clearTimeout(id);
  }, [shelfFocus]);

  async function runSearch(event: React.FormEvent) {
    event.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    setProblem(null);
    try {
      setResults((await manga.search(query.trim())).results);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'the search failed');
      setResults(null);
    } finally {
      setSearching(false);
    }
  }

  async function add(candidate: Candidate) {
    setProblem(null);
    try {
      await manga.add(candidate);
      onChanged();
      // Marked in place rather than removed: a row vanishing when you press its
      // button looks like the press went somewhere else.
      setResults((rs) => rs?.map((r) => (r.mangadexId === candidate.mangadexId ? { ...r, already: true } : r)) ?? null);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'could not add it');
    }
  }

  async function checkNow() {
    setChecking(true);
    setSweep(null);
    try {
      const result = await manga.checkNow();
      setSweep(
        result.raised > 0
          ? `${result.raised} new chapter${result.raised === 1 ? '' : 's'}${data?.releaseTasks ? ' — added to your tasks' : ''}`
          : `Checked ${result.checked}${result.failed ? `, ${result.failed} failed` : ''}. Nothing new.`
      );
      onChanged();
    } catch (error) {
      setSweep(error instanceof Error ? error.message : 'the check failed');
    } finally {
      setChecking(false);
    }
  }

  const troubled = (data?.series ?? []).filter(
    (s) => s.error || ((s.notWatchingBecause || !s.source) && !(s.origin && !s.source))
  );

  return (
    <div className="manga-more">
      <div className="tabs" role="tablist" aria-label="More sections">
        {SECTIONS.map((s) => (
          <button key={s.id} role="tab" aria-selected={section === s.id} className={`tab${section === s.id ? ' on' : ''}`} onClick={() => pick(s.id)}>
            <Editable id={`tab:manga.more:${s.id}`} fallback={s.label} inButton />
            {s.id === 'follow' && troubled.length > 0 && (
              <span className="manga-more-count" title={`${troubled.length} need a look`}>
                {troubled.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {section === 'follow' && (
        <>
        <form className="card manga-search" onSubmit={runSearch}>
          <label htmlFor="manga-q">Follow a series by name</label>
          <div className="row">
            <input id="manga-q" value={query} placeholder="Title…" onChange={(e) => onQuery(e.target.value)} />
            <button type="submit" className="btn primary" disabled={searching || query.trim().length < 2}>
              {searching ? 'Searching…' : 'Search'}
            </button>
          </div>
          <p className="meta">
            Looked up on MangaDex, which also tells us what it is called on MyAnimeList, AniList and MangaUpdates — so
            everything else here is a lookup rather than a guess. To find one on your sources instead, use Browse.
          </p>
        </form>

        {problem && <p className="banner">{problem}</p>}

        {results !== null && (
          <div className="card">
            <h3>Results</h3>
            {results.length === 0 && <p className="empty">Nothing matched.</p>}
            {results.map((candidate) => (
              <div className="manga-row" key={candidate.mangadexId ?? candidate.title}>
                <Cover path={candidate.coverPath} title={candidate.title} size={40} />
                <div className="manga-row-text">
                  <span className="title truncate">{candidate.title}</span>
                  {candidate.subtitle && <span className="meta"> {candidate.subtitle}</span>}
                  <span className="meta">
                    {STATUS_LABEL[candidate.status]}
                    {candidate.year ? ` · ${candidate.year}` : ''}
                    {/*
                      * Said before you add it rather than after: a series that can
                      * never be watched saves perfectly and then never does anything.
                      */}
                    {!candidate.trackable && ' · MangaUpdates has no entry, so this one cannot be watched'}
                  </span>
                </div>
                <button className="btn" disabled={candidate.already} onClick={() => add(candidate)}>
                  {candidate.already ? 'Following' : 'Follow'}
                </button>
              </div>
            ))}
          </div>
        )}

        {troubled.length > 0 && (
          <div className="card">
            <h3>Needs a look ({troubled.length})</h3>
            {troubled.map((s) => (
              <div className="manga-row" key={s.id}>
                <Cover path={s.coverPath} title={s.title} size={32} />
                <div className="manga-row-text">
                  <span className="title truncate">{s.title}</span>
                  {!s.source && <span className="meta">No source to read it from yet.</span>}
                  {/*
                    * The failure is shown beside the reading it could not
                    * replace, never instead of it — the tile still carries the
                    * last number, with a ! on the cover pointing here.
                    */}
                  {s.error && <span className="meta urgent">Last check failed: {s.error}</span>}
                  {s.notWatchingBecause && <span className="meta">Not watched — {s.notWatchingBecause}</span>}
                </div>
                {!s.source && (
                  <button className="btn subtle" onClick={() => onCompare(s)}>
                    Find a source
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        </>
      )}

      {section === 'notifications' && (
        <>
          {/*
            Manga's two kinds of notification, drawn by core's own component so
            they look and read exactly as Settings → Notifications does: the
            same switches, the same counts (`NotifyKinds.tsx`). They were a
            checkbox here and one in Sources' catalogue card.
          */}
          <NotifyKinds only={MANGA_KINDS} onChanged={onChanged} />
          {data?.releaseNudges && data.releaseNudgesFor !== undefined && (
            <div className="card">
              <h3>Which series notify</h3>
              <NotifyScope scope={data.releaseNudgesFor} libraries={data.libraries ?? []} series={data.series} onChanged={onChanged} />
            </div>
          )}
          <div className="card">
          <div className="row between">
            <h3>Checking for new chapters</h3>
            <button className="btn" onClick={checkNow} disabled={checking || !data || data.watching === 0}>
              {checking ? 'Checking…' : 'Check now'}
            </button>
          </div>
          {sweep && <p className="meta">{sweep}</p>}
          {data && (
            <p className="meta">
              {data.watching > 0
                ? `Watching ${data.watching} for new chapters: what you've read this month every half hour, this year's every six hours, and the rest once a day. Finished series are not checked.`
                : 'Nothing is being watched, so no requests are made.'}{' '}
              {/*
                * Only while something still depends on MangaUpdates: with every
                * series linked to a source, those numbers come from the site
                * itself and the sentence would be false.
                */}
              {data.series.some((s) => !s.source && !s.origin) && (
                <>
                  {data.credit} Numbers without a source are the newest release it has logged, and sites carrying
                  unofficial translations are often further ahead.
                </>
              )}
            </p>
          )}
          {data?.releaseTasks !== undefined && (
            <label className="meta">
              <input
                type="checkbox"
                checked={data.releaseTasks}
                disabled={savingReleaseTasks}
                onChange={async (e) => {
                  setSavingReleaseTasks(true);
                  try {
                    await manga.setReleaseTasks(e.target.checked);
                    onChanged();
                  } finally {
                    setSavingReleaseTasks(false);
                  }
                }}
              />{' '}
              Also add each new chapter to Tasks, so it sits on the Dashboard until you tick it off.
            </label>
          )}
          </div>
          <p className="meta">
            The same switches as in Settings → Notifications, which lists every kind the app sends. Off, new chapters
            still show on the library with the NEW badge and the count.
          </p>
        </>
      )}

      {section === 'reading' && (
        <>
          <Incognito />
          <ReadingLog />
          {/*
            Buttons rather than a slider, the same call the refresh rate and the
            drawer breakpoint make: four named answers, where every position
            between them is a worse version of a neighbour. Hidden entirely
            against an older server, which would ignore the setting.
          */}
          {data?.readAheadChapters !== undefined && (
            <div className="card">
              <h3>Fetch ahead while reading</h3>
              <div className="row wrap" style={{ gap: '.35rem', marginTop: 6 }}>
                {[0, 1, 2, 3].slice(0, (data.maxReadAhead ?? 3) + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={data.readAheadChapters === n ? 'btn primary' : 'btn subtle'}
                    disabled={savingAhead}
                    onClick={async () => {
                      setSavingAhead(true);
                      try {
                        await manga.setReadAhead(n);
                        onChanged();
                      } finally {
                        setSavingAhead(false);
                      }
                    }}
                  >
                    {n === 0 ? 'Off' : n === 1 ? '1 chapter' : `${n} chapters`}
                  </button>
                ))}
              </div>
              <div className="meta" style={{ marginTop: 6 }}>
                {data.readAheadChapters === 0
                  ? 'Off — a chapter is only saved once you open it, so the next one loads from the source.'
                  : 'The next ' +
                    (data.readAheadChapters === 1 ? 'chapter is' : `${data.readAheadChapters} chapters are`) +
                    ' downloaded while you read, so they open from ' +
                    thePc() +
                    '. Only while the source is already' +
                    ' running — this never starts it — and the ten kept chapters still favour what you opened' +
                    ' yourself.'}
              </div>
            </div>
          )}
          {/*
            Shelves: made and named here, filled from each series' own menu.
            Two places for one feature, and deliberately — naming a shelf is
            something you do once and putting a series on one is something you do
            while looking at that series, which is not this screen.
          */}
          {data?.libraries !== undefined && <Shelves libraries={data.libraries} onChanged={onChanged} />}

          {/*
            The Dashboard card. Here rather than on the Settings screen because
            everything it decides is about *manga* — which series, in which order
            — while Settings decides only whether the card is on the Dashboard at
            all and where in the column it sits. The split is the same one the
            live panel's scope draws, from the other side.
          */}
          {data?.shelfShow !== undefined && (
            <div ref={shelfRef} className="card manga-shelf-settings">
              <h3>On the Dashboard</h3>
              <div className="meta">The "My shelf" card. Add it to the Dashboard in Settings first.</div>

              <div className="row wrap" style={{ gap: '.35rem', marginTop: 6 }}>
                {([
                  { key: 'all', label: 'Everything' },
                  { key: 'favourites', label: 'Favorites only' },
                ] as const).map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={data.shelfShow === option.key ? 'btn primary' : 'btn subtle'}
                    disabled={savingShelf}
                    onClick={async () => {
                      setSavingShelf(true);
                      try {
                        await manga.setShelf({ show: option.key });
                        onChanged();
                      } finally {
                        setSavingShelf(false);
                      }
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div className="row wrap" style={{ gap: '.35rem', marginTop: 6 }}>
                {([
                  { key: 'follow', label: 'Same as the Library tab' },
                  { key: 'read', label: 'Last read' },
                  { key: 'catchup', label: 'Most to catch up on' },
                  { key: 'updated', label: 'Last updated' },
                  { key: 'title', label: 'Title' },
                  { key: 'added', label: 'Recently added' },
                ] as const).map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={data.shelfSort === option.key ? 'btn primary' : 'btn subtle'}
                    disabled={savingShelf}
                    onClick={async () => {
                      setSavingShelf(true);
                      try {
                        await manga.setShelf({ sort: option.key });
                        onChanged();
                      } finally {
                        setSavingShelf(false);
                      }
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              {/*
                Only while the order is pinned. In `follow` this box comes from
                the Library tab along with the sort — the two are one control
                there, and a second copy here that did nothing would be the lie
                the disabled-slider case already argues against.
              */}
              {data.shelfSort !== 'follow' && (
                <label className="meta" style={{ display: 'block', marginTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={data.shelfNewFirst !== false}
                    disabled={savingShelf}
                    onChange={async (e) => {
                      setSavingShelf(true);
                      try {
                        await manga.setShelf({ newFirst: e.target.checked });
                        onChanged();
                      } finally {
                        setSavingShelf(false);
                      }
                    }}
                  />{' '}
                  New chapters on top
                </label>
              )}
              {data.shelfSort !== 'follow' && (
                <label className="meta" style={{ display: 'block', marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={data.shelfFavFirst === true}
                    disabled={savingShelf}
                    onChange={async (e) => {
                      setSavingShelf(true);
                      try {
                        await manga.setShelf({ favFirst: e.target.checked });
                        onChanged();
                      } finally {
                        setSavingShelf(false);
                      }
                    }}
                  />{' '}
                  Favorites on top
                </label>
              )}

              <div className="meta" style={{ marginTop: 6 }}>
                {data.shelfSort === 'follow'
                  ? 'The card is ordered however this device has the Library tab sorted, including its "New chapters on top" and "Favorites on top" boxes — change any of them there and the card follows. Both are per device, so your PC and phone can differ.'
                  : 'A fixed order for the card, kept on the server, so every device shows it the same way. The Library tab keeps its own sort and its own boxes.'}
              </div>
            </div>
          )}

        </>
      )}

      {section === 'sources' && (
        <>
          {sourceCard}
          {data?.autoSwitchSources !== undefined && (
            <div className="card">
              <h3>When a source fails</h3>
                <label className="meta">
                  <input
                    type="checkbox"
                    checked={data.autoSwitchSources}
                    onChange={async (e) => {
                      await manga.setAutoSwitch(e.target.checked);
                      onChanged();
                    }}
                  />{' '}
                  Switch a series to another source when its source has failed for two days. It is switched only to a source
                  with exactly the same title that really has chapters, preferring one that reaches as far as you have read;
                  what you have read carries over, and its page says where it came from. Off, it stays until you change it.
                </label>
            </div>
          )}
          {/* Chapters on other sources: the chapter catalogue, its check and its mapping (`Catalogue.tsx`). */}
          {data && <Catalogue series={data.series} onCompare={onCompare} />}
          <FlareCard local={local} />
          <TestSeriesCard local={local} />
        </>
      )}
    </div>
  );
}
