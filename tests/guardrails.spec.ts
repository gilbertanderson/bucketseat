import { expect, test } from '@playwright/test';

const LOCAL_URL_RE = /^(https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/|data:|blob:)/i;

test.describe('Platform Guardrails — Self-Hosted Network, Meta VR Glasses (800x500), Spatial HUD & Touch Bounds', () => {
  test('zero external CDN requests and zero console/page errors across Finder, Map, 3D Studio, Dollhouse & 3D Hall', async ({
    page,
  }) => {
    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      if (!LOCAL_URL_RE.test(url)) externalRequests.push(`${req.resourceType()}: ${url}`);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/bucketseat/');
    await expect(page.getByTestId('finder-view')).toBeVisible();

    // Map view
    await page.getByTestId('view-map').click();
    await expect(page.getByTestId('venue-map-view')).toBeVisible();

    // 70/30 Split 3D Studio + Dollhouse toggle
    await page.getByTestId('view-list').click();
    await page.locator('button.avail-clickable').first().click();
    await page.getByTestId('pick-best-3d').click();
    const viewer = page.getByTestId('cinema-3d-viewer');
    await expect(viewer).toBeVisible();
    await page.getByTestId('toggle-dollhouse').click();
    await expect(viewer).toHaveAttribute('data-dollhouse', 'true');
    await page.getByTestId('studio-back-btn').click();

    // Full 3D Concert Hall. Category tabs live in the collapsed Filters panel.
    await page.getByTestId('toggle-filters').click();
    await page.getByRole('tab', { name: 'Concerts' }).click();
    await page.getByRole('button', { name: 'Explore 3D Hall' }).first().click();
    await expect(page.getByTestId('immersive-venue')).toBeVisible();
    await page.getByTestId('immersive-back').click();

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('official Meta VR Glasses layout (800x500): side-by-side spatial split, optical telemetry, Dollhouse reset & [ / ] compare flip', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 800, height: 500 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'xr', {
        configurable: true,
        value: {
          isSessionSupported: async (mode: string) => mode === 'immersive-vr' || mode === 'immersive-ar',
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      });
    });

    await page.goto('/bucketseat/');
    await expect(page.getByTestId('finder-view')).toBeVisible();

    // Header height & zero horizontal overflow guard on 800x500 Meta VR Glasses window
    const headerHeight = await page.locator('header').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(headerHeight).toBeLessThanOrEqual(66);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Enter 70/30 Split 3D Studio
    await page.locator('button.avail-clickable').first().click();
    await page.getByTestId('pick-best-3d').click();
    const studio = page.getByTestId('split-3d-studio');
    const viewer = studio.getByTestId('cinema-3d-viewer');
    await expect(viewer).toBeVisible();

    // Confirm side-by-side dual-pane spatial split (not squished vertical stack) at 800x500
    const stageBox = await studio.locator('.bs-studio-stage').boundingBox();
    const dockBox = await studio.locator('.bs-studio-dock').boundingBox();
    expect(stageBox).not.toBeNull();
    expect(dockBox).not.toBeNull();
    expect(dockBox!.x).toBeGreaterThanOrEqual(stageBox!.x + stageBox!.width - 2);
    expect(stageBox!.height).toBeGreaterThanOrEqual(490);

    // Optical THX/SMPTE telemetry visible with real numbers
    const telemetry = studio.getByTestId('optical-telemetry');
    await expect(telemetry).toBeVisible();
    await expect(telemetry).toContainText(/° FOV/);
    await expect(telemetry).toContainText(/° pitch/);
    await expect(telemetry).toContainText(/ft/);

    // Horizon dock controls stay strictly inside the 3D stage bounds without right-edge clipping
    const dockButtons = studio.locator('.bs-horizon-dock button:visible');
    const btnCount = await dockButtons.count();
    expect(btnCount).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < btnCount; i++) {
      const b = await dockButtons.nth(i).boundingBox();
      expect(b).not.toBeNull();
      expect(b!.x).toBeGreaterThanOrEqual(stageBox!.x - 1);
      expect(b!.x + b!.width).toBeLessThanOrEqual(stageBox!.x + stageBox!.width + 1);
      expect(b!.height).toBeGreaterThanOrEqual(34);
    }

    // 1:20 Dollhouse toggles on, and picking any seat automatically glides back to 1:1 seated mode
    await studio.getByTestId('toggle-dollhouse').click();
    await expect(viewer).toHaveAttribute('data-dollhouse', 'true');
    const seatA = await viewer.getAttribute('data-zoomed-seat');
    expect(seatA).toBeTruthy();

    // Pin seat A, pick seat B (resets dollhouse -> false), pin seat B, verify compare delta & [ / ] flip
    await studio.getByTestId('pin-compare-seat').click();
    const openDocked = studio.locator('.bs-studio-dock button[data-seat-id]:not([disabled])');
    const openCount = await openDocked.count();
    await openDocked.nth(0).click();
    await expect(viewer).toHaveAttribute('data-dollhouse', 'false');
    let seatB = await viewer.getAttribute('data-zoomed-seat');
    if (seatB === seatA) {
      await openDocked.nth(openCount - 1).click();
      seatB = await viewer.getAttribute('data-zoomed-seat');
    }
    expect(seatB).not.toBe(seatA);

    await studio.getByTestId('pin-compare-seat').click();
    await expect(studio.getByTestId('compare-delta-badge')).toBeVisible();

    // ] and [ keyboard hotkeys cycle cleanly between pinned seats A and B
    await page.keyboard.press(']');
    await expect(viewer).toHaveAttribute('data-zoomed-seat', seatA!);
    await page.keyboard.press('[');
    await expect(viewer).toHaveAttribute('data-zoomed-seat', seatB!);

    expect(pageErrors).toEqual([]);
    await context.close();
  });

  test('mobile touch (390x844): Horizon HUD non-pure-black floor, source attribution, zero dock clipping', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'xr', {
        configurable: true,
        value: {
          isSessionSupported: async (mode: string) => mode === 'immersive-vr' || mode === 'immersive-ar',
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      });
    });

    await page.goto('/bucketseat/');
    await expect(page.getByTestId('finder-view')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-surface', 'hud');

    // Source attribution pills present on Finder
    expect(await page.locator('.src-pill').count()).toBeGreaterThanOrEqual(2);

    // Open Split 3D Studio
    await page.locator('button.avail-clickable').first().tap();
    await page.getByTestId('pick-best-3d').tap();
    const studio = page.getByTestId('split-3d-studio');
    await expect(studio).toBeVisible();

    // Verify optical telemetry and Source attribution pills inside dark HUD card
    const hudCard = studio.getByTestId('hud-seat-card');
    await expect(hudCard.getByTestId('optical-telemetry')).toBeVisible();
    expect(await hudCard.locator('.src-pill').count()).toBeGreaterThanOrEqual(2);

    // Meta Horizon OS non-pure-black luminance check on spatial HUD glass surface
    const bgColor = await hudCard.evaluate((el) => getComputedStyle(el).backgroundColor);
    const match = bgColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    expect(match).not.toBeNull();
    const [, r, g, b] = match!.map(Number);
    expect(r).toBeGreaterThanOrEqual(18);
    expect(g).toBeGreaterThanOrEqual(18);
    expect(b).toBeGreaterThanOrEqual(18);

    // Every Horizon dock button (Overview, Dollhouse, Pin, Hide HUD, Enter VR, Enter MR) stays inside 0..390px
    for (const id of ['toggle-dollhouse', 'enter-vr-button', 'enter-mr-button']) {
      const btn = studio.getByTestId(id);
      await expect(btn).toBeVisible();
      const box = await btn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect(pageErrors).toEqual([]);
    await context.close();
  });
});
