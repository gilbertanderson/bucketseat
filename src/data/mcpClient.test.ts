import { describe, expect, it, vi } from 'vitest';
import { buildAustinDemoResponse } from '../../shared/demoData';
import { detectOmniboxIntent, resolveOmniboxInput } from './mcpClient';

describe('BucketSeat MCP v2 omnibox client', () => {
  const demoOccs = buildAustinDemoResponse({ partySize: 2 }).occurrences;

  it('classifies StubHub Spurs URLs, flights, trains, demo URIs, and excludes F1', () => {
    const spursUrl =
      'https://www.stubhub.com/san-antonio-spurs-san-antonio-tickets-12-27-2026/event/161713862/?quantity=2&sections=149077&ticketClasses=329';
    const urlIntent = detectOmniboxIntent(spursUrl);
    expect(urlIntent.kind).toBe('ticketing_url');
    expect(urlIntent.section).toBe('207');
    expect(urlIntent.quantity).toBe(2);

    const flightIntent = detectOmniboxIntent('DL402');
    expect(flightIntent.kind).toBe('flight_number');
    expect(flightIntent.carrierCode).toBe('DL');
    expect(flightIntent.tripNumber).toBe('402');

    const trainIntent = detectOmniboxIntent('Acela 2154');
    expect(trainIntent.kind).toBe('train_number');
    expect(trainIntent.tripNumber).toBe('2154');

    expect(detectOmniboxIntent('demo://cinema').kind).toBe('demo_uri');
    expect(detectOmniboxIntent('F1 Austin Grand Prix').kind).toBe('f1_excluded');
    expect(detectOmniboxIntent('Khruangbin').kind).toBe('search_query');
  });

  it('resolves StubHub Spurs URL, DL402, Acela 2154, and F1 offline with zero fetch calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const spursUrl =
      'https://www.stubhub.com/san-antonio-spurs-san-antonio-tickets-12-27-2026/event/161713862/?quantity=2&sections=149077&ticketClasses=329';
    const sportsRes = await resolveOmniboxInput(spursUrl, { partySize: 2, existingOccurrences: demoOccs });
    expect(sportsRes.ok).toBe(true);
    expect(sportsRes.matchedOccurrenceId).toBe('spurs-hawks-arena');
    expect(sportsRes.initialSection).toBe('207');

    const flRes = await resolveOmniboxInput('DL402', { partySize: 2 });
    expect(flRes.ok).toBe(true);
    expect(flRes.occurrence?.category).toBe('flight');
    expect(flRes.occurrence?.venue.venueTemplate).toBe('aircraft');

    const trRes = await resolveOmniboxInput('Acela 2154', { partySize: 2 });
    expect(trRes.ok).toBe(true);
    expect(trRes.occurrence?.category).toBe('train');
    expect(trRes.occurrence?.venue.venueTemplate).toBe('train');

    const f1Res = await resolveOmniboxInput('F1 Austin Grand Prix', { partySize: 2 });
    expect(f1Res.ok).toBe(false);
    expect(f1Res.message).toMatch(/temporary seating/i);

    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('adapts bucketseat-mcp /api/mcp/resolve captcha_blocked response honestly when bridgeUrl is set', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          outcome: 'captcha_blocked',
          inputKind: 'ticketing_url',
          rawInput: 'https://www.stubhub.com/san-antonio-spurs/event/161713862/?sections=149077',
          category: 'sports',
          venueTemplate: 'arena',
          providerId: 'stubhub',
          providerName: 'StubHub',
          transport: 'playwright_session',
          title: 'San Antonio Spurs',
          venueName: 'Frost Bank Center',
          bookingUrl: 'https://www.stubhub.com/san-antonio-spurs/event/161713862/',
          resolvedSection: '207',
          message: 'CAPTCHA detected.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await resolveOmniboxInput('https://www.stubhub.com/san-antonio-spurs/event/161713862/?sections=149077', {
      partySize: 2,
      bridgeUrl: 'http://127.0.0.1:8788',
      existingOccurrences: demoOccs,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(res.ok).toBe(true);
    expect(res.viaBridge).toBe(true);
    expect(res.severity).toBe('warning');
    expect(res.initialSection).toBe('207');
    expect(res.message).toMatch(/CAPTCHA/i);
    fetchSpy.mockRestore();
  });
});
