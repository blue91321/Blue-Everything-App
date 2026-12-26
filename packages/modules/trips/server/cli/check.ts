/**
 * Prove the trips package's decisions, without the network.
 *
 *   npm run trips-check -w @everything/server
 *
 * Inside the package, so it goes when the package does. Everything here is in
 * `rules.ts` or `flights.ts`'s parsing, which import nothing that needs a
 * database: the times a typed flight means, when a flight is worth asking
 * about, what is worth interrupting for, and how the service's answer is read.
 */
import {
  addDays,
  AIR_EVERY,
  changesWorthSaying,
  endOfLocalDay,
  FAR_EVERY,
  greatCircle,
  localDate,
  mayMoveDue,
  NEAR_EVERY,
  nextCheckAt,
  normaliseFlightNumber,
  offsetText,
  parseServiceTime,
  spacedFlightNumber,
  WATCH_AFTER_LANDING,
  WATCH_FROM,
  zonedToUtc,
  type LiveView,
} from '../rules.js';
import { toLeg } from '../flights.js';
import { cleanSettings } from '../store.js';
import type { OsmElement } from '../driving.js';

let failures = 0;
function check(what: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? '  \x1b[32m✓\x1b[0m' : '  \x1b[31m✗\x1b[0m'} ${what}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}
const iso = (at: number | null) => (at === null ? 'null' : new Date(at).toISOString());
const HOUR = 3_600_000;
const MINUTE = 60_000;

console.log('\na time typed at an airport is that time there');
{
  check('Denver in November is UTC−7', iso(zonedToUtc('2026-11-04', '08:30', 'America/Denver')) === '2026-11-04T15:30:00.000Z', iso(zonedToUtc('2026-11-04', '08:30', 'America/Denver')));
  check('Denver in July is UTC−6', iso(zonedToUtc('2026-07-04', '08:30', 'America/Denver')) === '2026-07-04T14:30:00.000Z');
  check('Tokyo has no summer time', iso(zonedToUtc('2026-07-04', '08:30', 'Asia/Tokyo')) === '2026-07-03T23:30:00.000Z');
  check('Kolkata is half an hour off', iso(zonedToUtc('2026-01-10', '00:15', 'Asia/Kolkata')) === '2026-01-09T18:45:00.000Z');
  check('just after the clocks go forward', iso(zonedToUtc('2026-03-08', '03:30', 'America/New_York')) === '2026-03-08T07:30:00.000Z', iso(zonedToUtc('2026-03-08', '03:30', 'America/New_York')));
  check('the hour that does not exist lands an hour later', iso(zonedToUtc('2026-03-08', '02:30', 'America/New_York')) === '2026-03-08T07:30:00.000Z', iso(zonedToUtc('2026-03-08', '02:30', 'America/New_York')));
  check('the day the clocks go back', iso(zonedToUtc('2026-11-01', '08:30', 'America/New_York')) === '2026-11-01T13:30:00.000Z');
  check('the hour that happens twice takes the first', iso(zonedToUtc('2026-11-01', '01:30', 'America/New_York')) === '2026-11-01T05:30:00.000Z');
  check('nonsense is refused', zonedToUtc('2026-11-04', '25:00', 'America/Denver') === null && zonedToUtc('tomorrow', '08:30', 'UTC') === null);
  check('an unknown zone is refused, not thrown', zonedToUtc('2026-11-04', '08:30', 'Mars/Olympus') === null);
  check('the local date at a place', localDate(Date.parse('2026-11-04T03:00:00Z'), 'America/Denver') === '2026-11-03');
}

console.log('\nthe service\'s answer');
{
  check('a space where ISO wants a T', iso(parseServiceTime('2026-11-04 08:30Z')) === '2026-11-04T08:30:00.000Z');
  check('a local time with its offset', iso(parseServiceTime('2026-11-04 01:30-07:00')) === '2026-11-04T08:30:00.000Z');
  check('absent is null', parseServiceTime(undefined) === null && parseServiceTime('') === null);
  const leg = await toLeg({
    number: 'UA 123',
    status: 'Delayed',
    airline: { name: 'United' },
    departure: {
      airport: { iata: 'DEN', name: 'Denver', municipalityName: 'Denver', countryCode: 'US', timeZone: 'America/Denver', location: { lat: 39.86, lon: -104.67 } },
      scheduledTime: { utc: '2026-11-04 15:30Z' },
      revisedTime: { utc: '2026-11-04 16:10Z' },
      terminal: 'B',
      gate: 'B12',
    },
    arrival: {
      airport: { iata: 'SFO', name: 'San Francisco', municipalityName: 'San Francisco', countryCode: 'US', timeZone: 'America/Los_Angeles', location: { lat: 37.62, lon: -122.38 } },
      scheduledTime: { utc: '2026-11-04 18:05Z' },
      baggageBelt: '7',
    },
  });
  check('a leg is read', leg !== null && leg.from.iata === 'DEN' && leg.to.city === 'San Francisco');
  check('the timetable stays the timetable', iso(leg?.departs ?? null) === '2026-11-04T15:30:00.000Z');
  check('the revised time is live, not the schedule', iso(leg?.live.departs ?? null) === '2026-11-04T16:10:00.000Z');
  check('with no revised time, live is the schedule', iso(leg?.live.arrives ?? null) === '2026-11-04T18:05:00.000Z');
  check('gate, terminal and belt', leg?.live.gate === 'B12' && leg.live.terminal === 'B' && leg.live.baggageBelt === '7');
  check('the number loses its space', leg?.number === 'UA123');
  check('a flight with no times is not a leg', (await toLeg({ departure: {}, arrival: {} })) === null);
}

console.log('\nflight numbers');
{
  check('"ua 123" is UA123', normaliseFlightNumber('ua 123') === 'UA123');
  check('easyJet\'s U2 counts', normaliseFlightNumber('U2 8001') === 'U28001');
  check('an ICAO code counts', normaliseFlightNumber('BAW117') === 'BAW117');
  check('a suffix letter counts', normaliseFlightNumber('DL 1234A') === 'DL1234A');
  check('a word is not a flight', normaliseFlightNumber('hello') === null && normaliseFlightNumber('UA') === null);
  check('read with its space back', spacedFlightNumber('UA123') === 'UA 123' && spacedFlightNumber('BAW117') === 'BAW 117');
}

console.log('\nwhen a flight is worth asking about');
{
  const departs = Date.parse('2026-11-04T15:30:00Z');
  const arrives = departs + 3 * HOUR;
  const at = (checkedAt: number | null, status: string | null = null) => nextCheckAt({ departs, arrives, checkedAt, status });
  check('never asked: the day before', at(null) === departs - WATCH_FROM);
  check('asked a week ago: still the day before', at(departs - 7 * 24 * HOUR) === departs - WATCH_FROM);
  check('a day out: every four hours', at(departs - 20 * HOUR) === departs - 20 * HOUR + FAR_EVERY);
  check('three hours out: every twenty minutes', at(departs - 3 * HOUR) === departs - 3 * HOUR + NEAR_EVERY);
  check('in the air: hourly', at(departs + 10 * MINUTE) === departs + 10 * MINUTE + AIR_EVERY);
  check('the last look is just after landing', at(arrives - 10 * MINUTE) === arrives + WATCH_AFTER_LANDING);
  check('after that, never', at(arrives + WATCH_AFTER_LANDING) === null);
  check('landed, cancelled or diverted: never', at(departs, 'Arrived') === null && at(departs, 'Canceled') === null && at(departs, 'Diverted') === null);
  // Twenty-ish, which is what the budget is sized by.
  let n = 0;
  for (let c: number | null = null, i = 0; i < 200; i++) {
    const next = nextCheckAt({ departs, arrives, checkedAt: c, status: null });
    if (next === null) break;
    c = next;
    n++;
  }
  check('about twenty looks for a three-hour flight', n >= 15 && n <= 25, `${n}`);
}

console.log('\nwhat is worth interrupting for');
{
  const base: LiveView = { status: 'Expected', departs: Date.parse('2026-11-04T15:30:00Z'), arrives: 0, gate: null, terminal: 'B' };
  const t = (at: number) => new Date(at).toISOString().slice(11, 16);
  check('the first reading says nothing', changesWorthSaying(null, base, t).length === 0);
  check('ten minutes is not news', changesWorthSaying(base, { ...base, departs: base.departs + 10 * MINUTE }, t).length === 0);
  check('forty minutes is', changesWorthSaying(base, { ...base, departs: base.departs + 40 * MINUTE }, t)[0] === 'Delayed by 40 minutes, now leaves 16:10');
  check('two hours reads as hours', changesWorthSaying(base, { ...base, departs: base.departs + 120 * MINUTE }, t)[0]?.startsWith('Delayed by 2 hours') === true);
  check('a gate announced is said', changesWorthSaying(base, { ...base, gate: 'B12' }, t)[0] === 'Gate B12');
  check('a gate changed is said with both', changesWorthSaying({ ...base, gate: 'B12' }, { ...base, gate: 'C3' }, t)[0] === 'Gate changed from B12 to C3');
  check('the same gate twice is not', changesWorthSaying({ ...base, gate: 'B12' }, { ...base, gate: 'B12' }, t).length === 0);
  check('a cancellation says only that', changesWorthSaying(base, { ...base, status: 'Canceled', gate: 'B12' }, t).join() === 'Cancelled');
}

console.log('\ntasks');
{
  check('two days before', addDays('2026-11-04', -2) === '2026-11-02');
  check('across a month', addDays('2026-10-31', 1) === '2026-11-01');
  check('the end of a day is that day, here', new Date(endOfLocalDay('2026-11-04')!).getDate() === 4 && new Date(endOfLocalDay('2026-11-04')!).getHours() === 23);
  check('offsets read as words', offsetText(-1) === '1 day before' && offsetText(0) === 'the first day' && offsetText(3) === '3 days in' && offsetText(null) === 'no date');
  check('a due date still as set may move', mayMoveDue(100, 100));
  check('a due date you moved may not', !mayMoveDue(200, 100));
  check('a task cleared of its date by hand is yours too', !mayMoveDue(null, 100));
  check('a task made with no date, still none, may get one', mayMoveDue(null, null));
}

console.log('\nsettings read back');
{
  const s = cleanSettings({ checkInHours: 9999, leaveDomesticMinutes: -5, monthlyBudget: 12.7 } as never);
  check('check-in is at most three days out', s.checkInHours === 72);
  check('a lead time cannot be negative', s.leaveDomesticMinutes === 15);
  check('the budget is whole', s.monthlyBudget === 13);
  check('missing means the defaults', cleanSettings(undefined).checkInHours === 24 && cleanSettings(undefined).alerts);
}

console.log('\nthe line a flight draws');
{
  const line = greatCircle([40.64, -73.78], [35.55, 139.78], 64);
  const north = Math.max(...line.map((p) => p[0]));
  check('New York to Tokyo goes north, over Alaska', north > 60, `${north.toFixed(1)}°`);
  const jumps = line.slice(1).some((p, i) => Math.abs(p[1] - line[i]![1]) > 90);
  check('it never jumps the map at the date line', !jumps);
  check('it starts and ends at the airports', Math.abs(line[0]![0] - 40.64) < 1e-6 && Math.abs(line.at(-1)![0] - 35.55) < 1e-6);
}

/* ---- driving (2026-11-29) ---- */

const {
  aroundBox,
  corridorBoxes,
  cumulativeKm,
  describe,
  fromNominatim,
  isResidential,
  reverseCounts,
  viewbox,
  km,
  locate,
  longestGap,
  parkingNear,
  stationsAlong,
  thin,
} = await import('../driving.js');
const { cleanCosts, decodePolyline, fareTotal, fuelCost, leaveTime, rank, roadOption, transitOption } = await import('../journeys.js');

console.log('\na drive');
{
  // Denver to Colorado Springs, roughly along I-25.
  const route: Array<[number, number]> = [
    [39.7392, -104.9903],
    [39.5, -104.87],
    [39.2, -104.85],
    [38.8339, -104.8214],
  ];
  const along = cumulativeKm(route);
  const total = along.at(-1)!;
  check('the length is the sum of its pieces', Math.abs(total - (km(route[0]!, route[1]!) + km(route[1]!, route[2]!) + km(route[2]!, route[3]!))) < 1e-9);
  check('Denver to Colorado Springs is about 100 km as the road runs here', total > 95 && total < 110, `${total.toFixed(1)}`);

  const onRoad = locate(route, along, [39.5, -104.871]);
  check('a station beside the road is placed on it', onRoad.offKm < 0.2 && Math.abs(onRoad.atKm - along[1]!) < 1, JSON.stringify(onRoad));
  const offRoad = locate(route, along, [39.5, -104.7]);
  check('one 15 km away is 15 km off it', Math.abs(offRoad.offKm - 14.6) < 1.5, `${offRoad.offKm.toFixed(1)}`);

  const many: Array<[number, number]> = Array.from({ length: 1000 }, (_, i) => [39 + i / 1000, -105]);
  const cut = thin(many, 50);
  check('a long line is cut to the most allowed', cut.length <= 50 && cut.length >= 45, `${cut.length}`);
  check('  keeping its two ends', cut[0] === many[0] && cut.at(-1) === many.at(-1));
  check('a short line is kept whole', thin(route, 50).length === route.length);

  const elements: OsmElement[] = [
    { type: 'node', id: 1, lat: 39.5, lon: -104.871, tags: { amenity: 'fuel', name: 'Shell', opening_hours: '24/7', 'fuel:diesel': 'yes' } },
    { type: 'node', id: 2, lat: 39.5, lon: -104.7, tags: { amenity: 'fuel', name: 'Too far' } },
    { type: 'way', id: 3, center: { lat: 39.2, lon: -104.851 }, tags: { amenity: 'fuel', brand: 'Conoco' } },
    { type: 'node', id: 1, lat: 39.5, lon: -104.871, tags: { amenity: 'fuel' } },
  ];
  const stations = stationsAlong(elements, 'fuel', route);
  check('stations off the corridor are left out, and a repeat counted once', stations.length === 2, stations.map((s) => s.name).join());
  check('  in order along the drive', stations[0]!.name === 'Shell' && stations[1]!.name === 'Conoco');
  check('  a way is placed by its centre, with its id', stations[1]!.id === 'way/3');
  check('  and says what it has', stations[0]!.details.includes('open 24 hours') && stations[0]!.details.includes('diesel'));

  const gap = longestGap(stations, total)!;
  check('the longest stretch without a station runs to the end', Math.abs(gap.toKm - total) < 1e-9 && gap.fromKm === stations[1]!.atKm, JSON.stringify(gap));
  check('with none, the whole drive is the gap', longestGap([], total)!.km === total);
  check('a drive of no length has no gap', longestGap([], 0) === null);

  // As a router draws it: a point every few hundred metres.
  const drawn: Array<[number, number]> = route.slice(1).flatMap((b, i) => {
    const a = route[i]!;
    return Array.from({ length: 100 }, (_, k): [number, number] => [a[0] + ((b[0] - a[0]) * k) / 100, a[1] + ((b[1] - a[1]) * k) / 100]);
  });
  drawn.push(route.at(-1)!);
  const boxes = corridorBoxes(drawn, 'fuel');
  check('a 100 km drive is searched in 20 km boxes', boxes.length >= 5 && boxes.length <= 7, `${boxes.length}`);
  const inside = (b: (typeof boxes)[number], p: [number, number]) => p[0] >= b.south && p[0] <= b.north && p[1] >= b.west && p[1] <= b.east;
  check('  every point of the route is in one of them', drawn.every((p) => boxes.some((b) => inside(b, p))));
  const long: Array<[number, number]> = Array.from({ length: 2000 }, (_, i) => [35 + i / 200, -100]);
  check('a 1,100 km drive is never more than 25 searches', corridorBoxes(long, 'charging').length <= 25, `${corridorBoxes(long, 'charging').length}`);
  const box = aroundBox([39.7392, -104.9903], 1000);
  check('the box around a point is a kilometre each way', Math.abs((box.north - box.south) * 111.32 - 2) < 0.01 && Math.abs(km([39.7392, box.west], [39.7392, box.east]) - 2) < 0.02);
  check('  sent as west, north, east, south', viewbox(box).split(',').length === 4 && viewbox(box).startsWith(box.west.toFixed(5)));
  const rows = fromNominatim([
    { osm_type: 'node', osm_id: 7, lat: '39.5', lon: '-104.871', category: 'amenity', type: 'fuel', name: 'Shell', extratags: { opening_hours: '24/7' } },
    { osm_type: 'way', osm_id: 8, lat: 'x', lon: '-104.8' },
    { osm_type: 'relation', osm_id: 9, lat: '39.85', lon: '-104.67', category: 'aeroway', type: 'terminal', name: 'Jeppesen Terminal', boundingbox: ['39.848', '39.8516', '-104.676', '-104.6716'] },
  ]);
  check("place search's rows read as map elements, tags and all", rows.length === 2 && rows[0]!.tags?.amenity === 'fuel' && rows[0]!.tags?.name === 'Shell' && rows[0]!.tags?.opening_hours === '24/7');
  check('  with the extent a terminal is chosen by', rows[1]!.bounds?.minlon === -104.676 && rows[1]!.bounds?.maxlat === 39.8516);
  {
    const long: Array<[number, number]> = Array.from({ length: 60_000 }, (_, i) => [35 + Math.sin(i / 500), -120 + i * 0.0007]);
    const many = Array.from({ length: 1000 }, (_, i) => ({ type: 'node', id: i, lat: 35 + Math.sin((i * 60) / 500) + 0.003, lon: -120 + i * 60 * 0.0007, tags: {} }));
    const from = performance.now();
    const placed = stationsAlong(many, 'fuel', long);
    const took = performance.now() - from;
    const km = cumulativeKm(long);
    const right = placed.filter((_, i) => i % 50 === 0).every((s) => Math.abs(locate(long, km, [s.lat, s.lon]).atKm - s.atKm) < 1e-6);
    check('  a road across a country is quick, and places them where looking at all of it does', placed.length === 1000 && right && took < 800, `${placed.length}, ${Math.round(took)}ms`);
  }
  check('  so the same rules place them on the way', stationsAlong(rows, 'fuel', route).length === 1);
}

console.log('\nwhat a station says');
{
  const charger = describe('charging', {
    name: 'Electrify America',
    'socket:type2_combo': '4',
    'socket:type2_combo:output': '350 kW',
    'socket:chademo': '1',
    fee: 'yes',
  });
  check('a charger: its plugs, how many, and how fast', charger.details.join('|') === 'CCS × 4|CHAdeMO × 1|up to 350 kW', charger.details.join('|'));
  check('a watt figure is read as watts', describe('charging', { 'charging_station:output': '50000 W' }).details.includes('up to 50 kW'));
  const lot = describe('parking', { parking: 'multi-storey', fee: 'yes', capacity: '400', access: 'customers' });
  check('a garage: shape, paid, spaces, who may', lot.details.join('|') === 'garage|paid|400 spaces|customers only', lot.details.join('|'));
  check('no name is no name, not a made-up one', describe('parking', {}).name === null);
}

console.log('\nis the destination somebody\'s home');
{
  check('a house in a residential area is', isResidential({ residentialArea: 1, homes: 1, destinations: 0 }));
  check('a flat with a café downstairs is not', !isResidential({ residentialArea: 1, homes: 1, destinations: 1 }));
  check('a museum is not', !isResidential({ residentialArea: 0, homes: 0, destinations: 2 }));
  check('open country is not, so parking is looked for', !isResidential({ residentialArea: 0, homes: 0, destinations: 0 }));
  const home = (category: string, type: string, addresstype?: string) => {
    const c = reverseCounts({ category, type, addresstype });
    return c ? isResidential(c) : null;
  };
  check('a bare street address is a home', home('place', 'house') === true);
  check('  a block of flats is', home('building', 'apartments') === true);
  check('  a supermarket is not', home('shop', 'supermarket') === false);
  check('  a restaurant is not', home('amenity', 'restaurant') === false);
  check('  a residential street is', home('highway', 'residential') === true);
  check('  a museum is not', home('tourism', 'museum') === false);
  check('nothing said is not guessed at', reverseCounts(null) === null && reverseCounts({}) === null);
  const lots = parkingNear(
    [
      { type: 'node', id: 1, lat: 39.75, lon: -104.99, tags: { amenity: 'parking' } },
      { type: 'node', id: 2, lat: 39.7393, lon: -104.9904, tags: { amenity: 'parking', fee: 'no' } },
      { type: 'node', id: 3, lat: 39.7393, lon: -104.9904, tags: { amenity: 'bench' } },
      { type: 'node', id: 4, lat: 39.744, lon: -104.99, tags: { amenity: 'parking', fee: 'yes' } },
      { type: 'node', id: 5, lat: 39.7394, lon: -104.9903, tags: { amenity: 'parking', access: 'private' } },
    ],
    [39.7392, -104.9903]
  );
  check('parking nearest first, only parking, none private, within 1 km', lots.map((l) => l.id).join() === 'node/2,node/4', lots.map((l) => l.id).join());
}

console.log('\nwhat a way costs');
{
  const costs = cleanCosts(undefined);
  const gas = fuelCost(100 * 1.609344, 'gas', costs);
  check('100 miles at 28 mpg and $3.50 a gallon is $12.50', Math.abs(gas - 12.5) < 0.01, gas.toFixed(3));
  const ev = fuelCost(330 * 1.609344, 'electric', costs);
  check('330 miles at 3.3 mi/kWh and $0.30 a kWh is $30', Math.abs(ev - 30) < 0.01, ev.toFixed(3));
  const metric = cleanCosts({ units: 'metric', gasPrice: 2, gasEconomy: 15, currency: 'EUR' });
  check('in metric, 150 km at 15 km/l and 2 a litre is 20', Math.abs(fuelCost(150, 'gas', metric) - 20) < 1e-9);
  check('a nonsense price falls back to the default', cleanCosts({ gasPrice: -4, currency: 'dollars' }).gasPrice === 3.5 && cleanCosts({ currency: 'dollars' }).currency === 'USD');

  const at = Date.UTC(2026, 11, 1, 15, 0);
  const route = { geometry: [[0, 0], [0, 1]] as Array<[number, number]>, distanceM: 10_000, durationS: 600 };
  const leave = roadOption('drive', route, { from: 'A', to: 'B' }, { at, arriveBy: false }, null);
  check('leave at 15:00 for a 10-minute drive: arrive 15:10', leave.departs === at && leave.arrives === at + 600_000);
  const arrive = roadOption('drive', route, { from: 'A', to: 'B' }, { at, arriveBy: true }, null);
  check('arrive by 15:00: leave at 14:50', arrive.departs === at - 600_000 && leaveTime(arrive) === at - 600_000);

  const opt = (id: string, arrives: number, amount: number | null) => ({
    ...leave,
    id,
    arrives,
    cost: amount === null ? null : { amount, currency: 'USD', estimate: false, note: null },
  });
  const options = [opt('slow-free', at + 9000, 0), opt('fast-dear', at + 1000, 20), opt('unknown', at + 500, null), opt('mid', at + 3000, 5)];
  check('fastest first', rank(options, 'time').map((o) => o.id).join() === 'unknown,fast-dear,mid,slow-free');
  check('cheapest first, an unknown fare last rather than free', rank(options, 'cost').map((o) => o.id).join() === 'slow-free,mid,fast-dear,unknown');
  check('arriving by a time, fastest is the one you can leave for latest', rank(options, 'time', true)[0]!.id === [...options].sort((x, y) => leaveTime(y) - leaveTime(x))[0]!.id);
}

console.log('\npublic transport');
{
  check("Google's own polyline example decodes", JSON.stringify(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)) === JSON.stringify([[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]));

  const fare = fareTotal([
    {
      rule: 'A_AB',
      effectiveFareLegProducts: [[[{ amount: 2.75, currency: 'USD' }]], [[{ amount: 2.75, currency: 'USD' }]]],
      transferProducts: [{ amount: 0, currency: 'USD' }],
    },
  ]);
  check('a free transfer: one fare paid', fare?.amount === 2.75, JSON.stringify(fare));
  const each = fareTotal([{ effectiveFareLegProducts: [[[{ amount: 2, currency: 'EUR' }]], [[{ amount: 3, currency: 'EUR' }]]] }]);
  check('no rule: every stretch paid', each?.amount === 5 && each.currency === 'EUR');
  const adult = fareTotal([
    {
      effectiveFareLegProducts: [
        [[{ amount: 1, currency: 'USD', riderCategory: { isDefaultFareCategory: false } }, { amount: 3, currency: 'USD', riderCategory: { isDefaultFareCategory: true } }]],
      ],
    },
  ]);
  check("the default rider's fare, not a reduced one", adult?.amount === 3);
  check('a stretch with no price is no total, not a smaller one', fareTotal([{ effectiveFareLegProducts: [[[]]] }]) === null);
  check('no fare data is unknown', fareTotal(undefined) === null);

  const costs = cleanCosts(undefined);
  const iso = (m: number) => new Date(Date.UTC(2026, 11, 1, 8, m)).toISOString();
  const itinerary = {
    duration: 1800,
    startTime: iso(0),
    endTime: iso(30),
    transfers: 0,
    legs: [
      { mode: 'WALK', from: { name: 'Hotel', lat: 0, lon: 0 }, to: { name: 'Union Station', lat: 0, lon: 0.01 }, startTime: iso(0), endTime: iso(5), distance: 400 },
      { mode: 'BUS', routeShortName: '15', headsign: 'Downtown', routeColor: 'ff0000', from: { name: 'Union Station', lat: 0, lon: 0.01 }, to: { name: 'Museum', lat: 0, lon: 0.05 }, startTime: iso(8), endTime: iso(30) },
    ],
    fareTransfers: [{ effectiveFareLegProducts: [[[{ amount: 3, currency: 'USD' }]]] }],
  };
  const t = transitOption(itinerary, 0, 'gas', costs)!;
  check('an itinerary is public transport, with its fare', t.mode === 'transit' && t.cost?.amount === 3 && !t.cost.estimate, JSON.stringify(t.cost));
  check('  its bus says its line and colour', t.legs[1]!.mode === 'bus' && t.legs[1]!.line === '15' && t.legs[1]!.color === '#ff0000');
  check('  and you leave when the walk to the stop starts', leaveTime(t) === Date.parse(iso(0)));
  const ended = transitOption(
    { ...itinerary, legs: [{ ...itinerary.legs[0]!, from: { name: 'START', lat: 0, lon: 0 } }, { ...itinerary.legs[1]!, to: { name: 'END', lat: 0, lon: 0.05 } }] },
    9,
    'gas',
    costs,
    { from: 'Hotel Monaco', to: 'Art Museum' }
  )!;
  check("the timetable's START and END are the journey's own names", ended.legs[0]!.from === 'Hotel Monaco' && ended.legs[1]!.to === 'Art Museum');
  check('  a leg with no shape is drawn stop to stop', t.legs[1]!.geometry.length === 2);

  const parkRide = transitOption(
    { ...itinerary, legs: [{ ...itinerary.legs[0]!, mode: 'CAR_PARKING', distance: 16093.44 }, itinerary.legs[1]!] },
    1,
    'gas',
    costs
  )!;
  check('driving to the station makes it park and ride, fuel added to the fare', parkRide.mode === 'park-ride' && Math.abs(parkRide.cost!.amount - (3 + 1.25)) < 0.01 && parkRide.cost!.estimate, JSON.stringify(parkRide.cost));
  const noFare = transitOption({ ...itinerary, fareTransfers: undefined }, 2, 'gas', costs)!;
  check('no fare in the timetable: the cost is unknown, not free', noFare.cost === null);
  check('an itinerary missing its times is dropped', transitOption({ legs: [] }, 3, 'gas', costs) === null);
}

console.log('\na journey with stops and flights');
{
  const { chainOrder, downstream, isTimed, shape, upgradeJourney } = await import('../stops.js');
  const { pickOf, shiftOption } = await import('../journeys.js');
  type FlightLike = Parameters<typeof shape>[3][number];
  const airport = (iata: string, lat: number, lon: number) => ({ iata, name: iata, city: iata, country: 'US', lat, lon, tz: 'UTC' });
  const flight = (id: string, a: ReturnType<typeof airport>, b: ReturnType<typeof airport>) => ({ id, from: a, to: b, departs: 10 * HOUR, arrives: 12 * HOUR, live: null }) as unknown as FlightLike;
  const DEN = airport('DEN', 39.8617, -104.6731);
  const ORD = airport('ORD', 41.9786, -87.9048);
  const LHR = airport('LHR', 51.47, -0.4543);
  const home = { name: 'Home', lat: 39.7392, lon: -104.9903 };
  const hotel = { name: 'Hotel', lat: 51.5072, lon: -0.1276 };
  const gran = { name: 'Gran', lat: 39.9, lon: -105.1 };
  const one = flight('f1', DEN, ORD);
  const two = flight('f2', ORD, LHR);

  const plain = shape(home, [{ spot: gran }], hotel, []);
  check('a stop makes two stretches', typeof plain !== 'string' && plain.stops.length === 3 && plain.flightIds.every((x) => x === null));
  const flown = shape(home, [{ flightId: 'f1' }], hotel, [one]);
  check('a flight is a stretch of its own, between its airports', typeof flown !== 'string' && flown.stops.map((x) => x.name).join(',') === 'Home,DEN airport,ORD airport,Hotel' && flown.flightIds.join(',') === ',f1,', typeof flown === 'string' ? flown : flown.flightIds.join(','));
  const fromAirport = shape({ name: 'DEN airport', lat: DEN.lat, lon: DEN.lon + 0.001 }, [{ flightId: 'f1' }], hotel, [one]);
  check('  starting at the airport makes no stretch of no length', typeof fromAirport !== 'string' && fromAirport.stops.length === 3 && fromAirport.flightIds[0] === 'f1');
  const connection = shape(home, [{ flightId: 'f1' }, { flightId: 'f2' }], hotel, [one, two]);
  check('  a connection joins at the airport between', typeof connection !== 'string' && connection.stops.map((x) => x.name).join(',') === 'Home,DEN airport,ORD airport,LHR airport,Hotel');
  {
    // The task that gets somebody to the airport: the journey's once it knows a way there, the flight's own until then.
    const { wantedFor } = await import('../tasks.js');
    const link = () => ({ made: false, id: null });
    const flying = { ...one, number: 'UA1', airline: null, tasks: { checkIn: link(), leave: link() } };
    const road = roadOption('drive', { geometry: [], distanceM: 40_000, durationS: 1800 }, { from: 'Home', to: 'DEN airport' }, { at: 8 * HOUR, arriveBy: true }, null);
    const section = (flightId: string | null, options: unknown[]) => ({ flightId, options, chosen: null, stations: [], parking: null, residential: null, parkingAnyway: false, problems: [] });
    const leaving = (options: unknown[]) => {
      const journey = { id: 'j', stops: [home, { name: 'DEN airport', lat: DEN.lat, lon: DEN.lon }, { name: 'ORD airport', lat: ORD.lat, lon: ORD.lon }], sections: [section(null, options), section('f1', [])], via: [{ flightId: 'f1' }], at: null, arriveBy: false, modes: ['drive'], vehicle: 'gas', prefer: 'time', fetchedAt: 0, reminder: true, task: link(), returnOf: null };
      const trip = { id: 't', name: 'Trip', startDate: null, endDate: null, notes: '', flights: [flying], places: [], checklist: [], journeys: [journey], createdAt: 0 };
      return wantedFor(trip as never, cleanSettings({ leaveTask: true } as never), 0).filter((w) => w.enabled && w.title.startsWith('Leave')).map((w) => w.title);
    };
    check('one reminder to leave for a flight, the journey\'s once a way there is known', leaving([road]).join('|') === 'Leave for DEN airport (drive)', leaving([road]).join('|'));
    check('  and the flight\'s own while none is, or nothing would say to leave', leaving([]).length === 1 && leaving([])[0]!.startsWith('Leave for DEN airport ('), leaving([]).join('|'));
  }
  check('a flight that is not on the trip is refused', typeof shape(home, [{ flightId: 'nope' }], hotel, [one]) === 'string');
  check('the start and the end being one place is refused', typeof shape(home, [], { ...home, name: 'Also home' }, []) === 'string');

  check('times run on from the start', JSON.stringify(chainOrder([false, false, false], false)) === JSON.stringify({ backward: [], forward: [0, 1, 2] }));
  check('  and back from an arrive-by time', JSON.stringify(chainOrder([false, false], true)) === JSON.stringify({ backward: [1, 0], forward: [] }));
  const around = chainOrder([false, false, true, false], false);
  check('  and both ways around a flight', JSON.stringify(around) === JSON.stringify({ backward: [1, 0], forward: [2, 3] }), JSON.stringify(around));
  check('a new pick moves the stretches after it in its chain', downstream(1, around).join(',') === '0' && downstream(2, around).join(',') === '3' && downstream(3, around).length === 0);

  const walk = { id: 'walk', mode: 'walk' as const, departs: HOUR, arrives: 2 * HOUR, durationS: 3600, distanceKm: 5, transfers: 0, cost: { amount: 0, currency: 'USD', estimate: false, note: null }, legs: [{ mode: 'walk' as const, from: 'a', to: 'b', departs: HOUR, arrives: 2 * HOUR, distanceKm: 5, line: null, headsign: null, agency: null, color: null, geometry: [] }] };
  const moved = shiftOption(walk, { at: 5 * HOUR, arriveBy: true });
  check('a walk moved to arrive by five leaves at four, legs and all', moved.departs === 4 * HOUR && moved.arrives === 5 * HOUR && moved.legs[0]!.departs === 4 * HOUR);
  const drive = { ...walk, id: 'drive', mode: 'drive' as const, departs: HOUR, arrives: HOUR + 600_000, durationS: 600, cost: { ...walk.cost, amount: 2 } };
  check('with nothing picked, the best by the preference is used', pickOf([walk, drive], null, 'time')?.id === 'drive' && pickOf([walk, drive], null, 'cost')?.id === 'walk' && pickOf([walk, drive], 'walk', 'time')?.id === 'walk');

  const untimed = { at: null, sections: [{ flightId: null }] } as Parameters<typeof isTimed>[0];
  check('no time and no flight: not timed, so no reminder', !isTimed(untimed) && isTimed({ ...untimed, sections: [{ flightId: 'f1' }] } as Parameters<typeof isTimed>[0]));

  const old = upgradeJourney({ id: 'j', from: home, to: hotel, at: 5, arriveBy: false, modes: ['walk'], vehicle: 'gas', prefer: 'time', options: [walk], chosen: 'walk', stations: [], parking: null, residential: null, parkingAnyway: false, problems: [], fetchedAt: 1, reminder: true, task: { made: false, id: null } } as never);
  const { pickTerminal } = await import('../driving.js');
  const bb = (minlat: number, minlon: number, maxlat: number, maxlon: number) => ({ minlat, minlon, maxlat, maxlon });
  // DEN as the map had it on 2026-11-29: Concourse B is the biggest "terminal".
  const den = pickTerminal([
    { type: 'way', id: 1, tags: { name: 'Concourse C' }, bounds: bb(39.862, -104.68, 39.864, -104.664) },
    { type: 'relation', id: 2, tags: { name: 'Concourse B' }, bounds: bb(39.857, -104.682, 39.86, -104.664) },
    { type: 'relation', id: 3, tags: { name: 'Jeppesen Terminal' }, bounds: bb(39.848, -104.676, 39.8516, -104.6716) },
  ] as OsmElement[]);
  check("an airport's terminal is the one that is not a concourse", den !== null && den.name === 'Jeppesen Terminal', den?.name ?? 'none');
  check('  none on the map: none', pickTerminal([]) === null);
  check('a journey saved before stops reads as one stretch', old.stops.length === 2 && old.sections.length === 1 && old.sections[0]!.chosen === 'walk' && old.via.length === 0 && old.returnOf === null);
}

console.log(failures ? `\n\x1b[31m${failures} failed\x1b[0m` : '\n\x1b[32mall good\x1b[0m');
process.exit(failures ? 1 : 0);
