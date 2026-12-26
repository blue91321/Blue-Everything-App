/**
 * How often a series updates, from the dates its source puts on chapters.
 *
 * Counted by **days something came out**, not by chapters: a source that took a
 * series over puts up a hundred chapters in an afternoon, and that is one
 * release and not a hundred. Measured on this library's 920 linked series,
 * between 7% (TopManhua) and 100% (Omega Scans) of a source's chapters have a
 * day to themselves.
 *
 * The gap is the middle one of the last dozen, so one hiatus does not make a
 * weekly series monthly. Fewer than four release days say nothing, and the
 * answer is null. The weekdays are those with about a third of the recent
 * releases: 179 of 347 weekly series have one clear day, and most of the rest
 * sit across two (a site's midnight falling either side of a release).
 */
import type { SourceChapter } from './sources.js';

export interface Pace {
  /** Days between releases, or null when too few are dated to say. */
  gap: number | null;
  /** The usual weekdays, 0 for Sunday. */
  days: number[];
}

const DAY = 24 * 60 * 60_000;
const RECENT = 13;

/** A date as days since 1970. One at exactly midnight UTC is a day with no time, so it is read as that day and not as the evening before it. */
function dayOf(at: number): number {
  return at % DAY === 0 ? at / DAY : Math.floor((at - new Date(at).getTimezoneOffset() * 60_000) / DAY);
}

export function paceOf(chapters: readonly Pick<SourceChapter, 'number' | 'uploadedAt'>[], now = Date.now()): Pace {
  // Each chapter by its first date: a second translation of an old one is not a release.
  const first = new Map<number, number>();
  for (const c of chapters) {
    if (c.uploadedAt === null || c.uploadedAt > now + DAY || !Number.isFinite(c.number)) continue;
    const had = first.get(c.number);
    if (had === undefined || c.uploadedAt < had) first.set(c.number, c.uploadedAt);
  }
  const days = [...new Set([...first.values()].map(dayOf))].sort((a, b) => a - b).slice(-RECENT);
  if (days.length < 4) return { gap: null, days: [] };
  const gaps = days.slice(1).map((d, i) => d - days[i]!).sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  const gap = gaps.length % 2 ? gaps[mid]! : (gaps[mid - 1]! + gaps[mid]!) / 2;
  const on = new Map<number, number>();
  // 1 January 1970 was a Thursday.
  for (const d of days) on.set((d + 4) % 7, (on.get((d + 4) % 7) ?? 0) + 1);
  return { gap, days: [...on].filter(([, n]) => n >= 2 && n / days.length >= 0.3).map(([d]) => d).sort() };
}
