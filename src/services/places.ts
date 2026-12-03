import { distanceMeters } from '../lib/geo';

/**
 * Find a venue by name, so its map can be saved from home before the event.
 * Photon (komoot) searches OpenStreetMap, the same data as the map tiles, and
 * needs no API key. Needs internet: it's for planning, not the venue.
 * https://photon.komoot.io (fair use: searches only as the user types, debounced)
 */

export type Place = {
  id: string;
  name: string;
  /** "Bhishma Pitamah Marg, Delhi, India" */
  detail: string;
  lat: number;
  lon: number;
};

const ENDPOINT = 'https://photon.komoot.io/api/';
const TIMEOUT_MS = 8000;

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, unknown>;
};

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function parsePlaces(json: unknown): Place[] {
  const features = (json as { features?: PhotonFeature[] })?.features;
  if (!Array.isArray(features)) {
    return [];
  }
  const places: Place[] = [];
  for (const f of features) {
    const [lon, lat] = f.geometry?.coordinates ?? [];
    const p = f.properties ?? {};
    const name = str(p.name) ?? str(p.street);
    if (typeof lat !== 'number' || typeof lon !== 'number' || !name) {
      continue;
    }
    const detail = [
      str(p.street) !== name ? str(p.street) : undefined,
      str(p.district),
      str(p.city),
      str(p.state),
      str(p.country),
    ]
      .filter((part, i, all) => part && all.indexOf(part) === i)
      .join(', ');
    // The same venue often comes back as a stadium and its station.
    if (
      places.some(
        other =>
          other.name.toLowerCase() === name.toLowerCase() &&
          distanceMeters(other, { lat, lon }) < 1000,
      )
    ) {
      continue;
    }
    places.push({
      id: `${str(p.osm_type) ?? ''}${String(p.osm_id ?? places.length)}`,
      name,
      detail,
      lat,
      lon,
    });
  }
  return places;
}

/** Up to 6 places matching `query`, nearer ones first when we know where we are. */
export async function searchPlaces(
  query: string,
  near?: { lat: number; lon: number },
  signal?: AbortSignal,
): Promise<Place[]> {
  const params = [
    `q=${encodeURIComponent(query.trim())}`,
    'limit=8',
    'lang=en',
  ];
  if (near) {
    params.push(`lat=${near.lat.toFixed(3)}`, `lon=${near.lon.toFixed(3)}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const response = await fetch(`${ENDPOINT}?${params.join('&')}`, {
      headers: { 'User-Agent': 'Flare/0.1 (offline group finder for events)' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Search failed (${response.status})`);
    }
    return parsePlaces(await response.json()).slice(0, 6);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
