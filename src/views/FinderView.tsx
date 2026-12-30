import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Collapse from '@mui/material/Collapse';
import Container from '@mui/material/Container';
import CssBaseline from '@mui/material/CssBaseline';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { ThemeProvider } from '@mui/material/styles';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { AggregatedOccurrence, Category } from '../../shared/schema';
import { filterAndSortOccurrences, useAggregatorStore, type SortBy, type ViewMode } from '../aggregatorStore';
import { DateHeatStrip } from '../components/DateHeatStrip';
import {
  ListIcon,
  MapPinIcon,
  MoonIcon,
  SlidersIcon,
  SpatialGlassesIcon,
  StarIcon,
  SunIcon,
} from '../components/HorizonIcons';
import { consumeMcpLaunchParams, LiveUrlInspector } from '../components/LiveUrlInspector';
import { OccurrenceCard } from '../components/OccurrenceCard';
import { SourceBar } from '../components/SourceBar';
import { SplitSeatStudio } from '../components/SplitSeatStudio';
import { VenueMapView } from '../components/VenueMapView';
import { WatchlistDrawer } from '../components/WatchlistDrawer';
import {
  detectOmniboxIntent,
  MCP_TOKEN_STORAGE_KEY,
  MCP_URL_STORAGE_KEY,
  resolveOmniboxInput,
} from '../data/mcpClient';
import type { VenueId } from '../data/venue';
import { getMuiTheme } from '../design/muiTheme';
import { prefersDeviceMotionLook, requestSeatMotionPermission } from '../scene/seatLook';
import { useStore } from '../store';

const ImmersiveVenue = lazy(() => import('../immersive/ImmersiveVenue'));

const CATEGORIES: Array<{ value: 'all' | Category; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'concert', label: 'Concerts' },
  { value: 'live_theater', label: 'Theater' },
  { value: 'sports', label: 'Sports' },
  { value: 'flight', label: 'Flights' },
  { value: 'train', label: 'Trains' },
];

interface Props {
  onOpenHall?: () => void;
}

function FinderContent({ onOpenHall: _onOpenHall }: Props) {
  const themeMode = useAggregatorStore((s) => s.themeMode);
  const surfaceStyle = useAggregatorStore((s) => s.surfaceStyle);
  const query = useAggregatorStore((s) => s.query);
  const viewMode = useAggregatorStore((s) => s.viewMode);
  const sortBy = useAggregatorStore((s) => s.sortBy);
  const loading = useAggregatorStore((s) => s.loading);
  const response = useAggregatorStore((s) => s.response);
  const activeOccurrenceId = useAggregatorStore((s) => s.activeOccurrenceId);
  const activeOfferId = useAggregatorStore((s) => s.activeOfferId);
  const selectedSeatIds = useAggregatorStore((s) => s.selectedSeatIds);
  const activeSportsSection = useAggregatorStore((s) => s.activeSportsSection);
  const zoomedSeatId = useAggregatorStore((s) => s.zoomedSeatId);
  const compareSeatIds = useAggregatorStore((s) => s.compareSeatIds);
  const hudHidden = useAggregatorStore((s) => s.hudHidden);
  const watchlistIds = useAggregatorStore((s) => s.watchlistIds);

  const setThemeMode = useAggregatorStore((s) => s.setThemeMode);
  const setSurfaceStyle = useAggregatorStore((s) => s.setSurfaceStyle);
  const updateQuery = useAggregatorStore((s) => s.updateQuery);
  const setViewMode = useAggregatorStore((s) => s.setViewMode);
  const setSortBy = useAggregatorStore((s) => s.setSortBy);
  const search = useAggregatorStore((s) => s.search);
  const openOccurrence = useAggregatorStore((s) => s.openOccurrence);
  const injectLiveOccurrence = useAggregatorStore((s) => s.injectLiveOccurrence);
  const closeOccurrence = useAggregatorStore((s) => s.closeOccurrence);
  const selectSeatStore = useAggregatorStore((s) => s.selectSeat);
  const selectSeat = (seatId: string) => {
    if (prefersDeviceMotionLook()) void requestSeatMotionPermission();
    selectSeatStore(seatId);
  };
  const pickBestSeatsStore = useAggregatorStore((s) => s.pickBestSeats);
  const pickBestSeats = () => {
    if (prefersDeviceMotionLook()) void requestSeatMotionPermission();
    pickBestSeatsStore();
  };
  const exitSeatZoom = useAggregatorStore((s) => s.exitSeatZoom);
  const toggleCompareSeat = useAggregatorStore((s) => s.toggleCompareSeat);
  const setHudHidden = useAggregatorStore((s) => s.setHudHidden);
  const toggleWatchlist = useAggregatorStore((s) => s.toggleWatchlist);

  const [mcpOpen, setMcpOpen] = useState(() => consumeMcpLaunchParams().hadLaunchParams);
  const [filtersOpen, setFiltersOpen] = useState(mcpOpen);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [lastListMode, setLastListMode] = useState<'by_show' | 'by_venue'>('by_show');
  const [venueOpen, setVenueOpen] = useState(false);
  const [omniboxLoading, setOmniboxLoading] = useState(false);
  const [omniboxFeedback, setOmniboxFeedback] = useState<{
    severity: 'success' | 'info' | 'warning' | 'error';
    text: string;
    bookingUrl?: string;
  } | null>(null);

  const openVenue3D = useCallback(
    (occ: AggregatedOccurrence) => {
      const offer = occ.offers.find((o) => o.minPrice != null) ?? occ.offers[0];
      const base = Math.max(25, Math.round(offer?.minPrice ?? 65));
      const venueId: VenueId =
        occ.category === 'concert' || occ.category === 'live_theater'
          ? 'hall'
          : occ.venue.venueTemplate === 'arena'
            ? 'arena'
            : occ.venue.venueTemplate === 'stadium'
              ? 'stadium'
              : 'hall';
      const when = new Date(occ.startsAtLocal).toLocaleString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
      closeOccurrence();
      useStore.getState().openExternal(
        {
          title: occ.title,
          kind: occ.category === 'concert' ? 'Concert' : 'Live theater',
          when,
          venueName: occ.venue.name,
          bookingUrl: offer?.bookingUrl ?? offer?.source.sourceUrl ?? 'https://seatgeek.com/',
          bookingLabel: offer?.source.fullName ?? 'Provider',
          source: offer?.source,
          prices: {
            value: base,
            standard: Math.round(base * 1.45),
            premium: Math.round(base * 2.15),
            floor: Math.round(base * 3.1),
          },
        },
        venueId,
        query.partySize,
      );
      setVenueOpen(true);
    },
    [closeOccurrence, query.partySize],
  );

  const closeVenue3D = useCallback(() => {
    setVenueOpen(false);
    useStore.getState().closeExternal();
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeMode);
  }, [themeMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-surface', surfaceStyle);
  }, [surfaceStyle]);

  useEffect(() => {
    void search();
  }, [search]);

  const filtered = useMemo(
    () => filterAndSortOccurrences(response.occurrences, query, sortBy),
    [response.occurrences, query, sortBy],
  );

  const groups = useMemo(() => {
    const map = new Map<string, AggregatedOccurrence[]>();
    const groupMode = viewMode === 'map' ? lastListMode : viewMode;
    for (const occ of filtered) {
      const key = groupMode === 'by_show' ? `${occ.category}::${occ.title}` : `venue::${occ.venue.id}`;
      const list = map.get(key) ?? [];
      list.push(occ);
      map.set(key, list);
    }
    return [...map.values()];
  }, [filtered, viewMode, lastListMode]);

  const watchedOccurrences = useMemo(
    () => response.occurrences.filter((o) => watchlistIds.includes(o.id)),
    [response.occurrences, watchlistIds],
  );

  const activeStudioTarget = useMemo(() => {
    if (!activeOccurrenceId || !zoomedSeatId) return null;
    const occ = response.occurrences.find((o) => o.id === activeOccurrenceId);
    if (!occ) return null;
    const offer = occ.offers.find((o) => o.providerId === activeOfferId) ?? occ.offers[0];
    if (!offer?.seatMap) return null;
    return { occ, offer, zoomedSeatId };
  }, [activeOccurrenceId, activeOfferId, zoomedSeatId, response.occurrences]);

  const suggestedDay = useMemo(() => {
    if (filtered.length > 0 || !query.dateKey) return null;
    return response.days.find((d) => d.dateKey !== query.dateKey && d.goodSeatsCount > 0) ?? null;
  }, [filtered.length, query.dateKey, response.days]);

  const activeFilterCount =
    (query.onlyAvailable ? 1 : 0) +
    (query.requireTogether ? 1 : 0) +
    (query.skipFrontRow ? 1 : 0) +
    (!query.includeUnverified ? 1 : 0);

  const isMapView = viewMode === 'map';

  const omniboxIntent = useMemo(() => detectOmniboxIntent(query.query), [query.query]);

  const handleMatchedOccurrence = useCallback(
    (occurrenceId: string, initialSection?: string | null) => {
      const target = response.occurrences.find((o) => o.id === occurrenceId);
      if (!target) return;
      if (query.category !== 'all' && query.category !== target.category) {
        updateQuery({ category: 'all' });
      }
      if (query.query) updateQuery({ query: '' });
      if (query.dateKey) updateQuery({ dateKey: undefined });
      if (viewMode === 'map' && target.category === 'sports') {
        setViewMode(lastListMode);
      }
      openOccurrence(occurrenceId, target.offers[0]?.providerId, initialSection ?? null);
    },
    [response.occurrences, query.category, query.query, query.dateKey, updateQuery, viewMode, lastListMode, setViewMode, openOccurrence],
  );

  const handleOmniboxJump = useCallback(async () => {
    const clean = query.query.trim();
    if (!clean) return;
    setOmniboxLoading(true);
    setOmniboxFeedback(null);
    let savedBridge = (import.meta.env.VITE_MCP_BRIDGE_URL as string | undefined) || '';
    let savedToken = '';
    try {
      savedBridge = localStorage.getItem(MCP_URL_STORAGE_KEY) || savedBridge;
      savedToken = localStorage.getItem(MCP_TOKEN_STORAGE_KEY) || '';
    } catch {
      // ignore storage errors
    }
    try {
      const result = await resolveOmniboxInput(clean, {
        partySize: query.partySize,
        bridgeUrl: savedBridge,
        apiToken: savedToken,
        existingOccurrences: response.occurrences,
      });
      if (result.ok && result.occurrence) {
        injectLiveOccurrence(result.occurrence, true, result.initialSection ?? null);
        setOmniboxFeedback(
          result.message
            ? { severity: result.severity, text: result.message, bookingUrl: result.bookingUrl }
            : null,
        );
        return;
      }
      if (result.ok && result.matchedOccurrenceId) {
        handleMatchedOccurrence(result.matchedOccurrenceId, result.initialSection ?? null);
        setOmniboxFeedback(
          result.message
            ? { severity: result.severity, text: result.message, bookingUrl: result.bookingUrl }
            : null,
        );
        return;
      }
      setOmniboxFeedback({
        severity: result.severity,
        text: result.message || 'Could not resolve this input.',
        bookingUrl: result.bookingUrl,
      });
    } finally {
      setOmniboxLoading(false);
    }
  }, [query.query, query.partySize, response.occurrences, injectLiveOccurrence, handleMatchedOccurrence]);

  const handleSelectListMode = (mode: 'by_show' | 'by_venue') => {
    setLastListMode(mode);
    setViewMode(mode);
  };

  return (
    <Box
      data-testid="finder-view"
      data-surface={surfaceStyle}
      sx={{ minHeight: '100vh', bgcolor: 'background.default', color: 'text.primary', pb: 6 }}
    >
      {/* Single-row 56px sticky bar — zero wrapping even on 390px mobile */}
      <AppBar
        position="sticky"
        color="default"
        elevation={0}
        className="bs-topbar"
        sx={{ borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}
      >
        <Container maxWidth="md">
          <Toolbar disableGutters sx={{ minHeight: 56, gap: 0.75, justifyContent: 'space-between' }}>
            <Typography
              variant="h6"
              component="h1"
              sx={{
                fontFamily: 'var(--font-display)',
                fontWeight: 700,
                letterSpacing: '-0.02em',
                fontSize: { xs: 17, sm: 20 },
                flexShrink: 0,
              }}
            >
              Bucket<Box component="span" sx={{ color: 'primary.main' }}>Seat</Box>
            </Typography>

            {/* Primary List | Map segmented pill */}
            <Box
              component="nav"
              aria-label="Result view"
              className="bs-segmented"
              sx={{
                display: 'inline-flex',
                p: 0.35,
                gap: 0.3,
                borderRadius: 99,
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'background.default',
              }}
            >
              <Button
                size="small"
                variant={!isMapView ? 'contained' : 'text'}
                aria-pressed={!isMapView}
                data-testid="view-list"
                onClick={() => setViewMode(lastListMode)}
                sx={{
                  minHeight: 34,
                  minWidth: 0,
                  px: { xs: 1.15, sm: 1.65 },
                  gap: 0.6,
                  borderRadius: 99,
                  fontSize: 13,
                  color: !isMapView ? undefined : 'text.secondary',
                }}
              >
                <ListIcon size={14} />
                List
              </Button>
              <Button
                size="small"
                variant={isMapView ? 'contained' : 'text'}
                aria-pressed={isMapView}
                data-testid="view-map"
                onClick={() => setViewMode('map')}
                sx={{
                  minHeight: 34,
                  minWidth: 0,
                  px: { xs: 1.15, sm: 1.65 },
                  gap: 0.6,
                  borderRadius: 99,
                  fontSize: 13,
                  color: isMapView ? undefined : 'text.secondary',
                }}
              >
                <MapPinIcon size={14} />
                Map
              </Button>
            </Box>

            {/* Compact Horizon OS action cluster: Watchlist, Spatial HUD toggle, Light/Dark toggle */}
            <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
              <Button
                size="small"
                variant={watchlistIds.length > 0 ? 'contained' : 'outlined'}
                onClick={() => setWatchlistOpen(true)}
                data-testid="open-watchlist"
                aria-label={`Open watchlist (${watchlistIds.length} saved)`}
                sx={{
                  minWidth: 38,
                  minHeight: 38,
                  px: watchlistIds.length > 0 ? 1.1 : 0.85,
                  gap: 0.45,
                  borderColor: 'divider',
                  borderRadius: 99,
                  fontSize: 13,
                }}
              >
                <StarIcon size={15} filled={watchlistIds.length > 0} />
                {watchlistIds.length > 0 ? watchlistIds.length : null}
              </Button>
              <Button
                size="small"
                variant={surfaceStyle === 'hud' ? 'contained' : 'outlined'}
                onClick={() => setSurfaceStyle(surfaceStyle === 'hud' ? 'editorial' : 'hud')}
                data-testid="toggle-surface"
                aria-pressed={surfaceStyle === 'hud'}
                aria-label={surfaceStyle === 'hud' ? 'Switch to editorial surface' : 'Switch to Meta Horizon spatial HUD surface'}
                sx={{
                  minWidth: 42,
                  minHeight: 38,
                  px: { xs: 0.9, sm: 1.15 },
                  gap: 0.5,
                  borderColor: 'divider',
                  borderRadius: 99,
                  fontSize: 12,
                  fontFamily: 'var(--font-mono)',
                  fontWeight: 600,
                }}
              >
                <SpatialGlassesIcon size={15} />
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>HUD</Box>
              </Button>
              <Button
                size="small"
                variant="outlined"
                onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
                data-testid="toggle-theme"
                aria-label={`Switch to ${themeMode === 'dark' ? 'light' : 'dark'} theme`}
                sx={{ minWidth: 38, minHeight: 38, px: 0.85, borderColor: 'divider', borderRadius: 99 }}
              >
                {themeMode === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
              </Button>
            </Box>
          </Toolbar>
        </Container>
      </AppBar>

      <Container maxWidth="md" sx={{ pt: 2 }}>
        {/* Visible single-row horizontally scrollable category strip (All, Movies, Concerts, Theater, Flights, Trains) */}
        <Box
          sx={{
            display: 'flex',
            gap: 0.75,
            overflowX: 'auto',
            flexWrap: 'nowrap',
            scrollbarWidth: 'none',
            pb: 1.25,
            maxWidth: '100%',
            '&::-webkit-scrollbar': { display: 'none' },
          }}
          role="tablist"
          aria-label="Categories"
        >
          {CATEGORIES.map((c) => {
            const active = query.category === c.value;
            return (
              <Chip
                key={c.value}
                role="tab"
                aria-selected={active}
                clickable
                label={c.label}
                color={active ? 'primary' : 'default'}
                variant={active ? 'filled' : 'outlined'}
                onClick={() => updateQuery({ category: c.value })}
                sx={{ minHeight: 36, px: 0.75, fontWeight: 600, borderRadius: 99, flexShrink: 0 }}
              />
            );
          })}
        </Box>

        {/* Keep the search and key view switcher visible; secondary controls live in Filters. */}
        <Paper variant="outlined" className="bs-glass-panel" sx={{ p: 1.25, mb: 1.75, borderRadius: 3 }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'minmax(0, 1fr) 130px 125px auto' },
              gap: 1,
              alignItems: 'center',
            }}
          >
            <TextField
              size="small"
              fullWidth
              placeholder="Search shows, paste a ticket URL, or enter DL402 / Acela 2154…"
              value={query.query}
              onChange={(e) => {
                updateQuery({ query: e.target.value });
                if (omniboxFeedback) setOmniboxFeedback(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && omniboxIntent.kind !== 'search_query') {
                  e.preventDefault();
                  void handleOmniboxJump();
                }
              }}
              slotProps={{ htmlInput: { 'aria-label': 'Search movies, concerts, sports, flights, or trains' } }}
              sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' }, minWidth: 0 }}
            />
            <TextField
              label="ZIP / Area"
              size="small"
              fullWidth
              value={query.postalCode}
              onChange={(e) => updateQuery({ postalCode: e.target.value })}
              slotProps={{ htmlInput: { 'aria-label': 'Postal code' } }}
            />
            <FormControl size="small" fullWidth>
              <InputLabel id="party-label">Seats</InputLabel>
              <Select
                labelId="party-label"
                label="Seats"
                value={query.partySize}
                onChange={(e) => updateQuery({ partySize: Number(e.target.value) })}
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <MenuItem key={n} value={n}>{n} {n === 1 ? 'seat' : 'seats'}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <Button
              variant={filtersOpen ? 'contained' : 'outlined'}
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              data-testid="toggle-filters"
              sx={{
                gridColumn: { xs: '1 / -1', sm: 'auto' },
                flexShrink: 0,
                whiteSpace: 'nowrap',
                gap: 0.75,
                borderColor: 'divider',
                borderRadius: surfaceStyle === 'hud' ? 99 : undefined,
              }}
            >
              <SlidersIcon size={14} />
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Button>
          </Box>

          {omniboxIntent.kind !== 'search_query' && (
            <Box
              data-testid="omnibox-resolve-bar"
              sx={{
                mt: 1,
                pt: 1,
                borderTop: '1px solid',
                borderColor: 'divider',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1,
                flexWrap: 'wrap',
              }}
            >
              <Chip
                size="small"
                variant="outlined"
                color={omniboxIntent.kind === 'f1_excluded' ? 'warning' : 'primary'}
                label={omniboxIntent.label}
                sx={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}
              />
              <Button
                size="small"
                variant="contained"
                data-testid="omnibox-jump-btn"
                disabled={omniboxLoading}
                onClick={() => void handleOmniboxJump()}
                sx={{ borderRadius: 99, px: 1.75, flexShrink: 0 }}
              >
                {omniboxLoading ? 'Resolving…' : omniboxIntent.ctaLabel}
              </Button>
            </Box>
          )}

          {omniboxFeedback && (
            <Alert
              severity={omniboxFeedback.severity}
              data-testid="omnibox-feedback"
              onClose={() => setOmniboxFeedback(null)}
              sx={{ mt: 1, borderRadius: 2 }}
              action={
                omniboxFeedback.bookingUrl ? (
                  <Button
                    size="small"
                    color="inherit"
                    component="a"
                    href={omniboxFeedback.bookingUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open Site ↗
                  </Button>
                ) : undefined
              }
            >
              {omniboxFeedback.text}
            </Alert>
          )}

          <Collapse in={filtersOpen}>
            <Box sx={{ pt: 1.75, mt: 1.5, borderTop: '1px solid', borderColor: 'divider', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 1, flexWrap: 'wrap' }}>
                <Chip
                  clickable
                  label="Live URL"
                  color={mcpOpen ? 'primary' : 'default'}
                  variant={mcpOpen ? 'filled' : 'outlined'}
                  data-testid="toggle-mcp-inspector"
                  aria-expanded={mcpOpen}
                  onClick={() => setMcpOpen((v) => !v)}
                  sx={{ minHeight: 36, px: 0.75, fontWeight: 600, borderRadius: 99, fontFamily: 'var(--font-mono)', fontSize: 12 }}
                />
              </Box>
              <Collapse in={mcpOpen} unmountOnExit>
                <LiveUrlInspector
                  partySize={query.partySize}
                  existingOccurrences={response.occurrences}
                  onLoadedOccurrence={(occ, initialSection) => {
                    injectLiveOccurrence(occ, true, initialSection ?? null);
                  }}
                  onMatchedOccurrence={handleMatchedOccurrence}
                />
              </Collapse>
              <DateHeatStrip
                days={response.days}
                selectedDateKey={query.dateKey}
                onSelectDate={(dateKey) => updateQuery({ dateKey })}
              />
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.25 }}>
                <FormControl size="small">
                  <InputLabel id="radius-label">Radius</InputLabel>
                  <Select
                    labelId="radius-label"
                    label="Radius"
                    value={query.radiusMiles}
                    onChange={(e) => updateQuery({ radiusMiles: Number(e.target.value) })}
                  >
                    {[5, 10, 15, 25, 50].map((mi) => (
                      <MenuItem key={mi} value={mi}>{mi} mi</MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControl size="small">
                  <InputLabel id="sort-label">Sort</InputLabel>
                  <Select
                    labelId="sort-label"
                    label="Sort"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortBy)}
                  >
                    <MenuItem value="best_seats">Best seats</MenuItem>
                    <MenuItem value="soonest">Soonest</MenuItem>
                    <MenuItem value="lowest_price">Lowest price</MenuItem>
                    <MenuItem value="closest">Closest</MenuItem>
                  </Select>
                </FormControl>
              </Box>

              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                  <Chip
                    clickable
                    size="small"
                    color={query.onlyAvailable ? 'primary' : 'default'}
                    variant={query.onlyAvailable ? 'filled' : 'outlined'}
                    label={query.onlyAvailable ? '✓ Only available' : 'Include sold out'}
                    onClick={() => updateQuery({ onlyAvailable: !query.onlyAvailable })}
                  />
                  <Chip
                    clickable
                    size="small"
                    color={query.requireTogether ? 'primary' : 'default'}
                    variant={query.requireTogether ? 'filled' : 'outlined'}
                    label={query.requireTogether ? `✓ ${query.partySize}+ together` : 'Any seats'}
                    onClick={() => updateQuery({ requireTogether: !query.requireTogether })}
                  />
                  <Chip
                    clickable
                    size="small"
                    color={query.skipFrontRow ? 'primary' : 'default'}
                    variant={query.skipFrontRow ? 'filled' : 'outlined'}
                    label={query.skipFrontRow ? '✓ Skip front row' : 'Skip front row'}
                    onClick={() => updateQuery({ skipFrontRow: !query.skipFrontRow })}
                  />
                  <Chip
                    clickable
                    size="small"
                    color={query.includeUnverified ? 'primary' : 'default'}
                    variant={query.includeUnverified ? 'filled' : 'outlined'}
                    label={query.includeUnverified ? '✓ Include schedule-only' : 'Verified only'}
                    onClick={() => updateQuery({ includeUnverified: !query.includeUnverified })}
                  />
                </Box>

                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={isMapView ? lastListMode : viewMode}
                  onChange={(_, v: ViewMode | null) => {
                    if (v === 'by_show' || v === 'by_venue') handleSelectListMode(v);
                  }}
                  aria-label="Group results by"
                >
                  <ToggleButton value="by_show" sx={{ minHeight: 34, py: 0 }}>By show</ToggleButton>
                  <ToggleButton value="by_venue" sx={{ minHeight: 34, py: 0 }}>By venue</ToggleButton>
                </ToggleButtonGroup>
              </Box>
            </Box>
          </Collapse>
        </Paper>

        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1.5 }}>
          <Typography variant="body2" color="text.secondary">
            {filtered.length} {filtered.length === 1 ? 'option' : 'options'}
          </Typography>
          <Button
            size="small"
            variant="text"
            onClick={() => setSourcesOpen((open) => !open)}
            aria-expanded={sourcesOpen}
            data-testid="toggle-sources"
            sx={{ minHeight: 36, color: 'text.secondary' }}
          >
            Data sources
          </Button>
        </Box>
        <Collapse in={sourcesOpen} unmountOnExit>
          <SourceBar providers={response.providers} mode={response.mode} />
        </Collapse>

        {filtered.length === 0 ? (
          <Alert
            severity="info"
            action={
              suggestedDay ? (
                <Button color="inherit" size="small" onClick={() => updateQuery({ dateKey: suggestedDay.dateKey })}>
                  Switch to {suggestedDay.label}
                </Button>
              ) : (
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => updateQuery({ dateKey: undefined, skipFrontRow: false, onlyAvailable: false, query: '' })}
                >
                  Reset filters
                </Button>
              )
            }
          >
            {suggestedDay
              ? `No openings match on this date. ${suggestedDay.label} has ${suggestedDay.goodSeatsCount} options with open seats.`
              : 'No matching shows or venues for these filters.'}
          </Alert>
        ) : isMapView ? (
          <VenueMapView
            postalCode={query.postalCode}
            radiusMiles={query.radiusMiles}
            occurrences={filtered}
            partySize={query.partySize}
            activeOccurrenceId={activeOccurrenceId}
            activeOfferId={activeOfferId}
            selectedSeatIds={selectedSeatIds}
            activeSportsSection={activeSportsSection}
            zoomedSeatId={zoomedSeatId}
            watchlistIds={watchlistIds}
            onOpenOccurrence={openOccurrence}
            onCloseOccurrence={closeOccurrence}
            onSelectSeat={selectSeat}
            onPickBest={pickBestSeats}
            onExitZoom={exitSeatZoom}
            onToggleWatchlist={toggleWatchlist}
            onOpenVenue3D={openVenue3D}
          />
        ) : (
          groups.map((list) => {
            const first = list[0];
            const cardTitle = viewMode === 'by_show' ? first.title : first.venue.name;
            const cardSubtitle = viewMode === 'by_show' ? first.subtitle : `${first.venue.address} · ${first.venue.city}, ${first.venue.state}`;
            return (
              <OccurrenceCard
                key={viewMode === 'by_show' ? `${first.category}-${first.title}` : first.venue.id}
                title={cardTitle}
                subtitle={cardSubtitle}
                rating={viewMode === 'by_show' ? first.rating : undefined}
                runtimeMinutes={viewMode === 'by_show' ? first.runtimeMinutes : undefined}
                occurrences={list}
                partySize={query.partySize}
                activeOccurrenceId={activeOccurrenceId}
                activeOfferId={activeOfferId}
                selectedSeatIds={selectedSeatIds}
                activeSportsSection={activeSportsSection}
                zoomedSeatId={zoomedSeatId}
                compareSeatIds={compareSeatIds}
                watchlistIds={watchlistIds}
                onOpenOccurrence={openOccurrence}
                onCloseOccurrence={closeOccurrence}
                onSelectSeat={selectSeat}
                onPickBest={pickBestSeats}
                onExitZoom={exitSeatZoom}
                onToggleWatchlist={toggleWatchlist}
                onOpenVenue3D={openVenue3D}
              />
            );
          })
        )}
      </Container>

      {/* Persistent Watchlist Slide-Over Drawer */}
      <WatchlistDrawer
        open={watchlistOpen}
        watched={watchedOccurrences}
        loading={loading}
        onClose={() => setWatchlistOpen(false)}
        onRefresh={() => void search()}
        onRemove={toggleWatchlist}
        onInspectSeats={(occId, offerId) => {
          openOccurrence(occId, offerId);
          pickBestSeats();
        }}
      />

      {/* Full-viewport 70/30 Split-Screen 3D & WebXR Studio triggered the instant any seat is picked */}
      {activeStudioTarget && (
        <SplitSeatStudio
          occurrence={activeStudioTarget.occ}
          offer={activeStudioTarget.offer}
          partySize={query.partySize}
          selectedSeatIds={selectedSeatIds}
          zoomedSeatId={activeStudioTarget.zoomedSeatId}
          compareSeatIds={compareSeatIds}
          hudHidden={hudHidden}
          onSelectSeat={selectSeat}
          onPickBest={pickBestSeats}
          onExitZoom={exitSeatZoom}
          onCloseStudio={closeOccurrence}
          onToggleCompare={toggleCompareSeat}
          onToggleHudHidden={() => setHudHidden(!hudHidden)}
          onOpenVenue3D={
            activeStudioTarget.occ.category === 'concert' || activeStudioTarget.occ.category === 'live_theater'
              ? () => openVenue3D(activeStudioTarget.occ)
              : undefined
          }
        />
      )}

      {/* Optional full-scale 3D Concert Hall / Arena / Stadium viewer with live stage broadcast & VR/MR */}
      {venueOpen && (
        <Suspense fallback={null}>
          <ImmersiveVenue onClose={closeVenue3D} />
        </Suspense>
      )}
    </Box>
  );
}

export default function FinderView(props: Props) {
  const themeMode = useAggregatorStore((s) => s.themeMode);
  const theme = useMemo(() => getMuiTheme(themeMode), [themeMode]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <FinderContent {...props} />
    </ThemeProvider>
  );
}
