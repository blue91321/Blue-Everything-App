/**
 * A cover picture, fetched with the bearer token.
 *
 * Shared by the tab and the panel rather than written twice, because the object
 * URL lifecycle is the fiddly part and two copies means one of them leaks.
 *
 * It deliberately does **not** revoke on unmount, which is the opposite of what
 * the notes attachments do. Those create a URL per render of a note; this caches
 * one per series for the life of the page, so revoking when one row unmounts
 * would break every other row still showing the same series — and scrolling a
 * list would revoke and refetch endlessly. The cache is bounded by the size of
 * your library, which is the point at which this is worth revisiting.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { coverFor } from './manga-api';

/**
 * The cover's path asking for its own width (2026-11-28): the PC makes a copy
 * that size with a proper filter (`sizedCover`), because a 1,000px cover
 * shrunk by the browser into a 150px tile came out jagged. Only the two
 * routes that make one are asked; any other path is left as it is.
 */
export function sizedCoverPath(path: string, cssWidth: number, ratio: number): string {
  const w = Math.ceil(cssWidth * Math.max(1, ratio));
  if (!(w > 0)) return path;
  if (/^\/api\/manga\/[^/?]+\/cover$/.test(path)) return `${path}?w=${w}`;
  if (path.startsWith('/api/manga/thumb?')) return `${path}&w=${w}`;
  return path;
}

export function Cover({
  path,
  title,
  size = 48,
  fill = false,
}: {
  path: string | null;
  title: string;
  size?: number;
  /** As wide as its box, at a cover's proportions — the library grid, whose columns come from the width. */
  fill?: boolean;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLElement | null>(null);

  // A layout effect, so the placeholder's width is measured before anything is asked for: it is the tile's.
  useLayoutEffect(() => {
    let alive = true;
    setUrl(null);
    setFailed(false);
    // No path at all is a series MangaDex has no cover for — the placeholder is
    // the whole answer, and asking would be a guaranteed 404 per row.
    if (!path) return;
    const width = fill ? (box.current?.getBoundingClientRect().width ?? 0) : size;
    coverFor(sizedCoverPath(path, width, window.devicePixelRatio || 1)).then(
      (u) => alive && setUrl(u),
      () => alive && setFailed(true)
    );
    return () => {
      alive = false;
    };
  }, [path]);

  const style = fill ? undefined : ({ width: size, height: Math.round(size * 1.4) } as const);
  const kind = fill ? 'manga-cover fill' : 'manga-cover';

  // A placeholder rather than nothing, so a row is the same height whether or
  // not the picture arrived — a list that reflows as covers land is worse than
  // one that never had them.
  if (!url) {
    const none = failed || !path;
    return (
      <div ref={(el) => void (box.current = el)} className={`${kind} manga-cover-empty`} style={style} aria-hidden="true">
        {/*
          * On the library grid, a cover that is not coming shows the title in
          * full. A shelf of a few hundred series brought in from another app,
          * not yet linked to anything with pictures, is otherwise a wall of
          * identical grey — and the line underneath cuts a long title short.
          */}
        {none ? fill ? <span className="manga-cover-title">{title}</span> : '' : '…'}
      </div>
    );
  }

  return <img ref={(el) => void (box.current = el)} className={kind} style={style} src={url} alt={`Cover of ${title}`} />;
}
