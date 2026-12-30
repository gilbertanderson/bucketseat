import { expect, test } from '@playwright/test';

test.describe('BucketSeat — 2D-First Finder, 70/30 Split 3D Studio, Mobile HUD & WebXR VR/MR', () => {
  test('desktop default opens in 2D Dark Horizon OS HUD Finder with zero initial WebGL, supports Map + persistent Watchlist', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await expect(page.getByTestId('finder-view')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-surface', 'hud');
    // Zero 3D canvas mounted on initial 2D landing
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'All' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Sports' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Flights' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Trains' })).toBeVisible();
    await expect(page.locator('[aria-label="Availability by day"]')).toBeHidden();
    await page.getByTestId('toggle-filters').click();
    await expect(page.locator('[aria-label="Availability by day"]')).toBeVisible();
    await page.getByTestId('toggle-filters').click();

    await expect(page.getByRole('heading', { name: 'Dune: Part Three' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Khruangbin' })).toBeVisible();

    // Switch to Map view and click a venue pin
    await page.getByTestId('view-map').click();
    await expect(page.getByTestId('venue-map-view')).toBeVisible();
    const firstPin = page.locator('[data-testid^="map-pin-"]').first();
    await expect(firstPin).toBeVisible();
    await firstPin.click();

    // Return to List view and toggle editorial / HUD translucent surface
    await page.getByTestId('view-list').click();
    await page.getByTestId('toggle-surface').click();
    await expect(page.locator('html')).toHaveAttribute('data-surface', 'editorial');
    await page.getByTestId('toggle-surface').click();
    await expect(page.locator('html')).toHaveAttribute('data-surface', 'hud');

    // Pin Khruangbin to Watchlist, open Watchlist drawer, and confirm persistence across reload
    await page.getByRole('button', { name: /^Watch$/ }).first().click();
    await page.getByTestId('open-watchlist').click();
    await expect(page.getByTestId('watchlist-drawer')).toBeVisible();
    await expect(page.getByTestId('watchlist-drawer')).toContainText('Khruangbin');
    await page.getByTestId('watchlist-drawer').getByRole('button', { name: 'Close' }).click();

    await page.reload();
    await expect(page.getByTestId('open-watchlist')).toContainText('1');
    await page.getByTestId('toggle-theme').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByTestId('toggle-theme').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect
      .poll(() =>
        page.evaluate(() => getComputedStyle(document.body).backgroundImage),
      )
      .toContain('rgb(18, 18, 20)');
    expect(errors).toEqual([]);
  });

  test('Finder keeps location and seat count visible while advanced filters remain collapsible', async ({ page }) => {
    await page.goto('/bucketseat/');
    await expect(page.getByTestId('finder-view')).toBeVisible();

    const postalCode = page.getByRole('textbox', { name: 'Postal code' });
    const seats = page.getByRole('combobox', { name: 'Seats' });
    const search = page.getByRole('textbox', { name: 'Search movies, concerts, sports, flights, or trains' });
    const filters = page.getByTestId('toggle-filters');
    await expect(postalCode).toBeVisible();
    await expect(seats).toBeVisible();
    await expect(filters).toHaveAttribute('aria-expanded', 'false');

    const [searchBounds, postalBounds, seatsBounds, filterBounds] = await Promise.all([
      search.boundingBox(),
      postalCode.boundingBox(),
      seats.boundingBox(),
      filters.boundingBox(),
    ]);
    expect(searchBounds).not.toBeNull();
    expect(postalBounds).not.toBeNull();
    expect(seatsBounds).not.toBeNull();
    expect(filterBounds).not.toBeNull();
    expect([postalBounds!.y, seatsBounds!.y, filterBounds!.y].every((y) => Math.abs(y - searchBounds!.y) < 2)).toBe(
      true,
    );

    await postalCode.fill('78704');
    await expect(postalCode).toHaveValue('78704');
    await page.getByTestId('view-map').click();
    await expect(page.getByTestId('venue-map-view')).toContainText('78704 · 15 mi radius');
    await page.getByTestId('view-list').click();

    const summary = page.getByText(/^\d+ options?$/);
    const beforeSeatChange = await summary.textContent();
    await seats.click();
    await page.getByRole('option', { name: '6 seats' }).click();
    await expect(seats).toContainText('6 seats');
    await expect.poll(() => summary.textContent()).not.toBe(beforeSeatChange);

    await filters.click();
    await expect(filters).toHaveAttribute('aria-expanded', 'true');
    const radius = page.getByRole('combobox', { name: 'Radius' });
    const sort = page.getByRole('combobox', { name: 'Sort' });
    await expect(radius).toBeVisible();
    await expect(sort).toBeVisible();
    await sort.click();
    await page.getByRole('option', { name: 'Soonest' }).click();
    await expect(sort).toContainText('Soonest');

    const availability = page.getByRole('button', { name: /Only available/ });
    await availability.click();
    await expect(page.getByRole('button', { name: 'Include sold out' })).toBeVisible();
  });

  test('desktop 2D seat map -> seat pick launches 70/30 Split 3D Studio with seat-hopping, Compare 3 seats, H key & Esc', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await expect(page.getByTestId('finder-view')).toBeVisible();

    // Source pill opens provenance popover and closes on Escape
    const alamoPill = page.getByRole('button', { name: /Source: Alamo Drafthouse Cinema/i }).first();
    await alamoPill.click();
    await expect(page.getByRole('group', { name: /About this data from Alamo Drafthouse Cinema/i })).toBeVisible();
    await page.keyboard.press('Escape');

    // Click a movie showtime tile -> opens simple 2D seat map first (still zero 3D canvas)
    await page.locator('button.avail-clickable').first().click();
    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();
    await expect(page.getByTestId('split-3d-studio')).toHaveCount(0);
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(picker.locator('button.bs-seat-cell-unavailable').first()).toBeDisabled();
    await expect(picker.getByText('Seat map source')).toBeVisible();

    // Selecting any open seat immediately launches the full-viewport 70/30 Split 3D Studio
    await picker.locator('button[data-seat-id]:not([disabled])').first().click();
    const studio = page.getByTestId('split-3d-studio');
    await expect(studio).toBeVisible();
    const viewer = studio.getByTestId('cinema-3d-viewer');
    await expect(viewer).toBeVisible();
    const initialSeat = await viewer.getAttribute('data-zoomed-seat');
    expect(initialSeat).toBeTruthy();

    // Pin seat A for Compare, hop to another seat via the docked 2D seat map, and pin seat B
    await studio.getByTestId('pin-compare-seat').click();
    await expect(studio.getByTestId(`compare-seat-${initialSeat}`)).toBeVisible();

    const dockedSeats = studio.locator('.bs-studio-dock button[data-seat-id]:not([disabled])');
    const seatCount = await dockedSeats.count();
    expect(seatCount).toBeGreaterThan(2);
    await dockedSeats.nth(seatCount - 1).click();
    const hoppedSeat = await viewer.getAttribute('data-zoomed-seat');
    expect(hoppedSeat).not.toBe(initialSeat);
    await expect(viewer).toHaveAttribute('data-camera-mode', 'first-person');
    await expect(studio.getByTestId('seat-look-hint')).toContainText('look around from this seat');

    // Toggle translucent HUD visibility with H key
    await page.keyboard.press('h');
    await expect(viewer).toHaveAttribute('data-hud-hidden', 'true');
    await page.keyboard.press('h');
    await expect(viewer).toHaveAttribute('data-hud-hidden', 'false');

    // Escape returns cleanly back to the 2D seat map
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('split-3d-studio')).toHaveCount(0);
    await expect(page.getByTestId('seat-map-picker')).toBeVisible();

    // Concert Arena 3D Studio works identically (Khruangbin at Moody Center)
    await page.getByTestId('toggle-filters').click();
    await page.getByRole('tab', { name: 'Concerts' }).click();
    await page.getByRole('button', { name: 'Pick seats' }).first().click();
    await page.getByTestId('pick-best-3d').click();
    await expect(page.getByTestId('split-3d-studio')).toBeVisible();
    await expect(page.getByTestId('cinema-3d-viewer')).toHaveAttribute('data-venue-template', 'arena');

    // Full-scale 3D Concert Hall (ImmersiveVenue) opens from studio or card with real show details & booking CTA
    await page.getByRole('button', { name: 'Full 3D Hall' }).click();
    const venue = page.getByTestId('immersive-venue');
    await expect(venue).toBeVisible();
    await expect(venue.getByRole('heading', { name: 'Khruangbin' })).toBeVisible();
    await expect(venue.getByRole('link', { name: /See tickets on SeatGeek/i })).toBeVisible();
    await venue.getByTestId('immersive-back').click();
    await expect(venue).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('seat picker keeps the 2D map available in 3D and selecting the active seat returns to 2D', async ({ page }) => {
    await page.goto('/bucketseat/');
    await page.locator('button.avail-clickable').first().click();

    const picker = page.getByTestId('seat-map-picker');
    await expect(picker.getByRole('heading', { name: 'Choose your seats' })).toBeVisible();
    await expect(picker.getByTestId('preview-only-notice')).toContainText('Purchasing deferred');
    await expect(picker.getByTestId('continue-to-provider')).toBeDisabled();

    const seat = picker.locator('button[data-seat-id]:not([disabled])').first();
    const seatId = await seat.getAttribute('data-seat-id');
    expect(seatId).toBeTruthy();
    await seat.click();

    const studio = page.getByTestId('split-3d-studio');
    await expect(studio).toBeVisible();
    await expect(studio.locator('.bs-studio-dock [role="grid"]')).toBeVisible();
    await expect(studio.getByTestId('preview-only-notice')).toContainText('Purchasing deferred');
    await expect(studio.getByText('Seat map source')).toBeVisible();
    await expect(studio.locator(`.bs-studio-dock button[data-seat-id="${seatId}"]`)).toHaveAttribute('aria-pressed', 'true');

    await studio.locator(`.bs-studio-dock button[data-seat-id="${seatId}"]`).click();
    await expect(page.getByTestId('split-3d-studio')).toHaveCount(0);
    await expect(picker).toBeVisible();
    await expect(picker.getByTestId('preview-only-notice')).toContainText('Purchasing deferred');
    await expect(picker.getByText('Seat map source')).toBeVisible();
    await expect(picker.getByTestId('continue-to-provider')).toBeDisabled();

    await picker.locator('button[data-seat-id]:not([disabled])').first().click();
    await expect(studio.getByTestId('studio-exit-btn')).toBeVisible();
    await studio.getByTestId('studio-exit-btn').click();
    await expect(studio).toHaveCount(0);
    await expect(picker).toHaveCount(0);
    await expect(page.getByTestId('finder-view')).toBeVisible();
  });

  test('mobile (390x844, touch): auto-enables translucent HUD, single-row header <= 66px, zero overflow, touch 70/30 Split 3D Studio', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await expect(page.getByTestId('finder-view')).toBeVisible();
    // Auto-detects small/touch viewport -> Cupertino / One UI translucent HUD surface
    await expect(page.locator('html')).toHaveAttribute('data-surface', 'hud');
    await expect(page.getByRole('textbox', { name: 'Postal code' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Seats' })).toBeVisible();
    await expect(page.getByTestId('toggle-filters')).toHaveAttribute('aria-expanded', 'false');

    // Single-row compact header guard
    const headerHeight = await page.locator('header').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(headerHeight).toBeLessThanOrEqual(66);

    // Zero horizontal overflow
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // SourcePill popover clamps inside 390px screen
    const pill = page.getByRole('button', { name: /Source:/i }).first();
    await pill.tap();
    const popover = page.locator('.src-pop').first();
    await expect(popover).toBeVisible();
    const box = await popover.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(391);
    await page.keyboard.press('Escape');

    // Tap showtime -> simple 2D map -> tap open seat -> 70/30 Split 3D Studio with frosted bottom sheet
    await page.locator('button.avail-clickable').first().tap();
    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    await picker.locator('button[data-seat-id]:not([disabled])').first().tap();

    const studio = page.getByTestId('split-3d-studio');
    await expect(studio).toBeVisible();
    await expect(studio.getByTestId('cinema-3d-viewer')).toBeVisible();
    await expect(studio.getByTestId('studio-back-btn')).toBeVisible();
    await expect(studio.locator('.bs-studio-dock [role="grid"]')).toBeVisible();
    await expect(studio.getByTestId('preview-only-notice')).toBeVisible();
    expect(errors).toEqual([]);
    await context.close();
  });

  test('Meta VR & Mixed Reality: enables both Enter VR and Enter MR when WebXR supports immersive-vr + immersive-ar', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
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
    await page.locator('button.avail-clickable').first().click();
    await page.getByTestId('pick-best-3d').click();

    const enterVrBtn = page.getByTestId('enter-vr-button');
    const enterMrBtn = page.getByTestId('enter-mr-button');
    await expect(enterVrBtn).toBeVisible();
    await expect(enterVrBtn).toBeEnabled();
    await expect(enterMrBtn).toBeVisible();
    await expect(enterMrBtn).toBeEnabled();
    await expect(page.getByTestId('vr-status-note')).toContainText(/Quest VR \+ Mixed Reality/i);
    expect(errors).toEqual([]);
  });

  test('Live URL (MCP) inspector opens a normalized seat map directly into 70/30 Split 3D Studio', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await page.getByTestId('toggle-filters').click();
    await page.getByTestId('toggle-mcp-inspector').click();
    await expect(page.getByTestId('live-url-inspector')).toBeVisible();
    await page.getByTestId('mcp-demo-cinema').click();

    await expect(page.getByTestId('split-3d-studio')).toBeVisible();
    await expect(page.getByTestId('cinema-3d-viewer')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('desktop seat select enters first-person, hopping seats moves the viewpoint, and drag looks around', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await page.locator('button.avail-clickable').first().click();
    const picker = page.getByTestId('seat-map-picker');
    await picker.locator('button[data-seat-id]:not([disabled])').first().click();

    const studio = page.getByTestId('split-3d-studio');
    const viewer = studio.getByTestId('cinema-3d-viewer');
    await expect(viewer).toBeVisible();
    await expect(viewer).toHaveAttribute('data-camera-mode', 'first-person');
    await expect(studio.getByText(/First-person · Seat /)).toBeVisible();
    await expect(studio.getByTestId('view-source-link')).toBeVisible();

    await expect.poll(async () => viewer.getAttribute('data-eye-z')).not.toBeNull();
    const firstSeat = await viewer.getAttribute('data-zoomed-seat');
    const firstEye = {
      x: await viewer.getAttribute('data-eye-x'),
      y: await viewer.getAttribute('data-eye-y'),
      z: await viewer.getAttribute('data-eye-z'),
    };
    const firstYaw = Number(await viewer.getAttribute('data-look-yaw'));

    const canvas = viewer.locator('canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width * 0.45;
    const cy = box!.y + box!.height * 0.5;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 140, cy + 20, { steps: 10 });
    await page.mouse.up();

    await expect.poll(async () => Number(await viewer.getAttribute('data-look-yaw'))).not.toBeCloseTo(firstYaw, 3);
    expect(await viewer.getAttribute('data-eye-x')).toBe(firstEye.x);
    expect(await viewer.getAttribute('data-eye-z')).toBe(firstEye.z);

    const dockedSeats = studio.locator('.bs-studio-dock button[data-seat-id]:not([disabled])');
    const seatCount = await dockedSeats.count();
    await dockedSeats.nth(seatCount - 1).click();
    await expect.poll(async () => viewer.getAttribute('data-zoomed-seat')).not.toBe(firstSeat);
    await expect(viewer).toHaveAttribute('data-camera-mode', 'first-person');
    await expect
      .poll(async () => `${await viewer.getAttribute('data-eye-x')},${await viewer.getAttribute('data-eye-z')}`)
      .not.toBe(`${firstEye.x},${firstEye.z}`);

    await expect(studio.getByTestId('view-source-link')).toHaveAttribute('target', '_blank');
    expect(errors).toEqual([]);
  });

  test('Flights: cabin seat map with zones/EXIT opens 3D aircraft cabin, 6\'4" knee check & 1:20 fuselage cutaway', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await page.getByRole('tab', { name: 'Flights' }).click();
    await expect(page.getByText(/A321neo/).first()).toBeVisible();
    await page.locator('button.avail-clickable').first().click();

    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();
    await expect(picker.locator('.bs-cabin-zone-divider').first()).toBeVisible();
    await picker.locator('button[data-seat-id]:not([disabled])').first().click();

    const studio = page.getByTestId('split-3d-studio');
    const viewer = studio.getByTestId('cinema-3d-viewer');
    await expect(viewer).toHaveAttribute('data-venue-template', 'aircraft');
    await expect(studio.getByTestId('optical-telemetry')).toContainText(/pitch/);

    await studio.getByTestId('toggle-crowd').click();
    await expect(studio.getByTestId('crowd-obstruction-pill')).toContainText(/6'4" knees/);

    await studio.getByTestId('toggle-dollhouse').click();
    await expect(viewer).toHaveAttribute('data-dollhouse', 'true');
    expect(errors).toEqual([]);
  });

  test('Trains: railcar seat map opens 3D train cabin with facing telemetry & 1:20 railcar cutaway', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await page.getByRole('tab', { name: 'Trains' }).click();
    await expect(page.getByText(/Acela/).first()).toBeVisible();
    await page.locator('button.avail-clickable').first().click();

    const picker = page.getByTestId('seat-map-picker');
    await expect(picker).toBeVisible();
    await expect(picker.locator('.bs-cabin-table-bar').first()).toBeVisible();
    await picker.locator('button[data-seat-id]:not([disabled])').first().click();

    const studio = page.getByTestId('split-3d-studio');
    const viewer = studio.getByTestId('cinema-3d-viewer');
    await expect(viewer).toHaveAttribute('data-venue-template', 'train');
    await expect(studio.getByTestId('optical-telemetry')).toContainText(/Forward|Backward/);

    await studio.getByTestId('toggle-dollhouse').click();
    await expect(viewer).toHaveAttribute('data-dollhouse', 'true');
    expect(errors).toEqual([]);
  });

  test('Concert Arena loads with live crowd atmosphere and cycles 6\'4" standing obstruction check', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await page.getByRole('tab', { name: 'Concerts' }).click();
    await page.getByRole('button', { name: 'Pick seats' }).first().click();
    await page.getByTestId('pick-best-3d').click();

    const studio = page.getByTestId('split-3d-studio');
    const viewer = studio.getByTestId('cinema-3d-viewer');
    await expect(viewer).toHaveAttribute('data-venue-template', 'arena');
    await expect(viewer).toHaveAttribute('data-crowd-mode', 'crowd');

    await studio.getByTestId('toggle-crowd').click();
    await expect(viewer).toHaveAttribute('data-crowd-mode', 'tall_ahead');
    await expect(studio.getByTestId('crowd-obstruction-pill')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Sports: 2D octagonal arena map -> Section 207 inline 3D drawer & Row scrubber -> fullscreen 3D with 2D mini-map switcher', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    await page.getByRole('tab', { name: 'Sports' }).click();
    await expect(page.getByRole('heading', { name: 'Atlanta Hawks at San Antonio Spurs' })).toBeVisible();

    await page.getByTestId('pick-section-spurs-hawks-arena').click();
    await expect(page.getByTestId('sports-bowl-picker')).toBeVisible();
    // Zero WebGL canvas mounted until user taps a section
    await expect(page.locator('canvas')).toHaveCount(0);

    await page.getByTestId('bowl-section-207').click();
    await expect(page.getByTestId('sports-inline-3d-drawer')).toBeVisible();
    await expect(page.getByTestId('sports-row-scrubber')).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(1);

    await page.getByTestId('sports-row-4').click();
    await page.getByTestId('sports-expand-3d').click();
    await expect(page.getByTestId('sports-fullscreen-3d')).toBeVisible();
    await expect(page.getByTestId('sports-fullscreen-title')).toContainText('Section 207');
    await expect(page.getByTestId('sports-thumb-switcher')).toBeVisible();

    await page.getByTestId('thumb-2d-minimap').click();
    await expect(page.getByTestId('sports-minimap-drawer')).toBeVisible();
    await page.getByTestId('sports-minimap-drawer').getByTestId('bowl-section-105').click();
    await expect(page.getByTestId('sports-fullscreen-title')).toContainText('Section 105');

    await page.getByTestId('sports-fullscreen-close').click();
    await expect(page.getByTestId('sports-fullscreen-3d')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('Omnibox: StubHub Spurs URL -> Section 207 3D drawer, flight DL402 -> 3D aircraft, Acela 2154 -> 3D train, F1 excluded', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto('/bucketseat/');
    const omnibox = page.getByLabel('Search movies, concerts, sports, flights, or trains');

    // 1. StubHub Spurs URL -> jumps straight to Sports Bowl Section 207 inline 3D drawer
    await omnibox.fill(
      'https://www.stubhub.com/san-antonio-spurs-san-antonio-tickets-12-27-2026/event/161713862/?quantity=2&sections=149077&ticketClasses=329',
    );
    await expect(page.getByTestId('omnibox-resolve-bar')).toBeVisible();
    await page.getByTestId('omnibox-jump-btn').click();
    await expect(page.getByTestId('sports-bowl-picker')).toBeVisible();
    await expect(page.getByTestId('sports-inline-3d-drawer')).toBeVisible();
    await expect(page.getByTestId('sports-inline-3d-drawer')).toContainText('Section 207');
    await page.getByTestId('sports-bowl-picker').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('sports-bowl-picker')).toBeHidden();

    // 2. Flight code DL402 -> 3D aircraft cabin studio
    await omnibox.fill('DL402');
    await expect(page.getByTestId('omnibox-resolve-bar')).toBeVisible();
    await page.getByTestId('omnibox-jump-btn').click();
    const studio = page.getByTestId('split-3d-studio');
    await expect(studio).toBeVisible();
    await expect(studio.getByTestId('cinema-3d-viewer')).toHaveAttribute('data-venue-template', 'aircraft');
    await page.getByTestId('studio-back-btn').click();
    await expect(studio).toBeHidden();

    // 3. Train number Acela 2154 -> 3D railcar studio
    await omnibox.fill('Acela 2154');
    await expect(page.getByTestId('omnibox-resolve-bar')).toBeVisible();
    await page.getByTestId('omnibox-jump-btn').click();
    await expect(studio).toBeVisible();
    await expect(studio.getByTestId('cinema-3d-viewer')).toHaveAttribute('data-venue-template', 'train');
    await page.getByTestId('studio-back-btn').click();
    await expect(studio).toBeHidden();

    // 4. F1 query -> explicit exclusion message, no fabricated 3D venue
    await omnibox.fill('F1 Austin Grand Prix');
    await expect(page.getByTestId('omnibox-resolve-bar')).toBeVisible();
    await page.getByTestId('omnibox-jump-btn').click();
    await expect(page.getByTestId('omnibox-feedback')).toContainText(/temporary seating/i);
    await expect(studio).toBeHidden();
    await expect(page.getByTestId('sports-bowl-picker')).toBeHidden();

    expect(errors).toEqual([]);
  });
});
