import { create } from 'zustand';
import { buildAustinDemoResponse } from '../shared/demoData';
import { pickContiguousFromSeed } from '../shared/scoring';
import type { AggregatedOccurrence, Category, ProviderOffer, SearchQuery, SearchResponse } from '../shared/schema';
import type { ColorMode } from './design/muiTheme';

export type ViewMode = 'by_show' | 'by_venue';
export type SortBy = 'best_seats' | 'soonest' | 'lowest_price' | 'closest';

interface AggregatorState {
  themeMode: ColorMode;
  query: SearchQuery;
  viewMode: ViewMode;
  sortBy: SortBy;
  loading: boolean;
  response: SearchResponse;
  /** Currently expanded occurrence & offer for seat picking / offer comparison. */
  activeOccurrenceId: string | null;
  activeOfferId: string | null;
  /** Selected seat IDs in the active seat map (e.g. ["F-6", "F-7"]). */
  selectedSeatIds: string[];
  /** When non-null, the 3D view zooms straight into this seat's first-person perspective. */
  zoomedSeatId: string | null;
  watchlistIds: string[];

  setThemeMode: (mode: ColorMode) => void;
  updateQuery: (patch: Partial<SearchQuery>) => void;
  setViewMode: (mode: ViewMode) => void;
  setSortBy: (sort: SortBy) => void;
  search: () => Promise<void>;
  openOccurrence: (occurrenceId: string, offerProviderId?: string) => void;
  closeOccurrence: () => void;
  selectSeat: (seatId: string) => void;
  pickBestSeats: () => void;
  exitSeatZoom: () => void;
  toggleWatchlist: (occurrenceId: string) => void;
}

const DEFAULT_QUERY: SearchQuery = {
  postalCode: '78724',
  radiusMiles: 15,
  category: 'all',
  partySize: 2,
  query: '',
  dateKey: undefined,
  onlyAvailable: true,
  requireTogether: true,
  skipFrontRow: false,
  includeUnverified: true,
  maxPrice: undefined,
  format: undefined,
};

const initialResponse = buildAustinDemoResponse(DEFAULT_QUERY);

function findActiveOffer(response: SearchResponse, occId: string | null, offerId: string | null): { occ: AggregatedOccurrence; offer: ProviderOffer } | null {
  if (!occId) return null;
  const occ = response.occurrences.find((o) => o.id === occId);
  if (!occ) return null;
  const offer = occ.offers.find((o) => o.providerId === offerId) ?? occ.offers[0];
  return offer ? { occ, offer } : null;
}

export const useAggregatorStore = create<AggregatorState>((set, get) => ({
  themeMode: 'dark',
  query: DEFAULT_QUERY,
  viewMode: 'by_show',
  sortBy: 'best_seats',
  loading: false,
  response: initialResponse,
  activeOccurrenceId: null,
  activeOfferId: null,
  selectedSeatIds: [],
  zoomedSeatId: null,
  watchlistIds: [],

  setThemeMode: (themeMode) => set({ themeMode }),

  updateQuery: (patch) => {
    const nextQuery = { ...get().query, ...patch };
    const refetchKeys: Array<keyof SearchQuery> = ['postalCode', 'radiusMiles', 'category', 'partySize'];
    const needsRefetch = refetchKeys.some((k) => k in patch);
    set({ query: nextQuery });
    if (needsRefetch) {
      // Immediately recompute demo response so UI responds with zero lag, then try live API.
      set({ response: buildAustinDemoResponse(nextQuery) });
      void get().search();
    }
  },

  setViewMode: (viewMode) => set({ viewMode }),
  setSortBy: (sortBy) => set({ sortBy }),

  search: async () => {
    const { query } = get();
    set({ loading: true });
    try {
      const params = new URLSearchParams({
        postalCode: query.postalCode,
        radiusMiles: String(query.radiusMiles),
        category: query.category,
        partySize: String(query.partySize),
      });
      const res = await fetch(`/api/search?${params.toString()}`, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as SearchResponse;
      set({ response: data, loading: false });
    } catch {
      // Static GitHub Pages or offline mode: fall back cleanly to Austin demo snapshot.
      set({ response: buildAustinDemoResponse(query), loading: false });
    }
  },

  openOccurrence: (occurrenceId, offerProviderId) => {
    const { response } = get();
    const found = findActiveOffer(response, occurrenceId, offerProviderId ?? null);
    if (!found) return;
    const best = found.offer.seatSummary?.bestBlock;
    set({
      activeOccurrenceId: occurrenceId,
      activeOfferId: found.offer.providerId,
      selectedSeatIds: best ? best.seatIds : [],
      zoomedSeatId: null,
    });
  },

  closeOccurrence: () => set({ activeOccurrenceId: null, activeOfferId: null, selectedSeatIds: [], zoomedSeatId: null }),

  /** Selecting any open seat immediately picks a contiguous block and zooms straight into its 3D perspective. */
  selectSeat: (seatId) => {
    const { response, activeOccurrenceId, activeOfferId, query } = get();
    const found = findActiveOffer(response, activeOccurrenceId, activeOfferId);
    if (!found?.offer.seatMap) return;
    const picked = pickContiguousFromSeed(found.offer.seatMap, seatId, query.partySize);
    if (!picked.length) return;
    const centerSeat = picked[Math.floor(picked.length / 2)];
    set({ selectedSeatIds: picked, zoomedSeatId: centerSeat });
  },

  pickBestSeats: () => {
    const { response, activeOccurrenceId, activeOfferId } = get();
    const found = findActiveOffer(response, activeOccurrenceId, activeOfferId);
    const best = found?.offer.seatSummary?.bestBlock;
    if (!best) return;
    const centerSeat = best.seatIds[Math.floor(best.seatIds.length / 2)];
    set({ selectedSeatIds: best.seatIds, zoomedSeatId: centerSeat });
  },

  exitSeatZoom: () => set({ zoomedSeatId: null }),

  toggleWatchlist: (occurrenceId) => {
    const cur = get().watchlistIds;
    set({
      watchlistIds: cur.includes(occurrenceId) ? cur.filter((id) => id !== occurrenceId) : [...cur, occurrenceId],
    });
  },
}));

/** Pure selector: apply client-side filters and sorting to occurrences. */
export function filterAndSortOccurrences(
  occurrences: AggregatedOccurrence[],
  query: SearchQuery,
  sortBy: SortBy,
): AggregatedOccurrence[] {
  const q = query.query.trim().toLowerCase();

  const filtered = occurrences.filter((o) => {
    if (query.category !== 'all' && o.category !== query.category) return false;
    if (query.dateKey && o.dateKey !== query.dateKey) return false;
    if (q) {
      const hay = `${o.title} ${o.subtitle ?? ''} ${o.venue.name} ${o.venue.chain ?? ''} ${o.formatTags.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (query.onlyAvailable && o.bestStatus === 'sold_out') return false;
    if (!query.includeUnverified && o.bestStatus === 'unverified') return false;
    if (query.requireTogether && o.meetsPartySize === false) return false;
    if (query.skipFrontRow) {
      const hasOnlyPoor = o.offers.every((off) => off.seatSummary?.onlyPoorSeatsLeft === true);
      if (hasOnlyPoor) return false;
    }
    if (query.maxPrice != null && o.bestMinPrice != null && o.bestMinPrice > query.maxPrice) return false;
    if (query.format && !o.formatTags.includes(query.format)) return false;
    return true;
  });

  const statusWeight: Record<string, number> = { plenty: 4, limited: 3, almost_gone: 2, unverified: 1, sold_out: 0 };

  return [...filtered].sort((a, b) => {
    if (sortBy === 'soonest') return Date.parse(a.startsAtUtc) - Date.parse(b.startsAtUtc);
    if (sortBy === 'lowest_price') return (a.bestMinPrice ?? 9999) - (b.bestMinPrice ?? 9999);
    if (sortBy === 'closest') return a.venue.distanceMiles - b.venue.distanceMiles;
    // best_seats: highest status, then highest seat-block score, then soonest
    const sw = statusWeight[b.bestStatus] - statusWeight[a.bestStatus];
    if (sw !== 0) return sw;
    const scoreA = Math.max(0, ...a.offers.map((o) => o.seatSummary?.bestBlock?.score ?? 0));
    const scoreB = Math.max(0, ...b.offers.map((o) => o.seatSummary?.bestBlock?.score ?? 0));
    if (scoreB !== scoreA) return scoreB - scoreA;
    return Date.parse(a.startsAtUtc) - Date.parse(b.startsAtUtc);
  });
}

export function formatCategory(cat: Category): string {
  if (cat === 'movie') return 'Movies';
  if (cat === 'concert') return 'Concerts';
  return 'Live Theater';
}
