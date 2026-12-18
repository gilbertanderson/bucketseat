import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { buildAustinDemoResponse, buildDemoSeatMap } from '../../shared/demoData';
import { analyzeSeatMap, pickContiguousFromSeed } from '../../shared/scoring';
import { DateHeatStrip } from '../components/DateHeatStrip';
import { SeatMapPicker } from '../components/SeatMapPicker';
import { SourceBar } from '../components/SourceBar';
import { SplitSeatStudio } from '../components/SplitSeatStudio';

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
  name: 'Interactive seat picker (2D -> 70/30 Split 3D Studio)',
  render: () => {
    const occ = DEMO.occurrences.find((o) => o.id === 'dune-thu-mueller-1900')!;
    const offer = occ.offers[0];
    const [selected, setSelected] = useState<string[]>([]);
    const [zoomed, setZoomed] = useState<string | null>(null);
    const [compare, setCompare] = useState<string[]>([]);
    const [hudHidden, setHudHidden] = useState(false);
    const handleSelectSeat = (seatId: string) => {
      if (seatId === zoomed) {
        setSelected([]);
        setZoomed(null);
        return;
      }
      if (!offer.seatMap) return;
      if (!offer.seatMap.cells.some((cell) => cell.id === seatId && cell.state === 'open')) return;
      const block = pickContiguousFromSeed(offer.seatMap, seatId, 2);
      if (!block.length) return;
      setSelected(block);
      setZoomed(block[Math.floor(block.length / 2)]);
    };

    const handlePickBest = () => {
      const best = offer.seatSummary?.bestBlock;
      const seatMap = offer.seatMap;
      if (
        !best ||
        !seatMap ||
        !best.seatIds.every((id) => seatMap.cells.some((cell) => cell.id === id && cell.state === 'open'))
      ) {
        return;
      }
      setSelected(best.seatIds);
      setZoomed(best.seatIds[Math.floor(best.seatIds.length / 2)]);
    };

    const handleToggleCompare = (seatId: string) => {
      setCompare((cur) => (cur.includes(seatId) ? cur.filter((id) => id !== seatId) : cur.length < 3 ? [...cur, seatId] : cur));
    };

    return (
      <div style={{ maxWidth: 960 }}>
        <SeatMapPicker
          occurrence={occ}
          offer={offer}
          partySize={2}
          selectedSeatIds={selected}
          zoomedSeatId={zoomed}
          compareSeatIds={compare}
          onSelectSeat={handleSelectSeat}
          onPickBest={handlePickBest}
          onExitZoom={() => setZoomed(null)}
          onClose={() => {
            setSelected([]);
            setZoomed(null);
          }}
        />
        {zoomed && (
          <SplitSeatStudio
            occurrence={occ}
            offer={offer}
            partySize={2}
            selectedSeatIds={selected}
            zoomedSeatId={zoomed}
            compareSeatIds={compare}
            hudHidden={hudHidden}
            onSelectSeat={handleSelectSeat}
            onPickBest={handlePickBest}
            onExitZoom={() => setZoomed(null)}
            onCloseStudio={() => setZoomed(null)}
            onToggleCompare={handleToggleCompare}
            onToggleHudHidden={() => setHudHidden((h) => !h)}
          />
        )}
      </div>
    );
  },
};

export const SoldOutSeatMap: StoryObj = {
  name: 'Sold-out seat map',
  render: () => {
    const occurrence = DEMO.occurrences.find((item) => item.id === 'dune-thu-mueller-1900')!;
    const originalOffer = occurrence.offers[0];
    const seatMap = buildDemoSeatMap({
      id: 'sold-out-seat-picker',
      rows: 8,
      cols: 13,
      pattern: 'sold_out',
      basePrice: 18,
      source: originalOffer.source,
    });
    const offer = { ...originalOffer, seatMap, seatSummary: analyzeSeatMap(seatMap, 2) };
    const soldOutOccurrence = { ...occurrence, offers: [offer] };

    return (
      <div style={{ maxWidth: 960 }}>
        <SeatMapPicker
          occurrence={soldOutOccurrence}
          offer={offer}
          partySize={2}
          selectedSeatIds={[]}
          zoomedSeatId={null}
          onSelectSeat={() => {}}
          onPickBest={() => {}}
          onExitZoom={() => {}}
          onClose={() => {}}
        />
      </div>
    );
  },
};
