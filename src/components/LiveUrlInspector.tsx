import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Collapse from '@mui/material/Collapse';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState } from 'react';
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

const MCP_URL_STORAGE_KEY = 'bucketseat.mcp.bridgeUrl.v1';
const MCP_TOKEN_STORAGE_KEY = 'bucketseat.mcp.token.v1';

export interface OpenTicketingTab {
  tabId: string;
  title: string;
  url: string;
  providerId: string;
  providerName: string;
  venueTemplate: string;
}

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

/**
 * Consume `?mcp=https://...&token=...` from the launch URL (for 1-tap Meta VR & Meta Glasses setup),
 * persist to localStorage, and strip the secret token from the visible address bar.
 */
export function consumeMcpLaunchParams(): { bridgeUrl: string; token: string; hadLaunchParams: boolean } {
  let savedUrl = '';
  let savedToken = '';
  try {
    savedUrl = localStorage.getItem(MCP_URL_STORAGE_KEY) || '';
    savedToken = localStorage.getItem(MCP_TOKEN_STORAGE_KEY) || '';
  } catch {
    // ignore storage errors in private browsing
  }
  if (typeof window === 'undefined') {
    return { bridgeUrl: savedUrl, token: savedToken, hadLaunchParams: false };
  }
  const params = new URLSearchParams(window.location.search);
  const urlParam = params.get('mcp')?.trim();
  const tokenParam = params.get('token')?.trim();
  let hadLaunchParams = false;

  if (urlParam && /^https?:\/\//i.test(urlParam)) {
    savedUrl = urlParam.replace(/\/$/, '');
    hadLaunchParams = true;
    try {
      localStorage.setItem(MCP_URL_STORAGE_KEY, savedUrl);
    } catch {
      // ignore
    }
  }
  if (tokenParam) {
    savedToken = tokenParam;
    hadLaunchParams = true;
    try {
      localStorage.setItem(MCP_TOKEN_STORAGE_KEY, savedToken);
    } catch {
      // ignore
    }
  }
  if (hadLaunchParams) {
    params.delete('token');
    const cleanSearch = params.toString();
    const nextUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
  }
  return { bridgeUrl: savedUrl, token: savedToken, hadLaunchParams };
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
      address: 'Read-only live ticketing lookup',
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
 * Live Ticketing URL / BucketSeat MCP Inspector (strictly read-only):
 * Connects to your local `bucketseat-mcp` FastAPI bridge (via `?mcp=...&token=...` or `cloudflared` HTTPS tunnel)
 * so Web, Meta VR, and Meta Glasses can 1-tap open Atom, Fandango, Alamo, Ticketmaster, or StubHub tabs into 3D/XR.
 */
export function LiveUrlInspector({ partySize, onLoadedOccurrence }: Props) {
  const [url, setUrl] = useState('');
  const [sessionMode, setSessionMode] = useState<SessionMode>('auto');
  const [bridgeUrl, setBridgeUrl] = useState<string>(() => {
    const envBase = (import.meta.env.VITE_MCP_BRIDGE_URL as string | undefined) || '';
    try {
      return localStorage.getItem(MCP_URL_STORAGE_KEY) || envBase;
    } catch {
      return envBase;
    }
  });
  const [apiToken, setApiToken] = useState<string>(() => {
    try {
      return localStorage.getItem(MCP_TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openTabs, setOpenTabs] = useState<OpenTicketingTab[]>([]);
  const [tabsLoading, setTabsLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    severity: 'info' | 'warning' | 'error' | 'success';
    text: string;
    bookingUrl?: string;
  } | null>(null);

  const effectiveBridge = bridgeUrl.trim().replace(/\/$/, '') || (import.meta.env.DEV ? '' : null);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiToken.trim()) h.Authorization = `Bearer ${apiToken.trim()}`;
    return h;
  }, [apiToken]);

  const fetchOpenTabs = useCallback(async () => {
    if (effectiveBridge === null) return;
    setTabsLoading(true);
    try {
      const res = await fetch(`${effectiveBridge}/api/mcp/tabs`, { headers: authHeaders() });
      if (!res.ok) {
        setOpenTabs([]);
        return;
      }
      const data = (await res.json()) as { outcome?: string; tabs?: OpenTicketingTab[] };
      setOpenTabs(Array.isArray(data.tabs) ? data.tabs : []);
    } catch {
      setOpenTabs([]);
    } finally {
      setTabsLoading(false);
    }
  }, [effectiveBridge, authHeaders]);

  useEffect(() => {
    if (effectiveBridge !== null && apiToken.trim()) {
      void fetchOpenTabs();
    }
  }, [effectiveBridge, apiToken, fetchOpenTabs]);

  const saveBridgeSettings = () => {
    try {
      if (bridgeUrl.trim()) localStorage.setItem(MCP_URL_STORAGE_KEY, bridgeUrl.trim().replace(/\/$/, ''));
      else localStorage.removeItem(MCP_URL_STORAGE_KEY);
      if (apiToken.trim()) localStorage.setItem(MCP_TOKEN_STORAGE_KEY, apiToken.trim());
      else localStorage.removeItem(MCP_TOKEN_STORAGE_KEY);
    } catch {
      // ignore
    }
    setSettingsOpen(false);
    void fetchOpenTabs();
  };

  const inspectUrl = async (targetUrl: string, overrideMode?: SessionMode) => {
    const clean = targetUrl.trim();
    if (!clean) return;
    setUrl(clean);
    setLoading(true);
    setFeedback(null);

    // Offline / static GitHub Pages instant preview for explicit `demo://` fixtures
    if (clean.startsWith('demo://') && effectiveBridge === null) {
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

    if (effectiveBridge === null) {
      setLoading(false);
      setFeedback({
        severity: 'info',
        text: 'Connect your local bucketseat-mcp bridge (via Bridge Settings or ?mcp=https://...&token=... from cloudflared) for live Atom, Fandango, Alamo, Ticketmaster, and StubHub lookups on Meta VR & Meta Glasses.',
        bookingUrl: clean.startsWith('http') ? clean : undefined,
      });
      return;
    }

    try {
      const res = await fetch(`${effectiveBridge}/api/mcp/inspect`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ url: clean, partySize, sessionMode: overrideMode ?? sessionMode }),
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
        text: `Could not reach bucketseat-mcp bridge (${err instanceof Error ? err.message : 'offline'}). Start it with: bucketseat-mcp --transport bridge --port 8788`,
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
            Live Seat Lookup (BucketSeat MCP · Read-Only)
          </Typography>
          <Typography variant="caption" color="text.secondary">
            1-tap an open Atom, Fandango, Alamo, Ticketmaster, or StubHub tab — or paste a URL — to preview open seats in 3D / Meta VR / Meta Glasses.
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 0.6, flexWrap: 'wrap', alignItems: 'center' }}>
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
          <Chip
            size="small"
            clickable
            color={bridgeUrl ? 'primary' : 'default'}
            variant={settingsOpen ? 'filled' : 'outlined'}
            label={bridgeUrl ? 'Bridge Connected' : 'Bridge Settings'}
            data-testid="mcp-bridge-settings"
            onClick={() => setSettingsOpen((v) => !v)}
          />
        </Box>
      </Box>

      {/* 1-Tap Open Chrome CDP Ticketing Tabs (zero typing on Meta VR & Meta Glasses) */}
      {openTabs.length > 0 && (
        <Box sx={{ mb: 1.25, p: 1, borderRadius: 2, border: '1px solid', borderColor: 'divider' }} data-testid="mcp-open-tabs">
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
            <Typography variant="caption" sx={{ fontWeight: 700 }}>
              Open Ticketing Tabs ({openTabs.length}) · 1-tap to open in 3D
            </Typography>
            <Button size="small" onClick={() => void fetchOpenTabs()} disabled={tabsLoading} sx={{ minHeight: 28, fontSize: 11.5 }}>
              {tabsLoading ? 'Refreshing…' : 'Refresh'}
            </Button>
          </Box>
          <Box sx={{ display: 'flex', gap: 0.65, flexWrap: 'wrap' }}>
            {openTabs.map((tab) => (
              <Chip
                key={tab.tabId || tab.url}
                clickable
                color="primary"
                variant="outlined"
                label={`${tab.providerName}: ${tab.title.slice(0, 34)}`}
                onClick={() => void inspectUrl(tab.url, 'cdp')}
                sx={{ minHeight: 34, borderRadius: 99, fontWeight: 600 }}
              />
            ))}
          </Box>
        </Box>
      )}

      {/* Bridge URL & Token settings (persisted in localStorage, also auto-populated via ?mcp=...&token=...) */}
      <Collapse in={settingsOpen}>
        <Box
          sx={{
            mb: 1.25,
            p: 1.25,
            borderRadius: 2,
            border: '1px solid',
            borderColor: 'divider',
            display: 'flex',
            gap: 1,
            flexWrap: { xs: 'wrap', sm: 'nowrap' },
            alignItems: 'center',
          }}
        >
          <TextField
            size="small"
            fullWidth
            label="MCP Bridge URL (e.g. https://...trycloudflare.com)"
            value={bridgeUrl}
            onChange={(e) => setBridgeUrl(e.target.value)}
          />
          <TextField
            size="small"
            fullWidth
            type="password"
            label="Admin Token (Bearer)"
            value={apiToken}
            onChange={(e) => setApiToken(e.target.value)}
          />
          <Button variant="contained" size="small" onClick={saveBridgeSettings} sx={{ flexShrink: 0, borderRadius: 99, px: 2 }}>
            Save
          </Button>
        </Box>
      </Collapse>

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
