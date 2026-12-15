import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { buildAustinDemoResponse } from '../../shared/demoData';
import { pickContiguousFromSeed } from '../../shared/scoring';
import { DateHeatStrip } from '../components/DateHeatStrip';
import { SeatMapPicker } from '../components/SeatMapPicker';
import { SourceBar } from '../components/SourceBar';

const DEMO = buildAustinDemoResponse({ postalCode: '78724', partySize: 2 }, Date.parse('2026-12-14T21:30:00Z'));

const meta: Meta = {
  title: 'BucketSeat/MUI + Design System',
  parameters: { layout: 'padded' },
};
export default meta;

export const SourceHealthAndDates: StoryObj = {
  name: 'SourceBar & flexible date strip',
  render: () => {
    const [dateKey, setDateKey] = useState<string | undefined>('2026-12-17');
    return (
      <div style={{ maxWidth: 960 }}>
        <SourceBar providers={DEMO.providers} mode={DEMO.mode} />
        <DateHeatStrip days={DEMO.days} selectedDateKey={dateKey} onSelectDate={setDateKey} />
      </div>
    );
  },
};

export const InteractiveSeatMapWith3DZoom: StoryObj = {
  name: 'Interactive seat picker (select-to-zoom 3D)',
  render: () => {
    const occ = DEMO.occurrences.find((o) => o.id === 'dune-thu-mueller-1900')!;
    const offer = occ.offers[0];
    const [selected, setSelected] = useState<string[]>(offer.seatSummary?.bestBlock?.seatIds ?? []);
    const [zoomed, setZoomed] = useState<string | null>(null);

    return (
      <div style={{ maxWidth: 960 }}>
        <SeatMapPicker
          occurrence={occ}
          offer={offer}
          partySize={2}
          selectedSeatIds={selected}
          zoomedSeatId={zoomed}
          onSelectSeat={(seatId) => {
            if (!offer.seatMap) return;
            const block = pickContiguousFromSeed(offer.seatMap, seatId, 2);
            if (!block.length) return;
            setSelected(block);
            setZoomed(block[Math.floor(block.length / 2)]);
          }}
          onPickBest={() => {
            const best = offer.seatSummary?.bestBlock;
            if (!best) return;
            setSelected(best.seatIds);
            setZoomed(best.seatIds[Math.floor(best.seatIds.length / 2)]);
          }}
          onExitZoom={() => setZoomed(null)}
          onClose={() => setZoomed(null)}
        />
      </div>
    );
  },
};
