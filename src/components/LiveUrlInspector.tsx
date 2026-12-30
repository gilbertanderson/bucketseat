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
import type { AggregatedOccurrence } from '../../shared/schema';
import {
  MCP_TOKEN_STORAGE_KEY,
  MCP_URL_STORAGE_KEY,
  resolveOmniboxInput,
} from '../data/mcpClient';

type SessionMode = 'auto' | 'cdp' | 'playwright' | 'api_only';

const SAMPLE_SPURS_URL =
  'https://www.stubhub.com/san-antonio-spurs-san-antonio-tickets-12-27-2026/event/161713862/?quantity=2&sections=149077&ticketClasses=329';

export interface OpenTicketingTab {
  tabId: string;
  title: string;
  url: string;
  providerId: string;
  providerName: string;
  venueTemplate: string;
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
  existingOccurrences?: AggregatedOccurrence[];
  onLoadedOccurrence: (occ: AggregatedOccurrence, initialSection?: string | null) => void;
  onMatchedOccurrence?: (occurrenceId: string, initialSection?: string | null) => void;
}

/**
 * Live Ticketing URL / Flight / Train / BucketSeat MCP v2 Inspector (strictly read-only):
 * Connects to your reusable `bucketseat-mcp` FastAPI bridge when configured, with deterministic
 * offline fallback for demo:// fixtures, flights, trains, and standardized sports bowl previews.
 */
export function LiveUrlInspector({ partySize, existingOccurrences, onLoadedOccurrence, onMatchedOccurrence }: Props) {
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

  const effectiveBridge = bridgeUrl.trim().replace(/\/$/, '');

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiToken.trim()) h.Authorization = `Bearer ${apiToken.trim()}`;
    return h;
  }, [apiToken]);

  const fetchOpenTabs = useCallback(async () => {
    if (!effectiveBridge) return;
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
    if (effectiveBridge && apiToken.trim()) {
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

    try {
      const result = await resolveOmniboxInput(clean, {
        partySize,
        bridgeUrl: effectiveBridge,
        apiToken,
        sessionMode: overrideMode ?? sessionMode,
        existingOccurrences,
      });

      if (result.ok && result.occurrence) {
        setFeedback({ severity: result.severity, text: result.message || 'Loaded seat map.', bookingUrl: result.bookingUrl });
        onLoadedOccurrence(result.occurrence, result.initialSection ?? null);
        return;
      }
      if (result.ok && result.matchedOccurrenceId && onMatchedOccurrence) {
        setFeedback({ severity: result.severity, text: result.message || 'Opened matching venue.', bookingUrl: result.bookingUrl });
        onMatchedOccurrence(result.matchedOccurrenceId, result.initialSection ?? null);
        return;
      }

      setFeedback({
        severity: result.severity,
        text: result.message || 'Could not resolve input.',
        bookingUrl: result.bookingUrl || (clean.startsWith('http') ? clean : undefined),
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
            Live Seat Lookup (BucketSeat MCP v2 · Read-Only)
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Paste a StubHub/Ticketmaster/Alamo URL, flight code (DL402), or train number (Acela 2154) — or 1-tap an open tab.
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
            variant="outlined"
            label="Try DL402"
            data-testid="mcp-demo-flight"
            onClick={() => void inspectUrl('DL402')}
          />
          <Chip
            size="small"
            clickable
            variant="outlined"
            label="Try Acela 2154"
            data-testid="mcp-demo-train"
            onClick={() => void inspectUrl('Acela 2154')}
          />
          <Chip
            size="small"
            clickable
            variant="outlined"
            label="Try Spurs URL"
            data-testid="mcp-demo-spurs"
            onClick={() => void inspectUrl(SAMPLE_SPURS_URL)}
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
          placeholder="Ticket URL, DL402, Acela 2154, or demo://cinema"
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
