import { describe, expect, it } from 'vitest';
import { buildDemoSeatMap } from '../../shared/demoData';
import type { SeatMapGrid } from '../../shared/schema';
import { AUDITORIUM_PRESETS, buildCinemaSeatGeometries, type AuditoriumPresetId } from '../three/AuditoriumBuilder';
import {
  buildPatronSilhouetteGeometry,
  clampHudPose,
  computeCrowdObstruction,
  computeHudDistanceScale,
  computeImmersionVisuals,
  findBetterSeatUpgrade,
  seatHash,
} from './xrSpatial';

const DEMO_SOURCE = {
  providerId: 'alamo' as const,
  label: 'Alamo',
  fullName: 'Alamo Drafthouse Cinema',
  supplied: ['live seat map'],
  tier: 'seat_map' as const,
  checkedAt: '2026-12-23T00:00:00Z',
  fromCache: false,
};

describe('xrSpatial HUD ergonomics', () => {
  it('clamps HUD distance to [0.45, 2.2]m and scales monotonically', () => {
    const min = computeHudDistanceScale(0.1);
    const mid = computeHudDistanceScale(0.72);
    const far = computeHudDistanceScale(1.6);
    const max = computeHudDistanceScale(9.0);

    expect(min.distanceM).toBe(0.45);
    expect(mid.distanceM).toBe(0.72);
    expect(mid.scale).toBeCloseTo(1, 3);
    expect(max.distanceM).toBe(2.2);
    expect(min.scale).toBeLessThan(mid.scale);
    expect(mid.scale).toBeLessThan(far.scale);
    expect(far.scale).toBeLessThan(max.scale);
  });

  it('clamps HUD pose distance, pitch, and keeps panel ahead of viewer', () => {
    const behind = clampHudPose({ x: 0.1, y: 0, z: 0.8 });
    expect(behind[2]).toBeLessThanOrEqual(-0.25);

    const tooClose = clampHudPose({ x: 0, y: 0, z: -0.05 });
    expect(Math.hypot(tooClose[0], tooClose[1], tooClose[2])).toBeGreaterThanOrEqual(0.449);

    const tooFar = clampHudPose({ x: 0, y: 0, z: -5.0 });
    expect(Math.hypot(tooFar[0], tooFar[1], tooFar[2])).toBeLessThanOrEqual(2.201);

    const highPitch = clampHudPose({ x: 0, y: 5.0, z: -0.5 });
    const pitchUpDeg = (Math.atan2(highPitch[1], Math.hypot(highPitch[0], highPitch[2])) * 180) / Math.PI;
    expect(pitchUpDeg).toBeLessThanOrEqual(35.1);

    const lowPitch = clampHudPose({ x: 0, y: -5.0, z: -0.5 });
    const pitchDownDeg = (Math.atan2(lowPitch[1], Math.hypot(lowPitch[0], lowPitch[2])) * 180) / Math.PI;
    expect(pitchDownDeg).toBeGreaterThanOrEqual(-45.1);
  });
});

describe('computeImmersionVisuals', () => {
  it('returns full solid shell when not in MR', () => {
    expect(computeImmersionVisuals(0, false, false)).toEqual({
      shellOpacity: 1,
      showShell: true,
      riserOpacity: 1,
      beamOpacity: 1,
      backdropOpacity: 0,
      ambientScale: 1,
    });
  });

  it('strips shell and backdrop in 1:20 dollhouse MR mode', () => {
    expect(computeImmersionVisuals(1, true, true)).toEqual({
      shellOpacity: 0,
      showShell: false,
      riserOpacity: 1,
      beamOpacity: 0,
      backdropOpacity: 0,
      ambientScale: 1,
    });
  });

  it('smoothly transitions MR passthrough from 0 to 0.5 to 1.0', () => {
    const v0 = computeImmersionVisuals(0, true, false);
    const v5 = computeImmersionVisuals(0.5, true, false);
    const v1 = computeImmersionVisuals(1, true, false);

    expect(v0.showShell).toBe(false);
    expect(v0.riserOpacity).toBeCloseTo(0.55, 4);
    expect(v0.beamOpacity).toBe(0);
    expect(v0.backdropOpacity).toBe(0);
    expect(v0.ambientScale).toBe(1);

    expect(v5.showShell).toBe(true);
    expect(v5.shellOpacity).toBeCloseTo(0.5, 4);
    expect(v5.riserOpacity).toBeGreaterThan(v0.riserOpacity);
    expect(v5.riserOpacity).toBeLessThan(v1.riserOpacity);
    expect(v5.beamOpacity).toBeGreaterThan(0);
    expect(v5.beamOpacity).toBeLessThan(1);
    expect(v5.backdropOpacity).toBeCloseTo(0.47, 4);

    expect(v1.shellOpacity).toBe(1);
    expect(v1.riserOpacity).toBe(1);
    expect(v1.beamOpacity).toBe(1);
    expect(v1.backdropOpacity).toBeCloseTo(0.94, 4);
    expect(v1.ambientScale).toBeCloseTo(0.55, 4);
  });
});

describe('computeCrowdObstruction', () => {
  const cinemaGrid = buildDemoSeatMap({
    id: 'crowd-cinema',
    rows: 8,
    cols: 11,
    pattern: 'plenty',
    basePrice: 18,
    source: DEMO_SOURCE,
  });

  it('returns zero obstruction for off mode and front row seats', () => {
    const mid = cinemaGrid.cells.find((c) => c.rowIndex === 4 && c.colIndex === 5)!;
    const front = cinemaGrid.cells.find((c) => c.rowIndex === 0 && c.colIndex === 5)!;
    expect(computeCrowdObstruction(mid, cinemaGrid, AUDITORIUM_PRESETS.standard_stadium, 'off').occludedPct).toBe(0);
    expect(computeCrowdObstruction(front, cinemaGrid, AUDITORIUM_PRESETS.standard_stadium, 'tall_ahead').occludedPct).toBe(0);
  });

  it('shows steeper IMAX rake has less or equal occlusion than flatter indie rake', () => {
    const seat = cinemaGrid.cells.find((c) => c.rowIndex === 4 && c.colIndex === 5)!;
    const imax = computeCrowdObstruction(seat, cinemaGrid, AUDITORIUM_PRESETS.imax_plf, 'tall_ahead');
    const indie = computeCrowdObstruction(seat, cinemaGrid, AUDITORIUM_PRESETS.intimate_indie, 'tall_ahead');
    expect(imax.occludedPct).toBeLessThanOrEqual(indie.occludedPct);
    expect(imax.hasFrontPatron).toBe(true);
    expect(imax.label).toBeTruthy();
  });

  it('marks standing patrons in arena/hall tall_ahead mode with higher occlusion than seated crowd', () => {
    const arenaGrid: SeatMapGrid = { ...cinemaGrid, venueTemplate: 'arena', cells: cinemaGrid.cells.map((c) => ({ ...c })) };
    const seat = arenaGrid.cells.find((c) => c.rowIndex === 4 && c.colIndex === 5)!;
    const front = arenaGrid.cells.find((c) => c.rowIndex === 3 && c.colIndex === 5)!;
    front.state = 'taken';

    const seated = computeCrowdObstruction(seat, arenaGrid, AUDITORIUM_PRESETS.imax_plf, 'crowd');
    const tallStanding = computeCrowdObstruction(seat, arenaGrid, AUDITORIUM_PRESETS.imax_plf, 'tall_ahead');

    expect(seated.standing).toBe(false);
    expect(tallStanding.standing).toBe(true);
    expect(tallStanding.occludedPct).toBeGreaterThan(seated.occludedPct);
    expect(tallStanding.label).toContain('standing');
  });
});

describe('findBetterSeatUpgrade', () => {
  const grid = buildDemoSeatMap({
    id: 'upgrade-test',
    rows: 8,
    cols: 12,
    pattern: 'plenty',
    basePrice: 18,
    source: DEMO_SOURCE,
  });
  const preset = AUDITORIUM_PRESETS.standard_stadium;

  it('finds a meaningful upgrade from a poor front corner seat', () => {
    const poorSeat = grid.cells.find((c) => c.rowIndex === 0 && c.colIndex === 0 && c.state === 'open')
      ?? grid.cells.find((c) => c.rowIndex === 0 && c.state === 'open')!;
    const upgrade = findBetterSeatUpgrade(poorSeat.id, grid, preset);
    expect(upgrade).not.toBeNull();
    expect(upgrade!.seatId).not.toBe(poorSeat.id);
    expect(upgrade!.scoreDelta).toBeGreaterThanOrEqual(3);
  });

  it('returns null when already sitting in the top open seat', () => {
    const bestSeed = grid.cells.find((c) => c.rowIndex === 5 && c.colIndex === 6 && c.state === 'open');
    // Pick the actual highest-scoring seat via repeated upgrades to stay independent of demo pattern.
    let current = bestSeed?.id ?? grid.cells.find((c) => c.state === 'open')!.id;
    for (let i = 0; i < 4; i++) {
      const next = findBetterSeatUpgrade(current, grid, preset);
      if (!next) break;
      current = next.seatId;
    }
    expect(findBetterSeatUpgrade(current, grid, preset)).toBeNull();
  });
});

describe('instanced 3D geometry builders & seatHash', () => {
  it('builds valid merged patron silhouette geometry with positions and normals', () => {
    const geo = buildPatronSilhouetteGeometry();
    expect(geo.getAttribute('position').count).toBeGreaterThan(100);
    expect(geo.getAttribute('normal').count).toBe(geo.getAttribute('position').count);
    geo.computeBoundingBox();
    expect(geo.boundingBox!.max.y).toBeGreaterThan(1.2);
    geo.dispose();
  });

  it('builds valid merged cinema seat geometries for every auditorium preset', () => {
    const ids = Object.keys(AUDITORIUM_PRESETS) as AuditoriumPresetId[];
    expect(ids.length).toBe(4);
    for (const id of ids) {
      const { upholstery, armrests } = buildCinemaSeatGeometries(AUDITORIUM_PRESETS[id]);
      expect(upholstery.getAttribute('position').count).toBeGreaterThan(0);
      expect(upholstery.getAttribute('normal').count).toBe(upholstery.getAttribute('position').count);
      expect(armrests.getAttribute('position').count).toBeGreaterThan(0);
      expect(armrests.getAttribute('normal').count).toBe(armrests.getAttribute('position').count);
      upholstery.computeBoundingBox();
      armrests.computeBoundingBox();
      expect(upholstery.boundingBox!.max.y).toBeGreaterThan(0.8);
      expect(armrests.boundingBox!.max.x).toBeGreaterThan(0.3);
      upholstery.dispose();
      armrests.dispose();
    }
  });

  it('produces deterministic [0, 1) seatHash values', () => {
    const a = seatHash(2, 5);
    expect(a).toBe(seatHash(2, 5));
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
    expect(a).not.toBe(seatHash(2, 6));
  });
});
