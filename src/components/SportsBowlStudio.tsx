import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import type { AggregatedOccurrence, ProviderOffer } from '../data/sources';
import { buildBowlSections, getSeatsInSectionRow, pickSeatInSectionRow } from '../data/bowlSections';
import { sightline } from '../data/sightline';
import { EYE_HEIGHT, setVenue, VENUES, type Seat } from '../data/venue';
import { useAggregatorStore } from '../aggregatorStore';
import { Arena } from '../scene/Arena';
import { Stadium } from '../scene/Stadium';
import { SeatLookRig } from '../scene/SeatLookRig';
import { useStore } from '../store';
import { VenueEnvironmentMap } from '../three/AssetRendering';
import { BowlMiniMap2D, BowlSectionMap2D } from './BowlSectionMap2D';
import { ArrowLeftIcon, EyeIcon, EyeOffIcon, MrPassthroughIcon, VrHeadsetIcon } from './HorizonIcons';
import { SourcePill } from './SourcePill';

interface Props {
  occurrence: AggregatedOccurrence;
  offer: ProviderOffer;
  initialSection?: string | null;
  onClose: () => void;
}

/** Triggers crisp repaints on seat, row, or fullscreen resize when frameloop='demand'. */
function DemandInvalidator({ trigger }: { trigger: string }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
    const t1 = window.setTimeout(() => invalidate(), 260);
    const t2 = window.setTimeout(() => invalidate(), 700);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [invalidate, trigger]);
  return null;
}

/** Lightweight read-only first-person Arena/Stadium Canvas mounting strictly one WebGL context at a time. */
function BowlSeatCanvas({
  venueId,
  seat,
  reducedMotion,
  fullscreen,
}: {
  venueId: 'arena' | 'stadium';
  seat: Seat;
  reducedMotion: boolean;
  fullscreen: boolean;
}) {
  // Synchronously swap the global VENUE binding before <Canvas> mounts Seats/Arena/Stadium.
  useMemo(() => {
    setVenue(venueId);
    const evId = venueId === 'stadium' ? 'stallions-mariners' : 'armadillos-suns';
    if (useStore.getState().eventId !== evId) {
      useStore.getState().setEvent(evId);
    }
  }, [venueId]);

  const focus = VENUES[venueId].focus;

  return (
    <Canvas
      key={venueId}
      frameloop={reducedMotion ? 'demand' : 'always'}
      dpr={reducedMotion ? 1 : [1, 1.5]}
      camera={{ fov: 56, near: 0.05, far: 400 }}
      gl={{ antialias: true }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <color attach="background" args={['#0b0b10']} />
      <VenueEnvironmentMap template={venueId} />
      {venueId === 'arena' ? <Arena interactive={false} /> : <Stadium interactive={false} />}
      <SeatLookRig
        eye={[seat.x, seat.y + EYE_HEIGHT, seat.z]}
        target={[focus.x, focus.y + 0.8, focus.z]}
        resetKey={`${venueId}:${seat.id}`}
        reducedMotion={reducedMotion}
      />
      <DemandInvalidator trigger={`${venueId}:${seat.id}:${fullscreen}`} />
    </Canvas>
  );
}

/**
 * Progressive StubHub-inspired 2D -> Inline 3D Preview Drawer -> Fullscreen 3D Viewport
 * with Row/Seat scrubber and bottom-center 3D / 2D radar mini-map thumbnail switcher.
 */
export function SportsBowlPicker({ occurrence, offer, initialSection = null, onClose }: Props) {
  const themeMode = useAggregatorStore((s) => s.themeMode);
  const lightSurface = themeMode === 'light';
  const venueId: 'arena' | 'stadium' = occurrence.venue.venueTemplate === 'stadium' ? 'stadium' : 'arena';
  const reducedMotion = useMemo(
    () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const sections = useMemo(
    () => buildBowlSections(venueId, offer.minPrice ?? (venueId === 'arena' ? 166 : 65)),
    [venueId, offer.minPrice],
  );

  const initialMatch = useMemo(
    () => (initialSection ? sections.find((s) => s.section.toLowerCase() === initialSection.toLowerCase()) ?? null : null),
    [initialSection, sections],
  );

  const [selectedSection, setSelectedSection] = useState<string | null>(() => initialMatch?.section ?? null);
  const [selectedRow, setSelectedRow] = useState<number>(() => initialMatch?.bestRow ?? 1);
  const [seatRatio, setSeatRatio] = useState<number>(0.5);
  const [fullscreen, setFullscreen] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);
  const [minimapOpen, setMinimapOpen] = useState(false);

  useEffect(() => {
    if (!initialSection) return;
    const match = sections.find((s) => s.section.toLowerCase() === initialSection.toLowerCase());
    if (!match) return;
    setSelectedSection(match.section);
    setSelectedRow(match.bestRow);
    setSeatRatio(0.5);
    setMinimapOpen(false);
  }, [initialSection, sections]);

  const activeSection = useMemo(
    () => (selectedSection ? sections.find((s) => s.section === selectedSection) ?? null : null),
    [sections, selectedSection],
  );

  const rowSeats = useMemo(
    () => (activeSection ? getSeatsInSectionRow(venueId, activeSection.section, selectedRow) : []),
    [venueId, activeSection, selectedRow],
  );

  const activeSeat = useMemo(() => {
    if (!activeSection) return null;
    return (
      pickSeatInSectionRow(venueId, activeSection.section, selectedRow, seatRatio) ??
      VENUES[venueId].seats[activeSection.bestSeatIndex] ??
      null
    );
  }, [venueId, activeSection, selectedRow, seatRatio]);

  const activeSeatIdxInRow = useMemo(() => {
    if (!activeSeat || !rowSeats.length) return 0;
    const found = rowSeats.findIndex((s) => s.id === activeSeat.id);
    return found >= 0 ? found : Math.floor(rowSeats.length / 2);
  }, [activeSeat, rowSeats]);

  const activeSightline = useMemo(() => {
    if (!activeSeat) return null;
    return sightline(activeSeat, VENUES[venueId]);
  }, [activeSeat, venueId]);

  const handleSelectSection = (secId: string) => {
    const sec = sections.find((s) => s.section === secId);
    if (!sec) return;
    setSelectedSection(sec.section);
    setSelectedRow(sec.bestRow);
    setSeatRatio(0.5);
    setMinimapOpen(false);
  };

  const stepSeat = (delta: number) => {
    if (rowSeats.length <= 1) return;
    const nextIdx = Math.max(0, Math.min(rowSeats.length - 1, activeSeatIdxInRow + delta));
    setSeatRatio(nextIdx / Math.max(1, rowSeats.length - 1));
  };

  // Keyboard bindings in fullscreen 3D: Escape closes popover then modal; H toggles HUD.
  useEffect(() => {
    if (!fullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        setHudHidden((v) => !v);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (minimapOpen) setMinimapOpen(false);
        else setFullscreen(false);
      }
    };
    addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      removeEventListener('keydown', onKey);
    };
  }, [fullscreen, minimapOpen]);

  const quickPicks = useMemo(() => {
    const wanted = venueId === 'arena' ? ['207', '105', 'Floor A'] : ['108', '309', '120'];
    return wanted.map((id) => sections.find((s) => s.section === id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [sections, venueId]);

  // WebXR capability probe (display-only inside fullscreen header when available)
  const [xrSupport, setXrSupport] = useState({ vr: false, mr: false });
  useEffect(() => {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr || typeof xr.isSessionSupported !== 'function') return;
    let alive = true;
    Promise.all([
      xr.isSessionSupported('immersive-vr').catch(() => false),
      xr.isSessionSupported('immersive-ar').catch(() => false),
    ]).then(([vr, mr]) => alive && setXrSupport({ vr, mr }));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Paper
      variant="outlined"
      className="bs-glass-panel"
      data-testid="sports-bowl-picker"
      sx={{ mt: 2, p: { xs: 1.5, sm: 2 }, borderRadius: 3, overflow: 'hidden' }}
    >
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5, mb: 1.25, flexWrap: 'wrap' }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h6" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: { xs: 17, sm: 19 }, lineHeight: 1.2 }}>
            {occurrence.title}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', mt: 0.35 }}>
            <Typography variant="caption" color="text.secondary">
              {occurrence.venue.name}
            </Typography>
            <SourcePill source={offer.source} showFreshness={false} />
          </Box>
        </Box>
        <Button size="small" variant="text" onClick={onClose} sx={{ minHeight: 34 }}>
          Close
        </Button>
      </Box>

      {/* Quick section pills */}
      <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mb: 1.25, alignItems: 'center' }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
          Tap any section:
        </Typography>
        {quickPicks.map((sec) => {
          const isSel = sec.section === selectedSection;
          return (
            <Chip
              key={sec.section}
              size="small"
              clickable
              color={isSel ? 'primary' : 'default'}
              variant={isSel ? 'filled' : 'outlined'}
              label={`Sec ${sec.section} · $${sec.price}`}
              onClick={() => handleSelectSection(sec.section)}
              sx={{ minHeight: 30, fontFamily: 'var(--font-mono)', fontSize: 12 }}
            />
          );
        })}
      </Box>

      {/* Stage 1: Interactive 2D Octagonal Arena / Stadium Map with floating price & sightline pills */}
      <BowlSectionMap2D
        venueId={venueId}
        sections={sections}
        selectedSection={selectedSection}
        onSelectSection={handleSelectSection}
        lightSurface={lightSurface}
      />

      {/* Stage 2 & 3: Single persistent 3D Viewport seamlessly promoting from Inline Drawer to Fullscreen Modal (0ms, 1 WebGL context) */}
      {activeSection && activeSeat && activeSightline && (
        <Box
          data-testid={fullscreen ? 'sports-fullscreen-3d' : 'sports-inline-3d-drawer'}
          role={fullscreen ? 'dialog' : undefined}
          aria-modal={fullscreen ? true : undefined}
          aria-label={fullscreen ? `Fullscreen 3D view from Section ${activeSection.section}` : undefined}
          sx={
            fullscreen
              ? {
                  position: 'fixed',
                  inset: 0,
                  zIndex: 1400,
                  bgcolor: '#0b0b10',
                  color: '#ffffff',
                  overflow: 'hidden',
                }
              : {
                  mt: 1.5,
                  borderRadius: 3,
                  overflow: 'hidden',
                  border: '1px solid',
                  borderColor: 'divider',
                  bgcolor: 'rgba(15, 16, 22, 0.96)',
                  color: '#f8fafc',
                }
          }
        >
          {/* Inline Drawer header */}
          {!fullscreen && (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1,
                px: 1.5,
                py: 1,
                borderBottom: '1px solid rgba(255,255,255,0.1)',
                flexWrap: 'wrap',
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Button
                  size="small"
                  variant="text"
                  onClick={() => setSelectedSection(null)}
                  sx={{ minWidth: 0, px: 0.75, color: '#e2e8f0', gap: 0.4, fontWeight: 700 }}
                >
                  <ArrowLeftIcon size={14} />
                  Section {activeSection.section}
                </Button>
                <Typography variant="caption" sx={{ color: 'rgba(226,232,240,0.8)' }}>
                  {activeSection.level} · <strong>${activeSection.price}</strong> · Sightline{' '}
                  <strong style={{ color: '#a78bfa' }}>{Math.round(activeSightline.score)}/100</strong>
                </Typography>
              </Box>
              <Button
                size="small"
                variant="contained"
                data-testid="sports-expand-3d"
                onClick={() => setFullscreen(true)}
                sx={{ minHeight: 32, px: 1.4, borderRadius: 99, bgcolor: '#7c3aed', '&:hover': { bgcolor: '#6d28d9' }, fontWeight: 700 }}
              >
                Expand 3D ⤢
              </Button>
            </Box>
          )}

          {/* Persistent 3D Canvas host */}
          <Box sx={{ position: 'relative', width: '100%', height: fullscreen ? '100%' : { xs: 210, sm: 260 }, bgcolor: '#0b0b10' }}>
            <BowlSeatCanvas venueId={venueId} seat={activeSeat} reducedMotion={reducedMotion} fullscreen={fullscreen} />

            {!fullscreen && (
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                aria-label="Open fullscreen 3D view"
                style={{
                  position: 'absolute',
                  right: 12,
                  bottom: 12,
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.28)',
                  background: 'rgba(18, 20, 28, 0.78)',
                  color: '#ffffff',
                  display: 'grid',
                  placeItems: 'center',
                  cursor: 'pointer',
                  fontSize: 16,
                  fontWeight: 700,
                }}
              >
                ⤢
              </button>
            )}
          </Box>

          {/* Compact Row / Seat Scrubber (inline drawer mode) */}
          {!fullscreen && (
            <Box
              data-testid="sports-row-scrubber"
              sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, overflowX: 'auto', pb: 0.3, scrollbarWidth: 'none' }}>
                <Typography variant="caption" sx={{ color: 'rgba(226,232,240,0.7)', flexShrink: 0, mr: 0.4, fontWeight: 600 }}>
                  Row
                </Typography>
                {activeSection.rows.map((r) => {
                  const isRowActive = r === selectedRow;
                  return (
                    <Button
                      key={r}
                      size="small"
                      variant={isRowActive ? 'contained' : 'outlined'}
                      data-testid={`sports-row-${r}`}
                      onClick={() => setSelectedRow(r)}
                      sx={{
                        minWidth: 34,
                        minHeight: 30,
                        px: 0.9,
                        borderRadius: 99,
                        flexShrink: 0,
                        fontFamily: 'var(--font-mono)',
                        fontSize: 12,
                        color: isRowActive ? '#ffffff' : 'rgba(226,232,240,0.86)',
                        borderColor: isRowActive ? '#7c3aed' : 'rgba(255,255,255,0.2)',
                        bgcolor: isRowActive ? '#7c3aed' : 'transparent',
                      }}
                    >
                      {r}
                    </Button>
                  );
                })}
              </Box>

              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => stepSeat(-2)}
                    disabled={activeSeatIdxInRow <= 0}
                    sx={{ minWidth: 32, minHeight: 28, px: 0.8, color: '#f8fafc', borderColor: 'rgba(255,255,255,0.24)', borderRadius: 99 }}
                  >
                    ◀
                  </Button>
                  <Typography variant="caption" sx={{ fontFamily: 'var(--font-mono)', color: '#f8fafc' }}>
                    Seat {activeSeat.number} of {rowSeats.length || 1}
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => stepSeat(2)}
                    disabled={activeSeatIdxInRow >= rowSeats.length - 1}
                    sx={{ minWidth: 32, minHeight: 28, px: 0.8, color: '#f8fafc', borderColor: 'rgba(255,255,255,0.24)', borderRadius: 99 }}
                  >
                    ▶
                  </Button>
                </Box>
                <Typography variant="caption" sx={{ color: 'rgba(226,232,240,0.72)' }}>
                  Drag 3D view to look around
                </Typography>
              </Box>

              <Typography variant="body2" sx={{ fontSize: 13, color: 'rgba(226,232,240,0.9)' }}>
                {activeSightline.reason}
              </Typography>

              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap', pt: 0.5 }}>
                <Typography variant="caption" sx={{ color: 'rgba(148,163,184,0.9)' }} data-testid="preview-only-notice">
                  Live seat preview · Purchasing deferred to a future release.
                </Typography>
                <Button
                  component="a"
                  href={offer.bookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  size="small"
                  variant="outlined"
                  sx={{ borderRadius: 99, color: '#e2e8f0', borderColor: 'rgba(255,255,255,0.28)' }}
                >
                  {`View on ${offer.source.label} ↗`}
                </Button>
              </Box>
            </Box>
          )}

          {/* Fullscreen Overlays */}
          {fullscreen && !hudHidden && (
            <Box
              sx={{
                position: 'absolute',
                top: 16,
                left: 16,
                right: 16,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 1,
                pointerEvents: 'none',
              }}
            >
              <Box
                sx={{
                  pointerEvents: 'auto',
                  px: 2,
                  py: 1,
                  borderRadius: 99,
                  bgcolor: 'rgba(18, 20, 28, 0.78)',
                  backdropFilter: 'blur(12px)',
                  border: '1px solid rgba(255,255,255,0.16)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.25,
                  flexWrap: 'wrap',
                }}
              >
                <Typography
                  variant="subtitle1"
                  data-testid="sports-fullscreen-title"
                  sx={{ fontFamily: 'var(--font-display)', fontWeight: 800, lineHeight: 1 }}
                >
                  Section {activeSection.section}
                </Typography>
                <Typography variant="caption" sx={{ color: 'rgba(226,232,240,0.86)', fontFamily: 'var(--font-mono)' }}>
                  Row {activeSeat.row} · Seat {activeSeat.number} · {Math.round(activeSightline.score)}/100 · ${activeSection.price}
                </Typography>
                <SourcePill source={offer.source} showFreshness={false} />
              </Box>

              <Box sx={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 0.75 }}>
                {xrSupport.vr && (
                  <Button
                    size="small"
                    variant="contained"
                    sx={{ borderRadius: 99, minHeight: 36, bgcolor: '#e1062c', gap: 0.5 }}
                  >
                    <VrHeadsetIcon size={14} /> VR
                  </Button>
                )}
                {xrSupport.mr && (
                  <Button
                    size="small"
                    variant="outlined"
                    sx={{ borderRadius: 99, minHeight: 36, color: '#fff', borderColor: 'rgba(255,255,255,0.3)', gap: 0.5 }}
                  >
                    <MrPassthroughIcon size={14} /> MR
                  </Button>
                )}
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => setHudHidden(true)}
                  aria-label="Hide HUD"
                  sx={{ minWidth: 38, minHeight: 38, borderRadius: 99, color: '#fff', borderColor: 'rgba(255,255,255,0.3)', bgcolor: 'rgba(18,20,28,0.68)' }}
                >
                  <EyeOffIcon size={16} />
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  data-testid="sports-fullscreen-close"
                  onClick={() => {
                    setMinimapOpen(false);
                    setFullscreen(false);
                  }}
                  aria-label="Close fullscreen 3D view"
                  sx={{
                    minWidth: 40,
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    bgcolor: '#ffffff',
                    color: '#0f172a',
                    fontSize: 18,
                    fontWeight: 800,
                    '&:hover': { bgcolor: '#e2e8f0' },
                  }}
                >
                  ×
                </Button>
              </Box>
            </Box>
          )}

          {fullscreen && hudHidden && (
            <Button
              size="small"
              variant="outlined"
              onClick={() => setHudHidden(false)}
              sx={{
                position: 'absolute',
                top: 16,
                right: 16,
                borderRadius: 99,
                color: '#fff',
                borderColor: 'rgba(255,255,255,0.35)',
                bgcolor: 'rgba(18,20,28,0.75)',
                gap: 0.5,
              }}
            >
              <EyeIcon size={15} /> Show UI
            </Button>
          )}

          {fullscreen && !hudHidden && minimapOpen && (
            <Box
              data-testid="sports-minimap-drawer"
              sx={{
                position: 'absolute',
                left: '50%',
                bottom: 108,
                transform: 'translateX(-50%)',
                width: { xs: 'calc(100vw - 32px)', sm: 460 },
                p: 1.5,
                borderRadius: 3,
                bgcolor: 'rgba(18, 20, 28, 0.94)',
                backdropFilter: 'blur(16px)',
                border: '1px solid rgba(255,255,255,0.18)',
                boxShadow: '0 20px 50px rgba(0,0,0,0.55)',
              }}
            >
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                <Typography variant="caption" sx={{ fontWeight: 700, color: '#e2e8f0' }}>
                  Jump to any section
                </Typography>
                <Button size="small" onClick={() => setMinimapOpen(false)} sx={{ minHeight: 26, color: '#cbd5e1' }}>
                  Done
                </Button>
              </Box>
              <BowlSectionMap2D
                venueId={venueId}
                sections={sections}
                selectedSection={activeSection.section}
                onSelectSection={handleSelectSection}
                lightSurface={false}
                compact
              />
            </Box>
          )}

          {fullscreen && !hudHidden && (
            <Box
              data-testid="sports-thumb-switcher"
              sx={{
                position: 'absolute',
                bottom: 20,
                left: '50%',
                transform: 'translateX(-50%)',
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
              }}
            >
              <button
                type="button"
                data-testid="thumb-3d-view"
                onClick={() => setMinimapOpen(false)}
                aria-label="Active 3D View"
                aria-pressed={!minimapOpen}
                style={{
                  width: 112,
                  height: 66,
                  borderRadius: 14,
                  border: !minimapOpen ? '2.5px solid #8b5cf6' : '1.5px solid rgba(255,255,255,0.3)',
                  background: 'linear-gradient(135deg, #1b1730 0%, #312456 50%, #d4a36e 100%)',
                  color: '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  boxShadow: !minimapOpen ? '0 0 0 3px rgba(139,92,246,0.28)' : '0 8px 24px rgba(0,0,0,0.45)',
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.03em' }}>3D VIEW</span>
                <span style={{ fontSize: 10, opacity: 0.9, fontFamily: 'var(--font-mono)' }}>Sec {activeSection.section}</span>
              </button>

              <button
                type="button"
                data-testid="thumb-2d-minimap"
                onClick={() => setMinimapOpen((v) => !v)}
                aria-label="Toggle 2D section mini-map switcher"
                aria-pressed={minimapOpen}
                style={{
                  width: 112,
                  height: 66,
                  padding: 0,
                  overflow: 'hidden',
                  borderRadius: 14,
                  border: minimapOpen ? '2.5px solid #8b5cf6' : '1.5px solid rgba(255,255,255,0.38)',
                  background: '#f8fafc',
                  cursor: 'pointer',
                  boxShadow: minimapOpen ? '0 0 0 3px rgba(139,92,246,0.28)' : '0 8px 24px rgba(0,0,0,0.45)',
                }}
              >
                <BowlMiniMap2D
                  venueId={venueId}
                  sections={sections}
                  selectedSection={activeSection.section}
                  seat={activeSeat}
                />
              </button>
            </Box>
          )}
        </Box>
      )}
    </Paper>
  );
}
