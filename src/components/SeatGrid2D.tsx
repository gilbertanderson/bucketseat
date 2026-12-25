import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { Fragment, useMemo } from 'react';
import { isCabinTemplate } from '../../shared/scoring';
import type { SeatMapGrid } from '../data/sources';

interface Props {
  grid: SeatMapGrid;
  selectedSeatIds: string[];
  compareSeatIds?: string[];
  compact?: boolean;
  onSelectSeat: (seatId: string) => void;
}

/**
 * Reusable interactive 2D seat map grid supporting cinemas, concert halls, arenas,
 * aircraft cabins (zones, column letters, exit/wing cues), and train railcars (4-top tables, facing cues).
 */
export function SeatGrid2D({ grid, selectedSeatIds, compareSeatIds = [], compact = false, onSelectSeat }: Props) {
  const isCabin = isCabinTemplate(grid.venueTemplate);
  const meta = grid.transportMeta;

  const rowsGrouped = useMemo(() => {
    const map = new Map<number, typeof grid.cells>();
    for (const c of grid.cells) {
      const list = map.get(c.rowIndex) ?? [];
      list.push(c);
      map.set(c.rowIndex, list);
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([rowIndex, cells]) => ({
        rowIndex,
        cells: cells.sort((a, b) => a.colIndex - b.colIndex),
      }));
  }, [grid]);

  const zoneStartMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const z of meta?.cabinZones ?? []) m.set(z.startRow, z.label);
    return m;
  }, [meta?.cabinZones]);

  const exitSet = useMemo(() => new Set(meta?.exitRows ?? []), [meta?.exitRows]);
  const tableAfterSet = useMemo(() => {
    const s = new Set<number>();
    for (const [a] of meta?.tableRowPairs ?? []) s.add(a);
    return s;
  }, [meta?.tableRowPairs]);

  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const compareSet = useMemo(() => new Set(compareSeatIds), [compareSeatIds]);
  const cellSize = compact ? { xs: 22, sm: 22 } : { xs: 28, sm: 26 };

  return (
    <Box sx={{ minWidth: 0, maxWidth: '100%' }}>
      <Box className={`bs-seat-screen${compact ? ' bs-seat-screen-compact' : ''}`} role="img" aria-label={`${grid.screenLabel} or front`}>
        <span>{grid.screenLabel}</span>
      </Box>

      <Box role="grid" aria-label="Interactive seat map" sx={{ overflowX: 'auto', pb: 0.75 }}>
        <Box className={`bs-seat-rows${compact ? ' bs-seat-rows-compact' : ''}`} sx={{ display: 'flex', flexDirection: 'column', gap: compact ? 0.45 : 0.65, width: 'max-content', mx: 'auto', px: 0.25 }}>
          {/* Column letter headers for aircraft & train cabins */}
          {isCabin && meta?.columnLetters && (
            <Box className="bs-cabin-col-headers" aria-hidden="true" sx={{ display: 'flex', alignItems: 'center', gap: compact ? 0.35 : 0.5 }}>
              <Box sx={{ width: compact ? 18 : 22, flexShrink: 0 }} />
              {meta.columnLetters.map((letter, idx) =>
                !letter ? (
                  <Box key={`hdr-aisle-${idx}`} sx={{ width: compact ? 8 : 14, flexShrink: 0 }} />
                ) : (
                  <Box
                    key={`hdr-${idx}`}
                    sx={{
                      width: compact ? 'var(--bs-seat-cell, 22px)' : cellSize,
                      textAlign: 'center',
                      fontFamily: 'var(--font-mono)',
                      fontSize: compact ? 9.5 : 10.5,
                      color: 'text.secondary',
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    {letter}
                  </Box>
                ),
              )}
              {meta.exitRows && meta.exitRows.length > 0 && <Box sx={{ width: 28, flexShrink: 0 }} />}
            </Box>
          )}

          {rowsGrouped.map(({ rowIndex, cells: rowCells }) => {
            const zoneLabel = isCabin ? zoneStartMap.get(rowIndex) : undefined;
            const isWing = Boolean(
              isCabin && meta?.wingRowRange && rowIndex >= meta.wingRowRange[0] && rowIndex <= meta.wingRowRange[1],
            );
            const isExit = isCabin && exitSet.has(rowIndex);
            const hasTableAfter = isCabin && tableAfterSet.has(rowIndex);
            const rowLabel = rowCells[0]?.rowLabel ?? String(rowIndex + 1);

            return (
              <Fragment key={rowLabel}>
                {zoneLabel && (
                  <Box className="bs-cabin-zone-divider" aria-label={`Cabin section ${zoneLabel}`}>
                    <span>{zoneLabel}</span>
                  </Box>
                )}
                <Box
                  role="row"
                  className={isWing ? 'bs-cabin-wing-row' : undefined}
                  sx={{ display: 'flex', alignItems: 'center', gap: compact ? 0.35 : 0.5 }}
                >
                  <Typography
                    variant="caption"
                    sx={{
                      width: isCabin ? (compact ? 18 : 22) : compact ? 14 : 16,
                      fontFamily: 'var(--font-mono)',
                      color: 'text.secondary',
                      textAlign: 'right',
                      mr: compact ? 0.25 : 0.4,
                      flexShrink: 0,
                      fontSize: compact ? 10 : 11.5,
                    }}
                  >
                    {rowLabel}
                  </Typography>
                  {rowCells.map((cell) => {
                    if (cell.state === 'aisle') {
                      return <Box key={cell.id} sx={{ width: compact ? 8 : 14, flexShrink: 0 }} aria-hidden="true" />;
                    }
                    const isSel = selectedSet.has(cell.id);
                    const isComp = compareSet.has(cell.id);
                    const isOpen = cell.state === 'open';
                    const isWall = cell.windowAlignment === 'wall';
                    const displayToken = isCabin
                      ? cell.seatLabel
                        ? cell.seatLabel.replace(/^\d+/, '')
                        : String(cell.seatNumber ?? '')
                      : String(cell.seatNumber ?? '');
                    const ariaText = isCabin
                      ? `Seat ${cell.seatLabel ?? cell.id}, ${isOpen ? (isSel ? 'selected' : isComp ? 'pinned for compare' : 'open') : 'taken'}${isWall ? ', wall beside seat' : ''}${cell.facing === 'backward' ? ', rear-facing' : ''}`
                      : `Row ${cell.rowLabel} Seat ${cell.seatNumber}, ${isOpen ? (isSel ? 'selected' : isComp ? 'pinned for compare' : 'open') : 'taken'}`;

                    return (
                      <Box
                        key={cell.id}
                        component="button"
                        type="button"
                        disabled={!isOpen}
                        className={`bs-seat-cell${isSel ? ' bs-seat-cell-selected' : ''}${isComp ? ' bs-seat-cell-compared' : ''}${!isOpen ? ' bs-seat-cell-unavailable' : ''}${cell.kind === 'premium' ? ' bs-seat-cell-premium' : ''}${isWall ? ' bs-seat-cell-wall' : ''}`}
                        data-seat-id={cell.id}
                        aria-label={ariaText}
                        aria-pressed={isSel}
                        onClick={() => onSelectSeat(cell.id)}
                        sx={{
                          width: compact ? 'var(--bs-seat-cell, 22px)' : cellSize,
                          height: compact ? 'var(--bs-seat-cell, 22px)' : cellSize,
                          flexShrink: 0,
                          p: 0,
                          borderRadius: '5px',
                          border: '1.5px solid',
                          fontSize: compact ? 'var(--bs-seat-font, 9.5px)' : 10.5,
                          fontFamily: 'var(--font-mono)',
                          cursor: isOpen ? 'pointer' : 'not-allowed',
                          borderColor: isSel
                            ? 'primary.main'
                            : isComp
                              ? 'success.main'
                              : isOpen
                                ? isWall
                                  ? 'warning.main'
                                  : 'divider'
                                : 'transparent',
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
                          fontWeight: isSel || isComp ? 700 : 500,
                          boxShadow: isComp && !isSel ? '0 0 0 1px var(--color-success-main)' : 'none',
                          '&:focus-visible': {
                            outline: 'var(--focus-width) solid var(--color-primary-main)',
                            outlineOffset: '1px',
                          },
                        }}
                      >
                        {cell.facing === 'backward' && !compact ? `${displayToken}↓` : displayToken}
                      </Box>
                    );
                  })}
                  {isCabin && meta?.exitRows && meta.exitRows.length > 0 && (
                    <Box sx={{ width: 28, flexShrink: 0, pl: 0.25 }}>
                      {isExit && <span className="bs-cabin-exit-tag">EXIT</span>}
                    </Box>
                  )}
                </Box>
                {hasTableAfter && (
                  <Box className="bs-cabin-table-bar" aria-label="4-top table between rows">
                    <span>── TABLE ──</span>
                  </Box>
                )}
              </Fragment>
            );
          })}
        </Box>
      </Box>

      {/* Compact color + shape legend so availability never relies on color alone */}
      <Box
        sx={{
          display: 'flex',
          gap: 1.25,
          flexWrap: 'wrap',
          justifyContent: 'center',
          mt: 0.75,
          fontSize: 11,
          color: 'text.secondary',
        }}
      >
        <span>● Open</span>
        <span>{isCabin ? '◐ Extra legroom / Premium' : '◐ Premium'}</span>
        <span>■ Selected</span>
        {isCabin && <span>▯ Wall/pillar</span>}
        {compareSeatIds.length > 0 && <span>★ Pinned</span>}
        <span style={{ opacity: 0.65 }}>✕ Taken</span>
      </Box>
    </Box>
  );
}
