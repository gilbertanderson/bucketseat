import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Text } from '@react-three/drei';
import type { ThreeElements, ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { FONT } from './fonts';

interface SpatialMaterialOptions {
  w: number;
  h: number;
  radius: number;
  color: string;
  opacity: number;
  rim: number;
}

const SPATIAL_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SPATIAL_FRAGMENT = `
  precision highp float;
  varying vec2 vUv;
  uniform vec2 uSize;
  uniform float uRadius;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uRim;
  uniform float uHover;
  uniform vec2 uHit;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  void main() {
    vec2 b = uSize * 0.5;
    vec2 p = (vUv - 0.5) * uSize;
    float r = min(uRadius, min(b.x, b.y));
    float d = sdRoundedBox(p, b, r);
    float aa = max(fwidth(d), 0.0005);
    float mask = 1.0 - smoothstep(-aa, aa * 0.5, d);
    if (mask < 0.01) discard;

    float vGrad = (vUv.y - 0.5) * 0.06;
    vec3 col = clamp(uColor + vec3(vGrad), 0.0, 1.0);

    float rimWidth = max(0.0035, aa * 1.6);
    float rimMask = smoothstep(-rimWidth, -rimWidth * 0.12, d);
    float edgeVert = 0.35 + 0.65 * pow(abs(p.y) / max(b.y, 0.001), 1.5);
    col += rimMask * uRim * edgeVert;

    if (uHover > 0.001) {
      float spot = exp(-pow(length(p - uHit) / max(0.055, min(b.x, b.y) * 1.45), 2.0));
      col += uHover * (0.06 + 0.16 * spot);
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), uOpacity * mask);
  }
`;

export function createSpatialPanelMaterial(opts: SpatialMaterialOptions): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSize: { value: new THREE.Vector2(opts.w, opts.h) },
      uRadius: { value: opts.radius },
      uColor: { value: new THREE.Color(opts.color) },
      uOpacity: { value: opts.opacity },
      uRim: { value: opts.rim },
      uHover: { value: 0 },
      uHit: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: SPATIAL_VERTEX,
    fragmentShader: SPATIAL_FRAGMENT,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

function setPointerCaptureSafe(e: ThreeEvent<PointerEvent>) {
  (e.target as unknown as { setPointerCapture?: (id: number) => void } | null)?.setPointerCapture?.(e.pointerId);
}

function releasePointerCaptureSafe(e: ThreeEvent<PointerEvent>) {
  (e.target as unknown as { releasePointerCapture?: (id: number) => void } | null)?.releasePointerCapture?.(e.pointerId);
}

/** Horizon-glass rounded SDF button with pointer-local hover spotlight and subtle Z-lift/press feedback. */
export function Btn({
  label,
  onClick,
  w = 0.17,
  h = 0.05,
  active,
  disabled,
  ...group
}: {
  label: string;
  onClick: () => void;
  w?: number;
  h?: number;
  active?: boolean;
  disabled?: boolean;
} & ThreeElements['group']) {
  const [hover, setHover] = useState(false);
  const [down, setDown] = useState(false);
  const mat = useMemo(
    () =>
      createSpatialPanelMaterial({
        w,
        h,
        radius: h * 0.5,
        color: '#2b3142',
        opacity: 0.94,
        rim: 0.24,
      }),
    [w, h],
  );

  useEffect(() => () => mat.dispose(), [mat]);

  useEffect(() => {
    const bg = disabled ? '#242428' : active ? '#E1062C' : hover ? '#3d4760' : '#2b3142';
    mat.uniforms.uColor.value.set(bg);
    mat.uniforms.uOpacity.value = disabled ? 0.65 : active ? 0.96 : 0.92;
    mat.uniforms.uRim.value = disabled ? 0.08 : active ? 0.36 : hover ? 0.36 : 0.2;
    mat.uniforms.uHover.value = !disabled && hover ? 1 : 0;
  }, [mat, disabled, active, hover]);

  const zOffset = disabled ? 0 : down ? -0.002 : hover ? 0.005 : 0;

  return (
    <group {...group}>
      <group position={[0, 0, zOffset]}>
        <mesh
          material={mat}
          onClick={(e) => {
            e.stopPropagation();
            if (!disabled) onClick();
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            setHover(true);
            if (e.uv) {
              mat.uniforms.uHit.value.set((e.uv.x - 0.5) * w, (e.uv.y - 0.5) * h);
            }
          }}
          onPointerMove={(e) => {
            if (e.uv) {
              mat.uniforms.uHit.value.set((e.uv.x - 0.5) * w, (e.uv.y - 0.5) * h);
            }
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (!disabled) setDown(true);
          }}
          onPointerUp={() => setDown(false)}
          onPointerOut={() => {
            setHover(false);
            setDown(false);
          }}
        >
          <planeGeometry args={[w, h]} />
        </mesh>
        <Text
          font={FONT.strong}
          fontSize={Math.min(h * 0.4, 0.019)}
          maxWidth={w - 0.012}
          textAlign="center"
          color={active ? '#ffffff' : disabled ? '#8e8e93' : '#f5f5f7'}
          position={[0, 0, 0.002]}
          anchorX="center"
          anchorY="middle"
        >
          {label}
        </Text>
      </group>
    </group>
  );
}

export function Label({
  children,
  size = 0.017,
  color = '#eef1f6',
  font = FONT.body,
  maxWidth,
  ...group
}: {
  children: ReactNode;
  size?: number;
  color?: string;
  font?: string;
  maxWidth?: number;
} & ThreeElements['group']) {
  return (
    <group {...group}>
      <Text font={font} fontSize={size} color={color} anchorX="left" anchorY="top" maxWidth={maxWidth} lineHeight={1.3}>
        {children}
      </Text>
    </group>
  );
}

/** Soft smoked-slate Horizon glass panel (#1C1F26 floor, never pure #000000) with specular top/bottom rim. */
export function PanelBg({ w, h, radius = 0.032 }: { w: number; h: number; radius?: number }) {
  const mat = useMemo(
    () =>
      createSpatialPanelMaterial({
        w,
        h,
        radius,
        color: '#1c1f26',
        opacity: 0.92,
        rim: 0.22,
      }),
    [w, h, radius],
  );

  useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh position={[0, 0, -0.004]} material={mat}>
      <planeGeometry args={[w, h]} />
    </mesh>
  );
}

/** Interactive Meta Horizon OS bottom grab handle pill for repositioning floating VR/MR HUD panels. */
export function GrabHandle({
  w = 0.16,
  h = 0.016,
  position,
  onGrabStart,
  onGrabMove,
  onGrabEnd,
}: {
  w?: number;
  h?: number;
  position?: [number, number, number];
  onGrabStart: (e: ThreeEvent<PointerEvent>) => void;
  onGrabMove: (e: ThreeEvent<PointerEvent>) => void;
  onGrabEnd: (e: ThreeEvent<PointerEvent>) => void;
}) {
  const [hover, setHover] = useState(false);
  const [grabbing, setGrabbing] = useState(false);
  const mat = useMemo(
    () =>
      createSpatialPanelMaterial({
        w,
        h,
        radius: h * 0.5,
        color: '#cbd4e6',
        opacity: 0.56,
        rim: 0.25,
      }),
    [w, h],
  );

  useEffect(() => () => mat.dispose(), [mat]);

  useEffect(() => {
    mat.uniforms.uColor.value.set(grabbing ? '#6cb2ff' : hover ? '#eef3fa' : '#cbd4e6');
    mat.uniforms.uOpacity.value = grabbing ? 0.95 : hover ? 0.85 : 0.56;
    mat.uniforms.uHover.value = hover || grabbing ? 0.6 : 0;
  }, [mat, hover, grabbing]);

  return (
    <group position={position}>
      {/* Expanded invisible hit target so pinching the pill handle in VR/hand tracking is effortless */}
      <mesh
        position={[0, 0, 0.001]}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
        }}
        onPointerOut={() => setHover(false)}
        onPointerDown={(e) => {
          e.stopPropagation();
          setGrabbing(true);
          setPointerCaptureSafe(e);
          onGrabStart(e);
        }}
        onPointerMove={(e) => {
          if (!grabbing) return;
          e.stopPropagation();
          onGrabMove(e);
        }}
        onPointerUp={(e) => {
          if (!grabbing) return;
          e.stopPropagation();
          setGrabbing(false);
          releasePointerCaptureSafe(e);
          onGrabEnd(e);
        }}
        onPointerCancel={(e) => {
          if (!grabbing) return;
          setGrabbing(false);
          releasePointerCaptureSafe(e);
          onGrabEnd(e);
        }}
      >
        <planeGeometry args={[w + 0.06, Math.max(0.048, h * 3)]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh material={mat} raycast={() => null} position={[0, 0, grabbing ? 0.004 : hover ? 0.002 : 0]}>
        <planeGeometry args={[w, h]} />
      </mesh>
    </group>
  );
}

/** Interactive 3D horizontal slider (0..1) for VR/MR controls such as single-session room immersion. */
export function Slider3D({
  label,
  value,
  onChange,
  w = 0.54,
  position,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  w?: number;
  position?: [number, number, number];
}) {
  const groupRef = useRef<THREE.Group>(null);
  const draggingRef = useRef(false);
  const [hover, setHover] = useState(false);
  const localVec = useMemo(() => new THREE.Vector3(), []);

  const clamped = Math.max(0, Math.min(1, value));
  const fillW = Math.max(0.006, w * clamped);
  const thumbX = -w / 2 + w * clamped;

  const updateFromEvent = (e: ThreeEvent<PointerEvent>) => {
    const g = groupRef.current;
    if (!g) return;
    localVec.copy(e.point);
    g.worldToLocal(localVec);
    const next = Math.max(0, Math.min(1, localVec.x / w + 0.5));
    onChange(next);
  };

  return (
    <group ref={groupRef} position={position}>
      <Label position={[-w / 2, 0.036, 0.002]} size={0.013} color="#cbd4e6" maxWidth={w * 0.72}>
        {label}
      </Label>
      <Text
        font={FONT.strong}
        fontSize={0.013}
        color="#a3f2c4"
        position={[w / 2, 0.028, 0.002]}
        anchorX="right"
        anchorY="middle"
      >
        {`${Math.round(clamped * 100)}%`}
      </Text>
      {/* Track background */}
      <mesh position={[0, 0, 0]} raycast={() => null}>
        <boxGeometry args={[w, 0.008, 0.004]} />
        <meshBasicMaterial color="#343a4d" toneMapped={false} />
      </mesh>
      {/* Active fill */}
      <mesh position={[-w / 2 + fillW / 2, 0, 0.001]} raycast={() => null}>
        <boxGeometry args={[fillW, 0.009, 0.005]} />
        <meshBasicMaterial color="#6cb2ff" toneMapped={false} />
      </mesh>
      {/* Thumb */}
      <mesh position={[thumbX, 0, 0.004]} raycast={() => null}>
        <circleGeometry args={[hover ? 0.015 : 0.012, 18]} />
        <meshBasicMaterial color={hover ? '#ffffff' : '#dbeafe'} toneMapped={false} />
      </mesh>
      {/* Generous invisible hit area for pointer & VR ray dragging */}
      <mesh
        position={[0, 0, 0.006]}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHover(true);
        }}
        onPointerOut={() => setHover(false)}
        onPointerDown={(e) => {
          e.stopPropagation();
          draggingRef.current = true;
          setPointerCaptureSafe(e);
          updateFromEvent(e);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          e.stopPropagation();
          updateFromEvent(e);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          releasePointerCaptureSafe(e);
        }}
        onPointerCancel={(e) => {
          draggingRef.current = false;
          releasePointerCaptureSafe(e);
        }}
      >
        <planeGeometry args={[w + 0.02, 0.044]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}
