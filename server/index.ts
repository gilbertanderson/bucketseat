import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { dedupeOccurrences, rollupByDay } from '../shared/dedupe';
import { buildAustinDemoResponse } from '../shared/demoData';
import type { Category, ProviderHealth, SearchResponse } from '../shared/schema';
import { fetchAlamoMarket, fetchAlamoSeatMap } from './adapters/alamo';
import { fetchAmcSeatMap } from './adapters/amc';
import { fetchGeminiSearchGrounding } from './adapters/geminiSearch';
import { fetchSeatGeek } from './adapters/seatgeek';
import { fetchTicketmaster } from './adapters/ticketmaster';
import { TTL, TtlCache } from './cache';
import { ProviderCircuitBreaker } from './circuitBreaker';

const cache = new TtlCache(200);
const breaker = new ProviderCircuitBreaker();

export const app = new Hono();

app.use('/api/*', cors());

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    service: 'bucketseat-aggregator',
    priority: ['mcp', 'api', 'search_grounding', 'scrape'],
    configuredProviders: {
      alamoLive: process.env.ENABLE_LIVE_ALAMO === '1',
      seatgeek: Boolean(process.env.SEATGEEK_CLIENT_ID),
      ticketmaster: Boolean(process.env.TICKETMASTER_API_KEY),
      amc: Boolean(process.env.AMC_VENDOR_KEY),
      geminiSearch: Boolean(process.env.GEMINI_API_KEY),
    },
  });
});

app.get('/api/search', async (c) => {
  const postalCode = (c.req.query('postalCode') || '78724').trim();
  const radiusMiles = Math.max(1, Math.min(75, Number(c.req.query('radiusMiles') || 15)));
  const category = (c.req.query('category') || 'all') as 'all' | Category;
  const partySize = Math.max(1, Math.min(8, Number(c.req.query('partySize') || 2)));
  const cacheKey = `${postalCode}:${radiusMiles}:${category}:${partySize}`;

  const cached = cache.get<SearchResponse>(cacheKey);
  if (cached) return c.json(cached);

  const alamoLive = process.env.ENABLE_LIVE_ALAMO === '1';
  const hasLiveKeys = Boolean(
    alamoLive ||
      process.env.SEATGEEK_CLIENT_ID ||
      process.env.TICKETMASTER_API_KEY ||
      process.env.GEMINI_API_KEY,
  );
  const demo = buildAustinDemoResponse({ postalCode, radiusMiles, category, partySize });

  if (!hasLiveKeys) {
    cache.set(cacheKey, demo, TTL.SEAT_MAP_MS);
    return c.json(demo);
  }

  const runGuarded = async (
    id: ProviderHealth['providerId'],
    label: string,
    fullName: string,
    transport: ProviderHealth['transport'],
    fn: () => Promise<{ items: SearchResponse['occurrences']; health: ProviderHealth }>,
  ): Promise<{ items: SearchResponse['occurrences']; health: ProviderHealth }> => {
    if (breaker.isOpen(id)) {
      return {
        items: [],
        health: {
          providerId: id,
          label,
          fullName,
          state: 'degraded',
          transport,
          checkedAt: new Date().toISOString(),
          message: `Circuit open (${breaker.lastError(id) ?? 'rate-limited'})`,
        },
      };
    }
    const res = await fn();
    if (res.health.state === 'degraded') breaker.recordFailure(id, res.health.message ?? 'Error');
    else breaker.recordSuccess(id);
    return res;
  };

  // Run Tier-1 ticketing/cinema APIs and Tier-2 Gemini + Google Search Grounding gap-filler in parallel.
  const [sg, tm, alamo, gemini] = await Promise.all([
    runGuarded('seatgeek', 'SeatGeek', 'SeatGeek', 'api', () =>
      fetchSeatGeek({ postalCode, radiusMiles, category, partySize }, process.env.SEATGEEK_CLIENT_ID),
    ),
    runGuarded('ticketmaster', 'Ticketmaster', 'Ticketmaster', 'api', () =>
      fetchTicketmaster({ postalCode, radiusMiles, category, partySize }, process.env.TICKETMASTER_API_KEY),
    ),
    runGuarded('alamo', 'Alamo', 'Alamo Drafthouse Cinema', 'api', () =>
      fetchAlamoMarket({ postalCode, category, partySize }, alamoLive),
    ),
    runGuarded('gemini_search', 'Google Search', 'Google Search (Gemini Grounded)', 'search_grounding', () =>
      fetchGeminiSearchGrounding({ postalCode, radiusMiles, category, partySize }, process.env.GEMINI_API_KEY),
    ),
  ]);

  // Tier-1 sources come first so dedupeOccurrences always preserves live seat maps & listings while Gemini fills gaps.
  const liveItems = [...alamo.items, ...sg.items, ...tm.items, ...gemini.items];
  const hasLiveMovies = liveItems.some((i) => i.category === 'movie');
  const fallbackCinema =
    !hasLiveMovies && category !== 'concert' && category !== 'live_theater'
      ? demo.occurrences.filter((o) => o.category === 'movie')
      : [];

  const merged = dedupeOccurrences([...liveItems, ...fallbackCinema], partySize);

  const response: SearchResponse = {
    query: { postalCode, radiusMiles, category, partySize },
    mode: liveItems.length > 0 && fallbackCinema.length > 0 ? 'hybrid' : liveItems.length > 0 ? 'live' : 'demo',
    generatedAt: new Date().toISOString(),
    providers: [
      alamo.health,
      sg.health,
      tm.health,
      gemini.health,
      ...demo.providers.filter((p) => !['alamo', 'seatgeek', 'ticketmaster', 'gemini_search'].includes(p.providerId)),
    ],
    days: rollupByDay(merged),
    occurrences: merged,
  };

  cache.set(cacheKey, response, TTL.DISCOVERY_MS);
  return c.json(response);
});

/** On-demand Tier-1 seat-map hydration for Alamo or AMC performances with 90s TTL cache. */
app.get('/api/seatmap/:provider/:venueId/:sessionId', async (c) => {
  const { provider, venueId, sessionId } = c.req.param();
  const partySize = Math.max(1, Math.min(8, Number(c.req.query('partySize') || 2)));
  const key = `seatmap:${provider}:${venueId}:${sessionId}:${partySize}`;
  const cached = cache.get(key);
  if (cached) return c.json(cached);

  try {
    if (provider === 'alamo' && process.env.ENABLE_LIVE_ALAMO === '1') {
      const data = await fetchAlamoSeatMap(venueId, sessionId, partySize);
      if (!data) return c.json({ error: 'Seat map unavailable' }, 404);
      cache.set(key, data, TTL.SEAT_MAP_MS);
      return c.json(data);
    }
    if (provider === 'amc' && process.env.AMC_VENDOR_KEY) {
      const data = await fetchAmcSeatMap(venueId, sessionId, process.env.AMC_VENDOR_KEY, partySize);
      cache.set(key, data, TTL.SEAT_MAP_MS);
      return c.json(data);
    }
    return c.json({ error: `Live seat map provider "${provider}" is not configured on this server.` }, 501);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Seat map lookup failed' }, 502);
  }
});

/** Forward live ticketing URL inspection to the standalone Python bucketseat-mcp FastAPI bridge. */
app.post('/api/mcp/inspect', async (c) => {
  const bridgeUrl = (process.env.MCP_BRIDGE_URL || 'http://127.0.0.1:8788').replace(/\/$/, '');
  const body = await c.req.json().catch(() => ({}));
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const auth = c.req.header('authorization');
  const apiKey = c.req.header('x-api-key');
  if (auth) headers.Authorization = auth;
  if (apiKey) headers['X-API-Key'] = apiKey;
  try {
    const res = await fetch(`${bridgeUrl}/api/mcp/inspect`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(22_000),
    });
    const data = await res.json();
    return c.json(data, res.status as 200);
  } catch (err) {
    return c.json(
      {
        outcome: 'degraded',
        message:
          `BucketSeat MCP bridge is not reachable at ${bridgeUrl}. ` +
          `Start it with: bucketseat-mcp --transport bridge --port 8788 (${err instanceof Error ? err.message : 'offline'}).`,
      },
      503,
    );
  }
});

/** Forward read-only Chrome CDP ticketing tab discovery to bucketseat-mcp. */
app.get('/api/mcp/tabs', async (c) => {
  const bridgeUrl = (process.env.MCP_BRIDGE_URL || 'http://127.0.0.1:8788').replace(/\/$/, '');
  const headers: Record<string, string> = {};
  const auth = c.req.header('authorization');
  const apiKey = c.req.header('x-api-key');
  if (auth) headers.Authorization = auth;
  if (apiKey) headers['X-API-Key'] = apiKey;
  try {
    const res = await fetch(`${bridgeUrl}/api/mcp/tabs`, { headers, signal: AbortSignal.timeout(5000) });
    const data = await res.json();
    return c.json(data, res.status as 200);
  } catch {
    return c.json({ outcome: 'degraded', tabs: [] }, 503);
  }
});

export default app;
