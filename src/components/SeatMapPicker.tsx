import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';
import { scoreSeatCell } from '../../shared/scoring';
import type { AggregatedOccurrence, ProviderOffer, SourceRef } from '../data/sources';
import { SourceButton } from './AvailabilityChip';
import { SeatGrid2D } from './SeatGrid2D';
import { SourcePill } from './SourcePill';

interface Props {
  occurrence: AggregatedOccurrence;
  offer: ProviderOffer;
  partySize: number;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  compareSeatIds?: string[];
  watching?: boolean;
  onSelectSeat: (seatId: string) => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onClose: () => void;
  onToggleWatchlist?: () => void;
}

/**
 * Simple, fast 2D seat picker shown inline in the Finder (zero 3D/WebGL loaded until you pick a seat).
 * Tapping any open seat (or "Best N in 3D") immediately launches the full-viewport 70/30 Split 3D Studio.
 */
export function SeatMapPicker({
  occurrence,
  offer,
  partySize,
  selectedSeatIds,
  zoomedSeatId,
  compareSeatIds = [],
  watching = false,
  onSelectSeat,
  onPickBest,
  onClose,
  onToggleWatchlist,
}: Props) {
  const grid = offer.seatMap;
  const summary = offer.seatSummary;

  const estimateSource: SourceRef = useMemo(
    () => ({
      providerId: 'bucketseat_estimate',
      label: 'Estimate',
      fullName: 'BucketSeat 3D View & Sightline Estimate',
      supplied: ['procedural 3D room view', 'seat sightline score', 'front-row check'],
      tier: 'derived',
      checkedAt: offer.checkedAt,
      fromCache: false,
      derivedFrom: [offer.source],
    }),
    [offer.checkedAt, offer.source],
  );

  const activeSeat = useMemo(() => {
    if (!grid) return null;
    const id = zoomedSeatId ?? selectedSeatIds[0];
    return id ? grid.cells.find((c) => c.id === id) ?? null : null;
  }, [grid, zoomedSeatId, selectedSeatIds]);

  const activeScore = useMemo(() => {
    if (!grid || !activeSeat) return null;
    return scoreSeatCell(activeSeat, grid.rows, grid.cols);
  }, [grid, activeSeat]);

  if (!grid || !summary) {
    return (
      <Paper variant="outlined" className="bs-glass-panel" sx={{ p: 2, mt: 1.5, borderRadius: 2.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="subtitle2">Seat-level map not published by this source</Typography>
            <SourcePill source={offer.source} />
          </Box>
          <SourceButton source={offer.source} action="Check seats on" />
        </Box>
      </Paper>
    );
  }

  const selectedLabel = selectedSeatIds.length
    ? `${selectedSeatIds.join(', ')} (${selectedSeatIds.length} ${selectedSeatIds.length === 1 ? 'seat' : 'seats'})`
    : 'Tap any open seat to launch its first-person 3D & VR/MR view';

  return (
    <Paper
      variant="outlined"
      className="bs-glass-panel"
      data-testid="seat-map-picker"
      sx={{ mt: 2, p: { xs: 1.5, sm: 2.25 }, borderRadius: 3, bgcolor: 'background.default', minWidth: 0, maxWidth: '100%', overflow: 'hidden' }}
    >
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.25, flexWrap: 'wrap', mb: 1.5 }}>
        <Box>
          <Typography variant="subtitle1" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
            {occurrence.venue.name} · {new Date(occurrence.startsAtLocal).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: 0.25 }}>
            <Typography variant="body2" color="text.secondary">
              {summary.openSeats} of {summary.totalSeats} open · {summary.blocksAvailable}{' '}
              {summary.blocksAvailable === 1 ? 'block' : 'blocks'} for {partySize}
            </Typography>
            <SourcePill source={offer.source} />
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center' }}>
          {summary.bestBlock && (
            <Button variant="contained" size="small" onClick={onPickBest} data-testid="pick-best-3d">
              Best {partySize} in 3D
            </Button>
          )}
          {onToggleWatchlist && (
            <Button size="small" variant="outlined" onClick={onToggleWatchlist} aria-pressed={watching} sx={{ borderColor: 'divider' }}>
              {watching ? 'Watching ★' : 'Watch'}
            </Button>
          )}
          <Button variant="text" size="small" onClick={onClose}>
            Close
          </Button>
        </Box>
      </Box>

      {summary.onlyPoorSeatsLeft && (
        <Alert severity="warning" sx={{ mb: 1.5 }}>
          Open seats remain, but only in the front row or isolated singles for a party of {partySize}.
        </Alert>
      )}

      {/* Simple 2D interactive seat grid — zero 3D loaded until a seat is selected */}
      <SeatGrid2D
        grid={grid}
        selectedSeatIds={selectedSeatIds}
        compareSeatIds={compareSeatIds}
        onSelectSeat={onSelectSeat}
      />

      {/* Bottom selection summary + direct booking handoff */}
      <Box sx={{ mt: 1.5, pt: 1.25, borderTop: '1px solid', borderColor: 'divider', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {selectedLabel}
          </Typography>
          {activeScore && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', mt: 0.25 }}>
              <Typography variant="caption" color="text.secondary">
                Sightline {activeScore.score}/100 · {activeScore.reason}
              </Typography>
              <SourcePill source={estimateSource} showFreshness={false} />
            </Box>
          )}
        </Box>
        <SourceButton
          source={offer.source}
          action={selectedSeatIds.length ? `Book ${selectedSeatIds.join(', ')} on` : 'Book seats on'}
        />
      </Box>
    </Paper>
  );
}
