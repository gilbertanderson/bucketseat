import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SeatCell, SeatMapGrid } from '../../shared/schema';
import { safeMergeGeometries } from './geometryUtils';

export type CabinModelId = 'A321neo' | 'B787-9' | 'B737-MAX8' | 'E175' | 'ACELA' | 'REGIONAL' | 'SUPERLINER';

export interface CabinPreset {
  id: CabinModelId;
  vehicleType: 'aircraft' | 'train';
  label: string;
  colSpacing: number;
  aisleExtra: number;
  defaultRowSpacing: number;
  cabinWidth: number;
  cabinHeight: number;
  seatW: number;
  seatD: number;
  eyeOffsetY: number;
  accentColor: string;
  moodColorA: string;
  moodColorB: string;
}

export const CABIN_PRESETS: Record<CabinModelId, CabinPreset> = {
  A321neo: {
    id: 'A321neo',
    vehicleType: 'aircraft',
    label: 'A321neo',
    colSpacing: 0.52,
    aisleExtra: 0.52,
    defaultRowSpacing: 0.81,
    cabinWidth: 3.7,
    cabinHeight: 2.25,
    seatW: 0.46,
    seatD: 0.52,
    eyeOffsetY: 1.06,
    accentColor: '#38bdf8',
    moodColorA: '#ff9d5c',
    moodColorB: '#4f6bff',
  },
  'B787-9': {
    id: 'B787-9',
    vehicleType: 'aircraft',
    label: '787-9',
    colSpacing: 0.5,
    aisleExtra: 0.48,
    defaultRowSpacing: 0.84,
    cabinWidth: 5.5,
    cabinHeight: 2.55,
    seatW: 0.45,
    seatD: 0.54,
    eyeOffsetY: 1.08,
    accentColor: '#60a5fa',
    moodColorA: '#ff8a65',
    moodColorB: '#6366f1',
  },
  'B737-MAX8': {
    id: 'B737-MAX8',
    vehicleType: 'aircraft',
    label: '737 MAX 8',
    colSpacing: 0.51,
    aisleExtra: 0.5,
    defaultRowSpacing: 0.78,
    cabinWidth: 3.55,
    cabinHeight: 2.18,
    seatW: 0.45,
    seatD: 0.5,
    eyeOffsetY: 1.04,
    accentColor: '#38bdf8',
    moodColorA: '#ffb36b',
    moodColorB: '#3b82f6',
  },
  E175: {
    id: 'E175',
    vehicleType: 'aircraft',
    label: 'Embraer E175',
    colSpacing: 0.53,
    aisleExtra: 0.54,
    defaultRowSpacing: 0.82,
    cabinWidth: 2.86,
    cabinHeight: 2.04,
    seatW: 0.47,
    seatD: 0.52,
    eyeOffsetY: 1.03,
    accentColor: '#7dd3fc',
    moodColorA: '#ffbe7d',
    moodColorB: '#5278ff',
  },
  ACELA: {
    id: 'ACELA',
    vehicleType: 'train',
    label: 'Amtrak Acela',
    colSpacing: 0.58,
    aisleExtra: 0.62,
    defaultRowSpacing: 0.99,
    cabinWidth: 3.18,
    cabinHeight: 2.38,
    seatW: 0.52,
    seatD: 0.58,
    eyeOffsetY: 1.12,
    accentColor: '#2dd4bf',
    moodColorA: '#ffd28e',
    moodColorB: '#60a5fa',
  },
  REGIONAL: {
    id: 'REGIONAL',
    vehicleType: 'train',
    label: 'NE Regional',
    colSpacing: 0.58,
    aisleExtra: 0.62,
    defaultRowSpacing: 0.97,
    cabinWidth: 3.16,
    cabinHeight: 2.35,
    seatW: 0.51,
    seatD: 0.56,
    eyeOffsetY: 1.12,
    accentColor: '#5eead4',
    moodColorA: '#ffdca8',
    moodColorB: '#4f86c6',
  },
  SUPERLINER: {
    id: 'SUPERLINER',
    vehicleType: 'train',
    label: 'Superliner',
    colSpacing: 0.6,
    aisleExtra: 0.64,
    defaultRowSpacing: 1.07,
    cabinWidth: 3.24,
    cabinHeight: 2.48,
    seatW: 0.53,
    seatD: 0.6,
    eyeOffsetY: 1.14,
    accentColor: '#fbbf24',
    moodColorA: '#ffcf87',
    moodColorB: '#5c7cfa',
  },
};

export function resolveCabinPreset(grid: SeatMapGrid): CabinPreset {
  const code = grid.transportMeta?.modelCode as CabinModelId | undefined;
  if (code && code in CABIN_PRESETS) return CABIN_PRESETS[code];
  return grid.venueTemplate === 'train' ? CABIN_PRESETS.ACELA : CABIN_PRESETS.A321neo;
}

/**
 * Compute cumulative Z offset per row index honoring per-row pitch inches and train 4-top tables.
 */
export function computeCabinRowZs(grid: SeatMapGrid, preset: CabinPreset): number[] {
  const rowPitchMap = new Map<number, number>();
  for (const c of grid.cells) {
    if (c.state === 'aisle') continue;
    const prev = rowPitchMap.get(c.rowIndex);
    const pM = c.pitchInches ? c.pitchInches * 0.0254 : preset.defaultRowSpacing;
    if (prev == null || pM > prev) rowPitchMap.set(c.rowIndex, pM);
  }
  const tableSet = new Set<string>();
  for (const [a, b] of grid.transportMeta?.tableRowPairs ?? []) {
    tableSet.add(`${a}:${b}`);
  }
  const zs: number[] = [];
  let z = 1.6;
  for (let r = 0; r < grid.rows; r++) {
    zs.push(z);
    const pitch = rowPitchMap.get(r) ?? preset.defaultRowSpacing;
    const tableExtra = tableSet.has(`${r}:${r + 1}`) ? 0.24 : 0;
    z += pitch + tableExtra;
  }
  return zs;
}

/** Compute X offset for a column index inside the cabin shell using realistic aisle spacing. */
export function computeCabinColX(colIndex: number, grid: SeatMapGrid, preset: CabinPreset): number {
  const colLetters = grid.transportMeta?.columnLetters;
  let totalW = 0;
  const centers: number[] = [];
  for (let c = 0; c < grid.cols; c++) {
    const isAisle = colLetters ? !colLetters[c] : false;
    const w = isAisle ? preset.aisleExtra * 0.65 : preset.colSpacing;
    centers.push(totalW + w / 2);
    totalW += w;
  }
  const idx = Math.max(0, Math.min(grid.cols - 1, colIndex));
  return centers[idx] - totalW / 2;
}

export function computeCabinDimensions(grid: SeatMapGrid, preset: CabinPreset): {
  width: number;
  height: number;
  length: number;
  frontZ: number;
  backZ: number;
  rowZs: number[];
} {
  const rowZs = computeCabinRowZs(grid, preset);
  const frontZ = 0.25;
  const lastRowZ = rowZs[rowZs.length - 1] ?? 10;
  const backZ = lastRowZ + 1.45;
  return {
    width: preset.cabinWidth,
    height: preset.cabinHeight,
    length: backZ - frontZ,
    frontZ,
    backZ,
    rowZs,
  };
}

export function cabinSeatWorldPosition(
  cell: SeatCell,
  grid: SeatMapGrid,
  preset: CabinPreset,
): {
  pos: [number, number, number];
  eye: [number, number, number];
  lookTarget: [number, number, number];
  facingYaw: number;
} {
  const dims = computeCabinDimensions(grid, preset);
  const x = computeCabinColX(cell.colIndex, grid, preset);
  const y = 0.08;
  const z = dims.rowZs[cell.rowIndex] ?? 1.6 + cell.rowIndex * preset.defaultRowSpacing;

  const isBackward = cell.facing === 'backward';
  const facingYaw = isBackward ? Math.PI : 0;
  const forwardZ = isBackward ? 1 : -1;

  // Angle window seats toward the window & horizon so sky/wings/clouds or passing hills frame cleanly beside legroom
  const isWindow = cell.features?.includes('window') ?? false;
  const isAircraft = grid.venueTemplate === 'aircraft';
  const eyeLift = isAircraft ? 0.03 : 0.08;
  const eyeX = x - (isWindow && isAircraft ? Math.sign(x) * 0.08 : 0);
  const eyeZ = z + (isBackward ? -0.14 : isAircraft && isWindow ? 0.16 : 0.08);
  const sideBias = isWindow ? Math.sign(x) * (isAircraft ? 1.05 : 1.55) : -Math.sign(x) * 0.18;
  const eye: [number, number, number] = [eyeX, y + preset.eyeOffsetY + eyeLift, eyeZ];
  const lookTarget: [number, number, number] = [
    eyeX + sideBias,
    y + preset.eyeOffsetY + eyeLift - 0.04,
    z + forwardZ * (isWindow ? (isAircraft ? 2.25 : 2.15) : 3.0),
  ];

  return { pos: [x, y, z], eye, lookTarget, facingYaw };
}

/**
 * Photo-accurate Lufthansa 787 / A321neo Recaro aircraft seat builder:
 * - upholstery: sculpted rounded seat pan, contoured lumbar backrest, padded side bolsters, winged headrest pillow
 * - frame: molded pearl-white rear seat shell, recessed tray table outline + latch, tapered armrests, A-frame aluminum legs
 */
export function buildAircraftSeatGeometries(preset: CabinPreset): {
  upholstery: THREE.BufferGeometry;
  frame: THREE.BufferGeometry;
} {
  const w = preset.seatW;
  const d = preset.seatD;
  const upParts: THREE.BufferGeometry[] = [];

  // Ergonomic waterfall seat pan
  const cushion = new RoundedBoxGeometry(w, 0.105, d * 0.94, 2, 0.042);
  cushion.translate(0, 0.345, -0.04);
  upParts.push(cushion);

  // Subtle sculpted side thigh bolsters
  for (const side of [-1, 1]) {
    const bolster = new RoundedBoxGeometry(0.068, 0.055, d * 0.78, 1, 0.022);
    bolster.translate(side * (w * 0.43), 0.388, -0.02);
    upParts.push(bolster);
  }

  // Contoured reclined backrest pad
  const backrest = new RoundedBoxGeometry(w - 0.02, 0.66, 0.088, 2, 0.036);
  backrest.rotateX(-0.15);
  backrest.translate(0, 0.68, d * 0.345);
  upParts.push(backrest);

  // Backrest side support wings
  for (const side of [-1, 1]) {
    const sb = new RoundedBoxGeometry(0.065, 0.44, 0.072, 1, 0.024);
    sb.rotateY(-side * 0.24);
    sb.rotateX(-0.15);
    sb.translate(side * (w * 0.42), 0.66, d * 0.305);
    upParts.push(sb);
  }

  // Sculpted winged ergonomic headrest pillow
  const headrest = new RoundedBoxGeometry(w * 0.76, 0.19, 0.092, 2, 0.038);
  headrest.rotateX(-0.11);
  headrest.translate(0, 1.045, d * 0.39);
  upParts.push(headrest);

  for (const side of [-1, 1]) {
    const ear = new RoundedBoxGeometry(0.062, 0.175, 0.11, 1, 0.024);
    ear.rotateY(-side * 0.36);
    ear.rotateX(-0.11);
    ear.translate(side * (w * 0.38), 1.045, d * 0.345);
    upParts.push(ear);
  }

  const upholstery = safeMergeGeometries(upParts, `aircraft-upholstery-${preset.id}`);
  upholstery.computeBoundingSphere();

  const frameParts: THREE.BufferGeometry[] = [];

  // Molded Recaro rear composite shell wrapping backrest edges & crown
  const rearShell = new RoundedBoxGeometry(w + 0.014, 0.76, 0.056, 2, 0.026);
  rearShell.rotateX(-0.15);
  rearShell.translate(0, 0.73, d * 0.405);
  frameParts.push(rearShell);

  // Subtle sculpted upper IFE housing bezel frame on rear shell
  const ifeBezel = new RoundedBoxGeometry(w * 0.76, 0.23, 0.026, 1, 0.012);
  ifeBezel.rotateX(-0.15);
  ifeBezel.translate(0, 0.832, d * 0.418);
  frameParts.push(ifeBezel);

  // Folded tray table rim & central circular latch knob
  const trayLip = new RoundedBoxGeometry(w * 0.78, 0.24, 0.024, 1, 0.01);
  trayLip.rotateX(-0.15);
  trayLip.translate(0, 0.59, d * 0.445);
  const latch = new THREE.CylinderGeometry(0.018, 0.018, 0.022, 10);
  latch.rotateX(Math.PI / 2 - 0.15);
  latch.translate(0, 0.69, d * 0.434);
  frameParts.push(trayLip, latch);

  // Angled A-frame aluminum legs & sculpted tapered armrests
  for (const side of [-1, 1]) {
    const legF = new RoundedBoxGeometry(0.036, 0.34, 0.052, 1, 0.01);
    legF.rotateX(0.22);
    legF.translate(side * (w * 0.36), 0.17, -0.02);
    const legR = new RoundedBoxGeometry(0.036, 0.34, 0.052, 1, 0.01);
    legR.rotateX(-0.22);
    legR.translate(side * (w * 0.36), 0.17, 0.14);
    const arm = new RoundedBoxGeometry(0.052, 0.054, d * 0.76, 1, 0.02);
    arm.translate(side * (w * 0.5 + 0.016), 0.525, 0.02);
    const pivot = new THREE.CylinderGeometry(0.04, 0.04, 0.056, 10);
    pivot.rotateZ(Math.PI / 2);
    pivot.translate(side * (w * 0.5 + 0.016), 0.525, d * 0.36);
    frameParts.push(legF, legR, arm, pivot);
  }

  const frame = safeMergeGeometries(frameParts, `aircraft-frame-${preset.id}`);
  frame.computeBoundingSphere();

  return { upholstery, frame };
}

/**
 * Photo-accurate Amtrak Acela / NextGen rail seat builder:
 * - upholstery: wide plush rounded seat pan, contoured high wing backrest, stitched lumbar roll & rounded crown
 * - frame: rear shell + tray outline, dark pedestal base, sculpted armrests with control pods & steel grab handle
 */
export function buildTrainSeatGeometries(preset: CabinPreset): {
  upholstery: THREE.BufferGeometry;
  frame: THREE.BufferGeometry;
} {
  const w = preset.seatW;
  const d = preset.seatD;
  const upParts: THREE.BufferGeometry[] = [];

  // Deep plush waterfall cushion
  const cushion = new RoundedBoxGeometry(w, 0.13, d * 0.94, 2, 0.048);
  cushion.translate(0, 0.365, -0.04);
  upParts.push(cushion);

  // Tall rounded Acela backrest with gentle recline
  const backrest = new RoundedBoxGeometry(w, 0.72, 0.12, 2, 0.046);
  backrest.rotateX(-0.13);
  backrest.translate(0, 0.745, d * 0.365);
  upParts.push(backrest);

  // Sculpted lumbar pad
  const lumbar = new RoundedBoxGeometry(w * 0.84, 0.18, 0.06, 1, 0.026);
  lumbar.rotateX(-0.13);
  lumbar.translate(0, 0.56, d * 0.325);
  upParts.push(lumbar);

  // Winged side bolsters & curved headrest crown
  for (const side of [-1, 1]) {
    const wing = new RoundedBoxGeometry(0.082, 0.46, 0.105, 1, 0.03);
    wing.rotateY(-side * 0.28);
    wing.rotateX(-0.13);
    wing.translate(side * (w * 0.44), 0.86, d * 0.325);
    upParts.push(wing);
  }
  const crown = new RoundedBoxGeometry(w * 0.9, 0.2, 0.13, 2, 0.052);
  crown.rotateX(-0.12);
  crown.translate(0, 1.11, d * 0.405);
  upParts.push(crown);

  const upholstery = safeMergeGeometries(upParts, `train-upholstery-${preset.id}`);
  upholstery.computeBoundingSphere();

  const frameParts: THREE.BufferGeometry[] = [];
  // Tapered pedestal base
  const pedestal = new RoundedBoxGeometry(w * 0.62, 0.34, 0.24, 1, 0.025);
  pedestal.translate(0, 0.17, 0.08);
  frameParts.push(pedestal);

  // Sculpted side armrests + control pod trim
  for (const side of [-1, 1]) {
    const arm = new RoundedBoxGeometry(0.06, 0.068, d * 0.78, 1, 0.024);
    arm.translate(side * (w * 0.5 + 0.018), 0.565, 0.01);
    const pod = new RoundedBoxGeometry(0.052, 0.045, 0.14, 1, 0.012);
    pod.translate(side * (w * 0.5 + 0.018), 0.54, -0.15);
    const support = new RoundedBoxGeometry(0.052, 0.24, 0.09, 1, 0.012);
    support.translate(side * (w * 0.48), 0.42, 0.16);
    frameParts.push(arm, pod, support);
  }

  // Contoured hard rear shell + tray outline
  const backTrim = new RoundedBoxGeometry(w - 0.01, 0.74, 0.048, 2, 0.024);
  backTrim.rotateX(-0.13);
  backTrim.translate(0, 0.75, d * 0.432);
  const trayPanel = new RoundedBoxGeometry(w * 0.74, 0.28, 0.02, 1, 0.01);
  trayPanel.rotateX(-0.13);
  trayPanel.translate(0, 0.7, d * 0.452);
  frameParts.push(backTrim, trayPanel);

  // Curved stainless aisle grab handles on both upper headrest shoulders
  for (const side of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (w * 0.48), 1.01, d * 0.41),
      new THREE.Vector3(side * (w * 0.565), 1.08, d * 0.39),
      new THREE.Vector3(side * (w * 0.55), 1.17, d * 0.41),
      new THREE.Vector3(side * (w * 0.46), 1.19, d * 0.42),
    ]);
    const handle = new THREE.TubeGeometry(curve, 10, 0.016, 7, false);
    frameParts.push(handle);
  }

  const frame = safeMergeGeometries(frameParts, `train-frame-${preset.id}`);
  frame.computeBoundingSphere();

  return { upholstery, frame };
}
