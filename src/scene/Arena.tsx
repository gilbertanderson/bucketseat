import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  CanvasTexture,
  Color,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import { ARENA_BOWL, COURT, HOOPS, SCOREBOARD } from '../data/arena';
import { grow, loopPoint, perimeter, type RoundedRect } from '../data/bowl';
import { EVENT_BY_ID } from '../data/events';
import { useStore } from '../store';
import { HALL } from './palette';
import { loopBand, loopWall, tieredBowl } from './bowlGeometry';
import { FeedCameras } from './FeedCameras';
import { Screen, type SceneProps } from './Hall';
import { Seats } from './Seats';

/** Pro NBA maple hardwood court with multi-tone planks, matte charcoal-black painted keys, and crisp regulation markings. */
function courtTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = 1433;
  const H = 762;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const m = W / (COURT.halfL * 2); // pixels per meter
  const X = (x: number) => W / 2 + x * m;
  const Y = (z: number) => H / 2 + z * m;

  // Base warm maple hardwood
  g.fillStyle = '#dab586';
  g.fillRect(0, 0, W, H);

  // Staggered multi-tone maple strips with subtle hairline plank seams
  const plankPalette = ['#dab586', '#cea372', '#e3c398', '#c79a68', '#d5ad7c'];
  const stripH = 9;
  for (let y = 0; y < H; y += stripH) {
    let x = -((y / stripH) * 53) % 140;
    let idx = Math.floor(y / stripH);
    while (x < W) {
      const segW = 90 + ((idx * 37) % 110);
      g.fillStyle = plankPalette[idx % plankPalette.length];
      g.fillRect(x, y, segW, stripH);
      g.fillStyle = 'rgba(72, 42, 18, 0.08)';
      g.fillRect(x, y, segW, 1);
      g.fillRect(x, y, 1, stripH);
      x += segW;
      idx += 1;
    }
  }

  // Subtle satin varnish center sheen
  const sheen = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.56);
  sheen.addColorStop(0, 'rgba(255, 244, 224, 0.14)');
  sheen.addColorStop(1, 'rgba(40, 26, 16, 0.14)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, W, H);

  // Outer regulation court border
  g.strokeStyle = '#f5f2ec';
  g.lineWidth = Math.max(2, 0.05 * m);
  g.strokeRect(3, 3, W - 6, H - 6);

  // Half-court line
  g.beginPath();
  g.moveTo(X(0), 0);
  g.lineTo(X(0), H);
  g.stroke();

  // Center jump circle with matte charcoal inner medallion ring
  g.fillStyle = '#1f2129';
  g.beginPath();
  g.arc(X(0), Y(0), 1.83 * m, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#f5f2ec';
  g.stroke();
  g.beginPath();
  g.arc(X(0), Y(0), 0.72 * m, 0, Math.PI * 2);
  g.strokeStyle = 'rgba(229, 185, 120, 0.85)';
  g.lineWidth = Math.max(1.5, 0.04 * m);
  g.stroke();

  g.strokeStyle = '#f5f2ec';
  g.lineWidth = Math.max(2, 0.05 * m);

  for (const side of [-1, 1]) {
    const base = side * COURT.halfL;
    const laneH = 4.88 * m;
    const laneW = 5.8 * m;
    const laneX = side < 0 ? 0 : X(base - side * 5.8);
    const ftX = X(base - side * 5.8);
    const hoopX = X(base - side * 1.575);

    // Matte charcoal-black painted key (Frost Bank Center style)
    g.fillStyle = '#1f2129';
    g.fillRect(laneX, Y(-2.44), laneW, laneH);
    g.strokeRect(laneX, Y(-2.44), laneW, laneH);

    // Subtle key hash ticks along both edges
    const hashOffsets = [1.8, 2.75, 3.65, 4.55];
    g.lineWidth = Math.max(1.5, 0.05 * m);
    for (const off of hashOffsets) {
      const hx = X(base - side * off);
      g.beginPath();
      g.moveTo(hx, Y(-2.44));
      g.lineTo(hx, Y(-2.62));
      g.moveTo(hx, Y(2.44));
      g.lineTo(hx, Y(2.62));
      g.stroke();
    }

    // Free-throw circle: solid outside lane, dashed inside key
    g.beginPath();
    g.arc(ftX, Y(0), 1.83 * m, side < 0 ? -Math.PI / 2 : Math.PI / 2, side < 0 ? Math.PI / 2 : (Math.PI * 3) / 2);
    g.stroke();
    g.save();
    g.setLineDash([8, 8]);
    g.beginPath();
    g.arc(ftX, Y(0), 1.83 * m, side < 0 ? Math.PI / 2 : -Math.PI / 2, side < 0 ? (Math.PI * 3) / 2 : Math.PI / 2);
    g.stroke();
    g.restore();

    // 4 ft restricted-area charge arc beneath hoop
    g.beginPath();
    g.arc(hoopX, Y(0), 1.22 * m, side < 0 ? -Math.PI / 2 : Math.PI / 2, side < 0 ? Math.PI / 2 : (Math.PI * 3) / 2);
    g.stroke();

    // Three-point arc with straight corner lines
    g.beginPath();
    g.moveTo(X(base), Y(-6.71));
    g.lineTo(X(base - side * 4.27), Y(-6.71));
    const a = Math.asin(6.71 / 7.24);
    if (side < 0) g.arc(hoopX, Y(0), 7.24 * m, -a, a);
    else g.arc(hoopX, Y(0), 7.24 * m, Math.PI + a, Math.PI - a, true);
    g.lineTo(X(base), Y(6.71));
    g.stroke();
  }

  // Refined CAPROCK center-court crest typography
  g.fillStyle = '#f5f2ec';
  g.font = `800 ${0.56 * m}px Inter, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('CAPROCK', X(0), Y(0));

  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Fiery golden-amber 360-degree mezzanine LED ribbon texture (Frost Bank Center glow). */
function makeArenaRibbonTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = 1024;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;

  const grad = g.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0.0, '#ff8f1f');
  grad.addColorStop(0.18, '#ffd278');
  grad.addColorStop(0.35, '#ffab36');
  grad.addColorStop(0.52, '#fff0b8');
  grad.addColorStop(0.68, '#ff9824');
  grad.addColorStop(0.85, '#ffcf6a');
  grad.addColorStop(1.0, '#ff8f1f');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  // Subtle diagonal light streaks & energy chevrons
  g.fillStyle = 'rgba(255, 250, 224, 0.35)';
  for (let x = -64; x < W + 128; x += 96) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 34, 0);
    g.lineTo(x - 16, H);
    g.lineTo(x - 50, H);
    g.closePath();
    g.fill();
  }

  // Dark micro scanline LED pixel bands
  g.fillStyle = 'rgba(38, 16, 4, 0.16)';
  for (let y = 0; y < H; y += 6) {
    g.fillRect(0, y, W, 2);
  }
  g.fillStyle = 'rgba(255, 255, 255, 0.22)';
  g.fillRect(0, 0, W, 4);
  g.fillRect(0, H - 4, W, 4);

  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Warm concourse spill gradient inside vomitory tunnel portals. */
function makeVomitoryGlowTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#ffe4b0');
  grad.addColorStop(0.32, '#f0be7a');
  grad.addColorStop(0.7, '#996d3f');
  grad.addColorStop(1.0, '#4d3824');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Clear tempered NBA glass backboard with crisp white outer perimeter and shooter's square. */
function makeBackboardTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 300;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, 512, 300);
  g.fillStyle = 'rgba(220, 236, 255, 0.16)';
  g.fillRect(0, 0, 512, 300);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 14;
  g.strokeRect(7, 7, 498, 286);
  // Inner shooter's square
  g.lineWidth = 10;
  g.strokeRect(184, 146, 144, 118);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Glowing red LED digital shot clock (0:00 / 24). */
function makeShotClockTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#0c0d12';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#2d3140';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 250, 122);
  g.fillStyle = '#ff2f3d';
  g.font = '700 72px ui-monospace, SFMono-Regular, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('0:00', 128, 66);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Tapered semi-transparent basketball net mesh pattern. */
function makeNetTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, 128, 64);
  g.strokeStyle = 'rgba(248, 246, 242, 0.92)';
  g.lineWidth = 4;
  for (let x = -64; x < 192; x += 22) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 64, 64);
    g.moveTo(x + 64, 0);
    g.lineTo(x, 64);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  return t;
}

/** Crisp 512×288 NBA Jumbotron scoreboard displayed when live FeedCameras are not attached (zero extra FBO pass). */
function makeJumbotronScoreTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 288;
  const g = c.getContext('2d');
  if (!g) return null;

  const bg = g.createLinearGradient(0, 0, 0, 288);
  bg.addColorStop(0, '#090d1a');
  bg.addColorStop(0.5, '#12182b');
  bg.addColorStop(1, '#080b14');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 288);

  // Subtle gold perimeter frame & top header bar
  g.fillStyle = '#1b2238';
  g.fillRect(0, 0, 512, 46);
  g.fillStyle = '#ffd278';
  g.fillRect(0, 46, 512, 3);
  g.fillStyle = '#ffd278';
  g.fillRect(0, 276, 512, 12);

  g.fillStyle = '#f8fafc';
  g.font = '700 18px Inter, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('FROST BANK CENTER · CAPROCK ARENA', 256, 24);

  // Team score panels
  g.fillStyle = 'rgba(200, 32, 47, 0.28)';
  g.fillRect(28, 76, 178, 126);
  g.strokeStyle = 'rgba(248, 113, 113, 0.55)';
  g.lineWidth = 2;
  g.strokeRect(28, 76, 178, 126);

  g.fillStyle = 'rgba(148, 163, 184, 0.2)';
  g.fillRect(306, 76, 178, 126);
  g.strokeStyle = 'rgba(226, 232, 240, 0.55)';
  g.strokeRect(306, 76, 178, 126);

  g.fillStyle = '#fca5a5';
  g.font = '800 22px Inter, system-ui, sans-serif';
  g.fillText('ATL', 117, 106);
  g.fillStyle = '#ffffff';
  g.font = '800 64px ui-monospace, SFMono-Regular, monospace';
  g.fillText('94', 117, 162);

  g.fillStyle = '#e2e8f0';
  g.font = '800 22px Inter, system-ui, sans-serif';
  g.fillText('SAS', 395, 106);
  g.fillStyle = '#ffffff';
  g.font = '800 64px ui-monospace, SFMono-Regular, monospace';
  g.fillText('98', 395, 162);

  // Center game clock & shot clock
  g.fillStyle = '#fbbf24';
  g.font = '800 26px ui-monospace, SFMono-Regular, monospace';
  g.fillText('Q4', 256, 108);
  g.fillStyle = '#fff3cf';
  g.font = '800 32px ui-monospace, SFMono-Regular, monospace';
  g.fillText('2:14', 256, 146);
  g.fillStyle = '#ff3b4a';
  g.font = '800 20px ui-monospace, SFMono-Regular, monospace';
  g.fillText('SC 14', 256, 184);

  g.fillStyle = 'rgba(226, 232, 240, 0.85)';
  g.font = '600 16px Inter, system-ui, sans-serif';
  g.fillText('LIVE BOWL PREVIEW · BUCKETSEAT 3D', 256, 242);

  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

interface PortalPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

function computeVomitoryPortals(rr: RoundedRect, y: number, count = 8): PortalPose[] {
  const P = perimeter(rr);
  const out: PortalPose[] = [];
  for (let k = 0; k < count; k++) {
    const s = ((2 * k) / 16) * P;
    const p = loopPoint(rr, s);
    const pPrev = loopPoint(rr, s - 0.15);
    const pNext = loopPoint(rr, s + 0.15);
    const tx = pNext.x - pPrev.x;
    const tz = pNext.z - pPrev.z;
    // Counterclockwise loop from above: inward normal is (-tz, tx)
    const nx = -tz;
    const nz = tx;
    const yaw = Math.atan2(nx, nz);
    out.push({ x: p.x, y, z: p.z, yaw });
  }
  return out;
}

const TEAM = ['#e9e3f2', '#c0392b'];

/** Ten players running the floor and a ball, on a shared clock. */
function Play({ hue }: { hue: number }) {
  const motion = !useStore((s) => s.reducedMotion);
  const players = useRef<Group[]>([]);
  const ball = useRef<Mesh>(null);
  const mats = useMemo(() => TEAM.map((c, i) => new MeshStandardMaterial({ color: i ? new Color().setHSL(hue, 0.7, 0.45) : c, roughness: 0.6 })), [hue]);
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  const spots = useMemo(() => Array.from({ length: 10 }, (_, i) => ({ team: i % 2, lane: (i % 5) - 2, phase: i * 0.7 })), []);
  useFrame(({ clock }) => {
    const t = motion ? clock.elapsedTime : 2;
    const dir = Math.sin((t * Math.PI) / 8);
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
        <group
          key={i}
          ref={(g) => {
            if (g) players.current[i] = g;
          }}
        >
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

/** Suspended J-curve banana PA line-array speaker hang (8 matte-black acoustic enclosures). */
function LineArrayHang({ position, rotationY }: { position: [number, number, number]; rotationY: number }) {
  const boxes = useMemo(() => {
    const arr: Array<{ y: number; z: number; pitch: number }> = [];
    let y = 0;
    let z = 0;
    for (let i = 0; i < 8; i++) {
      const pitch = (i / 7) * (58 * (Math.PI / 180));
      arr.push({ y, z, pitch });
      y -= Math.cos(pitch) * 0.44;
      z -= Math.sin(pitch) * 0.44;
    }
    return arr;
  }, []);
  return (
    <group position={position} rotation-y={rotationY}>
      {/* Rigging suspension cable */}
      <mesh position={[0, 2.1, 0]}>
        <cylinderGeometry args={[0.028, 0.028, 4.2, 6]} />
        <meshStandardMaterial color="#2a2d3a" metalness={0.7} roughness={0.4} />
      </mesh>
      {boxes.map((b, i) => (
        <mesh key={i} position={[0, b.y, b.z]} rotation-x={b.pitch}>
          <boxGeometry args={[1.08, 0.36, 0.56]} />
          <meshStandardMaterial color="#12141b" roughness={0.62} metalness={0.28} />
        </mesh>
      ))}
    </group>
  );
}

export function Arena({ feedSource = false, interactive = true, dragGuard, mini = false }: SceneProps) {
  const eventId = useStore((s) => s.eventId);
  const reducedMotion = useStore((s) => s.reducedMotion);
  const hue = EVENT_BY_ID.get(eventId)!.hue;

  const court = useMemo(() => courtTexture(), []);
  const ribbonTex = useMemo(() => makeArenaRibbonTexture(), []);
  const vomitoryGlowTex = useMemo(() => makeVomitoryGlowTexture(), []);
  const backboardTex = useMemo(() => makeBackboardTexture(), []);
  const shotClockTex = useMemo(() => makeShotClockTexture(), []);
  const netTex = useMemo(() => makeNetTexture(), []);
  const jumboTex = useMemo(() => (feedSource ? null : makeJumbotronScoreTexture()), [feedSource]);

  useEffect(
    () => () => {
      court?.dispose();
      ribbonTex?.dispose();
      vomitoryGlowTex?.dispose();
      backboardTex?.dispose();
      shotClockTex?.dispose();
      netTex?.dispose();
      jumboTex?.dispose();
    },
    [court, ribbonTex, vomitoryGlowTex, backboardTex, shotClockTex, netTex, jumboTex],
  );

  useFrame((_, dt) => {
    if (!reducedMotion && ribbonTex) {
      ribbonTex.offset.x = (ribbonTex.offset.x + dt * 0.035) % 1;
    }
  });

  const L = ARENA_BOWL.lower;
  const U = ARENA_BOWL.upper;
  const lowerTop = L.y0 + (L.rows - 1) * L.rise;
  const upperTop = U.y0 + (U.rows - 1) * U.rise;

  const geo = useMemo(() => {
    const lowerBack = grow(L.base, L.rows * L.rowDepth);
    return {
      lower: tieredBowl(L.base, L.rows, L.rowDepth, L.y0, L.rise),
      courtCurb: loopWall(L.base, 0, L.y0),
      courtLed: loopWall(grow(L.base, -0.04), 0.12, 0.88, undefined, 8),
      concourse: loopBand(lowerBack, U.base, lowerTop),
      suiteWall: loopWall(U.base, lowerTop, 9.55),
      suiteGlass: loopWall(grow(U.base, -0.02), 6.95, 8.75),
      ledRibbon: loopWall(grow(U.base, -0.05), 9.55, 10.68, undefined, 10),
      upperParapet: loopWall(U.base, 10.68, U.y0 + 0.38),
      upperRail: loopWall(U.base, U.y0 + 0.38, U.y0 + 0.68),
      upper: tieredBowl(U.base, U.rows, U.rowDepth, U.y0, U.rise),
      back: loopWall(grow(U.base, U.rows * U.rowDepth), 0, U.y0 + U.rows * U.rise + 6),
    };
  }, [L, U, lowerTop]);

  useEffect(
    () => () => {
      Object.values(geo).forEach((g) => g.dispose());
    },
    [geo],
  );

  const lowerPortals = useMemo(() => computeVomitoryPortals(grow(L.base, L.rows * L.rowDepth + 0.08), lowerTop, 8), [L, lowerTop]);
  const upperPortals = useMemo(() => computeVomitoryPortals(grow(U.base, U.rows * U.rowDepth - 0.05), upperTop, 8), [U, upperTop]);

  const floorMat = useMemo(() => new MeshStandardMaterial({ color: '#1b1826', roughness: 0.94, side: DoubleSide }), []);
  const riserMat = useMemo(() => new MeshStandardMaterial({ color: '#211d2e', roughness: 0.9, side: DoubleSide }), []);
  const suiteConcreteMat = useMemo(() => new MeshStandardMaterial({ color: '#191724', roughness: 0.88, side: DoubleSide }), []);
  const suiteGlassMat = useMemo(() => new MeshStandardMaterial({ color: '#11131e', roughness: 0.18, metalness: 0.55, side: DoubleSide }), []);
  const parapetMat = useMemo(() => new MeshStandardMaterial({ color: '#241f35', roughness: 0.55, metalness: 0.25, side: DoubleSide }), []);
  const railMat = useMemo(() => new MeshStandardMaterial({ color: '#7c6ca6', transparent: true, opacity: 0.22, side: DoubleSide }), []);
  const outerMat = useMemo(() => new MeshStandardMaterial({ color: HALL.wall, roughness: 1, side: FrontSide }), []);
  const sb = SCOREBOARD;

  useEffect(
    () => () => {
      floorMat.dispose();
      riserMat.dispose();
      suiteConcreteMat.dispose();
      suiteGlassMat.dispose();
      parapetMat.dispose();
      railMat.dispose();
      outerMat.dispose();
    },
    [floorMat, riserMat, suiteConcreteMat, suiteGlassMat, parapetMat, railMat, outerMat],
  );

  return (
    <group>
      {/* Outer matte charcoal court apron */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]} material={floorMat}>
        <planeGeometry args={[COURT.halfL * 2 + 10, COURT.halfW * 2 + 10]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.001, 0]}>
        <planeGeometry args={[COURT.halfL * 2 + 4.4, COURT.halfW * 2 + 4.0]} />
        <meshStandardMaterial color="#13141b" roughness={0.85} metalness={0.06} />
      </mesh>

      {/* Glossy pro NBA maple hardwood court with matte charcoal-black keys */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, 0]}>
        <planeGeometry args={[COURT.halfL * 2, COURT.halfW * 2]} />
        <meshStandardMaterial map={court ?? undefined} color={court ? '#ffffff' : '#dab586'} roughness={0.2} metalness={0.08} envMapIntensity={1.15} />
      </mesh>

      {/* Courtside press/scorer's LED fascia table & central scorer's console desk (side = -1, clear of Floor B seats at z = -8.82) */}
      <group position={[0, 0, -(COURT.halfW + 0.62)]}>
        <mesh position={[0, 0.32, 0]}>
          <boxGeometry args={[22, 0.64, 0.22]} />
          <meshStandardMaterial color="#181620" roughness={0.55} metalness={0.35} />
        </mesh>
        <mesh position={[0, 0.32, 0.118]}>
          <planeGeometry args={[21.8, 0.56]} />
          <meshBasicMaterial map={ribbonTex ?? undefined} color="#f5b85f" toneMapped={false} />
        </mesh>
      </group>
      <mesh position={[0, 0.38, -(COURT.halfW + 1.18)]}>
        <boxGeometry args={[2.6, 0.76, 0.65]} />
        <meshStandardMaterial color="#1d1b26" roughness={0.48} metalness={0.32} />
      </mesh>

      {/* Bowl tiers, split mezzanine suite wall, golden-amber 360 LED ribbon & upper glass parapet */}
      <mesh geometry={geo.lower} material={floorMat} />
      <mesh geometry={geo.courtCurb} material={suiteConcreteMat} />
      <mesh geometry={geo.courtLed}>
        <meshBasicMaterial map={ribbonTex ?? undefined} color="#e5b978" toneMapped={false} side={DoubleSide} />
      </mesh>
      <mesh geometry={geo.concourse} material={riserMat} />
      <mesh geometry={geo.suiteWall} material={suiteConcreteMat} />
      <mesh geometry={geo.suiteGlass} material={suiteGlassMat} />
      <mesh geometry={geo.ledRibbon}>
        <meshBasicMaterial map={ribbonTex ?? undefined} toneMapped={false} side={DoubleSide} />
      </mesh>
      <mesh geometry={geo.upperParapet} material={parapetMat} />
      <mesh geometry={geo.upperRail} material={railMat} />
      <mesh geometry={geo.upper} material={riserMat} />
      <mesh geometry={geo.back} material={outerMat} />

      {/* 16 warm-lit concrete vomitory tunnel portals (8 lower concourse + 8 upper deck) */}
      {[...lowerPortals, ...upperPortals].map((p, idx) => (
        <group key={`vom-${idx}`} position={[p.x, p.y, p.z]} rotation-y={p.yaw}>
          {/* Overhanging concrete lintel brow & side jamb cheek walls */}
          <mesh position={[0, 2.38, 0.14]}>
            <boxGeometry args={[2.8, 0.32, 0.38]} />
            <meshStandardMaterial color="#242030" roughness={0.85} />
          </mesh>
          <mesh position={[-1.26, 1.18, 0.12]}>
            <boxGeometry args={[0.28, 2.36, 0.34]} />
            <meshStandardMaterial color="#242030" roughness={0.85} />
          </mesh>
          <mesh position={[1.26, 1.18, 0.12]}>
            <boxGeometry args={[0.28, 2.36, 0.34]} />
            <meshStandardMaterial color="#242030" roughness={0.85} />
          </mesh>
          {/* Recessed glowing warm interior concourse opening */}
          <mesh position={[0, 1.14, 0.04]}>
            <planeGeometry args={[2.24, 2.26]} />
            <meshBasicMaterial map={vomitoryGlowTex ?? undefined} color={vomitoryGlowTex ? '#ffffff' : '#ffe4b0'} toneMapped={false} />
          </mesh>
        </group>
      ))}

      {/* Pro NBA Hoop Stanchions: slate-blue padded base, hydraulic gooseneck boom, clear glass backboard, net & red 0:00 shot clock */}
      {HOOPS.map((h) => (
        <group key={h.side}>
          {/* Angled padded slate-blue stanchion base */}
          <mesh position={[h.pole.x, 1.1, 0]}>
            <boxGeometry args={[1.05, 2.2, 1.18]} />
            <meshStandardMaterial color="#355575" roughness={0.48} metalness={0.12} />
          </mesh>
          <mesh position={[h.pole.x - h.side * 0.42, 0.56, 0]} rotation-z={h.side * 0.3}>
            <boxGeometry args={[0.62, 1.12, 1.04]} />
            <meshStandardMaterial color="#2d4a67" roughness={0.5} metalness={0.1} />
          </mesh>
          {/* Heavy dark hydraulic neck & gooseneck arm */}
          <mesh position={[h.pole.x, 2.78, 0]}>
            <boxGeometry args={[0.42, 1.24, 0.42]} />
            <meshStandardMaterial color="#1e2330" metalness={0.62} roughness={0.34} />
          </mesh>
          <mesh position={[(h.pole.x + h.x) / 2, 3.35, 0]}>
            <boxGeometry args={[Math.abs(h.pole.x - h.x), 0.2, 0.24]} />
            <meshStandardMaterial color="#1e2330" metalness={0.62} roughness={0.34} />
          </mesh>
          {/* Metallic backboard frame border */}
          <mesh position={[h.x + h.side * 0.03, 3.42, 0]}>
            <boxGeometry args={[0.04, 1.1, 1.86]} />
            <meshStandardMaterial color="#40485c" metalness={0.65} roughness={0.3} />
          </mesh>
          {/* Clear tempered glass backboard with crisp white shooter's square */}
          <mesh position={[h.x, 3.42, 0]} rotation-y={Math.PI / 2}>
            <planeGeometry args={[1.83, 1.07]} />
            <meshStandardMaterial
              map={backboardTex ?? undefined}
              color="#ffffff"
              transparent
              opacity={0.9}
              depthWrite={false}
              roughness={0.08}
              metalness={0.15}
              side={DoubleSide}
            />
          </mesh>
          {/* Orange breakaway rim + tapered white mesh net */}
          <mesh position={[h.x - h.side * 0.38, 3.05, 0]} rotation-x={Math.PI / 2}>
            <torusGeometry args={[0.23, 0.022, 8, 24]} />
            <meshStandardMaterial color="#e2571e" metalness={0.38} roughness={0.32} />
          </mesh>
          <mesh position={[h.x - h.side * 0.38, 2.83, 0]}>
            <cylinderGeometry args={[0.22, 0.13, 0.42, 12, 1, true]} />
            <meshStandardMaterial
              map={netTex ?? undefined}
              color="#f8f6f2"
              transparent
              alphaTest={0.08}
              depthWrite={false}
              side={DoubleSide}
            />
          </mesh>
          {/* Mounted glowing red 0:00 digital shot clock above backboard */}
          <mesh position={[h.x, 4.22, 0]}>
            <boxGeometry args={[0.26, 0.46, 0.88]} />
            <meshStandardMaterial color="#12141c" metalness={0.55} roughness={0.35} />
          </mesh>
          {([-1, 1] as const).map((face) => (
            <mesh key={face} position={[h.x + face * 0.135, 4.22, 0]} rotation-y={face === 1 ? Math.PI / 2 : -Math.PI / 2}>
              <planeGeometry args={[0.82, 0.4]} />
              <meshBasicMaterial map={shotClockTex ?? undefined} color={shotClockTex ? '#ffffff' : '#ff2f3d'} toneMapped={false} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Upgraded center-hung 4-sided Jumbotron with champagne-gold corner trim, lower auxiliary stat ring & suspension cables */}
      <group position={[0, (sb.y0 + sb.y1) / 2, 0]}>
        <mesh>
          <boxGeometry args={[sb.halfX * 2, sb.y1 - sb.y0, sb.halfZ * 2]} />
          <meshStandardMaterial color="#11131c" metalness={0.62} roughness={0.3} />
        </mesh>
        {/* Champagne-gold vertical corner trim strips */}
        {([-1, 1] as const).map((sx) =>
          ([-1, 1] as const).map((sz) => (
            <mesh key={`trim-${sx}-${sz}`} position={[sx * sb.halfX, 0, sz * sb.halfZ]}>
              <boxGeometry args={[0.14, sb.y1 - sb.y0 + 0.08, 0.14]} />
              <meshStandardMaterial color="#b89254" metalness={0.72} roughness={0.28} />
            </mesh>
          )),
        )}
        {/* Upper crown collar */}
        <mesh position={[0, (sb.y1 - sb.y0) / 2 + 0.18, 0]}>
          <boxGeometry args={[sb.halfX * 2 + 0.32, 0.28, sb.halfZ * 2 + 0.32]} />
          <meshStandardMaterial color="#1a1d2a" metalness={0.65} roughness={0.32} />
        </mesh>
        {/* Lower auxiliary LED stat ring */}
        <mesh position={[0, -2.42, 0]}>
          <boxGeometry args={[4.6, 0.72, 3.4]} />
          <meshStandardMaterial color="#11131c" metalness={0.6} roughness={0.34} />
        </mesh>
        {([
          [0, -2.42, 1.71, 0, 4.46],
          [0, -2.42, -1.71, Math.PI, 4.46],
          [2.31, -2.42, 0, Math.PI / 2, 3.26],
          [-2.31, -2.42, 0, -Math.PI / 2, 3.26],
        ] as Array<[number, number, number, number, number]>).map(([x, y, z, ry, w], i) => (
          <mesh key={`aux-${i}`} position={[x, y, z]} rotation-y={ry}>
            <planeGeometry args={[w, 0.44]} />
            <meshBasicMaterial map={ribbonTex ?? undefined} color="#ffd07b" toneMapped={false} />
          </mesh>
        ))}
        {/* 4 steel catwalk suspension cables rising to rafters */}
        {([-1, 1] as const).map((sx) =>
          ([-1, 1] as const).map((sz) => (
            <mesh key={`cable-${sx}-${sz}`} position={[sx * (sb.halfX - 0.5), (sb.y1 - sb.y0) / 2 + 3.2, sz * (sb.halfZ - 0.4)]}>
              <cylinderGeometry args={[0.045, 0.045, 6.4, 6]} />
              <meshStandardMaterial color="#2a2d3a" metalness={0.75} roughness={0.35} />
            </mesh>
          )),
        )}
        {feedSource ? (
          <>
            <Screen w={sb.halfX * 2 - 0.4} h={sb.y1 - sb.y0 - 0.5} position={[0, 0, sb.halfZ + 0.04]} />
            <Screen w={sb.halfX * 2 - 0.4} h={sb.y1 - sb.y0 - 0.5} position={[0, 0, -sb.halfZ - 0.04]} rotation-y={Math.PI} />
            <Screen w={sb.halfZ * 2 - 0.4} h={sb.y1 - sb.y0 - 0.5} position={[sb.halfX + 0.04, 0, 0]} rotation-y={Math.PI / 2} />
            <Screen w={sb.halfZ * 2 - 0.4} h={sb.y1 - sb.y0 - 0.5} position={[-sb.halfX - 0.04, 0, 0]} rotation-y={-Math.PI / 2} />
          </>
        ) : (
          <>
            {([
              [0, 0, sb.halfZ + 0.04, 0, sb.halfX * 2 - 0.4],
              [0, 0, -sb.halfZ - 0.04, Math.PI, sb.halfX * 2 - 0.4],
              [sb.halfX + 0.04, 0, 0, Math.PI / 2, sb.halfZ * 2 - 0.4],
              [-sb.halfX - 0.04, 0, 0, -Math.PI / 2, sb.halfZ * 2 - 0.4],
            ] as Array<[number, number, number, number, number]>).map(([x, y, z, ry, w], i) => (
              <mesh key={`jb-${i}`} position={[x, y, z]} rotation-y={ry}>
                <planeGeometry args={[w, sb.y1 - sb.y0 - 0.5]} />
                <meshBasicMaterial map={jumboTex ?? undefined} color={jumboTex ? '#ffffff' : '#1b2238'} toneMapped={false} />
              </mesh>
            ))}
          </>
        )}
      </group>

      {/* 4 suspended J-curve banana PA line-array hangs aimed outward toward the seating bowls */}
      <LineArrayHang position={[8.4, 16.5, 6.6]} rotationY={Math.PI + Math.atan2(8.4, 6.6)} />
      <LineArrayHang position={[-8.4, 16.5, 6.6]} rotationY={Math.PI + Math.atan2(-8.4, 6.6)} />
      <LineArrayHang position={[8.4, 16.5, -6.6]} rotationY={Math.PI + Math.atan2(8.4, -6.6)} />
      <LineArrayHang position={[-8.4, 16.5, -6.6]} rotationY={Math.PI + Math.atan2(-8.4, -6.6)} />

      {/* Overhead dark steel roof catwalk ring beneath ceiling */}
      <mesh position={[0, sb.y1 + 3.2, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[12.5, 0.24, 6, 40]} />
        <meshStandardMaterial color="#1f2230" metalness={0.68} roughness={0.45} />
      </mesh>
      <mesh position={[0, sb.y1 + 6, 0]} rotation-x={Math.PI / 2}>
        <planeGeometry args={[110, 90]} />
        <meshStandardMaterial color="#0b0912" />
      </mesh>

      <Play hue={hue} />
      <Seats key="arena" interactive={interactive} dragGuard={dragGuard} />

      {/* Atmospheric lighting: warm focused court spotlights + moody purple-indigo upper bowl bounce */}
      {!mini && <hemisphereLight args={['#6e5ba8', '#151024', 1.15]} />}
      {!mini && <ambientLight intensity={0.3} color="#9e8fd0" />}
      {!mini && (
        <spotLight
          position={[0, 24, 0]}
          angle={0.72}
          penumbra={0.55}
          intensity={1050}
          distance={58}
          decay={1.55}
          color="#fff0d8"
          target-position={[0, 0, 0]}
        />
      )}
      {!mini && <pointLight position={[10, 14, 0]} intensity={110} distance={32} decay={1.8} color="#ffeed4" />}
      {!mini && <pointLight position={[-10, 14, 0]} intensity={110} distance={32} decay={1.8} color="#ffeed4" />}
      {feedSource && <FeedCameras />}
    </group>
  );
}
