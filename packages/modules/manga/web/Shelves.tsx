/**
 * More → Shelves: making them, and everything about the ones you have.
 *
 * A section of its own (2026-12-22, asked for): shelves were a card under
 * Reading whose "filters" button left for the Library, because that is where
 * the covers were to see what a filter does. The covers come here instead, so
 * a shelf is made or changed in one place. The Library's own Filter panel can
 * still save what it is showing, and its + opens this.
 *
 * **What kind it is comes first**, and the rest of the form opens for that kind:
 * one filled by hand, one that fills itself, or a display case in an order of
 * your own. It never changes afterwards, and each asks for different things.
 *
 * The tab is as wide as what is in it wants, not as wide as the window
 * (`.manga-shelves`).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { DisplayCase } from './DisplayCase';
import { newRow, type HomeRow } from './home-rows';
import { manga, type SeriesSummary } from './manga-api';
import { RuleEditor } from './RuleEditor';
import { cleanRules, completeRules, describeRules, inCaseOrder, shelfMark, shelfShows, type RuleSet, type ShelfDef } from './rules';
import { sorted, storedFavFirst, storedNewFirst, storedReverse, storedSort, storedThen } from './shelf';
import { Tile } from './Tile';

type Shelf = ShelfDef & { count: number };

type Kind = 'hand' | 'rules' | 'case';
const KINDS: Array<{ id: Kind; label: string; about: string }> = [
  { id: 'hand', label: 'By hand', about: 'A group you put series on from their own pages, sorted like the Library.' },
  { id: 'rules', label: '✦ Fills itself', about: 'You set filters. Series join and leave as they come to match.' },
  { id: 'case', label: '❖ Display case', about: 'You choose the series and drag them into the order you want.' },
];

const NONE: RuleSet = { match: 'all', rules: [] };
/** Covers under a shelf's filters before more are asked for: each one fetches its picture. Full rows at 3, 4 and 6 across. */
const FIRST = 12;
const MORE = 60;

/** A shelf half made, kept while the app stays open, so a look at the Library and back does not lose it. */
const DRAFT_KEY = 'manga.new-shelf';
type Draft = { kind: Kind | null; name: string; set: RuleSet; order: string[] };
const BLANK: Draft = { kind: null, name: '', set: NONE, order: [] };
function storedDraft(): Draft {
  try {
    const v = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as { kind?: unknown; name?: unknown; set?: unknown; order?: unknown } | null;
    return {
      kind: KINDS.find((k) => k.id === v?.kind)?.id ?? null,
      name: typeof v?.name === 'string' ? v.name : '',
      set: cleanRules(v?.set) ?? NONE,
      order: Array.isArray(v?.order) ? v.order.filter((id): id is string => typeof id === 'string') : [],
    };
  } catch {
    return BLANK;
  }
}

const inWords = (n: number) => (n === 1 ? '1 series' : `${n} series`);

export function Shelves({
  libraries,
  series,
  dynamicShelves,
  displayCases,
  arrange = null,
  onCard = null,
  onChanged,
  onOpen,
  onOpenShelf,
  home,
}: {
  libraries: Shelf[];
  series: SeriesSummary[];
  /** Whether the server keeps shelves with filters. One older than them would make an empty one by hand. */
  dynamicShelves: boolean;
  /** The same, for display cases. */
  displayCases: boolean;
  /** A display case to open for arranging: the Library's "Arrange it". */
  arrange?: string | null;
  /** The shelf the Dashboard card shows, if it shows one. */
  onCard?: string | null;
  onChanged: () => void;
  onOpen: (s: SeriesSummary) => void;
  /** Look at a shelf on the Library tab. */
  onOpenShelf: (id: string) => void;
  /** The rows on Home, once somebody has arranged it. Until then a new shelf is on it already. */
  home?: HomeRow[] | null;
}) {
  const [draft, setDraft] = useState(storedDraft);
  const [made, setMade] = useState<{ id: string; name: string } | null>(null);
  /** Changing what a shelf that fills itself asks for: which one, and the draft. */
  const [editing, setEditing] = useState<{ id: string; set: RuleSet } | null>(null);
  const [busy, setBusy] = useState(false);
  /** What went wrong, and where, so it is said beside the button that was pressed. */
  const [problem, setProblem] = useState<{ at: string; text: string } | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Kept until this screen closes.
    }
  }, [draft]);

  const run = async (at: string, what: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await what();
      onChanged();
    } catch (error) {
      setProblem({ at, text: error instanceof Error ? error.message : 'that did not work' });
    } finally {
      setBusy(false);
    }
  };
  const wrong = (at: string) => problem?.at === at && <p className="meta urgent">{problem.text}</p>;

  /*
   * Arranging a display case that exists. Each change is kept as it is made, as
   * a drag is everywhere else here, and the list on screen is this one. One
   * write at a time, and only the newest list waits behind it: ten series put in
   * quickly are two or three writes and one look at the library after, where a
   * write each brought the whole library back ten times over.
   */
  const [arranging, setArranging] = useState<{ id: string; order: string[] } | null>(null);
  const waiting = useRef<Map<string, string[]>>(new Map());
  const writing = useRef(false);
  const orderOf = (l: Shelf) =>
    // What is still on its way to the PC, if anything is: the library in hand is older than it.
    waiting.current.get(l.id) ??
    inCaseOrder(
      series.filter((s) => s.libraries?.includes(l.id)),
      l.order ?? []
    ).map((s) => s.id);
  const rearrange = async (id: string, order: string[]) => {
    setArranging({ id, order });
    setProblem(null);
    waiting.current.set(id, order);
    if (writing.current) return;
    writing.current = true;
    while (waiting.current.size > 0) {
      const [at, next] = [...waiting.current][0]!;
      try {
        await manga.libraries.update(at, { order: next });
        // Left in place while a newer one came in, which the next turn sends.
        if (waiting.current.get(at) === next) waiting.current.delete(at);
      } catch (error) {
        // Back to how it stands on the PC, rather than showing an order nothing kept.
        waiting.current.delete(at);
        setArranging((now) => (now?.id === at ? null : now));
        setProblem({ at, text: error instanceof Error ? error.message : 'that did not save' });
      }
    }
    writing.current = false;
    onChanged();
  };
  const arrangeRow = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const wanted = arrange ? libraries.find((l) => l.id === arrange && l.order) : null;
    if (!wanted) return;
    setArranging({ id: wanted.id, order: orderOf(wanted) });
    const timer = setTimeout(() => arrangeRow.current?.scrollIntoView({ block: 'start' }), 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrange]);

  const { kind } = draft;
  const ready = completeRules(draft.set).length > 0;
  /** What is still missing, said beside the button it holds back. */
  const missing =
    kind === 'rules' && !ready
      ? draft.set.rules.length > 0
        ? 'Choose something for a filter, or take it off.'
        : 'Add a filter.'
      : !draft.name.trim()
        ? 'Give it a name.'
        : null;

  const make = () => {
    const name = draft.name.trim();
    if (!kind || missing || busy) return;
    setMade(null);
    void run('new', async () => {
      const shelf = await manga.libraries.create(name, kind === 'rules' ? { rules: draft.set } : kind === 'case' ? { order: draft.order } : {});
      setMade({ id: shelf.id, name });
      setDraft(BLANK);
    });
  };

  return (
    <>
      {/* Not a <form>: Enter in a filter's box, or a cover pressed, would make the shelf. */}
      <div className="card manga-lib-panel">
        <div className="row between">
          <span className="title">New shelf</span>
          {kind && (
            <button className="btn subtle" onClick={() => setDraft(BLANK)}>
              Cancel
            </button>
          )}
        </div>
        <div className="manga-shelf-kinds" role="radiogroup" aria-label="What kind of shelf">
          {KINDS.map((k) => {
            const old = (k.id === 'rules' && !dynamicShelves) || (k.id === 'case' && !displayCases);
            return (
              <button
                key={k.id}
                role="radio"
                aria-checked={kind === k.id}
                className={`manga-shelf-kind${kind === k.id ? ' on' : ''}`}
                disabled={old}
                onClick={() => {
                  setMade(null);
                  setProblem(null);
                  setDraft({ ...draft, kind: k.id });
                }}
              >
                <span className="title">{k.label}</span>
                <span className="meta">{old ? 'Needs the app restarted on the PC first: it is still running the version before these.' : k.about}</span>
              </button>
            );
          })}
        </div>
        {kind && (
          <>
            <input
              className="manga-shelf-name"
              value={draft.name}
              maxLength={60}
              placeholder="Name"
              aria-label="Name a new shelf"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && make()}
            />
            {kind === 'rules' && <RuleEditor set={draft.set} onChange={(set) => setDraft({ ...draft, set })} series={series} shelves={libraries} />}
            {kind === 'case' && <DisplayCase ids={draft.order} series={series} onChange={(order) => setDraft({ ...draft, order })} />}
            <div className="row manga-lib-save">
              <button className="btn primary" onClick={make} disabled={busy || missing !== null}>
                Make shelf
              </button>
              {(missing || (kind === 'case' && draft.order.length === 0)) && (
                <span className="meta grow">{missing ?? 'You can put series in now or later.'}</span>
              )}
            </div>
          </>
        )}
        {wrong('new')}
        {made && (
          <p className="meta">
            “{made.name}” is made.{' '}
            <button className="btn subtle" onClick={() => onOpenShelf(made.id)}>
              See it in the Library
            </button>
            {home && !home.some((r) => r.show === `shelf:${made.id}`) && (
              <button
                className="btn subtle"
                disabled={busy}
                onClick={() => void run('new', () => manga.setHome([...home, newRow(`shelf:${made.id}`, libraries)]))}
              >
                Put it on Home
              </button>
            )}
          </p>
        )}
        {kind === 'rules' && ready && <Preview shelf={{ id: 'new', name: draft.name, rules: draft.set }} shelves={libraries} series={series} onOpen={onOpen} />}
      </div>

      <div className="card manga-lib-panel">
        <div className="title">Your shelves</div>
        <p className="meta">
          A series can be on as many as you like, so the counts overlap. ✦ fills itself, ❖ is a display case. Put series on the others from a series’ own page.{' '}
          <strong>Hide</strong> keeps a shelf’s series out of Everything; they are still there when you pick that shelf.
        </p>
        {libraries.length === 0 && <p className="empty">None yet.</p>}

        {libraries.map((l) => {
          const open = editing?.id === l.id ? editing : null;
          const standing = arranging?.id === l.id ? arranging : null;
          return (
            <div key={l.id} className="manga-shelf-row" ref={standing ? arrangeRow : undefined}>
              <div className="row wrap" style={{ gap: '.4rem' }}>
                <span style={{ flex: '1 1 14rem' }}>
                  {shelfMark({ ...l, hidden: false })}
                  {l.name} <span className="meta">— {inWords(l.count)}</span>
                  {l.rules && !open && (
                    <span className="meta" style={{ display: 'block' }}>
                      {describeRules(l.rules, libraries)}
                    </span>
                  )}
                </span>
                <span className="row wrap" style={{ gap: '.4rem' }}>
                  <button className="btn subtle" title="See it in the Library" onClick={() => onOpenShelf(l.id)}>
                    open
                  </button>
                  {l.rules && (
                    <button
                      className={open ? 'btn' : 'btn subtle'}
                      aria-expanded={open !== null}
                      onClick={() => {
                        setProblem(null);
                        setEditing(open ? null : { id: l.id, set: l.rules ?? NONE });
                      }}
                    >
                      filters
                    </button>
                  )}
                  {l.order && (
                    <button
                      className={standing ? 'btn' : 'btn subtle'}
                      aria-expanded={standing !== null}
                      onClick={() => {
                        setProblem(null);
                        setArranging(standing ? null : { id: l.id, order: orderOf(l) });
                      }}
                    >
                      {standing ? 'done' : 'arrange'}
                    </button>
                  )}
                  <button
                    className="btn subtle"
                    disabled={busy}
                    onClick={() => {
                      const name = prompt('Rename this shelf', l.name);
                      if (name && name.trim() && name.trim() !== l.name) void run(l.id, () => manga.libraries.update(l.id, { name: name.trim() }));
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
                    title={l.hidden ? 'Hidden from Everything — only shown when you pick this shelf' : 'Keep what is on this shelf out of the Everything view'}
                    onClick={() => void run(l.id, () => manga.libraries.update(l.id, { hidden: !l.hidden }))}
                  >
                    {l.hidden ? '◌ hidden' : 'hide'}
                  </button>
                  {/* Says in full that the series stay: a file manager's "delete folder" takes the contents, and nothing here does. */}
                  <button
                    className="btn subtle"
                    disabled={busy}
                    title="The series stay in your library; only the shelf goes"
                    onClick={() => {
                      const card = onCard === l.id ? ' The Dashboard card shows this shelf, and goes back to Everything.' : '';
                      if (confirm(`Remove the shelf “${l.name}”? The ${inWords(l.count)} on it stay in your library.${card}`)) void run(l.id, () => manga.libraries.remove(l.id));
                    }}
                  >
                    remove
                  </button>
                </span>
              </div>
              {open && (
                <>
                  <RuleEditor set={open.set} onChange={(set) => setEditing({ id: l.id, set })} series={series} shelves={libraries} shelfId={l.id} />
                  <div className="row manga-lib-save">
                    <button
                      className="btn primary"
                      disabled={busy || completeRules(open.set).length === 0}
                      onClick={() =>
                        void run(l.id, async () => {
                          await manga.libraries.update(l.id, { rules: open.set });
                          setEditing(null);
                        })
                      }
                    >
                      Save
                    </button>
                    <button className="btn subtle" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                    {completeRules(open.set).length === 0 && <span className="meta">Choose at least one filter for it.</span>}
                  </div>
                </>
              )}
              {standing && <DisplayCase ids={standing.order} series={series} onChange={(order) => void rearrange(l.id, order)} />}
              {wrong(l.id)}
              {open && completeRules(open.set).length > 0 && <Preview shelf={{ ...l, rules: open.set }} shelves={libraries} series={series} onOpen={onOpen} />}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** What a shelf would hold with the filters as they stand, in the Library's order. Nothing is kept until it is saved. */
function Preview({ shelf, shelves, series, onOpen }: { shelf: ShelfDef; shelves: ShelfDef[]; series: SeriesSummary[]; onOpen: (s: SeriesSummary) => void }) {
  const [limit, setLimit] = useState(FIRST);
  const asks = JSON.stringify(shelf.rules);
  useEffect(() => setLimit(FIRST), [asks]);
  const list = useMemo(() => {
    const now = Date.now();
    const all = [...shelves.filter((l) => l.id !== shelf.id), shelf];
    return sorted(
      series.filter((s) => shelfShows(s, shelf, all, now)),
      storedSort(),
      storedNewFirst(),
      storedFavFirst(),
      storedThen(),
      storedReverse(),
      now
    );
    // `shelf` is made afresh on every draw; what it asks for and whether it is hidden are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asks, shelf.id, shelf.hidden, shelves, series]);
  return (
    <div className="manga-shelf-panel manga-shelf-preview">
      <p className="meta">{list.length === 0 ? 'Nothing in your library matches these now.' : `${inWords(list.length)} ${list.length === 1 ? 'matches' : 'match'} now.`}</p>
      <div className="manga-lib-grid">
        {list.slice(0, limit).map((s) => (
          <Tile key={s.id} series={s} onOpen={() => onOpen(s)} />
        ))}
      </div>
      {list.length > limit && (
        <button className="btn subtle manga-lib-more" onClick={() => setLimit(limit + MORE)}>
          Show more ({list.length - limit})
        </button>
      )}
    </div>
  );
}
