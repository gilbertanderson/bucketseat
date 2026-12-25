import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SeatCell, SeatMapGrid } from '../../shared/schema';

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
  const eyeLift = isAircraft ? 0.08 : 0.1;
  const sideBias = isWindow ? Math.sign(x) * 1.55 : -Math.sign(x) * 0.18;
  const eye: [number, number, number] = [x, y + preset.eyeOffsetY + eyeLift, z + (isBackward ? -0.08 : 0.08)];
  const lookTarget: [number, number, number] = [
    x + sideBias,
    y + preset.eyeOffsetY + eyeLift - 0.07,
    z + forwardZ * (isWindow ? 2.15 : 3.0),
  ];

  return { pos: [x, y, z], eye, lookTarget, facingYaw };
}

/**
 * Pure Three.js generator for sculpted aircraft seats (wing headrest, contoured backrest,
 * seat pan, seatback tray/IFE shell & armrests) merged into 2 InstancedMesh draw calls.
 */
export function buildAircraftSeatGeometries(preset: CabinPreset): {
  upholstery: THREE.BufferGeometry;
  frame: THREE.BufferGeometry;
} {
  const w = preset.seatW;
  const d = preset.seatD;

  const cushion = new THREE.BoxGeometry(w, 0.1, d * 0.92);
  cushion.translate(0, 0.34, -0.04);

  const thighRoll = new THREE.CylinderGeometry(0.05, 0.05, w, 10);
  thighRoll.rotateZ(Math.PI / 2);
  thighRoll.translate(0, 0.34, -(d * 0.46));

  const backrest = new THREE.BoxGeometry(w - 0.02, 0.66, 0.09);
  backrest.rotateX(-0.15);
  backrest.translate(0, 0.68, d * 0.36);

  // Winged ergonomic headrest ears
  const headrest = new THREE.BoxGeometry(w * 0.78, 0.2, 0.1);
  headrest.rotateX(-0.12);
  headrest.translate(0, 1.04, d * 0.41);

  const wingL = new THREE.BoxGeometry(0.055, 0.18, 0.11);
  wingL.rotateY(0.28);
  wingL.translate(-(w * 0.39), 1.04, d * 0.37);

  const wingR = new THREE.BoxGeometry(0.055, 0.18, 0.11);
  wingR.rotateY(-0.28);
  wingR.translate(w * 0.39, 1.04, d * 0.37);

  const upParts = [cushion, thighRoll, backrest, headrest, wingL, wingR];
  const upNI = upParts.map((g) => g.toNonIndexed());
  upParts.forEach((g) => g.dispose());
  const upholstery = mergeGeometries(upNI);
  upNI.forEach((g) => g.dispose());
  if (!upholstery) throw new Error(`Failed to merge aircraft upholstery for ${preset.id}`);
  upholstery.computeVertexNormals();
  upholstery.computeBoundingSphere();

  const frameParts: THREE.BufferGeometry[] = [];
  // Structural legs
  for (const side of [-1, 1]) {
    const leg = new THREE.BoxGeometry(0.036, 0.34, 0.06);
    leg.translate(side * (w * 0.36), 0.17, 0.08);
    const arm = new THREE.BoxGeometry(0.044, 0.055, d * 0.76);
    arm.translate(side * (w * 0.5 + 0.016), 0.52, 0.02);
    frameParts.push(leg, arm);
  }
  // Seatback hard shell & folded tray rim
  const backShell = new THREE.BoxGeometry(w - 0.01, 0.62, 0.035);
  backShell.rotateX(-0.15);
  backShell.translate(0, 0.66, d * 0.42);
  const trayLip = new THREE.BoxGeometry(w * 0.78, 0.22, 0.02);
  trayLip.rotateX(-0.15);
  trayLip.translate(0, 0.58, d * 0.445);
  frameParts.push(backShell, trayLip);

  const frNI = frameParts.map((g) => g.toNonIndexed());
  frameParts.forEach((g) => g.dispose());
  const frame = mergeGeometries(frNI);
  frNI.forEach((g) => g.dispose());
  if (!frame) throw new Error(`Failed to merge aircraft frame for ${preset.id}`);
  frame.computeVertexNormals();
  frame.computeBoundingSphere();

  return { upholstery, frame };
}

/**
 * Pure Three.js generator for tall contoured rail seats (Acela / Regional / Superliner).
 */
export function buildTrainSeatGeometries(preset: CabinPreset): {
  upholstery: THREE.BufferGeometry;
  frame: THREE.BufferGeometry;
} {
  const w = preset.seatW;
  const d = preset.seatD;

  const cushion = new THREE.BoxGeometry(w, 0.12, d * 0.92);
  cushion.translate(0, 0.36, -0.04);

  const thighRoll = new THREE.CylinderGeometry(0.06, 0.06, w, 10);
  thighRoll.rotateZ(Math.PI / 2);
  thighRoll.translate(0, 0.36, -(d * 0.46));

  const backrest = new THREE.BoxGeometry(w - 0.01, 0.72, 0.11);
  backrest.rotateX(-0.13);
  backrest.translate(0, 0.74, d * 0.38);

  const headrest = new THREE.CylinderGeometry(0.078, 0.078, w * 0.88, 12);
  headrest.rotateZ(Math.PI / 2);
  headrest.scale(1, 0.88, 1.05);
  headrest.translate(0, 1.13, d * 0.43);

  const upParts = [cushion, thighRoll, backrest, headrest];
  const upNI = upParts.map((g) => g.toNonIndexed());
  upParts.forEach((g) => g.dispose());
  const upholstery = mergeGeometries(upNI);
  upNI.forEach((g) => g.dispose());
  if (!upholstery) throw new Error(`Failed to merge train upholstery for ${preset.id}`);
  upholstery.computeVertexNormals();
  upholstery.computeBoundingSphere();

  const frameParts: THREE.BufferGeometry[] = [];
  const pedestal = new THREE.BoxGeometry(w * 0.62, 0.34, 0.24);
  pedestal.translate(0, 0.17, 0.08);
  frameParts.push(pedestal);
  for (const side of [-1, 1]) {
    const arm = new THREE.BoxGeometry(0.052, 0.06, d * 0.78);
    arm.translate(side * (w * 0.5 + 0.018), 0.56, 0.02);
    frameParts.push(arm);
  }
  const backTrim = new THREE.BoxGeometry(w - 0.02, 0.68, 0.03);
  backTrim.rotateX(-0.13);
  backTrim.translate(0, 0.73, d * 0.44);
  frameParts.push(backTrim);

  const frNI = frameParts.map((g) => g.toNonIndexed());
  frameParts.forEach((g) => g.dispose());
  const frame = mergeGeometries(frNI);
  frNI.forEach((g) => g.dispose());
  if (!frame) throw new Error(`Failed to merge train frame for ${preset.id}`);
  frame.computeVertexNormals();
  frame.computeBoundingSphere();

  return { upholstery, frame };
}
