import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { dedupeOccurrences, rollupByDay } from '../shared/dedupe';
import { buildAustinDemoResponse } from '../shared/demoData';
import type { Category, SearchResponse } from '../shared/schema';
import { fetchSeatGeek } from './adapters/seatgeek';
import { fetchTicketmaster } from './adapters/ticketmaster';
import { TTL, TtlCache } from './cache';

const cache = new TtlCache(150);

export const app = new Hono();

app.use('/api/*', cors());

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    service: 'bucketseat-aggregator',
    configuredProviders: {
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

  const hasLiveKeys = Boolean(process.env.SEATGEEK_CLIENT_ID || process.env.TICKETMASTER_API_KEY);
  const demo = buildAustinDemoResponse({ postalCode, radiusMiles, category, partySize });

  if (!hasLiveKeys) {
    cache.set(cacheKey, demo, TTL.SEAT_MAP_MS);
    return c.json(demo);
  }

  const [sg, tm] = await Promise.all([
    fetchSeatGeek({ postalCode, radiusMiles, category, partySize }, process.env.SEATGEEK_CLIENT_ID),
    fetchTicketmaster({ postalCode, radiusMiles, category, partySize }, process.env.TICKETMASTER_API_KEY),
  ]);

  const liveItems = [...sg.items, ...tm.items];
  // Keep cinema snapshot alongside live concert providers until live cinema vendor keys are configured.
  const cinemaItems = category === 'concert' ? [] : demo.occurrences.filter((o) => o.category === 'movie');
  const merged = dedupeOccurrences([...liveItems, ...cinemaItems], partySize);

  const response: SearchResponse = {
    query: { postalCode, radiusMiles, category, partySize },
    mode: liveItems.length > 0 && cinemaItems.length > 0 ? 'hybrid' : liveItems.length > 0 ? 'live' : 'demo',
    generatedAt: new Date().toISOString(),
    providers: [
      sg.health,
      tm.health,
      ...demo.providers.filter((p) => p.providerId !== 'seatgeek' && p.providerId !== 'ticketmaster'),
    ],
    days: rollupByDay(merged),
    occurrences: merged,
  };

  cache.set(cacheKey, response, TTL.DISCOVERY_MS);
  return c.json(response);
});

export default app;
