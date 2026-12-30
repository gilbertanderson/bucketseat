import { dedupeOccurrences, rollupByDay } from './dedupe';
import { analyzeSeatMap, statusFromListings, statusFromSeatSummary } from './scoring';
import { buildTransportDemoData } from './transportData';
import type {
  AggregatedOccurrence,
  ProviderHealth,
  SearchQuery,
  SearchResponse,
  SeatCell,
  SeatMapGrid,
  SourceRef,
  VenueInfo,
} from './schema';

/** Deterministic PRNG (Mulberry32) so demo seat maps are identical across builds and Playwright tests. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ROW_LABELS = 'ABCDEFGHJKLMNPQR';

export function buildDemoSeatMap(opts: {
  id: string;
  rows: number;
  cols: number;
  pattern: 'plenty' | 'limited' | 'front_row_only' | 'sold_out' | 'singles_only';
  aisleCols?: number[];
  basePrice: number;
  source: SourceRef;
  screenLabel?: string;
}): SeatMapGrid {
  const rand = mulberry32(hash(opts.id));
  const aisles = new Set(opts.aisleCols ?? [Math.floor(opts.cols / 2)]);
  const cells: SeatCell[] = [];

  for (let r = 0; r < opts.rows; r++) {
    const rowLabel = ROW_LABELS[r] ?? `R${r + 1}`;
    let seatNum = 1;
    const isFront = r / Math.max(1, opts.rows - 1) < 0.22;

    for (let c = 0; c < opts.cols; c++) {
      if (aisles.has(c)) {
        cells.push({
          id: `${rowLabel}-aisle-${c}`,
          rowLabel,
          rowIndex: r,
          colIndex: c,
          seatNumber: null,
          state: 'aisle',
          kind: 'standard',
        });
        continue;
      }

      const num = seatNum++;
      const colRatio = c / Math.max(1, opts.cols - 1);
      const isCenter = colRatio > 0.25 && colRatio < 0.75;
      const isMidDepth = r >= Math.floor(opts.rows * 0.35) && r <= Math.floor(opts.rows * 0.8);

      let state: SeatCell['state'] = 'open';
      if (opts.pattern === 'sold_out') {
        state = 'taken';
      } else if (opts.pattern === 'front_row_only') {
        state = r === 0 && (num === 3 || num === 4 || num === 7 || num === 8) ? 'open' : 'taken';
      } else if (opts.pattern === 'singles_only') {
        state = (r === 2 && num === 1) || (r === 5 && num === 10) || (r === 7 && num === 2) ? 'open' : 'taken';
      } else if (opts.pattern === 'limited') {
        const takeProb = isCenter && isMidDepth ? 0.78 : 0.72;
        state = rand() < takeProb ? 'taken' : 'open';
        // Guarantee at least one good center pair in Row F for deterministic UX/testing.
        if (r === Math.min(5, opts.rows - 1) && (c === 4 || c === 5)) state = 'open';
      } else {
        const takeProb = isCenter && isMidDepth ? 0.42 : 0.32;
        state = rand() < takeProb ? 'taken' : 'open';
      }

      const kind: SeatCell['kind'] =
        r === opts.rows - 1 && (num === 1 || num === 2)
          ? 'wheelchair'
          : isCenter && isMidDepth
            ? 'premium'
            : 'recliner';

      cells.push({
        id: `${rowLabel}-${num}`,
        rowLabel,
        rowIndex: r,
        colIndex: c,
        seatNumber: num,
        state,
        kind,
        price: kind === 'premium' ? opts.basePrice + 2 : opts.basePrice,
      });
    }
  }

  return {
    id: opts.id,
    rows: opts.rows,
    cols: opts.cols,
    screenLabel: opts.screenLabel ?? 'SCREEN',
    venueTemplate: 'cinema',
    cells,
    source: opts.source,
  };
}

const VENUES: Record<string, VenueInfo> = {
  alamoMueller: {
    id: 'v-alamo-mueller',
    name: 'Alamo Drafthouse Mueller',
    chain: 'Alamo Drafthouse',
    address: '1911 Aldrich St, Suite 120',
    city: 'Austin',
    state: 'TX',
    postalCode: '78723',
    lat: 30.2977,
    lng: -97.7048,
    distanceMiles: 2.4,
    venueTemplate: 'cinema',
  },
  alamoSouthLamar: {
    id: 'v-alamo-slamar',
    name: 'Alamo Drafthouse South Lamar',
    chain: 'Alamo Drafthouse',
    address: '1120 S Lamar Blvd',
    city: 'Austin',
    state: 'TX',
    postalCode: '78704',
    lat: 30.2562,
    lng: -97.7629,
    distanceMiles: 7.8,
    venueTemplate: 'cinema',
  },
  cinemarkSouth: {
    id: 'v-cinemark-tinseltown',
    name: 'Cinemark Southpark Meadows',
    chain: 'Cinemark',
    address: '9900 S I-35 Frontage Rd',
    city: 'Austin',
    state: 'TX',
    postalCode: '78748',
    lat: 30.1636,
    lng: -97.7916,
    distanceMiles: 11.4,
    venueTemplate: 'cinema',
  },
  amcBarton: {
    id: 'v-amc-barton',
    name: 'AMC Barton Creek Square 14',
    chain: 'AMC Theatres',
    address: '2901 S Capital of Texas Hwy',
    city: 'Austin',
    state: 'TX',
    postalCode: '78746',
    lat: 30.2577,
    lng: -97.8075,
    distanceMiles: 9.1,
    venueTemplate: 'cinema',
  },
  moodyCenter: {
    id: 'v-moody-center',
    name: 'Moody Center ATX',
    chain: 'Oak View Group',
    address: '2001 Robert Dedman Dr',
    city: 'Austin',
    state: 'TX',
    postalCode: '78712',
    lat: 30.2809,
    lng: -97.7306,
    distanceMiles: 4.1,
    venueTemplate: 'arena',
  },
  aclLive: {
    id: 'v-acl-live',
    name: 'ACL Live at The Moody Theater',
    address: '310 W Willie Nelson Blvd',
    city: 'Austin',
    state: 'TX',
    postalCode: '78701',
    lat: 30.2655,
    lng: -97.7473,
    distanceMiles: 5.6,
    venueTemplate: 'hall',
  },
  paramount: {
    id: 'v-paramount',
    name: 'The Paramount Theatre',
    address: '713 Congress Ave',
    city: 'Austin',
    state: 'TX',
    postalCode: '78701',
    lat: 30.2695,
    lng: -97.7420,
    distanceMiles: 5.2,
    venueTemplate: 'hall',
  },
  caprockArena: {
    id: 'caprock-arena',
    name: 'Frost Bank Center · Caprock 3D Arena',
    address: '1 Frost Bank Center Dr',
    city: 'San Antonio',
    state: 'TX',
    postalCode: '78219',
    lat: 29.427,
    lng: -98.4375,
    distanceMiles: 6.4,
    venueTemplate: 'arena',
  },
  pecanStadium: {
    id: 'pecan-stadium',
    name: 'Pecan Grove Stadium',
    address: '2139 San Jacinto Blvd',
    city: 'Austin',
    state: 'TX',
    postalCode: '78712',
    lat: 30.2837,
    lng: -97.7326,
    distanceMiles: 4.1,
    venueTemplate: 'stadium',
  },
};

function makeSource(
  providerId: SourceRef['providerId'],
  label: string,
  fullName: string,
  tier: SourceRef['tier'],
  supplied: string[],
  sourceUrl: string,
  checkedSecondsAgo: number,
  nowMs: number,
  extra?: Partial<SourceRef>,
): SourceRef {
  return {
    providerId,
    label,
    fullName,
    supplied,
    tier,
    checkedAt: new Date(nowMs - checkedSecondsAgo * 1000).toISOString(),
    fromCache: checkedSecondsAgo > 60,
    sourceUrl,
    transport: 'demo',
    ...extra,
  };
}

/**
 * Generates a realistic Austin (78724) snapshot covering Mon Dec 14 – Fri Dec 18, 2026:
 * - Movies with Tier-1 live seat maps (Alamo, Cinemark, AMC) AND Tier-3 schedule-only fallback
 * - Concerts & live theater with merged SeatGeek + Ticketmaster offers
 * - Mirrors IMG_1288.png: early-week screenings are tight/sold-out while Thu Dec 17 opens wide
 */
export function buildAustinDemoResponse(query: Partial<SearchQuery> = {}, nowMs: number = Date.now()): SearchResponse {
  const partySize = Math.max(1, Math.min(8, query.partySize ?? 2));
  const postalCode = query.postalCode || '78724';
  const radiusMiles = query.radiusMiles ?? 15;
  const category = query.category ?? 'all';

  const tmdbMeta = makeSource(
    'tmdb',
    'TMDB',
    'The Movie Database (Demo Snapshot)',
    'metadata',
    ['title', 'rating', 'runtime'],
    'https://www.themoviedb.org/',
    420,
    nowMs,
  );

  const raw: AggregatedOccurrence[] = [];

  const addCinemaShowing = (cfg: {
    id: string;
    title: string;
    subtitle: string;
    rating: string;
    runtimeMinutes: number;
    venue: VenueInfo;
    dateKey: string;
    timeLocal: string;
    formatTags: string[];
    providerId: 'alamo' | 'cinemark' | 'amc' | 'movieglu';
    providerLabel: string;
    providerFull: string;
    bookingUrl: string;
    basePrice: number;
    pattern?: 'plenty' | 'limited' | 'front_row_only' | 'sold_out' | 'singles_only';
    rows?: number;
    cols?: number;
    checkedSecAgo: number;
  }) => {
    const startsAtLocal = `${cfg.dateKey}T${cfg.timeLocal}:00`;
    const startsAtUtc = `${cfg.dateKey}T${cfg.timeLocal}:00-06:00`;

    if (cfg.providerId === 'movieglu') {
      const src = makeSource(
        'movieglu',
        cfg.providerLabel,
        cfg.providerFull,
        'status_only',
        ['showtime schedule', 'format tag'],
        cfg.bookingUrl,
        cfg.checkedSecAgo,
        nowMs,
        { priceBasis: 'unknown' },
      );
      raw.push({
        id: cfg.id,
        category: 'movie',
        title: cfg.title,
        subtitle: cfg.subtitle,
        rating: cfg.rating,
        runtimeMinutes: cfg.runtimeMinutes,
        formatTags: cfg.formatTags,
        venue: cfg.venue,
        startsAtLocal,
        startsAtUtc,
        dateKey: cfg.dateKey,
        metadataSource: tmdbMeta,
        offers: [
          {
            providerId: 'movieglu',
            providerName: cfg.providerFull,
            tier: 'status_only',
            status: 'unverified',
            listingCount: null,
            seatSummary: null,
            minPrice: null,
            maxPrice: null,
            medianPrice: null,
            priceBasis: 'unknown',
            currency: 'USD',
            bookingUrl: cfg.bookingUrl,
            checkedAt: src.checkedAt,
            source: src,
          },
        ],
        bestStatus: 'unverified',
        bestMinPrice: null,
        bestPriceOfferId: null,
        meetsPartySize: null,
        hasConflict: false,
      });
      return;
    }

    const src = makeSource(
      cfg.providerId,
      cfg.providerLabel,
      cfg.providerFull,
      'seat_map',
      ['open seat count', 'live seat map', 'list price'],
      cfg.bookingUrl,
      cfg.checkedSecAgo,
      nowMs,
      { priceBasis: 'face_value' },
    );

    const grid = buildDemoSeatMap({
      id: `map-${cfg.id}`,
      rows: cfg.rows ?? 8,
      cols: cfg.cols ?? 13,
      pattern: cfg.pattern ?? 'plenty',
      basePrice: cfg.basePrice,
      source: src,
      screenLabel: cfg.formatTags.includes('IMAX') ? 'IMAX SCREEN' : cfg.formatTags.includes('70mm') ? '70MM SCREEN' : 'SCREEN',
    });
    const summary = analyzeSeatMap(grid, partySize);
    const status = statusFromSeatSummary(summary, partySize);

    raw.push({
      id: cfg.id,
      category: 'movie',
      title: cfg.title,
      subtitle: cfg.subtitle,
      rating: cfg.rating,
      runtimeMinutes: cfg.runtimeMinutes,
      formatTags: cfg.formatTags,
      venue: cfg.venue,
      startsAtLocal,
      startsAtUtc,
      dateKey: cfg.dateKey,
      metadataSource: tmdbMeta,
      offers: [
        {
          providerId: cfg.providerId,
          providerName: cfg.providerFull,
          tier: 'seat_map',
          status,
          listingCount: null,
          seatSummary: summary,
          seatMapId: grid.id,
          seatMap: grid,
          minPrice: cfg.basePrice,
          maxPrice: cfg.basePrice + 2,
          medianPrice: cfg.basePrice,
          priceBasis: 'face_value',
          currency: 'USD',
          bookingUrl: cfg.bookingUrl,
          checkedAt: src.checkedAt,
          source: src,
        },
      ],
      bestStatus: status,
      bestMinPrice: cfg.basePrice,
      bestPriceOfferId: cfg.providerId,
      meetsPartySize: summary.maxAdjacentRun >= partySize,
      hasConflict: false,
    });
  };

  // --- MOVIES: Dune: Part Three (early screenings tight on Mon-Wed, wide open Thu Dec 17) ---
  addCinemaShowing({
    id: 'dune-mon-mueller-1900',
    title: 'Dune: Part Three',
    subtitle: 'Denis Villeneuve · Sci-Fi / Adventure',
    rating: 'PG-13',
    runtimeMinutes: 166,
    venue: VENUES.alamoMueller,
    dateKey: '2026-12-14',
    timeLocal: '19:00',
    formatTags: ['Dolby Atmos', 'Early Access'],
    providerId: 'alamo',
    providerLabel: 'Alamo',
    providerFull: 'Alamo Drafthouse Cinema',
    bookingUrl: 'https://drafthouse.com/austin/theater/mueller',
    basePrice: 18.5,
    pattern: 'front_row_only',
    checkedSecAgo: 34,
  });
  addCinemaShowing({
    id: 'dune-mon-slamar-2015',
    title: 'Dune: Part Three',
    subtitle: 'Denis Villeneuve · Sci-Fi / Adventure',
    rating: 'PG-13',
    runtimeMinutes: 166,
    venue: VENUES.alamoSouthLamar,
    dateKey: '2026-12-14',
    timeLocal: '20:15',
    formatTags: ['70mm', 'Early Access'],
    providerId: 'alamo',
    providerLabel: 'Alamo',
    providerFull: 'Alamo Drafthouse Cinema',
    bookingUrl: 'https://drafthouse.com/austin/theater/south-lamar',
    basePrice: 21.0,
    pattern: 'sold_out',
    checkedSecAgo: 48,
  });
  addCinemaShowing({
    id: 'dune-tue-cinemark-1930',
    title: 'Dune: Part Three',
    subtitle: 'Denis Villeneuve · Sci-Fi / Adventure',
    rating: 'PG-13',
    runtimeMinutes: 166,
    venue: VENUES.cinemarkSouth,
    dateKey: '2026-12-15',
    timeLocal: '19:30',
    formatTags: ['Cinemark XD', 'Recliners'],
    providerId: 'cinemark',
    providerLabel: 'Cinemark',
    providerFull: 'Cinemark Theatres',
    bookingUrl: 'https://www.cinemark.com/',
    basePrice: 17.25,
    pattern: 'limited',
    checkedSecAgo: 55,
  });
  addCinemaShowing({
    id: 'dune-wed-amc-1845',
    title: 'Dune: Part Three',
    subtitle: 'Denis Villeneuve · Sci-Fi / Adventure',
    rating: 'PG-13',
    runtimeMinutes: 166,
    venue: VENUES.amcBarton,
    dateKey: '2026-12-16',
    timeLocal: '18:45',
    formatTags: ['IMAX'],
    providerId: 'movieglu',
    providerLabel: 'MovieGlu',
    providerFull: 'MovieGlu Showtimes',
    bookingUrl: 'https://www.amctheatres.com/',
    basePrice: 20.5,
    checkedSecAgo: 180,
  });
  addCinemaShowing({
    id: 'dune-thu-mueller-1615',
    title: 'Dune: Part Three',
    subtitle: 'Denis Villeneuve · Sci-Fi / Adventure',
    rating: 'PG-13',
    runtimeMinutes: 166,
    venue: VENUES.alamoMueller,
    dateKey: '2026-12-17',
    timeLocal: '16:15',
    formatTags: ['Dolby Atmos'],
    providerId: 'alamo',
    providerLabel: 'Alamo',
    providerFull: 'Alamo Drafthouse Cinema',
    bookingUrl: 'https://drafthouse.com/austin/theater/mueller',
    basePrice: 16.5,
    pattern: 'plenty',
    checkedSecAgo: 22,
  });
  addCinemaShowing({
    id: 'dune-thu-mueller-1900',
    title: 'Dune: Part Three',
    subtitle: 'Denis Villeneuve · Sci-Fi / Adventure',
    rating: 'PG-13',
    runtimeMinutes: 166,
    venue: VENUES.alamoMueller,
    dateKey: '2026-12-17',
    timeLocal: '19:00',
    formatTags: ['Dolby Atmos'],
    providerId: 'alamo',
    providerLabel: 'Alamo',
    providerFull: 'Alamo Drafthouse Cinema',
    bookingUrl: 'https://drafthouse.com/austin/theater/mueller',
    basePrice: 18.5,
    pattern: 'limited',
    checkedSecAgo: 31,
  });
  addCinemaShowing({
    id: 'dune-thu-slamar-1730',
    title: 'Dune: Part Three',
    subtitle: 'Denis Villeneuve · Sci-Fi / Adventure',
    rating: 'PG-13',
    runtimeMinutes: 166,
    venue: VENUES.alamoSouthLamar,
    dateKey: '2026-12-17',
    timeLocal: '17:30',
    formatTags: ['70mm'],
    providerId: 'alamo',
    providerLabel: 'Alamo',
    providerFull: 'Alamo Drafthouse Cinema',
    bookingUrl: 'https://drafthouse.com/austin/theater/south-lamar',
    basePrice: 20.0,
    pattern: 'plenty',
    checkedSecAgo: 29,
  });
  addCinemaShowing({
    id: 'dune-thu-amc-2000',
    title: 'Dune: Part Three',
    subtitle: 'Denis Villeneuve · Sci-Fi / Adventure',
    rating: 'PG-13',
    runtimeMinutes: 166,
    venue: VENUES.amcBarton,
    dateKey: '2026-12-17',
    timeLocal: '20:00',
    formatTags: ['Dolby Cinema', 'Recliners'],
    providerId: 'amc',
    providerLabel: 'AMC',
    providerFull: 'AMC Theatres',
    bookingUrl: 'https://www.amctheatres.com/',
    basePrice: 19.75,
    pattern: 'plenty',
    rows: 9,
    cols: 14,
    checkedSecAgo: 41,
  });

  // --- MOVIES: Marty Supreme (second film on Mon + Thu) ---
  addCinemaShowing({
    id: 'marty-mon-mueller-1830',
    title: 'Marty Supreme',
    subtitle: 'Josh Safdie · Comedy / Drama',
    rating: 'R',
    runtimeMinutes: 138,
    venue: VENUES.alamoMueller,
    dateKey: '2026-12-14',
    timeLocal: '18:30',
    formatTags: ['35mm'],
    providerId: 'alamo',
    providerLabel: 'Alamo',
    providerFull: 'Alamo Drafthouse Cinema',
    bookingUrl: 'https://drafthouse.com/austin/theater/mueller',
    basePrice: 16.0,
    pattern: 'plenty',
    checkedSecAgo: 19,
  });
  addCinemaShowing({
    id: 'marty-thu-cinemark-1915',
    title: 'Marty Supreme',
    subtitle: 'Josh Safdie · Comedy / Drama',
    rating: 'R',
    runtimeMinutes: 138,
    venue: VENUES.cinemarkSouth,
    dateKey: '2026-12-17',
    timeLocal: '19:15',
    formatTags: ['Recliners'],
    providerId: 'cinemark',
    providerLabel: 'Cinemark',
    providerFull: 'Cinemark Theatres',
    bookingUrl: 'https://www.cinemark.com/',
    basePrice: 14.5,
    pattern: 'plenty',
    checkedSecAgo: 44,
  });

  // --- CONCERTS & LIVE THEATER (demonstrating SeatGeek + Ticketmaster deduplication & 3D hall/arena view) ---
  const sgKhru = makeSource(
    'seatgeek',
    'SeatGeek',
    'SeatGeek',
    'listing_inventory',
    ['live listing count', 'all-in lowest & median price'],
    'https://seatgeek.com/',
    65,
    nowMs,
    { priceBasis: 'all_in', attributionText: 'Powered by SeatGeek' },
  );
  const tmKhru = makeSource(
    'ticketmaster',
    'Ticketmaster',
    'Ticketmaster',
    'status_only',
    ['primary sale status', 'face-value price range', 'venue seat map'],
    'https://www.ticketmaster.com/',
    210,
    nowMs,
    { priceBasis: 'face_value' },
  );

  // Two separate provider items for Khruangbin -> dedupeOccurrences merges them into one row!
  const khruGrid = buildDemoSeatMap({
    id: 'map-khruangbin-arena',
    rows: 8,
    cols: 14,
    pattern: 'plenty',
    basePrice: 74,
    source: sgKhru,
    screenLabel: 'STAGE · MOODY CENTER',
  });
  khruGrid.venueTemplate = 'arena';
  const khruSummary = analyzeSeatMap(khruGrid, partySize);

  raw.push({
    id: 'sg-khruangbin-fri',
    category: 'concert',
    title: 'Khruangbin',
    subtitle: 'A La Sala Winter Run · Indie / Psychedelic Soul',
    formatTags: ['Seated', 'Floor GA'],
    venue: VENUES.moodyCenter,
    startsAtLocal: '2026-12-18T20:00:00',
    startsAtUtc: '2026-12-18T20:00:00-06:00',
    dateKey: '2026-12-18',
    metadataSource: sgKhru,
    offers: [
      {
        providerId: 'seatgeek',
        providerName: 'SeatGeek',
        tier: 'listing_inventory',
        status: statusFromListings(142),
        listingCount: 142,
        seatSummary: khruSummary,
        seatMapId: khruGrid.id,
        seatMap: khruGrid,
        minPrice: 74,
        maxPrice: 310,
        medianPrice: 128,
        priceBasis: 'all_in',
        currency: 'USD',
        bookingUrl: 'https://seatgeek.com/',
        checkedAt: sgKhru.checkedAt,
        source: sgKhru,
      },
    ],
    bestStatus: 'plenty',
    bestMinPrice: 74,
    bestPriceOfferId: 'seatgeek',
    meetsPartySize: true,
    hasConflict: false,
  });
  raw.push({
    id: 'tm-khruangbin-fri',
    category: 'concert',
    title: 'Khruangbin Tour 2026',
    subtitle: 'Moody Center Live',
    formatTags: ['Reserved Seating'],
    venue: VENUES.moodyCenter,
    startsAtLocal: '2026-12-18T20:00:00',
    startsAtUtc: '2026-12-18T20:00:00-06:00',
    dateKey: '2026-12-18',
    metadataSource: tmKhru,
    offers: [
      {
        providerId: 'ticketmaster',
        providerName: 'Ticketmaster',
        tier: 'status_only',
        status: 'unverified',
        listingCount: null,
        seatSummary: null,
        minPrice: 59,
        maxPrice: 149,
        medianPrice: null,
        priceBasis: 'face_value',
        currency: 'USD',
        bookingUrl: 'https://www.ticketmaster.com/',
        checkedAt: tmKhru.checkedAt,
        source: tmKhru,
      },
    ],
    bestStatus: 'unverified',
    bestMinPrice: 59,
    bestPriceOfferId: 'ticketmaster',
    meetsPartySize: null,
    hasConflict: false,
  });

  // Concert 2: Sierra Ferrell at ACL Live (limited listings + Hall seat map)
  const sgSierra = makeSource(
    'seatgeek',
    'SeatGeek',
    'SeatGeek',
    'listing_inventory',
    ['live listing count', 'all-in lowest price'],
    'https://seatgeek.com/',
    42,
    nowMs,
    { priceBasis: 'all_in', attributionText: 'Powered by SeatGeek' },
  );
  const sierraGrid = buildDemoSeatMap({
    id: 'map-sierra-hall',
    rows: 7,
    cols: 12,
    pattern: 'limited',
    basePrice: 68,
    source: sgSierra,
    screenLabel: 'STAGE · ACL LIVE',
  });
  sierraGrid.venueTemplate = 'hall';
  const sierraSummary = analyzeSeatMap(sierraGrid, partySize);

  raw.push({
    id: 'sg-sierra-thu',
    category: 'concert',
    title: 'Sierra Ferrell',
    subtitle: 'Trail of Flowers Encore · Americana',
    formatTags: ['Orchestra', 'Mezzanine', 'Balcony'],
    venue: VENUES.aclLive,
    startsAtLocal: '2026-12-17T20:00:00',
    startsAtUtc: '2026-12-17T20:00:00-06:00',
    dateKey: '2026-12-17',
    metadataSource: sgSierra,
    offers: [
      {
        providerId: 'seatgeek',
        providerName: 'SeatGeek',
        tier: 'listing_inventory',
        status: statusFromListings(24),
        listingCount: 24,
        seatSummary: sierraSummary,
        seatMapId: sierraGrid.id,
        seatMap: sierraGrid,
        minPrice: 68,
        maxPrice: 195,
        medianPrice: 104,
        priceBasis: 'all_in',
        currency: 'USD',
        bookingUrl: 'https://seatgeek.com/',
        checkedAt: sgSierra.checkedAt,
        source: sgSierra,
      },
    ],
    bestStatus: 'limited',
    bestMinPrice: 68,
    bestPriceOfferId: 'seatgeek',
    meetsPartySize: true,
    hasConflict: false,
  });

  // Live Theater: Austin Symphony Holiday Pops at Paramount (Tier-1 seat map style)
  const tmParamount = makeSource(
    'ticketmaster',
    'Ticketmaster',
    'Ticketmaster',
    'seat_map',
    ['open seats by section', 'face-value price'],
    'https://www.austintheatre.org/',
    51,
    nowMs,
    { priceBasis: 'face_value' },
  );
  const paraGrid = buildDemoSeatMap({
    id: 'map-paramount-pops',
    rows: 7,
    cols: 12,
    pattern: 'plenty',
    basePrice: 54,
    source: tmParamount,
    screenLabel: 'STAGE',
  });
  paraGrid.venueTemplate = 'hall';
  const paraSummary = analyzeSeatMap(paraGrid, partySize);
  raw.push({
    id: 'tm-paramount-pops-fri',
    category: 'live_theater',
    title: 'Austin Symphony Holiday Pops',
    subtitle: 'Live Orchestra · The Paramount Theatre',
    formatTags: ['Orchestra', 'Balcony'],
    venue: VENUES.paramount,
    startsAtLocal: '2026-12-18T19:30:00',
    startsAtUtc: '2026-12-18T19:30:00-06:00',
    dateKey: '2026-12-18',
    metadataSource: tmParamount,
    offers: [
      {
        providerId: 'ticketmaster',
        providerName: 'Ticketmaster',
        tier: 'seat_map',
        status: statusFromSeatSummary(paraSummary, partySize),
        listingCount: null,
        seatSummary: paraSummary,
        seatMapId: paraGrid.id,
        seatMap: paraGrid,
        minPrice: 54,
        maxPrice: 112,
        medianPrice: 78,
        priceBasis: 'face_value',
        currency: 'USD',
        bookingUrl: 'https://www.austintheatre.org/',
        checkedAt: tmParamount.checkedAt,
        source: tmParamount,
      },
    ],
    bestStatus: statusFromSeatSummary(paraSummary, partySize),
    bestMinPrice: 54,
    bestPriceOfferId: 'ticketmaster',
    meetsPartySize: paraSummary.maxAdjacentRun >= partySize,
    hasConflict: false,
  });

  // --- SPORTS: NBA Basketball Arena (StubHub + SeatGeek) & NFL Football Stadium ---
  const stubHubSpurs = makeSource(
    'stubhub',
    'StubHub',
    'StubHub',
    'listing_inventory',
    ['section price map', 'all-in listing count', 'live bowl preview'],
    'https://www.stubhub.com/',
    42,
    nowMs,
    { priceBasis: 'all_in', attributionText: 'Listings snapshot · StubHub' },
  );
  const sgSpurs = makeSource(
    'seatgeek',
    'SeatGeek',
    'SeatGeek',
    'listing_inventory',
    ['live listing count', 'all-in lowest & median price'],
    'https://seatgeek.com/',
    58,
    nowMs,
    { priceBasis: 'all_in', attributionText: 'Powered by SeatGeek' },
  );
  raw.push({
    id: 'spurs-hawks-arena',
    category: 'sports',
    title: 'Atlanta Hawks at San Antonio Spurs',
    subtitle: 'NBA Regular Season · 360° Arena Bowl',
    formatTags: ['NBA', '360° 3D Bowl'],
    venue: VENUES.caprockArena,
    startsAtLocal: '2026-12-14T18:00:00',
    startsAtUtc: '2026-12-15T00:00:00Z',
    dateKey: '2026-12-14',
    metadataSource: stubHubSpurs,
    offers: [
      {
        providerId: 'stubhub',
        providerName: 'StubHub',
        tier: 'listing_inventory',
        status: 'limited',
        listingCount: 142,
        seatSummary: null,
        minPrice: 166,
        maxPrice: 720,
        medianPrice: 258,
        priceBasis: 'all_in',
        currency: 'USD',
        bookingUrl: 'https://www.stubhub.com/',
        checkedAt: stubHubSpurs.checkedAt,
        source: stubHubSpurs,
      },
      {
        providerId: 'seatgeek',
        providerName: 'SeatGeek',
        tier: 'listing_inventory',
        status: 'plenty',
        listingCount: 118,
        seatSummary: null,
        minPrice: 172,
        maxPrice: 745,
        medianPrice: 264,
        priceBasis: 'all_in',
        currency: 'USD',
        bookingUrl: 'https://seatgeek.com/',
        checkedAt: sgSpurs.checkedAt,
        source: sgSpurs,
      },
    ],
    bestStatus: 'plenty',
    bestMinPrice: 166,
    bestPriceOfferId: 'stubhub',
    meetsPartySize: true,
    hasConflict: false,
  });

  const sgFootball = makeSource(
    'seatgeek',
    'SeatGeek',
    'SeatGeek',
    'listing_inventory',
    ['live listing count', 'all-in lowest & median price'],
    'https://seatgeek.com/',
    36,
    nowMs,
    { priceBasis: 'all_in', attributionText: 'Powered by SeatGeek' },
  );
  raw.push({
    id: 'stallions-mariners-stadium',
    category: 'sports',
    title: 'Stallions vs. Mariners',
    subtitle: 'Pro Football · Open-Air Stadium Bowl',
    formatTags: ['Pro Football', '360° 3D Bowl'],
    venue: VENUES.pecanStadium,
    startsAtLocal: '2026-12-17T13:00:00',
    startsAtUtc: '2026-12-17T19:00:00Z',
    dateKey: '2026-12-17',
    metadataSource: sgFootball,
    offers: [
      {
        providerId: 'seatgeek',
        providerName: 'SeatGeek',
        tier: 'listing_inventory',
        status: 'plenty',
        listingCount: 280,
        seatSummary: null,
        minPrice: 65,
        maxPrice: 240,
        medianPrice: 125,
        priceBasis: 'all_in',
        currency: 'USD',
        bookingUrl: 'https://seatgeek.com/',
        checkedAt: sgFootball.checkedAt,
        source: sgFootball,
      },
    ],
    bestStatus: 'plenty',
    bestMinPrice: 65,
    bestPriceOfferId: 'seatgeek',
    meetsPartySize: true,
    hasConflict: false,
  });

  const includeTransport = category === 'all' || category === 'flight' || category === 'train';
  const transport = includeTransport ? buildTransportDemoData({ postalCode, radiusMiles, category, partySize }, nowMs) : null;
  if (transport) raw.push(...transport.occurrences);

  const merged = dedupeOccurrences(raw, partySize).filter((o) => {
    if (category !== 'all' && o.category !== category) return false;
    if (o.category !== 'flight' && o.category !== 'train' && o.venue.distanceMiles > radiusMiles) return false;
    return true;
  });

  const checkedAt = new Date(nowMs).toISOString();
  const providers: ProviderHealth[] = [
    { providerId: 'alamo', label: 'Alamo', fullName: 'Alamo Drafthouse Cinema', state: 'demo', transport: 'demo', checkedAt, message: 'Demo snapshot (connect live API for real-time Austin seat maps)' },
    { providerId: 'amc', label: 'AMC', fullName: 'AMC Theatres', state: 'demo', transport: 'demo', checkedAt, message: 'Demo snapshot (set AMC_VENDOR_KEY for live Seating v3)' },
    { providerId: 'cinemark', label: 'Cinemark', fullName: 'Cinemark Theatres', state: 'demo', transport: 'demo', checkedAt, message: 'Demo snapshot' },
    { providerId: 'seatgeek', label: 'SeatGeek', fullName: 'SeatGeek', state: 'demo', transport: 'demo', checkedAt, message: 'Demo snapshot (set SEATGEEK_CLIENT_ID for live listings)' },
    { providerId: 'ticketmaster', label: 'Ticketmaster', fullName: 'Ticketmaster', state: 'demo', transport: 'demo', checkedAt, message: 'Demo snapshot (set TICKETMASTER_API_KEY for live discovery)' },
    ...(transport?.providers ?? []),
    { providerId: 'gemini_search', label: 'Google Search', fullName: 'Google Search (Gemini Grounded)', state: 'unconfigured', transport: 'search_grounding', checkedAt, message: 'Set GEMINI_API_KEY to fill missing theaters & showtimes via Google Search grounding' },
  ];

  return {
    query: { postalCode, radiusMiles, category, partySize },
    mode: 'demo',
    generatedAt: checkedAt,
    providers,
    days: rollupByDay(merged),
    occurrences: merged,
  };
}
