import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Divider from '@mui/material/Divider';
import Typography from '@mui/material/Typography';
import { PRICE_BASIS_LABEL, type AggregatedOccurrence, type ProviderOffer } from '../data/sources';
import { AvailabilityChip, SourceButton } from './AvailabilityChip';
import { PlaneIcon, TrainIcon } from './HorizonIcons';
import { SeatMapPicker } from './SeatMapPicker';
import { SourcePill } from './SourcePill';
import { SportsBowlPicker } from './SportsBowlStudio';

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
  activeSportsSection?: string | null;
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
    if (offer.seatSummary.onlyPoorSeatsLeft) return `${offer.seatSummary.openSeats} open · limited`;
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
 * Clean, scan-first show/concert/transport card with restrained source attribution.
 * Tapping any seat-map tile opens the 2D seat picker -> select-to-zoom 3D/VR studio.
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
  activeSportsSection = null,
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
  const isFlight = first.category === 'flight';
  const isTrain = first.category === 'train';
  const isChipFlow = isMovie || isFlight || isTrain;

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
        {/* Clean header: title + quiet metadata on left, lowest price on right */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, flexWrap: 'wrap' }}>
          <Box>
            <Typography
              variant="h6"
              sx={{
                fontFamily: 'var(--font-display)',
                fontWeight: 700,
                lineHeight: 1.2,
                fontSize: { xs: 18, sm: 20 },
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.75,
              }}
            >
              {isFlight && <PlaneIcon size={17} style={{ color: 'var(--color-primary-main)', flexShrink: 0 }} />}
              {isTrain && <TrainIcon size={17} style={{ color: 'var(--color-primary-main)', flexShrink: 0 }} />}
              <span>{title}</span>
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

        {/* Venue / station / airport rows */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
          {[...byVenue.values()].map((venueOccs) => {
            const venue = venueOccs[0].venue;
            const uniqueSources = new Map(venueOccs.flatMap((o) => o.offers).map((off) => [off.source.providerId, off.source]));
            const sharedSource = isChipFlow && uniqueSources.size === 1 ? [...uniqueSources.values()][0] : null;

            return (
              <Box key={venue.id}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600, fontSize: 14 }}>
                    {venue.name}{' '}
                    {!isFlight && !isTrain && (
                      <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                        · {venue.distanceMiles.toFixed(1)} mi
                      </Box>
                    )}
                  </Typography>
                  {sharedSource && <SourcePill source={sharedSource} />}
                </Box>

                {isChipFlow ? (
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
                            hidePill={Boolean(sharedSource)}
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
                            {occ.category === 'sports' ? (
                              <Button
                                size="small"
                                variant={isExpanded ? 'contained' : 'outlined'}
                                data-testid={`pick-section-${occ.id}`}
                                onClick={() => (isExpanded ? onCloseOccurrence() : onOpenOccurrence(occ.id, primaryOffer.providerId))}
                              >
                                {isExpanded ? 'Hide bowl map' : 'Pick section'}
                              </Button>
                            ) : seatMapOffer ? (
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
                            {onOpenVenue3D && occ.category !== 'sports' && (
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

        {/* Expanded progressive 2D->3D picker: Sports bowl map vs standard seat grid */}
        {activeOcc && activeOffer && (
          activeOcc.category === 'sports' ? (
            <SportsBowlPicker
              occurrence={activeOcc}
              offer={activeOffer}
              initialSection={activeSportsSection}
              onClose={onCloseOccurrence}
            />
          ) : (
            <SeatMapPicker
              occurrence={activeOcc}
              offer={activeOffer}
              partySize={partySize}
              selectedSeatIds={selectedSeatIds}
              zoomedSeatId={zoomedSeatId}
              compareSeatIds={compareSeatIds}
              watching={watchlistIds.includes(activeOcc.id)}
              onSelectSeat={onSelectSeat}
              onPickBest={onPickBest}
              onExitZoom={onExitZoom}
              onClose={onCloseOccurrence}
              onToggleWatchlist={() => onToggleWatchlist(activeOcc.id)}
            />
          )
        )}
      </CardContent>
    </Card>
  );
}
