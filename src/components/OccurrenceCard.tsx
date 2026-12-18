import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Divider from '@mui/material/Divider';
import Typography from '@mui/material/Typography';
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
  selectionExpiresAt?: number | null;
  selectionExpired?: boolean;
  zoomedSeatId: string | null;
  compareSeatIds?: string[];
  watchlistIds: string[];
  onOpenOccurrence: (occId: string, offerId?: string) => void;
  onCloseOccurrence: () => void;
  onSelectSeat: (seatId: string) => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onToggleWatchlist: (occId: string) => void;
  onOpenVenue3D?: (occ: AggregatedOccurrence) => void;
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
    if (offer.seatSummary.onlyPoorSeatsLeft) return `${offer.seatSummary.openSeats} open · front row`;
    const b = offer.seatSummary.blocksAvailable;
    return `${offer.seatSummary.openSeats} open · ${b} ${b === 1 ? 'block' : 'blocks'}`;
  }
  if (offer.listingCount != null) {
    const price = offer.minPrice != null ? ` · $${offer.minPrice} ${offer.priceBasis === 'all_in' ? 'all-in' : ''}` : '';
    return `${offer.listingCount} listings${price}`.trim();
  }
  if (offer.minPrice != null) {
    return `$${offer.minPrice}${offer.maxPrice ? `–$${offer.maxPrice}` : ''} + fees`;
  }
  return 'Schedule only';
}

/**
 * Clean, scan-first show/concert card with restrained source attribution (no duplicate source pills).
 * Tapping any seat-map showtime tile opens the simple 2D seat picker -> select-to-zoom 3D/VR view.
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
  selectionExpiresAt = null,
  selectionExpired = false,
  zoomedSeatId,
  compareSeatIds = [],
  watchlistIds,
  onOpenOccurrence,
  onCloseOccurrence,
  onSelectSeat,
  onPickBest,
  onExitZoom,
  onToggleWatchlist,
  onOpenVenue3D,
}: Props) {
  const first = occurrences[0];
  const isMovie = first.category === 'movie';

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

  const metaBits = [
    rating,
    runtimeMinutes ? `${Math.floor(runtimeMinutes / 60)}h ${runtimeMinutes % 60}m` : null,
    subtitle,
  ].filter(Boolean);

  return (
    <Card variant="outlined" sx={{ mb: 1.75, borderRadius: 3, overflow: 'visible' }}>
      <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
        {/* Clean header: title + quiet metadata on left, lowest price on right (no pill spam!) */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, flexWrap: 'wrap' }}>
          <Box>
            <Typography variant="h6" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700, lineHeight: 1.2, fontSize: { xs: 18, sm: 20 } }}>
              {title}
            </Typography>
            {metaBits.length > 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.35, fontSize: 13.5 }}>
                {metaBits.join(' · ')}
              </Typography>
            )}
          </Box>

          {lowestOffer && lowestOffer.minPrice != null && (
            <Box sx={{ textAlign: { xs: 'left', sm: 'right' } }}>
              <Typography variant="subtitle1" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700, lineHeight: 1.2 }}>
                From ${lowestOffer.minPrice.toFixed(lowestOffer.minPrice % 1 === 0 ? 0 : 2)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {PRICE_BASIS_LABEL[lowestOffer.priceBasis]}
              </Typography>
            </Box>
          )}
        </Box>

        <Divider sx={{ my: 1.5 }} />

        {/* Venue rows */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
          {[...byVenue.values()].map((venueOccs) => {
            const venue = venueOccs[0].venue;
            // For movies, show ONE clean SourcePill at the venue level when all showings share a source.
            const uniqueSources = new Map(venueOccs.flatMap((o) => o.offers).map((off) => [off.source.providerId, off.source]));
            const sharedMovieSource = isMovie && uniqueSources.size === 1 ? [...uniqueSources.values()][0] : null;

            return (
              <Box key={venue.id}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600, fontSize: 14 }}>
                    {venue.name}{' '}
                    <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                      · {venue.distanceMiles.toFixed(1)} mi
                    </Box>
                  </Typography>
                  {sharedMovieSource && <SourcePill source={sharedMovieSource} />}
                </Box>

                {isMovie ? (
                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'stretch' }}>
                    {venueOccs.map((occ) => {
                      const offer = occ.offers[0];
                      const isExpanded = occ.id === activeOccurrenceId;
                      const hasSeatMap = Boolean(offer.seatMap);
                      const fmt = occ.formatTags[0] ? ` · ${occ.formatTags[0]}` : '';
                      return (
                        <Box key={occ.id} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                          <AvailabilityChip
                            status={offer.status}
                            detail={`${formatDateShort(occ.startsAtLocal)} · ${describeOffer(offer)}`}
                            source={offer.source}
                            hidePill={Boolean(sharedMovieSource)}
                            active={isExpanded}
                            onClick={
                              hasSeatMap
                                ? () => (isExpanded ? onCloseOccurrence() : onOpenOccurrence(occ.id, offer.providerId))
                                : undefined
                            }
                            href={!hasSeatMap ? offer.bookingUrl : undefined}
                          >
                            {formatTime(occ.startsAtLocal)}{fmt}
                          </AvailabilityChip>
                        </Box>
                      );
                    })}
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    {venueOccs.map((occ) => {
                      const isExpanded = occ.id === activeOccurrenceId;
                      const watching = watchlistIds.includes(occ.id);
                      const primaryOffer = occ.offers[0];
                      const seatMapOffer = occ.offers.find((o) => Boolean(o.seatMap));

                      return (
                        <Box key={occ.id} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                          <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                            {formatDateShort(occ.startsAtLocal)} · {formatTime(occ.startsAtLocal)}
                          </Typography>

                          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                            {occ.offers.map((offer) => (
                              <AvailabilityChip
                                key={offer.providerId}
                                status={offer.status}
                                detail={describeOffer(offer)}
                                source={offer.source}
                                active={isExpanded && activeOfferId === offer.providerId}
                                onClick={
                                  offer.seatMap
                                    ? () => (isExpanded ? onCloseOccurrence() : onOpenOccurrence(occ.id, offer.providerId))
                                    : undefined
                                }
                              >
                                {offer.tier === 'listing_inventory' ? 'Resale' : 'Primary'}
                              </AvailabilityChip>
                            ))}
                          </Box>

                          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                            {seatMapOffer ? (
                              <Button
                                size="small"
                                variant={isExpanded ? 'contained' : 'outlined'}
                                onClick={() => (isExpanded ? onCloseOccurrence() : onOpenOccurrence(occ.id, seatMapOffer.providerId))}
                              >
                                {isExpanded ? 'Hide seat map' : 'Pick seats'}
                              </Button>
                            ) : (
                              <SourceButton source={primaryOffer.source} action="View tickets on" />
                            )}
                            {onOpenVenue3D && (
                              <Button
                                size="small"
                                variant="outlined"
                                data-testid={`explore-3d-venue-${occ.id}`}
                                onClick={() => onOpenVenue3D(occ)}
                                sx={{ borderColor: 'divider' }}
                              >
                                Explore 3D Hall
                              </Button>
                            )}
                            <Button
                              size="small"
                              variant="text"
                              onClick={() => onToggleWatchlist(occ.id)}
                              aria-pressed={watching}
                              sx={{ color: 'text.secondary' }}
                            >
                              {watching ? 'Watching ★' : 'Watch'}
                            </Button>
                          </Box>

                          {occ.hasConflict && (
                            <Alert severity="info" sx={{ py: 0.25 }}>
                              Sources disagree on status; both providers are shown above.
                            </Alert>
                          )}
                        </Box>
                      );
                    })}
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>

        {/* Expanded simple 2D seat picker (selecting any open seat launches the 70/30 Split 3D Studio) */}
        {activeOcc && activeOffer && (
          <SeatMapPicker
            occurrence={activeOcc}
            offer={activeOffer}
            partySize={partySize}
            selectedSeatIds={selectedSeatIds}
            selectionExpiresAt={selectionExpiresAt}
            selectionExpired={selectionExpired}
            zoomedSeatId={zoomedSeatId}
            compareSeatIds={compareSeatIds}
            watching={watchlistIds.includes(activeOcc.id)}
            onSelectSeat={onSelectSeat}
            onPickBest={onPickBest}
            onExitZoom={onExitZoom}
            onClose={onCloseOccurrence}
            onToggleWatchlist={() => onToggleWatchlist(activeOcc.id)}
          />
        )}
      </CardContent>
    </Card>
  );
}
