import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { scoreSeatCell } from '../../shared/scoring';
import type { AggregatedOccurrence, ProviderOffer } from '../data/sources';
import { ArrowLeftIcon } from './HorizonIcons';
import { SeatSelectionTimer } from './SeatSelectionTimer';
import { SeatGrid2D } from './SeatGrid2D';
import { SourcePill } from './SourcePill';

const Cinema3DViewer = lazy(() => import('../scene/Cinema3DViewer'));

interface Props {
  occurrence: AggregatedOccurrence;
  offer: ProviderOffer;
  partySize: number;
  selectedSeatIds: string[];
  zoomedSeatId: string;
  compareSeatIds: string[];
  hudHidden: boolean;
  onSelectSeat: (seatId: string) => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onCloseStudio: () => void;
  onToggleCompare: (seatId: string) => void;
  onToggleHudHidden: () => void;
  onOpenVenue3D?: () => void;
}

/**
 * Full-viewport 70/30 Split-Screen 3D & WebXR Studio:
 * - ~70% first-person 3D/VR/MR stage (with Cupertino / One UI translucent HUD, Enter VR, Enter MR, Compare 3 seats)
 * - ~30% docked 2D seat map (right panel on desktop, thumb-first rounded bottom sheet on mobile) for instant seat-hopping
 */
export function SplitSeatStudio({
  occurrence,
  offer,
  partySize,
  selectedSeatIds,
  zoomedSeatId,
  compareSeatIds,
  hudHidden,
  onSelectSeat,
  onPickBest,
  onExitZoom,
  onCloseStudio,
  onToggleCompare,
  onToggleHudHidden,
  onOpenVenue3D,
}: Props) {
  const grid = offer.seatMap;
  const summary = offer.seatSummary;

  // Lock page background scroll while Split 3D Studio is open + bind Esc / H / [ / ] shortcuts.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onExitZoom();
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        onToggleHudHidden();
      } else if ((e.key === '[' || e.key === ']') && compareSeatIds.length >= 2) {
        e.preventDefault();
        const currIdx = compareSeatIds.indexOf(zoomedSeatId);
        const step = e.key === ']' ? 1 : -1;
        const nextIdx = currIdx < 0 ? 0 : (currIdx + step + compareSeatIds.length) % compareSeatIds.length;
        onSelectSeat(compareSeatIds[nextIdx]);
      }
    };
    addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      removeEventListener('keydown', onKey);
    };
  }, [onExitZoom, onToggleHudHidden, onSelectSeat, compareSeatIds, zoomedSeatId]);

  const activeSeat = useMemo(() => {
    if (!grid) return null;
    return grid.cells.find((c) => c.id === zoomedSeatId) ?? null;
  }, [grid, zoomedSeatId]);

  const activeScore = useMemo(
    () => (grid && activeSeat ? scoreSeatCell(activeSeat, grid.rows, grid.cols) : null),
    [grid, activeSeat],
  );

  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handoffLoading, setHandoffLoading] = useState(false);
  const [handoffResult, setHandoffResult] = useState<{
    url: string;
    isFallback: boolean;
    message: string;
  } | null>(null);

  const openBookingHandoff = async () => {
    setHandoffOpen(true);
    setHandoffLoading(true);
    const startTime = occurrence.startsAtLocal.split('T')[1]?.slice(0, 5) || '';
    try {
      const apiBase = (import.meta.env.VITE_API_BASE as string | undefined) ?? (import.meta.env.DEV ? '' : '');
      const res = await fetch(`${apiBase}/api/checkout-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cinemaId: occurrence.venue.id,
          cinemaName: occurrence.venue.name,
          filmId: occurrence.id,
          filmTitle: occurrence.title,
          date: occurrence.dateKey,
          time: startTime,
          seats: selectedSeatIds,
          bookingUrl: offer.bookingUrl,
          postalCode: occurrence.venue.postalCode,
        }),
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { url: string; isFallback: boolean; message: string };
      setHandoffResult(data);
    } catch {
      setHandoffResult({
        url: offer.bookingUrl,
        isFallback: offer.source.transport === 'demo',
        message:
          offer.source.transport === 'demo'
            ? 'Sample checkout handoff (no live API key configured). Opens the theater booking page.'
            : `Proceed to ${offer.source.fullName} to complete seat reservation.`,
      });
    } finally {
      setHandoffLoading(false);
    }
  };

  if (!grid || !summary) return null;

  const timeLabel = new Date(occurrence.startsAtLocal).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div
      className="bs-studio-backdrop"
      data-testid="split-3d-studio"
      role="dialog"
      aria-modal="true"
      aria-label={`3D first-person seat studio for ${occurrence.title} at ${occurrence.venue.name}`}
    >
      {/* ~70% First-person 3D / WebXR VR & Mixed Reality Stage */}
      <div className="bs-studio-stage">
        <Button
          variant="outlined"
          size="small"
          onClick={onCloseStudio}
          aria-label="Back to search"
          data-testid="studio-exit-btn"
          className="bs-studio-exit"
        >
          <ArrowLeftIcon size={14} />
          Back to search
        </Button>
        <Suspense
          fallback={
            <Box sx={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', color: '#eef2fa' }}>
              <Typography variant="body2">Loading 3D / WebXR studio…</Typography>
            </Box>
          }
        >
          <Cinema3DViewer
            grid={grid}
            venueName={occurrence.venue.name}
            showTitle={occurrence.title}
            formatTags={occurrence.formatTags}
            selectedSeatIds={selectedSeatIds}
            zoomedSeatId={zoomedSeatId}
            compareSeatIds={compareSeatIds}
            hudHidden={hudHidden}
            mode="studio"
            onSelectSeat={onSelectSeat}
            onPickBest={onPickBest}
            onExitZoom={onExitZoom}
            onToggleCompare={onToggleCompare}
            onToggleHudHidden={onToggleHudHidden}
          />
        </Suspense>
      </div>

      {/* ~30% Docked 2D Seat Map Panel (Right on Desktop, Frosted Bottom Sheet on Mobile) */}
      <aside className="bs-studio-dock" aria-label="Docked 2D seat map for seat-hopping">
        <div className="bs-sheet-handle" aria-hidden="true" />

        <div className="bs-studio-dock-scroll">
          {/* Header & Back to 2D Finder */}
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, mb: 1.25 }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="subtitle1"
                sx={{ fontFamily: 'var(--font-display)', fontWeight: 700, lineHeight: 1.2 }}
                noWrap
              >
                {occurrence.title}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                {occurrence.venue.name} · {timeLabel}
              </Typography>
            </Box>
            <Button
              size="small"
              variant="outlined"
              onClick={onCloseStudio}
              data-testid="studio-back-btn"
              aria-label="Back to search"
              sx={{ flexShrink: 0, minHeight: 36, px: 1.25, gap: 0.5, borderColor: 'divider', borderRadius: 99 }}
            >
              <ArrowLeftIcon size={14} />
              Back to search
            </Button>
          </Box>

          {/* Source & quick actions */}
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.75, flexWrap: 'wrap', mb: 1.5 }}>
            <SourcePill source={offer.source} />
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
              {summary.bestBlock && (
                <Button size="small" variant="contained" onClick={onPickBest} sx={{ minHeight: 34, px: 1.25, borderRadius: 99 }}>
                  Best {partySize}
                </Button>
              )}
              {onOpenVenue3D && occurrence.category !== 'movie' && (
                <Button
                  size="small"
                  variant="outlined"
                  onClick={onOpenVenue3D}
                  sx={{ minHeight: 34, px: 1.25, borderColor: 'divider', borderRadius: 99 }}
                >
                  Full 3D Hall
                </Button>
              )}
              <Button
                size="small"
                variant="outlined"
                onClick={onExitZoom}
                sx={{ minHeight: 34, px: 1.25, borderColor: 'divider', borderRadius: 99 }}
              >
                2D Map
              </Button>
            </Box>
          </Box>

          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
            Tap any open seat below to glide straight to its view · {summary.openSeats} open
          </Typography>

          {/* Interactive docked 2D seat map */}
          <SeatGrid2D
            grid={grid}
            selectedSeatIds={selectedSeatIds}
            compareSeatIds={compareSeatIds}
            compact
            onSelectSeat={onSelectSeat}
          />

          {/* Pinned Compare Seats quick-switcher inside the dock */}
          {compareSeatIds.length > 0 && (
            <Box sx={{ mt: 1.5, pt: 1.25, borderTop: '1px solid', borderColor: 'divider' }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75, fontWeight: 600 }}>
                Comparing pinned seats ({compareSeatIds.length}/3){compareSeatIds.length >= 2 ? ' · [ / ] to flip' : ''}
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.65, flexWrap: 'wrap' }}>
                {compareSeatIds.map((id, idx) => (
                  <Chip
                    key={id}
                    size="small"
                    clickable
                    color={id === zoomedSeatId ? 'primary' : 'default'}
                    variant={id === zoomedSeatId ? 'filled' : 'outlined'}
                    label={`${String.fromCharCode(65 + idx)}: ${id}`}
                    onClick={() => onSelectSeat(id)}
                    onDelete={() => onToggleCompare(id)}
                  />
                ))}
              </Box>
            </Box>
          )}
        </div>

        {/* Sticky footer: active selection + destination-named checkout handoff */}
        <div className="bs-studio-dock-footer">
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              Seats {selectedSeatIds.join(', ')}
            </Typography>
            {activeScore && (
              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'var(--font-mono)' }}>
                Sightline {activeScore.score}/100
              </Typography>
            )}
          </Box>
          <div className="bs-studio-seat-source">
            <Typography variant="caption" color="text.secondary">Seat map source</Typography>
            <SourcePill source={offer.source} showFreshness={false} />
          </div>
          <SeatSelectionTimer />
          <Button
            fullWidth
            variant="contained"
            onClick={openBookingHandoff}
            data-testid="booking-handoff-btn"
            sx={{ minHeight: 42, borderRadius: 99, fontWeight: 700 }}
          >
            Book {selectedSeatIds.join(', ')} · {offer.source.label}
          </Button>
        </div>
      </aside>

      <Dialog
        open={handoffOpen}
        onClose={() => setHandoffOpen(false)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="booking-handoff-title"
      >
        <DialogTitle id="booking-handoff-title" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
          Ticketing Handoff
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            {occurrence.title}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            {occurrence.venue.name} · {timeLabel}
          </Typography>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
            <Typography variant="body2">
              <strong>Seats:</strong> {selectedSeatIds.join(', ')}
            </Typography>
            {activeScore && (
              <Chip size="small" label={`Sightline ${activeScore.score}/100`} color="primary" variant="outlined" />
            )}
          </Box>
          {handoffLoading ? (
            <Typography variant="body2" color="text.secondary">
              Generating verified checkout link…
            </Typography>
          ) : handoffResult ? (
            <Alert severity={handoffResult.isFallback ? 'info' : 'success'} sx={{ mt: 1 }}>
              {handoffResult.message}
            </Alert>
          ) : null}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setHandoffOpen(false)} color="inherit">
            Cancel
          </Button>
          <Button
            component="a"
            href={handoffResult?.url || offer.bookingUrl}
            target="_blank"
            rel="noopener noreferrer"
            variant="contained"
            disabled={handoffLoading}
            data-testid="proceed-checkout-link"
          >
            Proceed to Checkout
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
