/**
 * Reading a chapter's pages for `judgeOrder` (`web/page-order.ts`): the top
 * and bottom line of each, as brightness, from one decode with sharp.
 *
 * And the other kind of broken chapter: a site's "read it on our site" picture
 * sent in place of the pages (`isPlaceholder`). Atsumaru sent The Novel's
 * Extra that way on 22 November, one 900×1350 PNG per chapter, and the Local
 * collection kept 171 chapters of it as whole.
 *
 * Sharp is imported on first use, as `compress.ts` does. Where it will not
 * load, nothing is judged: a chapter is never refused for want of a way to look.
 */
import { createHash } from 'node:crypto';
import { judgeOrder, type OrderVerdict, type PageEdges } from '../web/page-order.js';

/** Samples across each line: enough to tell two pictures apart, few enough to be noise-free. */
const SAMPLES = 150;

type Raw = { data: Buffer; info: { width: number; height: number; channels: number } };
type SharpLike = (
  input: Buffer,
  options?: { limitInputPixels?: number | false }
) => { flatten: (o: { background: string }) => { greyscale: () => { raw: () => { toBuffer: (o: { resolveWithObject: true }) => Promise<Raw> } } } };

let loading: Promise<SharpLike | null> | null = null;
const load = () => (loading ??= import('sharp').then((m) => (m.default ?? m) as unknown as SharpLike).catch(() => null));

function line(data: Buffer, width: number, row: number): number[] {
  const out: number[] = [];
  for (let s = 0; s < SAMPLES; s++) {
    const from = Math.floor((s * width) / SAMPLES);
    const to = Math.max(from + 1, Math.floor(((s + 1) * width) / SAMPLES));
    let sum = 0;
    for (let x = from; x < to; x++) sum += data[row * width + x]!;
    out.push(sum / (to - from));
  }
  return out;
}

/** One page's edges, or null when it cannot be read. */
export async function pageEdges(body: Buffer): Promise<PageEdges | null> {
  const sharp = await load();
  if (!sharp) return null;
  try {
    const { data, info } = await sharp(body, { limitInputPixels: false }).flatten({ background: '#ffffff' }).greyscale().raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 1 || info.width < 1 || info.height < 2) return null;
    return { width: info.width, top: line(data, info.width, 0), bottom: line(data, info.width, info.height - 1) };
  } catch {
    return null;
  }
}

/**
 * A chapter's verdict, from its pages in order. Null when there is nothing to
 * go on: sharp missing, or fewer than three pages, where a shuffle is too
 * short to tell from a chapter.
 */
export async function chapterOrder(pages: ReadonlyArray<() => Buffer | null>): Promise<OrderVerdict | null> {
  if (pages.length < 3 || !(await load())) return null;
  const edges: Array<PageEdges | null> = [];
  for (const get of pages) {
    const body = get();
    edges.push(body ? await pageEdges(body) : null);
  }
  return judgeOrder(edges);
}

/* ---- placeholders ---- */

/**
 * Pictures sites send in place of a chapter's pages, by SHA-256. A list, not a
 * rule: a single picture standing for a chapter is sometimes a real notice from
 * the group (see `refusal` in `archive.ts`), and only a known placeholder is
 * certainly not the chapter.
 */
const PLACEHOLDERS = new Map<string, string>([
  // Atsumaru's "ATSUMARU · Read it on atsu.moe", 900×1350 PNG, 15,164 bytes.
  ['01c72d88a5f01ed608455c462f3867971f536897a25c5a2c54a5d3c7d0b4cb77', 'Atsumaru'],
]);

export const sha256 = (body: Buffer) => createHash('sha256').update(body).digest('hex');

/** The site whose placeholder this is, or null when it is a page. Cheap: only small pictures are hashed. */
export function placeholderOf(body: Buffer): string | null {
  if (body.length > 64 * 1024) return null;
  return PLACEHOLDERS.get(sha256(body)) ?? null;
}

export const placeholderMessage = (site: string) =>
  `${site} sent its "read it on our site" picture instead of this page, so it was refused`;

export const SCRAMBLED_MESSAGE = 'the source sends this chapter with its pages out of order, so it was refused';
