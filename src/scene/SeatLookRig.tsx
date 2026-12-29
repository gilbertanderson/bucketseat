import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  applyLookDrag,
  deviceOrientationQuaternion,
  lookAnglesToward,
  motionOffsetFromAcceleration,
  prefersDeviceMotionLook,
  relativeOrientation,
  requestSeatMotionPermission,
  screenOrientationAngle,
  seatLookGesture,
  yawPitchFromQuaternion,
} from './seatLook';

const CLICK_SLOP = 6;

export interface SeatLookPose {
  yaw: number;
  pitch: number;
  x: number;
  y: number;
  z: number;
}

interface Props {
  eye: readonly [number, number, number];
  target: readonly [number, number, number];
  resetKey: string;
  reducedMotion?: boolean;
}

/**
 * First-person seated camera: locked to eye height, drag or keys to look on desktop,
 * gyroscope plus a little device-motion sway on phones and tablets.
 */
export function SeatLookRig({ eye, target, resetKey, reducedMotion = false }: Props) {
  const { camera, gl, invalidate } = useThree();
  const look = useRef({ yaw: 0, pitch: 0 });
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number; moved: boolean } | null>(null);
  const keys = useRef({ left: false, right: false, up: false, down: false });
  const gyroOn = useRef(false);
  const gyroBase = useRef<THREE.Quaternion | null>(null);
  const gyroNow = useRef(new THREE.Quaternion());
  const gyroRel = useRef(new THREE.Quaternion());
  const motion = useRef({ x: 0, y: 0, z: 0 });
  const seated = useRef(false);
  const goal = useMemo(() => new THREE.Vector3(), []);
  const lookTarget = useMemo(() => new THREE.Vector3(), []);
  const manualQ = useMemo(() => new THREE.Quaternion(), []);
  const composedQ = useMemo(() => new THREE.Quaternion(), []);
  const euler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);
  const offset = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    lookTarget.set(target[0], target[1], target[2]);
    const angles = lookAnglesToward({ x: eye[0], y: eye[1], z: eye[2] }, { x: target[0], y: target[1], z: target[2] });
    look.current = angles;
    gyroBase.current = null;
    motion.current = { x: 0, y: 0, z: 0 };
    seated.current = false;
    invalidate();
  }, [resetKey, eye[0], eye[1], eye[2], target[0], target[1], target[2], lookTarget, invalidate]);

  useEffect(() => {
    const el = gl.domElement;
    const canvas = el;
    canvas.style.cursor = 'grab';

    const publish = () => {
      const frame = canvas.closest('[data-camera-host]') ?? canvas.parentElement ?? canvas;
      const host = frame as HTMLElement;
      host.dataset.cameraMode = 'first-person';
      host.dataset.lookYaw = look.current.yaw.toFixed(4);
      host.dataset.lookPitch = look.current.pitch.toFixed(4);
      host.dataset.eyeX = camera.position.x.toFixed(3);
      host.dataset.eyeY = camera.position.y.toFixed(3);
      host.dataset.eyeZ = camera.position.z.toFixed(3);
      host.dataset.gyroLook = gyroOn.current ? 'true' : 'false';
      if (/[?&]test\b/.test(location.search)) {
        (window as unknown as { __seatLook?: SeatLookPose & { gyro: boolean } }).__seatLook = {
          yaw: look.current.yaw,
          pitch: look.current.pitch,
          x: camera.position.x,
          y: camera.position.y,
          z: camera.position.z,
          gyro: gyroOn.current,
        };
      }
    };
    (canvas as HTMLCanvasElement & { __publishSeatLook?: () => void }).__publishSeatLook = publish;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      seatLookGesture.dragged = false;
      drag.current = { x: e.clientX, y: e.clientY, yaw: look.current.yaw, pitch: look.current.pitch, moved: false };
      canvas.style.cursor = 'grabbing';
      canvas.setPointerCapture?.(e.pointerId);
      if (prefersDeviceMotionLook()) void requestSeatMotionPermission();
    };
    const onPointerMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (Math.hypot(dx, dy) > CLICK_SLOP) {
        d.moved = true;
        seatLookGesture.dragged = true;
      }
      if (!d.moved) return;
      look.current = applyLookDrag(d.yaw, d.pitch, dx, dy);
      invalidate();
    };
    const onPointerUp = (e: PointerEvent) => {
      drag.current = null;
      canvas.style.cursor = 'grab';
      try {
        canvas.releasePointerCapture?.(e.pointerId);
      } catch {
        /* already released */
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === 'ArrowLeft') keys.current.left = true;
      else if (e.key === 'ArrowRight') keys.current.right = true;
      else if (e.key === 'ArrowUp') keys.current.up = true;
      else if (e.key === 'ArrowDown') keys.current.down = true;
      else return;
      e.preventDefault();
      invalidate();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') keys.current.left = false;
      else if (e.key === 'ArrowRight') keys.current.right = false;
      else if (e.key === 'ArrowUp') keys.current.up = false;
      else if (e.key === 'ArrowDown') keys.current.down = false;
    };

    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.alpha == null || e.beta == null || e.gamma == null) return;
      deviceOrientationQuaternion(e.alpha, e.beta, e.gamma, screenOrientationAngle(), gyroNow.current);
      if (!gyroBase.current) gyroBase.current = gyroNow.current.clone();
      gyroOn.current = true;
      invalidate();
    };
    const onMotion = (e: DeviceMotionEvent) => {
      if (reducedMotion) return;
      const acc = e.acceleration;
      if (!acc || acc.x == null || acc.y == null || acc.z == null) return;
      const next = motionOffsetFromAcceleration(acc.x, acc.y, acc.z, screenOrientationAngle());
      motion.current.x += (next.x - motion.current.x) * 0.18;
      motion.current.y += (next.y - motion.current.y) * 0.18;
      motion.current.z += (next.z - motion.current.z) * 0.18;
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    addEventListener('keydown', onKeyDown);
    addEventListener('keyup', onKeyUp);

    const useGyro = prefersDeviceMotionLook();
    if (useGyro) {
      addEventListener('deviceorientation', onOrient);
      addEventListener('devicemotion', onMotion);
    }

    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      removeEventListener('keydown', onKeyDown);
      removeEventListener('keyup', onKeyUp);
      removeEventListener('deviceorientation', onOrient);
      removeEventListener('devicemotion', onMotion);
      canvas.style.cursor = '';
      const host = (canvas.closest('[data-camera-host]') ?? canvas.parentElement ?? canvas) as HTMLElement;
      host.dataset.cameraMode = 'overview';
      host.dataset.gyroLook = 'false';
      delete (canvas as HTMLCanvasElement & { __publishSeatLook?: () => void }).__publishSeatLook;
    };
  }, [camera, gl, reducedMotion, invalidate]);

  useFrame((_, delta) => {
    goal.set(eye[0], eye[1], eye[2]);
    const dist = camera.position.distanceTo(goal);
    if (!seated.current && !reducedMotion && dist > 0.04) {
      camera.position.lerp(goal, Math.min(1, delta * 5.8));
    } else {
      seated.current = true;
    }

    const keyYaw = (keys.current.left ? 1 : 0) - (keys.current.right ? 1 : 0);
    const keyPitch = (keys.current.up ? 1 : 0) - (keys.current.down ? 1 : 0);
    if (keyYaw || keyPitch) {
      look.current = applyLookDrag(look.current.yaw, look.current.pitch, -keyYaw * 8 * delta * 60, -keyPitch * 8 * delta * 60);
    }

    euler.set(look.current.pitch, look.current.yaw, 0, 'YXZ');
    manualQ.setFromEuler(euler);
    if (gyroOn.current && gyroBase.current) {
      relativeOrientation(gyroBase.current, gyroNow.current, gyroRel.current);
      composedQ.copy(manualQ).multiply(gyroRel.current);
      camera.quaternion.copy(composedQ);
      const combined = yawPitchFromQuaternion(composedQ);
      const host = (gl.domElement.closest('[data-camera-host]') ?? gl.domElement.parentElement ?? gl.domElement) as HTMLElement;
      host.dataset.lookYaw = combined.yaw.toFixed(4);
      host.dataset.lookPitch = combined.pitch.toFixed(4);
    } else {
      camera.quaternion.copy(manualQ);
    }

    if (seated.current) {
      offset.set(motion.current.x, motion.current.y, motion.current.z).applyQuaternion(camera.quaternion);
      camera.position.copy(goal).add(offset);
    }

    const publish = (gl.domElement as HTMLCanvasElement & { __publishSeatLook?: () => void }).__publishSeatLook;
    publish?.();
  });

  return null;
}
