import { defineConfig } from '@playwright/test';
export default defineConfig({
  workers: 2,
  retries: 0,
  reporter: 'list',
  timeout: 60000,
  use: { trace: 'off', screenshot: 'only-on-failure' },
  projects: ['chromium', 'firefox', 'webkit'].flatMap((browserName) =>
    [320, 1440].flatMap((width) => [
      {
        name: `${browserName}-${width}-staff`,
        testDir: './auth-branding-e2e',
        use: {
          browserName: browserName as 'chromium' | 'firefox' | 'webkit',
          baseURL: 'http://127.0.0.1:3302',
          viewport: { width, height: width === 320 ? 700 : 1000 },
        },
      },
      {
        name: `${browserName}-${width}-admin`,
        testDir: './owner-auth-e2e',
        testMatch: 'brand-settings.spec.ts',
        use: {
          browserName: browserName as 'chromium' | 'firefox' | 'webkit',
          baseURL: 'http://127.0.0.1:3303',
          viewport: { width, height: width === 320 ? 700 : 1000 },
        },
      },
    ]),
  ),
  webServer: [
    {
      command: 'pnpm --filter @hotelqr/staff exec vite preview --host 127.0.0.1 --port 3302',
      url: 'http://127.0.0.1:3302',
    },
    {
      command: 'pnpm --filter @hotelqr/superadmin exec vite preview --host 127.0.0.1 --port 3303',
      url: 'http://127.0.0.1:3303',
    },
  ],
});
