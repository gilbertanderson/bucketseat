import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import { lazy, Suspense, useEffect, useMemo } from 'react';
import { computeCabinMetrics, isCabinTemplate, scoreSeatCell } from '../../shared/scoring';
import type { AggregatedOccurrence, ProviderOffer } from '../data/sources';
import { ArrowLeftIcon } from './HorizonIcons';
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
 * - ~70% first-person 3D/VR/MR stage (cinema, arena, theater, aircraft cabin, or train railcar)
 * - ~30% docked 2D seat map for instant seat-hopping + read-only source provenance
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
  const isCabin = grid ? isCabinTemplate(grid.venueTemplate) : false;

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

  const activeCabin = useMemo(
    () => (grid && activeSeat && isCabin ? computeCabinMetrics(activeSeat, grid) : null),
    [grid, activeSeat, isCabin],
  );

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

      {/* ~30% Docked 2D Seat Map Panel */}
      <aside className="bs-studio-dock" aria-label="Docked 2D seat map for seat-hopping">
        <div className="bs-sheet-handle" aria-hidden="true" />

        <div className="bs-studio-dock-scroll">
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

          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.75, flexWrap: 'wrap', mb: 1.5 }}>
            <SourcePill source={offer.source} />
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
              {summary.bestBlock && (
                <Button size="small" variant="contained" onClick={onPickBest} sx={{ minHeight: 34, px: 1.25, borderRadius: 99 }}>
                  Best {partySize}
                </Button>
              )}
              {onOpenVenue3D && (occurrence.category === 'concert' || occurrence.category === 'live_theater') && (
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

          <SeatGrid2D
            grid={grid}
            selectedSeatIds={selectedSeatIds}
            compareSeatIds={compareSeatIds}
            compact
            onSelectSeat={onSelectSeat}
          />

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

        {/* Sticky footer: read-only seat preview + direct external source link */}
        <div className="bs-studio-dock-footer">
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              Seats {selectedSeatIds.join(', ')}
            </Typography>
            {activeCabin ? (
              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'var(--font-mono)' }}>
                {activeCabin.pitchInches}" pitch · {activeCabin.windowAlignment}
              </Typography>
            ) : activeScore ? (
              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'var(--font-mono)' }}>
                Sightline {activeScore.score}/100
              </Typography>
            ) : null}
          </Box>
          <div className="bs-studio-seat-source">
            <Typography variant="caption" color="text.secondary">Seat map source</Typography>
            <SourcePill source={offer.source} showFreshness={false} />
          </div>
          <div className="bs-preview-notice" data-testid="preview-only-notice">
            Live seat preview · Purchasing deferred to a future release.
          </div>
          <Button
            component="a"
            href={offer.bookingUrl}
            target="_blank"
            rel="noopener noreferrer"
            fullWidth
            variant="outlined"
            data-testid="view-source-link"
            sx={{ minHeight: 42, borderRadius: 99, fontWeight: 700 }}
          >
            {`View on ${offer.source.label} ↗`}
          </Button>
        </div>
      </aside>
    </div>
  );
}
