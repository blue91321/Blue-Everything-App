/**
 * Planning a journey: ask every way that was ticked, and turn what comes back
 * into options to compare (2026-11-29). Each way is asked on its own, and one
 * that fails says why in `problems` without costing the others: no timetable
 * covering a rural road is no reason to lose the drive.
 *
 * Each request goes through its service's queue (`roads.ts`, and `places.ts`
 * for Nominatim): the drive, the walk, public transport, park and ride, what
 * is at the destination and the parking near it, and the stations along the
 * drive, one search per 20 km box of it (at most 25). Asked when Find or Look again is pressed, and kept in the trip.
 *
 * A journey with stops is planned a stretch at a time (`planJourney`), each
 * stretch starting when the one before it arrives. Picking another way for
 * one stretch moves the times of the stretches after it: a drive or a walk is
 * moved without asking again (`shiftOption`), and only a timetable is asked
 * again, since the bus at ten is not the bus at nine.
 */
import {
  aroundBox,
  corridorBoxes,
  fromNominatim,
  isResidential,
  PARKING_M,
  parkingNear,
  pickTerminal,
  reverseCounts,
  STORED_POINTS,
  stationsAlong,
  thin,
  type LatLon,
  type OsmElement,
  type Station,
} from './driving.js';
import { fuelCost, leaveTime, pickOf, rank, roadOption, shiftOption, transitOption, type CostSettings, type Mode, type Option } from './journeys.js';
import { findWithin, PlaceSearchError, whatIsAt } from './places.js';
import { roadRoute, RoadsError, transitPlan } from './roads.js';
import { AFTER_LANDING_MS, chainOrder } from './stops.js';
import type { Airport, Flight, Journey, Section, Store } from './store.js';

export interface Spot {
  name: string;
  lat: number;
  lon: number;
}

export interface JourneyAsk {
  from: Spot;
  to: Spot;
  at: number;
  arriveBy: boolean;
  modes: Mode[];
  vehicle: 'gas' | 'electric';
  parkingAnyway: boolean;
}

export interface Planned {
  options: Option[];
  stations: Station[];
  parking: Station[] | null;
  residential: boolean | null;
  problems: string[];
}

/** A walk this long is not offered: it would only ever be "cheapest" in a way nobody means. */
export const LONGEST_WALK_S = 3 * 3600;
/** The timetable answers with every departure in a window; these are enough to choose from. */
export const KEPT: Record<'transit' | 'park-ride', number> = { transit: 4, 'park-ride': 2 };
/** Park and ride whose drive is shorter than this is a walk with a car in it: not offered. */
export const SHORTEST_PARK_AND_RIDE_KM = 2;

const drivenKm = (o: Option) => o.legs.filter((l) => l.mode === 'drive').reduce((sum, l) => sum + (l.distanceKm ?? 0), 0);

/** The ways whose answer depends on the time, and the words their problems start with. */
const TIMETABLED = ['Public transport', 'Park and ride'];

const why = (error: unknown) => (error instanceof RoadsError || error instanceof PlaceSearchError ? error.message : 'something went wrong asking');
const at = (s: Spot): LatLon => [s.lat, s.lon];

/**
 * Ask every way for one stretch. With `keep`, the stretch is only being moved
 * to another time: its road ways, stations and parking are kept and moved,
 * and only the timetable is asked again.
 */
export async function plan(ask: JourneyAsk, costs: CostSettings, keep?: Planned): Promise<Planned> {
  if (keep) return retime(ask, costs, keep);
  const out: Planned = { options: [], stations: [], parking: null, residential: null, problems: [] };
  const ends = { from: ask.from.name, to: ask.to.name };
  const when = { at: ask.at, arriveBy: ask.arriveBy };

  if (ask.modes.includes('drive')) {
    try {
      const route = await roadRoute('car', at(ask.from), at(ask.to));
      const geometry = thin(route.geometry, STORED_POINTS);
      const distanceKm = route.distanceM / 1000;

      // The destination first: whether it is a home decides the parking note on the cost, and whether to look.
      try {
        const counts = reverseCounts(await whatIsAt(ask.to.lat, ask.to.lon));
        out.residential = counts ? isResidential(counts) : null;
        if (!out.residential || ask.parkingAnyway) {
          out.parking = parkingNear(fromNominatim(await findWithin('[amenity=parking]', aroundBox(at(ask.to), PARKING_M))), at(ask.to));
        }
      } catch (error) {
        out.problems.push(`Parking: ${why(error)}`);
      }

      out.options.push(
        roadOption('drive', { ...route, geometry }, ends, when, {
          amount: fuelCost(distanceKm, ask.vehicle, costs),
          currency: costs.currency,
          estimate: true,
          note: out.residential === false ? 'plus parking' : null,
        })
      );

      const kind = ask.vehicle === 'electric' ? 'charging' : 'fuel';
      try {
        const found: OsmElement[] = [];
        for (const box of corridorBoxes(route.geometry, kind)) {
          found.push(...fromNominatim(await findWithin(kind === 'fuel' ? '[amenity=fuel]' : '[amenity=charging_station]', box)));
        }
        out.stations = stationsAlong(found, kind, route.geometry);
      } catch (error) {
        out.problems.push(`${kind === 'fuel' ? 'Gas stations' : 'Chargers'}: ${why(error)}`);
      }
    } catch (error) {
      out.problems.push(`Driving: ${why(error)}`);
    }
  }

  if (ask.modes.includes('walk')) {
    try {
      const route = await roadRoute('foot', at(ask.from), at(ask.to));
      if (route.durationS > LONGEST_WALK_S) {
        out.problems.push(`Walking: about ${Math.round(route.durationS / 3600)} hours, so it is left out`);
      } else {
        out.options.push(roadOption('walk', { ...route, geometry: thin(route.geometry, STORED_POINTS) }, ends, when, { amount: 0, currency: costs.currency, estimate: false, note: null }));
      }
    } catch (error) {
      out.problems.push(`Walking: ${why(error)}`);
    }
  }

  await timetabled(ask, costs, out);
  return out;
}

async function retime(ask: JourneyAsk, costs: CostSettings, keep: Planned): Promise<Planned> {
  const when = { at: ask.at, arriveBy: ask.arriveBy };
  const out: Planned = {
    options: keep.options.filter((o) => o.mode === 'drive' || o.mode === 'walk').map((o) => shiftOption(o, when)),
    stations: keep.stations,
    parking: keep.parking,
    residential: keep.residential,
    problems: keep.problems.filter((p) => !TIMETABLED.some((t) => p.startsWith(t))),
  };
  await timetabled(ask, costs, out);
  return out;
}

async function timetabled(ask: JourneyAsk, costs: CostSettings, out: Planned): Promise<void> {
  const ends = { from: ask.from.name, to: ask.to.name };
  for (const parkAndRide of [false, true]) {
    if (!ask.modes.includes(parkAndRide ? 'park-ride' : 'transit')) continue;
    const label = TIMETABLED[parkAndRide ? 1 : 0]!;
    try {
      const itineraries = await transitPlan({ from: at(ask.from), to: at(ask.to), at: ask.at, arriveBy: ask.arriveBy, parkAndRide });
      const found = itineraries
        .map((it, i) => transitOption(it, i, ask.vehicle, costs, ends))
        .filter((o): o is Option => o !== null)
        // Park and ride that never drives, or barely, is plain transit, which is asked for itself.
        .filter((o) => !parkAndRide || (o.mode === 'park-ride' && drivenKm(o) >= SHORTEST_PARK_AND_RIDE_KM))
        .sort((a, b) => a.arrives - b.arrives || a.durationS - b.durationS)
        .slice(0, KEPT[parkAndRide ? 'park-ride' : 'transit'])
        .map((o, i) => ({ ...o, id: `${parkAndRide ? 'park-ride' : 'transit'}-${i}` }));
      if (found.length === 0) {
        out.problems.push(parkAndRide ? `${label}: none worth driving to for this trip` : `${label}: no timetabled way found for that time`);
      }
      out.options.push(...found);
    } catch (error) {
      out.problems.push(`${label}: ${why(error)}`);
    }
  }
}

/**
 * Plan a whole journey, stretch by stretch, or with `only` move just those
 * stretches to their new times (after a pick changed further up the chain).
 * Returns the sections; the caller writes them.
 */
export async function planJourney(
  j: Journey,
  costs: CostSettings,
  flights: readonly Flight[],
  leadMinutes: (f: Flight) => number,
  terminals: Store['terminals'],
  only?: ReadonlySet<number>
): Promise<{ sections: Section[]; stops: Journey['stops'] }> {
  const sections = j.sections.map((x) => ({ ...x }));
  const flightOf = (x: Section) => flights.find((f) => f.id === x.flightId) ?? null;
  // The ground either side of a flight goes to the terminal, not the middle of the airfield.
  const stops = j.stops.map((s) => ({ ...s }));
  for (const [i, x] of sections.entries()) {
    const f = flightOf(x);
    if (!f) continue;
    for (const [at, airport] of [[i, f.from], [i + 1, f.to]] as const) {
      const door = await terminalOf(airport, terminals);
      if (door) stops[at] = { ...stops[at]!, lat: door.lat, lon: door.lon };
    }
  }
  const order = chainOrder(
    sections.map((x) => x.flightId !== null),
    j.at !== null && j.arriveBy
  );
  const base = j.at ?? Date.now();

  const one = async (i: number, when: { at: number; arriveBy: boolean }) => {
    const current = sections[i]!;
    if (only && !only.has(i)) return;
    const from = stops[i]!;
    const to = stops[i + 1]!;
    if (j.modes.length === 0) {
      sections[i] = { ...current, options: [], problems: [`Pick a way to get from ${from.name} to ${to.name}`] };
      return;
    }
    const ask: JourneyAsk = { from, to, at: when.at, arriveBy: when.arriveBy, modes: j.modes, vehicle: j.vehicle, parkingAnyway: current.parkingAnyway };
    const planned = await plan(ask, costs, only ? current : undefined);
    const next = { ...current, ...planned };
    if (!next.options.some((o) => o.id === next.chosen)) next.chosen = rank(next.options, j.prefer, when.arriveBy)[0]?.id ?? null;
    sections[i] = next;
  };
  const picked = (i: number) => {
    const x = sections[i]!;
    return pickOf(x.options, x.chosen, j.prefer);
  };

  const firstFlight = order.forward.length && sections[order.forward[0]!]!.flightId ? flightOf(sections[order.forward[0]!]!) : null;
  let anchor = firstFlight ? firstFlight.departs - leadMinutes(firstFlight) * 60_000 : base;
  for (const i of order.backward) {
    await one(i, { at: anchor, arriveBy: true });
    const o = picked(i);
    if (o) anchor = leaveTime(o);
  }

  anchor = base;
  for (const i of order.forward) {
    const x = sections[i]!;
    if (x.flightId !== null) {
      const f = flightOf(x);
      sections[i] = { ...x, problems: f ? [] : ['That flight is no longer on the trip: edit the journey to take it out'] };
      if (f) anchor = (f.live?.arrives ?? f.arrives) + AFTER_LANDING_MS;
      continue;
    }
    await one(i, { at: anchor, arriveBy: false });
    const o = picked(i);
    if (o) anchor = o.arrives;
  }
  return { sections, stops };
}

/** An airport's terminal, from `terminals` or asked of the map and added to it. A failed question is not kept, so the next look asks again. */
async function terminalOf(airport: Airport, terminals: Store['terminals']): Promise<{ lat: number; lon: number } | null> {
  if (airport.iata in terminals) return terminals[airport.iata] ?? null;
  try {
    const door = pickTerminal(fromNominatim(await findWithin('[aeroway=terminal]', aroundBox([airport.lat, airport.lon], 5000), 20)));
    terminals[airport.iata] = door ? { lat: door.lat, lon: door.lon } : null;
    return terminals[airport.iata] ?? null;
  } catch {
    return null;
  }
}
