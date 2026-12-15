import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { lazy, Suspense, useEffect, useMemo } from 'react';
import { scoreSeatCell } from '../../shared/scoring';
import type { AggregatedOccurrence, ProviderOffer, SourceRef } from '../data/sources';
import { SourceButton } from './AvailabilityChip';
import { SourcePill } from './SourcePill';

const Cinema3DViewer = lazy(() => import('../scene/Cinema3DViewer'));

interface Props {
  occurrence: AggregatedOccurrence;
  offer: ProviderOffer;
  partySize: number;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  onSelectSeat: (seatId: string) => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onClose: () => void;
}

/**
 * Interactive 2D seat map + lazy-loaded first-person 3D perspective.
 * Clicking any open seat selects a contiguous block for `partySize` and zooms straight into that seat's 3D view.
 */
export function SeatMapPicker({
  occurrence,
  offer,
  partySize,
  selectedSeatIds,
  zoomedSeatId,
  onSelectSeat,
  onPickBest,
  onExitZoom,
  onClose,
}: Props) {
  const grid = offer.seatMap;
  const summary = offer.seatSummary;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && zoomedSeatId) onExitZoom();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [zoomedSeatId, onExitZoom]);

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
      <Paper variant="outlined" sx={{ p: 2, mt: 1.5, borderRadius: 3 }}>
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

  const rowsGrouped = useMemo(() => {
    const map = new Map<number, typeof grid.cells>();
    for (const c of grid.cells) {
      const list = map.get(c.rowIndex) ?? [];
      list.push(c);
      map.set(c.rowIndex, list);
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, cells]) => cells.sort((a, b) => a.colIndex - b.colIndex));
  }, [grid]);

  const selectedSet = new Set(selectedSeatIds);
  const selectedLabel = selectedSeatIds.length
    ? `${selectedSeatIds.join(', ')} (${selectedSeatIds.length} seat${selectedSeatIds.length > 1 ? 's' : ''})`
    : 'None picked yet';

  return (
    <Paper
      variant="outlined"
      data-testid="seat-map-picker"
      sx={{ mt: 2, p: { xs: 1.5, sm: 2.5 }, borderRadius: 3, bgcolor: 'background.default' }}
    >
      {/* Header + dual provenance pills */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
        <Box>
          <Typography variant="subtitle1" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
            {occurrence.venue.name} · {new Date(occurrence.startsAtLocal).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              {summary.openSeats} of {summary.totalSeats} seats open · {summary.blocksAvailable} block{summary.blocksAvailable === 1 ? '' : 's'} for {partySize}
            </Typography>
            <SourcePill source={offer.source} />
            <SourcePill source={estimateSource} showFreshness={false} />
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          {summary.bestBlock && (
            <Button variant="outlined" size="small" onClick={onPickBest}>
              Best {partySize} together
            </Button>
          )}
          <Button variant="text" size="small" onClick={onClose}>
            Close
          </Button>
        </Box>
      </Box>

      {summary.onlyPoorSeatsLeft && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Open seats remain, but only in the front row or isolated singles for a party of {partySize}.
        </Alert>
      )}

      {/* Side-by-side 2D Interactive Seat Map + First-Person 3D Perspective */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1.15fr' }, gap: 2.5, alignItems: 'start' }}>
        {/* 2D Seat Picker */}
        <Box>
          <Box
            sx={{
              textAlign: 'center',
              py: 0.75,
              mb: 1.5,
              borderRadius: 1,
              border: '1px solid',
              borderColor: 'divider',
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              letterSpacing: '0.14em',
              color: 'text.secondary',
            }}
          >
            ── {grid.screenLabel} ──
          </Box>

          <Box role="grid" aria-label="Interactive seat map" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, overflowX: 'auto', pb: 1 }}>
            {rowsGrouped.map((rowCells) => (
              <Box key={rowCells[0].rowLabel} role="row" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, justifyContent: 'center' }}>
                <Typography
                  variant="caption"
                  sx={{ width: 18, fontFamily: 'var(--font-mono)', color: 'text.secondary', textAlign: 'right', mr: 0.5 }}
                >
                  {rowCells[0].rowLabel}
                </Typography>
                {rowCells.map((cell) => {
                  if (cell.state === 'aisle') {
                    return <Box key={cell.id} sx={{ width: 14 }} aria-hidden="true" />;
                  }
                  const isSel = selectedSet.has(cell.id);
                  const isOpen = cell.state === 'open';
                  return (
                    <Box
                      key={cell.id}
                      component="button"
                      type="button"
                      disabled={!isOpen}
                      data-seat-id={cell.id}
                      aria-label={`Row ${cell.rowLabel} Seat ${cell.seatNumber}, ${isOpen ? (isSel ? 'selected' : 'open') : 'taken'}`}
                      aria-pressed={isSel}
                      onClick={() => onSelectSeat(cell.id)}
                      sx={{
                        width: 26,
                        height: 26,
                        p: 0,
                        borderRadius: '4px',
                        border: '1px solid',
                        fontSize: 10,
                        fontFamily: 'var(--font-mono)',
                        cursor: isOpen ? 'pointer' : 'not-allowed',
                        borderColor: isSel ? 'primary.main' : isOpen ? 'divider' : 'transparent',
                        bgcolor: isSel
                          ? 'primary.main'
                          : !isOpen
                            ? 'action.disabledBackground'
                            : cell.kind === 'premium'
                              ? 'var(--availability-limited-bg)'
                              : 'var(--availability-plenty-bg)',
                        color: isSel
                          ? 'primary.contrastText'
                          : !isOpen
                            ? 'text.disabled'
                            : cell.kind === 'premium'
                              ? 'var(--availability-limited-ink)'
                              : 'var(--availability-plenty-ink)',
                        fontWeight: isSel ? 700 : 500,
                        '&:focus-visible': {
                          outline: 'var(--focus-width) solid var(--color-primary-main)',
                          outlineOffset: '1px',
                        },
                      }}
                    >
                      {cell.seatNumber}
                    </Box>
                  );
                })}
              </Box>
            ))}
          </Box>

          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mt: 1, fontSize: 12, color: 'text.secondary' }}>
            <span>Click any open seat to zoom into its 3D view</span>
          </Box>
        </Box>

        {/* First-person 3D perspective */}
        <Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, gap: 1, flexWrap: 'wrap' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Chip
                size="small"
                color={zoomedSeatId ? 'primary' : 'default'}
                label={zoomedSeatId ? `First-person view · Seat ${zoomedSeatId}` : '3D Auditorium overview'}
              />
              {zoomedSeatId && (
                <Button size="small" variant="outlined" onClick={onExitZoom} sx={{ minHeight: 32 }}>
                  Back to overview (Esc)
                </Button>
              )}
            </Box>
          </Box>

          <Suspense
            fallback={
              <Box sx={{ height: 320, display: 'grid', placeItems: 'center', borderRadius: 3, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
                <Typography variant="body2" color="text.secondary">Loading 3D auditorium…</Typography>
              </Box>
            }
          >
            <Cinema3DViewer
              grid={grid}
              selectedSeatIds={selectedSeatIds}
              zoomedSeatId={zoomedSeatId}
              onSelectSeat={onSelectSeat}
            />
          </Suspense>

          {/* Selection summary + booking handoff */}
          <Box sx={{ mt: 1.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Selected: {selectedLabel}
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
        </Box>
      </Box>
    </Paper>
  );
}
