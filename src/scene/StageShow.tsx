import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { STAGE } from '../data/venue';
import { useStore } from '../store';
import { EVENT_BY_ID } from '../data/events';
import { ConcertAfterglowBackdrop, StageHazeLayer } from '../three/VenueEnvironments';
import { createRimLitMaterial } from '../three/pbrAssets';
import { buildPerformerSilhouetteGeometry } from './xrSpatial';

const PERFORMERS = [-4.2, -1.4, 1.4, 4.2];
const BEAMS = [-6, -3.6, -1.2, 1.2, 3.6, 6];
const BARS = Array.from({ length: 10 }, (_, i) => -6.75 + i * 1.5);

/** Performers, starburst backdrop, haze, moving light beams and LED bars, timed to a shared beat. */
export function StageShow() {
  const eventId = useStore((s) => s.eventId);
  const motion = !useStore((s) => s.reducedMotion);
  const hue = EVENT_BY_ID.get(eventId)!.hue;
  const performers = useRef<Group[]>([]);
  const beams = useRef<Mesh[]>([]);
  const performerGeo = useMemo(() => buildPerformerSilhouetteGeometry(), []);
  const barMat = useMemo(() => new MeshStandardMaterial({ color: '#000000', emissive: new Color(), emissiveIntensity: 1.25 }), []);
  const beamMat = useMemo(() => new MeshBasicMaterial({ transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), []);
  const bodyMat = useMemo(
    () =>
      createRimLitMaterial({
        color: '#0e0a16',
        rimColor: '#ffb85c',
        rimIntensity: 2.1,
        rimPower: 2.5,
        roughness: 0.55,
        emissive: '#281022',
        emissiveIntensity: 0.25,
      }),
    [],
  );
  const a = useMemo(() => new Color().setHSL(hue, 0.9, 0.52), [hue]);
  const b = useMemo(() => new Color().setHSL((hue + 0.33) % 1, 0.9, 0.55), [hue]);

  useEffect(() => () => {
    performerGeo.dispose();
    barMat.dispose();
    beamMat.dispose();
    bodyMat.dispose();
  }, [performerGeo, barMat, beamMat, bodyMat]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const beat = motion ? Math.pow(Math.max(0, Math.sin(t * Math.PI * 2 * (112 / 60) / 2)), 6) : 0.4;
    barMat.emissive.copy(a).lerp(b, 0.5 + 0.5 * Math.sin(t * 0.7)).multiplyScalar(0.35 + 0.65 * beat);
    bodyMat.emissive.copy(a).multiplyScalar(0.18 + 0.32 * beat);
    beamMat.color.copy(b).lerp(a, 0.5 + 0.5 * Math.sin(t * 0.4));
    performers.current.forEach((g, i) => {
      if (!g) return;
      g.position.y = STAGE.height + (motion ? Math.abs(Math.sin(t * 3.7 + i)) * 0.12 : 0);
      g.rotation.y = motion ? Math.sin(t * 0.8 + i * 1.7) * 0.5 : 0;
    });
    beams.current.forEach((m, i) => {
      if (!m) return;
      m.rotation.z = motion ? Math.sin(t * 0.9 + i * 0.8) * 0.45 : (i - 2.5) * 0.08;
      m.rotation.x = motion ? 0.35 + Math.sin(t * 0.6 + i) * 0.2 : 0.35;
    });
  });

  return (
    <group>
      {/* Blazing SOLARA-style starburst LED wall behind performers */}
      <ConcertAfterglowBackdrop width={STAGE.width * 0.92} height={7.8} position={[0, STAGE.height + 3.9, -8.55]} />
      <StageHazeLayer width={STAGE.width * 1.25} height={6.2} baseZ={-3.8} baseY={STAGE.height + 2.4} opacityScale={0.85} />
      {/* Sculpted drum riser */}
      <group position={[0, STAGE.height, -5.8]}>
        <mesh position={[0, 0.2, 0]}>
          <boxGeometry args={[2.8, 0.4, 2.0]} />
          <meshStandardMaterial color="#161220" roughness={0.48} metalness={0.4} />
        </mesh>
        <mesh position={[0, 0.42, 0.98]}>
          <boxGeometry args={[2.76, 0.04, 0.05]} />
          <meshBasicMaterial color="#ff9d5c" toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.72, 0.2]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.34, 0.34, 0.46, 18]} />
          <meshStandardMaterial color="#1a1422" metalness={0.55} roughness={0.3} />
        </mesh>
      </group>
      {PERFORMERS.map((x, i) => (
        <group key={x} position={[x, STAGE.height, STAGE.focus.z + (i % 2 ? 0.6 : -0.4)]} ref={(g) => { if (g) performers.current[i] = g; }}>
          <mesh geometry={performerGeo} material={bodyMat} />
        </group>
      ))}
      {BARS.map((x) => (
        <mesh key={x} position={[x, STAGE.height + 2.2, -8.1]} material={barMat}>
          <boxGeometry args={[0.18, 4.2, 0.12]} />
        </mesh>
      ))}
      {BEAMS.map((x, i) => (
        <group key={x} position={[x, 11, -5]}>
          <mesh ref={(m) => { if (m) beams.current[i] = m; }} material={beamMat}>
            <coneGeometry args={[1.95, 10.6, 24, 1, true]} onUpdate={(g) => g.translate(0, -5.3, 0)} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
