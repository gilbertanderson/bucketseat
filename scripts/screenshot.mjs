// Captures the Projects-card screenshot from a running preview server.
// Usage: node scripts/screenshot.mjs [url] [out]
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:4173/bucketseat/';
const out = process.argv[3] ?? 'dist/screenshot.jpg';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 }, reducedMotion: 'reduce' })).newPage();
await page.goto(url);
await page.getByRole('heading', { name: 'Dune: Part Three' }).waitFor({ timeout: 30000 });
await page.getByRole('button', { name: 'Pick seats in 3D' }).first().click();
await page.getByTestId('seat-map-picker').waitFor({ timeout: 15000 });
await page.locator('button[data-seat-id]:not([disabled])').first().click();
await page.waitForTimeout(2500);
await page.screenshot({ path: out, type: 'jpeg', quality: 86 });
await browser.close();
console.log(`saved ${out}`);
