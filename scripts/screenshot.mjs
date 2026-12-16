// Captures the Projects-card screenshot from a running preview server (2D Finder -> 70/30 Split 3D Studio).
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
await page.getByTestId('finder-view').waitFor({ timeout: 30000 });
await page.locator('button.avail-clickable').first().click();
await page.getByTestId('pick-best-3d').click();
await page.getByTestId('cinema-3d-viewer').waitFor({ timeout: 30000 });
// Software rendering in CI is slow, so give the scene several frames to settle.
await page.waitForTimeout(3500);
await page.screenshot({ path: out, type: 'jpeg', quality: 86 });
await browser.close();
console.log(`saved ${out}`);
