import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';
import { computeCabinMetrics, isCabinTemplate, scoreSeatCell } from '../../shared/scoring';
import type { AggregatedOccurrence, ProviderOffer, SourceRef } from '../data/sources';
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
 * 2D seat preview picker aligned with read-only public live data inspection.
 * Picking any open seat opens the persistent 70/30 Split 3D & WebXR studio.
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
  const isCabin = grid ? isCabinTemplate(grid.venueTemplate) : false;

  const estimateSource: SourceRef = useMemo(
    () => ({
      providerId: 'bucketseat_estimate',
      label: 'Estimate',
      fullName: isCabin ? 'BucketSeat 3D Cabin & Ergonomics Estimate' : 'BucketSeat 3D View & Sightline Estimate',
      supplied: isCabin
        ? ['procedural 3D cabin cutaway', '6\'4" knee-clearance check', 'window alignment estimate']
        : ['procedural 3D room view', 'seat sightline score', 'front-row check'],
      tier: 'derived',
      checkedAt: offer.checkedAt,
      fromCache: false,
      derivedFrom: [offer.source],
    }),
    [offer.checkedAt, offer.source, isCabin],
  );

  const activeSeat = useMemo(() => {
    if (!grid) return null;
    const id = zoomedSeatId ?? selectedSeatIds[0];
    return id ? grid.cells.find((cell) => cell.id === id) ?? null : null;
  }, [grid, zoomedSeatId, selectedSeatIds]);

  const activeScore = useMemo(
    () => (grid && activeSeat ? scoreSeatCell(activeSeat, grid.rows, grid.cols) : null),
    [grid, activeSeat],
  );

  const activeCabin = useMemo(
    () => (grid && activeSeat && isCabin ? computeCabinMetrics(activeSeat, grid) : null),
    [grid, activeSeat, isCabin],
  );

  if (!grid || !summary) {
    return (
      <Paper variant="outlined" className="bs-glass-panel" sx={{ p: 2, mt: 1.5, borderRadius: 2.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="subtitle2">Seat-level map not published by this source</Typography>
            <SourcePill source={offer.source} />
          </Box>
          <Button component="a" href={offer.bookingUrl} target="_blank" rel="noopener noreferrer" variant="outlined">
            View on {offer.source.label}
          </Button>
        </Box>
      </Paper>
    );
  }

  const start = new Date(occurrence.startsAtLocal);
  const dateLabel = start.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const timeLabel = start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const selectedCells = grid.cells.filter((cell) => selectedSeatIds.includes(cell.id));
  const hasEstimate =
    selectedCells.length > 0 &&
    (offer.minPrice != null || selectedCells.every((cell) => cell.price != null));
  const estimatedTotal = hasEstimate
    ? selectedCells.reduce((total, cell) => total + (cell.price ?? offer.minPrice ?? 0), 0)
    : null;

  return (
    <Paper
      variant="outlined"
      className="bs-glass-panel bs-ticket-picker"
      data-testid="seat-map-picker"
      sx={{ mt: 2, borderRadius: 3, minWidth: 0, maxWidth: '100%', overflow: 'hidden' }}
    >
      <div className="bs-ticket-header">
        <div className="bs-ticket-event">
          <div className="bs-ticket-event-mark" aria-hidden="true">
            {occurrence.category === 'flight' ? '✈' : occurrence.category === 'train' ? '🚆' : occurrence.category === 'movie' ? '▶' : '✦'}
          </div>
          <div className="bs-ticket-event-copy">
            <Typography component="h2" variant="h6" className="bs-ticket-title">
              {occurrence.title}
            </Typography>
            <div className="bs-ticket-event-meta">
              <span>{occurrence.venue.name}</span>
              {occurrence.formatTags.length > 0 && <span>{occurrence.formatTags.join(' · ')}</span>}
              <SourcePill source={offer.source} />
            </div>
          </div>
          <Button
            variant="text"
            size="small"
            onClick={onClose}
            aria-label="Close seat picker"
            className="bs-ticket-close"
          >
            Close
          </Button>
        </div>
        <div className="bs-ticket-showtime-row">
          <div>
            <span className="bs-ticket-eyebrow">Preview seats</span>
            <span className="bs-ticket-seat-count">
              {selectedSeatIds.length ? `${selectedSeatIds.length} selected` : `${partySize} ${partySize === 1 ? 'seat' : 'seats'}`}
            </span>
          </div>
          <div className="bs-ticket-showtime" aria-label={`${dateLabel} at ${timeLabel}`}>
            <span className="bs-ticket-eyebrow">{dateLabel}</span>
            <strong>{timeLabel}</strong>
          </div>
        </div>
      </div>

      <div className="bs-ticket-layout">
        <section className="bs-ticket-map-panel" aria-label="Choose your seats">
          <div className="bs-ticket-map-heading">
            <div>
              <Typography component="h3" variant="subtitle1" className="bs-ticket-section-title">Choose your seats</Typography>
              <Typography variant="body2" className="bs-ticket-muted">
                {summary.openSeats} of {summary.totalSeats} open · {summary.blocksAvailable}{' '}
                {summary.blocksAvailable === 1 ? 'group' : 'groups'} for {partySize}
              </Typography>
            </div>
            <div className="bs-ticket-map-actions">
              {summary.bestBlock && (
                <Button variant="outlined" size="small" onClick={onPickBest} data-testid="pick-best-3d">
                  Best {partySize}
                </Button>
              )}
              {onToggleWatchlist && (
                <Button size="small" variant="text" onClick={onToggleWatchlist} aria-pressed={watching}>
                  {watching ? 'Watching ★' : 'Watch'}
                </Button>
              )}
            </div>
          </div>

          {summary.openSeats === 0 && (
            <Alert severity="info" sx={{ mb: 1.5 }} data-testid="no-available-seats">
              No seats are currently available.
            </Alert>
          )}
          {summary.onlyPoorSeatsLeft && (
            <Alert severity="warning" sx={{ mb: 1.5 }}>
              Open seats remain, but only in limited-view positions or isolated singles for a party of {partySize}.
            </Alert>
          )}

          <div className="bs-ticket-map-well">
            <SeatGrid2D
              grid={grid}
              selectedSeatIds={selectedSeatIds}
              compareSeatIds={compareSeatIds}
              onSelectSeat={onSelectSeat}
            />
          </div>
          <div className="bs-ticket-map-footer">
            {activeScore && (
              <div className="bs-ticket-sightline">
                {activeCabin
                  ? `${activeCabin.pitchInches}" pitch · ${activeCabin.windowAlignment} · ${activeCabin.facing} · `
                  : ''}
                {isCabin ? 'Seat score ' : 'Sightline '}
                <strong>{activeScore.score}/100</strong> · {activeScore.reason}
                <SourcePill source={estimateSource} showFreshness={false} />
              </div>
            )}
          </div>
        </section>

        <aside className="bs-ticket-summary" aria-label="Seat preview summary">
          <div>
            <span className="bs-ticket-eyebrow">Your preview</span>
            <Typography component="h3" variant="h6" className="bs-ticket-section-title">
              {isCabin ? 'Cabin Seat' : 'Seat Preview'}
            </Typography>
            <p className="bs-ticket-selected">
              {selectedSeatIds.length ? selectedSeatIds.join(' · ') : 'Choose seats from the map'}
            </p>
            <p className="bs-ticket-party">
              {selectedSeatIds.length
                ? `${selectedSeatIds.length} of ${partySize} requested ${partySize === 1 ? 'seat' : 'seats'} selected`
                : `Looking for ${partySize} ${partySize === 1 ? 'seat' : 'seats'} together`}
            </p>
            <div className="bs-ticket-source">
              <span className="bs-ticket-eyebrow">Seat map source</span>
              <SourcePill source={offer.source} showFreshness={false} />
            </div>
          </div>

          <div className="bs-ticket-total">
            <span>Listed fare / price</span>
            <strong>{estimatedTotal == null ? '—' : `$${estimatedTotal.toFixed(2)}`}</strong>
            {estimatedTotal != null && (
              <small>
                {offer.priceBasis === 'all_in' ? 'Provider-listed estimate' : 'Reference price only'}
              </small>
            )}
          </div>

          <div className="bs-preview-notice" data-testid="preview-only-notice">
            Live seat preview · Purchasing deferred to a future release.
          </div>
          <Button
            component="a"
            href={offer.bookingUrl}
            target="_blank"
            rel="noopener noreferrer"
            variant="contained"
            disabled={selectedSeatIds.length === 0}
            className="bs-ticket-continue"
            data-testid="continue-to-provider"
          >
            View on {offer.source.label}
          </Button>
          <p className="bs-ticket-provider-note">
            Read-only live seat inspection. Purchasing is planned for a future iteration.
          </p>
        </aside>
      </div>
    </Paper>
  );
}
