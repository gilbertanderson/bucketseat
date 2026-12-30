import { create } from 'zustand';
import { buildAustinDemoResponse } from '../shared/demoData';
import { buildMovieGluFallbackOccurrences } from '../shared/moviegluFallback';
import { isCabinTemplate, pickContiguousFromSeed } from '../shared/scoring';
import type { AggregatedOccurrence, Category, ProviderOffer, SearchQuery, SearchResponse } from '../shared/schema';
import { rankBestGroupSeats, resolveAuditoriumPreset } from './three/AuditoriumBuilder';
import type { ColorMode } from './design/muiTheme';

export type ViewMode = 'by_show' | 'by_venue' | 'map';
export type SortBy = 'best_seats' | 'soonest' | 'lowest_price' | 'closest';
export type SurfaceStyle = 'editorial' | 'hud';

const WATCHLIST_KEY = 'bucketseat.watchlist.v2';

function loadWatchlist(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(WATCHLIST_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveWatchlist(ids: string[]): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(WATCHLIST_KEY, JSON.stringify(ids));
  } catch {
    // ignore quota errors in private browsing
  }
}

/** Auto-detect spatial XR/MR/Meta Glasses or small touch devices -> default to Cupertino/One UI translucent HUD. */
export function detectInitialSurface(): SurfaceStyle {
  if (typeof navigator !== 'undefined' && /OculusBrowser|Quest|Meta|Ray-Ban|Mobile|iPhone|Android/i.test(navigator.userAgent)) {
    return 'hud';
  }
  if (typeof window !== 'undefined' && window.innerWidth <= 760) {
    return 'hud';
  }
  return 'editorial';
}

interface AggregatorState {
  themeMode: ColorMode;
  surfaceStyle: SurfaceStyle;
  query: SearchQuery;
  viewMode: ViewMode;
  sortBy: SortBy;
  loading: boolean;
  response: SearchResponse;
  /** Currently inspected showing/event for 2D seat map & 70/30 Split 3D studio. */
  activeOccurrenceId: string | null;
  activeOfferId: string | null;
  /** Selected seat IDs in the active seat map (e.g. ["F-6", "F-7"]). */
  selectedSeatIds: string[];
  /** Optional target section when jumping directly into a Sports 3D bowl drawer (e.g. "207"). */
  activeSportsSection: string | null;
  /** Non-null activates the 70/30 Split 3D Studio zoomed straight to this seat's first-person perspective. */
  zoomedSeatId: string | null;
  /** Up to 3 pinned seats for instant A/B/C first-person comparison. */
  compareSeatIds: string[];
  /** Hides floating HUD overlays over the 3D stage (H key). */
  hudHidden: boolean;
  watchlistIds: string[];

  setThemeMode: (mode: ColorMode) => void;
  setSurfaceStyle: (style: SurfaceStyle) => void;
  updateQuery: (patch: Partial<SearchQuery>) => void;
  setViewMode: (mode: ViewMode) => void;
  setSortBy: (sort: SortBy) => void;
  search: () => Promise<void>;
  openOccurrence: (occurrenceId: string, offerProviderId?: string, initialSection?: string | null) => void;
  injectLiveOccurrence: (occurrence: AggregatedOccurrence, autoZoomBest?: boolean, initialSection?: string | null) => void;
  closeOccurrence: () => void;
  selectSeat: (seatId: string) => void;
  pickBestSeats: () => void;
  exitSeatZoom: () => void;
  toggleCompareSeat: (seatId: string) => void;
  setHudHidden: (hidden: boolean) => void;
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
  // BucketSeat v2 default: dark Horizon OS spatial glass across 2D & 3D (light toggle remains available).
  themeMode: 'dark',
  surfaceStyle: 'hud',
  query: DEFAULT_QUERY,
  viewMode: 'by_show',
  sortBy: 'best_seats',
  loading: false,
  response: initialResponse,
  activeOccurrenceId: null,
  activeOfferId: null,
  selectedSeatIds: [],
  activeSportsSection: null,
  zoomedSeatId: null,
  compareSeatIds: [],
  hudHidden: false,
  watchlistIds: loadWatchlist(),

  setThemeMode: (themeMode) => set({ themeMode }),
  setSurfaceStyle: (surfaceStyle) => set({ surfaceStyle }),

  updateQuery: (patch) => {
    const nextQuery = { ...get().query, ...patch };
    const refetchKeys: Array<keyof SearchQuery> = ['postalCode', 'radiusMiles', 'category', 'partySize'];
    const needsRefetch = refetchKeys.some((k) => k in patch);
    set({ query: nextQuery });
    if (needsRefetch) {
      set({ response: buildAustinDemoResponse(nextQuery) });
      void get().search();
    }
  },

  setViewMode: (viewMode) => set({ viewMode }),
  setSortBy: (sortBy) => set({ sortBy }),

  search: async () => {
    const { query } = get();
    const apiBase = (import.meta.env.VITE_API_BASE as string | undefined) ?? (import.meta.env.DEV ? '' : null);
    const wantMovies = query.category === 'all' || query.category === 'movie';
    const buildOfflineResponse = (): SearchResponse => {
      const base = buildAustinDemoResponse(query);
      if (!wantMovies) return base;
      const mg = buildMovieGluFallbackOccurrences({ postalCode: query.postalCode, partySize: query.partySize });
      return {
        ...base,
        providers: [mg.health, ...base.providers],
        occurrences: [...mg.occurrences, ...base.occurrences],
      };
    };

    if (apiBase === null) {
      set({ response: buildOfflineResponse(), loading: false });
      return;
    }
    set({ loading: true });
    try {
      const params = new URLSearchParams({
        postalCode: query.postalCode,
        radiusMiles: String(query.radiusMiles),
        category: query.category,
        partySize: String(query.partySize),
      });
      const [searchRes, showtimesRes] = await Promise.all([
        fetch(`${apiBase}/api/search?${params.toString()}`, { signal: AbortSignal.timeout(3500) }),
        wantMovies
          ? fetch(`${apiBase}/api/showtimes?${params.toString()}`, { signal: AbortSignal.timeout(3500) }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!searchRes.ok) throw new Error(`HTTP ${searchRes.status}`);
      const data = (await searchRes.json()) as SearchResponse;
      if (showtimesRes && showtimesRes.ok) {
        const mgData = (await showtimesRes.json()) as SearchResponse;
        const existingIds = new Set(data.occurrences.map((o) => o.id));
        const extraMovies = mgData.occurrences.filter((o) => !existingIds.has(o.id));
        if (extraMovies.length) {
          data.occurrences = [...extraMovies, ...data.occurrences];
          const existingProviders = new Set(data.providers.map((p) => p.providerId));
          for (const p of mgData.providers) {
            if (!existingProviders.has(p.providerId)) data.providers.unshift(p);
          }
        }
      }
      set({ response: data, loading: false });
    } catch {
      set({ response: buildOfflineResponse(), loading: false });
    }
  },

  /** Opens the simple 2D seat map (or Sports bowl drawer at initialSection when provided). */
  openOccurrence: (occurrenceId, offerProviderId, initialSection) => {
    const { response } = get();
    const found = findActiveOffer(response, occurrenceId, offerProviderId ?? null);
    if (!found) return;
    set({
      activeOccurrenceId: occurrenceId,
      activeOfferId: found.offer.providerId,
      selectedSeatIds: [],
      activeSportsSection: initialSection ?? null,
      zoomedSeatId: null,
      compareSeatIds: [],
      hudHidden: false,
    });
  },

  /** Inject an MCP-inspected live seat map into the store and jump straight into 3D (or Sports inline section drawer). */
  injectLiveOccurrence: (occurrence, autoZoomBest = true, initialSection = null) => {
    const { response, query } = get();
    const offer = occurrence.offers[0];
    if (!offer) return;
    const filtered = response.occurrences.filter((o) => o.id !== occurrence.id);
    const isSports = occurrence.category === 'sports';
    const best = offer.seatSummary?.bestBlock;
    const seatMap = offer.seatMap;
    const bestSeatIds =
      !isSports && autoZoomBest && best && seatMap &&
      best.seatIds.every((id) => seatMap.cells.some((cell) => cell.id === id && cell.state === 'open'))
        ? best.seatIds
        : [];
    const zoomed = bestSeatIds.length > 0 ? bestSeatIds[Math.floor(bestSeatIds.length / 2)] : null;
    const nextCategory = query.category !== 'all' && query.category !== occurrence.category ? 'all' : query.category;
    set({
      query: { ...query, query: '', dateKey: undefined, category: nextCategory },
      response: { ...response, occurrences: [occurrence, ...filtered] },
      activeOccurrenceId: occurrence.id,
      activeOfferId: offer.providerId,
      selectedSeatIds: bestSeatIds,
      activeSportsSection: isSports ? initialSection ?? null : null,
      zoomedSeatId: isSports ? null : zoomed,
      compareSeatIds: [],
      hudHidden: false,
    });
  },

  closeOccurrence: () =>
    set({
      activeOccurrenceId: null,
      activeOfferId: null,
      selectedSeatIds: [],
      activeSportsSection: null,
      zoomedSeatId: null,
      compareSeatIds: [],
      hudHidden: false,
    }),

  /** Selecting a seat opens its 3D view; selecting that same view seat again clears the selection. */
  selectSeat: (seatId) => {
    const { response, activeOccurrenceId, activeOfferId, query, selectedSeatIds, zoomedSeatId } = get();
    if (selectedSeatIds.includes(seatId) && (!zoomedSeatId || zoomedSeatId === seatId)) {
      set({ selectedSeatIds: [], zoomedSeatId: null, hudHidden: false });
      return;
    }
    const found = findActiveOffer(response, activeOccurrenceId, activeOfferId);
    if (!found?.offer.seatMap) return;
    const seed = found.offer.seatMap.cells.find((cell) => cell.id === seatId);
    if (!seed || seed.state !== 'open') return;
    const picked = pickContiguousFromSeed(found.offer.seatMap, seatId, query.partySize);
    if (!picked.length) return;
    set({
      selectedSeatIds: picked,
      zoomedSeatId: seatId,
      hudHidden: false,
    });
  },

  pickBestSeats: () => {
    const { response, activeOccurrenceId, activeOfferId, query } = get();
    const found = findActiveOffer(response, activeOccurrenceId, activeOfferId);
    if (!found) return;
    const seatMap = found.offer.seatMap;
    const isCabin = seatMap ? isCabinTemplate(seatMap.venueTemplate) : false;
    const preset = resolveAuditoriumPreset(
      found.occ.formatTags,
      found.occ.venue.name,
      seatMap?.venueTemplate ?? found.occ.venue.venueTemplate,
    );
    const ranked = !isCabin && seatMap ? rankBestGroupSeats(seatMap, query.partySize, preset) : [];
    const best = ranked[0] ?? found.offer.seatSummary?.bestBlock;
    if (
      !best ||
      !seatMap ||
      !best.seatIds.every((id) => seatMap.cells.some((cell) => cell.id === id && cell.state === 'open'))
    ) {
      return;
    }
    const centerSeat = best.seatIds[Math.floor(best.seatIds.length / 2)];
    set({
      selectedSeatIds: best.seatIds,
      zoomedSeatId: centerSeat,
      hudHidden: false,
    });
  },

  exitSeatZoom: () => set({ zoomedSeatId: null, hudHidden: false }),

  toggleCompareSeat: (seatId) => {
    const { compareSeatIds: cur, response, activeOccurrenceId, activeOfferId } = get();
    if (cur.includes(seatId)) set({ compareSeatIds: cur.filter((id) => id !== seatId) });
    else {
      const found = findActiveOffer(response, activeOccurrenceId, activeOfferId);
      const seat = found?.offer.seatMap?.cells.find((cell) => cell.id === seatId);
      if (cur.length < 3 && seat?.state === 'open') set({ compareSeatIds: [...cur, seatId] });
    }
  },

  setHudHidden: (hudHidden) => set({ hudHidden }),

  toggleWatchlist: (occurrenceId) => {
    const cur = get().watchlistIds;
    const next = cur.includes(occurrenceId) ? cur.filter((id) => id !== occurrenceId) : [...cur, occurrenceId];
    saveWatchlist(next);
    set({ watchlistIds: next });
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
  if (cat === 'sports') return 'Sports';
  if (cat === 'flight') return 'Flights';
  if (cat === 'train') return 'Trains';
  return 'Live Theater';
}
