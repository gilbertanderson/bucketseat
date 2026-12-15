import { analyzeSeatMap, statusFromSeatSummary } from '../../shared/scoring';
import type { SeatCell, SeatMapGrid, SourceRef } from '../../shared/schema';

/** Subset of AMC Theatres Seating API v3 response (GET /v3/seating-layouts/{theatre}/{performance}). */
export interface AmcSeatingLayoutV3 {
  theatreNumber: number;
  performanceNumber: number;
  rows: number;
  columns: number;
  seats: Array<{
    row: number;
    column: number;
    seatName?: string;
    type?: string; // 'CanReserve' | 'NotASeat' | 'Wheelchair' | 'Companion'
    available?: boolean;
    seatTier?: string; // 'Preferred' | 'Value' | 'Standard'
  }>;
}

/** Pure parser converting AMC Seating API v3 layout JSON into BucketSeat's canonical SeatMapGrid. */
export function parseAmcSeatingLayout(layout: AmcSeatingLayoutV3, source: SourceRef, screenLabel = 'SCREEN'): SeatMapGrid {
  const byPos = new Map(layout.seats.map((s) => [`${s.row}:${s.column}`, s]));
  const cells: SeatCell[] = [];

  for (let r = 0; r < layout.rows; r++) {
    const rowLabel = String.fromCharCode(65 + r);
    let num = 1;
    for (let c = 0; c < layout.columns; c++) {
      const s = byPos.get(`${r + 1}:${c + 1}`) ?? byPos.get(`${r}:${c}`);
      if (!s || s.type === 'NotASeat') {
        cells.push({
          id: `${rowLabel}-aisle-${c}`,
          rowLabel,
          rowIndex: r,
          colIndex: c,
          seatNumber: null,
          state: 'aisle',
          kind: 'standard',
        });
        continue;
      }
      const seatNumber = num++;
      const state: SeatCell['state'] = s.available ? 'open' : 'taken';
      const kind: SeatCell['kind'] =
        s.type === 'Wheelchair'
          ? 'wheelchair'
          : s.type === 'Companion'
            ? 'companion'
            : s.seatTier === 'Preferred'
              ? 'premium'
              : 'recliner';

      cells.push({
        id: s.seatName || `${rowLabel}-${seatNumber}`,
        rowLabel,
        rowIndex: r,
        colIndex: c,
        seatNumber,
        state,
        kind,
      });
    }
  }

  return {
    id: `amc-${layout.theatreNumber}-${layout.performanceNumber}`,
    rows: layout.rows,
    cols: layout.columns,
    screenLabel,
    venueTemplate: 'cinema',
    cells,
    source,
  };
}

/** Fetch live AMC Seating v3 layout when AMC_VENDOR_KEY is configured. */
export async function fetchAmcSeatMap(theatreNumber: string, performanceNumber: string, vendorKey: string, partySize: number) {
  const checkedAt = new Date().toISOString();
  const res = await fetch(`https://api.amctheatres.com/v3/seating-layouts/${theatreNumber}/${performanceNumber}`, {
    headers: { 'X-AMC-Vendor-Key': vendorKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) throw new Error(`AMC Seating v3 HTTP ${res.status}`);
  const layout = (await res.json()) as AmcSeatingLayoutV3;
  const source: SourceRef = {
    providerId: 'amc',
    label: 'AMC',
    fullName: 'AMC Theatres',
    supplied: ['live seat map', 'open seat count', 'seat tier'],
    tier: 'seat_map',
    checkedAt,
    fromCache: false,
    sourceUrl: 'https://www.amctheatres.com/',
    priceBasis: 'face_value',
    transport: 'api',
  };
  const grid = parseAmcSeatingLayout(layout, source);
  const summary = analyzeSeatMap(grid, partySize);
  return { grid, summary, status: statusFromSeatSummary(summary, partySize) };
}
