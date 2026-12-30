import { BufferGeometry, Float32BufferAttribute } from 'three';
import { grow, loopPoint, perimeter, type RoundedRect } from '../data/bowl';

type Pt = { x: number; z: number };
const SAMPLES = 220;

function quads(out: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) {
  out.push(...a, ...b, ...c, ...a, ...c, ...d);
}

function finish(pos: number[], uv?: number[]) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Stepped seating floor that follows the bowl's rounded rectangle, row by row. */
export function tieredBowl(base: RoundedRect, rows: number, depth: number, y0: number, rise: number, include?: (p: Pt) => boolean) {
  const pos: number[] = [];
  for (let i = 0; i < rows; i++) {
    const inner = grow(base, i * depth);
    const outer = grow(base, (i + 1) * depth);
    const y = y0 + i * rise;
    const Pi = perimeter(inner);
    const Po = perimeter(outer);
    for (let k = 0; k < SAMPLES; k++) {
      const a = loopPoint(inner, (k / SAMPLES) * Pi);
      const b = loopPoint(inner, ((k + 1) / SAMPLES) * Pi);
      if (include && !(include(a) && include(b))) continue;
      const c = loopPoint(outer, ((k + 1) / SAMPLES) * Po);
      const d = loopPoint(outer, (k / SAMPLES) * Po);
      quads(pos, [a.x, y, a.z], [b.x, y, b.z], [c.x, y, c.z], [d.x, y, d.z]);
      quads(pos, [a.x, y - Math.max(rise, 0.3), a.z], [b.x, y - Math.max(rise, 0.3), b.z], [b.x, y, b.z], [a.x, y, a.z]);
    }
  }
  return finish(pos);
}

/** A vertical wall following a loop, from y0 to y1, with arc-length UVs. */
export function loopWall(rr: RoundedRect, y0: number, y1: number, include?: (p: Pt) => boolean, uRepeats = 8) {
  const pos: number[] = [];
  const uv: number[] = [];
  const P = perimeter(rr);
  for (let k = 0; k < SAMPLES; k++) {
    const a = loopPoint(rr, (k / SAMPLES) * P);
    const b = loopPoint(rr, ((k + 1) / SAMPLES) * P);
    if (include && !(include(a) && include(b))) continue;
    quads(pos, [a.x, y0, a.z], [b.x, y0, b.z], [b.x, y1, b.z], [a.x, y1, a.z]);
    const u0 = (k / SAMPLES) * uRepeats;
    const u1 = ((k + 1) / SAMPLES) * uRepeats;
    uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
  }
  return finish(pos, uv);
}

/** A flat band between two loops at height y (a concourse, or the underside of a deck). */
export function loopBand(inner: RoundedRect, outer: RoundedRect, y: number, include?: (p: Pt) => boolean) {
  const pos: number[] = [];
  const Pi = perimeter(inner);
  const Po = perimeter(outer);
  for (let k = 0; k < SAMPLES; k++) {
    const a = loopPoint(inner, (k / SAMPLES) * Pi);
    const b = loopPoint(inner, ((k + 1) / SAMPLES) * Pi);
    if (include && !(include(a) && include(b))) continue;
    const c = loopPoint(outer, ((k + 1) / SAMPLES) * Po);
    const d = loopPoint(outer, (k / SAMPLES) * Po);
    quads(pos, [a.x, y, a.z], [b.x, y, b.z], [c.x, y, c.z], [d.x, y, d.z]);
  }
  return finish(pos);
}
