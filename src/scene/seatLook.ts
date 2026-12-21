import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

/** How far a seated guest can tilt their head, in radians. */
export const LOOK_PITCH_LIMIT = 1.15;
/** Pointer-drag look sensitivity, radians per pixel. */
export const LOOK_DRAG_SENS = 0.005;
/** Peak seated head-sway from device motion, in meters. */
export const MOTION_OFFSET_LIMIT = 0.045;

const DEG = Math.PI / 180;
const zee = new Vector3(0, 0, 1);
const euler = new Euler();
const qScreen = new Quaternion();
const qMinusHalfX = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);

export function clampPitch(pitch: number): number {
  return MathUtils.clamp(pitch, -LOOK_PITCH_LIMIT, LOOK_PITCH_LIMIT);
}

/** Yaw/pitch that make a camera at `eye` face `target`. Yaw 0 looks down -Z. */
export function lookAnglesToward(
  eye: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
): { yaw: number; pitch: number } {
  const dx = target.x - eye.x;
  const dy = target.y - eye.y;
  const dz = target.z - eye.z;
  const horiz = Math.hypot(dx, dz) || 1e-6;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: clampPitch(Math.atan2(dy, horiz)),
  };
}

/** Drag right looks right; drag down looks down. */
export function applyLookDrag(
  yaw: number,
  pitch: number,
  dx: number,
  dy: number,
  sensitivity = LOOK_DRAG_SENS,
): { yaw: number; pitch: number } {
  return {
    yaw: yaw - dx * sensitivity,
    pitch: clampPitch(pitch - dy * sensitivity),
  };
}

export function yawPitchFromQuaternion(q: Quaternion): { yaw: number; pitch: number } {
  euler.setFromQuaternion(q, 'YXZ');
  return { yaw: euler.y, pitch: euler.x };
}

/**
 * Convert a W3C DeviceOrientation reading into a camera quaternion.
 * Angles are degrees; `screenAngle` is the current screen orientation in degrees.
 */
export function deviceOrientationQuaternion(
  alpha: number,
  beta: number,
  gamma: number,
  screenAngle: number,
  out = new Quaternion(),
): Quaternion {
  euler.set(beta * DEG, alpha * DEG, -gamma * DEG, 'YXZ');
  out.setFromEuler(euler);
  out.multiply(qMinusHalfX);
  out.multiply(qScreen.setFromAxisAngle(zee, -screenAngle * DEG));
  return out;
}

/** Relative look from a calibrated "facing the screen" pose. */
export function relativeOrientation(baseline: Quaternion, current: Quaternion, out = new Quaternion()): Quaternion {
  return out.copy(baseline).invert().multiply(current);
}

export function clampMotionOffset(x: number, y: number, z: number): { x: number; y: number; z: number } {
  const mag = Math.hypot(x, y, z);
  if (mag <= MOTION_OFFSET_LIMIT || mag === 0) return { x, y, z };
  const s = MOTION_OFFSET_LIMIT / mag;
  return { x: x * s, y: y * s, z: z * s };
}

/** Map device acceleration (m/s²) into a small seated head-sway, in camera space. */
export function motionOffsetFromAcceleration(
  ax: number,
  ay: number,
  az: number,
  screenAngle: number,
): { x: number; y: number; z: number } {
  const rad = screenAngle * DEG;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const sx = ax * cos - ay * sin;
  const sy = ax * sin + ay * cos;
  return clampMotionOffset(sx * 0.008, sy * 0.006, az * 0.004);
}

export function screenOrientationAngle(): number {
  if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') {
    return screen.orientation.angle;
  }
  if (typeof window !== 'undefined' && typeof window.orientation === 'number') return window.orientation;
  return 0;
}

/** Phones and tablets: coarse pointer or a touch-first device that can emit orientation. */
export function prefersDeviceMotionLook(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (!('DeviceOrientationEvent' in window)) return false;
  const coarse = typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || matchMedia('(hover: none)').matches);
  const touch = navigator.maxTouchPoints > 0;
  const mobileUa = /Mobi|Android|iPhone|iPad|Tablet/i.test(navigator.userAgent);
  return coarse || (touch && mobileUa);
}

type PermissionedEvent = {
  requestPermission?: () => Promise<PermissionState | string>;
};

/** True after a seated look-drag so a seat click does not fire at the end of the gesture. */
export const seatLookGesture = { dragged: false };

let motionPermission: 'unknown' | 'granted' | 'denied' | 'unnecessary' = 'unknown';

export function seatMotionPermissionState(): typeof motionPermission {
  return motionPermission;
}

/**
 * iOS 13+ requires a user gesture before orientation events fire.
 * Safe to call on every platform; other browsers resolve immediately.
 */
export async function requestSeatMotionPermission(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const orientation = DeviceOrientationEvent as unknown as PermissionedEvent;
  const motion = typeof DeviceMotionEvent !== 'undefined' ? (DeviceMotionEvent as unknown as PermissionedEvent) : null;
  try {
    if (typeof orientation.requestPermission === 'function') {
      const result = await orientation.requestPermission();
      if (result !== 'granted') {
        motionPermission = 'denied';
        return false;
      }
    }
    if (motion && typeof motion.requestPermission === 'function') {
      const result = await motion.requestPermission();
      if (result !== 'granted') {
        motionPermission = 'denied';
        return false;
      }
    }
    motionPermission = typeof orientation.requestPermission === 'function' ? 'granted' : 'unnecessary';
    return true;
  } catch {
    motionPermission = 'denied';
    return false;
  }
}

export function seatMotionNeedsPrompt(): boolean {
  if (typeof DeviceOrientationEvent === 'undefined') return false;
  const orientation = DeviceOrientationEvent as unknown as PermissionedEvent;
  return typeof orientation.requestPermission === 'function' && motionPermission !== 'granted';
}
