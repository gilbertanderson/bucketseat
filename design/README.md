# BucketSeat Design System & design2code Sync

BucketSeat shares Gilbert Anderson's design system (`gilbertanderson.github.io/design-sync/tokens.json`) and regenerates its theme files using [`design2code`](https://github.com/gilbertanderson/design2code).

## Files

- `design/tokens.json` — Mirrored copy of the shared W3C Design Tokens (`gilbertanderson.github.io/design-sync/tokens.json`). Do not edit by hand; update upstream or export from Figma and re-sync.
- `design/tokens.app.json` — BucketSeat-specific tokens (availability states and source-attribution pills) defined as aliases (`{color.<scheme>.*}`) into `design/tokens.json`.
- `design/tokens.lock.json` — Records the upstream commit and timestamp of the last pull.
- `src/design/theme.css` — Generated light + dark CSS custom properties (`--color-*`, `--font-*`, `--radius-*`, `--size-*`, `--motion-*`, `--availability-*`, `--source-*`).
- `src/design/generated/theme.mui.ts` & `theme.mui.json` — Generated MUI theme options (light and dark), compatible with the MUI Figma sync plugin round-trip.

## Commands

```bash
npm run design2code        # Regenerate src/design/* from design/tokens*.json
npm run design2code:check  # Fail if generated files are stale (runs in CI)
npm run design2code:pull   # Pull latest shared tokens from gilbertanderson.github.io and regenerate
npm run storybook          # Launch BucketSeat Storybook on http://localhost:6006
npm run build-storybook    # Build static Storybook to storybook-static/ (CI publishes to /storybook/)
npm test                   # Run Vitest unit tests (src/**/*.test.ts)
npm run test:e2e           # Run Playwright E2E tests against built Storybook (tests/*.spec.ts)
```

## Syncing from Figma

- **Figma design system file:** `https://www.figma.com/file/WQdg3ROMaHuxwgd6ZO4s0n?node-id=0:1&locale=en&type=design` (recorded in `design/tokens.lock.json`).
- **MUI integration:** `src/design/muiTheme.ts` wraps the design2code-generated `themeOptionsLight` and `themeOptionsDark` (`src/design/generated/theme.mui.ts`) in MUI's `ThemeProvider` for both the app (`src/App.tsx`) and Storybook (`.storybook/preview.tsx`).

When syncing updates from Figma (`MCP → API → Web Scrape` priority):

1. Extract variables/styles via **Figma MCP** (`design2code`) against `WQdg3ROMaHuxwgd6ZO4s0n` (or via `FIGMA_TOKEN` against `api.figma.com` if MCP is unavailable).
2. Update `design/tokens.json` (and upstream `gilbertanderson.github.io/design-sync/tokens.json` so every app stays aligned), or import `src/design/generated/theme.mui.json` into Figma via `mui-figma-sync-plugin` for round-trip edits.
3. Run `npm run design2code` and verify in Storybook (`npm run storybook`) + Playwright (`npm run test:e2e`).
