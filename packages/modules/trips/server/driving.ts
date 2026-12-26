/**
 * Driving, the rules (2026-11-29): a route's shape, which stations are on the
 * way, the longest stretch without one, what a station says about itself, and
 * whether a destination is somebody's home. No network and no store here, so
 * `trips-check` can drive all of it; `roads.ts` does the asking.
 *
 * ### Where the data comes from, and why it is asked so rarely
 *
 * The road route is OSRM on FOSSGIS's server (`routing.openstreetmap.de`, the
 * one openstreetmap.org's own directions use); the stations, chargers, parking
 * and what is at the destination are OpenStreetMap's, through Nominatim, its
 * own search (2026-11-29; they were the Overpass API's until it took half a
 * minute a question and the public mirrors stopped answering). Both are
 * volunteer servers that ask for one request a second at most and for answers
 * to be kept, so a drive is looked up **once, when it is added**, and again
 * only when you press Look again or change the car. Never on a timer, never
 * on read.
 *
 * ### Stations along the way
 *
 * The route is cut into boxes (`corridorBoxes`) and each is searched for
 * `[amenity=fuel]` or `[amenity=charging_station]`. Each station found is
 * placed on the full route by projecting it onto the nearest segment
 * (`locate`), which gives how far along the drive it is and how far off the
 * road, and kept only within `CORRIDOR_M` of it: a box takes in more than the
 * corridor around a road that runs across it.
 *
 * ### Is the destination residential?
 *
 * Asked so parking is looked for at a museum and not at a friend's house:
 * Nominatim's reverse lookup says what is at the point (`reverseCounts`). A
 * shop, an office, a restaurant, a hotel, a stadium or an airport is somewhere
 * people go, and **somewhere people go wins**. Then a house, a block of flats,
 * a bare street address or a residential street is a home. Anything else
 * (open country, a park road) is not, so parking is looked for there.
 */

export type LatLon = [number, number];

export type StationKind = 'fuel' | 'charging' | 'parking';

export interface Station {
  /** OpenStreetMap's id, `node/123`: stable between lookups, and how it is linked. */
  id: string;
  kind: StationKind;
  name: string | null;
  lat: number;
  lon: number;
  /** Along a drive: km from its start. For parking: km from the destination. */
  atKm: number;
  /** How far off the road, km. 0 for parking. */
  offKm: number;
  /** What it says about itself, in a few words each: "open 24 hours", "CCS × 4", "paid". */
  details: string[];
}

/** Everything within this of the road counts as on the way. */
export const CORRIDOR_M: Record<'fuel' | 'charging', number> = { fuel: 1000, charging: 2000 };
/** The most vertices a route is kept with, for drawing it. */
export const STORED_POINTS = 800;
/** Parking looked for within this of the destination, and how many are kept. */
export const PARKING_M = 1000;
export const PARKING_KEPT = 12;
/** A stretch this long with no station is pointed out. */
export const GAP_WORTH_SAYING_KM: Record<'fuel' | 'charging', number> = { fuel: 120, charging: 150 };

const RADIUS_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export function km(a: LatLon, b: LatLon): number {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance from the start to each vertex, km. */
export function cumulativeKm(route: readonly LatLon[]): number[] {
  const out = [0];
  for (let i = 1; i < route.length; i++) out.push(out[i - 1]! + km(route[i - 1]!, route[i]!));
  return out;
}

/**
 * At most `max` vertices, spread evenly by distance, always keeping the first
 * and the last. A route already that short comes back as it is.
 */
export function thin(route: readonly LatLon[], max: number): LatLon[] {
  if (route.length <= max) return [...route];
  const along = cumulativeKm(route);
  const total = along.at(-1)!;
  const out: LatLon[] = [route[0]!];
  let next = 1;
  for (let i = 1; i < route.length - 1 && out.length < max - 1; i++) {
    if (along[i]! >= (total * next) / (max - 1)) {
      out.push(route[i]!);
      while ((total * next) / (max - 1) <= along[i]!) next++;
    }
  }
  out.push(route.at(-1)!);
  return out;
}

/**
 * Where a point is on a route: km from the start of the nearest point on the
 * road, and km off it. Each segment is flattened around its own latitude,
 * which is exact enough at the length of a road segment.
 */
export function locate(route: readonly LatLon[], along: readonly number[], p: LatLon): { atKm: number; offKm: number } {
  if (route.length === 1) return { atKm: 0, offKm: km(route[0]!, p) };
  let best = { atKm: 0, offKm: Number.POSITIVE_INFINITY };
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!;
    const b = route[i]!;
    const scale = Math.cos(rad((a[0] + b[0]) / 2));
    const ax = a[1] * scale;
    const bx = b[1] * scale;
    const px = p[1] * scale;
    const dx = bx - ax;
    const dy = b[0] - a[0];
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (p[0] - a[0]) * dy) / length));
    const foot: LatLon = [a[0] + t * dy, a[1] + t * (b[1] - a[1])];
    const off = km(foot, p);
    if (off < best.offKm) best = { atKm: along[i - 1]! + t * (along[i]! - along[i - 1]!), offKm: off };
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* What a station says about itself                                    */
/* ------------------------------------------------------------------ */

export interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  /** The element's extent, from a search's bounding box. */
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number };
  tags?: Record<string, string>;
}

/* ------------------------------------------------------------------ */
/* An airport's terminal (2026-11-29)                                  */
/* ------------------------------------------------------------------ */

/*
 * An airport's listed position is the middle of the airfield, which at DEN is
 * a mile from the terminal: the timetable found no train from there at all,
 * and a drive would end at a service road. So the ground on either side of a
 * flight goes to the terminal, searched for once an airport and kept.
 */

/** Concourses and piers are tagged as terminals too, but nobody is dropped off at one. */
const NOT_THE_DOOR = /concourse|pier|gate|satellite|cargo/i;

/**
 * The terminal to go to: the largest whose name is not a concourse's (DEN's
 * Concourse B is bigger than the Jeppesen Terminal, where the train and the
 * kerb are), else the largest of any. Null when the map has none.
 */
export function pickTerminal(elements: readonly OsmElement[]): { lat: number; lon: number; name: string | null } | null {
  const sized = elements
    .filter((e) => e.bounds)
    .map((e) => {
      const b = e.bounds!;
      return { e, area: (b.maxlat - b.minlat) * (b.maxlon - b.minlon), lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 };
    })
    .sort((a, b) => b.area - a.area);
  const door = sized.find((x) => x.e.tags?.name && !NOT_THE_DOOR.test(x.e.tags.name)) ?? sized.find((x) => !NOT_THE_DOOR.test(x.e.tags?.name ?? '')) ?? sized[0];
  return door ? { lat: door.lat, lon: door.lon, name: door.e.tags?.name ?? null } : null;
}

const SOCKETS: Array<[string, string]> = [
  ['type2_combo', 'CCS'],
  ['nacs', 'NACS'],
  ['tesla_supercharger', 'Tesla'],
  ['chademo', 'CHAdeMO'],
  ['type2', 'Type 2'],
  ['type1', 'J1772'],
  ['type1_combo', 'CCS1'],
];

/** "150 kW" from "150 kW", "150kW", "150000 W" or "150". */
function kilowatts(value: string | undefined): number | null {
  if (!value) return null;
  const match = /([\d.]+)\s*(kw|w)?/i.exec(value);
  if (!match) return null;
  const n = Number(match[1]);
  if (!Number.isFinite(n)) return null;
  return match[2]?.toLowerCase() === 'w' ? n / 1000 : n;
}

/** A few words each, in the order somebody choosing a stop would want them. */
export function describe(kind: StationKind, tags: Record<string, string> = {}): { name: string | null; details: string[] } {
  const details: string[] = [];
  const name = tags.name ?? tags.brand ?? tags.operator ?? null;
  const yes = (key: string) => tags[key] === 'yes';
  if (kind === 'fuel') {
    if (tags.brand && tags.brand !== name) details.push(tags.brand);
    if (tags.opening_hours === '24/7') details.push('open 24 hours');
    if (yes('fuel:diesel')) details.push('diesel');
    if (yes('fuel:lpg')) details.push('LPG');
    if (yes('fuel:e85')) details.push('E85');
    if (tags.shop === 'convenience' || yes('shop')) details.push('shop');
  } else if (kind === 'charging') {
    if (tags.network && tags.network !== name) details.push(tags.network);
    let fastest: number | null = kilowatts(tags['charging_station:output']);
    for (const [key, label] of SOCKETS) {
      const count = tags[`socket:${key}`];
      if (!count || count === 'no') continue;
      details.push(/^\d+$/.test(count) ? `${label} × ${count}` : label);
      const output = kilowatts(tags[`socket:${key}:output`]);
      if (output !== null && (fastest === null || output > fastest)) fastest = output;
    }
    if (fastest !== null) details.push(`up to ${Math.round(fastest)} kW`);
    if (tags.fee === 'no') details.push('free');
    if (tags.opening_hours === '24/7') details.push('open 24 hours');
    if (tags.access && tags.access !== 'yes' && tags.access !== 'public') details.push(`${tags.access} only`);
  } else {
    const shape: Record<string, string> = {
      'multi-storey': 'garage',
      underground: 'underground',
      surface: 'lot',
      street_side: 'street',
      lane: 'street',
      rooftop: 'rooftop',
    };
    if (tags.parking && shape[tags.parking]) details.push(shape[tags.parking]!);
    if (tags.fee === 'yes') details.push('paid');
    if (tags.fee === 'no') details.push('free');
    if (tags.capacity && /^\d+$/.test(tags.capacity)) details.push(`${tags.capacity} spaces`);
    if (tags.access === 'customers') details.push('customers only');
    if (tags.maxstay) details.push(`up to ${tags.maxstay}`);
    if (tags['capacity:charging'] && /^\d+$/.test(tags['capacity:charging'])) details.push(`${tags['capacity:charging']} with charging`);
  }
  return { name, details };
}

const positionOf = (e: OsmElement): LatLon | null => {
  const lat = e.lat ?? e.center?.lat;
  const lon = e.lon ?? e.center?.lon;
  return typeof lat === 'number' && typeof lon === 'number' ? [lat, lon] : null;
};

/** The stations found that are really on the way, in order along it. */
export function stationsAlong(elements: readonly OsmElement[], kind: 'fuel' | 'charging', route: readonly LatLon[]): Station[] {
  const along = cumulativeKm(route);
  const limit = CORRIDOR_M[kind] / 1000;
  const seen = new Set<string>();
  const out: Station[] = [];
  /*
   * The route in pieces of 200 points, each with the box it lies in, so a
   * station is placed on the pieces it is near and not on all of a road across
   * a country: a thousand stations on 60,000 points held the server for 1.7s.
   */
  const pieces: Array<{ from: number; box: Box }> = [];
  for (let from = 0; from === 0 || from < route.length - 1; from += 200) {
    const part = route.slice(from, from + 201);
    if (part.length === 0) break;
    const lats = part.map((p) => p[0]);
    const lons = part.map((p) => p[1]);
    const pad = aroundBox([Math.max(...lats.map(Math.abs)), 0], CORRIDOR_M[kind]);
    pieces.push({ from, box: { west: Math.min(...lons) + pad.west, east: Math.max(...lons) + pad.east, south: Math.min(...lats) - pad.east, north: Math.max(...lats) + pad.east } });
  }
  for (const e of elements) {
    const at = positionOf(e);
    const id = `${e.type}/${e.id}`;
    if (!at || seen.has(id)) continue;
    seen.add(id);
    let where = { atKm: 0, offKm: Number.POSITIVE_INFINITY };
    for (const { from, box } of pieces) {
      if (at[1] < box.west || at[1] > box.east || at[0] < box.south || at[0] > box.north) continue;
      const here = locate(route.slice(from, from + 201), along.slice(from, from + 201), at);
      if (here.offKm < where.offKm) where = here;
    }
    if (where.offKm > limit) continue;
    out.push({ id, kind, ...describe(kind, e.tags), lat: at[0], lon: at[1], atKm: where.atKm, offKm: where.offKm });
  }
  return out.sort((a, b) => a.atKm - b.atKm);
}

/** Parking near the destination, nearest first, the closest `PARKING_KEPT`. */
export function parkingNear(elements: readonly OsmElement[], destination: LatLon): Station[] {
  const seen = new Set<string>();
  const out: Station[] = [];
  for (const e of elements) {
    const at = positionOf(e);
    const id = `${e.type}/${e.id}`;
    // Private car parks are on the map too; somebody visiting cannot use one.
    if (!at || seen.has(id) || e.tags?.amenity !== 'parking' || /^(private|no)$/.test(e.tags.access ?? '')) continue;
    seen.add(id);
    const away = km(destination, at);
    // A search box's corners are further than its sides: keep to the circle.
    if (away > PARKING_M / 1000) continue;
    out.push({ id, kind: 'parking', ...describe('parking', e.tags), lat: at[0], lon: at[1], atKm: away, offKm: 0 });
  }
  return out.sort((a, b) => a.atKm - b.atKm).slice(0, PARKING_KEPT);
}

/**
 * The longest stretch with no station, start and end of the drive included:
 * the one number that says whether this road needs planning. Null for a drive
 * with no length.
 */
export function longestGap(stations: readonly Station[], totalKm: number): { fromKm: number; toKm: number; km: number } | null {
  if (!(totalKm > 0)) return null;
  const marks = [0, ...stations.map((s) => s.atKm).filter((a) => a >= 0 && a <= totalKm), totalKm].sort((a, b) => a - b);
  let best = { fromKm: 0, toKm: totalKm, km: 0 };
  for (let i = 1; i < marks.length; i++) {
    const length = marks[i]! - marks[i - 1]!;
    if (length > best.km) best = { fromKm: marks[i - 1]!, toKm: marks[i]!, km: length };
  }
  return best;
}

/** See the header: somewhere people go wins, then homes or a residential area. */
export function isResidential(counts: { residentialArea: number; homes: number; destinations: number }): boolean {
  if (counts.destinations > 0) return false;
  return counts.homes > 0 || counts.residentialArea > 0;
}

/* ------------------------------------------------------------------ */
/* The questions, as Nominatim searches (2026-11-29)                   */
/* ------------------------------------------------------------------ */

/** A search area for Nominatim's `viewbox`, in degrees. */
export interface Box {
  west: number;
  south: number;
  east: number;
  north: number;
}

const KM_PER_DEG = 111.32;

/** The box `metres` around a point. */
export function aroundBox(at: LatLon, metres: number): Box {
  const dLat = metres / 1000 / KM_PER_DEG;
  const dLon = dLat / Math.max(0.05, Math.cos((at[0] * Math.PI) / 180));
  return { west: at[1] - dLon, south: at[0] - dLat, east: at[1] + dLon, north: at[0] + dLat };
}

/** Nominatim's `viewbox` value. */
export const viewbox = (b: Box) => [b.west, b.north, b.east, b.south].map((n) => n.toFixed(5)).join(',');

/** A search answers at most this many, so a box is kept small enough that a busy stretch of road rarely fills one. */
export const BOX_KM = 20;
/** And a road trip is asked in at most this many boxes, each a second apart: a long one gets longer boxes. */
export const MOST_BOXES = 25;

/**
 * The boxes that cover a route's corridor: the route cut into pieces of
 * `BOX_KM` (longer for a very long drive, so never more than `MOST_BOXES`),
 * each piece's extent widened by the corridor. Every station found is then
 * placed on the route by `stationsAlong`, which drops what a box took in off
 * the corridor.
 */
export function corridorBoxes(route: readonly LatLon[], kind: 'fuel' | 'charging'): Box[] {
  if (route.length === 0) return [];
  const along = cumulativeKm(route);
  const total = along.at(-1) ?? 0;
  // One fewer than the most, since each box ends at the last route point inside its length and so covers a little less.
  const piece = Math.max(BOX_KM, total / (MOST_BOXES - 1));
  const boxes: Box[] = [];
  let start = 0;
  while (start < route.length) {
    let end = start;
    while (end + 1 < route.length && along[end + 1]! - along[start]! <= piece) end++;
    if (end === start && end + 1 < route.length) end++;
    const part = route.slice(start, end + 1);
    const lats = part.map((p) => p[0]);
    const lons = part.map((p) => p[1]);
    const middle: LatLon = [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lons) + Math.max(...lons)) / 2];
    const pad = aroundBox(middle, CORRIDOR_M[kind]);
    const dLat = (pad.north - pad.south) / 2;
    const dLon = (pad.east - pad.west) / 2;
    boxes.push({ west: Math.min(...lons) - dLon, south: Math.min(...lats) - dLat, east: Math.max(...lons) + dLon, north: Math.max(...lats) + dLat });
    if (end >= route.length - 1) break;
    start = end;
  }
  return boxes;
}

/** One row of a Nominatim answer with `extratags`, as much of it as is read here. */
export interface NominatimRow {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  name?: string;
  addresstype?: string;
  /** [south, north, west, east], as strings. */
  boundingbox?: string[];
  extratags?: Record<string, string> | null;
}

/**
 * Nominatim's rows in the shape the rules above read (an OpenStreetMap
 * element and its tags), so the same `stationsAlong`, `parkingNear` and
 * `pickTerminal` serve whichever service answered.
 */
export function fromNominatim(rows: readonly NominatimRow[]): OsmElement[] {
  const out: OsmElement[] = [];
  for (const r of rows) {
    const lat = Number(r.lat);
    const lon = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || typeof r.osm_id !== 'number') continue;
    const tags: Record<string, string> = { ...(r.extratags ?? {}) };
    if (r.category && r.type) tags[r.category] = r.type;
    if (r.name) tags.name = r.name;
    const b = (r.boundingbox ?? []).map(Number);
    out.push({
      type: r.osm_type ?? 'node',
      id: r.osm_id,
      lat,
      lon,
      tags,
      ...(b.length === 4 && b.every(Number.isFinite) ? { bounds: { minlat: b[0]!, maxlat: b[1]!, minlon: b[2]!, maxlon: b[3]! } } : {}),
    });
  }
  return out;
}

const DESTINATION_CATEGORIES = new Set(['shop', 'tourism', 'office', 'aeroway', 'healthcare', 'craft', 'railway', 'public_transport']);
const DESTINATION_AMENITIES = new Set(
  'restaurant|cafe|fast_food|bar|pub|biergarten|cinema|theatre|arts_centre|hospital|clinic|university|college|school|library|townhall|place_of_worship|marketplace|community_centre|events_venue|conference_centre|exhibition_centre|nightclub|bank|pharmacy|doctors|dentist|courthouse|police|post_office|casino|ice_cream|food_court|fuel|charging_station|parking'.split('|')
);
const DESTINATION_LEISURE = new Set('stadium|sports_centre|water_park|fitness_centre|amusement_arcade|bowling_alley|golf_course|marina|park|nature_reserve|beach_resort'.split('|'));
const DESTINATION_BUILDINGS = new Set(
  'commercial|retail|office|industrial|hotel|stadium|church|cathedral|hospital|school|university|train_station|transportation|civic|public|supermarket|warehouse'.split('|')
);
const HOMES = new Set('house|residential|apartments|detached|semidetached_house|terrace|bungalow|dormitory|duplex'.split('|'));

/**
 * The counts `isResidential` reads, from what Nominatim's reverse lookup says
 * is at the point: a shop, a restaurant, a museum or a hotel is somewhere
 * people go; a house, a block of flats or a bare street address is a home; a
 * residential street or area is a residential area. Null when it said
 * nothing.
 */
export function reverseCounts(row: NominatimRow | null): { residentialArea: number; homes: number; destinations: number } | null {
  if (!row || !row.category) return null;
  const c = row.category;
  const t = row.type ?? '';
  const destination =
    DESTINATION_CATEGORIES.has(c) ||
    (c === 'amenity' && DESTINATION_AMENITIES.has(t)) ||
    (c === 'leisure' && DESTINATION_LEISURE.has(t)) ||
    (c === 'building' && DESTINATION_BUILDINGS.has(t));
  const home = (c === 'building' && HOMES.has(t)) || (c === 'place' && t === 'house');
  const area = (c === 'landuse' && t === 'residential') || (c === 'highway' && (t === 'residential' || t === 'living_street')) || row.addresstype === 'residential';
  return { residentialArea: area ? 1 : 0, homes: home ? 1 : 0, destinations: destination ? 1 : 0 };
}
