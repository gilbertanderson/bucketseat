import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Collapse from '@mui/material/Collapse';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { PRICE_BASIS_LABEL, type AggregatedOccurrence, type ProviderOffer } from '../data/sources';
import { AvailabilityChip, SourceButton } from './AvailabilityChip';
import { SeatMapPicker } from './SeatMapPicker';
import { SourcePill } from './SourcePill';

interface Props {
  title: string;
  subtitle?: string;
  rating?: string;
  runtimeMinutes?: number;
  occurrences: AggregatedOccurrence[];
  partySize: number;
  activeOccurrenceId: string | null;
  activeOfferId: string | null;
  selectedSeatIds: string[];
  zoomedSeatId: string | null;
  watchlistIds: string[];
  onOpenOccurrence: (occId: string, offerId?: string) => void;
  onCloseOccurrence: () => void;
  onSelectSeat: (seatId: string) => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onToggleWatchlist: (occId: string) => void;
  /** Opens the full-screen 3D venue for a concert or show. */
  onOpenVenue3D: (occ: AggregatedOccurrence) => void;
}

function formatTime(isoLocal: string): string {
  return new Date(isoLocal).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function formatDateShort(isoLocal: string): string {
  return new Date(isoLocal).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function describeOffer(offer: ProviderOffer): string {
  if (offer.seatSummary) {
    if (offer.seatSummary.openSeats === 0) return 'Sold out';
    if (offer.seatSummary.onlyPoorSeatsLeft) return `${offer.seatSummary.openSeats} open · front row / singles`;
    return `${offer.seatSummary.openSeats} open · ${offer.seatSummary.blocksAvailable} blocks`;
  }
  if (offer.listingCount != null) {
    const price = offer.minPrice != null ? ` · from $${offer.minPrice} ${offer.priceBasis === 'all_in' ? 'all-in' : ''}` : '';
    return `${offer.listingCount} listings${price}`.trim();
  }
  if (offer.minPrice != null) {
    return `On sale · $${offer.minPrice}${offer.maxPrice ? `–$${offer.maxPrice}` : ''} + fees`;
  }
  return 'Schedule only';
}

/**
 * Grouped Google Flights-style result card (one per movie or concert/show).
 * Every count, price, and metadata line carries its SourcePill.
 */
export function OccurrenceCard({
  title,
  subtitle,
  rating,
  runtimeMinutes,
  occurrences,
  partySize,
  activeOccurrenceId,
  activeOfferId,
  selectedSeatIds,
  zoomedSeatId,
  watchlistIds,
  onOpenOccurrence,
  onCloseOccurrence,
  onSelectSeat,
  onPickBest,
  onExitZoom,
  onToggleWatchlist,
  onOpenVenue3D,
}: Props) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const [compareOpenId, setCompareOpenId] = useState<string | null>(null);
  const first = occurrences[0];
  const isMovie = first.category === 'movie';

  // Group occurrences by venue for clean scanning.
  const byVenue = new Map<string, AggregatedOccurrence[]>();
  for (const o of occurrences) {
    const list = byVenue.get(o.venue.id) ?? [];
    list.push(o);
    byVenue.set(o.venue.id, list);
  }

  const lowestOffer = occurrences
    .flatMap((o) => o.offers)
    .filter((off) => off.minPrice != null)
    .sort((a, b) => (a.minPrice ?? 9999) - (b.minPrice ?? 9999))[0];

  const activeOcc = occurrences.find((o) => o.id === activeOccurrenceId) ?? null;
  const activeOffer = activeOcc
    ? activeOcc.offers.find((o) => o.providerId === activeOfferId) ?? activeOcc.offers[0]
    : null;

  return (
    <Card variant="outlined" sx={{ mb: 2 }}>
      <CardContent sx={{ p: { xs: 2, sm: 2.5 } }}>
        {/* Card header */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, flexWrap: 'wrap' }}>
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="h6" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700, lineHeight: 1.2 }}>
                {title}
              </Typography>
              {rating && <Chip size="small" variant="outlined" label={rating} />}
              {runtimeMinutes && (
                <Typography variant="caption" color="text.secondary">
                  {Math.floor(runtimeMinutes / 60)}h {runtimeMinutes % 60}m
                </Typography>
              )}
              <SourcePill source={first.metadataSource} showFreshness={false} />
            </Box>
            {subtitle && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {subtitle}
              </Typography>
            )}
          </Box>

          {lowestOffer && lowestOffer.minPrice != null && (
            <Box sx={{ textAlign: { xs: 'left', sm: 'right' } }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, justifyContent: { sm: 'flex-end' } }}>
                <Typography variant="subtitle1" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
                  From ${lowestOffer.minPrice.toFixed(lowestOffer.minPrice % 1 === 0 ? 0 : 2)}
                </Typography>
                <SourcePill source={lowestOffer.source} showFreshness={false} />
              </Box>
              <Typography variant="caption" color="text.secondary">
                {PRICE_BASIS_LABEL[lowestOffer.priceBasis]}
              </Typography>
            </Box>
          )}
        </Box>

        <Divider sx={{ my: 1.75 }} />

        {/* Venue rows */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
          {[...byVenue.values()].map((venueOccs) => {
            const venue = venueOccs[0].venue;
            return (
              <Box key={venue.id}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    {venue.name}{' '}
                    <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                      ({venue.distanceMiles.toFixed(1)} mi · {venue.city}, {venue.state})
                    </Box>
                  </Typography>
                </Box>

                {isMovie ? (
                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                    {venueOccs.map((occ) => {
                      const offer = occ.offers[0];
                      const isExpanded = occ.id === activeOccurrenceId;
                      const hasSeatMap = Boolean(offer.seatMap);
                      return (
                        <Box key={occ.id} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                          <AvailabilityChip
                            status={offer.status}
                            detail={`${formatDateShort(occ.startsAtLocal)} · ${describeOffer(offer)}`}
                            source={offer.source}
                          >
                            {formatTime(occ.startsAtLocal)}
                          </AvailabilityChip>
                          {hasSeatMap ? (
                            <Button
                              size="small"
                              variant="contained"
                              onClick={() => (isExpanded ? onCloseOccurrence() : onOpenOccurrence(occ.id, offer.providerId))}
                              sx={{ minHeight: 44 }}
                            >
                              Pick seats
                            </Button>
                          ) : (
                            <SourceButton source={offer.source} action="Check" />
                          )}
                        </Box>
                      );
                    })}
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    {venueOccs.map((occ) => {
                      const watching = watchlistIds.includes(occ.id);
                      const compareOpen = compareOpenId === occ.id;

                      return (
                        <Box key={occ.id} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                              <Chip size="small" label={`${formatDateShort(occ.startsAtLocal)} · ${formatTime(occ.startsAtLocal)}`} />
                              {occ.offers.map((offer) => (
                                <AvailabilityChip
                                  key={offer.providerId}
                                  status={offer.status}
                                  detail={describeOffer(offer)}
                                  source={offer.source}
                                >
                                  {offer.tier === 'listing_inventory' ? 'Resale' : 'Primary'}
                                </AvailabilityChip>
                              ))}
                            </Box>

                            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                              <Button size="small" variant="contained" onClick={() => onOpenVenue3D(occ)} sx={{ minHeight: 44 }}>
                                Pick seats
                              </Button>
                              {occ.offers.length > 1 && (
                                <Button
                                  size="small"
                                  variant="outlined"
                                  onClick={() => setCompareOpenId(compareOpen ? null : occ.id)}
                                  aria-expanded={compareOpen}
                                >
                                  {compareOpen ? 'Hide compare' : `Compare ${occ.offers.length} sources`}
                                </Button>
                              )}
                              <Button
                                size="small"
                                variant="text"
                                onClick={() => onToggleWatchlist(occ.id)}
                                aria-pressed={watching}
                                sx={{ minHeight: 44 }}
                              >
                                {watching ? 'Watching ★' : 'Watch'}
                              </Button>
                            </Box>
                          </Box>

                          {occ.hasConflict && (
                            <Alert severity="info" sx={{ py: 0.25 }}>
                              Sources disagree on status — both providers are shown above so you can verify directly.
                            </Alert>
                          )}

                          {/* Multi-source comparison drawer */}
                          <Collapse in={compareOpen}>
                            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' }, gap: 1.5, pt: 1 }}>
                              {occ.offers.map((offer) => (
                                <Card key={offer.providerId} variant="outlined" sx={{ p: 1.5 }}>
                                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
                                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>{offer.providerName}</Typography>
                                    <SourcePill source={offer.source} />
                                  </Box>
                                  <Typography variant="body2">{describeOffer(offer)}</Typography>
                                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                                    {PRICE_BASIS_LABEL[offer.priceBasis]}
                                  </Typography>
                                  <SourceButton source={offer.source} action="Open on" />
                                </Card>
                              ))}
                            </Box>
                          </Collapse>
                        </Box>
                      );
                    })}
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>

        {/* Movie seat picker: a seat map first, then the 3D view from the picked seat */}
        <Dialog
          open={Boolean(activeOcc && activeOffer && isMovie)}
          // Escape first steps back from the 3D view to the seat map, then closes.
          onClose={(_, reason) => (reason === 'escapeKeyDown' && zoomedSeatId ? onExitZoom() : onCloseOccurrence())}
          fullScreen={phone}
          fullWidth
          maxWidth="lg"
          aria-label="Pick seats"
        >
        {activeOcc && activeOffer && (
          <SeatMapPicker
            occurrence={activeOcc}
            offer={activeOffer}
            partySize={partySize}
            selectedSeatIds={selectedSeatIds}
            zoomedSeatId={zoomedSeatId}
            onSelectSeat={onSelectSeat}
            onPickBest={onPickBest}
            onExitZoom={onExitZoom}
            onClose={onCloseOccurrence}
          />
        )}
        </Dialog>
      </CardContent>
    </Card>
  );
}
