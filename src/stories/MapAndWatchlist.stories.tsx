import Button from '@mui/material/Button';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { buildAustinDemoResponse } from '../../shared/demoData';
import { VenueMapView } from '../components/VenueMapView';
import { WatchlistDrawer } from '../components/WatchlistDrawer';

const DEMO = buildAustinDemoResponse({ postalCode: '78724', partySize: 2 }, Date.parse('2026-12-14T21:30:00Z'));

const meta: Meta = {
  title: 'BucketSeat/Map, Watchlist & Spatial HUD',
  parameters: { layout: 'padded' },
};
export default meta;

export const InteractiveVenueMap: StoryObj = {
  name: 'Self-hosted Venue Map (List | Map)',
  render: () => {
    const [activeOcc, setActiveOcc] = useState<string | null>(null);
    const [activeOffer, setActiveOffer] = useState<string | null>(null);
    const [watchlist, setWatchlist] = useState<string[]>(['khruangbin-moody-fri']);

    return (
      <div style={{ maxWidth: 920 }}>
        <VenueMapView
          postalCode="78724"
          radiusMiles={15}
          occurrences={DEMO.occurrences}
          partySize={2}
          activeOccurrenceId={activeOcc}
          activeOfferId={activeOffer}
          selectedSeatIds={[]}
          zoomedSeatId={null}
          watchlistIds={watchlist}
          onOpenOccurrence={(occId, offerId) => {
            setActiveOcc(occId);
            setActiveOffer(offerId ?? null);
          }}
          onCloseOccurrence={() => setActiveOcc(null)}
          onSelectSeat={() => {}}
          onPickBest={() => {}}
          onExitZoom={() => {}}
          onToggleWatchlist={(id) =>
            setWatchlist((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
          }
        />
      </div>
    );
  },
};

export const SpatialHudVenueMap: StoryObj = {
  name: 'Translucent Spatial HUD surface (Cupertino / One UI)',
  globals: { surface: 'hud', theme: 'light' },
  render: InteractiveVenueMap.render,
};

export const PersistentWatchlistDrawer: StoryObj = {
  name: 'Watchlist Drawer',
  render: () => {
    const [open, setOpen] = useState(true);
    const [ids, setIds] = useState<string[]>(['khruangbin-moody-fri', 'dune-thu-mueller-1900']);
    const watched = DEMO.occurrences.filter((o) => ids.includes(o.id));
    return (
      <div>
        <Button variant="contained" onClick={() => setOpen(true)}>
          Open Watchlist ({watched.length})
        </Button>
        <WatchlistDrawer
          open={open}
          watched={watched}
          loading={false}
          onClose={() => setOpen(false)}
          onRefresh={() => {}}
          onRemove={(id) => setIds((cur) => cur.filter((x) => x !== id))}
          onInspectSeats={() => setOpen(false)}
        />
      </div>
    );
  },
};
