import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { buildPatronSilhouetteGeometry, seatHash, type CrowdMode, type ImmersionVisuals } from '../scene/xrSpatial';

function prefersReducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * SOLARA AFTERGLOW-inspired blazing radial starburst LED stage backdrop.
 * Molten white-gold core -> amber/coral sun rays -> magenta/violet outer corona + subtle LED matrix.
 */
export function ConcertAfterglowBackdrop({
  width,
  height,
  position,
}: {
  width: number;
  height: number;
  position: [number, number, number];
}) {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uAspect: { value: Math.max(0.5, width / Math.max(0.5, height)) },
        },
        toneMapped: false,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          precision highp float;
          varying vec2 vUv;
          uniform float uTime;
          uniform float uAspect;

          void main() {
            vec2 p = vUv - vec2(0.5, 0.44);
            p.x *= uAspect;
            float r = length(p);
            float ang = atan(p.y, p.x);

            // Rotating crisp layered solar burst rays with dramatic dark-violet negative space
            float rayA = pow(max(0.0, cos(ang * 18.0 + uTime * 0.14)), 4.0);
            float rayB = pow(max(0.0, cos(ang * 11.0 - uTime * 0.09 + 1.1)), 5.0);
            float rayC = pow(max(0.0, 0.5 + 0.5 * sin(ang * 32.0 + uTime * 0.22)), 2.2);
            float rays = rayA * 0.58 + rayB * 0.32 + rayC * 0.22;

            // Core -> molten gold -> coral-rose -> deep velvet plum-violet corona
            vec3 bgViolet = vec3(0.045, 0.015, 0.09);
            vec3 magenta = vec3(0.72, 0.10, 0.44);
            vec3 coral = vec3(0.95, 0.32, 0.16);
            vec3 gold = vec3(1.0, 0.78, 0.28);
            vec3 coreWhite = vec3(1.0, 0.96, 0.85);

            float halo = exp(-r * 1.65);
            float flare = exp(-r * 3.4);
            float hotCore = exp(-r * 7.8);

            vec3 col = mix(bgViolet, magenta, smoothstep(1.25, 0.16, r) * (0.28 + 0.72 * rayB + 0.25 * halo));
            col = mix(col, coral, smoothstep(0.88, 0.14, r) * (0.22 + 0.78 * rays));
            col += gold * rays * halo * 1.25;
            col += coral * rayA * exp(-r * 1.15) * 0.42;
            col += gold * flare * 1.05;
            col = mix(col, coreWhite, clamp(hotCore * 1.18, 0.0, 1.0));

            // Crisp stage-horizon flare streak & subtle LED matrix grid
            float streak = exp(-abs(p.y) * 16.0) * exp(-r * 1.5);
            col += vec3(1.0, 0.74, 0.40) * streak * 0.62;
            float led = 0.91 + 0.09 * sin(vUv.x * 260.0) * sin(vUv.y * 140.0);
            float vignette = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x) * smoothstep(0.0, 0.09, vUv.y);
            col *= led * (0.48 + 0.52 * vignette);

            gl_FragColor = vec4(clamp(col, 0.0, 1.65), 1.0);
          }
        `,
      }),
    [width, height],
  );

  useEffect(() => () => mat.dispose(), [mat]);
  useFrame((_, dt) => {
    if (!reduced) mat.uniforms.uTime.value += dt;
  });

  return (
    <mesh position={position} material={mat}>
      <planeGeometry args={[width, height]} />
    </mesh>
  );
}

/**
 * Drifting translucent atmospheric stage haze planes so concert light visibly blooms through the air.
 */
export function StageHazeLayer({
  width,
  height,
  baseZ,
  baseY = 2.6,
  opacityScale = 1,
}: {
  width: number;
  height: number;
  baseZ: number;
  baseY?: number;
  opacityScale?: number;
}) {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: opacityScale },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          precision highp float;
          varying vec2 vUv;
          uniform float uTime;
          uniform float uOpacity;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }
          float fbm(vec2 p) {
            float v = 0.0;
            v += 0.52 * noise(p);
            v += 0.28 * noise(p * 2.07 + 3.1);
            v += 0.20 * noise(p * 4.13 - 1.7);
            return v;
          }

          void main() {
            vec2 c = vUv - vec2(0.5, 0.35);
            float radial = exp(-dot(c * vec2(1.25, 1.7), c * vec2(1.25, 1.7)) * 3.1);
            float drift = fbm(vUv * vec2(3.6, 2.2) + vec2(uTime * 0.06, -uTime * 0.025));
            float lowFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
            float edge = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
            vec3 tint = mix(vec3(0.95, 0.25, 0.55), vec3(1.0, 0.68, 0.36), smoothstep(0.45, 0.1, abs(vUv.x - 0.5)));
            float alpha = radial * lowFade * edge * (0.35 + 0.65 * drift) * 0.32 * uOpacity;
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
    if (!reduced) mat.uniforms.uTime.value += dt;
  });

  if (opacityScale <= 0.02) return null;

  return (
    <group>
      {[0, 1.8, 3.6].map((dz, i) => (
        <mesh key={dz} position={[0, baseY - i * 0.25, baseZ + dz]} material={mat} raycast={() => null} renderOrder={4}>
          <planeGeometry args={[width + i * 2.2, height * (0.85 + i * 0.08)]} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * 8 articulated Fresnel-softened moving-head concert spotlight cones suspended from the overhead truss.
 */
export function StageLightBeams({
  width,
  trussY,
  trussZ,
  opacityScale = 1,
  warmHall = false,
}: {
  width: number;
  trussY: number;
  trussZ: number;
  opacityScale?: number;
  warmHall?: boolean;
}) {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const pivots = useRef<Array<THREE.Group | null>>([]);
  const count = warmHall ? 6 : 8;

  const xs = useMemo(
    () => Array.from({ length: count }, (_, i) => ((i / (count - 1)) - 0.5) * width * 0.88),
    [count, width],
  );

  const beamMats = useMemo(() => {
    const palette = warmHall
      ? ['#ffd48a', '#ffb35c', '#ffe4b5', '#ff9f6b']
      : ['#ffd27a', '#ff3b9a', '#ff8c42', '#a855f7'];
    return Array.from({ length: count }, (_, i) => {
      return new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(palette[i % palette.length]) },
          uOpacity: { value: opacityScale },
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
          precision highp float;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          uniform vec3 uColor;
          uniform float uOpacity;
          void main() {
            float fresnel = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.75);
            float topFade = smoothstep(1.0, 0.9, vUv.y);
            float botFade = smoothstep(0.0, 0.25, vUv.y);
            float alpha = fresnel * topFade * botFade * mix(0.04, 0.34, vUv.y) * uOpacity;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      });
    });
  }, [count, warmHall]);

  useEffect(() => {
    for (const m of beamMats) m.uniforms.uOpacity.value = opacityScale;
  }, [beamMats, opacityScale]);

  useEffect(() => () => beamMats.forEach((m) => m.dispose()), [beamMats]);

  useFrame(({ clock }) => {
    const t = reduced ? 1.2 : clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const p = pivots.current[i];
      if (!p) continue;
      // Fan dramatic crossing rays inward/outward like stadium moving heads
      const spread = (i - (count - 1) / 2) * (i % 2 === 0 ? 0.16 : -0.1);
      p.rotation.z = spread + (reduced ? 0 : Math.sin(t * 0.45 + i * 0.9) * 0.22);
      p.rotation.x = 0.28 + (reduced ? 0 : Math.cos(t * 0.32 + i * 0.65) * 0.12);
    }
  });

  if (opacityScale <= 0.02) return null;

  return (
    <group>
      {xs.map((x, i) => (
        <group
          key={i}
          position={[x, trussY - 0.12, trussZ]}
          ref={(g) => {
            pivots.current[i] = g;
          }}
        >
          {/* Glowing fixture lens */}
          <mesh>
            <cylinderGeometry args={[0.16, 0.12, 0.22, 12]} />
            <meshBasicMaterial color={warmHall ? '#ffe2a8' : i % 2 === 0 ? '#ffe5a0' : '#ff7bc3'} toneMapped={false} />
          </mesh>
          {/* Volumetric spotlight cone */}
          <mesh position={[0, -5.8, 0]} material={beamMats[i]} raycast={() => null} renderOrder={5}>
            <cylinderGeometry args={[0.14, 1.85, 11.6, 20, 1, true]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Dense backlit instanced arena crowd (~400 GA pit silhouettes + ~260 bowl fans + ~85 twinkling phone lights)
 * rendered in just 3 draw calls for authentic SOLARA concert scale & warmth.
 */
function ArenaCrowdAtmosphere({
  width,
  depth,
  firstRowZ,
  visible,
}: {
  width: number;
  depth: number;
  firstRowZ: number;
  visible: boolean;
}) {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const pitRef = useRef<THREE.InstancedMesh>(null);
  const phonesRef = useRef<THREE.InstancedMesh>(null);
  const upperRef = useRef<THREE.InstancedMesh>(null);

  const patronGeo = useMemo(() => buildPatronSilhouetteGeometry(), []);
  const phoneGeo = useMemo(() => new THREE.SphereGeometry(0.036, 6, 5), []);

  useEffect(
    () => () => {
      patronGeo.dispose();
      phoneGeo.dispose();
    },
    [patronGeo, phoneGeo],
  );

  const pitData = useMemo(() => {
    const arr: Array<{ x: number; z: number; scale: number; phase: number; color: string }> = [];
    const colors = ['#1b0e1f', '#261224', '#160d1c', '#2c1622', '#120a18'];
    const rows = 15;
    const cols = 30;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const h1 = seatHash(r * 3 + 7, c * 5 + 11);
        const h2 = seatHash(r * 13 + 3, c * 7 + 19);
        const x = ((c / (cols - 1)) - 0.5) * (width * 0.92) + (h1 - 0.5) * 0.28;
        const z = 1.65 + (r / (rows - 1)) * Math.max(2.1, firstRowZ - 2.0) + (h2 - 0.5) * 0.16;
        // Clear narrow runway catwalk strip down center front
        if (z < 3.0 && Math.abs(x) < 1.15) continue;
        arr.push({
          x,
          z,
          scale: 0.68 + h1 * 0.22,
          phase: h2 * Math.PI * 2,
          color: colors[Math.floor(h1 * colors.length) % colors.length],
        });
      }
    }
    return arr;
  }, [width, firstRowZ]);

  const phoneData = useMemo(() => {
    const arr: Array<{ x: number; y: number; z: number; phase: number; warm: boolean }> = [];
    for (let i = 0; i < 110; i++) {
      const h1 = seatHash(i + 41, i * 3 + 17);
      const h2 = seatHash(i * 5 + 9, i + 73);
      const x = (h1 - 0.5) * (width * 0.94);
      const z = 1.8 + h2 * (depth * 0.72);
      if (z < 3.0 && Math.abs(x) < 1.2) continue;
      const inPit = z < firstRowZ;
      const y = inPit ? 1.1 + h1 * 0.3 : 1.05 + ((z - firstRowZ) / Math.max(1, depth)) * 3.8 + h1 * 0.45;
      arr.push({ x, y, z, phase: h2 * Math.PI * 2, warm: h1 > 0.28 });
    }
    return arr;
  }, [width, depth, firstRowZ]);

  const upperData = useMemo(() => {
    const arr: Array<{ x: number; y: number; z: number; rotY: number; scale: number }> = [];
    // Curved flanking bowl silhouettes along left, right, and rear balconies
    for (let tier = 0; tier < 2; tier++) {
      const radiusX = width * 0.54 + tier * 1.15;
      const radiusZ = depth * 0.62 + tier * 1.2;
      const y = 1.4 + tier * 2.25;
      for (let i = 0; i < 104; i++) {
        const h = seatHash(tier * 17 + i, i * 3 + 29);
        if (h < 0.1) continue;
        const t = i / 103;
        const angle = -Math.PI * 0.62 + t * Math.PI * 1.24;
        const x = Math.sin(angle) * radiusX;
        const z = depth * 0.25 + Math.cos(angle) * radiusZ;
        if (z < 0.5) continue;
        arr.push({ x, y, z, rotY: angle + Math.PI, scale: 0.76 + h * 0.18 });
      }
    }
    return arr;
  }, [width, depth]);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    if (pitRef.current) {
      pitData.forEach((p, i) => {
        dummy.position.set(p.x, -0.02, p.z);
        dummy.rotation.set(0, Math.atan2(-p.x, -p.z - 2.0) * 0.5, 0);
        dummy.scale.set(p.scale, p.scale, p.scale);
        dummy.updateMatrix();
        pitRef.current!.setMatrixAt(i, dummy.matrix);
        pitRef.current!.setColorAt(i, color.set(p.color));
      });
      pitRef.current.instanceMatrix.needsUpdate = true;
      if (pitRef.current.instanceColor) pitRef.current.instanceColor.needsUpdate = true;
      pitRef.current.computeBoundingSphere();
    }

    if (upperRef.current) {
      upperData.forEach((u, i) => {
        dummy.position.set(u.x, u.y, u.z);
        dummy.rotation.set(0, u.rotY, 0);
        dummy.scale.set(u.scale, u.scale, u.scale);
        dummy.updateMatrix();
        upperRef.current!.setMatrixAt(i, dummy.matrix);
      });
      upperRef.current.instanceMatrix.needsUpdate = true;
      upperRef.current.computeBoundingSphere();
    }

    if (phonesRef.current) {
      phoneData.forEach((ph, i) => {
        dummy.position.set(ph.x, ph.y, ph.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        phonesRef.current!.setMatrixAt(i, dummy.matrix);
        phonesRef.current!.setColorAt(i, color.set(ph.warm ? '#ffe6bd' : '#c8e4ff'));
      });
      phonesRef.current.instanceMatrix.needsUpdate = true;
      if (phonesRef.current.instanceColor) phonesRef.current.instanceColor.needsUpdate = true;
      phonesRef.current.computeBoundingSphere();
    }
  }, [pitData, upperData, phoneData]);

  const tempObj = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    if (!visible || reduced || !phonesRef.current) return;
    const t = clock.elapsedTime;
    for (let i = 0; i < phoneData.length; i++) {
      const ph = phoneData[i];
      const pulse = 0.65 + 0.55 * Math.sin(t * 2.1 + ph.phase);
      tempObj.position.set(ph.x, ph.y + Math.sin(t * 1.4 + ph.phase) * 0.04, ph.z);
      tempObj.scale.setScalar(pulse);
      tempObj.updateMatrix();
      phonesRef.current.setMatrixAt(i, tempObj.matrix);
    }
    phonesRef.current.instanceMatrix.needsUpdate = true;
  });

  if (!visible) return null;

  return (
    <group>
      <instancedMesh ref={pitRef} args={[patronGeo, undefined, pitData.length]} raycast={() => null}>
        <meshStandardMaterial color="#180d1e" roughness={0.85} emissive="#3d1430" emissiveIntensity={0.22} />
      </instancedMesh>
      <instancedMesh ref={upperRef} args={[patronGeo, undefined, upperData.length]} raycast={() => null}>
        <meshStandardMaterial color="#140c1a" roughness={0.9} emissive="#2a112b" emissiveIntensity={0.18} />
      </instancedMesh>
      <instancedMesh ref={phonesRef} args={[phoneGeo, undefined, phoneData.length]} raycast={() => null}>
        <meshBasicMaterial color="#fff1d6" toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/**
 * Full SOLARA AFTERGLOW-inspired Concert Arena environment (curved multi-tier bowl, glowing fascia ribbons,
 * vomitory tunnels, starburst LED wall, IMAG side screens, stage haze, beams, performers & pit crowd).
 */
export function ConcertArenaEnvironment({
  width,
  depth,
  screenW,
  screenH,
  firstRowZ,
  isMR,
  dollhouseMode,
  immersion,
  crowdMode,
}: {
  width: number;
  depth: number;
  screenW: number;
  screenH: number;
  firstRowZ: number;
  isMR: boolean;
  dollhouseMode: boolean;
  immersion: ImmersionVisuals;
  crowdMode: CrowdMode;
}) {
  const showShell = (!isMR && !dollhouseMode) || (isMR && immersion.showShell);
  const shellOpacity = isMR ? immersion.shellOpacity : 1;
  const bowlRx = width * 0.54;
  const bowlRz = depth * 0.62;

  return (
    <group>
      {/* Dramatic warm gold + magenta stage bounce lighting */}
      <pointLight position={[0, 4.4, -0.4]} intensity={42} distance={depth + 14} decay={1.6} color="#ffae5c" />
      <pointLight position={[-width * 0.35, 5.2, 2.2]} intensity={24} distance={depth + 8} decay={1.7} color="#ff3b9a" />
      <pointLight position={[width * 0.35, 5.2, 2.2]} intensity={24} distance={depth + 8} decay={1.7} color="#a855f7" />
      <pointLight position={[0, 8.5, depth * 0.55]} intensity={14} distance={depth + 10} decay={1.8} color="#4d4885" />

      {/* Main Arena Stage Deck + Catwalk Runway */}
      <group position={[0, 0.72, -1.0]}>
        <mesh>
          <boxGeometry args={[screenW + 2.2, 1.44, 4.4]} />
          <meshStandardMaterial color="#181322" roughness={0.34} metalness={0.48} />
        </mesh>
        {/* Glowing amber-magenta stage apron edge */}
        <mesh position={[0, 0.74, 2.2]}>
          <boxGeometry args={[screenW + 1.8, 0.065, 0.09]} />
          <meshBasicMaterial color="#ff9d5c" toneMapped={false} />
        </mesh>
        {/* Center runway catwalk protruding into the GA crowd pit */}
        <mesh position={[0, 0.02, 3.3]}>
          <boxGeometry args={[1.95, 1.4, 2.8]} />
          <meshStandardMaterial color="#181322" roughness={0.28} metalness={0.55} />
        </mesh>
        <mesh position={[0, 0.73, 4.68]}>
          <boxGeometry args={[1.95, 0.06, 0.08]} />
          <meshBasicMaterial color="#ff5ca8" toneMapped={false} />
        </mesh>
        {[-0.98, 0.98].map((sx) => (
          <mesh key={sx} position={[sx, 0.73, 3.3]}>
            <boxGeometry args={[0.06, 0.06, 2.75]} />
            <meshBasicMaterial color="#ffc46b" toneMapped={false} />
          </mesh>
        ))}

        {/* Blazing SOLARA starburst main LED backdrop */}
        <ConcertAfterglowBackdrop width={screenW * 1.06} height={screenH * 1.24} position={[0, 3.55, -1.85]} />

        {/* Dark vertical truss towers framing the LED wall for architectural concert depth */}
        {[-1, 1].map((side) => (
          <mesh key={`tower-${side}`} position={[side * (screenW * 0.54 + 0.1), 3.6, -1.5]}>
            <boxGeometry args={[0.32, 7.2, 0.4]} />
            <meshStandardMaterial color="#14111c" metalness={0.65} roughness={0.35} />
          </mesh>
        ))}

        {/* Flanking tall portrait IMAG screens echoing main starburst */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * (screenW * 0.56 + 1.35), 3.35, -1.15]} rotation={[0, -side * 0.28, 0]}>
            <mesh position={[0, 0, -0.05]}>
              <boxGeometry args={[2.55, 4.7, 0.14]} />
              <meshStandardMaterial color="#14111c" roughness={0.6} />
            </mesh>
            <ConcertAfterglowBackdrop width={2.35} height={4.45} position={[0, 0, 0.04]} />
          </group>
        ))}

        {/* Dual suspended PA line-array speaker stacks */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * (screenW * 0.52 + 0.15), 4.75, 0.9]}>
            {Array.from({ length: 6 }, (_, i) => (
              <mesh key={i} position={[0, -i * 0.34, i * 0.04]} rotation={[i * 0.06, 0, 0]}>
                <boxGeometry args={[0.68, 0.28, 0.48]} />
                <meshStandardMaterial color="#1c1f2b" metalness={0.4} roughness={0.65} />
              </mesh>
            ))}
          </group>
        ))}

        {/* 4 dramatic backlit performer silhouettes (dark bodies + shoulders/legs/mic stand) */}
        {[-2.4, -0.35, 1.9, 0.0].map((px, i) => {
          const pz = i === 3 ? 3.55 : 0.75 + (i % 2) * 0.35;
          return (
            <group key={i} position={[px, 0.72, pz]}>
              {/* Legs */}
              {[-0.08, 0.08].map((lx) => (
                <mesh key={lx} position={[lx, 0.4, 0]}>
                  <cylinderGeometry args={[0.055, 0.045, 0.8, 8]} />
                  <meshStandardMaterial color="#0b0612" roughness={0.75} />
                </mesh>
              ))}
              {/* Torso & shoulders */}
              <mesh position={[0, 1.02, 0]} scale={[1.25, 1, 0.65]}>
                <cylinderGeometry args={[0.16, 0.13, 0.54, 10]} />
                <meshStandardMaterial color="#0b0612" emissive="#2a0d22" emissiveIntensity={0.22} roughness={0.65} />
              </mesh>
              {/* Head */}
              <mesh position={[0, 1.46, 0]}>
                <sphereGeometry args={[0.11, 10, 8]} />
                <meshStandardMaterial color="#0b0612" emissive="#3d1828" emissiveIntensity={0.2} roughness={0.6} />
              </mesh>
              {/* Mic stand for front vocalist */}
              {i === 3 && (
                <mesh position={[0.16, 0.68, -0.26]}>
                  <cylinderGeometry args={[0.012, 0.012, 1.36, 6]} />
                  <meshStandardMaterial color="#2a2d36" metalness={0.7} roughness={0.3} />
                </mesh>
              )}
              {/* Guitar neck for band mates */}
              {i !== 3 && (
                <mesh position={[0.18, 0.96, -0.14]} rotation={[0, 0.15, -0.65]}>
                  <boxGeometry args={[0.05, 0.72, 0.03]} />
                  <meshStandardMaterial color="#1a1220" metalness={0.3} roughness={0.5} />
                </mesh>
              )}
            </group>
          );
        })}

        {/* Heavy overhead steel lighting truss + glowing fixture bars */}
        <mesh position={[0, 7.15, 1.35]}>
          <boxGeometry args={[screenW * 1.18, 0.28, 0.36]} />
          <meshStandardMaterial color="#2a2f42" metalness={0.68} roughness={0.34} />
        </mesh>
        <mesh position={[0, 7.55, 4.4]}>
          <boxGeometry args={[screenW * 0.9, 0.22, 0.28]} />
          <meshStandardMaterial color="#2a2f42" metalness={0.68} roughness={0.34} />
        </mesh>
      </group>

      {/* Atmospheric drifting stage haze & sweeping spotlight cones */}
      <StageHazeLayer width={screenW * 1.5} height={6.6} baseZ={0.9} baseY={3.2} opacityScale={immersion.beamOpacity} />
      <StageLightBeams width={screenW * 1.12} trussY={7.75} trussZ={0.35} opacityScale={immersion.beamOpacity} />

      {/* Suspended glowing center scoreboard ring */}
      <group position={[0, 9.2, depth * 0.36]}>
        <mesh>
          <cylinderGeometry args={[2.9, 2.7, 1.45, 24, 1, true]} />
          <meshStandardMaterial color="#1b1429" emissive="#9b2c68" emissiveIntensity={0.5} roughness={0.35} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, -0.74, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[2.72, 0.045, 8, 36]} />
          <meshBasicMaterial color="#ffb347" toneMapped={false} />
        </mesh>
      </group>

      {/* Curved sweeping multi-tier arena bowl surround with glowing LED fascia ribbons & stair lights */}
      {showShell && (
        <group>
          <mesh position={[0, 6.2, depth * 0.32]} scale={[bowlRx / 10, 1, bowlRz / 10]}>
            <cylinderGeometry args={[10.8, 10.6, 13.6, 40, 1, true]} />
            <meshStandardMaterial
              color="#14111c"
              roughness={0.94}
              side={THREE.BackSide}
              transparent={isMR}
              opacity={shellOpacity}
            />
          </mesh>
          {[
            { y: 1.45, r: 10.45, col: '#ff9d5c' },
            { y: 3.65, r: 10.55, col: '#e0428a' },
            { y: 6.1, r: 10.62, col: '#ffd280' },
          ].map((ring) => (
            <mesh
              key={ring.y}
              position={[0, ring.y, depth * 0.32]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={[bowlRx / 10, bowlRz / 10, 1]}
            >
              <torusGeometry args={[ring.r, 0.065, 8, 48]} />
              <meshBasicMaterial color={ring.col} toneMapped={false} transparent={isMR} opacity={shellOpacity} />
            </mesh>
          ))}
          {[1.35, 3.55, 6.0].map((y, idx) => (
            <mesh
              key={y}
              position={[0, y, depth * 0.32]}
              scale={[bowlRx / 10, 1, bowlRz / 10]}
            >
              <cylinderGeometry args={[10.5 + idx * 0.05, 10.3 + idx * 0.05, 0.25, 40, 1, true]} />
              <meshStandardMaterial
                color="#1c1927"
                roughness={0.9}
                side={THREE.BackSide}
                transparent={isMR}
                opacity={shellOpacity}
              />
            </mesh>
          ))}
          <mesh position={[0, 12.6, depth * 0.32]} rotation={[Math.PI / 2, 0, 0]}>
            <circleGeometry args={[Math.max(bowlRx, bowlRz) * 1.35, 36]} />
            <meshStandardMaterial color="#0b0912" roughness={0.95} transparent={isMR} opacity={shellOpacity} />
          </mesh>
        </group>
      )}

      {/* Backlit GA pit crowd + bowl crowd + twinkling phone lights */}
      <ArenaCrowdAtmosphere
        width={width}
        depth={depth}
        firstRowZ={firstRowZ}
        visible={crowdMode !== 'off'}
      />
    </group>
  );
}

/**
 * Gilded live-theater concert hall environment (proscenium arch, velvet curtains, warm wood stage,
 * curved golden mezzanine ribbon, footlights, atmospheric haze & spotlight cones).
 */
export function TheaterHallEnvironment({
  width,
  depth,
  screenW,
  screenH,
  screenTex,
  isMR,
  dollhouseMode,
  immersion,
}: {
  width: number;
  depth: number;
  screenW: number;
  screenH: number;
  screenTex: THREE.CanvasTexture | null;
  isMR: boolean;
  dollhouseMode: boolean;
  immersion: ImmersionVisuals;
}) {
  const showShell = (!isMR && !dollhouseMode) || (isMR && immersion.showShell);
  const shellOpacity = isMR ? immersion.shellOpacity : 1;

  return (
    <group>
      <pointLight position={[0, 4.2, 0.4]} intensity={32} distance={depth + 10} decay={1.6} color="#ffcb85" />
      <pointLight position={[-width * 0.38, 3.8, depth * 0.38]} intensity={10} distance={14} decay={1.8} color="#ff9d5c" />
      <pointLight position={[width * 0.38, 3.8, depth * 0.38]} intensity={10} distance={14} decay={1.8} color="#ff9d5c" />

      <group position={[0, 0.72, -0.6]}>
        {/* Warm walnut concert stage deck */}
        <mesh>
          <boxGeometry args={[screenW + 1.4, 1.42, 3.8]} />
          <meshStandardMaterial color="#3c261b" roughness={0.58} metalness={0.1} />
        </mesh>
        {/* Golden footlights */}
        <mesh position={[0, 0.72, 1.88]}>
          <boxGeometry args={[screenW + 0.6, 0.055, 0.08]} />
          <meshBasicMaterial color="#ffc973" toneMapped={false} />
        </mesh>
        {/* Warm golden backdrop screen */}
        <mesh position={[0, 3.1, -1.45]}>
          <planeGeometry args={[screenW * 0.92, screenH * 1.05]} />
          <meshStandardMaterial
            map={screenTex ?? undefined}
            color="#fff0d8"
            emissive="#c4742a"
            emissiveIntensity={0.62}
          />
        </mesh>
        {/* Gilded proscenium arch framing */}
        <mesh position={[0, screenH * 1.05 + 1.0, -0.5]}>
          <boxGeometry args={[screenW + 1.8, 0.42, 0.45]} />
          <meshStandardMaterial color="#c9994a" metalness={0.72} roughness={0.28} />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={side}>
            {/* Gilded proscenium side pilasters */}
            <mesh position={[side * (screenW / 2 + 0.72), 3.15, -0.5]}>
              <boxGeometry args={[0.38, 6.2, 0.45]} />
              <meshStandardMaterial color="#c9994a" metalness={0.72} roughness={0.28} />
            </mesh>
            {/* Crimson velvet stage drapes */}
            <mesh position={[side * (screenW / 2 + 0.05), 3.1, -0.85]}>
              <boxGeometry args={[1.15, 5.9, 0.34]} />
              <meshStandardMaterial color="#581422" roughness={0.95} />
            </mesh>
          </group>
        ))}
      </group>

      <StageHazeLayer width={screenW * 1.2} height={5.2} baseZ={0.9} baseY={2.8} opacityScale={immersion.beamOpacity * 0.65} />
      <StageLightBeams width={screenW * 0.9} trussY={6.9} trussZ={0.2} opacityScale={immersion.beamOpacity} warmHall />

      {showShell && (
        <group>
          {[-1, 1].map((side) => (
            <group key={side} position={[side * (width / 2), 0, 0]}>
              <mesh position={[0, 4.6, depth / 2 - 1]} rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]}>
                <planeGeometry args={[depth + 2.4, 9.8]} />
                <meshStandardMaterial color="#231618" roughness={0.86} transparent={isMR} opacity={shellOpacity} />
              </mesh>
              {/* Warm walnut acoustic panels + brass sconces */}
              {Array.from({ length: Math.floor(depth / 2.6) }, (_, i) => (
                <group key={i} position={[-side * 0.12, 0, 1.5 + i * 2.6]}>
                  <mesh position={[0, 4.1, 0]}>
                    <boxGeometry args={[0.09, 5.6, 2.05]} />
                    <meshStandardMaterial color={i % 2 ? '#3d271c' : '#4a3022'} roughness={0.78} />
                  </mesh>
                  <mesh position={[-side * 0.07, 2.75, 0]}>
                    <boxGeometry args={[0.08, 0.42, 0.16]} />
                    <meshBasicMaterial color="#ffd594" toneMapped={false} />
                  </mesh>
                </group>
              ))}
              {/* Balcony rail accent */}
              <mesh position={[-side * 0.65, 4.2, depth * 0.56]}>
                <boxGeometry args={[0.14, 0.08, depth * 0.45]} />
                <meshBasicMaterial color="#d4a759" toneMapped={false} />
              </mesh>
            </group>
          ))}
          <mesh position={[0, 4.6, depth - 0.2]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[width + 1.4, 9.8]} />
            <meshStandardMaterial color="#181014" roughness={0.94} transparent={isMR} opacity={shellOpacity} />
          </mesh>
          <mesh position={[0, 9.4, depth / 2 - 1]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[width + 1.4, depth + 2.4]} />
            <meshStandardMaterial color="#120d10" roughness={0.95} transparent={isMR} opacity={shellOpacity} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/**
 * Animated HDR-look widescreen cinema feature shader (golden-dusk desert horizon with slow atmospheric sweep)
 * so the cinema screen glows vividly and casts warm bounce light across acoustic slat walls.
 */
export function CinemaFeatureScreen({
  width,
  height,
  position,
  screenLabel,
}: {
  width: number;
  height: number;
  position: [number, number, number];
  screenLabel: string;
}) {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const labelTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, 512, 128);
    ctx.fillStyle = 'rgba(255, 244, 224, 0.55)';
    ctx.font = '600 22px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(screenLabel, 256, 72);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [screenLabel]);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        toneMapped: false,
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          precision highp float;
          varying vec2 vUv;
          uniform float uTime;

          void main() {
            vec2 uv = vUv;
            // Subtle anamorphic cinema letterbox bars
            if (uv.y < 0.085 || uv.y > 0.915) {
              gl_FragColor = vec4(0.015, 0.018, 0.025, 1.0);
              return;
            }
            float y = (uv.y - 0.085) / 0.83;
            vec3 skyTop = vec3(0.08, 0.14, 0.30);
            vec3 skyMid = vec3(0.55, 0.28, 0.32);
            vec3 horizon = vec3(1.0, 0.62, 0.28);
            vec3 col = mix(horizon, skyMid, smoothstep(0.28, 0.62, y));
            col = mix(col, skyTop, smoothstep(0.55, 1.0, y));

            // Glowing low sun drifting gently
            vec2 sunPos = vec2(0.52 + 0.03 * sin(uTime * 0.12), 0.36);
            float d = length((uv - sunPos) * vec2(2.1, 1.0));
            col += vec3(1.0, 0.88, 0.56) * exp(-d * 5.2) * 1.1;
            col += vec3(1.0, 0.45, 0.22) * exp(-d * 2.1) * 0.35;

            // Layered desert dune ridge silhouettes
            float ridgeA = 0.28 + 0.05 * sin(uv.x * 6.5 + 0.4) + 0.025 * sin(uv.x * 13.0);
            float ridgeB = 0.19 + 0.04 * cos(uv.x * 5.2 - 1.1) + 0.02 * sin(uv.x * 11.0);
            if (y < ridgeA) col = mix(vec3(0.32, 0.14, 0.12), vec3(0.14, 0.08, 0.10), smoothstep(ridgeA, ridgeA - 0.08, y));
            if (y < ridgeB) col = mix(vec3(0.16, 0.08, 0.09), vec3(0.05, 0.04, 0.06), smoothstep(ridgeB, 0.0, y));

            // Subtle vignette
            float vig = smoothstep(0.0, 0.22, uv.x) * smoothstep(1.0, 0.78, uv.x);
            col *= 0.76 + 0.24 * vig;

            gl_FragColor = vec4(clamp(col, 0.0, 1.4), 1.0);
          }
        `,
      }),
    [],
  );

  useEffect(() => () => {
    mat.dispose();
    labelTex?.dispose();
  }, [mat, labelTex]);

  useFrame((_, dt) => {
    if (!reduced) mat.uniforms.uTime.value += dt;
  });

  return (
    <group position={position}>
      <mesh material={mat}>
        <planeGeometry args={[width, height]} />
      </mesh>
      {labelTex && (
        <mesh position={[0, -height * 0.34, 0.02]}>
          <planeGeometry args={[width * 0.44, height * 0.22]} />
          <meshBasicMaterial map={labelTex} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}
