import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SeatCell, SeatMapGrid } from '../../shared/schema';
import { scoreSeatCell } from '../../shared/scoring';
import {
  computeAuditoriumDimensions,
  computePresetOpticalMetrics,
  rankBestGroupSeats,
  seatWorldPosition,
  type AuditoriumPreset,
} from '../three/AuditoriumBuilder';

export type CrowdMode = 'off' | 'crowd' | 'tall_ahead';

const HUD_DEFAULT_DISTANCE = 0.72;
const HUD_MIN_DISTANCE = 0.45;
const HUD_MAX_DISTANCE = 2.2;
const HUD_MIN_PITCH_RAD = (-45 * Math.PI) / 180;
const HUD_MAX_PITCH_RAD = (35 * Math.PI) / 180;
const HUD_MIN_FRONT_Z = -0.25;

/**
 * Clamp HUD distance and scale it sub-linearly so apparent angular text legibility stays steady
 * when moving the floating panel closer or farther in VR/MR.
 */
export function computeHudDistanceScale(distanceM: number): { distanceM: number; scale: number } {
  const safe = Number.isFinite(distanceM) ? distanceM : HUD_DEFAULT_DISTANCE;
  const clamped = Math.max(HUD_MIN_DISTANCE, Math.min(HUD_MAX_DISTANCE, safe));
  const scale = Number(Math.pow(clamped / HUD_DEFAULT_DISTANCE, 0.85).toFixed(4));
  return { distanceM: clamped, scale };
}

/**
 * Clamp a floating XR HUD pose relative to the viewer head so it never clips behind the camera,
 * vanishes out of reach, or forces steep neck angles.
 */
export function clampHudPose(pose: { x: number; y: number; z: number }): [number, number, number] {
  let x = Number.isFinite(pose.x) ? pose.x : -0.48;
  let y = Number.isFinite(pose.y) ? pose.y : -0.34;
  let z = Number.isFinite(pose.z) ? pose.z : -0.64;

  // Keep panel ahead of viewer so it stays comfortably reachable in front.
  if (z > HUD_MIN_FRONT_Z) z = HUD_MIN_FRONT_Z;

  const horiz = Math.max(1e-4, Math.hypot(x, z));
  const rawPitch = Math.atan2(y, horiz);
  const pitch = Math.max(HUD_MIN_PITCH_RAD, Math.min(HUD_MAX_PITCH_RAD, rawPitch));
  const rawDist = Math.hypot(x, y, z);
  const dist = Math.max(HUD_MIN_DISTANCE, Math.min(HUD_MAX_DISTANCE, rawDist));

  const targetHoriz = Math.cos(pitch) * dist;
  const scaleH = targetHoriz / horiz;
  x *= scaleH;
  z *= scaleH;
  y = Math.sin(pitch) * dist;

  if (z > HUD_MIN_FRONT_Z) {
    z = HUD_MIN_FRONT_Z;
    const clampedHoriz = Math.max(1e-4, Math.hypot(x, z));
    const maxAbsY = Math.tan(HUD_MAX_PITCH_RAD) * clampedHoriz;
    const minY = Math.tan(HUD_MIN_PITCH_RAD) * clampedHoriz;
    y = Math.max(minY, Math.min(maxAbsY, y));
  }

  return [Number(x.toFixed(4)), Number(y.toFixed(4)), Number(z.toFixed(4))];
}

export interface ImmersionVisuals {
  shellOpacity: number;
  showShell: boolean;
  riserOpacity: number;
  beamOpacity: number;
  backdropOpacity: number;
  ambientScale: number;
}

/**
 * Map a single-session MR <-> VR immersion dial (0..1) into scene opacities and lighting weights.
 * Keeps `immersive-ar` passthrough alive while letting visitors smoothly darken the real room.
 */
export function computeImmersionVisuals(
  immersion: number,
  isMR: boolean,
  dollhouseMode: boolean,
): ImmersionVisuals {
  if (!isMR) {
    return {
      shellOpacity: 1,
      showShell: true,
      riserOpacity: 1,
      beamOpacity: 1,
      backdropOpacity: 0,
      ambientScale: 1,
    };
  }
  if (dollhouseMode) {
    return {
      shellOpacity: 0,
      showShell: false,
      riserOpacity: 1,
      beamOpacity: 0,
      backdropOpacity: 0,
      ambientScale: 1,
    };
  }

  const t = Number.isFinite(immersion) ? Math.max(0, Math.min(1, immersion)) : 0;
  const shellOpacity = t <= 0.02 ? 0 : t;
  return {
    shellOpacity,
    showShell: t > 0.02,
    riserOpacity: 0.55 + 0.45 * t,
    beamOpacity: t <= 0.35 ? 0 : (t - 0.35) / 0.65,
    backdropOpacity: t * 0.94,
    ambientScale: 1 - 0.45 * t,
  };
}

export interface CrowdObstruction {
  occludedPct: number;
  hasFrontPatron: boolean;
  standing: boolean;
  label: string | null;
}

/**
 * Project a sightline ray from the viewer's seated eye over the head of the patron directly in front
 * onto the screen/stage vertical span to estimate real lower-edge occlusion.
 */
export function computeCrowdObstruction(
  cell: SeatCell,
  grid: SeatMapGrid,
  preset: AuditoriumPreset,
  mode: CrowdMode,
): CrowdObstruction {
  if (mode === 'off' || cell.rowIndex <= 0) {
    return { occludedPct: 0, hasFrontPatron: false, standing: false, label: null };
  }

  const front = grid.cells.find(
    (c) => c.rowIndex === cell.rowIndex - 1 && c.colIndex === cell.colIndex,
  );
  const hasFrontPatron =
    mode === 'tall_ahead'
      ? true
      : Boolean(front && front.state !== 'open' && front.state !== 'aisle');

  if (!hasFrontPatron) {
    return { occludedPct: 0, hasFrontPatron: false, standing: false, label: null };
  }

  const [, baseY, z] = seatWorldPosition(cell, grid.cols, preset);
  const eyeY = baseY + preset.eyeOffsetY;
  const frontY = 0.35 + (cell.rowIndex - 1) * preset.rowRise;
  const frontZ = z - preset.rowSpacing;

  const standing =
    mode === 'tall_ahead' &&
    (grid.venueTemplate === 'arena' || grid.venueTemplate === 'hall');
  const patronHeadTop = standing
    ? 1.88
    : mode === 'tall_ahead'
      ? preset.eyeOffsetY + 0.30
      : preset.eyeOffsetY + 0.13;
  const patronY = frontY + patronHeadTop;

  const dims = computeAuditoriumDimensions(grid, preset);
  const slope = (patronY - eyeY) / Math.max(0.05, z - frontZ);
  const blockedY = eyeY + slope * (z - dims.screenZ);
  const screenBottom = dims.screenY - dims.screenH / 2;
  const occludedPct = Math.round(
    Math.max(0, Math.min(100, ((blockedY - screenBottom) / dims.screenH) * 100)),
  );

  let label: string;
  if (occludedPct === 0) {
    label =
      mode === 'tall_ahead'
        ? standing
          ? 'Clears 6\'4" standing'
          : 'Clears 6\'4" ahead'
        : 'Clear over crowd';
  } else {
    label =
      mode === 'tall_ahead'
        ? standing
          ? `${occludedPct}% blocked (6'4" standing)`
          : `${occludedPct}% blocked (6'4" ahead)`
        : `${occludedPct}% lower edge blocked`;
  }

  return { occludedPct, hasFrontPatron: true, standing, label };
}

export interface SeatUpgradeCandidate {
  seatId: string;
  scoreDelta: number;
  newScore: number;
  label: string;
  kind: SeatCell['kind'];
}

function combinedSeatScore(cell: SeatCell, grid: SeatMapGrid, preset: AuditoriumPreset): number {
  const s = scoreSeatCell(cell, grid.rows, grid.cols);
  const opt = computePresetOpticalMetrics(cell, grid, preset);
  const bandBonus = opt.thxBand === 'Optimal' ? 4 : opt.thxBand === 'Good' ? 0 : -4;
  return Math.max(15, Math.min(99, s.score + bandBonus));
}

/**
 * Find the strongest open seat upgrade over `currentSeatId` using normalized sightline scoring
 * plus the active auditorium preset's THX/SMPTE optical band.
 */
export function findBetterSeatUpgrade(
  currentSeatId: string | null,
  grid: SeatMapGrid,
  preset: AuditoriumPreset,
): SeatUpgradeCandidate | null {
  if (!currentSeatId) return null;
  const currentCell = grid.cells.find((c) => c.id === currentSeatId);
  if (!currentCell) return null;

  const currentScore = combinedSeatScore(currentCell, grid, preset);
  const ranked = rankBestGroupSeats(grid, 1, preset);

  let best: SeatUpgradeCandidate | null = null;
  for (const block of ranked) {
    const seatId = block.seatIds[0];
    if (!seatId || seatId === currentSeatId) continue;
    const candidateCell = grid.cells.find((c) => c.id === seatId);
    if (!candidateCell || candidateCell.state !== 'open') continue;
    const newScore = block.score;
    const scoreDelta = newScore - currentScore;
    const qualifies =
      scoreDelta >= 3 || (candidateCell.kind === 'premium' && scoreDelta >= 1);
    if (!qualifies) continue;
    if (
      !best ||
      newScore > best.newScore ||
      (newScore === best.newScore && candidateCell.kind === 'premium' && best.kind !== 'premium')
    ) {
      best = {
        seatId,
        scoreDelta,
        newScore,
        label: block.label,
        kind: candidateCell.kind,
      };
    }
  }

  return best;
}

/**
 * Stylized low-poly seated patron silhouette (head + shoulders + torso) merged into a single
 * non-indexed BufferGeometry for 1-draw-call instanced crowd rendering.
 */
export function buildPatronSilhouetteGeometry(): THREE.BufferGeometry {
  const head = new THREE.SphereGeometry(0.105, 10, 8);
  head.translate(0, 1.18, 0.04);

  const shoulders = new THREE.CylinderGeometry(0.19, 0.22, 0.36, 10);
  shoulders.scale(1, 1, 0.55);
  shoulders.translate(0, 0.88, 0.08);

  const torso = new THREE.CylinderGeometry(0.17, 0.18, 0.38, 10);
  torso.scale(1, 1, 0.62);
  torso.translate(0, 0.56, 0.08);

  const parts = [head, shoulders, torso];
  const nonIndexed = parts.map((g) => g.toNonIndexed());
  parts.forEach((g) => g.dispose());

  const merged = mergeGeometries(nonIndexed);
  nonIndexed.forEach((g) => g.dispose());
  if (!merged) {
    throw new Error('Failed to merge patron silhouette geometry');
  }
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

/** Deterministic [0, 1) hash for stable per-seat crowd variation without Math.random(). */
export function seatHash(rowIndex: number, colIndex: number): number {
  let h = (rowIndex + 1) * 374761393 + (colIndex + 1) * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
  return (h >>> 0) / 4294967296;
}
