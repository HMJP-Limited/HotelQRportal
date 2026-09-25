import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_GUEST_BASE_URL ?? 'http://hotelqrportal-guest:3000',
    ignoreHTTPSErrors: process.env.E2E_ALLOW_INSECURE_TLS === 'true',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'mobile-chromium',
      grepInvert: /@offline/,
      use: {
        ...devices['Pixel 7'],
        launchOptions:
          process.env.E2E_ALLOW_INSECURE_TLS === 'true'
            ? { args: ['--ignore-certificate-errors', '--disable-quic'] }
            : undefined,
      },
    },
    {
      name: 'mobile-chromium-offline',
      grep: /@offline/,
      use: {
        ...devices['Pixel 7'],
        launchOptions:
          process.env.E2E_ALLOW_INSECURE_TLS === 'true'
            ? { args: ['--ignore-certificate-errors', '--disable-quic'] }
            : undefined,
      },
    },
  ],
});
