/**
 * Trips: flights, places on a map, and a checklist, each feeding the to-do list.
 *
 * A trip is a name, optional dates and three lists. Its first and last days are
 * typed or worked out from its flights (`tripSpan`), and the checklist's dates
 * hang off the first day, so adding the outbound flight is what gives "pack the
 * charger, 1 day before" its date.
 *
 * Adding a flight is a number and a date. With a key, one lookup fills in the
 * airports and times; without one, or when the service does not know the
 * flight, the screen asks for the two airports and two times, which are times
 * *at those airports* and are placed with each airport's own zone.
 *
 * Every write that can change a task goes through `commit`, which syncs the
 * tasks, writes once, re-arms the flight watcher and announces once.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { changes, provideNudgeKind } from '@everything/server/module-api';
import { airportByCode, AirportsUnavailable, searchAirports } from './airports.js';
import { FlightServiceError, lookUp, type ServiceLeg } from './flights.js';
import { refreshDue, schedule, stop, TRIPS_KIND, watchable } from './live.js';
import { PlaceSearchError, reversePlace, searchPlaces } from './places.js';
import { longestGap, GAP_WORTH_SAYING_KM } from './driving.js';
import { cleanCosts, rank, type Mode } from './journeys.js';
import { planJourney, type Spot } from './plan.js';
import { chainOrder, downstream, emptySection, isTimed, shape } from './stops.js';
import { RoadsError } from './roads.js';
import { greatCircle, localDate, nextCheckAt, normaliseFlightNumber, offsetText, zonedToUtc } from './rules.js';
import {
  cleanSettings,
  monthKey,
  newId,
  read,
  StoreUnreadable,
  tripSpan,
  usedThisMonth,
  write,
  type ChecklistItem,
  type Flight,
  type Journey,
  type ViaItem,
  type Place,
  type Store,
  type Trip,
} from './store.js';
import { dropTasks, emptyLink, isInternational, linksOf, syncTasks } from './tasks.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = new Set<Place['kind']>(['stay', 'visit', 'food', 'other']);

type Body = Record<string, unknown> | null;
const str = (v: unknown, max = 200): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const dateOrNull = (v: unknown): string | null | undefined =>
  v === null || v === '' ? null : typeof v === 'string' && DATE.test(v) ? v : undefined;

class Refused extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

function fail(reply: FastifyReply, error: unknown) {
  if (error instanceof Refused) return reply.code(error.status).send({ error: error.message });
  if (error instanceof StoreUnreadable) return reply.code(500).send({ error: error.message });
  if (error instanceof AirportsUnavailable) return reply.code(502).send({ error: error.message });
  if (error instanceof FlightServiceError) return reply.code(502).send({ error: error.message });
  if (error instanceof PlaceSearchError) return reply.code(502).send({ error: error.message });
  if (error instanceof RoadsError) return reply.code(502).send({ error: error.message });
  throw error;
}

/** Sync the tasks, write once, re-arm the watcher, and tell every screen. */
async function commit(store: Store): Promise<void> {
  const tasksChanged = await syncTasks(store);
  write(store);
  schedule();
  if (tasksChanged) changes.emitChange('tasks');
  changes.emitChange('all');
}

function tripOf(store: Store, id: string): Trip {
  const trip = store.trips.find((t) => t.id === id);
  if (!trip) throw new Refused('no such trip', 404);
  return trip;
}

/* ---------------------------------------------------------------- */
/* What the screen is sent                                            */
/* ---------------------------------------------------------------- */

const linkState = (l: { made: boolean; id: string | null }) => (l.id ? 'made' : l.made ? 'deleted' : 'none');

function presentFlight(f: Flight) {
  const next = nextCheckAt(watchable(f));
  return {
    id: f.id,
    number: f.number,
    date: f.date,
    airline: f.airline,
    from: f.from,
    to: f.to,
    departs: f.departs,
    arrives: f.arrives,
    confirmation: f.confirmation,
    seat: f.seat,
    notes: f.notes,
    filledBy: f.filledBy,
    live: f.live,
    checkedAt: f.checkedAt,
    checkError: f.checkError,
    nextCheckAt: next,
    international: isInternational(f),
    tasks: { checkIn: linkState(f.tasks.checkIn), leave: linkState(f.tasks.leave) },
    route: greatCircle([f.from.lat, f.from.lon], [f.to.lat, f.to.lon], 48),
  };
}

/** A journey with each stretch's options in the order asked for, and a drive's longest stretch without a station. */
function presentJourney(j: Journey) {
  const kind = j.vehicle === 'electric' ? 'charging' : 'fuel';
  // The stretches that arrive by a time: before a flight, or all of an arrive-by journey.
  const arriving = new Set(chainOrder(j.sections.map((x) => x.flightId !== null), j.at !== null && j.arriveBy).backward);
  return {
    id: j.id,
    stops: j.stops,
    via: j.via,
    at: j.at,
    arriveBy: j.arriveBy,
    timed: isTimed(j),
    modes: j.modes,
    vehicle: j.vehicle,
    prefer: j.prefer,
    sections: j.sections.map((x, i) => {
      const drive = x.options.find((o) => o.mode === 'drive') ?? null;
      const gap = drive ? longestGap(x.stations, drive.distanceKm) : null;
      return {
        flightId: x.flightId,
        options: rank(x.options, j.prefer, arriving.has(i)),
        chosen: x.chosen,
        stations: x.stations,
        parking: x.parking,
        residential: x.residential,
        parkingAnyway: x.parkingAnyway,
        problems: x.problems,
        gap: gap && gap.km >= GAP_WORTH_SAYING_KM[kind] ? gap : null,
      };
    }),
    fetchedAt: j.fetchedAt,
    looking: looking.has(j.id),
    reminder: j.reminder,
    task: linkState(j.task),
    returnOf: j.returnOf,
  };
}

function presentTrip(t: Trip) {
  const span = tripSpan(t, localDate);
  return {
    id: t.id,
    name: t.name,
    start: span.start,
    end: span.end,
    typedStart: t.start,
    typedEnd: t.end,
    notes: t.notes,
    flights: [...t.flights].sort((a, b) => a.departs - b.departs).map(presentFlight),
    places: t.places,
    journeys: (t.journeys ?? []).map(presentJourney),
    checklist: t.checklist.map((c) => ({
      id: c.id,
      text: c.text,
      offsetDays: c.offsetDays,
      when: offsetText(c.offsetDays),
      task: linkState(c.task),
    })),
  };
}

function present(store: Store) {
  const trips = store.trips.map(presentTrip).sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999'));
  return {
    trips,
    settings: store.settings,
    hasKey: store.apiKey !== null,
    usage: { month: monthKey(), used: usedThisMonth(store), budget: store.settings.monthlyBudget },
    costs: store.costs,
  };
}

/* ---------------------------------------------------------------- */
/* Journeys                                                           */
/* ---------------------------------------------------------------- */

const MODES = new Set<Mode>(['drive', 'walk', 'transit', 'park-ride']);

function spotFrom(v: unknown, which: string): Spot {
  const o = (v ?? {}) as Record<string, unknown>;
  const lat = Number(o.lat);
  const lon = Number(o.lon);
  const name = str(o.name, 160);
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new Refused(`where the journey ${which} needs a name and a position`);
  }
  return { name, lat, lon };
}

function modesFrom(v: unknown): Mode[] {
  // None is allowed: a journey that is only a flight, airport to airport, needs no way on the ground.
  return Array.isArray(v) ? [...new Set(v.filter((m): m is Mode => MODES.has(m as Mode)))] : [];
}

function viaFrom(v: unknown): ViaItem[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 12) throw new Refused('stops: a list of at most twelve');
  return v.map((item: unknown, i) => {
    const o = (item ?? {}) as Record<string, unknown>;
    if (typeof o.flightId === 'string') return { flightId: o.flightId };
    return { spot: spotFrom(o.spot, `stops at (stop ${i + 1})`) };
  });
}

/** When: a time, or null for none. */
function atFrom(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const at = Number(v);
  if (!Number.isFinite(at) || Math.abs(at) > 8.64e15) throw new Refused('when: a time to leave or to arrive by, or none');
  return at;
}

/** Make the stops and stretches from the two ends and what is between them. */
function reshape(j: Journey, from: Spot, via: ViaItem[], to: Spot, trip: Trip): void {
  const made = shape(from, via, to, trip.flights);
  if (typeof made === 'string') throw new Refused(made);
  j.via = via;
  j.stops = made.stops;
  j.sections = made.flightIds.map((id) => emptySection(id));
}

const leadOf = (store: Store) => (f: Flight) => (isInternational(f) ? store.settings.leaveInternationalMinutes : store.settings.leaveDomesticMinutes);

/**
 * Ask for every stretch, or with `only` move those stretches to new times,
 * then copy the answer onto the journey as it is now: the store is read again
 * after the network, and an answer for a journey reshaped meanwhile is dropped.
 */
async function replan(tripId: string, journeyId: string, only?: ReadonlySet<number>): Promise<void> {
  const first = read();
  const trip = tripOf(first, tripId);
  const before = trip.journeys?.find((j) => j.id === journeyId);
  if (!before) throw new Refused('no such journey', 404);
  const terminals = { ...first.terminals };
  const { sections, stops } = await planJourney(before, first.costs, trip.flights, leadOf(first), terminals, only);
  const store = read();
  Object.assign(store.terminals, terminals);
  const j = tripOf(store, tripId).journeys?.find((x) => x.id === journeyId);
  if (!j) throw new Refused('that journey was removed while it was being looked up', 409);
  if (JSON.stringify(j.stops) !== JSON.stringify(before.stops)) throw new Refused('that journey was changed while it was being looked up; look again', 409);
  // A pick made while this was being looked up is kept where that way still exists.
  j.stops = stops;
  j.sections = sections.map((x, i) => {
    const now = j.sections[i]?.chosen;
    return now && x.options.some((o) => o.id === now) ? { ...x, chosen: now } : x;
  });
  if (!only) j.fetchedAt = Date.now();
  await commit(store);
}

/**
 * Journeys being looked up, by id. A lookup runs in the background and the
 * route answers at once: with the map server as slow as it was measured
 * (half a minute a question), a journey with stops and a way back took three
 * and a half minutes, past what a browser waits. The screen shows "Looking
 * up…" and refetches when the answer is written (`commit` announces it).
 * Lookups for one journey run one after another, never side by side.
 */
const looking = new Map<string, Promise<void>>();

function lookUpLater(tripId: string, journeyId: string, only?: ReadonlySet<number>): void {
  const before = looking.get(journeyId) ?? Promise.resolve();
  const run = before.then(async () => {
    try {
      await replan(tripId, journeyId, only);
    } catch (error) {
      // Removed or reshaped meanwhile: the newer lookup queued behind this one has it.
      if (error instanceof Refused && error.status === 409) return;
      if (error instanceof Refused && error.status === 404) return;
      try {
        const store = read();
        const j = tripOf(store, tripId).journeys?.find((x) => x.id === journeyId);
        if (!j) return;
        const why = error instanceof RoadsError || error instanceof Refused ? error.message : 'something went wrong';
        for (const x of j.sections) if (x.flightId === null) x.problems = [`Looking up failed: ${why}. Press ↻ to try again.`];
        await commit(store);
      } catch {
        // Nothing more to tell anyone than the journey's own state already does.
      }
    }
  });
  looking.set(journeyId, run);
  void run.finally(() => {
    if (looking.get(journeyId) === run) {
      looking.delete(journeyId);
      changes.emitChange('all');
    }
  });
}

const journeyOf = (tripId: string, journeyId: string) => {
  const j = tripOf(read(), tripId).journeys?.find((x) => x.id === journeyId);
  if (!j) throw new Refused('no such journey', 404);
  return presentJourney(j);
};

/* ---------------------------------------------------------------- */
/* Adding a flight                                                    */
/* ---------------------------------------------------------------- */

function flightFromLeg(leg: ServiceLeg, number: string, date: string): Flight {
  return {
    id: newId(),
    number,
    date,
    airline: leg.airline,
    from: leg.from,
    to: leg.to,
    departs: leg.departs,
    arrives: leg.arrives,
    confirmation: null,
    seat: null,
    notes: null,
    filledBy: 'service',
    live: leg.live,
    checkedAt: Date.now(),
    checkError: null,
    tasks: { checkIn: emptyLink(), leave: emptyLink() },
  };
}

async function typedFlight(body: Body, number: string, date: string): Promise<Flight> {
  const fromCode = str(body?.from, 3);
  const toCode = str(body?.to, 3);
  const departTime = str(body?.departTime, 5);
  const arriveTime = str(body?.arriveTime, 5);
  if (!fromCode || !toCode || !departTime || !arriveTime) {
    throw new Refused('give both airports and both times');
  }
  const from = await airportByCode(fromCode);
  const to = await airportByCode(toCode);
  if (!from) throw new Refused(`no airport with the code ${fromCode.toUpperCase()}`);
  if (!to) throw new Refused(`no airport with the code ${toCode.toUpperCase()}`);
  const departs = zonedToUtc(date, departTime, from.tz);
  const arriveDate = dateOrNull(body?.arriveDate) ?? date;
  let arrives = zonedToUtc(arriveDate, arriveTime, to.tz);
  if (departs === null || arrives === null) throw new Refused('times are written like 08:30');
  // Landing "before" it left, with no arrival date given, is an overnight flight.
  if (arrives <= departs && !body?.arriveDate) arrives += 24 * 3_600_000;
  if (arrives <= departs) throw new Refused('it lands before it leaves');
  return {
    id: newId(),
    number,
    date,
    airline: str(body?.airline, 80),
    from,
    to,
    departs,
    arrives,
    confirmation: null,
    seat: null,
    notes: null,
    filledBy: 'typed',
    live: null,
    checkedAt: null,
    checkError: null,
    tasks: { checkIn: emptyLink(), leave: emptyLink() },
  };
}

function editFlightDetails(f: Flight, body: Body): void {
  if (body && 'confirmation' in body) f.confirmation = str(body.confirmation, 40);
  if (body && 'seat' in body) f.seat = str(body.seat, 12);
  if (body && 'notes' in body) f.notes = str(body.notes, 1000);
}

/* ---------------------------------------------------------------- */

export async function routes(app: FastifyInstance): Promise<void> {
  const localOnly = (request: { isLocal: boolean }) => {
    if (!request.isLocal) throw new Refused('the flight service key can only be changed from the PC running the server', 403);
  };

  // Settings → Notifications lists flight changes, with the alerts switch on Trips as theirs.
  provideNudgeKind({
    id: TRIPS_KIND,
    label: 'Flight changes',
    about: 'Delays, new times and gate changes.',
    group: 'Reminders',
    isOn: () => read().settings.alerts,
    setOn: async (on) => {
      const store = read();
      store.settings = cleanSettings({ ...store.settings, alerts: on });
      await commit(store);
    },
  });

  // Arm the watcher for whatever is already in the file, and let it go with the app.
  schedule();
  app.addHook('onClose', async () => stop());

  /**
   * Every trip. Reading this also starts a look at any flight that is due one,
   * in the background, so a phone opened after the PC slept is not shown a gate
   * from hours ago while the timer catches up. The look announces when it lands.
   */
  app.get('/api/trips', async (_request, reply) => {
    try {
      const store = read();
      void refreshDue().catch(() => false);
      return present(store);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post('/api/trips', async (request, reply) => {
    try {
      const body = request.body as Body;
      const name = str(body?.name, 120);
      if (!name) throw new Refused('a trip needs a name');
      const store = read();
      const trip: Trip = {
        id: newId(),
        name,
        start: dateOrNull(body?.start) ?? null,
        end: dateOrNull(body?.end) ?? null,
        notes: str(body?.notes, 4000),
        flights: [],
        places: [],
        checklist: [],
        createdAt: Date.now(),
      };
      store.trips.push(trip);
      await commit(store);
      return presentTrip(trip);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.patch('/api/trips/:id', async (request, reply) => {
    try {
      const body = request.body as Body;
      const store = read();
      const trip = tripOf(store, (request.params as { id: string }).id);
      if (body && 'name' in body) {
        const name = str(body.name, 120);
        if (!name) throw new Refused('a trip needs a name');
        trip.name = name;
      }
      for (const key of ['start', 'end'] as const) {
        if (!body || !(key in body)) continue;
        const v = dateOrNull(body[key]);
        if (v === undefined) throw new Refused(`${key} is a date like 2026-11-04, or empty`);
        trip[key] = v;
      }
      if (body && 'notes' in body) trip.notes = str(body.notes, 4000);
      await commit(store);
      return presentTrip(trip);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete('/api/trips/:id', async (request, reply) => {
    try {
      const store = read();
      const trip = tripOf(store, (request.params as { id: string }).id);
      const dropped = await dropTasks(linksOf(trip));
      store.trips = store.trips.filter((t) => t.id !== trip.id);
      write(store);
      schedule();
      if (dropped) changes.emitChange('tasks');
      changes.emitChange('all');
      return { ok: true };
    } catch (error) {
      return fail(reply, error);
    }
  });

  /* ---- flights ---------------------------------------------------- */

  /**
   * Add a flight by number and date.
   *
   * With a key and no typed times, the service is asked once. Two answers are
   * not a flight and not a failure either, and come back as ordinary replies so
   * the screen can act on them: `legs` when the number flies several legs that
   * day (send one back as `leg`), and `needsTimes` when the service cannot say
   * (it does not know the flight, the budget is spent, or it is down), which is
   * the screen's cue to ask for the airports and times. Without a key, or with
   * `manual`, the typed airports and times are used.
   */
  app.post('/api/trips/:id/flights', async (request, reply) => {
    try {
      const body = request.body as Body;
      const number = normaliseFlightNumber(String(body?.number ?? ''));
      if (!number) throw new Refused('a flight number looks like UA 123');
      const date = typeof body?.date === 'string' && DATE.test(body.date) ? body.date : null;
      if (!date) throw new Refused('the date the flight leaves, like 2026-11-04');

      const store = read();
      const tripId = tripOf(store, (request.params as { id: string }).id).id;
      let flight: Flight;
      if (store.apiKey && !body?.manual) {
        if (usedThisMonth(store) >= store.settings.monthlyBudget) {
          return { needsTimes: `This month's ${store.settings.monthlyBudget} lookups are used up, so type the times.` };
        }
        let legs: ServiceLeg[];
        try {
          legs = await lookUp(store.apiKey, number, date);
        } catch (error) {
          if (error instanceof FlightServiceError) return { needsTimes: `Could not look it up (${error.message}), so type the times.` };
          throw error;
        } finally {
          const fresh = read();
          fresh.usage = { month: monthKey(), calls: usedThisMonth(fresh) + 1 };
          write(fresh);
        }
        if (legs.length === 0) {
          return { needsTimes: `The flight service has no ${number} on ${date}. Check the number and the date, or type the times.` };
        }
        const pick = typeof body?.leg === 'number' ? legs[body.leg] : legs.length === 1 ? legs[0] : undefined;
        if (!pick) {
          return { legs: legs.map((l, i) => ({ index: i, from: l.from.iata, to: l.to.iata, departs: l.departs, tz: l.from.tz })) };
        }
        flight = flightFromLeg(pick, number, date);
      } else {
        flight = await typedFlight(body, number, date);
      }
      editFlightDetails(flight, body);

      // Re-read: the lookup held the store across a request.
      const fresh = read();
      tripOf(fresh, tripId).flights.push(flight);
      await commit(fresh);
      return { flight: presentFlight(flight) };
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.patch('/api/trips/:id/flights/:flightId', async (request, reply) => {
    try {
      const { id, flightId } = request.params as { id: string; flightId: string };
      const store = read();
      const flight = tripOf(store, id).flights.find((f) => f.id === flightId);
      if (!flight) throw new Refused('no such flight', 404);
      editFlightDetails(flight, request.body as Body);
      await commit(store);
      return presentFlight(flight);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete('/api/trips/:id/flights/:flightId', async (request, reply) => {
    try {
      const { id, flightId } = request.params as { id: string; flightId: string };
      const store = read();
      const trip = tripOf(store, id);
      const flight = trip.flights.find((f) => f.id === flightId);
      if (!flight) throw new Refused('no such flight', 404);
      const dropped = await dropTasks(linksOf(flight));
      trip.flights = trip.flights.filter((f) => f.id !== flightId);
      await commit(store);
      if (dropped) changes.emitChange('tasks');
      return { ok: true };
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** Ask about one flight now, whatever the schedule says. Counted like any lookup. */
  app.post('/api/trips/:id/flights/:flightId/refresh', async (request, reply) => {
    try {
      const { id, flightId } = request.params as { id: string; flightId: string };
      const store = read();
      if (!store.apiKey) throw new Refused('live status needs a flight service key');
      if (!tripOf(store, id).flights.some((f) => f.id === flightId)) throw new Refused('no such flight', 404);
      await refreshDue(flightId);
      schedule();
      const flight = tripOf(read(), id).flights.find((f) => f.id === flightId)!;
      return presentFlight(flight);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/api/trips/airports', async (request, reply) => {
    try {
      const { q } = request.query as { q?: string };
      return { airports: await searchAirports(q ?? '') };
    } catch (error) {
      return fail(reply, error);
    }
  });

  /* ---- places ----------------------------------------------------- */

  app.get('/api/trips/places/search', async (request, reply) => {
    try {
      const { q } = request.query as { q?: string };
      if (!q || q.trim().length < 2) return { places: [] };
      return { places: await searchPlaces(q.trim()) };
    } catch (error) {
      return fail(reply, error);
    }
  });

  function placeFields(body: Body, into: Partial<Place>): void {
    if (body && 'name' in body) {
      const name = str(body.name, 160);
      if (!name) throw new Refused('a place needs a name');
      into.name = name;
    }
    if (body && 'address' in body) into.address = str(body.address, 400);
    if (body && 'kind' in body) {
      if (!KINDS.has(body.kind as Place['kind'])) throw new Refused('kind is stay, visit, food or other');
      into.kind = body.kind as Place['kind'];
    }
    if (body && 'date' in body) {
      const d = dateOrNull(body.date);
      if (d === undefined) throw new Refused('a date like 2026-11-04, or empty');
      into.date = d;
    }
    if (body && 'notes' in body) into.notes = str(body.notes, 2000);
  }

  app.post('/api/trips/:id/places', async (request, reply) => {
    try {
      const body = request.body as Body;
      const lat = Number(body?.lat);
      const lon = Number(body?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        throw new Refused('a place needs a position: search for it first');
      }
      const place: Place = { id: newId(), name: '', address: null, lat, lon, kind: 'visit', date: null, notes: null };
      placeFields(body, place);
      if (!place.name) throw new Refused('a place needs a name');
      const store = read();
      tripOf(store, (request.params as { id: string }).id).places.push(place);
      await commit(store);
      return place;
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.patch('/api/trips/:id/places/:placeId', async (request, reply) => {
    try {
      const { id, placeId } = request.params as { id: string; placeId: string };
      const store = read();
      const place = tripOf(store, id).places.find((p) => p.id === placeId);
      if (!place) throw new Refused('no such place', 404);
      placeFields(request.body as Body, place);
      await commit(store);
      return place;
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete('/api/trips/:id/places/:placeId', async (request, reply) => {
    try {
      const { id, placeId } = request.params as { id: string; placeId: string };
      const store = read();
      const trip = tripOf(store, id);
      trip.places = trip.places.filter((p) => p.id !== placeId);
      await commit(store);
      return { ok: true };
    } catch (error) {
      return fail(reply, error);
    }
  });


  app.get('/api/trips/places/reverse', async (request, reply) => {
    try {
      const { lat, lon } = request.query as { lat?: string; lon?: string };
      const la = Number(lat);
      const lo = Number(lon);
      if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) throw new Refused('a position');
      return { place: await reversePlace(la, lo) };
    } catch (error) {
      return fail(reply, error);
    }
  });

  /* ---- journeys ----------------------------------------------------- */

  app.post('/api/trips/:id/journeys', async (request, reply) => {
    try {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const tripId = (request.params as { id: string }).id;
      const from = spotFrom(body.from, 'starts');
      const to = spotFrom(body.to, 'ends');
      const common = {
        modes: modesFrom(body.modes),
        vehicle: body.vehicle === 'electric' ? ('electric' as const) : ('gas' as const),
        prefer: body.prefer === 'cost' ? ('cost' as const) : ('time' as const),
      };
      const make = (at: number | null, arriveBy: boolean, returnOf: string | null): Journey => ({
        id: newId(),
        stops: [],
        sections: [],
        via: [],
        at,
        arriveBy: at !== null && arriveBy,
        ...common,
        fetchedAt: 0,
        reminder: body.reminder === true,
        task: emptyLink(),
        returnOf,
      });
      const store = read();
      const trip = tripOf(store, tripId);
      const journey = make(atFrom(body.at), body.arriveBy === true, null);
      reshape(journey, from, viaFrom(body.via), to, trip);
      // The way back, asked for at the same time: a journey of its own, from the end to the start.
      const back = body.back && typeof body.back === 'object' ? (body.back as Record<string, unknown>) : null;
      let way: Journey | null = null;
      if (back) {
        way = make(atFrom(back.at), back.arriveBy === true, journey.id);
        reshape(way, to, viaFrom(back.via), from, trip);
      }
      (trip.journeys ??= []).push(journey, ...(way ? [way] : []));
      // Written first: the lookup reads the journey back from the file.
      await commit(store);
      lookUpLater(tripId, journey.id);
      if (way) lookUpLater(tripId, way.id);
      return journeyOf(tripId, journey.id);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.patch('/api/trips/:id/journeys/:journeyId', async (request, reply) => {
    try {
      const { id, journeyId } = request.params as { id: string; journeyId: string };
      const body = (request.body ?? {}) as Record<string, unknown>;
      const store = read();
      const trip = tripOf(store, id);
      const j = trip.journeys?.find((x) => x.id === journeyId);
      if (!j) throw new Refused('no such journey', 404);
      /** Everything again, or just these stretches moved to new times. */
      let again: 'all' | Set<number> | null = null;
      const index = Number(body.section ?? 0);
      const section = j.sections[index];
      if (!section) throw new Refused('no such stretch of the journey');

      if ('chosen' in body) {
        if (!section.options.some((o) => o.id === body.chosen)) throw new Refused('no such way');
        section.chosen = body.chosen as string;
        // With real times, the stretches after this one now start at another time.
        if (isTimed(j)) {
          const later = downstream(index, chainOrder(j.sections.map((x) => x.flightId !== null), j.at !== null && j.arriveBy));
          if (later.length) again = new Set(later);
        }
      }
      if ('parkingAnyway' in body && Boolean(body.parkingAnyway) !== section.parkingAnyway) {
        section.parkingAnyway = Boolean(body.parkingAnyway);
        again = 'all';
      }
      if ('prefer' in body) j.prefer = body.prefer === 'cost' ? 'cost' : 'time';
      if ('reminder' in body) {
        j.reminder = body.reminder === true;
        if (!j.reminder) {
          // Off is a decision about this journey: its open task goes, and on again makes a fresh one.
          await dropTasks([j.task]);
          j.task = emptyLink();
        }
      }
      if ((body.vehicle === 'gas' || body.vehicle === 'electric') && body.vehicle !== j.vehicle) {
        j.vehicle = body.vehicle;
        again = 'all';
      }
      if ('at' in body) {
        const at = atFrom(body.at);
        if (at !== j.at) again = 'all';
        j.at = at;
      }
      if ('arriveBy' in body && Boolean(body.arriveBy) !== j.arriveBy) {
        j.arriveBy = Boolean(body.arriveBy);
        again = 'all';
      }
      if (j.at === null) j.arriveBy = false;
      if ('modes' in body) {
        j.modes = modesFrom(body.modes);
        again = 'all';
      }
      if ('from' in body || 'to' in body || 'via' in body) {
        const from = 'from' in body ? spotFrom(body.from, 'starts') : j.stops[0]!;
        const to = 'to' in body ? spotFrom(body.to, 'ends') : j.stops.at(-1)!;
        reshape(j, from, 'via' in body ? viaFrom(body.via) : j.via, to, trip);
        again = 'all';
      }
      await commit(store);
      if (again) lookUpLater(id, journeyId, again === 'all' ? undefined : again);
      return journeyOf(id, journeyId);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.post('/api/trips/:id/journeys/:journeyId/refresh', async (request, reply) => {
    try {
      const { id, journeyId } = request.params as { id: string; journeyId: string };
      journeyOf(id, journeyId);
      lookUpLater(id, journeyId);
      return journeyOf(id, journeyId);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete('/api/trips/:id/journeys/:journeyId', async (request, reply) => {
    try {
      const { id, journeyId } = request.params as { id: string; journeyId: string };
      const store = read();
      const trip = tripOf(store, id);
      const j = trip.journeys?.find((x) => x.id === journeyId);
      if (j) await dropTasks(linksOf(j));
      trip.journeys = (trip.journeys ?? []).filter((x) => x.id !== journeyId);
      await commit(store);
      return { ok: true };
    } catch (error) {
      return fail(reply, error);
    }
  });

  /** What driving costs, for comparing journeys. Used at the next look, not applied to journeys already found. */
  app.put('/api/trips/costs', async (request, reply) => {
    try {
      const store = read();
      store.costs = cleanCosts({ ...store.costs, ...((request.body ?? {}) as object) });
      await commit(store);
      return present(store);
    } catch (error) {
      return fail(reply, error);
    }
  });

  /* ---- checklist -------------------------------------------------- */

  const offsetFrom = (v: unknown): number | null | undefined =>
    v === null ? null : typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= 365 ? v : undefined;

  app.post('/api/trips/:id/checklist', async (request, reply) => {
    try {
      const body = request.body as Body;
      const text = str(body?.text, 200);
      if (!text) throw new Refused('say what it is');
      const offsetDays = offsetFrom(body?.offsetDays ?? null);
      if (offsetDays === undefined) throw new Refused('days from the first day, as a whole number, or none');
      const item: ChecklistItem = { id: newId(), text, offsetDays, task: emptyLink() };
      const store = read();
      tripOf(store, (request.params as { id: string }).id).checklist.push(item);
      await commit(store);
      return { ok: true };
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.patch('/api/trips/:id/checklist/:itemId', async (request, reply) => {
    try {
      const { id, itemId } = request.params as { id: string; itemId: string };
      const body = request.body as Body;
      const store = read();
      const item = tripOf(store, id).checklist.find((c) => c.id === itemId);
      if (!item) throw new Refused('no such item', 404);
      if (body && 'text' in body) {
        const text = str(body.text, 200);
        if (!text) throw new Refused('say what it is');
        item.text = text;
      }
      if (body && 'offsetDays' in body) {
        const offsetDays = offsetFrom(body.offsetDays);
        if (offsetDays === undefined) throw new Refused('days from the first day, as a whole number, or none');
        item.offsetDays = offsetDays;
      }
      await commit(store);
      return { ok: true };
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.delete('/api/trips/:id/checklist/:itemId', async (request, reply) => {
    try {
      const { id, itemId } = request.params as { id: string; itemId: string };
      const store = read();
      const trip = tripOf(store, id);
      const item = trip.checklist.find((c) => c.id === itemId);
      if (!item) throw new Refused('no such item', 404);
      const dropped = await dropTasks(linksOf(item));
      trip.checklist = trip.checklist.filter((c) => c.id !== itemId);
      await commit(store);
      if (dropped) changes.emitChange('tasks');
      return { ok: true };
    } catch (error) {
      return fail(reply, error);
    }
  });

  /* ---- settings --------------------------------------------------- */

  /**
   * The reminders, the budget, and the key.
   *
   * The key is local-only, like every credential in the integrations package:
   * it is a secret that spends somebody's allowance, and it is set once. The
   * rest is editable from the phone. A key is never sent back: the screen is
   * told only whether one is set.
   */
  app.put('/api/trips/settings', async (request, reply) => {
    try {
      const body = request.body as Body;
      const store = read();
      if (body && 'apiKey' in body) {
        localOnly(request);
        store.apiKey = str(body.apiKey, 200);
      }
      const { apiKey: _ignored, ...rest } = body ?? {};
      void _ignored;
      store.settings = cleanSettings({ ...store.settings, ...(rest as object) });
      await commit(store);
      return present(store);
    } catch (error) {
      return fail(reply, error);
    }
  });
}
