import { useEffect, useState } from 'react';
import * as THREE from 'three';

/** Safe self-hosted URL under Vite BASE_URL (`/bucketseat/` or Storybook `./`). Zero external CDN calls. */
export function assetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL ?? '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}assets/${relPath.replace(/^\/+/, '')}`;
}

export interface PbrTextureBundle {
  leatherNor: THREE.Texture;
  leatherArm: THREE.Texture;
  fabricNor: THREE.Texture;
  fabricArm: THREE.Texture;
  metalNor: THREE.Texture;
  metalArm: THREE.Texture;
  carpetDiff: THREE.Texture;
  carpetNor: THREE.Texture;
  carpetRough: THREE.Texture;
  walnutDiff: THREE.Texture;
  walnutNor: THREE.Texture;
  oakDiff: THREE.Texture;
}

let cachedBundle: PbrTextureBundle | null = null;
let loadingPromise: Promise<PbrTextureBundle | null> | null = null;

function loadOne(loader: THREE.TextureLoader, rel: string, srgb: boolean, repeatX = 2, repeatY = 2): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      assetUrl(rel),
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = 4;
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(err),
    );
  });
}

function getOrLoadBundle(): Promise<PbrTextureBundle | null> {
  if (cachedBundle) return Promise.resolve(cachedBundle);
  if (loadingPromise) return loadingPromise;
  if (typeof document === 'undefined') return Promise.resolve(null);

  const loader = new THREE.TextureLoader();
  loadingPromise = Promise.all([
    loadOne(loader, 'textures/leather_nor.jpg', false, 2, 2),
    loadOne(loader, 'textures/leather_arm.jpg', false, 2, 2),
    loadOne(loader, 'textures/fabric_nor.jpg', false, 3, 3),
    loadOne(loader, 'textures/fabric_arm.jpg', false, 3, 3),
    loadOne(loader, 'textures/metal_nor.jpg', false, 2, 2),
    loadOne(loader, 'textures/metal_arm.jpg', false, 2, 2),
    loadOne(loader, 'textures/carpet_diff.jpg', true, 4, 8),
    loadOne(loader, 'textures/carpet_nor.jpg', false, 4, 8),
    loadOne(loader, 'textures/carpet_rough.jpg', false, 4, 8),
    loadOne(loader, 'textures/walnut_diff.jpg', true, 2, 2),
    loadOne(loader, 'textures/walnut_nor.jpg', false, 2, 2),
    loadOne(loader, 'textures/oak_diff.jpg', true, 1, 2),
  ])
    .then(
      ([
        leatherNor,
        leatherArm,
        fabricNor,
        fabricArm,
        metalNor,
        metalArm,
        carpetDiff,
        carpetNor,
        carpetRough,
        walnutDiff,
        walnutNor,
        oakDiff,
      ]) => {
        cachedBundle = {
          leatherNor,
          leatherArm,
          fabricNor,
          fabricArm,
          metalNor,
          metalArm,
          carpetDiff,
          carpetNor,
          carpetRough,
          walnutDiff,
          walnutNor,
          oakDiff,
        };
        return cachedBundle;
      },
    )
    .catch(() => {
      // Never emit console errors in offline/restricted environments
      loadingPromise = null;
      return null;
    });

  return loadingPromise;
}

/** Shared singleton hook returning self-hosted CC0 PBR textures once decoded (null while loading). */
export function usePbrTextures(): PbrTextureBundle | null {
  const [bundle, setBundle] = useState<PbrTextureBundle | null>(cachedBundle);
  useEffect(() => {
    if (bundle) return;
    let alive = true;
    void getOrLoadBundle().then((b) => {
      if (alive && b) setBundle(b);
    });
    return () => {
      alive = false;
    };
  }, [bundle]);
  return bundle;
}

/** Clone a loaded texture with independent repeat tiling without re-decoding image bytes. */
export function tileTexture(tex: THREE.Texture | undefined, rx: number, ry: number): THREE.Texture | undefined {
  if (!tex) return undefined;
  const c = tex.clone();
  c.wrapS = THREE.RepeatWrapping;
  c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

/**
 * MeshStandardMaterial enhanced via onBeforeCompile with a view-dependent Fresnel rim highlight.
 * Works natively with InstancedMesh, instanceColor, scene lighting, fog, and SwiftShader WebGL2.
 */
export function createRimLitMaterial(opts: {
  color?: string;
  rimColor?: string;
  rimIntensity?: number;
  rimPower?: number;
  roughness?: number;
  metalness?: number;
  emissive?: string;
  emissiveIntensity?: number;
}): THREE.MeshStandardMaterial {
  const rimCol = new THREE.Color(opts.rimColor ?? '#ff9e58');
  const rimIntensity = opts.rimIntensity ?? 1.6;
  const rimPower = opts.rimPower ?? 2.6;

  const mat = new THREE.MeshStandardMaterial({
    color: opts.color ?? '#ffffff',
    roughness: opts.roughness ?? 0.78,
    metalness: opts.metalness ?? 0.08,
    emissive: opts.emissive ?? '#000000',
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimIntensity = { value: rimIntensity };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRimColor;
uniform float uRimIntensity;
uniform float uRimPower;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
          vec3 _rimN = normalize( vNormal );
          vec3 _rimV = normalize( vViewPosition );
          float _rimF = pow( clamp( 1.0 - max( dot( _rimN, _rimV ), 0.0 ), 0.0, 1.0 ), uRimPower );
          gl_FragColor.rgb += uRimColor * _rimF * uRimIntensity;
        }
        #include <dithering_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `rim-${rimCol.getHexString()}-${rimIntensity.toFixed(2)}-${rimPower.toFixed(2)}`;
  return mat;
}
