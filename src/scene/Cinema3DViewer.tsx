import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { createXRStore, useXR, useXRInputSourceState, XR, XROrigin } from '@react-three/xr';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { computeCabinMetrics, isCabinTemplate, scoreSeatCell } from '../../shared/scoring';
import type { SeatCell, SeatMapGrid, SourceRef } from '../../shared/schema';
import {
  buildCinemaSeatGeometries,
  computeAuditoriumDimensions,
  computePresetOpticalMetrics,
  resolveAuditoriumPreset,
  seatWorldPosition,
  type AuditoriumPreset,
} from '../three/AuditoriumBuilder';
import {
  cabinSeatWorldPosition,
  computeCabinDimensions,
  resolveCabinPreset,
  type CabinPreset,
} from '../three/CabinBuilder';
import {
  CinemaFeatureScreen,
  ConcertArenaEnvironment,
  TheaterHallEnvironment,
} from '../three/VenueEnvironments';
import {
  CinematicPostProcessing,
  VenueEnvironmentMap,
  WallSconceAsset,
  type SconcePlacement,
} from '../three/AssetRendering';
import { buildFlutedCurtainGeometry } from '../three/geometryUtils';
import { createRimLitMaterial, tileTexture, usePbrTextures } from '../three/pbrAssets';
import {
  CubeScaleIcon,
  EyeIcon,
  EyeOffIcon,
  MrPassthroughIcon,
  OverviewGridIcon,
  SparkleUpIcon,
  StarIcon,
  UsersIcon,
  VrHeadsetIcon,
} from '../components/HorizonIcons';
import { SourcePill } from '../components/SourcePill';
import { AircraftCabinScene, TrainCabinScene } from './Cabin3DScene';
import { FONT } from './fonts';
import { SeatLookRig } from './SeatLookRig';
import { prefersDeviceMotionLook, requestSeatMotionPermission, seatLookGesture, seatMotionNeedsPrompt } from './seatLook';
import { Btn, GrabHandle, Label, PanelBg, Slider3D } from './ui3d';
import {
  buildPatronSilhouetteGeometry,
  clampHudPose,
  computeCrowdObstruction,
  computeHudDistanceScale,
  computeImmersionVisuals,
  findBetterSeatUpgrade,
  seatHash,
  type CrowdMode,
} from './xrSpatial';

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
  formatTags?: string[];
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

const DEFAULT_HUD_POSE: [number, number, number] = [-0.48, -0.34, -0.64];

function seatColor(cell: SeatCell, isSelected: boolean, isCompared: boolean): string {
  if (isSelected) return '#e1062c';
  if (isCompared) return '#34d399';
  if (cell.state !== 'open') return '#2c2938';
  if (cell.kind === 'wheelchair') return '#009E73';
  if (cell.kind === 'premium') return '#E69F00';
  return '#56B4E9';
}

function targetForTemplate(template: SeatMapGrid['venueTemplate']): THREE.Vector3 {
  if (template === 'arena') return new THREE.Vector3(0, 3.6, -1.6);
  if (template === 'hall') return new THREE.Vector3(0, 2.75, -0.8);
  return new THREE.Vector3(0, 3.15, -0.5);
}

function FlatCameraRig({
  grid,
  preset,
  cabinPreset,
  zoomedSeatId,
  dollhouseMode,
}: {
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  cabinPreset: CabinPreset;
  zoomedSeatId: string | null;
  dollhouseMode: boolean;
}) {
  const { camera } = useThree();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);
  const initializedRef = useRef(false);
  const reducedMotion = useMemo(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const isCabin = isCabinTemplate(grid.venueTemplate);
  const screenTarget = useMemo(() => targetForTemplate(grid.venueTemplate), [grid.venueTemplate]);

  const { overviewPos, overviewTarget, dollhousePos, dollhouseTarget } = useMemo(() => {
    if (isCabin) {
      const dims = computeCabinDimensions(grid, cabinPreset);
      const midZ = (dims.frontZ + dims.backZ) / 2;
      const isAircraft = grid.venueTemplate === 'aircraft';
      return {
        overviewPos: new THREE.Vector3(0, dims.height * 0.72, dims.backZ - 0.55),
        overviewTarget: new THREE.Vector3(0, 0.75, midZ - 1.5),
        dollhousePos: isAircraft
          ? new THREE.Vector3(dims.width * 2.1 + 8.6, dims.height * 2.7 + 5.6, dims.frontZ - 6.0)
          : new THREE.Vector3(dims.width * 1.85 + 6.4, dims.height * 2.1 + 3.6, dims.frontZ - 4.2),
        dollhouseTarget: isAircraft
          ? new THREE.Vector3(0, 0.7, midZ + 0.5)
          : new THREE.Vector3(0, 0.75, midZ),
      };
    }
    return {
      overviewPos: new THREE.Vector3(0, 6.4 + grid.rows * 0.46, preset.firstRowZ + grid.rows * preset.rowSpacing + 4.8),
      overviewTarget: new THREE.Vector3(0, 1.6 + grid.rows * 0.12, preset.firstRowZ + grid.rows * preset.rowSpacing * 0.35),
      dollhousePos: new THREE.Vector3(grid.cols * 0.42 + 4.2, 8.2 + grid.rows * 0.52, preset.firstRowZ + grid.rows * preset.rowSpacing + 3.6),
      dollhouseTarget: new THREE.Vector3(0, 2.1, preset.firstRowZ + grid.rows * preset.rowSpacing * 0.28),
    };
  }, [isCabin, grid, preset, cabinPreset]);

  // Portrait phones see a narrow slice of the room, so widen the lens there.
  const size = useThree((st) => st.size);
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = size.width < size.height ? 74 : isCabin ? 62 : 56;
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height, isCabin]);

  const seated = Boolean(zoomedSeatId) && !dollhouseMode;
  const seatedPose = useMemo(() => {
    if (!zoomedSeatId) return null;
    const cell = grid.cells.find((c) => c.id === zoomedSeatId);
    if (!cell) return null;
    if (isCabin) {
      const { eye, lookTarget } = cabinSeatWorldPosition(cell, grid, cabinPreset);
      return { eye, target: lookTarget };
    }
    const [x, y, z] = seatWorldPosition(cell, grid.cols, preset);
    return {
      eye: [x, y + preset.eyeOffsetY, z] as [number, number, number],
      target: [screenTarget.x, screenTarget.y, screenTarget.z] as [number, number, number],
    };
  }, [zoomedSeatId, grid, preset, cabinPreset, isCabin, screenTarget]);

  const goalPos = useRef(overviewPos.clone());
  const goalTarget = useRef(overviewTarget.clone());
  const activeTransition = useRef(false);

  useEffect(() => {
    if (seated) return;
    const snapImmediate = reducedMotion || !initializedRef.current;
    initializedRef.current = true;

    if (dollhouseMode) {
      goalPos.current.copy(dollhousePos);
      goalTarget.current.copy(dollhouseTarget);
    } else {
      goalPos.current.copy(overviewPos);
      goalTarget.current.copy(overviewTarget);
    }

    if (snapImmediate) {
      camera.position.copy(goalPos.current);
      camera.lookAt(goalTarget.current);
      controlsRef.current?.target.copy(goalTarget.current);
      controlsRef.current?.update();
      activeTransition.current = false;
    } else {
      activeTransition.current = true;
    }
  }, [seated, dollhouseMode, grid, camera, overviewPos, overviewTarget, dollhousePos, dollhouseTarget, reducedMotion]);

  useFrame((_, delta) => {
    if (seated || !activeTransition.current) return;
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

  if (seated && seatedPose) {
    return (
      <SeatLookRig
        eye={seatedPose.eye}
        target={seatedPose.target}
        resetKey={zoomedSeatId ?? ''}
        reducedMotion={reducedMotion}
      />
    );
  }

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={isCabin ? 2.5 : 4}
      maxDistance={36}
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
  useEffect(() => () => mat.dispose(), [mat]);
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

/** Floating Meta Quest / PC VR / Mixed Reality seat HUD with grab handle, thumbstick scale & immersion dial. */
function VRSeatHud({
  grid,
  preset,
  cabinPreset,
  venueName,
  showTitle,
  selectedSeatIds,
  zoomedSeatId,
  isMR,
  dollhouseMode,
  immersion,
  onImmersionChange,
  onToggleDollhouse,
  onPickBest,
  onExitZoom,
  onResetHud,
  onGrabStart,
  onGrabMove,
  onGrabEnd,
  hidden,
  onToggleHidden,
}: {
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  cabinPreset: CabinPreset;
  venueName: string;
  showTitle: string;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  isMR: boolean;
  dollhouseMode: boolean;
  immersion: number;
  onImmersionChange: (next: number) => void;
  onToggleDollhouse: () => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onResetHud: () => void;
  onGrabStart: (e: ThreeEvent<PointerEvent>) => void;
  onGrabMove: (e: ThreeEvent<PointerEvent>) => void;
  onGrabEnd: (e: ThreeEvent<PointerEvent>) => void;
  hidden: boolean;
  onToggleHidden: () => void;
}) {
  const isCabin = isCabinTemplate(grid.venueTemplate);
  const seat = zoomedSeatId ? grid.cells.find((c) => c.id === zoomedSeatId) ?? null : null;
  const scored = seat ? scoreSeatCell(seat, grid.rows, grid.cols) : null;
  const metrics = seat && !isCabin ? computePresetOpticalMetrics(seat, grid, preset) : null;
  const cabinMetrics = seat && isCabin ? computeCabinMetrics(seat, grid) : null;
  const exitXR = () => {
    void cinemaXrStore.getState().session?.end();
  };

  if (hidden) {
    return <Btn label="Show HUD (B/Y)" onClick={onToggleHidden} w={0.22} h={0.055} />;
  }

  const panelH = isMR && !dollhouseMode ? 0.56 : 0.5;
  return (
    <group>
      <PanelBg w={0.64} h={panelH} />
      <Label position={[-0.29, panelH / 2 - 0.032, 0.002]} size={0.022} font={FONT.strong} color="#ff5a70" maxWidth={0.58}>
        {showTitle}
      </Label>
      <Label position={[-0.29, panelH / 2 - 0.072, 0.002]} size={0.015} color="#a9a9a3" maxWidth={0.58}>
        {`${venueName} · ${isMR ? (dollhouseMode ? 'Tabletop MR 1:20' : 'Mixed Reality 1:1') : 'Immersive VR'}`}
      </Label>
      <Label position={[-0.29, panelH / 2 - 0.115, 0.002]} size={0.017} font={FONT.strong} maxWidth={0.58}>
        {seat
          ? `Seated: ${selectedSeatIds.join(', ')} · Score ${scored?.score ?? 0}/100`
          : 'Point & pull trigger on any open seat'}
      </Label>
      <Label position={[-0.29, panelH / 2 - 0.16, 0.002]} size={0.0138} color="#a3f2c4" maxWidth={0.58}>
        {cabinMetrics
          ? `${cabinMetrics.pitchInches}" pitch · ${cabinMetrics.windowAlignment} · ${cabinMetrics.viewNote}`
          : metrics
            ? `${metrics.screenFovDeg}° FOV · ${metrics.neckPitchDeg > 0 ? '+' : ''}${metrics.neckPitchDeg}° pitch · ${metrics.distanceFt} ft · ${metrics.thxBand}`
            : '1:20 Tabletop MR lets you inspect the whole space at miniature scale.'}
      </Label>
      <Label position={[-0.29, panelH / 2 - 0.205, 0.002]} size={0.013} color="#ececea" maxWidth={0.58}>
        {scored ? scored.reason : 'Selecting a seat teleports you directly to its 1:1 perspective.'}
      </Label>
      <Label position={[-0.29, panelH / 2 - 0.245, 0.002]} size={0.0125} color="#9ccbff" maxWidth={0.58}>
        {`Source: ${grid.source.fullName} · 3D view: BucketSeat estimate`}
      </Label>
      {isMR && !dollhouseMode && (
        <Slider3D
          label="Room Immersion"
          value={immersion}
          onChange={onImmersionChange}
          w={0.56}
          position={[0, panelH / 2 - 0.305, 0.002]}
        />
      )}
      <Btn label="Best seats" onClick={onPickBest} position={[-0.16, -panelH / 2 + 0.16, 0.002]} w={0.26} h={0.046} active />
      <Btn
        label={zoomedSeatId ? 'Overview' : 'Seated view'}
        onClick={() => (zoomedSeatId ? onExitZoom() : onPickBest())}
        position={[0.16, -panelH / 2 + 0.16, 0.002]}
        w={0.26}
        h={0.046}
      />
      <Btn
        label={dollhouseMode ? 'True-scale 1:1' : 'Tabletop 1:20'}
        onClick={onToggleDollhouse}
        position={[-0.16, -panelH / 2 + 0.105, 0.002]}
        w={0.26}
        h={0.046}
        active={dollhouseMode}
      />
      <Btn label="Hide HUD" onClick={onToggleHidden} position={[0.16, -panelH / 2 + 0.105, 0.002]} w={0.26} h={0.046} />
      <Btn label="Reset HUD" onClick={onResetHud} position={[-0.16, -panelH / 2 + 0.05, 0.002]} w={0.26} h={0.042} />
      <Btn label={isMR ? 'Exit MR' : 'Exit VR'} onClick={exitXR} position={[0.16, -panelH / 2 + 0.05, 0.002]} w={0.26} h={0.042} />
      <GrabHandle
        w={0.18}
        h={0.015}
        position={[0, -panelH / 2 - 0.02, 0.002]}
        onGrabStart={onGrabStart}
        onGrabMove={onGrabMove}
        onGrabEnd={onGrabEnd}
      />
    </group>
  );
}

/** Rotatable 1:20 Tabletop Mixed Reality rig. */
function TabletopMRRig({ children, dragGuard }: { children: React.ReactNode; dragGuard: { current: boolean } }) {
  const ref = useRef<THREE.Group>(null);
  const dragging = useRef(false);
  const startX = useRef(0);
  const startYaw = useRef(0);

  return (
    <group
      ref={ref}
      position={[0, 1.02, -0.78]}
      scale={0.06}
      onPointerDown={(e) => {
        dragging.current = true;
        dragGuard.current = false;
        startX.current = e.clientX;
        startYaw.current = ref.current?.rotation.y ?? 0;
      }}
      onPointerMove={(e) => {
        if (!dragging.current || !ref.current) return;
        const dx = e.clientX - startX.current;
        if (Math.abs(dx) > 4) dragGuard.current = true;
        ref.current.rotation.y = startYaw.current + dx * 0.008;
      }}
      onPointerUp={() => {
        dragging.current = false;
        setTimeout(() => {
          dragGuard.current = false;
        }, 0);
      }}
    >
      {children}
    </group>
  );
}

/** Manages <XROrigin> teleportation, grabbable HUD pose, thumbstick depth scale & MR room immersion. */
function VRRig({
  grid,
  preset,
  cabinPreset,
  venueName,
  showTitle,
  selectedSeatIds,
  zoomedSeatId,
  isMR,
  dollhouseMode,
  immersion,
  onImmersionChange,
  onToggleDollhouse,
  onPickBest,
  onExitZoom,
}: {
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  cabinPreset: CabinPreset;
  venueName: string;
  showTitle: string;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  isMR: boolean;
  dollhouseMode: boolean;
  immersion: number;
  onImmersionChange: (next: number) => void;
  onToggleDollhouse: () => void;
  onPickBest: () => void;
  onExitZoom: () => void;
}) {
  const gl = useThree((s) => s.gl);
  const left = useXRInputSourceState('controller', 'left');
  const right = useXRInputSourceState('controller', 'right');
  const wasPressed = useRef(false);
  const [hidden, setHidden] = useState(false);
  const [hudPose, setHudPose] = useState<[number, number, number]>(DEFAULT_HUD_POSE);
  const [hudScale, setHudScale] = useState(1);
  const originRef = useRef<THREE.Group>(null);
  const grabStartRef = useRef<{ point: THREE.Vector3; pose: THREE.Vector3 } | null>(null);
  const localScratch = useMemo(() => new THREE.Vector3(), []);

  const isCabin = isCabinTemplate(grid.venueTemplate);
  const wantKey = dollhouseMode ? 'dollhouse' : zoomedSeatId ?? 'overview';
  const [shown, setShown] = useState<{ key: string; seatId: string | null; dollhouse: boolean; head: number }>({
    key: wantKey,
    seatId: zoomedSeatId,
    dollhouse: dollhouseMode,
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

    // Thumbstick Y on right controller gently pushes/pulls floating HUD depth with angular text scale
    const rPad = right?.gamepad as Record<string, { yAxis?: number }> | undefined;
    const stickY = rPad?.['xr-standard-thumbstick']?.yAxis ?? 0;
    if (Math.abs(stickY) > 0.25) {
      const dist = Math.hypot(hudPose[0], hudPose[1], hudPose[2]) || 0.72;
      const next = computeHudDistanceScale(dist - stickY * dt * 0.7);
      const factor = next.distanceM / dist;
      const clamped = clampHudPose({ x: hudPose[0] * factor, y: hudPose[1] * factor, z: hudPose[2] * factor });
      setHudPose(clamped);
      setHudScale(next.scale);
    }

    if (shown.key !== wantKey) {
      fade.current = Math.min(1, fade.current + dt * 5);
      if (fade.current >= 1) {
        const head = gl.xr.getCamera().position.y || 1.55;
        setShown({ key: wantKey, seatId: zoomedSeatId, dollhouse: dollhouseMode, head });
      }
    } else {
      fade.current = Math.max(0, fade.current - dt * 4);
    }
  });

  const cell = !shown.dollhouse && shown.seatId ? grid.cells.find((c) => c.id === shown.seatId) ?? null : null;
  const originPos: [number, number, number] = useMemo(() => {
    if (shown.dollhouse && isMR) return [0, 0, 0];
    if (isCabin) {
      const dims = computeCabinDimensions(grid, cabinPreset);
      if (shown.dollhouse) return [dims.width + 2.4, 3.2, (dims.frontZ + dims.backZ) / 2 + 2.2];
      if (cell) {
        const { eye } = cabinSeatWorldPosition(cell, grid, cabinPreset);
        return [eye[0], eye[1] - shown.head, eye[2]];
      }
      return [0, 0.2, dims.backZ - 0.6];
    }
    if (shown.dollhouse) {
      return [grid.cols * 0.35 + 3.6, Math.max(4.5, grid.rows * 0.45 + 3.2), preset.firstRowZ + grid.rows * preset.rowSpacing + 2.8];
    }
    if (cell) {
      const [x, y, z] = seatWorldPosition(cell, grid.cols, preset);
      return [x, y + preset.eyeOffsetY - shown.head, z];
    }
    return [0, Math.max(1.2, grid.rows * preset.rowRise + 0.6), preset.firstRowZ + grid.rows * preset.rowSpacing + 2.2];
  }, [shown, isMR, isCabin, grid, cabinPreset, cell, preset]);

  const originYaw = useMemo(() => {
    if (shown.dollhouse && isMR) return 0;
    if (cell && isCabin) return cabinSeatWorldPosition(cell, grid, cabinPreset).facingYaw;
    if (cell) {
      const [x, , z] = seatWorldPosition(cell, grid.cols, preset);
      return Math.atan2(x, z + 0.5);
    }
    return 0;
  }, [shown.dollhouse, isMR, cell, isCabin, grid, cabinPreset, preset]);

  const handleGrabStart = (e: ThreeEvent<PointerEvent>) => {
    if (!originRef.current) return;
    localScratch.copy(e.point);
    originRef.current.worldToLocal(localScratch);
    grabStartRef.current = {
      point: localScratch.clone(),
      pose: new THREE.Vector3(hudPose[0], hudPose[1], hudPose[2]),
    };
  };

  const handleGrabMove = (e: ThreeEvent<PointerEvent>) => {
    if (!grabStartRef.current || !originRef.current) return;
    localScratch.copy(e.point);
    originRef.current.worldToLocal(localScratch);
    const delta = localScratch.clone().sub(grabStartRef.current.point);
    const nextRaw = grabStartRef.current.pose.clone().add(delta);
    const clamped = clampHudPose({ x: nextRaw.x, y: nextRaw.y - shown.head, z: nextRaw.z });
    setHudPose(clamped);
    const d = Math.hypot(clamped[0], clamped[1], clamped[2]);
    setHudScale(computeHudDistanceScale(d).scale);
  };

  const handleGrabEnd = () => {
    grabStartRef.current = null;
  };

  return (
    <XROrigin ref={originRef} position={originPos} rotation-y={originYaw}>
      <group
        position={[hudPose[0], Math.max(0.9, shown.head + hudPose[1]), hudPose[2]]}
        rotation-y={0.45}
        rotation-x={-0.14}
        scale={hudScale}
      >
        <VRSeatHud
          grid={grid}
          preset={preset}
          cabinPreset={cabinPreset}
          venueName={venueName}
          showTitle={showTitle}
          selectedSeatIds={selectedSeatIds}
          zoomedSeatId={zoomedSeatId}
          isMR={isMR}
          dollhouseMode={dollhouseMode}
          immersion={immersion}
          onImmersionChange={onImmersionChange}
          onToggleDollhouse={onToggleDollhouse}
          onPickBest={onPickBest}
          onExitZoom={onExitZoom}
          onResetHud={() => {
            setHudPose(DEFAULT_HUD_POSE);
            setHudScale(1);
          }}
          onGrabStart={handleGrabStart}
          onGrabMove={handleGrabMove}
          onGrabEnd={handleGrabEnd}
          hidden={hidden}
          onToggleHidden={() => setHidden((h) => !h)}
        />
      </group>
      <VRFader fade={fade} />
    </XROrigin>
  );
}

/** Volumetric cinema projector light cone from booth port to widescreen proscenium (never blocks raycasts). */
function ProjectorBeam({ backZ, screenW, opacityScale = 1 }: { backZ: number; screenW: number; opacityScale?: number }) {
  const reducedMotion = useMemo(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const { position, quaternion, length } = useMemo(() => {
    const start = new THREE.Vector3(0, 6.8, backZ + 0.8);
    const end = new THREE.Vector3(0, 3.25, -0.35);
    const dir = end.clone().sub(start);
    const len = dir.length();
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return { position: [mid.x, mid.y, mid.z] as [number, number, number], quaternion: quat, length: len };
  }, [backZ]);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uOpacity: { value: opacityScale } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          precision highp float;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          uniform float uTime;
          uniform float uOpacity;
          void main() {
            float fresnel = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.45);
            float entryFade = smoothstep(0.0, 0.08, vUv.y);
            float exitFade = smoothstep(1.0, 0.88, vUv.y);
            float axial = mix(0.95, 0.2, vUv.y) * entryFade * exitFade;
            float motes = 0.86 + 0.14 * sin(vUv.y * 22.0 - uTime * 0.75 + vUv.x * 12.566);
            vec3 tint = mix(vec3(1.0, 0.9, 0.72), vec3(1.0, 0.68, 0.42), vUv.y);
            float alpha = fresnel * axial * motes * 0.24 * uOpacity;
            gl_FragColor = vec4(tint, alpha);
          }
        `,
      }),
    [],
  );

  useEffect(() => {
    mat.uniforms.uOpacity.value = opacityScale;
  }, [mat, opacityScale]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame((_, dt) => {
    if (!reducedMotion) mat.uniforms.uTime.value += dt;
  });

  if (opacityScale <= 0.02) return null;

  return (
    <mesh position={position} quaternion={quaternion} scale={[1.24, 1, 0.62]} material={mat} raycast={() => null} renderOrder={4}>
      <cylinderGeometry args={[screenW * 0.48, 0.22, length, 28, 1, true]} />
    </mesh>
  );
}

/** 2-draw-call InstancedMesh cinema/venue seats (upholstery + curved headrest + rounded armrests). */
function InstancedCinemaSeats({
  seats,
  grid,
  preset,
  selected,
  compared,
  hoverSeatId,
  dragGuard,
  onSelectSeat,
  onHoverSeat,
}: {
  seats: SeatCell[];
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  selected: Set<string>;
  compared: Set<string>;
  hoverSeatId: string | null;
  dragGuard: { current: boolean };
  onSelectSeat: (seatId: string) => void;
  onHoverSeat: (seatId: string | null) => void;
}) {
  const upRef = useRef<THREE.InstancedMesh>(null);
  const armRef = useRef<THREE.InstancedMesh>(null);
  const geos = useMemo(() => buildCinemaSeatGeometries(preset), [preset]);
  const pbr = usePbrTextures();

  useEffect(
    () => () => {
      geos.upholstery.dispose();
      geos.armrests.dispose();
    },
    [geos],
  );

  useEffect(() => {
    const up = upRef.current;
    const arm = armRef.current;
    if (!up || !arm) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    seats.forEach((cell, i) => {
      const [x, y, z] = seatWorldPosition(cell, grid.cols, preset);
      const isSel = selected.has(cell.id);
      const isComp = compared.has(cell.id);
      const isHov = hoverSeatId === cell.id && cell.state === 'open';
      dummy.position.set(x, y + (isHov ? 0.04 : 0), z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      up.setMatrixAt(i, dummy.matrix);
      arm.setMatrixAt(i, dummy.matrix);
      up.setColorAt(i, color.set(isHov ? '#ff7b8e' : seatColor(cell, isSel, isComp)));
    });

    up.instanceMatrix.needsUpdate = true;
    arm.instanceMatrix.needsUpdate = true;
    if (up.instanceColor) up.instanceColor.needsUpdate = true;
    up.computeBoundingSphere();
    arm.computeBoundingSphere();
  }, [seats, grid.cols, preset, selected, compared, hoverSeatId]);

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (seatLookGesture.dragged || dragGuard.current) return;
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
      if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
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
        onPointerOut={() => {
          onHoverSeat(null);
          if (typeof document !== 'undefined') document.body.style.cursor = '';
        }}
      >
        <meshStandardMaterial
          color="#ffffff"
          roughness={0.78}
          metalness={0.04}
          normalMap={pbr?.fabricNor}
          normalScale={new THREE.Vector2(0.36, 0.36)}
          roughnessMap={pbr?.fabricArm}
        />
      </instancedMesh>
      <instancedMesh ref={armRef} args={[geos.armrests, undefined, seats.length]} receiveShadow raycast={() => null}>
        <meshStandardMaterial
          color="#1b1824"
          roughness={0.42}
          metalness={0.28}
          normalMap={pbr?.metalNor}
          normalScale={new THREE.Vector2(0.16, 0.16)}
        />
      </instancedMesh>
    </group>
  );
}

/** Instanced seated crowd + 6'4" tall/standing patron directly ahead when `crowdMode === 'tall_ahead'`. */
function InstancedCrowd({
  seats,
  grid,
  preset,
  zoomedSeatId,
  crowdMode,
}: {
  seats: SeatCell[];
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  zoomedSeatId: string | null;
  crowdMode: CrowdMode;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => buildPatronSilhouetteGeometry(), []);
  const rimMat = useMemo(
    () =>
      createRimLitMaterial({
        color: '#ffffff',
        rimColor: grid.venueTemplate === 'arena' ? '#ff9d56' : '#ffd294',
        rimIntensity: grid.venueTemplate === 'arena' ? 0.34 : 0.36,
        rimPower: grid.venueTemplate === 'arena' ? 3.3 : 2.9,
        roughness: 0.86,
      }),
    [grid.venueTemplate],
  );
  useEffect(() => () => {
    geo.dispose();
    rimMat.dispose();
  }, [geo, rimMat]);

  const patrons = useMemo(() => {
    if (crowdMode === 'off') return [];
    const active = zoomedSeatId ? grid.cells.find((c) => c.id === zoomedSeatId) ?? null : null;
    const out: Array<{ x: number; y: number; z: number; scaleY: number; color: string }> = [];
    const tones =
      grid.venueTemplate === 'arena'
        ? ['#14101d', '#1c1122', '#12131f', '#1f1219']
        : ['#232433', '#2e2236', '#1f2836', '#33242b'];
    for (const c of seats) {
      if (active && c.id === active.id) continue;
      const isFront = active && c.rowIndex === active.rowIndex - 1 && c.colIndex === active.colIndex;
      if (crowdMode === 'crowd' && isFront) continue; // Keep clear runway framing unless testing 6'4" tall_ahead
      const shouldSit = c.state !== 'open' || (crowdMode === 'tall_ahead' && isFront);
      if (!shouldSit) continue;
      const [x, y, z] = seatWorldPosition(c, grid.cols, preset);
      const h = seatHash(c.rowIndex, c.colIndex);
      const standing = isFront && crowdMode === 'tall_ahead' && (grid.venueTemplate === 'arena' || grid.venueTemplate === 'hall');
      const scaleY = isFront && crowdMode === 'tall_ahead' ? (standing ? 1.52 : 1.24) : 0.88 + h * 0.12;
      out.push({ x, y, z, scaleY, color: isFront && crowdMode === 'tall_ahead' ? '#e1062c' : tones[Math.floor(h * tones.length) % tones.length] });
    }
    return out;
  }, [seats, grid, preset, zoomedSeatId, crowdMode]);

  useEffect(() => {
    if (!ref.current || patrons.length === 0) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    patrons.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, p.scaleY, 1);
      dummy.updateMatrix();
      ref.current!.setMatrixAt(i, dummy.matrix);
      ref.current!.setColorAt(i, color.set(p.color));
    });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
    ref.current.computeBoundingSphere();
  }, [patrons]);

  if (patrons.length === 0) return null;

  return <instancedMesh ref={ref} args={[geo, rimMat, patrons.length]} raycast={() => null} />;
}

function Auditorium({
  grid,
  preset,
  selectedSeatIds,
  compareSeatIds,
  hoverSeatId,
  zoomedSeatId,
  isMR,
  dollhouseMode,
  immersion,
  crowdMode,
  dragGuard,
  onSelectSeat,
  onHoverSeat,
}: {
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  selectedSeatIds: string[];
  compareSeatIds: string[];
  hoverSeatId: string | null;
  zoomedSeatId: string | null;
  isMR: boolean;
  dollhouseMode: boolean;
  immersion: number;
  crowdMode: CrowdMode;
  dragGuard: { current: boolean };
  onSelectSeat: (seatId: string) => void;
  onHoverSeat: (seatId: string | null) => void;
}) {
  const selected = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const compared = useMemo(() => new Set(compareSeatIds), [compareSeatIds]);
  const { width, depth, screenW, screenH } = useMemo(
    () => computeAuditoriumDimensions(grid, preset),
    [grid, preset],
  );
  const template = grid.venueTemplate;
  const isArena = template === 'arena';
  const isHall = template === 'hall';
  const vis = computeImmersionVisuals(immersion, isMR, dollhouseMode);

  const screenTex = useMemo(() => {
    if (typeof document === 'undefined' || isArena) return null;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const g = ctx.createRadialGradient(256, 120, 24, 256, 128, 300);
    g.addColorStop(0, '#8d5628');
    g.addColorStop(0.5, '#3b201b');
    g.addColorStop(1, '#0d0a12');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = 'rgba(255, 240, 210, 0.55)';
    ctx.font = '600 18px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(grid.screenLabel, 256, 134);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [grid.screenLabel, isArena]);

  useEffect(() => () => screenTex?.dispose(), [screenTex]);

  const seats = useMemo(() => grid.cells.filter((c) => c.state !== 'aisle'), [grid.cells]);
  const backZ = depth - 1;
  const screenTarget = useMemo(() => new THREE.Object3D(), []);
  const screenBounceColor = isArena ? '#ff8b66' : isHall ? '#ffc273' : '#ff9d5c';
  const pbr = usePbrTextures();

  const carpetDiff = useMemo(() => tileTexture(pbr?.carpetDiff, 6, 8), [pbr?.carpetDiff]);
  const carpetNor = useMemo(() => tileTexture(pbr?.carpetNor, 6, 8), [pbr?.carpetNor]);
  const carpetRough = useMemo(() => tileTexture(pbr?.carpetRough, 6, 8), [pbr?.carpetRough]);
  const velvetCurtainGeo = useMemo(() => buildFlutedCurtainGeometry(1.12, screenH + 1.35, 0.2, 6), [screenH]);
  const acousticPleatGeo = useMemo(() => buildFlutedCurtainGeometry(2.15, 5.4, 0.14, 10), []);

  useEffect(() => () => {
    carpetDiff?.dispose();
    carpetNor?.dispose();
    carpetRough?.dispose();
    velvetCurtainGeo.dispose();
    acousticPleatGeo.dispose();
  }, [carpetDiff, carpetNor, carpetRough, velvetCurtainGeo, acousticPleatGeo]);

  const cinemaSideX = Math.max(screenW * 0.5 + 1.25, width * 0.47);
  const cinemaSconces = useMemo<SconcePlacement[]>(() => {
    const out: SconcePlacement[] = [];
    const n = Math.min(3, Math.max(2, Math.floor(depth / 4.2)));
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < n; i++) {
        out.push({
          pos: [side * (cinemaSideX - 0.18), 2.55, 1.9 + i * 3.6],
          rotY: side === -1 ? Math.PI / 2 : -Math.PI / 2,
          scale: 1.45,
        });
      }
    }
    return out;
  }, [cinemaSideX, depth]);

  return (
    <group>
      {!isMR && <fog attach="fog" args={[isArena ? '#100a19' : '#0b0a12', dollhouseMode ? 36 : 28, dollhouseMode ? 80 : 68]} />}
      <ambientLight intensity={(dollhouseMode ? 0.45 : isArena ? 0.24 : 0.26) * vis.ambientScale} />
      <hemisphereLight args={[isArena ? '#542c5c' : '#3a3552', '#0b0b12', (dollhouseMode ? 0.52 : 0.36) * vis.ambientScale]} />
      <directionalLight
        position={[0, 12, 9]}
        intensity={dollhouseMode ? 0.68 : 0.44}
        castShadow
        shadow-mapSize={[512, 512]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.025}
      />

      {/* Warm screen/stage bounce thrown back across seating rows */}
      <primitive object={screenTarget} position={[0, 0.5, depth * 0.6]} />
      <spotLight
        position={[0, 3.6, 0.7]}
        target={screenTarget}
        angle={1.08}
        penumbra={0.9}
        intensity={isArena ? 18 : 52}
        distance={depth + 12}
        color={screenBounceColor}
        decay={1.6}
      />

      {/* MR Room Immersion dark enclosure dome when sliding toward VR in a single AR session */}
      {isMR && !dollhouseMode && vis.backdropOpacity > 0.01 && (
        <mesh>
          <sphereGeometry args={[32, 24, 16]} />
          <meshBasicMaterial color="#090a12" side={THREE.BackSide} transparent opacity={vis.backdropOpacity} depthWrite={false} />
        </mesh>
      )}

      {/* Floor & stepped risers with CC0 ribbed theater carpet */}
      {(!isMR || dollhouseMode || vis.showShell) && (
        <mesh position={[0, -0.05, depth / 2 - 1]} receiveShadow>
          <boxGeometry args={[width + 1.4, 0.1, depth + 2.4]} />
          <meshStandardMaterial
            color={dollhouseMode ? '#1b2030' : '#1b1d28'}
            map={carpetDiff}
            normalMap={carpetNor}
            normalScale={new THREE.Vector2(0.42, 0.42)}
            roughnessMap={carpetRough}
            roughness={0.92}
            transparent={isMR && !dollhouseMode}
            opacity={vis.riserOpacity}
          />
        </mesh>
      )}

      {/* 1:20 Dollhouse plinth edge */}
      {dollhouseMode && (
        <group position={[0, 0.02, depth / 2 - 1]}>
          <mesh position={[0, 0, -(depth + 2.4) / 2]}>
            <boxGeometry args={[width + 1.46, 0.05, 0.06]} />
            <meshBasicMaterial color="#ff5a70" toneMapped={false} />
          </mesh>
          <mesh position={[0, 0, (depth + 2.4) / 2]}>
            <boxGeometry args={[width + 1.46, 0.05, 0.06]} />
            <meshBasicMaterial color="#ff5a70" toneMapped={false} />
          </mesh>
          <mesh position={[-(width + 1.4) / 2, 0, 0]}>
            <boxGeometry args={[0.06, 0.05, depth + 2.46]} />
            <meshBasicMaterial color="#ff5a70" toneMapped={false} />
          </mesh>
          <mesh position={[(width + 1.4) / 2, 0, 0]}>
            <boxGeometry args={[0.06, 0.05, depth + 2.46]} />
            <meshBasicMaterial color="#ff5a70" toneMapped={false} />
          </mesh>
        </group>
      )}

      {Array.from({ length: grid.rows }, (_, r) => {
        const z = preset.firstRowZ + r * preset.rowSpacing;
        const h = Math.max(0.18, r * preset.rowRise + 0.18);
        return (
          <group key={r}>
            <mesh position={[0, h / 2, z]} receiveShadow>
              <boxGeometry args={[width - 0.6, h, preset.rowSpacing - 0.04]} />
              <meshStandardMaterial
                color={isArena ? '#181424' : '#211f2b'}
                map={carpetDiff}
                normalMap={carpetNor}
                normalScale={new THREE.Vector2(0.32, 0.32)}
                roughness={0.88}
                transparent={isMR && !dollhouseMode}
                opacity={vis.riserOpacity}
              />
            </mesh>
            {/* Illuminated LED step lights along aisles */}
            <mesh position={[0, h + 0.01, z - preset.rowSpacing * 0.46]}>
              <boxGeometry args={[0.56, 0.025, 0.05]} />
              <meshBasicMaterial color={isArena ? '#ff84a8' : '#ffb347'} toneMapped={false} />
            </mesh>
            {[-1, 1].map((side) => (
              <mesh key={side} position={[side * (width / 2 - 0.55), h + 0.01, z - preset.rowSpacing / 2 + 0.06]}>
                <boxGeometry args={[0.45, 0.02, 0.05]} />
                <meshBasicMaterial color={isArena ? '#ff84a8' : '#ffb347'} toneMapped={false} />
              </mesh>
            ))}
          </group>
        );
      })}

      {isArena ? (
        <ConcertArenaEnvironment
          width={width}
          depth={depth}
          screenW={screenW}
          screenH={screenH}
          firstRowZ={preset.firstRowZ}
          isMR={isMR}
          dollhouseMode={dollhouseMode}
          immersion={vis}
          crowdMode={crowdMode}
        />
      ) : isHall ? (
        <TheaterHallEnvironment
          width={width}
          depth={depth}
          screenW={screenW}
          screenH={screenH}
          screenTex={screenTex}
          isMR={isMR}
          dollhouseMode={dollhouseMode}
          immersion={vis}
        />
      ) : (
        <>
          <ProjectorBeam backZ={backZ} screenW={screenW} opacityScale={vis.beamOpacity} />
          {/* Pleated acoustic cinema walls, CC0 glTF sconces, angled surround speakers & Dolby coves */}
          {((!isMR && !dollhouseMode) || (isMR && vis.showShell)) && (
            <group>
              {[-1, 1].map((side) => (
                <group key={side} position={[side * cinemaSideX, 0, 0]}>
                  <mesh position={[0, 4.6, depth / 2 - 1]} rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]}>
                    <planeGeometry args={[depth + 2.4, 9.6]} />
                    <meshStandardMaterial color="#15121d" roughness={0.95} transparent={isMR} opacity={vis.shellOpacity} />
                  </mesh>
                  {/* Pleated acoustic side drapery panels (matched to Berlin Filmtheater reference) */}
                  {Array.from({ length: Math.floor(depth / 2.4) }, (_, i) => (
                    <mesh
                      key={i}
                      geometry={acousticPleatGeo}
                      position={[-side * 0.14, 4.2, 1.5 + i * 2.4]}
                      rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]}
                    >
                      <meshStandardMaterial
                        color={i % 2 ? '#2e4f5c' : '#38606f'}
                        emissive="#111d24"
                        emissiveIntensity={0.22}
                        roughness={0.9}
                        normalMap={pbr?.fabricNor}
                        normalScale={new THREE.Vector2(0.32, 0.32)}
                      />
                    </mesh>
                  ))}
                  {/* Angled Dolby Atmos surround speaker cabinets mounted high along both walls */}
                  {Array.from({ length: Math.max(2, Math.floor(depth / 3.4)) }, (_, i) => (
                    <group key={`spk-${i}`} position={[-side * 0.36, 4.15, 2.8 + i * 3.4]} rotation={[0, 0, side * 0.24]}>
                      <mesh>
                        <boxGeometry args={[0.38, 0.56, 0.44]} />
                        <meshStandardMaterial color="#18171f" roughness={0.58} metalness={0.28} />
                      </mesh>
                      <mesh position={[-side * 0.195, 0, 0]}>
                        <boxGeometry args={[0.02, 0.46, 0.36]} />
                        <meshStandardMaterial color="#2c2b36" roughness={0.85} />
                      </mesh>
                    </group>
                  ))}
                  {/* Subtle ceiling light cove accent */}
                  <mesh position={[-side * 0.35, 6.15, depth / 2 - 1]}>
                    <boxGeometry args={[0.12, 0.06, depth]} />
                    <meshBasicMaterial color={preset.accentColor} toneMapped={false} />
                  </mesh>
                </group>
              ))}
              {/* Self-hosted CC0 Poly Haven glTF wall sconces casting warm wall wash */}
              {!isMR && <WallSconceAsset positions={cinemaSconces} />}
              <mesh position={[0, 4.6, backZ + 1]} rotation={[0, Math.PI, 0]}>
                <planeGeometry args={[width + 1.4, 9.6]} />
                <meshStandardMaterial color="#0f0d14" roughness={0.95} transparent={isMR} opacity={vis.shellOpacity} />
              </mesh>
              <mesh position={[0, 9.3, depth / 2 - 1]} rotation={[Math.PI / 2, 0, 0]}>
                <planeGeometry args={[width + 1.4, depth + 2.4]} />
                <meshStandardMaterial color="#0b0a0f" roughness={0.95} transparent={isMR} opacity={vis.shellOpacity} />
              </mesh>
              {/* Projection booth port */}
              <mesh position={[0, 6.8, backZ + 0.85]}>
                <boxGeometry args={[0.52, 0.3, 0.1]} />
                <meshBasicMaterial color="#fff2dc" toneMapped={false} />
              </mesh>
            </group>
          )}
          {/* Velvet-framed HDR widescreen cinema presentation with fluted curtains & wainscot apron */}
          <group position={[0, preset.screenY, preset.screenZ]}>
            <mesh position={[0, 0, -0.06]}>
              <boxGeometry args={[screenW + 0.44, screenH + 0.44, 0.1]} />
              <meshStandardMaterial color="#0a090d" roughness={0.7} />
            </mesh>
            <CinemaFeatureScreen width={screenW} height={screenH} position={[0, 0, 0.04]} screenLabel={grid.screenLabel} />
            {/* Acoustic dark wood wainscot apron beneath screen */}
            <mesh position={[0, -(screenH / 2 + 0.56), 0.1]}>
              <boxGeometry args={[screenW + 2.2, 0.9, 0.24]} />
              <meshStandardMaterial
                color="#332626"
                map={pbr?.walnutDiff}
                normalMap={pbr?.walnutNor}
                roughness={0.78}
              />
            </mesh>
            {/* Fluted crimson velvet proscenium drapery */}
            {[-1, 1].map((side) => (
              <mesh key={side} geometry={velvetCurtainGeo} position={[side * (screenW / 2 + 0.65), 0, 0.22]}>
                <meshStandardMaterial
                  color="#641222"
                  roughness={0.92}
                  normalMap={pbr?.fabricNor}
                  normalScale={new THREE.Vector2(0.4, 0.4)}
                />
              </mesh>
            ))}
          </group>
        </>
      )}

      <InstancedCinemaSeats
        seats={seats}
        grid={grid}
        preset={preset}
        selected={selected}
        compared={compared}
        hoverSeatId={hoverSeatId}
        dragGuard={dragGuard}
        onSelectSeat={onSelectSeat}
        onHoverSeat={onHoverSeat}
      />
      <InstancedCrowd
        seats={seats}
        grid={grid}
        preset={preset}
        zoomedSeatId={zoomedSeatId}
        crowdMode={crowdMode}
      />
    </group>
  );
}

interface SceneContentProps extends Cinema3DViewerProps {
  preset: AuditoriumPreset;
  cabinPreset: CabinPreset;
  dollhouseMode: boolean;
  immersion: number;
  crowdMode: CrowdMode;
  hoverSeatId: string | null;
  onImmersionChange: (next: number) => void;
  onHoverSeat: (seatId: string | null) => void;
  onToggleDollhouse: () => void;
}

function SceneContent(props: SceneContentProps) {
  const xrMode = useXR((s) => s.mode);
  const inXR = xrMode != null;
  const isMR = xrMode === 'immersive-ar';
  const tabletopMR = isMR && props.dollhouseMode;
  const isCabin = isCabinTemplate(props.grid.venueTemplate);
  const dragGuard = useRef(false);

  const worldContent = isCabin ? (
    props.grid.venueTemplate === 'train' ? (
      <TrainCabinScene
        grid={props.grid}
        preset={props.cabinPreset}
        selectedSeatIds={props.selectedSeatIds}
        compareSeatIds={props.compareSeatIds ?? []}
        hoverSeatId={props.hoverSeatId}
        zoomedSeatId={props.zoomedSeatId}
        dollhouseMode={props.dollhouseMode}
        crowdMode={props.crowdMode}
        onSelectSeat={props.onSelectSeat}
        onHoverSeat={props.onHoverSeat}
      />
    ) : (
      <AircraftCabinScene
        grid={props.grid}
        preset={props.cabinPreset}
        selectedSeatIds={props.selectedSeatIds}
        compareSeatIds={props.compareSeatIds ?? []}
        hoverSeatId={props.hoverSeatId}
        zoomedSeatId={props.zoomedSeatId}
        dollhouseMode={props.dollhouseMode}
        crowdMode={props.crowdMode}
        onSelectSeat={props.onSelectSeat}
        onHoverSeat={props.onHoverSeat}
      />
    )
  ) : (
    <Auditorium
      grid={props.grid}
      preset={props.preset}
      selectedSeatIds={props.selectedSeatIds}
      compareSeatIds={props.compareSeatIds ?? []}
      hoverSeatId={props.hoverSeatId}
      zoomedSeatId={props.zoomedSeatId}
      isMR={isMR}
      dollhouseMode={props.dollhouseMode}
      immersion={props.immersion}
      crowdMode={props.crowdMode}
      dragGuard={dragGuard}
      onSelectSeat={props.onSelectSeat}
      onHoverSeat={props.onHoverSeat}
    />
  );

  return (
    <>
      {!isMR && (
        <color
          attach="background"
          args={[
            props.grid.venueTemplate === 'aircraft'
              ? '#5c7ca8'
              : props.grid.venueTemplate === 'train'
                ? '#2f3440'
                : props.grid.venueTemplate === 'arena'
                  ? '#100a19'
                  : '#090a12',
          ]}
        />
      )}
      {tabletopMR ? <TabletopMRRig dragGuard={dragGuard}>{worldContent}</TabletopMRRig> : worldContent}
      <VenueEnvironmentMap template={props.grid.venueTemplate} />
      <CinematicPostProcessing template={props.grid.venueTemplate} enabled={!inXR} />
      {inXR ? (
        <VRRig
          grid={props.grid}
          preset={props.preset}
          cabinPreset={props.cabinPreset}
          venueName={props.venueName}
          showTitle={props.showTitle}
          selectedSeatIds={props.selectedSeatIds}
          zoomedSeatId={props.zoomedSeatId}
          isMR={isMR}
          dollhouseMode={props.dollhouseMode}
          immersion={props.immersion}
          onImmersionChange={props.onImmersionChange}
          onToggleDollhouse={props.onToggleDollhouse}
          onPickBest={props.onPickBest}
          onExitZoom={props.onExitZoom}
        />
      ) : (
        <FlatCameraRig
          grid={props.grid}
          preset={props.preset}
          cabinPreset={props.cabinPreset}
          zoomedSeatId={props.zoomedSeatId}
          dollhouseMode={props.dollhouseMode}
        />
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
 * Lazy-loaded procedural 3D cinema, concert arena, theater hall, aircraft cabin, and train railcar viewer.
 */
export default function Cinema3DViewer(props: Cinema3DViewerProps) {
  const xr = useXRSupport();
  const isCabin = isCabinTemplate(props.grid.venueTemplate);
  const isLiveMusic = props.grid.venueTemplate === 'arena' || props.grid.venueTemplate === 'hall';

  const [xrError, setXrError] = useState<string | null>(null);
  const [dollhouseMode, setDollhouseMode] = useState(false);
  const [immersion, setImmersion] = useState(0);
  const [crowdMode, setCrowdMode] = useState<CrowdMode>(isLiveMusic ? 'crowd' : 'off');
  const [hoverSeatId, setHoverSeatId] = useState<string | null>(null);
  const compareSeatIds = props.compareSeatIds ?? [];
  const hudHidden = Boolean(props.hudHidden);
  const isEmbedded = props.mode === 'embedded';

  useEffect(() => {
    setDollhouseMode(false);
  }, [props.zoomedSeatId]);

  useEffect(() => {
    setCrowdMode(isLiveMusic ? 'crowd' : 'off');
  }, [props.grid.id, isLiveMusic]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') document.body.style.cursor = '';
    };
  }, []);

  const handleSelectSeat = (seatId: string) => {
    setDollhouseMode(false);
    setHoverSeatId(null);
    if (prefersDeviceMotionLook()) void requestSeatMotionPermission();
    props.onSelectSeat(seatId);
  };

  const preset = useMemo(
    () => resolveAuditoriumPreset(props.formatTags, props.venueName, props.grid.venueTemplate),
    [props.formatTags, props.venueName, props.grid.venueTemplate],
  );
  const cabinPreset = useMemo(() => resolveCabinPreset(props.grid), [props.grid]);

  const activeSeat = useMemo(() => {
    const id = props.zoomedSeatId ?? props.selectedSeatIds[0];
    return id ? props.grid.cells.find((c) => c.id === id) ?? null : null;
  }, [props.grid.cells, props.zoomedSeatId, props.selectedSeatIds]);

  const activeScore = useMemo(
    () => (activeSeat ? scoreSeatCell(activeSeat, props.grid.rows, props.grid.cols) : null),
    [activeSeat, props.grid.rows, props.grid.cols],
  );

  const activeMetrics = useMemo(
    () => (!isCabin && activeSeat ? computePresetOpticalMetrics(activeSeat, props.grid, preset) : null),
    [isCabin, activeSeat, props.grid, preset],
  );

  const activeCabinMetrics = useMemo(
    () => (isCabin && activeSeat ? computeCabinMetrics(activeSeat, props.grid) : null),
    [isCabin, activeSeat, props.grid],
  );

  const obstruction = useMemo(
    () => (!isCabin && activeSeat ? computeCrowdObstruction(activeSeat, props.grid, preset, crowdMode) : null),
    [isCabin, activeSeat, props.grid, preset, crowdMode],
  );

  const upgradeSeat = useMemo(() => {
    if (!props.zoomedSeatId || isCabin) return null;
    return findBetterSeatUpgrade(props.zoomedSeatId, props.grid, preset);
  }, [props.zoomedSeatId, isCabin, props.grid, preset]);

  const hoveredSeat = useMemo(
    () => (hoverSeatId ? props.grid.cells.find((c) => c.id === hoverSeatId) ?? null : null),
    [hoverSeatId, props.grid.cells],
  );

  const hoveredScore = useMemo(
    () => (hoveredSeat ? scoreSeatCell(hoveredSeat, props.grid.rows, props.grid.cols) : null),
    [hoveredSeat, props.grid.rows, props.grid.cols],
  );

  const hoveredMetrics = useMemo(
    () => (!isCabin && hoveredSeat ? computePresetOpticalMetrics(hoveredSeat, props.grid, preset) : null),
    [isCabin, hoveredSeat, props.grid, preset],
  );

  const compareDelta = useMemo(() => {
    if (!activeSeat || !activeScore || compareSeatIds.length < 2) return null;
    let bestOther: { id: string; letter: string; score: number } | null = null;
    compareSeatIds.forEach((id, idx) => {
      if (id === activeSeat.id) return;
      const c = props.grid.cells.find((cell) => cell.id === id);
      if (!c) return;
      const s = scoreSeatCell(c, props.grid.rows, props.grid.cols).score;
      if (!bestOther || s > bestOther.score) {
        bestOther = { id, letter: String.fromCharCode(65 + idx), score: s };
      }
    });
    if (!bestOther) return null;
    const other = bestOther as { id: string; letter: string; score: number };
    const diff = activeScore.score - other.score;
    if (diff > 0) return { text: `+${diff} vs ${other.letter}: ${other.id}`, tone: 'positive' as const };
    if (diff < 0) return { text: `${diff} vs ${other.letter}: ${other.id}`, tone: 'negative' as const };
    return { text: `Tied with ${other.letter}: ${other.id}`, tone: 'neutral' as const };
  }, [activeSeat, activeScore, compareSeatIds, props.grid.cells, props.grid.rows, props.grid.cols]);

  const estimateSource: SourceRef = useMemo(
    () => ({
      providerId: 'bucketseat_estimate',
      label: 'Estimate',
      fullName: isCabin ? 'BucketSeat 3D Cabin & Ergonomics Estimate' : 'BucketSeat 3D View & Sightline Estimate',
      supplied: isCabin
        ? ['procedural 3D cabin cutaway', '6\'4" knee-clearance check', 'window alignment estimate']
        : ['procedural 3D venue view', 'THX/SMPTE optical telemetry', 'crowd occlusion estimate'],
      tier: 'derived',
      checkedAt: props.grid.source.checkedAt,
      fromCache: false,
      derivedFrom: [props.grid.source],
    }),
    [props.grid.source, isCabin],
  );

  const cycleCrowdMode = () => {
    if (isCabin) {
      setCrowdMode((m) => (m === 'tall_ahead' ? 'off' : 'tall_ahead'));
      return;
    }
    setCrowdMode((m) => (m === 'off' ? 'crowd' : m === 'crowd' ? 'tall_ahead' : 'off'));
  };

  const handleEnterVR = () => {
    setXrError(null);
    cinemaXrStore.enterVR().catch((err: Error) => setXrError(err?.message || 'Could not start VR session'));
  };

  const handleEnterMR = () => {
    setXrError(null);
    cinemaXrStore.enterAR().catch((err: Error) => setXrError(err?.message || 'Could not start MR session'));
  };

  const isPinned = props.zoomedSeatId ? compareSeatIds.includes(props.zoomedSeatId) : false;
  const activeSeatDisplay = activeSeat?.seatLabel ?? props.zoomedSeatId;
  const badgeLabel = isCabin ? (props.grid.transportMeta?.modelCode ?? cabinPreset.label) : preset.label;
  const badgeAccent = isCabin ? cabinPreset.accentColor : preset.accentColor;

  return (
    <div
      className="cinema3d-frame"
      data-camera-host=""
      data-testid="cinema-3d-viewer"
      data-zoomed-seat={props.zoomedSeatId ?? ''}
      data-venue-template={props.grid.venueTemplate}
      data-hud-hidden={hudHidden ? 'true' : 'false'}
      data-dollhouse={dollhouseMode ? 'true' : 'false'}
      data-crowd-mode={crowdMode}
      data-camera-mode={props.zoomedSeatId && !dollhouseMode ? 'first-person' : dollhouseMode ? 'dollhouse' : 'overview'}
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
        shadows
        dpr={[1, 1.25]}
        camera={{ fov: isCabin ? 62 : 56, near: 0.1, far: 140, position: [0, 8.5, 16] }}
        gl={{
          antialias: true,
          alpha: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.96,
        }}
      >
        <XR store={cinemaXrStore}>
          <SceneContent
            {...props}
            preset={preset}
            cabinPreset={cabinPreset}
            dollhouseMode={dollhouseMode}
            immersion={immersion}
            crowdMode={crowdMode}
            hoverSeatId={hoverSeatId}
            onImmersionChange={setImmersion}
            onHoverSeat={setHoverSeatId}
            onToggleDollhouse={() => setDollhouseMode((d) => !d)}
            onSelectSeat={handleSelectSeat}
          />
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
            {/* Top HUD row: Seat, Optical/Cabin Telemetry, Crowd/6'4" check & Source attribution */}
            <div className="bs-hud-row">
              <div className="bs-hud-card" data-testid="hud-seat-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="bs-hud-title">
                    {dollhouseMode
                      ? isCabin
                        ? '1:20 Cabin Cutaway'
                        : '1:20 Tabletop Dollhouse'
                      : props.zoomedSeatId
                        ? `First-person · Seat ${activeSeatDisplay}`
                        : isCabin
                          ? '3D Cabin Overview'
                          : '3D Venue Overview'}
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '2px 7px',
                      borderRadius: 999,
                      border: `1px solid ${badgeAccent}66`,
                      color: badgeAccent,
                      background: 'rgba(15, 19, 32, 0.72)',
                    }}
                  >
                    {badgeLabel}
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
                  {compareDelta && (
                    <span
                      className={`bs-hud-delta bs-hud-delta-${compareDelta.tone}`}
                      data-testid="compare-delta-badge"
                    >
                      {compareDelta.text}
                    </span>
                  )}
                </div>

                {activeCabinMetrics ? (
                  <div className="bs-hud-telemetry" data-testid="optical-telemetry">
                    <span className="bs-hud-telemetry-pill">{activeCabinMetrics.pitchInches}" pitch</span>
                    <span className="bs-hud-telemetry-pill">{activeCabinMetrics.windowAlignment}</span>
                    <span className="bs-hud-telemetry-pill">
                      {props.grid.venueTemplate === 'train' ? activeCabinMetrics.facing : activeCabinMetrics.viewNote}
                    </span>
                    <span className={`bs-hud-telemetry-band bs-hud-band-${activeCabinMetrics.cabinBand.toLowerCase()}`}>
                      {activeCabinMetrics.cabinBand}
                    </span>
                  </div>
                ) : activeMetrics ? (
                  <div className="bs-hud-telemetry" data-testid="optical-telemetry">
                    <span className="bs-hud-telemetry-pill">{activeMetrics.screenFovDeg}° FOV</span>
                    <span className="bs-hud-telemetry-pill">
                      {activeMetrics.neckPitchDeg > 0 ? `+${activeMetrics.neckPitchDeg}` : activeMetrics.neckPitchDeg}° pitch
                    </span>
                    <span className="bs-hud-telemetry-pill bs-hud-telemetry-desktop">{activeMetrics.offAxisDeg}° axis</span>
                    <span className="bs-hud-telemetry-pill">{activeMetrics.distanceFt} ft</span>
                    <span className={`bs-hud-telemetry-band bs-hud-band-${activeMetrics.thxBand.toLowerCase()}`}>
                      {activeMetrics.thxBand}
                    </span>
                  </div>
                ) : null}

                {/* Compact inline crowd / 6'4" check & upgrade controls inside hud-seat-card (keeps Horizon dock unclipped!) */}
                {props.zoomedSeatId && (
                  <div className="bs-hud-inline-actions">
                    <button
                      type="button"
                      className={`bs-hud-chip-btn${crowdMode !== 'off' ? ' is-active' : ''}`}
                      onClick={cycleCrowdMode}
                      data-testid="toggle-crowd"
                    >
                      <UsersIcon size={13} />
                      {isCabin
                        ? crowdMode === 'tall_ahead'
                          ? '6\'4" Knees: On'
                          : '6\'4" Knee Check'
                        : crowdMode === 'off'
                          ? 'Crowd: Off'
                          : crowdMode === 'crowd'
                            ? 'Crowd: Live'
                            : '6\'4" ahead'}
                    </button>

                    {isCabin && activeCabinMetrics && crowdMode === 'tall_ahead' && (
                      <span
                        className={`bs-hud-occlusion-pill bs-hud-occ-${
                          activeCabinMetrics.tallKneeStatus === 'Spacious' || activeCabinMetrics.tallKneeStatus === 'Comfortable'
                            ? 'clear'
                            : activeCabinMetrics.tallKneeStatus === 'Tight'
                              ? 'warn'
                              : 'tight'
                        }`}
                        data-testid="crowd-obstruction-pill"
                      >
                        {`6'4" knees: +${activeCabinMetrics.kneeClearanceIn}" · ${activeCabinMetrics.tallKneeStatus}`}
                      </span>
                    )}

                    {!isCabin && obstruction?.label && (
                      <span
                        className={`bs-hud-occlusion-pill bs-hud-occ-${obstruction.occludedPct > 0 ? 'warn' : 'clear'}`}
                        data-testid="crowd-obstruction-pill"
                      >
                        {obstruction.label}
                      </span>
                    )}

                    {upgradeSeat && (
                      <button
                        type="button"
                        className="bs-hud-chip-btn"
                        onClick={() => handleSelectSeat(upgradeSeat.seatId)}
                        data-testid="compare-upgrade-seat"
                      >
                        <SparkleUpIcon size={13} />
                        {`Try ${upgradeSeat.seatId} (+${upgradeSeat.scoreDelta})`}
                      </button>
                    )}
                  </div>
                )}

                <span className="bs-hud-sub">
                  {activeScore ? `${activeScore.reason} · ${props.venueName}` : `${props.showTitle} · ${props.venueName}`}
                </span>
                {props.zoomedSeatId && !dollhouseMode && (
                  <span className="bs-hud-sub" data-testid="seat-look-hint">
                    {prefersDeviceMotionLook()
                      ? 'Turn or tilt your phone to look around from this seat. Drag to look if motion is off.'
                      : 'Drag or use the arrow keys to look around from this seat.'}
                  </span>
                )}
                {props.zoomedSeatId && !dollhouseMode && prefersDeviceMotionLook() && seatMotionNeedsPrompt() && (
                  <button
                    type="button"
                    className="bs-hud-btn"
                    data-testid="enable-motion-look"
                    onClick={() => void requestSeatMotionPermission()}
                  >
                    Enable motion look
                  </button>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                  <SourcePill source={props.grid.source} showFreshness={false} />
                  <SourcePill source={estimateSource} showFreshness={false} />
                </div>
              </div>

              <span className="bs-hud-note" data-testid="vr-status-note">
                {xrStatusLine(xr, xrError)}
              </span>
            </div>

            {/* Bottom centered Meta Horizon OS floating control dock + hover preview pill + window grab bar */}
            <div className="bs-horizon-dock-wrap">
              {hoveredSeat && hoveredScore && (
                <div className="bs-hud-hover-pill" role="status" data-testid="seat-hover-pill">
                  <strong>Seat {hoveredSeat.seatLabel ?? hoveredSeat.id}</strong>
                  <span>· {hoveredScore.score}/100</span>
                  {hoveredMetrics && (
                    <>
                      <span>· {hoveredMetrics.screenFovDeg}° FOV</span>
                      <span>· {hoveredMetrics.thxBand}</span>
                    </>
                  )}
                  <span className="bs-hud-label-desktop">· Click to sit</span>
                </div>
              )}

              <div className="bs-horizon-dock" role="toolbar" aria-label="Spatial seat controls" data-testid="compare-bar">
                {props.zoomedSeatId && (
                  <button
                    type="button"
                    className="bs-hud-btn"
                    onClick={() => {
                      setDollhouseMode(false);
                      props.onExitZoom();
                    }}
                    aria-label="Overview (Esc)"
                    data-testid="exit-zoom-button"
                  >
                    <OverviewGridIcon size={15} />
                    <span className="bs-hud-label-desktop">Overview (Esc)</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`bs-hud-btn${dollhouseMode ? ' bs-hud-btn-active' : ''}`}
                  onClick={() => setDollhouseMode((d) => !d)}
                  aria-label={dollhouseMode ? 'Switch to 1:1 seated view' : 'Switch to 1:20 tabletop dollhouse view'}
                  aria-pressed={dollhouseMode}
                  data-testid="toggle-dollhouse"
                >
                  <CubeScaleIcon size={15} />
                  <span className="bs-hud-label-desktop">{dollhouseMode ? 'Seated 1:1' : 'Dollhouse'}</span>
                </button>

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
                      onClick={() => handleSelectSeat(seatId)}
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
