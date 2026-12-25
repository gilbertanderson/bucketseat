import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildBlendedWingletGeometry,
  buildCurvedFuselageWallGeometry,
  buildFlutedCurtainGeometry,
  buildOpenLatticeTrussGeometry,
  buildSweptAirfoilWingGeometry,
  buildTurbofanNacelleGeometry,
  safeMergeGeometries,
} from './geometryUtils';
import { buildCheeringPatronGeometry, buildPerformerSilhouetteGeometry } from '../scene/xrSpatial';

function assertValidGeometry(geo: THREE.BufferGeometry) {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  expect(pos).toBeDefined();
  expect(pos.count).toBeGreaterThan(0);
  expect(nor).toBeDefined();
  expect(nor.count).toBe(pos.count);
  expect(uv).toBeDefined();
  expect(uv.count).toBe(pos.count);
  expect(geo.boundingSphere).not.toBeNull();
  geo.dispose();
}

describe('procedural sculpted geometry builders', () => {
  it('merges mixed indexed/non-indexed/UV-less geometries safely', () => {
    const a = new THREE.BoxGeometry(1, 1, 1);
    const b = new THREE.CylinderGeometry(0.4, 0.5, 1, 10).toNonIndexed();
    b.deleteAttribute('uv');
    const merged = safeMergeGeometries([a, b], 'test-merge');
    assertValidGeometry(merged);
  });

  it('builds curved fuselage sidewalls with punched oval windows and solid wall spans', () => {
    const withWins = buildCurvedFuselageWallGeometry({
      length: 10,
      zStart: 0.2,
      yBottom: 0.04,
      yTop: 2.1,
      depth: 0.11,
      curveBulge: 0.24,
      windowZs: [2.0, 3.0, 5.0],
      windowW: 0.34,
      windowH: 0.44,
      windowRadius: 0.14,
      side: 1,
    });
    const solid = buildCurvedFuselageWallGeometry({
      length: 10,
      zStart: 0.2,
      yBottom: 0.04,
      yTop: 2.1,
      depth: 0.11,
      curveBulge: 0.24,
      windowZs: [],
      windowW: 0.34,
      windowH: 0.44,
      windowRadius: 0.14,
      side: -1,
    });
    expect(withWins.getAttribute('position').count).toBeGreaterThan(solid.getAttribute('position').count);
    assertValidGeometry(withWins);
    assertValidGeometry(solid);
  });

  it('builds lofted swept airfoil wing, blended winglet, hollow turbofan nacelle, curtain, lattice truss & silhouettes', () => {
    assertValidGeometry(
      buildSweptAirfoilWingGeometry({
        span: 9,
        rootChord: 3.4,
        tipChord: 1.0,
        sweepBack: 3.0,
        dihedralY: 0.75,
        rootThick: 0.12,
        tipThick: 0.04,
        side: 1,
      }),
    );
    assertValidGeometry(
      buildBlendedWingletGeometry({
        height: 1.35,
        rootChord: 1.0,
        tipChord: 0.4,
        sweepBack: 0.6,
        cantDeg: 22,
        side: -1,
      }),
    );
    assertValidGeometry(buildTurbofanNacelleGeometry({ radius: 0.56, length: 2.0 }));
    assertValidGeometry(buildFlutedCurtainGeometry(1.2, 5.5, 0.2, 6));
    assertValidGeometry(buildOpenLatticeTrussGeometry(10, 0.36, 0.36, 12, 'x'));
    assertValidGeometry(buildCheeringPatronGeometry());
    assertValidGeometry(buildPerformerSilhouetteGeometry());
  });
});
