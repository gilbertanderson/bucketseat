import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { buildAustinDemoResponse } from '../../shared/demoData';
import { pickContiguousFromSeed } from '../../shared/scoring';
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
    const [selectionExpiresAt, setSelectionExpiresAt] = useState<number | null>(null);

    useEffect(() => {
      if (!selectionExpiresAt) return;
      const timer = window.setInterval(() => {
        if (Date.now() >= selectionExpiresAt) {
          setSelected([]);
          setZoomed(null);
          setSelectionExpiresAt(null);
        }
      }, 1000);
      return () => window.clearInterval(timer);
    }, [selectionExpiresAt]);

    const handleSelectSeat = (seatId: string) => {
      if (seatId === zoomed) {
        setSelected([]);
        setZoomed(null);
        setSelectionExpiresAt(null);
        return;
      }
      if (!offer.seatMap) return;
      const block = pickContiguousFromSeed(offer.seatMap, seatId, 2);
      if (!block.length) return;
      setSelected(block);
      setZoomed(block[Math.floor(block.length / 2)]);
      setSelectionExpiresAt((current) => current && current > Date.now() ? current : Date.now() + 10 * 60 * 1000);
    };

    const handlePickBest = () => {
      const best = offer.seatSummary?.bestBlock;
      if (!best) return;
      setSelected(best.seatIds);
      setZoomed(best.seatIds[Math.floor(best.seatIds.length / 2)]);
      setSelectionExpiresAt((current) => current && current > Date.now() ? current : Date.now() + 10 * 60 * 1000);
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
          selectionExpiresAt={selectionExpiresAt}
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
            selectionExpiresAt={selectionExpiresAt}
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
