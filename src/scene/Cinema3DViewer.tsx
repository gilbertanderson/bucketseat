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

  return (
    <group>
      <ambientLight intensity={isArena ? 0.48 : 0.44} />
      <directionalLight position={[0, 12, 9]} intensity={0.58} />
      <pointLight
        position={[0, 4.6, 1.8]}
        intensity={isArena ? 2.7 : 2.3}
        distance={30}
        color={isHall ? '#ffc266' : isArena ? '#80bfff' : '#7eb6ff'}
      />
      <pointLight position={[-width / 2 + 1.2, 4.4, depth * 0.45]} intensity={1.1} distance={18} color={isArena ? '#56b4e9' : '#e69f00'} />
      <pointLight position={[width / 2 - 1.2, 4.4, depth * 0.45]} intensity={1.1} distance={18} color={isArena ? '#56b4e9' : '#e69f00'} />

      {/* Floor & stepped risers (kept translucent/minimal in Mixed Reality passthrough so the real room shows through) */}
      {!isMR && (
        <mesh position={[0, -0.05, depth / 2 - 1]} receiveShadow>
          <boxGeometry args={[width + 1.4, 0.1, depth + 2.4]} />
          <meshStandardMaterial color="#111018" roughness={0.92} />
        </mesh>
      )}

      {Array.from({ length: grid.rows }, (_, r) => {
        const z = FIRST_ROW_Z + r * ROW_SPACING;
        const topY = r * ROW_RISE + 0.18;
        return (
          <group key={r}>
            <mesh position={[0, (r * ROW_RISE) / 2, z]}>
              <boxGeometry args={[width - 0.6, Math.max(0.18, topY), ROW_SPACING - 0.04]} />
              <meshStandardMaterial
                color={isArena ? '#181c2b' : '#1b1824'}
                roughness={0.85}
                transparent={isMR}
                opacity={isMR ? 0.55 : 1}
              />
            </mesh>
            {/* Illuminated aisle step strips */}
            <mesh position={[0, topY + 0.01, z - ROW_SPACING * 0.46]}>
              <boxGeometry args={[0.58, 0.03, 0.05]} />
              <meshStandardMaterial
                color={isArena ? '#6cb2ff' : '#e69f00'}
                emissive={isArena ? '#6cb2ff' : '#e69f00'}
                emissiveIntensity={0.85}
              />
            </mesh>
          </group>
        );
      })}

      {/* Side walls & architectural fixtures (omitted in Mixed Reality passthrough so your room surrounds the stage) */}
      {!isMR && (
        <>
          <mesh position={[-width / 2, 4.8, depth / 2 - 1]}>
            <boxGeometry args={[0.22, 10, depth + 2.4]} />
            <meshStandardMaterial color={isHall ? '#1c1518' : isArena ? '#101420' : '#12101a'} roughness={0.95} />
          </mesh>
          <mesh position={[width / 2, 4.8, depth / 2 - 1]}>
            <boxGeometry args={[0.22, 10, depth + 2.4]} />
            <meshStandardMaterial color={isHall ? '#1c1518' : isArena ? '#101420' : '#12101a'} roughness={0.95} />
          </mesh>
          {[0.22, 0.52, 0.82].map((frac) => {
            const sz = FIRST_ROW_Z + grid.rows * ROW_SPACING * frac;
            return (
              <group key={frac}>
                <mesh position={[-width / 2 + 0.17, 3.7, sz]}>
                  <boxGeometry args={[0.12, isHall ? 2.4 : 0.9, 0.18]} />
                  <meshStandardMaterial
                    color={isArena ? '#6cb2ff' : '#f5b841'}
                    emissive={isArena ? '#3a86e8' : '#e69f00'}
                    emissiveIntensity={0.85}
                  />
                </mesh>
                <mesh position={[width / 2 - 0.17, 3.7, sz]}>
                  <boxGeometry args={[0.12, isHall ? 2.4 : 0.9, 0.18]} />
                  <meshStandardMaterial
                    color={isArena ? '#6cb2ff' : '#f5b841'}
                    emissive={isArena ? '#3a86e8' : '#e69f00'}
                    emissiveIntensity={0.85}
                  />
                </mesh>
              </group>
            );
          })}
        </>
      )}

      {/* Stage / Arena Rig / Cinema Proscenium */}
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
            <meshStandardMaterial color="#6cb2ff" emissive="#6cb2ff" emissiveIntensity={1.1} />
          </mesh>
          {/* Main concert LED backdrop */}
          <mesh position={[0, 3.4, -1.5]}>
            <planeGeometry args={[screenW * 0.92, screenH]} />
            <meshStandardMaterial map={screenTex ?? undefined} color="#ffffff" emissive="#3c73ba" emissiveIntensity={0.5} />
          </mesh>
          {/* Overhead lighting truss + luminous concert cans */}
          <mesh position={[0, 6.4, 0.6]}>
            <boxGeometry args={[screenW * 0.95, 0.22, 0.22]} />
            <meshStandardMaterial color="#343a4f" metalness={0.6} roughness={0.35} />
          </mesh>
          {[-4.2, -2.1, 0, 2.1, 4.2].map((lx) => (
            <mesh key={lx} position={[lx, 6.18, 0.6]}>
              <boxGeometry args={[0.38, 0.16, 0.24]} />
              <meshStandardMaterial color="#a6d4ff" emissive="#6cb2ff" emissiveIntensity={1.2} />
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
          {/* Warm wood concert hall stage + golden footlights */}
          <mesh>
            <boxGeometry args={[screenW, 1.35, 3.4]} />
            <meshStandardMaterial color="#34231d" roughness={0.74} />
          </mesh>
          <mesh position={[0, 0.7, 1.66]}>
            <boxGeometry args={[screenW - 0.5, 0.05, 0.06]} />
            <meshStandardMaterial color="#ffc266" emissive="#e69f00" emissiveIntensity={1.0} />
          </mesh>
          {/* Proscenium arch & stage backdrop */}
          <mesh position={[0, 3.1, -1.35]}>
            <planeGeometry args={[screenW * 0.88, screenH]} />
            <meshStandardMaterial map={screenTex ?? undefined} color="#ffffff" emissive="#8c582a" emissiveIntensity={0.42} />
          </mesh>
          <mesh position={[-screenW / 2 - 0.18, 3.1, -0.8]}>
            <boxGeometry args={[0.42, 6.2, 1.2]} />
            <meshStandardMaterial color="#271b18" roughness={0.85} />
          </mesh>
          <mesh position={[screenW / 2 + 0.18, 3.1, -0.8]}>
            <boxGeometry args={[0.42, 6.2, 1.2]} />
            <meshStandardMaterial color="#271b18" roughness={0.85} />
          </mesh>
        </group>
      ) : (
        <group position={[0, 3.25, -0.5]}>
          {/* Matte cinema proscenium frame + projection screen */}
          <mesh>
            <boxGeometry args={[screenW + 0.7, screenH + 0.7, 0.18]} />
            <meshStandardMaterial color="#08070d" roughness={0.95} />
          </mesh>
          <mesh position={[0, 0, 0.11]}>
            <planeGeometry args={[screenW, screenH]} />
            <meshStandardMaterial
              map={screenTex ?? undefined}
              color="#ffffff"
              emissive="#4c84cc"
              emissiveIntensity={0.38}
              roughness={0.38}
            />
          </mesh>
        </group>
      )}

      {/* Interactive seat geometry */}
      {seats.map((cell) => {
        const [x, y, z] = seatWorldPos(cell, grid.cols);
        const isSel = selected.has(cell.id);
        const isComp = compared.has(cell.id);
        const color = seatColor(cell, isSel, isComp);
        const canClick = cell.state === 'open';
        return (
          <group
            key={cell.id}
            position={[x, y, z]}
            onClick={(e) => {
              e.stopPropagation();
              if (canClick) onSelectSeat(cell.id);
            }}
          >
            <mesh position={[0, 0.22, 0]}>
              <boxGeometry args={[SEAT_W, 0.18, SEAT_D]} />
              <meshStandardMaterial
                color={color}
                emissive={isSel ? '#6cb2ff' : isComp ? '#146c3f' : '#000000'}
                emissiveIntensity={isSel ? 0.55 : isComp ? 0.35 : 0}
                roughness={0.5}
              />
            </mesh>
            <mesh position={[0, 0.54, SEAT_D * 0.36]}>
              <boxGeometry args={[SEAT_W, 0.54, 0.14]} />
              <meshStandardMaterial
                color={color}
                emissive={isSel ? '#6cb2ff' : isComp ? '#146c3f' : '#000000'}
                emissiveIntensity={isSel ? 0.5 : isComp ? 0.3 : 0}
                roughness={0.55}
              />
            </mesh>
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
