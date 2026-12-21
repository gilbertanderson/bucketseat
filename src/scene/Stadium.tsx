import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { CanvasTexture, Color, DoubleSide, FrontSide, Group, Mesh, MeshStandardMaterial, SRGBColorSpace } from 'three';
import { BOARDS, FIELD, STADIUM_BOWL, UPPER_BASE, UPPER_HALF_X, UPPER_Y0 } from '../data/stadium';
import { grow } from '../data/bowl';
import { EVENT_BY_ID } from '../data/events';
import { useStore } from '../store';
import { HALL } from './palette';
import { loopBand, loopWall, tieredBowl } from './bowlGeometry';
import { FeedCameras } from './FeedCameras';
import { Screen, type SceneProps } from './Hall';
import { Seats } from './Seats';

const SURROUND = { halfX: FIELD.halfL + 4, halfZ: FIELD.halfW + 5 };

/** Mowed stripes, yard lines and numbers, hash marks and painted end zones. */
function fieldTexture(hue: number) {
  const m = 12; // pixels per meter
  const W = Math.round(SURROUND.halfX * 2 * m);
  const H = Math.round(SURROUND.halfZ * 2 * m);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const X = (x: number) => W / 2 + x * m;
  const Y = (z: number) => H / 2 + z * m;
  g.fillStyle = '#2f6b2c';
  g.fillRect(0, 0, W, H);
  const yd = 0.9144;
  const goal = FIELD.halfL - FIELD.endZone;
  for (let i = -10; i < 10; i++) {
    g.fillStyle = i % 2 ? '#2f6f2d' : '#367a33';
    g.fillRect(X(i * 5 * yd), Y(-FIELD.halfW), 5 * yd * m, FIELD.halfW * 2 * m);
  }
  const end = `hsl(${Math.round(hue * 360)}, 60%, 32%)`;
  g.fillStyle = end;
  g.fillRect(X(-FIELD.halfL), Y(-FIELD.halfW), FIELD.endZone * m, FIELD.halfW * 2 * m);
  g.fillRect(X(goal), Y(-FIELD.halfW), FIELD.endZone * m, FIELD.halfW * 2 * m);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 0.12 * m;
  g.strokeRect(X(-FIELD.halfL), Y(-FIELD.halfW), FIELD.halfL * 2 * m, FIELD.halfW * 2 * m);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let yard = -50; yard <= 50; yard += 5) {
    const x = X((yard / 50) * goal);
    g.fillRect(x - 0.06 * m, Y(-FIELD.halfW), 0.12 * m, FIELD.halfW * 2 * m);
    if (yard % 10 === 0 && Math.abs(yard) < 50) {
      g.font = `700 ${1.8 * m}px Inter, sans-serif`;
      const label = String(50 - Math.abs(yard));
      // Numbers read upright from the nearer sideline, as on a real field.
      g.fillText(label, x, Y(FIELD.halfW - 8));
      g.save();
      g.translate(x, Y(-FIELD.halfW + 8));
      g.rotate(Math.PI);
      g.fillText(label, 0, 0);
      g.restore();
    }
  }
  for (let yard = -49; yard <= 49; yard++) {
    const x = X((yard / 50) * goal);
    for (const z of [-FIELD.halfW, -2.82, 2.82, FIELD.halfW]) g.fillRect(x - 0.05 * m, Y(z) - (z < 0 ? 0 : 0.6 * m), 0.1 * m, 0.6 * m);
  }
  g.font = `800 ${4.2 * m}px Inter, sans-serif`;
  g.fillStyle = 'rgba(255,255,255,0.9)';
  for (const [side, name] of [[-1, 'STALLIONS'], [1, 'MARINERS']] as const) {
    g.save();
    g.translate(X(side * (goal + FIELD.endZone / 2)), Y(0));
    g.rotate(side * -Math.PI / 2);
    g.fillText(name, 0, 0);
    g.restore();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Two lines of eleven at the line of scrimmage, and a ball that gets snapped and thrown. */
function Play({ hue }: { hue: number }) {
  const motion = !useStore((s) => s.reducedMotion);
  const players = useRef<Group[]>([]);
  const ball = useRef<Mesh>(null);
  const mats = useMemo(() => [new MeshStandardMaterial({ color: '#f1ece2', roughness: 0.6 }), new MeshStandardMaterial({ color: new Color().setHSL(hue, 0.7, 0.42), roughness: 0.6 })], [hue]);
  const spots = useMemo(() => Array.from({ length: 22 }, (_, i) => {
    const team = i < 11 ? 0 : 1;
    const k = i % 11;
    const line = k < 7;
    return { team, x: (team ? 1 : -1) * (line ? 0.9 : 4 + (k % 2) * 3), z: line ? (k - 3) * 1.4 : (k - 8.5) * 6 };
  }), []);
  useFrame(({ clock }) => {
    const t = motion ? clock.elapsedTime % 6 : 1;
    const live = Math.max(0, t - 1.5); // snap at 1.5 s
    players.current.forEach((g, i) => {
      if (!g) return;
      const s = spots[i];
      const push = s.team === 0 ? 1 : -1;
      g.position.set(s.x + push * Math.min(live, 3) * (Math.abs(s.x) > 2 ? 2.2 : 0.4), 0, s.z + (Math.abs(s.x) > 2 ? Math.sin(live + i) * live * 0.8 : 0));
      g.rotation.y = s.team === 0 ? -Math.PI / 2 : Math.PI / 2;
    });
    if (ball.current) {
      const k = Math.min(1, live / 2.2);
      ball.current.position.set(-3 + k * 24, 1.2 + Math.sin(k * Math.PI) * 9, k * 6);
    }
  });
  return (
    <group>
      {spots.map((s, i) => (
        <group key={i} ref={(g) => { if (g) players.current[i] = g; }}>
          <mesh position={[0, 0.95, 0]} material={mats[s.team]}>
            <capsuleGeometry args={[0.32, 1.1, 4, 10]} />
          </mesh>
          <mesh position={[0, 1.9, 0]} material={mats[s.team]}>
            <sphereGeometry args={[0.2, 14, 10]} />
          </mesh>
        </group>
      ))}
      <mesh ref={ball} scale={[1.6, 1, 1]}>
        <sphereGeometry args={[0.14, 14, 10]} />
        <meshStandardMaterial color="#7a3e18" roughness={0.7} />
      </mesh>
    </group>
  );
}

const onSideline = (p: { x: number }) => Math.abs(p.x) <= UPPER_HALF_X;

export function Stadium({ feedSource = false, interactive = true, dragGuard, mini = false }: SceneProps) {
  const eventId = useStore((s) => s.eventId);
  const hue = EVENT_BY_ID.get(eventId)!.hue;
  const field = useMemo(() => fieldTexture(hue), [hue]);
  const L = STADIUM_BOWL.lower;
  const U = STADIUM_BOWL.upper;
  const geo = useMemo(() => {
    const lowerTop = L.y0 + (L.rows - 1) * L.rise;
    const lowerBack = grow(L.base, L.rows * L.rowDepth);
    const upperBack = grow(UPPER_BASE, U.rows * U.rowDepth);
    return {
      lower: tieredBowl(L.base, L.rows, L.rowDepth, L.y0, L.rise),
      wall: loopWall(L.base, 0, L.y0),
      backLower: loopWall(lowerBack, 0, lowerTop + 3),
      upper: tieredBowl(UPPER_BASE, U.rows, U.rowDepth, UPPER_Y0, U.rise, onSideline),
      underside: loopBand(UPPER_BASE, upperBack, U.underside, onSideline),
      fascia: loopWall(UPPER_BASE, U.underside, UPPER_Y0, onSideline),
      backUpper: loopWall(upperBack, lowerTop, UPPER_Y0 + U.rows * U.rise + 4, onSideline),
    };
  }, [L, U]);
  const floorMat = useMemo(() => new MeshStandardMaterial({ color: HALL.floor, roughness: 0.95, side: DoubleSide }), []);
  const riserMat = useMemo(() => new MeshStandardMaterial({ color: HALL.riser, roughness: 0.9, side: DoubleSide }), []);
  const wallMat = useMemo(() => new MeshStandardMaterial({ color: HALL.wall, roughness: 1, side: DoubleSide }), []);
  // Outer walls face inward only, so the overview camera can see in from outside.
  const outerMat = useMemo(() => new MeshStandardMaterial({ color: HALL.wall, roughness: 1, side: FrontSide }), []);
  const ribbon = useMemo(() => new MeshStandardMaterial({ color: '#000000', emissive: new Color().setHSL(hue, 0.8, 0.5), emissiveIntensity: 0.8, side: DoubleSide }), [hue]);
  const goal = FIELD.halfL;

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 0]} material={floorMat}>
        <planeGeometry args={[220, 160]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, 0]}>
        <planeGeometry args={[SURROUND.halfX * 2, SURROUND.halfZ * 2]} />
        <meshStandardMaterial map={field} roughness={0.95} />
      </mesh>
      <mesh geometry={geo.lower} material={floorMat} />
      <mesh geometry={geo.wall} material={ribbon} />
      <mesh geometry={geo.backLower} material={outerMat} />
      <mesh geometry={geo.upper} material={riserMat} />
      <mesh geometry={geo.underside} material={wallMat} />
      <mesh geometry={geo.fascia} material={ribbon} />
      <mesh geometry={geo.backUpper} material={outerMat} />
      {/* Goalposts */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * goal, 0, 0]}>
          <mesh position={[0, 1.6, 0]}>
            <cylinderGeometry args={[0.1, 0.1, 3.2, 10]} />
            <meshStandardMaterial color="#f2d43b" />
          </mesh>
          <mesh position={[0, 3.05, 0]} rotation-x={Math.PI / 2}>
            <cylinderGeometry args={[0.07, 0.07, 5.64, 10]} />
            <meshStandardMaterial color="#f2d43b" />
          </mesh>
          {[-1, 1].map((z) => (
            <mesh key={z} position={[0, 6.1, z * 2.82]}>
              <cylinderGeometry args={[0.06, 0.06, 6.1, 10]} />
              <meshStandardMaterial color="#f2d43b" />
            </mesh>
          ))}
        </group>
      ))}
      {/* End-zone video boards */}
      {BOARDS.map((b) => (
        <group key={b.side} position={[b.x, (b.y0 + b.y1) / 2, 0]} rotation-y={b.side > 0 ? -Math.PI / 2 : Math.PI / 2}>
          <mesh position={[0, -(b.y1 - b.y0) / 2 - 8, -0.6]}>
            <boxGeometry args={[2, 16, 1]} />
            <meshStandardMaterial color="#1a1622" />
          </mesh>
          <Screen w={b.halfZ * 2} h={b.y1 - b.y0} />
        </group>
      ))}
      {/* Light towers */}
      {[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([sx, sz]) => (
        <group key={`${sx}${sz}`} position={[sx * 72, 0, sz * 50]}>
          <mesh position={[0, 24, 0]}>
            <cylinderGeometry args={[0.6, 0.9, 48, 8]} />
            <meshStandardMaterial color="#1c1828" />
          </mesh>
          <mesh position={[0, 49, 0]} rotation-y={Math.atan2(sx, sz)}>
            <boxGeometry args={[9, 4, 0.6]} />
            <meshStandardMaterial color="#000000" emissive="#fff6e0" emissiveIntensity={1.6} />
          </mesh>
        </group>
      ))}
      <Play hue={hue} />
      <Seats key="stadium" interactive={interactive} dragGuard={dragGuard} />
      {!mini && <hemisphereLight args={['#aab4d8', '#1a1524', 2.2]} />}
      {!mini && <ambientLight intensity={0.6} color="#d8d2ee" />}
      {!mini && <directionalLight position={[40, 90, 30]} intensity={2.4} color="#fff1dc" />}
      {!mini && <directionalLight position={[-40, 70, -30]} intensity={1.2} color="#dfe6ff" />}
      {feedSource && <FeedCameras />}
    </group>
  );
}
