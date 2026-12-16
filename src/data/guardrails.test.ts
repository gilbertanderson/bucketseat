import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDemoSeatMap } from '../../shared/demoData';
import { computeOpticalMetrics } from '../../shared/scoring';

const ROOT = resolve(__dirname, '../..');

function walkFiles(dir: string, exts: Set<string>, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === 'storybook-static') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, exts, out);
    else if (exts.has(extname(full))) out.push(full);
  }
  return out;
}

describe('optical sightline telemetry geometry', () => {
  const src = {
    providerId: 'alamo' as const,
    label: 'Alamo',
    fullName: 'Alamo Drafthouse Cinema',
    supplied: ['live seat map'],
    tier: 'seat_map' as const,
    checkedAt: '2026-12-16T00:00:00Z',
    fromCache: false,
  };
  const grid = buildDemoSeatMap({ id: 'opt-test', rows: 8, cols: 13, pattern: 'plenty', basePrice: 18, source: src });

  it('classifies center mid-upper cinema seat as Optimal THX/SMPTE geometry', () => {
    const midCenter = grid.cells.find((c) => c.rowIndex === 5 && c.colIndex === 6)!;
    const m = computeOpticalMetrics(midCenter, grid.rows, grid.cols, 'cinema');
    expect(m.thxBand).toBe('Optimal');
    expect(m.offAxisDeg).toBeLessThanOrEqual(5);
    expect(m.screenFovDeg).toBeGreaterThanOrEqual(34);
    expect(m.screenFovDeg).toBeLessThanOrEqual(56);
    expect(m.neckPitchDeg).toBeLessThanOrEqual(10);
    expect(m.distanceFt).toBeGreaterThanOrEqual(20);
  });

  it('flags front-row seats as Close with steep upward neck pitch', () => {
    const frontCenter = grid.cells.find((c) => c.rowIndex === 0 && c.colIndex === 6)!;
    const midCenter = grid.cells.find((c) => c.rowIndex === 5 && c.colIndex === 6)!;
    const frontM = computeOpticalMetrics(frontCenter, grid.rows, grid.cols, 'cinema');
    const midM = computeOpticalMetrics(midCenter, grid.rows, grid.cols, 'cinema');
    expect(frontM.thxBand).toBe('Close');
    expect(frontM.neckPitchDeg).toBeGreaterThan(midM.neckPitchDeg);
    expect(frontM.screenFovDeg).toBeGreaterThan(midM.screenFovDeg);
    expect(frontM.distanceFt).toBeLessThan(midM.distanceFt);
  });

  it('reports elevated off-axis angle for far-edge seats compared to center', () => {
    const sideSeat = grid.cells.find((c) => c.rowIndex === 4 && c.colIndex === 0)!;
    const centerSeat = grid.cells.find((c) => c.rowIndex === 4 && c.colIndex === 6)!;
    const sideM = computeOpticalMetrics(sideSeat, grid.rows, grid.cols, 'cinema');
    const centerM = computeOpticalMetrics(centerSeat, grid.rows, grid.cols, 'cinema');
    expect(sideM.offAxisDeg).toBeGreaterThanOrEqual(20);
    expect(sideM.offAxisDeg).toBeGreaterThan(centerM.offAxisDeg);
  });
});

describe('platform static guardrails (self-hosted assets, naming hygiene, Horizon OS bounds)', () => {
  const sourceFiles = walkFiles(join(ROOT, 'src'), new Set(['.ts', '.tsx', '.css'])).filter(
    (f) => !f.endsWith('.test.ts') && !f.endsWith('.test.tsx') && !f.endsWith('.stories.tsx'),
  );

  it('contains zero external CDN script, font, or asset URLs in index.html and src/', () => {
    const forbidden = [/fonts\.googleapis\.com/i, /cdn\.jsdelivr\.net/i, /unpkg\.com/i, /cdnjs\.cloudflare\.com/i];
    const filesToCheck = [join(ROOT, 'index.html'), ...sourceFiles];
    const hits: string[] = [];
    for (const file of filesToCheck) {
      const content = readFileSync(file, 'utf8');
      for (const re of forbidden) {
        if (re.test(content)) hits.push(`${file}: matched ${re}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('contains zero stale sightline-xr links or lorem ipsum placeholders in src/ and index.html', () => {
    const filesToCheck = [join(ROOT, 'index.html'), ...sourceFiles];
    const hits: string[] = [];
    for (const file of filesToCheck) {
      const content = readFileSync(file, 'utf8');
      if (/sightline-xr/i.test(content)) hits.push(`${file}: stale sightline-xr reference`);
      if (/lorem\s+ipsum/i.test(content)) hits.push(`${file}: lorem ipsum placeholder`);
    }
    expect(hits).toEqual([]);
  });

  it('keeps Meta Horizon OS spatial glass tokens above pure black and below glaring pure white', () => {
    const css = readFileSync(join(ROOT, 'src/design/spatialHud.css'), 'utf8');
    expect(css).toContain('--hud-stage-glass: rgba(28, 31, 38');
    expect(css).not.toMatch(/--hud-stage-glass:\s*(#000|rgba\(0,\s*0,\s*0)/i);
    expect(css).not.toMatch(/--hud-glass-bg:\s*(#fff|rgba\(255,\s*255,\s*255)/i);
  });
});
