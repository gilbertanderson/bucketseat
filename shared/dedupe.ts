import type { AggregatedOccurrence, AvailabilityStatus, DayRollup, ProviderOffer, SourceRef } from './schema';

const STATUS_RANK: Record<AvailabilityStatus, number> = {
  plenty: 4,
  limited: 3,
  almost_gone: 2,
  unverified: 1,
  sold_out: 0,
};

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(tour|live|in concert|20\d\d|presents?)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function sameEvent(a: AggregatedOccurrence, b: AggregatedOccurrence): boolean {
  if (a.category !== b.category) return false;

  // Match local showtime strings first. Search-grounding providers often emit
  // timezone-less local times, while APIs provide UTC times; comparing both
  // converted values can incorrectly split the same event.
  const localA = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(a.startsAtLocal);
  const localB = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(b.startsAtLocal);
  if (localA && localB) {
    if (localA[1] !== localB[1] || localA[2] !== localB[2]) return false;
  } else {
    const timeDiffMin = Math.abs(Date.parse(a.startsAtUtc) - Date.parse(b.startsAtUtc)) / 60_000;
    if (timeDiffMin > 35) return false;
  }

  const titleA = normalizeText(a.title);
  const titleB = normalizeText(b.title);
  const titleMatch = titleA === titleB || titleA.includes(titleB) || titleB.includes(titleA);
  if (!titleMatch) return false;

  const venueA = normalizeText(a.venue.name);
  const venueB = normalizeText(b.venue.name);
  if (venueA === venueB || venueA.includes(venueB) || venueB.includes(venueA)) return true;

  return haversineMiles(a.venue.lat, a.venue.lng, b.venue.lat, b.venue.lng) < 0.35;
}

export function computeRollup(offers: ProviderOffer[], partySize: number): {
  bestStatus: AvailabilityStatus;
  bestMinPrice: number | null;
  bestPriceOfferId: string | null;
  meetsPartySize: boolean | null;
  hasConflict: boolean;
} {
  if (!offers.length) {
    return { bestStatus: 'unverified', bestMinPrice: null, bestPriceOfferId: null, meetsPartySize: null, hasConflict: false };
  }

  // Prefer verified tiers (seat_map / listing_inventory) over status_only when computing bestStatus.
  const verified = offers.filter((o) => o.tier !== 'status_only');
  const pool = verified.length ? verified : offers;
  let bestStatus: AvailabilityStatus = pool[0].status;
  for (const o of pool) {
    if (STATUS_RANK[o.status] > STATUS_RANK[bestStatus]) bestStatus = o.status;
  }

  // Detect conflict: e.g. one source says sold_out while another says onsale/plenty.
  const hasSoldOut = offers.some((o) => o.status === 'sold_out');
  const hasOpen = offers.some((o) => o.status === 'plenty' || o.status === 'limited' || o.status === 'unverified');
  const hasConflict = hasSoldOut && hasOpen;

  let bestMinPrice: number | null = null;
  let bestPriceOfferId: string | null = null;
  for (const o of offers) {
    if (o.minPrice != null && (bestMinPrice == null || o.minPrice < bestMinPrice)) {
      bestMinPrice = o.minPrice;
      bestPriceOfferId = o.providerId;
    }
  }

  let meetsPartySize: boolean | null = null;
  for (const o of offers) {
    if (o.seatSummary) {
      if (o.seatSummary.maxAdjacentRun >= partySize) {
        meetsPartySize = true;
        break;
      }
      meetsPartySize = false;
    } else if (o.listingCount != null) {
      if (o.listingCount > 0) {
        meetsPartySize = true;
        break;
      }
      meetsPartySize = false;
    }
  }

  return { bestStatus, bestMinPrice, bestPriceOfferId, meetsPartySize, hasConflict };
}

/**
 * Deduplicate occurrences across providers (e.g. SeatGeek + Ticketmaster for the same concert),
 * merging their offers side-by-side while preserving every provider's attribution and detecting conflicts.
 */
export function dedupeOccurrences(items: AggregatedOccurrence[], partySize: number): AggregatedOccurrence[] {
  const merged: AggregatedOccurrence[] = [];

  for (const item of items) {
    const existing = merged.find((m) => sameEvent(m, item));
    if (!existing) {
      const rollup = computeRollup(item.offers, partySize);
      merged.push({ ...item, ...rollup, offers: [...item.offers] });
      continue;
    }

    for (const offer of item.offers) {
      if (!existing.offers.some((o) => o.providerId === offer.providerId && o.bookingUrl === offer.bookingUrl)) {
        existing.offers.push(offer);
      }
    }
    if (!existing.posterUrl && item.posterUrl) existing.posterUrl = item.posterUrl;
    if (!existing.subtitle && item.subtitle) existing.subtitle = item.subtitle;
    for (const tag of item.formatTags) {
      if (!existing.formatTags.includes(tag)) existing.formatTags.push(tag);
    }

    Object.assign(existing, computeRollup(existing.offers, partySize));
  }

  return merged;
}

const DAY_FMT = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Build Google Flights-style flexible date strip rollups with contributing source refs. */
export function rollupByDay(occurrences: AggregatedOccurrence[]): DayRollup[] {
  const byDay = new Map<string, AggregatedOccurrence[]>();
  for (const occ of occurrences) {
    const list = byDay.get(occ.dateKey) ?? [];
    list.push(occ);
    byDay.set(occ.dateKey, list);
  }

  const keys = [...byDay.keys()].sort();
  return keys.map((dateKey) => {
    const list = byDay.get(dateKey)!;
    const availableCount = list.filter((o) => o.bestStatus !== 'sold_out').length;
    const goodSeatsCount = list.filter((o) => o.bestStatus === 'plenty' || o.bestStatus === 'limited').length;

    let status: AvailabilityStatus = 'sold_out';
    if (goodSeatsCount >= Math.max(2, Math.ceil(list.length * 0.45))) status = 'plenty';
    else if (goodSeatsCount >= 1) status = 'limited';
    else if (availableCount >= 1) status = list.some((o) => o.bestStatus === 'almost_gone') ? 'almost_gone' : 'unverified';

    const sourceMap = new Map<string, SourceRef>();
    for (const o of list) {
      for (const off of o.offers) {
        if (!sourceMap.has(off.source.providerId)) sourceMap.set(off.source.providerId, off.source);
      }
    }

    const label = DAY_FMT.format(new Date(`${dateKey}T12:00:00Z`));
    return {
      dateKey,
      label,
      totalOccurrences: list.length,
      availableCount,
      goodSeatsCount,
      status,
      sources: [...sourceMap.values()],
    };
  });
}
