import { Color } from 'three';

/** Okabe-Ito colors, chosen so price tiers stay distinct for color-blind visitors. */
export const SEAT_COLORS = {
  floor: '#D55E00',
  premium: '#E69F00',
  standard: '#56B4E9',
  value: '#009E73',
  sold: '#3a3a3e',
  picked: '#ffffff',
  held: '#F0E442',
  owned: '#CC79A7',
};

export const HALL = {
  floor: '#242428',
  riser: '#2a2a2e',
  wall: '#1c1c20',
  balcony: '#2a2a2e',
  rail: '#8e8e93',
  stage: '#242428',
  speaker: '#0e0e10',
  bg: '#0e0e10',
};

export const c = (hex: string) => new Color(hex);
