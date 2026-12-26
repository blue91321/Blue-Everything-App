/**
 * A trip on a map: its airports, the line each flight flies, its places, and
 * each journey's chosen way there, with what is along it.
 *
 * Leaflet over OpenStreetMap's own tiles, chosen when the trips screen was
 * asked for: a real map you can pan and zoom is the one thing here that cannot
 * be hand-drawn the way the weather graph is. It is the only runtime
 * dependency in the app besides React, and it costs nothing until this screen
 * opens, since the screen is its own chunk.
 *
 * Details that matter:
 *
 *   - **No marker images.** Leaflet's default pin is a PNG found by a path its
 *     CSS guesses, which a bundler breaks. Circles are drawn as SVG, take the
 *     accent, and need no files.
 *   - **Names go in as text nodes, never as HTML.** A tooltip or popup given a
 *     string is set as `innerHTML`, and a place's or a station's name came from
 *     a stranger's map edit or from you; either way it is not markup. The same
 *     reason the notes renderer builds elements. The layer switcher's labels
 *     are HTML too, and are this file's own fixed words.
 *   - **On a dark theme the tiles are inverted**, by a CSS filter in `trips.css`.
 *     OpenStreetMap draws only a light map, and a white rectangle in a dark app
 *     is the brightest thing on screen.
 *
 * ### Interactive (2026-11-29)
 *
 * - **Each journey's chosen way is drawn by how you go**: walking dotted,
 *   driving solid in the accent, a bus or train in its own line colour.
 * - **Gas stations or chargers along a drive, and parking at its end**, as
 *   layers the switcher in the corner turns on and off; Leaflet keeps which
 *   are on while the contents are redrawn. Each opens a card saying what it
 *   has, how far along the drive it is, a link to it on OpenStreetMap, and
 *   **Add to places**.
 * - **Tapping the map anywhere else picks that spot** (`onPick`): the screen
 *   offers to add it as a place or to start or end a journey there.
 * - **Bigger** (the screen's button) makes the map most of the window.
 */
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { dayOf, distanceText, KIND_LABEL, spaced, type Flight, type Journey, type Place, type Station, type Trip } from './trips-api';

function label(text: string): HTMLElement {
  const el = document.createElement('span');
  el.textContent = text;
  return el;
}

function accent(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#4a8cff';
}

/** Fixed colours for the three kinds of stop, so a gas station looks the same on every trip. */
const STOP_COLOUR: Record<Station['kind'], string> = { fuel: '#e8833a', charging: '#2fb36d', parking: '#3b82f6' };
const STOP_WORD: Record<Station['kind'], string> = { fuel: 'Gas station', charging: 'Charger', parking: 'Parking' };

/** The card a stop opens, built as elements. */
function stopCard(s: Station, units: 'imperial' | 'metric', where: string, onAdd?: (s: Station) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'trips-stop';
  const title = document.createElement('strong');
  title.textContent = s.name ?? STOP_WORD[s.kind];
  box.append(title);
  const lines = [
    s.name ? STOP_WORD[s.kind] : null,
    s.details.join(' · ') || null,
    s.kind === 'parking' ? `${distanceText(s.atKm, units)} from ${where}` : `${distanceText(s.atKm, units)} into the drive${s.offKm >= 0.2 ? `, ${distanceText(s.offKm, units)} off the road` : ''}`,
  ];
  for (const text of lines) {
    if (!text) continue;
    const line = document.createElement('div');
    line.textContent = text;
    box.append(line);
  }
  const actions = document.createElement('div');
  actions.className = 'trips-stop-actions';
  const link = document.createElement('a');
  link.href = `https://www.openstreetmap.org/${s.id}`;
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.textContent = 'On OpenStreetMap ↗';
  actions.append(link);
  if (onAdd) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn';
    add.textContent = 'Add to places';
    add.addEventListener('click', () => onAdd(s));
    actions.append(add);
  }
  box.append(actions);
  return box;
}

export function TripMap({
  flights,
  places,
  journeys = [],
  units,
  focus,
  picked,
  big = false,
  onPick,
  onAddStop,
}: {
  flights: Flight[];
  places: Place[];
  journeys?: Journey[];
  units: 'imperial' | 'metric';
  /** A place to centre on, when one is picked from the list. */
  focus?: { lat: number; lon: number; at: number } | null;
  /** The spot last tapped, marked until something else is. */
  picked?: { lat: number; lon: number } | null;
  /** Most of the window, for planning on. */
  big?: boolean;
  onPick?: (at: { lat: number; lon: number }) => void;
  onAddStop?: (s: Station) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const stops = useRef<Record<'fuel' | 'charging' | 'parking', L.LayerGroup> | null>(null);
  const pickLayer = useRef<L.LayerGroup | null>(null);
  // The latest handlers, for listeners attached once.
  const handlers = useRef({ onPick, onAddStop });
  handlers.current = { onPick, onAddStop };

  // The map itself, once.
  useEffect(() => {
    if (!box.current) return;
    const m = L.map(box.current, { worldCopyJump: true, zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    m.setView([20, 0], 2);
    map.current = m;
    layer.current = L.layerGroup().addTo(m);
    pickLayer.current = L.layerGroup().addTo(m);
    const groups = { fuel: L.layerGroup().addTo(m), charging: L.layerGroup().addTo(m), parking: L.layerGroup().addTo(m) };
    stops.current = groups;
    const swatch = (kind: Station['kind'], words: string) =>
      `<span class="trips-swatch" style="background:${STOP_COLOUR[kind]}"></span>${words}`;
    L.control
      .layers(
        undefined,
        {
          [swatch('fuel', 'Gas stations')]: groups.fuel,
          [swatch('charging', 'Chargers')]: groups.charging,
          [swatch('parking', 'Parking')]: groups.parking,
        },
        { collapsed: window.innerWidth < 700, position: 'topright' }
      )
      .addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) => handlers.current.onPick?.({ lat: e.latlng.lat, lon: L.Util.wrapNum(e.latlng.lng, [-180, 180], true) }));
    /*
     * Measured once more after layout settles: the box can be zero-sized for
     * the frame it mounts in, and a map sized at zero draws one grey tile. A
     * timeout rather than requestAnimationFrame, which does not run in a pane
     * that is not drawing. The box changing size (Bigger) is caught the same way.
     */
    const t = setTimeout(() => m.invalidateSize(), 50);
    const onResize = () => m.invalidateSize();
    window.addEventListener('resize', onResize);
    const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(() => m.invalidateSize()) : null;
    watcher?.observe(box.current);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', onResize);
      watcher?.disconnect();
      m.remove();
      map.current = null;
      layer.current = null;
      stops.current = null;
      pickLayer.current = null;
    };
  }, []);

  // Every stretch of every journey on the ground, with the way picked for it.
  const chosen = journeys.flatMap((j) =>
    j.sections.flatMap((x, i) => (x.flightId ? [] : [{ j, x, to: j.stops[i + 1]!, option: x.options.find((o) => o.id === x.chosen) ?? null }]))
  );

  /*
   * What is on it, redrawn only when what is on it changes. The props are new
   * arrays on every render (the screen redraws as its clock ticks), and
   * refitting the view each time would throw away wherever you had panned to.
   */
  const signature = JSON.stringify([
    flights.map((f) => [f.id, f.from.iata, f.to.iata]),
    places.map((p) => [p.id, p.lat, p.lon, p.kind, p.name]),
    journeys.map((j) => [j.id, j.fetchedAt, j.stops.length]),
    chosen.map(({ x, option }) => [option?.id, option?.departs, x.stations.length, x.parking?.length ?? -1]),
    units,
  ]);
  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    const groups = stops.current;
    if (!m || !g || !groups) return;
    g.clearLayers();
    for (const group of Object.values(groups)) group.clearLayers();
    const colour = accent();
    const points: L.LatLngExpression[] = [];
    const seen = new Set<string>();

    for (const f of flights) {
      L.polyline(f.route, { color: colour, weight: 2, opacity: 0.8, dashArray: '6 6' }).addTo(g);
      for (const a of [f.from, f.to]) {
        points.push([a.lat, a.lon]);
        if (seen.has(a.iata)) continue;
        seen.add(a.iata);
        L.circleMarker([a.lat, a.lon], { radius: 6, color: colour, weight: 2, fillColor: colour, fillOpacity: 0.9 })
          .bindTooltip(label(`${a.iata} · ${a.city || a.name}`))
          .addTo(g);
      }
    }

    for (const j of journeys) {
      for (const spot of j.stops) {
        points.push([spot.lat, spot.lon]);
        L.circleMarker([spot.lat, spot.lon], { radius: 5, color: colour, weight: 2, fillColor: '#ffffff', fillOpacity: 1 })
          .bindTooltip(label(spot.name))
          .addTo(g);
      }
    }
    for (const { x, to, option } of chosen) {
      if (!option) continue;
      for (const leg of option.legs) {
        if (leg.geometry.length < 2) continue;
        const style: L.PolylineOptions =
          leg.mode === 'walk'
            ? { color: '#8a8f98', weight: 4, opacity: 0.9, dashArray: '1 8', lineCap: 'round' }
            : leg.mode === 'drive'
              ? { color: colour, weight: 5, opacity: 0.85 }
              : { color: leg.color ?? colour, weight: 6, opacity: 0.9 };
        const line = L.polyline(leg.geometry, style).addTo(g);
        if (leg.line) line.bindTooltip(label(`${leg.line}${leg.headsign ? ` towards ${leg.headsign}` : ''}`), { sticky: true });
        points.push(...leg.geometry);
      }
      // What is along the drive and at its end, only while the drive is the way picked.
      if (option.mode !== 'drive') continue;
      for (const s of [...x.stations, ...(x.parking ?? [])]) {
        L.circleMarker([s.lat, s.lon], {
          radius: s.kind === 'parking' ? 6 : 5,
          color: '#ffffff',
          weight: 1.5,
          fillColor: STOP_COLOUR[s.kind],
          fillOpacity: 1,
          // A tap on a stop opens its card, not "pick this spot".
          bubblingMouseEvents: false,
        })
          .bindTooltip(label(s.name ?? STOP_WORD[s.kind]))
          .bindPopup(() => stopCard(s, units, to.name, (stop) => handlers.current.onAddStop?.(stop)), { maxWidth: 260 })
          .addTo(groups[s.kind]);
      }
    }

    for (const p of places) {
      points.push([p.lat, p.lon]);
      L.circleMarker([p.lat, p.lon], {
        radius: 7,
        color: colour,
        weight: 2,
        fillColor: p.kind === 'stay' ? colour : '#ffffff',
        fillOpacity: 1,
        bubblingMouseEvents: false,
      })
        .bindTooltip(label(`${p.name} (${KIND_LABEL[p.kind]})`))
        .addTo(g);
    }

    if (points.length === 1) m.setView(points[0]!, 13);
    else if (points.length > 1) m.fitBounds(L.latLngBounds(points), { padding: [24, 24], maxZoom: 15 });
  }, [signature]);

  useEffect(() => {
    if (focus && map.current) map.current.setView([focus.lat, focus.lon], Math.max(map.current.getZoom(), 14));
  }, [focus]);

  useEffect(() => {
    const p = pickLayer.current;
    if (!p) return;
    p.clearLayers();
    if (picked) L.circleMarker([picked.lat, picked.lon], { radius: 8, color: accent(), weight: 3, fillOpacity: 0, dashArray: '3 3' }).addTo(p);
  }, [picked?.lat, picked?.lon]);

  // Leaflet measures its box once; a box that changed size has to be told.
  useEffect(() => {
    const t = setTimeout(() => map.current?.invalidateSize(), 60);
    return () => clearTimeout(t);
  }, [big]);

  return <div className={`trips-map${big ? ' big' : ''}`} ref={box} role="region" aria-label="Map of this trip. Tap it to pick a spot." />;
}

/* ---------------------------------------------------------------- */
/* Every trip on one map (2026-11-30)                                 */
/* ---------------------------------------------------------------- */

/**
 * One colour a trip, in list order, so its row and its lines match. Chosen to
 * stay apart from each other and from the stop colours above on both themes.
 */
const TRIP_COLOURS = ['#4a8cff', '#e0559b', '#2bb3a3', '#f0a020', '#9b6cf0', '#d9534f', '#6fae3a', '#3fb8e8'];

export function tripColour(index: number): string {
  return TRIP_COLOURS[index % TRIP_COLOURS.length]!;
}

/** Something of a trip's that can be drawn: its places, airports, journey stops and chosen ways. */
export function tripHasMap(t: Trip): boolean {
  return t.places.length > 0 || t.flights.length > 0 || (t.journeys ?? []).some((j) => j.stops.length > 0);
}

/** The card a trip's line or marker opens: whose it is, what was tapped, and the way in. */
function tripCard(t: Trip, what: string, when: string, onOpen: () => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'trips-stop';
  const title = document.createElement('strong');
  title.textContent = t.name;
  box.append(title);
  for (const text of [what, when]) {
    if (!text) continue;
    const line = document.createElement('div');
    line.textContent = text;
    box.append(line);
  }
  const actions = document.createElement('div');
  actions.className = 'trips-stop-actions';
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'btn primary';
  open.textContent = 'Open trip';
  open.addEventListener('click', onOpen);
  actions.append(open);
  box.append(actions);
  return box;
}

/**
 * The list screen's map: every trip at once, each in its own colour, its
 * flights dashed along the great circle, its journeys' chosen ways solid, its
 * places and stops as dots. Tapping any of them opens a card naming the trip,
 * with **Open trip**. A past trip is drawn fainter, there but out of the way.
 * Nothing on it is looked up: it draws what the trips already hold.
 */
export function AllTripsMap({ trips, today, onOpen }: { trips: Trip[]; today: string; onOpen: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const opener = useRef(onOpen);
  opener.current = onOpen;

  useEffect(() => {
    if (!box.current) return;
    const m = L.map(box.current, { worldCopyJump: true, zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    m.setView([20, 0], 2);
    map.current = m;
    layer.current = L.layerGroup().addTo(m);
    // As TripMap: measured again once layout settles, and whenever its box changes size.
    const t = setTimeout(() => m.invalidateSize(), 50);
    const onResize = () => m.invalidateSize();
    window.addEventListener('resize', onResize);
    const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(() => m.invalidateSize()) : null;
    watcher?.observe(box.current);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', onResize);
      watcher?.disconnect();
      m.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  // Redrawn only when what is on it changes, as TripMap is.
  const signature = JSON.stringify([
    today,
    trips.map((t) => [
      t.id,
      t.name,
      t.start,
      t.end,
      t.flights.map((f) => [f.id, f.from.iata, f.to.iata]),
      t.places.map((p) => [p.id, p.lat, p.lon]),
      (t.journeys ?? []).map((j) => [j.id, j.fetchedAt, j.stops.length, j.sections.map((x) => x.chosen)]),
    ]),
  ]);
  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const points: L.LatLngExpression[] = [];

    trips.forEach((t, i) => {
      const colour = tripColour(i);
      const past = !!t.end && t.end < today;
      const fade = past ? 0.45 : 1;
      const when = t.start ? `${dayOf(t.start)}${t.end && t.end !== t.start ? ` – ${dayOf(t.end)}` : ''}${past ? ' (past)' : ''}` : 'No dates';
      const card = (what: string) => () => tripCard(t, what, when, () => opener.current(t.id));
      const dot = (at: [number, number], radius: number, filled: boolean, what: string) =>
        L.circleMarker(at, { radius, color: colour, weight: 2, opacity: fade, fillColor: filled ? colour : '#ffffff', fillOpacity: fade })
          .bindTooltip(label(`${t.name} · ${what}`))
          .bindPopup(card(what), { maxWidth: 260 })
          .addTo(g);

      const airports = new Set<string>();
      for (const f of t.flights) {
        L.polyline(f.route, { color: colour, weight: 2.5, opacity: 0.85 * fade, dashArray: '6 6' })
          .bindTooltip(label(`${t.name} · ${f.from.iata} → ${f.to.iata}`), { sticky: true })
          .bindPopup(card(`${spaced(f.number)} · ${f.from.iata} → ${f.to.iata}`), { maxWidth: 260 })
          .addTo(g);
        for (const a of [f.from, f.to]) {
          points.push([a.lat, a.lon]);
          if (airports.has(a.iata)) continue;
          airports.add(a.iata);
          dot([a.lat, a.lon], 6, true, `${a.iata} · ${a.city || a.name}`);
        }
      }
      for (const j of t.journeys ?? []) {
        j.sections.forEach((x) => {
          const option = x.flightId ? null : x.options.find((o) => o.id === x.chosen);
          for (const leg of option?.legs ?? []) {
            if (leg.geometry.length < 2) continue;
            L.polyline(leg.geometry, { color: colour, weight: 4, opacity: 0.8 * fade, ...(leg.mode === 'walk' ? { dashArray: '1 7', lineCap: 'round' as const } : {}) })
              .bindPopup(card(`${j.stops[0]?.name ?? ''} → ${j.stops[j.stops.length - 1]?.name ?? ''}`), { maxWidth: 260 })
              .addTo(g);
            points.push(...leg.geometry);
          }
        });
        for (const spot of j.stops) {
          points.push([spot.lat, spot.lon]);
          dot([spot.lat, spot.lon], 5, false, spot.name);
        }
      }
      for (const p of t.places) {
        points.push([p.lat, p.lon]);
        dot([p.lat, p.lon], 7, p.kind === 'stay', `${p.name} (${KIND_LABEL[p.kind]})`);
      }
    });

    if (points.length === 1) m.setView(points[0]!, 13);
    else if (points.length > 1) m.fitBounds(L.latLngBounds(points), { padding: [24, 24], maxZoom: 15 });
  }, [signature]);

  return <div className="trips-map" ref={box} role="region" aria-label="Map of every trip. Tap a line or a dot to see whose it is." />;
}
