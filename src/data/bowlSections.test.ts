import { describe, expect, it } from 'vitest';
import { buildBowlSections, getSeatsInSectionRow, pickSeatInSectionRow } from './bowlSections';

describe('bowlSections 2D map geometry & pricing', () => {
  it('builds valid arena sections including Section 207, 105, and Floor A', () => {
    const sections = buildBowlSections('arena', 166);
    expect(sections.length).toBeGreaterThanOrEqual(34);

    const sec207 = sections.find((s) => s.section === '207');
    expect(sec207).toBeDefined();
    expect(sec207!.polygon.length).toBeGreaterThanOrEqual(4);
    expect(sec207!.price).toBe(178);
    expect(sec207!.bestScore).toBeGreaterThanOrEqual(0);
    expect(sec207!.bestScore).toBeLessThanOrEqual(100);
    expect(sec207!.showCallout).toBe(true);

    const sec105 = sections.find((s) => s.section === '105');
    expect(sec105).toBeDefined();
    expect(sec105!.polygon.length).toBeGreaterThanOrEqual(4);

    const floorA = sections.find((s) => s.section === 'Floor A');
    expect(floorA).toBeDefined();
    expect(floorA!.price).toBe(720);
  });

  it('picks real seats inside Section 207 Row 5 via scrubber helpers', () => {
    const seat = pickSeatInSectionRow('arena', '207', 5, 0.5);
    expect(seat).not.toBeNull();
    expect(seat!.section).toBe('207');
    expect(seat!.row).toBe(5);

    const rowSeats = getSeatsInSectionRow('arena', '207', 5);
    expect(rowSeats.length).toBeGreaterThan(3);
  });

  it('builds valid stadium sections covering lower and upper decks', () => {
    const sections = buildBowlSections('stadium', 65);
    expect(sections.length).toBeGreaterThan(30);
    expect(sections.some((s) => s.level === 'Lower bowl')).toBe(true);
    expect(sections.some((s) => s.level === 'Upper deck')).toBe(true);
    for (const s of sections) {
      expect(s.polygon.length).toBeGreaterThanOrEqual(4);
      expect(s.bestScore).toBeGreaterThanOrEqual(0);
      expect(s.bestScore).toBeLessThanOrEqual(100);
      expect(s.price).toBeGreaterThanOrEqual(65);
    }
  });
});
