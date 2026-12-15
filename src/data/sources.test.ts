import { describe, expect, it } from 'vitest';
import { ago, agoSpoken } from './sources';

describe('source freshness formatting', () => {
  const now = Date.parse('2026-12-14T21:30:00Z');

  it('formats seconds, minutes, and hours concisely', () => {
    expect(ago('2026-12-14T21:29:26Z', now)).toBe('34s ago');
    expect(ago('2026-12-14T21:26:00Z', now)).toBe('4m ago');
    expect(ago('2026-12-14T19:30:00Z', now)).toBe('2h ago');
  });

  it('clamps future timestamps to 0s ago', () => {
    expect(ago('2026-12-14T21:35:00Z', now)).toBe('0s ago');
  });

  it('produces grammatical spoken labels for screen readers', () => {
    expect(agoSpoken('2026-12-14T21:29:59Z', now)).toBe('1 second ago');
    expect(agoSpoken('2026-12-14T21:29:26Z', now)).toBe('34 seconds ago');
    expect(agoSpoken('2026-12-14T21:29:00Z', now)).toBe('1 minute ago');
    expect(agoSpoken('2026-12-14T20:30:00Z', now)).toBe('1 hour ago');
  });
});
