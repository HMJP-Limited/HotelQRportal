import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './staff-workspaces-e2e',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: { baseURL: process.env.STAFF_WORKSPACES_ORIGIN ?? 'http://127.0.0.1:3302', trace: 'off' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: process.env.STAFF_WORKSPACES_ORIGIN
    ? undefined
    : {
        command: 'pnpm --filter @hotelqr/staff exec vite preview --host 127.0.0.1 --port 3302',
        url: 'http://127.0.0.1:3302',
        reuseExistingServer: !process.env.CI,
      },
});
