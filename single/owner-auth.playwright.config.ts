import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './owner-auth-e2e',
  workers: 1,
  use: { baseURL: process.env.OWNER_AUTH_BASE_URL ?? 'http://127.0.0.1:3303', trace: 'off' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: process.env.OWNER_AUTH_BASE_URL
    ? undefined
    : {
        command: 'pnpm --filter @hotelqr/superadmin exec vite preview --host 127.0.0.1 --port 3303',
        url: 'http://127.0.0.1:3303',
        reuseExistingServer: !process.env.CI,
      },
});
