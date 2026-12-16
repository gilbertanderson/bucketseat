import { rollupByDay } from './dedupe';
import { buildDemoSeatMap } from './demoData';
import { analyzeSeatMap, statusFromSeatSummary } from './scoring';
import type {
  AggregatedOccurrence,
  ProviderHealth,
  ProviderOffer,
  SearchResponse,
  SourceRef,
  VenueInfo,
} from './schema';

export type AuditoriumPresetId = 'imax_plf' | 'dine_in_recliner' | 'standard_stadium' | 'intimate_indie';

export interface MovieGluFallbackMeta {
  isFallback: boolean;
  reason: string;
  searchedPostalCode: string;
}

const NOVA_CINEMAS: Array<
  VenueInfo & {
    defaultPreset: AuditoriumPresetId;
    bookingBaseUrl: string;
  }
> = [
  {
    id: 'movieglu-look-reston',
    name: 'LOOK Dine-In Cinemas Reston',
    chain: 'LOOK Cinemas',
    address: '11940 Market St',
    city: 'Reston',
    state: 'VA',
    postalCode: '20190',
    lat: 38.9586,
    lng: -77.3597,
    distanceMiles: 1.4,
    venueTemplate: 'cinema',
    defaultPreset: 'dine_in_recliner',
    bookingBaseUrl: 'https://www.lookcinemas.com/reston',
  },
  {
    id: 'movieglu-regal-laurel',
    name: 'Regal Laurel Towne Centre',
    chain: 'Regal Cinemas',
    address: '14734 Baltimore Ave',
    city: 'Laurel',
    state: 'MD',
    postalCode: '20707',
    lat: 39.0912,
    lng: -76.8548,
    distanceMiles: 4.8,
    venueTemplate: 'cinema',
    defaultPreset: 'imax_plf',
    bookingBaseUrl: 'https://www.regmovies.com/theatres/regal-laurel-towne-centre',
  },
  {
    id: 'movieglu-alamo-loudoun',
    name: 'Alamo Drafthouse One Loudoun',
    chain: 'Alamo Drafthouse',
    address: '20575 Easthampton Plaza',
    city: 'Ashburn',
    state: 'VA',
    postalCode: '20147',
    lat: 39.0558,
    lng: -77.4508,
    distanceMiles: 6.2,
    venueTemplate: 'cinema',
    defaultPreset: 'dine_in_recliner',
    bookingBaseUrl: 'https://drafthouse.com/northern-virginia/theater/one-loudoun',
  },
];

interface FallbackShowTemplate {
  filmId: string;
  title: string;
  rating: string;
  runtimeMinutes: number;
  cinemaIdx: number;
  times: string[];
  formatTags: string[];
  preset: AuditoriumPresetId;
  rows: number;
  cols: number;
  aisleCols: number[];
  pattern: 'plenty' | 'limited' | 'front_row_only';
  basePrice: number;
}

const FALLBACK_SHOWS: FallbackShowTemplate[] = [
  {
    filmId: 'mg-film-dune3',
    title: 'Dune: Messiah',
    rating: 'PG-13',
    runtimeMinutes: 162,
    cinemaIdx: 1, // Regal Laurel Towne Centre
    times: ['18:15', '21:30'],
    formatTags: ['IMAX', 'Laser Projection', 'Reserved'],
    preset: 'imax_plf',
    rows: 12,
    cols: 18,
    aisleCols: [4, 13],
    pattern: 'limited',
    basePrice: 21,
  },
  {
    filmId: 'mg-film-dune3',
    title: 'Dune: Messiah',
    rating: 'PG-13',
    runtimeMinutes: 162,
    cinemaIdx: 0, // LOOK Reston
    times: ['19:00', '22:00'],
    formatTags: ['Dine-In', 'Recliner', 'Dolby Atmos'],
    preset: 'dine_in_recliner',
    rows: 8,
    cols: 12,
    aisleCols: [6],
    pattern: 'plenty',
    basePrice: 18,
  },
  {
    filmId: 'mg-film-odyssey',
    title: 'The Odyssey',
    rating: 'PG-13',
    runtimeMinutes: 154,
    cinemaIdx: 2, // Alamo One Loudoun
    times: ['18:45', '21:45'],
    formatTags: ['Dine-In', '70mm', 'No Talking'],
    preset: 'dine_in_recliner',
    rows: 9,
    cols: 14,
    aisleCols: [7],
    pattern: 'limited',
    basePrice: 17,
  },
  {
    filmId: 'mg-film-odyssey',
    title: 'The Odyssey',
    rating: 'PG-13',
    runtimeMinutes: 154,
    cinemaIdx: 1, // Regal Laurel
    times: ['19:30'],
    formatTags: ['Standard', 'Stadium Seating'],
    preset: 'standard_stadium',
    rows: 10,
    cols: 14,
    aisleCols: [3, 10],
    pattern: 'plenty',
    basePrice: 15,
  },
  {
    filmId: 'mg-film-moonlight-express',
    title: 'Midnight Express (4K Restoration)',
    rating: 'R',
    runtimeMinutes: 121,
    cinemaIdx: 2, // Alamo One Loudoun
    times: ['20:15'],
    formatTags: ['Indie', '4K Laser', 'Dine-In'],
    preset: 'intimate_indie',
    rows: 7,
    cols: 10,
    aisleCols: [5],
    pattern: 'plenty',
    basePrice: 14,
  },
];

function todayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildMovieGluFallbackOccurrences(opts: {
  postalCode?: string;
  partySize?: number;
  dateKey?: string;
  reason?: string;
}): {
  occurrences: AggregatedOccurrence[];
  health: ProviderHealth;
  meta: MovieGluFallbackMeta;
} {
  const postalCode = (opts.postalCode || '20190').trim();
  const partySize = Math.max(1, Math.min(8, opts.partySize ?? 2));
  const dateKey = opts.dateKey || todayDateKey();
  const checkedAt = new Date().toISOString();
  const reason =
    opts.reason ||
    'MOVIEGLU_API_KEY not configured — showing sample Northern Virginia cinemas (Reston / Laurel / One Loudoun).';

  const occurrences: AggregatedOccurrence[] = [];

  for (const show of FALLBACK_SHOWS) {
    const cinema = NOVA_CINEMAS[show.cinemaIdx];
    for (const time of show.times) {
      const startsAtLocal = `${dateKey}T${time}:00`;
      const startsAtUtc = new Date(`${startsAtLocal}Z`).toISOString();
      const occId = `movieglu-fallback:${cinema.id}:${show.filmId}:${dateKey}:${time.replace(':', '')}`;

      const source: SourceRef = {
        providerId: 'movieglu',
        label: 'MovieGlu (Sample)',
        fullName: 'MovieGlu Showtimes (Fallback Sample)',
        supplied: ['showtimes', 'sample seat map', 'auditorium preset'],
        tier: 'seat_map',
        checkedAt,
        fromCache: false,
        sourceUrl: `${cinema.bookingBaseUrl}?film=${encodeURIComponent(show.filmId)}&time=${encodeURIComponent(time)}`,
        priceBasis: 'face_value',
        attributionText: `Sample data (${cinema.city}, ${cinema.state}) · Set MOVIEGLU_API_KEY for live ${postalCode} showtimes`,
        transport: 'demo',
      };

      const seatMap = buildDemoSeatMap({
        id: occId,
        rows: show.rows,
        cols: show.cols,
        pattern: show.pattern,
        aisleCols: show.aisleCols,
        basePrice: show.basePrice,
        source,
        screenLabel: `${show.formatTags[0] ?? 'SCREEN'} · ${cinema.name.split(' ')[0].toUpperCase()}`,
      });

      const seatSummary = analyzeSeatMap(seatMap, partySize);
      const status = statusFromSeatSummary(seatSummary, partySize);

      const offer: ProviderOffer = {
        providerId: 'movieglu',
        providerName: 'MovieGlu (Sample)',
        tier: 'seat_map',
        status,
        listingCount: seatSummary.openSeats,
        seatSummary,
        seatMapId: seatMap.id,
        seatMap,
        minPrice: show.basePrice,
        maxPrice: show.basePrice + 4,
        medianPrice: show.basePrice + 2,
        priceBasis: 'face_value',
        currency: 'USD',
        bookingUrl: source.sourceUrl!,
        checkedAt,
        source,
      };

      occurrences.push({
        id: occId,
        category: 'movie',
        title: show.title,
        subtitle: `${cinema.name} · ${show.formatTags.join(' · ')}`,
        rating: show.rating,
        runtimeMinutes: show.runtimeMinutes,
        formatTags: [...show.formatTags, `preset:${show.preset}`],
        venue: cinema,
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

  const health: ProviderHealth = {
    providerId: 'movieglu',
    label: 'MovieGlu',
    fullName: 'MovieGlu Cinema Showtimes',
    state: 'demo',
    transport: 'demo',
    checkedAt,
    message: reason,
  };

  return {
    occurrences,
    health,
    meta: {
      isFallback: true,
      reason,
      searchedPostalCode: postalCode,
    },
  };
}

export function buildMovieGluFallbackResponse(opts: {
  postalCode?: string;
  radiusMiles?: number;
  partySize?: number;
  dateKey?: string;
  reason?: string;
}): SearchResponse & { meta: MovieGluFallbackMeta } {
  const postalCode = (opts.postalCode || '20190').trim();
  const radiusMiles = opts.radiusMiles ?? 15;
  const partySize = Math.max(1, Math.min(8, opts.partySize ?? 2));
  const { occurrences, health, meta } = buildMovieGluFallbackOccurrences({
    postalCode,
    partySize,
    dateKey: opts.dateKey,
    reason: opts.reason,
  });

  return {
    query: {
      postalCode,
      radiusMiles,
      category: 'movie',
      partySize,
    },
    mode: 'demo',
    generatedAt: new Date().toISOString(),
    providers: [health],
    days: rollupByDay(occurrences),
    occurrences,
    meta,
  };
}

export function buildFallbackCheckoutLink(params: {
  cinemaId?: string;
  cinemaName?: string;
  filmId?: string;
  filmTitle?: string;
  date?: string;
  time?: string;
  seats?: string[];
  bookingUrl?: string;
}): {
  url: string;
  isFallback: boolean;
  provider: 'movieglu';
  message: string;
} {
  const matchedCinema =
    NOVA_CINEMAS.find((c) => c.id === params.cinemaId || c.name === params.cinemaName) ?? NOVA_CINEMAS[0];
  const baseUrl = params.bookingUrl || matchedCinema.bookingBaseUrl;
  const urlObj = new URL(baseUrl);
  if (params.filmId) urlObj.searchParams.set('film', params.filmId);
  if (params.date) urlObj.searchParams.set('date', params.date);
  if (params.time) urlObj.searchParams.set('time', params.time);
  if (params.seats?.length) urlObj.searchParams.set('seats', params.seats.join(','));

  return {
    url: urlObj.toString(),
    isFallback: true,
    provider: 'movieglu',
    message:
      'Sample checkout handoff (MOVIEGLU_API_KEY not configured). In production, this calls MovieGlu purchaseConfirmation for a direct ticketing link.',
  };
}
