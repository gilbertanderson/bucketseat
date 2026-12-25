import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { AuditoriumPresetId } from '../../shared/moviegluFallback';
import type { SeatBlock, SeatCell, SeatMapGrid } from '../../shared/schema';
import { computeOpticalMetrics, scoreSeatCell, type OpticalMetrics } from '../../shared/scoring';
import { safeMergeGeometries } from './geometryUtils';

export type { AuditoriumPresetId };

export interface AuditoriumPreset {
  id: AuditoriumPresetId;
  label: string;
  colSpacing: number;
  rowSpacing: number;
  rowRise: number;
  firstRowZ: number;
  screenMaxW: number;
  screenH: number;
  screenY: number;
  screenZ: number;
  eyeOffsetY: number;
  idealDepthRatio: number;
  seatW: number;
  seatD: number;
  accentColor: string;
}

export const AUDITORIUM_PRESETS: Record<AuditoriumPresetId, AuditoriumPreset> = {
  imax_plf: {
    id: 'imax_plf',
    label: 'IMAX / PLF',
    colSpacing: 0.9,
    rowSpacing: 1.24,
    rowRise: 0.44,
    firstRowZ: 4.9,
    screenMaxW: 13.8,
    screenH: 6.2,
    screenY: 3.7,
    screenZ: -0.5,
    eyeOffsetY: 1.12,
    idealDepthRatio: 0.66,
    seatW: 0.74,
    seatD: 0.64,
    accentColor: '#38bdf8',
  },
  dine_in_recliner: {
    id: 'dine_in_recliner',
    label: 'Dine-In Recliner',
    colSpacing: 1.04,
    rowSpacing: 1.48,
    rowRise: 0.34,
    firstRowZ: 4.5,
    screenMaxW: 11.4,
    screenH: 4.7,
    screenY: 3.2,
    screenZ: -0.5,
    eyeOffsetY: 1.08,
    idealDepthRatio: 0.6,
    seatW: 0.84,
    seatD: 0.72,
    accentColor: '#e1062c',
  },
  standard_stadium: {
    id: 'standard_stadium',
    label: 'Standard Stadium',
    colSpacing: 0.88,
    rowSpacing: 1.18,
    rowRise: 0.36,
    firstRowZ: 4.6,
    screenMaxW: 10.8,
    screenH: 4.7,
    screenY: 3.25,
    screenZ: -0.5,
    eyeOffsetY: 1.12,
    idealDepthRatio: 0.62,
    seatW: 0.72,
    seatD: 0.62,
    accentColor: '#56b4e9',
  },
  intimate_indie: {
    id: 'intimate_indie',
    label: 'Intimate Indie',
    colSpacing: 0.84,
    rowSpacing: 1.12,
    rowRise: 0.28,
    firstRowZ: 4.0,
    screenMaxW: 9.2,
    screenH: 4.1,
    screenY: 2.95,
    screenZ: -0.5,
    eyeOffsetY: 1.1,
    idealDepthRatio: 0.58,
    seatW: 0.68,
    seatD: 0.58,
    accentColor: '#a78bfa',
  },
};

export function resolveAuditoriumPreset(
  formatTags: string[] = [],
  venueName = '',
  venueTemplate: SeatMapGrid['venueTemplate'] = 'cinema',
): AuditoriumPreset {
  for (const tag of formatTags) {
    if (tag.startsWith('preset:')) {
      const id = tag.slice('preset:'.length) as AuditoriumPresetId;
      if (id in AUDITORIUM_PRESETS) return AUDITORIUM_PRESETS[id];
    }
  }
  const text = `${venueName} ${formatTags.join(' ')}`.toLowerCase();
  if (/imax|plf|xd|rpx|dolby cinema|70mm|ultra/.test(text)) return AUDITORIUM_PRESETS.imax_plf;
  if (/look|alamo|dine|recliner|ipic/.test(text)) return AUDITORIUM_PRESETS.dine_in_recliner;
  if (/indie|angelika|ifc|landmark|4k restoration/.test(text)) return AUDITORIUM_PRESETS.intimate_indie;
  if (venueTemplate === 'arena') {
    return { ...AUDITORIUM_PRESETS.imax_plf, label: 'Concert Arena', accentColor: '#ff5ca8', screenY: 3.6, eyeOffsetY: 1.24 };
  }
  if (venueTemplate === 'hall') {
    return { ...AUDITORIUM_PRESETS.standard_stadium, label: 'Concert Hall', accentColor: '#fbbf24', screenY: 2.8, eyeOffsetY: 1.2 };
  }
  return AUDITORIUM_PRESETS.standard_stadium;
}

export interface AuditoriumDimensions {
  width: number;
  depth: number;
  screenW: number;
  screenH: number;
  screenY: number;
  screenZ: number;
  backZ: number;
}

export function computeAuditoriumDimensions(grid: SeatMapGrid, preset: AuditoriumPreset): AuditoriumDimensions {
  const width = Math.max(11.6, grid.cols * preset.colSpacing + 2.8);
  const depth = preset.firstRowZ + grid.rows * preset.rowSpacing + 2.6;
  const isArena = grid.venueTemplate === 'arena';
  const isHall = grid.venueTemplate === 'hall';
  const screenW = Math.min(width - 1.6, isArena ? 12.2 : isHall ? 11.2 : preset.screenMaxW);
  const screenH = isArena ? 4.8 : isHall ? 4.2 : preset.screenH;
  const screenY = isArena ? 3.6 : isHall ? 2.8 : preset.screenY;
  return {
    width,
    depth,
    screenW,
    screenH,
    screenY,
    screenZ: preset.screenZ,
    backZ: depth - 1.2,
  };
}

export function seatWorldPosition(cell: SeatCell, cols: number, preset: AuditoriumPreset): [number, number, number] {
  const x = (cell.colIndex - (cols - 1) / 2) * preset.colSpacing;
  const y = 0.35 + cell.rowIndex * preset.rowRise;
  const z = preset.firstRowZ + cell.rowIndex * preset.rowSpacing;
  return [x, y, z];
}

export function computePresetOpticalMetrics(
  cell: SeatCell,
  grid: SeatMapGrid,
  preset: AuditoriumPreset,
): OpticalMetrics {
  const base = computeOpticalMetrics(cell, grid.rows, grid.cols, grid.venueTemplate);
  const [x, baseY, z] = seatWorldPosition(cell, grid.cols, preset);
  const y = baseY + preset.eyeOffsetY;
  const dims = computeAuditoriumDimensions(grid, preset);
  const dz = Math.max(1.2, z - dims.screenZ);
  const dx = Math.abs(x);
  const dy = dims.screenY - y;
  const distM = Math.hypot(dx, dy, dz);

  const leftAngle = Math.atan2(-dims.screenW / 2 - x, dz);
  const rightAngle = Math.atan2(dims.screenW / 2 - x, dz);
  const screenFovDeg = Math.round(Math.abs(rightAngle - leftAngle) * (180 / Math.PI));
  const neckPitchDeg = Math.round(Math.atan2(dy, Math.hypot(dx, dz)) * (180 / Math.PI));
  const offAxisDeg = Math.round(Math.atan2(dx, dz) * (180 / Math.PI));
  const distanceFt = Math.max(8, Math.round(distM * 3.28084));

  const rowRatio = grid.rows <= 1 ? 0.5 : cell.rowIndex / (grid.rows - 1);
  let thxBand: OpticalMetrics['thxBand'] = base.thxBand;
  if (rowRatio < 0.2 || neckPitchDeg >= 16) thxBand = 'Close';
  else if (offAxisDeg >= 24) thxBand = 'Angled';
  else if (screenFovDeg >= 34 && screenFovDeg <= 58 && neckPitchDeg <= 11 && offAxisDeg <= 15) thxBand = 'Optimal';
  else thxBand = 'Good';

  return { screenFovDeg, neckPitchDeg, offAxisDeg, distanceFt, thxBand };
}

/**
 * Rank contiguous seat blocks for `partySize` using both normalized seat scoring and
 * the active auditorium preset's optical THX/SMPTE geometry.
 */
export function rankBestGroupSeats(
  grid: SeatMapGrid,
  partySize: number,
  preset: AuditoriumPreset,
): SeatBlock[] {
  const size = Math.max(1, partySize);
  const byRow = new Map<number, SeatCell[]>();

  for (const cell of grid.cells) {
    if (cell.state === 'aisle') continue;
    const list = byRow.get(cell.rowIndex) ?? [];
    list.push(cell);
    byRow.set(cell.rowIndex, list);
  }

  const blocks: SeatBlock[] = [];
  for (const rowCells of byRow.values()) {
    rowCells.sort((a, b) => a.colIndex - b.colIndex);
    let run: SeatCell[] = [];
    const flushRun = () => {
      if (run.length >= size) {
        for (let i = 0; i + size <= run.length; i++) {
          const slice = run.slice(i, i + size);
          const scored = slice.map((c) => {
            const s = scoreSeatCell(c, grid.rows, grid.cols);
            const opt = computePresetOpticalMetrics(c, grid, preset);
            const bandBonus = opt.thxBand === 'Optimal' ? 4 : opt.thxBand === 'Good' ? 0 : -4;
            return { ...s, score: Math.max(15, Math.min(99, s.score + bandBonus)) };
          });
          const avgScore = Math.round(scored.reduce((acc, x) => acc + x.score, 0) / size);
          const first = slice[0];
          const last = slice[slice.length - 1];
          const seatNums =
            size === 1
              ? `Seat ${first.seatNumber ?? first.colIndex + 1}`
              : `Seats ${first.seatNumber ?? first.colIndex + 1}–${last.seatNumber ?? last.colIndex + 1}`;
          blocks.push({
            seatIds: slice.map((c) => c.id),
            rowLabel: first.rowLabel,
            label: `Row ${first.rowLabel} · ${seatNums}`,
            score: avgScore,
            reason: scored[Math.floor(size / 2)].reason,
            isFrontRow: scored.some((x) => x.isFrontRow),
            isExtremeSide: scored.every((x) => x.isExtremeSide),
          });
        }
      }
      run = [];
    };

    for (const cell of rowCells) {
      if (cell.state === 'open') run.push(cell);
      else flushRun();
    }
    flushRun();
  }

  blocks.sort((a, b) => b.score - a.score);
  return blocks;
}

/**
 * Pure Three.js generator for standalone or headless geometry verification of an auditorium preset.
 */
export function buildAuditoriumThreeGroup(grid: SeatMapGrid, preset: AuditoriumPreset): THREE.Group {
  const group = new THREE.Group();
  group.name = `auditorium-${preset.id}`;
  const dims = computeAuditoriumDimensions(grid, preset);

  const screenGeo = new THREE.PlaneGeometry(dims.screenW, dims.screenH);
  const screenMat = new THREE.MeshBasicMaterial({ color: '#1b2b4a' });
  const screenMesh = new THREE.Mesh(screenGeo, screenMat);
  screenMesh.position.set(0, dims.screenY, dims.screenZ);
  screenMesh.name = 'auditorium-screen';
  group.add(screenMesh);

  const riserMat = new THREE.MeshStandardMaterial({ color: '#171522', roughness: 0.9 });
  for (let r = 0; r < grid.rows; r++) {
    const h = 0.25 + r * preset.rowRise;
    const riserGeo = new THREE.BoxGeometry(dims.width - 1.2, h, preset.rowSpacing * 0.94);
    const riser = new THREE.Mesh(riserGeo, riserMat);
    riser.position.set(0, h / 2, preset.firstRowZ + r * preset.rowSpacing);
    group.add(riser);
  }

  return group;
}

/**
 * Merged per-preset plush cinema recliner seat geometries (matched to Berlin Filmtheater reference):
 * - upholstery: waterfall RoundedBox seat pan, contoured tufted backrest with side bolsters, curved crown headrest
 * - armrests: sculpted padded armrest caps, recessed metallic cupholder rings & cup wells, dark rear shell & tapered stanchions
 */
export function buildCinemaSeatGeometries(preset: AuditoriumPreset): {
  upholstery: THREE.BufferGeometry;
  armrests: THREE.BufferGeometry;
} {
  const cushionW = preset.seatW - 0.11;
  const upParts: THREE.BufferGeometry[] = [];

  // Plush waterfall seat cushion
  const cushion = new RoundedBoxGeometry(cushionW, 0.15, preset.seatD - 0.06, 2, 0.055);
  cushion.translate(0, 0.245, -0.02);
  upParts.push(cushion);

  // Sculpted high backrest with soft vertical tufted channels
  const backrest = new RoundedBoxGeometry(cushionW, 0.56, 0.145, 2, 0.052);
  backrest.rotateX(-0.15);
  backrest.translate(0, 0.545, preset.seatD * 0.34);
  upParts.push(backrest);

  const tuftW = cushionW * 0.26;
  for (const tx of [-cushionW * 0.29, 0, cushionW * 0.29]) {
    const channel = new RoundedBoxGeometry(tuftW, 0.44, 0.055, 1, 0.022);
    channel.rotateX(-0.15);
    channel.translate(tx, 0.54, preset.seatD * 0.275);
    upParts.push(channel);
  }

  // Contoured curved headrest bolster sitting atop the backrest
  const headrest = new RoundedBoxGeometry(cushionW * 0.94, 0.19, 0.165, 2, 0.064);
  headrest.rotateX(-0.12);
  headrest.translate(0, 0.86, preset.seatD * 0.405);
  upParts.push(headrest);

  const upholstery = safeMergeGeometries(upParts, `cinema-upholstery-${preset.id}`);
  upholstery.computeBoundingSphere();

  const armLen = preset.seatD - 0.04;
  const armParts: THREE.BufferGeometry[] = [];

  // Dark molded rear seatback shell
  const backShell = new RoundedBoxGeometry(cushionW - 0.01, 0.62, 0.05, 1, 0.022);
  backShell.rotateX(-0.15);
  backShell.translate(0, 0.56, preset.seatD * 0.435);
  armParts.push(backShell);

  for (const side of [-1, 1]) {
    const x = side * (preset.seatW / 2 - 0.028);
    // Sculpted armrest body & plush top cap
    const body = new RoundedBoxGeometry(0.072, 0.095, armLen, 1, 0.024);
    body.translate(x, 0.365, 0.02);
    const cap = new RoundedBoxGeometry(0.08, 0.048, armLen * 0.78, 1, 0.02);
    cap.translate(x, 0.422, 0.08);
    // Recessed cupholder collar & inner cup well at armrest front
    const cupRim = new THREE.TorusGeometry(0.046, 0.009, 6, 14);
    cupRim.rotateX(Math.PI / 2);
    cupRim.translate(x, 0.425, -(armLen * 0.38));
    const cupWell = new THREE.CylinderGeometry(0.044, 0.036, 0.09, 10, 1, false);
    cupWell.translate(x, 0.378, -(armLen * 0.38));
    // Tapered floor stanchion
    const pedestal = new RoundedBoxGeometry(0.062, 0.31, 0.14, 1, 0.016);
    pedestal.translate(x, 0.165, preset.seatD * 0.12);
    armParts.push(body, cap, cupRim, cupWell, pedestal);
  }

  const armrests = safeMergeGeometries(armParts, `cinema-armrests-${preset.id}`);
  armrests.computeBoundingSphere();

  return { upholstery, armrests };
}

