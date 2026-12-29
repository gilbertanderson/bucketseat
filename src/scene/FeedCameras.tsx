import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { PerspectiveCamera, Vector3 } from 'three';
import { EYE_HEIGHT, VENUE } from '../data/venue';
import { useStore } from '../store';
import { feedTarget, screens } from './feed';

/**
 * Virtual broadcast cameras inside the venue. Rendering happens here, in the
 * venue's own coordinates, so the mini model in the VR lounge can broadcast too.
 */
export function FeedCameras() {
  const eventId = useStore((s) => s.eventId);
  const cams = useMemo(() => {
    const make = (fov: number) => new PerspectiveCamera(fov, 16 / 9, 0.1, 500);
    return { wide: make(40), close: make(32), crowd: make(62), section: make(52) };
  }, []);
  const frame = useRef(0);
  const look = useMemo(() => new Vector3(), []);
  useEffect(() => {
    (['wide', 'close', 'crowd'] as const).forEach((k) => {
      const f = VENUE.feeds[k];
      cams[k].fov = f.fov;
      cams[k].updateProjectionMatrix();
      cams[k].position.set(...f.pos);
      cams[k].lookAt(look.set(...f.look));
    });
  }, [cams, look, eventId]);

  useFrame((state) => {
    const { feed, quality, viewSeat, picked, reducedMotion } = useStore.getState();
    frame.current++;
    if (reducedMotion && frame.current > 2 && frame.current % 15 !== 0) return;
    if (quality === 'low' && frame.current % 2) return;
    const cam = cams[feed];
    if (feed === 'section') {
      const s = VENUE.seats[viewSeat ?? picked[0] ?? VENUE.defaultFeedSeat];
      const f = VENUE.focus;
      cam.position.set(s.x, s.y + EYE_HEIGHT, s.z);
      cam.lookAt(look.set(f.x, f.y + 0.6, f.z));
    }
    cam.updateMatrixWorld();
    const gl = state.gl;
    const target = feedTarget(quality);
    const prev = gl.getRenderTarget();
    const xrOn = gl.xr.enabled;
    screens.forEach((m) => (m.visible = false));
    gl.xr.enabled = false;
    gl.setRenderTarget(target);
    gl.render(state.scene, cam);
    gl.setRenderTarget(prev);
    gl.xr.enabled = xrOn;
    screens.forEach((m) => (m.visible = true));
  });

  return (
    <group>
      <primitive object={cams.wide} />
      <primitive object={cams.close} />
      <primitive object={cams.crowd} />
      <primitive object={cams.section} />
    </group>
  );
}
