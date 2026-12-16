import { describe, expect, it } from 'vitest';
import { app } from '../../server/index';
import { fetchMovieGluPurchaseLink, fetchMovieGluShowtimes, readMovieGluConfig } from '../../server/adapters/movieglu';
import { buildMovieGluFallbackResponse } from '../../shared/moviegluFallback';
import { buildDemoSeatMap } from '../../shared/demoData';
import {
  AUDITORIUM_PRESETS,
  buildAuditoriumThreeGroup,
  computeAuditoriumDimensions,
  rankBestGroupSeats,
  resolveAuditoriumPreset,
} from '../three/AuditoriumBuilder';

describe('MovieGlu adapter & fallback dataset', () => {
  it('returns null config when MOVIEGLU_API_KEY is missing', () => {
    expect(readMovieGluConfig({})).toBeNull();
  });

  it('falls back gracefully to Northern Virginia cinemas when MOVIEGLU_API_KEY is missing', async () => {
    const res = await fetchMovieGluShowtimes({ postalCode: '20190', partySize: 2 }, {});
    expect(res.isFallback).toBe(true);
    expect(res.health.state).toBe('demo');
    const cinemaNames = new Set(res.items.map((i) => i.venue.name));
    expect(cinemaNames.has('LOOK Dine-In Cinemas Reston')).toBe(true);
    expect(cinemaNames.has('Regal Laurel Towne Centre')).toBe(true);
    expect(cinemaNames.has('Alamo Drafthouse One Loudoun')).toBe(true);
  });

  it('serves /api/showtimes and /api/checkout-link on the Hono server in fallback mode', async () => {
    const showRes = await app.request('http://localhost/api/showtimes?postalCode=20190&partySize=2');
    expect(showRes.status).toBe(200);
    const showJson = (await showRes.json()) as {
      mode: string;
      meta: { isFallback: boolean; reason: string };
      occurrences: Array<{ id: string; venue: { name: string } }>;
    };
    expect(showJson.mode).toBe('demo');
    expect(showJson.meta.isFallback).toBe(true);
    expect(showJson.occurrences.length).toBeGreaterThanOrEqual(5);

    const checkoutRes = await app.request('http://localhost/api/checkout-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cinemaId: 'movieglu-look-reston',
        cinemaName: 'LOOK Dine-In Cinemas Reston',
        filmId: 'mg-film-dune3',
        date: '2026-12-16',
        time: '19:00',
        seats: ['D-5', 'D-6'],
      }),
    });
    expect(checkoutRes.status).toBe(200);
    const checkoutJson = (await checkoutRes.json()) as { url: string; isFallback: boolean };
    expect(checkoutJson.isFallback).toBe(true);
    expect(checkoutJson.url).toContain('lookcinemas.com');
  });

  it('returns fallback checkout link when MovieGlu credentials are absent', async () => {
    const link = await fetchMovieGluPurchaseLink({
      cinemaName: 'Alamo Drafthouse One Loudoun',
      filmId: 'mg-film-odyssey',
      date: '2026-12-16',
      time: '18:45',
      seats: ['E-6', 'E-7'],
    }, {});
    expect(link.isFallback).toBe(true);
    expect(link.url).toContain('drafthouse.com');
  });
});

describe('AuditoriumBuilder presets & group sightline ranker', () => {
  it('resolves format-specific presets from tags and venue names', () => {
    expect(resolveAuditoriumPreset(['IMAX', 'Laser'], 'Regal Laurel Towne Centre').id).toBe('imax_plf');
    expect(resolveAuditoriumPreset(['Dine-In'], 'LOOK Dine-In Cinemas Reston').id).toBe('dine_in_recliner');
    expect(resolveAuditoriumPreset(['Indie'], 'Angelika Film Center').id).toBe('intimate_indie');
    expect(resolveAuditoriumPreset(['Standard'], 'Multiplex 12').id).toBe('standard_stadium');
  });

  it('builds Three.js auditorium group and ranks contiguous group seats', () => {
    const fb = buildMovieGluFallbackResponse({ postalCode: '20190', partySize: 2 });
    const imaxOcc = fb.occurrences.find((o) => o.formatTags.includes('IMAX'))!;
    const grid = imaxOcc.offers[0].seatMap!;
    const preset = AUDITORIUM_PRESETS.imax_plf;

    const dims = computeAuditoriumDimensions(grid, preset);
    expect(dims.screenW).toBeGreaterThan(10);

    const group = buildAuditoriumThreeGroup(grid, preset);
    expect(group.name).toBe('auditorium-imax_plf');
    expect(group.children.length).toBe(1 + grid.rows);

    const ranked = rankBestGroupSeats(grid, 2, preset);
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked[0].seatIds.length).toBe(2);
    expect(ranked[0].score).toBeGreaterThanOrEqual(ranked[ranked.length - 1].score);
  });

  it('respects partySize when ranking contiguous seats', () => {
    const source = {
      providerId: 'movieglu' as const,
      label: 'MovieGlu',
      fullName: 'MovieGlu',
      supplied: ['seat map'],
      tier: 'seat_map' as const,
      checkedAt: new Date().toISOString(),
      fromCache: false,
    };
    const grid = buildDemoSeatMap({
      id: 'test-grid',
      rows: 8,
      cols: 12,
      pattern: 'plenty',
      basePrice: 18,
      source,
    });
    const ranked4 = rankBestGroupSeats(grid, 4, AUDITORIUM_PRESETS.standard_stadium);
    expect(ranked4.length).toBeGreaterThan(0);
    expect(ranked4[0].seatIds.length).toBe(4);
  });
});
