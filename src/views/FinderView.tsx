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
import { useEffect, useMemo, useState } from 'react';
import type { AggregatedOccurrence, Category } from '../../shared/schema';
import { filterAndSortOccurrences, useAggregatorStore, type SortBy, type ViewMode } from '../aggregatorStore';
import { DateHeatStrip } from '../components/DateHeatStrip';
import { OccurrenceCard } from '../components/OccurrenceCard';
import { SourceBar } from '../components/SourceBar';
import { getMuiTheme } from '../design/muiTheme';

const CATEGORIES: Array<{ value: 'all' | Category; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'concert', label: 'Concerts' },
  { value: 'live_theater', label: 'Theater' },
];

interface Props {
  onOpenHall: () => void;
}

function FinderContent({ onOpenHall }: Props) {
  const themeMode = useAggregatorStore((s) => s.themeMode);
  const query = useAggregatorStore((s) => s.query);
  const viewMode = useAggregatorStore((s) => s.viewMode);
  const sortBy = useAggregatorStore((s) => s.sortBy);
  const response = useAggregatorStore((s) => s.response);
  const activeOccurrenceId = useAggregatorStore((s) => s.activeOccurrenceId);
  const activeOfferId = useAggregatorStore((s) => s.activeOfferId);
  const selectedSeatIds = useAggregatorStore((s) => s.selectedSeatIds);
  const zoomedSeatId = useAggregatorStore((s) => s.zoomedSeatId);
  const watchlistIds = useAggregatorStore((s) => s.watchlistIds);

  const setThemeMode = useAggregatorStore((s) => s.setThemeMode);
  const updateQuery = useAggregatorStore((s) => s.updateQuery);
  const setViewMode = useAggregatorStore((s) => s.setViewMode);
  const setSortBy = useAggregatorStore((s) => s.setSortBy);
  const search = useAggregatorStore((s) => s.search);
  const openOccurrence = useAggregatorStore((s) => s.openOccurrence);
  const closeOccurrence = useAggregatorStore((s) => s.closeOccurrence);
  const selectSeat = useAggregatorStore((s) => s.selectSeat);
  const pickBestSeats = useAggregatorStore((s) => s.pickBestSeats);
  const exitSeatZoom = useAggregatorStore((s) => s.exitSeatZoom);
  const toggleWatchlist = useAggregatorStore((s) => s.toggleWatchlist);

  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeMode);
  }, [themeMode]);

  useEffect(() => {
    void search();
  }, [search]);

  const filtered = useMemo(
    () => filterAndSortOccurrences(response.occurrences, query, sortBy),
    [response.occurrences, query, sortBy],
  );

  const groups = useMemo(() => {
    const map = new Map<string, AggregatedOccurrence[]>();
    for (const occ of filtered) {
      const key = viewMode === 'by_show' ? `${occ.category}::${occ.title}` : `venue::${occ.venue.id}`;
      const list = map.get(key) ?? [];
      list.push(occ);
      map.set(key, list);
    }
    return [...map.values()];
  }, [filtered, viewMode]);

  const suggestedDay = useMemo(() => {
    if (filtered.length > 0 || !query.dateKey) return null;
    return response.days.find((d) => d.dateKey !== query.dateKey && d.goodSeatsCount > 0) ?? null;
  }, [filtered.length, query.dateKey, response.days]);

  const activeFilterCount =
    (query.onlyAvailable ? 1 : 0) +
    (query.requireTogether ? 1 : 0) +
    (query.skipFrontRow ? 1 : 0) +
    (!query.includeUnverified ? 1 : 0);

  return (
    <Box data-testid="finder-view" sx={{ minHeight: '100vh', bgcolor: 'background.default', color: 'text.primary', pb: 6 }}>
      {/* Single-row 56px top bar — never wraps onto 2-3 lines on mobile */}
      <AppBar position="sticky" color="default" elevation={0} sx={{ borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Container maxWidth="md">
          <Toolbar disableGutters sx={{ minHeight: 56, gap: 1, justifyContent: 'space-between' }}>
            <Typography variant="h6" component="h1" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700, letterSpacing: '-0.02em', fontSize: { xs: 18, sm: 20 } }}>
              Bucket<Box component="span" sx={{ color: 'primary.main' }}>Seat</Box>
            </Typography>

            <Box
              component="nav"
              aria-label="BucketSeat views"
              sx={{
                display: 'inline-flex',
                p: 0.35,
                gap: 0.35,
                borderRadius: 99,
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'background.default',
              }}
            >
              <Button
                size="small"
                variant="text"
                onClick={onOpenHall}
                data-testid="switch-to-hall"
                sx={{ minHeight: 34, px: { xs: 1.25, sm: 1.75 }, borderRadius: 99, fontSize: 13, color: 'text.secondary' }}
              >
                3D Hall
              </Button>
              <Button
                size="small"
                variant="contained"
                aria-pressed="true"
                sx={{ minHeight: 34, px: { xs: 1.25, sm: 1.75 }, borderRadius: 99, fontSize: 13 }}
              >
                Finder
              </Button>
            </Box>

            <Button
              size="small"
              variant="outlined"
              onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
              aria-label={`Switch to ${themeMode === 'dark' ? 'light' : 'dark'} theme`}
              sx={{ minWidth: 40, minHeight: 40, px: 1.25, borderColor: 'divider' }}
            >
              {themeMode === 'dark' ? '☀' : '☾'}
            </Button>
          </Toolbar>
        </Container>
      </AppBar>

      <Container maxWidth="md" sx={{ pt: 2 }}>
        {/* Compact category row + single search & filter summary bar (keeps results above the fold on mobile!) */}
        <Box sx={{ display: 'flex', gap: 0.75, overflowX: 'auto', pb: 1.25, scrollbarWidth: 'none' }} role="tablist" aria-label="Event categories">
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
                sx={{ minHeight: 36, px: 0.75, fontWeight: 600, borderRadius: 99 }}
              />
            );
          })}
        </Box>

        <Paper variant="outlined" sx={{ p: 1.25, mb: 1.75, borderRadius: 3 }}>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
            <TextField
              size="small"
              fullWidth
              placeholder="Search movies, artists, or venues…"
              value={query.query}
              onChange={(e) => updateQuery({ query: e.target.value })}
              slotProps={{ htmlInput: { 'aria-label': 'Search movies, artists, or venues' } }}
            />
            <Button
              variant={filtersOpen ? 'contained' : 'outlined'}
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              data-testid="toggle-filters"
              sx={{ flexShrink: 0, whiteSpace: 'nowrap', borderColor: 'divider' }}
            >
              {query.postalCode} · {query.partySize} {query.partySize === 1 ? 'seat' : 'seats'} · Filters ({activeFilterCount})
            </Button>
          </Box>

          <Collapse in={filtersOpen}>
            <Box sx={{ pt: 1.75, mt: 1.5, borderTop: '1px solid', borderColor: 'divider', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(4, 1fr)' }, gap: 1.25 }}>
                <TextField
                  label="ZIP / Area"
                  size="small"
                  value={query.postalCode}
                  onChange={(e) => updateQuery({ postalCode: e.target.value })}
                  slotProps={{ htmlInput: { 'aria-label': 'Postal code' } }}
                />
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
                  value={viewMode}
                  onChange={(_, v: ViewMode | null) => v && setViewMode(v)}
                  aria-label="Group results by"
                >
                  <ToggleButton value="by_show" sx={{ minHeight: 34, py: 0 }}>By show</ToggleButton>
                  <ToggleButton value="by_venue" sx={{ minHeight: 34, py: 0 }}>By venue</ToggleButton>
                </ToggleButtonGroup>
              </Box>
            </Box>
          </Collapse>
        </Paper>

        {/* Flexible date strip */}
        <DateHeatStrip
          days={response.days}
          selectedDateKey={query.dateKey}
          onSelectDate={(dateKey) => updateQuery({ dateKey })}
        />

        {/* Quiet single-line source health + result count */}
        <SourceBar providers={response.providers} mode={response.mode} />

        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Showing <strong>{filtered.length}</strong> {filtered.length === 1 ? 'option' : 'options'} · tap any available time to pick seats in 3D &amp; VR
        </Typography>

        {groups.length === 0 ? (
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
              ? `No openings match on this date — ${suggestedDay.label} has ${suggestedDay.goodSeatsCount} options with open seats.`
              : 'No matching shows or venues for these filters.'}
          </Alert>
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
                zoomedSeatId={zoomedSeatId}
                watchlistIds={watchlistIds}
                onOpenOccurrence={openOccurrence}
                onCloseOccurrence={closeOccurrence}
                onSelectSeat={selectSeat}
                onPickBest={pickBestSeats}
                onExitZoom={exitSeatZoom}
                onToggleWatchlist={toggleWatchlist}
              />
            );
          })
        )}
      </Container>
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
