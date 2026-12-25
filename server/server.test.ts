import { describe, expect, it } from 'vitest';
import { dedupeOccurrences } from '../shared/dedupe';
import type { SearchResponse, SourceRef } from '../shared/schema';
import { parseAlamoSchedule, parseAlamoSeatMap, resolveAlamoMarket } from './adapters/alamo';
import { parseAmcSeatingLayout } from './adapters/amc';
import { parseDuffelSeatMap } from './adapters/flights';
import {
  extractJsonFromModelText,
  fetchGeminiSearchGrounding,
  parseGeminiGroundedResponse,
} from './adapters/geminiSearch';
import { parseAmtrakTrainsPayload } from './adapters/trains';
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
  it('GET /api/health reports service metadata and MCP -> API -> Search Grounding -> Scrape priority', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      service: string;
      priority: string[];
      configuredProviders: { geminiSearch: boolean };
    };
    expect(body.ok).toBe(true);
    expect(body.service).toBe('bucketseat-aggregator');
    expect(body.priority).toEqual(['mcp', 'api', 'search_grounding', 'scrape']);
    expect(typeof body.configuredProviders.geminiSearch).toBe('boolean');
  });

  it('GET /api/search returns normalized occurrences, day rollups, and provider health', async () => {
    const res = await app.request('/api/search?postalCode=78724&partySize=2&category=all');
    expect(res.status).toBe(200);
    const body = (await res.json()) as SearchResponse;
    expect(body.mode).toBe('demo');
    expect(body.occurrences.length).toBeGreaterThan(3);
    expect(body.days.length).toBeGreaterThan(0);
    expect(body.providers.some((p) => p.providerId === 'gemini_search')).toBe(true);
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

describe('Gemini + Google Search Grounding Tier-2 gap-filler', () => {
  it('extracts JSON arrays cleanly from fenced markdown model output', () => {
    const drafts = extractJsonFromModelText(
      'Here are the live showtimes:\n```json\n[{"title":"Sentimental Value","venueName":"AFS Cinema","category":"movie"}]\n```',
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0].venueName).toBe('AFS Cinema');
  });

  it('normalizes grounded events with honest status_only provenance and Google Search citations', () => {
    const items = parseGeminiGroundedResponse(
      {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify([
                    {
                      title: 'No Other Choice',
                      category: 'movie',
                      venueName: 'AFS Cinema',
                      city: 'Austin',
                      state: 'TX',
                      startsAtLocal: '2026-12-17T19:15:00',
                      formatTags: ['35mm'],
                      minPrice: 14,
                      status: 'on_sale',
                    },
                    {
                      title: 'Sold Out Secret Show',
                      category: 'concert',
                      venueName: 'Mohawk Austin',
                      startsAtLocal: '2026-12-17T21:00:00',
                      status: 'sold_out',
                    },
                  ]),
                },
              ],
            },
            groundingMetadata: {
              webSearchQueries: ['Austin 78724 movie showtimes concerts'],
              groundingChunks: [
                { web: { uri: 'https://www.austinfilm.org/afs-cinema', title: 'AFS Cinema Showtimes' } },
                { web: { uri: 'https://mohawkaustin.com/events', title: 'Mohawk Austin' } },
              ],
            },
          },
        ],
      },
      { postalCode: '78724', category: 'all', partySize: 2 },
      '2026-12-15T18:00:00.000Z',
    );

    expect(items).toHaveLength(2);
    // Non-sold-out search results stay honestly 'unverified' (status_only) since search lacks seat maps
    expect(items[0].bestStatus).toBe('unverified');
    expect(items[0].offers[0].tier).toBe('status_only');
    expect(items[0].offers[0].source.transport).toBe('search_grounding');
    expect(items[0].offers[0].bookingUrl).toBe('https://www.austinfilm.org/afs-cinema');
    expect(items[0].offers[0].source.attributionText).toContain('AFS Cinema Showtimes');
    expect(items[0].offers[0].source.derivedFrom).toHaveLength(2);

    // Explicit sold_out notices are honored so sold-out filter hides them
    expect(items[1].bestStatus).toBe('sold_out');
    expect(items[1].venue.venueTemplate).toBe('hall');
  });

  it('merges gracefully with Tier-1 seat-map providers without overriding verified seat status', () => {
    const alamoItems = parseAlamoSchedule(
      {
        data: {
          cinemas: [{ id: '0004', slug: 'mueller', name: 'Alamo Drafthouse Mueller' }],
          presentations: [{ slug: 'dune-part-three', show: { title: 'Dune: Part Three' } }],
          sessions: [
            {
              cinemaId: '0004',
              sessionId: 'sess-1',
              presentationSlug: 'dune-part-three',
              showTimeClt: '2026-12-17T19:00:00',
              showTimeUtc: '2026-12-17T19:00:00Z',
              status: 'ONSALE',
              seatsLeft: 44,
            },
          ],
        },
      },
      2,
      '2026-12-15T18:00:00.000Z',
      'austin',
    );
    const geminiItems = parseGeminiGroundedResponse(
      {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify([
                    {
                      title: 'Dune: Part Three',
                      category: 'movie',
                      venueName: 'Alamo Drafthouse Mueller',
                      startsAtLocal: '2026-12-17T19:00:00',
                      status: 'on_sale',
                    },
                  ]),
                },
              ],
            },
            groundingMetadata: {
              groundingChunks: [{ web: { uri: 'https://drafthouse.com/austin', title: 'Alamo Drafthouse' } }],
            },
          },
        ],
      },
      { postalCode: '78724', category: 'movie', partySize: 2 },
      '2026-12-15T18:00:00.000Z',
    );

    const merged = dedupeOccurrences([...alamoItems, ...geminiItems], 2);
    expect(merged).toHaveLength(1);
    expect(merged[0].bestStatus).toBe('plenty');
    expect(merged[0].offers.map((o) => o.providerId)).toEqual(['alamo', 'gemini_search']);
  });

  it('reports unconfigured health cleanly when GEMINI_API_KEY is unset', async () => {
    const res = await fetchGeminiSearchGrounding({ postalCode: '78724', radiusMiles: 15, category: 'all', partySize: 2 });
    expect(res.items).toEqual([]);
    expect(res.health.state).toBe('unconfigured');
    expect(res.health.transport).toBe('search_grounding');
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

describe('Transport adapters (Duffel seat maps & Amtrak GTFS) and /api/transport', () => {
  it('parses Duffel /air/seat_maps cabins, aisles, wings, and disclosures into SeatMapGrid', () => {
    const grid = parseDuffelSeatMap(
      {
        data: [
          {
            id: 'sm-1',
            cabins: [
              {
                cabin_class: 'economy',
                wings: { first_row_index: 0, last_row_index: 1 },
                rows: [
                  {
                    sections: [
                      {
                        elements: [
                          {
                            type: 'seat',
                            designator: '12A',
                            available_services: [{ id: 's1', total_amount: '24.00', total_currency: 'USD' }],
                            disclosures: ['No window beside seat'],
                          },
                          {
                            type: 'seat',
                            designator: '12B',
                            available_services: [],
                          },
                        ],
                      },
                      {
                        elements: [
                          {
                            type: 'seat',
                            designator: '12C',
                            available_services: [{ id: 's2', total_amount: '19.00', total_currency: 'USD' }],
                            disclosures: ['Extra legroom exit row'],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      { ...MOCK_SOURCE, providerId: 'duffel', label: 'Duffel', fullName: 'Duffel Air Seat Maps' },
      { modelCode: 'A321neo', routeLabel: 'AUS → JFK' },
    );
    expect(grid).not.toBeNull();
    expect(grid!.venueTemplate).toBe('aircraft');
    expect(grid!.transportMeta?.wingRowRange).toEqual([0, 1]);
    expect(grid!.cells.find((c) => c.id === '12A')?.state).toBe('open');
    expect(grid!.cells.find((c) => c.id === '12A')?.windowAlignment).toBe('wall');
    expect(grid!.cells.find((c) => c.id === '12B')?.state).toBe('taken');
    expect(grid!.cells.find((c) => c.state === 'aisle')).toBeDefined();
    expect(grid!.cells.find((c) => c.id === '12C')?.pitchInches).toBe(36);
  });

  it('parses Amtrak trains payload into normalized rail occurrences', () => {
    const items = parseAmtrakTrainsPayload(
      {
        '2154': [
          {
            trainNum: '2154',
            routeName: 'Acela',
            origCode: 'WAS',
            destCode: 'NYP',
            origName: 'Washington Union Station',
            stations: [{ code: 'WAS', schDep: '2026-12-17T09:05:00' }],
          },
        ],
      },
      2,
      '2026-12-17T08:00:00Z',
    );
    expect(items).toHaveLength(1);
    expect(items[0].category).toBe('train');
    expect(items[0].venue.venueTemplate).toBe('train');
    expect(items[0].offers[0].seatMap?.transportMeta?.modelCode).toBe('ACELA');
  });

  it('serves /api/transport, /api/search?category=flight|train, and exposes transport health flags', async () => {
    const healthRes = await app.request('/api/health');
    const health = (await healthRes.json()) as {
      configuredProviders: { duffel: boolean; airlabs: boolean; amtrakLive: boolean };
    };
    expect(typeof health.configuredProviders.duffel).toBe('boolean');
    expect(typeof health.configuredProviders.airlabs).toBe('boolean');
    expect(typeof health.configuredProviders.amtrakLive).toBe('boolean');

    const tRes = await app.request('/api/transport?postalCode=78724&partySize=2');
    expect(tRes.status).toBe(200);
    const tJson = (await tRes.json()) as SearchResponse;
    expect(tJson.occurrences.some((o) => o.category === 'flight')).toBe(true);
    expect(tJson.occurrences.some((o) => o.category === 'train')).toBe(true);

    const fRes = await app.request('/api/search?postalCode=78724&partySize=2&category=flight');
    const fJson = (await fRes.json()) as SearchResponse;
    expect(fJson.occurrences.length).toBeGreaterThanOrEqual(4);
    expect(fJson.occurrences.every((o) => o.category === 'flight')).toBe(true);

    const rRes = await app.request('/api/search?postalCode=78724&partySize=2&category=train');
    const rJson = (await rRes.json()) as SearchResponse;
    expect(rJson.occurrences.length).toBeGreaterThanOrEqual(3);
    expect(rJson.occurrences.every((o) => o.category === 'train')).toBe(true);
  });
});

