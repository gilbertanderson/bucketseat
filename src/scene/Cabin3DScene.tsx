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
import { seatLookGesture } from './seatLook';
import type { CrowdMode } from './xrSpatial';

function prefersReducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Animated golden-hour horizon sky and drifting volumetric cloud deck visible outside aircraft windows. */
function SkyCloudBackdrop({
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
            v += 0.55 * noise(p);
            v += 0.3 * noise(p * 2.1 + 1.9);
            v += 0.15 * noise(p * 4.2 - 0.8);
            return v;
          }

          void main() {
            float y = vUv.y;
            vec3 zenith = vec3(0.09, 0.22, 0.52);
            vec3 midSky = vec3(0.28, 0.46, 0.78);
            vec3 sunset = vec3(1.0, 0.68, 0.42);
            vec3 cloudLit = vec3(1.0, 0.92, 0.82);
            vec3 cloudShade = vec3(0.45, 0.48, 0.66);

            vec3 sky = mix(sunset, midSky, smoothstep(0.32, 0.68, y));
            sky = mix(sky, zenith, smoothstep(0.62, 1.0, y));

            vec2 sunPos = vec2(0.42, 0.44);
            float sunD = length((vUv - sunPos) * vec2(1.9, 1.0));
            sky += vec3(1.0, 0.85, 0.58) * exp(-sunD * 5.2) * 0.9;

            // Drifting backlit cloud deck below horizon
            float cNoise = fbm(vec2(vUv.x * 7.0 + uTime * 0.08, vUv.y * 5.0));
            float cloudBand = smoothstep(0.52, 0.34, y);
            vec3 clouds = mix(cloudShade, cloudLit, smoothstep(0.25, 0.78, cNoise + (0.48 - y) * 0.4));
            vec3 col = mix(sky, clouds, cloudBand * 0.95);

            gl_FragColor = vec4(clamp(col, 0.0, 1.3), 1.0);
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
    <mesh position={[x, 1.85, centerZ]} rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]} material={mat}>
      <planeGeometry args={[length + 60, 22]} />
    </mesh>
  );
}

/** Animated passing golden-hour hills, sunset sky, and rail catenary posts outside train panoramic windows. */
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

          void main() {
            float y = vUv.y;
            float scrollFar = vUv.x * 8.0 + uTime * 0.16;
            float scrollNear = vUv.x * 16.0 + uTime * 0.65;

            vec3 skyTop = vec3(0.14, 0.24, 0.48);
            vec3 horizon = vec3(1.0, 0.68, 0.40);
            vec3 col = mix(horizon, skyTop, smoothstep(0.36, 0.92, y));

            // Glowing late-afternoon sun
            float sd = length((vUv - vec2(0.55, 0.56)) * vec2(2.4, 1.0));
            col += vec3(1.0, 0.9, 0.65) * exp(-sd * 5.0) * 0.85;

            // Rolling distant hills
            float h1 = 0.44 + 0.06 * sin(scrollFar * 1.4) + 0.03 * cos(scrollFar * 2.9);
            if (y < h1) {
              col = mix(vec3(0.28, 0.34, 0.36), vec3(0.16, 0.22, 0.24), smoothstep(h1, h1 - 0.12, y));
            }
            // Closer sunlit meadow ridge
            float h2 = 0.35 + 0.04 * sin(scrollNear * 0.9 + 1.2) + 0.02 * sin(scrollNear * 2.3);
            if (y < h2) {
              col = mix(vec3(0.22, 0.36, 0.20), vec3(0.09, 0.15, 0.09), smoothstep(h2, 0.0, y));
            }
            // Passing overhead catenary silhouette lines
            float post = step(0.975, fract(vUv.x * 14.0 + uTime * 0.38));
            if (post > 0.5 && y > 0.24 && y < 0.78) {
              col = vec3(0.08, 0.09, 0.12);
            }

            gl_FragColor = vec4(clamp(col, 0.0, 1.25), 1.0);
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
    <mesh position={[x, 1.25, centerZ]} rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]} material={mat}>
      <planeGeometry args={[length + 18, 8.5]} />
    </mesh>
  );
}

/** Crisp glowing seatback IFE flight-map micro-display for aircraft seats. */
function makeIfeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 72;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#0c1a36';
  ctx.fillRect(0, 0, 128, 72);
  ctx.strokeStyle = 'rgba(86, 180, 233, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 36);
  ctx.lineTo(128, 36);
  ctx.moveTo(64, 0);
  ctx.lineTo(64, 72);
  ctx.stroke();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(16, 52);
  ctx.quadraticCurveTo(64, 14, 110, 28);
  ctx.stroke();
  ctx.fillStyle = '#e8f1ff';
  ctx.font = 'bold 10px Inter, sans-serif';
  ctx.fillText('CRUISE 36,000 FT', 14, 14);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Instanced 2-draw-call cabin seats (upholstery + frame/armrests) with hover, compare, and drag-guarded click-to-sit. */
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

  const selected = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const compared = useMemo(() => new Set(compareSeatIds), [compareSeatIds]);
  const geos = useMemo(
    () => (isAircraft ? buildAircraftSeatGeometries(preset) : buildTrainSeatGeometries(preset)),
    [isAircraft, preset],
  );
  const ifeGeo = useMemo(() => new THREE.PlaneGeometry(preset.seatW * 0.62, 0.17), [preset.seatW]);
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
        dummy.position.set(pos[0], pos[1] + 0.84, pos[2] + preset.seatD * 0.455);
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
      else if (isOpen && isPrem) hex = isAircraft ? '#285a9e' : '#1f7a74';
      else if (isOpen && isExtra) hex = isAircraft ? '#2270a3' : '#2a7f7a';
      else if (isOpen) hex = isAircraft ? '#335c85' : '#355f75';
      else hex = '#3f4756';

      up.setColorAt(i, color.set(hex));
      fr.setColorAt(i, color.set(isSel ? '#ff8fa3' : isPrem ? '#cbd5e1' : '#7a879d'));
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
        onClick={handleClick}
        onPointerMove={handleMove}
        onPointerOut={() => onHoverSeat(null)}
      >
        <meshStandardMaterial color="#ffffff" roughness={0.62} metalness={0.08} />
      </instancedMesh>
      <instancedMesh ref={frRef} args={[geos.frame, undefined, seats.length]} raycast={() => null}>
        <meshStandardMaterial color="#ffffff" roughness={0.42} metalness={0.35} />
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
      {/* Twin stylized 6'4" knee caps */}
      {[-0.1, 0.1].map((kx) => (
        <mesh key={kx} rotation={[Math.PI / 2, 0, 0]}>
          <capsuleGeometry args={[0.055, 0.16, 4, 8]} />
          <meshStandardMaterial color={barColor} transparent opacity={0.48} emissive={barColor} emissiveIntensity={0.4} />
        </mesh>
      ))}
      {/* Clearance span bar forward toward the seatback ahead */}
      <mesh position={[0, 0.08, dir * (clearanceM * 0.5 + 0.08)]}>
        <boxGeometry args={[0.3, 0.018, clearanceM]} />
        <meshBasicMaterial color={barColor} transparent opacity={0.85} toneMapped={false} />
      </mesh>
    </group>
  );
}

/**
 * Full 3D Aircraft Cabin (A321neo, 787-9, 737 MAX 8, E175):
 * - Curved pressurized fuselage & removable crown/bins in 1:20 Tabletop MR Cutaway
 * - True oval windows (solid wall on misaligned `wall` rows!)
 * - Swept wing, winglet, engine nacelle & nav lights outside wing rows
 * - Animated golden-hour sunset cloud deck shader outside the windows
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
  const halfW = dims.width / 2;
  const centerZ = (dims.frontZ + dims.backZ) / 2;
  const wingRange = grid.transportMeta?.wingRowRange ?? [4, 9];
  const wingStartZ = dims.rowZs[wingRange[0]] ?? dims.frontZ + 3;
  const wingEndZ = dims.rowZs[Math.min(dims.rowZs.length - 1, wingRange[1])] ?? wingStartZ + 4;
  const wingCenterZ = (wingStartZ + wingEndZ) / 2;
  const wingChord = Math.max(2.6, wingEndZ - wingStartZ);

  const wallRows = useMemo(() => {
    const s = new Set<number>();
    for (const c of grid.cells) {
      if (c.windowAlignment === 'wall') s.add(c.rowIndex);
    }
    return s;
  }, [grid.cells]);

  return (
    <group>
      <ambientLight intensity={dollhouseMode ? 0.65 : 0.42} color="#d8e4ff" />
      <hemisphereLight args={['#ffd2a6', '#1e273c', 0.65]} />
      <directionalLight position={[6, 6, centerZ - 4]} intensity={1.15} color="#ffd8ad" />
      <directionalLight position={[-6, 4, centerZ]} intensity={0.65} color="#8ab4f8" />
      {/* Boeing Sky / Airspace cabin cove LED wash */}
      <pointLight position={[0, dims.height - 0.2, dims.frontZ + 2]} intensity={8} distance={8} color={preset.moodColorA} />
      <pointLight position={[0, dims.height - 0.2, centerZ]} intensity={8} distance={9} color={preset.moodColorB} />
      <pointLight position={[0, dims.height - 0.2, dims.backZ - 2]} intensity={8} distance={8} color={preset.moodColorA} />

      {/* Outside golden-hour sunset sky & drifting volumetric cloud deck */}
      <SkyCloudBackdrop x={-(halfW + 9.5)} centerZ={centerZ} length={dims.length} side={-1} />
      <SkyCloudBackdrop x={halfW + 9.5} centerZ={centerZ} length={dims.length} side={1} />

      {/* Exterior swept wings, winglets, engine nacelles & nav lights */}
      {[-1, 1].map((side) => (
        <group key={`wing-${side}`} position={[side * halfW, 0.36, wingCenterZ]}>
          {/* Swept wing airfoil */}
          <mesh position={[side * 4.2, -0.05, 0.55]} rotation={[0.02, -side * 0.34, side * 0.04]}>
            <boxGeometry args={[8.8, 0.16, wingChord * 0.85]} />
            <meshStandardMaterial color="#d4dbe6" metalness={0.55} roughness={0.32} />
          </mesh>
          {/* Turned-up winglet */}
          <mesh position={[side * 8.45, 0.68, 1.9]} rotation={[0.15, 0, side * -0.22]}>
            <boxGeometry args={[0.14, 1.28, 0.85]} />
            <meshStandardMaterial color="#e1062c" metalness={0.4} roughness={0.38} />
          </mesh>
          {/* Navigation light */}
          <mesh position={[side * 8.48, 0.22, 1.6]}>
            <sphereGeometry args={[0.09, 10, 8]} />
            <meshBasicMaterial color={side === -1 ? '#ff3b5c' : '#34d399'} toneMapped={false} />
          </mesh>
          {/* Under-wing turbofan engine nacelle */}
          <mesh position={[side * 2.1, -0.28, -0.8]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.52, 0.46, 1.85, 20]} />
            <meshStandardMaterial color="#c8d1de" metalness={0.62} roughness={0.28} />
          </mesh>
        </group>
      ))}

      {/* Cabin floor + aisle carpet accent runner */}
      <mesh position={[0, 0, centerZ]}>
        <boxGeometry args={[dims.width, 0.12, dims.length + 0.5]} />
        <meshStandardMaterial color="#1f2839" roughness={0.86} />
      </mesh>
      <mesh position={[0, 0.065, centerZ]}>
        <boxGeometry args={[0.46, 0.015, dims.length]} />
        <meshStandardMaterial color="#2b3d59" roughness={0.9} />
      </mesh>
      {/* Subtle floor emergency path LED strips */}
      {[-0.25, 0.25].map((sx) => (
        <mesh key={sx} position={[sx, 0.072, centerZ]}>
          <boxGeometry args={[0.015, 0.01, dims.length - 0.3]} />
          <meshBasicMaterial color="#93c5fd" toneMapped={false} />
        </mesh>
      ))}

      {/* Cabin side walls with true recessed oval windows (wall-aligned rows show SOLID panel!) */}
      {[-1, 1].map((side) => {
        const wallX = side * halfW;
        return (
          <group key={`wall-${side}`}>
            {/* Lower dado wall below windows */}
            <mesh position={[wallX, 0.52, centerZ]}>
              <boxGeometry args={[0.08, 0.98, dims.length + 0.4]} />
              <meshStandardMaterial color="#8b9ab0" roughness={0.68} />
            </mesh>
            {/* Solid structural wall pillars / mullions between windows and full panel on misaligned rows */}
            {dims.rowZs.map((rz, rIdx) => {
              const isWallRow = wallRows.has(rIdx);
              if (isWallRow) {
                return (
                  <mesh key={`solid-${rIdx}`} position={[wallX, 1.24, rz]}>
                    <boxGeometry args={[0.1, 0.58, preset.defaultRowSpacing + 0.06]} />
                    <meshStandardMaterial color="#9aa8bd" roughness={0.62} />
                  </mesh>
                );
              }
              return (
                <group key={`win-${rIdx}`} position={[wallX, 1.24, rz]}>
                  {/* Slim side frame strips leaving a wide clear viewport onto clouds & wing */}
                  <mesh position={[0, 0, -0.34]}>
                    <boxGeometry args={[0.08, 0.56, 0.14]} />
                    <meshStandardMaterial color="#b4c0d1" roughness={0.6} />
                  </mesh>
                  <mesh position={[0, 0, 0.34]}>
                    <boxGeometry args={[0.08, 0.56, 0.14]} />
                    <meshStandardMaterial color="#b4c0d1" roughness={0.6} />
                  </mesh>
                  {/* Oval window bevel ring */}
                  <mesh position={[-side * 0.035, 0, 0]} rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]} scale={[0.92, 1.15, 1]}>
                    <torusGeometry args={[0.2, 0.024, 8, 24]} />
                    <meshStandardMaterial color="#e2e8f0" roughness={0.38} metalness={0.18} />
                  </mesh>
                </group>
              );
            })}
            {/* Upper window lintel / mood strip */}
            {!dollhouseMode && (
              <>
                <mesh position={[wallX, 1.72, centerZ]}>
                  <boxGeometry args={[0.1, 0.44, dims.length + 0.4]} />
                  <meshStandardMaterial color="#b8c4d4" roughness={0.62} />
                </mesh>
                <mesh position={[wallX - side * 0.14, 1.88, centerZ]}>
                  <boxGeometry args={[0.04, 0.05, dims.length]} />
                  <meshBasicMaterial color={preset.moodColorA} toneMapped={false} />
                </mesh>
              </>
            )}
          </group>
        );
      })}

      {/* Overhead stowage bins & curved pressurized fuselage ceiling (hidden in 1:20 Dollhouse Cutaway!) */}
      {!dollhouseMode && (
        <group>
          {[-1, 1].map((side) => (
            <mesh key={`bin-${side}`} position={[side * (halfW - 0.52), dims.height - 0.38, centerZ]}>
              <boxGeometry args={[0.88, 0.42, dims.length + 0.2]} />
              <meshStandardMaterial color="#cbd3e0" roughness={0.55} />
            </mesh>
          ))}
          <mesh position={[0, dims.height - 0.04, centerZ]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[dims.width, dims.length + 0.5]} />
            <meshStandardMaterial color="#d8e0ec" roughness={0.62} />
          </mesh>
          {/* Central Airspace cool LED cove */}
          <mesh position={[0, dims.height - 0.06, centerZ]}>
            <boxGeometry args={[0.28, 0.04, dims.length]} />
            <meshBasicMaterial color={preset.moodColorB} toneMapped={false} />
          </mesh>
        </group>
      )}

      {/* Front galley bulkhead & rear lavatory bulkhead with glowing green EXIT signs */}
      <mesh position={[0, dims.height / 2, dims.frontZ]}>
        <boxGeometry args={[dims.width, dims.height, 0.16]} />
        <meshStandardMaterial color="#242c3b" roughness={0.72} />
      </mesh>
      <mesh position={[0, dims.height - 0.42, dims.frontZ + 0.1]}>
        <boxGeometry args={[0.38, 0.14, 0.04]} />
        <meshBasicMaterial color="#34d399" toneMapped={false} />
      </mesh>
      <mesh position={[0, dims.height / 2, dims.backZ]}>
        <boxGeometry args={[dims.width, dims.height, 0.18]} />
        <meshStandardMaterial color="#1f2633" roughness={0.78} />
      </mesh>

      {/* Exit row wall markers */}
      {(grid.transportMeta?.exitRows ?? []).map((er) => {
        const ez = dims.rowZs[er];
        if (ez == null) return null;
        return [-1, 1].map((side) => (
          <mesh key={`exit-${er}-${side}`} position={[side * (halfW - 0.08), 1.65, ez - 0.25]}>
            <boxGeometry args={[0.05, 0.1, 0.26]} />
            <meshBasicMaterial color="#34d399" toneMapped={false} />
          </mesh>
        ));
      })}

      {/* 1:20 Dollhouse MR cutaway plinth trim */}
      {dollhouseMode && (
        <mesh position={[0, -0.08, centerZ]}>
          <boxGeometry args={[dims.width + 0.45, 0.06, dims.length + 0.9]} />
          <meshBasicMaterial color="#38bdf8" toneMapped={false} />
        </mesh>
      )}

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
 * Full 3D Train Railcar Cabin (Amtrak Acela, NE Regional, Superliner):
 * - Panoramic windows with structural mullions (pillar-aligned on `wall` rows!)
 * - 4-top conference tables with warm brass/LED lamps
 * - Overhead glass-edge luggage racks + walnut bulkheads + QUIET CAR vestibule door
 * - Passing sunset countryside hills & catenary posts outside the windows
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
  const halfW = dims.width / 2;
  const centerZ = (dims.frontZ + dims.backZ) / 2;

  const wallRows = useMemo(() => {
    const s = new Set<number>();
    for (const c of grid.cells) {
      if (c.windowAlignment === 'wall') s.add(c.rowIndex);
    }
    return s;
  }, [grid.cells]);

  const tablePairs = grid.transportMeta?.tableRowPairs ?? [];

  return (
    <group>
      <ambientLight intensity={dollhouseMode ? 0.65 : 0.45} color="#fff2e0" />
      <hemisphereLight args={['#ffd9a8', '#221c18', 0.68]} />
      <directionalLight position={[7, 5, centerZ - 2]} intensity={1.05} color="#ffd09b" />
      <directionalLight position={[-7, 4, centerZ]} intensity={0.75} color="#9bc1f5" />
      <pointLight position={[0, dims.height - 0.25, centerZ - 2]} intensity={9} distance={10} color="#ffd799" />
      <pointLight position={[0, dims.height - 0.25, centerZ + 3]} intensity={9} distance={10} color="#ffd799" />

      {/* Passing golden-hour countryside scenery outside panoramic windows */}
      <PassingLandscapeShader x={-(halfW + 6.5)} centerZ={centerZ} length={dims.length} side={-1} />
      <PassingLandscapeShader x={halfW + 6.5} centerZ={centerZ} length={dims.length} side={1} />

      {/* Railcar wood-trimmed floor + aisle runner */}
      <mesh position={[0, 0, centerZ]}>
        <boxGeometry args={[dims.width, 0.12, dims.length + 0.5]} />
        <meshStandardMaterial color="#2c2420" roughness={0.82} />
      </mesh>
      <mesh position={[0, 0.066, centerZ]}>
        <boxGeometry args={[0.56, 0.015, dims.length]} />
        <meshStandardMaterial color="#1f4448" roughness={0.88} />
      </mesh>

      {/* Side walls with wide panoramic windows & structural mullions (solid pillar on `wall` rows!) */}
      {[-1, 1].map((side) => {
        const wallX = side * halfW;
        return (
          <group key={`twall-${side}`}>
            <mesh position={[wallX, 0.46, centerZ]}>
              <boxGeometry args={[0.08, 0.9, dims.length + 0.4]} />
              <meshStandardMaterial color="#6e5645" roughness={0.68} />
            </mesh>
            {dims.rowZs.map((rz, rIdx) => {
              const isPillar = wallRows.has(rIdx);
              if (isPillar) {
                return (
                  <mesh key={`pillar-${rIdx}`} position={[wallX, 1.32, rz]}>
                    <boxGeometry args={[0.12, 0.92, 0.56]} />
                    <meshStandardMaterial color="#4a505e" roughness={0.58} metalness={0.22} />
                  </mesh>
                );
              }
              return (
                <group key={`tpane-${rIdx}`} position={[wallX, 1.32, rz]}>
                  {/* Thin mullion divider leaving wide panoramic window view */}
                  <mesh position={[0, 0, -preset.defaultRowSpacing * 0.48]}>
                    <boxGeometry args={[0.08, 0.9, 0.06]} />
                    <meshStandardMaterial color="#596270" roughness={0.48} />
                  </mesh>
                </group>
              );
            })}
            {!dollhouseMode && (
              <>
                <mesh position={[wallX, 1.98, centerZ]}>
                  <boxGeometry args={[0.1, 0.4, dims.length + 0.4]} />
                  <meshStandardMaterial color="#8c7a6b" roughness={0.64} />
                </mesh>
                {/* Continuous overhead luggage rack + warm LED reading strip */}
                <mesh position={[wallX - side * 0.48, dims.height - 0.46, centerZ]}>
                  <boxGeometry args={[0.76, 0.07, dims.length]} />
                  <meshStandardMaterial color="#708090" metalness={0.55} roughness={0.35} transparent opacity={0.65} />
                </mesh>
                <mesh position={[wallX - side * 0.28, dims.height - 0.52, centerZ]}>
                  <boxGeometry args={[0.04, 0.03, dims.length]} />
                  <meshBasicMaterial color="#ffd799" toneMapped={false} />
                </mesh>
              </>
            )}
          </group>
        );
      })}

      {/* Removable railcar roof in 1:20 Dollhouse MR cutaway */}
      {!dollhouseMode && (
        <mesh position={[0, dims.height - 0.02, centerZ]} rotation={[Math.PI / 2, 0, 0]}>
          <planeGeometry args={[dims.width, dims.length + 0.5]} />
          <meshStandardMaterial color="#d8d2c7" roughness={0.68} />
        </mesh>
      )}

      {/* Walnut end bulkheads & glowing vestibule door frame */}
      <mesh position={[0, dims.height / 2, dims.frontZ]}>
        <boxGeometry args={[dims.width, dims.height, 0.16]} />
        <meshStandardMaterial color="#3a281e" roughness={0.74} />
      </mesh>
      <mesh position={[0, 1.05, dims.frontZ + 0.1]}>
        <boxGeometry args={[0.88, 1.95, 0.04]} />
        <meshStandardMaterial color="#1f2933" roughness={0.3} metalness={0.45} />
      </mesh>
      <mesh position={[0, dims.height - 0.28, dims.frontZ + 0.11]}>
        <boxGeometry args={[0.72, 0.16, 0.04]} />
        <meshBasicMaterial color={grid.transportMeta?.quietCar ? '#2dd4bf' : '#ffd27a'} toneMapped={false} />
      </mesh>
      <mesh position={[0, dims.height / 2, dims.backZ]}>
        <boxGeometry args={[dims.width, dims.height, 0.16]} />
        <meshStandardMaterial color="#3a281e" roughness={0.74} />
      </mesh>

      {/* 4-Top Conference Tables with warm glowing table lamps */}
      {tablePairs.map(([rowA, rowB]) => {
        const za = dims.rowZs[rowA];
        const zb = dims.rowZs[rowB];
        if (za == null || zb == null) return null;
        const tz = (za + zb) / 2;
        return [-1, 1].map((side) => {
          const tx = side * (halfW - 0.62);
          return (
            <group key={`tbl-${rowA}-${rowB}-${side}`} position={[tx, 0, tz]}>
              <mesh position={[0, 0.72, 0]}>
                <boxGeometry args={[0.92, 0.045, 0.64]} />
                <meshStandardMaterial color="#6e472b" roughness={0.45} metalness={0.08} />
              </mesh>
              <mesh position={[side * 0.28, 0.36, 0]}>
                <boxGeometry args={[0.08, 0.72, 0.12]} />
                <meshStandardMaterial color="#2a2d36" metalness={0.6} roughness={0.35} />
              </mesh>
              {/* Warm glowing brass & LED table lamp */}
              <mesh position={[side * 0.34, 0.86, 0]}>
                <cylinderGeometry args={[0.04, 0.055, 0.22, 10]} />
                <meshStandardMaterial color="#c9994a" metalness={0.78} roughness={0.28} />
              </mesh>
              <mesh position={[side * 0.34, 0.99, 0]}>
                <sphereGeometry args={[0.055, 10, 8]} />
                <meshBasicMaterial color="#ffe2a8" toneMapped={false} />
              </mesh>
            </group>
          );
        });
      })}

      {/* 1:20 Dollhouse MR cutaway plinth trim */}
      {dollhouseMode && (
        <mesh position={[0, -0.08, centerZ]}>
          <boxGeometry args={[dims.width + 0.45, 0.06, dims.length + 0.9]} />
          <meshBasicMaterial color="#2dd4bf" toneMapped={false} />
        </mesh>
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
