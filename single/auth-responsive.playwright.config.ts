import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './auth-responsive-e2e',
  workers: 2,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3302',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'small-phone', use: { viewport: { width: 320, height: 568 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 } } },
    { name: 'tablet', use: { viewport: { width: 768, height: 1024 } } },
    { name: 'laptop', use: { viewport: { width: 1024, height: 768 } } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'landscape', use: { viewport: { width: 844, height: 390 } } },
  ],
  webServer: [
    {
      command: 'pnpm --filter @hotelqr/staff exec vite preview --host 127.0.0.1 --port 3302',
      url: 'http://127.0.0.1:3302',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter @hotelqr/superadmin exec vite preview --host 127.0.0.1 --port 3303',
      url: 'http://127.0.0.1:3303',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
