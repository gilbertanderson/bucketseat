import { describe, expect, it } from 'vitest';
import type { SearchResponse, SourceRef } from '../shared/schema';
import { parseAlamoSchedule, parseAlamoSeatMap, resolveAlamoMarket } from './adapters/alamo';
import { parseAmcSeatingLayout } from './adapters/amc';
import { ProviderCircuitBreaker } from './circuitBreaker';
import { app } from './index';

const MOCK_SOURCE: SourceRef = {
  providerId: 'alamo',
  label: 'Alamo',
  fullName: 'Alamo Drafthouse Cinema',
  supplied: ['live seat map', 'open seat count'],
  tier: 'seat_map',
  checkedAt: '2026-12-15T18:00:00.000Z',
  fromCache: false,
  priceBasis: 'face_value',
};

describe('Hono aggregator API endpoints', () => {
  it('GET /api/health reports service metadata and MCP -> API -> Scrape priority', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; service: string; priority: string[] };
    expect(body.ok).toBe(true);
    expect(body.service).toBe('bucketseat-aggregator');
    expect(body.priority).toEqual(['mcp', 'api', 'scrape']);
  });

  it('GET /api/search returns normalized occurrences, day rollups, and provider health', async () => {
    const res = await app.request('/api/search?postalCode=78724&partySize=2&category=all');
    expect(res.status).toBe(200);
    const body = (await res.json()) as SearchResponse;
    expect(body.mode).toBe('demo');
    expect(body.occurrences.length).toBeGreaterThan(3);
    expect(body.days.length).toBeGreaterThan(0);
    expect(body.providers.length).toBeGreaterThan(0);
  });

  it('GET /api/seatmap returns 501 when live seat map provider is not configured', async () => {
    const res = await app.request('/api/seatmap/amc/42/999?partySize=2');
    expect(res.status).toBe(501);
  });
});

describe('Alamo Drafthouse & AMC Tier-1 parsers', () => {
  it('maps postal prefixes to Alamo market slugs', () => {
    expect(resolveAlamoMarket('78724')).toBe('austin');
    expect(resolveAlamoMarket('10001')).toBe('nyc');
    expect(resolveAlamoMarket('99999')).toBeNull();
  });

  it('parses Alamo market schedule JSON into normalized movie occurrences', () => {
    const items = parseAlamoSchedule(
      {
        data: {
          cinemas: [
            {
              id: '0004',
              slug: 'mueller',
              name: 'Alamo Drafthouse Mueller',
              address: { address1: '1911 Aldrich St', city: 'Austin', state: 'TX', zipCode: '78723', latitude: 30.298, longitude: -97.704 },
            },
          ],
          presentations: [
            {
              slug: 'dune-part-three',
              show: { title: 'Dune: Part Three', runtimeMinutes: 162, certification: 'PG-13' },
            },
          ],
          sessions: [
            {
              cinemaId: '0004',
              sessionId: 'sess-99',
              presentationSlug: 'dune-part-three',
              showTimeClt: '2026-12-17T19:00:00',
              showTimeUtc: '2026-12-18T01:00:00Z',
              status: 'ONSALE',
              seatsLeft: 42,
              formatSlug: 'dolby',
            },
          ],
        },
      },
      2,
      '2026-12-15T18:00:00.000Z',
      'austin',
    );
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Dune: Part Three');
    expect(items[0].bestStatus).toBe('plenty');
    expect(items[0].offers[0].seatSummary?.openSeats).toBe(42);
    expect(items[0].offers[0].seatMapId).toBe('alamo:0004:sess-99');
  });

  it('parses Alamo per-session seat maps preserving aisles, wheelchair seats, and prices', () => {
    const grid = parseAlamoSeatMap(
      'sess-99',
      {
        data: {
          seatingData: {
            areas: [
              {
                rows: [
                  {
                    physicalName: 'A',
                    seats: [
                      { columnIndex: 0, seatStatus: 'EMPTY', seatStyle: 'WHEELCHAIR', priceInCents: 1850 },
                      { columnIndex: 2, seatStatus: 'SOLD', seatStyle: 'NORMAL', priceInCents: 1850 },
                      { columnIndex: 3, seatStatus: 'EMPTY', seatStyle: 'NORMAL', priceInCents: 1850 },
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
      MOCK_SOURCE,
    );
    expect(grid).not.toBeNull();
    expect(grid!.rows).toBe(1);
    expect(grid!.cols).toBe(4);
    expect(grid!.cells.find((c) => c.colIndex === 0)?.kind).toBe('wheelchair');
    expect(grid!.cells.find((c) => c.colIndex === 1)?.state).toBe('aisle');
    expect(grid!.cells.find((c) => c.colIndex === 2)?.state).toBe('taken');
    expect(grid!.cells.find((c) => c.colIndex === 3)?.price).toBe(18.5);
  });

  it('parses AMC Seating API v3 layout JSON into canonical SeatMapGrid', () => {
    const amcSource: SourceRef = { ...MOCK_SOURCE, providerId: 'amc', label: 'AMC', fullName: 'AMC Theatres' };
    const grid = parseAmcSeatingLayout(
      {
        theatreNumber: 42,
        performanceNumber: 777,
        rows: 2,
        columns: 3,
        seats: [
          { row: 1, column: 1, seatName: 'A1', type: 'CanReserve', available: true, seatTier: 'Standard' },
          { row: 1, column: 2, type: 'NotASeat' },
          { row: 1, column: 3, seatName: 'A2', type: 'CanReserve', available: false, seatTier: 'Standard' },
          { row: 2, column: 1, seatName: 'B1', type: 'CanReserve', available: true, seatTier: 'Preferred' },
          { row: 2, column: 2, seatName: 'B2', type: 'Wheelchair', available: true },
          { row: 2, column: 3, seatName: 'B3', type: 'Companion', available: true },
        ],
      },
      amcSource,
    );
    expect(grid.id).toBe('amc-42-777');
    expect(grid.cells.find((c) => c.id === 'A1')?.state).toBe('open');
    expect(grid.cells.find((c) => c.rowIndex === 0 && c.colIndex === 1)?.state).toBe('aisle');
    expect(grid.cells.find((c) => c.id === 'A2')?.state).toBe('taken');
    expect(grid.cells.find((c) => c.id === 'B1')?.kind).toBe('premium');
    expect(grid.cells.find((c) => c.id === 'B2')?.kind).toBe('wheelchair');
    expect(grid.cells.find((c) => c.id === 'B3')?.kind).toBe('companion');
  });
});

describe('ProviderCircuitBreaker', () => {
  it('opens immediately on 429/403/401 and recovers half-open after cooldown', () => {
    const cb = new ProviderCircuitBreaker(3, 60_000);
    const t0 = 1_000_000;
    expect(cb.isOpen('ticketmaster', t0)).toBe(false);

    cb.recordFailure('ticketmaster', 'HTTP 429', 429, t0);
    expect(cb.isOpen('ticketmaster', t0 + 10_000)).toBe(true);
    expect(cb.lastError('ticketmaster')).toBe('HTTP 429');

    // Half-open once cooldown expires
    expect(cb.isOpen('ticketmaster', t0 + 61_000)).toBe(false);
  });

  it('opens only after failureThreshold consecutive transient errors and resets on success', () => {
    const cb = new ProviderCircuitBreaker(3, 30_000);
    const t0 = 2_000_000;
    cb.recordFailure('seatgeek', 'timeout 1', 504, t0);
    cb.recordFailure('seatgeek', 'timeout 2', 504, t0 + 1000);
    expect(cb.isOpen('seatgeek', t0 + 2000)).toBe(false);

    cb.recordFailure('seatgeek', 'timeout 3', 504, t0 + 3000);
    expect(cb.isOpen('seatgeek', t0 + 4000)).toBe(true);

    cb.recordSuccess('seatgeek');
    expect(cb.isOpen('seatgeek', t0 + 5000)).toBe(false);
  });
});
