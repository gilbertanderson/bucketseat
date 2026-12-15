import { expect, test } from '@playwright/test';

test.describe('BucketSeat v2 — Web, Mobile & Meta VR', () => {
  test('desktop web: filters, source pills, and select-to-zoom 3D seat perspective', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await expect(page.getByRole('heading', { name: /BucketSeat/i })).toBeVisible();
    await expect(page.getByText(/Sources \(demo\):/i)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dune: Part Three' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Khruangbin' })).toBeVisible();

    // Filter to Movies only
    await page.getByRole('tab', { name: 'Movies' }).click();
    await expect(page.getByRole('heading', { name: 'Dune: Part Three' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Khruangbin' })).toBeHidden();

    // Source pill opens provenance popover and closes on Escape
    const alamoPill = page.getByRole('button', { name: /Source: Alamo Drafthouse Cinema/i }).first();
    await alamoPill.click();
    await expect(page.getByRole('group', { name: /About this data from Alamo Drafthouse Cinema/i })).toBeVisible();
    await page.keyboard.press('Escape');

    // Movie seats: a plain seat map first, then the 3D view from the picked seat
    await page.getByRole('button', { name: 'Pick seats', exact: true }).first().click();
    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();
    await expect(page.getByTestId('cinema-3d-viewer')).toHaveCount(0);

    const firstOpenSeat = picker.locator('button[data-seat-id]:not([disabled])').first();
    await firstOpenSeat.click();
    await expect(picker.getByText(/First-person view · Seat/i)).toBeVisible();
    await expect(page.getByTestId('cinema-3d-viewer')).toBeVisible();

    // Escape steps back to the map, a second Escape closes the picker
    await page.keyboard.press('Escape');
    await expect(picker.locator('button[data-seat-id]').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('desktop web: a concert opens the full-screen 3D venue and comes back', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/bucketseat/');
    await page.getByRole('tab', { name: 'Concerts' }).click();
    await page.getByRole('button', { name: 'Pick seats', exact: true }).first().click();

    const venue = page.getByTestId('immersive-venue');
    await expect(venue).toBeVisible();
    await expect(venue.getByRole('heading', { name: 'Khruangbin' })).toBeVisible();
    await expect(venue.getByRole('link', { name: /on Ticketmaster|on SeatGeek/ })).toBeVisible();

    await venue.getByRole('button', { name: 'Best available' }).click();
    await venue.getByRole('button', { name: 'Step into seat' }).click();
    await expect(venue.getByRole('button', { name: 'Back to the map' })).toBeVisible();

    await venue.getByRole('button', { name: /Back to showtimes/ }).click();
    await expect(venue).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Khruangbin' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('mobile web (390x844): the header does not cover the filters', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto('/bucketseat/');
    await page.mouse.wheel(0, 400);
    const header = page.locator('header').first();
    const box = await header.boundingBox();
    // The header scrolls away with the page instead of sitting on top of the content
    expect(box === null || box.y + box.height <= 1).toBeTruthy();
    // The theme toggle text fits inside its button
    const toggle = page.getByRole('button', { name: /Switch to (light|dark) theme/ });
    const clipped = await toggle.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(clipped).toBeFalsy();
    await context.close();
  });

  test('mobile web (390x844): zero horizontal overflow, touch seat zoom, and clamped source pill popover', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await expect(page.getByRole('heading', { name: /BucketSeat/i })).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Tap a source pill and verify popover fits within mobile viewport
    const pill = page.getByRole('button', { name: /Source:/i }).first();
    await pill.tap();
    const popover = page.locator('.src-pop').first();
    await expect(popover).toBeVisible();
    const box = await popover.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(391);
    await page.keyboard.press('Escape');

    // Tap Pick seats and select an open seat on mobile
    await page.getByRole('button', { name: 'Pick seats', exact: true }).first().tap();
    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();
    await picker.locator('button[data-seat-id]:not([disabled])').first().tap();
    await expect(picker.getByText(/First-person view · Seat/i)).toBeVisible();

    expect(errors).toEqual([]);
    await context.close();
  });

  test('Meta VR / WebXR: enables Enter VR automatically when immersive-vr is supported', async ({ page }) => {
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

    await page.goto('/bucketseat/');
    await page.getByRole('button', { name: 'Pick seats', exact: true }).first().click();
    await page.getByTestId('seat-map-picker').locator('button[data-seat-id]:not([disabled])').first().click();

    const enterVrBtn = page.getByTestId('enter-vr-button');
    await expect(enterVrBtn).toBeVisible();
    await expect(enterVrBtn).toBeEnabled();
    await expect(page.getByTestId('vr-status-note')).toContainText(/Headset ready/i);
    expect(errors).toEqual([]);
  });
});
