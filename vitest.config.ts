import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
    exclude: ['tests/**', 'node_modules/**', 'dist/**', 'storybook-static/**'],
  },
});
