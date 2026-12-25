import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { SeatMapGrid } from '../../shared/schema';
import { assetUrl } from './pbrAssets';

const ENV_CONFIG: Record<SeatMapGrid['venueTemplate'], { file: string; intensity: number }> = {
  arena: { file: 'env/neon_studio.hdr', intensity: 0.16 },
  aircraft: { file: 'env/sunset_sky.hdr', intensity: 0.32 },
  train: { file: 'env/sunset_sky.hdr', intensity: 0.38 },
  hall: { file: 'env/cinema_hall.hdr', intensity: 0.38 },
  cinema: { file: 'env/cinema_hall.hdr', intensity: 0.32 },
  stadium: { file: 'env/sunset_sky.hdr', intensity: 0.45 },
};

const hdrTexCache = new Map<string, Promise<THREE.DataTexture | null>>();
const pmremRtCache = new WeakMap<THREE.WebGLRenderer, Map<string, THREE.WebGLRenderTarget>>();

function loadHdrTexture(file: string): Promise<THREE.DataTexture | null> {
  let cached = hdrTexCache.get(file);
  if (cached) return cached;
  const loader = new HDRLoader();
  cached = new Promise<THREE.DataTexture | null>((resolve) => {
    loader.load(
      assetUrl(file),
      (hdrTex) => resolve(hdrTex),
      undefined,
      () => resolve(null),
    );
  });
  hdrTexCache.set(file, cached);
  return cached;
}

/**
 * Self-hosted HDRI Image-Based Lighting (zero external CDN requests!).
 * Caches decoded HDR textures and per-renderer PMREM render targets so venue switches
 * reuse pre-baked IBL instantaneously without stalling SwiftShader or GPU threads.
 */
export function VenueEnvironmentMap({ template }: { template: SeatMapGrid['venueTemplate'] }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const cfg = ENV_CONFIG[template] ?? ENV_CONFIG.cinema;

  useEffect(() => {
    let alive = true;
    let timerId = 0;
    const prevEnv = scene.environment;
    const prevIntensity = scene.environmentIntensity;

    let rendererCache = pmremRtCache.get(gl);
    if (!rendererCache) {
      rendererCache = new Map<string, THREE.WebGLRenderTarget>();
      pmremRtCache.set(gl, rendererCache);
    }

    const existing = rendererCache.get(cfg.file);
    if (existing) {
      scene.environment = existing.texture;
      scene.environmentIntensity = cfg.intensity;
      return () => {
        alive = false;
        scene.environment = prevEnv;
        scene.environmentIntensity = prevIntensity;
      };
    }

    void loadHdrTexture(cfg.file).then((hdrTex) => {
      if (!alive) return;
      timerId = window.setTimeout(() => {
        if (!alive) return;
        const cache = pmremRtCache.get(gl);
        const already = cache?.get(cfg.file);
        if (already) {
          scene.environment = already.texture;
          scene.environmentIntensity = cfg.intensity;
          return;
        }
        const pmrem = new THREE.PMREMGenerator(gl);
        let rt: THREE.WebGLRenderTarget;
        if (hdrTex) {
          pmrem.compileEquirectangularShader();
          rt = pmrem.fromEquirectangular(hdrTex);
        } else {
          const room = new RoomEnvironment();
          rt = pmrem.fromScene(room, 0.04);
          room.dispose();
        }
        pmrem.dispose();
        cache?.set(cfg.file, rt);
        if (alive) {
          scene.environment = rt.texture;
          scene.environmentIntensity = cfg.intensity;
        }
      }, 180);
    });

    return () => {
      alive = false;
      if (timerId) window.clearTimeout(timerId);
      scene.environment = prevEnv;
      scene.environmentIntensity = prevIntensity;
    };
  }, [gl, scene, cfg.file, cfg.intensity]);

  return null;
}

const BLOOM_CONFIG: Record<SeatMapGrid['venueTemplate'], { threshold: number; strength: number; radius: number }> = {
  arena: { threshold: 1.28, strength: 0.15, radius: 0.3 },
  hall: { threshold: 1.24, strength: 0.14, radius: 0.3 },
  cinema: { threshold: 1.24, strength: 0.14, radius: 0.3 },
  aircraft: { threshold: 1.38, strength: 0.06, radius: 0.24 },
  train: { threshold: 1.36, strength: 0.08, radius: 0.24 },
  stadium: { threshold: 1.24, strength: 0.14, radius: 0.3 },
};

/**
 * Three.js native EffectComposer + quarter-res UnrealBloomPass + OutputPass.
 * Automatically skipped/unmounted while `enabled === false` (e.g., WebXR VR/MR sessions).
 */
export function CinematicPostProcessing({
  template,
  enabled,
}: {
  template: SeatMapGrid['venueTemplate'];
  enabled: boolean;
}) {
  const { gl, scene, camera, size, viewport } = useThree();
  const cfg = BLOOM_CONFIG[template] ?? BLOOM_CONFIG.cinema;
  const composerRef = useRef<EffectComposer | null>(null);
  const bloomRef = useRef<UnrealBloomPass | null>(null);
  const rtRef = useRef<THREE.WebGLRenderTarget | null>(null);
  const failedRef = useRef(false);
  const reducedMotion = useMemo(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const lastCamMatRef = useRef<number[]>(new Array(16).fill(0));
  const lastEnvRef = useRef<THREE.Texture | null>(null);
  const lastRenderTimeRef = useRef<number>(0);
  const burstFramesRef = useRef<number>(2);

  useEffect(() => {
    if (!enabled) return;
    failedRef.current = false;
    burstFramesRef.current = 2;
    const dpr = Math.min(1.25, viewport.dpr || 1);
    const w = Math.max(1, Math.floor(size.width * dpr));
    const h = Math.max(1, Math.floor(size.height * dpr));
    const bw = Math.max(1, Math.floor(size.width * 0.25));
    const bh = Math.max(1, Math.floor(size.height * 0.25));

    try {
      const rt = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: 0,
      });
      const composer = new EffectComposer(gl, rt);
      composer.setPixelRatio(dpr);
      composer.setSize(size.width, size.height);
      const renderPass = new RenderPass(scene, camera);
      const bloomPass = new UnrealBloomPass(new THREE.Vector2(bw, bh), cfg.strength, cfg.radius, cfg.threshold);
      const outputPass = new OutputPass();

      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);

      rtRef.current = rt;
      bloomRef.current = bloomPass;
      composerRef.current = composer;
    } catch {
      failedRef.current = true;
      composerRef.current = null;
      bloomRef.current = null;
      rtRef.current = null;
    }

    return () => {
      const c = composerRef.current;
      composerRef.current = null;
      bloomRef.current = null;
      c?.dispose();
      rtRef.current?.dispose();
      rtRef.current = null;
    };
  }, [enabled, gl, scene, camera]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!enabled) return;
    burstFramesRef.current = 2;
    const dpr = Math.min(1.25, viewport.dpr || 1);
    composerRef.current?.setPixelRatio(dpr);
    composerRef.current?.setSize(size.width, size.height);
    bloomRef.current?.resolution.set(Math.max(1, Math.floor(size.width * 0.25)), Math.max(1, Math.floor(size.height * 0.25)));
  }, [enabled, size.width, size.height, viewport.dpr]);

  useEffect(() => {
    burstFramesRef.current = 2;
    const b = bloomRef.current;
    if (!b) return;
    b.threshold = cfg.threshold;
    b.strength = cfg.strength;
    b.radius = cfg.radius;
  }, [template, cfg.threshold, cfg.strength, cfg.radius]);

  useFrame(() => {
    if (!enabled) return;
    if (reducedMotion) {
      camera.updateMatrixWorld();
      const elems = camera.matrixWorld.elements;
      const last = lastCamMatRef.current;
      let moved = false;
      for (let i = 0; i < 16; i++) {
        if (Math.abs(elems[i] - last[i]) > 1e-5) {
          moved = true;
          break;
        }
      }
      const envChanged = scene.environment !== lastEnvRef.current;
      const now = performance.now();
      const tickDue = now - lastRenderTimeRef.current >= 450;
      if (!moved && !envChanged && burstFramesRef.current <= 0 && !tickDue) {
        return;
      }
      for (let i = 0; i < 16; i++) last[i] = elems[i];
      lastEnvRef.current = scene.environment;
      lastRenderTimeRef.current = now;
      if (burstFramesRef.current > 0) burstFramesRef.current -= 1;
    }
    if (composerRef.current && !failedRef.current) {
      composerRef.current.render();
    } else {
      gl.render(scene, camera);
    }
  }, enabled ? 1 : 0);

  return null;
}

let cachedSconceScene: THREE.Group | null = null;
let sconcePromise: Promise<THREE.Group | null> | null = null;

function loadSconceGltf(): Promise<THREE.Group | null> {
  if (cachedSconceScene) return Promise.resolve(cachedSconceScene);
  if (sconcePromise) return sconcePromise;
  const loader = new GLTFLoader();
  sconcePromise = new Promise((resolve) => {
    loader.load(
      assetUrl('models/wall_sconce/industrial_wall_sconce.gltf'),
      (gltf) => {
        cachedSconceScene = gltf.scene;
        resolve(gltf.scene);
      },
      undefined,
      () => {
        sconcePromise = null;
        resolve(null);
      },
    );
  });
  return sconcePromise;
}

/** Soft radial warm glow sprite texture painted onto a wall behind sconces. */
function makeWallGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 192;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 192);
  const g = ctx.createRadialGradient(64, 96, 4, 64, 96, 86);
  g.addColorStop(0, 'rgba(255, 224, 168, 0.95)');
  g.addColorStop(0.32, 'rgba(255, 190, 110, 0.52)');
  g.addColorStop(0.7, 'rgba(255, 150, 75, 0.14)');
  g.addColorStop(1, 'rgba(255, 140, 60, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 192);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface SconcePlacement {
  pos: [number, number, number];
  rotY: number;
  scale?: number;
}

/**
 * Self-hosted CC0 Poly Haven `industrial_wall_sconce` 3D glTF prop with silent sculpted procedural fallback.
 * Adds a warm glowing HDR filament bulb inside the shade and a soft warm uplight/downlight wash on the wall.
 */
export function WallSconceAsset({ positions }: { positions: SconcePlacement[] }) {
  const [proto, setProto] = useState<THREE.Group | null>(cachedSconceScene);

  useEffect(() => {
    if (proto) return;
    let alive = true;
    void loadSconceGltf().then((g) => {
      if (alive && g) setProto(g);
    });
    return () => {
      alive = false;
    };
  }, [proto]);

  const glowTex = useMemo(() => makeWallGlowTexture(), []);
  useEffect(() => () => glowTex?.dispose(), [glowTex]);

  const clones = useMemo(() => {
    if (!proto) return null;
    return positions.map(() => {
      const clone = proto.clone(true);
      clone.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.castShadow = false;
          m.receiveShadow = true;
        }
      });
      return clone;
    });
  }, [proto, positions.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <group>
      {positions.map((p, i) => {
        const sc = p.scale ?? 1.25;
        return (
          <group key={i} position={p.pos} rotation={[0, p.rotY, 0]}>
            {clones && clones[i] ? (
              <primitive object={clones[i]} scale={sc} />
            ) : (
              /* Sculpted procedural fallback while glTF loads */
              <group scale={sc}>
                <mesh position={[0, 0.04, 0.02]}>
                  <boxGeometry args={[0.14, 0.28, 0.03]} />
                  <meshStandardMaterial color="#4a3726" metalness={0.78} roughness={0.34} />
                </mesh>
                <mesh position={[0, -0.02, 0.14]}>
                  <cylinderGeometry args={[0.045, 0.1, 0.14, 16, 1, true]} />
                  <meshStandardMaterial color="#1f1e22" metalness={0.65} roughness={0.35} side={THREE.DoubleSide} />
                </mesh>
              </group>
            )}
            {/* Warm glowing HDR filament bulb tucked beneath shade (matches glTF bulb bounds) */}
            <mesh position={[0, 0.106 * sc, 0.19 * sc]}>
              <sphereGeometry args={[0.032 * sc, 10, 8]} />
              <meshBasicMaterial color="#ffe4aa" toneMapped={false} />
            </mesh>
            {/* Soft warm wall wash glow behind the sconce */}
            {glowTex && (
              <mesh position={[0, 0.08 * sc, 0.02]} raycast={() => null}>
                <planeGeometry args={[1.05 * sc, 1.55 * sc]} />
                <meshBasicMaterial
                  map={glowTex}
                  transparent
                  opacity={0.78}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                  toneMapped={false}
                />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}
