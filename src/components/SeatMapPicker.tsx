import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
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
 * Simple 2D seat map first; the moment the user selects any open seat (or clicks "Best seats" / "Preview 3D"),
 * the full-width 3D / WebXR (PC VR, Meta VR) view opens and zooms straight into that seat's perspective.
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
  const [show3DStage, setShow3DStage] = useState(Boolean(zoomedSeatId));

  useEffect(() => {
    if (zoomedSeatId) setShow3DStage(true);
  }, [zoomedSeatId]);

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
      <Paper variant="outlined" sx={{ p: 2, mt: 1.5, borderRadius: 2 }}>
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
    ? `${selectedSeatIds.join(', ')} (${selectedSeatIds.length} ${selectedSeatIds.length === 1 ? 'seat' : 'seats'})`
    : 'Pick an open seat below to preview in 3D & VR';

  return (
    <Paper
      variant="outlined"
      data-testid="seat-map-picker"
      sx={{ mt: 2, p: { xs: 1.5, sm: 2.5 }, borderRadius: 3, bgcolor: 'background.default' }}
    >
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap', mb: 1.5 }}>
        <Box>
          <Typography variant="subtitle1" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
            {occurrence.venue.name} · {new Date(occurrence.startsAtLocal).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: 0.25 }}>
            <Typography variant="body2" color="text.secondary">
              {summary.openSeats} of {summary.totalSeats} open · {summary.blocksAvailable} {summary.blocksAvailable === 1 ? 'block' : 'blocks'} for {partySize}
            </Typography>
            <SourcePill source={offer.source} />
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {summary.bestBlock && (
            <Button
              variant="contained"
              size="small"
              onClick={() => {
                setShow3DStage(true);
                onPickBest();
              }}
            >
              Best {partySize} in 3D
            </Button>
          )}
          {!show3DStage && (
            <Button variant="outlined" size="small" onClick={() => setShow3DStage(true)}>
              Open 3D / VR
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

      {/* Full-width 3D & WebXR (PC VR / Meta VR) view revealed the moment a seat is selected */}
      {show3DStage && (
        <Box sx={{ mb: 2 }}>
          <Suspense
            fallback={
              <Box sx={{ height: 320, display: 'grid', placeItems: 'center', borderRadius: 3, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
                <Typography variant="body2" color="text.secondary">Loading 3D / WebXR auditorium…</Typography>
              </Box>
            }
          >
            <Cinema3DViewer
              grid={grid}
              venueName={occurrence.venue.name}
              showTitle={occurrence.title}
              selectedSeatIds={selectedSeatIds}
              zoomedSeatId={zoomedSeatId}
              onSelectSeat={onSelectSeat}
              onPickBest={onPickBest}
              onExitZoom={onExitZoom}
            />
          </Suspense>
        </Box>
      )}

      {/* Simple, crisp 2D interactive seat grid */}
      <Box>
        <Box
          sx={{
            textAlign: 'center',
            py: 0.6,
            mb: 1.25,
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

        <Box role="grid" aria-label="Interactive seat map" sx={{ overflowX: 'auto', pb: 0.75 }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.65, width: 'max-content', mx: 'auto', px: 0.5 }}>
            {rowsGrouped.map((rowCells) => (
              <Box key={rowCells[0].rowLabel} role="row" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Typography
                variant="caption"
                sx={{ width: 18, fontFamily: 'var(--font-mono)', color: 'text.secondary', textAlign: 'right', mr: 0.5, flexShrink: 0 }}
              >
                {rowCells[0].rowLabel}
              </Typography>
              {rowCells.map((cell) => {
                if (cell.state === 'aisle') {
                  return <Box key={cell.id} sx={{ width: 14, flexShrink: 0 }} aria-hidden="true" />;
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
                    onClick={() => {
                      setShow3DStage(true);
                      onSelectSeat(cell.id);
                    }}
                    sx={{
                      width: { xs: 28, sm: 26 },
                      height: { xs: 28, sm: 26 },
                      flexShrink: 0,
                      p: 0,
                      borderRadius: '4px',
                      border: '1px solid',
                      fontSize: 10.5,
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
        </Box>
      </Box>

      {/* Bottom selection bar + direct booking handoff */}
      <Box sx={{ mt: 1.5, pt: 1.5, borderTop: '1px solid', borderColor: 'divider', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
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
