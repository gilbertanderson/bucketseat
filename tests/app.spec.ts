import { expect, test } from '@playwright/test';

test.describe('BucketSeat — 3D Hall first + Showtime Finder (Web, Mobile & Meta VR)', () => {
  test('opens 3D Hall first by default and switches cleanly to Showtime Finder', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await expect(page.getByTestId('hall-view')).toBeVisible();
    await expect(page.getByTestId('hall-enter-vr')).toBeVisible();
    await expect(page.getByTestId('switch-to-finder')).toBeVisible();

    // Switch to Showtime Finder second view
    await page.getByTestId('switch-to-finder').click();
    await expect(page.getByTestId('finder-view')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dune: Part Three' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Khruangbin' })).toBeVisible();

    // Switch back to 3D Hall
    await page.getByTestId('switch-to-hall').click();
    await expect(page.getByTestId('hall-view')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('desktop finder: simple 2D seat map opens first, selecting a seat reveals & zooms 3D/VR view', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/?view=finder');
    await expect(page.getByTestId('finder-view')).toBeVisible();

    // Category filter
    await page.getByRole('tab', { name: 'Movies' }).click();
    await expect(page.getByRole('heading', { name: 'Dune: Part Three' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Khruangbin' })).toBeHidden();

    // Source pill opens provenance popover and closes on Escape
    const alamoPill = page.getByRole('button', { name: /Source: Alamo Drafthouse Cinema/i }).first();
    await alamoPill.click();
    await expect(page.getByRole('group', { name: /About this data from Alamo Drafthouse Cinema/i })).toBeVisible();
    await page.keyboard.press('Escape');

    // Click a showtime button directly -> opens simple 2D seat map first (3D hidden until seat picked)
    await page.locator('button.avail-clickable').first().click();
    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();
    await expect(picker.getByTestId('cinema-3d-viewer')).toHaveCount(0);

    // Selecting any open seat immediately reveals and zooms into 3D first-person perspective
    await picker.locator('button[data-seat-id]:not([disabled])').first().click();
    await expect(picker.getByTestId('cinema-3d-viewer')).toBeVisible();
    await expect(picker.getByText(/First-person view · Seat/i)).toBeVisible();
    await expect(picker.getByTestId('enter-vr-button')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(picker.getByText('3D Auditorium overview')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('mobile finder (390x844): single-row header, zero overflow, no clipped chips, touch select-to-3D', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/?view=finder');
    await expect(page.getByTestId('finder-view')).toBeVisible();

    // Verify compact single-row AppBar (regression guard for IMG_1308 3-row sticky bar)
    const headerHeight = await page.locator('header').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(headerHeight).toBeLessThanOrEqual(66);

    // Zero horizontal overflow
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Tap a source pill and verify popover stays within mobile viewport
    const pill = page.getByRole('button', { name: /Source:/i }).first();
    await pill.tap();
    const popover = page.locator('.src-pop').first();
    await expect(popover).toBeVisible();
    const box = await popover.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(391);
    await page.keyboard.press('Escape');

    // Tap a showtime tile -> simple 2D map -> tap open seat -> 3D first-person view launches
    await page.locator('button.avail-clickable').first().tap();
    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();
    await picker.locator('button[data-seat-id]:not([disabled])').first().tap();
    await expect(picker.getByText(/First-person view · Seat/i)).toBeVisible();

    expect(errors).toEqual([]);
    await context.close();
  });

  test('Meta VR / WebXR: enables Enter VR in both 3D Hall and Finder 3D seat view', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'xr', {
        configurable: true,
        value: {
          isSessionSupported: async (mode: string) => mode === 'immersive-vr',
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      });
    });

    // 1. 3D Hall (default view) enables Enter VR
    await page.goto('/bucketseat/');
    await expect(page.getByTestId('hall-enter-vr')).toBeEnabled();

    // 2. Finder -> pick showtime -> select seat -> 3D view enables Enter VR
    await page.getByTestId('switch-to-finder').click();
    await page.locator('button.avail-clickable').first().click();
    await page.getByTestId('seat-map-picker').locator('button[data-seat-id]:not([disabled])').first().click();

    const enterVrBtn = page.getByTestId('enter-vr-button');
    await expect(enterVrBtn).toBeVisible();
    await expect(enterVrBtn).toBeEnabled();
    await expect(page.getByTestId('vr-status-note')).toContainText(/Headset ready/i);
    expect(errors).toEqual([]);
  });
});
