import type { AvailabilityStatus, SeatBlock, SeatCell, SeatMapGrid, SeatQualitySummary, VenueTemplate } from './schema';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function isCabinTemplate(template: VenueTemplate): boolean {
  return template === 'aircraft' || template === 'train';
}

export interface CabinMetrics {
  pitchInches: number;
  kneeClearanceIn: number;
  tallKneeStatus: 'Spacious' | 'Comfortable' | 'Tight' | 'Cramped';
  windowAlignment: 'Aligned' | 'Partial' | 'Wall / Pillar' | 'Aisle' | 'Middle';
  facing: 'Forward' | 'Backward';
  viewNote: string;
  cabinBand: 'Optimal' | 'Good' | 'Tight' | 'Obstructed';
}

/**
 * Compute physical cabin ergonomics (pitch, 6'4" knee clearance, window alignment, facing direction)
 * for aircraft and railcar seat maps.
 */
export function computeCabinMetrics(cell: SeatCell, grid: SeatMapGrid): CabinMetrics {
  const isTrain = grid.venueTemplate === 'train';
  const pitchInches = cell.pitchInches ?? (isTrain ? 39 : 31);
  const kneeClearanceIn = Number((pitchInches - 27.5).toFixed(1));
  const tallKneeStatus: CabinMetrics['tallKneeStatus'] =
    kneeClearanceIn >= 8 ? 'Spacious' : kneeClearanceIn >= 4.5 ? 'Comfortable' : kneeClearanceIn >= 2.5 ? 'Tight' : 'Cramped';

  const feats = new Set(cell.features ?? []);
  const windowAlignment: CabinMetrics['windowAlignment'] =
    cell.windowAlignment === 'aligned'
      ? 'Aligned'
      : cell.windowAlignment === 'partial'
        ? 'Partial'
        : cell.windowAlignment === 'wall'
          ? 'Wall / Pillar'
          : cell.windowAlignment === 'middle'
            ? 'Middle'
            : feats.has('window')
              ? 'Aligned'
              : feats.has('middle')
                ? 'Middle'
                : 'Aisle';

  const facing: CabinMetrics['facing'] = cell.facing === 'backward' ? 'Backward' : 'Forward';

  let viewNote = isTrain ? 'Scenic rail view' : 'Clear sky view';
  if (cell.windowAlignment === 'wall') {
    viewNote = isTrain ? 'Pillar beside seat' : 'Window wall — misaligned';
  } else if (feats.has('table')) {
    viewNote = '4-top table';
  } else if (feats.has('over_wing') && feats.has('window')) {
    viewNote = 'Over wing';
  } else if (cell.windowAlignment === 'partial') {
    viewNote = 'Partial window frame';
  } else if (windowAlignment === 'Aisle') {
    viewNote = 'Aisle access';
  } else if (windowAlignment === 'Middle') {
    viewNote = 'Middle seat';
  } else if (feats.has('exit_row')) {
    viewNote = 'Exit row legroom';
  }

  let cabinBand: CabinMetrics['cabinBand'] = 'Good';
  if (cell.windowAlignment === 'wall' || (feats.has('over_wing') && feats.has('window'))) {
    cabinBand = 'Obstructed';
  } else if (tallKneeStatus === 'Cramped' || (tallKneeStatus === 'Tight' && feats.has('middle'))) {
    cabinBand = 'Tight';
  } else if ((tallKneeStatus === 'Spacious' || tallKneeStatus === 'Comfortable') && (windowAlignment === 'Aligned' || windowAlignment === 'Aisle') && !feats.has('near_lavatory') && !feats.has('limited_recline')) {
    cabinBand = 'Optimal';
  }

  return { pitchInches, kneeClearanceIn, tallKneeStatus, windowAlignment, facing, viewNote, cabinBand };
}

/**
 * Score a single seat from 0 to 100. For focal-point venues (cinemas/concerts/theaters), uses
 * normalized depth and centering; for transport cabins (flights/trains), scores ergonomics,
 * legroom pitch, window alignment, facing, and proximity perks/penalties.
 */
export function scoreSeatCell(cell: SeatCell, rows: number, cols: number): { score: number; isFrontRow: boolean; isExtremeSide: boolean; reason: string } {
  const isCabin = cell.pitchInches != null || cell.windowAlignment != null || (cell.features != null && cell.features.length > 0);
  if (isCabin) {
    const feats = new Set(cell.features ?? []);
    let raw = 65;
    const notes: string[] = [];

    if (cell.cabinClass === 'first' || cell.cabinClass === 'business') {
      raw += 14;
      notes.push(cell.cabinClass === 'first' ? 'First class' : 'Business class');
    } else if (cell.cabinClass === 'extra_legroom' || feats.has('exit_row')) {
      raw += 9;
      notes.push(feats.has('exit_row') ? 'Exit row' : 'Extra legroom');
    }

    if (cell.pitchInches != null) {
      if (cell.pitchInches >= 36) {
        raw += 6;
        notes.push(`${cell.pitchInches}" pitch`);
      } else if (cell.pitchInches <= 30) {
        raw -= 10;
        notes.push(`${cell.pitchInches}" tight pitch`);
      } else {
        notes.push(`${cell.pitchInches}" pitch`);
      }
    }

    if (cell.windowAlignment === 'aligned') {
      raw += 8;
      notes.push('aligned window');
    } else if (cell.windowAlignment === 'aisle') {
      raw += 5;
      notes.push('aisle access');
    } else if (cell.windowAlignment === 'middle') {
      raw -= 8;
      notes.push('middle seat');
    } else if (cell.windowAlignment === 'wall') {
      raw -= 12;
      notes.push('wall/pillar beside seat');
    }

    if (feats.has('over_wing')) {
      raw -= 6;
      notes.push('over wing');
    }
    if (feats.has('limited_recline')) {
      raw -= 8;
      notes.push('limited recline');
    }
    if (feats.has('near_lavatory')) {
      raw -= 7;
      notes.push('near lavatory');
    }
    if (feats.has('table')) {
      raw += 3;
      notes.push('4-top table');
    }
    if (feats.has('quiet_car')) {
      raw += 3;
      notes.push('quiet car');
    }
    if (cell.facing === 'backward') {
      raw -= 5;
      notes.push('rear-facing');
    }

    const score = clamp(Math.round(raw), 15, 99);
    const reason = notes.length > 0 ? `${notes.slice(0, 3).join(' · ')}.` : 'Standard cabin seat.';
    return { score, isFrontRow: false, isExtremeSide: false, reason };
  }

  const rowRatio = rows <= 1 ? 0.5 : cell.rowIndex / (rows - 1); // 0 = front row, 1 = back row
  const colRatio = cols <= 1 ? 0.5 : cell.colIndex / (cols - 1); // 0 = far left, 1 = far right

  const isFrontRow = rowRatio < 0.22;
  const isExtremeSide = colRatio < 0.16 || colRatio > 0.84;

  // Ideal depth around 0.62 (mid-upper auditorium); front rows penalized steeply for neck tilt.
  const depthPenalty = rowRatio < 0.62 ? (0.62 - rowRatio) * 1.15 : (rowRatio - 0.62) * 0.55;
  const depthScore = clamp(1 - depthPenalty, 0, 1);

  // Horizontal center is best; edges fall off smoothly.
  const centerDist = Math.abs(colRatio - 0.5) * 2; // 0 at center, 1 at edge
  const centerScore = clamp(1 - centerDist * 0.85, 0, 1);

  const raw = Math.round((depthScore * 0.58 + centerScore * 0.42) * 100);
  const score = clamp(raw, 15, 99);

  const depthDesc = isFrontRow ? 'Front row' : rowRatio < 0.45 ? 'Lower-mid row' : rowRatio <= 0.78 ? 'Center-depth row' : 'Back row';
  const sideDesc = centerDist < 0.25 ? 'centered' : colRatio < 0.5 ? (isExtremeSide ? 'far left' : 'left of center') : isExtremeSide ? 'far right' : 'right of center';
  const caveat = isFrontRow ? ' · steep upward neck tilt' : isExtremeSide ? ' · angled view of screen' : ' · clear sightline';

  return {
    score,
    isFrontRow,
    isExtremeSide,
    reason: `${depthDesc}, ${sideDesc}${caveat}.`,
  };
}

export interface OpticalMetrics {
  /** Horizontal viewing angle subtended by the cinema screen or stage (THX/SMPTE cinema target: 36-48 deg). */
  screenFovDeg: number;
  /** Upward (+) or downward (-) head/eye pitch to screen center in degrees. */
  neckPitchDeg: number;
  /** Horizontal off-center viewing angle in degrees (0 deg = dead center). */
  offAxisDeg: number;
  /** Viewing distance from seated eye to screen/stage center in feet. */
  distanceFt: number;
  thxBand: 'Optimal' | 'Good' | 'Close' | 'Angled';
}

/**
 * Compute physical viewing geometry (FOV, neck tilt, off-axis angle, viewing distance)
 * using the exact auditorium dimensions shared with the 3D WebXR viewer.
 */
export function computeOpticalMetrics(
  cell: SeatCell,
  rows: number,
  cols: number,
  venueTemplate: SeatMapGrid['venueTemplate'] = 'cinema',
): OpticalMetrics {
  const colSpacing = 0.88;
  const rowSpacing = 1.18;
  const rowRise = 0.36;
  const firstRowZ = 4.6;
  const eyeOffsetY = 1.12;

  const x = (cell.colIndex - (cols - 1) / 2) * colSpacing;
  const y = 0.35 + cell.rowIndex * rowRise + eyeOffsetY;
  const z = firstRowZ + cell.rowIndex * rowSpacing;

  const width = Math.max(11.6, cols * colSpacing + 2.8);
  const screenW = Math.min(width - 1.6, venueTemplate === 'arena' ? 12.2 : venueTemplate === 'hall' ? 11.2 : 10.8);
  const screenY = venueTemplate === 'arena' ? 3.6 : venueTemplate === 'hall' ? 2.8 : 3.25;
  const screenZ = -0.5;

  const dz = Math.max(1.2, z - screenZ);
  const dx = Math.abs(x);
  const dy = screenY - y;
  const distM = Math.hypot(dx, dy, dz);

  // Horizontal FOV subtended by left and right screen edges from (x, z)
  const leftAngle = Math.atan2(-screenW / 2 - x, dz);
  const rightAngle = Math.atan2(screenW / 2 - x, dz);
  const screenFovDeg = Math.round(Math.abs(rightAngle - leftAngle) * (180 / Math.PI));

  const neckPitchDeg = Math.round(Math.atan2(dy, Math.hypot(dx, dz)) * (180 / Math.PI));
  const offAxisDeg = Math.round(Math.atan2(dx, dz) * (180 / Math.PI));
  const distanceFt = Math.max(8, Math.round(distM * 3.28084));

  const rowRatio = rows <= 1 ? 0.5 : cell.rowIndex / (rows - 1);
  let thxBand: OpticalMetrics['thxBand'] = 'Good';
  if (rowRatio < 0.22 || neckPitchDeg >= 16) thxBand = 'Close';
  else if (offAxisDeg >= 24) thxBand = 'Angled';
  else if (screenFovDeg >= 34 && screenFovDeg <= 56 && neckPitchDeg <= 10 && offAxisDeg <= 15) thxBand = 'Optimal';

  return { screenFovDeg, neckPitchDeg, offAxisDeg, distanceFt, thxBand };
}

/**
 * Analyze a 2D seat map for total/open seats, contiguous blocks for `partySize`,
 * front-row/edge quality warnings, and the best available contiguous block.
 */
export function analyzeSeatMap(grid: SeatMapGrid, partySize: number): SeatQualitySummary {
  const size = Math.max(1, partySize);
  const byRow = new Map<number, SeatCell[]>();
  let totalSeats = 0;
  let openSeats = 0;
  let usableOpenSeats = 0;
  let goodSeatsOpen = 0;

  for (const cell of grid.cells) {
    if (cell.state === 'aisle') continue;
    totalSeats++;
    if (cell.state === 'open') {
      openSeats++;
      usableOpenSeats++;
      const s = scoreSeatCell(cell, grid.rows, grid.cols);
      if (!s.isFrontRow && !s.isExtremeSide) goodSeatsOpen++;
    }
    const list = byRow.get(cell.rowIndex) ?? [];
    list.push(cell);
    byRow.set(cell.rowIndex, list);
  }

  let maxAdjacentRun = 0;
  let blocksAvailable = 0;
  let bestBlock: SeatBlock | null = null;
  let hasGoodBlock = false;

  for (const rowCells of byRow.values()) {
    rowCells.sort((a, b) => a.colIndex - b.colIndex);

    let run: SeatCell[] = [];
    const flushRun = () => {
      if (!run.length) return;
      if (run.length > maxAdjacentRun) maxAdjacentRun = run.length;
      if (run.length >= size) {
        blocksAvailable += Math.floor(run.length / size);
        for (let i = 0; i + size <= run.length; i++) {
          const slice = run.slice(i, i + size);
          const scored = slice.map((c) => scoreSeatCell(c, grid.rows, grid.cols));
          const avgScore = Math.round(scored.reduce((a, x) => a + x.score, 0) / size);
          const isFrontRow = scored.some((x) => x.isFrontRow);
          const isExtremeSide = scored.every((x) => x.isExtremeSide);
          if (!isFrontRow && !isExtremeSide) hasGoodBlock = true;

          const first = slice[0];
          const last = slice[slice.length - 1];
          const firstToken = first.seatLabel ?? String(first.seatNumber ?? first.colIndex + 1);
          const lastToken = last.seatLabel ?? String(last.seatNumber ?? last.colIndex + 1);
          const seatNums = size === 1 ? `Seat ${firstToken}` : `Seats ${firstToken}–${lastToken}`;
          const candidate: SeatBlock = {
            seatIds: slice.map((c) => c.id),
            rowLabel: first.rowLabel,
            label: `Row ${first.rowLabel} · ${seatNums}`,
            score: avgScore,
            reason: scored[Math.floor(size / 2)].reason,
            isFrontRow,
            isExtremeSide,
          };
          if (!bestBlock || candidate.score > bestBlock.score) {
            bestBlock = candidate;
          }
        }
      }
      run = [];
    };

    for (let i = 0; i < rowCells.length; i++) {
      const curr = rowCells[i];
      const prev = rowCells[i - 1];
      const contiguous = prev && curr.colIndex === prev.colIndex + 1;
      if (!contiguous) flushRun();
      if (curr.state === 'open') run.push(curr);
      else flushRun();
    }
    flushRun();
  }

  const onlyPoorSeatsLeft = openSeats > 0 && (!hasGoodBlock || blocksAvailable === 0);

  return {
    totalSeats,
    openSeats,
    usableOpenSeats,
    maxAdjacentRun,
    blocksAvailable,
    goodSeatsOpen,
    bestBlock,
    onlyPoorSeatsLeft,
  };
}

export function statusFromSeatSummary(summary: SeatQualitySummary, partySize: number): AvailabilityStatus {
  if (summary.openSeats === 0) return 'sold_out';
  if (summary.maxAdjacentRun < partySize || summary.onlyPoorSeatsLeft) return 'almost_gone';
  const ratio = summary.totalSeats > 0 ? summary.openSeats / summary.totalSeats : 0;
  if (ratio > 0.3 && summary.goodSeatsOpen >= partySize) return 'plenty';
  if (ratio >= 0.1) return 'limited';
  return 'almost_gone';
}

export function statusFromListings(listingCount: number | null): AvailabilityStatus {
  if (listingCount == null) return 'unverified';
  if (listingCount <= 0) return 'sold_out';
  if (listingCount >= 50) return 'plenty';
  if (listingCount >= 10) return 'limited';
  return 'almost_gone';
}

/** Find a contiguous block of `partySize` open seats centered around a clicked seat, if possible. */
export function pickContiguousFromSeed(grid: SeatMapGrid, seedSeatId: string, partySize: number): string[] {
  const seed = grid.cells.find((c) => c.id === seedSeatId);
  if (!seed || seed.state !== 'open') return [];
  if (partySize <= 1) return [seed.id];

  const row = grid.cells
    .filter((c) => c.rowIndex === seed.rowIndex && c.state !== 'aisle')
    .sort((a, b) => a.colIndex - b.colIndex);

  const idx = row.findIndex((c) => c.id === seed.id);
  if (idx < 0) return [seed.id];

  // Expand to full contiguous open run containing seed.
  let left = idx;
  while (left > 0 && row[left - 1].state === 'open' && row[left - 1].colIndex === row[left].colIndex - 1) left--;
  let right = idx;
  while (right < row.length - 1 && row[right + 1].state === 'open' && row[right + 1].colIndex === row[right].colIndex + 1) right++;

  const run = row.slice(left, right + 1);
  if (run.length < partySize) return [seed.id];

  const seedOffset = idx - left;
  let start = Math.max(0, Math.min(seedOffset, run.length - partySize));
  if (start + partySize <= seedOffset) start = seedOffset - partySize + 1;
  return run.slice(start, start + partySize).map((c) => c.id);
}
