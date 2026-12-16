import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { ProviderHealth } from '../data/sources';

const STATE_DOT: Record<ProviderHealth['state'], string> = {
  live: '●',
  cached: '●',
  degraded: '▲',
  unconfigured: '○',
  demo: '◐',
};

interface Props {
  providers: ProviderHealth[];
  mode: 'live' | 'hybrid' | 'demo';
}

/** Quiet, compact single-line source summary bar that expands on demand without cluttering the screen. */
export function SourceBar({ providers, mode }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <Box component="section" aria-label="Data sources" sx={{ mb: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
          Sources ({mode}): {providers.map((p) => `${STATE_DOT[p.state]} ${p.label}`).join(' · ')}
        </Typography>
        <Button
          size="small"
          variant="text"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          sx={{ minHeight: 32, py: 0, px: 1, fontSize: 12, color: 'text.secondary' }}
        >
          {open ? 'Hide details' : 'Data guide ⓘ'}
        </Button>
      </Box>

      <Collapse in={open}>
        <Paper variant="outlined" className="bs-glass-panel" sx={{ mt: 1, p: 2, borderRadius: 2.5 }}>
          <Typography variant="subtitle2" sx={{ fontFamily: 'var(--font-display)', mb: 0.5 }}>
            How availability is gathered (MCP → API → Google Search Grounding → Fallback)
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.25, display: 'grid', gap: 0.5, fontSize: 13, color: 'text.secondary' }}>
            <li><strong>Live seat maps:</strong> Alamo Drafthouse, AMC, Cinemark: open seats, blocks together, and 3D / VR / MR view.</li>
            <li><strong>Live listings:</strong> SeatGeek: verified listing count and all-in pricing.</li>
            <li><strong>Search grounding &amp; schedule:</strong> Gemini + Google Search, Ticketmaster, MovieGlu: fills missing theaters, showtimes, and booking links with cited sources.</li>
          </Box>
        </Paper>
      </Collapse>
    </Box>
  );
}
