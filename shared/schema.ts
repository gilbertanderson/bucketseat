/**
 * Canonical BucketSeat data contract shared between the Hono aggregation API (server/)
 * and the React frontend (src/). Every displayed availability count, price, status, or
 * seat map must carry a SourceRef.
 */

export type Category = 'movie' | 'concert' | 'live_theater' | 'sports' | 'flight' | 'train';
export type VenueTemplate = 'cinema' | 'hall' | 'arena' | 'stadium' | 'aircraft' | 'train';

export type ProviderId =
  | 'alamo'
  | 'amc'
  | 'atom'
  | 'fandango'
  | 'cinemark'
  | 'seatgeek'
  | 'ticketmaster'
  | 'stubhub'
  | 'tickets_dev'
  | 'movieglu'
  | 'duffel'
  | 'airlabs'
  | 'amtrak_gtfs'
  | 'gemini_search'
  | 'tmdb'
  | 'demo'
  | 'bucketseat_estimate';

export type SourceTier = 'seat_map' | 'listing_inventory' | 'status_only' | 'metadata' | 'derived';
export type AvailabilityTier = 'seat_map' | 'listing_inventory' | 'status_only';
export type AvailabilityStatus = 'plenty' | 'limited' | 'almost_gone' | 'sold_out' | 'unverified';
export type PriceBasis = 'all_in' | 'face_value' | 'unknown';
export type IntegrationTransport = 'mcp' | 'api' | 'playwright_session' | 'chrome_cdp' | 'search_grounding' | 'scrape' | 'demo';

export interface SourceRef {
  providerId: ProviderId;
  /** Short pill text, e.g. "Alamo", "SeatGeek". */
  label: string;
  /** Full display name, e.g. "Alamo Drafthouse Cinema". */
  fullName: string;
  /** What this source supplied, e.g. ["open seat count", "live seat map", "list price"]. */
  supplied: string[];
  tier: SourceTier;
  /** ISO timestamp of when the source was checked. */
  checkedAt: string;
  fromCache: boolean;
  /** Deep link to the exact event or showtime page on the source. */
  sourceUrl?: string;
  priceBasis?: PriceBasis;
  /** Required provider attribution, e.g. "Powered by SeatGeek". */
  attributionText?: string;
  /** Integration transport used (follows MCP -> API -> Web Scrape priority). */
  transport?: IntegrationTransport;
  /** For BucketSeat estimates and merged rollups. */
  derivedFrom?: SourceRef[];
}

export type SeatCellState = 'open' | 'taken' | 'blocked' | 'aisle';
export type SeatCellKind = 'standard' | 'premium' | 'recliner' | 'wheelchair' | 'companion';

export type SeatFeature =
  | 'window'
  | 'aisle'
  | 'middle'
  | 'exit_row'
  | 'over_wing'
  | 'bulkhead'
  | 'limited_recline'
  | 'table'
  | 'quiet_car'
  | 'near_lavatory'
  | 'near_galley'
  | 'power_outlet';

export interface TransportMeta {
  vehicleType: 'aircraft' | 'train';
  modelCode: string;
  modelName: string;
  operator: string;
  routeLabel: string;
  wingRowRange?: [number, number];
  exitRows?: number[];
  lavatoryRows?: number[];
  galleyRows?: number[];
  tableRowPairs?: Array<[number, number]>;
  quietCar?: boolean;
  columnLetters?: string[];
  cabinZones?: Array<{ label: string; startRow: number; endRow: number }>;
}

export interface SeatCell {
  /** Stable seat id, e.g. "F-7" or "14A". */
  id: string;
  rowLabel: string;
  /** 0-indexed row from front (closest to screen/stage/nose = 0). */
  rowIndex: number;
  /** 0-indexed column from left to right. */
  colIndex: number;
  seatNumber: number | null;
  state: SeatCellState;
  kind: SeatCellKind;
  price?: number;
  section?: string;
  /** Optional transport seat label, e.g. "14A", "4D". */
  seatLabel?: string;
  cabinClass?: 'first' | 'business' | 'extra_legroom' | 'economy' | 'quiet_car';
  pitchInches?: number;
  windowAlignment?: 'aligned' | 'partial' | 'wall' | 'aisle' | 'middle';
  facing?: 'forward' | 'backward';
  features?: SeatFeature[];
}

export interface SeatMapGrid {
  id: string;
  rows: number;
  cols: number;
  screenLabel: string;
  venueTemplate: VenueTemplate;
  cells: SeatCell[];
  source: SourceRef;
  transportMeta?: TransportMeta;
}

export interface SeatBlock {
  seatIds: string[];
  rowLabel: string;
  label: string;
  score: number;
  reason: string;
  isFrontRow: boolean;
  isExtremeSide: boolean;
}

export interface SeatQualitySummary {
  totalSeats: number;
  openSeats: number;
  usableOpenSeats: number;
  maxAdjacentRun: number;
  blocksAvailable: number;
  goodSeatsOpen: number;
  bestBlock: SeatBlock | null;
  onlyPoorSeatsLeft: boolean;
}

export interface ProviderOffer {
  providerId: Exclude<ProviderId, 'tmdb' | 'bucketseat_estimate'>;
  providerName: string;
  tier: AvailabilityTier;
  status: AvailabilityStatus;
  listingCount: number | null;
  seatSummary: SeatQualitySummary | null;
  seatMapId?: string;
  /** Inline seat map when already hydrated (e.g. demo mode or single-session fetch). */
  seatMap?: SeatMapGrid;
  minPrice: number | null;
  maxPrice: number | null;
  medianPrice: number | null;
  priceBasis: PriceBasis;
  currency: 'USD';
  bookingUrl: string;
  staticSeatMapUrl?: string;
  checkedAt: string;
  source: SourceRef;
}

export interface VenueInfo {
  id: string;
  name: string;
  chain?: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  lat: number;
  lng: number;
  distanceMiles: number;
  venueTemplate: VenueTemplate;
}

export interface AggregatedOccurrence {
  id: string;
  category: Category;
  title: string;
  subtitle?: string;
  rating?: string;
  runtimeMinutes?: number;
  formatTags: string[];
  venue: VenueInfo;
  /** Local ISO datetime, e.g. "2026-12-14T19:00:00". */
  startsAtLocal: string;
  startsAtUtc: string;
  /** YYYY-MM-DD local date key for flexible date strip. */
  dateKey: string;
  posterUrl?: string;
  metadataSource: SourceRef;
  offers: ProviderOffer[];
  bestStatus: AvailabilityStatus;
  bestMinPrice: number | null;
  bestPriceOfferId: string | null;
  meetsPartySize: boolean | null;
  hasConflict: boolean;
}

export interface ProviderHealth {
  providerId: ProviderId;
  label: string;
  fullName: string;
  state: 'live' | 'cached' | 'degraded' | 'unconfigured' | 'demo';
  transport: IntegrationTransport;
  checkedAt: string;
  message?: string;
}

export interface DayRollup {
  dateKey: string;
  label: string;
  totalOccurrences: number;
  availableCount: number;
  goodSeatsCount: number;
  status: AvailabilityStatus;
  sources: SourceRef[];
}

export interface SearchQuery {
  postalCode: string;
  radiusMiles: number;
  category: 'all' | Category;
  partySize: number;
  query: string;
  dateKey?: string;
  onlyAvailable: boolean;
  requireTogether: boolean;
  skipFrontRow: boolean;
  includeUnverified: boolean;
  maxPrice?: number;
  format?: string;
}

export interface SearchResponse {
  query: Pick<SearchQuery, 'postalCode' | 'radiusMiles' | 'category' | 'partySize'>;
  mode: 'live' | 'hybrid' | 'demo';
  generatedAt: string;
  providers: ProviderHealth[];
  days: DayRollup[];
  occurrences: AggregatedOccurrence[];
}

export const TIER_LABEL: Record<SourceTier, string> = {
  seat_map: 'Live seat map',
  listing_inventory: 'Live listings',
  status_only: 'Schedule and status only',
  metadata: 'Show details',
  derived: 'BucketSeat estimate',
};

export const PRICE_BASIS_LABEL: Record<PriceBasis, string> = {
  all_in: 'All-in price (fees included)',
  face_value: 'Face value, fees extra',
  unknown: 'Fees not stated by source',
};

/** "34s ago", "4m ago", "2h ago". */
export function ago(iso: string, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.round(m / 60)}h ago`;
}

/** Spoken form for screen readers: "34 seconds ago". */
export function agoSpoken(iso: string, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} second${s === 1 ? '' : 's'} ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  return `${h} hour${h === 1 ? '' : 's'} ago`;
}
