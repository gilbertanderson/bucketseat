import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import type { AggregatedOccurrence, AvailabilityStatus } from '../data/sources';
import { OccurrenceCard } from './OccurrenceCard';
import { SourcePill } from './SourcePill';

const STATUS_RANK: Record<AvailabilityStatus, number> = {
  plenty: 4,
  limited: 3,
  almost_gone: 2,
  unverified: 1,
  sold_out: 0,
};

const PIN_STYLE: Record<AvailabilityStatus, { bg: string; border: string; ink: string; shape: string }> = {
  plenty: { bg: 'var(--availability-plenty-bg)', border: 'var(--availability-plenty-line)', ink: 'var(--availability-plenty-ink)', shape: '●' },
  limited: { bg: 'var(--availability-limited-bg)', border: 'var(--availability-limited-line)', ink: 'var(--availability-limited-ink)', shape: '◐' },
  almost_gone: { bg: 'var(--availability-almost-gone-bg)', border: 'var(--availability-almost-gone-line)', ink: 'var(--availability-almost-gone-ink)', shape: '▲' },
  sold_out: { bg: 'var(--availability-sold-out-bg)', border: 'var(--availability-sold-out-line)', ink: 'var(--availability-sold-out-ink)', shape: '✕' },
  unverified: { bg: 'var(--availability-unverified-bg)', border: 'var(--availability-unverified-line)', ink: 'var(--availability-unverified-ink)', shape: '○' },
};

interface Props {
  postalCode: string;
  radiusMiles: number;
  occurrences: AggregatedOccurrence[];
  partySize: number;
  activeOccurrenceId: string | null;
  activeOfferId: string | null;
  selectedSeatIds: string[];
  selectionExpiresAt?: number | null;
  selectionExpired?: boolean;
  zoomedSeatId: string | null;
  watchlistIds: string[];
  onOpenOccurrence: (occId: string, offerId?: string) => void;
  onCloseOccurrence: () => void;
  onSelectSeat: (seatId: string) => void;
  onPickBest: () => void;
  onExitZoom: () => void;
  onToggleWatchlist: (occId: string) => void;
  onOpenVenue3D?: (occ: AggregatedOccurrence) => void;
}

/**
 * Self-hosted, zero-CDN interactive venue map plotting theaters & concert halls around your ZIP
 * with Okabe-Ito availability pins. Clicking any pin inspects its showtimes + sources and opens 3D/VR seats.
 */
export function VenueMapView({
  postalCode,
  radiusMiles,
  occurrences,
  partySize,
  activeOccurrenceId,
  activeOfferId,
  selectedSeatIds,
  selectionExpiresAt = null,
  selectionExpired = false,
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
  const venueGroups = useMemo(() => {
    const byVenue = new Map<string, AggregatedOccurrence[]>();
    for (const o of occurrences) {
      const list = byVenue.get(o.venue.id) ?? [];
      list.push(o);
      byVenue.set(o.venue.id, list);
    }
    return [...byVenue.values()].map((list) => {
      const venue = list[0].venue;
      let bestStatus: AvailabilityStatus = 'sold_out';
      for (const o of list) {
        if (STATUS_RANK[o.bestStatus] > STATUS_RANK[bestStatus]) bestStatus = o.bestStatus;
      }
      const prices = list.map((o) => o.bestMinPrice).filter((p): p is number => p != null);
      const minPrice = prices.length ? Math.min(...prices) : null;
      const source = list[0].offers[0]?.source;
      return { venue, list, bestStatus, minPrice, source };
    });
  }, [occurrences]);

  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(venueGroups[0]?.venue.id ?? null);
  const activeGroup = venueGroups.find((g) => g.venue.id === selectedVenueId) ?? venueGroups[0] ?? null;

  // Normalize venue lat/lng into 12%..88% coordinates and run a lightweight collision-avoidance pass so pills never overlap.
  const plotted = useMemo(() => {
    if (!venueGroups.length) return [];
    const lats = venueGroups.map((g) => g.venue.lat);
    const lngs = venueGroups.map((g) => g.venue.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const latSpan = Math.max(0.04, maxLat - minLat);
    const lngSpan = Math.max(0.05, maxLng - minLng);

    const nodes = venueGroups.map((g) => {
      const shortName = g.venue.name
        .replace(/^Alamo Drafthouse\s+/i, 'Alamo ')
        .replace(/\s+Square\s+14/i, '')
        .replace(/\s+at The Moody Theater/i, '')
        .replace(/\s+ATX$/i, '')
        .replace(/\s+Meadows$/i, '');
      return {
        ...g,
        shortName,
        xPct: 16 + ((g.venue.lng - minLng) / lngSpan) * 68,
        yPct: 82 - ((g.venue.lat - minLat) / latSpan) * 62,
      };
    });

    // Separate pins that fall within the same pill bounding box (percentage coordinates).
    for (let iter = 0; iter < 24; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          const dx = b.xPct - a.xPct;
          const dy = b.yPct - a.yPct;
          const minDx = 24;
          const minDy = 15;
          if (Math.abs(dx) < minDx && Math.abs(dy) < minDy) {
            const pushY = (minDy - Math.abs(dy)) * 0.55;
            const pushX = (minDx - Math.abs(dx)) * 0.25;
            const sy = dy >= 0 ? 1 : -1;
            const sx = dx >= 0 ? 1 : -1;
            a.yPct = Math.max(18, Math.min(88, a.yPct - sy * pushY));
            b.yPct = Math.max(18, Math.min(88, b.yPct + sy * pushY));
            a.xPct = Math.max(15, Math.min(85, a.xPct - sx * pushX));
            b.xPct = Math.max(15, Math.min(85, b.xPct + sx * pushX));
          }
        }
      }
    }

    return nodes;
  }, [venueGroups]);

  return (
    <Box data-testid="venue-map-view" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Paper
        variant="outlined"
        className="bs-glass-panel"
        sx={{
          position: 'relative',
          height: { xs: 300, sm: 360 },
          borderRadius: 3,
          overflow: 'hidden',
          bgcolor: 'background.paper',
        }}
      >
        {/* Subtle self-hosted SVG radar rings & grid — zero external tile requests */}
        <svg
          aria-hidden="true"
          viewBox="0 0 800 360"
          preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.45 }}
        >
          <defs>
            <pattern id="bs-grid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="800" height="360" fill="url(#bs-grid)" />
          <circle cx="400" cy="180" r="70" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeDasharray="4 4" />
          <circle cx="400" cy="180" r="145" fill="none" stroke="currentColor" strokeOpacity="0.14" strokeDasharray="4 4" />
          <circle cx="400" cy="180" r="220" fill="none" stroke="currentColor" strokeOpacity="0.1" strokeDasharray="4 4" />
        </svg>

        {/* Map corner legend */}
        <Box
          sx={{
            position: 'absolute',
            top: 12,
            left: 12,
            zIndex: 2,
            px: 1.25,
            py: 0.5,
            borderRadius: 99,
            bgcolor: 'background.default',
            border: '1px solid',
            borderColor: 'divider',
            fontFamily: 'var(--font-mono)',
            fontSize: 11.5,
            color: 'text.secondary',
          }}
        >
          {postalCode} · {radiusMiles} mi radius · {plotted.length} {plotted.length === 1 ? 'venue' : 'venues'}
        </Box>

        {/* Interactive venue pins */}
        {plotted.map((item) => {
          const style = PIN_STYLE[item.bestStatus];
          const isSelected = activeGroup?.venue.id === item.venue.id;
          const shortName = item.shortName;
          return (
            <Box
              key={item.venue.id}
              component="button"
              type="button"
              data-testid={`map-pin-${item.venue.id}`}
              aria-pressed={isSelected}
              aria-label={`${item.venue.name}, ${item.list.length} options, ${item.venue.distanceMiles.toFixed(1)} miles`}
              onClick={() => setSelectedVenueId(item.venue.id)}
              sx={{
                position: 'absolute',
                left: `${item.xPct}%`,
                top: `${item.yPct}%`,
                transform: 'translate(-50%, -50%)',
                zIndex: isSelected ? 5 : 3,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.6,
                minHeight: 36,
                px: 1.25,
                py: 0.5,
                borderRadius: 99,
                border: '1.5px solid',
                borderColor: isSelected ? 'primary.main' : style.border,
                bgcolor: style.bg,
                color: style.ink,
                fontFamily: 'var(--font-family)',
                fontSize: 12,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                boxShadow: isSelected ? '0 0 0 3px var(--color-primary-main), 0 8px 20px rgb(0 0 0 / 0.35)' : '0 4px 12px rgb(0 0 0 / 0.25)',
                '&:focus-visible': {
                  outline: 'var(--focus-width) solid var(--color-primary-main)',
                  outlineOffset: '2px',
                },
              }}
            >
              <span aria-hidden="true">{style.shape}</span>
              <span>{shortName}</span>
              {item.minPrice != null && (
                <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontSize: 11, opacity: 0.9 }}>
                  ${item.minPrice.toFixed(0)}
                </Box>
              )}
            </Box>
          );
        })}
      </Paper>

      {/* Selected venue detail panel with source attribution and direct 3D seat picking */}
      {activeGroup && (
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', mb: 1 }}>
            <Typography variant="overline" sx={{ color: 'text.secondary' }}>
              Selected venue · {activeGroup.venue.distanceMiles.toFixed(1)} mi from {postalCode}
            </Typography>
            {activeGroup.source && <SourcePill source={activeGroup.source} />}
          </Box>
          <OccurrenceCard
            title={activeGroup.venue.name}
            subtitle={`${activeGroup.venue.address} · ${activeGroup.venue.city}, ${activeGroup.venue.state}`}
            occurrences={activeGroup.list}
            partySize={partySize}
            activeOccurrenceId={activeOccurrenceId}
            activeOfferId={activeOfferId}
            selectedSeatIds={selectedSeatIds}
            selectionExpiresAt={selectionExpiresAt}
            selectionExpired={selectionExpired}
            zoomedSeatId={zoomedSeatId}
            watchlistIds={watchlistIds}
            onOpenOccurrence={onOpenOccurrence}
            onCloseOccurrence={onCloseOccurrence}
            onSelectSeat={onSelectSeat}
            onPickBest={onPickBest}
            onExitZoom={onExitZoom}
            onToggleWatchlist={onToggleWatchlist}
            onOpenVenue3D={onOpenVenue3D}
          />
        </Box>
      )}
    </Box>
  );
}
