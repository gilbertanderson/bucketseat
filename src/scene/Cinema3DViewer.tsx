import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { createXRStore, useXR, useXRInputSourceState, XR, XROrigin } from '@react-three/xr';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { scoreSeatCell } from '../../shared/scoring';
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
import { FONT } from './fonts';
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

function FlatCameraRig({
  grid,
  preset,
  zoomedSeatId,
  dollhouseMode,
}: {
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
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

  const screenTarget = useMemo(() => targetForTemplate(grid.venueTemplate), [grid.venueTemplate]);
  const overviewPos = useMemo(
    () => new THREE.Vector3(0, 6.4 + grid.rows * 0.46, preset.firstRowZ + grid.rows * preset.rowSpacing + 4.8),
    [grid.rows, preset.firstRowZ, preset.rowSpacing],
  );
  const overviewTarget = useMemo(
    () => new THREE.Vector3(0, 1.6 + grid.rows * 0.12, preset.firstRowZ + grid.rows * preset.rowSpacing * 0.35),
    [grid.rows, preset.firstRowZ, preset.rowSpacing],
  );
  const dollhousePos = useMemo(
    () => new THREE.Vector3(grid.cols * 0.42 + 4.2, 8.2 + grid.rows * 0.52, preset.firstRowZ + grid.rows * preset.rowSpacing + 3.6),
    [grid.cols, grid.rows, preset.firstRowZ, preset.rowSpacing],
  );
  const dollhouseTarget = useMemo(
    () => new THREE.Vector3(0, 2.1, preset.firstRowZ + grid.rows * preset.rowSpacing * 0.28),
    [grid.rows, preset.firstRowZ, preset.rowSpacing],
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

    if (dollhouseMode) {
      goalPos.current.copy(dollhousePos);
      goalTarget.current.copy(dollhouseTarget);
    } else if (zoomedSeatId) {
      const cell = grid.cells.find((c) => c.id === zoomedSeatId);
      if (cell) {
        const [x, y, z] = seatWorldPosition(cell, grid.cols, preset);
        goalPos.current.set(x, y + preset.eyeOffsetY, z);
        goalTarget.current.copy(screenTarget);
      } else {
        goalPos.current.copy(overviewPos);
        goalTarget.current.copy(overviewTarget);
      }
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
  }, [zoomedSeatId, dollhouseMode, grid, camera, overviewPos, overviewTarget, dollhousePos, dollhouseTarget, screenTarget, reducedMotion]);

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
      minDistance={zoomedSeatId && !dollhouseMode ? 0.35 : 4}
      maxDistance={zoomedSeatId && !dollhouseMode ? 16 : 36}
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

const DEFAULT_HUD_OFFSET: [number, number, number] = [-0.48, -0.34, -0.64];

function crowdModeLabel(mode: CrowdMode, venueTemplate: SeatMapGrid['venueTemplate']): string {
  const standing = venueTemplate === 'arena' || venueTemplate === 'hall';
  if (mode === 'off') return 'Empty';
  if (mode === 'crowd') return 'Crowd';
  return standing ? '6\'4" standing' : '6\'4" ahead';
}

function nextCrowdMode(mode: CrowdMode): CrowdMode {
  if (mode === 'off') return 'crowd';
  if (mode === 'crowd') return 'tall_ahead';
  return 'off';
}

/** Floating Meta Quest / PC VR / Mixed Reality seat HUD with live optical telemetry, SDF glass, grab handle, and MR immersion dial. */
function VRSeatHud({
  grid,
  preset,
  venueName,
  showTitle,
  selectedSeatIds,
  zoomedSeatId,
  isMR,
  dollhouseMode,
  crowdMode,
  immersion,
  hudMoved,
  onToggleDollhouse,
  onPickBest,
  onExitZoom,
  onCycleCrowd,
  onChangeImmersion,
  onResetHud,
  onGrabStart,
  onGrabMove,
  onGrabEnd,
  hidden,
  onToggleHidden,
}: {
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  venueName: string;
  showTitle: string;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  isMR: boolean;
  dollhouseMode: boolean;
  crowdMode: CrowdMode;
  immersion: number;
  hudMoved: boolean;
  onToggleDollhouse: () => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onCycleCrowd: () => void;
  onChangeImmersion: (next: number) => void;
  onResetHud: () => void;
  onGrabStart: (e: import('@react-three/fiber').ThreeEvent<PointerEvent>) => void;
  onGrabMove: (e: import('@react-three/fiber').ThreeEvent<PointerEvent>) => void;
  onGrabEnd: (e: import('@react-three/fiber').ThreeEvent<PointerEvent>) => void;
  hidden: boolean;
  onToggleHidden: () => void;
}) {
  const seat = zoomedSeatId ? grid.cells.find((c) => c.id === zoomedSeatId) ?? null : null;
  const scored = seat ? scoreSeatCell(seat, grid.rows, grid.cols) : null;
  const metrics = seat ? computePresetOpticalMetrics(seat, grid, preset) : null;
  const showImmersion = isMR && !dollhouseMode;
  const panelH = showImmersion ? 0.62 : 0.54;
  const topY = panelH / 2 - 0.035;
  const exitXR = () => {
    void cinemaXrStore.getState().session?.end();
  };

  if (hidden) {
    return <Btn label="Show HUD (B/Y)" onClick={onToggleHidden} w={0.22} h={0.055} />;
  }

  return (
    <group>
      <PanelBg w={0.62} h={panelH} />
      <Label position={[-0.28, topY, 0.002]} size={0.022} font={FONT.strong} color="#6cb2ff" maxWidth={0.56}>
        {showTitle}
      </Label>
      <Label position={[-0.28, topY - 0.04, 0.002]} size={0.015} color="#a9a9a3" maxWidth={0.56}>
        {`${venueName} · ${isMR ? (dollhouseMode ? 'Tabletop MR 1:20' : 'Mixed Reality 1:1') : 'Immersive VR'}`}
      </Label>
      <Label position={[-0.28, topY - 0.085, 0.002]} size={0.017} font={FONT.strong} maxWidth={0.56}>
        {seat
          ? `Seated: ${selectedSeatIds.join(', ')} · Sightline ${scored?.score ?? 0}/100`
          : 'Point & pull trigger on any open seat'}
      </Label>
      <Label position={[-0.28, topY - 0.13, 0.002]} size={0.014} color="#a3f2c4" maxWidth={0.56}>
        {metrics
          ? `${metrics.screenFovDeg}° FOV · ${metrics.neckPitchDeg > 0 ? '+' : ''}${metrics.neckPitchDeg}° pitch · ${metrics.distanceFt} ft · ${metrics.thxBand}`
          : '1:20 Tabletop MR lets you inspect the whole hall at miniature scale.'}
      </Label>
      <Label position={[-0.28, topY - 0.172, 0.002]} size={0.0135} color="#ececea" maxWidth={0.56}>
        {scored ? scored.reason : 'Selecting a seat teleports you directly to its 1:1 perspective.'}
      </Label>
      <Label position={[-0.28, topY - 0.22, 0.002]} size={0.0125} color="#9ccbff" maxWidth={0.56}>
        {`Source: ${grid.source.fullName} · 3D room: BucketSeat estimate`}
      </Label>
      <Btn label="Best seats" onClick={onPickBest} position={[-0.15, topY - 0.285, 0.002]} w={0.25} h={0.048} active />
      <Btn
        label={zoomedSeatId ? 'Overview' : 'Seated view'}
        onClick={() => (zoomedSeatId ? onExitZoom() : onPickBest())}
        position={[0.15, topY - 0.285, 0.002]}
        w={0.25}
        h={0.048}
      />
      <Btn
        label={dollhouseMode ? 'True-scale 1:1' : 'Tabletop 1:20'}
        onClick={onToggleDollhouse}
        position={[-0.15, topY - 0.345, 0.002]}
        w={0.25}
        h={0.048}
        active={dollhouseMode}
      />
      <Btn label="Hide HUD" onClick={onToggleHidden} position={[0.15, topY - 0.345, 0.002]} w={0.25} h={0.048} />
      <Btn
        label={`Crowd: ${crowdModeLabel(crowdMode, grid.venueTemplate)}`}
        onClick={onCycleCrowd}
        position={[hudMoved ? -0.15 : 0, topY - 0.405, 0.002]}
        w={hudMoved ? 0.25 : 0.38}
        h={0.046}
        active={crowdMode !== 'off'}
      />
      {hudMoved && (
        <Btn
          label="Reset HUD"
          onClick={onResetHud}
          position={[0.15, topY - 0.405, 0.002]}
          w={0.25}
          h={0.046}
        />
      )}
      {showImmersion && (
        <Slider3D
          label="Room Immersion"
          value={immersion}
          onChange={onChangeImmersion}
          w={0.52}
          position={[0, topY - 0.48, 0.002]}
        />
      )}
      <Btn
        label={isMR ? 'Exit MR' : 'Exit VR'}
        onClick={exitXR}
        position={[0, -panelH / 2 + 0.042, 0.002]}
        w={0.32}
        h={0.045}
      />
      {/* Interactive Meta Horizon OS spatial window grab handle bar */}
      <GrabHandle
        w={0.16}
        h={0.014}
        position={[0, -panelH / 2 - 0.025, 0.002]}
        onGrabStart={onGrabStart}
        onGrabMove={onGrabMove}
        onGrabEnd={onGrabEnd}
      />
    </group>
  );
}

/** Manages <XROrigin> teleportation, B/Y HUD toggle, grabbable HUD pose/scaling, Tabletop 1:20 MR framing, and comfort fade inside OpenXR VR & MR. */
function VRRig({
  grid,
  preset,
  venueName,
  showTitle,
  selectedSeatIds,
  zoomedSeatId,
  isMR,
  dollhouseMode,
  crowdMode,
  immersion,
  onToggleDollhouse,
  onPickBest,
  onExitZoom,
  onCycleCrowd,
  onChangeImmersion,
}: {
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  venueName: string;
  showTitle: string;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  isMR: boolean;
  dollhouseMode: boolean;
  crowdMode: CrowdMode;
  immersion: number;
  onToggleDollhouse: () => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onCycleCrowd: () => void;
  onChangeImmersion: (next: number) => void;
}) {
  const gl = useThree((s) => s.gl);
  const left = useXRInputSourceState('controller', 'left');
  const right = useXRInputSourceState('controller', 'right');
  const originRef = useRef<THREE.Group>(null);
  const wasPressed = useRef(false);
  const [hidden, setHidden] = useState(false);

  const [hudOffset, setHudOffset] = useState<[number, number, number]>([...DEFAULT_HUD_OFFSET]);
  const grabbingHudRef = useRef(false);
  const grabDistanceRef = useRef(0.72);
  const grabStartLocalRef = useRef(new THREE.Vector3());
  const grabStartOffsetRef = useRef<[number, number, number]>([...DEFAULT_HUD_OFFSET]);
  const scratchLocal = useMemo(() => new THREE.Vector3(), []);
  const scratchWorld = useMemo(() => new THREE.Vector3(), []);

  const hudDistance = Math.hypot(hudOffset[0], hudOffset[1], hudOffset[2]);
  const { scale: hudScale } = computeHudDistanceScale(hudDistance);
  const hudMoved =
    Math.hypot(
      hudOffset[0] - DEFAULT_HUD_OFFSET[0],
      hudOffset[1] - DEFAULT_HUD_OFFSET[1],
      hudOffset[2] - DEFAULT_HUD_OFFSET[2],
    ) > 0.04;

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

    // While grabbing the HUD handle, thumbstick Y smoothly pushes/pulls panel depth with angular scaling.
    if (grabbingHudRef.current) {
      const pad = (right?.gamepad ?? left?.gamepad) as Record<string, { yAxis?: number }> | undefined;
      const stickY = pad?.['xr-standard-thumbstick']?.yAxis ?? 0;
      if (Math.abs(stickY) > 0.15) {
        const deltaDist = stickY * dt * 1.1;
        grabDistanceRef.current = Math.max(0.45, Math.min(2.2, grabDistanceRef.current + deltaDist));
        setHudOffset((prev) => {
          const len = Math.max(1e-4, Math.hypot(prev[0], prev[1], prev[2]));
          const nextLen = Math.max(0.45, Math.min(2.2, len + deltaDist));
          return clampHudPose({
            x: (prev[0] / len) * nextLen,
            y: (prev[1] / len) * nextLen,
            z: (prev[2] / len) * nextLen,
          });
        });
      }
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

  const handleGrabStart = (e: import('@react-three/fiber').ThreeEvent<PointerEvent>) => {
    const origin = originRef.current;
    if (!origin) return;
    grabbingHudRef.current = true;
    grabDistanceRef.current = Math.max(0.45, Math.min(2.2, e.ray.origin.distanceTo(e.point)));
    scratchLocal.copy(e.point);
    origin.worldToLocal(scratchLocal);
    grabStartLocalRef.current.copy(scratchLocal);
    grabStartOffsetRef.current = [...hudOffset];
  };

  const handleGrabMove = (e: import('@react-three/fiber').ThreeEvent<PointerEvent>) => {
    const origin = originRef.current;
    if (!origin || !grabbingHudRef.current) return;
    scratchWorld.copy(e.ray.origin).addScaledVector(e.ray.direction, grabDistanceRef.current);
    scratchLocal.copy(scratchWorld);
    origin.worldToLocal(scratchLocal);
    const dx = scratchLocal.x - grabStartLocalRef.current.x;
    const dy = scratchLocal.y - grabStartLocalRef.current.y;
    const dz = scratchLocal.z - grabStartLocalRef.current.z;
    const start = grabStartOffsetRef.current;
    setHudOffset(clampHudPose({ x: start[0] + dx, y: start[1] + dy, z: start[2] + dz }));
  };

  const handleGrabEnd = () => {
    grabbingHudRef.current = false;
  };

  const cell = !shown.dollhouse && shown.seatId ? grid.cells.find((c) => c.id === shown.seatId) ?? null : null;
  const originPos: [number, number, number] =
    shown.dollhouse && isMR
      ? [0, 0, 0]
      : shown.dollhouse
        ? [grid.cols * 0.35 + 3.6, Math.max(4.5, grid.rows * 0.45 + 3.2), preset.firstRowZ + grid.rows * preset.rowSpacing + 2.8]
        : cell
          ? (() => {
              const [x, y, z] = seatWorldPosition(cell, grid.cols, preset);
              return [x, y + preset.eyeOffsetY - shown.head, z];
            })()
          : [0, Math.max(1.2, grid.rows * preset.rowRise + 0.6), preset.firstRowZ + grid.rows * preset.rowSpacing + 2.2];

  const originYaw =
    shown.dollhouse && isMR
      ? 0
      : cell
        ? (() => {
            const [x, , z] = seatWorldPosition(cell, grid.cols, preset);
            return Math.atan2(x, z + 0.5);
          })()
        : 0;

  return (
    <XROrigin ref={originRef} position={originPos} rotation-y={originYaw}>
      <group
        position={[hudOffset[0], Math.max(0.75, shown.head + hudOffset[1]), hudOffset[2]]}
        rotation-y={0.52 * (hudOffset[0] < 0 ? 1 : -1)}
        rotation-x={-0.18}
        scale={hudScale}
      >
        <VRSeatHud
          grid={grid}
          preset={preset}
          venueName={venueName}
          showTitle={showTitle}
          selectedSeatIds={selectedSeatIds}
          zoomedSeatId={zoomedSeatId}
          isMR={isMR}
          dollhouseMode={dollhouseMode}
          crowdMode={crowdMode}
          immersion={immersion}
          hudMoved={hudMoved}
          onToggleDollhouse={onToggleDollhouse}
          onPickBest={onPickBest}
          onExitZoom={onExitZoom}
          onCycleCrowd={onCycleCrowd}
          onChangeImmersion={onChangeImmersion}
          onResetHud={() => setHudOffset([...DEFAULT_HUD_OFFSET])}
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

/** Volumetric cinema projector light cone from booth port to widescreen proscenium (pauses for reduced motion, never blocks raycasts). */
function ProjectorBeam({ backZ, screenW, opacity = 1 }: { backZ: number; screenW: number; opacity?: number }) {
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
        uniforms: { uTime: { value: 0 }, uOpacity: { value: opacity } },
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
            float alpha = fresnel * axial * motes * 0.21 * uOpacity;
            gl_FragColor = vec4(tint, alpha);
          }
        `,
      }),
    [],
  );

  useEffect(() => {
    mat.uniforms.uOpacity.value = opacity;
  }, [mat, opacity]);

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame((_, dt) => {
    if (!reducedMotion) mat.uniforms.uTime.value += dt;
  });

  return (
    <mesh position={position} quaternion={quaternion} scale={[1.24, 1, 0.62]} material={mat} raycast={() => null} renderOrder={4}>
      <cylinderGeometry args={[screenW * 0.48, 0.22, length, 28, 1, true]} />
    </mesh>
  );
}

/** Zero-asset animated GLSL concert LED wall / warm acoustic stage wash for arena and hall templates. */
function ConcertBackdropShader({
  width,
  height,
  position,
  variant,
}: {
  width: number;
  height: number;
  position: [number, number, number];
  variant: 'arena' | 'hall';
}) {
  const reducedMotion = useMemo(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const isArena = variant === 'arena';

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 2.0 }, uIsArena: { value: isArena ? 1.0 : 0.0 } },
        toneMapped: false,
        vertexShader:
          'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `
          varying vec2 vUv;
          uniform float uTime;
          uniform float uIsArena;
          void main() {
            vec2 p = vUv - vec2(0.5, 0.45);
            float dist = length(p);
            float ang = atan(p.y, p.x);
            if (uIsArena > 0.5) {
              vec3 bg = mix(vec3(0.06, 0.08, 0.18), vec3(0.20, 0.11, 0.34), smoothstep(0.75, 0.0, dist));
              float rays = 0.5 + 0.5 * sin(ang * 14.0 - uTime * 0.45 + sin(dist * 6.0) * 0.8);
              float core = exp(-dist * 4.2);
              vec3 cyan = vec3(0.24, 0.72, 1.0);
              vec3 gold = vec3(1.0, 0.72, 0.34);
              vec3 magenta = vec3(0.78, 0.32, 0.92);
              vec3 burst = mix(cyan, magenta, 0.5 + 0.5 * sin(uTime * 0.25 + ang));
              vec3 col = bg + burst * pow(rays, 3.0) * smoothstep(0.72, 0.1, dist) * 0.58 + gold * core * 0.85;
              float vignette = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x) * smoothstep(0.0, 0.06, vUv.y);
              gl_FragColor = vec4(col * (0.45 + 0.55 * vignette), 1.0);
            } else {
              vec3 base = mix(vec3(0.09, 0.06, 0.08), vec3(0.42, 0.23, 0.12), smoothstep(0.85, 0.05, dist));
              float shimmer = 0.88 + 0.12 * sin(vUv.x * 16.0 + uTime * 0.35) * cos(vUv.y * 8.0 - uTime * 0.2);
              vec3 amber = vec3(1.0, 0.72, 0.38) * exp(-dist * 3.4) * 0.46;
              float arch = smoothstep(0.66, 0.28, abs(p.x) * 1.15 + max(0.0, p.y) * 0.85);
              gl_FragColor = vec4((base + amber * arch) * shimmer, 1.0);
            }
          }
        `,
      }),
    [isArena],
  );

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame((_, dt) => {
    if (!reducedMotion) mat.uniforms.uTime.value += dt;
  });

  return (
    <mesh position={position} material={mat}>
      <planeGeometry args={[width, height]} />
    </mesh>
  );
}

/** 4 angled additive volumetric spotlights sweeping gently from the overhead truss in concert/hall modes. */
function StageLightBeams({
  width,
  variant,
  opacity = 1,
}: {
  width: number;
  variant: 'arena' | 'hall';
  opacity?: number;
}) {
  const reducedMotion = useMemo(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const beamRefs = useRef<Array<THREE.Group | null>>([]);
  const isArena = variant === 'arena';

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: opacity },
          uColorA: { value: new THREE.Color(isArena ? '#6cb2ff' : '#ffd089') },
          uColorB: { value: new THREE.Color(isArena ? '#c084fc' : '#ff9d5c') },
        },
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
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          uniform float uOpacity;
          uniform vec3 uColorA;
          uniform vec3 uColorB;
          void main() {
            float fresnel = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.35);
            float topFade = smoothstep(1.0, 0.88, vUv.y);
            float bottomFade = smoothstep(0.0, 0.25, vUv.y);
            float axial = mix(0.2, 0.9, vUv.y) * topFade * bottomFade;
            vec3 tint = mix(uColorB, uColorA, vUv.y);
            gl_FragColor = vec4(tint, fresnel * axial * 0.14 * uOpacity);
          }
        `,
      }),
    [isArena],
  );

  useEffect(() => {
    mat.uniforms.uOpacity.value = opacity;
  }, [mat, opacity]);

  useEffect(() => () => mat.dispose(), [mat]);

  const anchors = useMemo(
    () => [-0.36, -0.12, 0.12, 0.36].map((frac, idx) => ({ x: width * frac, baseZ: idx % 2 === 0 ? -0.16 : 0.16, idx })),
    [width],
  );

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.elapsedTime;
    beamRefs.current.forEach((g, idx) => {
      if (!g) return;
      const phase = idx * 1.45;
      g.rotation.z = anchors[idx].baseZ + Math.sin(t * 0.42 + phase) * 0.18;
      g.rotation.x = 0.28 + Math.cos(t * 0.31 + phase) * 0.08;
    });
  });

  return (
    <group position={[0, 6.2, 0.55]}>
      {anchors.map((a) => (
        <group
          key={a.idx}
          ref={(el) => {
            beamRefs.current[a.idx] = el;
          }}
          position={[a.x, 0, 0]}
          rotation={[0.28, 0, a.baseZ]}
        >
          <mesh position={[0, -4.6, 0]} material={mat} raycast={() => null} renderOrder={4}>
            <cylinderGeometry args={[0.16, 1.9, 9.2, 18, 1, true]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Instanced cinema/auditorium seats: 2 draw calls total (upholstery + armrests) instead of 4 meshes per seat. */
function InstancedCinemaSeats({
  grid,
  preset,
  seats,
  selectedSeatIds,
  compareSeatIds,
  hoverSeatId,
  dragGuard,
  onSelectSeat,
  onHoverSeat,
}: {
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  seats: SeatCell[];
  selectedSeatIds: string[];
  compareSeatIds: string[];
  hoverSeatId: string | null;
  dragGuard?: { current: boolean };
  onSelectSeat: (seatId: string) => void;
  onHoverSeat: (seatId: string | null) => void;
}) {
  const upholsteryRef = useRef<THREE.InstancedMesh>(null);
  const armrestsRef = useRef<THREE.InstancedMesh>(null);
  const selected = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const compared = useMemo(() => new Set(compareSeatIds), [compareSeatIds]);
  const tmpObj = useMemo(() => new THREE.Object3D(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);

  const geos = useMemo(() => buildCinemaSeatGeometries(preset), [preset]);
  const upholsteryMat = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.7 }), []);
  const armrestMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#17151d', roughness: 0.62 }), []);

  useEffect(() => {
    return () => {
      geos.upholstery.dispose();
      geos.armrests.dispose();
    };
  }, [geos]);

  useEffect(() => {
    return () => {
      upholsteryMat.dispose();
      armrestMat.dispose();
    };
  }, [upholsteryMat, armrestMat]);

  useEffect(() => {
    const up = upholsteryRef.current;
    const arm = armrestsRef.current;
    if (!up || !arm) return;
    seats.forEach((cell, i) => {
      const [x, y, z] = seatWorldPosition(cell, grid.cols, preset);
      const isHov = cell.state === 'open' && hoverSeatId === cell.id && !selected.has(cell.id);
      tmpObj.position.set(x, y + (isHov ? 0.04 : 0), z);
      tmpObj.rotation.set(0, 0, 0);
      tmpObj.scale.setScalar(1);
      tmpObj.updateMatrix();
      up.setMatrixAt(i, tmpObj.matrix);
      arm.setMatrixAt(i, tmpObj.matrix);
    });
    up.instanceMatrix.needsUpdate = true;
    arm.instanceMatrix.needsUpdate = true;
    up.computeBoundingSphere();
    arm.computeBoundingSphere();
  }, [seats, grid.cols, preset, hoverSeatId, selected, tmpObj]);

  useEffect(() => {
    const up = upholsteryRef.current;
    if (!up) return;
    seats.forEach((cell, i) => {
      const isSel = selected.has(cell.id);
      const isComp = compared.has(cell.id);
      const isHov = cell.state === 'open' && hoverSeatId === cell.id && !isSel;
      tmpColor.set(isHov ? '#9ad1ff' : seatColor(cell, isSel, isComp));
      up.setColorAt(i, tmpColor);
    });
    if (up.instanceColor) up.instanceColor.needsUpdate = true;
  }, [seats, selected, compared, hoverSeatId, tmpColor]);

  const activeHaloPos = useMemo(() => {
    const firstId = selectedSeatIds[0];
    if (!firstId) return null;
    const cell = seats.find((c) => c.id === firstId);
    if (!cell) return null;
    return seatWorldPosition(cell, grid.cols, preset);
  }, [selectedSeatIds, seats, grid.cols, preset]);

  return (
    <group>
      <instancedMesh
        key={`up-${preset.id}-${seats.length}`}
        ref={upholsteryRef}
        args={[geos.upholstery, upholsteryMat, seats.length]}
        onPointerMove={(e) => {
          const idx = e.instanceId;
          if (idx == null) return;
          const cell = seats[idx];
          if (!cell || cell.state !== 'open') {
            if (hoverSeatId != null) onHoverSeat(null);
            if (typeof document !== 'undefined') document.body.style.cursor = '';
            return;
          }
          e.stopPropagation();
          if (hoverSeatId !== cell.id) onHoverSeat(cell.id);
          if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          onHoverSeat(null);
          if (typeof document !== 'undefined') document.body.style.cursor = '';
        }}
        onClick={(e) => {
          if (dragGuard?.current) return;
          const idx = e.instanceId;
          if (idx == null) return;
          const cell = seats[idx];
          if (!cell || cell.state !== 'open') return;
          e.stopPropagation();
          onSelectSeat(cell.id);
        }}
      />
      <instancedMesh
        key={`arm-${preset.id}-${seats.length}`}
        ref={armrestsRef}
        args={[geos.armrests, armrestMat, seats.length]}
        raycast={() => null}
      />
      {activeHaloPos && (
        <mesh position={[activeHaloPos[0], activeHaloPos[1] + 0.04, activeHaloPos[2]]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[preset.seatW * 0.44, preset.seatW * 0.56, 28]} />
          <meshBasicMaterial color="#6cb2ff" transparent opacity={0.85} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

/** Instanced patron silhouettes on occupied seats + optional highlighted 6'4" viewer directly in front of the zoomed seat. */
function InstancedCrowd({
  grid,
  preset,
  seats,
  zoomedSeatId,
  crowdMode,
}: {
  grid: SeatMapGrid;
  preset: AuditoriumPreset;
  seats: SeatCell[];
  zoomedSeatId: string | null;
  crowdMode: CrowdMode;
}) {
  const crowdRef = useRef<THREE.InstancedMesh>(null);
  const tmpObj = useMemo(() => new THREE.Object3D(), []);
  const patronGeo = useMemo(() => buildPatronSilhouetteGeometry(), []);
  const patronMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1f2433', roughness: 0.85 }), []);
  const tallMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#33415c', emissive: '#1b2a4a', emissiveIntensity: 0.35, roughness: 0.78 }),
    [],
  );

  useEffect(() => {
    return () => {
      patronGeo.dispose();
      patronMat.dispose();
      tallMat.dispose();
    };
  }, [patronGeo, patronMat, tallMat]);

  const occupied = useMemo(
    () => seats.filter((c) => c.state !== 'open' && c.state !== 'aisle'),
    [seats],
  );

  const tallAhead = useMemo(() => {
    if (crowdMode !== 'tall_ahead' || !zoomedSeatId) return null;
    const zoomed = seats.find((c) => c.id === zoomedSeatId);
    if (!zoomed || zoomed.rowIndex <= 0) return null;
    const front = grid.cells.find((c) => c.rowIndex === zoomed.rowIndex - 1 && c.colIndex === zoomed.colIndex);
    if (!front) return null;
    const [x, y, z] = seatWorldPosition(front, grid.cols, preset);
    const standing = grid.venueTemplate === 'arena' || grid.venueTemplate === 'hall';
    const targetHeadTop = standing ? 1.88 : preset.eyeOffsetY + 0.30;
    const scaleY = targetHeadTop / 1.285;
    return { pos: [x, y, z] as [number, number, number], scaleY };
  }, [crowdMode, zoomedSeatId, seats, grid.cells, grid.cols, grid.venueTemplate, preset]);

  useEffect(() => {
    const mesh = crowdRef.current;
    if (!mesh) return;
    occupied.forEach((cell, i) => {
      const [x, y, z] = seatWorldPosition(cell, grid.cols, preset);
      const h = seatHash(cell.rowIndex, cell.colIndex);
      tmpObj.position.set(x, y, z);
      tmpObj.rotation.set(0, (h - 0.5) * 0.24, 0);
      tmpObj.scale.set(0.96 + h * 0.08, 0.94 + h * 0.12, 1);
      tmpObj.updateMatrix();
      mesh.setMatrixAt(i, tmpObj.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [occupied, grid.cols, preset, tmpObj]);

  return (
    <group>
      {occupied.length > 0 && (
        <instancedMesh
          key={`crowd-${occupied.length}`}
          ref={crowdRef}
          args={[patronGeo, patronMat, occupied.length]}
          raycast={() => null}
        />
      )}
      {tallAhead && (
        <mesh
          geometry={patronGeo}
          material={tallMat}
          position={tallAhead.pos}
          scale={[1.06, tallAhead.scaleY, 1.06]}
          raycast={() => null}
        />
      )}
    </group>
  );
}

/** Rotatable 1:20 Tabletop Mixed Reality diorama rig supporting right-thumbstick X and ray-drag spin with dragGuard. */
function TabletopMRRig({
  dragGuard,
  children,
}: {
  dragGuard: { current: boolean };
  children: React.ReactNode;
}) {
  const turnRef = useRef<THREE.Group>(null);
  const spinRef = useRef(0);
  const dragRef = useRef<{ yaw: number; spin: number } | null>(null);
  const right = useXRInputSourceState('controller', 'right');
  const yawOf = (d: THREE.Vector3) => Math.atan2(d.x, -d.z);

  useFrame((_, dt) => {
    const stick = (right?.gamepad as Record<string, { xAxis?: number }> | undefined)?.['xr-standard-thumbstick'];
    const x = stick?.xAxis ?? 0;
    if (Math.abs(x) > 0.2) spinRef.current -= x * dt * 1.6;
    if (turnRef.current) {
      turnRef.current.rotation.y += (spinRef.current - turnRef.current.rotation.y) * Math.min(1, dt * 10);
    }
  });

  return (
    <group position={[0, 1.02, -0.78]} scale={0.055}>
      <group
        ref={turnRef}
        onPointerDown={(e) => {
          dragGuard.current = false;
          dragRef.current = { yaw: yawOf(e.ray.direction), spin: spinRef.current };
          (e.target as unknown as { setPointerCapture?: (id: number) => void } | null)?.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const d = yawOf(e.ray.direction) - dragRef.current.yaw;
          if (Math.abs(d) > 0.02) dragGuard.current = true;
          if (dragGuard.current) spinRef.current = dragRef.current.spin + d * 4;
        }}
        onPointerUp={() => {
          dragRef.current = null;
          setTimeout(() => {
            dragGuard.current = false;
          }, 0);
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          dragGuard.current = false;
        }}
      >
        {children}
      </group>
    </group>
  );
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
  crowdMode,
  immersion,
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
  crowdMode: CrowdMode;
  immersion: number;
  dragGuard?: { current: boolean };
  onSelectSeat: (seatId: string) => void;
  onHoverSeat: (seatId: string | null) => void;
}) {
  const { width, depth, screenW, screenH } = useMemo(
    () => computeAuditoriumDimensions(grid, preset),
    [grid, preset],
  );
  const template = grid.venueTemplate;
  const isArena = template === 'arena';
  const isHall = template === 'hall';
  const immersionVis = useMemo(
    () => computeImmersionVisuals(immersion, isMR, dollhouseMode),
    [immersion, isMR, dollhouseMode],
  );

  const seats = useMemo(() => grid.cells.filter((c) => c.state !== 'aisle'), [grid.cells]);
  const backZ = depth - 1;
  const screenTarget = useMemo(() => new THREE.Object3D(), []);
  const screenBounceColor = isArena ? '#7eb6ff' : isHall ? '#ffb866' : '#ff9d5c';
  const shellTransparent = immersionVis.shellOpacity < 0.99;
  const riserTransparent = immersionVis.riserOpacity < 0.99;

  return (
    <group>
      {!isMR && <fog attach="fog" args={['#08080e', dollhouseMode ? 28 : 18, dollhouseMode ? 68 : 48]} />}

      {/* Smooth MR -> VR dark enclosure dome inside single immersive-ar session */}
      {isMR && immersionVis.backdropOpacity > 0.01 && (
        <mesh raycast={() => null} renderOrder={-1}>
          <sphereGeometry args={[Math.max(48, depth * 2), 24, 16]} />
          <meshBasicMaterial
            color="#090a12"
            side={THREE.BackSide}
            transparent
            opacity={immersionVis.backdropOpacity}
            depthWrite={false}
          />
        </mesh>
      )}

      <ambientLight intensity={(dollhouseMode ? 0.46 : isArena ? 0.38 : 0.22) * immersionVis.ambientScale} />
      <hemisphereLight args={['#3a3552', '#0b0b12', (dollhouseMode ? 0.55 : 0.38) * immersionVis.ambientScale]} />
      <directionalLight position={[0, 12, 9]} intensity={(dollhouseMode ? 0.65 : 0.42) * immersionVis.ambientScale} />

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
      <pointLight position={[0, 6.8, depth * 0.5]} intensity={5.5 * immersionVis.ambientScale} distance={depth} color="#4d5d9c" />

      {/* Volumetric cinema projector light cone or sweeping concert truss beams */}
      {!isArena && !isHall && immersionVis.beamOpacity > 0.02 && (
        <ProjectorBeam backZ={backZ} screenW={screenW} opacity={immersionVis.beamOpacity} />
      )}
      {(isArena || isHall) && immersionVis.beamOpacity > 0.02 && (
        <StageLightBeams width={screenW} variant={isArena ? 'arena' : 'hall'} opacity={immersionVis.beamOpacity} />
      )}

      {/* Floor & stepped risers (minimal/translucent in Mixed Reality passthrough until immersion dial rises) */}
      {(!isMR || dollhouseMode || immersionVis.showShell) && (
        <mesh position={[0, -0.05, depth / 2 - 1]} receiveShadow>
          <boxGeometry args={[width + 1.4, 0.1, depth + 2.4]} />
          <meshStandardMaterial
            color={dollhouseMode ? '#1b2030' : '#131118'}
            roughness={0.92}
            transparent={isMR && !dollhouseMode && shellTransparent}
            opacity={isMR && !dollhouseMode ? immersionVis.shellOpacity : 1}
          />
        </mesh>
      )}

      {/* Luminous architectural diorama plinth rim in 1:20 Dollhouse / Tabletop MR mode */}
      {dollhouseMode && (
        <group position={[0, 0.02, depth / 2 - 1]}>
          <mesh position={[0, 0, -(depth + 2.4) / 2]}>
            <boxGeometry args={[width + 1.46, 0.05, 0.06]} />
            <meshBasicMaterial color="#6cb2ff" toneMapped={false} />
          </mesh>
          <mesh position={[0, 0, (depth + 2.4) / 2]}>
            <boxGeometry args={[width + 1.46, 0.05, 0.06]} />
            <meshBasicMaterial color="#6cb2ff" toneMapped={false} />
          </mesh>
          <mesh position={[-(width + 1.4) / 2, 0, 0]}>
            <boxGeometry args={[0.06, 0.05, depth + 2.46]} />
            <meshBasicMaterial color="#6cb2ff" toneMapped={false} />
          </mesh>
          <mesh position={[(width + 1.4) / 2, 0, 0]}>
            <boxGeometry args={[0.06, 0.05, depth + 2.46]} />
            <meshBasicMaterial color="#6cb2ff" toneMapped={false} />
          </mesh>
        </group>
      )}

      {Array.from({ length: grid.rows }, (_, r) => {
        const z = preset.firstRowZ + r * preset.rowSpacing;
        const h = Math.max(0.18, r * preset.rowRise + 0.18);
        return (
          <group key={r}>
            <mesh position={[0, h / 2, z]}>
              <boxGeometry args={[width - 0.6, h, preset.rowSpacing - 0.04]} />
              <meshStandardMaterial
                color={isArena ? '#181c2b' : '#1d1a24'}
                roughness={0.88}
                transparent={riserTransparent}
                opacity={immersionVis.riserOpacity}
              />
            </mesh>
            {/* Illuminated LED step lights along center & outer aisle edges */}
            <mesh position={[0, h + 0.01, z - preset.rowSpacing * 0.46]}>
              <boxGeometry args={[0.56, 0.025, 0.05]} />
              <meshBasicMaterial color={isArena ? '#6cb2ff' : '#ffb347'} toneMapped={false} />
            </mesh>
            {[-1, 1].map((side) => (
              <mesh key={side} position={[side * (width / 2 - 0.55), h + 0.01, z - preset.rowSpacing / 2 + 0.06]}>
                <boxGeometry args={[0.45, 0.02, 0.05]} />
                <meshBasicMaterial color={isArena ? '#6cb2ff' : '#ffb347'} toneMapped={false} />
              </mesh>
            ))}
          </group>
        );
      })}

      {/* Single-sided inward-facing auditorium shell: fully enclosed in VR/flat, smoothly fades in with MR immersion dial */}
      {immersionVis.showShell && (
        <>
          {[-1, 1].map((side) => (
            <group key={side} position={[side * (width / 2), 0, 0]}>
              <mesh
                position={[0, 4.6, depth / 2 - 1]}
                rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]}
              >
                <planeGeometry args={[depth + 2.4, 9.6]} />
                <meshStandardMaterial
                  color={isHall ? '#1a1417' : isArena ? '#101420' : '#120f17'}
                  roughness={0.95}
                  transparent={shellTransparent}
                  opacity={immersionVis.shellOpacity}
                />
              </mesh>
              {(!dollhouseMode || side === -1) &&
                Array.from({ length: Math.floor(depth / 2.6) }, (_, i) => (
                  <group key={i} position={[-side * 0.14, 0, 1.6 + i * 2.6]}>
                    <mesh position={[0, 4.2, 0]}>
                      <boxGeometry args={[0.08, 5.2, 2.2]} />
                      <meshStandardMaterial
                        color={isArena ? (i % 2 ? '#182033' : '#1e273e') : i % 2 ? '#241d2e' : '#2b2236'}
                        roughness={1}
                        transparent={shellTransparent}
                        opacity={immersionVis.shellOpacity}
                      />
                    </mesh>
                    <mesh position={[-side * 0.05, 2.5, 0]}>
                      <boxGeometry args={[0.08, 0.44, 0.22]} />
                      <meshBasicMaterial
                        color={isArena ? '#8ec5ff' : '#ffcf8a'}
                        toneMapped={false}
                        transparent={shellTransparent}
                        opacity={immersionVis.shellOpacity}
                      />
                    </mesh>
                  </group>
                ))}
            </group>
          ))}
          <pointLight
            position={[-width / 2 + 0.7, 2.6, depth * 0.38]}
            intensity={1.7 * immersionVis.shellOpacity}
            distance={7}
            color={isArena ? '#6cb2ff' : '#ffb070'}
          />
          <pointLight
            position={[width / 2 - 0.7, 2.6, depth * 0.38]}
            intensity={1.7 * immersionVis.shellOpacity}
            distance={7}
            color={isArena ? '#6cb2ff' : '#ffb070'}
          />
          {/* Back wall & ceiling face inward only so overview & dollhouse orbit views never clip */}
          <mesh position={[0, 4.6, backZ + 1]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[width + 1.4, 9.6]} />
            <meshStandardMaterial
              color="#0f0d14"
              roughness={0.95}
              transparent={shellTransparent}
              opacity={immersionVis.shellOpacity}
            />
          </mesh>
          <mesh position={[0, 9.3, depth / 2 - 1]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[width + 1.4, depth + 2.4]} />
            <meshStandardMaterial
              color="#0b0a0f"
              roughness={0.95}
              transparent={shellTransparent}
              opacity={immersionVis.shellOpacity}
            />
          </mesh>
          {!isArena && (
            <mesh position={[0, 6.8, backZ + 0.85]}>
              <boxGeometry args={[0.52, 0.3, 0.1]} />
              <meshBasicMaterial
                color="#fff2dc"
                toneMapped={false}
                transparent={shellTransparent}
                opacity={immersionVis.shellOpacity}
              />
            </mesh>
          )}
        </>
      )}

      {/* Stage / Arena Rig / Cinema Proscenium with velvet curtains & animated zero-asset GLSL stage screens */}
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
          {/* Animated concert LED backdrop */}
          <ConcertBackdropShader width={screenW * 0.92} height={screenH} position={[0, 3.4, -1.5]} variant="arena" />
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
          {/* Animated warm concert hall backdrop */}
          <ConcertBackdropShader width={screenW * 0.88} height={screenH} position={[0, 3.1, -1.35]} variant="hall" />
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

      {/* 2-draw-call instanced auditorium seats (upholstery + armrests) */}
      <InstancedCinemaSeats
        grid={grid}
        preset={preset}
        seats={seats}
        selectedSeatIds={selectedSeatIds}
        compareSeatIds={compareSeatIds}
        hoverSeatId={hoverSeatId}
        dragGuard={dragGuard}
        onSelectSeat={onSelectSeat}
        onHoverSeat={onHoverSeat}
      />

      {/* Optional instanced audience silhouettes + 6'4" viewer obstruction check */}
      {crowdMode !== 'off' && (
        <InstancedCrowd
          grid={grid}
          preset={preset}
          seats={seats}
          zoomedSeatId={zoomedSeatId}
          crowdMode={crowdMode}
        />
      )}
    </group>
  );
}

interface SceneContentProps extends Cinema3DViewerProps {
  preset: AuditoriumPreset;
  dollhouseMode: boolean;
  hoverSeatId: string | null;
  crowdMode: CrowdMode;
  immersion: number;
  onHoverSeat: (seatId: string | null) => void;
  onToggleDollhouse: () => void;
  onCycleCrowd: () => void;
  onChangeImmersion: (next: number) => void;
}

function SceneContent(props: SceneContentProps) {
  const xrMode = useXR((s) => s.mode);
  const inXR = xrMode != null;
  const isMR = xrMode === 'immersive-ar';
  const tabletopMR = isMR && props.dollhouseMode;
  const dragGuard = useRef(false);

  const auditorium = (
    <Auditorium
      grid={props.grid}
      preset={props.preset}
      selectedSeatIds={props.selectedSeatIds}
      compareSeatIds={props.compareSeatIds ?? []}
      hoverSeatId={props.hoverSeatId}
      zoomedSeatId={props.zoomedSeatId}
      isMR={isMR}
      dollhouseMode={props.dollhouseMode}
      crowdMode={props.crowdMode}
      immersion={props.immersion}
      dragGuard={dragGuard}
      onSelectSeat={props.onSelectSeat}
      onHoverSeat={props.onHoverSeat}
    />
  );

  return (
    <>
      {!isMR && <color attach="background" args={['#090a12']} />}
      {tabletopMR ? <TabletopMRRig dragGuard={dragGuard}>{auditorium}</TabletopMRRig> : auditorium}
      {inXR ? (
        <VRRig
          grid={props.grid}
          preset={props.preset}
          venueName={props.venueName}
          showTitle={props.showTitle}
          selectedSeatIds={props.selectedSeatIds}
          zoomedSeatId={props.zoomedSeatId}
          isMR={isMR}
          dollhouseMode={props.dollhouseMode}
          crowdMode={props.crowdMode}
          immersion={props.immersion}
          onToggleDollhouse={props.onToggleDollhouse}
          onPickBest={props.onPickBest}
          onExitZoom={props.onExitZoom}
          onCycleCrowd={props.onCycleCrowd}
          onChangeImmersion={props.onChangeImmersion}
        />
      ) : (
        <FlatCameraRig grid={props.grid} preset={props.preset} zoomedSeatId={props.zoomedSeatId} dollhouseMode={props.dollhouseMode} />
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
 * - Desktop & mobile first-person seat-view inspection with Meta Horizon OS frosted translucent HUD
 * - Volumetric cinema projector light cone, THX/SMPTE optical telemetry, and 3D seat hover previews
 * - 1:20 Tabletop Mixed Reality Dollhouse <-> 1:1 True-Scale Seated mode
 * - Meta Quest & PC VR (`immersive-vr`) AND Mixed Reality passthrough (`immersive-ar`) via WebXR
 * - Instant A/B/C comparison across up to 3 pinned seats with live score delta
 */
export default function Cinema3DViewer(props: Cinema3DViewerProps) {
  const xr = useXRSupport();
  const [xrError, setXrError] = useState<string | null>(null);
  const [dollhouseMode, setDollhouseMode] = useState(false);
  const [hoverSeatId, setHoverSeatId] = useState<string | null>(null);
  const compareSeatIds = props.compareSeatIds ?? [];
  const hudHidden = Boolean(props.hudHidden);
  const isEmbedded = props.mode === 'embedded';

  const [crowdMode, setCrowdMode] = useState<CrowdMode>('off');
  const [immersion, setImmersion] = useState(0);
  const [dragHintDismissed, setDragHintDismissed] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  // Switching to another seat glides directly out of 1:20 dollhouse into 1:1 first-person view.
  useEffect(() => {
    setDollhouseMode(false);
  }, [props.zoomedSeatId]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') document.body.style.cursor = '';
    };
  }, []);

  const handleSelectSeat = (seatId: string) => {
    setDollhouseMode(false);
    setHoverSeatId(null);
    props.onSelectSeat(seatId);
  };

  const handleCycleCrowd = () => {
    setCrowdMode((m) => nextCrowdMode(m));
  };

  const preset = useMemo(
    () => resolveAuditoriumPreset(props.formatTags, props.venueName, props.grid.venueTemplate),
    [props.formatTags, props.venueName, props.grid.venueTemplate],
  );

  const activeSeat = useMemo(() => {
    const id = props.zoomedSeatId ?? props.selectedSeatIds[0];
    return id ? props.grid.cells.find((c) => c.id === id) ?? null : null;
  }, [props.grid.cells, props.zoomedSeatId, props.selectedSeatIds]);

  const activeScore = useMemo(
    () => (activeSeat ? scoreSeatCell(activeSeat, props.grid.rows, props.grid.cols) : null),
    [activeSeat, props.grid.rows, props.grid.cols],
  );

  const activeMetrics = useMemo(
    () => (activeSeat ? computePresetOpticalMetrics(activeSeat, props.grid, preset) : null),
    [activeSeat, props.grid, preset],
  );

  const activeObstruction = useMemo(
    () => (activeSeat ? computeCrowdObstruction(activeSeat, props.grid, preset, crowdMode) : null),
    [activeSeat, props.grid, preset, crowdMode],
  );

  const upgradeCandidate = useMemo(
    () => (props.zoomedSeatId ? findBetterSeatUpgrade(props.zoomedSeatId, props.grid, preset) : null),
    [props.zoomedSeatId, props.grid, preset],
  );

  const handleCompareUpgrade = () => {
    if (!props.zoomedSeatId || !upgradeCandidate || !props.onToggleCompare) return;
    const curId = props.zoomedSeatId;
    const targetId = upgradeCandidate.seatId;
    let count = compareSeatIds.length;
    if (!compareSeatIds.includes(curId) && count < 3) {
      props.onToggleCompare(curId);
      count += 1;
    }
    if (!compareSeatIds.includes(targetId) && count < 3) {
      props.onToggleCompare(targetId);
    }
    handleSelectSeat(targetId);
  };

  const hoveredSeat = useMemo(
    () => (hoverSeatId ? props.grid.cells.find((c) => c.id === hoverSeatId) ?? null : null),
    [hoverSeatId, props.grid.cells],
  );

  const hoveredScore = useMemo(
    () => (hoveredSeat ? scoreSeatCell(hoveredSeat, props.grid.rows, props.grid.cols) : null),
    [hoveredSeat, props.grid.rows, props.grid.cols],
  );

  const hoveredMetrics = useMemo(
    () => (hoveredSeat ? computePresetOpticalMetrics(hoveredSeat, props.grid, preset) : null),
    [hoveredSeat, props.grid, preset],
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
      fullName: 'BucketSeat 3D View & Sightline Estimate',
      supplied: ['procedural 3D venue view', 'THX/SMPTE optical telemetry', 'seat sightline score', 'front-row check'],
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
      data-dollhouse={dollhouseMode ? 'true' : 'false'}
      data-crowd-mode={crowdMode}
      data-immersion={immersion.toFixed(2)}
      onPointerDown={(e) => {
        if (!dragHintDismissed) dragStartRef.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (dragHintDismissed || !dragStartRef.current) return;
        const dist = Math.hypot(e.clientX - dragStartRef.current.x, e.clientY - dragStartRef.current.y);
        if (dist > 8) {
          setDragHintDismissed(true);
          dragStartRef.current = null;
        }
      }}
      onPointerUp={() => {
        dragStartRef.current = null;
      }}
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
        camera={{ fov: 54, near: 0.1, far: 140, position: [0, 9.5, preset.firstRowZ + props.grid.rows * preset.rowSpacing + 4.8] }}
        gl={{ antialias: true, alpha: true }}
      >
        <XR store={cinemaXrStore}>
          <SceneContent
            {...props}
            preset={preset}
            dollhouseMode={dollhouseMode}
            hoverSeatId={hoverSeatId}
            crowdMode={crowdMode}
            immersion={immersion}
            onHoverSeat={setHoverSeatId}
            onToggleDollhouse={() => setDollhouseMode((d) => !d)}
            onCycleCrowd={handleCycleCrowd}
            onChangeImmersion={setImmersion}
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
            {/* Top HUD row: Seat, Optical Telemetry & Source attribution on left, XR readiness pill on right */}
            <div className="bs-hud-row">
              <div className="bs-hud-card" data-testid="hud-seat-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="bs-hud-title">
                    {dollhouseMode
                      ? '1:20 Tabletop Dollhouse'
                      : props.zoomedSeatId
                        ? `First-person · Seat ${props.zoomedSeatId}`
                        : '3D Venue Overview'}
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '2px 7px',
                      borderRadius: 999,
                      border: `1px solid ${preset.accentColor}55`,
                      color: preset.accentColor,
                      background: 'rgba(15, 19, 32, 0.72)',
                    }}
                  >
                    {preset.label}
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

                {activeMetrics && (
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
                )}

                <div className="bs-hud-inline-actions">
                  <button
                    type="button"
                    className={`bs-hud-chip-btn${crowdMode !== 'off' ? ' bs-hud-chip-btn-active' : ''}`}
                    onClick={handleCycleCrowd}
                    aria-label={`Audience mode: ${crowdModeLabel(crowdMode, props.grid.venueTemplate)}. Click to cycle.`}
                    data-testid="toggle-crowd"
                  >
                    <UsersIcon size={12} />
                    {crowdModeLabel(crowdMode, props.grid.venueTemplate)}
                  </button>
                  {crowdMode !== 'off' && activeObstruction?.label && (
                    <span
                      className={`bs-hud-occlusion-pill${activeObstruction.occludedPct === 0 ? ' bs-hud-occlusion-clear' : ''}`}
                      data-testid="crowd-obstruction-pill"
                    >
                      {activeObstruction.label}
                    </span>
                  )}
                  {props.zoomedSeatId && upgradeCandidate && props.onToggleCompare && (
                    <button
                      type="button"
                      className="bs-hud-chip-btn bs-hud-chip-btn-upgrade"
                      onClick={handleCompareUpgrade}
                      aria-label={`Compare better seat ${upgradeCandidate.seatId} (+${upgradeCandidate.scoreDelta})`}
                      data-testid="compare-upgrade-seat"
                    >
                      <SparkleUpIcon size={12} />
                      Compare {upgradeCandidate.seatId} (+{upgradeCandidate.scoreDelta})
                    </button>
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

            {/* Bottom centered Meta Horizon OS floating control dock + hover preview pill + drag hint + window grab bar */}
            <div className="bs-horizon-dock-wrap">
              {hoveredSeat && hoveredScore && hoveredMetrics && (
                <div className="bs-hud-hover-pill" role="status" data-testid="seat-hover-pill">
                  <strong>Seat {hoveredSeat.id}</strong>
                  <span>· {hoveredScore.score}/100</span>
                  <span>· {hoveredMetrics.screenFovDeg}° FOV</span>
                  <span>· {hoveredMetrics.thxBand}</span>
                  <span className="bs-hud-label-desktop">· Click to sit</span>
                </div>
              )}

              {!hoveredSeat && props.zoomedSeatId && !dollhouseMode && !dragHintDismissed && (
                <div className="bs-hud-drag-hint" data-testid="drag-look-hint">
                  Drag to look around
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
