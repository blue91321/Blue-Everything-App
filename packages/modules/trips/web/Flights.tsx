/**
 * A flight on a trip, and adding one (moved out of `view.tsx` on 2026-11-29,
 * when flights became a way to travel in a journey: the journey that takes a
 * flight shows its card, and the journey form adds one).
 *
 * Times are at the airport, the way a boarding pass shows them, and the card
 * says where each fact came from: typed, or from the flight service and how
 * long ago.
 */
import { useEffect, useState } from 'react';
import { useAction } from '@app/useAsync';
import { OptionalDate } from '@app/controls';
import { dayAt, fromNow, spaced, statusIsBad, statusText, timeAt, trips, type Flight, type LinkState, type Trip } from './trips-api';

const TASK_WORDS: Record<LinkState, string> = { made: 'on your list', deleted: 'deleted, so not made again', none: '' };

export function FlightCard({
  trip,
  flight: f,
  hasKey,
  onPlan,
  onChanged,
}: {
  trip: Trip;
  flight: Flight;
  hasKey: boolean;
  /** Offered on a flight no journey takes yet: plan getting there and on from it. */
  onPlan?: () => void;
  onChanged: () => void;
}) {
  const act = useAction();
  const now = Date.now();
  const departs = f.live?.departs ?? f.departs;
  const arrives = f.live?.arrives ?? f.arrives;
  const moved = f.live !== null && Math.abs(f.live.departs - f.departs) >= 60_000;
  const otherDay = dayAt(arrives, f.to.tz) !== dayAt(departs, f.from.tz);
  const status = statusText(f.live?.status);

  const detail = (key: 'confirmation' | 'seat', placeholder: string) => (
    <input
      defaultValue={f[key] ?? ''}
      placeholder={placeholder}
      aria-label={placeholder}
      style={{ width: key === 'seat' ? '6rem' : '10rem' }}
      onBlur={(e) => {
        if (e.target.value.trim() === (f[key] ?? '')) return;
        void act.run(() => trips.editFlight(trip.id, f.id, { [key]: e.target.value })).then(onChanged);
      }}
    />
  );

  let source: string;
  if (f.checkError) source = `Last check failed: ${f.checkError}`;
  else if (f.checkedAt) {
    source = `From the flight service, ${fromNow(f.checkedAt, now)}`;
    if (f.nextCheckAt) source += ` · looks again ${fromNow(f.nextCheckAt, now)}`;
  } else if (f.filledBy === 'typed') {
    source = hasKey
      ? `Typed in · live status starts ${f.nextCheckAt ? fromNow(f.nextCheckAt, now) : 'a day before'}`
      : 'Typed in · live status needs a flight service key (below the trip list)';
  } else source = 'From the flight service';

  const tasks = [
    f.tasks.checkIn !== 'none' && `Check-in task ${TASK_WORDS[f.tasks.checkIn]}`,
    f.tasks.leave !== 'none' && `Leave-for-the-airport task ${TASK_WORDS[f.tasks.leave]}`,
  ].filter(Boolean);

  return (
    <div className="card trips-flight">
      <div className="row between" style={{ alignItems: 'flex-start', gap: '.6rem' }}>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="title">
            {spaced(f.number)} · {f.from.iata} → {f.to.iata}
            {f.airline && <span className="meta"> · {f.airline}</span>}
          </div>
          <div>
            {dayAt(departs, f.from.tz)} · {timeAt(departs, f.from.tz)} → {timeAt(arrives, f.to.tz)}
            {otherDay && <span className="meta"> ({dayAt(arrives, f.to.tz)})</span>}
          </div>
          {moved && (
            <div className="meta urgent">
              Was {timeAt(f.departs, f.from.tz)}: {f.live!.departs > f.departs ? 'delayed' : 'earlier'} by{' '}
              {Math.round(Math.abs(f.live!.departs - f.departs) / 60_000)} minutes
            </div>
          )}
          <div className="meta">
            {f.from.city || f.from.name} to {f.to.city || f.to.name} · leaves {fromNow(departs, now)}
          </div>
          {(status || f.live?.terminal || f.live?.gate) && (
            <div className={statusIsBad(f) ? 'urgent' : ''} style={{ marginTop: 4 }}>
              {[status, f.live?.terminal && `Terminal ${f.live.terminal}`, f.live?.gate && `Gate ${f.live.gate}`]
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
          {(f.live?.arrivalGate || f.live?.baggageBelt) && (
            <div className="meta">
              Arriving{f.live.arrivalTerminal ? ` terminal ${f.live.arrivalTerminal}` : ''}
              {f.live.arrivalGate ? `, gate ${f.live.arrivalGate}` : ''}
              {f.live.baggageBelt ? `, bags on belt ${f.live.baggageBelt}` : ''}
            </div>
          )}
        </div>
        <div className="row" style={{ gap: '.3rem' }}>
          {hasKey && (
            <button
              className="btn subtle"
              disabled={act.busy}
              title="Ask the flight service now (counts as a lookup)"
              onClick={() => void act.run(() => trips.refreshFlight(trip.id, f.id)).then(onChanged)}
            >
              {act.busy ? '…' : '↻'}
            </button>
          )}
          <button
            className="btn subtle"
            disabled={act.busy}
            aria-label={`Remove ${spaced(f.number)}`}
            onClick={async () => {
              if (!confirm(`Remove ${spaced(f.number)}? Its tasks that are not done yet go too.`)) return;
              await act.run(() => trips.removeFlight(trip.id, f.id));
              onChanged();
            }}
          >
            ✕
          </button>
        </div>
      </div>

      <div className="row wrap" style={{ gap: '.4rem', marginTop: 8 }}>
        {detail('confirmation', 'Confirmation code')}
        {detail('seat', 'Seat')}
      </div>
      <div className={`meta${f.checkError ? ' urgent' : ''}`} style={{ marginTop: 6 }}>
        {source}
      </div>
      {tasks.length > 0 && <div className="meta">{tasks.join(' · ')}</div>}
      {/* A flight is one stretch of getting somewhere: plan the ground on either side of it. */}
      {onPlan && (
        <div className="row wrap" style={{ gap: '.4rem', marginTop: 8 }}>
          <button className="btn subtle" onClick={onPlan}>
            Plan a journey with this flight
          </button>
        </div>
      )}
      {act.problem && <div className="banner">{act.problem}</div>}
    </div>
  );
}

/** Add a flight to the trip; `onAdded` is told its id, so a journey being planned can take it. */
export function AddFlight({ trip, hasKey, onChanged, onAdded }: { trip: Trip; hasKey: boolean; onChanged: () => void; onAdded?: (flightId: string) => void }) {
  const act = useAction();
  const [number, setNumber] = useState('');
  const [date, setDate] = useState(trip.start ?? '');
  const [manual, setManual] = useState(!hasKey);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [departTime, setDepartTime] = useState('');
  const [arriveTime, setArriveTime] = useState('');
  const [arriveDate, setArriveDate] = useState('');
  const [legs, setLegs] = useState<Array<{ index: number; from: string; to: string; departs: number; tz: string }> | null>(null);

  useEffect(() => setManual(!hasKey), [hasKey]);

  async function submit(leg?: number) {
    const result = await trips.addFlight(trip.id, {
      number,
      date,
      leg,
      manual: manual || undefined,
      ...(manual ? { from, to, departTime, arriveTime, arriveDate: arriveDate || undefined } : {}),
    });
    if ('legs' in result) {
      setLegs(result.legs);
      return;
    }
    if ('needsTimes' in result) {
      setManual(true);
      act.setProblem(result.needsTimes);
      return;
    }
    setNumber('');
    setFrom('');
    setTo('');
    setDepartTime('');
    setArriveTime('');
    setArriveDate('');
    setLegs(null);
    setManual(!hasKey);
    onAdded?.(result.flight.id);
    onChanged();
  }

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(() => submit());
      }}
    >
      <div className="row wrap" style={{ gap: '.4rem' }}>
        <input value={number} placeholder="Flight, e.g. UA 123" aria-label="Flight number" onChange={(e) => setNumber(e.target.value)} style={{ width: '9rem' }} />
        <input type="date" value={date} aria-label="Date it leaves" onChange={(e) => setDate(e.target.value)} />
        <button className="btn primary" type="submit" disabled={act.busy || !number.trim() || !date}>
          {act.busy ? 'Adding…' : 'Add flight'}
        </button>
      </div>

      {manual && (
        <>
          <div className="row wrap" style={{ gap: '.4rem', marginTop: 8 }}>
            <input value={from} placeholder="From (DEN)" aria-label="Departure airport code" maxLength={3} onChange={(e) => setFrom(e.target.value.toUpperCase())} style={{ width: '6.5rem' }} />
            <input type="time" value={departTime} aria-label="Leaves at, local time there" onChange={(e) => setDepartTime(e.target.value)} />
            <span className="meta">→</span>
            <input value={to} placeholder="To (SFO)" aria-label="Arrival airport code" maxLength={3} onChange={(e) => setTo(e.target.value.toUpperCase())} style={{ width: '6.5rem' }} />
            <input type="time" value={arriveTime} aria-label="Lands at, local time there" onChange={(e) => setArriveTime(e.target.value)} />
            <OptionalDate value={arriveDate} label="Date it lands, if not the same day" empty="Same day" onChange={setArriveDate} />
          </div>
          <div className="meta" style={{ marginTop: 4 }}>
            Times as on the booking, at each airport. The landing date can be left empty: landing earlier in the day than it left reads as the next day.
          </div>
        </>
      )}
      {hasKey && (
        <button type="button" className="btn subtle" style={{ marginTop: 6 }} onClick={() => setManual(!manual)}>
          {manual ? 'Look it up instead' : 'Type the times instead'}
        </button>
      )}
      {!hasKey && (
        <div className="meta" style={{ marginTop: 4 }}>
          With a flight service key (below the trip list), the number and date are enough, and delays and gates are tracked.
        </div>
      )}

      {legs && (
        <div className="row wrap" style={{ gap: '.3rem', marginTop: 8 }}>
          {legs.map((l) => (
            <button key={l.index} type="button" className="btn" onClick={() => void act.run(() => submit(l.index))}>
              {l.from} → {l.to}, {timeAt(l.departs, l.tz)}
            </button>
          ))}
        </div>
      )}
      {act.problem && <div className="banner" style={{ marginTop: 8 }}>{act.problem}</div>}
    </form>
  );
}
