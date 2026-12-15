import type React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { AvailabilityChip, SourceButton } from '../components/AvailabilityChip';
import { SourcePill } from '../components/SourcePill';
import type { SourceRef } from '../data/sources';

const NOW = Date.parse('2026-12-14T21:30:00Z');

const ALAMO: SourceRef = {
  providerId: 'alamo',
  label: 'Alamo',
  fullName: 'Alamo Drafthouse Cinema',
  supplied: ['open seat count', 'live seat map', 'list price'],
  tier: 'seat_map',
  checkedAt: '2026-12-14T21:29:26Z',
  fromCache: false,
  sourceUrl: 'https://drafthouse.com/austin/theater/mueller',
  priceBasis: 'face_value',
};

const SEATGEEK: SourceRef = {
  providerId: 'seatgeek',
  label: 'SeatGeek',
  fullName: 'SeatGeek',
  supplied: ['live listing count', 'all-in lowest price'],
  tier: 'listing_inventory',
  checkedAt: '2026-12-14T21:28:55Z',
  fromCache: true,
  sourceUrl: 'https://seatgeek.com/',
  priceBasis: 'all_in',
  attributionText: 'Powered by SeatGeek',
};

const TICKETMASTER: SourceRef = {
  providerId: 'ticketmaster',
  label: 'Ticketmaster',
  fullName: 'Ticketmaster',
  supplied: ['primary sale status', 'face-value range', 'venue map'],
  tier: 'status_only',
  checkedAt: '2026-12-14T21:26:00Z',
  fromCache: true,
  sourceUrl: 'https://www.ticketmaster.com/',
  priceBasis: 'face_value',
};

const MOVIEGLU: SourceRef = {
  providerId: 'movieglu',
  label: 'MovieGlu',
  fullName: 'MovieGlu Showtimes',
  supplied: ['showtime schedule', 'format tag'],
  tier: 'status_only',
  checkedAt: '2026-12-14T21:18:00Z',
  fromCache: true,
  sourceUrl: 'https://www.amctheatres.com/',
};

const ESTIMATE: SourceRef = {
  providerId: 'bucketseat_estimate',
  label: 'Estimate',
  fullName: 'BucketSeat Sightline Estimate',
  supplied: ['best 2-seat block score', 'front-row warning'],
  tier: 'derived',
  checkedAt: '2026-12-14T21:29:26Z',
  fromCache: false,
  derivedFrom: [ALAMO],
};

const meta: Meta = {
  title: 'BucketSeat/Sources & availability',
  parameters: { layout: 'padded' },
};
export default meta;

const card: React.CSSProperties = {
  background: 'var(--color-background-paper)',
  border: '1px solid var(--color-divider)',
  borderRadius: 'var(--radius-lg)',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  maxWidth: 760,
};

export const SourcePills: StoryObj = {
  name: 'Source pills (click to inspect)',
  render: () => (
    <section style={card}>
      <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 20 }}>Reference pills</h2>
      <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 14 }}>
        Every availability count, price, and computed score sits next to a source pill. Click any pill to inspect provenance, freshness, price basis, and the direct source link.
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', paddingBottom: 140 }}>
        <SourcePill source={ALAMO} now={NOW} />
        <SourcePill source={SEATGEEK} now={NOW} />
        <SourcePill source={TICKETMASTER} now={NOW} />
        <SourcePill source={MOVIEGLU} now={NOW} />
        <SourcePill source={ESTIMATE} now={NOW} />
      </div>
    </section>
  ),
};

export const AvailabilityStates: StoryObj = {
  name: 'Availability chips (all 5 states)',
  render: () => (
    <section style={card}>
      <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 20 }}>Availability statuses</h2>
      <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 14 }}>
        Color, shape, and text always work together, and every status carries its data source.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start', paddingBottom: 120 }}>
        <AvailabilityChip status="plenty" detail="41 open · 14 pairs" source={ALAMO} now={NOW}>4:15 PM</AvailabilityChip>
        <AvailabilityChip status="limited" detail="18 open · 4 pairs" source={ALAMO} now={NOW}>7:00 PM</AvailabilityChip>
        <AvailabilityChip status="almost_gone" detail="4 open · front row only" source={ALAMO} now={NOW}>9:45 PM</AvailabilityChip>
        <AvailabilityChip status="sold_out" detail="Sold out" source={ALAMO} now={NOW}>8:15 PM</AvailabilityChip>
        <AvailabilityChip status="unverified" detail="IMAX · schedule only" source={MOVIEGLU} now={NOW}>6:45 PM</AvailabilityChip>
      </div>
    </section>
  ),
};

export const MultiSourceRow: StoryObj = {
  name: 'Multi-source concert row',
  render: () => (
    <article style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div>
          <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 22 }}>Khruangbin</h3>
          <p style={{ margin: '4px 0 0', color: 'var(--color-text-secondary)', fontSize: 14 }}>
            Moody Center (4.1 mi) · Fri, Dec 18 · 8:00 PM
          </p>
        </div>
        <SourceButton source={SEATGEEK} action="View tickets on" />
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <AvailabilityChip status="plenty" detail="142 listings · from $74 all-in" source={SEATGEEK} now={NOW}>Resale</AvailabilityChip>
        <AvailabilityChip status="unverified" detail="On sale · $59–$149 + fees" source={TICKETMASTER} now={NOW}>Primary</AvailabilityChip>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--color-text-secondary)' }}>
        <span>Best 2-seat value score: 88/100</span>
        <SourcePill source={ESTIMATE} now={NOW} />
      </div>
    </article>
  ),
};
