/**
 * Which sources might have a series, and which copy of a chapter should
 * replace one kept short (2026-11-26). No imports, so `manga-check` asserts
 * the rules directly; the server gathers the evidence (`server/likely-sources.ts`,
 * `replacementsFor` in `routes/shared.ts`).
 *
 * ### A site is matched by its name, with the generic words taken off
 *
 * The evidence names sites and groups in several spellings: a scanlator on an
 * aggregator's chapter list ("Asura", "QI"), a linked server's source ("Asura
 * Scans (EN)"), a group on MangaUpdates ("Asura Scans"), and the extension
 * ("Asura Scans", "TopManhua.net", "Webtoons.com"). `siteKey` folds each to the
 * part that is the name: lower case, a bracketed aside and a web address's
 * ending dropped, anything not a letter or digit dropped, then the words every
 * group puts after its name ("Scans", "Comics", "Team") and a plural `s`.
 * Two names are the same site only when the keys are equal: a key found
 * *inside* another is not enough, or "Qi" would match every site with a "qi"
 * in it.
 */

/** Words a group's name ends in that say nothing about which group it is. Longest first, so "scanlations" goes before "scans". */
const GENERIC = ['scanlations', 'scanlation', 'translations', 'scans', 'scan', 'comics', 'comic', 'team', 'tl'];

export function siteKey(name: string): string {
  let s = name.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
  s = s.replace(/\.(com|net|org|io|xyz|co|me|to|cc|gg|site|online|fun|top|info|app)\b/g, ' ');
  let key = s.replace(/[^a-z0-9]+/g, '');
  for (let changed = true; changed; ) {
    changed = false;
    for (const word of GENERIC) {
      if (key.length > word.length + 1 && key.endsWith(word)) {
        key = key.slice(0, -word.length);
        changed = true;
        break;
      }
    }
  }
  if (key.length > 4 && key.endsWith('s')) key = key.slice(0, -1);
  return key;
}

/** One piece of evidence that a site has the series: whose word it is, and how much it counts. */
export interface Hint {
  /** The site or group as the evidence names it. */
  name: string;
  /** Said under the extension: "QI posts its chapters (104 on Atsumaru)". */
  why: string;
  /** 3 for a linked server having it, 2 for a group posting it. */
  weight: number;
}

export interface ExtensionLike {
  pkg: string;
  name: string;
  installed: boolean;
}

export interface Suggestion {
  pkg: string;
  why: string[];
  score: number;
}

/**
 * The extensions not installed that the evidence points at, strongest first.
 * One installed already is left out: the comparison asked it, and it either
 * has the series or calls it something else. `unmatched` is the groups and
 * sites no extension answers to, said rather than dropped, since a group with
 * its own site and no extension is worth knowing about too.
 */
export function suggestExtensions(
  extensions: readonly ExtensionLike[],
  hints: readonly Hint[]
): { suggestions: Suggestion[]; installed: string[]; unmatched: string[] } {
  const byKey = new Map<string, Hint[]>();
  for (const h of hints) {
    const key = siteKey(h.name);
    if (key.length < 2) continue;
    const list = byKey.get(key) ?? [];
    if (!list.some((x) => x.why === h.why)) list.push(h);
    byKey.set(key, list);
  }
  const suggestions: Suggestion[] = [];
  const installed: string[] = [];
  const answered = new Set<string>();
  const suggested = new Set<string>();
  /*
   * A name an installed extension answers to is explained by it, and another
   * extension of the same key is not suggested for it: Atsumaru's "Webtoon" is
   * the official Webtoons, installed as Webtoons.com, not the "Webtoon Scan"
   * aggregator that folds to the same key.
   */
  for (const e of extensions) {
    const key = siteKey(e.name);
    if (!e.installed || !byKey.has(key)) continue;
    answered.add(key);
    installed.push(e.name);
  }
  for (const e of extensions) {
    const key = siteKey(e.name);
    const found = byKey.get(key);
    if (!found || e.installed || answered.has(key)) continue;
    suggested.add(key);
    suggestions.push({ pkg: e.pkg, why: found.map((h) => h.why), score: found.reduce((sum, h) => sum + h.weight, 0) });
  }
  suggestions.sort((a, b) => b.score - a.score || a.pkg.localeCompare(b.pkg));
  const unmatched = [...byKey.entries()].filter(([key]) => !answered.has(key) && !suggested.has(key)).map(([, list]) => list[0]!.name);
  return { suggestions, installed: [...new Set(installed)], unmatched: [...new Set(unmatched)] };
}

/* ---- replacing a kept chapter ---- */

export interface Candidate {
  /** Where it is, for the screen: "Atsumaru (EN), Vortex's edition", "Ann's Local collection". */
  label: string;
  pages: number;
  /** The series' own source, which wins a tie: it is the copy the rest of the series came from. */
  own: boolean;
}

/** A copy with at least this share of its neighbours' usual page count looks whole. */
export const WHOLE_SHARE = 0.75;

/**
 * The copies of a chapter that would be better than the one kept, best first.
 *
 * Only those with more pages than it: a chapter cut short is short in pages.
 * Then, **among the ones that look whole** (at least `WHOLE_SHARE` of
 * `typical`, the page count its kept neighbours usually have), the series' own
 * source first, then most pages; the rest after, most pages first.
 *
 * Most pages alone was the first rule, and it took MangaFire's 119 slices of
 * Prismatic Mage 104, 800 pixels wide, over Atsumaru's own editions at 45 and
 * 22, where the rest of the series is 900 to 1,532 wide. The chapter was whole
 * either way (the slices add up to about the height of 103), but one from the
 * source the rest came from matches them. Without neighbours to go by, every
 * copy longer than the kept one is taken to look whole.
 */
export function rankReplacements<T extends Candidate>(candidates: readonly T[], kept: number, typical: number | null = null): T[] {
  const whole = (c: Candidate) => typical === null || c.pages >= typical * WHOLE_SHARE;
  return candidates
    .filter((c) => c.pages > kept)
    .sort(
      (a, b) =>
        Number(whole(b)) - Number(whole(a)) ||
        (whole(a) ? Number(b.own) - Number(a.own) : 0) ||
        b.pages - a.pages ||
        Number(b.own) - Number(a.own) ||
        a.label.localeCompare(b.label)
    );
}

/** The page count a chapter's kept neighbours usually have (within three numbers either side), or null with fewer than two. */
export function typicalPages(neighbours: ReadonlyArray<{ number: number; pages: number }>, number: number): number | null {
  const near = neighbours
    .filter((n) => n.number !== number && Math.abs(n.number - number) <= 3 && n.pages > 0)
    .map((n) => n.pages)
    .sort((x, y) => x - y);
  if (near.length < 2) return null;
  const mid = Math.floor(near.length / 2);
  return near.length % 2 ? near[mid]! : (near[mid - 1]! + near[mid]!) / 2;
}
