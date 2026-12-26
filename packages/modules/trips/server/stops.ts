/**
 * A journey's shape (2026-11-29): where it starts, the stops and flights on
 * the way, and where it ends, made into stops and the stretches between them.
 * No network here; `plan.ts` asks for each stretch, and `trips-check` drives
 * all of this.
 *
 * - **A flight is a stretch of its own**, between its two airports, so
 *   "home → DEN ✈ LHR → hotel" is three stretches: the ground on either side,
 *   each with its own ways to compare, and the flight between them.
 * - **Two stops closer than `SAME_M` are one**, so choosing DEN airport as the
 *   start and then a flight from DEN does not make a stretch of no length,
 *   and a connection (DEN ✈ ORD, ORD ✈ LHR) joins at ORD.
 * - **Times run along the journey** (`chainOrder`): out from the time given,
 *   back from an arrive-by time, and around a flight both ways: the ground
 *   before it arrives by the airport lead time, the ground after it leaves
 *   half an hour after landing.
 */
import { km } from './driving.js';
import type { Spot } from './plan.js';
import type { Flight, Journey, Section, ViaItem } from './store.js';

/** Stops closer than this are the same stop. */
export const SAME_M = 150;
/** From landing to leaving the airport: off the plane, through the terminal. */
export const AFTER_LANDING_MS = 30 * 60_000;

export const sameSpot = (a: Spot, b: Spot) => km([a.lat, a.lon], [b.lat, b.lon]) * 1000 < SAME_M;

export const airportSpot = (a: Flight['from']): Spot => ({ name: `${a.iata} airport`, lat: a.lat, lon: a.lon });

export function emptySection(flightId: string | null): Section {
  return { flightId, options: [], chosen: null, stations: [], parking: null, residential: null, parkingAnyway: false, problems: [] };
}

/**
 * The stops and, between each and the next, the flight that covers it or
 * null for ground. A string is why it cannot be made.
 */
export function shape(from: Spot, via: readonly ViaItem[], to: Spot, flights: readonly Flight[]): { stops: Spot[]; flightIds: Array<string | null> } | string {
  const stops: Spot[] = [from];
  const flightIds: Array<string | null> = [];
  const add = (spot: Spot, flightId: string | null) => {
    if (sameSpot(stops.at(-1)!, spot)) return;
    stops.push(spot);
    flightIds.push(flightId);
  };
  for (const item of via) {
    if ('spot' in item) {
      add(item.spot, null);
      continue;
    }
    const f = flights.find((x) => x.id === item.flightId);
    if (!f) return 'that flight is not on this trip';
    add(airportSpot(f.from), null);
    add(airportSpot(f.to), f.id);
  }
  add(to, null);
  if (stops.length < 2) return 'the start and the end are the same place';
  return { stops, flightIds };
}

/**
 * The order the stretches are looked up in, so each gets its time from the
 * one before it. `backward` runs from a deadline towards the start (each
 * arrives by the next one's departure); `forward` runs on from a start time
 * or a landing.
 */
export function chainOrder(isFlight: readonly boolean[], arriveBy: boolean): { backward: number[]; forward: number[] } {
  const n = isFlight.length;
  const all = [...Array(n).keys()];
  const first = isFlight.indexOf(true);
  if (first >= 0) return { backward: all.slice(0, first).reverse(), forward: all.slice(first) };
  return arriveBy ? { backward: all.reverse(), forward: [] } : { backward: [], forward: all };
}

/** The stretches whose times follow from stretch `k`: the rest of its chain. */
export function downstream(k: number, order: { backward: number[]; forward: number[] }): number[] {
  for (const chain of [order.backward, order.forward]) {
    const at = chain.indexOf(k);
    if (at >= 0) return chain.slice(at + 1);
  }
  return [];
}

/** A journey has real times when it was given one or takes a flight; otherwise it is looked up as leaving now. */
export const isTimed = (j: Pick<Journey, 'at' | 'sections'>) => j.at !== null || j.sections.some((s) => s.flightId !== null);

/**
 * A journey from a file written before stops (the first version kept one
 * from, one to, and the options on the journey itself), read as one stretch.
 */
export function upgradeJourney(raw: Journey): Journey {
  if (Array.isArray(raw.sections) && Array.isArray(raw.stops)) {
    return { ...raw, via: Array.isArray(raw.via) ? raw.via : [], returnOf: raw.returnOf ?? null, at: typeof raw.at === 'number' ? raw.at : null };
  }
  const old = raw as unknown as Journey & Section & { from: Spot; to: Spot };
  return {
    id: old.id,
    stops: [old.from, old.to],
    sections: [
      {
        flightId: null,
        options: old.options ?? [],
        chosen: old.chosen ?? null,
        stations: old.stations ?? [],
        parking: old.parking ?? null,
        residential: old.residential ?? null,
        parkingAnyway: old.parkingAnyway === true,
        problems: old.problems ?? [],
      },
    ],
    via: [],
    at: typeof old.at === 'number' ? old.at : null,
    arriveBy: old.arriveBy === true,
    modes: old.modes ?? ['drive'],
    vehicle: old.vehicle === 'electric' ? 'electric' : 'gas',
    prefer: old.prefer === 'cost' ? 'cost' : 'time',
    fetchedAt: old.fetchedAt ?? 0,
    reminder: old.reminder === true,
    task: old.task ?? { made: false, id: null },
    returnOf: null,
  };
}
