import { expect, test } from '@playwright/test';

const storyUrl = (id: string, theme: 'light' | 'dark' = 'light') =>
  `/iframe.html?id=${id}&viewMode=story&globals=theme:${theme}`;

test.describe('Design system & Storybook stories', () => {
  test('shared design2code tokens apply in both light and dark modes', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(storyUrl('design-system-shared-tokens--shared-tokens', 'light'));
    await expect(page.getByRole('heading', { name: 'Product design system tokens' })).toBeVisible();
    const lightBg = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--color-background-default').trim(),
    );
    expect(lightBg.toLowerCase()).toBe('#f5f5f7');

    await page.goto(storyUrl('design-system-shared-tokens--shared-tokens', 'dark'));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const darkBg = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--color-background-default').trim(),
    );
    expect(darkBg.toLowerCase()).toBe('#121214');
    expect(errors).toEqual([]);
  });

  test('source pills open provenance details on click and close on Escape', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(storyUrl('bucketseat-sources-availability--source-pills', 'dark'));
    const alamoBtn = page.getByRole('button', { name: /Source: Alamo Drafthouse Cinema/i });
    await expect(alamoBtn).toBeVisible();
    await alamoBtn.click();

    const popover = page.getByRole('group', { name: /About this data from Alamo Drafthouse Cinema/i });
    await expect(popover).toBeVisible();
    await expect(popover.getByText('Live seat map', { exact: true })).toBeVisible();
    await expect(popover.getByRole('link', { name: /View on Alamo/i })).toHaveAttribute(
      'href',
      'https://drafthouse.com/austin/theater/mueller',
    );

    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('all 5 availability states render with source attribution and accessible touch targets', async ({ page }) => {
    await page.goto(storyUrl('bucketseat-sources-availability--availability-states', 'light'));

    for (const label of ['41 open · 14 pairs', '18 open · 4 pairs', '4 open · front row only', 'Sold out', 'IMAX · schedule only']) {
      await expect(page.getByText(label)).toBeVisible();
    }

    const pills = page.locator('.src-pill');
    await expect(pills).toHaveCount(5);

    const chipHeight = await page.locator('.avail-body').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(chipHeight).toBeGreaterThanOrEqual(44);
  });

  test('multi-source concert row displays both providers and destination-named CTA', async ({ page }) => {
    await page.goto(storyUrl('bucketseat-sources-availability--multi-source-row', 'dark'));
    await expect(page.getByRole('heading', { name: 'Khruangbin' })).toBeVisible();
    await expect(page.getByRole('link', { name: /View tickets on SeatGeek/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Source: SeatGeek/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Source: Ticketmaster/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /BucketSeat estimate/i })).toBeVisible();
  });

  test('sold-out seat map disables seat selection and clearly reports no seats available', async ({ page }) => {
    await page.goto(storyUrl('bucketseat-mui-design-system--sold-out-seat-map'));
    const picker = page.getByTestId('seat-map-picker');

    await expect(picker.getByTestId('no-available-seats')).toHaveText('No seats are currently available.');
    await expect(picker.locator('button[data-seat-id]:not([disabled])')).toHaveCount(0);
    await expect(picker.getByTestId('pick-best-3d')).toHaveCount(0);
    await expect(picker.getByTestId('continue-to-provider')).toBeDisabled();
  });
});
