/**
 * Asking about getting somewhere (2026-11-29): the road route and the public
 * transport timetable. Volunteer services, each with its own manners, kept
 * here; the stations, chargers and parking are Nominatim's (`places.ts`):
 *
 * - **Roads: OSRM on FOSSGIS's server** (`routing.openstreetmap.de`, which
 *   openstreetmap.org's own directions use), a car profile and a foot one. At
 *   most a request a second, and a User-Agent saying who is asking.
 * - **Stations, chargers and parking: Nominatim**, OpenStreetMap's own search,
 *   through the place search's one-a-second queue (`places.ts`). They were the
 *   Overpass API's until it took 37 seconds for a question about one car park
 *   and both public mirrors stopped answering (2026-11-29), which made a
 *   one-mile grocery run take four and a half minutes; Nominatim answered the
 *   same questions in under a second each.
 * - **Public transport: Transitous** (`api.transitous.org`, MOTIS 2), for
 *   open-source, light, non-commercial use, which this is. Its rules: a
 *   User-Agent with the app, its version and a website; a visible link to its
 *   sources (the screen has one under every timetable answer); and
 *   coordinating with them past 720 journey plans a day. A journey here is one
 *   or two plans, asked when you press Find, and kept.
 *
 * Nothing here is asked on a timer or on read. The User-Agent names the
 * project's public page, never a person.
 */
import { readFileSync } from 'node:fs';
import type { LatLon } from './driving.js';
import type { MotisItinerary } from './journeys.js';

const version = (JSON.parse(readFileSync(new URL('../module.json', import.meta.url), 'utf8')) as { version: string }).version;
export const AGENT = `BlueEverything/${version} (personal trip planner; +https://github.com/blue91321/Blue-Everything-App)`;

const ROUTER = 'https://routing.openstreetmap.de';
const TRANSIT = 'https://api.transitous.org/api/v6/plan';

export class RoadsError extends Error {}

/** One queue per service: `fn` starts no sooner than `gapMs` after the last one began. */
function queue(gapMs: number) {
  let last = 0;
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const next = tail.then(async () => {
      const wait = last + gapMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      return fn();
    });
    tail = next.catch(() => undefined);
    return next;
  };
}
const routerTurn = queue(1100);
const transitTurn = queue(1100);

async function asking(what: string, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      headers: { 'User-Agent': AGENT, Accept: 'application/json', ...init.headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new RoadsError(`${what} did not answer`);
  }
}

/* ---- roads ----------------------------------------------------------- */

export interface RoadRoute {
  geometry: LatLon[];
  distanceM: number;
  durationS: number;
}

/** The road route between two points, by car or on foot, or a clear reason there is none. */
export function roadRoute(profile: 'car' | 'foot', from: LatLon, to: LatLon): Promise<RoadRoute> {
  return routerTurn(async () => {
    const coords = `${from[1]},${from[0]};${to[1]},${to[0]}`;
    const url = `${ROUTER}/routed-${profile}/route/v1/driving/${coords}?overview=full&geometries=geojson&alternatives=false&steps=false`;
    const what = profile === 'car' ? 'the road route' : 'the walking route';
    const response = await asking(what, url, {}, 30_000);
    if (response.status === 429) throw new RoadsError(`${what} server is busy; try again in a minute`);
    const body = (await response.json().catch(() => null)) as {
      code?: string;
      message?: string;
      routes?: Array<{ distance?: number; duration?: number; geometry?: { coordinates?: Array<[number, number]> } }>;
    } | null;
    if (body?.code === 'NoRoute' || body?.code === 'NoSegment') throw new RoadsError(`no ${profile === 'car' ? 'road' : 'walking'} route between them`);
    const route = body?.routes?.[0];
    const line = route?.geometry?.coordinates;
    if (!response.ok || !route || !line?.length || typeof route.distance !== 'number' || typeof route.duration !== 'number') {
      throw new RoadsError(`${what} answered ${response.status}${body?.message ? `: ${body.message}` : ''}`);
    }
    return { geometry: line.map(([lon, lat]) => [lat, lon] as LatLon), distanceM: route.distance, durationS: route.duration };
  });
}

/* ---- public transport ------------------------------------------------ */

export interface TransitAsk {
  from: LatLon;
  to: LatLon;
  at: number;
  arriveBy: boolean;
  /** Drive to the first stop and park there, instead of walking to it. */
  parkAndRide: boolean;
}

/** Journeys by public transport, walking to and from the stops (or driving to the first). */
export function transitPlan(ask: TransitAsk): Promise<MotisItinerary[]> {
  return transitTurn(async () => {
    const q = new URLSearchParams({
      fromPlace: `${ask.from[0]},${ask.from[1]}`,
      toPlace: `${ask.to[0]},${ask.to[1]}`,
      time: new Date(ask.at).toISOString(),
      arriveBy: String(ask.arriveBy),
      numItineraries: '4',
      // Walking and driving on their own come from the road router; only timetabled ways here.
      directModes: '',
      preTransitModes: ask.parkAndRide ? 'CAR_PARKING' : 'WALK',
      postTransitModes: 'WALK',
      maxPreTransitTime: ask.parkAndRide ? '2700' : '1200',
      maxPostTransitTime: '1200',
      withFares: 'true',
      detailedTransfers: 'false',
    });
    const response = await asking('the public transport planner', `${TRANSIT}?${q}`, {}, 45_000);
    if (response.status === 429) throw new RoadsError('the public transport planner is busy; try again in a minute');
    const body = (await response.json().catch(() => null)) as { itineraries?: MotisItinerary[]; error?: string } | null;
    if (!response.ok) throw new RoadsError(`the public transport planner answered ${response.status}${body?.error ? `: ${body.error}` : ''}`);
    return Array.isArray(body?.itineraries) ? body.itineraries : [];
  });
}
