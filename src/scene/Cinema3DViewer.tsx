import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { createXRStore, useXR, useXRInputSourceState, XR, XROrigin } from '@react-three/xr';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { scoreSeatCell } from '../../shared/scoring';
import type { SeatCell, SeatMapGrid, SourceRef } from '../../shared/schema';
import {
  EyeIcon,
  EyeOffIcon,
  MrPassthroughIcon,
  OverviewGridIcon,
  StarIcon,
  VrHeadsetIcon,
} from '../components/HorizonIcons';
import { SourcePill } from '../components/SourcePill';
import { FONT } from './fonts';
import { Btn, Label, PanelBg } from './ui3d';

// Self-hosted WebXR controller & hand models (copied by scripts/copy-xr-profiles.mjs) — zero CDN calls.
const baseAssetPath =
  typeof location !== 'undefined' ? new URL(`${import.meta.env.BASE_URL}xr-profiles/`, location.href).href : '/xr-profiles/';

export const cinemaXrStore = createXRStore({
  frameRate: 'high',
  offerSession: false,
  baseAssetPath,
  emulate: import.meta.env.DEV ? { type: 'metaQuest3', syntheticEnvironment: false } : false,
});

export interface XRSupportState {
  checking: boolean;
  vr: boolean;
  mr: boolean;
  hasWebXR: boolean;
}

export function useXRSupport(): XRSupportState {
  const [state, setState] = useState<XRSupportState>({ checking: true, vr: false, mr: false, hasWebXR: false });
  useEffect(() => {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr || typeof xr.isSessionSupported !== 'function') {
      setState({ checking: false, vr: false, mr: false, hasWebXR: false });
      return;
    }
    let alive = true;
    Promise.all([
      xr.isSessionSupported('immersive-vr').catch(() => false),
      xr.isSessionSupported('immersive-ar').catch(() => false),
    ]).then(([vr, mr]) => {
      if (alive) setState({ checking: false, vr, mr, hasWebXR: true });
    });
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

export interface Cinema3DViewerProps {
  grid: SeatMapGrid;
  venueName: string;
  showTitle: string;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  compareSeatIds?: string[];
  hudHidden?: boolean;
  mode?: 'studio' | 'embedded';
  onSelectSeat: (seatId: string) => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onToggleCompare?: (seatId: string) => void;
  onToggleHudHidden?: () => void;
}

const SEAT_W = 0.72;
const SEAT_D = 0.62;
const COL_SPACING = 0.88;
const ROW_SPACING = 1.18;
const ROW_RISE = 0.36;
const FIRST_ROW_Z = 4.6;
const EYE_OFFSET_Y = 1.12;

function seatWorldPos(cell: SeatCell, cols: number): [number, number, number] {
  const x = (cell.colIndex - (cols - 1) / 2) * COL_SPACING;
  const y = 0.35 + cell.rowIndex * ROW_RISE;
  const z = FIRST_ROW_Z + cell.rowIndex * ROW_SPACING;
  return [x, y, z];
}

function seatColor(cell: SeatCell, isSelected: boolean, isCompared: boolean): string {
  if (isSelected) return '#ffffff';
  if (isCompared) return '#7ee0a6';
  if (cell.state !== 'open') return '#2c2938';
  if (cell.kind === 'wheelchair') return '#009E73';
  if (cell.kind === 'premium') return '#E69F00';
  return '#56B4E9';
}

function targetForTemplate(template: SeatMapGrid['venueTemplate']): THREE.Vector3 {
  if (template === 'arena') return new THREE.Vector3(0, 3.6, -1.2);
  if (template === 'hall') return new THREE.Vector3(0, 2.7, -0.8);
  return new THREE.Vector3(0, 3.15, -0.5);
}

function FlatCameraRig({ grid, zoomedSeatId }: { grid: SeatMapGrid; zoomedSeatId: string | null }) {
  const { camera } = useThree();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);
  const initializedRef = useRef(false);
  const reducedMotion = useMemo(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const screenTarget = useMemo(() => targetForTemplate(grid.venueTemplate), [grid.venueTemplate]);
  const overviewPos = useMemo(
    () => new THREE.Vector3(0, 6.4 + grid.rows * 0.46, FIRST_ROW_Z + grid.rows * ROW_SPACING + 4.8),
    [grid.rows],
  );
  const overviewTarget = useMemo(
    () => new THREE.Vector3(0, 1.6 + grid.rows * 0.12, FIRST_ROW_Z + grid.rows * ROW_SPACING * 0.35),
    [grid.rows],
  );

  // Portrait phones see a narrow slice of the room, so widen the lens there.
  const size = useThree((st) => st.size);
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = size.width < size.height ? 72 : 54;
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height]);

  const goalPos = useRef(overviewPos.clone());
  const goalTarget = useRef(overviewTarget.clone());
  const activeTransition = useRef(false);

  useEffect(() => {
    const snapImmediate = reducedMotion || !initializedRef.current;
    initializedRef.current = true;

    if (zoomedSeatId) {
      const cell = grid.cells.find((c) => c.id === zoomedSeatId);
      if (cell) {
        const [x, y, z] = seatWorldPos(cell, grid.cols);
        goalPos.current.set(x, y + EYE_OFFSET_Y, z);
        goalTarget.current.copy(screenTarget);
        if (snapImmediate) {
          camera.position.copy(goalPos.current);
          camera.lookAt(goalTarget.current);
          controlsRef.current?.target.copy(goalTarget.current);
          controlsRef.current?.update();
          activeTransition.current = false;
        } else {
          activeTransition.current = true;
        }
        return;
      }
    }

    goalPos.current.copy(overviewPos);
    goalTarget.current.copy(overviewTarget);
    if (snapImmediate) {
      camera.position.copy(goalPos.current);
      camera.lookAt(goalTarget.current);
      controlsRef.current?.target.copy(goalTarget.current);
      controlsRef.current?.update();
      activeTransition.current = false;
    } else {
      activeTransition.current = true;
    }
  }, [zoomedSeatId, grid, camera, overviewPos, overviewTarget, screenTarget, reducedMotion]);

  useFrame((_, delta) => {
    if (!activeTransition.current) return;
    const alpha = Math.min(1, delta * 5.8);
    camera.position.lerp(goalPos.current, alpha);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(goalTarget.current, alpha);
      controlsRef.current.update();
    }
    if (camera.position.distanceTo(goalPos.current) < 0.04) {
      camera.position.copy(goalPos.current);
      if (controlsRef.current) {
        controlsRef.current.target.copy(goalTarget.current);
        controlsRef.current.update();
      }
      activeTransition.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={zoomedSeatId ? 0.35 : 4}
      maxDistance={zoomedSeatId ? 16 : 34}
      maxPolarAngle={Math.PI * 0.56}
    />
  );
}

/** Comfort fade sphere during VR/MR seat teleports so headset visitors never feel camera motion sickness. */
function VRFader({ fade }: { fade: { current: number } }) {
  const gl = useThree((s) => s.gl);
  const mesh = useRef<THREE.Mesh>(null);
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, depthTest: false, side: THREE.BackSide }),
    [],
  );
  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    m.position.copy(gl.xr.getCamera().position);
    mat.opacity = fade.current;
    m.visible = fade.current > 0.01;
  });
  return (
    <mesh ref={mesh} material={mat} renderOrder={999}>
      <sphereGeometry args={[0.25, 16, 12]} />
    </mesh>
  );
}

/** Floating Meta Quest / PC VR / Mixed Reality seat HUD with live source attribution and one-trigger controls. */
function VRSeatHud({
  grid,
  venueName,
  showTitle,
  selectedSeatIds,
  zoomedSeatId,
  isMR,
  onPickBest,
  onExitZoom,
  hidden,
  onToggleHidden,
}: {
  grid: SeatMapGrid;
  venueName: string;
  showTitle: string;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  isMR: boolean;
  onPickBest: () => void;
  onExitZoom: () => void;
  hidden: boolean;
  onToggleHidden: () => void;
}) {
  const seat = zoomedSeatId ? grid.cells.find((c) => c.id === zoomedSeatId) ?? null : null;
  const scored = seat ? scoreSeatCell(seat, grid.rows, grid.cols) : null;
  const exitXR = () => {
    void cinemaXrStore.getState().session?.end();
  };

  if (hidden) {
    return <Btn label="Show HUD (B/Y)" onClick={onToggleHidden} w={0.22} h={0.055} />;
  }

  return (
    <group>
      <PanelBg w={0.58} h={0.44} />
      <Label position={[-0.26, 0.19, 0.002]} size={0.022} font={FONT.strong} color="#6cb2ff" maxWidth={0.52}>
        {showTitle}
      </Label>
      <Label position={[-0.26, 0.15, 0.002]} size={0.015} color="#a9a9a3" maxWidth={0.52}>
        {`${venueName} · ${isMR ? 'Mixed Reality HUD' : 'Immersive VR'}`}
      </Label>
      <Label position={[-0.26, 0.105, 0.002]} size={0.017} font={FONT.strong} maxWidth={0.52}>
        {seat
          ? `Seated: ${selectedSeatIds.join(', ')} · Sightline ${scored?.score ?? 0}/100`
          : 'Point & pull trigger on any open seat'}
      </Label>
      <Label position={[-0.26, 0.055, 0.002]} size={0.014} color="#ececea" maxWidth={0.52}>
        {scored ? scored.reason : 'Selecting a seat teleports you directly to its perspective.'}
      </Label>
      <Label position={[-0.26, -0.015, 0.002]} size={0.013} color="#9ccbff" maxWidth={0.52}>
        {`Source: ${grid.source.fullName} · 3D room: BucketSeat estimate`}
      </Label>
      <Btn label="Best seats" onClick={onPickBest} position={[-0.14, -0.095, 0.002]} w={0.23} h={0.052} active />
      <Btn
        label={zoomedSeatId ? 'Overview' : 'Seated view'}
        onClick={() => (zoomedSeatId ? onExitZoom() : onPickBest())}
        position={[0.14, -0.095, 0.002]}
        w={0.23}
        h={0.052}
      />
      <Btn label="Hide HUD" onClick={onToggleHidden} position={[-0.14, -0.165, 0.002]} w={0.23} h={0.05} />
      <Btn label={isMR ? 'Exit MR' : 'Exit VR'} onClick={exitXR} position={[0.14, -0.165, 0.002]} w={0.23} h={0.05} />
      {/* Meta Horizon OS spatial window grab handle bar */}
      <mesh position={[0, -0.242, 0.001]}>
        <boxGeometry args={[0.14, 0.011, 0.004]} />
        <meshBasicMaterial color="#cbd4e6" transparent opacity={0.55} />
      </mesh>
    </group>
  );
}

/** Manages <XROrigin> teleportation, B/Y HUD toggle, and comfort fade inside Meta Quest / OpenXR VR & MR. */
function VRRig({
  grid,
  venueName,
  showTitle,
  selectedSeatIds,
  zoomedSeatId,
  isMR,
  onPickBest,
  onExitZoom,
}: {
  grid: SeatMapGrid;
  venueName: string;
  showTitle: string;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  isMR: boolean;
  onPickBest: () => void;
  onExitZoom: () => void;
}) {
  const gl = useThree((s) => s.gl);
  const left = useXRInputSourceState('controller', 'left');
  const right = useXRInputSourceState('controller', 'right');
  const wasPressed = useRef(false);
  const [hidden, setHidden] = useState(false);

  const wantKey = zoomedSeatId ?? 'overview';
  const [shown, setShown] = useState<{ key: string; seatId: string | null; head: number }>({
    key: wantKey,
    seatId: zoomedSeatId,
    head: 1.55,
  });
  const fade = useRef(0);

  useFrame((_, dt) => {
    const pressed = [left, right].some((c) => {
      const pad = c?.gamepad as Record<string, { state?: string }> | undefined;
      return pad?.['b-button']?.state === 'pressed' || pad?.['y-button']?.state === 'pressed';
    });
    if (pressed && !wasPressed.current) setHidden((h) => !h);
    wasPressed.current = pressed;

    if (shown.key !== wantKey) {
      fade.current = Math.min(1, fade.current + dt * 5);
      if (fade.current >= 1) {
        const head = gl.xr.getCamera().position.y || 1.55;
        setShown({ key: wantKey, seatId: zoomedSeatId, head });
      }
    } else {
      fade.current = Math.max(0, fade.current - dt * 4);
    }
  });

  const cell = shown.seatId ? grid.cells.find((c) => c.id === shown.seatId) ?? null : null;
  const originPos: [number, number, number] = cell
    ? (() => {
        const [x, y, z] = seatWorldPos(cell, grid.cols);
        return [x, y + EYE_OFFSET_Y - shown.head, z];
      })()
    : [0, Math.max(1.2, grid.rows * ROW_RISE + 0.6), FIRST_ROW_Z + grid.rows * ROW_SPACING + 2.2];

  const originYaw = cell
    ? (() => {
        const [x, , z] = seatWorldPos(cell, grid.cols);
        return Math.atan2(x, z + 0.5);
      })()
    : 0;

  return (
    <XROrigin position={originPos} rotation-y={originYaw}>
      <group position={[-0.46, Math.max(0.9, shown.head - 0.34), -0.62]} rotation-y={0.52} rotation-x={-0.18}>
        <VRSeatHud
          grid={grid}
          venueName={venueName}
          showTitle={showTitle}
          selectedSeatIds={selectedSeatIds}
          zoomedSeatId={zoomedSeatId}
          isMR={isMR}
          onPickBest={onPickBest}
          onExitZoom={onExitZoom}
          hidden={hidden}
          onToggleHidden={() => setHidden((h) => !h)}
        />
      </group>
      <VRFader fade={fade} />
    </XROrigin>
  );
}

/** Animated widescreen sunset-dunes feature presentation on the cinema screen (zero external assets, pauses for reduced motion). */
function FilmScreen({ width, height }: { width: number; height: number }) {
  const reducedMotion = useMemo(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 1.8 } },
        toneMapped: false,
        vertexShader:
          'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `
          varying vec2 vUv; uniform float uTime;
          float dune(float x, float s, float a, float o){ return o + a*sin(x*s + uTime*0.05*s) + a*0.45*sin(x*s*2.3 - uTime*0.03); }
          void main(){
            vec2 uv = vUv;
            vec3 sky = mix(vec3(0.98,0.55,0.25), vec3(0.18,0.12,0.32), smoothstep(0.35, 1.0, uv.y));
            float sun = smoothstep(0.11, 0.095, distance(uv, vec2(0.62, 0.52 + 0.02*sin(uTime*0.1))));
            sky += vec3(1.0,0.85,0.55) * sun + vec3(1.0,0.6,0.3) * 0.35 * smoothstep(0.45, 0.0, distance(uv, vec2(0.62,0.52)));
            vec3 col = sky;
            float d1 = dune(uv.x, 5.0, 0.04, 0.42);
            float d2 = dune(uv.x + 0.3, 8.0, 0.035, 0.30);
            float d3 = dune(uv.x + 0.7, 12.0, 0.03, 0.16);
            col = mix(col, vec3(0.62,0.32,0.16), step(uv.y, d1));
            col = mix(col, vec3(0.45,0.22,0.12), step(uv.y, d2));
            col = mix(col, vec3(0.28,0.13,0.08), step(uv.y, d3));
            float bars = step(0.06, uv.y) * step(uv.y, 0.94);
            gl_FragColor = vec4(col * bars, 1.0);
          }`,
      }),
    [],
  );
  useFrame((_, dt) => {
    if (!reducedMotion) mat.uniforms.uTime.value += dt;
  });
  return (
    <mesh position={[0, 0, 0.1]} material={mat}>
      <planeGeometry args={[width, height]} />
    </mesh>
  );
}

/** Pleated red velvet proscenium curtain flanking cinema screens and concert hall stages. */
function Curtain({ x, height, depth = 1.35 }: { x: number; height: number; depth?: number }) {
  const folds = 7;
  return (
    <group position={[x, height / 2, 0]}>
      {Array.from({ length: folds }, (_, i) => (
        <mesh
          key={i}
          position={[0, 0, -depth / 2 + (i + 0.5) * (depth / folds)]}
          rotation={[0, i % 2 ? 0.5 : -0.5, 0]}
        >
          <boxGeometry args={[0.12, height, depth / folds + 0.08]} />
          <meshStandardMaterial color={i % 2 ? '#5c0f1c' : '#7a1626'} roughness={0.85} />
        </mesh>
      ))}
    </group>
  );
}

function Auditorium({
  grid,
  selectedSeatIds,
  compareSeatIds,
  isMR,
  onSelectSeat,
}: {
  grid: SeatMapGrid;
  selectedSeatIds: string[];
  compareSeatIds: string[];
  isMR: boolean;
  onSelectSeat: (seatId: string) => void;
}) {
  const selected = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const compared = useMemo(() => new Set(compareSeatIds), [compareSeatIds]);
  const width = Math.max(11.6, grid.cols * COL_SPACING + 2.8);
  const depth = FIRST_ROW_Z + grid.rows * ROW_SPACING + 2.6;
  const template = grid.venueTemplate;
  const isArena = template === 'arena';
  const isHall = template === 'hall';
  const screenW = Math.min(width - 1.6, isArena ? 12.2 : isHall ? 11.2 : 10.8);
  const screenH = isArena ? 4.8 : isHall ? 4.2 : 4.7;

  // Procedural screen / concert backdrop texture (self-hosted canvas, zero CDN assets).
  const screenTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (!ctx) return null;

    const g = ctx.createRadialGradient(256, 120, 24, 256, 128, 300);
    if (isArena) {
      g.addColorStop(0, '#325ea8');
      g.addColorStop(0.45, '#1d2754');
      g.addColorStop(1, '#090b16');
    } else if (isHall) {
      g.addColorStop(0, '#6a4122');
      g.addColorStop(0.5, '#2b1b1e');
      g.addColorStop(1, '#0d0a12');
    } else {
      g.addColorStop(0, '#2d5284');
      g.addColorStop(0.55, '#16243d');
      g.addColorStop(1, '#0a0d16');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle widescreen letterbox or concert light beams
    if (!isArena && !isHall) {
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.fillRect(0, 0, 512, 20);
      ctx.fillRect(0, 236, 512, 20);
    } else {
      ctx.strokeStyle = isArena ? 'rgba(108, 178, 255, 0.24)' : 'rgba(255, 194, 102, 0.22)';
      ctx.lineWidth = 2;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(256 + i * 74, 0);
        ctx.lineTo(256 + i * 118, 256);
        ctx.stroke();
      }
    }

    ctx.fillStyle = 'rgba(238, 244, 255, 0.42)';
    ctx.font = '600 18px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(grid.screenLabel, 256, 134);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [grid.screenLabel, isArena, isHall]);

  const seats = useMemo(() => grid.cells.filter((c) => c.state !== 'aisle'), [grid.cells]);
  const backZ = depth - 1;
  const screenTarget = useMemo(() => new THREE.Object3D(), []);
  const screenBounceColor = isArena ? '#7eb6ff' : isHall ? '#ffb866' : '#ff9d5c';

  return (
    <group>
      {!isMR && <fog attach="fog" args={['#08080e', 18, 48]} />}
      <ambientLight intensity={isArena ? 0.38 : 0.22} />
      <hemisphereLight args={['#3a3552', '#0b0b12', 0.38]} />
      <directionalLight position={[0, 12, 9]} intensity={0.42} />

      {/* Warm cinema/stage bounce light thrown back onto the seating rows */}
      <primitive object={screenTarget} position={[0, 0.5, depth * 0.6]} />
      <spotLight
        position={[0, 3.6, 0.7]}
        target={screenTarget}
        angle={1.02}
        penumbra={0.9}
        intensity={isArena ? 55 : 62}
        distance={depth + 10}
        color={screenBounceColor}
        decay={1.6}
      />
      <pointLight position={[0, 6.8, depth * 0.5]} intensity={5.5} distance={depth} color="#4d5d9c" />

      {/* Floor & stepped risers (minimal/translucent in Mixed Reality passthrough so the real room surrounds the stage) */}
      {!isMR && (
        <mesh position={[0, -0.05, depth / 2 - 1]} receiveShadow>
          <boxGeometry args={[width + 1.4, 0.1, depth + 2.4]} />
          <meshStandardMaterial color="#131118" roughness={0.95} />
        </mesh>
      )}

      {Array.from({ length: grid.rows }, (_, r) => {
        const z = FIRST_ROW_Z + r * ROW_SPACING;
        const h = Math.max(0.18, r * ROW_RISE + 0.18);
        return (
          <group key={r}>
            <mesh position={[0, h / 2, z]}>
              <boxGeometry args={[width - 0.6, h, ROW_SPACING - 0.04]} />
              <meshStandardMaterial
                color={isArena ? '#181c2b' : '#1d1a24'}
                roughness={0.88}
                transparent={isMR}
                opacity={isMR ? 0.55 : 1}
              />
            </mesh>
            {/* Illuminated LED step lights along center & outer aisle edges */}
            <mesh position={[0, h + 0.01, z - ROW_SPACING * 0.46]}>
              <boxGeometry args={[0.56, 0.025, 0.05]} />
              <meshBasicMaterial color={isArena ? '#6cb2ff' : '#ffb347'} toneMapped={false} />
            </mesh>
            {[-1, 1].map((side) => (
              <mesh key={side} position={[side * (width / 2 - 0.55), h + 0.01, z - ROW_SPACING / 2 + 0.06]}>
                <boxGeometry args={[0.45, 0.02, 0.05]} />
                <meshBasicMaterial color={isArena ? '#6cb2ff' : '#ffb347'} toneMapped={false} />
              </mesh>
            ))}
          </group>
        );
      })}

      {/* Side walls with acoustic panels, warm sconces, back wall, ceiling & projector port (omitted in Mixed Reality passthrough) */}
      {!isMR && (
        <>
          {[-1, 1].map((side) => (
            <group key={side} position={[side * (width / 2), 0, 0]}>
              <mesh position={[0, 4.6, depth / 2 - 1]}>
                <boxGeometry args={[0.22, 9.6, depth + 2.4]} />
                <meshStandardMaterial color={isHall ? '#1a1417' : isArena ? '#101420' : '#120f17'} roughness={0.95} />
              </mesh>
              {Array.from({ length: Math.floor(depth / 2.6) }, (_, i) => (
                <group key={i} position={[-side * 0.14, 0, 1.6 + i * 2.6]}>
                  <mesh position={[0, 4.2, 0]}>
                    <boxGeometry args={[0.08, 5.2, 2.2]} />
                    <meshStandardMaterial
                      color={isArena ? (i % 2 ? '#182033' : '#1e273e') : i % 2 ? '#241d2e' : '#2b2236'}
                      roughness={1}
                    />
                  </mesh>
                  <mesh position={[-side * 0.05, 2.5, 0]}>
                    <boxGeometry args={[0.08, 0.44, 0.22]} />
                    <meshBasicMaterial color={isArena ? '#8ec5ff' : '#ffcf8a'} toneMapped={false} />
                  </mesh>
                </group>
              ))}
            </group>
          ))}
          <pointLight position={[-width / 2 + 0.7, 2.6, depth * 0.38]} intensity={1.7} distance={7} color={isArena ? '#6cb2ff' : '#ffb070'} />
          <pointLight position={[width / 2 - 0.7, 2.6, depth * 0.38]} intensity={1.7} distance={7} color={isArena ? '#6cb2ff' : '#ffb070'} />
          {/* Back wall, ceiling & luminous cinema projector booth port */}
          <mesh position={[0, 4.6, backZ + 1]}>
            <boxGeometry args={[width + 1.4, 9.6, 0.2]} />
            <meshStandardMaterial color="#0f0d14" roughness={0.95} />
          </mesh>
          <mesh position={[0, 9.3, depth / 2 - 1]}>
            <boxGeometry args={[width + 1.4, 0.2, depth + 2.4]} />
            <meshStandardMaterial color="#0b0a0f" roughness={0.95} />
          </mesh>
          {!isArena && (
            <mesh position={[0, 6.8, backZ + 0.85]}>
              <boxGeometry args={[0.52, 0.3, 0.1]} />
              <meshBasicMaterial color="#fff2dc" toneMapped={false} />
            </mesh>
          )}
        </>
      )}

      {/* Stage / Arena Rig / Cinema Proscenium with velvet curtains & animated feature screen */}
      {isArena ? (
        <group position={[0, 0.8, -0.8]}>
          {/* Concert arena stage deck */}
          <mesh>
            <boxGeometry args={[screenW + 0.4, 1.5, 3.8]} />
            <meshStandardMaterial color="#1f2336" roughness={0.72} />
          </mesh>
          {/* Neon stage edge */}
          <mesh position={[0, 0.78, 1.88]}>
            <boxGeometry args={[screenW, 0.06, 0.08]} />
            <meshBasicMaterial color="#6cb2ff" toneMapped={false} />
          </mesh>
          {/* Main concert LED backdrop */}
          <mesh position={[0, 3.4, -1.5]}>
            <planeGeometry args={[screenW * 0.92, screenH]} />
            <meshStandardMaterial map={screenTex ?? undefined} color="#ffffff" emissive="#3c73ba" emissiveIntensity={0.55} />
          </mesh>
          {/* Overhead lighting truss + luminous concert cans */}
          <mesh position={[0, 6.4, 0.6]}>
            <boxGeometry args={[screenW * 0.95, 0.22, 0.22]} />
            <meshStandardMaterial color="#343a4f" metalness={0.6} roughness={0.35} />
          </mesh>
          {[-4.2, -2.1, 0, 2.1, 4.2].map((lx) => (
            <mesh key={lx} position={[lx, 6.18, 0.6]}>
              <boxGeometry args={[0.38, 0.16, 0.24]} />
              <meshBasicMaterial color="#b2d8ff" toneMapped={false} />
            </mesh>
          ))}
          {/* Suspended arena scoreboard ring overhead */}
          <mesh position={[0, 7.6, 4.8]}>
            <boxGeometry args={[4.4, 1.25, 2.2]} />
            <meshStandardMaterial color="#182238" emissive="#2a558c" emissiveIntensity={0.55} roughness={0.4} />
          </mesh>
        </group>
      ) : isHall ? (
        <group position={[0, 0.7, -0.5]}>
          {/* Warm wood concert hall stage + golden footlights + velvet stage curtains */}
          <mesh>
            <boxGeometry args={[screenW, 1.35, 3.4]} />
            <meshStandardMaterial color="#34231d" roughness={0.74} />
          </mesh>
          <mesh position={[0, 0.7, 1.66]}>
            <boxGeometry args={[screenW - 0.5, 0.05, 0.06]} />
            <meshBasicMaterial color="#ffc266" toneMapped={false} />
          </mesh>
          <mesh position={[0, 3.1, -1.35]}>
            <planeGeometry args={[screenW * 0.88, screenH]} />
            <meshStandardMaterial map={screenTex ?? undefined} color="#ffffff" emissive="#8c582a" emissiveIntensity={0.45} />
          </mesh>
          <Curtain x={-screenW / 2 - 0.25} height={6.6} />
          <Curtain x={screenW / 2 + 0.25} height={6.6} />
        </group>
      ) : (
        <group position={[0, 3.25, -0.5]}>
          {/* Matte cinema proscenium frame + animated widescreen sunset feature + pleated red velvet curtains */}
          <mesh>
            <boxGeometry args={[screenW + 0.55, screenH + 0.55, 0.16]} />
            <meshStandardMaterial color="#06060a" roughness={0.95} />
          </mesh>
          <FilmScreen width={screenW} height={screenH} />
          <group position={[0, -3.25, 0.42]}>
            <Curtain x={-screenW / 2 - 0.45} height={7.4} depth={1.05} />
            <Curtain x={screenW / 2 + 0.45} height={7.4} depth={1.05} />
          </group>
        </group>
      )}

      {/* Upholstered auditorium seats with reclined backrests & armrests */}
      {seats.map((cell) => {
        const [x, y, z] = seatWorldPos(cell, grid.cols);
        const isSel = selected.has(cell.id);
        const isComp = compared.has(cell.id);
        const color = seatColor(cell, isSel, isComp);
        const canClick = cell.state === 'open';
        const emissive = isSel ? '#6cb2ff' : isComp ? '#146c3f' : '#000000';
        return (
          <group
            key={cell.id}
            position={[x, y, z]}
            onClick={(e) => {
              e.stopPropagation();
              if (canClick) onSelectSeat(cell.id);
            }}
          >
            <mesh position={[0, 0.24, -0.02]}>
              <boxGeometry args={[SEAT_W - 0.1, 0.16, SEAT_D - 0.06]} />
              <meshStandardMaterial
                color={color}
                emissive={emissive}
                emissiveIntensity={isSel ? 0.55 : isComp ? 0.35 : 0}
                roughness={0.7}
              />
            </mesh>
            <mesh position={[0, 0.6, SEAT_D * 0.38]} rotation={[-0.12, 0, 0]}>
              <boxGeometry args={[SEAT_W - 0.1, 0.66, 0.16]} />
              <meshStandardMaterial
                color={color}
                emissive={emissive}
                emissiveIntensity={isSel ? 0.5 : isComp ? 0.3 : 0}
                roughness={0.7}
              />
            </mesh>
            {[-1, 1].map((side) => (
              <mesh key={side} position={[side * (SEAT_W / 2 - 0.02), 0.36, 0.02]}>
                <boxGeometry args={[0.06, 0.1, SEAT_D - 0.04]} />
                <meshStandardMaterial color="#17151d" roughness={0.62} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

function SceneContent(props: Cinema3DViewerProps) {
  const xrMode = useXR((s) => s.mode);
  const inXR = xrMode != null;
  const isMR = xrMode === 'immersive-ar';
  return (
    <>
      {!isMR && <color attach="background" args={['#090a12']} />}
      <Auditorium
        grid={props.grid}
        selectedSeatIds={props.selectedSeatIds}
        compareSeatIds={props.compareSeatIds ?? []}
        isMR={isMR}
        onSelectSeat={props.onSelectSeat}
      />
      {inXR ? (
        <VRRig
          grid={props.grid}
          venueName={props.venueName}
          showTitle={props.showTitle}
          selectedSeatIds={props.selectedSeatIds}
          zoomedSeatId={props.zoomedSeatId}
          isMR={isMR}
          onPickBest={props.onPickBest}
          onExitZoom={props.onExitZoom}
        />
      ) : (
        <FlatCameraRig grid={props.grid} zoomedSeatId={props.zoomedSeatId} />
      )}
    </>
  );
}

function xrStatusLine(xr: XRSupportState, error: string | null): string {
  if (error) return `Could not start XR: ${error}`;
  if (xr.checking) return 'Checking VR / Mixed Reality headset…';
  if (xr.vr && xr.mr) return 'Quest VR + Mixed Reality passthrough ready.';
  if (xr.vr) return 'Headset ready for immersive VR at true scale.';
  if (xr.mr) return 'Mixed Reality passthrough ready.';
  return '3D first-person view · open on Meta Quest or XR glasses for VR / MR.';
}

/**
 * Lazy-loaded procedural 3D cinema / concert hall / arena viewer supporting:
 * - Desktop & mobile first-person seat-view inspection with Cupertino / One UI frosted translucent HUD
 * - Meta Quest & PC VR (`immersive-vr`) AND Mixed Reality passthrough (`immersive-ar`) via WebXR
 * - Instant A/B/C comparison across up to 3 pinned seats
 */
export default function Cinema3DViewer(props: Cinema3DViewerProps) {
  const xr = useXRSupport();
  const [xrError, setXrError] = useState<string | null>(null);
  const compareSeatIds = props.compareSeatIds ?? [];
  const hudHidden = Boolean(props.hudHidden);
  const isEmbedded = props.mode === 'embedded';

  const activeSeat = useMemo(() => {
    const id = props.zoomedSeatId ?? props.selectedSeatIds[0];
    return id ? props.grid.cells.find((c) => c.id === id) ?? null : null;
  }, [props.grid.cells, props.zoomedSeatId, props.selectedSeatIds]);

  const activeScore = useMemo(
    () => (activeSeat ? scoreSeatCell(activeSeat, props.grid.rows, props.grid.cols) : null),
    [activeSeat, props.grid.rows, props.grid.cols],
  );

  const estimateSource: SourceRef = useMemo(
    () => ({
      providerId: 'bucketseat_estimate',
      label: 'Estimate',
      fullName: 'BucketSeat 3D View & Sightline Estimate',
      supplied: ['procedural 3D venue view', 'seat sightline score', 'front-row check'],
      tier: 'derived',
      checkedAt: props.grid.source.checkedAt,
      fromCache: false,
      derivedFrom: [props.grid.source],
    }),
    [props.grid.source],
  );

  // Synchronous click handlers required by WebXR user-gesture policy on Meta Quest & Chrome.
  const handleEnterVR = () => {
    setXrError(null);
    cinemaXrStore.enterVR().catch((err: Error) => setXrError(err?.message || 'Could not start VR session'));
  };

  const handleEnterMR = () => {
    setXrError(null);
    cinemaXrStore.enterAR().catch((err: Error) => setXrError(err?.message || 'Could not start MR session'));
  };

  const isPinned = props.zoomedSeatId ? compareSeatIds.includes(props.zoomedSeatId) : false;

  return (
    <div
      className="cinema3d-frame"
      data-testid="cinema-3d-viewer"
      data-zoomed-seat={props.zoomedSeatId ?? ''}
      data-venue-template={props.grid.venueTemplate}
      data-hud-hidden={hudHidden ? 'true' : 'false'}
      style={{
        width: '100%',
        height: isEmbedded ? 340 : '100%',
        borderRadius: isEmbedded ? 16 : 0,
        overflow: 'hidden',
        background: '#090a12',
        position: 'relative',
        touchAction: 'none',
      }}
    >
      <Canvas
        dpr={[1, 1.5]}
        camera={{ fov: 54, near: 0.1, far: 140, position: [0, 9.5, FIRST_ROW_Z + props.grid.rows * ROW_SPACING + 4.8] }}
        gl={{ antialias: true, alpha: true }}
      >
        <XR store={cinemaXrStore}>
          <SceneContent {...props} />
        </XR>
      </Canvas>

      {/* Meta Horizon OS Spatial Heads-Up Display over the 3D viewport */}
      <div className="bs-hud-overlay">
        {hudHidden ? (
          <div className="bs-hud-row" style={{ justifyContent: 'flex-end' }}>
            <div className="bs-hud-pill-bar">
              <button
                type="button"
                className="bs-hud-btn"
                onClick={props.onToggleHudHidden}
                data-testid="toggle-hud-button"
              >
                <EyeIcon size={15} />
                Show HUD (H)
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Top HUD row: quiet Seat & Source attribution pill on left, XR readiness pill on right */}
            <div className="bs-hud-row">
              <div className="bs-hud-card" data-testid="hud-seat-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="bs-hud-title">
                    {props.zoomedSeatId ? `First-person · Seat ${props.zoomedSeatId}` : '3D Venue Overview'}
                  </span>
                  {activeScore && (
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 12,
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: 'rgba(126, 224, 166, 0.18)',
                        color: '#a3f2c4',
                      }}
                    >
                      {activeScore.score}/100
                    </span>
                  )}
                </div>
                <span className="bs-hud-sub">
                  {activeScore ? `${activeScore.reason} · ${props.venueName}` : `${props.showTitle} · ${props.venueName}`}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                  <SourcePill source={props.grid.source} showFreshness={false} />
                  <SourcePill source={estimateSource} showFreshness={false} />
                </div>
              </div>

              <span className="bs-hud-note" data-testid="vr-status-note">
                {xrStatusLine(xr, xrError)}
              </span>
            </div>

            {/* Bottom centered Meta Horizon OS floating control dock + window grab bar */}
            <div className="bs-horizon-dock-wrap">
              <div className="bs-horizon-dock" role="toolbar" aria-label="Spatial seat controls" data-testid="compare-bar">
                {props.zoomedSeatId && (
                  <button
                    type="button"
                    className="bs-hud-btn"
                    onClick={props.onExitZoom}
                    aria-label="Overview (Esc)"
                    data-testid="exit-zoom-button"
                  >
                    <OverviewGridIcon size={15} />
                    <span className="bs-hud-label-desktop">Overview (Esc)</span>
                  </button>
                )}

                {props.onToggleCompare && props.zoomedSeatId && (
                  <button
                    type="button"
                    className={`bs-hud-btn${isPinned ? ' bs-hud-btn-active' : ''}`}
                    disabled={!isPinned && compareSeatIds.length >= 3}
                    onClick={() => props.onToggleCompare?.(props.zoomedSeatId!)}
                    aria-label={isPinned ? `Unpin ${props.zoomedSeatId}` : `Pin ${props.zoomedSeatId} to compare`}
                    data-testid="pin-compare-seat"
                  >
                    <StarIcon size={14} filled={isPinned} />
                    <span>{isPinned ? props.zoomedSeatId : 'Pin'}</span>
                    <span className="bs-hud-label-desktop">
                      {isPinned ? 'pinned' : `${props.zoomedSeatId} (${compareSeatIds.length}/3)`}
                    </span>
                  </button>
                )}

                {props.onToggleCompare &&
                  compareSeatIds.map((seatId, idx) => (
                    <button
                      key={seatId}
                      type="button"
                      className={`bs-hud-btn${seatId === props.zoomedSeatId ? ' bs-hud-btn-active' : ''}`}
                      onClick={() => props.onSelectSeat(seatId)}
                      data-testid={`compare-seat-${seatId}`}
                    >
                      {String.fromCharCode(65 + idx)}: {seatId}
                    </button>
                  ))}

                <span className="bs-horizon-divider" aria-hidden="true" />

                {props.onToggleHudHidden && (
                  <button
                    type="button"
                    className="bs-hud-btn"
                    onClick={props.onToggleHudHidden}
                    aria-label="Hide HUD (H)"
                    data-testid="toggle-hud-button"
                  >
                    <EyeOffIcon size={15} />
                    <span className="bs-hud-label-desktop">Hide HUD (H)</span>
                  </button>
                )}

                <button
                  type="button"
                  className="bs-hud-btn bs-hud-btn-primary"
                  disabled={!xr.vr}
                  onClick={handleEnterVR}
                  data-testid="enter-vr-button"
                >
                  <VrHeadsetIcon size={16} />
                  Enter VR
                </button>

                <button
                  type="button"
                  className="bs-hud-btn bs-hud-btn-mr"
                  disabled={!xr.mr}
                  onClick={handleEnterMR}
                  data-testid="enter-mr-button"
                >
                  <MrPassthroughIcon size={15} />
                  Enter MR
                </button>
              </div>
              <div className="bs-horizon-grab-bar" aria-hidden="true" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
