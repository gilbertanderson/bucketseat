import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { SeatCell, SeatMapGrid } from '../../shared/schema';

interface Props {
  grid: SeatMapGrid;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  onSelectSeat: (seatId: string) => void;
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

function CameraRig({
  grid,
  zoomedSeatId,
}: {
  grid: SeatMapGrid;
  zoomedSeatId: string | null;
}) {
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
    () => new THREE.Vector3(0, 1.6 + grid.rows * 0.12, FIRST_ROW_Z + (grid.rows * ROW_SPACING) * 0.35),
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

function Auditorium({ grid, selectedSeatIds, onSelectSeat }: Omit<Props, 'zoomedSeatId'>) {
  const selected = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const width = Math.max(11, grid.cols * COL_SPACING + 2.4);
  const depth = FIRST_ROW_Z + grid.rows * ROW_SPACING + 2.4;
  const isStage = grid.venueTemplate !== 'cinema';
  const screenW = Math.min(width - 1.6, isStage ? 11 : 10.6);
  const screenH = isStage ? 4.2 : 4.8;

  const seats = useMemo(() => grid.cells.filter((c) => c.state !== 'aisle'), [grid.cells]);

  return (
    <group>
      {/* Ambient + warm stage/screen glow */}
      <ambientLight intensity={0.48} />
      <directionalLight position={[0, 12, 8]} intensity={0.7} />
      <pointLight position={[0, 4.2, 1.2]} intensity={1.8} distance={24} color={isStage ? '#ffb866' : '#8ec5ff'} />

      {/* Floor & stepped risers */}
      <mesh position={[0, -0.05, depth / 2 - 1]} receiveShadow>
        <boxGeometry args={[width + 1, 0.1, depth + 2]} />
        <meshStandardMaterial color="#14151a" roughness={0.9} />
      </mesh>
      {Array.from({ length: grid.rows }, (_, r) => (
        <mesh key={r} position={[0, (r * ROW_RISE) / 2, FIRST_ROW_Z + r * ROW_SPACING]}>
          <boxGeometry args={[width - 0.6, Math.max(0.18, r * ROW_RISE + 0.18), ROW_SPACING - 0.04]} />
          <meshStandardMaterial color="#1c1d24" roughness={0.85} />
        </mesh>
      ))}

      {/* Side & back walls */}
      <mesh position={[-width / 2, 4.4, depth / 2 - 1]}>
        <boxGeometry args={[0.2, 9, depth + 2]} />
        <meshStandardMaterial color="#101116" roughness={0.95} />
      </mesh>
      <mesh position={[width / 2, 4.4, depth / 2 - 1]}>
        <boxGeometry args={[0.2, 9, depth + 2]} />
        <meshStandardMaterial color="#101116" roughness={0.95} />
      </mesh>

      {/* Screen or Stage */}
      {isStage ? (
        <group position={[0, 0.7, -0.4]}>
          <mesh>
            <boxGeometry args={[screenW, 1.4, 3.2]} />
            <meshStandardMaterial color="#252230" roughness={0.75} />
          </mesh>
          <mesh position={[0, 3.1, -1.3]}>
            <planeGeometry args={[screenW * 0.88, screenH]} />
            <meshStandardMaterial color="#23324d" emissive="#2a558c" emissiveIntensity={0.65} />
          </mesh>
        </group>
      ) : (
        <group position={[0, 3.25, -0.5]}>
          <mesh>
            <boxGeometry args={[screenW + 0.5, screenH + 0.5, 0.14]} />
            <meshStandardMaterial color="#090a0d" />
          </mesh>
          <mesh position={[0, 0, 0.09]}>
            <planeGeometry args={[screenW, screenH]} />
            <meshStandardMaterial color="#dbeafe" emissive="#7bb3ff" emissiveIntensity={0.52} roughness={0.35} />
          </mesh>
        </group>
      )}

      {/* Interactive seats */}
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
            {/* Seat cushion */}
            <mesh position={[0, 0.22, 0]}>
              <boxGeometry args={[SEAT_W, 0.18, SEAT_D]} />
              <meshStandardMaterial
                color={color}
                emissive={isSel ? '#6cb2ff' : '#000000'}
                emissiveIntensity={isSel ? 0.5 : 0}
                roughness={0.5}
              />
            </mesh>
            {/* Seat backrest */}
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

/**
 * Lazy-loaded procedural 3D cinema / concert auditorium.
 * Selecting any open seat immediately glides the camera to that seat's seated first-person view.
 */
export default function Cinema3DViewer({ grid, selectedSeatIds, zoomedSeatId, onSelectSeat }: Props) {
  return (
    <div
      className="cinema3d-frame"
      data-testid="cinema-3d-viewer"
      data-zoomed-seat={zoomedSeatId ?? ''}
      style={{ width: '100%', height: 320, borderRadius: 12, overflow: 'hidden', background: '#0b0c10', position: 'relative' }}
    >
      <Canvas
        dpr={[1, 1.5]}
        camera={{ fov: 54, near: 0.1, far: 120, position: [0, 9.5, FIRST_ROW_Z + grid.rows * ROW_SPACING + 4.8] }}
        gl={{ antialias: true }}
      >
        <color attach="background" args={['#0b0c10']} />
        <Auditorium grid={grid} selectedSeatIds={selectedSeatIds} onSelectSeat={onSelectSeat} />
        <CameraRig grid={grid} zoomedSeatId={zoomedSeatId} />
      </Canvas>
    </div>
  );
}
