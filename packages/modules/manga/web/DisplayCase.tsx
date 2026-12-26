/**
 * Filling and arranging a display case: a shelf whose order is yours.
 *
 * Covers in the order they will stand, dragged into place, with a box that
 * finds more to put in. Used for one being made and for one that exists
 * (`Shelves.tsx`), which decide for themselves when the list is kept.
 *
 * **The covers stay where they are in the page while one is dragged**, and only
 * CSS `order` moves them. React moving the dragged element would take it out of
 * the document for an instant, which lets go of the pointer: with a finger on a
 * corner grip, the moves after that go nowhere.
 */
import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useReorder } from '@app/reorder';
import { Cover } from './Cover';
import type { SeriesSummary } from './manga-api';

/** How many of what was typed are offered at once. */
const OFFERED = 5;

export function DisplayCase({ ids, series, onChange, busy = false }: { ids: string[]; series: SeriesSummary[]; onChange: (next: string[]) => void; busy?: boolean }) {
  const [find, setFind] = useState('');
  const byId = useMemo(() => new Map(series.map((s) => [s.id, s])), [series]);
  // One no longer followed is left out of what is drawn, and so out of the next list written.
  const standing = useMemo(() => ids.filter((id) => byId.has(id)), [ids, byId]);
  const { order, dragging, item, grip } = useReorder(standing, onChange, busy);
  const place = new Map(order.map((id, i) => [id, i]));

  const words = find.trim().toLowerCase();
  const found = useMemo(() => {
    if (!words) return [];
    const inside = new Set(standing);
    return series.filter((s) => !inside.has(s.id) && [s.title, s.source?.title, ...(s.altTitles ?? [])].some((t) => t?.toLowerCase().includes(words)));
  }, [words, series, standing]);

  const nudge = (id: string, by: number) => {
    const from = standing.indexOf(id);
    const to = Math.max(0, Math.min(standing.length - 1, from + by));
    if (to === from) return;
    const next = [...standing];
    next.splice(to, 0, next.splice(from, 1)[0]!);
    onChange(next);
  };

  return (
    <div className="manga-case">
      <input type="search" className="manga-case-find" value={find} placeholder="Find a series to put in" aria-label="Find a series to put in" onChange={(e) => setFind(e.target.value)} />
      {words && (
        <div className="manga-case-found">
          {found.slice(0, OFFERED).map((s) => (
            <button key={s.id} className="manga-case-offer" disabled={busy} onClick={() => onChange([...standing, s.id])} aria-label={`Put ${s.title} in`}>
              <Cover path={s.coverPath} title={s.title} size={28} />
              <span className="truncate">{s.title}</span>
              <span aria-hidden="true">+</span>
            </button>
          ))}
          {found.length === 0 && <span className="meta">Nothing else in your library is called that.</span>}
          {found.length > OFFERED && <span className="meta">{found.length - OFFERED} more: type a little more of the name.</span>}
        </div>
      )}

      {standing.length > 0 && (
        <>
          {standing.length > 1 && <p className="meta">Drag a cover to move it, by its ⠿ on a phone.</p>}
          <div className="manga-case-grid">
            {standing.map((id) => {
              const s = byId.get(id)!;
              const handle = grip(id);
              return (
                <div
                  key={id}
                  ref={item(id)}
                  className={`manga-case-item${dragging === id ? ' dragging' : ''}`}
                  style={{ order: place.get(id) }}
                  title={s.title}
                  data-no-drag-scroll
                  // A mouse takes hold anywhere on the cover. A finger there scrolls the page, so it has the grip.
                  {...handle}
                  onPointerDown={(e: PointerEvent<HTMLElement>) => {
                    const on = e.target as Element;
                    if (on.closest('.manga-case-out')) return;
                    if (on.closest('.manga-case-grip') || (e.pointerType === 'mouse' && e.button === 0)) handle.onPointerDown(e);
                  }}
                  onClick={undefined}
                >
                  <Cover path={s.coverPath} title={s.title} fill />
                  <button
                    className="manga-case-grip"
                    aria-label={`Move ${s.title}, ${(place.get(id) ?? 0) + 1} of ${standing.length}. Arrow keys move it.`}
                    disabled={busy || standing.length < 2}
                    onKeyDown={(e: KeyboardEvent) => {
                      const by = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
                      if (!by) return;
                      e.preventDefault();
                      nudge(id, by);
                    }}
                  >
                    ⠿
                  </button>
                  <button className="manga-case-out" aria-label={`Take ${s.title} out`} title="Take it out" disabled={busy} onClick={() => onChange(standing.filter((x) => x !== id))}>
                    ✕
                  </button>
                  <span className="manga-case-title truncate">{s.title}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
