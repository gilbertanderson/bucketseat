import { expect, test } from '@playwright/test';

test.describe('BucketSeat v2 live availability app', () => {
  test('renders Google Flights layout with source pills, filters, and flexible date strip', async ({ page }) => {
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

    // Source pill opens provenance popover
    const alamoPill = page.getByRole('button', { name: /Source: Alamo Drafthouse Cinema/i }).first();
    await alamoPill.click();
    await expect(page.getByRole('group', { name: /About this data from Alamo Drafthouse Cinema/i })).toBeVisible();
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
  });

  test('selecting an open seat immediately zooms into its 3D perspective and Escape exits zoom', async ({ page }) => {
    await page.goto('/bucketseat/');

    const pickBtn = page.getByRole('button', { name: 'Pick seats in 3D' }).first();
    await pickBtn.click();

    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();

    const firstOpenSeat = picker.locator('button[data-seat-id]:not([disabled])').first();
    await firstOpenSeat.click();

    // Verify immediate zoom into first-person view
    await expect(picker.getByText(/First-person view · Seat/i)).toBeVisible();
    await expect(picker.getByRole('button', { name: /Back to overview/i })).toBeVisible();

    // Escape pulls back to overview
    await page.keyboard.press('Escape');
    await expect(picker.getByText('3D Auditorium overview')).toBeVisible();
  });
});
