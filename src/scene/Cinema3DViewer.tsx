import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { createXRStore, useXR, useXRInputSourceState, XR, XROrigin } from '@react-three/xr';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { scoreSeatCell } from '../../shared/scoring';
import type { SeatCell, SeatMapGrid } from '../../shared/schema';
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

export type VRSupport = 'checking' | 'vr' | 'none' | 'no-webxr';

export function useVRSupport(): VRSupport {
  const [support, setSupport] = useState<VRSupport>('checking');
  useEffect(() => {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr || typeof xr.isSessionSupported !== 'function') {
      setSupport('no-webxr');
      return;
    }
    let alive = true;
    xr.isSessionSupported('immersive-vr')
      .then((ok) => alive && setSupport(ok ? 'vr' : 'none'))
      .catch(() => alive && setSupport('none'));
    return () => {
      alive = false;
    };
  }, []);
  return support;
}

interface Props {
  grid: SeatMapGrid;
  venueName: string;
  showTitle: string;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  onSelectSeat: (seatId: string) => void;
  onPickBest: () => void;
  onExitZoom: () => void;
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

function seatColor(cell: SeatCell, isSelected: boolean): string {
  if (isSelected) return '#ffffff';
  if (cell.state !== 'open') return '#2e2a38';
  if (cell.kind === 'wheelchair') return '#009E73';
  if (cell.kind === 'premium') return '#E69F00';
  return '#56B4E9';
}

function FlatCameraRig({ grid, zoomedSeatId }: { grid: SeatMapGrid; zoomedSeatId: string | null }) {
  const { camera } = useThree();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);
  const reducedMotion = useMemo(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const screenTarget = useMemo(() => new THREE.Vector3(0, 3.1, -0.4), []);
  const overviewPos = useMemo(
    () => new THREE.Vector3(0, 6.2 + grid.rows * 0.45, FIRST_ROW_Z + grid.rows * ROW_SPACING + 4.8),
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
    if (zoomedSeatId) {
      const cell = grid.cells.find((c) => c.id === zoomedSeatId);
      if (cell) {
        const [x, y, z] = seatWorldPos(cell, grid.cols);
        goalPos.current.set(x, y + EYE_OFFSET_Y, z);
        goalTarget.current.copy(screenTarget);
        activeTransition.current = true;
        if (reducedMotion) {
          camera.position.copy(goalPos.current);
          controlsRef.current?.target.copy(goalTarget.current);
          controlsRef.current?.update();
          activeTransition.current = false;
        }
        return;
      }
    }
    goalPos.current.copy(overviewPos);
    goalTarget.current.copy(overviewTarget);
    activeTransition.current = true;
    if (reducedMotion) {
      camera.position.copy(goalPos.current);
      controlsRef.current?.target.copy(goalTarget.current);
      controlsRef.current?.update();
      activeTransition.current = false;
    }
  }, [zoomedSeatId, grid, camera, overviewPos, overviewTarget, screenTarget, reducedMotion]);

  useFrame((_, delta) => {
    if (!activeTransition.current) return;
    const alpha = Math.min(1, delta * 5.2);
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
      minDistance={zoomedSeatId ? 0.4 : 4}
      maxDistance={zoomedSeatId ? 14 : 32}
      maxPolarAngle={Math.PI * 0.54}
    />
  );
}

/** Comfort black fade sphere during VR seat teleports so headset visitors never feel camera motion sickness. */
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

/** Floating Meta Quest / PC VR seat-inspector HUD with live source attribution and one-trigger controls. */
function VRSeatHud({
  grid,
  venueName,
  showTitle,
  selectedSeatIds,
  zoomedSeatId,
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
  onPickBest: () => void;
  onExitZoom: () => void;
  hidden: boolean;
  onToggleHidden: () => void;
}) {
  const seat = zoomedSeatId ? grid.cells.find((c) => c.id === zoomedSeatId) ?? null : null;
  const scored = seat ? scoreSeatCell(seat, grid.rows, grid.cols) : null;
  const exitVR = () => {
    void cinemaXrStore.getState().session?.end();
  };

  if (hidden) {
    return <Btn label="Show panel (B/Y)" onClick={onToggleHidden} w={0.22} h={0.055} />;
  }

  return (
    <group>
      <PanelBg w={0.56} h={0.44} />
      <Label position={[-0.25, 0.19, 0.002]} size={0.022} font={FONT.strong} color="#6cb2ff" maxWidth={0.5}>
        {showTitle}
      </Label>
      <Label position={[-0.25, 0.15, 0.002]} size={0.015} color="#a9a9a3" maxWidth={0.5}>
        {venueName}
      </Label>
      <Label position={[-0.25, 0.105, 0.002]} size={0.017} font={FONT.strong} maxWidth={0.5}>
        {seat
          ? `Seated: ${selectedSeatIds.join(', ')} · Sightline ${scored?.score ?? 0}/100`
          : 'Point & pull trigger on any open seat'}
      </Label>
      <Label position={[-0.25, 0.055, 0.002]} size={0.014} color="#ececea" maxWidth={0.5}>
        {scored ? scored.reason : 'Selecting a seat teleports you directly to its view.'}
      </Label>
      <Label position={[-0.25, -0.015, 0.002]} size={0.013} color="#9ccbff" maxWidth={0.5}>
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
      <Btn label="Hide panel" onClick={onToggleHidden} position={[-0.14, -0.165, 0.002]} w={0.23} h={0.05} />
      <Btn label="Exit VR" onClick={exitVR} position={[0.14, -0.165, 0.002]} w={0.23} h={0.05} />
    </group>
  );
}

/** Manages <XROrigin> teleportation, B/Y panel toggle, and comfort fade inside Meta Quest / OpenXR VR. */
function VRRig({
  grid,
  venueName,
  showTitle,
  selectedSeatIds,
  zoomedSeatId,
  onPickBest,
  onExitZoom,
}: Omit<Props, 'onSelectSeat'>) {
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
    // B or Y button toggles the floating panel cleanly inside Quest.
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

  // Face directly toward the screen/stage (-Z) from the seat.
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

function Auditorium({ grid, selectedSeatIds, onSelectSeat }: Pick<Props, 'grid' | 'selectedSeatIds' | 'onSelectSeat'>) {
  const selected = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const width = Math.max(11, grid.cols * COL_SPACING + 2.4);
  const depth = FIRST_ROW_Z + grid.rows * ROW_SPACING + 2.4;
  const isStage = grid.venueTemplate !== 'cinema';
  const screenW = Math.min(width - 1.8, isStage ? 11 : 10.6);
  const screenH = isStage ? 4.2 : 4.6;

  // Subtle procedural cinema screen texture (rich twilight gradient + framing bars) so the screen reads cinematically in 3D/VR.
  const screenTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const g = ctx.createRadialGradient(256, 128, 24, 256, 128, 280);
    g.addColorStop(0, isStage ? '#432d63' : '#2c4a75');
    g.addColorStop(0.55, isStage ? '#1f1633' : '#16243d');
    g.addColorStop(1, '#0b0e17');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    // Subtle letterbox bars + screen label
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, 512, 22);
    ctx.fillRect(0, 234, 512, 22);
    ctx.fillStyle = 'rgba(226, 238, 255, 0.32)';
    ctx.font = '600 18px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(grid.screenLabel, 256, 134);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [grid.screenLabel, isStage]);

  const seats = useMemo(() => grid.cells.filter((c) => c.state !== 'aisle'), [grid.cells]);

  return (
    <group>
      <ambientLight intensity={0.42} />
      <directionalLight position={[0, 12, 9]} intensity={0.55} />
      <pointLight position={[0, 4.2, 1.8]} intensity={2.2} distance={28} color={isStage ? '#ffb866' : '#7eb6ff'} />
      <pointLight position={[-width / 2 + 1.2, 4.2, depth * 0.45]} intensity={1.1} distance={16} color="#e69f00" />
      <pointLight position={[width / 2 - 1.2, 4.2, depth * 0.45]} intensity={1.1} distance={16} color="#e69f00" />

      {/* Floor & stepped stadium risers with subtle illuminated aisle strips */}
      <mesh position={[0, -0.05, depth / 2 - 1]} receiveShadow>
        <boxGeometry args={[width + 1, 0.1, depth + 2]} />
        <meshStandardMaterial color="#121118" roughness={0.92} />
      </mesh>
      {Array.from({ length: grid.rows }, (_, r) => {
        const z = FIRST_ROW_Z + r * ROW_SPACING;
        const topY = r * ROW_RISE + 0.18;
        return (
          <group key={r}>
            <mesh position={[0, (r * ROW_RISE) / 2, z]}>
              <boxGeometry args={[width - 0.6, Math.max(0.18, topY), ROW_SPACING - 0.04]} />
              <meshStandardMaterial color="#1b1824" roughness={0.85} />
            </mesh>
            {/* Warm amber aisle step light */}
            <mesh position={[0, topY + 0.01, z - ROW_SPACING * 0.46]}>
              <boxGeometry args={[0.55, 0.03, 0.05]} />
              <meshStandardMaterial color="#e69f00" emissive="#e69f00" emissiveIntensity={0.85} />
            </mesh>
          </group>
        );
      })}

      {/* Architectural side walls & warm sconces */}
      <mesh position={[-width / 2, 4.4, depth / 2 - 1]}>
        <boxGeometry args={[0.2, 9, depth + 2]} />
        <meshStandardMaterial color="#12101a" roughness={0.95} />
      </mesh>
      <mesh position={[width / 2, 4.4, depth / 2 - 1]}>
        <boxGeometry args={[0.2, 9, depth + 2]} />
        <meshStandardMaterial color="#12101a" roughness={0.95} />
      </mesh>
      {[0.25, 0.55, 0.82].map((frac) => {
        const sz = FIRST_ROW_Z + grid.rows * ROW_SPACING * frac;
        return (
          <group key={frac}>
            <mesh position={[-width / 2 + 0.16, 3.6, sz]}>
              <boxGeometry args={[0.12, 0.85, 0.18]} />
              <meshStandardMaterial color="#f5b841" emissive="#e69f00" emissiveIntensity={0.9} />
            </mesh>
            <mesh position={[width / 2 - 0.16, 3.6, sz]}>
              <boxGeometry args={[0.12, 0.85, 0.18]} />
              <meshStandardMaterial color="#f5b841" emissive="#e69f00" emissiveIntensity={0.9} />
            </mesh>
          </group>
        );
      })}

      {/* Screen or Stage */}
      {isStage ? (
        <group position={[0, 0.7, -0.4]}>
          <mesh>
            <boxGeometry args={[screenW, 1.4, 3.2]} />
            <meshStandardMaterial color="#252035" roughness={0.75} />
          </mesh>
          <mesh position={[0, 0.72, 1.56]}>
            <boxGeometry args={[screenW - 0.4, 0.05, 0.06]} />
            <meshStandardMaterial color="#e69f00" emissive="#e69f00" emissiveIntensity={0.9} />
          </mesh>
          <mesh position={[0, 3.1, -1.3]}>
            <planeGeometry args={[screenW * 0.88, screenH]} />
            <meshStandardMaterial map={screenTex ?? undefined} color="#ffffff" emissive="#2a558c" emissiveIntensity={0.45} />
          </mesh>
        </group>
      ) : (
        <group position={[0, 3.25, -0.5]}>
          {/* Dark matte cinema proscenium frame */}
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
              emissiveIntensity={0.35}
              roughness={0.4}
            />
          </mesh>
        </group>
      )}

      {seats.map((cell) => {
        const [x, y, z] = seatWorldPos(cell, grid.cols);
        const isSel = selected.has(cell.id);
        const color = seatColor(cell, isSel);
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
                emissive={isSel ? '#6cb2ff' : '#000000'}
                emissiveIntensity={isSel ? 0.5 : 0}
                roughness={0.5}
              />
            </mesh>
            <mesh position={[0, 0.54, SEAT_D * 0.36]}>
              <boxGeometry args={[SEAT_W, 0.54, 0.14]} />
              <meshStandardMaterial
                color={color}
                emissive={isSel ? '#6cb2ff' : '#000000'}
                emissiveIntensity={isSel ? 0.45 : 0}
                roughness={0.55}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function SceneContent(props: Props) {
  const inXR = useXR((s) => s.mode != null);
  return (
    <>
      <color attach="background" args={['#0b0910']} />
      <Auditorium grid={props.grid} selectedSeatIds={props.selectedSeatIds} onSelectSeat={props.onSelectSeat} />
      {inXR ? (
        <VRRig
          grid={props.grid}
          venueName={props.venueName}
          showTitle={props.showTitle}
          selectedSeatIds={props.selectedSeatIds}
          zoomedSeatId={props.zoomedSeatId}
          onPickBest={props.onPickBest}
          onExitZoom={props.onExitZoom}
        />
      ) : (
        <FlatCameraRig grid={props.grid} zoomedSeatId={props.zoomedSeatId} />
      )}
    </>
  );
}

const VR_NOTES: Record<VRSupport, string> = {
  checking: 'Checking for a VR headset…',
  vr: 'Headset ready. Enter VR to sit at true scale; point & trigger any open seat.',
  none: 'No headset detected. Open in Meta Quest Browser or Chrome/Edge with OpenXR.',
  'no-webxr': 'Desktop/mobile 3D view. Open in Meta Quest Browser for immersive VR.',
};

/**
 * Lazy-loaded procedural 3D cinema / concert auditorium supporting:
 * - Desktop & mobile web (select any open seat to smoothly zoom into its first-person view)
 * - Meta Quest & PC VR via WebXR (Enter VR teleports into the selected seat at true scale, with trigger seat-picking)
 */
export default function Cinema3DViewer(props: Props) {
  const support = useVRSupport();
  const [vrError, setVrError] = useState<string | null>(null);

  // Synchronous click handler required by WebXR user-gesture policy on Meta Quest & Chrome.
  const handleEnterVR = () => {
    setVrError(null);
    cinemaXrStore.enterVR().catch((err: Error) => setVrError(err?.message || 'Could not start VR session'));
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, gap: 0.75, flexWrap: 'wrap' }}>
        <Chip
          size="small"
          color={props.zoomedSeatId ? 'primary' : 'default'}
          label={props.zoomedSeatId ? `First-person view · Seat ${props.zoomedSeatId}` : '3D Auditorium overview'}
        />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          {props.zoomedSeatId && (
            <Button size="small" variant="outlined" onClick={props.onExitZoom} sx={{ minHeight: 36, px: 1.25 }}>
              Overview (Esc)
            </Button>
          )}
          <Button
            size="small"
            variant="contained"
            disabled={support !== 'vr'}
            onClick={handleEnterVR}
            data-testid="enter-vr-button"
            sx={{ minHeight: 36, px: 1.5 }}
          >
            Enter VR
          </Button>
        </Box>
      </Box>

      <div
        className="cinema3d-frame"
        data-testid="cinema-3d-viewer"
        data-zoomed-seat={props.zoomedSeatId ?? ''}
        style={{
          width: '100%',
          height: 320,
          borderRadius: 12,
          overflow: 'hidden',
          background: '#0b0910',
          position: 'relative',
          touchAction: 'none',
        }}
      >
        <Canvas
          dpr={[1, 1.5]}
          camera={{ fov: 54, near: 0.1, far: 120, position: [0, 9.5, FIRST_ROW_Z + props.grid.rows * ROW_SPACING + 4.8] }}
          gl={{ antialias: true }}
        >
          <XR store={cinemaXrStore}>
            <SceneContent {...props} />
          </XR>
        </Canvas>
      </div>

      <Typography
        variant="caption"
        color={vrError ? 'error' : 'text.secondary'}
        data-testid="vr-status-note"
        sx={{ display: 'block', mt: 0.75 }}
      >
        {vrError ? `Could not start VR: ${vrError}` : VR_NOTES[support]}
      </Typography>
    </Box>
  );
}
