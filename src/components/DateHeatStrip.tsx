import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { DayRollup } from '../data/sources';

const STATUS_DOT: Record<DayRollup['status'], string> = {
  plenty: '● Wide open',
  limited: '◐ Filling fast',
  almost_gone: '▲ Tight',
  sold_out: '✕ Sold out',
  unverified: '○ Schedule',
};

interface Props {
  days: DayRollup[];
  selectedDateKey?: string;
  onSelectDate: (dateKey?: string) => void;
}

/** Calm, compact Google Flights-style flexible date strip. */
export function DateHeatStrip({ days, selectedDateKey, onSelectDate }: Props) {
  if (!days.length) return null;

  return (
    <Box component="section" aria-label="Availability by day" sx={{ mb: 2 }}>
      <Box sx={{ display: 'flex', gap: 1, overflowX: 'auto', pb: 0.5, scrollbarWidth: 'thin' }}>
        <Button
          variant={!selectedDateKey ? 'contained' : 'outlined'}
          onClick={() => onSelectDate(undefined)}
          aria-pressed={!selectedDateKey}
          sx={{
            flexShrink: 0,
            flexDirection: 'column',
            alignItems: 'flex-start',
            py: 0.85,
            px: 1.5,
            borderRadius: 2,
            borderColor: 'divider',
          }}
        >
          <Box component="span" sx={{ fontWeight: 700, fontSize: 13 }}>All dates</Box>
          <Box component="span" sx={{ fontSize: 11.5, opacity: 0.8 }}>
            {days.length} {days.length === 1 ? 'day' : 'days'}
          </Box>
        </Button>

        {days.map((d) => {
          const active = selectedDateKey === d.dateKey;
          return (
            <Button
              key={d.dateKey}
              variant={active ? 'contained' : 'outlined'}
              onClick={() => onSelectDate(active ? undefined : d.dateKey)}
              aria-pressed={active}
              sx={{
                flexShrink: 0,
                flexDirection: 'column',
                alignItems: 'flex-start',
                py: 0.85,
                px: 1.5,
                borderRadius: 2,
                borderColor: active ? 'primary.main' : 'divider',
              }}
            >
              <Box component="span" sx={{ fontWeight: 700, fontSize: 13 }}>{d.label}</Box>
              <Typography component="span" sx={{ fontSize: 11.5, opacity: 0.85 }}>
                {STATUS_DOT[d.status]} · {d.availableCount}
              </Typography>
            </Button>
          );
        })}
      </Box>
    </Box>
  );
}
