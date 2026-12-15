import type { AggregatedOccurrence, AvailabilityStatus, ProviderHealth, SearchQuery, SourceRef } from '../../shared/schema';

interface TmEvent {
  id: string;
  name: string;
  url: string;
  dates?: {
    start?: { localDate?: string; localTime?: string; dateTime?: string };
    status?: { code?: string };
  };
  priceRanges?: Array<{ min?: number; max?: number; currency?: string }>;
  seatmap?: { staticUrl?: string };
  classifications?: Array<{ segment?: { name?: string }; genre?: { name?: string } }>;
  _embedded?: {
    venues?: Array<{
      id: string;
      name: string;
      address?: { line1?: string };
      city?: { name?: string };
      state?: { stateCode?: string };
      postalCode?: string;
      location?: { latitude?: string; longitude?: string };
      distance?: number;
    }>;
  };
}

/**
 * Live Ticketmaster Discovery API v2 adapter (Tier 3: primary sale status, face-value price range, venue map).
 * Requires TICKETMASTER_API_KEY in environment.
 */
export async function fetchTicketmaster(
  query: Pick<SearchQuery, 'postalCode' | 'radiusMiles' | 'category' | 'partySize'>,
  apiKey?: string,
): Promise<{ items: AggregatedOccurrence[]; health: ProviderHealth }> {
  const checkedAt = new Date().toISOString();
  if (!apiKey) {
    return {
      items: [],
      health: {
        providerId: 'ticketmaster',
        label: 'Ticketmaster',
        fullName: 'Ticketmaster',
        state: 'unconfigured',
        transport: 'api',
        checkedAt,
        message: 'Set TICKETMASTER_API_KEY for live primary event status & venue maps',
      },
    };
  }

  if (query.category === 'movie') {
    return {
      items: [],
      health: { providerId: 'ticketmaster', label: 'Ticketmaster', fullName: 'Ticketmaster', state: 'live', transport: 'api', checkedAt },
    };
  }

  try {
    const params = new URLSearchParams({
      apikey: apiKey,
      postalCode: query.postalCode,
      radius: String(query.radiusMiles),
      unit: 'miles',
      size: '20',
      sort: 'date,asc',
    });
    if (query.category === 'concert') params.set('classificationName', 'music');
    else if (query.category === 'live_theater') params.set('classificationName', 'arts');

    const res = await fetch(`https://app.ticketmaster.com/discovery/v2/events.json?${params.toString()}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { _embedded?: { events?: TmEvent[] } };

    const items: AggregatedOccurrence[] = (data._embedded?.events ?? []).map((e) => {
      const code = e.dates?.status?.code?.toLowerCase();
      const status: AvailabilityStatus = code === 'offsale' || code === 'cancelled' ? 'sold_out' : 'unverified';
      const venue = e._embedded?.venues?.[0];
      const seg = e.classifications?.[0]?.segment?.name ?? '';
      const cat = /arts|theatre|theater/i.test(seg) ? 'live_theater' : 'concert';
      const venueName = venue?.name ?? 'Venue TBD';
      const isArena = /center|arena|coliseum/i.test(venueName);
      const isStadium = /stadium|field|park/i.test(venueName);
      const localDate = e.dates?.start?.localDate ?? checkedAt.slice(0, 10);
      const localTime = e.dates?.start?.localTime ?? '20:00:00';
      const range = e.priceRanges?.[0];

      const src: SourceRef = {
        providerId: 'ticketmaster',
        label: 'Ticketmaster',
        fullName: 'Ticketmaster',
        supplied: ['primary sale status', 'face-value price range', 'venue seat map'],
        tier: 'status_only',
        checkedAt,
        fromCache: false,
        sourceUrl: e.url,
        priceBasis: 'face_value',
        transport: 'api',
      };

      return {
        id: `tm-${e.id}`,
        category: cat,
        title: e.name,
        subtitle: e.classifications?.[0]?.genre?.name,
        formatTags: ['Primary'],
        venue: {
          id: `tm-v-${venue?.id ?? e.id}`,
          name: venueName,
          address: venue?.address?.line1 ?? '',
          city: venue?.city?.name ?? '',
          state: venue?.state?.stateCode ?? '',
          postalCode: venue?.postalCode ?? query.postalCode,
          lat: Number(venue?.location?.latitude ?? 30.2672),
          lng: Number(venue?.location?.longitude ?? -97.7431),
          distanceMiles: venue?.distance ?? 5,
          venueTemplate: isStadium ? 'stadium' : isArena ? 'arena' : 'hall',
        },
        startsAtLocal: `${localDate}T${localTime}`,
        startsAtUtc: e.dates?.start?.dateTime ?? `${localDate}T${localTime}Z`,
        dateKey: localDate,
        metadataSource: src,
        offers: [
          {
            providerId: 'ticketmaster',
            providerName: 'Ticketmaster',
            tier: 'status_only',
            status,
            listingCount: null,
            seatSummary: null,
            minPrice: range?.min ?? null,
            maxPrice: range?.max ?? null,
            medianPrice: null,
            priceBasis: 'face_value',
            currency: 'USD',
            bookingUrl: e.url,
            staticSeatMapUrl: e.seatmap?.staticUrl,
            checkedAt,
            source: src,
          },
        ],
        bestStatus: status,
        bestMinPrice: range?.min ?? null,
        bestPriceOfferId: 'ticketmaster',
        meetsPartySize: null,
        hasConflict: false,
      };
    });

    return {
      items,
      health: { providerId: 'ticketmaster', label: 'Ticketmaster', fullName: 'Ticketmaster', state: 'live', transport: 'api', checkedAt },
    };
  } catch (err) {
    return {
      items: [],
      health: {
        providerId: 'ticketmaster',
        label: 'Ticketmaster',
        fullName: 'Ticketmaster',
        state: 'degraded',
        transport: 'api',
        checkedAt,
        message: err instanceof Error ? err.message : 'Upstream error',
      },
    };
  }
}
