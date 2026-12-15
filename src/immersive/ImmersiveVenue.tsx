import { useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { XR, createXRStore } from '@react-three/xr';
import { World } from '../scene/World';
import { Panel, BroadcastBar, HoverTip, ShowUIButton } from '../ui/Panel';
import { useStore } from '../store';
import './immersive.css';

// Controller and hand models are served from this site (see scripts/copy-xr-profiles.mjs), not a CDN.
const baseAssetPath =
  typeof location !== 'undefined' ? new URL(`${import.meta.env.BASE_URL}xr-profiles/`, location.href).href : '/xr-profiles/';

const xrStore = createXRStore({ frameRate: 'high', offerSession: false, baseAssetPath, emulate: false });

type Support = 'checking' | 'vr' | 'none' | 'no-webxr';

function useVRSupport(): Support {
  const [s, setS] = useState<Support>('checking');
  useEffect(() => {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr) return setS('no-webxr');
    xr.isSessionSupported('immersive-vr').then((ok) => setS(ok ? 'vr' : 'none')).catch(() => setS('none'));
  }, []);
  return s;
}

/**
 * The full-screen 3D venue: the hall, arena or stadium from the original BucketSeat, opened for a real
 * showtime from the finder. Pick a seat in 3D, step into it, watch the live feed, then book on the source.
 */
export default function ImmersiveVenue({ onClose }: { onClose: () => void }) {
  const support = useVRSupport();
  const quality = useStore((s) => s.quality);
  const hidden = useStore((s) => s.uiHidden);
  const external = useStore((s) => s.external);
  const [error, setError] = useState<string | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  // The page behind stays put while the venue is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    backRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // H hides or shows the panels. Escape steps out of a seat, then shows hidden panels, then closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const st = useStore.getState();
      if (e.key === 'h' || e.key === 'H') st.setUiHidden(!st.uiHidden);
      else if (e.key === 'Escape') {
        if (st.uiHidden) st.setUiHidden(false);
        else if (st.view === 'seat') st.backToMap();
        else onClose();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className={`immersive${hidden ? ' ui-hidden' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={external ? `3D seat view for ${external.title}` : '3D seat view'}
      data-testid="immersive-venue"
    >
      <div id="stage">
        <Canvas dpr={quality === 'high' ? [1, 2] : 1} camera={{ fov: 50, near: 0.05, far: 400, position: [0, 24, 46] }} gl={{ antialias: true }}>
          <XR store={xrStore}>
            <World />
          </XR>
        </Canvas>
      </div>
      <header>
        <button ref={backRef} className="back" onClick={onClose}>← Back to showtimes</button>
        <h1>Bucket<b>Seat</b></h1>
        <p>Click a colored seat, then step into it to see your view.</p>
      </header>
      {support === 'vr' && (
        <div id="xr">
          <button className="primary" onClick={() => xrStore.enterVR().catch((e: Error) => setError(e.message))}>Enter VR</button>
          {error && <span className="xrnote">Could not start VR: {error}</span>}
        </div>
      )}
      <Panel />
      <BroadcastBar />
      <ShowUIButton />
      <HoverTip />
    </div>
  );
}
