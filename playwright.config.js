import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:5199/cadeira-vr/',
    viewport: { width: 400, height: 800 },
    launchOptions: {
      // CHROMIUM_PATH lets a machine use its own Chromium instead of Playwright's download.
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: 'pnpm exec vite --port 5199 --strictPort',
    url: 'http://localhost:5199/cadeira-vr/',
    reuseExistingServer: !process.env.CI,
  },
});
