import { buildDemoSeatMap } from '../../shared/demoData';
import {
  buildFallbackCheckoutLink,
  buildMovieGluFallbackOccurrences,
  type AuditoriumPresetId,
} from '../../shared/moviegluFallback';
import { analyzeSeatMap, statusFromSeatSummary } from '../../shared/scoring';
import type {
  AggregatedOccurrence,
  ProviderHealth,
  ProviderOffer,
  SourceRef,
  VenueInfo,
} from '../../shared/schema';

const MOVIEGLU_BASE = 'https://api-gate2.movieglu.com';

export interface MovieGluConfig {
  client: string;
  apiKey: string;
  authorization: string;
  territory: string;
  apiVersion: string;
}

export function readMovieGluConfig(env: Record<string, string | undefined> = process.env): MovieGluConfig | null {
  const apiKey = env.MOVIEGLU_API_KEY?.trim();
  const client = env.MOVIEGLU_CLIENT?.trim();
  const authorization = env.MOVIEGLU_AUTHORIZATION?.trim();
  if (!apiKey || !client || !authorization) return null;
  return {
    client,
    apiKey,
    authorization,
    territory: (env.MOVIEGLU_TERRITORY || 'US').trim(),
    apiVersion: (env.MOVIEGLU_API_VERSION || 'v201').trim(),
  };
}

/** Lightweight ZIP-prefix centroid fallback for MovieGlu geolocation header when lat/lng aren't supplied. */
const ZIP_CENTROIDS: Record<string, [number, number]> = {
  '201': [38.9586, -77.3597], // Reston / Loudoun VA
  '207': [39.0912, -76.8548], // Laurel MD
  '200': [38.9072, -77.0369], // Washington DC
  '787': [30.2672, -97.7431], // Austin TX
  '100': [40.758, -73.9855], // NYC
  '900': [34.0522, -118.2437], // LA
  '941': [37.7749, -122.4194], // SF
  '606': [41.8781, -87.6298], // Chicago
  '021': [42.3601, -71.0589], // Boston
  '802': [39.7392, -104.9903], // Denver
};

export function resolveGeoForPostalCode(postalCode: string, lat?: number, lng?: number): [number, number] {
  if (typeof lat === 'number' && Number.isFinite(lat) && typeof lng === 'number' && Number.isFinite(lng)) {
    return [lat, lng];
  }
  const prefix = postalCode.trim().slice(0, 3);
  return ZIP_CENTROIDS[prefix] ?? [38.9586, -77.3597];
}

function buildMovieGluHeaders(cfg: MovieGluConfig, geo: [number, number]): Record<string, string> {
  return {
    client: cfg.client,
    'x-api-key': cfg.apiKey,
    authorization: cfg.authorization,
    territory: cfg.territory,
    'api-version': cfg.apiVersion,
    geolocation: `${geo[0].toFixed(4)};${geo[1].toFixed(4)}`,
    'device-datetime': new Date().toISOString(),
  };
}

function inferPresetFromTags(cinemaName: string, formatName?: string): AuditoriumPresetId {
  const text = `${cinemaName} ${formatName ?? ''}`.toLowerCase();
  if (/imax|plf|xd|rpx|dolby cinema|70mm|ultra/.test(text)) return 'imax_plf';
  if (/look|alamo|dine|recliner|ipic|studio movie grill/.test(text)) return 'dine_in_recliner';
  if (/angelika|landmark|indie|art|ifc|violet/.test(text)) return 'intimate_indie';
  return 'standard_stadium';
}

function presetDimensions(preset: AuditoriumPresetId): {
  rows: number;
  cols: number;
  aisleCols: number[];
  basePrice: number;
} {
  switch (preset) {
    case 'imax_plf':
      return { rows: 12, cols: 18, aisleCols: [4, 13], basePrice: 21 };
    case 'dine_in_recliner':
      return { rows: 8, cols: 12, aisleCols: [6], basePrice: 18 };
    case 'intimate_indie':
      return { rows: 7, cols: 10, aisleCols: [5], basePrice: 14 };
    default:
      return { rows: 10, cols: 14, aisleCols: [3, 10], basePrice: 15 };
  }
}

interface MovieGluCinema {
  cinema_id: number;
  cinema_name: string;
  address?: string;
  city?: string;
  state?: string;
  postcode?: string;
  lat?: number;
  lng?: number;
  distance?: number;
}

interface MovieGluCinemaShowtimesResponse {
  cinema?: MovieGluCinema;
  films?: Array<{
    film_id: number;
    film_name: string;
    age_rating?: Array<{ rating?: string }>;
    showings?: Record<
      string,
      {
        film_id?: number;
        times?: Array<{
          start_time: string;
          end_time?: string;
          booking_link?: string;
        }>;
      }
    >;
  }>;
}

export async function fetchMovieGluShowtimes(
  query: {
    postalCode: string;
    radiusMiles?: number;
    partySize: number;
    dateKey?: string;
    lat?: number;
    lng?: number;
  },
  env: Record<string, string | undefined> = process.env,
): Promise<{
  items: AggregatedOccurrence[];
  health: ProviderHealth;
  isFallback: boolean;
  fallbackReason?: string;
}> {
  const checkedAt = new Date().toISOString();
  const cfg = readMovieGluConfig(env);
  if (!cfg) {
    const fb = buildMovieGluFallbackOccurrences({
      postalCode: query.postalCode,
      partySize: query.partySize,
      dateKey: query.dateKey,
    });
    return {
      items: fb.occurrences,
      health: fb.health,
      isFallback: true,
      fallbackReason: fb.meta.reason,
    };
  }

  const geo = resolveGeoForPostalCode(query.postalCode, query.lat, query.lng);
  const headers = buildMovieGluHeaders(cfg, geo);
  const dateKey = query.dateKey || new Date().toISOString().slice(0, 10);

  try {
    const nearbyRes = await fetch(`${MOVIEGLU_BASE}/cinemasNearby/?n=4`, { headers });
    if (!nearbyRes.ok) {
      throw new Error(`MovieGlu cinemasNearby HTTP ${nearbyRes.status}`);
    }
    const nearbyData = (await nearbyRes.json()) as { cinemas?: MovieGluCinema[] };
    const cinemas = (nearbyData.cinemas ?? []).slice(0, 4);

    if (!cinemas.length) {
      const fb = buildMovieGluFallbackOccurrences({
        postalCode: query.postalCode,
        partySize: query.partySize,
        dateKey,
        reason: `No live MovieGlu cinemas returned near ${query.postalCode} — showing sample Northern Virginia cinemas.`,
      });
      return {
        items: fb.occurrences,
        health: { ...fb.health, state: 'degraded', message: fb.meta.reason },
        isFallback: true,
        fallbackReason: fb.meta.reason,
      };
    }

    const showtimePayloads = await Promise.all(
      cinemas.map(async (cinema) => {
        const res = await fetch(
          `${MOVIEGLU_BASE}/cinemaShowTimes/?cinema_id=${encodeURIComponent(String(cinema.cinema_id))}&date=${encodeURIComponent(dateKey)}`,
          { headers },
        );
        if (!res.ok) return null;
        return (await res.json()) as MovieGluCinemaShowtimesResponse;
      }),
    );

    const occurrences: AggregatedOccurrence[] = [];

    for (let i = 0; i < cinemas.length; i++) {
      const cinema = cinemas[i];
      const payload = showtimePayloads[i];
      if (!payload?.films?.length) continue;

      const venue: VenueInfo = {
        id: `movieglu-cinema-${cinema.cinema_id}`,
        name: cinema.cinema_name,
        address: cinema.address || '',
        city: cinema.city || '',
        state: cinema.state || '',
        postalCode: cinema.postcode || query.postalCode,
        lat: cinema.lat ?? geo[0],
        lng: cinema.lng ?? geo[1],
        distanceMiles: typeof cinema.distance === 'number' ? Number(cinema.distance.toFixed(1)) : 2.5,
        venueTemplate: 'cinema',
      };

      for (const film of payload.films) {
        const showings = film.showings ?? {};
        for (const [formatName, showing] of Object.entries(showings)) {
          for (const slot of showing.times ?? []) {
            const time = slot.start_time;
            const startsAtLocal = `${dateKey}T${time}:00`;
            const startsAtUtc = new Date(`${startsAtLocal}Z`).toISOString();
            const preset = inferPresetFromTags(cinema.cinema_name, formatName);
            const dims = presetDimensions(preset);
            const occId = `movieglu:${cinema.cinema_id}:${film.film_id}:${dateKey}:${time.replace(':', '')}`;

            const source: SourceRef = {
              providerId: 'movieglu',
              label: 'MovieGlu',
              fullName: 'MovieGlu Live Showtimes',
              supplied: ['live showtimes', 'estimated auditorium layout'],
              tier: 'seat_map',
              checkedAt,
              fromCache: false,
              sourceUrl: slot.booking_link,
              priceBasis: 'face_value',
              attributionText: 'Powered by MovieGlu',
              transport: 'api',
            };

            const seatMap = buildDemoSeatMap({
              id: occId,
              rows: dims.rows,
              cols: dims.cols,
              pattern: 'plenty',
              aisleCols: dims.aisleCols,
              basePrice: dims.basePrice,
              source,
              screenLabel: `${formatName.toUpperCase()} · ${cinema.cinema_name.split(' ')[0].toUpperCase()}`,
            });
            const seatSummary = analyzeSeatMap(seatMap, query.partySize);
            const status = statusFromSeatSummary(seatSummary, query.partySize);

            const offer: ProviderOffer = {
              providerId: 'movieglu',
              providerName: 'MovieGlu',
              tier: 'seat_map',
              status,
              listingCount: seatSummary.openSeats,
              seatSummary,
              seatMapId: seatMap.id,
              seatMap,
              minPrice: dims.basePrice,
              maxPrice: dims.basePrice + 4,
              medianPrice: dims.basePrice + 2,
              priceBasis: 'face_value',
              currency: 'USD',
              bookingUrl:
                slot.booking_link ||
                `/api/checkout-link?cinemaId=${cinema.cinema_id}&filmId=${film.film_id}&date=${dateKey}&time=${encodeURIComponent(time)}`,
              checkedAt,
              source,
            };

            occurrences.push({
              id: occId,
              category: 'movie',
              title: film.film_name,
              subtitle: `${cinema.cinema_name} · ${formatName}`,
              rating: film.age_rating?.[0]?.rating,
              formatTags: [formatName, `preset:${preset}`],
              venue,
              startsAtLocal,
              startsAtUtc,
              dateKey,
              metadataSource: source,
              offers: [offer],
              bestStatus: status,
              bestMinPrice: offer.minPrice,
              bestPriceOfferId: offer.providerId,
              meetsPartySize: seatSummary.blocksAvailable > 0,
              hasConflict: false,
            });
          }
        }
      }
    }

    if (!occurrences.length) {
      const fb = buildMovieGluFallbackOccurrences({
        postalCode: query.postalCode,
        partySize: query.partySize,
        dateKey,
        reason: `No live showtimes found via MovieGlu for ${query.postalCode} — showing sample Northern Virginia cinemas.`,
      });
      return {
        items: fb.occurrences,
        health: { ...fb.health, state: 'degraded', message: fb.meta.reason },
        isFallback: true,
        fallbackReason: fb.meta.reason,
      };
    }

    return {
      items: occurrences,
      health: {
        providerId: 'movieglu',
        label: 'MovieGlu',
        fullName: 'MovieGlu Live Showtimes',
        state: 'live',
        transport: 'api',
        checkedAt,
        message: `${occurrences.length} live showtimes across ${cinemas.length} cinemas`,
      },
      isFallback: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'MovieGlu request failed';
    const fb = buildMovieGluFallbackOccurrences({
      postalCode: query.postalCode,
      partySize: query.partySize,
      dateKey,
      reason: `MovieGlu unavailable (${msg}) — showing sample Northern Virginia cinemas.`,
    });
    return {
      items: fb.occurrences,
      health: { ...fb.health, state: 'degraded', message: fb.meta.reason },
      isFallback: true,
      fallbackReason: fb.meta.reason,
    };
  }
}

export async function fetchMovieGluPurchaseLink(
  params: {
    cinemaId?: string;
    cinemaName?: string;
    filmId?: string;
    filmTitle?: string;
    date?: string;
    time?: string;
    seats?: string[];
    bookingUrl?: string;
    postalCode?: string;
  },
  env: Record<string, string | undefined> = process.env,
): Promise<{
  url: string;
  isFallback: boolean;
  provider: 'movieglu';
  message: string;
}> {
  const cfg = readMovieGluConfig(env);
  if (!cfg || !params.cinemaId || !params.filmId || !params.date || !params.time) {
    return buildFallbackCheckoutLink(params);
  }

  // Strip prefix if passed as movieglu-cinema-123
  const rawCinemaId = params.cinemaId.replace(/^movieglu-cinema-/, '');
  const rawFilmId = params.filmId.replace(/^mg-film-/, '');

  try {
    const geo = resolveGeoForPostalCode(params.postalCode || '20190');
    const headers = buildMovieGluHeaders(cfg, geo);
    const qs = new URLSearchParams({
      cinema_id: rawCinemaId,
      film_id: rawFilmId,
      date: params.date,
      time: params.time,
    });
    const res = await fetch(`${MOVIEGLU_BASE}/purchaseConfirmation/?${qs.toString()}`, { headers });
    if (!res.ok) {
      throw new Error(`MovieGlu purchaseConfirmation HTTP ${res.status}`);
    }
    const data = (await res.json()) as { url?: string; booking_link?: string };
    const url = data.url || data.booking_link;
    if (!url) {
      throw new Error('MovieGlu purchaseConfirmation returned no deep link URL');
    }
    return {
      url,
      isFallback: false,
      provider: 'movieglu',
      message: 'Verified MovieGlu ticketing deep link ready.',
    };
  } catch (err) {
    const fallback = buildFallbackCheckoutLink(params);
    return {
      ...fallback,
      message: `Live purchaseConfirmation unavailable (${err instanceof Error ? err.message : 'error'}). Using fallback cinema handoff.`,
    };
  }
}
