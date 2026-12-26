/**
 * Journeys, the rules (2026-11-29): getting from one place to another by
 * car, on foot, by public transport, or a mix (drive to a station, ride, walk
 * the rest), with each way's time and what it costs, so the options can be put
 * fastest first or cheapest first. Asked for with Google Maps as the model.
 *
 * No network here; `roads.ts` asks, and this turns the answers into options
 * the screen can compare. `trips-check` drives all of it.
 *
 * ### What a way costs
 *
 * - **Driving**: the fuel, from the distance and the prices you set
 *   (`CostSettings`: what a gallon or a kWh costs and how far one goes).
 *   Parking is not in the number, since what a lot charges is rarely on the
 *   map; the parking list says which are paid. Marked as an estimate.
 * - **Walking**: nothing.
 * - **Public transport**: the fare, when the timetable data has one
 *   (`fareTransfers`, `fareTotal` below); otherwise unknown, said as unknown,
 *   and put after the known ones when sorting by cost rather than taken as free.
 * - **Park and ride**: the fuel for the drive to the station, plus the fare.
 */
import { cumulativeKm, type LatLon } from './driving.js';

const lineKm = (line: readonly LatLon[]) => cumulativeKm(line).at(-1) ?? 0;

export type Mode = 'drive' | 'walk' | 'transit' | 'park-ride';

export interface CostSettings {
  /** What a currency's amounts are in, ISO 4217. */
  currency: string;
  /** How distances and fuel are shown and typed. */
  units: 'imperial' | 'metric';
  /** Per gallon (imperial) or litre (metric). */
  gasPrice: number;
  /** Miles per gallon, or km per litre. */
  gasEconomy: number;
  /** Per kWh. */
  kwhPrice: number;
  /** Miles per kWh, or km per kWh. */
  kwhEconomy: number;
}

export const DEFAULT_COSTS: CostSettings = {
  currency: 'USD',
  units: 'imperial',
  gasPrice: 3.5,
  gasEconomy: 28,
  kwhPrice: 0.3,
  kwhEconomy: 3.3,
};

const MILE_KM = 1.609344;
const GALLON_L = 3.785411784;

/** Settings read back defensively, so a typo cannot make a drive cost a fortune or nothing. */
export function cleanCosts(raw: Partial<CostSettings> | undefined): CostSettings {
  const s = raw ?? {};
  const pick = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
  return {
    currency: typeof s.currency === 'string' && /^[A-Z]{3}$/.test(s.currency) ? s.currency : DEFAULT_COSTS.currency,
    units: s.units === 'metric' ? 'metric' : 'imperial',
    gasPrice: pick(s.gasPrice, 0, 100, DEFAULT_COSTS.gasPrice),
    gasEconomy: pick(s.gasEconomy, 1, 500, DEFAULT_COSTS.gasEconomy),
    kwhPrice: pick(s.kwhPrice, 0, 10, DEFAULT_COSTS.kwhPrice),
    kwhEconomy: pick(s.kwhEconomy, 0.5, 50, DEFAULT_COSTS.kwhEconomy),
  };
}

/** What driving `km` costs in fuel, in the settings' currency. */
export function fuelCost(distanceKm: number, vehicle: 'gas' | 'electric', costs: CostSettings): number {
  const metric = costs.units === 'metric';
  if (vehicle === 'electric') {
    const kmPerKwh = metric ? costs.kwhEconomy : costs.kwhEconomy * MILE_KM;
    return (distanceKm / kmPerKwh) * costs.kwhPrice;
  }
  const kmPerLitre = metric ? costs.gasEconomy : (costs.gasEconomy * MILE_KM) / GALLON_L;
  const pricePerLitre = metric ? costs.gasPrice : costs.gasPrice / GALLON_L;
  return (distanceKm / kmPerLitre) * pricePerLitre;
}

/* ------------------------------------------------------------------ */
/* Options                                                             */
/* ------------------------------------------------------------------ */

export type LegMode = 'walk' | 'drive' | 'bus' | 'tram' | 'subway' | 'rail' | 'ferry' | 'air' | 'other';

export interface Leg {
  mode: LegMode;
  from: string;
  to: string;
  /** ms. For a timetabled leg, the timetable's; for a road leg, placed from the journey's time. */
  departs: number;
  arrives: number;
  distanceKm: number | null;
  /** "15", "S1", "Red Line": what is on the front of it. */
  line: string | null;
  headsign: string | null;
  agency: string | null;
  /** `#rrggbb` from the timetable, for drawing it. */
  color: string | null;
  geometry: LatLon[];
}

export interface Cost {
  amount: number;
  currency: string;
  /** Fuel from prices you set, rather than a fare somebody published. */
  estimate: boolean;
  /** What is left out: "plus parking", "plus any fare not known". */
  note: string | null;
}

export interface Option {
  id: string;
  mode: Mode;
  departs: number;
  arrives: number;
  durationS: number;
  distanceKm: number;
  transfers: number;
  /** Null when not known (a timetable with no fares). */
  cost: Cost | null;
  legs: Leg[];
}

/**
 * Fastest first, or cheapest first. Cheapest puts an unknown cost after every
 * known one, since unknown is not free, and breaks ties by time.
 *
 * "Fastest" for a stretch that must arrive by a time is the one you can leave
 * for latest (the drive to the airport at 6:25, not the train at 5:27 that is
 * there first), as Google Maps puts it; otherwise the one there first.
 */
export function rank(options: readonly Option[], prefer: 'time' | 'cost', arriveBy = false): Option[] {
  const byTime = arriveBy
    ? (a: Option, b: Option) => leaveTime(b) - leaveTime(a) || a.durationS - b.durationS
    : (a: Option, b: Option) => a.arrives - b.arrives || a.durationS - b.durationS;
  return [...options].sort((a, b) => {
    if (prefer === 'time') return byTime(a, b);
    if (a.cost === null && b.cost === null) return byTime(a, b);
    if (a.cost === null) return 1;
    if (b.cost === null) return -1;
    return a.cost.amount - b.cost.amount || byTime(a, b);
  });
}

/**
 * When to leave, for the "Leave for …" reminder: the first leg's departure.
 * A transit option's is the timetable's walk to the stop; a drive's is placed
 * from the time you gave.
 */
export const leaveTime = (o: Option): number => o.legs[0]?.departs ?? o.departs;

/** The option picked, or the best by `prefer` when none is. */
export function pickOf(options: readonly Option[], chosen: string | null, prefer: 'time' | 'cost'): Option | null {
  return options.find((o) => o.id === chosen) ?? rank(options, prefer)[0] ?? null;
}

/**
 * A road option moved to another time without asking again: a drive takes as
 * long at nine as at ten, as far as a router without traffic knows. Used when
 * an earlier stretch's pick changes and this one starts later.
 */
export function shiftOption(o: Option, when: { at: number; arriveBy: boolean }): Option {
  const departs = when.arriveBy ? when.at - o.durationS * 1000 : when.at;
  const delta = departs - o.departs;
  return { ...o, departs, arrives: o.arrives + delta, legs: o.legs.map((l) => ({ ...l, departs: l.departs + delta, arrives: l.arrives + delta })) };
}

/* ------------------------------------------------------------------ */
/* Road answers (OSRM)                                                 */
/* ------------------------------------------------------------------ */

/**
 * A road route as an option. `at` is the time given and `arriveBy` whether it
 * is the time to arrive, which places the leg: leave at `at`, or arrive at it.
 */
export function roadOption(
  mode: 'drive' | 'walk',
  route: { geometry: LatLon[]; distanceM: number; durationS: number },
  ends: { from: string; to: string },
  when: { at: number; arriveBy: boolean },
  cost: Cost | null
): Option {
  const departs = when.arriveBy ? when.at - route.durationS * 1000 : when.at;
  const arrives = departs + route.durationS * 1000;
  return {
    id: mode,
    mode,
    departs,
    arrives,
    durationS: route.durationS,
    distanceKm: route.distanceM / 1000,
    transfers: 0,
    cost,
    legs: [
      {
        mode,
        from: ends.from,
        to: ends.to,
        departs,
        arrives,
        distanceKm: route.distanceM / 1000,
        line: null,
        headsign: null,
        agency: null,
        color: null,
        geometry: route.geometry,
      },
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Timetable answers (MOTIS, through Transitous)                       */
/* ------------------------------------------------------------------ */

/** Google's polyline encoding, at the precision the answer says (5, 6 or 7 decimal places). */
export function decodePolyline(points: string, precision = 6): LatLon[] {
  const factor = 10 ** precision;
  const out: LatLon[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  while (index < points.length) {
    for (const which of [0, 1] as const) {
      let shift = 0;
      let result = 0;
      let byte: number;
      do {
        byte = points.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < points.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += delta;
      else lon += delta;
    }
    out.push([lat / factor, lon / factor]);
  }
  return out;
}

interface MotisPlace {
  name?: string;
  lat?: number;
  lon?: number;
}
interface MotisFareProduct {
  amount?: number;
  currency?: string;
  riderCategory?: { isDefaultFareCategory?: boolean };
}
interface MotisFareTransfer {
  rule?: 'A_AB' | 'A_AB_B' | 'AB';
  transferProducts?: MotisFareProduct[];
  effectiveFareLegProducts?: MotisFareProduct[][][];
}
export interface MotisLeg {
  mode?: string;
  from?: MotisPlace;
  to?: MotisPlace;
  startTime?: string;
  endTime?: string;
  distance?: number;
  routeShortName?: string;
  displayName?: string;
  headsign?: string;
  agencyName?: string;
  routeColor?: string;
  legGeometry?: { points?: string; precision?: number };
}
export interface MotisItinerary {
  duration?: number;
  startTime?: string;
  endTime?: string;
  transfers?: number;
  legs?: MotisLeg[];
  fareTransfers?: MotisFareTransfer[];
}

/** MOTIS's modes, as the few a screen tells apart. */
export function legModeOf(mode: string | undefined): LegMode {
  switch (mode) {
    case 'WALK':
      return 'walk';
    case 'CAR':
    case 'CAR_PARKING':
    case 'CAR_DROPOFF':
      return 'drive';
    case 'BUS':
    case 'COACH':
      return 'bus';
    case 'TRAM':
    case 'CABLE_CAR':
    case 'FUNICULAR':
    case 'AERIAL_LIFT':
      return 'tram';
    case 'SUBWAY':
    case 'METRO':
      return 'subway';
    case 'RAIL':
    case 'HIGHSPEED_RAIL':
    case 'LONG_DISTANCE':
    case 'NIGHT_RAIL':
    case 'REGIONAL_RAIL':
    case 'REGIONAL_FAST_RAIL':
    case 'SUBURBAN':
      return 'rail';
    case 'FERRY':
      return 'ferry';
    case 'AIRPLANE':
      return 'air';
    default:
      return 'other';
  }
}

/** The default rider's choice of a few, or the first. */
const firstChoice = (choices: readonly MotisFareProduct[] | undefined): MotisFareProduct | null =>
  choices?.find((p) => p.riderCategory?.isDefaultFareCategory) ?? choices?.[0] ?? null;

/**
 * The fare for an itinerary, if the timetable says. Each fare transfer is one
 * ticketed stretch; its rule says which of its products are paid: `AB` only the
 * transfer product, `A_AB` the first leg's and the transfer, `A_AB_B` every
 * leg's and the transfer, and no rule every leg's. Null when any stretch has no
 * price or the currencies disagree, since half a fare is not a fare.
 */
export function fareTotal(transfers: readonly MotisFareTransfer[] | undefined): { amount: number; currency: string } | null {
  if (!transfers || transfers.length === 0) return null;
  let amount = 0;
  let currency: string | null = null;
  const add = (p: MotisFareProduct | null): boolean => {
    if (!p || typeof p.amount !== 'number' || !p.currency) return false;
    if (currency && currency !== p.currency) return false;
    currency = p.currency;
    amount += p.amount;
    return true;
  };
  for (const t of transfers) {
    const legs = (t.effectiveFareLegProducts ?? []).map((orChoices) => firstChoice(orChoices.flat()));
    const transfer = firstChoice(t.transferProducts);
    const paid =
      t.rule === 'AB'
        ? [transfer]
        : t.rule === 'A_AB'
          ? [legs[0] ?? null, transfer]
          : t.rule === 'A_AB_B'
            ? [...legs, transfer]
            : legs;
    for (const p of paid) if (!add(p)) return null;
  }
  return currency ? { amount, currency } : null;
}

const millis = (iso: string | undefined): number | null => {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(at) ? at : null;
};

/**
 * An itinerary as an option, or null when it is missing what the screen needs.
 * A first road leg makes it park and ride: its fuel is added to the fare.
 */
export function transitOption(
  it: MotisItinerary,
  index: number,
  vehicle: 'gas' | 'electric',
  costs: CostSettings,
  /** The journey's own names for its two ends, which the timetable calls START and END. */
  ends: { from: string; to: string } = { from: '', to: '' }
): Option | null {
  const named = (place: MotisPlace | undefined) =>
    place?.name === 'START' ? ends.from || 'start' : place?.name === 'END' ? ends.to || 'end' : (place?.name ?? '');
  const departs = millis(it.startTime);
  const arrives = millis(it.endTime);
  if (departs === null || arrives === null || !it.legs?.length) return null;
  const legs: Leg[] = [];
  for (const l of it.legs) {
    const start = millis(l.startTime);
    const end = millis(l.endTime);
    if (start === null || end === null) return null;
    const geometry = l.legGeometry?.points ? decodePolyline(l.legGeometry.points, l.legGeometry.precision ?? 6) : [];
    legs.push({
      mode: legModeOf(l.mode),
      from: named(l.from),
      to: named(l.to),
      departs: start,
      arrives: end,
      // A ride has no distance in the answer; its shape says how far it went.
      distanceKm: typeof l.distance === 'number' ? l.distance / 1000 : geometry.length > 1 ? lineKm(geometry) : null,
      line: l.routeShortName || l.displayName || null,
      headsign: l.headsign ?? null,
      agency: l.agencyName ?? null,
      color: l.routeColor && /^[0-9a-f]{6}$/i.test(l.routeColor) ? `#${l.routeColor}` : null,
      geometry:
        geometry.length > 1
          ? geometry
          : [l.from, l.to].filter((p): p is Required<MotisPlace> => typeof p?.lat === 'number' && typeof p.lon === 'number').map((p) => [p.lat, p.lon] as LatLon),
    });
  }
  const driven = legs.filter((l) => l.mode === 'drive').reduce((sum, l) => sum + (l.distanceKm ?? 0), 0);
  const fare = fareTotal(it.fareTransfers);
  const fuel = driven > 0 ? fuelCost(driven, vehicle, costs) : 0;
  const rides = legs.some((l) => l.mode !== 'walk' && l.mode !== 'drive');
  let cost: Cost | null = null;
  if (fare && fare.currency === costs.currency) cost = { amount: fare.amount + fuel, currency: fare.currency, estimate: driven > 0, note: driven > 0 ? 'plus parking' : null };
  else if (fare && driven === 0) cost = { amount: fare.amount, currency: fare.currency, estimate: false, note: null };
  else if (!rides) cost = { amount: fuel, currency: costs.currency, estimate: driven > 0, note: null };
  return {
    id: `transit-${index}`,
    mode: driven > 0 ? 'park-ride' : 'transit',
    departs,
    arrives,
    durationS: typeof it.duration === 'number' ? it.duration : Math.round((arrives - departs) / 1000),
    distanceKm: legs.reduce((sum, l) => sum + (l.distanceKm ?? 0), 0),
    transfers: typeof it.transfers === 'number' ? it.transfers : 0,
    cost,
    legs,
  };
}
