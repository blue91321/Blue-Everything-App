/**
 * The Library's Home: several shelves on one screen, laid out like Steam's
 * library home (2026-12-22, asked for in place of anything more on display
 * cases). It is the first in the Library's row of shelves, before Everything.
 * What goes on it and in what order is worked out in `home-rows.ts`.
 *
 * Each row goes sideways, or down the page as a grid, and folds away. The list
 * of rows is the server's, so every device has the same Home; what is folded is
 * this one's.
 *
 * **Covers are drawn as they come near.** Each one fetches its picture, and a
 * Home of ten shelves is easily two hundred: a row waits until it is close to
 * the screen, and a sideways one draws a few more than fit and the next few as
 * it is pushed along.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useButtonMenu } from '@app/ContextMenu';
import { useReorder } from '@app/reorder';
import { Cover } from './Cover';
import { byWhen, cleanHome, defaultHome, heading, homeChoices, homeName, newRow, noteOf, onHome, shelfOf, whenOf, ago, type HomeRow, type HomeShow, type HomeSort } from './home-rows';
import { manga, type Library, type SeriesSummary } from './manga-api';
import type { ShelfDef } from './rules';
import { SORT_LABEL, toCatchUp, type SortKey } from './shelf';
import { Tile } from './Tile';

/** Drawn at first in a row that goes sideways, and added each time its end comes near. */
const STRIP = 12;
/** The most a sideways row draws; past it, its last tile opens the rest in the Library. */
const STRIP_MOST = 60;
/** A grid's covers before its button is pressed: full rows at 3, 4, 6 and 8 across. */
const GRID = 24;
const GRID_MORE = 72;

const FOLDED_KEY = 'manga.home-folded';
function storedFolded(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface Acts {
  /** `carryOn` goes straight back into the reader. */
  onOpen: (s: SeriesSummary, carryOn: boolean) => void;
  onDetails: (s: SeriesSummary) => void;
  onCompare: (s: SeriesSummary) => void;
  onRemove: (s: SeriesSummary) => void;
  onShelves: (s: SeriesSummary, ids: string[]) => void;
  /** All of a row, on the screen that has it: a shelf on the Library, what you read on History. */
  onSeeAll: (show: HomeShow) => void;
}

export function Home({ data, onChanged, onNewShelf, ...acts }: Acts & { data: Library; onChanged: () => void; onNewShelf: () => void }) {
  const shelves = useMemo(() => data.libraries ?? [], [data.libraries]);
  /** One older than Home keeps no list of rows, so there is nothing to change yet. */
  const old = data.home === undefined;
  /*
   * What was just changed, shown until the library comes back with it. One
   * write at a time with only the newest waiting, as a display case's are.
   */
  const [mine, setMine] = useState<HomeRow[] | null>(null);
  const [problem, setProblem] = useState('');
  const waiting = useRef<HomeRow[] | null>(null);
  const writing = useRef(false);
  const kept = JSON.stringify(data.home ?? null);
  useEffect(() => {
    if (!writing.current) setMine(null);
  }, [kept]);
  const changed = mine ?? cleanHome(data.home, shelves);
  const rows = changed ?? defaultHome(shelves);

  const save = async (next: HomeRow[]) => {
    setMine(next);
    setProblem('');
    waiting.current = next;
    if (writing.current) return;
    writing.current = true;
    try {
      while (waiting.current) {
        const now: HomeRow[] = waiting.current;
        waiting.current = null;
        await manga.setHome(now);
      }
    } catch (error) {
      // Back to what the PC has, rather than an arrangement nothing kept.
      waiting.current = null;
      setMine(null);
      setProblem(error instanceof Error ? error.message : 'that did not save');
    }
    writing.current = false;
    onChanged();
  };
  const change = (show: HomeShow, how: Partial<HomeRow>) => void save(rows.map((r) => (r.show === show ? { ...r, ...how } : r)));

  const [folded, setFolded] = useState(storedFolded);
  const fold = (show: HomeShow) => {
    const next = folded.includes(show) ? folded.filter((x) => x !== show) : [...folded, show];
    setFolded(next);
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify(next));
    } catch {
      // Until this screen closes.
    }
  };

  const [arranging, setArranging] = useState(false);

  const now = Date.now();
  const lists = useMemo(() => {
    const at = Date.now();
    return new Map(rows.map((r) => [r.show, onHome(r, data.series, shelves, at)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.series, shelves, JSON.stringify(rows)]);
  // A Home nobody has arranged leaves out what has nothing on it; one arranged says so instead.
  const drawn = changed ? rows : rows.filter((r) => lists.get(r.show)!.length > 0);

  return (
    <div className="manga-home">
      <div className="manga-home-top">
        <button className="btn subtle" aria-expanded={arranging} onClick={() => setArranging(!arranging)}>
          {arranging ? 'Done' : '+ Add or arrange shelves'}
        </button>
      </div>
      {/* Above the rows and not only in Arrange: a grayed-out Sort by or ⋯ said nothing about why. */}
      {old && (
        <p className="banner">
          Sorting and arranging Home need Blue Everything restarted on the PC: it is still running the version from before Home.
        </p>
      )}
      {arranging && (
        <Arrange rows={rows} shelves={shelves} old={old} onChange={(next) => void save(next)} onNewShelf={onNewShelf} />
      )}
      {problem && <p className="banner">That did not save: {problem}</p>}
      {drawn.length === 0 && !arranging && (
        <p className="empty">
          {changed ? 'Nothing is on Home.' : 'Everything you follow is on a hidden shelf.'}{' '}
          <button className="btn subtle" onClick={() => setArranging(true)}>
            Add a shelf
          </button>
        </p>
      )}
      {drawn.map((row, i) => (
        <Row
          key={row.show}
          row={row}
          list={lists.get(row.show)!}
          shelves={shelves}
          now={now}
          folded={folded.includes(row.show)}
          onFold={() => fold(row.show)}
          onChange={old ? undefined : (how) => change(row.show, how)}
          onMove={
            old
              ? undefined
              : (by) => {
                  // Past the next one on screen, which on a Home not arranged yet may not be the next in the list.
                  const to = drawn[i + by];
                  if (!to) return;
                  const next = rows.filter((r) => r !== row);
                  next.splice(next.indexOf(to) + (by > 0 ? 1 : 0), 0, row);
                  void save(next);
                }
          }
          first={i === 0}
          last={i === drawn.length - 1}
          onOff={old ? undefined : () => void save(rows.filter((r) => r !== row))}
          {...acts}
        />
      ))}
    </div>
  );
}

/** Which rows are on Home and in what order: names only, so a long Home is arranged without scrolling past its covers. */
function Arrange({ rows, shelves, old, onChange, onNewShelf }: { rows: HomeRow[]; shelves: ShelfDef[]; old: boolean; onChange: (rows: HomeRow[]) => void; onNewShelf: () => void }) {
  const ids = rows.map((r) => r.show);
  const { order, dragging, item, grip, move } = useReorder(
    ids,
    (next) => onChange(next.map((id) => rows.find((r) => r.show === id)).filter((r): r is HomeRow => r !== undefined)),
    old
  );
  const off = homeChoices(shelves).filter((show) => !ids.includes(show));
  return (
    <div className="card manga-home-arrange">
      <div className="title">Shelves on Home</div>
      {rows.length === 0 && <p className="meta">None. Add one below.</p>}
      {order.map((id) => {
        const show = id as HomeShow;
        const name = homeName(show, shelves);
        return (
          <div key={id} ref={item(id)} className={`manga-home-line${dragging === id ? ' dragging' : ''}`}>
            <button
              className="manga-home-grip"
              aria-label={`Move ${name}. Drag it, or use the up and down arrow keys.`}
              data-no-drag-scroll
              disabled={old}
              {...grip(id)}
              onKeyDown={(e) => {
                const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                if (!by) return;
                e.preventDefault();
                move(ids.indexOf(show), by);
              }}
            >
              ⠿
            </button>
            <span className="grow truncate">{name}</span>
            <button className="btn subtle" disabled={old} aria-label={`Take ${name} off Home`} onClick={() => onChange(rows.filter((r) => r.show !== show))}>
              ✕
            </button>
          </div>
        );
      })}
      <div className="manga-lib-filters" role="group" aria-label="Add to Home">
        {off.map((show) => (
          <button key={show} className="manga-lib-filter" disabled={old} onClick={() => onChange([...rows, newRow(show, shelves)])}>
            + {homeName(show, shelves)}
          </button>
        ))}
        <button className="manga-lib-filter" onClick={onNewShelf}>
          Make a new shelf…
        </button>
      </div>
    </div>
  );
}

function Row({
  row,
  list,
  shelves,
  now,
  folded,
  first,
  last,
  onFold,
  onChange,
  onMove,
  onOff,
  onSeeAll,
  ...acts
}: Acts & {
  row: HomeRow;
  list: SeriesSummary[];
  shelves: ShelfDef[];
  now: number;
  folded: boolean;
  first: boolean;
  last: boolean;
  onFold: () => void;
  onChange?: (how: Partial<HomeRow>) => void;
  onMove?: (by: -1 | 1) => void;
  onOff?: () => void;
}) {
  const name = homeName(row.show, shelves);
  const box = useRef<HTMLElement>(null);
  const near = useNear(box, !folded);
  const strip = useRef<HTMLDivElement>(null);
  /** Whether there is more to either side, for the arrows. */
  const [ends, setEnds] = useState({ left: false, right: false });
  const menu = useButtonMenu(() => [
    { label: row.show === 'recent' ? 'See it all in History' : 'See it all in the Library', onSelect: () => onSeeAll(row.show) },
    { label: row.grid ? 'Show in one row' : 'Show as a grid', onSelect: () => onChange?.({ grid: !row.grid }), disabled: !onChange },
    { label: 'Move up', onSelect: () => onMove?.(-1), disabled: !onMove || first },
    { label: 'Move down', onSelect: () => onMove?.(1), disabled: !onMove || last },
    { label: 'Take off Home', onSelect: () => onOff?.(), disabled: !onOff },
  ]);
  const push = (by: -1 | 1) => {
    const el = strip.current;
    if (el) el.scrollBy({ left: by * Math.max(160, el.clientWidth * 0.85), behavior: 'smooth' });
  };
  const open = !folded;

  return (
    <section ref={box} className="manga-home-row" aria-label={name}>
      <div className="manga-home-head">
        <button className="manga-home-name" aria-expanded={open} onClick={onFold}>
          <span className="truncate">{name}</span>
          <span className="count">{list.length.toLocaleString()}</span>
          <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        </button>
        {open && !byWhen(row.show) && list.length > 1 && (
          <label className="manga-home-sort">
            <span>Sort by</span>
            <select value={row.sort} disabled={!onChange} aria-label={`Sort ${name} by`} onChange={(e) => onChange?.({ sort: e.target.value as HomeSort })}>
              {shelfOf(row.show, shelves)?.order && <option value="own">Your own order</option>}
              {(Object.keys(SORT_LABEL) as SortKey[]).map((key) => (
                <option key={key} value={key}>
                  {SORT_LABEL[key]}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="manga-home-rule" />
        {open && !row.grid && (ends.left || ends.right) && (
          <span className="manga-home-arrows">
            <button aria-label={`Back along ${name}`} disabled={!ends.left} onClick={() => push(-1)}>
              ‹
            </button>
            <button aria-label={`Further along ${name}`} disabled={!ends.right} onClick={() => push(1)}>
              ›
            </button>
          </span>
        )}
        <button className="manga-home-more" aria-haspopup="menu" aria-label={`More for ${name}`} onClick={menu.open}>
          ⋯
        </button>
        {menu.menu}
      </div>
      {open &&
        (list.length === 0 ? (
          <p className="meta">{NOTHING[row.show] ?? 'Nothing is on this shelf right now.'}</p>
        ) : !near ? (
          <div className="manga-home-wait" aria-hidden="true" />
        ) : row.grid ? (
          <Grid row={row} list={list} shelves={shelves} now={now} {...acts} />
        ) : (
          <Strip key={row.sort} box={strip} row={row} list={list} shelves={shelves} now={now} onEnds={setEnds} onSeeAll={onSeeAll} {...acts} />
        ))}
    </section>
  );
}

const NOTHING: Partial<Record<HomeShow, string>> = {
  new: 'Nothing new to read. You are caught up.',
  recent: 'Nothing read yet.',
  favourites: 'Nothing starred yet: open a series and choose Add to favorites.',
};

type Covers = Omit<Acts, 'onSeeAll'> & { row: HomeRow; list: SeriesSummary[]; shelves: ShelfDef[]; now: number };

function HomeTile({ row, series: s, shelves, now, onOpen, onDetails, onCompare, onRemove, onShelves }: Omit<Covers, 'list'> & { series: SeriesSummary }) {
  return (
    <Tile
      series={s}
      note={noteOf(row, s, now)}
      onOpen={() => onOpen(s, false)}
      onDetails={() => onDetails(s)}
      onCompare={() => onCompare(s)}
      onRemove={() => onRemove(s)}
      libraries={shelves.filter((l) => !l.rules)}
      onShelves={(ids) => onShelves(s, ids)}
    />
  );
}

function Grid({ list, ...rest }: Covers) {
  const [limit, setLimit] = useState(GRID);
  return (
    <>
      <div className="manga-lib-grid">
        {list.slice(0, limit).map((s) => (
          <HomeTile key={s.id} series={s} {...rest} />
        ))}
      </div>
      {/* A button and never by itself, as the Library's does: rows under a grid that kept growing could not be reached. */}
      {list.length > limit && (
        <button className="btn subtle manga-lib-more" onClick={() => setLimit(limit + GRID_MORE)}>
          Show more ({(list.length - limit).toLocaleString()})
        </button>
      )}
    </>
  );
}

function Strip({ box, list, onEnds, onSeeAll, ...rest }: Covers & { box: React.RefObject<HTMLDivElement | null>; onEnds: (ends: { left: boolean; right: boolean }) => void; onSeeAll: Acts['onSeeAll'] }) {
  const { row, now } = rest;
  const [limit, setLimit] = useState(STRIP);
  const most = Math.min(list.length, STRIP_MOST);
  const said = useRef('');
  const look = () => {
    const el = box.current;
    if (!el || el.clientWidth === 0) return;
    const right = el.scrollWidth - el.clientWidth - el.scrollLeft;
    if (right < el.clientWidth && limit < most) setLimit(Math.min(most, limit + STRIP));
    const ends = { left: el.scrollLeft > 2, right: right > 2 };
    if (JSON.stringify(ends) === said.current) return;
    said.current = JSON.stringify(ends);
    onEnds(ends);
  };
  useEffect(() => {
    look();
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limit, most]);

  const when = byWhen(row.show);
  let under = '';
  return (
    <div ref={box} className="manga-home-strip" onScroll={look} data-drag-across>
      {list.slice(0, limit).map((s, i) => {
        const at = when ? whenOf(row.show, s) : null;
        const said = when ? heading(at, now) : '';
        const starts = said !== under;
        under = said;
        const lead = row.show === 'recent' && i === 0;
        return (
          <div key={s.id} className={lead ? 'manga-home-strip-item lead' : 'manga-home-strip-item'}>
            {when && <span className="manga-home-strip-when">{starts ? said : ''}</span>}
            {lead ? <Lead series={s} now={now} onOpen={rest.onOpen} /> : <HomeTile series={s} {...rest} />}
          </div>
        );
      })}
      {limit >= most && list.length > most && (
        <div className="manga-home-strip-item">
          {when && <span className="manga-home-strip-when" />}
          <button className="manga-home-strip-all" onClick={() => onSeeAll(row.show)}>
            See all {list.length.toLocaleString()}
          </button>
        </div>
      )}
    </div>
  );
}

/** What you read last, wider than the rest, with the way straight back into it. */
function Lead({ series: s, now, onOpen }: { series: SeriesSummary; now: number; onOpen: Acts['onOpen'] }) {
  const reached = s.position?.chapter ?? s.readUpTo;
  const left = toCatchUp(s);
  return (
    <div className="manga-home-lead">
      <button className="manga-home-lead-cover" aria-label={`${s.title}, its chapters`} onClick={() => onOpen(s, false)}>
        <Cover path={s.coverPath} title={s.title} fill />
      </button>
      <div className="manga-home-lead-text">
        <span className="title">{s.title}</span>
        {typeof reached === 'number' && <span className="meta">Chapter {reached}</span>}
        {typeof s.lastReadAt === 'number' && <span className="meta">Read {ago(s.lastReadAt, now).toLowerCase()}</span>}
        <span className="meta">{left > 0 ? `${left} to read` : 'Caught up'}</span>
        {s.source && (
          <button className="btn primary" onClick={() => onOpen(s, true)}>
            Continue
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Whether a row is on the screen or close under it, and from then on. Measured
 * on scrolling rather than by an observer, which says nothing in a window that
 * is not being drawn.
 */
function useNear(ref: React.RefObject<HTMLElement | null>, wanted: boolean): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !wanted) return;
    const look = () => {
      const box = ref.current?.getBoundingClientRect();
      // No height is a screen that is hidden, where everything measures as at the top.
      if (box && box.height > 0 && box.top < window.innerHeight + 600) setNear(true);
    };
    look();
    window.addEventListener('scroll', look, { passive: true });
    window.addEventListener('resize', look);
    return () => {
      window.removeEventListener('scroll', look);
      window.removeEventListener('resize', look);
    };
  });
  return near;
}
