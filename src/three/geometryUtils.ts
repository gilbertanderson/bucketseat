import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Normalize attributes (position, normal, uv only, non-indexed) and merge cleanly in three@0.187.0.
 * Disposes all input geometries.
 */
export function safeMergeGeometries(parts: THREE.BufferGeometry[], label = 'geometry'): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];
  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    raw.dispose();
    if (!g.getAttribute('position')) {
      g.dispose();
      continue;
    }
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip extra attributes (tangent, color, etc.) so mergeGeometries never returns null
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    normalized.push(g);
  }
  if (normalized.length === 0) {
    throw new Error(`No geometries to merge for ${label}`);
  }
  const merged = mergeGeometries(normalized, false);
  normalized.forEach((g) => g.dispose());
  if (!merged) {
    throw new Error(`Failed to merge geometries for ${label}`);
  }
  merged.computeBoundingSphere();
  return merged;
}

/** Rounded rectangle THREE.Shape centered at (cx, cy). */
export function createRoundedRectShape(width: number, height: number, radius: number, cx = 0, cy = 0): THREE.Shape {
  const r = Math.max(0.001, Math.min(radius, Math.min(width, height) * 0.48));
  const x = cx - width / 2;
  const y = cy - height / 2;
  const s = new THREE.Shape();
  s.moveTo(x + r, y);
  s.lineTo(x + width - r, y);
  s.quadraticCurveTo(x + width, y, x + width, y + r);
  s.lineTo(x + width, y + height - r);
  s.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  s.lineTo(x + r, y + height);
  s.quadraticCurveTo(x, y + height, x, y + height - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Rounded rectangle / stadium-oval hole Path centered at (cx, cy). */
export function createRoundedRectPath(cx: number, cy: number, width: number, height: number, radius: number): THREE.Path {
  const r = Math.max(0.001, Math.min(radius, Math.min(width, height) * 0.48));
  const x = cx - width / 2;
  const y = cy - height / 2;
  const p = new THREE.Path();
  p.moveTo(x + r, y);
  p.lineTo(x + width - r, y);
  p.quadraticCurveTo(x + width, y, x + width, y + r);
  p.lineTo(x + width, y + height - r);
  p.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  p.lineTo(x + r, y + height);
  p.quadraticCurveTo(x, y + height, x, y + height - r);
  p.lineTo(x, y + r);
  p.quadraticCurveTo(x, y, x + r, y);
  return p;
}

/**
 * Continuous curved pressurized aircraft/railcar sidewall with TRUE punched beveled oval/panoramic
 * window holes. Rows absent from `windowZs` automatically remain solid smooth curved wall panels.
 */
export function buildCurvedFuselageWallGeometry(opts: {
  length: number;
  zStart: number;
  yBottom: number;
  yTop: number;
  depth: number;
  curveBulge: number;
  windowZs: number[];
  windowW: number;
  windowH: number;
  windowY?: number;
  windowRadius: number;
  side: -1 | 1;
  bevelThickness?: number;
  bevelSize?: number;
  curveSegments?: number;
}): THREE.BufferGeometry {
  const {
    length,
    zStart,
    yBottom,
    yTop,
    depth,
    curveBulge,
    windowZs,
    windowW,
    windowH,
    windowRadius,
    side,
  } = opts;
  const height = yTop - yBottom;
  const winY = opts.windowY ?? (yBottom + yTop) * 0.52;
  const bevelT = opts.bevelThickness ?? 0.022;
  const bevelS = opts.bevelSize ?? 0.016;

  // Shape coordinates: u along Z (0..length), v along Y (yBottom..yTop)
  const shape = new THREE.Shape();
  shape.moveTo(0, yBottom);
  shape.lineTo(length, yBottom);
  shape.lineTo(length, yTop);
  shape.lineTo(0, yTop);
  shape.closePath();

  const margin = windowW * 0.5 + bevelS + 0.04;
  for (const wz of windowZs) {
    const cx = wz - zStart;
    if (cx < margin || cx > length - margin) continue;
    shape.holes.push(createRoundedRectPath(cx, winY, windowW, windowH, windowRadius));
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: 2,
    curveSegments: opts.curveSegments ?? 14,
    steps: 1,
  });

  // Orient so local Z runs from zStart..zStart+length, local Y is yBottom..yTop, local X is wall thickness centered at 0.
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  // After rotateY(-PI/2): old +x -> +z, old +z -> -x. Shift +z by zStart.
  geo.translate(0, 0, zStart);

  // Smooth horizontal fuselage barrel bend: belly & crown curve inward toward cabin centerline,
  // waist bows slightly outward like a real 787 / A321neo cross-section.
  const pos = geo.getAttribute('position');
  const midY = (yBottom + yTop) * 0.46;
  const halfH = Math.max(0.1, height * 0.54);
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const t = (py - midY) / halfH; // ~ -1 at floor, 0 at waist, +1 at upper cove
    const bend = t * t; // 0 at waist, 1 at floor/top
    const topExtra = t > 0 ? t * t * t * 0.45 : 0;
    const dx = -side * curveBulge * (bend + topExtra);
    pos.setX(i, pos.getX(i) + dx);
  }
  pos.needsUpdate = true;

  // Normalize UVs cleanly into repeating world meters for crisp micro-grain textures
  const uv = geo.getAttribute('uv');
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, pos.getZ(i) * 0.45, pos.getY(i) * 0.45);
    }
    uv.needsUpdate = true;
  }

  geo.computeVertexNormals();
  const out = geo.index ? geo.toNonIndexed() : geo;
  if (out !== geo) geo.dispose();
  out.computeBoundingSphere();
  return out;
}

/**
 * Lofted NACA-style cambered swept airfoil wing (root to tip, dihedral, smooth upper/lower skins, tip cap).
 */
export function buildSweptAirfoilWingGeometry(opts: {
  span: number;
  rootChord: number;
  tipChord: number;
  sweepBack: number;
  dihedralY: number;
  rootThick: number;
  tipThick: number;
  side: -1 | 1;
  stations?: number;
}): THREE.BufferGeometry {
  const { span, rootChord, tipChord, sweepBack, dihedralY, rootThick, tipThick, side } = opts;
  const stations = opts.stations ?? 8;
  // 16-point cambered airfoil perimeter around normalized chord c in [0..1] (0 = leading edge, 1 = trailing edge)
  const upperFracs = [0, 0.05, 0.14, 0.28, 0.45, 0.65, 0.84, 1.0];
  const lowerFracs = [0.84, 0.65, 0.45, 0.28, 0.14, 0.05];
  const profile: Array<[number, number]> = [];
  for (const c of upperFracs) {
    const yt = 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1015 * c * c * c * c);
    const yc = 0.025 * Math.sin(Math.PI * c);
    profile.push([c - 0.35, yc + yt]);
  }
  for (const c of lowerFracs) {
    const yt = 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1015 * c * c * c * c);
    const yc = 0.025 * Math.sin(Math.PI * c);
    profile.push([c - 0.35, yc - yt * 0.68]);
  }
  const ring = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s <= stations; s++) {
    const t = s / stations;
    const x = side * t * span;
    const chord = rootChord + (tipChord - rootChord) * t;
    const thick = rootThick + (tipThick - rootThick) * t;
    const zOff = t * sweepBack;
    const yOff = t * t * dihedralY * 0.35 + t * dihedralY * 0.65;
    for (let j = 0; j < ring; j++) {
      const [pc, pt] = profile[j];
      positions.push(x, yOff + pt * thick * 5.2, zOff + pc * chord);
      uvs.push(pc + 0.35, t * 2.5);
    }
  }

  for (let s = 0; s < stations; s++) {
    const a0 = s * ring;
    const b0 = (s + 1) * ring;
    for (let j = 0; j < ring; j++) {
      const jn = (j + 1) % ring;
      if (side === 1) {
        indices.push(a0 + j, b0 + j, a0 + jn);
        indices.push(a0 + jn, b0 + j, b0 + jn);
      } else {
        indices.push(a0 + j, a0 + jn, b0 + j);
        indices.push(a0 + jn, b0 + jn, b0 + j);
      }
    }
  }

  // Cap tip & root cleanly
  const capRing = (baseIdx: number, reverse: boolean) => {
    for (let j = 1; j < ring - 1; j++) {
      if (reverse) indices.push(baseIdx, baseIdx + j + 1, baseIdx + j);
      else indices.push(baseIdx, baseIdx + j, baseIdx + j + 1);
    }
  };
  capRing(0, side === 1);
  capRing(stations * ring, side === -1);

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexed.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  indexed.setIndex(indices);
  indexed.computeVertexNormals();
  const nonIdx = indexed.toNonIndexed();
  indexed.dispose();
  nonIdx.computeBoundingSphere();
  return nonIdx;
}

/** Smooth curved blended sharklet / winglet swept upward and back from the wingtip. */
export function buildBlendedWingletGeometry(opts: {
  height: number;
  rootChord: number;
  tipChord: number;
  sweepBack: number;
  cantDeg: number;
  side: -1 | 1;
}): THREE.BufferGeometry {
  const { height, rootChord, tipChord, sweepBack, cantDeg, side } = opts;
  const cantRad = (cantDeg * Math.PI) / 180;
  const stations = 7;
  const prof: Array<[number, number]> = [
    [-0.45, 0],
    [-0.25, 0.055],
    [0.05, 0.05],
    [0.55, 0],
    [0.05, -0.028],
    [-0.25, -0.032],
  ];
  const ring = prof.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s <= stations; s++) {
    const t = s / stations;
    const blend = Math.pow(t, 1.35);
    const x = side * Math.sin(cantRad) * t * height * 0.65;
    const y = Math.pow(t, 1.15) * height;
    const z = blend * sweepBack;
    const chord = rootChord + (tipChord - rootChord) * t;
    const thick = (1 - t * 0.52) * 0.85;
    for (let j = 0; j < ring; j++) {
      const [pc, pt] = prof[j];
      positions.push(x + side * pt * thick, y, z + pc * chord);
      uvs.push(pc + 0.5, t);
    }
  }

  for (let s = 0; s < stations; s++) {
    const a0 = s * ring;
    const b0 = (s + 1) * ring;
    for (let j = 0; j < ring; j++) {
      const jn = (j + 1) % ring;
      indices.push(a0 + j, b0 + j, a0 + jn);
      indices.push(a0 + jn, b0 + j, b0 + jn);
    }
  }
  const top = stations * ring;
  for (let j = 1; j < ring - 1; j++) {
    indices.push(top, top + j, top + j + 1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  const out = g.toNonIndexed();
  g.dispose();
  out.computeBoundingSphere();
  return out;
}

/** True hollow aerodynamic turbofan nacelle shell (inlet lip, deep inner intake barrel, outer cowling, nozzle). */
export function buildTurbofanNacelleGeometry(opts: { radius: number; length: number }): THREE.BufferGeometry {
  const { radius: r, length: len } = opts;
  const half = len / 2;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(r * 0.72, half * 0.55),
    new THREE.Vector2(r * 0.78, half * 0.86),
    new THREE.Vector2(r * 0.84, half * 0.99),
    new THREE.Vector2(r * 0.92, half),
    new THREE.Vector2(r * 1.0, half * 0.82),
    new THREE.Vector2(r * 1.04, half * 0.35),
    new THREE.Vector2(r * 1.0, -half * 0.35),
    new THREE.Vector2(r * 0.84, -half * 0.92),
    new THREE.Vector2(r * 0.72, -half),
    new THREE.Vector2(r * 0.64, -half * 0.86),
    new THREE.Vector2(r * 0.68, -half * 0.4),
    new THREE.Vector2(r * 0.72, half * 0.55),
  ];
  const lathe = new THREE.LatheGeometry(pts, 24);
  lathe.rotateX(Math.PI / 2); // Align intake axis along Z
  lathe.computeVertexNormals();
  const out = lathe.toNonIndexed();
  lathe.dispose();
  out.computeBoundingSphere();
  return out;
}

/** Sine-wave pleated vertical curtain geometry (cinema velvet drapes, theater hall, train window curtains). */
export function buildFlutedCurtainGeometry(
  width: number,
  height: number,
  depth = 0.08,
  folds = 6,
): THREE.BufferGeometry {
  const steps = Math.max(12, folds * 6);
  const shape = new THREE.Shape();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = -width / 2 + t * width;
    const y = Math.sin(t * folds * Math.PI * 2) * (depth * 0.5) + depth * 0.25;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const x = -width / 2 + t * width;
    const y = Math.sin(t * folds * Math.PI * 2) * (depth * 0.5) - depth * 0.25;
    shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    steps: 1,
    curveSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2, 0);
  geo.computeVertexNormals();
  const out = geo.index ? geo.toNonIndexed() : geo;
  if (out !== geo) geo.dispose();
  out.computeBoundingSphere();
  return out;
}

/** Open-lattice box aluminum concert truss with 4 tubular chords and diagonal Warren cross-bracing. */
export function buildOpenLatticeTrussGeometry(
  length: number,
  width = 0.36,
  height = 0.36,
  bays = 10,
  axis: 'x' | 'y' = 'x',
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const hw = width / 2;
  const hh = height / 2;
  const chordR = 0.024;
  const braceR = 0.012;

  // 4 longitudinal chords
  for (const sy of [-hh, hh]) {
    for (const sz of [-hw, hw]) {
      const c = new THREE.CylinderGeometry(chordR, chordR, length, 5);
      if (axis === 'x') c.rotateZ(Math.PI / 2);
      c.translate(axis === 'x' ? 0 : sz, axis === 'x' ? sy : 0, axis === 'x' ? sz : sy);
      parts.push(c);
    }
  }

  const bayLen = length / bays;
  const addStrut = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 0.001) return;
    const cyl = new THREE.CylinderGeometry(r, r, len, 4);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    cyl.applyQuaternion(quat);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    cyl.translate(mid.x, mid.y, mid.z);
    parts.push(cyl);
  };

  for (let i = 0; i <= bays; i++) {
    const p = -length / 2 + i * bayLen;
    // Square bulkhead collar frame at each station
    if (axis === 'x') {
      const p0 = new THREE.Vector3(p, -hh, -hw);
      const p1 = new THREE.Vector3(p, hh, -hw);
      const p2 = new THREE.Vector3(p, hh, hw);
      const p3 = new THREE.Vector3(p, -hh, hw);
      addStrut(p0, p1, braceR);
      addStrut(p1, p2, braceR);
      addStrut(p2, p3, braceR);
      addStrut(p3, p0, braceR);
      if (i < bays) {
        const q = p + bayLen;
        const flip = i % 2 === 0;
        addStrut(new THREE.Vector3(p, flip ? -hh : hh, -hw), new THREE.Vector3(q, flip ? hh : -hh, -hw), braceR);
        addStrut(new THREE.Vector3(p, flip ? hh : -hh, hw), new THREE.Vector3(q, flip ? -hh : hh, hw), braceR);
        addStrut(new THREE.Vector3(p, hh, flip ? -hw : hw), new THREE.Vector3(q, hh, flip ? hw : -hw), braceR);
        addStrut(new THREE.Vector3(p, -hh, flip ? hw : -hw), new THREE.Vector3(q, -hh, flip ? -hw : hw), braceR);
      }
    } else {
      const p0 = new THREE.Vector3(-hw, p, -hh);
      const p1 = new THREE.Vector3(hw, p, -hh);
      const p2 = new THREE.Vector3(hw, p, hh);
      const p3 = new THREE.Vector3(-hw, p, hh);
      addStrut(p0, p1, braceR);
      addStrut(p1, p2, braceR);
      addStrut(p2, p3, braceR);
      addStrut(p3, p0, braceR);
      if (i < bays) {
        const q = p + bayLen;
        const flip = i % 2 === 0;
        addStrut(new THREE.Vector3(flip ? -hw : hw, p, -hh), new THREE.Vector3(flip ? hw : -hw, q, -hh), braceR);
        addStrut(new THREE.Vector3(flip ? hw : -hw, p, hh), new THREE.Vector3(flip ? -hw : hw, q, hh), braceR);
        addStrut(new THREE.Vector3(-hw, p, flip ? -hh : hh), new THREE.Vector3(-hw, q, flip ? hh : -hh), braceR);
        addStrut(new THREE.Vector3(hw, p, flip ? hh : -hh), new THREE.Vector3(hw, q, flip ? -hh : hh), braceR);
      }
    }
  }

  return safeMergeGeometries(parts, 'open-lattice-truss');
}
