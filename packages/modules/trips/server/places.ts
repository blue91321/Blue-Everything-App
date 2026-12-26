/**
 * Finding a place by name or address, for the map.
 *
 * OpenStreetMap's Nominatim, which needs no account and no key, and asks two
 * things of anybody using it: say who you are in the User-Agent, and no more
 * than one request a second. A browser cannot set a User-Agent, which is why
 * this is asked from the server; the second is a queue, below. A search is run
 * when you press the button, never per keystroke, so the queue is almost never
 * more than one deep.
 *
 * Journeys ask it too (2026-11-29), through the same queue: the gas stations,
 * chargers and parking (`findWithin`) and what is at a destination
 * (`whatIsAt`), each a request a second at most.
 */
import { viewbox, type Box, type NominatimRow } from './driving.js';
import { AGENT } from './roads.js';

const SEARCH = 'https://nominatim.openstreetmap.org/search';

export interface FoundPlace {
  name: string;
  address: string;
  lat: number;
  lon: number;
}

export class PlaceSearchError extends Error {}

let last = 0;
let queue: Promise<unknown> = Promise.resolve();

/** Runs `fn` no sooner than a second after the last request began. */
function politely<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(async () => {
    const wait = last + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    return fn();
  });
  queue = next.catch(() => undefined);
  return next;
}

/**
 * What is at a point, for a spot picked on the map (2026-11-29): Nominatim's
 * reverse lookup, through the same one-a-second queue. A point with nothing
 * named near it is still a place, called by its position.
 */
export function reversePlace(lat: number, lon: number): Promise<FoundPlace> {
  return politely(async () => {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lon}`;
    const fallback = { name: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, address: '', lat, lon };
    let response: Response;
    try {
      response = await fetch(url, { headers: { 'User-Agent': AGENT, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new PlaceSearchError('the place search did not answer');
    }
    if (!response.ok) throw new PlaceSearchError(`the place search answered ${response.status}`);
    const row = (await response.json().catch(() => null)) as { name?: string; display_name?: string; error?: string } | null;
    if (!row || row.error) return fallback;
    const address = row.display_name ?? '';
    return { name: row.name?.trim() || address.split(',').slice(0, 2).join(',').trim() || fallback.name, address, lat, lon };
  });
}

export function searchPlaces(query: string): Promise<FoundPlace[]> {
  return politely(async () => {
    const url = `${SEARCH}?format=jsonv2&limit=6&q=${encodeURIComponent(query)}`;
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'User-Agent': AGENT, 'Accept-Language': 'en' },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new PlaceSearchError('the place search did not answer');
    }
    if (!response.ok) throw new PlaceSearchError(`the place search answered ${response.status}`);
    const rows = (await response.json()) as Array<{ name?: string; display_name?: string; lat?: string; lon?: string }>;
    return rows
      .map((r) => {
        const lat = Number(r.lat);
        const lon = Number(r.lon);
        const address = r.display_name ?? '';
        return {
          name: r.name?.trim() || address.split(',')[0]?.trim() || query,
          address,
          lat,
          lon,
        };
      })
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  });
}

/** One Nominatim request through the queue, answered as rows; a failure says which service. */
function nominatim<T>(url: string): Promise<T> {
  return politely(async () => {
    let response: Response;
    try {
      response = await fetch(url, { headers: { 'User-Agent': AGENT, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new PlaceSearchError('the place search did not answer');
    }
    if (response.status === 429) throw new PlaceSearchError('the place search is busy; try again in a minute');
    if (!response.ok) throw new PlaceSearchError(`the place search answered ${response.status}`);
    const body = (await response.json().catch(() => null)) as T | null;
    if (body === null) throw new PlaceSearchError('the place search sent something unreadable');
    return body;
  });
}

/**
 * Everything of one kind inside a box: `phrase` is Nominatim's special phrase,
 * `[amenity=fuel]`, `[amenity=charging_station]`, `[amenity=parking]` or
 * `[aeroway=terminal]`. With `extratags`, so a charger says its plugs and a
 * car park whether it is paid. Forty at most, the most a search answers.
 */
export async function findWithin(phrase: string, box: Box, limit = 40): Promise<NominatimRow[]> {
  const url = `${SEARCH}?format=jsonv2&bounded=1&extratags=1&limit=${limit}&viewbox=${viewbox(box)}&q=${encodeURIComponent(phrase)}`;
  const rows = await nominatim<NominatimRow[]>(url);
  return Array.isArray(rows) ? rows : [];
}

/** What is at a point (a shop, a house, a street), for whether a destination is somebody's home. Null for nothing. */
export async function whatIsAt(lat: number, lon: number): Promise<NominatimRow | null> {
  const row = await nominatim<NominatimRow & { error?: string }>(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lon}`);
  return row && !row.error ? row : null;
}

