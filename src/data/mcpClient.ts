import { buildDemoSeatMap } from '../../shared/demoData';
import type {
  AggregatedOccurrence,
  AvailabilityStatus,
  Category,
  ProviderId,
  SeatMapGrid,
  SeatQualitySummary,
  VenueTemplate,
} from '../../shared/schema';
import { analyzeSeatMap, statusFromSeatSummary } from '../../shared/scoring';
import {
  buildAircraftSeatMap,
  buildTrainSeatMap,
  type AircraftModelCode,
  type TrainModelCode,
} from '../../shared/transportData';

export const MCP_URL_STORAGE_KEY = 'bucketseat.mcp.bridgeUrl.v1';
export const MCP_TOKEN_STORAGE_KEY = 'bucketseat.mcp.token.v1';

export interface McpSectionOfferSummary {
  section: string;
  level: string;
  minPrice: number;
  sightlineScore: number;
  bestRow: number;
  availableCount: number;
  badge?: 'Amazing' | 'Best Value' | 'Low' | null;
}

export interface McpBudgetSnapshot {
  role: string;
  callsUsed: number;
  callsLimit: number;
  estimatedCostUsd: number;
  budgetLimitUsd: number;
}

export interface McpInspectResponse {
  outcome: 'ok' | 'cached' | 'captcha_blocked' | 'session_required' | 'degraded' | 'denied';
  providerId?: Exclude<ProviderId, 'tmdb' | 'bucketseat_estimate'>;
  providerName?: string;
  transport?: 'mcp' | 'api' | 'playwright_session' | 'chrome_cdp' | 'demo';
  title?: string;
  venueName?: string;
  bookingUrl?: string;
  status?: AvailabilityStatus;
  seatMap?: SeatMapGrid;
  seatSummary?: SeatQualitySummary;
  checkedAt?: string;
  message?: string;
  budget?: McpBudgetSnapshot;
}

export interface McpTransportCabinSpec {
  outcome: 'ok' | 'cached' | 'captcha_blocked' | 'session_required' | 'degraded' | 'denied';
  vehicleType: 'aircraft' | 'train';
  carrierCode: string;
  carrierName: string;
  tripNumber: string;
  routeLabel: string;
  modelCode: string;
  modelName: string;
  departureDate?: string | null;
  seatMap?: SeatMapGrid | null;
  seatSummary?: SeatQualitySummary | null;
  bookingUrl: string;
  checkedAt?: string;
  fromCache?: boolean;
  message?: string | null;
  budget?: McpBudgetSnapshot | null;
}

export interface McpResolvedTarget {
  outcome: 'ok' | 'cached' | 'captcha_blocked' | 'session_required' | 'degraded' | 'denied';
  inputKind: 'ticketing_url' | 'flight_number' | 'train_number' | 'demo_uri' | 'search_query' | 'unsupported';
  rawInput: string;
  category?: Category | null;
  venueTemplate?: VenueTemplate | null;
  providerId: Exclude<ProviderId, 'tmdb' | 'bucketseat_estimate'>;
  providerName: string;
  transport: 'mcp' | 'api' | 'playwright_session' | 'chrome_cdp' | 'demo';
  title: string;
  venueName: string;
  bookingUrl?: string | null;
  eventId?: string | null;
  requestedSections?: string[];
  requestedRows?: string[];
  requestedQuantity?: number | null;
  resolvedSection?: string | null;
  carrierCode?: string | null;
  tripNumber?: string | null;
  status?: AvailabilityStatus;
  seatMap?: SeatMapGrid | null;
  seatSummary?: SeatQualitySummary | null;
  sectionSummaries?: McpSectionOfferSummary[];
  checkedAt?: string;
  fromCache?: boolean;
  message?: string | null;
  budget?: McpBudgetSnapshot | null;
}

export interface McpPublicEventSummary {
  id: string;
  category: Category;
  title: string;
  subtitle?: string | null;
  venueName: string;
  venueTemplate: VenueTemplate;
  city: string;
  state: string;
  postalCode: string;
  startsAtLocal: string;
  dateKey: string;
  providerId: Exclude<ProviderId, 'tmdb' | 'bucketseat_estimate'>;
  providerName: string;
  status: AvailabilityStatus;
  minPrice?: number | null;
  maxPrice?: number | null;
  priceBasis?: 'all_in' | 'face_value' | 'unknown';
  bookingUrl: string;
  formatTags?: string[];
  sectionSummaries?: McpSectionOfferSummary[];
}

export interface McpPublicEventSearchResult {
  outcome: 'ok' | 'cached' | 'captcha_blocked' | 'session_required' | 'degraded' | 'denied';
  query: string;
  category: 'all' | Category;
  postalCode: string;
  date?: string | null;
  total: number;
  events: McpPublicEventSummary[];
  checkedAt?: string;
  fromCache?: boolean;
  message?: string | null;
  budget?: McpBudgetSnapshot | null;
}

export type OmniboxIntentKind =
  | 'ticketing_url'
  | 'flight_number'
  | 'train_number'
  | 'demo_uri'
  | 'f1_excluded'
  | 'search_query';

export interface OmniboxIntent {
  kind: OmniboxIntentKind;
  rawInput: string;
  label: string;
  ctaLabel: string;
  carrierCode?: string;
  tripNumber?: string;
  section?: string | null;
  quantity?: number | null;
}

export interface OmniboxResolveResult {
  ok: boolean;
  severity: 'success' | 'info' | 'warning' | 'error';
  message?: string;
  bookingUrl?: string;
  occurrence?: AggregatedOccurrence;
  matchedOccurrenceId?: string;
  initialSection?: string | null;
  viaBridge?: boolean;
}

export const F1_EXCLUDED_MESSAGE =
  'Formula 1 grandstands are excluded in BucketSeat because each Grand Prix builds unique temporary seating per circuit. Try NBA, NFL, Concert, Live Theater, Cinema, Flight, or Train.';

const F1_PATTERNS = [
  /formula[\s\-_]+1\b/i,
  /\bf1[\s\-_]+(?:grand[\s\-_]+prix|gp|tickets?|grandstands?|race|austin|miami|vegas|las[\s\-_]+vegas|monaco|silverstone|cota|suzuka|monza)\b/i,
  /\b(?:austin|miami|las[\s\-_]+vegas|monaco|silverstone)[\s\-_]+f1\b/i,
  /grand[\s\-_]+prix[\s\-_]+tickets?\b/i,
];

const FLIGHT_RE = /^\s*(?:flight\s+)?(DL|UA|B6|BA|AA|WN|AS|LH|F9|NK|AC)\s*[-#]?\s*(\d{1,4})\s*$/i;
const TRAIN_RE = /^\s*(?:amtrak\s+)?(acela|ne\s+regional|northeast\s+regional|regional|texas\s+eagle|superliner|amtrak)\s*#?\s*(\d{1,4})\s*$/i;

const KNOWN_SECTION_IDS: Record<string, string> = {
  '149077': '207',
  '149078': '208',
  '149075': '205',
  '149072': '202',
  '149105': '105',
  '149108': '108',
};

const AIRLINE_INFO: Record<string, string> = {
  DL: 'Delta Air Lines',
  UA: 'United Airlines',
  B6: 'JetBlue',
  BA: 'British Airways',
  AA: 'American Airlines',
  WN: 'Southwest Airlines',
  AS: 'Alaska Airlines',
  LH: 'Lufthansa',
  F9: 'Frontier Airlines',
  NK: 'Spirit Airlines',
  AC: 'Air Canada',
};

const FLIGHT_LOOKUP: Record<string, { operator: string; modelCode: AircraftModelCode; route: string; price: number }> = {
  DL402: { operator: 'Delta Air Lines', modelCode: 'B737-MAX8', route: 'ATL → AUS', price: 198 },
  UA1182: { operator: 'United Airlines', modelCode: 'A321neo', route: 'DEN → IAD', price: 214 },
  UA1422: { operator: 'United Airlines', modelCode: 'B737-MAX8', route: 'AUS → DEN', price: 154 },
  B6418: { operator: 'JetBlue', modelCode: 'A321neo', route: 'AUS → JFK', price: 189 },
  BA190: { operator: 'British Airways', modelCode: 'B787-9', route: 'AUS → LHR', price: 642 },
  AA100: { operator: 'American Airlines', modelCode: 'B787-9', route: 'JFK → LHR', price: 685 },
  AA3510: { operator: 'American Eagle', modelCode: 'E175', route: 'AUS → ORD', price: 172 },
  WN412: { operator: 'Southwest Airlines', modelCode: 'B737-MAX8', route: 'AUS → DAL', price: 118 },
  AS720: { operator: 'Alaska Airlines', modelCode: 'B737-MAX8', route: 'SEA → AUS', price: 176 },
  LH401: { operator: 'Lufthansa', modelCode: 'B787-9', route: 'JFK → FRA', price: 712 },
};

const TRAIN_LOOKUP: Record<string, { name: string; modelCode: TrainModelCode; route: string; price: number; quietCar: boolean }> = {
  '2154': { name: 'Amtrak Acela', modelCode: 'ACELA', route: 'WAS → NYP', price: 129, quietCar: true },
  '2150': { name: 'Amtrak Acela', modelCode: 'ACELA', route: 'WAS → BOS', price: 142, quietCar: true },
  '172': { name: 'Amtrak Northeast Regional', modelCode: 'REGIONAL', route: 'WAS → BOS', price: 76, quietCar: false },
  '174': { name: 'Amtrak Northeast Regional', modelCode: 'REGIONAL', route: 'WAS → BOS', price: 78, quietCar: false },
  '22': { name: 'Amtrak Texas Eagle', modelCode: 'SUPERLINER', route: 'AUS → CHI', price: 112, quietCar: false },
  '21': { name: 'Amtrak Texas Eagle', modelCode: 'SUPERLINER', route: 'CHI → AUS', price: 112, quietCar: false },
};

export function isF1ExcludedInput(raw: string): boolean {
  return F1_PATTERNS.some((re) => re.test(raw));
}

function resolveSectionFromUrl(urlStr: string): { section: string | null; quantity: number | null } {
  try {
    const parsed = new URL(urlStr);
    const rawSec = parsed.searchParams.get('sections') || parsed.searchParams.get('section') || parsed.searchParams.get('sec') || '';
    const firstToken = rawSec.split(',').map((s) => s.trim()).filter(Boolean)[0] || '';
    const rawQty = parsed.searchParams.get('quantity') || parsed.searchParams.get('qty');
    const q = rawQty ? Number(rawQty) : NaN;
    const quantity = Number.isInteger(q) && q >= 1 && q <= 20 ? q : null;
    if (!firstToken) return { section: null, quantity };
    if (KNOWN_SECTION_IDS[firstToken]) return { section: KNOWN_SECTION_IDS[firstToken], quantity };
    if (/^\d{5,}$/.test(firstToken)) return { section: '207', quantity };
    return { section: firstToken, quantity };
  } catch {
    return { section: null, quantity: null };
  }
}

export function detectOmniboxIntent(rawInput: string): OmniboxIntent {
  const clean = rawInput.trim();
  if (!clean) {
    return { kind: 'search_query', rawInput: '', label: '', ctaLabel: 'Search' };
  }
  if (isF1ExcludedInput(clean)) {
    return {
      kind: 'f1_excluded',
      rawInput: clean,
      label: 'F1 grandstands excluded (temporary per-race configs)',
      ctaLabel: 'Why?',
    };
  }
  if (clean.startsWith('demo://')) {
    return {
      kind: 'demo_uri',
      rawInput: clean,
      label: `Demo fixture · ${clean}`,
      ctaLabel: 'Open 3D Preview',
    };
  }
  const trainMatch = clean.match(TRAIN_RE);
  if (trainMatch) {
    const svc = trainMatch[1].replace(/\s+/g, ' ').trim();
    const num = String(parseInt(trainMatch[2], 10));
    return {
      kind: 'train_number',
      rawInput: clean,
      carrierCode: /acela/i.test(svc) ? 'ACELA' : 'AMTK',
      tripNumber: num,
      label: `Railcar preview · ${svc.replace(/\b\w/g, (c) => c.toUpperCase())} #${num}`,
      ctaLabel: 'Open Train 3D',
    };
  }
  const flightMatch = clean.match(FLIGHT_RE);
  if (flightMatch) {
    const code = flightMatch[1].toUpperCase();
    const num = String(parseInt(flightMatch[2], 10));
    return {
      kind: 'flight_number',
      rawInput: clean,
      carrierCode: code,
      tripNumber: num,
      label: `Flight cabin preview · ${code} ${num}`,
      ctaLabel: 'Open Cabin 3D',
    };
  }
  if (/^https?:\/\//i.test(clean)) {
    const { section, quantity } = resolveSectionFromUrl(clean);
    const labelParts = ['Ticket URL detected'];
    if (section) labelParts.push(`Sec ${section}`);
    if (quantity) labelParts.push(`${quantity} seats`);
    return {
      kind: 'ticketing_url',
      rawInput: clean,
      section,
      quantity,
      label: labelParts.join(' · '),
      ctaLabel: section ? `Open Sec ${section} in 3D` : 'Open in 3D',
    };
  }
  return { kind: 'search_query', rawInput: clean, label: '', ctaLabel: 'Search' };
}

function buildOccurrenceFromTarget(target: McpResolvedTarget, partySize: number): AggregatedOccurrence | null {
  if (!target.seatMap) return null;
  const seatMap = target.seatMap;
  const summary = target.seatSummary ?? analyzeSeatMap(seatMap, partySize);
  const status = target.status ?? statusFromSeatSummary(summary, partySize);
  const nowIso = target.checkedAt ?? new Date().toISOString();
  const category: Category =
    target.category ??
    (seatMap.venueTemplate === 'aircraft'
      ? 'flight'
      : seatMap.venueTemplate === 'train'
        ? 'train'
        : seatMap.venueTemplate === 'stadium'
          ? 'sports'
          : seatMap.venueTemplate === 'arena'
            ? 'concert'
            : seatMap.venueTemplate === 'hall'
              ? 'live_theater'
              : 'movie');

  const openPrices = seatMap.cells
    .filter((c) => c.state === 'open' && typeof c.price === 'number')
    .map((c) => c.price as number);
  const minPrice = openPrices.length ? Math.min(...openPrices) : null;
  const maxPrice = openPrices.length ? Math.max(...openPrices) : null;

  return {
    id: `mcp-${category}-${target.providerId}-${target.tripNumber || target.eventId || Date.now()}`,
    category,
    title: target.title,
    subtitle: seatMap.transportMeta ? `${seatMap.transportMeta.modelName} · Resolved via BucketSeat MCP` : `${target.providerName} · Read-only preview`,
    formatTags: seatMap.transportMeta
      ? [seatMap.transportMeta.modelCode, seatMap.transportMeta.quietCar ? 'Quiet Car' : 'Live MCP']
      : [target.transport === 'chrome_cdp' ? 'Chrome CDP' : target.transport === 'demo' ? 'MCP Demo' : 'Live MCP'],
    venue: {
      id: `mcp-venue-${target.providerId}-${target.venueTemplate || seatMap.venueTemplate}`,
      name: target.venueName || target.providerName,
      chain: target.providerName,
      address: seatMap.transportMeta?.routeLabel || 'Read-only live lookup',
      city: 'Austin',
      state: 'TX',
      postalCode: '78724',
      lat: 30.2672,
      lng: -97.7431,
      distanceMiles: 0,
      venueTemplate: seatMap.venueTemplate,
    },
    startsAtLocal: nowIso,
    startsAtUtc: nowIso,
    dateKey: nowIso.slice(0, 10),
    metadataSource: seatMap.source,
    offers: [
      {
        providerId: target.providerId,
        providerName: target.providerName,
        tier: 'seat_map',
        status,
        listingCount: summary.openSeats,
        seatSummary: summary,
        seatMapId: seatMap.id,
        seatMap,
        minPrice,
        maxPrice,
        medianPrice: minPrice,
        priceBasis: seatMap.source.priceBasis ?? 'unknown',
        currency: 'USD',
        bookingUrl: target.bookingUrl || seatMap.source.sourceUrl || 'https://github.com/gilbertanderson/bucketseat-mcp',
        checkedAt: nowIso,
        source: seatMap.source,
      },
    ],
    bestStatus: status,
    bestMinPrice: minPrice,
    bestPriceOfferId: target.providerId,
    meetsPartySize: summary.maxAdjacentRun >= partySize,
    hasConflict: false,
  };
}

function buildLocalFlightOccurrence(carrierCode: string, tripNumber: string, partySize: number): AggregatedOccurrence {
  const key = `${carrierCode}${tripNumber}`;
  const hit = FLIGHT_LOOKUP[key];
  const operator = hit?.operator ?? AIRLINE_INFO[carrierCode] ?? carrierCode;
  const num = Number(tripNumber) || 0;
  const modelCode: AircraftModelCode =
    hit?.modelCode ??
    (carrierCode === 'BA' || carrierCode === 'LH'
      ? 'B787-9'
      : num >= 3000
        ? 'E175'
        : carrierCode === 'B6' || num % 3 === 0
          ? 'A321neo'
          : 'B737-MAX8');
  const route = hit?.route ?? `${carrierCode} Scheduled Route`;
  const basePrice = hit?.price ?? (modelCode === 'B787-9' ? 620 : modelCode === 'A321neo' ? 185 : modelCode === 'E175' ? 168 : 179);
  const nowIso = new Date().toISOString();
  const source = {
    providerId: 'duffel' as const,
    label: 'Duffel',
    fullName: 'Duffel Air Seat Maps (Local Fallback)',
    supplied: ['aircraft cabin map', 'seat pitch', 'window alignment', 'wing/exit rows'],
    tier: 'seat_map' as const,
    checkedAt: nowIso,
    fromCache: false,
    sourceUrl: 'https://duffel.com/docs/api/seat-maps',
    priceBasis: 'all_in' as const,
    transport: 'demo' as const,
  };
  const grid = buildAircraftSeatMap({
    id: `omni-flt-${carrierCode.toLowerCase()}-${tripNumber}`,
    modelCode,
    operator,
    routeLabel: route,
    basePrice,
    source,
  });
  const summary = analyzeSeatMap(grid, partySize);
  const status = statusFromSeatSummary(summary, partySize);
  return {
    id: `omni-flt-${carrierCode.toLowerCase()}-${tripNumber}`,
    category: 'flight',
    title: `${route} · ${operator} ${carrierCode} ${tripNumber}`,
    subtitle: `${grid.transportMeta?.modelName} · Cabin seat preview`,
    formatTags: [modelCode, 'Nonstop'],
    venue: {
      id: `omni-air-${carrierCode.toLowerCase()}-${tripNumber}`,
      name: `${operator} · ${grid.transportMeta?.modelName || modelCode}`,
      chain: operator,
      address: route,
      city: 'Austin',
      state: 'TX',
      postalCode: '78724',
      lat: 30.1975,
      lng: -97.6664,
      distanceMiles: 0,
      venueTemplate: 'aircraft',
    },
    startsAtLocal: nowIso,
    startsAtUtc: nowIso,
    dateKey: nowIso.slice(0, 10),
    metadataSource: source,
    offers: [
      {
        providerId: 'duffel',
        providerName: source.fullName,
        tier: 'seat_map',
        status,
        listingCount: summary.openSeats,
        seatSummary: summary,
        seatMapId: grid.id,
        seatMap: grid,
        minPrice: basePrice,
        maxPrice: Math.round(basePrice * (modelCode === 'B787-9' ? 3.2 : 2.1)),
        medianPrice: Math.round(basePrice * 1.25),
        priceBasis: 'all_in',
        currency: 'USD',
        bookingUrl: source.sourceUrl,
        checkedAt: nowIso,
        source,
      },
    ],
    bestStatus: status,
    bestMinPrice: basePrice,
    bestPriceOfferId: 'duffel',
    meetsPartySize: summary.maxAdjacentRun >= partySize,
    hasConflict: false,
  };
}

function buildLocalTrainOccurrence(carrierCode: string, tripNumber: string, partySize: number): AggregatedOccurrence {
  const hit = TRAIN_LOOKUP[tripNumber];
  const modelCode: TrainModelCode = hit?.modelCode ?? (carrierCode === 'ACELA' ? 'ACELA' : 'REGIONAL');
  const name = hit?.name ?? (modelCode === 'ACELA' ? 'Amtrak Acela' : 'Amtrak Northeast Regional');
  const route = hit?.route ?? (modelCode === 'ACELA' ? 'WAS → NYP' : 'WAS → BOS');
  const basePrice = hit?.price ?? (modelCode === 'ACELA' ? 129 : 78);
  const quietCar = hit?.quietCar ?? modelCode === 'ACELA';
  const nowIso = new Date().toISOString();
  const source = {
    providerId: 'amtrak_gtfs' as const,
    label: 'Amtrak GTFS',
    fullName: 'Amtrak Public Schedule GTFS (Local Fallback)',
    supplied: ['railcar seat map', 'facing direction', '4-top tables'],
    tier: 'seat_map' as const,
    checkedAt: nowIso,
    fromCache: false,
    sourceUrl: 'https://mobilitydatabase.org/feeds/gtfs/mdb-11',
    priceBasis: 'unknown' as const,
    transport: 'demo' as const,
  };
  const grid = buildTrainSeatMap({
    id: `omni-trn-${modelCode.toLowerCase()}-${tripNumber}`,
    modelCode,
    operator: 'Amtrak',
    routeLabel: route,
    basePrice,
    quietCar,
    source,
  });
  const summary = analyzeSeatMap(grid, partySize);
  const status = statusFromSeatSummary(summary, partySize);
  return {
    id: `omni-trn-${modelCode.toLowerCase()}-${tripNumber}`,
    category: 'train',
    title: `${route} · ${name} #${tripNumber}`,
    subtitle: `${grid.transportMeta?.modelName} · Facing & table preview`,
    formatTags: quietCar ? ['Quiet Car', '4-Top Tables'] : ['2-2 Coach', 'Panoramic Windows'],
    venue: {
      id: `omni-rail-${tripNumber}`,
      name: route.includes('WAS') ? 'Washington Union Station' : 'Austin Amtrak Station',
      chain: 'Amtrak',
      address: route,
      city: route.includes('WAS') ? 'Washington' : 'Austin',
      state: route.includes('WAS') ? 'DC' : 'TX',
      postalCode: route.includes('WAS') ? '20002' : '78703',
      lat: route.includes('WAS') ? 38.8977 : 30.2696,
      lng: route.includes('WAS') ? -77.0063 : -97.7571,
      distanceMiles: 0,
      venueTemplate: 'train',
    },
    startsAtLocal: nowIso,
    startsAtUtc: nowIso,
    dateKey: nowIso.slice(0, 10),
    metadataSource: source,
    offers: [
      {
        providerId: 'amtrak_gtfs',
        providerName: source.fullName,
        tier: 'seat_map',
        status,
        listingCount: summary.openSeats,
        seatSummary: summary,
        seatMapId: grid.id,
        seatMap: grid,
        minPrice: basePrice,
        maxPrice: Math.round(basePrice * 1.15),
        medianPrice: basePrice,
        priceBasis: 'unknown',
        currency: 'USD',
        bookingUrl: source.sourceUrl,
        checkedAt: nowIso,
        source,
      },
    ],
    bestStatus: status,
    bestMinPrice: basePrice,
    bestPriceOfferId: 'amtrak_gtfs',
    meetsPartySize: summary.maxAdjacentRun >= partySize,
    hasConflict: false,
  };
}

function buildLocalDemoOccurrence(cleanUrl: string, partySize: number): AggregatedOccurrence {
  const isConcert = cleanUrl.includes('concert') || cleanUrl.includes('arena');
  const nowIso = new Date().toISOString();
  const baseGrid = buildDemoSeatMap({
    id: `mcp-demo-${isConcert ? 'concert' : 'cinema'}`,
    rows: 8,
    cols: isConcert ? 12 : 13,
    pattern: 'plenty',
    basePrice: isConcert ? 95 : 18.5,
    screenLabel: isConcert ? 'STAGE' : 'DOLBY SCREEN',
    source: {
      providerId: 'demo',
      label: 'MCP Demo',
      fullName: 'BucketSeat MCP Demo Fixture',
      supplied: ['sample seat map', 'sightline score'],
      tier: 'seat_map',
      checkedAt: nowIso,
      fromCache: false,
      sourceUrl: 'https://github.com/gilbertanderson/bucketseat-mcp',
      transport: 'demo',
    },
  });
  const grid: SeatMapGrid = { ...baseGrid, venueTemplate: isConcert ? 'arena' : 'cinema' };
  const target: McpResolvedTarget = {
    outcome: 'ok',
    inputKind: 'demo_uri',
    rawInput: cleanUrl,
    category: isConcert ? 'concert' : 'movie',
    venueTemplate: isConcert ? 'arena' : 'cinema',
    providerId: 'demo',
    providerName: 'BucketSeat MCP Demo',
    transport: 'demo',
    title: isConcert ? 'Khruangbin — Live MCP Demo' : 'Dune: Part Three — Live MCP Demo',
    venueName: isConcert ? 'Moody Center ATX' : 'Alamo Drafthouse Mueller',
    bookingUrl: 'https://github.com/gilbertanderson/bucketseat-mcp',
    seatMap: grid,
    checkedAt: nowIso,
  };
  return buildOccurrenceFromTarget(target, partySize)!;
}

export async function resolveOmniboxInput(
  rawInput: string,
  opts: {
    partySize: number;
    bridgeUrl?: string;
    apiToken?: string;
    sessionMode?: 'auto' | 'cdp' | 'playwright' | 'api_only';
    existingOccurrences?: AggregatedOccurrence[];
  },
): Promise<OmniboxResolveResult> {
  const clean = rawInput.trim();
  if (!clean) return { ok: false, severity: 'info', message: 'Enter a show, ticket URL, flight code, or train number.' };

  const intent = detectOmniboxIntent(clean);
  if (intent.kind === 'f1_excluded') {
    return { ok: false, severity: 'info', message: F1_EXCLUDED_MESSAGE };
  }

  const bridgeBase = (opts.bridgeUrl || '').trim().replace(/\/$/, '');
  const partySize = Math.max(1, Math.min(8, opts.partySize || 2));

  // 1. Live reusable bucketseat-mcp FastAPI bridge (only called when explicitly configured)
  if (bridgeBase) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (opts.apiToken?.trim()) headers.Authorization = `Bearer ${opts.apiToken.trim()}`;
      const res = await fetch(`${bridgeBase}/api/mcp/resolve`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          input: clean,
          partySize,
          sessionMode: opts.sessionMode ?? 'auto',
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as McpResolvedTarget;
        if (data.outcome === 'denied' && data.inputKind === 'unsupported') {
          return { ok: false, severity: 'warning', message: data.message || 'Input not supported.' };
        }
        if (data.seatMap) {
          const occ = buildOccurrenceFromTarget(data, partySize);
          if (occ) {
            return {
              ok: true,
              severity: 'success',
              occurrence: occ,
              initialSection: data.resolvedSection ?? null,
              viaBridge: true,
              message: data.budget
                ? `Loaded via bucketseat-mcp (${data.transport}) · Budget: $${data.budget.estimatedCostUsd.toFixed(3)}/$${data.budget.budgetLimitUsd.toFixed(2)}`
                : data.message || `Loaded via bucketseat-mcp (${data.transport}).`,
            };
          }
        }
        if (data.category === 'sports' && opts.existingOccurrences?.length) {
          const isStadium = data.venueTemplate === 'stadium';
          const matched =
            opts.existingOccurrences.find(
              (o) =>
                o.category === 'sports' &&
                (isStadium ? o.venue.venueTemplate === 'stadium' : o.venue.venueTemplate === 'arena'),
            ) ?? null;
          if (matched) {
            return {
              ok: true,
              severity: data.outcome === 'captcha_blocked' ? 'warning' : 'info',
              matchedOccurrenceId: matched.id,
              initialSection: data.resolvedSection ?? (isStadium ? '108' : '207'),
              bookingUrl: data.bookingUrl ?? undefined,
              viaBridge: true,
              message:
                data.outcome === 'captcha_blocked'
                  ? `Live site blocked automated reads (CAPTCHA). Opened standardized 3D bowl at Section ${data.resolvedSection ?? '207'} — view live listings directly on ${data.providerName}.`
                  : data.message || `Opened 3D bowl at Section ${data.resolvedSection ?? '207'}.`,
            };
          }
        }
        return {
          ok: false,
          severity: data.outcome === 'captcha_blocked' ? 'warning' : 'info',
          bookingUrl: data.bookingUrl ?? undefined,
          viaBridge: true,
          message: data.message || `Resolved via bucketseat-mcp (${data.outcome}).`,
        };
      }
    } catch {
      // Fall back seamlessly to local deterministic resolver below
    }
  }

  // 2. Deterministic offline / CI fallback (0 external requests)
  if (intent.kind === 'demo_uri') {
    return {
      ok: true,
      severity: 'success',
      occurrence: buildLocalDemoOccurrence(clean, partySize),
      message: 'Loaded deterministic demo seat map (offline fallback).',
    };
  }

  if (intent.kind === 'flight_number' && intent.carrierCode && intent.tripNumber) {
    return {
      ok: true,
      severity: 'success',
      occurrence: buildLocalFlightOccurrence(intent.carrierCode, intent.tripNumber, partySize),
      message: bridgeBase
        ? `Bridge unreachable — loaded standardized ${intent.carrierCode} ${intent.tripNumber} cabin locally.`
        : `Loaded standardized ${intent.carrierCode} ${intent.tripNumber} cabin preview (read-only).`,
    };
  }

  if (intent.kind === 'train_number' && intent.carrierCode && intent.tripNumber) {
    return {
      ok: true,
      severity: 'success',
      occurrence: buildLocalTrainOccurrence(intent.carrierCode, intent.tripNumber, partySize),
      message: bridgeBase
        ? `Bridge unreachable — loaded standardized railcar #${intent.tripNumber} locally.`
        : `Loaded standardized railcar #${intent.tripNumber} preview (read-only).`,
    };
  }

  if (intent.kind === 'ticketing_url') {
    const low = clean.toLowerCase();
    const isSports = /spurs|hawks|nba|nfl|football|basketball|stadium|stallions|mariners/.test(low);
    if (isSports && opts.existingOccurrences?.length) {
      const isStadium = /nfl|football|stadium|stallions|mariners/.test(low);
      const matched =
        opts.existingOccurrences.find(
          (o) =>
            o.category === 'sports' &&
            (isStadium ? o.venue.venueTemplate === 'stadium' : o.venue.venueTemplate === 'arena'),
        ) ?? null;
      if (matched) {
        const sec = intent.section ?? (isStadium ? '108' : '207');
        return {
          ok: true,
          severity: 'info',
          matchedOccurrenceId: matched.id,
          initialSection: sec,
          bookingUrl: clean,
          message: `Parsed ticketing URL → jumping to Section ${sec} in 3D (read-only offline bowl preview). Connect bucketseat-mcp for live listing refresh.`,
        };
      }
    }
    if (/drafthouse|atomtickets|fandango|amctheatres|cinemark/.test(low)) {
      return {
        ok: true,
        severity: 'info',
        occurrence: buildLocalDemoOccurrence('demo://cinema', partySize),
        bookingUrl: clean,
        message: 'Connect bucketseat-mcp bridge for live cinema seat maps; opened sample Dolby Cinema layout.',
      };
    }
    if (/stubhub|ticketmaster|seatgeek|livenation/.test(low)) {
      return {
        ok: true,
        severity: 'info',
        occurrence: buildLocalDemoOccurrence('demo://concert', partySize),
        bookingUrl: clean,
        message: 'Connect bucketseat-mcp bridge for live event seats; opened sample arena layout.',
      };
    }
    return {
      ok: false,
      severity: 'info',
      bookingUrl: clean,
      message: 'Connect your local bucketseat-mcp bridge (Bridge Settings or ?mcp=https://...&token=...) to inspect unsupported URLs.',
    };
  }

  return { ok: false, severity: 'info', message: 'No direct jump target detected.' };
}
