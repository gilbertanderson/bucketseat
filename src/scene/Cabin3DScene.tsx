import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { SeatCell, SeatMapGrid } from '../../shared/schema';
import { computeCabinMetrics } from '../../shared/scoring';
import {
  buildAircraftSeatGeometries,
  buildTrainSeatGeometries,
  cabinSeatWorldPosition,
  computeCabinDimensions,
  type CabinPreset,
} from '../three/CabinBuilder';
import {
  buildBlendedWingletGeometry,
  buildBoeing737CutawayGeometries,
  buildCurvedFuselageWallGeometry,
  buildFlutedCurtainGeometry,
  buildSweptAirfoilWingGeometry,
  buildTurbofanNacelleGeometry,
  createRoundedRectShape,
} from '../three/geometryUtils';
import { tileTexture, usePbrTextures } from '../three/pbrAssets';
import { seatLookGesture } from './seatLook';
import type { CrowdMode } from './xrSpatial';

function prefersReducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Seamless 360-degree stratospheric sky & sunlit cumulus cloud sea dome (zero seams, zero flat voids). */
function SkyCloudDome({ centerZ }: { centerZ: number }) {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        side: THREE.BackSide,
        depthWrite: false,
        toneMapped: false,
        vertexShader: `
          varying vec3 vLocalDir;
          void main() {
            vLocalDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          precision highp float;
          varying vec3 vLocalDir;
          uniform float uTime;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }
          float fbm(vec2 p) {
            float v = 0.0;
            v += 0.50 * noise(p);
            v += 0.27 * noise(p * 2.08 + 1.9);
            v += 0.14 * noise(p * 4.21 - 0.8);
            v += 0.09 * noise(p * 8.15 + 3.4);
            return v;
          }

          void main() {
            vec3 dir = normalize(vLocalDir);
            float h = dir.y + 0.08;

            vec3 zenith = vec3(0.08, 0.24, 0.58);
            vec3 midSky = vec3(0.30, 0.55, 0.88);
            vec3 horizon = vec3(0.98, 0.82, 0.64);
            vec3 sky = mix(horizon, midSky, smoothstep(-0.02, 0.22, h));
            sky = mix(sky, zenith, smoothstep(0.18, 0.62, h));

            // Warm golden-hour solar disc glow off port/forward horizon
            vec3 sunDir = normalize(vec3(-0.78, 0.16, -0.58));
            float sunDot = max(0.0, dot(dir, sunDir));
            sky += vec3(1.0, 0.86, 0.60) * pow(sunDot, 16.0) * 0.72;
            sky += vec3(1.0, 0.64, 0.36) * pow(sunDot, 4.0) * 0.22;

            // Seamless projected cumulus cloud sea below the horizon (zero UV pole artifacts)
            vec2 cloudUv = dir.xz / max(0.18, -h + 0.05) * 1.45 + vec2(uTime * 0.022, uTime * 0.014);
            float c1 = fbm(cloudUv);
            float c2 = fbm(cloudUv * 2.2 + 3.7);
            float lit = smoothstep(0.22, 0.82, c1 * 0.64 + c2 * 0.36);

            vec3 cloudShade = vec3(0.46, 0.54, 0.68);
            vec3 cloudMid = vec3(0.78, 0.83, 0.91);
            vec3 cloudLit = vec3(0.98, 0.96, 0.92);
            vec3 clouds = mix(cloudShade, cloudMid, smoothstep(0.18, 0.56, lit));
            clouds = mix(clouds, cloudLit, smoothstep(0.54, 0.92, lit));

            float gap = smoothstep(0.38, 0.18, c1) * smoothstep(-0.08, -0.45, h);
            clouds = mix(clouds, vec3(0.26, 0.36, 0.52), gap * 0.48);

            // Fade cloud deck gently into warm misty horizon band
            float belowMask = smoothstep(0.04, -0.06, h);
            float horizonHaze = exp(-abs(h) * 12.0);
            clouds = mix(clouds, vec3(0.90, 0.88, 0.86), horizonHaze * 0.45);
            vec3 col = mix(sky, clouds, belowMask);
            col = mix(col, vec3(0.98, 0.88, 0.78), horizonHaze * 0.24);

            gl_FragColor = vec4(clamp(col, 0.0, 1.18), 1.0);
          }
        `,
      }),
    [],
  );

  useEffect(() => () => mat.dispose(), [mat]);
  useFrame((_, dt) => {
    if (!reduced) mat.uniforms.uTime.value += dt;
  });

  return (
    <mesh position={[0, 0, centerZ]} material={mat} raycast={() => null}>
      <sphereGeometry args={[76, 32, 20]} />
    </mesh>
  );
}

/** Animated passing golden-hour hills, sunlit clouds, forested ridges & realistic H-beam rail catenary gantries. */
function PassingLandscapeShader({
  x,
  centerZ,
  length,
  side,
}: {
  x: number;
  centerZ: number;
  length: number;
  side: -1 | 1;
}) {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          precision highp float;
          varying vec2 vUv;
          uniform float uTime;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }
          float fbm(vec2 p) {
            return 0.55 * noise(p) + 0.30 * noise(p * 2.1 + 1.3) + 0.15 * noise(p * 4.3 - 0.7);
          }

          void main() {
            float y = vUv.y;
            float scrollFar = vUv.x * 24.0 + uTime * 0.12;
            float scrollMid = vUv.x * 44.0 + uTime * 0.34;
            float scrollNear = vUv.x * 82.0 + uTime * 0.72;

            vec3 skyTop = vec3(0.14, 0.28, 0.56);
            vec3 horizon = vec3(1.0, 0.72, 0.44);
            vec3 col = mix(horizon, skyTop, smoothstep(0.38, 0.94, y));

            // Glowing afternoon sun & soft wispy clouds
            float sd = length((vUv - vec2(0.54, 0.58)) * vec2(6.5, 1.0));
            col += vec3(1.0, 0.92, 0.70) * exp(-sd * 5.2) * 0.85;
            float cloud = fbm(vec2(scrollFar * 0.9, y * 5.0));
            if (y > 0.44) {
              col = mix(col, vec3(1.0, 0.91, 0.80), smoothstep(0.52, 0.82, cloud) * smoothstep(0.44, 0.65, y) * 0.55);
            }

            // Distant misty blue-green mountain ridge
            float h0 = 0.50 + 0.08 * fbm(vec2(scrollFar * 1.1, 0.4));
            if (y < h0) {
              col = mix(vec3(0.32, 0.38, 0.48), vec3(0.22, 0.29, 0.36), smoothstep(h0, h0 - 0.14, y));
            }
            // Mid forested rolling hills
            float h1 = 0.43 + 0.06 * fbm(vec2(scrollMid * 0.75, 2.2));
            if (y < h1) {
              float foliage = fbm(vec2(scrollMid * 3.8, y * 24.0));
              vec3 treeCol = mix(vec3(0.11, 0.20, 0.14), vec3(0.24, 0.34, 0.20), foliage);
              col = mix(treeCol, vec3(0.08, 0.14, 0.09), smoothstep(h1, 0.2, y));
            }
            // Near sunlit meadow embankment
            float h2 = 0.33 + 0.03 * sin(scrollNear * 0.8) + 0.018 * fbm(vec2(scrollNear * 2.5, 4.1));
            if (y < h2) {
              col = mix(vec3(0.22, 0.33, 0.16), vec3(0.07, 0.11, 0.07), smoothstep(h2, 0.0, y));
            }

            // Realistic overhead catenary wires + subtle tapered metallic H-beam gantry masts
            float gx = fract(vUv.x * 32.0 + uTime * 0.38);
            float wireY = 0.68 - 0.018 * abs(gx - 0.5);
            float wire = smoothstep(0.0045, 0.001, abs(y - wireY));
            float messengerY = 0.735 - 0.035 * pow(gx - 0.5, 2.0) * 4.0;
            float messenger = smoothstep(0.0038, 0.0008, abs(y - messengerY));
            col = mix(col, vec3(0.16, 0.18, 0.22), max(wire, messenger) * 0.75);

            if (gx > 0.986 && gx < 0.996 && y > 0.18 && y < 0.78) {
              col = mix(vec3(0.22, 0.25, 0.30), vec3(0.42, 0.44, 0.48), step(0.992, gx));
            }
            if (gx > 0.92 && gx < 0.995 && abs(y - 0.72) < 0.008) {
              col = vec3(0.25, 0.27, 0.32);
            }

            gl_FragColor = vec4(clamp(col, 0.0, 1.2), 1.0);
          }
        `,
      }),
    [],
  );

  useEffect(() => () => mat.dispose(), [mat]);
  useFrame((_, dt) => {
    if (!reduced) mat.uniforms.uTime.value += dt;
  });

  return (
    <mesh position={[x, 1.3, centerZ]} rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]} material={mat}>
      <planeGeometry args={[length + 140, 20]} />
    </mesh>
  );
}

/** High-resolution glowing 512×288 seatback IFE flight-tracker display matched to Lufthansa 787-9 reference. */
function makeIfeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 288;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Deep midnight aviation UI gradient
  const bg = ctx.createLinearGradient(0, 0, 0, 288);
  bg.addColorStop(0, '#07142b');
  bg.addColorStop(0.58, '#0c2348');
  bg.addColorStop(1, '#081224');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 288);

  // Subtle curved horizon earth glow + graticule map grid
  const glow = ctx.createRadialGradient(256, 290, 40, 256, 290, 280);
  glow.addColorStop(0, 'rgba(62, 146, 255, 0.36)');
  glow.addColorStop(1, 'rgba(12, 35, 72, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 512, 288);

  ctx.strokeStyle = 'rgba(130, 185, 255, 0.16)';
  ctx.lineWidth = 1;
  for (let x = 32; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 38);
    ctx.lineTo(x, 232);
    ctx.stroke();
  }
  for (let y = 52; y < 235; y += 44) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Stylized continent silhouette
  ctx.fillStyle = 'rgba(42, 86, 138, 0.45)';
  ctx.beginPath();
  ctx.moveTo(40, 210);
  ctx.quadraticCurveTo(130, 108, 260, 132);
  ctx.quadraticCurveTo(380, 96, 480, 165);
  ctx.lineTo(480, 232);
  ctx.lineTo(40, 232);
  ctx.closePath();
  ctx.fill();

  // Golden curved flight path + waypoint markers
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(86, 182);
  ctx.quadraticCurveTo(256, 62, 426, 128);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(86, 182, 5, 0, Math.PI * 2);
  ctx.arc(426, 128, 5, 0, Math.PI * 2);
  ctx.fill();

  // Plane icon midway
  ctx.fillStyle = '#ffe599';
  ctx.beginPath();
  ctx.arc(285, 102, 7, 0, Math.PI * 2);
  ctx.fill();

  // Crisp aviation HUD typography
  ctx.fillStyle = 'rgba(220, 236, 255, 0.9)';
  ctx.font = '600 18px Inter, system-ui, sans-serif';
  ctx.fillText('CRUISE  36,000 FT', 24, 34);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('535 MPH · ETA 2h 14m', 488, 34);

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(232, 242, 255, 0.85)';
  ctx.font = '700 22px Inter, system-ui, sans-serif';
  ctx.fillText('DEP', 68, 214);
  ctx.fillText('ARR', 402, 162);

  // Bottom playback bar
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(24, 254, 464, 6);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(24, 254, 272, 6);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Instanced 2–3 draw-call cabin seats with CC0 Poly Haven leather PBR normal/ARM maps & pearl Recaro shells. */
function InstancedCabinSeats({
  grid,
  preset,
  seats,
  selectedSeatIds,
  compareSeatIds,
  hoverSeatId,
  isAircraft,
  onSelectSeat,
  onHoverSeat,
}: {
  grid: SeatMapGrid;
  preset: CabinPreset;
  seats: SeatCell[];
  selectedSeatIds: string[];
  compareSeatIds: string[];
  hoverSeatId: string | null;
  isAircraft: boolean;
  onSelectSeat: (seatId: string) => void;
  onHoverSeat: (seatId: string | null) => void;
}) {
  const upRef = useRef<THREE.InstancedMesh>(null);
  const frRef = useRef<THREE.InstancedMesh>(null);
  const ifeRef = useRef<THREE.InstancedMesh>(null);
  const pbr = usePbrTextures();

  const selected = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const compared = useMemo(() => new Set(compareSeatIds), [compareSeatIds]);
  const geos = useMemo(
    () => (isAircraft ? buildAircraftSeatGeometries(preset) : buildTrainSeatGeometries(preset)),
    [isAircraft, preset],
  );
  const ifeGeo = useMemo(() => new THREE.PlaneGeometry(preset.seatW * 0.68, 0.19), [preset.seatW]);
  const ifeTex = useMemo(() => (isAircraft ? makeIfeTexture() : null), [isAircraft]);

  useEffect(
    () => () => {
      geos.upholstery.dispose();
      geos.frame.dispose();
      ifeGeo.dispose();
      ifeTex?.dispose();
    },
    [geos, ifeGeo, ifeTex],
  );

  useEffect(() => {
    const up = upRef.current;
    const fr = frRef.current;
    const ife = ifeRef.current;
    if (!up || !fr) return;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    seats.forEach((cell, i) => {
      const { pos, facingYaw } = cabinSeatWorldPosition(cell, grid, preset);
      dummy.position.set(pos[0], pos[1], pos[2]);
      dummy.rotation.set(0, facingYaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      up.setMatrixAt(i, dummy.matrix);
      fr.setMatrixAt(i, dummy.matrix);

      if (ife && isAircraft) {
        dummy.position.set(pos[0], pos[1] + 0.832, pos[2] + preset.seatD * 0.415 + 0.022);
        dummy.rotation.set(-0.15, 0, 0);
        dummy.updateMatrix();
        ife.setMatrixAt(i, dummy.matrix);
      }

      const isSel = selected.has(cell.id);
      const isComp = compared.has(cell.id);
      const isHov = hoverSeatId === cell.id && cell.state === 'open';
      const isOpen = cell.state === 'open';
      const isPrem = cell.cabinClass === 'first' || cell.cabinClass === 'business';
      const isExtra = cell.cabinClass === 'extra_legroom' || cell.features?.includes('exit_row');

      let hex = '#475569';
      if (isSel) hex = '#e1062c';
      else if (isComp) hex = '#2ea46f';
      else if (isHov) hex = '#6cb2ff';
      else if (isOpen && isPrem) hex = isAircraft ? '#1e437a' : '#2f5f73';
      else if (isOpen && isExtra) hex = isAircraft ? '#235e94' : '#356d82';
      else if (isOpen) hex = isAircraft ? '#2c4f78' : '#3b5d7a';
      else hex = '#3e4756';

      up.setColorAt(i, color.set(hex));
      // Pearl-white molded Recaro rear shells on aircraft (matching Lufthansa 787-9 photo)
      fr.setColorAt(i, color.set(isSel ? '#ffc2cc' : isAircraft ? '#dde3ec' : '#7b8798'));
    });

    up.instanceMatrix.needsUpdate = true;
    fr.instanceMatrix.needsUpdate = true;
    if (up.instanceColor) up.instanceColor.needsUpdate = true;
    if (fr.instanceColor) fr.instanceColor.needsUpdate = true;
    up.computeBoundingSphere();
    fr.computeBoundingSphere();
    if (ife && isAircraft) {
      ife.instanceMatrix.needsUpdate = true;
      ife.computeBoundingSphere();
    }
  }, [seats, grid, preset, selected, compared, hoverSeatId, isAircraft]);

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (seatLookGesture.dragged) return;
    if (e.instanceId == null) return;
    const cell = seats[e.instanceId];
    if (cell?.state === 'open') {
      e.stopPropagation();
      onSelectSeat(cell.id);
    }
  };

  const handleMove = (e: ThreeEvent<PointerEvent>) => {
    if (e.instanceId == null) return;
    const cell = seats[e.instanceId];
    if (cell?.state === 'open') {
      e.stopPropagation();
      onHoverSeat(cell.id);
    }
  };

  return (
    <group>
      <instancedMesh
        ref={upRef}
        args={[geos.upholstery, undefined, seats.length]}
        castShadow
        receiveShadow
        onClick={handleClick}
        onPointerMove={handleMove}
        onPointerOut={() => onHoverSeat(null)}
      >
        <meshStandardMaterial
          color="#ffffff"
          roughness={isAircraft ? 0.58 : 0.62}
          metalness={0.06}
          normalMap={pbr?.leatherNor}
          normalScale={new THREE.Vector2(0.32, 0.32)}
          roughnessMap={pbr?.leatherArm}
        />
      </instancedMesh>
      <instancedMesh ref={frRef} args={[geos.frame, undefined, seats.length]} receiveShadow raycast={() => null}>
        <meshStandardMaterial
          color="#ffffff"
          roughness={isAircraft ? 0.36 : 0.42}
          metalness={isAircraft ? 0.18 : 0.45}
          normalMap={pbr?.metalNor}
          normalScale={new THREE.Vector2(0.14, 0.14)}
          roughnessMap={pbr?.metalArm}
        />
      </instancedMesh>
      {isAircraft && ifeTex && (
        <instancedMesh ref={ifeRef} args={[ifeGeo, undefined, seats.length]} raycast={() => null}>
          <meshBasicMaterial map={ifeTex} toneMapped={false} />
        </instancedMesh>
      )}
    </group>
  );
}

/** 6'4" tall passenger knee-clearance overlay placed between the active seat and the seatback ahead. */
function KneeClearanceGuide({
  grid,
  preset,
  zoomedSeatId,
  visible,
}: {
  grid: SeatMapGrid;
  preset: CabinPreset;
  zoomedSeatId: string | null;
  visible: boolean;
}) {
  if (!visible || !zoomedSeatId) return null;
  const seat = grid.cells.find((c) => c.id === zoomedSeatId);
  if (!seat) return null;

  const metrics = computeCabinMetrics(seat, grid);
  const { pos, facingYaw } = cabinSeatWorldPosition(seat, grid, preset);
  const isBackward = facingYaw !== 0;
  const dir = isBackward ? 1 : -1;
  const barColor =
    metrics.tallKneeStatus === 'Spacious' || metrics.tallKneeStatus === 'Comfortable'
      ? '#4ade80'
      : metrics.tallKneeStatus === 'Tight'
        ? '#fbbf24'
        : '#fb7185';
  const clearanceM = Math.max(0.05, metrics.kneeClearanceIn * 0.0254);

  return (
    <group position={[pos[0], pos[1] + 0.52, pos[2] + dir * 0.34]}>
      {[-0.1, 0.1].map((kx) => (
        <mesh key={kx} rotation={[Math.PI / 2, 0, 0]}>
          <capsuleGeometry args={[0.055, 0.16, 4, 8]} />
          <meshStandardMaterial color={barColor} transparent opacity={0.48} emissive={barColor} emissiveIntensity={0.4} />
        </mesh>
      ))}
      <mesh position={[0, 0.08, dir * (clearanceM * 0.5 + 0.08)]}>
        <boxGeometry args={[0.3, 0.018, clearanceM]} />
        <meshBasicMaterial color={barColor} transparent opacity={0.85} toneMapped={false} />
      </mesh>
    </group>
  );
}

/**
 * Photo-accurate 3D Aircraft Cabin (matched to Lufthansa 787-9, ANA LED cabin & Queensland wing references):
 * - Continuous curved pressurized fuselage sidewalls with TRUE punched beveled stadium-oval window wells
 * - Solid smooth curved composite wall on misaligned `wall` rows
 * - Vaulted ceiling, swooping overhead stowage bins with latches, Boeing Sky / Airspace cove LED glow & PSU strips
 * - Lofted NACA swept airfoil wings, flap track fairings, blended winglets & hollow turbofan nacelles with fan blades
 */
export function AircraftCabinScene({
  grid,
  preset,
  selectedSeatIds,
  compareSeatIds,
  hoverSeatId,
  zoomedSeatId,
  dollhouseMode,
  crowdMode,
  onSelectSeat,
  onHoverSeat,
}: {
  grid: SeatMapGrid;
  preset: CabinPreset;
  selectedSeatIds: string[];
  compareSeatIds: string[];
  hoverSeatId: string | null;
  zoomedSeatId: string | null;
  dollhouseMode: boolean;
  crowdMode: CrowdMode;
  onSelectSeat: (seatId: string) => void;
  onHoverSeat: (seatId: string | null) => void;
}) {
  const dims = useMemo(() => computeCabinDimensions(grid, preset), [grid, preset]);
  const seats = useMemo(() => grid.cells.filter((c) => c.state !== 'aisle'), [grid.cells]);
  const pbr = usePbrTextures();
  const halfW = dims.width / 2;
  const centerZ = (dims.frontZ + dims.backZ) / 2;
  const wingRange = grid.transportMeta?.wingRowRange ?? [4, 9];
  const wingStartZ = dims.rowZs[wingRange[0]] ?? dims.frontZ + 3;
  const wingEndZ = dims.rowZs[Math.min(dims.rowZs.length - 1, wingRange[1])] ?? wingStartZ + 4;
  const wingCenterZ = (wingStartZ + wingEndZ) / 2;
  const wingChord = Math.max(2.9, wingEndZ - wingStartZ);

  const wallRows = useMemo(() => {
    const s = new Set<number>();
    for (const c of grid.cells) {
      if (c.windowAlignment === 'wall') s.add(c.rowIndex);
    }
    return s;
  }, [grid.cells]);

  const windowZs = useMemo(
    () => dims.rowZs.filter((_, rIdx) => !wallRows.has(rIdx)),
    [dims.rowZs, wallRows],
  );

  // Continuous curved pressurized sidewalls with true punched beveled oval window wells
  const sideWalls = useMemo(() => {
    const yTop = dollhouseMode ? 1.50 : dims.height - 0.10;
    return ([-1, 1] as const).map((side) => ({
      side,
      geo: buildCurvedFuselageWallGeometry({
        length: dims.length + 0.35,
        zStart: dims.frontZ - 0.15,
        yBottom: 0.04,
        yTop,
        depth: 0.062,
        curveBulge: dollhouseMode ? 0.12 : 0.18,
        windowZs,
        windowW: 0.4,
        windowH: 0.45,
        windowY: 1.12,
        windowRadius: 0.16,
        side,
        bevelThickness: 0.015,
        bevelSize: 0.014,
        curveSegments: 14,
      }),
    }));
  }, [dims.length, dims.frontZ, dims.height, dollhouseMode, windowZs]);

  const binW = Math.min(0.68, halfW * 0.44);

  // Swooping curved overhead bin profile extruded along cabin length (kept cleanly above window tops)
  const binGeo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(binW, 0.04);
    s.quadraticCurveTo(binW + 0.05, 0.2, binW - 0.12, 0.38);
    s.lineTo(0, 0.36);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: dims.length + 0.2, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
    g.translate(0, 0, -dims.length / 2 - 0.1);
    g.computeVertexNormals();
    return g;
  }, [dims.length, binW]);

  // Aerodynamic lofted wings, blended winglets & hollow turbofan nacelles
  const aeroGeos = useMemo(() => {
    const buildSide = (side: -1 | 1) => ({
      side,
      wing: buildSweptAirfoilWingGeometry({
        span: 9.2,
        rootChord: wingChord * 1.15,
        tipChord: wingChord * 0.34,
        sweepBack: 3.1,
        dihedralY: 0.78,
        rootThick: 0.125,
        tipThick: 0.042,
        side,
        stations: 9,
      }),
      winglet: buildBlendedWingletGeometry({
        height: 1.38,
        rootChord: wingChord * 0.34,
        tipChord: wingChord * 0.14,
        sweepBack: 0.62,
        cantDeg: 22,
        side,
      }),
    });
    return {
      left: buildSide(-1),
      right: buildSide(1),
      nacelle: buildTurbofanNacelleGeometry({ radius: 0.56, length: 2.05 }),
    };
  }, [wingChord]);

  // Sculpted Boeing 737 exterior cutaway silhouette (nose, cockpit glass, belly, upswept tail, dorsal fin, stabs, APU, rim)
  const b737 = useMemo(
    () =>
      buildBoeing737CutawayGeometries({
        halfW,
        frontZ: dims.frontZ,
        backZ: dims.backZ,
        wingStartZ,
        wingEndZ,
        cutawayTopY: 1.5,
      }),
    [halfW, dims.frontZ, dims.backZ, wingStartZ, wingEndZ],
  );

  useEffect(
    () => () => {
      sideWalls.forEach((w) => w.geo.dispose());
      binGeo.dispose();
      aeroGeos.left.wing.dispose();
      aeroGeos.left.winglet.dispose();
      aeroGeos.right.wing.dispose();
      aeroGeos.right.winglet.dispose();
      aeroGeos.nacelle.dispose();
      b737.fuselageBelly.dispose();
      b737.noseCone.dispose();
      b737.cockpitGlass.dispose();
      b737.tailCone.dispose();
      b737.verticalFin.dispose();
      b737.horizontalStab.dispose();
      b737.apuNozzle.dispose();
      b737.cutawayRim.dispose();
    },
    [sideWalls, binGeo, aeroGeos, b737],
  );

  const carpetDiff = useMemo(() => tileTexture(pbr?.carpetDiff, 3, Math.max(4, Math.round(dims.length * 0.75))), [pbr?.carpetDiff, dims.length]);
  const carpetNor = useMemo(() => tileTexture(pbr?.carpetNor, 3, Math.max(4, Math.round(dims.length * 0.75))), [pbr?.carpetNor, dims.length]);
  const carpetRough = useMemo(() => tileTexture(pbr?.carpetRough, 3, Math.max(4, Math.round(dims.length * 0.75))), [pbr?.carpetRough, dims.length]);
  useEffect(() => () => {
    carpetDiff?.dispose();
    carpetNor?.dispose();
    carpetRough?.dispose();
  }, [carpetDiff, carpetNor, carpetRough]);

  const fanBlades = useMemo(() => Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2), []);

  return (
    <group>
      <ambientLight intensity={dollhouseMode ? 0.36 : 0.34} color="#eef2f9" />
      <hemisphereLight args={['#ffdfc0', '#1f293d', 0.36]} />
      <directionalLight
        position={[7, 7, centerZ - 4]}
        intensity={0.78}
        color="#ffe2c2"
        castShadow
        shadow-mapSize={[512, 512]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.025}
      />
      <directionalLight position={[-7, 4.5, centerZ + 1]} intensity={0.42} color="#9bc2ff" />
      {/* Boeing Sky / Airspace cabin cove LED mood wash */}
      <pointLight position={[0, dims.height - 0.25, dims.frontZ + 2]} intensity={3.6} distance={8} color={preset.moodColorA} />
      <pointLight position={[0, dims.height - 0.25, centerZ]} intensity={3.6} distance={9} color={preset.moodColorB} />
      <pointLight position={[0, dims.height - 0.25, dims.backZ - 2]} intensity={3.6} distance={8} color={preset.moodColorA} />

      {/* Seamless 360-degree high-altitude sky & cumulus cloud sea dome */}
      <SkyCloudDome centerZ={centerZ} />

      {/* Photo-accurate swept airfoil wings, flap track fairings, blended winglets & hollow turbofans */}
      {[aeroGeos.left, aeroGeos.right].map(({ side, wing, winglet }) => (
        <group key={`wing-${side}`} position={[side * (halfW - 0.06), 0.34, wingCenterZ - 0.6]}>
          {/* Lofted NACA cambered airfoil wing */}
          <mesh geometry={wing} castShadow receiveShadow>
            <meshStandardMaterial
              color="#c4cedc"
              metalness={0.55}
              roughness={0.34}
              normalMap={pbr?.metalNor}
              normalScale={new THREE.Vector2(0.18, 0.18)}
              roughnessMap={pbr?.metalArm}
            />
          </mesh>
          {/* 3 tapered aerodynamic flap track fairings cleanly tucked beneath trailing edge pointing aft */}
          {[0.24, 0.46, 0.68].map((frac) => {
            const spanX = side * frac * 9.2;
            const localChord = wingChord * (1.15 + (0.34 - 1.15) * frac);
            const zTrail = frac * 3.1 + localChord * 0.44;
            const yFair = frac * 0.78 - 0.18;
            return (
              <mesh key={frac} position={[spanX, yFair, zTrail]} rotation={[Math.PI / 2, 0, 0]} scale={[0.68, 1, 0.48]}>
                <coneGeometry args={[0.15, 1.3, 10]} />
                <meshStandardMaterial color="#b4c0cf" metalness={0.45} roughness={0.36} />
              </mesh>
            );
          })}
          {/* Curved blended sharklet/winglet + glowing nav light */}
          <group position={[side * 9.2, 0.78, 3.1]}>
            <mesh geometry={winglet}>
              <meshStandardMaterial color="#b91c34" metalness={0.32} roughness={0.36} />
            </mesh>
            <mesh position={[side * 0.06, 0.14, -0.05]}>
              <sphereGeometry args={[0.085, 10, 8]} />
              <meshBasicMaterial color={side === -1 ? '#ff3b5c' : '#34d399'} toneMapped={false} />
            </mesh>
          </group>
          {/* Under-wing engine pylon strut (tucked cleanly beneath wing skin) + hollow turbofan nacelle */}
          <group position={[side * 2.55, -0.44, -0.45]}>
            <mesh position={[0, 0.3, 0.3]} rotation={[0.14, 0, 0]}>
              <boxGeometry args={[0.2, 0.28, 1.15]} />
              <meshStandardMaterial color="#aeb8c7" metalness={0.55} roughness={0.36} />
            </mesh>
            <mesh geometry={aeroGeos.nacelle} castShadow>
              <meshStandardMaterial
                color="#bcc6d4"
                metalness={0.62}
                roughness={0.28}
                normalMap={pbr?.metalNor}
                normalScale={new THREE.Vector2(0.14, 0.14)}
              />
            </mesh>
            {/* Dark intake throat disk */}
            <mesh position={[0, 0, 0.42]}>
              <circleGeometry args={[0.42, 24]} />
              <meshStandardMaterial color="#10151f" roughness={0.9} metalness={0.15} side={THREE.DoubleSide} />
            </mesh>
            {/* 16-blade pitched fan disk + spinner cone */}
            <group position={[0, 0, 0.52]}>
              {fanBlades.map((ang) => (
                <mesh key={ang} rotation={[0.28, 0, ang]}>
                  <boxGeometry args={[0.06, 0.74, 0.018]} />
                  <meshStandardMaterial color="#2a3242" metalness={0.78} roughness={0.28} />
                </mesh>
              ))}
              <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.12]}>
                <coneGeometry args={[0.11, 0.26, 16]} />
                <meshStandardMaterial color="#1b2230" metalness={0.7} roughness={0.25} />
              </mesh>
            </group>
          </group>
        </group>
      ))}

      {/* Dark ribbed commercial aviation carpet + aluminum aisle tracks + emergency path LED strips */}
      <mesh position={[0, 0, centerZ]} receiveShadow>
        <boxGeometry args={[dims.width, 0.12, dims.length + 0.5]} />
        <meshStandardMaterial
          color="#232c3d"
          map={carpetDiff}
          normalMap={carpetNor}
          normalScale={new THREE.Vector2(0.45, 0.45)}
          roughnessMap={carpetRough}
          roughness={0.92}
        />
      </mesh>
      <mesh position={[0, 0.066, centerZ]} receiveShadow>
        <boxGeometry args={[0.48, 0.014, dims.length]} />
        <meshStandardMaterial color="#1a2230" map={carpetDiff} roughness={0.88} />
      </mesh>
      {[-0.255, 0.255].map((sx) => (
        <mesh key={sx} position={[sx, 0.072, centerZ]}>
          <boxGeometry args={[0.016, 0.01, dims.length - 0.25]} />
          <meshBasicMaterial color="#7cb4ff" toneMapped={false} />
        </mesh>
      ))}

      {/* Continuous curved pressurized sidewalls with TRUE punched beveled oval windows */}
      {sideWalls.map(({ side, geo }) => (
        <group key={`wall-${side}`}>
          <mesh position={[side * halfW, 0, 0]} geometry={geo} receiveShadow>
            <meshStandardMaterial
              color="#dfe3ea"
              roughness={0.54}
              metalness={0.06}
              normalMap={pbr?.metalNor}
              normalScale={new THREE.Vector2(0.08, 0.08)}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Recessed lightly reflective acrylic panes, shade lips & 787 dim button rings */}
          {windowZs.map((wz) => (
            <group key={`wglass-${wz}`} position={[side * (halfW + 0.01), 1.12, wz]}>
              <mesh rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]}>
                <planeGeometry args={[0.38, 0.43]} />
                <meshStandardMaterial
                  color="#b8dcff"
                  transparent
                  opacity={0.1}
                  roughness={0.05}
                  metalness={0.22}
                  side={THREE.DoubleSide}
                />
              </mesh>
              {/* Partially lowered pull-shade rib neatly inside top oval well */}
              <mesh position={[-side * 0.032, 0.175, 0]}>
                <boxGeometry args={[0.018, 0.05, 0.21]} />
                <meshStandardMaterial color="#d2d9e4" roughness={0.55} />
              </mesh>
              {/* 787 dim-control ring under sill */}
              <mesh position={[-side * 0.04, -0.275, 0]} rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]}>
                <torusGeometry args={[0.026, 0.006, 6, 14]} />
                <meshStandardMaterial color="#64748b" metalness={0.65} roughness={0.3} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* Sculpted vaulted ceiling, swooping overhead stowage bins with latches, PSU strips & glowing Sky LED coves */}
      {!dollhouseMode && (
        <group>
          {[-1, 1].map((side) => (
            <group key={`bin-${side}`}>
              <mesh
                geometry={binGeo}
                position={[side * (halfW - 0.12), dims.height - 0.46, centerZ]}
                scale={[-side, 1, 1]}
              >
                <meshStandardMaterial color="#dfe6f0" roughness={0.42} metalness={0.08} side={THREE.DoubleSide} />
              </mesh>
              {/* Brushed aluminum bin pull latches + PSU seam lines every other row */}
              {dims.rowZs.map((rz, idx) =>
                idx % 2 === 0 ? (
                  <mesh key={`latch-${idx}`} position={[side * (halfW - 0.12 - binW + 0.05), dims.height - 0.34, rz]}>
                    <boxGeometry args={[0.03, 0.04, 0.14]} />
                    <meshStandardMaterial color="#94a3b8" metalness={0.78} roughness={0.28} />
                  </mesh>
                ) : null,
              )}
              {/* Boeing Sky / Airspace HDR cove LED wash tucked under bin brow */}
              <mesh position={[side * (halfW - 0.18), dims.height - 0.49, centerZ]}>
                <boxGeometry args={[0.04, 0.045, dims.length]} />
                <meshBasicMaterial color={preset.moodColorA} toneMapped={false} />
              </mesh>
            </group>
          ))}
          {/* Curved barrel-vault ceiling arc */}
          <mesh
            position={[0, dims.height - 0.32, centerZ]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[halfW * 0.96, 1, 0.32]}
          >
            <cylinderGeometry args={[1, 1, dims.length + 0.5, 24, 1, true, Math.PI * 0.5, Math.PI]} />
            <meshStandardMaterial color="#e8edf5" roughness={0.52} side={THREE.DoubleSide} />
          </mesh>
          {/* Central Airspace cool blue-violet LED cove */}
          <mesh position={[0, dims.height - 0.025, centerZ]}>
            <boxGeometry args={[0.3, 0.035, dims.length]} />
            <meshBasicMaterial color={preset.moodColorB} toneMapped={false} />
          </mesh>
        </group>
      )}

      {/* 1:20 Dollhouse Cutaway: full sculpted Boeing 737 exterior silhouette */}
      {dollhouseMode ? (
        <group>
          {/* Lower curved fuselage belly shell with wing-to-body fairing */}
          <mesh geometry={b737.fuselageBelly} receiveShadow>
            <meshStandardMaterial
              color="#dde4ee"
              metalness={0.38}
              roughness={0.32}
              normalMap={pbr?.metalNor}
              normalScale={new THREE.Vector2(0.1, 0.1)}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Ogive radome nose cone with classic 737 stepped cockpit brow */}
          <mesh geometry={b737.noseCone} castShadow receiveShadow>
            <meshStandardMaterial
              color="#dde4ee"
              metalness={0.38}
              roughness={0.3}
              normalMap={pbr?.metalNor}
              normalScale={new THREE.Vector2(0.08, 0.08)}
            />
          </mesh>
          {/* 6-pane dark aviation cockpit windshield band */}
          <mesh geometry={b737.cockpitGlass}>
            <meshStandardMaterial color="#0b1526" metalness={0.68} roughness={0.08} />
          </mesh>
          {/* High-spine upswept rear tailcone */}
          <mesh geometry={b737.tailCone} castShadow receiveShadow>
            <meshStandardMaterial
              color="#dde4ee"
              metalness={0.38}
              roughness={0.3}
              normalMap={pbr?.metalNor}
              normalScale={new THREE.Vector2(0.08, 0.08)}
            />
          </mesh>
          {/* Signature BucketSeat crimson dorsal-fin vertical stabilizer */}
          <mesh geometry={b737.verticalFin} castShadow receiveShadow>
            <meshStandardMaterial color="#b91c34" metalness={0.34} roughness={0.34} />
          </mesh>
          {/* Twin swept airfoil horizontal stabilizers */}
          <mesh geometry={b737.horizontalStab} castShadow receiveShadow>
            <meshStandardMaterial
              color="#dde4ee"
              metalness={0.4}
              roughness={0.3}
              normalMap={pbr?.metalNor}
              normalScale={new THREE.Vector2(0.1, 0.1)}
            />
          </mesh>
          {/* Brushed titanium APU exhaust cone + satin-aluminum cutaway rim rails */}
          <mesh geometry={b737.apuNozzle}>
            <meshStandardMaterial color="#8f9bae" metalness={0.78} roughness={0.28} />
          </mesh>
          <mesh geometry={b737.cutawayRim}>
            <meshStandardMaterial color="#8f9bae" metalness={0.78} roughness={0.28} />
          </mesh>
          {/* Subtle navy/crimson Boeing fuselage cheatline pinstripes along lower waist */}
          {[-1, 1].map((side) => (
            <group key={`cheat-${side}`}>
              <mesh position={[side * (halfW + 0.06), 0.72, centerZ]}>
                <boxGeometry args={[0.018, 0.065, dims.length + 0.08]} />
                <meshStandardMaterial color="#1e3a5f" metalness={0.25} roughness={0.38} />
              </mesh>
              <mesh position={[side * (halfW + 0.062), 0.655, centerZ]}>
                <boxGeometry args={[0.018, 0.028, dims.length + 0.08]} />
                <meshStandardMaterial color="#b91c34" metalness={0.25} roughness={0.38} />
              </mesh>
            </group>
          ))}
          {/* Recessed dark interior pressure bulkheads clipped cleanly below cutaway rim */}
          {[dims.frontZ + 0.02, dims.backZ - 0.02].map((bz, idx) => (
            <group key={`pcap-${idx}`}>
              <mesh position={[0, 0.7, bz]}>
                <boxGeometry args={[dims.width - 0.18, 1.24, 0.06]} />
                <meshStandardMaterial color={idx === 0 ? '#252e3f' : '#1e2533'} roughness={0.62} metalness={0.14} />
              </mesh>
              <mesh position={[0, 0.06, bz]}>
                <boxGeometry args={[dims.width * 0.68, 0.14, 0.06]} />
                <meshStandardMaterial color={idx === 0 ? '#202836' : '#1a202d'} roughness={0.7} />
              </mesh>
            </group>
          ))}
          {/* Compact glowing green EXIT sign tucked inside front cutaway bulkhead */}
          <mesh position={[0, 1.24, dims.frontZ + 0.07]}>
            <boxGeometry args={[0.38, 0.11, 0.03]} />
            <meshBasicMaterial color="#34d399" toneMapped={false} />
          </mesh>
        </group>
      ) : (
        <>
          {/* Front galley bulkhead & rear lavatory bulkhead with glowing green EXIT signs */}
          <mesh position={[0, dims.height / 2 - 0.04, dims.frontZ]}>
            <boxGeometry args={[dims.width, dims.height, 0.16]} />
            <meshStandardMaterial color="#252e3f" roughness={0.62} metalness={0.14} />
          </mesh>
          <mesh position={[0, dims.height - 0.44, dims.frontZ + 0.1]}>
            <boxGeometry args={[0.4, 0.13, 0.04]} />
            <meshBasicMaterial color="#34d399" toneMapped={false} />
          </mesh>
          <mesh position={[0, dims.height / 2 - 0.04, dims.backZ]}>
            <boxGeometry args={[dims.width, dims.height, 0.18]} />
            <meshStandardMaterial color="#1e2533" roughness={0.68} />
          </mesh>
        </>
      )}

      {/* Exit row illuminated wall markers */}
      {(grid.transportMeta?.exitRows ?? []).map((er) => {
        const ez = dims.rowZs[er];
        if (ez == null) return null;
        return [-1, 1].map((side) => (
          <mesh key={`exit-${er}-${side}`} position={[side * (halfW - 0.14), 1.56, ez - 0.25]}>
            <boxGeometry args={[0.04, 0.09, 0.24]} />
            <meshBasicMaterial color="#34d399" toneMapped={false} />
          </mesh>
        ));
      })}

      <InstancedCabinSeats
        grid={grid}
        preset={preset}
        seats={seats}
        selectedSeatIds={selectedSeatIds}
        compareSeatIds={compareSeatIds}
        hoverSeatId={hoverSeatId}
        isAircraft
        onSelectSeat={onSelectSeat}
        onHoverSeat={onHoverSeat}
      />
      <KneeClearanceGuide
        grid={grid}
        preset={preset}
        zoomedSeatId={zoomedSeatId}
        visible={crowdMode === 'tall_ahead' && !dollhouseMode}
      />
    </group>
  );
}

/**
 * Photo-accurate 3D Train Railcar Cabin (matched to Amtrak Acela coach & 4-top conference table photos):
 * - Continuous curved sidewalls with TRUE punched panoramic windows + solid pillars on misaligned `wall` rows
 * - Pleated navy privacy curtains flanking mullions + ribbed brushed-aluminum heater rail along dado wall
 * - Curved overhead luggage compartments, walnut-veneered end bulkheads & glowing QUIET CAR sign
 * - Rounded charcoal-navy 4-top tables with honey-oak inlay center strip & glowing Lathe brass table lamps
 */
export function TrainCabinScene({
  grid,
  preset,
  selectedSeatIds,
  compareSeatIds,
  hoverSeatId,
  zoomedSeatId,
  dollhouseMode,
  crowdMode,
  onSelectSeat,
  onHoverSeat,
}: {
  grid: SeatMapGrid;
  preset: CabinPreset;
  selectedSeatIds: string[];
  compareSeatIds: string[];
  hoverSeatId: string | null;
  zoomedSeatId: string | null;
  dollhouseMode: boolean;
  crowdMode: CrowdMode;
  onSelectSeat: (seatId: string) => void;
  onHoverSeat: (seatId: string | null) => void;
}) {
  const dims = useMemo(() => computeCabinDimensions(grid, preset), [grid, preset]);
  const seats = useMemo(() => grid.cells.filter((c) => c.state !== 'aisle'), [grid.cells]);
  const pbr = usePbrTextures();
  const halfW = dims.width / 2;
  const centerZ = (dims.frontZ + dims.backZ) / 2;

  const wallRows = useMemo(() => {
    const s = new Set<number>();
    for (const c of grid.cells) {
      if (c.windowAlignment === 'wall') s.add(c.rowIndex);
    }
    return s;
  }, [grid.cells]);

  const windowZs = useMemo(
    () => dims.rowZs.filter((_, rIdx) => !wallRows.has(rIdx)),
    [dims.rowZs, wallRows],
  );

  const sideWalls = useMemo(() => {
    const yTop = dollhouseMode ? 1.82 : dims.height - 0.12;
    return ([-1, 1] as const).map((side) => ({
      side,
      geo: buildCurvedFuselageWallGeometry({
        length: dims.length + 0.35,
        zStart: dims.frontZ - 0.15,
        yBottom: 0.04,
        yTop,
        depth: 0.075,
        curveBulge: dollhouseMode ? 0.05 : 0.09,
        windowZs,
        windowW: preset.defaultRowSpacing * 0.78,
        windowH: 0.86,
        windowY: 1.32,
        windowRadius: 0.07,
        side,
        bevelThickness: 0.02,
        bevelSize: 0.015,
        curveSegments: 10,
      }),
    }));
  }, [dims.length, dims.frontZ, dims.height, dollhouseMode, windowZs, preset.defaultRowSpacing]);

  const curtainGeo = useMemo(() => buildFlutedCurtainGeometry(0.18, 0.96, 0.055, 4), []);

  // Rounded-corner Acela 4-top tabletop matching real photo
  const tableTopGeo = useMemo(() => {
    const shape = createRoundedRectShape(0.94, 0.64, 0.09);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.012, bevelSegments: 2 });
    g.rotateX(Math.PI / 2);
    g.translate(0, 0.018, 0);
    g.computeVertexNormals();
    return g;
  }, []);

  // Sculpted brass Acela table lamp (LatheGeometry stem + base + flared shade)
  const lampBaseGeo = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.004, 0),
      new THREE.Vector2(0.068, 0),
      new THREE.Vector2(0.062, 0.02),
      new THREE.Vector2(0.022, 0.045),
      new THREE.Vector2(0.018, 0.21),
      new THREE.Vector2(0.032, 0.225),
      new THREE.Vector2(0.004, 0.23),
    ];
    return new THREE.LatheGeometry(pts, 18);
  }, []);

  // Sleek aerodynamic Alstom Avelia Liberty / Acela bullet nose profile extruded across coach width
  const trainNoseGeo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.14);
    s.lineTo(2.45, 0.16);
    s.quadraticCurveTo(2.72, 0.22, 2.55, 0.56);
    s.quadraticCurveTo(1.75, 1.18, 0.72, 1.66);
    s.lineTo(0, 1.76);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, {
      depth: dims.width * 0.88,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.08,
      bevelSegments: 3,
      curveSegments: 14,
    });
    g.translate(0, 0, -(dims.width * 0.88) / 2);
    // Rotate so +x shape axis runs forward along -Z (nose tip pointing -Z)
    g.rotateY(Math.PI / 2);
    g.computeVertexNormals();
    return g;
  }, [dims.width]);

  useEffect(
    () => () => {
      sideWalls.forEach((w) => w.geo.dispose());
      curtainGeo.dispose();
      tableTopGeo.dispose();
      lampBaseGeo.dispose();
      trainNoseGeo.dispose();
    },
    [sideWalls, curtainGeo, tableTopGeo, lampBaseGeo, trainNoseGeo],
  );

  const carpetDiff = useMemo(() => tileTexture(pbr?.carpetDiff, 3, Math.max(4, Math.round(dims.length * 0.75))), [pbr?.carpetDiff, dims.length]);
  const carpetNor = useMemo(() => tileTexture(pbr?.carpetNor, 3, Math.max(4, Math.round(dims.length * 0.75))), [pbr?.carpetNor, dims.length]);
  const carpetRough = useMemo(() => tileTexture(pbr?.carpetRough, 3, Math.max(4, Math.round(dims.length * 0.75))), [pbr?.carpetRough, dims.length]);
  useEffect(() => () => {
    carpetDiff?.dispose();
    carpetNor?.dispose();
    carpetRough?.dispose();
  }, [carpetDiff, carpetNor, carpetRough]);

  const tablePairs = grid.transportMeta?.tableRowPairs ?? [];

  return (
    <group>
      <ambientLight intensity={dollhouseMode ? 0.36 : 0.3} color="#fff1dc" />
      <hemisphereLight args={['#ffdcb2', '#221c18', 0.4]} />
      <directionalLight
        position={[7, 5.5, centerZ - 2]}
        intensity={0.78}
        color="#ffd49f"
        castShadow
        shadow-mapSize={[512, 512]}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-7, 4.2, centerZ]} intensity={0.44} color="#9bc1f5" />
      <pointLight position={[0, dims.height - 0.25, centerZ - 2]} intensity={4.5} distance={9} color="#ffd89c" />
      <pointLight position={[0, dims.height - 0.25, centerZ + 3]} intensity={4.5} distance={9} color="#ffd89c" />

      {/* Passing golden-hour countryside hills, trees & H-beam catenary gantries */}
      <PassingLandscapeShader x={-(halfW + 18)} centerZ={centerZ} length={dims.length} side={-1} />
      {!dollhouseMode && <PassingLandscapeShader x={halfW + 18} centerZ={centerZ} length={dims.length} side={1} />}

      {/* Ribbed commercial railcar carpet + metallic aisle rails + pinpoint red/amber aisle LEDs (train_1.jpg) */}
      <mesh position={[0, 0, centerZ]} receiveShadow>
        <boxGeometry args={[dims.width, 0.12, dims.length + 0.5]} />
        <meshStandardMaterial
          color="#2c323d"
          map={carpetDiff}
          normalMap={carpetNor}
          normalScale={new THREE.Vector2(0.45, 0.45)}
          roughnessMap={carpetRough}
          roughness={0.9}
        />
      </mesh>
      <mesh position={[0, 0.066, centerZ]} receiveShadow>
        <boxGeometry args={[0.56, 0.014, dims.length]} />
        <meshStandardMaterial color="#232830" map={carpetDiff} roughness={0.86} />
      </mesh>
      {[-0.29, 0.29].map((ax) => (
        <group key={ax}>
          <mesh position={[ax, 0.072, centerZ]}>
            <boxGeometry args={[0.022, 0.008, dims.length]} />
            <meshStandardMaterial color="#8f9aa8" metalness={0.78} roughness={0.3} />
          </mesh>
          {dims.rowZs.map((rz) => (
            <mesh key={`${ax}-${rz}`} position={[ax, 0.078, rz]}>
              <sphereGeometry args={[0.012, 6, 5]} />
              <meshBasicMaterial color="#ff5d52" toneMapped={false} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Continuous curved sidewalls with TRUE punched panoramic windows, pleated navy curtains & aluminum heater rail */}
      {sideWalls.map(({ side, geo }) => (
        <group key={`twall-${side}`}>
          <mesh position={[side * halfW, 0, 0]} geometry={geo} receiveShadow>
            <meshStandardMaterial color="#dad7d0" roughness={0.56} metalness={0.08} side={THREE.DoubleSide} />
          </mesh>
          {/* Ribbed horizontal brushed-aluminum heater sill beneath windows (train_2.jpg) */}
          <mesh position={[side * (halfW - 0.08), 0.85, centerZ]}>
            <boxGeometry args={[0.09, 0.065, dims.length + 0.1]} />
            <meshStandardMaterial
              color="#cfd5de"
              metalness={0.62}
              roughness={0.32}
              normalMap={pbr?.metalNor}
              normalScale={new THREE.Vector2(0.18, 0.18)}
            />
          </mesh>
          {/* Tinted panoramic glass panes & flanking pleated navy privacy curtains */}
          {windowZs.map((wz) => (
            <group key={`pane-${wz}`} position={[side * halfW, 1.32, wz]}>
              <mesh position={[side * 0.015, 0, 0]} rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]}>
                <planeGeometry args={[preset.defaultRowSpacing * 0.76, 0.84]} />
                <meshStandardMaterial
                  color="#9bb8d4"
                  transparent
                  opacity={0.14}
                  roughness={0.06}
                  metalness={0.22}
                  side={THREE.DoubleSide}
                />
              </mesh>
              <mesh
                geometry={curtainGeo}
                position={[-side * 0.08, 0.02, -preset.defaultRowSpacing * 0.36]}
                rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]}
              >
                <meshStandardMaterial color="#1f3154" roughness={0.9} normalMap={pbr?.fabricNor} normalScale={new THREE.Vector2(0.35, 0.35)} />
              </mesh>
            </group>
          ))}
          {/* Curved white enclosed overhead luggage compartments + warm reading LED strip */}
          {!dollhouseMode && (
            <group>
              <mesh position={[side * (halfW - 0.44), dims.height - 0.38, centerZ]} rotation={[0, 0, side * 0.18]}>
                <boxGeometry args={[0.84, 0.44, dims.length + 0.1]} />
                <meshStandardMaterial color="#e6e9ef" roughness={0.44} metalness={0.08} />
              </mesh>
              {dims.rowZs.map((rz, idx) =>
                idx % 2 === 0 ? (
                  <mesh key={`tlatch-${idx}`} position={[side * (halfW - 0.78), dims.height - 0.56, rz]}>
                    <boxGeometry args={[0.04, 0.04, 0.13]} />
                    <meshStandardMaterial color="#94a3b8" metalness={0.78} roughness={0.28} />
                  </mesh>
                ) : null,
              )}
              <mesh position={[side * (halfW - 0.24), dims.height - 0.62, centerZ]}>
                <boxGeometry args={[0.04, 0.03, dims.length]} />
                <meshBasicMaterial color="#ffd799" toneMapped={false} />
              </mesh>
            </group>
          )}
        </group>
      ))}

      {/* Removable curved railcar ceiling in 1:20 Dollhouse cutaway */}
      {!dollhouseMode && (
        <mesh position={[0, dims.height - 0.24, centerZ]} rotation={[Math.PI / 2, 0, 0]} scale={[halfW * 0.94, 1, 0.22]}>
          <cylinderGeometry args={[1, 1, dims.length + 0.5, 22, 1, true, Math.PI * 0.5, Math.PI]} />
          <meshStandardMaterial color="#e8e4dc" roughness={0.56} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Walnut-veneered vestibule end bulkheads & glowing QUIET CAR header */}
      <mesh position={[0, dollhouseMode ? 0.89 : dims.height / 2, dims.frontZ]}>
        <boxGeometry args={[dims.width, dollhouseMode ? 1.78 : dims.height, 0.16]} />
        <meshStandardMaterial
          color="#6e4b34"
          map={pbr?.walnutDiff}
          normalMap={pbr?.walnutNor}
          normalScale={new THREE.Vector2(0.3, 0.3)}
          roughness={0.62}
        />
      </mesh>
      <mesh position={[0, dollhouseMode ? 0.84 : 1.05, dims.frontZ + 0.1]}>
        <boxGeometry args={[0.88, dollhouseMode ? 1.56 : 1.95, 0.04]} />
        <meshStandardMaterial color="#1f2933" roughness={0.25} metalness={0.48} />
      </mesh>
      <mesh position={[0, dollhouseMode ? 1.66 : dims.height - 0.28, dims.frontZ + 0.11]}>
        <boxGeometry args={[0.76, 0.16, 0.04]} />
        <meshBasicMaterial color={grid.transportMeta?.quietCar ? '#2dd4bf' : '#ffd27a'} toneMapped={false} />
      </mesh>
      <mesh position={[0, dollhouseMode ? 0.89 : dims.height / 2, dims.backZ]}>
        <boxGeometry args={[dims.width, dollhouseMode ? 1.78 : dims.height, 0.16]} />
        <meshStandardMaterial
          color="#6e4b34"
          map={pbr?.walnutDiff}
          normalMap={pbr?.walnutNor}
          roughness={0.62}
        />
      </mesh>

      {/* Photo-accurate Acela 4-top conference tables: rounded charcoal top + honey-oak inlay + brass Lathe lamp */}
      {tablePairs.map(([rowA, rowB]) => {
        const za = dims.rowZs[rowA];
        const zb = dims.rowZs[rowB];
        if (za == null || zb == null) return null;
        const tz = (za + zb) / 2;
        return [-1, 1].map((side) => {
          const tx = side * (halfW - 0.62);
          return (
            <group key={`tbl-${rowA}-${rowB}-${side}`} position={[tx, 0, tz]}>
              <mesh position={[0, 0.72, 0]} geometry={tableTopGeo} castShadow receiveShadow>
                <meshStandardMaterial color="#232c3b" roughness={0.34} metalness={0.18} />
              </mesh>
              {/* Warm honey-oak wood center inlay strip (train_2.jpg) */}
              <mesh position={[0, 0.748, 0]} receiveShadow>
                <boxGeometry args={[0.91, 0.008, 0.23]} />
                <meshStandardMaterial color="#e0aa54" map={pbr?.oakDiff} roughness={0.32} metalness={0.05} />
              </mesh>
              {/* Pedestal & brushed steel wall cantilever */}
              <mesh position={[side * 0.28, 0.36, 0]}>
                <boxGeometry args={[0.08, 0.72, 0.12]} />
                <meshStandardMaterial color="#2a2d36" metalness={0.62} roughness={0.34} />
              </mesh>
              {/* Sculpted brushed-brass Lathe table lamp + glowing frosted shade + soft local warm light */}
              <group position={[side * 0.33, 0.748, 0]}>
                <mesh geometry={lampBaseGeo}>
                  <meshStandardMaterial color="#cfa154" metalness={0.82} roughness={0.22} />
                </mesh>
                <mesh position={[0, 0.275, 0]}>
                  <cylinderGeometry args={[0.052, 0.072, 0.095, 18]} />
                  <meshBasicMaterial color="#ffe4aa" toneMapped={false} />
                </mesh>
                <pointLight position={[-side * 0.22, 0.28, 0]} intensity={0.55} distance={2.4} decay={1.6} color="#ffd08a" />
              </group>
            </group>
          );
        });
      })}

      {/* 1:20 Dollhouse MR cutaway: Acela aerodynamic bullet nose, rear fairing & twin steel rails on wooden ties */}
      {dollhouseMode && (
        <group>
          {/* Sleek sculpted Amtrak Acela aerodynamic wedge nose cone (-Z forward) */}
          <group position={[0, 0, dims.frontZ]}>
            <mesh geometry={trainNoseGeo} castShadow receiveShadow>
              <meshStandardMaterial color="#d2d8e2" metalness={0.54} roughness={0.26} />
            </mesh>
            {/* Dark Amtrak Acela cab mask & flush sloped wraparound windshield */}
            <mesh position={[0, 1.32, -0.98]} rotation={[0.56, 0, 0]}>
              <boxGeometry args={[dims.width * 0.72, 0.56, 0.42]} />
              <meshStandardMaterial color="#0b1526" metalness={0.72} roughness={0.08} />
            </mesh>
            {/* Signature cobalt & crimson Acela nose livery stripes */}
            <mesh position={[0, 0.34, -1.25]}>
              <boxGeometry args={[dims.width * 0.96, 0.14, 2.25]} />
              <meshStandardMaterial color="#1d3b66" metalness={0.35} roughness={0.36} />
            </mesh>
            <mesh position={[0, 0.24, -1.25]}>
              <boxGeometry args={[dims.width * 0.97, 0.055, 2.28]} />
              <meshStandardMaterial color="#b91c34" metalness={0.3} roughness={0.36} />
            </mesh>
            {/* Twin warm-white LED headlight lenses */}
            {[-0.86, 0.86].map((hx) => (
              <mesh key={`hl-${hx}`} position={[hx, 0.42, -2.56]}>
                <boxGeometry args={[0.38, 0.09, 0.06]} />
                <meshBasicMaterial color="#fff3cf" toneMapped={false} />
              </mesh>
            ))}
          </group>
          {/* Brushed rear vestibule fairing */}
          <mesh position={[0, 0.9, dims.backZ + 0.35]}>
            <boxGeometry args={[dims.width * 0.98, 1.72, 0.65]} />
            <meshStandardMaterial color="#cbd3df" metalness={0.48} roughness={0.32} />
          </mesh>
          {/* Twin steel railway tracks & dark timber sleepers */}
          {[-0.72, 0.72].map((rx) => (
            <mesh key={`rail-${rx}`} position={[rx, -0.14, centerZ]}>
              <boxGeometry args={[0.09, 0.11, dims.length + 4.8]} />
              <meshStandardMaterial color="#7d8796" metalness={0.82} roughness={0.32} />
            </mesh>
          ))}
          {Array.from({ length: Math.floor((dims.length + 4.2) / 0.85) }, (_, i) => (
            <mesh key={`tie-${i}`} position={[0, -0.22, dims.frontZ - 2.0 + i * 0.85]}>
              <boxGeometry args={[2.35, 0.09, 0.22]} />
              <meshStandardMaterial color="#3c2f24" roughness={0.92} />
            </mesh>
          ))}
          {/* Crushed-stone ballast roadbed & sunlit meadow ground slab */}
          <mesh position={[0, -0.27, centerZ]} receiveShadow>
            <boxGeometry args={[4.4, 0.08, dims.length + 7.5]} />
            <meshStandardMaterial color="#4a4642" roughness={0.95} />
          </mesh>
          <mesh position={[0, -0.34, centerZ]} receiveShadow>
            <boxGeometry args={[48, 0.12, dims.length + 34]} />
            <meshStandardMaterial color="#3a4c3b" roughness={0.96} />
          </mesh>
        </group>
      )}

      <InstancedCabinSeats
        grid={grid}
        preset={preset}
        seats={seats}
        selectedSeatIds={selectedSeatIds}
        compareSeatIds={compareSeatIds}
        hoverSeatId={hoverSeatId}
        isAircraft={false}
        onSelectSeat={onSelectSeat}
        onHoverSeat={onHoverSeat}
      />
      <KneeClearanceGuide
        grid={grid}
        preset={preset}
        zoomedSeatId={zoomedSeatId}
        visible={crowdMode === 'tall_ahead' && !dollhouseMode}
      />
    </group>
  );
}
