import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Collapse from '@mui/material/Collapse';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { ProviderHealth } from '../data/sources';

const STATE_LABEL: Record<ProviderHealth['state'], string> = {
  live: 'live',
  cached: 'cached',
  degraded: 'limited',
  unconfigured: 'off',
  demo: 'demo',
};

const STATE_COLOR: Record<ProviderHealth['state'], 'success' | 'info' | 'warning' | 'default'> = {
  live: 'success',
  cached: 'info',
  degraded: 'warning',
  unconfigured: 'default',
  demo: 'info',
};

interface Props {
  providers: ProviderHealth[];
  mode: 'live' | 'hybrid' | 'demo';
}

/** Page-level strip listing every data provider answering this search and how data is gathered. */
export function SourceBar({ providers, mode }: Props) {
  const [showInfo, setShowInfo] = useState(false);

  return (
    <Box component="section" aria-label="Data sources" sx={{ mb: 2 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
        <Typography variant="overline" sx={{ color: 'text.secondary', mr: 0.5 }}>
          Sources ({mode}):
        </Typography>
        {providers.map((p) => (
          <Chip
            key={p.providerId}
            size="small"
            variant="outlined"
            color={STATE_COLOR[p.state]}
            label={`${p.label} · ${STATE_LABEL[p.state]}`}
            title={p.message ?? `${p.fullName} (${p.transport.toUpperCase()})`}
            sx={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}
          />
        ))}
        <Button
          size="small"
          variant="text"
          onClick={() => setShowInfo((v) => !v)}
          aria-expanded={showInfo}
          sx={{ ml: 'auto', minHeight: 36, fontSize: 12.5 }}
        >
          {showInfo ? 'Hide source guide' : 'How we get this data ⓘ'}
        </Button>
      </Box>

      <Collapse in={showInfo}>
        <Paper variant="outlined" sx={{ mt: 1.5, p: 2, borderRadius: 3 }}>
          <Typography variant="subtitle2" sx={{ fontFamily: 'var(--font-display)', mb: 0.5 }}>
            Transparent availability tiers (MCP → API → Read-only fallback)
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Every count, price, and seat map in BucketSeat carries a tappable source pill showing where it came from and when it was checked.
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5, display: 'grid', gap: 0.5, fontSize: 13.5 }}>
            <li>
              <strong>Tier 1 · Live seat map:</strong> Exact open/taken seat grid (Alamo Drafthouse, AMC, Cinemark) with contiguous-seat checks and 3D seat perspective.
            </li>
            <li>
              <strong>Tier 2 · Live listings:</strong> Verified active listings and all-in floor pricing (SeatGeek, Tickets.dev).
            </li>
            <li>
              <strong>Tier 3 · Schedule &amp; primary status:</strong> Confirmed showtime or on-sale status without live seat counts (Ticketmaster Discovery, MovieGlu).
            </li>
          </Box>
        </Paper>
      </Collapse>
    </Box>
  );
}
