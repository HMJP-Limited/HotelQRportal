import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './staff-designs-e2e',
  outputDir: process.env.STAFF_DESIGN_OUTPUT ?? '/tmp/hotelqr-staff-designs-results',
  workers: 2,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.STAFF_DESIGN_STAFF_ORIGIN ?? 'http://127.0.0.1:3402',
    browserName:
      process.env.STAFF_DESIGN_BROWSER === 'webkit'
        ? 'webkit'
        : process.env.STAFF_DESIGN_BROWSER === 'firefox'
          ? 'firefox'
          : 'chromium',
    trace: process.env.STAFF_DESIGN_TRACE ? 'retain-on-failure' : 'off',
  },
  webServer:
    process.env.STAFF_DESIGN_STAFF_ORIGIN && process.env.STAFF_DESIGN_OWNER_ORIGIN
      ? undefined
      : [
          {
            command: 'pnpm --filter @hotelqr/staff exec vite preview --host 127.0.0.1 --port 3402',
            url: 'http://127.0.0.1:3402',
            reuseExistingServer: !process.env.CI,
          },
          {
            command:
              'pnpm --filter @hotelqr/superadmin exec vite preview --host 127.0.0.1 --port 3403',
            url: 'http://127.0.0.1:3403',
            reuseExistingServer: !process.env.CI,
          },
        ],
});
