/**
 * Pictures of windows (2026-12-16): the arithmetic of them, on plain arrays of
 * pixels. The agent takes them and shows them (`agent/pictures.ts`); this says
 * what differs between two, and whether one was taken too soon. No imports, so
 * `blueprints-check` can assert it with pictures a few pixels wide, and the
 * desktop download can carry it.
 *
 * A pixel is one 32-bit number, blue in the low byte and alpha in the high one,
 * the way Windows hands them over. In a picture of what differs, 0 is a pixel
 * nothing differed at, and every other one is opaque.
 */

/** A part of a window, in its own pixels. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How much to leave out from each side, in percent. */
export interface Trim {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const OPAQUE = 0xff000000;

/**
 * How far a colour must move, in any of red, green and blue, to count. Games
 * shimmer by a few levels while nothing is happening.
 */
export const TOLERANCE = 24;

const differ = (a: number, b: number): boolean =>
  a !== b &&
  (Math.abs((a & 255) - (b & 255)) > TOLERANCE ||
    Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255)) > TOLERANCE ||
    Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255)) > TOLERANCE);

/** The window less what is left out of it. At least a pixel each way. */
export function areaOf(width: number, height: number, trim: Trim): Area {
  const part = (percent: number, of: number) => Math.round((Math.min(95, Math.max(0, percent || 0)) / 100) * of);
  const x = Math.min(width - 1, part(trim.left, width));
  const y = Math.min(height - 1, part(trim.top, height));
  return {
    x,
    y,
    width: Math.max(1, width - x - part(trim.right, width)),
    height: Math.max(1, height - y - part(trim.bottom, height)),
  };
}

/** How many pixels of `a` differ from `b`. */
export function countDifferent(a: Uint32Array, b: Uint32Array): number {
  let count = 0;
  for (let i = 0; i < a.length; i++) if (differ(a[i]!, b[i]!)) count += 1;
  return count;
}

/**
 * Put every pixel of `a` that differs from `b` into `into`, over what is there.
 * Where they are the same, `into` is left as it is: that is what lets one
 * picture gather what several differed by, one after another. Returns how many
 * differed.
 */
export function addDifferent(into: Uint32Array, a: Uint32Array, b: Uint32Array): number {
  let count = 0;
  for (let i = 0; i < a.length; i++) {
    if (!differ(a[i]!, b[i]!)) continue;
    into[i] = (a[i]! | OPAQUE) >>> 0;
    count += 1;
  }
  return count;
}

/** Take out of `into` what is no different from `b` after all, `b` having been taken again. */
export function takeOutSame(into: Uint32Array, b: Uint32Array): void {
  for (let i = 0; i < into.length; i++) if (into[i] && !differ(into[i]!, b[i]!)) into[i] = 0;
}

/** One picture laid over another, solid: for showing what differs on something. */
export function laidOver(top: Uint32Array, under: Uint32Array): Uint32Array {
  const out = new Uint32Array(under.length);
  for (let i = 0; i < out.length; i++) out[i] = top[i] || (under[i]! | OPAQUE) >>> 0;
  return out;
}

/** With nothing see-through: a window hands over whatever alpha it likes. */
export const solid = (pixels: Uint32Array): Uint32Array => pixels.map((p) => (p | OPAQUE) >>> 0);

/** Smaller, each pixel the average of those it stands for, so small things stay readable. Never larger. */
export function shrink(pixels: Uint32Array, width: number, height: number, toWidth: number): { pixels: Uint32Array; width: number; height: number } {
  const w = Math.max(1, Math.min(width, Math.round(toWidth)));
  if (w === width) return { pixels, width, height };
  const h = Math.max(1, Math.round((height * w) / width));
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w));
      let b = 0;
      let g = 0;
      let r = 0;
      let a = 0;
      for (let sy = y0; sy < y1; sy++)
        for (let sx = x0; sx < x1; sx++) {
          const p = pixels[sy * width + sx]!;
          b += p & 255;
          g += (p >>> 8) & 255;
          r += (p >>> 16) & 255;
          a += p >>> 24;
        }
      // Averaged with their see-through neighbours, which are 0 all through: what
      // Windows wants of a picture with holes in it, each colour times its alpha.
      const n = (y1 - y0) * (x1 - x0);
      out[y * w + x] = ((Math.round(a / n) << 24) | (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n)) >>> 0;
    }
  }
  return { pixels: out, width: w, height: h };
}

/*
 * ==== A box to move and resize ====
 */

/** Where a box sits over its window, each a share of that window, so it keeps its place when the window is another size. May be outside it. */
export interface Place {
  x: number;
  y: number;
  width: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a press on the box takes hold of: all of it, or the sides named. */
export type Grip = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** Down the left side, a quarter of the way: clear of what games put in the corners. */
export const FIRST_PLACE: Place = { x: 0.01, y: 0.25, width: 0.3 };

/** A place from somewhere else, or null for anything that is not one. */
export function placeOf(raw: unknown): Place | null {
  const { x, y, width } = (raw ?? {}) as Record<string, unknown>;
  if (![x, y, width].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const within = (n: unknown, low: number, high: number) => Math.min(high, Math.max(low, n as number));
  return { x: within(x, -20, 20), y: within(y, -20, 20), width: within(width, 0.01, 1) };
}

interface PictureBox {
  type: string;
  fields: Record<string, string | number>;
}

/**
 * The "Take a picture" or "Write a picture" a picture comes from: its own, or for one of what
 * differs, the one it was compared from. Null when no box here makes it.
 */
export function takenBy<T extends PictureBox>(nodes: T[], name: string): T | null {
  const named = (raw: unknown) => String(raw ?? '').trim().toLowerCase();
  const seen = new Set<string>();
  for (let next = named(name); next && !seen.has(next); ) {
    seen.add(next);
    const take = nodes.find((n) => (n.type === 'picture-take' || n.type === 'picture-write') && named(n.fields.name) === next);
    if (take) return take;
    next = named(nodes.find((n) => n.type === 'picture-keep' && named(n.fields.into) === next)?.fields.a);
  }
  return null;
}

/** What stands in a box put up to be placed while there is no picture for it: a plain panel with a cross that says it moves. */
export function standIn(width: number, height: number): Uint32Array {
  const out = new Uint32Array(width * height).fill(0xff1d2433);
  const long = Math.round(Math.min(width, height) * 0.16);
  const thick = Math.max(1, Math.round(long / 12));
  const cx = width >> 1;
  const cy = height >> 1;
  for (let y = Math.max(0, cy - long); y < Math.min(height, cy + long); y++)
    for (let x = Math.max(0, cx - long); x < Math.min(width, cx + long); x++) {
      const ax = Math.abs(x - cx);
      const ay = Math.abs(y - cy);
      // Two bars, and a head on the end of each.
      const head = (far: number, off: number) => far > long * 0.72 && off < long - far;
      if (ax < thick || ay < thick || head(ax, ay) || head(ay, ax)) out[y * width + x] = 0xff6ea8ff;
    }
  return out;
}

/** Where a button is: one of the rows above the words, or up in the corner beside the title. Each is counted from 1. */
export type ButtonRow = 'first' | 'second' | 'third' | 'corner';
export const BUTTON_ROWS: ButtonRow[] = ['first', 'second', 'third', 'corner'];

/** What a corner button is drawn as, for the names worth having. Anything else is drawn as it is written. */
export const CORNER_SIGNS: Record<string, string> = { close: '\u2715', refresh: '\u27f3', back: '\u25c0', next: '\u25b6', up: '\u25b2', down: '\u25bc', add: '\uff0b', menu: '\u2630', settings: '\u2699' };

/** A button on a picture of words, as shares of the picture, so it is in the same place however large the box is. */
export interface Chip {
  text: string;
  row: ButtonRow;
  /** Which of its row it is, from 1. */
  number: number;
  lit: boolean;
  /** Drawn with a ▼ after its words. */
  mark: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** As many buttons as a picture has room for. */
export const MOST_BUTTONS = 40;

/** The buttons a box's text asks for, one a line. */
export const buttonsIn = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, MOST_BUTTONS);

/** Buttons side by side from the top left, starting a new row where one does not fit. All in one unit. Says how tall they are together. */
export function layButtons(widths: number[], across: number, height: number, gap: number): { at: Array<{ x: number; y: number; width: number }>; tall: number } {
  let x = 0;
  let y = 0;
  const at = widths.map((asked) => {
    const width = Math.min(asked, across);
    if (x > 0 && x + width > across) {
      x = 0;
      y += height + gap;
    }
    const here = { x, y, width };
    x += width + gap;
    return here;
  });
  return { at, tall: at.length ? y + height : 0 };
}

/** The button at a place in a box of this size. */
export function chipAt(chips: Chip[], x: number, y: number, width: number, height: number): Chip | undefined {
  const across = x / width;
  const down = y / height;
  return chips.find((c) => across >= c.left && across < c.left + c.width && down >= c.top && down < c.top + c.height);
}

/** Words on as many lines as they need, broken between words, or inside one too long for a line of its own. */
export function wrapped(text: string, room: number, wide: (text: string) => number): string[] {
  if (wide(text) <= room) return [text];
  const lines: string[] = [];
  let line = '';
  for (let word of text.split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word;
    if (wide(longer) <= room) {
      line = longer;
      continue;
    }
    if (line) lines.push(line);
    while (wide(word) > room && word.length > 1) {
      let fits = word.length - 1;
      while (fits > 1 && wide(word.slice(0, fits)) > room) fits -= 1;
      lines.push(word.slice(0, fits));
      word = word.slice(fits);
    }
    line = word;
  }
  return line ? [...lines, line] : lines;
}

/** Two `0xrrggbb` colors mixed, with this share of the second. */
export function mixed(a: number, b: number, share: number): number {
  const part = (shift: number) => Math.round(((a >>> shift) & 255) * (1 - share) + ((b >>> shift) & 255) * share) << shift;
  return part(16) | part(8) | part(0);
}

/** Within `edge` of a side takes that side, two of them a corner; anywhere else moves it. */
export function gripAt(x: number, y: number, width: number, height: number, edge: number): Grip {
  // On a small box the middle third still moves it.
  const ex = Math.min(edge, width / 3);
  const ey = Math.min(edge, height / 3);
  const side = (y < ey ? 'n' : y >= height - ey ? 's' : '') + (x < ex ? 'w' : x >= width - ex ? 'e' : '');
  return (side || 'move') as Grip;
}

/**
 * The box after the pointer has gone this far with hold of it. It keeps its
 * shape, and the side across from the one held stays where it is.
 */
export function draggedBox(from: Box, grip: Grip, dx: number, dy: number, ratio: number, least: number, most: number): Box {
  if (grip === 'move') return { ...from, x: from.x + dx, y: from.y + dy };
  const across = grip.includes('e') ? dx : grip.includes('w') ? -dx : null;
  const down = grip.includes('s') ? dy * ratio : grip.includes('n') ? -dy * ratio : null;
  const by = across === null ? down! : down === null ? across : Math.abs(across) > Math.abs(down) ? across : down;
  const width = Math.round(Math.min(most, Math.max(least, from.width + by)));
  const height = Math.max(1, Math.round(width / ratio));
  return {
    x: grip.includes('w') ? from.x + from.width - width : from.x,
    y: grip.includes('n') ? from.y + from.height - height : from.y,
    width,
    height,
  };
}

/** Any size, larger too, by taking the nearest pixel: rough, and quick enough to keep up with a drag. */
export function stretched(pixels: Uint32Array, width: number, height: number, w: number, h: number): Uint32Array {
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = Math.floor((y * height) / h) * width;
    for (let x = 0; x < w; x++) out[y * w + x] = pixels[row + Math.floor((x * width) / w)]!;
  }
  return out;
}

/**
 * With an edge round it, thicker at the corners, which says it can be taken
 * hold of. And nothing left see-through: Windows gives a click on a hole to
 * whatever is under it.
 */
export function framed(pixels: Uint32Array, w: number, h: number): Uint32Array {
  const out = pixels.slice();
  const long = Math.min(22, Math.floor(w / 4), Math.floor(h / 4));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const nx = Math.min(x, w - 1 - x);
      const ny = Math.min(y, h - 1 - y);
      const corner = (nx < 5 && ny < long) || (ny < 5 && nx < long);
      if (corner || nx < 2 || ny < 2) out[i] = corner ? 0xff6ea8ff : 0xff3d4f70;
      else if (out[i]! >>> 24 < 255) out[i] = (out[i]! | OPAQUE) >>> 0;
    }
  return out;
}

/**
 * Black all over: what a window that will not have its picture taken hands
 * back. Any other one colour is a picture of something plain, as part of a
 * window often is.
 */
export function isBlank(pixels: Uint32Array): boolean {
  for (let i = 0; i < pixels.length; i++) if (pixels[i]! & 0xffffff) return false;
  return true;
}

/*
 * ==== A picture of how a window normally looks ====
 *
 * To say what is different, something has to be the ordinary state, and the
 * moment somebody presses a key is not always it. Found in the first real use
 * (2026-12-16, a game of matching cards): the picture was taken before the cards
 * were dealt, so every card's back counted as different. Nobody should have to
 * time that, so a picture taken this way is watched until it is known to be
 * right, and taken again in two cases:
 *
 *  - **soon**: before it is compared with anything, the first thing to happen
 *    is a lot of it at once. The screen was still being put up;
 *  - **returned**: something changed and then went back to how it was, and how
 *    it was is not the picture. What things go back to is how they normally look.
 *
 * A change that goes back to the picture proves it right, and there is nothing
 * left to watch for.
 *
 * Counted in blocks changed nearly all over, not in pixels, so a thin timer bar,
 * a line of text and a shimmer count for nothing. And only once the window has
 * held still, so nothing is judged halfway through an animation.
 */

const BLOCK = 16;
/** Blocks that make a thing on the screen: 8 of them is 45 pixels square. */
const SOME_BLOCKS = 8;
/** Of the whole window. One of that game's cards is about 1%, so two at once are under it and a board is over. */
const A_LOT = 0.025;

export interface Watching {
  /** The last look, to tell holding still from moving. */
  last: Uint32Array | null;
  /** How each pixel has been since the window last held still, and before that. */
  held: Uint32Array;
  earlier: Uint32Array;
  /** Still waiting for the first thing to happen. */
  fresh: boolean;
}

export type Seen = 'nothing' | 'soon' | 'returned' | 'right';

export function startWatching(base: Uint32Array): Watching {
  return { last: null, held: base.slice(), earlier: base.slice(), fresh: true };
}

/** How many blocks are nearly all pixels that pass. */
function blocks(width: number, height: number, passes: (i: number) => boolean): number {
  let count = 0;
  for (let y = 0; y + BLOCK <= height; y += BLOCK)
    for (let x = 0; x + BLOCK <= width; x += BLOCK) {
      let misses = 0;
      for (let j = 0; j < BLOCK && misses <= 25; j++) {
        const row = (y + j) * width + x;
        for (let i = 0; i < BLOCK && misses <= 25; i++) if (!passes(row + i)) misses += 1;
      }
      if (misses <= 25) count += 1;
    }
  return count;
}

/** Nothing the size of a block has changed between two looks. */
export function heldStill(a: Uint32Array, b: Uint32Array, width: number, height: number): boolean {
  return blocks(width, height, (i) => differ(a[i]!, b[i]!)) === 0;
}

/**
 * One look at the window while `base` is not yet known to be right. Takes it
 * again, in place, where it was wrong, and says what it saw; `windowPixels` is
 * the size of the whole window, of which only a part may be looked at.
 */
export function watchNormal(base: Uint32Array, width: number, height: number, watching: Watching, now: Uint32Array, windowPixels: number): Seen {
  const { last } = watching;
  watching.last = now;
  if (!last || !heldStill(now, last, width, height)) return 'nothing';

  const { held, earlier } = watching;
  const changed = blocks(width, height, (i) => differ(now[i]!, held[i]!));
  if (changed < SOME_BLOCKS) return 'nothing';

  if (watching.fresh && changed * BLOCK * BLOCK >= windowPixels * A_LOT) {
    base.set(now);
    held.set(now);
    earlier.set(now);
    return 'soon';
  }
  watching.fresh = false;

  const back = blocks(width, height, (i) => differ(now[i]!, held[i]!) && !differ(now[i]!, base[i]!));
  const returned = blocks(width, height, (i) => differ(now[i]!, held[i]!) && differ(now[i]!, base[i]!) && !differ(now[i]!, earlier[i]!));
  if (returned >= SOME_BLOCKS) {
    for (let i = 0; i < base.length; i++) {
      // Something else changing in the same moment is taken as it was before it did.
      const changing = differ(now[i]!, held[i]!) && differ(now[i]!, earlier[i]!);
      base[i] = changing ? held[i]! : now[i]!;
      // Forgotten with the old picture, or the same thing changing a second time would be the next "return".
      earlier[i] = base[i]!;
      held[i] = now[i]!;
    }
    return 'returned';
  }
  for (let i = 0; i < held.length; i++) {
    if (!differ(now[i]!, held[i]!)) continue;
    earlier[i] = held[i]!;
    held[i] = now[i]!;
  }
  return back >= SOME_BLOCKS ? 'right' : 'nothing';
}

/**
 * What to leave out of a window of `width` by `height` so that `box` is what
 * is left, in percent to a tenth: the other way from `areaOf`. A box drawn on
 * the screen, or in the little window on the board, is kept as this.
 */
export function trimOfBox(box: Box, width: number, height: number): Trim {
  const share = (part: number, of: number) => Math.round(Math.min(95, Math.max(0, (part / of) * 100)) * 10) / 10;
  return {
    left: share(box.x, width),
    right: share(width - box.x - box.width, width),
    top: share(box.y, height),
    bottom: share(height - box.y - box.height, height),
  };
}

/** The box with two corners where a drag began and where it is now, kept inside the window. */
export function boxBetween(a: { x: number; y: number }, b: { x: number; y: number }, width: number, height: number): Box {
  const inside = (v: number, most: number) => Math.min(most, Math.max(0, v));
  const [x0, x1] = [inside(a.x, width), inside(b.x, width)].sort((p, q) => p - q) as [number, number];
  const [y0, y1] = [inside(a.y, height), inside(b.y, height)].sort((p, q) => p - q) as [number, number];
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
