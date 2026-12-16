import { analyzeSeatMap, statusFromSeatSummary } from '../../shared/scoring';
import type {
  AggregatedOccurrence,
  ProviderHealth,
  SearchQuery,
  SeatCell,
  SeatMapGrid,
  SourceRef,
} from '../../shared/schema';

/** Subset of Alamo Drafthouse's public market schedule JSON schema. */
export interface AlamoMarketPayload {
  data?: {
    market?: { slug?: string; name?: string };
    cinemas?: Array<{
      id: string;
      slug: string;
      name: string;
      address?: { address1?: string; city?: string; state?: string; zipCode?: string; latitude?: number; longitude?: number };
    }>;
    presentations?: Array<{
      slug: string;
      show?: { title?: string; runtimeMinutes?: number; certification?: string };
    }>;
    sessions?: Array<{
      cinemaId: string;
      sessionId: string;
      presentationSlug: string;
      showTimeClt: string;
      showTimeUtc: string;
      status: string;
      seatsLeft?: number;
      formatSlug?: string;
    }>;
  };
}

/** Subset of Alamo Drafthouse per-session seat map JSON schema. */
export interface AlamoSeatMapPayload {
  data?: {
    seatingData?: {
      areas?: Array<{
        rows?: Array<{
          physicalName?: string;
          seats?: Array<{
            id?: string;
            columnIndex: number;
            seatStatus: string; // 'EMPTY' | 'SOLD' | 'BROKEN' | 'HOUSE'
            seatStyle?: string; // 'NORMAL' | 'WHEELCHAIR' | 'COMPANION'
            priceInCents?: number;
          }>;
        }>;
      }>;
    };
  };
}

const MARKET_BY_ZIP_PREFIX: Record<string, string> = {
  '787': 'austin',
  '786': 'austin',
  '750': 'dfw',
  '752': 'dfw',
  '100': 'nyc',
  '112': 'nyc',
  '900': 'la',
  '941': 'sf',
  '802': 'denver',
  '606': 'chicago',
  '021': 'boston',
  '200': 'dc',
};

export function resolveAlamoMarket(postalCode: string): string | null {
  const prefix = postalCode.trim().slice(0, 3);
  return MARKET_BY_ZIP_PREFIX[prefix] ?? null;
}

/** Pure parser converting an Alamo per-session seat-map payload into BucketSeat's canonical SeatMapGrid. */
export function parseAlamoSeatMap(
  sessionId: string,
  payload: AlamoSeatMapPayload,
  source: SourceRef,
  screenLabel = 'SCREEN',
): SeatMapGrid | null {
  const rawRows = payload.data?.seatingData?.areas?.flatMap((a) => a.rows ?? []) ?? [];
  if (!rawRows.length) return null;

  let maxCol = 0;
  for (const r of rawRows) {
    for (const s of r.seats ?? []) {
      if (s.columnIndex > maxCol) maxCol = s.columnIndex;
    }
  }
  const cols = maxCol + 1;
  const cells: SeatCell[] = [];

  rawRows.forEach((row, rowIndex) => {
    const rowLabel = row.physicalName || String.fromCharCode(65 + rowIndex);
    const byCol = new Map((row.seats ?? []).map((s) => [s.columnIndex, s]));
    let seatNumber = 1;

    for (let colIndex = 0; colIndex < cols; colIndex++) {
      const s = byCol.get(colIndex);
      if (!s) {
        cells.push({
          id: `${rowLabel}-aisle-${colIndex}`,
          rowLabel,
          rowIndex,
          colIndex,
          seatNumber: null,
          state: 'aisle',
          kind: 'standard',
        });
        continue;
      }
      const num = seatNumber++;
      const st = s.seatStatus?.toUpperCase();
      const style = s.seatStyle?.toUpperCase();
      const state: SeatCell['state'] = st === 'EMPTY' ? 'open' : st === 'BROKEN' || st === 'HOUSE' ? 'blocked' : 'taken';
      const kind: SeatCell['kind'] =
        style === 'WHEELCHAIR' ? 'wheelchair' : style === 'COMPANION' ? 'companion' : 'recliner';

      cells.push({
        id: `${rowLabel}-${num}`,
        rowLabel,
        rowIndex,
        colIndex,
        seatNumber: num,
        state,
        kind,
        price: s.priceInCents ? s.priceInCents / 100 : undefined,
      });
    }
  });

  return {
    id: `alamo-${sessionId}`,
    rows: rawRows.length,
    cols,
    screenLabel,
    venueTemplate: 'cinema',
    cells,
    source,
  };
}

/** Pure parser converting Alamo market schedule JSON into normalized AggregatedOccurrences. */
export function parseAlamoSchedule(
  payload: AlamoMarketPayload,
  partySize: number,
  checkedAt: string,
  marketSlug: string,
): AggregatedOccurrence[] {
  const cinemas = new Map((payload.data?.cinemas ?? []).map((c) => [c.id, c]));
  const presentations = new Map((payload.data?.presentations ?? []).map((p) => [p.slug, p]));
  const sessions = payload.data?.sessions ?? [];
  const results: AggregatedOccurrence[] = [];

  for (const sess of sessions.slice(0, 30)) {
    const cinema = cinemas.get(sess.cinemaId);
    const pres = presentations.get(sess.presentationSlug);
    if (!cinema || !pres?.show?.title) continue;

    const bookingUrl = `https://drafthouse.com/${marketSlug}/show/${sess.presentationSlug}?cinemaId=${sess.cinemaId}&sessionId=${sess.sessionId}`;
    const isSoldOut = sess.status?.toUpperCase() === 'SOLDOUT' || sess.seatsLeft === 0;
    const status = isSoldOut
      ? 'sold_out'
      : sess.seatsLeft != null
        ? sess.seatsLeft >= 30
          ? 'plenty'
          : sess.seatsLeft >= 8
            ? 'limited'
            : 'almost_gone'
        : 'unverified';

    const src: SourceRef = {
      providerId: 'alamo',
      label: 'Alamo',
      fullName: 'Alamo Drafthouse Cinema',
      supplied: sess.seatsLeft != null ? ['open seat count', 'live seat map', 'showtime'] : ['showtime', 'on-sale status'],
      tier: sess.seatsLeft != null ? 'seat_map' : 'status_only',
      checkedAt,
      fromCache: false,
      sourceUrl: bookingUrl,
      priceBasis: 'face_value',
      transport: 'api',
    };

    const fmt = sess.formatSlug ? [sess.formatSlug.toUpperCase()] : ['Dine-In'];
    const seatSummary =
      sess.seatsLeft != null
        ? {
            totalSeats: Math.max(sess.seatsLeft, 120),
            openSeats: sess.seatsLeft,
            usableOpenSeats: sess.seatsLeft,
            maxAdjacentRun: sess.seatsLeft >= partySize ? partySize : sess.seatsLeft,
            blocksAvailable: Math.floor(sess.seatsLeft / Math.max(1, partySize)),
            goodSeatsOpen: Math.max(0, sess.seatsLeft - 6),
            bestBlock: null,
            onlyPoorSeatsLeft: sess.seatsLeft > 0 && sess.seatsLeft <= 4,
          }
        : null;

    results.push({
      id: `alamo-${sess.cinemaId}-${sess.sessionId}`,
      category: 'movie',
      title: pres.show.title,
      rating: pres.show.certification,
      runtimeMinutes: pres.show.runtimeMinutes,
      formatTags: fmt,
      venue: {
        id: `alamo-${cinema.id}`,
        name: cinema.name,
        chain: 'Alamo Drafthouse',
        address: cinema.address?.address1 ?? '',
        city: cinema.address?.city ?? '',
        state: cinema.address?.state ?? '',
        postalCode: cinema.address?.zipCode ?? '',
        lat: cinema.address?.latitude ?? 30.2672,
        lng: cinema.address?.longitude ?? -97.7431,
        distanceMiles: 5,
        venueTemplate: 'cinema',
      },
      startsAtLocal: sess.showTimeClt,
      startsAtUtc: sess.showTimeUtc,
      dateKey: sess.showTimeClt.slice(0, 10),
      metadataSource: src,
      offers: [
        {
          providerId: 'alamo',
          providerName: 'Alamo Drafthouse Cinema',
          tier: src.tier === 'seat_map' ? 'seat_map' : 'status_only',
          status,
          listingCount: null,
          seatSummary,
          seatMapId: `alamo:${sess.cinemaId}:${sess.sessionId}`,
          minPrice: null,
          maxPrice: null,
          medianPrice: null,
          priceBasis: 'face_value',
          currency: 'USD',
          bookingUrl,
          checkedAt,
          source: src,
        },
      ],
      bestStatus: status,
      bestMinPrice: null,
      bestPriceOfferId: null,
      meetsPartySize: seatSummary ? seatSummary.maxAdjacentRun >= partySize : null,
      hasConflict: false,
    });
  }

  return results;
}

/** Live Alamo Drafthouse market schedule fetcher (opt-in via ENABLE_LIVE_ALAMO=1 so CI stays hermetic). */
export async function fetchAlamoMarket(
  query: Pick<SearchQuery, 'postalCode' | 'category' | 'partySize'>,
  enabled: boolean,
): Promise<{ items: AggregatedOccurrence[]; health: ProviderHealth }> {
  const checkedAt = new Date().toISOString();
  const market = resolveAlamoMarket(query.postalCode);

  if (!enabled) {
    return {
      items: [],
      health: {
        providerId: 'alamo',
        label: 'Alamo',
        fullName: 'Alamo Drafthouse Cinema',
        state: 'unconfigured',
        transport: 'api',
        checkedAt,
        message: 'Set ENABLE_LIVE_ALAMO=1 to query public Alamo market schedules & seat maps',
      },
    };
  }

  if (query.category !== 'all' && query.category !== 'movie') {
    return {
      items: [],
      health: { providerId: 'alamo', label: 'Alamo', fullName: 'Alamo Drafthouse Cinema', state: 'live', transport: 'api', checkedAt },
    };
  }

  if (!market) {
    return {
      items: [],
      health: {
        providerId: 'alamo',
        label: 'Alamo',
        fullName: 'Alamo Drafthouse Cinema',
        state: 'live',
        transport: 'api',
        checkedAt,
        message: `No Alamo Drafthouse market mapped for ZIP ${query.postalCode}`,
      },
    };
  }

  try {
    const res = await fetch(`https://drafthouse.com/s/mother/v2/schedule/market/${market}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'BucketSeat/2.0 (read-only availability aggregator)' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = (await res.json()) as AlamoMarketPayload;
    const items = parseAlamoSchedule(payload, query.partySize, checkedAt, market);
    return {
      items,
      health: { providerId: 'alamo', label: 'Alamo', fullName: 'Alamo Drafthouse Cinema', state: 'live', transport: 'api', checkedAt },
    };
  } catch (err) {
    return {
      items: [],
      health: {
        providerId: 'alamo',
        label: 'Alamo',
        fullName: 'Alamo Drafthouse Cinema',
        state: 'degraded',
        transport: 'api',
        checkedAt,
        message: err instanceof Error ? err.message : 'Upstream error',
      },
    };
  }
}

/** Hydrate a single Alamo session seat map on demand and analyze it for `partySize`. */
export async function fetchAlamoSeatMap(cinemaId: string, sessionId: string, partySize: number) {
  const checkedAt = new Date().toISOString();
  const res = await fetch(`https://drafthouse.com/s/mother/v1/websales/tickets/seats/${cinemaId}/${sessionId}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'BucketSeat/2.0 (read-only availability aggregator)' },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) throw new Error(`Alamo seat map HTTP ${res.status}`);
  const payload = (await res.json()) as AlamoSeatMapPayload;
  const source: SourceRef = {
    providerId: 'alamo',
    label: 'Alamo',
    fullName: 'Alamo Drafthouse Cinema',
    supplied: ['open seat count', 'live seat map', 'list price'],
    tier: 'seat_map',
    checkedAt,
    fromCache: false,
    sourceUrl: 'https://drafthouse.com/',
    priceBasis: 'face_value',
    transport: 'api',
  };
  const grid = parseAlamoSeatMap(sessionId, payload, source);
  if (!grid) return null;
  const summary = analyzeSeatMap(grid, partySize);
  return { grid, summary, status: statusFromSeatSummary(summary, partySize) };
}
