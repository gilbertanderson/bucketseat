import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:4173/bucketseat/';
const OUT_DIR = process.argv[2] ?? 'docs/screenshots';
mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const webxrInitScript = () => {
  Object.defineProperty(navigator, 'xr', {
    configurable: true,
    value: {
      isSessionSupported: async (mode) => mode === 'immersive-vr' || mode === 'immersive-ar',
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });
};

// --- 1. DESKTOP (1440 x 900) ---
const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const desk = await deskCtx.newPage();

// 1a. Desktop 2D Finder (Light Editorial default)
await desk.goto(BASE);
await desk.getByTestId('finder-view').waitFor({ timeout: 15000 });
await desk.waitForTimeout(450);
await desk.screenshot({ path: `${OUT_DIR}/01-desktop-2d-finder-light.jpg`, type: 'jpeg', quality: 88 });

// 1b. Desktop Interactive Venue Map
await desk.getByTestId('view-map').click();
await desk.getByTestId('venue-map-view').waitFor({ timeout: 10000 });
await desk.waitForTimeout(400);
await desk.screenshot({ path: `${OUT_DIR}/02-desktop-map-view.jpg`, type: 'jpeg', quality: 88 });

// 1c. Desktop 70/30 Split 3D Cinema Studio (volumetric projector beam, optical telemetry, 2 pinned seats with score delta)
await desk.getByTestId('view-list').click();
await desk.locator('button.avail-clickable').first().click();
await desk.getByTestId('pick-best-3d').click();
await desk.getByTestId('cinema-3d-viewer').waitFor({ timeout: 15000 });
await desk.getByTestId('pin-compare-seat').click();
const frontOpen = desk.locator('.bs-studio-dock button[data-seat-id]:not([disabled])').first();
await frontOpen.click();
await desk.getByTestId('pin-compare-seat').click();
// Flip back to the optimal seat so the score delta badge (+N vs B: ...) shines clearly!
await desk.keyboard.press(']');
await desk.waitForTimeout(2500);
await desk.screenshot({ path: `${OUT_DIR}/03-desktop-split-3d-studio.jpg`, type: 'jpeg', quality: 88 });

// 1d. Desktop Full-Scale 3D Concert Hall (Khruangbin with live stage broadcast + SeatGeek CTA)
await desk.getByTestId('studio-back-btn').click();
await desk.getByRole('tab', { name: 'Concerts' }).click();
await desk.getByRole('button', { name: 'Explore 3D Hall' }).first().click();
const venue = desk.getByTestId('immersive-venue');
await venue.waitFor({ timeout: 20000 });
await venue.getByRole('button', { name: 'Best available' }).click();
await desk.waitForTimeout(3000);
await desk.screenshot({ path: `${OUT_DIR}/04-desktop-concert-3d-arena.jpg`, type: 'jpeg', quality: 88 });
await deskCtx.close();

// --- 2. MOBILE (390 x 844, touch + Meta Horizon OS translucent HUD) ---
const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
const mob = await mobCtx.newPage();
await mob.addInitScript(webxrInitScript);

// 2a. Mobile Cupertino / One UI Translucent HUD 2D Finder
await mob.goto(BASE);
await mob.getByTestId('finder-view').waitFor({ timeout: 15000 });
await mob.waitForTimeout(450);
await mob.screenshot({ path: `${OUT_DIR}/05-mobile-hud-finder.jpg`, type: 'jpeg', quality: 88 });

// 2b. Mobile 70/30 Split 3D Studio + Optical Telemetry + Frosted HUD + Enter VR / Enter MR + Thumb-first Bottom Sheet
await mob.locator('button.avail-clickable').first().tap();
await mob.getByTestId('pick-best-3d').tap();
await mob.getByTestId('cinema-3d-viewer').waitFor({ timeout: 15000 });
await mob.waitForTimeout(2500);
await mob.screenshot({ path: `${OUT_DIR}/06-mobile-split-3d-hud.jpg`, type: 'jpeg', quality: 88 });
await mobCtx.close();

// --- 3. META VR GLASSES (800 x 500, official Horizon OS spatial window + 1:20 Tabletop Dollhouse cutaway) ---
const xrCtx = await browser.newContext({ viewport: { width: 800, height: 500 }, reducedMotion: 'reduce' });
const xrPage = await xrCtx.newPage();
await xrPage.addInitScript(webxrInitScript);

await xrPage.goto(BASE);
await xrPage.getByTestId('finder-view').waitFor({ timeout: 15000 });
await xrPage.locator('button.avail-clickable').first().click();
await xrPage.getByTestId('pick-best-3d').click();
await xrPage.getByTestId('cinema-3d-viewer').waitFor({ timeout: 15000 });
await xrPage.getByTestId('toggle-dollhouse').click();
await xrPage.waitForTimeout(2500);
await xrPage.screenshot({ path: `${OUT_DIR}/07-meta-vr-glasses-800x500.jpg`, type: 'jpeg', quality: 88 });
await xrCtx.close();

await browser.close();
console.log(`Captured 7 PR screenshots into ${OUT_DIR}`);
