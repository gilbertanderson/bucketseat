import { Canvas, useThree } from '@react-three/fiber';
import { createXRStore, XR } from '@react-three/xr';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeftIcon, MrPassthroughIcon, VrHeadsetIcon } from '../components/HorizonIcons';
import { SourcePill } from '../components/SourcePill';
import { World } from '../scene/World';
import { useStore } from '../store';
import { BroadcastBar, HoverTip, Panel, ShowUIButton } from '../ui/Panel';
import './immersive.css';

// Self-hosted WebXR controller & hand models (copied by scripts/copy-xr-profiles.mjs) — zero CDN calls.
const baseAssetPath =
  typeof location !== 'undefined' ? new URL(`${import.meta.env.BASE_URL}xr-profiles/`, location.href).href : '/xr-profiles/';

const xrStore = createXRStore({ frameRate: 'high', offerSession: false, baseAssetPath, emulate: false });

function ImmersiveDemandInvalidator() {
  const invalidate = useThree((s) => s.invalidate);
  const view = useStore((s) => s.view);
  const viewSeat = useStore((s) => s.viewSeat);
  const eventId = useStore((s) => s.eventId);
  const feed = useStore((s) => s.feed);
  const uiHidden = useStore((s) => s.uiHidden);
  useEffect(() => {
    invalidate();
    const t = window.setTimeout(() => invalidate(), 250);
    return () => window.clearTimeout(t);
  }, [invalidate, view, viewSeat, eventId, feed, uiHidden]);
  return null;
}

function useImmersiveXRSupport(): { vr: boolean; mr: boolean } {
  const [support, setSupport] = useState({ vr: false, mr: false });
  useEffect(() => {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr || typeof xr.isSessionSupported !== 'function') return;
    let alive = true;
    Promise.all([
      xr.isSessionSupported('immersive-vr').catch(() => false),
      xr.isSessionSupported('immersive-ar').catch(() => false),
    ]).then(([vr, mr]) => alive && setSupport({ vr, mr }));
    return () => {
      alive = false;
    };
  }, []);
  return support;
}

/**
 * Full-scale 3D Concert Hall / Arena / Stadium viewer opened from a live Finder concert or theater event.
 * Supports picking any seat in 3D, stepping straight into its sightline, live stage broadcast,
 * Meta Horizon OS Enter VR & Enter MR passthrough, and direct booking handoff on the provider.
 */
export default function ImmersiveVenue({ onClose }: { onClose: () => void }) {
  const xr = useImmersiveXRSupport();
  const quality = useStore((s) => s.quality);
  const reducedMotion = useStore((s) => s.reducedMotion);
  const hidden = useStore((s) => s.uiHidden);
  const external = useStore((s) => s.external);
  const [error, setError] = useState<string | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    backRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // H hides/shows panels; Escape steps out of a seat -> reveals UI -> returns to 2D Finder.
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

  const handleEnterVR = () => {
    setError(null);
    xrStore.enterVR().catch((e: Error) => setError(e?.message || 'Could not start VR'));
  };

  const handleEnterMR = () => {
    setError(null);
    xrStore.enterAR().catch((e: Error) => setError(e?.message || 'Could not start MR'));
  };

  return (
    <div
      className={`immersive${hidden ? ' ui-hidden' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={external ? `Full 3D venue view for ${external.title}` : 'Full 3D venue view'}
      data-testid="immersive-venue"
    >
      <div id="stage" data-camera-host="">
        <Canvas
          frameloop={reducedMotion ? 'demand' : 'always'}
          dpr={reducedMotion ? 1 : quality === 'high' ? [1, 2] : 1}
          camera={{ fov: 50, near: 0.05, far: 400, position: [0, 24, 46] }}
          gl={{ antialias: true, alpha: true }}
        >
          <XR store={xrStore}>
            <World />
          </XR>
          <ImmersiveDemandInvalidator />
        </Canvas>
      </div>

      <header>
        <div className="immersive-top-row">
          <button ref={backRef} className="back" onClick={onClose} data-testid="immersive-back">
            <ArrowLeftIcon size={15} />
            Back to showtimes
          </button>
          {external?.source && <SourcePill source={external.source} showFreshness={false} />}
        </div>
        <h1>
          Bucket<b>Seat</b>
        </h1>
        <p>Click any colored seat to jump straight to its first-person sightline.</p>
      </header>

      {(xr.vr || xr.mr) && (
        <div id="xr">
          {xr.vr && (
            <button className="primary" onClick={handleEnterVR} data-testid="immersive-enter-vr">
              <VrHeadsetIcon size={15} />
              Enter VR
            </button>
          )}
          {xr.mr && (
            <button className="mr-btn" onClick={handleEnterMR} data-testid="immersive-enter-mr">
              <MrPassthroughIcon size={15} />
              Enter MR
            </button>
          )}
          {error && <span className="xrnote">Could not start XR: {error}</span>}
        </div>
      )}

      <Panel />
      <BroadcastBar />
      <ShowUIButton />
      <HoverTip />
    </div>
  );
}
