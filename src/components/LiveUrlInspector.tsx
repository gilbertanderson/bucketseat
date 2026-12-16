import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { buildDemoSeatMap } from '../../shared/demoData';
import type {
  AggregatedOccurrence,
  AvailabilityStatus,
  ProviderId,
  SeatMapGrid,
  SeatQualitySummary,
} from '../../shared/schema';
import { analyzeSeatMap, statusFromSeatSummary } from '../../shared/scoring';

type SessionMode = 'auto' | 'cdp' | 'playwright' | 'api_only';

interface McpInspectResponse {
  outcome: 'ok' | 'cached' | 'captcha_blocked' | 'session_required' | 'degraded' | 'denied';
  providerId?: Exclude<ProviderId, 'tmdb' | 'bucketseat_estimate'>;
  providerName?: string;
  transport?: 'mcp' | 'api' | 'playwright_session' | 'chrome_cdp' | 'demo';
  title?: string;
  venueName?: string;
  bookingUrl?: string;
  status?: AvailabilityStatus;
  seatMap?: SeatMapGrid;
  seatSummary?: SeatQualitySummary;
  checkedAt?: string;
  message?: string;
  budget?: {
    role: string;
    callsUsed: number;
    callsLimit: number;
    estimatedCostUsd: number;
    budgetLimitUsd: number;
  };
}

interface Props {
  partySize: number;
  onLoadedOccurrence: (occ: AggregatedOccurrence) => void;
}

function buildOccurrenceFromMcp(res: McpInspectResponse, partySize: number): AggregatedOccurrence | null {
  if (!res.seatMap || !res.providerId) return null;
  const summary = res.seatSummary ?? analyzeSeatMap(res.seatMap, partySize);
  const status = res.status ?? statusFromSeatSummary(summary, partySize);
  const nowIso = res.checkedAt ?? new Date().toISOString();
  const isConcert = res.seatMap.venueTemplate === 'arena' || res.seatMap.venueTemplate === 'hall';
  const openPrices = res.seatMap.cells
    .filter((c) => c.state === 'open' && typeof c.price === 'number')
    .map((c) => c.price as number);
  const minPrice = openPrices.length ? Math.min(...openPrices) : null;
  const maxPrice = openPrices.length ? Math.max(...openPrices) : null;

  return {
    id: `mcp-${res.providerId}-${Date.now()}`,
    category: isConcert ? 'concert' : 'movie',
    title: res.title || `${res.providerName || 'Live'} Seat Map`,
    formatTags: [res.transport === 'chrome_cdp' ? 'Chrome CDP' : res.transport === 'demo' ? 'MCP Demo' : 'Live MCP'],
    venue: {
      id: `mcp-venue-${res.providerId}`,
      name: res.venueName || res.providerName || 'Live Venue',
      chain: res.providerName,
      address: 'Live ticketing session',
      city: 'Austin',
      state: 'TX',
      postalCode: '78724',
      lat: 30.2672,
      lng: -97.7431,
      distanceMiles: 0,
      venueTemplate: res.seatMap.venueTemplate,
    },
    startsAtLocal: nowIso,
    startsAtUtc: nowIso,
    dateKey: nowIso.slice(0, 10),
    metadataSource: res.seatMap.source,
    offers: [
      {
        providerId: res.providerId,
        providerName: res.providerName || 'Live Ticketing',
        tier: 'seat_map',
        status,
        listingCount: null,
        seatSummary: summary,
        seatMap: res.seatMap,
        minPrice,
        maxPrice,
        medianPrice: minPrice,
        priceBasis: res.seatMap.source.priceBasis ?? 'unknown',
        currency: 'USD',
        bookingUrl: res.bookingUrl || res.seatMap.source.sourceUrl || 'https://github.com/gilbertanderson/bucketseat-mcp',
        checkedAt: nowIso,
        source: res.seatMap.source,
      },
    ],
    bestStatus: status,
    bestMinPrice: minPrice,
    bestPriceOfferId: res.providerId,
    meetsPartySize: summary.maxAdjacentRun >= partySize,
    hasConflict: false,
  };
}

/**
 * Live Ticketing URL / BucketSeat MCP Inspector:
 * Connects to the standalone Python `bucketseat-mcp` FastAPI bridge (`VITE_MCP_BRIDGE_URL` or `/api/mcp/inspect`)
 * to pull live seat maps from Atom Tickets, Fandango, Alamo Drafthouse, Ticketmaster, or StubHub directly into
 * BucketSeat's 70/30 Split 3D / VR / MR Studio.
 */
export function LiveUrlInspector({ partySize, onLoadedOccurrence }: Props) {
  const [url, setUrl] = useState('');
  const [sessionMode, setSessionMode] = useState<SessionMode>('auto');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    severity: 'info' | 'warning' | 'error' | 'success';
    text: string;
    bookingUrl?: string;
  } | null>(null);

  const inspectUrl = async (targetUrl: string) => {
    const clean = targetUrl.trim();
    if (!clean) return;
    setUrl(clean);
    setLoading(true);
    setFeedback(null);

    const bridgeBase = (import.meta.env.VITE_MCP_BRIDGE_URL as string | undefined) ?? (import.meta.env.DEV ? '' : null);

    // Offline / static GitHub Pages instant preview for explicit `demo://` fixtures
    if (clean.startsWith('demo://') && bridgeBase === null) {
      const isConcert = clean.includes('concert') || clean.includes('arena');
      const nowIso = new Date().toISOString();
      const baseGrid = buildDemoSeatMap({
        id: `mcp-demo-${isConcert ? 'concert' : 'cinema'}`,
        rows: 8,
        cols: isConcert ? 12 : 13,
        pattern: 'plenty',
        basePrice: isConcert ? 95 : 18.5,
        screenLabel: isConcert ? 'STAGE' : 'DOLBY SCREEN',
        source: {
          providerId: 'demo',
          label: 'MCP Demo',
          fullName: 'BucketSeat MCP Demo Fixture',
          supplied: ['sample seat map', 'sightline score'],
          tier: 'seat_map',
          checkedAt: nowIso,
          fromCache: false,
          sourceUrl: 'https://github.com/gilbertanderson/bucketseat-mcp',
          transport: 'demo',
        },
      });
      const grid: SeatMapGrid = { ...baseGrid, venueTemplate: isConcert ? 'arena' : 'cinema' };
      const occ = buildOccurrenceFromMcp(
        {
          outcome: 'ok',
          providerId: 'demo',
          providerName: 'BucketSeat MCP Demo',
          transport: 'demo',
          title: isConcert ? 'Khruangbin — Live MCP Demo' : 'Dune: Part Three — Live MCP Demo',
          venueName: isConcert ? 'Moody Center ATX' : 'Alamo Drafthouse Mueller',
          bookingUrl: 'https://github.com/gilbertanderson/bucketseat-mcp',
          seatMap: grid,
          checkedAt: nowIso,
        },
        partySize,
      );
      setLoading(false);
      if (occ) onLoadedOccurrence(occ);
      return;
    }

    if (bridgeBase === null) {
      setLoading(false);
      setFeedback({
        severity: 'info',
        text: 'Live Atom, Fandango, Alamo, Ticketmaster, and StubHub sessions run locally via bucketseat-mcp (`bucketseat-mcp --transport bridge --port 8788`). Try a demo:// chip above or open the ticketing link directly.',
        bookingUrl: clean.startsWith('http') ? clean : undefined,
      });
      return;
    }

    try {
      const endpoint = `${bridgeBase.replace(/\/$/, '')}/api/mcp/inspect`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean, partySize, sessionMode }),
      });
      const data = (await res.json()) as McpInspectResponse;

      if ((data.outcome === 'ok' || data.outcome === 'cached') && data.seatMap) {
        const occ = buildOccurrenceFromMcp(data, partySize);
        if (occ) {
          setFeedback({
            severity: 'success',
            text: data.budget
              ? `Loaded via ${data.transport} · Budget: $${data.budget.estimatedCostUsd.toFixed(3)}/$${data.budget.budgetLimitUsd.toFixed(2)} (${data.budget.role})`
              : `Loaded live seat map via ${data.transport}.`,
          });
          onLoadedOccurrence(occ);
          return;
        }
      }

      setFeedback({
        severity: data.outcome === 'captcha_blocked' ? 'warning' : 'error',
        text: data.message || `Could not extract live seats (${data.outcome}).`,
        bookingUrl: data.bookingUrl || (clean.startsWith('http') ? clean : undefined),
      });
    } catch (err) {
      setFeedback({
        severity: 'warning',
        text: `Could not reach bucketseat-mcp bridge. Start it locally with: bucketseat-mcp --transport bridge --port 8788 (${err instanceof Error ? err.message : 'offline'}).`,
        bookingUrl: clean.startsWith('http') ? clean : undefined,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Paper
      variant="outlined"
      className="bs-glass-panel"
      data-testid="live-url-inspector"
      sx={{ p: 1.5, mb: 1.75, borderRadius: 3 }}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1 }}>
        <Box>
          <Typography variant="subtitle2" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700 }}>
            Inspect Live Ticketing URL (BucketSeat MCP)
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Paste an Atom Tickets, Fandango, Alamo, Ticketmaster, or StubHub seat-map URL to load live open seats into 3D / VR / MR.
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 0.6, flexWrap: 'wrap' }}>
          <Chip
            size="small"
            clickable
            variant="outlined"
            label="Try demo://cinema"
            data-testid="mcp-demo-cinema"
            onClick={() => void inspectUrl('demo://cinema')}
          />
          <Chip
            size="small"
            clickable
            variant="outlined"
            label="Try demo://concert"
            data-testid="mcp-demo-concert"
            onClick={() => void inspectUrl('demo://concert')}
          />
        </Box>
      </Box>

      <Box
        component="form"
        onSubmit={(e) => {
          e.preventDefault();
          void inspectUrl(url);
        }}
        sx={{ display: 'flex', gap: 1, flexWrap: { xs: 'wrap', sm: 'nowrap' }, alignItems: 'center' }}
      >
        <TextField
          size="small"
          fullWidth
          placeholder="https://www.atomtickets.com/... or https://www.fandango.com/..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          slotProps={{ htmlInput: { 'aria-label': 'Live ticketing URL' } }}
        />
        <FormControl size="small" sx={{ minWidth: 140, flexShrink: 0 }}>
          <InputLabel id="mcp-mode-label">Session</InputLabel>
          <Select
            labelId="mcp-mode-label"
            label="Session"
            value={sessionMode}
            onChange={(e) => setSessionMode(e.target.value as SessionMode)}
          >
            <MenuItem value="auto">Auto (Hybrid)</MenuItem>
            <MenuItem value="cdp">Chrome CDP</MenuItem>
            <MenuItem value="playwright">Playwright</MenuItem>
            <MenuItem value="api_only">API Only</MenuItem>
          </Select>
        </FormControl>
        <Button
          type="submit"
          variant="contained"
          disabled={loading || !url.trim()}
          data-testid="mcp-inspect-submit"
          sx={{ flexShrink: 0, whiteSpace: 'nowrap', borderRadius: 99, px: 2 }}
        >
          {loading ? 'Inspecting…' : 'Open in 3D'}
        </Button>
      </Box>

      {feedback && (
        <Alert
          severity={feedback.severity}
          sx={{ mt: 1.25, borderRadius: 2 }}
          action={
            feedback.bookingUrl ? (
              <Button
                size="small"
                color="inherit"
                component="a"
                href={feedback.bookingUrl}
                target="_blank"
                rel="noreferrer"
              >
                Open Site ↗
              </Button>
            ) : undefined
          }
        >
          {feedback.text}
        </Alert>
      )}
    </Paper>
  );
}
