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

// 1c. Desktop 70/30 Split 3D Cinema Studio (frosted HUD + Compare pinned seats + docked 2D seat map)
await desk.getByTestId('view-list').click();
await desk.locator('button.avail-clickable').first().click();
await desk.getByTestId('pick-best-3d').click();
await desk.getByTestId('cinema-3d-viewer').waitFor({ timeout: 15000 });
await desk.getByTestId('pin-compare-seat').click();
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

// --- 2. MOBILE (390 x 844, touch + Meta Quest / XR translucent HUD preview) ---
const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
const mob = await mobCtx.newPage();

// Enable WebXR VR + MR capabilities in mobile capture so Enter VR + Enter MR pills show active state
await mob.addInitScript(() => {
  Object.defineProperty(navigator, 'xr', {
    configurable: true,
    value: {
      isSessionSupported: async (mode) => mode === 'immersive-vr' || mode === 'immersive-ar',
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });
});

// 2a. Mobile Cupertino / One UI Translucent HUD 2D Finder
await mob.goto(BASE);
await mob.getByTestId('finder-view').waitFor({ timeout: 15000 });
await mob.waitForTimeout(450);
await mob.screenshot({ path: `${OUT_DIR}/05-mobile-hud-finder.jpg`, type: 'jpeg', quality: 88 });

// 2b. Mobile 70/30 Split 3D Studio + Frosted HUD + Enter VR / Enter MR + Thumb-first Bottom Sheet
await mob.locator('button.avail-clickable').first().tap();
await mob.getByTestId('pick-best-3d').tap();
await mob.getByTestId('cinema-3d-viewer').waitFor({ timeout: 15000 });
await mob.waitForTimeout(2500);
await mob.screenshot({ path: `${OUT_DIR}/06-mobile-split-3d-hud.jpg`, type: 'jpeg', quality: 88 });
await mobCtx.close();

await browser.close();
console.log(`Captured 6 PR screenshots into ${OUT_DIR}`);
