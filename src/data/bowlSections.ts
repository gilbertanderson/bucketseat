import { sightline } from './sightline';
import { VENUES, type Level, type Seat, type Tier } from './venue';

export interface BowlSectionSummary {
  section: string;
  level: Level;
  tier: Tier;
  seatIndices: number[];
  rows: number[];
  bestSeatIndex: number;
  bestRow: number;
  bestScore: number;
  bestReason: string;
  price: number;
  leftCount: number;
  badge?: 'Amazing' | 'Best Value' | 'Low';
  cx: number;
  cz: number;
  polygon: Array<[number, number]>;
  showCallout: boolean;
}

const ARENA_CALLOUT_SECTIONS = new Set([
  '207',
  '202',
  '205',
  '210',
  '213',
  '216',
  '105',
  '108',
  '112',
  '115',
  'Floor A',
]);

const STADIUM_CALLOUT_SECTIONS = new Set([
  '101',
  '105',
  '108',
  '112',
  '115',
  '120',
  '124',
  '304',
  '309',
  '318',
  '323',
]);

const cache = new Map<string, BowlSectionSummary[]>();

function hashSection(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Expand a polygon slightly outward/around its centroid so section wedges stay crisp with clean aisle gaps. */
function buildSectionPolygon(seats: Seat[], isCourtside: boolean): Array<[number, number]> {
  if (isCourtside) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of seats) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }
    return [
      [minX - 0.35, minZ - 0.35],
      [maxX + 0.35, minZ - 0.35],
      [maxX + 0.35, maxZ + 0.35],
      [minX - 0.35, maxZ + 0.35],
    ];
  }

  let minRow = Infinity;
  let maxRow = -Infinity;
  for (const s of seats) {
    if (s.row < minRow) minRow = s.row;
    if (s.row > maxRow) maxRow = s.row;
  }

  const inner = seats.filter((s) => s.row === minRow);
  const outer = seats.filter((s) => s.row === maxRow);

  // Order each arc cleanly by angular position around origin, handling the ±PI seam carefully.
  const avgCos = seats.reduce((sum, s) => sum + Math.cos(s.theta), 0);
  const avgSin = seats.reduce((sum, s) => sum + Math.sin(s.theta), 0);
  const meanTheta = Math.atan2(avgSin, avgCos);
  const relAngle = (theta: number) => {
    let d = theta - meanTheta;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };

  const sortArc = (list: Seat[]) => [...list].sort((a, b) => relAngle(a.theta) - relAngle(b.theta));
  const innerSorted = sortArc(inner);
  const outerSorted = sortArc(outer).reverse();

  // Sample evenly to keep SVG polygons ultra-lightweight and smooth.
  const sampleArc = (list: Seat[], maxPts = 6): Array<[number, number]> => {
    if (list.length <= maxPts) return list.map((s) => [s.x, s.z]);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < maxPts; i++) {
      const idx = Math.round((i / (maxPts - 1)) * (list.length - 1));
      pts.push([list[idx].x, list[idx].z]);
    }
    return pts;
  };

  // Gently expand radially outward/inward half a row depth for tight stadium wedge edges.
  const padRadial = (pts: Array<[number, number]>, delta: number): Array<[number, number]> =>
    pts.map(([x, z]) => {
      const r = Math.hypot(x, z) || 1;
      return [x + (x / r) * delta, z + (z / r) * delta];
    });

  return [...padRadial(sampleArc(innerSorted), -0.35), ...padRadial(sampleArc(outerSorted), 0.35)];
}

function deterministicArenaPrice(section: string, tier: Tier, baseMinPrice: number): number {
  if (section === '207') return Math.max(baseMinPrice, 178);
  if (section === 'Floor A') return 720;
  if (section === 'Floor B') return 695;
  const h = hashSection(section);
  if (tier === 'value') {
    const spread = [166, 172, 176, 185, 187, 202, 213];
    return Math.round(spread[h % spread.length] * (baseMinPrice / 166));
  }
  if (tier === 'standard') {
    const spread = [229, 258, 305, 332, 361];
    return Math.round(spread[h % spread.length] * (baseMinPrice / 166));
  }
  if (tier === 'premium') {
    const spread = [438, 446, 515, 600, 628];
    return Math.round(spread[h % spread.length] * (baseMinPrice / 166));
  }
  return Math.round(720 * (baseMinPrice / 166));
}

function deterministicStadiumPrice(section: string, tier: Tier, baseMinPrice: number): number {
  const h = hashSection(section);
  if (tier === 'value') return Math.round((baseMinPrice + (h % 28)));
  if (tier === 'standard') return Math.round(baseMinPrice * 1.9 + (h % 40));
  if (tier === 'premium') return Math.round(baseMinPrice * 3.4 + (h % 65));
  return Math.round(baseMinPrice * 4.2);
}

/**
 * Compute crisp 2D SVG section polygons, prices, badges, and real raycasted best-row sightlines
 * for Caprock Arena (NBA) or Pecan Grove Stadium (NFL). Cached per (venueId, baseMinPrice).
 */
export function buildBowlSections(venueId: 'arena' | 'stadium', baseMinPrice = venueId === 'arena' ? 166 : 65): BowlSectionSummary[] {
  const cacheKey = `${venueId}:${baseMinPrice}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const venue = VENUES[venueId];
  const bySection = new Map<string, Seat[]>();
  for (const s of venue.seats) {
    const list = bySection.get(s.section) ?? [];
    list.push(s);
    bySection.set(s.section, list);
  }

  const calloutSet = venueId === 'arena' ? ARENA_CALLOUT_SECTIONS : STADIUM_CALLOUT_SECTIONS;
  const summaries: BowlSectionSummary[] = [];

  for (const [section, seats] of bySection.entries()) {
    const rowsSet = new Set<number>();
    let sumX = 0;
    let sumZ = 0;
    const tierCounts = new Map<Tier, number>();
    for (const s of seats) {
      rowsSet.add(s.row);
      sumX += s.x;
      sumZ += s.z;
      tierCounts.set(s.tier, (tierCounts.get(s.tier) ?? 0) + 1);
    }
    const rows = [...rowsSet].sort((a, b) => a - b);
    const tier = [...tierCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const isCourtside = venueId === 'arena' && (section === 'Floor A' || section === 'Floor B');

    // Evaluate sightline across middle seat of each row (fast: ~10-16 raycasts per section).
    let bestSeat = seats[0];
    let bestScore = -1;
    let bestReason = '';
    for (const r of rows) {
      const rowSeats = seats.filter((s) => s.row === r).sort((a, b) => a.number - b.number);
      const mid = rowSeats[Math.floor(rowSeats.length / 2)];
      if (!mid) continue;
      const sl = sightline(mid, venue);
      if (sl.score > bestScore) {
        bestScore = sl.score;
        bestSeat = mid;
        bestReason = sl.reason;
      }
    }

    const price =
      venueId === 'arena'
        ? deterministicArenaPrice(section, tier, baseMinPrice)
        : deterministicStadiumPrice(section, tier, baseMinPrice);

    const h = hashSection(`${venueId}-${section}`);
    const leftCount = 2 + (h % 7);
    let badge: BowlSectionSummary['badge'];
    if (bestScore >= 82 || section === '207') badge = 'Amazing';
    else if (leftCount <= 3) badge = 'Low';
    else if (tier === 'value' && bestScore >= 72) badge = 'Best Value';

    summaries.push({
      section,
      level: seats[0].level,
      tier,
      seatIndices: seats.map((s) => s.index),
      rows,
      bestSeatIndex: bestSeat.index,
      bestRow: bestSeat.row,
      bestScore: Math.round(bestScore),
      bestReason,
      price,
      leftCount,
      badge,
      cx: sumX / seats.length,
      cz: sumZ / seats.length,
      polygon: buildSectionPolygon(seats, isCourtside),
      showCallout: calloutSet.has(section),
    });
  }

  cache.set(cacheKey, summaries);
  return summaries;
}

/** Pick a deterministic seat inside a given section and row (0 = left edge, 0.5 = center, 1 = right edge). */
export function pickSeatInSectionRow(
  venueId: 'arena' | 'stadium',
  section: string,
  row: number,
  seatOffsetRatio = 0.5,
): Seat | null {
  const rowSeats = VENUES[venueId].seats
    .filter((s) => s.section === section && s.row === row)
    .sort((a, b) => a.number - b.number);
  if (!rowSeats.length) return null;
  const clamped = Math.max(0, Math.min(1, seatOffsetRatio));
  const idx = Math.round(clamped * (rowSeats.length - 1));
  return rowSeats[idx] ?? null;
}

/** Return all seats in a specific section and row ordered by seat number. */
export function getSeatsInSectionRow(venueId: 'arena' | 'stadium', section: string, row: number): Seat[] {
  return VENUES[venueId].seats
    .filter((s) => s.section === section && s.row === row)
    .sort((a, b) => a.number - b.number);
}
