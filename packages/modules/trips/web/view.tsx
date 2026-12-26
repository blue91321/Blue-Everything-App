/**
 * The Trips tab: a list of trips, and each trip as a map, its flights, its
 * places and its checklist.
 *
 * The flights are the part that does the most, and two things about them are
 * worth knowing before reading the code:
 *
 *   - **Times are at the airport.** Every time on a flight is shown in that
 *     airport's zone, the way a boarding pass shows it, with the day beside it
 *     when landing is on another day.
 *   - **The screen says where each fact came from.** Typed, or from the flight
 *     service and how long ago, and when it will look again. A gate number with
 *     no age is the stale-number-as-fact this app is built against.
 *
 * What a trip puts on your to-do list is listed under each flight and each
 * checklist item, so a task appearing on the Dashboard has a visible reason.
 *
 * Getting around (2026-11-29) is `Journeys.tsx`: driving, walking, public
 * transport, flights and a mix, with stops and a way back, compared fastest
 * or cheapest. Flights are a way to travel in a journey, ticked beside the
 * others, so a road trip shows none; a flight no journey takes is listed
 * under the journeys rather than hidden. The flight cards are `Flights.tsx`.
 * The map is interactive: tap it to pick a spot, open a station or a car
 * park for what it has, and make it bigger.
 *
 * The list has every trip on one map (`AllTripsMap`, 2026-11-30), each in
 * the colour of the dot on its row, and a new trip is only a name.
 */
import { useEffect, useState } from 'react';
import { useNow } from '@app/clock';
import { useAction, useAsync } from '@app/useAsync';
import { popStep, pushStep } from '@app/view-history';
import { OptionalDate } from '@app/controls';
import { Editable } from '@app/ui-text';
import type { FeatureViewProps } from '@app/features/index';
import { AllTripsMap, TripMap, tripColour, tripHasMap } from './TripMap';
import { CostsCard, Journeys, PickedSpot, type JourneyDraft } from './Journeys';
import { FlightCard } from './Flights';
import './trips.css';
import {
  dayOf,
  fromNow,
  KIND_GLYPH,
  KIND_LABEL,
  spaced,
  statusIsBad,
  statusText,
  trips,
  type FoundPlace,
  type PlaceKind,
  type Trip,
  type TripsState,
} from './trips-api';

export default function Trips({ local, focus, onFocused }: FeatureViewProps) {
  useNow();
  const state = useAsync(() => trips.get());
  const [openId, setOpenId] = useState<string | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [tab, setTab] = useState<TabId>('trips');

  function open(id: string) {
    setStep(pushStep(() => {
      setOpenId(null);
      setStep(null);
    }));
    setOpenId(id);
    window.scrollTo(0, 0);
  }
  function close() {
    if (step !== null) popStep(step);
    else setOpenId(null);
  }

  // The Dashboard card asks for a trip by id.
  useEffect(() => {
    if (!focus || !state.data) return;
    if (state.data.trips.some((t) => t.id === focus)) setOpenId(focus);
    onFocused?.();
  }, [focus, state.data, onFocused]);

  if (state.loading) return <div className="empty">loading…</div>;
  if (state.error) return <div className="banner">Could not load trips: {state.error.message}</div>;
  const data = state.data;
  if (!data) return null;

  const trip = data.trips.find((t) => t.id === openId);
  if (trip) return <TripPage trip={trip} data={data} onBack={close} onChanged={state.reload} />;

  return (
    <section className="trips">
      {/* No heading: the screen's own title already says Trips, and so does the first tab. */}
      <div className="tabs" role="tablist" aria-label="Trips sections">
        {TABS.map((entry) => (
          <button key={entry.id} role="tab" className={`tab${tab === entry.id ? ' on' : ''}`} aria-selected={tab === entry.id} onClick={() => setTab(entry.id)}>
            <Editable id={`tab:trips:${entry.id}`} fallback={entry.label} inButton />
          </button>
        ))}
      </div>
      {tab === 'trips' && <TripList data={data} onOpen={open} onChanged={state.reload} />}
      {tab === 'notifications' && <RemindersCard data={data} onChanged={state.reload} />}
      {tab === 'settings' && (
        <>
          <FlightStatusCard data={data} local={local} onChanged={state.reload} />
          <CostsCard data={data} onChanged={state.reload} />
          <div className="meta" style={{ marginTop: 16 }}>
            Maps are OpenStreetMap's, and the tiles come from their servers as you look. Place searches, stations and parking go through
            the PC to OpenStreetMap's Nominatim. Flight numbers and dates go to AeroDataBox only when a key is set.
          </div>
        </>
      )}
    </section>
  );
}

/**
 * Three tabs (2026-11-30), so the first is only the trips: the map of them all,
 * a name box to add one, and the list. What a trip reminds you of is
 * Notifications; the flight service, its budget and what driving costs are
 * Settings. A trip's page has no tabs: it is one trip.
 */
type TabId = 'trips' | 'notifications' | 'settings';
const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'trips', label: 'Trips' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'settings', label: 'Settings' },
];

/* ---------------------------------------------------------------- */
/* The list                                                           */
/* ---------------------------------------------------------------- */

function TripList({
  data,
  onOpen,
  onChanged,
}: {
  data: TripsState;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState('');
  const act = useAction();
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = data.trips.filter((t) => !t.end || t.end >= today);
  const past = data.trips.filter((t) => t.end && t.end < today).reverse();
  // The row's dot is the trip's colour on the map, when it is on the map.
  const colourOf = (t: Trip) => (tripHasMap(t) ? tripColour(data.trips.indexOf(t)) : null);

  return (
    <>
      {act.problem && <div className="banner">{act.problem}</div>}

      {/* A name is all a new trip needs; its days are set on its page, or come from its flights. */}
      <form
        className="card row"
        style={{ gap: '.4rem' }}
        onSubmit={async (e) => {
          e.preventDefault();
          const made = await act.run(() => trips.create({ name, start: null, end: null }));
          if (made) {
            setName('');
            onChanged();
            onOpen(made.id);
          }
        }}
      >
        <input className="grow" value={name} placeholder="New trip, e.g. Tokyo in March" aria-label="Trip name" onChange={(e) => setName(e.target.value)} />
        <button className="btn primary" type="submit" disabled={act.busy || !name.trim()}>
          Add trip
        </button>
      </form>

      {data.trips.some(tripHasMap) && (
        <div style={{ marginBottom: 12 }}>
          <AllTripsMap trips={data.trips} today={today} onOpen={onOpen} />
          {data.trips.some((t) => !tripHasMap(t)) && (
            <div className="meta" style={{ marginTop: 4 }}>
              Not on the map yet: {data.trips.filter((t) => !tripHasMap(t)).map((t) => t.name).join(', ')}. A place, a flight or a journey puts a trip there.
            </div>
          )}
        </div>
      )}

      {upcoming.length === 0 && past.length === 0 && <div className="empty">No trips yet.</div>}
      {upcoming.map((t) => (
        <TripRow key={t.id} trip={t} colour={colourOf(t)} onOpen={() => onOpen(t.id)} />
      ))}
      {past.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary className="meta">Past trips ({past.length})</summary>
          {past.map((t) => (
            <TripRow key={t.id} trip={t} colour={colourOf(t)} onOpen={() => onOpen(t.id)} />
          ))}
        </details>
      )}

    </>
  );
}

function TripRow({ trip, colour, onOpen }: { trip: Trip; colour: string | null; onOpen: () => void }) {
  const now = Date.now();
  const next = trip.flights.find((f) => (f.live?.arrives ?? f.arrives) > now);
  return (
    <button className="card trips-row" onClick={onOpen}>
      <div className="title">
        {colour && <span className="trips-swatch" style={{ background: colour }} aria-hidden="true" />}
        {trip.name}
      </div>
      <div className="meta">
        {trip.start ? `${dayOf(trip.start)}${trip.end && trip.end !== trip.start ? ` – ${dayOf(trip.end)}` : ''}` : 'no dates yet'}
        {' · '}
        {trip.flights.length} flight{trip.flights.length === 1 ? '' : 's'} · {trip.places.length} place
        {trip.places.length === 1 ? '' : 's'}
      </div>
      {next && (
        <div className={`meta${statusIsBad(next) ? ' urgent' : ''}`}>
          Next: {spaced(next.number)} {next.from.iata} → {next.to.iata}, {fromNow(next.live?.departs ?? next.departs, now)}
          {next.live?.status ? ` · ${statusText(next.live.status)}` : ''}
        </div>
      )}
    </button>
  );
}

/* ---------------------------------------------------------------- */
/* One trip                                                           */
/* ---------------------------------------------------------------- */

function TripPage({ trip, data, onBack, onChanged }: { trip: Trip; data: TripsState; onBack: () => void; onChanged: () => void }) {
  const act = useAction();
  const [focus, setFocus] = useState<{ lat: number; lon: number; at: number } | null>(null);
  const [picked, setPicked] = useState<{ lat: number; lon: number } | null>(null);
  const [big, setBig] = useState(false);
  const [draft, setDraft] = useState<JourneyDraft | null>(null);
  const [name, setName] = useState(trip.name);
  const plan = (d: Omit<JourneyDraft, 'stamp'>) => {
    setDraft({ ...d, stamp: Date.now() });
    // The form is below the journeys; bring it into view.
    setTimeout(() => document.getElementById('trips-getting-around')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const show = (p: { lat: number; lon: number }) => setFocus({ lat: p.lat, lon: p.lon, at: Date.now() });
  const flown = new Set((trip.journeys ?? []).flatMap((j) => j.sections.map((x) => x.flightId)));
  const loose = trip.flights.filter((f) => !flown.has(f.id));
  useEffect(() => setName(trip.name), [trip.name]);

  const save = (body: Parameters<typeof trips.update>[1]) => act.run(() => trips.update(trip.id, body)).then(onChanged);

  return (
    <section className="trips">
      <button className="btn subtle" onClick={onBack}>
        ‹ Trips
      </button>
      {act.problem && <div className="banner">{act.problem}</div>}

      <div className="card">
        <input
          className="trips-name"
          value={name}
          aria-label="Trip name"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== trip.name && void save({ name })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <div className="row wrap" style={{ gap: '.4rem', marginTop: 6, alignItems: 'center' }}>
          <span className="meta">From</span>
          <OptionalDate value={trip.typedStart ?? ''} label="First day" onChange={(v) => void save({ start: v || null })} />
          <span className="meta">to</span>
          <OptionalDate value={trip.typedEnd ?? ''} label="Last day" onChange={(v) => void save({ end: v || null })} />
        </div>
        {!trip.typedStart && trip.start && (
          <div className="meta" style={{ marginTop: 4 }}>
            From its flights: {dayOf(trip.start)}
            {trip.end && trip.end !== trip.start ? ` – ${dayOf(trip.end)}` : ''}
          </div>
        )}
      </div>

      <div className="row between" style={{ marginTop: 12, alignItems: 'center', gap: '.6rem' }}>
        <span className="meta">Tap the map to pick a spot. The layers button switches stations and parking on and off.</span>
        <button className="btn subtle" onClick={() => setBig((b) => !b)} aria-pressed={big}>
          {big ? 'Smaller map' : 'Bigger map'}
        </button>
      </div>
      <TripMap
        flights={trip.flights}
        places={trip.places}
        journeys={trip.journeys ?? []}
        units={data.costs?.units ?? 'imperial'}
        focus={focus}
        picked={picked}
        big={big}
        onPick={setPicked}
        onAddStop={(s) =>
          void trips
            .addPlace(trip.id, { name: s.name ?? (s.kind === 'parking' ? 'Parking' : s.kind === 'charging' ? 'Charger' : 'Gas station'), address: s.details.join(' · '), lat: s.lat, lon: s.lon, kind: 'other' })
            .then(onChanged, (e: unknown) => alert(e instanceof Error ? e.message : 'could not add it'))
        }
      />
      {picked && <PickedSpot trip={trip} at={picked} onChanged={onChanged} onDraft={plan} onClose={() => setPicked(null)} />}

      <h3 id="trips-getting-around">Getting around</h3>
      <Journeys trip={trip} data={data} draft={draft} onChanged={onChanged} onShow={show} onDraft={plan} />

      {/* Flights live in the journeys that take them; one that none does is still shown, never hidden. */}
      {loose.length > 0 && (
        <>
          <h3>Flights not in a journey</h3>
          {loose.map((f) => (
            <FlightCard key={f.id} trip={trip} flight={f} hasKey={data.hasKey} onPlan={() => plan({ via: [{ flightId: f.id }] })} onChanged={onChanged} />
          ))}
        </>
      )}

      <h3>Places</h3>
      <Places trip={trip} onChanged={onChanged} onShow={show} />

      <h3>Checklist</h3>
      <Checklist trip={trip} onChanged={onChanged} />

      <div style={{ marginTop: 24 }}>
        <button
          className="btn subtle danger"
          disabled={act.busy}
          onClick={async () => {
            if (!confirm(`Delete "${trip.name}"? Its tasks that are not done yet are deleted too; finished ones stay.`)) return;
            const ok = await act.run(() => trips.remove(trip.id));
            if (ok) {
              onBack();
              onChanged();
            }
          }}
        >
          Delete trip
        </button>
      </div>
    </section>
  );
}

const KINDS: PlaceKind[] = ['stay', 'visit', 'food', 'other'];

function Places({ trip, onChanged, onShow }: { trip: Trip; onChanged: () => void; onShow: (p: { lat: number; lon: number }) => void }) {
  const act = useAction();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<PlaceKind>('visit');
  const [hits, setHits] = useState<FoundPlace[] | null>(null);

  return (
    <>
      {trip.places.map((p) => (
        <div key={p.id} className="card row between" style={{ gap: '.6rem', alignItems: 'flex-start' }}>
          <button className="grow trips-place" onClick={() => onShow(p)} title="Show on the map">
            <div className="title">
              {KIND_GLYPH[p.kind]} {p.name}
            </div>
            {p.address && <div className="meta truncate">{p.address}</div>}
          </button>
          <select
            value={p.kind}
            aria-label="What kind of place"
            onChange={(e) => void act.run(() => trips.editPlace(trip.id, p.id, { kind: e.target.value as PlaceKind })).then(onChanged)}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <a
            className="btn subtle"
            href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}`}
            target="_blank"
            rel="noreferrer"
            title="Open in OpenStreetMap"
          >
            ↗
          </a>
          <button
            className="btn subtle"
            aria-label={`Remove ${p.name}`}
            onClick={() => void act.run(() => trips.removePlace(trip.id, p.id)).then(onChanged)}
          >
            ✕
          </button>
        </div>
      ))}

      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault();
          const found = await act.run(() => trips.searchPlaces(query.trim()));
          setHits(found?.places ?? null);
        }}
      >
        <div className="row wrap" style={{ gap: '.4rem' }}>
          <input className="grow" value={query} placeholder="Hotel, address, museum…" aria-label="Find a place" onChange={(e) => setQuery(e.target.value)} />
          <select value={kind} aria-label="What kind of place" onChange={(e) => setKind(e.target.value as PlaceKind)}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <button className="btn" type="submit" disabled={act.busy || query.trim().length < 2}>
            {act.busy ? 'Looking…' : 'Find'}
          </button>
        </div>
        {hits && hits.length === 0 && <div className="empty">Nothing matched "{query}".</div>}
        {hits?.map((h, i) => (
          <button
            key={i}
            type="button"
            className="trips-hit"
            onClick={async () => {
              const ok = await act.run(() => trips.addPlace(trip.id, { ...h, kind }));
              if (ok) {
                setHits(null);
                setQuery('');
                onChanged();
              }
            }}
          >
            <div className="title">{h.name}</div>
            <div className="meta truncate">{h.address}</div>
          </button>
        ))}
        {act.problem && <div className="banner">{act.problem}</div>}
        <div className="meta" style={{ marginTop: 4 }}>
          Searched on OpenStreetMap, from the PC.
        </div>
      </form>
    </>
  );
}

/** The offsets offered for a checklist item, in the order a trip runs. */
const WHEN: Array<{ value: string; label: string }> = [
  { value: '', label: 'no date' },
  { value: '-7', label: 'a week before' },
  { value: '-3', label: '3 days before' },
  { value: '-2', label: '2 days before' },
  { value: '-1', label: 'the day before' },
  { value: '0', label: 'the first day' },
  { value: '1', label: 'the second day' },
];

function Checklist({ trip, onChanged }: { trip: Trip; onChanged: () => void }) {
  const act = useAction();
  const [text, setText] = useState('');
  const [when, setWhen] = useState('-1');

  return (
    <div className="card">
      {trip.checklist.length === 0 && <div className="empty">Nothing yet. Each item becomes a task, dated from the trip's first day.</div>}
      {trip.checklist.map((c) => (
        <div key={c.id} className="row between" style={{ gap: '.6rem', padding: '4px 0' }}>
          <div className="grow" style={{ minWidth: 0 }}>
            <div>{c.text}</div>
            <div className="meta">
              {c.when}
              {c.task === 'made' ? ' · on your list' : c.task === 'deleted' ? ' · task deleted, not made again' : ''}
            </div>
          </div>
          <button className="btn subtle" aria-label={`Remove ${c.text}`} onClick={() => void act.run(() => trips.removeItem(trip.id, c.id)).then(onChanged)}>
            ✕
          </button>
        </div>
      ))}
      <form
        className="row wrap"
        style={{ gap: '.4rem', marginTop: 8 }}
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act.run(() => trips.addItem(trip.id, { text, offsetDays: when === '' ? null : Number(when) }));
          if (ok) {
            setText('');
            onChanged();
          }
        }}
      >
        <input className="grow" value={text} placeholder="Pack the charger, book a taxi…" aria-label="Checklist item" onChange={(e) => setText(e.target.value)} />
        <select value={when} aria-label="When" onChange={(e) => setWhen(e.target.value)}>
          {WHEN.map((w) => (
            <option key={w.value} value={w.value}>
              {w.label}
            </option>
          ))}
        </select>
        <button className="btn" type="submit" disabled={act.busy || !text.trim()}>
          Add
        </button>
      </form>
      {!trip.start && trip.checklist.length > 0 && (
        <div className="meta" style={{ marginTop: 6 }}>
          This trip has no first day yet, so its items are on your list with no date. Add a flight or a date and they get one.
        </div>
      )}
      {act.problem && <div className="banner">{act.problem}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- */
/* Settings                                                           */
/* ---------------------------------------------------------------- */

/** A number setting, saved when the field is left. */
function numberField(value: number, label: string, apply: (n: number) => void, unit: string) {
  return (
    <label className="row" style={{ gap: '.4rem', alignItems: 'center' }}>
      <input
        type="number"
        defaultValue={value}
        aria-label={label}
        style={{ width: '5.5rem' }}
        onBlur={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n !== value) apply(n);
        }}
      />
      <span className="meta">{unit}</span>
    </label>
  );
}

function useSettings(onChanged: () => void) {
  const act = useAction();
  const set = (patch: Parameters<typeof trips.settings>[0]) => void act.run(() => trips.settings(patch)).then(onChanged);
  return { act, set };
}

function RemindersCard({ data, onChanged }: { data: TripsState; onChanged: () => void }) {
  const { act, set } = useSettings(onChanged);
  const s = data.settings;
  const number = numberField;
  return (
    <>
      <h3>Flight reminders</h3>
      <div className="card trips-settings">
        <label className="row" style={{ gap: '.5rem', alignItems: 'center' }}>
          <input type="checkbox" checked={s.checkInTask} onChange={(e) => set({ checkInTask: e.target.checked })} />
          <span className="grow">A task to check in, when check-in opens</span>
          {number(s.checkInHours, 'Hours before departure that check-in opens', (n) => set({ checkInHours: n }), 'hours before')}
        </label>
        <label className="row" style={{ gap: '.5rem', alignItems: 'center' }}>
          <input type="checkbox" checked={s.leaveTask} onChange={(e) => set({ leaveTask: e.target.checked })} />
          <span className="grow">A task to leave for the airport</span>
        </label>
        <div className="row wrap" style={{ gap: '1rem', paddingLeft: '1.6rem' }}>
          <span className="row" style={{ gap: '.4rem', alignItems: 'center' }}>
            <span className="meta">Domestic</span>
            {number(s.leaveDomesticMinutes, 'Minutes before a domestic flight', (n) => set({ leaveDomesticMinutes: n }), 'min before')}
          </span>
          <span className="row" style={{ gap: '.4rem', alignItems: 'center' }}>
            <span className="meta">International</span>
            {number(s.leaveInternationalMinutes, 'Minutes before an international flight', (n) => set({ leaveInternationalMinutes: n }), 'min before')}
          </span>
        </div>
        <label className="row" style={{ gap: '.5rem', alignItems: 'center' }}>
          <input type="checkbox" checked={s.alerts} onChange={(e) => set({ alerts: e.target.checked })} />
          <span className="grow">Tell me about delays, gate changes and cancellations</span>
        </label>
        <div className="meta">
          Switching a reminder off stops new ones; the tasks already made stay. Changing a time moves those tasks too, unless you changed their dates yourself.
          Alerts wait for a good moment like any reminder, except within three hours of leaving, when they come straight away.
          The airport lead time follows the timetable, not delays: bag drop closes on time however late the plane is.
        </div>
        {act.problem && <div className="banner">{act.problem}</div>}
      </div>
      <div className="meta" style={{ marginTop: 8 }}>
        A journey's reminder to leave is switched on the journey itself, with <em>Remind me when to leave</em>, and each checklist item is a
        task of its own. Delay and gate alerts need a flight status key, in Settings.
      </div>
    </>
  );
}

function FlightStatusCard({ data, local, onChanged }: { data: TripsState; local: boolean; onChanged: () => void }) {
  const { act, set } = useSettings(onChanged);
  const [key, setKey] = useState('');
  const s = data.settings;
  const number = numberField;
  return (
    <>
      <h3>Live flight status</h3>
      <div className="card trips-settings">
        <div>
          {data.hasKey ? 'A key is set.' : 'No key yet: flights are typed in and not tracked.'} {data.usage.used} of {data.usage.budget} lookups
          used this month.
        </div>
        <div className="meta">
          Uses AeroDataBox through RapidAPI. Sign up at{' '}
          <a href="https://rapidapi.com/aedbx-aedbx/api/aerodatabox" target="_blank" rel="noreferrer">
            rapidapi.com/aedbx-aedbx/api/aerodatabox
          </a>
          , subscribe to the free Basic plan, and paste the key from its page here. A flight is looked up once when added, then about
          twenty times on its day. Their free plan counts units rather than requests, so check what a flight-status lookup costs on
          their pricing page and set the limit below to stay inside it.
        </div>
        {local ? (
          <form
            className="row wrap"
            style={{ gap: '.4rem' }}
            onSubmit={(e) => {
              e.preventDefault();
              set({ apiKey: key });
              setKey('');
            }}
          >
            <input
              className="grow"
              type="password"
              autoComplete="off"
              value={key}
              placeholder={data.hasKey ? 'Set: paste a new one to replace it' : 'RapidAPI key'}
              aria-label="RapidAPI key"
              onChange={(e) => setKey(e.target.value)}
            />
            <button className="btn" type="submit" disabled={act.busy || !key.trim()}>
              Save key
            </button>
            {data.hasKey && (
              <button type="button" className="btn subtle" disabled={act.busy} onClick={() => set({ apiKey: '' })}>
                Remove key
              </button>
            )}
          </form>
        ) : (
          <div className="meta">The key can only be set from the PC running the server.</div>
        )}
        <label className="row" style={{ gap: '.5rem', alignItems: 'center' }}>
          <span className="grow">Most lookups a month</span>
          {number(s.monthlyBudget, 'Most lookups a month', (n) => set({ monthlyBudget: n }), 'lookups')}
        </label>
        {act.problem && <div className="banner">{act.problem}</div>}
      </div>
    </>
  );
}
