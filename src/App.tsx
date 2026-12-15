import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import CssBaseline from '@mui/material/CssBaseline';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Select from '@mui/material/Select';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { ThemeProvider } from '@mui/material/styles';
import { useEffect, useMemo } from 'react';
import type { AggregatedOccurrence, Category } from '../shared/schema';
import { filterAndSortOccurrences, useAggregatorStore, type SortBy, type ViewMode } from './aggregatorStore';
import { DateHeatStrip } from './components/DateHeatStrip';
import { OccurrenceCard } from './components/OccurrenceCard';
import { SourceBar } from './components/SourceBar';
import { getMuiTheme } from './design/muiTheme';

function BucketSeatShell() {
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

  // Group results either by show title or by venue name.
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

  // Smart recovery: if the selected date has 0 matches, find the best alternative day.
  const suggestedDay = useMemo(() => {
    if (filtered.length > 0 || !query.dateKey) return null;
    return response.days.find((d) => d.dateKey !== query.dateKey && d.goodSeatsCount > 0) ?? null;
  }, [filtered.length, query.dateKey, response.days]);

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', color: 'text.primary', pb: 6 }}>
      <AppBar position="sticky" color="default" elevation={0} sx={{ borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Container maxWidth="lg">
          <Toolbar disableGutters sx={{ gap: 2, flexWrap: 'wrap', py: 0.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
              <Typography variant="h6" component="h1" sx={{ fontFamily: 'var(--font-display)', fontWeight: 700, letterSpacing: '-0.02em' }}>
                Bucket<Box component="span" sx={{ color: 'primary.main' }}>Seat</Box>
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                Live seat availability for theaters &amp; concerts
              </Typography>
            </Box>

            <Tabs
              value={query.category}
              onChange={(_, v: 'all' | Category) => updateQuery({ category: v })}
              aria-label="Event categories"
              variant="scrollable"
              scrollButtons="auto"
              allowScrollButtonsMobile
              sx={{ ml: { md: 2 }, maxWidth: '100%' }}
            >
              <Tab value="all" label="All" />
              <Tab value="movie" label="Movies" />
              <Tab value="concert" label="Concerts" />
              <Tab value="live_theater" label="Live Theater" />
            </Tabs>

            <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>
              <Button
                size="small"
                variant="outlined"
                onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
                aria-label={`Switch to ${themeMode === 'dark' ? 'light' : 'dark'} theme`}
              >
                {themeMode === 'dark' ? 'Light mode' : 'Dark mode'}
              </Button>
            </Box>
          </Toolbar>
        </Container>
      </AppBar>

      <Container maxWidth="lg" sx={{ pt: 2.5 }}>
        <SourceBar providers={response.providers} mode={response.mode} />

        {/* Google Flights-style search bar */}
        <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 3 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)', md: '140px 130px 130px 1fr' }, gap: 1.5 }}>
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
                  <MenuItem key={mi} value={mi}>{mi} miles</MenuItem>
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
            <TextField
              label="Search movie, artist, or venue"
              size="small"
              placeholder="Dune, Khruangbin, Alamo, Cinemark, AMC..."
              value={query.query}
              onChange={(e) => updateQuery({ query: e.target.value })}
            />
          </Box>

          {/* Filter pills + view/sort controls */}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', mt: 1.75 }}>
            <Chip
              clickable
              color={query.onlyAvailable ? 'primary' : 'default'}
              variant={query.onlyAvailable ? 'filled' : 'outlined'}
              label={query.onlyAvailable ? '✓ Only available' : 'Include sold out'}
              onClick={() => updateQuery({ onlyAvailable: !query.onlyAvailable })}
              sx={{ minHeight: 36 }}
            />
            <Chip
              clickable
              color={query.requireTogether ? 'primary' : 'default'}
              variant={query.requireTogether ? 'filled' : 'outlined'}
              label={query.requireTogether ? `✓ ${query.partySize}+ together` : 'Any seats'}
              onClick={() => updateQuery({ requireTogether: !query.requireTogether })}
              sx={{ minHeight: 36 }}
            />
            <Chip
              clickable
              color={query.skipFrontRow ? 'primary' : 'default'}
              variant={query.skipFrontRow ? 'filled' : 'outlined'}
              label={query.skipFrontRow ? '✓ Skip front row' : 'Skip front row'}
              onClick={() => updateQuery({ skipFrontRow: !query.skipFrontRow })}
              sx={{ minHeight: 36 }}
            />
            <Chip
              clickable
              color={query.includeUnverified ? 'primary' : 'default'}
              variant={query.includeUnverified ? 'filled' : 'outlined'}
              label={query.includeUnverified ? '✓ Include schedule-only' : 'Verified seat counts only'}
              onClick={() => updateQuery({ includeUnverified: !query.includeUnverified })}
              sx={{ minHeight: 36 }}
            />

            <Box sx={{ ml: 'auto', display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
              <ToggleButtonGroup
                size="small"
                exclusive
                value={viewMode}
                onChange={(_, v: ViewMode | null) => v && setViewMode(v)}
                aria-label="Group results by"
              >
                <ToggleButton value="by_show">By show</ToggleButton>
                <ToggleButton value="by_venue">By venue</ToggleButton>
              </ToggleButtonGroup>

              <FormControl size="small" sx={{ minWidth: 150 }}>
                <InputLabel id="sort-label">Sort by</InputLabel>
                <Select
                  labelId="sort-label"
                  label="Sort by"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortBy)}
                >
                  <MenuItem value="best_seats">Best seats</MenuItem>
                  <MenuItem value="soonest">Soonest</MenuItem>
                  <MenuItem value="lowest_price">Lowest price</MenuItem>
                  <MenuItem value="closest">Closest venue</MenuItem>
                </Select>
              </FormControl>
            </Box>
          </Box>
        </Paper>

        {/* Flexible date availability strip */}
        <DateHeatStrip
          days={response.days}
          selectedDateKey={query.dateKey}
          onSelectDate={(dateKey) => updateQuery({ dateKey })}
        />

        {/* Result count */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
          <Typography variant="body2" color="text.secondary">
            Showing <strong>{filtered.length}</strong> {filtered.length === 1 ? 'option' : 'options'} across{' '}
            <strong>{groups.length}</strong> {viewMode === 'by_show' ? (groups.length === 1 ? 'show' : 'shows') : (groups.length === 1 ? 'venue' : 'venues')}
          </Typography>
        </Box>

        {/* Zero-result recovery */}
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
              ? `No openings match your filters on this date — ${suggestedDay.label} has ${suggestedDay.goodSeatsCount} options with open seats.`
              : 'No matching shows or venues for these filters. Try broadening your date, radius, or front-row filter.'}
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

export default function App() {
  const themeMode = useAggregatorStore((s) => s.themeMode);
  const theme = useMemo(() => getMuiTheme(themeMode), [themeMode]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BucketSeatShell />
    </ThemeProvider>
  );
}
