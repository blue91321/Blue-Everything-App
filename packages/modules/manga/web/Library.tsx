/**
 * Your library as covers: what you follow, three across on a phone.
 *
 * It was a list of rows with four buttons each — Continue, Details, Other
 * sources, Remove — which answered every question at once and made the one you
 * came with, *what do I read next*, the hardest to see. A shelf of covers is how
 * every reading app on a phone draws this, and the reason is that you pick a
 * series by recognising it.
 *
 * Tapping a cover opens its chapter list, which already says where to pick up
 * and carries everything the row's buttons did behind its ⋯ — so nothing was
 * lost, it moved one tap in. A series with no source yet has no chapter list
 * to open, so it opens the comparison that finds one.
 *
 * ### What each tile says
 *
 * - **NEW** when the source has a chapter past the furthest you have read or are
 *   reading. Only once you have read *something*: before that every chapter is
 *   unread, and a badge on every cover says nothing.
 * - **The bar** is the newest chapter's number — red when there is one you
 *   have not read, in the accent otherwise, so the colour says the same thing
 *   as NEW from across the room.
 * - **Under it**, where you read it.
 * - **!** on the cover when the last check failed, with the reason on hover and
 *   to a screen reader — the number beside it is then older than it looks, and
 *   saying nothing about that is the failure this app is built against.
 *
 * ### Sorting, and what stays on top
 *
 * **Last read is the default**, with series that have new chapters held at the
 * top by a ticked "New chapters on top" in the same menu. That was one fixed
 * order ("new chapters first"); it is two choices now, because "what was I
 * reading" and "what has moved" are both reasons to open the shelf, and
 * unticking the box is how you get the first without the second.
 *
 * **Most to catch up on** sorts by how far the newest chapter is past where you
 * are — whole chapters between the two numbers. An estimate, since a source can
 * skip numbers or split them, and the badge says `12 NEW` from the same sum.
 *
 * ### Filters
 *
 * New chapters, **source not answering** (its last check or the last time its
 * chapters were opened failed), no source yet, and a tag. In the not-answering
 * view a cover opens the search for another source rather than a chapter list
 * that will only fail again, which is the reason to open that view.
 *
 * ### Home, first in the row of shelves
 *
 * **Home** is several shelves at once (`Home.tsx`), chosen like any one of them:
 * Home, Everything, then the shelves (2026-12-22; it was a tab of its own for a
 * day). Each shelf on it has its own sort, so only the title box is above it,
 * and typing there searches everything you follow until it is cleared.
 *
 * ### The Filter panel, and shelves that fill themselves (2026-12-22)
 *
 * **Filter** opens rows of rules (`RuleEditor.tsx`, meaning in `rules.ts`) that
 * narrow the grid as they are filled in, and **Save as a shelf** keeps them as a
 * shelf with no list of series: what is on it is worked out each time. Picking
 * such a shelf says what it asks for, with *Change its filters* beside it,
 * which shows the grid as the draft would have it before anything is saved.
 * The filters last until the app is closed, not beyond: coming back days later
 * to a library quietly narrowed reads as series gone missing.
 *
 * ### Sixty at a time
 *
 * A library brought in from another app is several hundred series, and every
 * tile fetches its cover the moment it mounts — nine hundred requests at once,
 * most of them through a Suwayomi that may still be starting. So the grid draws
 * sixty and adds sixty more as the end comes into view. The count above says
 * how many there are in all, and the filter searches all of them.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useButtonMenu } from '@app/ContextMenu';
import { Icon } from './Icons';
import type { SeriesSummary } from './manga-api';
import { Tile } from './Tile';
import { manga, type FindSourcesState } from './manga-api';
/*
 * The ordering lives in `shelf.ts` so the Dashboard card can use it without
 * importing this screen — see the note at the top of that file. Re-exported
 * because several other files already take these from here, and moving a file
 * should not mean editing every importer.
 */
import {
  FAV_FIRST_KEY,
  HOME,
  NEW_FIRST_KEY,
  REVERSE_KEY,
  SHOW_KEY,
  SORT_KEY,
  SORT_LABEL,
  THEN_KEY,
  hasNew,
  notAnswering,
  sorted,
  sourceHasNothing,
  sourceLabel,
  storedReverse,
  storedSort,
  storedThen,
  toCatchUp,
  type SortKey,
  type ThenKey,
} from './shelf';
import { completeRules, describeRules, isAway, matches, shelfMark, shelfShows, shelvesNamed, inCaseOrder, cleanRules, type RuleSet, type ShelfDef } from './rules';
import { activeCount, RuleEditor } from './RuleEditor';
export { hasNew, notAnswering, sourceHasNothing, sourceLabel, toCatchUp, type SortKey };

export type Show = 'all' | 'starred' | 'kept' | 'new' | 'broken' | 'empty' | 'unlinked';

const SHOW_LABEL: Record<Show, string> = {
  all: 'All',
  /*
   * Second, not last. The other three are fault-finding — what is behind, what
   * is broken, what has no source — and this is the one you would actually
   * leave on, so it sits next to All rather than at the end of a row of
   * problems.
   */
  starred: 'Favorites',
  /*
   * Kept on the PC, every chapter, by "Keep every chapter on the PC": the
   * series that are still here when their site is not. Shared by every copy on
   * the PC, so a friend's keeps show here too.
   */
  kept: 'Local collection',
  new: 'New chapters',
  broken: 'Source not answering',
  /*
   * Its own filter, because it is its own problem with its own fix. "Not
   * answering" means try again; this means the link is wrong — the series was
   * never on that source, or has been taken off it — and no amount of waiting
   * mends it.
   */
  empty: 'Source has nothing for it',
  unlinked: 'No source yet',
};

/** Divides by three, four, five, six and ten, so a page ends on a full row at every width. */
const PAGE = 60;



function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    // Private mode, or storage blocked: the default is a fine answer.
    return null;
  }
}

function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Kept for this visit only.
  }
}

const FILTERS_KEY = 'manga.library-filters';
const NO_FILTERS: RuleSet = { match: 'all', rules: [] };

/** The Filter panel's rules, kept while the app stays open, so another tab and back does not lose them. */
function storedFilters(): RuleSet {
  try {
    return cleanRules(JSON.parse(sessionStorage.getItem(FILTERS_KEY) ?? 'null')) ?? NO_FILTERS;
  } catch {
    return NO_FILTERS;
  }
}

function storedShow(): Show {
  const v = stored(SHOW_KEY);
  return v && v in SHOW_LABEL ? (v as Show) : 'all';
}

export function Library({
  series,
  onOpen,
  onDetails,
  onCompare,
  onRemove,
  filter,
  onFilter,
  libraries = [],
  onShelves,
  dynamicShelves = false,
  onChanged,
  onNewShelf,
  onArrange,
  shelf,
  onShelf,
  home,
}: {
  series: SeriesSummary[];
  onOpen: (s: SeriesSummary) => void;
  onDetails: (s: SeriesSummary) => void;
  onCompare: (s: SeriesSummary) => void;
  onRemove: (s: SeriesSummary) => void;
  /** The shelves, with counts. Empty on a server older than them. */
  libraries?: Array<ShelfDef & { count: number }>;
  /** Set the whole set of shelves for one series — a whole-list write. */
  onShelves?: (s: SeriesSummary, libraries: string[]) => void;
  /** Whether the server keeps shelves with rules. One older than them would save an empty shelf by hand instead. */
  dynamicShelves?: boolean;
  /** A shelf was made or changed: fetch the library again. */
  onChanged?: () => void;
  /** The + after the shelves: More → Shelves, where they are made. */
  onNewShelf?: () => void;
  /** Fill and arrange a display case, on the same screen. */
  onArrange?: (id: string) => void;
  /**
   * Which is being looked at: `HOME`, a shelf's id, or null for Everything.
   *
   * Held by the screen, so *See it all* on Home can open another and back can
   * return. Per device like the sort: which shelf you are on is a view of one
   * screen, not a fact about the library.
   */
  shelf: string | null;
  onShelf: (id: string | null) => void;
  /** What Home shows. */
  home: ReactNode;
  /** Held by the screen, so the Dashboard panel can hand a title in. */
  filter: string;
  onFilter: (text: string) => void;
}) {
  const [sort, setSort] = useState<SortKey>(storedSort);
  // What Rating falls back on, after the rated ones: the order chosen before it.
  const [then, setThen] = useState<ThenKey>(storedThen);
  const [newFirst, setNewFirst] = useState(() => stored(NEW_FIRST_KEY) !== '0');
  const [favFirst, setFavFirst] = useState(() => stored(FAV_FIRST_KEY) === '1');
  const [reverse, setReverse] = useState(storedReverse);
  const [chosenShow, setShow] = useState<Show>(storedShow);
  /*
   * On Home none of the narrowing below applies, since its controls are not
   * there: a title typed on it searches everything you follow, not what some
   * chip chosen last week on another shelf had left.
   */
  const onHome = shelf === HOME;
  const show = onHome ? 'all' : chosenShow;
  const [chosenFilters, setFilters] = useState<RuleSet>(storedFilters);
  const filters = onHome ? NO_FILTERS : chosenFilters;
  const [filtering, setFiltering] = useState(false);
  /** Changing what a shelf that fills itself asks for: which one, and the draft. */
  const [draft, setDraft] = useState<{ id: string; set: RuleSet } | null>(null);
  const changeFilters = (next: RuleSet) => {
    setFilters(next);
    try {
      sessionStorage.setItem(FILTERS_KEY, JSON.stringify(next));
    } catch {
      // Kept until this screen closes.
    }
  };
  const openShelf = (id: string | null) => {
    if (onHome && id !== HOME) {
      // The whole of it: a chip left by *See it all* on Home's Favorites would make Everything look like twelve series.
      setShow('all');
      keep(SHOW_KEY, 'all');
      setTag(null);
    }
    onShelf(id);
    setDraft(null);
    if (id === HOME) {
      // What was typed would stand in front of it.
      onFilter('');
      setFiltering(false);
    }
  };
  /*
   * The shelf being looked at. One since removed, here or on another device,
   * is everything rather than an empty library.
   */
  const current = libraries.find((l) => l.id === shelf) ?? null;
  const edit = (l: ShelfDef) => {
    openShelf(l.id);
    setFiltering(false);
    setDraft({ id: l.id, set: l.rules ?? NO_FILTERS });
  };
  // Not remembered: a tag is a question you are asking now, and coming back to
  // a shelf silently narrowed to "Isekai" would read as series gone missing.
  const [chosenTag, setTag] = useState<string | null>(null);
  const tag = onHome ? null : chosenTag;

  const sortMenu = useButtonMenu(() => [
    ...(Object.keys(SORT_LABEL) as SortKey[]).map((key) => ({
      label: `${key === sort ? '✓ ' : ' '}${SORT_LABEL[key]}${key === 'rating' ? `, then ${SORT_LABEL[sort === 'rating' ? then : sort].toLowerCase()}` : ''}`,
      onSelect: () => {
        if (key === 'rating' && sort !== 'rating') {
          setThen(sort);
          keep(THEN_KEY, sort);
        }
        setSort(key);
        keep(SORT_KEY, key);
      },
    })),
    {
      label: `${newFirst ? '☑' : '☐'} New chapters on top`,
      onSelect: () => {
        setNewFirst(!newFirst);
        keep(NEW_FIRST_KEY, newFirst ? '0' : '1');
      },
    },
    {
      label: `${favFirst ? '☑' : '☐'} Favorites on top`,
      onSelect: () => {
        setFavFirst(!favFirst);
        keep(FAV_FIRST_KEY, favFirst ? '0' : '1');
      },
    },
    {
      label: `${reverse ? '☑' : '☐'} Reverse the order`,
      onSelect: () => {
        setReverse(!reverse);
        keep(REVERSE_KEY, reverse ? '0' : '1');
      },
    },
  ]);

  const counts = useMemo(
    () => ({
      all: series.length,
      starred: series.filter((s) => s.favourite === true).length,
      kept: series.filter((s) => s.kept === true).length,
      new: series.filter(hasNew).length,
      broken: series.filter(notAnswering).length,
      empty: series.filter(sourceHasNothing).length,
      unlinked: series.filter((s) => !s.source).length,
    }),
    [series]
  );

  // Most common first, so the tags worth filtering by are at the top.
  const tags = useMemo(() => {
    const n = new Map<string, number>();
    for (const s of series) for (const t of s.tags ?? []) n.set(t, (n.get(t) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [series]);

  const { shown, away } = useMemo(() => {
    const now = Date.now();
    // The shelves as they would be with the draft, so it is seen before it is saved.
    const shelves: ShelfDef[] = draft ? libraries.map((l) => (l.id === draft.id ? { ...l, rules: draft.set } : l)) : libraries;
    const on = shelves.find((l) => l.id === current?.id) ?? null;
    // Set aside while a shelf's own filters are changed: two sets at once would hide what the draft holds.
    const extra = draft ? null : filters;
    const named = shelvesNamed(extra);
    let away = 0;
    const words = filter.trim().toLowerCase();
    const matching = series.filter(
      (s) =>
        (!words ||
          s.title.toLowerCase().includes(words) ||
          (s.source?.title.toLowerCase().includes(words) ?? false) ||
          (s.altTitles ?? []).some((t) => t.toLowerCase().includes(words))) &&
        /*
         * On a hidden shelf, so out of *Everything* — but still there when the
         * shelf itself is picked. Hidden wins over any visible shelf the same
         * series is also on: the two say opposite things and an unreliable hide
         * is worth nothing.
         */
        (on ? shelfShows(s, on, shelves, now) : !(isAway(s, shelves, now, named) && ++away)) &&
        matches(s, extra, shelves, now) &&
        (show === 'all' ||
          (show === 'starred' && s.favourite === true) ||
          (show === 'kept' && s.kept === true) ||
          (show === 'new' && hasNew(s)) ||
          (show === 'broken' && notAnswering(s)) ||
          (show === 'empty' && sourceHasNothing(s)) ||
          (show === 'unlinked' && !s.source)) &&
        (tag === null || (s.tags ?? []).includes(tag))
    );
    // A display case stands in the order it was put in, whatever the rest of the Library is sorted by.
    return { shown: on?.order ? inCaseOrder(matching, on.order) : sorted(matching, sort, newFirst, favFirst, then, reverse, now), away };
  }, [series, filter, sort, then, newFirst, favFirst, reverse, show, tag, current?.id, libraries, filters, draft]);

  // A shelf that fills itself takes nothing by hand, so a cover's menu does not offer it.
  const byHand = useMemo(() => libraries.filter((l) => !l.rules), [libraries]);
  const fresh = counts.new;
  /*
   * Is the grid showing less than everything?
   *
   * The shelf counts, and so does a hidden shelf while on *Everything* — the
   * count line read "891 series" with one of them deliberately kept out, which
   * is the stale-number-as-fact this app is against. It says "890 of 891" now,
   * and the line below says why.
   */
  const hiding = away > 0;
  const active = activeCount(filters);
  const narrowed = Boolean(filter.trim()) || show !== 'all' || tag !== null || current !== null || hiding || active > 0;

  // A new filter or order starts from the top again.
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [filter, sort, newFirst, favFirst, reverse, show, tag, shelf, filters, draft]);

  return (
    <div className="manga-library">
      <div className="manga-lib-controls">
        <input
          type="search"
          value={filter}
          placeholder="Title"
          aria-label="Filter your library by title"
          onChange={(e) => onFilter(e.target.value)}
        />
        {!onHome && (
          <>
            <button
              className={`btn manga-sort${active > 0 ? ' primary' : ''}`}
              aria-expanded={filtering}
              onClick={() => {
                setDraft(null);
                setFiltering(!filtering);
              }}
            >
              Filter{active > 0 ? ` (${active})` : ''}
            </button>
            <button
              className="btn manga-sort"
              onClick={sortMenu.open}
              aria-haspopup="menu"
              // Said on the count line too, for a phone, where nothing hovers.
              disabled={current?.order !== undefined}
              title={current?.order ? 'A display case keeps its own order' : `Sorted: ${SORT_LABEL[sort]}`}
            >
              <Icon.sort /> Sort
            </button>
          </>
        )}
      </div>
      {sortMenu.menu}

      {/*
        Its own row above the others, because it answers a different question.
        The filters below narrow *within* what you are looking at — what is
        behind, what is broken — while this chooses what you are looking at.
        The + says what it is for until there is a shelf beside it.
      */}
      <div className="manga-lib-filters manga-lib-shelves" role="group" aria-label="Shelf">
        <button className={`manga-lib-filter${onHome ? ' on' : ''}`} aria-pressed={onHome} onClick={() => openShelf(HOME)}>
          Home
        </button>
        <button
          className={`manga-lib-filter${current === null && !onHome ? ' on' : ''}`}
          aria-pressed={current === null && !onHome}
          onClick={() => openShelf(null)}
        >
          Everything
        </button>
        {libraries.map((l) => (
          <button
            key={l.id}
            className={`manga-lib-filter${shelf === l.id ? ' on' : ''}`}
            aria-pressed={shelf === l.id}
            onClick={() => openShelf(l.id)}
            title={l.rules ? `Fills itself. ${describeRules(l.rules, libraries)}` : l.order ? 'A display case, in its own order' : undefined}
          >
            {shelfMark(l)}
            {l.name}
            <span className="count">{l.count}</span>
          </button>
        ))}
        {onNewShelf && (
          <button className="manga-lib-filter manga-shelf-add" onClick={onNewShelf} aria-label="New shelf" title="Make a shelf">
            {libraries.length > 0 ? '+' : '+ New shelf'}
          </button>
        )}
      </div>

      {onHome && !filter.trim() ? (
        home
      ) : (
        <>
          {current?.rules && !draft && (
            <p className="meta manga-lib-rules">
              ✦ {describeRules(current.rules, libraries)}{' '}
              <button className="btn subtle" onClick={() => edit(current)}>
                Change its filters
              </button>
            </p>
          )}

          {current?.order && onArrange && (
            <p className="meta manga-lib-rules">
              ❖ A display case, in your own order.{' '}
              <button className="btn subtle" onClick={() => onArrange(current.id)}>
                Arrange it
              </button>
            </p>
          )}

          {/* Said in full while the panel is closed: a library narrowed by something out of sight reads as series gone missing. */}
          {active > 0 && !filtering && !draft && (
            <p className="meta manga-lib-rules">
              Filtered. {describeRules(filters, libraries)}{' '}
              <button className="btn subtle" onClick={() => changeFilters(NO_FILTERS)}>
                Clear
              </button>
            </p>
          )}

          {draft && current && (
            <ShelfFilters
              key={draft.id}
              name={current.name}
              set={draft.set}
              onChange={(set) => setDraft({ id: draft.id, set })}
              series={series}
              shelves={libraries}
              shelfId={draft.id}
              count={shown.length}
              onSave={async () => {
                await manga.libraries.update(draft.id, { rules: draft.set });
                onChanged?.();
              }}
              onClose={() => setDraft(null)}
            />
          )}

          {filtering && !draft && (
            <FilterPanel
              set={filters}
              onChange={changeFilters}
              series={series}
              shelves={libraries}
              count={shown.length}
              dynamicShelves={dynamicShelves}
              // What is narrowed outside the panel, which a shelf made from it would not carry.
              besides={[current ? `the ${current.name} shelf` : null, filter.trim() ? 'the title box' : null, show !== 'all' ? SHOW_LABEL[show] : null, tag].filter((x): x is string => x !== null)}
              onSaved={(id) => {
                changeFilters(NO_FILTERS);
                setFiltering(false);
                openShelf(id);
                onChanged?.();
              }}
              onClose={() => setFiltering(false)}
            />
          )}

          {!onHome && (
            <div className="manga-lib-filters" role="group" aria-label="Show">
              {(Object.keys(SHOW_LABEL) as Show[])
                // A filter with nothing in it is left off, except the one you are on.
                .filter((key) => key === 'all' || key === show || counts[key] > 0)
                .map((key) => (
                  <button
                    key={key}
                    className={`manga-lib-filter${show === key ? ' on' : ''}${key === 'broken' ? ' warn' : ''}`}
                    aria-pressed={show === key}
                    onClick={() => {
                      setShow(key);
                      keep(SHOW_KEY, key);
                    }}
                  >
                    {SHOW_LABEL[key]}
                    {key !== 'all' && <span className="count">{counts[key]}</span>}
                  </button>
                ))}
              {tags.length > 0 && (
                <select
                  className={`manga-lib-tag${tag ? ' on' : ''}`}
                  value={tag ?? ''}
                  aria-label="Filter by tag"
                  onChange={(e) => setTag(e.target.value || null)}
                >
                  <option value="">Any tag</option>
                  {tags.map(([name, n]) => (
                    <option key={name} value={name}>
                      {name} ({n})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <p className="meta manga-lib-count">
            {narrowed ? `${shown.length} of ${series.length}` : `${series.length} series`}
            {/*
              Named rather than left as a smaller number: a count that has quietly
              dropped is the thing somebody goes looking for a bug in.
            */}
            {hiding ? ` · ${away} put away` : ''}
            {fresh > 0 ? ` · ${fresh} with new chapters` : ''} ·{' '}
            {current?.order
              ? 'in its own order'
              : `${SORT_LABEL[sort].toLowerCase()}${reverse ? ', reversed' : ''}${newFirst ? ', new on top' : ''}${favFirst ? ', favorites on top' : ''}`}
          </p>
          {show === 'broken' && shown.length > 0 && (
            <p className="meta">
              When it was last asked — which for something you have not opened in a while may be a day or two
              ago. A failed check is retried within the hour, and a series whose source has failed for two days is
              switched to another source that has it, unless that is off (More). Tap one to find it on another source
              now.
            </p>
          )}
          {show === 'empty' && shown.length > 0 && (
            <p className="meta">
              The source no longer has these: the site has taken the page down (a 404), or it answers with no
              chapters, which is usually the same thing or the wrong entry linked. Asked again once a day in case
              it comes back. Tap one to find it on another source, or switch them all below.
            </p>
          )}

          {shown.length === 0 && narrowed && (
            <p className="empty">
              Nothing in your library matches
              {filter.trim() ? ` “${filter.trim()}”` : ''}
              {show !== 'all' ? ` in ${SHOW_LABEL[show].toLowerCase()}` : ''}
              {tag ? ` tagged ${tag}` : ''}
              {active > 0 && !draft ? ' with the filters you have set' : ''}
              {current ? ` on ${current.name}` : ''}.
            </p>
          )}

          {show === 'unlinked' && counts.unlinked > 0 && <FindSources mode="unlinked" />}
          {show === 'empty' && counts.empty > 0 && <FindSources mode="gone" />}

          <div className="manga-lib-grid">
            {shown.slice(0, limit).map((s) => (
              <Tile
                key={s.id}
                series={s}
                onOpen={() => (show === 'broken' || show === 'empty' ? onCompare(s) : onOpen(s))}
                onDetails={() => onDetails(s)}
                onCompare={() => onCompare(s)}
                onRemove={() => onRemove(s)}
                libraries={byHand}
                onShelves={onShelves && ((ids) => onShelves(s, ids))}
              />
            ))}
          </div>
          {shown.length > limit && (
            // Keyed on the limit so it is observed afresh each time: an observer
            // reports crossings, and one still in view after a page lands would
            // otherwise never say so again.
            <ShowMore key={limit} left={shown.length - limit} onMore={() => setLimit((n) => n + PAGE)} />
          )}
        </>
      )}
    </div>
  );
}

/** The Filter panel: the rules narrowing the library now, and saving them as a shelf. */
function FilterPanel({
  set,
  onChange,
  series,
  shelves,
  count,
  dynamicShelves,
  besides,
  onSaved,
  onClose,
}: {
  set: RuleSet;
  onChange: (next: RuleSet) => void;
  series: SeriesSummary[];
  shelves: ShelfDef[];
  count: number;
  dynamicShelves: boolean;
  besides: string[];
  onSaved: (shelfId: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const ready = completeRules(set).length > 0;
  return (
    <div className="card manga-lib-panel">
      <div className="row between">
        <span className="title">Filters</span>
        <span className="row">
          {set.rules.length > 0 && (
            <button className="btn subtle" onClick={() => onChange(NO_FILTERS)}>
              Clear
            </button>
          )}
          <button className="btn subtle" onClick={onClose}>
            Done
          </button>
        </span>
      </div>
      <RuleEditor set={set} onChange={onChange} series={series} shelves={shelves} />
      {ready && (
        <>
          <form
            className="row manga-lib-save"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || busy) return;
              setBusy(true);
              setProblem('');
              manga.libraries.create(name.trim(), { rules: set }).then(
                (made) => onSaved(made.id),
                (error: unknown) => {
                  setBusy(false);
                  setProblem(error instanceof Error ? error.message : 'that did not save');
                }
              );
            }}
          >
            <input className="grow" value={name} maxLength={60} placeholder="Name a shelf for these" aria-label="Name a shelf for these filters" disabled={!dynamicShelves} onChange={(e) => setName(e.target.value)} />
            <button className="btn" type="submit" disabled={!dynamicShelves || busy || !name.trim()}>
              Save as a shelf
            </button>
          </form>
          <p className="meta">
            {!dynamicShelves
              ? 'Saving these as a shelf needs the app restarted on the PC first: it is still running the version before them.'
              : `${count} ${count === 1 ? 'series matches' : 'series match'} now. A shelf made from these keeps itself up to date: series join and leave as they come to match.`}
            {dynamicShelves && besides.length > 0 ? ` It takes only the filters in this box, not ${besides.join(' or ')}.` : ''}
          </p>
          <button className="btn primary manga-lib-show" onClick={onClose}>
            Show {count === 1 ? 'it' : `these ${count}`}
          </button>
        </>
      )}
      {problem && <p className="meta urgent">{problem}</p>}
    </div>
  );
}

/** Changing what a shelf that fills itself asks for. The grid under it shows the draft, and nothing is kept until Save. */
function ShelfFilters({
  name,
  set,
  onChange,
  series,
  shelves,
  shelfId,
  count,
  onSave,
  onClose,
}: {
  name: string;
  set: RuleSet;
  onChange: (next: RuleSet) => void;
  series: SeriesSummary[];
  shelves: ShelfDef[];
  shelfId: string;
  count: number;
  onSave: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const ready = completeRules(set).length > 0;
  return (
    <div className="card manga-lib-panel">
      <div className="title">What goes on {name}</div>
      <RuleEditor set={set} onChange={onChange} series={series} shelves={shelves} shelfId={shelfId} />
      <div className="row manga-lib-save">
        <button
          className="btn primary"
          disabled={busy || !ready}
          onClick={() => {
            setBusy(true);
            setProblem('');
            onSave().then(onClose, (error: unknown) => {
              setBusy(false);
              setProblem(error instanceof Error ? error.message : 'that did not save');
            });
          }}
        >
          Save
        </button>
        <button className="btn subtle" onClick={onClose}>
          Cancel
        </button>
        <span className="meta">{ready ? `${count} below` : 'Choose at least one filter for it.'}</span>
      </div>
      {problem && <p className="meta urgent">{problem}</p>}
    </div>
  );
}

/**
 * The end of the grid, which asks for more when it comes near the screen and
 * is a button for when it does not — an observer measures nothing in a window
 * that is not being drawn, the same list `requestAnimationFrame` is on.
 */
function ShowMore({ left, onMore }: { left: number; onMore: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && onMore(), {
      rootMargin: '600px 0px',
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [onMore]);
  return (
    <button ref={ref} className="btn subtle manga-lib-more" onClick={onMore}>
      Show more ({left.toLocaleString()})
    </button>
  );
}

/**
 * Find sources for everything under "No source yet": a search per series by
 * its title, linked only on an exact match (`find-sources.ts`). It runs in the
 * background, so this asks how it is going every few seconds while it runs,
 * and the library fills in as it links.
 */
function FindSources({ mode }: { mode: 'unlinked' | 'gone' }) {
  const [state, setState] = useState<FindSourcesState | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      manga.findSources.get().then(
        (s) => {
          if (stop) return;
          setState(s);
          if (s.running) timer = setTimeout(ask, 3000);
        },
        () => {}
      );
    void ask();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [state?.running]);

  const start = async () => {
    setProblem('');
    try {
      setState(await manga.findSources.start(mode));
    } catch (error) {
      setProblem((error as Error).message);
    }
  };

  const s = state;
  const switching = mode === 'gone';
  // The server runs one search at a time; one of the other kind going is said, and this waits.
  const mine = !s?.mode || s.mode === mode;
  const busyElsewhere = Boolean(s?.running && !mine);
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="row between" style={{ alignItems: 'center', gap: 8 }}>
        <div className="grow">
          <div className="title">{switching ? 'Switch these to another source' : 'Find sources for these'}</div>
          <div className="meta">
            {s?.running && mine
              ? `Searching: ${s.done} of ${s.total} done, ${s.linked} ${switching ? 'switched' : 'linked'} so far.`
              : busyElsewhere
                ? `Already ${s!.mode === 'gone' ? 'switching sources' : 'finding sources'} for other series; this can start when that finishes.`
                : switching
                  ? 'These sources have taken the series down, or never had chapters for it. This searches your other sources for each by its title and switches it where the title is exactly the same and the new source really has chapters, preferring one that reaches as far as you have read. Your read chapters and your place carry over. About fifteen seconds a series, in the background.'
                  : 'Searches your sources for each by its title, and links one only where the title is exactly the same. Roughly ten seconds a series, in the background: you can carry on reading.'}
          </div>
        </div>
        <button className="btn primary" disabled={!s || s.running} onClick={() => void start()}>
          {s?.running && mine ? 'Searching…' : switching ? 'Switch sources' : 'Find sources'}
        </button>
      </div>
      {s?.running && mine && <progress max={s.total || 1} value={s.done} style={{ width: '100%', marginTop: 8 }} />}
      {s && !s.running && s.finishedAt && mine && (
        <p className="meta" style={{ marginTop: 8 }}>
          {switching ? (
            <>
              Last run: {s.linked} switched, {s.notFound} with no other source that has them under the same name
              {s.failed ? `, ${s.failed} the sources would not answer for` : ''}. {s.gone ?? 0} still need one; a cover here opens the search to choose by hand.
            </>
          ) : (
            <>
              Last run: {s.linked} linked, {s.notFound} not found under the same name
              {s.failed ? `, ${s.failed} the sources would not answer for` : ''}. {s.unlinked} still have no source; a cover here opens the search to find one by hand.
            </>
          )}
        </p>
      )}
      {s && s.recent.length > 0 && mine && <p className="meta">{switching ? 'Switched' : 'Linked'}: {s.recent.join(', ')}</p>}
      {(problem || s?.problem) && <p className="banner">{problem || s?.problem}</p>}
    </div>
  );
}
