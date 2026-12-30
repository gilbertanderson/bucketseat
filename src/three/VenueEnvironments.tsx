import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  buildCheeringPatronGeometry,
  buildPatronSilhouetteGeometry,
  buildPerformerSilhouetteGeometry,
  seatHash,
  type CrowdMode,
  type ImmersionVisuals,
} from '../scene/xrSpatial';
import { WallSconceAsset, type SconcePlacement } from './AssetRendering';
import { buildFlutedCurtainGeometry, buildOpenLatticeTrussGeometry } from './geometryUtils';
import { createRimLitMaterial, usePbrTextures } from './pbrAssets';

function prefersReducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * SOLARA AFTERGLOW-inspired blazing radial starburst LED stage backdrop.
 * Molten white-gold core -> amber/coral sun rays -> magenta/violet outer corona + crisp LED matrix.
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

            float rayA = pow(max(0.0, cos(ang * 18.0 + uTime * 0.14)), 4.0);
            float rayB = pow(max(0.0, cos(ang * 11.0 - uTime * 0.09 + 1.1)), 5.0);
            float rayC = pow(max(0.0, 0.5 + 0.5 * sin(ang * 32.0 + uTime * 0.22)), 2.2);
            float rays = rayA * 0.56 + rayB * 0.30 + rayC * 0.20;

            vec3 bgViolet = vec3(0.04, 0.012, 0.085);
            vec3 magenta = vec3(0.76, 0.10, 0.46);
            vec3 coral = vec3(0.96, 0.32, 0.16);
            vec3 gold = vec3(1.0, 0.78, 0.28);
            vec3 coreWhite = vec3(1.0, 0.96, 0.86);

            float halo = exp(-r * 1.9);
            float flare = exp(-r * 4.2);
            float hotCore = exp(-r * 10.5);

            vec3 col = mix(bgViolet, magenta, smoothstep(1.18, 0.16, r) * (0.24 + 0.76 * rayB + 0.22 * halo));
            col = mix(col, coral, smoothstep(0.84, 0.14, r) * (0.18 + 0.82 * rays));
            col += gold * rays * halo * 0.92;
            col += coral * rayA * exp(-r * 1.35) * 0.34;
            col += gold * flare * 0.68;
            col = mix(col, coreWhite, clamp(hotCore * 1.12, 0.0, 1.0));

            float streak = exp(-abs(p.y) * 20.0) * exp(-r * 1.8);
            col += vec3(1.0, 0.74, 0.40) * streak * 0.42;
            float led = 0.89 + 0.11 * sin(vUv.x * 260.0) * sin(vUv.y * 140.0);
            float vignette = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x) * smoothstep(0.0, 0.09, vUv.y);
            col *= led * (0.38 + 0.62 * vignette);

            gl_FragColor = vec4(clamp(col, 0.0, 1.34), 1.0);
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
            float alpha = radial * lowFade * edge * (0.35 + 0.65 * drift) * 0.09 * uOpacity;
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
      {[0, 1.1].map((dz, i) => (
        <mesh key={dz} position={[0, baseY - i * 0.25, baseZ + dz]} material={mat} raycast={() => null} renderOrder={4}>
          <planeGeometry args={[width + i * 2.2, height * (0.85 + i * 0.08)]} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * 8 articulated moving-head concert fixtures (matte mounting yoke + cylindrical head + recessed HDR Fresnel lens
 * + Gaussian-feathered volumetric spotlight cones with zero hard outlines).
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
    () => Array.from({ length: count }, (_, i) => (i / (count - 1) - 0.5) * width * 0.88),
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
          uTime: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.FrontSide,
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
          uniform float uTime;
          void main() {
            float ndv = abs(dot(normalize(vNormal), normalize(vViewDir)));
            float feather = pow(ndv, 2.35);
            float core = pow(ndv, 5.2) * 0.38;
            float topFade = smoothstep(1.0, 0.92, vUv.y);
            float botFade = smoothstep(0.03, 0.46, vUv.y);
            float dust = 0.88 + 0.12 * sin(vUv.y * 28.0 - uTime * 1.1 + vUv.x * 12.566);
            float alpha = (feather * 0.16 + core * 0.56) * topFade * botFade * mix(0.03, 0.92, vUv.y) * dust * uOpacity;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      });
    });
  }, [count, warmHall]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    for (const m of beamMats) m.uniforms.uOpacity.value = opacityScale;
  }, [beamMats, opacityScale]);

  useEffect(() => () => beamMats.forEach((m) => m.dispose()), [beamMats]);

  useFrame(({ clock }) => {
    const t = reduced ? 1.2 : clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      beamMats[i].uniforms.uTime.value = t;
      const p = pivots.current[i];
      if (!p) continue;
      const spread = (i - (count - 1) / 2) * (i % 2 === 0 ? 0.16 : -0.1);
      p.rotation.z = spread + (reduced ? 0 : Math.sin(t * 0.45 + i * 0.9) * 0.22);
      p.rotation.x = 0.28 + (reduced ? 0 : Math.cos(t * 0.32 + i * 0.65) * 0.12);
    }
  });

  if (opacityScale <= 0.02) return null;

  const coneH = Math.max(4.4, trussY - 1.38);

  return (
    <group>
      {xs.map((x, i) => (
        <group key={i} position={[x, trussY - 0.14, trussZ]}>
          {/* Dark steel truss mounting clamp & U-yoke */}
          <mesh position={[0, 0.12, 0]}>
            <boxGeometry args={[0.3, 0.06, 0.2]} />
            <meshStandardMaterial color="#181b24" metalness={0.75} roughness={0.38} />
          </mesh>
          {[-0.15, 0.15].map((yx) => (
            <mesh key={yx} position={[yx, 0.0, 0]}>
              <boxGeometry args={[0.04, 0.24, 0.06]} />
              <meshStandardMaterial color="#181b24" metalness={0.75} roughness={0.38} />
            </mesh>
          ))}
          <group
            ref={(g) => {
              pivots.current[i] = g;
            }}
          >
            {/* Articulated lamp barrel housing */}
            <mesh position={[0, 0.04, 0]}>
              <cylinderGeometry args={[0.125, 0.155, 0.28, 16]} />
              <meshStandardMaterial color="#1d202b" metalness={0.68} roughness={0.36} />
            </mesh>
            {/* Glowing recessed HDR Fresnel lens */}
            <mesh position={[0, -0.105, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.125, 16]} />
              <meshBasicMaterial color={warmHall ? '#ffe2a8' : i % 2 === 0 ? '#ffe8b0' : '#ff7bc3'} toneMapped={false} />
            </mesh>
            {/* Soft Gaussian-feathered inner + outer volumetric light cone */}
            <mesh position={[0, -coneH / 2, 0]} material={beamMats[i]} raycast={() => null} renderOrder={5}>
              <cylinderGeometry args={[0.13, warmHall ? 1.55 : 1.75, coneH, 20, 1, true]} />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
}

/**
 * Dense backlit rim-lit arena crowd (~560 GA pit silhouettes with cheering arms + ~280 bowl fans + ~140 phone lights).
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
  const pitCalmRef = useRef<THREE.InstancedMesh>(null);
  const pitCheerRef = useRef<THREE.InstancedMesh>(null);
  const upperRef = useRef<THREE.InstancedMesh>(null);
  const phonesRef = useRef<THREE.InstancedMesh>(null);

  const patronGeo = useMemo(() => buildPatronSilhouetteGeometry(), []);
  const cheerGeo = useMemo(() => buildCheeringPatronGeometry(), []);
  const phoneGeo = useMemo(() => new THREE.SphereGeometry(0.036, 6, 5), []);

  const pitMat = useMemo(
    () =>
      createRimLitMaterial({
        color: '#0e0814',
        rimColor: '#ff9648',
        rimIntensity: 0.36,
        rimPower: 3.4,
        roughness: 0.9,
        emissive: '#000000',
        emissiveIntensity: 0,
      }),
    [],
  );
  const upperMat = useMemo(
    () =>
      createRimLitMaterial({
        color: '#0b0712',
        rimColor: '#d44c8e',
        rimIntensity: 0.28,
        rimPower: 3.4,
        roughness: 0.94,
        emissive: '#000000',
        emissiveIntensity: 0,
      }),
    [],
  );

  useEffect(
    () => () => {
      patronGeo.dispose();
      cheerGeo.dispose();
      phoneGeo.dispose();
      pitMat.dispose();
      upperMat.dispose();
    },
    [patronGeo, cheerGeo, phoneGeo, pitMat, upperMat],
  );

  const { pitCalm, pitCheer } = useMemo(() => {
    const calm: Array<{ x: number; z: number; scale: number; color: string }> = [];
    const cheer: Array<{ x: number; z: number; scale: number; color: string; flip: number }> = [];
    const colors = ['#1b0e1f', '#261224', '#160d1c', '#2c1622', '#120a18'];
    const rows = 14;
    const cols = 26;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const h1 = seatHash(r * 3 + 7, c * 5 + 11);
        const h2 = seatHash(r * 13 + 3, c * 7 + 19);
        const x = (c / (cols - 1) - 0.5) * (width * 0.94) + (h1 - 0.5) * 0.28;
        const z = 1.65 + (r / (rows - 1)) * Math.max(2.1, firstRowZ - 1.9) + (h2 - 0.5) * 0.16;
        if (z < 3.05 && Math.abs(x) < 1.15) continue;
        const entry = {
          x,
          z,
          scale: 0.74 + h1 * 0.24,
          color: colors[Math.floor(h1 * colors.length) % colors.length],
        };
        if (h2 > 0.72) cheer.push({ ...entry, flip: h1 > 0.5 ? 1 : -1 });
        else calm.push(entry);
      }
    }
    return { pitCalm: calm, pitCheer: cheer };
  }, [width, firstRowZ]);

  const phoneData = useMemo(() => {
    const arr: Array<{ x: number; y: number; z: number; phase: number; warm: boolean }> = [];
    for (let i = 0; i < 140; i++) {
      const h1 = seatHash(i + 41, i * 3 + 17);
      const h2 = seatHash(i * 5 + 9, i + 73);
      const x = (h1 - 0.5) * (width * 0.95);
      const z = 1.85 + h2 * (depth * 0.74);
      if (z < 3.05 && Math.abs(x) < 1.2) continue;
      const inPit = z < firstRowZ;
      const y = inPit ? 1.05 + h1 * 0.34 : 1.05 + ((z - firstRowZ) / Math.max(1, depth)) * 4.2 + h1 * 0.48;
      arr.push({ x, y, z, phase: h2 * Math.PI * 2, warm: h1 > 0.26 });
    }
    return arr;
  }, [width, depth, firstRowZ]);

  const upperData = useMemo(() => {
    const arr: Array<{ x: number; y: number; z: number; rotY: number; scale: number }> = [];
    for (let tier = 0; tier < 3; tier++) {
      const radiusX = width * 0.54 + tier * 1.1;
      const radiusZ = depth * 0.62 + tier * 1.18;
      const y = 1.45 + tier * 2.25;
      for (let i = 0; i < 64; i++) {
        const h = seatHash(tier * 17 + i, i * 3 + 29);
        if (h < 0.08) continue;
        const t = i / 63;
        const angle = -Math.PI * 0.64 + t * Math.PI * 1.28;
        const x = Math.sin(angle) * radiusX;
        const z = depth * 0.25 + Math.cos(angle) * radiusZ;
        if (z < 0.5) continue;
        arr.push({ x, y, z, rotY: angle + Math.PI, scale: 0.82 + h * 0.2 });
      }
    }
    return arr;
  }, [width, depth]);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    if (pitCalmRef.current) {
      pitCalm.forEach((p, i) => {
        dummy.position.set(p.x, -0.02, p.z);
        dummy.rotation.set(0, Math.atan2(-p.x, -p.z - 2.0) * 0.5, 0);
        dummy.scale.set(p.scale, p.scale, p.scale);
        dummy.updateMatrix();
        pitCalmRef.current!.setMatrixAt(i, dummy.matrix);
        pitCalmRef.current!.setColorAt(i, color.set(p.color));
      });
      pitCalmRef.current.instanceMatrix.needsUpdate = true;
      if (pitCalmRef.current.instanceColor) pitCalmRef.current.instanceColor.needsUpdate = true;
      pitCalmRef.current.computeBoundingSphere();
    }

    if (pitCheerRef.current) {
      pitCheer.forEach((p, i) => {
        dummy.position.set(p.x, -0.02, p.z);
        dummy.rotation.set(0, Math.atan2(-p.x, -p.z - 2.0) * 0.5, 0);
        dummy.scale.set(p.scale * p.flip, p.scale, p.scale);
        dummy.updateMatrix();
        pitCheerRef.current!.setMatrixAt(i, dummy.matrix);
        pitCheerRef.current!.setColorAt(i, color.set(p.color));
      });
      pitCheerRef.current.instanceMatrix.needsUpdate = true;
      if (pitCheerRef.current.instanceColor) pitCheerRef.current.instanceColor.needsUpdate = true;
      pitCheerRef.current.computeBoundingSphere();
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
        phonesRef.current!.setColorAt(i, color.set(ph.warm ? '#ffe9c4' : '#cce8ff'));
      });
      phonesRef.current.instanceMatrix.needsUpdate = true;
      if (phonesRef.current.instanceColor) phonesRef.current.instanceColor.needsUpdate = true;
      phonesRef.current.computeBoundingSphere();
    }
  }, [pitCalm, pitCheer, upperData, phoneData]);

  const tempObj = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    if (!visible || reduced || !phonesRef.current) return;
    const t = clock.elapsedTime;
    for (let i = 0; i < phoneData.length; i++) {
      const ph = phoneData[i];
      const pulse = 0.65 + 0.58 * Math.sin(t * 2.1 + ph.phase);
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
      <instancedMesh ref={pitCalmRef} args={[patronGeo, pitMat, pitCalm.length]} raycast={() => null} />
      <instancedMesh ref={pitCheerRef} args={[cheerGeo, pitMat, pitCheer.length]} raycast={() => null} />
      <instancedMesh ref={upperRef} args={[patronGeo, upperMat, upperData.length]} raycast={() => null} />
      <instancedMesh ref={phonesRef} args={[phoneGeo, undefined, phoneData.length]} raycast={() => null}>
        <meshBasicMaterial color="#fff1d6" toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/**
 * Full SOLARA AFTERGLOW + Wembley reference Concert Arena environment:
 * - Open-lattice aluminum overhead roof trusses & vertical LED framing towers
 * - Articulated moving-head spotlight fixtures with soft Gaussian volumetric beams
 * - J-curve banana PA line-array hangs
 * - Organic rim-lit performers + full drum kit riser + wedge monitors + amp stacks + boom mic
 * - 3-tier curved arena bowl with glass balustrades, aisle stair lights & ~850 rim-lit fans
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
  const pbr = usePbrTextures();
  const showShell = (!isMR && !dollhouseMode) || (isMR && immersion.showShell);
  const shellOpacity = isMR ? immersion.shellOpacity : 1;
  const bowlRx = width * 0.54;
  const bowlRz = depth * 0.62;

  const performerGeo = useMemo(() => buildPerformerSilhouetteGeometry(), []);
  const performerMat = useMemo(
    () =>
      createRimLitMaterial({
        color: '#07040b',
        rimColor: '#ffb052',
        rimIntensity: 0.45,
        rimPower: 3.4,
        roughness: 0.65,
        emissive: '#000000',
        emissiveIntensity: 0,
      }),
    [],
  );
  const trussMainGeo = useMemo(() => buildOpenLatticeTrussGeometry(screenW * 1.18, 0.36, 0.36, 10, 'x'), [screenW]);
  const trussFrontGeo = useMemo(() => buildOpenLatticeTrussGeometry(screenW * 0.92, 0.28, 0.28, 8, 'x'), [screenW]);
  const trussTowerGeo = useMemo(() => buildOpenLatticeTrussGeometry(7.4, 0.38, 0.38, 8, 'y'), []);

  useEffect(
    () => () => {
      performerGeo.dispose();
      performerMat.dispose();
      trussMainGeo.dispose();
      trussFrontGeo.dispose();
      trussTowerGeo.dispose();
    },
    [performerGeo, performerMat, trussMainGeo, trussFrontGeo, trussTowerGeo],
  );

  const aisleAngles = useMemo(() => [-1.35, -0.9, -0.45, 0, 0.45, 0.9, 1.35], []);

  return (
    <group>
      <pointLight position={[0, 4.4, -0.4]} intensity={10} distance={depth + 14} decay={1.7} color="#ffae5c" />
      <pointLight position={[-width * 0.35, 5.2, 2.2]} intensity={9} distance={depth + 8} decay={1.8} color="#ff3b9a" />
      <pointLight position={[width * 0.35, 5.2, 2.2]} intensity={9} distance={depth + 8} decay={1.8} color="#a855f7" />
      <pointLight position={[0, 8.5, depth * 0.55]} intensity={6} distance={depth + 10} decay={1.8} color="#4d4885" />

      {/* Main Arena Stage Deck + Catwalk Runway */}
      <group position={[0, 0.72, -1.0]}>
        <mesh receiveShadow>
          <boxGeometry args={[screenW + 2.2, 1.44, 4.4]} />
          <meshStandardMaterial color="#181322" roughness={0.16} metalness={0.58} />
        </mesh>
        <mesh position={[0, 0.74, 2.2]}>
          <boxGeometry args={[screenW + 1.8, 0.065, 0.09]} />
          <meshBasicMaterial color="#ff9d5c" toneMapped={false} />
        </mesh>
        {/* Center runway catwalk protruding into the GA crowd pit */}
        <mesh position={[0, 0.02, 3.3]} receiveShadow>
          <boxGeometry args={[1.95, 1.4, 2.8]} />
          <meshStandardMaterial color="#181322" roughness={0.16} metalness={0.58} />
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

        {/* Angled wedge floor monitors along stage lip & catwalk */}
        {[-4.2, -2.6, 2.6, 4.2].map((mx) => (
          <mesh key={`mon-${mx}`} position={[mx, 0.82, 1.85]} rotation={[0.42, 0, 0]}>
            <boxGeometry args={[0.56, 0.24, 0.34]} />
            <meshStandardMaterial color="#14131c" roughness={0.72} metalness={0.35} />
          </mesh>
        ))}
        {[-0.65, 0.65].map((mx) => (
          <mesh key={`cmon-${mx}`} position={[mx, 0.82, 4.35]} rotation={[0.42, 0, 0]}>
            <boxGeometry args={[0.46, 0.22, 0.3]} />
            <meshStandardMaterial color="#14131c" roughness={0.72} metalness={0.35} />
          </mesh>
        ))}

        {/* Twin Guitar Amp Half-Stacks */}
        {[-4.6, 4.6].map((ax) => (
          <group key={`amp-${ax}`} position={[ax, 0.72, -0.4]} rotation={[0, -Math.sign(ax) * 0.25, 0]}>
            <mesh position={[0, 0.56, 0]}>
              <boxGeometry args={[0.92, 1.12, 0.48]} />
              <meshStandardMaterial color="#15141b" roughness={0.82} />
            </mesh>
            <mesh position={[0, 1.24, 0]}>
              <boxGeometry args={[0.88, 0.26, 0.34]} />
              <meshStandardMaterial color="#1c1924" metalness={0.3} roughness={0.5} />
            </mesh>
            <mesh position={[0, 1.24, 0.18]}>
              <boxGeometry args={[0.72, 0.06, 0.02]} />
              <meshBasicMaterial color="#ffb86c" toneMapped={false} />
            </mesh>
          </group>
        ))}

        {/* Sculpted Drum Kit on glowing-trim riser */}
        <group position={[0, 0.72, -0.55]}>
          <mesh position={[0, 0.18, 0]}>
            <boxGeometry args={[2.5, 0.36, 1.9]} />
            <meshStandardMaterial color="#15111c" roughness={0.48} metalness={0.4} />
          </mesh>
          <mesh position={[0, 0.365, 0.94]}>
            <boxGeometry args={[2.46, 0.035, 0.05]} />
            <meshBasicMaterial color="#ff9d5c" toneMapped={false} />
          </mesh>
          {/* Kick drum */}
          <mesh position={[0, 0.7, 0.22]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.32, 0.32, 0.44, 18]} />
            <meshStandardMaterial color="#18121f" metalness={0.55} roughness={0.3} />
          </mesh>
          {/* Snare & floor tom */}
          <mesh position={[-0.45, 0.84, 0.02]}>
            <cylinderGeometry args={[0.18, 0.18, 0.14, 14]} />
            <meshStandardMaterial color="#2a2434" metalness={0.6} roughness={0.32} />
          </mesh>
          <mesh position={[0.48, 0.72, -0.05]}>
            <cylinderGeometry args={[0.24, 0.24, 0.38, 14]} />
            <meshStandardMaterial color="#1e1726" metalness={0.5} roughness={0.32} />
          </mesh>
          {/* Crash & ride brass cymbals */}
          {[
            [-0.78, 1.24, 0.25, 0.28],
            [0.75, 1.2, 0.15, 0.3],
            [-0.65, 1.04, -0.25, 0.2],
          ].map(([cx, cy, cz, cr], idx) => (
            <group key={idx} position={[cx, cy, cz]}>
              <mesh rotation={[0.14, 0, idx === 0 ? 0.15 : -0.15]}>
                <cylinderGeometry args={[cr, cr, 0.015, 16]} />
                <meshStandardMaterial color="#d4b26a" metalness={0.85} roughness={0.22} />
              </mesh>
              <mesh position={[0, -(cy - 0.36) / 2, 0]}>
                <cylinderGeometry args={[0.01, 0.012, cy - 0.36, 6]} />
                <meshStandardMaterial color="#687285" metalness={0.8} roughness={0.25} />
              </mesh>
            </group>
          ))}
        </group>

        {/* Blazing SOLARA starburst main LED backdrop */}
        <ConcertAfterglowBackdrop width={screenW * 1.06} height={screenH * 1.24} position={[0, 3.55, -1.85]} />

        {/* Real open-lattice vertical truss towers framing the LED wall */}
        {[-1, 1].map((side) => (
          <mesh key={`tower-${side}`} position={[side * (screenW * 0.54 + 0.12), 3.65, -1.48]} geometry={trussTowerGeo}>
            <meshStandardMaterial
              color="#3d455e"
              emissive="#1e1730"
              emissiveIntensity={0.35}
              metalness={0.74}
              roughness={0.32}
              normalMap={pbr?.metalNor}
              normalScale={new THREE.Vector2(0.18, 0.18)}
            />
          </mesh>
        ))}

        {/* Flanking tall portrait IMAG screens echoing main starburst */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * (screenW * 0.56 + 1.38), 3.35, -1.15]} rotation={[0, -side * 0.28, 0]}>
            <mesh position={[0, 0, -0.05]}>
              <boxGeometry args={[2.55, 4.7, 0.14]} />
              <meshStandardMaterial color="#14111c" roughness={0.6} />
            </mesh>
            <ConcertAfterglowBackdrop width={2.35} height={4.45} position={[0, 0, 0.04]} />
          </group>
        ))}

        {/* J-Curve banana PA line-array speaker hangs suspended from rigging bumpers */}
        {[-1, 1].map((side) => (
          <group key={side} position={[side * (screenW * 0.52 + 0.18), 5.15, 0.85]}>
            <mesh position={[0, 0.26, -0.04]}>
              <boxGeometry args={[0.76, 0.1, 0.62]} />
              <meshStandardMaterial color="#1f2330" metalness={0.7} roughness={0.35} />
            </mesh>
            {Array.from({ length: 7 }, (_, i) => {
              const t = i / 6;
              return (
                <mesh
                  key={i}
                  position={[0, -i * 0.31, Math.pow(t, 1.8) * -0.45]}
                  rotation={[t * 0.68, 0, 0]}
                >
                  <boxGeometry args={[0.68, 0.26, 0.46]} />
                  <meshStandardMaterial color="#1b1e2a" metalness={0.45} roughness={0.6} />
                </mesh>
              );
            })}
          </group>
        ))}

        {/* 4 sculpted organic rim-lit stage performers + guitar necks + boom microphone stand */}
        {[-2.4, -0.1, 2.0, 0.0].map((px, i) => {
          const isLead = i === 3;
          const isDrummer = i === 1;
          const pz = isLead ? 3.55 : isDrummer ? -0.78 : 0.72 + (i % 2) * 0.2;
          const py = isDrummer ? 0.92 : 0.72;
          return (
            <group key={i} position={[px, py, pz]}>
              <mesh geometry={performerGeo} material={performerMat} scale={isDrummer ? [0.92, 0.76, 0.92] : [1, 1, 1]} />
              {isLead && (
                <group position={[0.04, 0.68, 0.42]}>
                  <mesh>
                    <cylinderGeometry args={[0.012, 0.014, 1.38, 6]} />
                    <meshStandardMaterial color="#3c4252" metalness={0.82} roughness={0.26} />
                  </mesh>
                  <mesh position={[-0.02, 0.72, -0.12]} rotation={[1.2, 0, 0.08]}>
                    <cylinderGeometry args={[0.01, 0.01, 0.46, 6]} />
                    <meshStandardMaterial color="#3c4252" metalness={0.82} roughness={0.26} />
                  </mesh>
                </group>
              )}
              {!isLead && !isDrummer && (
                <group position={[0.06, 1.04, 0.22]} rotation={[0.12, 0.28, -0.58]}>
                  <mesh>
                    <boxGeometry args={[0.048, 0.84, 0.03]} />
                    <meshStandardMaterial color="#181220" metalness={0.35} roughness={0.45} />
                  </mesh>
                  <mesh position={[0, -0.34, 0]}>
                    <boxGeometry args={[0.24, 0.34, 0.045]} />
                    <meshStandardMaterial color="#2a1622" metalness={0.42} roughness={0.36} />
                  </mesh>
                </group>
              )}
            </group>
          );
        })}

        {/* Open-lattice aluminum overhead roof lighting trusses */}
        <mesh position={[0, 7.18, 1.35]} geometry={trussMainGeo}>
          <meshStandardMaterial
            color="#3d455e"
            emissive="#1e1730"
            emissiveIntensity={0.35}
            metalness={0.76}
            roughness={0.3}
            normalMap={pbr?.metalNor}
            normalScale={new THREE.Vector2(0.18, 0.18)}
          />
        </mesh>
        <mesh position={[0, 7.58, 4.4]} geometry={trussFrontGeo}>
          <meshStandardMaterial
            color="#3d455e"
            emissive="#1e1730"
            emissiveIntensity={0.35}
            metalness={0.76}
            roughness={0.3}
            normalMap={pbr?.metalNor}
            normalScale={new THREE.Vector2(0.18, 0.18)}
          />
        </mesh>
      </group>

      {/* Atmospheric drifting stage haze & sweeping Gaussian spotlight cones */}
      <StageHazeLayer width={screenW * 1.4} height={6.2} baseZ={-2.2} baseY={3.3} opacityScale={immersion.beamOpacity * 0.75} />
      <StageLightBeams width={screenW * 1.12} trussY={7.76} trussZ={0.35} opacityScale={immersion.beamOpacity} />

      {/* Suspended glowing center scoreboard ring */}
      <group position={[0, 9.2, depth * 0.36]}>
        <mesh>
          <cylinderGeometry args={[2.9, 2.7, 1.45, 28, 1, true]} />
          <meshStandardMaterial color="#1b1429" emissive="#9b2c68" emissiveIntensity={0.55} roughness={0.32} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, -0.74, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[2.72, 0.048, 8, 36]} />
          <meshBasicMaterial color="#ffb347" toneMapped={false} />
        </mesh>
      </group>

      {/* Curved multi-tier arena bowl surround with glass balustrades, LED fascia ribbons & radiating stair lights */}
      {showShell && (
        <group>
          <mesh position={[0, 6.2, depth * 0.32]} scale={[bowlRx / 10, 1, bowlRz / 10]}>
            <cylinderGeometry args={[10.8, 10.6, 13.6, 44, 1, true]} />
            <meshStandardMaterial
              color="#14111c"
              roughness={0.92}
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
            <group key={ring.y}>
              <mesh
                position={[0, ring.y, depth * 0.32]}
                rotation={[Math.PI / 2, 0, 0]}
                scale={[bowlRx / 10, bowlRz / 10, 1]}
              >
                <torusGeometry args={[ring.r, 0.068, 8, 48]} />
                <meshBasicMaterial color={ring.col} toneMapped={false} transparent={isMR} opacity={shellOpacity} />
              </mesh>
              {/* Translucent reflective glass balcony balustrade */}
              <mesh position={[0, ring.y + 0.36, depth * 0.32]} scale={[bowlRx / 10, 1, bowlRz / 10]}>
                <cylinderGeometry args={[ring.r, ring.r, 0.56, 44, 1, true]} />
                <meshStandardMaterial
                  color="#9cc6ff"
                  transparent
                  opacity={isMR ? shellOpacity * 0.14 : 0.14}
                  roughness={0.1}
                  metalness={0.35}
                  side={THREE.DoubleSide}
                />
              </mesh>
            </group>
          ))}
          {/* Radiating concourse aisle stair LED strips */}
          {aisleAngles.map((ang) => (
            <mesh
              key={ang}
              position={[Math.sin(ang) * bowlRx * 1.01, 4.1, depth * 0.32 + Math.cos(ang) * bowlRz * 1.01]}
              rotation={[0, ang, 0]}
            >
              <boxGeometry args={[0.08, 6.2, 0.05]} />
              <meshBasicMaterial color="#ffd599" toneMapped={false} transparent opacity={isMR ? shellOpacity * 0.65 : 0.52} />
            </mesh>
          ))}
          {[1.35, 3.55, 6.0].map((y, idx) => (
            <mesh key={y} position={[0, y, depth * 0.32]} scale={[bowlRx / 10, 1, bowlRz / 10]}>
              <cylinderGeometry args={[10.5 + idx * 0.05, 10.3 + idx * 0.05, 0.28, 44, 1, true]} />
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
 * Gilded Grand Theater Concert Hall (matched to Pantages Theater Tacoma reference):
 * - Fluted crimson velvet curtains & gilded proscenium arch pilasters
 * - Walnut wood acoustic wall panels + self-hosted CC0 Poly Haven `industrial_wall_sconce` glTF fixtures
 * - Sweeping curved golden mezzanine balustrade & illuminated coffered ceiling medallion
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
  const pbr = usePbrTextures();
  const showShell = (!isMR && !dollhouseMode) || (isMR && immersion.showShell);
  const shellOpacity = isMR ? immersion.shellOpacity : 1;

  const curtainGeo = useMemo(() => buildFlutedCurtainGeometry(1.32, 6.0, 0.22, 6), []);
  useEffect(() => () => curtainGeo.dispose(), [curtainGeo]);

  const sconcePlacements = useMemo<SconcePlacement[]>(() => {
    const out: SconcePlacement[] = [];
    const n = Math.min(3, Math.max(2, Math.floor(depth / 4.2)));
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < n; i++) {
        out.push({
          pos: [side * (width / 2 - 0.19), 2.75, 2.0 + i * 3.6],
          rotY: side === -1 ? Math.PI / 2 : -Math.PI / 2,
          scale: 1.55,
        });
      }
    }
    return out;
  }, [width, depth]);

  const cycloramaTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    // Deep warm burgundy-to-amber pleated acoustic orchestra shell gradient
    const g = ctx.createRadialGradient(256, 130, 30, 256, 128, 320);
    g.addColorStop(0, '#a8642d');
    g.addColorStop(0.45, '#59231f');
    g.addColorStop(1, '#1d0d14');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    // Subtle vertical acoustic shell flutes / golden wainscoting ribs
    for (let x = 0; x < 512; x += 24) {
      ctx.fillStyle = 'rgba(255, 206, 132, 0.08)';
      ctx.fillRect(x, 0, 3, 256);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(x + 12, 0, 4, 256);
    }
    // Warm architectural dado horizontal molding band near floor
    ctx.fillStyle = 'rgba(212, 167, 86, 0.35)';
    ctx.fillRect(0, 206, 512, 4);
    ctx.fillStyle = 'rgba(30, 14, 14, 0.48)';
    ctx.fillRect(0, 210, 512, 46);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);

  const pianoBodyGeo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-0.78, -0.45);
    s.lineTo(0.78, -0.45);
    s.lineTo(0.78, 0.12);
    s.quadraticCurveTo(0.78, 0.45, 0.35, 0.48);
    s.quadraticCurveTo(0.05, 0.5, -0.05, 0.85);
    s.quadraticCurveTo(-0.18, 1.32, -0.58, 1.24);
    s.quadraticCurveTo(-0.78, 1.18, -0.78, 0.65);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
    g.rotateX(Math.PI / 2);
    g.translate(0, 0.32, 0);
    g.computeVertexNormals();
    return g;
  }, []);

  useEffect(() => () => {
    cycloramaTex?.dispose();
    pianoBodyGeo.dispose();
  }, [cycloramaTex, pianoBodyGeo]);

  return (
    <group>
      <pointLight position={[0, 4.2, 0.4]} intensity={32} distance={depth + 10} decay={1.6} color="#ffcb85" />
      <pointLight position={[-width * 0.38, 3.8, depth * 0.38]} intensity={10} distance={14} decay={1.8} color="#ff9d5c" />
      <pointLight position={[width * 0.38, 3.8, depth * 0.38]} intensity={10} distance={14} decay={1.8} color="#ff9d5c" />

      <group position={[0, 0.72, -0.6]}>
        <mesh receiveShadow>
          <boxGeometry args={[screenW + 1.4, 1.42, 3.8]} />
          <meshStandardMaterial
            color="#5b3a29"
            map={pbr?.walnutDiff}
            normalMap={pbr?.walnutNor}
            roughness={0.5}
            metalness={0.08}
          />
        </mesh>
        <mesh position={[0, 0.72, 1.88]}>
          <boxGeometry args={[screenW + 0.6, 0.055, 0.08]} />
          <meshBasicMaterial color="#ffc973" toneMapped={false} />
        </mesh>
        {/* Rich burgundy-gold fluted orchestra shell cyclorama */}
        <mesh position={[0, 3.1, -1.45]}>
          <planeGeometry args={[screenW * 0.92, screenH * 1.05]} />
          <meshStandardMaterial
            map={cycloramaTex ?? screenTex ?? undefined}
            color="#ffdcb0"
            emissive="#6e361c"
            emissiveIntensity={0.42}
            roughness={0.86}
          />
        </mesh>

        {/* Sculpted glossy black concert grand piano on stage deck */}
        <group position={[-1.65, 0.71, 0.25]} rotation={[0, 0.38, 0]}>
          {/* Tapered legs */}
          {[
            [-0.58, 0.36, -0.25],
            [0.58, 0.36, -0.25],
            [-0.45, 0.36, 0.92],
          ].map(([lx, ly, lz], idx) => (
            <mesh key={idx} position={[lx, ly, lz]}>
              <cylinderGeometry args={[0.045, 0.028, 0.72, 8]} />
              <meshStandardMaterial color="#0e0c10" metalness={0.5} roughness={0.22} />
            </mesh>
          ))}
          {/* Curved grand piano case & white ivory keys */}
          <mesh position={[0, 0.72, 0]} geometry={pianoBodyGeo}>
            <meshStandardMaterial color="#100e14" metalness={0.55} roughness={0.18} />
          </mesh>
          <mesh position={[0, 0.74, -0.49]}>
            <boxGeometry args={[1.38, 0.07, 0.14]} />
            <meshStandardMaterial color="#f5efe6" roughness={0.35} />
          </mesh>
          {/* Propped concert lid & brass lid stick */}
          <mesh position={[0, 1.38, -0.02]} rotation={[0, 0, -0.42]}>
            <boxGeometry args={[1.52, 0.035, 1.25]} />
            <meshStandardMaterial color="#121017" metalness={0.58} roughness={0.16} />
          </mesh>
          <mesh position={[0.56, 1.14, 0.12]} rotation={[0, 0, -0.1]}>
            <cylinderGeometry args={[0.012, 0.012, 0.62, 6]} />
            <meshStandardMaterial color="#d4a756" metalness={0.85} roughness={0.22} />
          </mesh>
        </group>

        {/* Brass-trimmed conductor's podium + music stand */}
        <group position={[0.35, 0.71, 0.95]}>
          <mesh position={[0, 0.11, 0]}>
            <boxGeometry args={[1.15, 0.22, 0.95]} />
            <meshStandardMaterial color="#3c241b" map={pbr?.walnutDiff} roughness={0.56} />
          </mesh>
          <mesh position={[0, 0.225, 0.46]}>
            <boxGeometry args={[1.12, 0.025, 0.03]} />
            <meshStandardMaterial color="#d4a756" metalness={0.85} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.68, -0.25]}>
            <cylinderGeometry args={[0.018, 0.022, 0.92, 6]} />
            <meshStandardMaterial color="#1e1b22" metalness={0.68} roughness={0.32} />
          </mesh>
          <mesh position={[0, 1.12, -0.25]} rotation={[-0.45, 0, 0]}>
            <boxGeometry args={[0.48, 0.3, 0.02]} />
            <meshStandardMaterial color="#1a171f" roughness={0.6} />
          </mesh>
          <mesh position={[0, 1.25, -0.21]}>
            <boxGeometry args={[0.26, 0.028, 0.04]} />
            <meshBasicMaterial color="#ffd78a" toneMapped={false} />
          </mesh>
        </group>

        {/* 4 semicircle symphony music stands with warm amber stand lights */}
        {[
          [1.65, 0.42, -0.32],
          [2.45, 0.18, -0.58],
          [0.92, -0.22, -0.15],
          [-0.55, -0.42, 0.15],
        ].map(([sx, sz, ry], idx) => (
          <group key={idx} position={[sx, 0.71, sz]} rotation={[0, ry, 0]}>
            <mesh position={[0, 0.45, 0]}>
              <cylinderGeometry args={[0.012, 0.015, 0.9, 6]} />
              <meshStandardMaterial color="#1f1c24" metalness={0.7} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0.89, 0]} rotation={[-0.45, 0, 0]}>
              <boxGeometry args={[0.38, 0.25, 0.018]} />
              <meshStandardMaterial color="#1a171f" roughness={0.65} />
            </mesh>
            <mesh position={[0, 0.99, 0.04]}>
              <boxGeometry args={[0.22, 0.024, 0.032]} />
              <meshBasicMaterial color="#ffd78a" toneMapped={false} />
            </mesh>
          </group>
        ))}

        {/* Gilded proscenium arch + decorative crown molding */}
        <mesh position={[0, screenH * 1.05 + 1.0, -0.5]}>
          <boxGeometry args={[screenW + 2.0, 0.46, 0.48]} />
          <meshStandardMaterial color="#d4a756" metalness={0.78} roughness={0.24} />
        </mesh>
        <mesh position={[0, screenH * 1.05 + 1.28, -0.44]}>
          <boxGeometry args={[screenW + 2.2, 0.14, 0.56]} />
          <meshStandardMaterial color="#e8c37a" metalness={0.82} roughness={0.22} />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={side}>
            {/* Fluted gilded pilasters */}
            <mesh position={[side * (screenW / 2 + 0.72), 3.15, -0.5]}>
              <boxGeometry args={[0.42, 6.2, 0.48]} />
              <meshStandardMaterial color="#d4a756" metalness={0.78} roughness={0.24} />
            </mesh>
            {[-0.12, 0, 0.12].map((fx) => (
              <mesh key={fx} position={[side * (screenW / 2 + 0.72) + fx, 3.15, -0.25]}>
                <cylinderGeometry args={[0.025, 0.025, 5.8, 8]} />
                <meshStandardMaterial color="#e8c37a" metalness={0.84} roughness={0.2} />
              </mesh>
            ))}
            {/* Pleated crimson velvet curtains */}
            <mesh position={[side * (screenW / 2 + 0.04), 3.1, -0.82]} geometry={curtainGeo}>
              <meshStandardMaterial
                color="#6a1626"
                roughness={0.92}
                normalMap={pbr?.fabricNor}
                normalScale={new THREE.Vector2(0.4, 0.4)}
              />
            </mesh>
          </group>
        ))}
      </group>

      <StageHazeLayer width={screenW * 1.2} height={5.2} baseZ={-1.5} baseY={3.2} opacityScale={immersion.beamOpacity * 0.18} />
      <StageLightBeams width={screenW * 0.9} trussY={6.9} trussZ={0.2} opacityScale={immersion.beamOpacity} warmHall />

      {showShell && (
        <group>
          {[-1, 1].map((side) => (
            <group key={side} position={[side * (width / 2), 0, 0]}>
              <mesh position={[0, 4.6, depth / 2 - 1]} rotation={[0, side === -1 ? Math.PI / 2 : -Math.PI / 2, 0]}>
                <planeGeometry args={[depth + 2.4, 9.8]} />
                <meshStandardMaterial color="#2a1b1b" roughness={0.86} transparent={isMR} opacity={shellOpacity} />
              </mesh>
              {/* Walnut acoustic panels */}
              {Array.from({ length: Math.floor(depth / 2.6) }, (_, i) => (
                <mesh key={i} position={[-side * 0.12, 4.1, 1.5 + i * 2.6]}>
                  <boxGeometry args={[0.09, 5.6, 2.05]} />
                  <meshStandardMaterial
                    color={i % 2 ? '#5a3a28' : '#684430'}
                    map={pbr?.walnutDiff}
                    normalMap={pbr?.walnutNor}
                    roughness={0.72}
                  />
                </mesh>
              ))}
              {/* Gilded balcony rail */}
              <mesh position={[-side * 0.65, 4.2, depth * 0.56]}>
                <boxGeometry args={[0.14, 0.1, depth * 0.45]} />
                <meshStandardMaterial color="#d4a756" metalness={0.78} roughness={0.24} />
              </mesh>
              <mesh position={[-side * 0.65, 4.28, depth * 0.56]}>
                <boxGeometry args={[0.16, 0.04, depth * 0.45]} />
                <meshBasicMaterial color="#ffe09e" toneMapped={false} />
              </mesh>
            </group>
          ))}
          {/* Self-hosted CC0 Poly Haven glTF wall sconces */}
          {!isMR && <WallSconceAsset positions={sconcePlacements} />}
          <mesh position={[0, 4.6, depth - 0.2]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[width + 1.4, 9.8]} />
            <meshStandardMaterial color="#181014" roughness={0.94} transparent={isMR} opacity={shellOpacity} />
          </mesh>
          <mesh position={[0, 9.4, depth / 2 - 1]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[width + 1.4, depth + 2.4]} />
            <meshStandardMaterial color="#1c1415" roughness={0.92} transparent={isMR} opacity={shellOpacity} />
          </mesh>
          {/* Illuminated coffered ceiling skylight medallion (Pantages Theater reference) */}
          <group position={[0, 9.25, depth * 0.42]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <ringGeometry args={[2.3, 2.75, 28]} />
              <meshStandardMaterial color="#d4a756" metalness={0.78} roughness={0.25} side={THREE.DoubleSide} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <circleGeometry args={[2.32, 28]} />
              <meshBasicMaterial color="#ffdf9e" transparent opacity={0.42} toneMapped={false} side={THREE.DoubleSide} />
            </mesh>
          </group>
        </group>
      )}
    </group>
  );
}

/**
 * Animated HDR-look widescreen cinema feature shader (golden-dusk desert horizon with slow atmospheric sweep).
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

            vec2 sunPos = vec2(0.52 + 0.03 * sin(uTime * 0.12), 0.36);
            float d = length((uv - sunPos) * vec2(2.1, 1.0));
            col += vec3(1.0, 0.88, 0.56) * exp(-d * 5.2) * 1.15;
            col += vec3(1.0, 0.45, 0.22) * exp(-d * 2.1) * 0.35;

            float ridgeA = 0.28 + 0.05 * sin(uv.x * 6.5 + 0.4) + 0.025 * sin(uv.x * 13.0);
            float ridgeB = 0.19 + 0.04 * cos(uv.x * 5.2 - 1.1) + 0.02 * sin(uv.x * 11.0);
            if (y < ridgeA) col = mix(vec3(0.32, 0.14, 0.12), vec3(0.14, 0.08, 0.10), smoothstep(ridgeA, ridgeA - 0.08, y));
            if (y < ridgeB) col = mix(vec3(0.16, 0.08, 0.09), vec3(0.05, 0.04, 0.06), smoothstep(ridgeB, 0.0, y));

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
