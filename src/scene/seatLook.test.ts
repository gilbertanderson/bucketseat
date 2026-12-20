import { describe, expect, it } from 'vitest';
import { Quaternion } from 'three';
import {
  applyLookDrag,
  clampMotionOffset,
  clampPitch,
  deviceOrientationQuaternion,
  lookAnglesToward,
  LOOK_PITCH_LIMIT,
  motionOffsetFromAcceleration,
  relativeOrientation,
} from './seatLook';

describe('seated look math', () => {
  it('faces the screen from a seat on the audience axis', () => {
    const angles = lookAnglesToward({ x: 0, y: 1.2, z: 8 }, { x: 0, y: 3.2, z: -0.5 });
    expect(angles.yaw).toBeCloseTo(0, 5);
    expect(angles.pitch).toBeGreaterThan(0);
  });

  it('turns toward a stage that sits to the left of the seat', () => {
    const angles = lookAnglesToward({ x: 4, y: 1.2, z: 8 }, { x: 0, y: 1.2, z: 0 });
    expect(angles.yaw).toBeGreaterThan(0);
  });

  it('lets a drag look around without flipping past the pitch limit', () => {
    const next = applyLookDrag(0, 0, 40, -20);
    expect(next.yaw).toBeLessThan(0);
    expect(next.pitch).toBeGreaterThan(0);
    expect(clampPitch(4)).toBe(LOOK_PITCH_LIMIT);
    expect(clampPitch(-4)).toBe(-LOOK_PITCH_LIMIT);
  });

  it('treats the first orientation sample as looking straight ahead', () => {
    const baseline = deviceOrientationQuaternion(10, 70, 0, 0);
    const later = deviceOrientationQuaternion(40, 70, 0, 0);
    const rel = relativeOrientation(baseline, later);
    expect(rel.angleTo(new Quaternion())).toBeGreaterThan(0.2);
    const same = relativeOrientation(baseline, baseline.clone());
    expect(same.angleTo(new Quaternion())).toBeLessThan(1e-5);
  });

  it('keeps device-motion sway inside a small seated envelope', () => {
    const sway = motionOffsetFromAcceleration(8, -6, 2, 0);
    expect(Math.hypot(sway.x, sway.y, sway.z)).toBeLessThanOrEqual(0.045 + 1e-9);
    const clamped = clampMotionOffset(1, 0, 0);
    expect(clamped.x).toBeCloseTo(0.045, 5);
  });
});
