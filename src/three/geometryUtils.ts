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

  // Shape coordinates: u along Z (0..length), v along Y (yBottom..yTop).
  // Subdivide top/bottom edges so Earcut triangulation stays neat and local around windows.
  const edgeSteps = Math.max(4, Math.round(length / 0.45));
  const shape = new THREE.Shape();
  shape.moveTo(0, yBottom);
  for (let i = 1; i <= edgeSteps; i++) shape.lineTo((i / edgeSteps) * length, yBottom);
  shape.lineTo(length, yTop);
  for (let i = edgeSteps - 1; i >= 0; i--) shape.lineTo((i / edgeSteps) * length, yTop);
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
  // Apply exact analytic barrel normals to primary ±X wall-skin vertices so diagonal Earcut edges never crease
  const nor = geo.getAttribute('normal');
  const tmpN = new THREE.Vector3();
  for (let i = 0; i < nor.count; i++) {
    const nx = nor.getX(i);
    if (Math.abs(nx) > 0.72) {
      const py = pos.getY(i);
      const t = (py - midY) / halfH;
      const ddxDy = (-side * curveBulge * (2 * t + (t > 0 ? 1.35 * t * t : 0))) / halfH;
      const nxSign = Math.sign(nx);
      tmpN.set(nxSign, -nxSign * ddxDy, 0).normalize();
      nor.setXYZ(i, tmpN.x, tmpN.y, 0);
    }
  }
  nor.needsUpdate = true;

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

export interface Boeing737CutawayGeometries {
  fuselageBelly: THREE.BufferGeometry;
  noseCone: THREE.BufferGeometry;
  cockpitGlass: THREE.BufferGeometry;
  tailCone: THREE.BufferGeometry;
  verticalFin: THREE.BufferGeometry;
  horizontalStab: THREE.BufferGeometry;
  apuNozzle: THREE.BufferGeometry;
  cutawayRim: THREE.BufferGeometry;
}

/**
 * Sculpted Boeing 737 cutaway exterior silhouette geometries (nose along -Z, tail along +Z):
 * - Open-top lower fuselage U-shell with subtle wing-to-body belly fairing
 * - Slightly drooped ogive radome nose cone with classic Boeing 737 stepped cockpit brow
 * - 6-pane wraparound flight-deck windshield glass band (with painted fuselage pillars between panes)
 * - Signature high-spine, dramatically upswept rear tailcone + tapered APU exhaust cone
 * - Swept vertical stabilizer with forward triangular dorsal fin fillet
 * - Twin swept airfoil horizontal stabilizers + satin aluminum cutaway rim frames
 */
export function buildBoeing737CutawayGeometries(opts: {
  halfW: number;
  frontZ: number;
  backZ: number;
  wingStartZ: number;
  wingEndZ: number;
  cutawayTopY: number;
}): Boeing737CutawayGeometries {
  const { halfW, frontZ, backZ, wingStartZ, wingEndZ, cutawayTopY } = opts;
  const cy = 0.78;
  const rx = halfW + 0.05;
  const ry = rx * 1.06;

  // 1. Open-top lower fuselage belly shell stopped just below the oval window sills (y ~ 0.895)
  // so all punched cabin windows remain visible on the exterior cutaway silhouette.
  const bellyTopY = Math.min(cutawayTopY, 0.86);
  const bellyEdgeRatio = Math.max(-0.85, Math.min(0.85, (cy - bellyTopY) / ry));
  const bellyThetaStart = Math.asin(bellyEdgeRatio);
  const bellyThetaEnd = Math.PI - bellyThetaStart;
  // Rim arch still hugs the full cutawayTopY so satin-aluminum trim rails align with upper sidewalls.
  const edgeRatio = Math.max(-0.85, Math.min(0.85, (cy - cutawayTopY) / ry));
  const thetaStart = Math.asin(edgeRatio); // negative when cutawayTopY > cy
  const thetaEnd = Math.PI - thetaStart;
  const bellyZStations = 14;
  const bellyArcSegs = 18;
  const bellyPos: number[] = [];
  const bellyUv: number[] = [];
  const bellyIdx: number[] = [];
  const z0 = frontZ - 0.05;
  const z1 = backZ + 0.05;

  for (let s = 0; s <= bellyZStations; s++) {
    const t = s / bellyZStations;
    const z = z0 + (z1 - z0) * t;
    // Smooth wing-to-body belly fairing bulge beneath wing box
    const wfStart = wingStartZ - 0.75;
    const wfEnd = wingEndZ + 1.0;
    let fairing = 0;
    if (z > wfStart && z < wfEnd) {
      const u = (z - wfStart) / Math.max(0.1, wfEnd - wfStart);
      fairing = Math.sin(u * Math.PI) * 0.14 * ry;
    }
    for (let j = 0; j <= bellyArcSegs; j++) {
      const jt = j / bellyArcSegs;
      const th = bellyThetaStart + (bellyThetaEnd - bellyThetaStart) * jt;
      const bellyFactor = Math.max(0, Math.sin(th));
      const x = Math.cos(th) * rx;
      const y = cy - Math.sin(th) * ry - bellyFactor * bellyFactor * fairing;
      bellyPos.push(x, y, z);
      bellyUv.push(jt * 2, t * 4);
    }
  }
  const bStride = bellyArcSegs + 1;
  for (let s = 0; s < bellyZStations; s++) {
    const a0 = s * bStride;
    const b0 = (s + 1) * bStride;
    for (let j = 0; j < bellyArcSegs; j++) {
      bellyIdx.push(a0 + j, b0 + j, a0 + j + 1);
      bellyIdx.push(a0 + j + 1, b0 + j, b0 + j + 1);
    }
  }
  const bellyRaw = new THREE.BufferGeometry();
  bellyRaw.setAttribute('position', new THREE.Float32BufferAttribute(bellyPos, 3));
  bellyRaw.setAttribute('uv', new THREE.Float32BufferAttribute(bellyUv, 2));
  bellyRaw.setIndex(bellyIdx);
  bellyRaw.computeVertexNormals();
  const fuselageBelly = bellyRaw.toNonIndexed();
  bellyRaw.dispose();
  fuselageBelly.computeBoundingSphere();

  // Helper returning exact Boeing 737 nose surface point at axial fraction t in [0..1] and azimuth theta in [0..2PI]
  const noseLen = Math.max(3.6, rx * 2.55);
  const sampleNose = (t: number, th: number, normalOffset = 0): [number, number, number] => {
    const rScale = Math.max(0.015, Math.pow(Math.max(0, 1 - t), 0.56));
    const localCy = cy - 0.34 * ry * Math.pow(t, 1.32);
    // Iconic stepped Boeing 737 cockpit brow pinch across the upper crown
    const browFactor =
      Math.sin(Math.max(0, Math.min(1, (t - 0.14) / 0.42)) * Math.PI) *
      Math.pow(Math.max(0, Math.sin(th)), 1.6);
    const rxT = rx * rScale + normalOffset;
    const ryT = ry * rScale * (1 - 0.16 * browFactor) + normalOffset;
    return [Math.cos(th) * rxT, localCy + Math.sin(th) * ryT, frontZ - t * noseLen];
  };

  // 2. Nose cone loft (-Z forward from frontZ)
  const noseStations = 12;
  const noseSegs = 20;
  const nosePos: number[] = [];
  const noseUv: number[] = [];
  const noseIdx: number[] = [];
  for (let s = 0; s <= noseStations; s++) {
    const t = s / noseStations;
    for (let j = 0; j <= noseSegs; j++) {
      const th = (j / noseSegs) * Math.PI * 2;
      const [px, py, pz] = sampleNose(t, th);
      nosePos.push(px, py, pz);
      noseUv.push(j / noseSegs, t);
    }
  }
  const nStride = noseSegs + 1;
  for (let s = 0; s < noseStations; s++) {
    const a0 = s * nStride;
    const b0 = (s + 1) * nStride;
    for (let j = 0; j < noseSegs; j++) {
      noseIdx.push(a0 + j, b0 + j, a0 + j + 1);
      noseIdx.push(a0 + j + 1, b0 + j, b0 + j + 1);
    }
  }
  // Radome tip cap facing -Z
  const tipCenterIdx = nosePos.length / 3;
  nosePos.push(0, cy - 0.34 * ry, frontZ - noseLen - 0.04);
  noseUv.push(0.5, 1);
  const lastNoseRing = noseStations * nStride;
  for (let j = 0; j < noseSegs; j++) {
    noseIdx.push(tipCenterIdx, lastNoseRing + j + 1, lastNoseRing + j);
  }
  const noseRaw = new THREE.BufferGeometry();
  noseRaw.setAttribute('position', new THREE.Float32BufferAttribute(nosePos, 3));
  noseRaw.setAttribute('uv', new THREE.Float32BufferAttribute(noseUv, 2));
  noseRaw.setIndex(noseIdx);
  noseRaw.computeVertexNormals();
  const noseCone = noseRaw.toNonIndexed();
  noseRaw.dispose();
  noseCone.computeBoundingSphere();

  // 3. 6-pane Boeing 737 wraparound flight-deck windshield glass hugging the cockpit brow
  const glassParts: THREE.BufferGeometry[] = [];
  const paneCount = 6;
  const spanMin = Math.PI * 0.5 - 1.12;
  const spanMax = Math.PI * 0.5 + 1.12;
  const paneGap = 0.036;
  const paneWidth = (spanMax - spanMin - paneGap * (paneCount - 1)) / paneCount;
  for (let p = 0; p < paneCount; p++) {
    const a0 = spanMin + p * (paneWidth + paneGap);
    const a1 = a0 + paneWidth;
    // Slight upsweep on outer side eyebrow panes for unmistakable 737 nose character
    const outer = Math.abs(p - 2.5) > 1.5 ? 0.02 : 0;
    const t0 = 0.25 + outer * 0.4;
    const t1 = 0.45 - outer * 0.5;
    const p00 = sampleNose(t0, a0, 0.028);
    const p01 = sampleNose(t0, a1, 0.028);
    const p10 = sampleNose(t1, a0, 0.028);
    const p11 = sampleNose(t1, a1, 0.028);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          ...p00, ...p10, ...p01,
          ...p01, ...p10, ...p11,
        ],
        3,
      ),
    );
    pg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1], 2));
    pg.computeVertexNormals();
    glassParts.push(pg);
  }
  const cockpitGlass = safeMergeGeometries(glassParts, 'b737-cockpit-glass');

  // 4. Upswept high-spine Boeing 737 rear tailcone (+Z aft from backZ)
  const tailLen = Math.max(4.4, rx * 3.1);
  const tailStations = 12;
  const tailSegs = 20;
  const tailPos: number[] = [];
  const tailUv: number[] = [];
  const tailIdx: number[] = [];
  const tailTopY = (t: number) => cy + ry * (1 - 0.14 * t);
  const tailBotY = (t: number) => cy - ry * (1 - 1.56 * Math.pow(t, 1.15));
  for (let s = 0; s <= tailStations; s++) {
    const t = s / tailStations;
    const top = tailTopY(t);
    const bot = tailBotY(t);
    const midY = (top + bot) * 0.5;
    const ryT = Math.max(0.11, (top - bot) * 0.5);
    const rxT = Math.max(0.09, rx * (1 - 0.86 * Math.pow(t, 1.1)));
    const pz = backZ + t * tailLen;
    for (let j = 0; j <= tailSegs; j++) {
      const th = (j / tailSegs) * Math.PI * 2;
      tailPos.push(Math.cos(th) * rxT, midY + Math.sin(th) * ryT, pz);
      tailUv.push(j / tailSegs, t);
    }
  }
  const tStride = tailSegs + 1;
  for (let s = 0; s < tailStations; s++) {
    const a0 = s * tStride;
    const b0 = (s + 1) * tStride;
    for (let j = 0; j < tailSegs; j++) {
      tailIdx.push(a0 + j, a0 + j + 1, b0 + j);
      tailIdx.push(a0 + j + 1, b0 + j + 1, b0 + j);
    }
  }
  // Cap aft tail tip
  const tailTipY = (tailTopY(1) + tailBotY(1)) * 0.5;
  const tailCapIdx = tailPos.length / 3;
  tailPos.push(0, tailTipY, backZ + tailLen + 0.04);
  tailUv.push(0.5, 1);
  const lastTailRing = tailStations * tStride;
  for (let j = 0; j < tailSegs; j++) {
    tailIdx.push(tailCapIdx, lastTailRing + j, lastTailRing + j + 1);
  }
  const tailRaw = new THREE.BufferGeometry();
  tailRaw.setAttribute('position', new THREE.Float32BufferAttribute(tailPos, 3));
  tailRaw.setAttribute('uv', new THREE.Float32BufferAttribute(tailUv, 2));
  tailRaw.setIndex(tailIdx);
  tailRaw.computeVertexNormals();
  const tailCone = tailRaw.toNonIndexed();
  tailRaw.dispose();
  tailCone.computeBoundingSphere();

  // 5. Brushed-titanium APU exhaust nozzle cone at tail tip
  const apuRaw = new THREE.CylinderGeometry(0.11, 0.17, 0.34, 12);
  apuRaw.rotateX(Math.PI / 2);
  apuRaw.translate(0, tailTipY, backZ + tailLen + 0.12);
  apuRaw.computeVertexNormals();
  const apuNozzle = apuRaw.toNonIndexed();
  apuRaw.dispose();
  apuNozzle.computeBoundingSphere();

  // 6. Iconic swept vertical stabilizer with signature forward triangular dorsal fin fillet
  const finTopY = cy + ry + Math.max(3.0, rx * 2.1);
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.42, tailTopY(0) - 0.18);
  finShape.lineTo(tailLen * 0.38, cy + ry * 1.32);
  finShape.lineTo(tailLen * 0.92, finTopY);
  finShape.lineTo(tailLen * 0.92 + 1.15, finTopY - 0.16);
  finShape.lineTo(tailLen * 0.96, tailTopY(1) - 0.1);
  finShape.closePath();

  const finRaw = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.03,
    bevelSegments: 2,
    curveSegments: 2,
  });
  finRaw.translate(0, 0, -0.08);
  finRaw.rotateY(-Math.PI / 2);
  finRaw.translate(0, 0, backZ);
  finRaw.computeVertexNormals();
  const verticalFin = finRaw.index ? finRaw.toNonIndexed() : finRaw;
  if (verticalFin !== finRaw) finRaw.dispose();
  verticalFin.computeBoundingSphere();

  // 7. Twin swept airfoil horizontal tailplanes
  const stabParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const stab = buildSweptAirfoilWingGeometry({
      span: Math.max(3.1, rx * 2.15),
      rootChord: Math.max(1.55, rx * 1.08),
      tipChord: Math.max(0.55, rx * 0.38),
      sweepBack: 1.25,
      dihedralY: 0.28,
      rootThick: 0.065,
      tipThick: 0.025,
      side,
      stations: 5,
    });
    stab.translate(side * rx * 0.24, cy + ry * 0.56, backZ + tailLen * 0.68);
    stabParts.push(stab);
  }
  const horizontalStab = safeMergeGeometries(stabParts, 'b737-horizontal-stab');

  // 8. Satin-aluminum cutaway rim rails & curved end pressure-arch trim frames
  const rimParts: THREE.BufferGeometry[] = [];
  const cabinLen = backZ - frontZ + 0.12;
  const midZ = (frontZ + backZ) * 0.5;
  for (const side of [-1, 1] as const) {
    const rail = new THREE.BoxGeometry(0.11, 0.055, cabinLen);
    rail.translate(side * (halfW - 0.04), cutawayTopY + 0.015, midZ);
    rimParts.push(rail);
  }
  for (const rz of [frontZ, backZ]) {
    const curvePts: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const th = thetaStart + (thetaEnd - thetaStart) * (i / 14);
      curvePts.push(new THREE.Vector3(Math.cos(th) * (rx - 0.01), cy - Math.sin(th) * (ry - 0.01), rz));
    }
    const archCurve = new THREE.CatmullRomCurve3(curvePts);
    rimParts.push(new THREE.TubeGeometry(archCurve, 14, 0.036, 6, false));
  }
  const cutawayRim = safeMergeGeometries(rimParts, 'b737-cutaway-rim');

  return {
    fuselageBelly,
    noseCone,
    cockpitGlass,
    tailCone,
    verticalFin,
    horizontalStab,
    apuNozzle,
    cutawayRim,
  };
}
