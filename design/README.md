# BucketSeat Design System & design2code Sync

BucketSeat's product tokens live in `design/tokens.json` and regenerate theme files using [`design2code`](https://github.com/gilbertanderson/design2code). The palette, type, and radii follow the public Atom Tickets visual language: scarlet primary actions, near-black ink, white cards, charcoal cinema surfaces, and Inter for UI text. Logos, wordmarks, and proprietary artwork are not copied.

## Files

- `design/tokens.json` — BucketSeat W3C Design Tokens. Edit here, then run `npm run design2code`.
- `design/tokens.app.json` — BucketSeat-specific tokens (availability states and source-attribution pills) defined as aliases (`{color.<scheme>.*}`) into `design/tokens.json`.
- `design/tokens.lock.json` — Records the earlier shared-token pull. `npm run design2code:pull` would overwrite the product palette with that upstream file; do not run it unless you intend to restore the shared cream system.
- `src/design/theme.css` — Generated light + dark CSS custom properties (`--color-*`, `--font-*`, `--radius-*`, `--size-*`, `--motion-*`, `--availability-*`, `--source-*`).
- `src/design/generated/theme.mui.ts` & `theme.mui.json` — Generated MUI theme options (light and dark), compatible with the MUI Figma sync plugin round-trip.

## Commands

```bash
npm run design2code        # Regenerate src/design/* from design/tokens*.json
npm run design2code:check  # Fail if generated files are stale (runs in CI)
npm run design2code:pull   # Pull the old shared tokens from gilbertanderson.github.io and regenerate
npm run storybook          # Launch BucketSeat Storybook on http://localhost:6006
npm run build-storybook    # Build static Storybook to storybook-static/ (CI publishes to /storybook/)
npm test                   # Run Vitest unit tests (src/**/*.test.ts)
npm run test:e2e           # Run Playwright E2E tests against built Storybook (tests/*.spec.ts)
```

## MUI

`src/design/muiTheme.ts` wraps the design2code-generated `themeOptionsLight` and `themeOptionsDark` (`src/design/generated/theme.mui.ts`) in MUI's `ThemeProvider` for both the app (`src/App.tsx`) and Storybook (`.storybook/preview.tsx`). Contained primary buttons use the scarlet CTA fill in both schemes so white labels stay readable on dark pages.
