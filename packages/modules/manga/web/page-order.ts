/**
 * Whether a chapter's pages are in their own order, from the line of pixels
 * across the top and the bottom of each (2026-11-23). No imports, so
 * `manga-check` asserts it; the server reads the lines (`server/page-order.ts`)
 * and asks this.
 *
 * Found on Atsumaru, which between 20 and 22 November started sending apps
 * every chapter in a fixed shuffled order: *Got a Gallery in the Wild* 15 came
 * as 22 pieces where each 16000px strip ran on into a short piece listed
 * several places later, and *The Genius Prismatic Mage* 103, kept in order on
 * 20 November, came back as the same 20 pages shuffled.
 *
 * A strip is cut wherever the cutting tool stopped, so a cut through a picture
 * leaves the same pixels either side of it: the bottom line of one image and
 * the top line of the next nearly match (`carry`). A shuffled chapter breaks
 * that: the line under a picture meets the top of some other picture
 * (`broken`), and very often the top it does match is another image's,
 * somewhere else in the list (`misplaced`), which is the strongest sign there
 * is. Paper meeting paper says nothing either way (`blank`), since that is a
 * gutter whether or not the order is right.
 *
 * Measured on 229 kept chapters from 16 series, all in order: never more than
 * one misplaced cut a chapter. Shuffled ones from Atsumaru: 18 of 22 had 3 to
 * 17. Broken cuts are no sign at all: a printed manga's pages do not run into
 * each other, so every cut where its art reaches the edge is broken. Four
 * shuffled chapters had too few cuts through pictures to tell, and pass,
 * which is the safe way to be wrong.
 *
 * A flat line (a black bleed, a plain colour) matches any other flat line of
 * that colour, so it is never taken as the place a cut belongs.
 *
 * **Two misplaced cuts, never one** (2026-11-28). There was a second way in:
 * one misplaced cut beside many broken and few carried. A printed manga has
 * every cut broken and none carried, so one chance match was all it took, and
 * *A Bottom-Tier Ojousama Dungeon Streamer* 27 and 28 were refused on every
 * source: page 7's bottom and page 1's top both near-black with a few flecks
 * of white (9 to 11 apart), and two grey screentones. Measured on 265 kept
 * chapters and three shuffles of each strip among them: in order, those five
 * were the only chapters refused, and all by that rule; shuffled, it caught
 * 13 more of 960 (87.4% against 86.0%). None of the 22 shuffled Atsumaru
 * chapters needed it (each had 3 or more). Tried and not taken: passing over
 * mostly-flat lines (76%, since a webtoon's dark backgrounds carry on too) and
 * asking that the best match beat the next by half again (still refused two).
 */

/** One image's top and bottom lines: brightness 0–255, resampled to the same number of samples for every image. */
export interface PageEdges {
  width: number;
  top: ArrayLike<number>;
  bottom: ArrayLike<number>;
}

export interface OrderVerdict {
  carry: number;
  blank: number;
  broken: number;
  misplaced: number;
  scrambled: boolean;
}

/** Under this (of 255, on average across the line), a cut carries on. */
export const CARRY_UNDER = 15;
/** A cut that does not carry on is misplaced when another image's top matches it under this, and three times better. */
export const MISPLACED_UNDER = 12;
/** A line this bright, on average, is paper. */
const PAPER = 245;

/** A line with less spread than this (of 255) is flat: see above. */
const FLAT = 8;

const spread = (a: ArrayLike<number>) => {
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < a.length; i++) {
    lo = Math.min(lo, a[i]!);
    hi = Math.max(hi, a[i]!);
  }
  return hi - lo;
};

const mean = (a: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]!;
  return a.length ? s / a.length : 0;
};

function apart(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length || a.length === 0) return Infinity;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i]! - b[i]!);
  return s / a.length;
}

export function judgeOrder(pages: ReadonlyArray<PageEdges | null>): OrderVerdict {
  let carry = 0;
  let blank = 0;
  let broken = 0;
  let misplaced = 0;
  for (let i = 0; i + 1 < pages.length; i++) {
    const a = pages[i];
    const b = pages[i + 1];
    // A page that could not be read, or a change of width, says nothing.
    if (!a || !b || a.width !== b.width) continue;
    const paperBelow = mean(a.bottom) > PAPER;
    if (paperBelow && mean(b.top) > PAPER) {
      blank++;
      continue;
    }
    const next = apart(a.bottom, b.top);
    if (next < CARRY_UNDER) {
      carry++;
      continue;
    }
    broken++;
    if (paperBelow || spread(a.bottom) < FLAT) continue;
    let best = Infinity;
    for (let j = 0; j < pages.length; j++) {
      const c = pages[j];
      if (j === i || j === i + 1 || !c || c.width !== a.width || mean(c.top) > PAPER || spread(c.top) < FLAT) continue;
      best = Math.min(best, apart(a.bottom, c.top));
    }
    if (best < MISPLACED_UNDER && best * 3 < next) misplaced++;
  }
  return { carry, blank, broken, misplaced, scrambled: misplaced >= 2 };
}
