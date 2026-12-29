import { BoxGeometry, BufferGeometry, CylinderGeometry, RingGeometry, Shape, ExtrudeGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BALCONY } from '../data/venue';
import { safeMergeGeometries } from '../three/geometryUtils';

const DEG = Math.PI / 180;
const SPAN = 52 * DEG;

/** A flat annular sector on the XZ plane, centered on the stage front, at height y. */
export function treadGeometry(r0: number, r1: number, y: number, span = SPAN) {
  const g = new RingGeometry(r0, r1, 48, 1, -Math.PI / 2 - span, 2 * span);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/** A vertical curved band (riser face or rail) at radius r. */
export function bandGeometry(r: number, y0: number, h: number, span = SPAN) {
  const g = new CylinderGeometry(r, r, h, 48, 1, true, -span, 2 * span);
  g.translate(0, y0 + h / 2, 0);
  return g;
}

export function tieredFloor(rows: number, r0: number, depth: number, y0: number, rise: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < rows; i++) {
    const r = r0 + i * depth;
    const y = y0 + i * rise;
    parts.push(treadGeometry(r - depth / 2, r + depth / 2, y));
    if (rise > 0.001) parts.push(bandGeometry(r - depth / 2, y - rise, rise));
  }
  return mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
}

export function balconySlab(): BufferGeometry {
  const parts = [
    treadGeometry(BALCONY.rInner, BALCONY.rOuter, BALCONY.underside),
    bandGeometry(BALCONY.rInner, BALCONY.underside, BALCONY.top - BALCONY.underside),
  ];
  return mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
}

/** Lightweight sculpted curved-top stadium chair (~64 tris/seat for fast 2.6k–14.4k instancing). Sitter faces local -z. */
export function seatGeometry() {
  // Contoured rounded seat pan
  const cushion = new BoxGeometry(0.43, 0.095, 0.41);
  cushion.translate(0, 0.42, 0);

  // Curved-arch ergonomic backrest profile (catches arena rim highlights cleanly across 7k+ seats)
  const arch = new Shape();
  arch.moveTo(-0.215, -0.24);
  arch.lineTo(0.215, -0.24);
  arch.lineTo(0.215, 0.12);
  arch.quadraticCurveTo(0.215, 0.25, 0, 0.265);
  arch.quadraticCurveTo(-0.215, 0.25, -0.215, 0.12);
  arch.closePath();
  const back = new ExtrudeGeometry(arch, { depth: 0.082, bevelEnabled: false, curveSegments: 4, steps: 1 });
  back.translate(0, 0, -0.041);
  back.rotateX(-0.14);
  back.translate(0, 0.67, 0.195);

  // Slim center pedestal stanchion
  const base = new BoxGeometry(0.085, 0.38, 0.24);
  base.translate(0, 0.19, 0.03);

  return safeMergeGeometries([cushion, back, base], 'stadium-seat');
}
