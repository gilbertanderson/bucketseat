import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { CanvasTexture, Color, DoubleSide, FrontSide, Group, Mesh, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { ARENA_BOWL, COURT, HOOPS, SCOREBOARD } from '../data/arena';
import { grow } from '../data/bowl';
import { EVENT_BY_ID } from '../data/events';
import { useStore } from '../store';
import { HALL } from './palette';
import { loopBand, loopWall, tieredBowl } from './bowlGeometry';
import { FeedCameras } from './FeedCameras';
import { Screen, type SceneProps } from './Hall';
import { Seats } from './Seats';

/** Hardwood with the lines of a pro court, painted keys in the home team's color. */
function courtTexture(hue: number) {
  const W = 1433;
  const H = 762;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const m = W / (COURT.halfL * 2); // pixels per meter
  g.fillStyle = '#c8955a';
  g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 9) {
    g.fillStyle = y % 18 ? 'rgba(90,50,20,0.06)' : 'rgba(255,230,190,0.05)';
    g.fillRect(0, y, W, 4);
  }
  const key = `hsl(${Math.round(hue * 360)}, 65%, 38%)`;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 0.05 * m;
  const X = (x: number) => W / 2 + x * m;
  const Y = (z: number) => H / 2 + z * m;
  g.strokeRect(2, 2, W - 4, H - 4);
  g.beginPath();
  g.moveTo(X(0), 0);
  g.lineTo(X(0), H);
  g.stroke();
  g.beginPath();
  g.arc(X(0), Y(0), 1.83 * m, 0, Math.PI * 2);
  g.stroke();
  for (const side of [-1, 1]) {
    const base = side * COURT.halfL;
    const lane = 4.88 * m;
    g.fillStyle = key;
    g.fillRect(side < 0 ? 0 : X(base - side * 5.8), Y(-2.44), 5.8 * m, lane);
    g.strokeRect(side < 0 ? 0 : X(base - side * 5.8), Y(-2.44), 5.8 * m, lane);
    g.beginPath();
    g.arc(X(base - side * 5.8), Y(0), 1.83 * m, 0, Math.PI * 2);
    g.stroke();
    // three-point line: straight in the corners, then the arc
    const hoop = X(base - side * 1.575);
    g.beginPath();
    g.moveTo(X(base), Y(-6.71));
    g.lineTo(X(base - side * 4.27), Y(-6.71));
    const a = Math.asin(6.71 / 7.24);
    if (side < 0) g.arc(hoop, Y(0), 7.24 * m, -a, a);
    else g.arc(hoop, Y(0), 7.24 * m, Math.PI + a, Math.PI - a, true);
    g.lineTo(X(base), Y(6.71));
    g.stroke();
  }
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.font = `700 ${0.9 * m}px Inter, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('CAPROCK', X(0), Y(0));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const TEAM = ['#e9e3f2', '#c0392b'];

/** Ten players running the floor and a ball, on a shared clock. */
function Play({ hue }: { hue: number }) {
  const motion = !useStore((s) => s.reducedMotion);
  const players = useRef<Group[]>([]);
  const ball = useRef<Mesh>(null);
  const mats = useMemo(() => TEAM.map((c, i) => new MeshStandardMaterial({ color: i ? new Color().setHSL(hue, 0.7, 0.45) : c, roughness: 0.6 })), [hue]);
  const spots = useMemo(() => Array.from({ length: 10 }, (_, i) => ({ team: i % 2, lane: (i % 5) - 2, phase: i * 0.7 })), []);
  useFrame(({ clock }) => {
    const t = motion ? clock.elapsedTime : 2;
    // Possession flips every 8 seconds: everyone runs toward the other basket.
    const dir = Math.sin(t * Math.PI / 8);
    players.current.forEach((g, i) => {
      if (!g) return;
      const s = spots[i];
      const x = dir * 8 + Math.sin(t * 1.3 + s.phase) * 2.2 + (s.team ? 0.8 : -0.8);
      const z = s.lane * 2.6 + Math.cos(t * 1.1 + s.phase) * 0.9;
      g.position.set(x, motion ? Math.abs(Math.sin(t * 6 + i)) * 0.05 : 0, z);
      g.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
    });
    if (ball.current) {
      ball.current.position.set(dir * 8 + Math.sin(t * 1.3) * 2.2, 0.15 + Math.abs(Math.sin(t * 5)) * 0.9, Math.cos(t * 1.1) * 0.9);
    }
  });
  return (
    <group>
      {spots.map((s, i) => (
        <group key={i} ref={(g) => { if (g) players.current[i] = g; }}>
          <mesh position={[0, 1.05, 0]} material={mats[s.team]}>
            <capsuleGeometry args={[0.24, 1.3, 4, 10]} />
          </mesh>
          <mesh position={[0, 2.05, 0]} material={mats[s.team]}>
            <sphereGeometry args={[0.15, 14, 10]} />
          </mesh>
        </group>
      ))}
      <mesh ref={ball}>
        <sphereGeometry args={[0.12, 16, 12]} />
        <meshStandardMaterial color="#d35400" roughness={0.7} />
      </mesh>
    </group>
  );
}

export function Arena({ feedSource = false, interactive = true, dragGuard, mini = false }: SceneProps) {
  const eventId = useStore((s) => s.eventId);
  const hue = EVENT_BY_ID.get(eventId)!.hue;
  const court = useMemo(() => courtTexture(hue), [hue]);
  const L = ARENA_BOWL.lower;
  const U = ARENA_BOWL.upper;
  const geo = useMemo(() => {
    const lowerTop = L.y0 + (L.rows - 1) * L.rise;
    const lowerBack = grow(L.base, L.rows * L.rowDepth);
    return {
      lower: tieredBowl(L.base, L.rows, L.rowDepth, L.y0, L.rise),
      courtWall: loopWall(L.base, 0, L.y0),
      concourse: loopBand(lowerBack, U.base, lowerTop),
      fascia: loopWall(U.base, lowerTop, U.y0),
      upper: tieredBowl(U.base, U.rows, U.rowDepth, U.y0, U.rise),
      back: loopWall(grow(U.base, U.rows * U.rowDepth), 0, U.y0 + U.rows * U.rise + 6),
    };
  }, [L, U]);
  const floorMat = useMemo(() => new MeshStandardMaterial({ color: HALL.floor, roughness: 0.95, side: DoubleSide }), []);
  const riserMat = useMemo(() => new MeshStandardMaterial({ color: HALL.riser, roughness: 0.9, side: DoubleSide }), []);
  const wallMat = useMemo(() => new MeshStandardMaterial({ color: HALL.wall, roughness: 1, side: DoubleSide }), []);
  // Outer walls face inward only, so the overview camera can see in from outside.
  const outerMat = useMemo(() => new MeshStandardMaterial({ color: HALL.wall, roughness: 1, side: FrontSide }), []);
  const ribbon = useMemo(() => new MeshStandardMaterial({ color: '#000000', emissive: new Color().setHSL(hue, 0.85, 0.5), emissiveIntensity: 0.9, side: DoubleSide }), [hue]);
  const sb = SCOREBOARD;

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]} material={floorMat}>
        <planeGeometry args={[COURT.halfL * 2 + 8, COURT.halfW * 2 + 8]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.005, 0]}>
        <planeGeometry args={[COURT.halfL * 2, COURT.halfW * 2]} />
        <meshStandardMaterial map={court} roughness={0.35} metalness={0.05} />
      </mesh>
      <mesh geometry={geo.lower} material={floorMat} />
      <mesh geometry={geo.courtWall} material={ribbon} />
      <mesh geometry={geo.concourse} material={riserMat} />
      <mesh geometry={geo.fascia} material={ribbon} />
      <mesh geometry={geo.upper} material={riserMat} />
      <mesh geometry={geo.back} material={outerMat} />
      {HOOPS.map((h) => (
        <group key={h.side}>
          <mesh position={[h.pole.x, 1.6, 0]}>
            <boxGeometry args={[1, 3.2, 1.1]} />
            <meshStandardMaterial color="#20202a" roughness={0.7} />
          </mesh>
          <mesh position={[(h.pole.x + h.x) / 2, 3.35, 0]}>
            <boxGeometry args={[Math.abs(h.pole.x - h.x), 0.18, 0.25]} />
            <meshStandardMaterial color="#2c2c38" />
          </mesh>
          <mesh position={[h.x, 3.42, 0]} rotation-y={Math.PI / 2}>
            <planeGeometry args={[1.83, 1.07]} />
            <meshStandardMaterial color="#ffffff" transparent opacity={0.28} side={DoubleSide} />
          </mesh>
          <mesh position={[h.x - h.side * 0.38, 3.05, 0]} rotation-x={Math.PI / 2}>
            <torusGeometry args={[0.23, 0.02, 8, 24]} />
            <meshStandardMaterial color="#e2571e" metalness={0.3} />
          </mesh>
        </group>
      ))}
      {/* Center-hung scoreboard with the broadcast on all four faces */}
      <group position={[0, (sb.y0 + sb.y1) / 2, 0]}>
        <mesh>
          <boxGeometry args={[sb.halfX * 2, sb.y1 - sb.y0, sb.halfZ * 2]} />
          <meshStandardMaterial color="#0c0b10" />
        </mesh>
        <Screen w={sb.halfX * 2 - 0.4} h={sb.y1 - sb.y0 - 0.5} position={[0, 0, sb.halfZ + 0.04]} />
        <Screen w={sb.halfX * 2 - 0.4} h={sb.y1 - sb.y0 - 0.5} position={[0, 0, -sb.halfZ - 0.04]} rotation-y={Math.PI} />
        <Screen w={sb.halfZ * 2 - 0.4} h={sb.y1 - sb.y0 - 0.5} position={[sb.halfX + 0.04, 0, 0]} rotation-y={Math.PI / 2} />
        <Screen w={sb.halfZ * 2 - 0.4} h={sb.y1 - sb.y0 - 0.5} position={[-sb.halfX - 0.04, 0, 0]} rotation-y={-Math.PI / 2} />
      </group>
      <mesh position={[0, sb.y1 + 6, 0]} rotation-x={Math.PI / 2}>
        <planeGeometry args={[110, 90]} />
        <meshStandardMaterial color="#0d0b13" />
      </mesh>
      <Play hue={hue} />
      <Seats key="arena" interactive={interactive} dragGuard={dragGuard} />
      {!mini && <hemisphereLight args={['#c9c2e6', '#1a1524', 1.6]} />}
      {!mini && <ambientLight intensity={0.45} color="#d8d2ee" />}
      {!mini && <spotLight position={[0, 24, 0]} angle={0.85} penumbra={0.5} intensity={900} distance={60} decay={1.6} color="#fff1dc" target-position={[0, 0, 0]} />}
      {feedSource && <FeedCameras />}
    </group>
  );
}
