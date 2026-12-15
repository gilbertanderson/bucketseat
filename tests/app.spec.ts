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

    // Select-to-zoom 3D seat picker
    await page.getByRole('button', { name: 'Pick seats in 3D' }).first().click();
    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();
    await expect(picker.getByTestId('enter-vr-button')).toBeVisible();

    const firstOpenSeat = picker.locator('button[data-seat-id]:not([disabled])').first();
    await firstOpenSeat.click();
    await expect(picker.getByText(/First-person view · Seat/i)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(picker.getByText('3D Auditorium overview')).toBeVisible();
    expect(errors).toEqual([]);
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

    // Tap Pick seats in 3D and select an open seat on mobile
    await page.getByRole('button', { name: 'Pick seats in 3D' }).first().tap();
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
    await page.getByRole('button', { name: 'Pick seats in 3D' }).first().click();

    const enterVrBtn = page.getByTestId('enter-vr-button');
    await expect(enterVrBtn).toBeVisible();
    await expect(enterVrBtn).toBeEnabled();
    await expect(page.getByTestId('vr-status-note')).toContainText(/Headset ready/i);
    expect(errors).toEqual([]);
  });
});
