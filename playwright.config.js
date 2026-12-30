import { defineConfig } from '@playwright/test';

// Uses the Chrome already on the computer, so there is no browser download.
export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.js',
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  reporter: 'list',
  use: { channel: 'chrome', screenshot: 'only-on-failure' },
});
