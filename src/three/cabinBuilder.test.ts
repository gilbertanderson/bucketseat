import { describe, expect, it } from 'vitest';
import { computeCabinMetrics, isCabinTemplate, scoreSeatCell } from '../../shared/scoring';
import {
  buildAircraftSeatMap,
  buildTrainSeatMap,
  buildTransportDemoData,
  resolveAreaAirport,
} from '../../shared/transportData';
import {
  buildAircraftSeatGeometries,
  buildTrainSeatGeometries,
  cabinSeatWorldPosition,
  resolveCabinPreset,
} from './CabinBuilder';

const DEMO_SOURCE = {
  providerId: 'duffel' as const,
  label: 'Duffel',
  fullName: 'Duffel Air Seat Maps',
  supplied: ['aircraft cabin map'],
  tier: 'seat_map' as const,
  checkedAt: '2026-12-17T00:00:00.000Z',
  fromCache: false,
};

describe('CabinBuilder presets, geometry, and positioning', () => {
  it('resolves presets for all 4 aircraft models and 3 train consists', () => {
    const models = ['A321neo', 'B787-9', 'B737-MAX8', 'E175'] as const;
    for (const modelCode of models) {
      const grid = buildAircraftSeatMap({
        id: `test-${modelCode}`,
        modelCode,
        operator: 'TestAir',
        routeLabel: 'AUS → JFK',
        basePrice: 200,
        source: DEMO_SOURCE,
      });
      const preset = resolveCabinPreset(grid);
      expect(preset.id).toBe(modelCode);
      expect(isCabinTemplate(grid.venueTemplate)).toBe(true);
      const geos = buildAircraftSeatGeometries(preset);
      expect(geos.upholstery.attributes.position.count).toBeGreaterThan(0);
      expect(geos.frame.attributes.position.count).toBeGreaterThan(0);
      expect(geos.upholstery.boundingSphere).not.toBeNull();
      geos.upholstery.dispose();
      geos.frame.dispose();
    }

    const trains = ['ACELA', 'REGIONAL', 'SUPERLINER'] as const;
    for (const modelCode of trains) {
      const grid = buildTrainSeatMap({
        id: `test-${modelCode}`,
        modelCode,
        operator: 'Amtrak',
        routeLabel: 'WAS → NYP',
        basePrice: 120,
        source: { ...DEMO_SOURCE, providerId: 'amtrak_gtfs', label: 'Amtrak GTFS' },
      });
      const preset = resolveCabinPreset(grid);
      expect(preset.id).toBe(modelCode);
      const geos = buildTrainSeatGeometries(preset);
      expect(geos.upholstery.attributes.position.count).toBeGreaterThan(0);
      expect(geos.frame.attributes.position.count).toBeGreaterThan(0);
      geos.upholstery.dispose();
      geos.frame.dispose();
    }
  });

  it('orients backward-facing train seats with facingYaw === Math.PI and opposite lookTarget Z', () => {
    const grid = buildTrainSeatMap({
      id: 'acela-dir',
      modelCode: 'ACELA',
      operator: 'Amtrak',
      routeLabel: 'WAS → NYP',
      basePrice: 129,
      source: { ...DEMO_SOURCE, providerId: 'amtrak_gtfs', label: 'Amtrak GTFS' },
    });
    const preset = resolveCabinPreset(grid);
    const forwardSeat = grid.cells.find((c) => c.state !== 'aisle' && c.facing === 'forward')!;
    const backwardSeat = grid.cells.find((c) => c.state !== 'aisle' && c.facing === 'backward')!;

    const fPose = cabinSeatWorldPosition(forwardSeat, grid, preset);
    const bPose = cabinSeatWorldPosition(backwardSeat, grid, preset);
    expect(fPose.facingYaw).toBe(0);
    expect(fPose.lookTarget[2]).toBeLessThan(fPose.eye[2]);
    expect(bPose.facingYaw).toBe(Math.PI);
    expect(bPose.lookTarget[2]).toBeGreaterThan(bPose.eye[2]);
  });
});

describe('Cabin ergonomic scoring, misaligned windows, and demo feed', () => {
  it('flags misaligned wall seats as Obstructed and rewards extra-legroom aligned windows', () => {
    const grid = buildAircraftSeatMap({
      id: 'a321-score',
      modelCode: 'A321neo',
      operator: 'JetBlue',
      routeLabel: 'AUS → JFK',
      basePrice: 189,
      source: DEMO_SOURCE,
    });
    const wallSeat = grid.cells.find((c) => c.windowAlignment === 'wall')!;
    const firstWindow = grid.cells.find((c) => c.cabinClass === 'first' && c.windowAlignment === 'aligned')!;

    const wallMetrics = computeCabinMetrics(wallSeat, grid);
    const firstMetrics = computeCabinMetrics(firstWindow, grid);
    expect(wallMetrics.windowAlignment).toBe('Wall / Pillar');
    expect(wallMetrics.cabinBand).toBe('Obstructed');
    expect(firstMetrics.tallKneeStatus).toBe('Spacious');
    expect(firstMetrics.cabinBand).toBe('Optimal');

    const wallScore = scoreSeatCell(wallSeat, grid.rows, grid.cols);
    const firstScore = scoreSeatCell(firstWindow, grid.rows, grid.cols);
    expect(firstScore.score).toBeGreaterThan(wallScore.score);
  });

  it('produces all 4 flights and 3 trains with valid airport lookup', () => {
    expect(resolveAreaAirport('78724').iata).toBe('AUS');
    expect(resolveAreaAirport('20190').iata).toBe('IAD');
    expect(resolveAreaAirport('10001').iata).toBe('JFK');
    expect(resolveAreaAirport('94105').iata).toBe('SFO');

    const data = buildTransportDemoData({ postalCode: '78724', category: 'all', partySize: 2 });
    const flights = data.occurrences.filter((o) => o.category === 'flight');
    const trains = data.occurrences.filter((o) => o.category === 'train');
    expect(flights).toHaveLength(4);
    expect(trains).toHaveLength(3);
  });
});
