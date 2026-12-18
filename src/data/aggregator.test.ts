import { describe, expect, it, vi } from 'vitest';
import { buildAustinDemoResponse, buildDemoSeatMap } from '../../shared/demoData';
import { analyzeSeatMap, pickContiguousFromSeed, statusFromSeatSummary } from '../../shared/scoring';
import { filterAndSortOccurrences, useAggregatorStore } from '../aggregatorStore';

const NOW = Date.parse('2026-12-14T21:30:00Z');

describe('seat map analyzer and contiguous-seat picker', () => {
  const src = {
    providerId: 'alamo' as const,
    label: 'Alamo',
    fullName: 'Alamo Drafthouse Cinema',
    supplied: ['live seat map'],
    tier: 'seat_map' as const,
    checkedAt: new Date(NOW).toISOString(),
    fromCache: false,
  };

  it('flags front-row-only screenings as almost_gone with onlyPoorSeatsLeft=true', () => {
    const grid = buildDemoSeatMap({ id: 'test-front', rows: 8, cols: 13, pattern: 'front_row_only', basePrice: 18, source: src });
    const summary = analyzeSeatMap(grid, 2);
    expect(summary.openSeats).toBe(4);
    expect(summary.onlyPoorSeatsLeft).toBe(true);
    expect(statusFromSeatSummary(summary, 2)).toBe('almost_gone');
  });

  it('flags sold-out screenings cleanly', () => {
    const grid = buildDemoSeatMap({ id: 'test-sold', rows: 6, cols: 10, pattern: 'sold_out', basePrice: 18, source: src });
    const summary = analyzeSeatMap(grid, 2);
    expect(summary.openSeats).toBe(0);
    expect(statusFromSeatSummary(summary, 2)).toBe('sold_out');
  });

  it('selects contiguous seats without crossing aisles', () => {
    const grid = buildDemoSeatMap({ id: 'test-plenty', rows: 8, cols: 13, pattern: 'plenty', basePrice: 18, source: src });
    const summary = analyzeSeatMap(grid, 2);
    expect(summary.bestBlock).not.toBeNull();
    const seed = summary.bestBlock!.seatIds[0];
    const picked = pickContiguousFromSeed(grid, seed, 2);
    expect(picked).toHaveLength(2);
    expect(picked.every((id) => !id.includes('aisle'))).toBe(true);
  });
});

describe('cross-source deduplication & store select-to-zoom', () => {
  it('merges SeatGeek and Ticketmaster into a single Khruangbin occurrence', () => {
    const res = buildAustinDemoResponse({ postalCode: '78724', partySize: 2 }, NOW);
    const khru = res.occurrences.filter((o) => o.title.toLowerCase().includes('khruangbin'));
    expect(khru).toHaveLength(1);
    const providerIds = khru[0].offers.map((o) => o.providerId).sort();
    expect(providerIds).toEqual(['seatgeek', 'ticketmaster']);
  });

  it('hides sold-out screenings when onlyAvailable is true', () => {
    const res = buildAustinDemoResponse({ postalCode: '78724', partySize: 2 }, NOW);
    const visible = filterAndSortOccurrences(
      res.occurrences,
      {
        postalCode: '78724',
        radiusMiles: 15,
        category: 'all',
        partySize: 2,
        query: '',
        onlyAvailable: true,
        requireTogether: true,
        skipFrontRow: false,
        includeUnverified: true,
      },
      'best_seats',
    );
    expect(visible.every((o) => o.bestStatus !== 'sold_out')).toBe(true);
  });

  it('immediately zooms into a seat perspective when selectSeat is called', () => {
    const st = useAggregatorStore.getState();
    st.openOccurrence('dune-thu-mueller-1900', 'alamo');
    const occ = useAggregatorStore.getState().response.occurrences.find((o) => o.id === 'dune-thu-mueller-1900')!;
    const openSeat = occ.offers[0].seatMap!.cells.find((c) => c.state === 'open')!;
    useAggregatorStore.getState().selectSeat(openSeat.id);

    const after = useAggregatorStore.getState();
    expect(after.selectedSeatIds.length).toBeGreaterThanOrEqual(1);
    expect(after.zoomedSeatId).toBe(openSeat.id);
    after.exitSeatZoom();
    expect(useAggregatorStore.getState().zoomedSeatId).toBeNull();
  });

  it('clears the selection and returns to 2D when the active seat is selected again', () => {
    const st = useAggregatorStore.getState();
    st.openOccurrence('dune-thu-mueller-1900', 'alamo');
    const occ = useAggregatorStore.getState().response.occurrences.find((o) => o.id === 'dune-thu-mueller-1900')!;
    const openSeat = occ.offers[0].seatMap!.cells.find((c) => c.state === 'open')!;
    useAggregatorStore.getState().selectSeat(openSeat.id);
    expect(useAggregatorStore.getState().selectionExpiresAt).not.toBeNull();

    useAggregatorStore.getState().selectSeat(openSeat.id);

    const after = useAggregatorStore.getState();
    expect(after.selectedSeatIds).toEqual([]);
    expect(after.zoomedSeatId).toBeNull();
    expect(after.selectionExpiresAt).toBeNull();
  });

  it('expires the local selection and restores the 2D view without claiming a provider hold', () => {
    const st = useAggregatorStore.getState();
    st.openOccurrence('dune-thu-mueller-1900', 'alamo');
    const occ = useAggregatorStore.getState().response.occurrences.find((o) => o.id === 'dune-thu-mueller-1900')!;
    const openSeat = occ.offers[0].seatMap!.cells.find((c) => c.state === 'open')!;
    useAggregatorStore.getState().selectSeat(openSeat.id);
    const expiry = useAggregatorStore.getState().selectionExpiresAt!;
    vi.spyOn(Date, 'now').mockReturnValue(expiry + 1);

    useAggregatorStore.getState().expireSeatSelection();

    const after = useAggregatorStore.getState();
    expect(after.selectedSeatIds).toEqual([]);
    expect(after.zoomedSeatId).toBeNull();
    expect(after.selectionExpiresAt).toBeNull();
    expect(after.selectionExpired).toBe(true);
    vi.restoreAllMocks();
  });
});
