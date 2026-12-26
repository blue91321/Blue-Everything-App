/**
 * Getting around, on a trip's page (2026-11-29): journeys from one place to
 * another by car, on foot, by public transport, by plane or a mix, compared
 * fastest or cheapest, Google Maps' way. See the server's `journeys.ts` for
 * what each way costs, `stops.ts` for how stops and flights make stretches,
 * and `plan.ts` for what is asked of whom.
 *
 * Three pieces, all used by `view.tsx`:
 *
 * - `Journeys`: each journey, stretch by stretch (start → stops → end), with
 *   each stretch's options, the one picked, what is along a drive and at its
 *   end; a flight's own card where a journey takes one; and the form to add
 *   or change a journey, with stops, flights, a way back and an optional time.
 * - `PickedSpot`: a spot tapped on the map, named by a lookup, with Add as a
 *   place, Start a journey here and End one here.
 * - `CostsCard`: what driving costs, for the comparison.
 *
 * Every answer says how old it is and has **Look again**: the services are
 * asked once and the answer kept (the trips notes say why), so a journey seen
 * a week later says it is a week old rather than passing for now. A journey
 * with no time says so rather than showing clock times it does not have.
 */
import { useEffect, useState } from 'react';
import { useAction } from '@app/useAsync';
import { AddFlight, FlightCard } from './Flights';
import {
  clockText,
  dayAt,
  distanceText,
  durationText,
  fromNow,
  KIND_LABEL,
  LEG_GLYPH,
  MODE_LABEL,
  moneyText,
  spaced,
  timeAt,
  trips,
  type CostSettings,
  type Flight,
  type FoundPlace,
  type Journey,
  type JourneyOption,
  type JourneySection,
  type LinkState,
  type Mode,
  type PlaceKind,
  type Spot,
  type Trip,
  type TripsState,
  type ViaItem,
} from './trips-api';

const ALL_MODES: Mode[] = ['drive', 'transit', 'walk', 'park-ride'];
const TASK_WORDS: Record<LinkState, string> = { made: 'on your list', deleted: 'deleted, so not made again', none: '' };

/** A `datetime-local` value for a moment, in this device's zone, and back. */
const localInput = (at: number) => {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromInput = (value: string) => {
  const at = new Date(value).getTime();
  return value && Number.isFinite(at) ? at : null;
};
const dayText = (at: number) => new Date(at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** The next quarter hour from now, offered when a time is first asked for. */
const soon = () => Math.ceil(Date.now() / 900_000) * 900_000;

const flightLabel = (f: Flight) => `${spaced(f.number)} ${f.from.iata} → ${f.to.iata}, ${dayAt(f.departs, f.from.tz)} ${timeAt(f.departs, f.from.tz)}`;

/** Everywhere a journey could start, stop or end, from what the trip already has. */
function knownSpots(trip: Trip): Array<{ key: string; label: string; spot: Spot }> {
  const out: Array<{ key: string; label: string; spot: Spot }> = [];
  for (const p of trip.places) out.push({ key: `place:${p.id}`, label: `${p.name} (${KIND_LABEL[p.kind]})`, spot: { name: p.name, lat: p.lat, lon: p.lon } });
  const airports = new Map<string, Spot>();
  for (const f of trip.flights) for (const a of [f.from, f.to]) airports.set(a.iata, { name: `${a.iata} airport`, lat: a.lat, lon: a.lon });
  for (const [iata, spot] of airports) out.push({ key: `airport:${iata}`, label: `${iata} airport`, spot });
  return out;
}

const sameSpot = (a: Spot | null, b: Spot | null) => a !== null && b !== null && a.lat === b.lat && a.lon === b.lon;

/* ---------------------------------------------------------------- */
/* Choosing where                                                     */
/* ---------------------------------------------------------------- */

function SpotPicker({ label, trip, value, onChange }: { label: string; trip: Trip; value: Spot | null; onChange: (s: Spot | null) => void }) {
  const known = knownSpots(trip);
  const act = useAction();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<FoundPlace[] | null>(null);
  const match = known.find((k) => sameSpot(k.spot, value));
  const selectValue = match ? match.key : value ? 'other' : '';

  return (
    <div className="trips-spot">
      <label className="meta">{label}</label>
      <select
        value={searching ? 'search' : selectValue}
        aria-label={label}
        onChange={(e) => {
          const key = e.target.value;
          if (key === 'search') {
            setSearching(true);
            return;
          }
          setSearching(false);
          if (key === 'other') return;
          onChange(known.find((k) => k.key === key)?.spot ?? null);
        }}
      >
        <option value="">Choose…</option>
        {known.map((k) => (
          <option key={k.key} value={k.key}>
            {k.label}
          </option>
        ))}
        {value && !match && <option value="other">{value.name}</option>}
        <option value="search">Search for somewhere…</option>
      </select>
      {searching && (
        <div className="row wrap" style={{ gap: '.4rem', marginTop: 6 }}>
          <input
            className="grow"
            value={query}
            placeholder="An address, a station, a museum…"
            aria-label={`${label}: search`}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={async (e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              const found = await act.run(() => trips.searchPlaces(query.trim()));
              setHits(found?.places ?? null);
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={act.busy || query.trim().length < 2}
            onClick={async () => setHits((await act.run(() => trips.searchPlaces(query.trim())))?.places ?? null)}
          >
            {act.busy ? 'Looking…' : 'Find'}
          </button>
        </div>
      )}
      {searching && hits?.length === 0 && <div className="empty">Nothing matched "{query}".</div>}
      {searching &&
        hits?.map((h, i) => (
          <button
            key={i}
            type="button"
            className="trips-hit"
            onClick={() => {
              onChange({ name: h.name, lat: h.lat, lon: h.lon });
              setSearching(false);
              setHits(null);
              setQuery('');
            }}
          >
            <div className="title">{h.name}</div>
            <div className="meta truncate">{h.address}</div>
          </button>
        ))}
      {act.problem && <div className="banner">{act.problem}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- */
/* Adding or changing one                                             */
/* ---------------------------------------------------------------- */

/** Something to start the form with: a flight, a spot tapped on the map, or the way back from a journey. */
export interface JourneyDraft {
  from?: Spot | null;
  to?: Spot | null;
  via?: ViaItem[];
  at?: number | null;
  arriveBy?: boolean;
  /** Changes whenever a new draft is handed over, so the form takes it. */
  stamp: number;
}

/** A row between the two ends, as the form holds it: a stop still being chosen has no spot yet. */
type Row = { key: number; spot: Spot | null } | { key: number; flightId: string };
let rowKey = 0;
const toRows = (via: readonly ViaItem[]): Row[] => via.map((v) => ('spot' in v ? { key: ++rowKey, spot: v.spot } : { key: ++rowKey, flightId: v.flightId }));
const toVia = (rows: readonly Row[], withFlights: boolean): ViaItem[] =>
  rows.flatMap((r): ViaItem[] => ('flightId' in r ? (withFlights ? [{ flightId: r.flightId }] : []) : r.spot ? [{ spot: r.spot }] : []));

type WhenKind = 'any' | 'leave' | 'arrive';

function WhenPicker({ kind, value, onKind, onValue, label }: { kind: WhenKind; value: string; onKind: (k: WhenKind) => void; onValue: (v: string) => void; label: string }) {
  return (
    <div className="row wrap" style={{ gap: '.4rem', alignItems: 'center' }}>
      <select
        value={kind}
        aria-label={label}
        onChange={(e) => {
          const k = e.target.value as WhenKind;
          if (k !== 'any' && !value) onValue(localInput(soon()));
          onKind(k);
        }}
      >
        <option value="any">Any time</option>
        <option value="leave">Leave at</option>
        <option value="arrive">Arrive by</option>
      </select>
      {kind !== 'any' && <input type="datetime-local" value={value} aria-label={`${label}: when`} onChange={(e) => onValue(e.target.value)} />}
      {kind === 'any' && <span className="meta">looked up as leaving now; no reminder</span>}
    </div>
  );
}

/** The flight home: one from where the last flight lands to where the first one left, after it. */
function flightBackFor(trip: Trip, outbound: readonly string[]): string {
  const flown = outbound.map((id) => trip.flights.find((f) => f.id === id)).filter((f): f is Flight => Boolean(f));
  const first = flown[0];
  const last = flown.at(-1);
  if (!first || !last) return '';
  const back = trip.flights.find((f) => !outbound.includes(f.id) && f.departs > last.arrives && f.from.iata === last.to.iata && f.to.iata === first.from.iata);
  return back?.id ?? trip.flights.find((f) => !outbound.includes(f.id) && f.departs > last.arrives)?.id ?? '';
}

function JourneyForm({
  trip,
  data,
  editing,
  draft,
  onDone,
  onCancel,
  onChanged,
}: {
  trip: Trip;
  data: TripsState;
  /** The journey being changed, or null for a new one. */
  editing: Journey | null;
  draft: JourneyDraft | null;
  onDone: () => void;
  onCancel: () => void;
  onChanged: () => void;
}) {
  const act = useAction();
  const start = editing
    ? { from: editing.stops[0]!, to: editing.stops.at(-1)!, via: editing.via, at: editing.at, arriveBy: editing.arriveBy }
    : { from: draft?.from ?? null, to: draft?.to ?? null, via: draft?.via ?? [], at: draft?.at ?? null, arriveBy: draft?.arriveBy ?? false };
  const [from, setFrom] = useState<Spot | null>(start.from);
  const [to, setTo] = useState<Spot | null>(start.to);
  const [rows, setRows] = useState<Row[]>(() => toRows(start.via));
  const [whenKind, setWhenKind] = useState<WhenKind>(start.at === null ? 'any' : start.arriveBy ? 'arrive' : 'leave');
  const [when, setWhen] = useState(start.at === null ? '' : localInput(start.at));
  const [modes, setModes] = useState<Mode[]>(editing?.modes ?? ['drive', 'transit', 'walk']);
  const [flying, setFlying] = useState(start.via.some((v) => 'flightId' in v));
  const [addingFlight, setAddingFlight] = useState(false);
  const [vehicle, setVehicle] = useState<'gas' | 'electric'>(editing?.vehicle ?? 'gas');
  const [prefer, setPrefer] = useState<'time' | 'cost'>(editing?.prefer ?? 'time');
  const [reminder, setReminder] = useState(editing?.reminder ?? true);
  const [back, setBack] = useState(false);
  const [backKind, setBackKind] = useState<WhenKind>('any');
  const [backWhen, setBackWhen] = useState('');
  const [backStops, setBackStops] = useState(false);
  const [backFlight, setBackFlight] = useState('');

  // A new draft (a flight's button, a tapped spot, a way back) fills the form again.
  useEffect(() => {
    if (!draft || editing) return;
    if (draft.from !== undefined) setFrom(draft.from);
    if (draft.to !== undefined) setTo(draft.to);
    if (draft.via !== undefined) {
      setRows(toRows(draft.via));
      setFlying(draft.via.some((v) => 'flightId' in v));
    }
    if (draft.at !== undefined) {
      setWhenKind(draft.at === null ? 'any' : draft.arriveBy ? 'arrive' : 'leave');
      setWhen(draft.at === null ? '' : localInput(draft.at));
    }
  }, [draft?.stamp]);

  const flightIds = flying ? rows.flatMap((r) => ('flightId' in r ? [r.flightId] : [])) : [];
  const hasFlight = flightIds.length > 0;
  const outboundFlights = flightIds.join(',');
  // Suggest the flight home when the way back is asked for, or the flights change.
  useEffect(() => {
    if (back && hasFlight) setBackFlight((now) => (now && !flightIds.includes(now) ? now : flightBackFor(trip, flightIds)));
  }, [back, outboundFlights]);

  const at = whenKind === 'any' ? null : fromInput(when);
  const backAt = backKind === 'any' ? null : fromInput(backWhen);
  const groundModes = modes.length > 0;
  const ready =
    from !== null &&
    to !== null &&
    !(sameSpot(from, to) && !hasFlight) &&
    (groundModes || hasFlight) &&
    (whenKind === 'any' || at !== null) &&
    (!back || backKind === 'any' || backAt !== null) &&
    (!back || !hasFlight || backFlight !== '');
  const toggle = (m: Mode) => setModes((now) => (now.includes(m) ? now.filter((x) => x !== m) : [...now, m]));
  const move = (i: number, by: number) =>
    setRows((now) => {
      const next = [...now];
      const j = i + by;
      if (j < 0 || j >= next.length) return now;
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  const takeFlight = (id: string, on: boolean) =>
    setRows((now) => {
      if (!on) return now.filter((r) => !('flightId' in r && r.flightId === id));
      if (now.some((r) => 'flightId' in r && r.flightId === id)) return now;
      // In departure order among the flights already taken; after any stops otherwise.
      const departs = (fid: string) => trip.flights.find((f) => f.id === fid)?.departs ?? 0;
      const row: Row = { key: ++rowKey, flightId: id };
      const later = now.findIndex((r) => 'flightId' in r && departs(r.flightId) > departs(id));
      return later < 0 ? [...now, row] : [...now.slice(0, later), row, ...now.slice(later)];
    });

  /** The way back: the stops reversed if asked for, with the flight home in place of the flights out. */
  const backVia = (): ViaItem[] => {
    const out: ViaItem[] = [];
    let flew = false;
    for (const v of [...toVia(rows, flying)].reverse()) {
      if ('flightId' in v) {
        if (!flew && backFlight) out.push({ flightId: backFlight });
        flew = true;
      } else if (backStops) out.push(v);
    }
    return out;
  };

  return (
    <form
      className="card"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        const via = toVia(rows, flying);
        const arriveBy = whenKind === 'arrive';
        const made = editing
          ? await act.run(() => trips.editJourney(trip.id, editing.id, { from: from!, to: to!, via, at, arriveBy, modes, vehicle }))
          : await act.run(() =>
              trips.addJourney(trip.id, {
                from: from!,
                to: to!,
                via,
                at,
                arriveBy,
                modes,
                vehicle,
                prefer,
                reminder,
                back: back ? { at: backAt, arriveBy: backKind === 'arrive', via: backVia() } : undefined,
              })
            );
        if (made) onDone();
      }}
    >
      {/* From, the stops in order, then To: the way Google Maps lists them. */}
      <SpotPicker label="From" trip={trip} value={from} onChange={setFrom} />
      {rows.length > 0 && (
        <ol className="trips-via">
          {rows.map((r, i) => {
            const flight = 'flightId' in r ? trip.flights.find((f) => f.id === r.flightId) : null;
            if ('flightId' in r && !flying) return null;
            return (
              <li key={r.key} className="trips-via-row">
                <div className="grow" style={{ minWidth: 0 }}>
                  {'flightId' in r ? (
                    <div className="trips-via-flight">✈ {flight ? flightLabel(flight) : 'a flight no longer on the trip'}</div>
                  ) : (
                    <SpotPicker
                      label={`Stop ${rows.slice(0, i + 1).filter((x) => 'spot' in x).length}`}
                      trip={trip}
                      value={r.spot}
                      onChange={(spot) => setRows((now) => now.map((x) => (x.key === r.key ? { key: r.key, spot } : x)))}
                    />
                  )}
                </div>
                <div className="row" style={{ gap: '.2rem' }}>
                  <button type="button" className="btn subtle" aria-label="Earlier" disabled={i === 0} onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button type="button" className="btn subtle" aria-label="Later" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    ↓
                  </button>
                  <button type="button" className="btn subtle" aria-label="Take it out" onClick={() => setRows((now) => now.filter((x) => x.key !== r.key))}>
                    ✕
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="trips-journey-to">
        <SpotPicker label="To" trip={trip} value={to} onChange={setTo} />
        <button
          type="button"
          className="btn subtle"
          title="Swap"
          aria-label="Swap from and to, and reverse the stops"
          onClick={() => {
            setFrom(to);
            setTo(from);
            setRows((now) => [...now].reverse());
          }}
        >
          ⇅
        </button>
      </div>
      <button type="button" className="btn subtle" style={{ marginTop: 6 }} onClick={() => setRows((now) => [...now, { key: ++rowKey, spot: null }])}>
        ＋ Add a stop
      </button>
      {sameSpot(from, to) && !hasFlight && !back && <div className="meta warn">From and to are the same place. For a round trip, add stops, or use Return trip below.</div>}

      <div className="row wrap" style={{ gap: '.8rem', marginTop: 10 }}>
        {ALL_MODES.map((m) => (
          <label key={m} className="row" style={{ gap: '.3rem', alignItems: 'center' }}>
            <input type="checkbox" checked={modes.includes(m)} onChange={() => toggle(m)} />
            {MODE_LABEL[m]}
          </label>
        ))}
        <label className="row" style={{ gap: '.3rem', alignItems: 'center' }}>
          <input type="checkbox" checked={flying} onChange={(e) => setFlying(e.target.checked)} />
          Flights
        </label>
      </div>
      <div className="meta">Park and ride is driving to a station and riding the rest. Each stretch between stops gets its own ways to pick from.</div>

      {flying && (
        <div className="trips-flights-pick">
          {trip.flights.length === 0 && <div className="meta">No flights on this trip yet: add the one you are taking.</div>}
          {[...trip.flights]
            .sort((a, b) => a.departs - b.departs)
            .map((f) => (
              <label key={f.id} className="row" style={{ gap: '.4rem', alignItems: 'center' }}>
                <input type="checkbox" checked={flightIds.includes(f.id)} onChange={(e) => takeFlight(f.id, e.target.checked)} />
                <span>✈ {flightLabel(f)}</span>
              </label>
            ))}
          {addingFlight ? (
            <AddFlight
              trip={trip}
              hasKey={data.hasKey}
              onChanged={onChanged}
              onAdded={(id) => {
                takeFlight(id, true);
                setAddingFlight(false);
              }}
            />
          ) : (
            <button type="button" className="btn subtle" onClick={() => setAddingFlight(true)}>
              ＋ Add a flight
            </button>
          )}
        </div>
      )}

      <div style={{ marginTop: 10 }}>
        {hasFlight ? (
          <div className="meta">Times follow the flight: there by the airport lead time, and on from it half an hour after landing.</div>
        ) : (
          <WhenPicker label="When" kind={whenKind} value={when} onKind={setWhenKind} onValue={setWhen} />
        )}
      </div>

      {(modes.includes('drive') || modes.includes('park-ride')) && (
        <div className="row wrap" style={{ gap: '.4rem', marginTop: 8, alignItems: 'center' }}>
          <span className="meta">The car runs on</span>
          <select value={vehicle} aria-label="What the car runs on" onChange={(e) => setVehicle(e.target.value as 'gas' | 'electric')}>
            <option value="gas">gas, so show gas stations</option>
            <option value="electric">electricity, so show chargers</option>
          </select>
        </div>
      )}

      {!editing && (
        <div className="row wrap" style={{ gap: '.8rem', marginTop: 8, alignItems: 'center' }}>
          <PreferToggle value={prefer} onChange={setPrefer} />
          {(hasFlight || whenKind !== 'any') && (
            <label className="row" style={{ gap: '.3rem', alignItems: 'center' }}>
              <input type="checkbox" checked={reminder} onChange={(e) => setReminder(e.target.checked)} />
              Remind me when to leave
            </label>
          )}
        </div>
      )}

      {!editing && (
        <div className="trips-back">
          <label className="row" style={{ gap: '.3rem', alignItems: 'center' }}>
            <input type="checkbox" checked={back} onChange={(e) => setBack(e.target.checked)} />
            Return trip: plan the way back too
          </label>
          {back && (
            <div style={{ paddingLeft: '1.4rem', marginTop: 6, display: 'grid', gap: 6 }}>
              {hasFlight ? (
                <label className="row wrap" style={{ gap: '.4rem', alignItems: 'center' }}>
                  <span className="meta">Flight back</span>
                  <select value={backFlight} aria-label="The flight back" onChange={(e) => setBackFlight(e.target.value)}>
                    <option value="">Choose…</option>
                    {trip.flights
                      .filter((f) => !flightIds.includes(f.id))
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {flightLabel(f)}
                        </option>
                      ))}
                  </select>
                  {trip.flights.every((f) => flightIds.includes(f.id)) && <span className="meta warn">Add the flight back above first.</span>}
                </label>
              ) : (
                <WhenPicker label="Coming back" kind={backKind} value={backWhen} onKind={setBackKind} onValue={setBackWhen} />
              )}
              {rows.some((r) => 'spot' in r && r.spot) && (
                <label className="row" style={{ gap: '.3rem', alignItems: 'center' }}>
                  <input type="checkbox" checked={backStops} onChange={(e) => setBackStops(e.target.checked)} />
                  Stop at the same places on the way back
                </label>
              )}
            </div>
          )}
        </div>
      )}

      <div className="row wrap" style={{ gap: '.4rem', marginTop: 12 }}>
        <button className="btn primary" type="submit" disabled={!ready || act.busy}>
          {act.busy ? 'Saving…' : editing ? 'Save and look again' : 'Find ways'}
        </button>
        <button type="button" className="btn subtle" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {act.problem && <div className="banner">{act.problem}</div>}
    </form>
  );
}

function PreferToggle({ value, onChange }: { value: 'time' | 'cost'; onChange: (v: 'time' | 'cost') => void }) {
  return (
    <span className="trips-prefer" role="group" aria-label="Put first">
      {(['time', 'cost'] as const).map((v) => (
        <button key={v} type="button" className={`btn${value === v ? ' on' : ''}`} aria-pressed={value === v} onClick={() => onChange(v)}>
          {v === 'time' ? 'Fastest' : 'Cheapest'}
        </button>
      ))}
    </span>
  );
}

/* ---------------------------------------------------------------- */
/* One journey                                                        */
/* ---------------------------------------------------------------- */

function costText(o: JourneyOption): string {
  if (!o.cost) return 'fare not known';
  const money = moneyText(o.cost.amount, o.cost.currency);
  return `${o.cost.amount === 0 ? 'free' : o.cost.estimate ? `about ${money}` : money}${o.cost.note ? ` ${o.cost.note}` : ''}`;
}

/** "🚶 5 · 🚌 15 · 🚶 3": each leg, and for a ride its line. */
function legChain(o: JourneyOption): string {
  return o.legs.map((l) => `${LEG_GLYPH[l.mode]} ${l.line ?? durationText((l.arrives - l.departs) / 1000)}`).join(' · ');
}

/**
 * The zone a stretch's times are shown in: next to a flight, that airport's,
 * the way the flight's own times are (the drive to DEN at Denver's 7:25, beside
 * the flight at Denver's 10:00); otherwise this device's, having nothing better.
 */
function zoneOf(j: Journey, i: number, flights: readonly Flight[]): Flight['from'] | undefined {
  const at = (k: number) => flights.find((f) => f.id === j.sections[k]?.flightId);
  for (let k = i - 1; k >= 0; k--) if (at(k)) return at(k)!.to;
  for (let k = i + 1; k < j.sections.length; k++) if (at(k)) return at(k)!.from;
  return undefined;
}

const picked = (x: JourneySection) => x.options.find((o) => o.id === x.chosen) ?? x.options[0] ?? null;

function OptionRow({ o, on, timed, tz, units, onPick }: { o: JourneyOption; on: boolean; timed: boolean; tz?: string; units: 'imperial' | 'metric'; onPick: () => void }) {
  return (
    <button type="button" className={`trips-option${on ? ' on' : ''}`} aria-pressed={on} onClick={onPick}>
      <div className="row between" style={{ gap: '.6rem' }}>
        <span className="title">{durationText(o.durationS)}</span>
        <span className="meta">{costText(o)}</span>
      </div>
      <div className="meta">
        {MODE_LABEL[o.mode]}
        {timed ? ` · ${clockText(o.departs, tz)} – ${clockText(o.arrives, tz)}` : ''} · {distanceText(o.distanceKm, units)}
        {o.transfers > 0 ? ` · ${o.transfers} change${o.transfers === 1 ? '' : 's'}` : ''}
      </div>
      <div className="trips-legs">{legChain(o)}</div>
    </button>
  );
}

function LegList({ o, timed, tz, units }: { o: JourneyOption; timed: boolean; tz?: string; units: 'imperial' | 'metric' }) {
  return (
    <ol className="trips-leg-list">
      {o.legs.map((l, i) => (
        <li key={i}>
          <span className="trips-leg-dot" style={l.color ? { background: l.color } : undefined} aria-hidden />
          <div>
            <div>
              {LEG_GLYPH[l.mode]}{' '}
              {l.line ? (
                <strong>
                  {l.line}
                  {l.headsign ? ` towards ${l.headsign}` : ''}
                </strong>
              ) : l.mode === 'walk' ? (
                'Walk'
              ) : l.mode === 'drive' ? (
                'Drive'
              ) : (
                'Ride'
              )}
              {l.agency ? <span className="meta"> · {l.agency}</span> : null}
            </div>
            <div className="meta">
              {timed ? `${clockText(l.departs, tz)} ` : ''}
              {l.from || 'start'} → {timed ? `${clockText(l.arrives, tz)} ` : ''}
              {l.to || 'end'} · {durationText((l.arrives - l.departs) / 1000)}
              {l.distanceKm ? ` · ${distanceText(l.distanceKm, units)}` : ''}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One stretch on the ground: its options, the picked one's legs, and for a drive what is along it and at its end. */
function GroundStretch({
  j,
  airport,
  x,
  index,
  to,
  units,
  busy,
  onEdit,
  onShow,
}: {
  j: Journey;
  /** The airport whose zone its times are shown in, beside a flight; else this device's. */
  airport?: Flight['from'];
  x: JourneySection;
  index: number;
  to: Spot;
  units: 'imperial' | 'metric';
  busy: boolean;
  onEdit: (body: Parameters<typeof trips.editJourney>[2]) => void;
  onShow: (p: { lat: number; lon: number }) => void;
}) {
  const [allStations, setAllStations] = useState(false);
  const tz = airport?.tz;
  const chosen = x.options.find((o) => o.id === x.chosen) ?? null;
  const drive = chosen?.mode === 'drive' ? chosen : null;
  const stationWord = j.vehicle === 'electric' ? 'charger' : 'gas station';
  const shown = allStations ? x.stations : x.stations.slice(0, 6);
  return (
    <>
      {/* Nothing yet is not nothing found: while it is being looked up, the card's "Looking up…" says so. */}
      {x.options.length === 0 && !j.looking && <div className="empty">No way found{x.problems.length ? '.' : '. Try another time.'}</div>}
      <div className="trips-options">
        {x.options.map((o) => (
          <OptionRow key={o.id} o={o} on={o.id === x.chosen} timed={j.timed} tz={tz} units={units} onPick={() => onEdit({ section: index, chosen: o.id })} />
        ))}
      </div>
      {x.problems.map((p, i) => (
        <div key={i} className="meta warn">
          {p}
        </div>
      ))}
      {chosen && <LegList o={chosen} timed={j.timed} tz={tz} units={units} />}
      {chosen && airport && j.timed && <div className="meta">Times are local to {airport.iata}, like the flight's.</div>}

      {drive && (
        <div className="trips-drive">
          <div className="meta">
            {x.stations.length === 0 ? `No ${stationWord}s found along the way.` : `${x.stations.length} ${stationWord}${x.stations.length === 1 ? '' : 's'} along the way.`}
            {x.gap && (
              <strong className="warn">
                {' '}
                Longest stretch without one: {distanceText(x.gap.km, units)}, from {distanceText(x.gap.fromKm, units)} in.
              </strong>
            )}
          </div>
          {x.stations.length > 0 && (
            <ul className="trips-stops">
              {shown.map((s) => (
                <li key={s.id}>
                  <button type="button" className="trips-place" onClick={() => onShow(s)}>
                    <span>
                      {distanceText(s.atKm, units)} · {s.name ?? (j.vehicle === 'electric' ? 'Charger' : 'Gas station')}
                    </span>
                    {s.details.length > 0 && <span className="meta"> {s.details.join(' · ')}</span>}
                  </button>
                </li>
              ))}
              {x.stations.length > shown.length && (
                <li>
                  <button type="button" className="btn subtle" onClick={() => setAllStations(true)}>
                    All {x.stations.length}
                  </button>
                </li>
              )}
            </ul>
          )}

          <div className="meta" style={{ marginTop: 8 }}>
            Parking near {to.name}
          </div>
          {x.residential && !x.parkingAnyway ? (
            <div className="meta">
              This looks like somebody's home, so parking was not looked for.{' '}
              <button type="button" className="btn subtle" disabled={busy} onClick={() => onEdit({ section: index, parkingAnyway: true })}>
                Look anyway
              </button>
            </div>
          ) : x.parking === null ? (
            <div className="meta">Not looked up.</div>
          ) : x.parking.length === 0 ? (
            <div className="meta">None on the map within 1 km.</div>
          ) : (
            <ul className="trips-stops">
              {x.parking.slice(0, 6).map((p) => (
                <li key={p.id}>
                  <button type="button" className="trips-place" onClick={() => onShow(p)}>
                    <span>
                      {distanceText(p.atKm, units)} · {p.name ?? 'Parking'}
                    </span>
                    {p.details.length > 0 && <span className="meta"> {p.details.join(' · ')}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

/** The whole journey in one line: how long door to door, and what the picked ways cost together. */
function totals(j: Journey): string | null {
  if (j.sections.length < 2) return null;
  const ground = j.sections.filter((x) => x.flightId === null).map(picked);
  if (ground.some((o) => o === null)) return null;
  const options = ground as JourneyOption[];
  const first = j.sections[0]!.flightId === null ? options[0] : null;
  const last = j.sections.at(-1)!.flightId === null ? options.at(-1) : null;
  const time = j.timed && first && last ? durationText((last.arrives - first.departs) / 1000) : `${durationText(options.reduce((n, o) => n + o.durationS, 0))} on the move`;
  const known = options.filter((o) => o.cost !== null);
  const currency = known[0]?.cost?.currency ?? 'USD';
  const sum = known.reduce((n, o) => n + o.cost!.amount, 0);
  const cost = known.length ? `${known.some((o) => o.cost!.estimate) ? 'about ' : ''}${moneyText(sum, currency)}${known.length < options.length ? ' plus fares not known' : ''}` : 'fares not known';
  return `Altogether: ${time}${j.timed && first && last ? ' door to door' : ''}, ${cost}${j.sections.some((x) => x.flightId) ? ' on the ground (the flight is not counted)' : ''}.`;
}

function JourneyCard({
  trip,
  data,
  j,
  units,
  hasWayBack,
  onChanged,
  onShow,
  onDraft,
}: {
  trip: Trip;
  data: TripsState;
  j: Journey;
  units: 'imperial' | 'metric';
  hasWayBack: boolean;
  onChanged: () => void;
  onShow: (p: { lat: number; lon: number }) => void;
  onDraft: (d: Omit<JourneyDraft, 'stamp'>) => void;
}) {
  const act = useAction();
  const [editing, setEditing] = useState(false);
  const edit = (body: Parameters<typeof trips.editJourney>[2]) => void act.run(() => trips.editJourney(trip.id, j.id, body)).then(onChanged);
  const timetabled = j.sections.some((x) => x.options.some((o) => o.mode === 'transit' || o.mode === 'park-ride')) || j.modes.includes('transit') || j.modes.includes('park-ride');
  const first = j.sections[0]?.flightId === null ? picked(j.sections[0]!) : null;
  const leaveAt = first ? (first.legs[0]?.departs ?? first.departs) : null;
  const sum = totals(j);
  const outbound = j.returnOf ? (trip.journeys ?? []).find((x) => x.id === j.returnOf) : null;

  if (editing) {
    return (
      <JourneyForm
        trip={trip}
        data={data}
        editing={j}
        draft={null}
        onChanged={onChanged}
        onCancel={() => setEditing(false)}
        onDone={() => {
          setEditing(false);
          onChanged();
        }}
      />
    );
  }

  return (
    <div className="card trips-journey">
      <div className="row between" style={{ gap: '.6rem', alignItems: 'flex-start' }}>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="title">
            {j.returnOf && <span className="trips-badge">Way back</span>}
            {j.stops.map((s) => s.name).join(' → ')}
          </div>
          <div className="meta">
            {j.at !== null
              ? `${j.arriveBy ? 'Arrive by' : 'Leave at'} ${clockText(j.at)}, ${dayText(j.at)}`
              : j.timed
                ? 'Times follow the flight'
                : 'No time set: looked up as leaving now'}
            {outbound && outbound.at !== null ? ` · out ${dayText(outbound.at)}` : ''}
          </div>
        </div>
        <button className="btn subtle" disabled={act.busy || j.looking} title="Change the stops, ways or time" onClick={() => setEditing(true)}>
          ✎
        </button>
        <button
          className="btn subtle"
          disabled={act.busy || j.looking}
          title="Ask again: new times, prices and stations"
          onClick={() => void act.run(() => trips.refreshJourney(trip.id, j.id)).then(onChanged)}
        >
          {act.busy || j.looking ? '…' : '↻'}
        </button>
        <button
          className="btn subtle"
          aria-label={`Remove the journey to ${j.stops.at(-1)?.name}`}
          disabled={act.busy}
          onClick={async () => {
            if (!confirm(`Remove the journey to ${j.stops.at(-1)?.name}? Its reminder goes too if it is not done. Its flights stay on the trip.`)) return;
            await act.run(() => trips.removeJourney(trip.id, j.id));
            onChanged();
          }}
        >
          ✕
        </button>
      </div>

      <div className="row wrap" style={{ gap: '.6rem', marginTop: 8, alignItems: 'center' }}>
        <PreferToggle value={j.prefer} onChange={(prefer) => edit({ prefer })} />
        <span className="meta">{j.fetchedAt ? `Looked up ${fromNow(j.fetchedAt)}.` : j.looking ? '' : 'Not looked up yet: press ↻.'}</span>
      </div>
      {j.looking && (
        <div className="trips-looking" role="status">
          Looking up the ways{j.sections.length > 1 ? `, ${j.sections.filter((x) => x.flightId === null).length} stretches` : ''}… Usually a few seconds a stretch; it carries on if you leave this page.
        </div>
      )}
      {sum && <div style={{ marginTop: 6 }}>{sum}</div>}

      {j.sections.map((x, i) => {
        const a = j.stops[i]!;
        const b = j.stops[i + 1]!;
        const flight = x.flightId ? trip.flights.find((f) => f.id === x.flightId) : null;
        return (
          <div key={i} className="trips-stretch">
            {j.sections.length > 1 && (
              <div className="trips-stretch-head">
                <span className="trips-stretch-number">{i + 1}</span> {a.name} → {b.name}
              </div>
            )}
            {x.flightId ? (
              flight ? (
                <FlightCard trip={trip} flight={flight} hasKey={data.hasKey} onChanged={onChanged} />
              ) : (
                <div className="meta warn">That flight is no longer on the trip: ✎ to take it out of the journey.</div>
              )
            ) : (
              <GroundStretch j={j} airport={zoneOf(j, i, trip.flights)} x={x} index={i} to={b} units={units} busy={act.busy} onEdit={edit} onShow={onShow} />
            )}
          </div>
        );
      })}

      {j.timed && first ? (
        <label className="row" style={{ gap: '.3rem', alignItems: 'center', marginTop: 8 }}>
          <input type="checkbox" checked={j.reminder} onChange={(e) => edit({ reminder: e.target.checked })} />
          Remind me when to leave{leaveAt ? `, ${clockText(leaveAt)} ${dayText(leaveAt)}` : ''}
          {j.reminder && j.task !== 'none' ? <span className="meta"> · {TASK_WORDS[j.task]}</span> : null}
        </label>
      ) : !j.timed ? (
        <div className="meta" style={{ marginTop: 8 }}>
          Give it a time (✎) to be reminded when to leave.
        </div>
      ) : null}

      {!j.returnOf && !hasWayBack && (
        <button
          className="btn subtle"
          style={{ marginTop: 8 }}
          onClick={() =>
            onDraft({
              from: j.stops.at(-1)!,
              to: j.stops[0]!,
              // The stops again in reverse; flights are left to choose, since the one out is not the one home.
              via: [...j.via].reverse().filter((v) => 'spot' in v),
              at: null,
              arriveBy: false,
            })
          }
        >
          ↩ Plan the way back
        </button>
      )}

      {timetabled && (
        <div className="meta" style={{ marginTop: 8 }}>
          Public transport from{' '}
          <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">
            Transitous and its sources
          </a>
          ; fares only where the operator publishes them.
        </div>
      )}
      {act.problem && <div className="banner">{act.problem}</div>}
    </div>
  );
}

export function Journeys({
  trip,
  data,
  draft,
  onChanged,
  onShow,
  onDraft,
}: {
  trip: Trip;
  data: TripsState;
  draft: JourneyDraft | null;
  onChanged: () => void;
  onShow: (p: { lat: number; lon: number }) => void;
  onDraft: (d: Omit<JourneyDraft, 'stamp'>) => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (draft) setOpen(true);
  }, [draft?.stamp]);
  const units = data.costs?.units ?? 'imperial';
  if (!data.costs) return <div className="meta">The server is older than journeys; restart it to plan them.</div>;
  const journeys = trip.journeys ?? [];
  return (
    <>
      {journeys.map((j) => (
        <JourneyCard
          key={j.id}
          trip={trip}
          data={data}
          j={j}
          units={units}
          hasWayBack={journeys.some((x) => x.returnOf === j.id)}
          onChanged={onChanged}
          onShow={onShow}
          onDraft={onDraft}
        />
      ))}
      {open ? (
        <JourneyForm
          key={draft?.stamp ?? 'new'}
          trip={trip}
          data={data}
          editing={null}
          draft={draft}
          onChanged={onChanged}
          onCancel={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            onChanged();
          }}
        />
      ) : (
        <button className="btn" onClick={() => setOpen(true)}>
          ＋ Plan a journey
        </button>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- */
/* A spot tapped on the map                                           */
/* ---------------------------------------------------------------- */

export function PickedSpot({
  trip,
  at,
  onChanged,
  onDraft,
  onClose,
}: {
  trip: Trip;
  at: { lat: number; lon: number };
  onChanged: () => void;
  onDraft: (d: Omit<JourneyDraft, 'stamp'>) => void;
  onClose: () => void;
}) {
  const act = useAction();
  const [found, setFound] = useState<FoundPlace | null>(null);
  const [kind, setKind] = useState<PlaceKind>('visit');

  useEffect(() => {
    let live = true;
    setFound(null);
    void trips.reversePlace(at.lat, at.lon).then(
      (r) => live && setFound(r.place),
      () => live && setFound({ name: `${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}`, address: '', lat: at.lat, lon: at.lon })
    );
    return () => {
      live = false;
    };
  }, [at.lat, at.lon]);

  const spot: Spot = { name: found?.name ?? 'Picked spot', lat: at.lat, lon: at.lon };
  return (
    <div className="card trips-picked">
      <div className="row between" style={{ gap: '.6rem' }}>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="title">{found ? found.name : 'Finding what is here…'}</div>
          {found?.address && <div className="meta truncate">{found.address}</div>}
        </div>
        <button className="btn subtle" aria-label="Forget this spot" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="row wrap" style={{ gap: '.4rem', marginTop: 8 }}>
        <select value={kind} aria-label="What kind of place" onChange={(e) => setKind(e.target.value as PlaceKind)}>
          {(['stay', 'visit', 'food', 'other'] as PlaceKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <button
          className="btn"
          disabled={!found || act.busy}
          onClick={async () => {
            const ok = await act.run(() => trips.addPlace(trip.id, { ...(found as FoundPlace), lat: at.lat, lon: at.lon, kind }));
            if (ok) {
              onChanged();
              onClose();
            }
          }}
        >
          Add as a place
        </button>
        <button className="btn" disabled={!found} onClick={() => onDraft({ from: spot })}>
          Start a journey here
        </button>
        <button className="btn" disabled={!found} onClick={() => onDraft({ to: spot })}>
          End a journey here
        </button>
      </div>
      {act.problem && <div className="banner">{act.problem}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- */
/* What driving costs                                                 */
/* ---------------------------------------------------------------- */

export function CostsCard({ data, onChanged }: { data: TripsState; onChanged: () => void }) {
  const act = useAction();
  const costs = data.costs;
  if (!costs) return null;
  const imperial = costs.units === 'imperial';
  const save = (body: Partial<CostSettings>) => act.run(() => trips.costs(body)).then(onChanged);
  const number = (key: 'gasPrice' | 'gasEconomy' | 'kwhPrice' | 'kwhEconomy', aria: string, step: string) => (
    <input
      key={`${key}-${costs[key]}`}
      type="number"
      step={step}
      min="0"
      defaultValue={costs[key]}
      aria-label={aria}
      style={{ width: '5.5rem' }}
      onBlur={(e) => {
        const v = Number(e.target.value);
        if (Number.isFinite(v) && v !== costs[key]) void save({ [key]: v });
      }}
    />
  );
  return (
    <>
      <h3 style={{ marginTop: 22 }}>What driving costs</h3>
      <div className="card">
        <div className="meta">For comparing journeys: the fuel a drive uses, from these. Parking is not in the number.</div>
        <div className="row wrap" style={{ gap: '.4rem', marginTop: 8, alignItems: 'center' }}>
          <select value={costs.units} aria-label="Units" onChange={(e) => void save({ units: e.target.value as 'imperial' | 'metric' })}>
            <option value="imperial">Miles and gallons</option>
            <option value="metric">Kilometres and litres</option>
          </select>
          <input
            key={costs.currency}
            defaultValue={costs.currency}
            aria-label="Currency, like USD"
            maxLength={3}
            style={{ width: '4.5rem', textTransform: 'uppercase' }}
            onBlur={(e) => {
              const v = e.target.value.trim().toUpperCase();
              if (/^[A-Z]{3}$/.test(v) && v !== costs.currency) void save({ currency: v });
            }}
          />
        </div>
        <div className="row wrap" style={{ gap: '.4rem', marginTop: 8, alignItems: 'center' }}>
          <span className="meta">Gas:</span>
          {number('gasPrice', `Price of a ${imperial ? 'gallon' : 'litre'}`, '0.01')}
          <span className="meta">a {imperial ? 'gallon' : 'litre'},</span>
          {number('gasEconomy', imperial ? 'Miles per gallon' : 'Km per litre', '0.1')}
          <span className="meta">{imperial ? 'miles a gallon' : 'km a litre'}</span>
        </div>
        <div className="row wrap" style={{ gap: '.4rem', marginTop: 8, alignItems: 'center' }}>
          <span className="meta">Electric:</span>
          {number('kwhPrice', 'Price of a kWh', '0.01')}
          <span className="meta">a kWh,</span>
          {number('kwhEconomy', imperial ? 'Miles per kWh' : 'Km per kWh', '0.1')}
          <span className="meta">{imperial ? 'miles a kWh' : 'km a kWh'}</span>
        </div>
        <div className="meta" style={{ marginTop: 6 }}>Used the next time a journey is looked up.</div>
        {act.problem && <div className="banner">{act.problem}</div>}
      </div>
    </>
  );
}
