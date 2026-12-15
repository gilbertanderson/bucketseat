import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:4173/bucketseat/';
const OUT_DIR = process.argv[2] ?? 'docs/screenshots';
mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

// --- 1. DESKTOP (1440 x 900) ---
const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const desk = await deskCtx.newPage();

// 1a. 3D Hall (opens first!)
await desk.goto(`${BASE}?test=1`);
await desk.waitForFunction(() => 'window' in globalThis && window.__sightline, null, { timeout: 60000 });
await desk.evaluate(() => window.__sightline.best(2));
await desk.waitForTimeout(3500);
await desk.screenshot({ path: `${OUT_DIR}/01-desktop-3d-hall.jpg`, type: 'jpeg', quality: 88 });

// 1b. Showtime Finder (clean Google Flights view)
await desk.getByTestId('switch-to-finder').click();
await desk.getByTestId('finder-view').waitFor({ timeout: 15000 });
await desk.waitForTimeout(500);
await desk.screenshot({ path: `${OUT_DIR}/02-desktop-finder.jpg`, type: 'jpeg', quality: 88 });

// 1c. Showtime Finder -> simple 2D seat map -> pick best center seats -> 3D / VR zoom!
await desk.locator('button.avail-clickable').first().click();
const dPicker = desk.getByTestId('seat-map-picker');
await dPicker.waitFor({ timeout: 10000 });
await dPicker.getByRole('button', { name: /Best 2 in 3D/i }).click();
await dPicker.getByTestId('cinema-3d-viewer').waitFor({ timeout: 15000 });
await desk.waitForTimeout(2500);
await dPicker.scrollIntoViewIfNeeded();
await desk.screenshot({ path: `${OUT_DIR}/03-desktop-finder-3d-zoom.jpg`, type: 'jpeg', quality: 88 });
await deskCtx.close();

// --- 2. MOBILE (390 x 844, touch) ---
const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
const mob = await mobCtx.newPage();

// 2a. Mobile 3D Hall
await mob.goto(`${BASE}?test=1`);
await mob.waitForFunction(() => 'window' in globalThis && window.__sightline, null, { timeout: 60000 });
await mob.evaluate(() => window.__sightline.best(2));
await mob.waitForTimeout(3000);
await mob.screenshot({ path: `${OUT_DIR}/04-mobile-3d-hall.jpg`, type: 'jpeg', quality: 88 });

// 2b. Mobile Showtime Finder (single-row 56px header, cards above the fold, zero clipping!)
await mob.getByTestId('switch-to-finder').tap();
await mob.getByTestId('finder-view').waitFor({ timeout: 15000 });
await mob.waitForTimeout(500);
await mob.screenshot({ path: `${OUT_DIR}/05-mobile-finder.jpg`, type: 'jpeg', quality: 88 });

// 2c. Mobile Showtime Finder -> tap showtime -> tap Best 2 in 3D -> centered 3D/VR first-person view!
await mob.locator('button.avail-clickable').first().tap();
const mPicker = mob.getByTestId('seat-map-picker');
await mPicker.waitFor({ timeout: 10000 });
await mPicker.getByRole('button', { name: /Best 2 in 3D/i }).tap();
await mPicker.getByTestId('cinema-3d-viewer').waitFor({ timeout: 15000 });
await mob.waitForTimeout(2500);
await mPicker.scrollIntoViewIfNeeded();
await mob.screenshot({ path: `${OUT_DIR}/06-mobile-finder-3d-zoom.jpg`, type: 'jpeg', quality: 88 });
await mobCtx.close();

await browser.close();
console.log(`Captured 6 PR screenshots into ${OUT_DIR}`);
