import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import type { AggregatedOccurrence } from '../data/sources';
import { AvailabilityChip, SourceButton } from './AvailabilityChip';

interface Props {
  open: boolean;
  watched: AggregatedOccurrence[];
  loading: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onRemove: (occId: string) => void;
  onInspectSeats: (occId: string, offerId?: string) => void;
}

/** Slide-over Watchlist drawer tracking pinned screenings and concerts for cancellations or price drops. */
export function WatchlistDrawer({ open, watched, loading, onClose, onRefresh, onRemove, onInspectSeats }: Props) {
  return (
    <Drawer anchor="right" open={open} onClose={onClose} slotProps={{ paper: { sx: { width: 'min(400px, 92vw)', p: 2.5 } } }}>
      <Box data-testid="watchlist-drawer" sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
          <Typography variant="h6" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
            Watchlist ({watched.length})
          </Typography>
          <Button size="small" variant="text" onClick={onClose}>Close</Button>
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Pin tight screenings or concerts to re-check cancellations and live availability in one click.
        </Typography>

        <Button variant="outlined" fullWidth disabled={loading} onClick={onRefresh} sx={{ mb: 2 }}>
          {loading ? 'Refreshing sources…' : 'Re-check all sources now'}
        </Button>

        <Divider sx={{ mb: 2 }} />

        {watched.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            Nothing watched yet. Tap <strong>Watch</strong> on any concert or showing to track openings here.
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, overflowY: 'auto', flex: 1 }}>
            {watched.map((occ) => {
              const offer = occ.offers[0];
              const dt = new Date(occ.startsAtLocal).toLocaleString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              });
              const detail = offer.seatSummary
                ? `${offer.seatSummary.openSeats} open`
                : offer.listingCount != null
                  ? `${offer.listingCount} listings`
                  : 'On sale';
              return (
                <Paper key={occ.id} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                  <Typography variant="subtitle2" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
                    {occ.title}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                    {occ.venue.name} · {dt}
                  </Typography>
                  <Box sx={{ mb: 1.25 }}>
                    <AvailabilityChip status={offer.status} detail={detail} source={offer.source}>
                      {offer.providerName}
                    </AvailabilityChip>
                  </Box>
                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                    {offer.seatMap ? (
                      <Button
                        size="small"
                        variant="contained"
                        onClick={() => {
                          onInspectSeats(occ.id, offer.providerId);
                          onClose();
                        }}
                      >
                        Pick seats in 3D
                      </Button>
                    ) : (
                      <SourceButton source={offer.source} action="Check" />
                    )}
                    <Button size="small" variant="text" color="inherit" onClick={() => onRemove(occ.id)}>
                      Remove
                    </Button>
                  </Box>
                </Paper>
              );
            })}
          </Box>
        )}
      </Box>
    </Drawer>
  );
}
