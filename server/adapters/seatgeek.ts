import { statusFromListings } from '../../shared/scoring';
import type { AggregatedOccurrence, ProviderHealth, SearchQuery, SourceRef } from '../../shared/schema';

interface SeatGeekEvent {
  id: number;
  title: string;
  short_title?: string;
  type: string;
  datetime_local: string;
  datetime_utc: string;
  url: string;
  stats?: {
    listing_count?: number | null;
    lowest_price?: number | null;
    highest_price?: number | null;
    median_price?: number | null;
  };
  venue: {
    id: number;
    name: string;
    address?: string;
    city?: string;
    state?: string;
    postal_code?: string;
    location?: { lat: number; lon: number };
  };
  performers?: Array<{ name: string; image?: string }>;
}

/**
 * Live SeatGeek Platform API v2 adapter (Tier 2: live listing inventory + all-in prices).
 * Requires SEATGEEK_CLIENT_ID in environment; includes required SeatGeek attribution.
 */
export async function fetchSeatGeek(
  query: Pick<SearchQuery, 'postalCode' | 'radiusMiles' | 'category' | 'partySize'>,
  clientId?: string,
): Promise<{ items: AggregatedOccurrence[]; health: ProviderHealth }> {
  const checkedAt = new Date().toISOString();
  if (!clientId) {
    return {
      items: [],
      health: {
        providerId: 'seatgeek',
        label: 'SeatGeek',
        fullName: 'SeatGeek',
        state: 'unconfigured',
        transport: 'api',
        checkedAt,
        message: 'Set SEATGEEK_CLIENT_ID for live concert & theater listings',
      },
    };
  }

  if (query.category === 'movie') {
    return {
      items: [],
      health: { providerId: 'seatgeek', label: 'SeatGeek', fullName: 'SeatGeek', state: 'live', transport: 'api', checkedAt },
    };
  }

  try {
    const params = new URLSearchParams({
      client_id: clientId,
      postal_code: query.postalCode,
      range: `${query.radiusMiles}mi`,
      'listing_count.gt': '0',
      per_page: '20',
      sort: 'datetime_local.asc',
    });
    if (query.category === 'concert') params.set('taxonomies.name', 'concert');
    else if (query.category === 'live_theater') params.set('taxonomies.name', 'theater');

    const res = await fetch(`https://api.seatgeek.com/2/events?${params.toString()}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { events?: SeatGeekEvent[] };

    const items: AggregatedOccurrence[] = (data.events ?? [])
      .filter((e) => e.type === 'concert' || e.type === 'theater' || e.type === 'comedy' || e.type === 'classical')
      .map((e) => {
        const listings = e.stats?.listing_count ?? null;
        const status = statusFromListings(listings);
        const src: SourceRef = {
          providerId: 'seatgeek',
          label: 'SeatGeek',
          fullName: 'SeatGeek',
          supplied: ['live listing count', 'all-in lowest & median price'],
          tier: 'listing_inventory',
          checkedAt,
          fromCache: false,
          sourceUrl: e.url,
          priceBasis: 'all_in',
          attributionText: 'Powered by SeatGeek',
          transport: 'api',
        };
        const cat = e.type === 'theater' ? 'live_theater' : 'concert';
        const isArena = /center|arena|coliseum/i.test(e.venue.name);
        const isStadium = /stadium|field|park/i.test(e.venue.name);
        const dateKey = e.datetime_local.slice(0, 10);

        return {
          id: `sg-${e.id}`,
          category: cat,
          title: e.short_title || e.title,
          subtitle: e.performers?.map((p) => p.name).slice(0, 2).join(' · '),
          formatTags: ['Live Listings'],
          venue: {
            id: `sg-v-${e.venue.id}`,
            name: e.venue.name,
            address: e.venue.address ?? '',
            city: e.venue.city ?? '',
            state: e.venue.state ?? '',
            postalCode: e.venue.postal_code ?? query.postalCode,
            lat: e.venue.location?.lat ?? 30.2672,
            lng: e.venue.location?.lon ?? -97.7431,
            distanceMiles: 5,
            venueTemplate: isStadium ? 'stadium' : isArena ? 'arena' : 'hall',
          },
          startsAtLocal: e.datetime_local,
          startsAtUtc: e.datetime_utc.endsWith('Z') ? e.datetime_utc : `${e.datetime_utc}Z`,
          dateKey,
          posterUrl: e.performers?.[0]?.image,
          metadataSource: src,
          offers: [
            {
              providerId: 'seatgeek',
              providerName: 'SeatGeek',
              tier: 'listing_inventory',
              status,
              listingCount: listings,
              seatSummary: null,
              minPrice: e.stats?.lowest_price ?? null,
              maxPrice: e.stats?.highest_price ?? null,
              medianPrice: e.stats?.median_price ?? null,
              priceBasis: 'all_in',
              currency: 'USD',
              bookingUrl: e.url,
              checkedAt,
              source: src,
            },
          ],
          bestStatus: status,
          bestMinPrice: e.stats?.lowest_price ?? null,
          bestPriceOfferId: 'seatgeek',
          meetsPartySize: listings != null ? listings > 0 : null,
          hasConflict: false,
        };
      });

    return {
      items,
      health: { providerId: 'seatgeek', label: 'SeatGeek', fullName: 'SeatGeek', state: 'live', transport: 'api', checkedAt },
    };
  } catch (err) {
    return {
      items: [],
      health: {
        providerId: 'seatgeek',
        label: 'SeatGeek',
        fullName: 'SeatGeek',
        state: 'degraded',
        transport: 'api',
        checkedAt,
        message: err instanceof Error ? err.message : 'Upstream error',
      },
    };
  }
}
