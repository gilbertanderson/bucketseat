import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
    launchOptions: {
      executablePath: process.env.CHROME_PATH || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  projects: [
    {
      name: 'storybook',
      testMatch: /storybook\.spec\.ts/,
      use: { baseURL: 'http://127.0.0.1:6007' },
    },
    {
      name: 'app',
      testMatch: /app\.spec\.ts/,
      use: { baseURL: 'http://127.0.0.1:4173' },
    },
    {
      name: 'guardrails',
      testMatch: /guardrails\.spec\.ts/,
      use: { baseURL: 'http://127.0.0.1:4173' },
    },
  ],
  webServer: [
    {
      command: 'npx vite preview --outDir storybook-static --base / --host 127.0.0.1 --port 6007 --strictPort',
      url: 'http://127.0.0.1:6007',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
      url: 'http://127.0.0.1:4173/bucketseat/',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
