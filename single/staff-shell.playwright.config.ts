import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './staff-shell-e2e',
  workers: 2,
  retries: 0,
  timeout: 45000,
  use: {
    baseURL: process.env.STAFF_SHELL_ORIGIN ?? 'http://127.0.0.1:3307',
    browserName:
      process.env.STAFF_SHELL_BROWSER === 'webkit'
        ? 'webkit'
        : process.env.STAFF_SHELL_BROWSER === 'firefox'
          ? 'firefox'
          : 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'wide', use: { viewport: { width: 1920, height: 1080 } } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'laptop', use: { viewport: { width: 1024, height: 768 } } },
    { name: 'tablet', use: { viewport: { width: 768, height: 1024 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 } } },
    { name: 'small-phone', use: { viewport: { width: 320, height: 568 } } },
    { name: 'landscape', use: { viewport: { width: 844, height: 390 } } },
  ],
  webServer: process.env.STAFF_SHELL_ORIGIN
    ? undefined
    : {
        command: 'pnpm --filter @hotelqr/staff exec vite preview --host 127.0.0.1 --port 3307',
        url: 'http://127.0.0.1:3307',
        reuseExistingServer: !process.env.CI,
      },
});
