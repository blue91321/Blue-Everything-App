/**
 * Getting a picture ready for Windows' text reader, and making sense of what it
 * says. Reading itself is `agent/reading.ts`.
 *
 * **No imports**, so `blueprints-check` runs it. A picture is 32-bit pixels,
 * 0xAARRGGBB, as `pictures.ts` has them.
 *
 * ### Letters on their own
 *
 * Windows' reader looks for words. A row of letter tiles has none, and it
 * answers with nothing at all (14 tiles, four sizes: nothing). So for those the
 * shapes are found here: a letter is a patch of one colour with another colour
 * round it. Each is then written out several times over on a line of its own,
 * which the reader takes for a word, in several layouts, and the answers vote.
 * Measured over A to Z and 0 to 9 on tiles, in ten fonts and three sizes: one
 * layout gets about 85%, the six together 98%. What is missed is mostly letters
 * 14 pixels tall, and an unusually tight font (Impact).
 *
 * A shape that is no letter (a tile, an icon) is not read as the same letter
 * over and over, so it gets no votes and drops out by itself.
 */

export interface Spot {
  x: number;
  y: number;
  width: number;
  height: number;
}

const red = (p: number) => (p >>> 16) & 255;
const green = (p: number) => (p >>> 8) & 255;
const blue = (p: number) => p & 255;
const apart = (p: number, q: number) => Math.max(Math.abs(red(p) - red(q)), Math.abs(green(p) - green(q)), Math.abs(blue(p) - blue(q)));

/* ---- What colour a word is written in ---- */

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
export const hexOf = (p: number) => hex(red(p), green(p), blue(p));

/** The commonest colour of some pixels, as the average of those near it. */
function commonest(pixels: number[]): { color: number; count: number } | null {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (const p of pixels) {
    const key = ((p >>> 21) & 7) * 64 + ((p >>> 13) & 7) * 8 + ((p >>> 5) & 7);
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bin.n += 1;
    bin.r += red(p);
    bin.g += green(p);
    bin.b += blue(p);
    bins.set(key, bin);
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const bin of bins.values()) if (!best || bin.n > best.n) best = bin;
  if (!best) return null;
  const part = (sum: number) => Math.round(sum / best.n);
  return { color: ((part(best.r) << 16) | (part(best.g) << 8) | part(best.b)) >>> 0, count: best.n };
}

/** A colour writing has to be on, and how far from it still counts, in percent. */
export interface On {
  color: string;
  near: number;
  /** Or any of these, as near. Absent from a server older than it. */
  also?: string[];
}

/** The colors in what somebody typed, `#e8dca9, #e7b43d`. */
export const colorsIn = (typed: string): string[] => [...typed.matchAll(/#?\b([0-9a-f]{6})\b/gi)].map(([, code]) => `#${code!.toLowerCase()}`).slice(0, 12);

/** Whether a colour is near enough to one asked for. None asked for is any. */
function isNear(color: number, on?: On): boolean {
  return !on || [on.color, ...(on.also ?? [])].some((one) => apart(color, parseInt(one.slice(1), 16)) <= on.near * 2.55);
}

/** Whether what is behind some writing is the colour asked for. */
export const isOnColor = (behind: string | undefined, on?: On): boolean => !on || (behind !== undefined && isNear(parseInt(behind.slice(1), 16), on));

/**
 * The colour of the writing in a spot and of what is behind it: what is round
 * it is the background, and the writing is the commonest colour well away from
 * that.
 */
export function colorsOf(pixels: Uint32Array, width: number, height: number, spot: Spot): { color?: string; behind?: string } {
  const left = Math.max(0, Math.floor(spot.x) - 2);
  const top = Math.max(0, Math.floor(spot.y) - 2);
  const right = Math.min(width - 1, Math.ceil(spot.x + spot.width) + 1);
  const bottom = Math.min(height - 1, Math.ceil(spot.y + spot.height) + 1);
  if (right <= left || bottom <= top) return {};
  const edge: number[] = [];
  const inside: number[] = [];
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      const p = pixels[y * width + x]!;
      if (x === left || x === right || y === top || y === bottom) edge.push(p);
      else inside.push(p);
    }
  const behind = commonest(edge)!.color;
  const away = inside.filter((p) => apart(p, behind) > 60);
  const ink = commonest(away.length >= 4 ? away : inside);
  return { ...(ink ? { color: hexOf(ink.color) } : {}), behind: hexOf(behind) };
}

/* ---- Finding shapes that may be letters ---- */

/** How far a pixel may be from the colour a shape started at. */
const ONE_COLOR = 48;
/** As many shapes as are read at once. A scene full of specks has more; those most alike in height are kept. */
export const MOST_SHAPES = 160;

export interface Shape extends Spot {
  /** Which pixels of the spot are the shape's, a row at a time: 1 or 0. */
  mask: Uint8Array;
  /** The same with its softened edge, 0 to 255, and one pixel more on every side. */
  soft: Uint8Array;
  /**
   * Filled in, with nothing cut out of it or into it: a speck, a tile, the hole
   * in an O or an A. Never a letter, but for a plain I.
   */
  solid: boolean;
  /** How much of its outline, with a string pulled round it, is filled in. */
  full: number;
  /** Its colour, and the commonest just outside it. */
  ink: number;
  behind: number;
  color: string;
}

/** `on` leaves out what is not on that colour, before any of it is read, so a busy scene round it costs nothing. */
export function findShapes(pixels: Uint32Array, width: number, height: number, on?: On): Shape[] {
  const least = Math.max(9, Math.round(height * 0.012));
  const most = Math.max(least + 1, Math.round(height * 0.6));
  /** 1 for looked at, 2 for part of a shape that was kept. */
  const seen = new Uint8Array(width * height);
  /** Which shape last looked at a pixel, for the second look below. */
  const looked = new Uint32Array(width * height);
  const stack = new Int32Array(width * height);
  const found: Shape[] = [];
  let turn = 0;

  /** Everything joined to what is already on the stack that `belongs`. The stack is left holding all of it. */
  const spread = (filled: number, belongs: (p: number) => boolean) => {
    turn += 1;
    for (let i = 0; i < filled; i++) looked[stack[i]!] = turn;
    const box = { left: width, right: 0, top: height, bottom: 0, count: 0 };
    const step = (to: number) => {
      if (looked[to] === turn || !belongs(pixels[to]!)) return;
      looked[to] = turn;
      stack[filled++] = to;
    };
    while (box.count < filled) {
      const at = stack[box.count++]!;
      const x = at % width;
      const y = (at - x) / width;
      if (x < box.left) box.left = x;
      if (x > box.right) box.right = x;
      if (y < box.top) box.top = y;
      if (y > box.bottom) box.bottom = y;
      if (x > 0) step(at - 1);
      if (x + 1 < width) step(at + 1);
      if (y > 0) step(at - width);
      if (y + 1 < height) step(at + width);
    }
    return box;
  };
  const average = (count: number) => {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < count; i++) {
      const p = pixels[stack[i]!]!;
      r += red(p);
      g += green(p);
      b += blue(p);
    }
    return ((Math.round(r / count) << 16) | (Math.round(g / count) << 8) | Math.round(b / count)) >>> 0;
  };

  /*
   * Begun first from flat places: the softened edge of a letter is between two
   * colours, and would take in some of each. Then from what is left, which is
   * writing too thin to have a flat place in it.
   */
  for (const flat of [true, false])
    for (let start = 0; start < pixels.length; start++) {
      if (seen[start]) continue;
      const from = pixels[start]!;
      if (start % width === width - 1 || start + width >= pixels.length) continue;
      // What is left of a shape already kept is the edge of it, which would be read as a second one.
      if (!flat && (seen[start - 2] === 2 || seen[start - 1] === 2 || seen[start + 1] === 2 || seen[start + 2] === 2 || seen[start - width] === 2 || seen[start + width] === 2 || seen[start + width * 2] === 2 || seen[start - width * 2] === 2)) continue;
      if (flat ? apart(from, pixels[start + 1]!) > 8 || apart(from, pixels[start + width]!) > 8 : apart(from, pixels[start + 1]!) > 24 && apart(from, pixels[start + width]!) > 24) continue;
      stack[0] = start;
      let box = spread(1, (p) => apart(p, from) <= ONE_COLOR);
      for (let i = 0; i < box.count; i++) seen[stack[i]!] = 1;
      // Far too big or a speck, whatever the second look adds.
      if (box.bottom - box.top >= most || box.right - box.left >= most * 2 || box.count < 4 || (box.bottom - box.top + 1 < least * 0.4 && box.right - box.left + 1 < least * 0.4)) continue;
      /*
       * Looked at again, knowing what is behind it: whatever is nearer the
       * shape's colour than that is the shape's. Thin strokes never reach their
       * full colour, and without this a small A is three pieces.
       */
      const ink = average(box.count);
      const behind = around(box);
      const whole = apart(ink, behind);
      if (whole < 40) continue;
      box = spread(box.count, (p) => apart(p, ink) < whole * 0.55 && apart(p, ink) < apart(p, behind));
      for (let i = 0; i < box.count; i++) seen[stack[i]!] = 1;
      const { left, right, top, bottom, count } = box;
      const w = right - left + 1;
      const h = bottom - top + 1;
      if (h < least || h > most || w > h * 1.7 || w < h * 0.07 || w < 2 || count < w * h * 0.12) continue;
      // Off the edge of the picture: the background, or half a letter.
      if (left === 0 || top === 0 || right === width - 1 || bottom === height - 1) continue;
      const mask = new Uint8Array(w * h);
      for (let i = 0; i < count; i++) {
        const at = stack[i]!;
        const x = at % width;
        mask[((at - x) / width - top) * w + x - left] = 1;
      }
      if (isPanel(mask, w, h)) continue;
      const full = count / hullOf(mask, w, h);
      const solid = full > 0.93;
      if (solid && !isBar(mask, w, h)) continue;
      const spot = { x: left, y: top, width: w, height: h };
      for (let i = 0; i < count; i++) seen[stack[i]!] = 2;
      found.push({ ...spot, mask, solid, full, ink, behind, soft: softened(pixels, width, spot, mask, ink, behind), color: hex(red(ink), green(ink), blue(ink)) });
    }
  return mostAlike(onlyOn(withoutTiles(found), on));

  /** The commonest colour two pixels off a shape: one off is still its edge. */
  function around({ count }: { count: number }): number {
    const round: number[] = [];
    const mine = (at: number) => looked[at] === turn;
    for (let i = 0; i < count; i++) {
      const at = stack[i]!;
      const x = at % width;
      if (x > 1 && !mine(at - 1) && !mine(at - 2)) round.push(pixels[at - 2]!);
      if (x + 2 < width && !mine(at + 1) && !mine(at + 2)) round.push(pixels[at + 2]!);
      if (at >= width * 2 && !mine(at - width) && !mine(at - width * 2)) round.push(pixels[at - width * 2]!);
      if (at + width * 2 < pixels.length && !mine(at + width) && !mine(at + width * 2)) round.push(pixels[at + width * 2]!);
    }
    return commonest(round)?.color ?? pixels[stack[0]!]!;
  }
}

const inside = (a: Spot, b: Spot) => a.x > b.x && a.y > b.y && a.x + a.width < b.x + b.width && a.y + a.height < b.y + b.height;

/** How much of the smaller of two lies on the other, give or take a pixel. */
function overlap(a: Spot, b: Spot): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) + 1;
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) + 1;
  return w <= 0 || h <= 0 ? 0 : (w * h) / Math.min(a.width * a.height, b.width * b.height);
}

/**
 * Whether one shape is written on the other, rather than being a hole in it. A
 * hole shows what is behind the letter, so it is that colour; and where a tile
 * has a line round it the colour of its letter, a hole is still a plainer shape
 * than any letter but I.
 */
const isOn = (a: Shape, b: Shape) => inside(a, b) && (apart(a.ink, b.behind) > 60 || a.full < 0.78);

/*
 * Holes are not taken out here, though it would be less to read: on a tile with
 * a dark line round it a thick letter looks like one, and that lost 85 letters
 * of 1,560. `oneOfEach` settles those by which was read better.
 */

/** Without what has something written on it: a tile, the line round one, the outline round a letter. */
const withoutTiles = (shapes: Shape[]) => shapes.filter((s) => !shapes.some((o) => !o.solid && o.height > s.height * 0.35 && isOn(o, s)));

/** Those on a colour, with the holes in them: a letter is sometimes told by its hole (`oneOfEach`), and what is behind that is the letter. */
function onlyOn(shapes: Shape[], on?: On): Shape[] {
  if (!on) return shapes;
  const kept = shapes.filter((s) => isNear(s.behind, on));
  return shapes.filter((s) => kept.includes(s) || kept.some((o) => inside(s, o)));
}

/** A plain upright bar. */
export function isBar(mask: Uint8Array, w: number, h: number): boolean {
  return w <= h * 0.45 && w >= h * 0.07 && mask.reduce((n, on) => n + on, 0) >= w * h * 0.88;
}

/** The area a string pulled tight round it would hold. */
function hullOf(mask: Uint8Array, w: number, h: number): number {
  // The ends of each row are all the corners it can have.
  const ends = (right: boolean) => {
    const line: Array<[number, number]> = [];
    for (let y = 0; y < h; y++) {
      const row = mask.subarray(y * w, (y + 1) * w);
      const x = right ? row.lastIndexOf(1) + 1 : row.indexOf(1);
      if (x < 0 || (right && x === 0)) continue;
      for (const at of [y, y + 1]) {
        while (line.length > 1) {
          const [ax, ay] = line.at(-2)!;
          const [bx, by] = line.at(-1)!;
          const turn = (bx - ax) * (at - ay) - (by - ay) * (x - ax);
          if (right ? turn <= 0 : turn >= 0) line.pop();
          else break;
        }
        line.push([x, at]);
      }
    }
    return line;
  };
  const round = [...ends(true), ...ends(false).reverse()];
  return Math.abs(round.reduce((sum, [x, y], i) => sum + x * round[(i + 1) % round.length]![1] - round[(i + 1) % round.length]![0] * y, 0)) / 2;
}

/**
 * How much of each pixel is the shape: all of it, none, or at its edge, how
 * near it is to the shape's colour from the one behind. Small letters are
 * mostly edge, and read far worse without it.
 */
function softened(pixels: Uint32Array, width: number, spot: Spot, mask: Uint8Array, ink: number, behind: number): Uint8Array {
  const [w, h] = [spot.width + 2, spot.height + 2];
  const out = new Uint8Array(w * h);
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < spot.width && y < spot.height && mask[y * spot.width + x] === 1;
  const whole = apart(ink, behind);
  for (let y = -1; y <= spot.height; y++)
    for (let x = -1; x <= spot.width; x++) {
      const mine = on(x, y);
      if (!mine && !on(x - 1, y) && !on(x + 1, y) && !on(x, y - 1) && !on(x, y + 1)) continue;
      const much = Math.max(0, Math.min(1, 1 - apart(pixels[(spot.y + y) * width + spot.x + x]!, ink) / whole));
      // Its own colour varies a little inside, and is still all of it.
      out[(y + 1) * w + x + 1] = Math.round(255 * (mine ? Math.min(1, much * 1.25) : much));
    }
  return out;
}

/** A square-cornered tile or a box: it runs along all of all four sides, which no letter does. */
function isPanel(mask: Uint8Array, w: number, h: number): boolean {
  if (w < h * 0.45) return false;
  let top = 0;
  let bottom = 0;
  let left = 0;
  let right = 0;
  for (let x = 0; x < w; x++) {
    top += mask[x]!;
    bottom += mask[(h - 1) * w + x]!;
  }
  for (let y = 0; y < h; y++) {
    left += mask[y * w]!;
    right += mask[y * w + w - 1]!;
  }
  return Math.min(top / w, bottom / w, left / h, right / h) > 0.9;
}

/** With more shapes than can be read, those with the most others of about their height, which letters have and specks do not. */
function mostAlike(shapes: Shape[]): Shape[] {
  if (shapes.length <= MOST_SHAPES) return shapes;
  const like = shapes.map((s) => shapes.reduce((n, o) => n + (Math.abs(o.height - s.height) <= s.height * 0.1 ? s.height : 0), 0));
  const kept = new Set(shapes.map((_, i) => i).sort((a, b) => like[b]! - like[a]!).slice(0, MOST_SHAPES));
  return shapes.filter((_, i) => kept.has(i));
}

/* ---- Writing them out to be read ---- */

export interface Layout {
  /** How many times over the shape is written. */
  times: number;
  /** How tall. */
  tall: number;
  gap: number;
  /** With H and E written first, which makes a word of a letter that is nothing much repeated (I, J, L). */
  led?: boolean;
}

/** Each gets right some that another misses. Asked of every shape, since a single answer may be a wrong one. */
export const LAYOUTS: Layout[] = [
  { times: 3, tall: 40, gap: 6 },
  { times: 5, tall: 40, gap: 6 },
  { times: 4, tall: 40, gap: 14 },
  { times: 3, tall: 24, gap: 4 },
  { times: 3, tall: 40, gap: 7, led: true },
  { times: 1, tall: 40, gap: 7, led: true },
  { times: 2, tall: 26, gap: 5, led: true },
];

const MARGIN = 18;
const lineOf = (layout: Layout) => layout.tall + MARGIN * 2;

/** H and E, drawn rather than taken from a font. */
const LEAD = 'HE';
const LEADS: Shape[] = [...LEAD].map((letter) => {
  const [width, height, thick] = [30, 40, 7];
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const middle = Math.abs(y - height / 2 + 0.5) < thick / 2;
      const on = letter === 'H' ? x < thick || x >= width - thick || middle : x < thick || y < thick || y >= height - thick || middle;
      mask[y * width + x] = on ? 1 : 0;
    }
  const soft = new Uint8Array((width + 2) * (height + 2));
  mask.forEach((on, i) => (soft[(Math.floor(i / width) + 1) * (width + 2) + (i % width) + 1] = on * 255));
  return { x: 0, y: 0, width, height, mask, soft, solid: false, full: 0, ink: 0, behind: 0xffffff, color: '#000000' };
});

export interface Sheet {
  pixels: Uint32Array;
  width: number;
  height: number;
}

/** Each shape on a line of its own, black on white. */
export function writeOut(shapes: Shape[], layout: Layout): Sheet {
  const line = lineOf(layout);
  const wideOf = (s: Shape) => Math.max(1, Math.round((s.width * layout.tall) / s.height));
  const lead = layout.led ? LEADS : [];
  const leadWide = lead.reduce((n, s) => n + wideOf(s) + layout.gap, 0);
  const width = MARGIN * 2 + leadWide + Math.max(60, ...shapes.map((s) => layout.times * (wideOf(s) + layout.gap)));
  const height = line * shapes.length;
  const pixels = new Uint32Array(width * height).fill(0xffffffff);
  const write = (shape: Shape, at: number, from: number, times: number) => {
    const wide = wideOf(shape);
    const small = resize(shape, wide, layout.tall);
    for (let k = 0; k < times; k++)
      for (let y = 0; y < layout.tall; y++)
        for (let x = 0; x < wide; x++) {
          const v = small[y * wide + x]!;
          pixels[(at * line + MARGIN + y) * width + from + k * (wide + layout.gap) + x] = (0xff000000 | (v << 16) | (v << 8) | v) >>> 0;
        }
    return from + times * (wide + layout.gap);
  };
  shapes.forEach((shape, i) => void write(shape, i, lead.reduce((from, s) => write(s, i, from, 1), MARGIN), layout.times));
  return { pixels, width, height };
}

/** A shape at another size, black on white: 0 is all shape, 255 none. */
function resize(shape: Shape, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const across = shape.width + 2;
  const down = shape.height + 2;
  // Enough looks into each pixel to see all of it when the shape is the larger.
  const looks = Math.max(2, Math.ceil(shape.height / h));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let on = 0;
      for (let j = 0; j < looks; j++) {
        const fy = Math.min(down - 1, ((y + (j + 0.5) / looks) * shape.height) / h + 0.5);
        const y0 = Math.floor(fy);
        const y1 = Math.min(down - 1, y0 + 1);
        for (let k = 0; k < looks; k++) {
          const fx = Math.min(across - 1, ((x + (k + 0.5) / looks) * shape.width) / w + 0.5);
          const x0 = Math.floor(fx);
          const x1 = Math.min(across - 1, x0 + 1);
          const above = shape.soft[y0 * across + x0]! * (x0 + 1 - fx) + shape.soft[y0 * across + x1]! * (fx - x0);
          const below = shape.soft[y1 * across + x0]! * (x0 + 1 - fx) + shape.soft[y1 * across + x1]! * (fx - x0);
          on += above * (y0 + 1 - fy) + below * (fy - y0);
        }
      }
      out[y * w + x] = 255 - Math.round(on / (looks * looks));
    }
  return out;
}

/** One word as the reader gives it. */
export interface Heard extends Spot {
  text: string;
}

export type Only = 'letters' | 'numbers' | 'both';

const AS_LETTER: Record<string, string> = { '0': 'O', '1': 'I', '|': 'I', l: 'I', '!': 'I', '5': 'S', '8': 'B', '2': 'Z', '6': 'G' };
const AS_NUMBER: Record<string, string> = { O: '0', o: '0', Q: '0', D: '0', I: '1', l: '1', i: '1', '|': '1', '!': '1', S: '5', s: '5', B: '8', Z: '2', z: '2', G: '6', b: '6', g: '9', q: '9' };

/** What one line says if it is one letter over and over, as a capital; nothing otherwise. */
export function sameAllAlong(text: string, only: Only): string | null {
  const plain = text.replace(/\s+/g, '');
  // A thin U, several times over, is heard as an I and a J each time.
  const all = [...(only === 'numbers' ? plain : plain.replace(/I-?J/g, 'U'))].map((c) => (only === 'letters' ? (AS_LETTER[c] ?? c) : only === 'numbers' ? (AS_NUMBER[c] ?? c) : c === '|' || c === 'l' ? 'I' : c).toUpperCase());
  if (all.length === 0 || all.some((c) => c !== all[0])) return null;
  return (only === 'letters' ? /^[A-Z]$/ : only === 'numbers' ? /^\d$/ : /^[A-Z\d]$/).test(all[0]!) ? all[0]! : null;
}

/** A led line's own letters: nothing at all unless the lead was read right and as many letters follow as were written. */
function withoutLead(text: string, layout: Layout): string {
  if (!layout.led) return text;
  const all = text.replace(/[\s-]+/g, '').replace(/IJ/g, 'U');
  return all.startsWith(LEAD) && all.length === LEAD.length + layout.times ? all.slice(LEAD.length) : '';
}

/**
 * A plain upright bar is an I in most thick fonts, and the one letter the
 * reader makes nothing of however it is written. It is also the side of any
 * box on the screen, so it counts only in line with a letter of its own height.
 */
export function barsIn(shapes: Shape[], read: Array<Said | null>, only: Only): Array<Said | null> {
  return read.map((said, i) => {
    const s = shapes[i]!;
    if (!s.solid) return said;
    const beside = shapes.some((o, j) => !o.solid && read[j] && Math.abs(o.height - s.height) <= s.height * 0.12 && Math.abs(o.y - s.y) <= s.height * 0.12 && Math.abs(o.x - s.x) < s.height * 4);
    return beside && only !== 'numbers' ? { text: 'I', votes: LAYOUTS.length } : null;
  });
}

export interface Said {
  text: string;
  votes: number;
}

/** What each shape is, by the vote of every layout's reading. Null for one nobody could read. */
export function vote(count: number, readings: Array<{ layout: Layout; words: Heard[] }>, only: Only): Array<Said | null> {
  const votes = Array.from({ length: count }, () => new Map<string, number>());
  for (const { layout, words } of readings) {
    const lines = Array.from({ length: count }, () => '');
    for (const word of [...words].sort((a, b) => a.x - b.x)) {
      const line = Math.floor((word.y + word.height / 2) / lineOf(layout));
      if (line >= 0 && line < count) lines[line] += word.text;
    }
    lines.forEach((text, i) => {
      const said = sameAllAlong(withoutLead(text, layout), only);
      if (said) votes[i]!.set(said, (votes[i]!.get(said) ?? 0) + 1);
    });
  }
  return votes.map((each) => {
    const [first, second] = [...each].sort((a, b) => b[1] - a[1]);
    return first && first[1] > (second?.[1] ?? 0) ? { text: first[0], votes: first[1] } : null;
  });
}

/**
 * Of two read one inside the other, the one that is there: what is written on
 * the other, or, where the colours cannot say, whichever more layouts agreed on.
 */
export function oneOfEach(shapes: Shape[], read: Array<Said | null>): Array<Said | null> {
  const kept = read.map((said, i) => {
    if (!said) return null;
    const s = shapes[i]!;
    const beaten = read.some((other, j) => {
      const o = shapes[j]!;
      if (!other || i === j) return false;
      // Two pieces of one letter: the larger part of it, unless the other was read better.
      if (!inside(o, s) && !inside(s, o)) return overlap(s, o) > 0.5 && (other.votes > said.votes || (other.votes === said.votes && (o.width * o.height > s.width * s.height || (o.width * o.height === s.width * s.height && j < i))));
      if (inside(o, s)) return isOn(o, s) || other.votes >= said.votes;
      return inside(s, o) && !isOn(s, o) && other.votes > said.votes;
    });
    return beaten ? null : said;
  });
  /*
   * A letter told by the hole in it (the A of a real rack was) is the whole
   * letter, not the hole: its place, size and colour are the letter's. A hole is
   * the colour of what is behind the letter round it.
   */
  for (const [i, said] of kept.entries()) {
    if (!said) continue;
    const s = shapes[i]!;
    const round = shapes.findIndex((o) => !o.solid && inside(s, o) && !isOn(s, o) && apart(s.ink, o.behind) <= 60);
    if (round < 0) continue;
    kept[i] = null;
    if (!kept[round] || kept[round]!.votes < said.votes) kept[round] = said;
  }
  return kept;
}

/* ---- Making a picture larger or smaller to read ---- */

/** Blended between pixels, which small writing reads better from than blocks. */
export function scaled(pixels: Uint32Array, width: number, height: number, by: number): Sheet {
  const w = Math.max(1, Math.round(width * by));
  const h = Math.max(1, Math.round(height * by));
  if (w === width && h === height) return { pixels, width, height };
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(height - 1, Math.max(0, ((y + 0.5) * height) / h - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(height - 1, y0 + 1);
    const dy = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(width - 1, Math.max(0, ((x + 0.5) * width) / w - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(width - 1, x0 + 1);
      const dx = fx - x0;
      const [a, b, c, d] = [pixels[y0 * width + x0]!, pixels[y0 * width + x1]!, pixels[y1 * width + x0]!, pixels[y1 * width + x1]!];
      const mix = (of: (p: number) => number) => Math.round((of(a) * (1 - dx) + of(b) * dx) * (1 - dy) + (of(c) * (1 - dx) + of(d) * dx) * dy);
      out[y * w + x] = (0xff000000 | (mix(red) << 16) | (mix(green) << 8) | mix(blue)) >>> 0;
    }
  }
  return { pixels: out, width: w, height: h };
}
