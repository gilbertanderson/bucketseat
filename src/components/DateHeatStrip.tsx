import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { DayRollup } from '../data/sources';
import { SourcePill } from './SourcePill';

const STATUS_DOT: Record<DayRollup['status'], string> = {
  plenty: '● Wide open',
  limited: '◐ Filling fast',
  almost_gone: '▲ Tight',
  sold_out: '✕ Sold out',
  unverified: '○ Schedule only',
};

interface Props {
  days: DayRollup[];
  selectedDateKey?: string;
  onSelectDate: (dateKey?: string) => void;
}

/** Google Flights-style flexible date strip showing availability health by day + contributing source pills. */
export function DateHeatStrip({ days, selectedDateKey, onSelectDate }: Props) {
  if (!days.length) return null;

  // Deduplicated sources across the strip for clear attribution.
  const allSources = new Map<string, DayRollup['sources'][number]>();
  for (const d of days) {
    for (const s of d.sources) {
      if (!allSources.has(s.providerId)) allSources.set(s.providerId, s);
    }
  }

  return (
    <Box component="section" aria-label="Availability by day" sx={{ mb: 2.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1 }}>
        <Typography variant="overline" sx={{ color: 'text.secondary' }}>
          Availability by day
        </Typography>
        {/* The source list is long; on phones each result still carries its own source. */}
        <Box sx={{ display: { xs: 'none', sm: 'contents' } }}>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            based on
          </Typography>
          {[...allSources.values()].map((src) => (
            <SourcePill key={src.providerId} source={src} showFreshness={false} />
          ))}
        </Box>
      </Box>

      <Box sx={{ display: 'flex', gap: 1, overflowX: 'auto', pb: 0.5 }}>
        <Button
          variant={!selectedDateKey ? 'contained' : 'outlined'}
          onClick={() => onSelectDate(undefined)}
          aria-pressed={!selectedDateKey}
          sx={{ flexShrink: 0, flexDirection: 'column', alignItems: 'flex-start', py: 1, px: 1.75 }}
        >
          <Box component="span" sx={{ fontWeight: 700, fontSize: 13.5 }}>All dates</Box>
          <Box component="span" sx={{ fontSize: 11.5, opacity: 0.8 }}>{days.length} days</Box>
        </Button>

        {days.map((d) => {
          const active = selectedDateKey === d.dateKey;
          return (
            <Button
              key={d.dateKey}
              variant={active ? 'contained' : 'outlined'}
              onClick={() => onSelectDate(active ? undefined : d.dateKey)}
              aria-pressed={active}
              sx={{ flexShrink: 0, flexDirection: 'column', alignItems: 'flex-start', py: 1, px: 1.75 }}
            >
              <Box component="span" sx={{ fontWeight: 700, fontSize: 13.5 }}>{d.label}</Box>
              <Box component="span" sx={{ fontSize: 11.5, opacity: 0.85 }}>
                {STATUS_DOT[d.status]} · {d.availableCount} open
              </Box>
            </Button>
          );
        })}
      </Box>
    </Box>
  );
}
