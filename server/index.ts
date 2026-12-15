import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { dedupeOccurrences, rollupByDay } from '../shared/dedupe';
import { buildAustinDemoResponse } from '../shared/demoData';
import type { Category, ProviderHealth, SearchResponse } from '../shared/schema';
import { fetchAlamoMarket, fetchAlamoSeatMap } from './adapters/alamo';
import { fetchAmcSeatMap } from './adapters/amc';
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
    priority: ['mcp', 'api', 'scrape'],
    configuredProviders: {
      alamoLive: process.env.ENABLE_LIVE_ALAMO === '1',
      seatgeek: Boolean(process.env.SEATGEEK_CLIENT_ID),
      ticketmaster: Boolean(process.env.TICKETMASTER_API_KEY),
      amc: Boolean(process.env.AMC_VENDOR_KEY),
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
  const hasLiveKeys = Boolean(alamoLive || process.env.SEATGEEK_CLIENT_ID || process.env.TICKETMASTER_API_KEY);
  const demo = buildAustinDemoResponse({ postalCode, radiusMiles, category, partySize });

  if (!hasLiveKeys) {
    cache.set(cacheKey, demo, TTL.SEAT_MAP_MS);
    return c.json(demo);
  }

  const runGuarded = async (
    id: ProviderHealth['providerId'],
    label: string,
    fullName: string,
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
          transport: 'api',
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

  const [sg, tm, alamo] = await Promise.all([
    runGuarded('seatgeek', 'SeatGeek', 'SeatGeek', () =>
      fetchSeatGeek({ postalCode, radiusMiles, category, partySize }, process.env.SEATGEEK_CLIENT_ID),
    ),
    runGuarded('ticketmaster', 'Ticketmaster', 'Ticketmaster', () =>
      fetchTicketmaster({ postalCode, radiusMiles, category, partySize }, process.env.TICKETMASTER_API_KEY),
    ),
    runGuarded('alamo', 'Alamo', 'Alamo Drafthouse Cinema', () =>
      fetchAlamoMarket({ postalCode, category, partySize }, alamoLive),
    ),
  ]);

  const liveItems = [...sg.items, ...tm.items, ...alamo.items];
  const fallbackCinema =
    alamo.items.length === 0 && category !== 'concert' && category !== 'live_theater'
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
      ...demo.providers.filter((p) => !['alamo', 'seatgeek', 'ticketmaster'].includes(p.providerId)),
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

export default app;
