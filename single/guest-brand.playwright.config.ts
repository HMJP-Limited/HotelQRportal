import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './guest-brand-e2e',
  workers: 1,
  timeout: 60000,
  use: { baseURL: 'http://127.0.0.1:3310', serviceWorkers: 'block', screenshot: 'only-on-failure' },
  webServer: {
    command: 'node scripts/guest-brand-server.mjs',
    url: 'http://127.0.0.1:3310',
    reuseExistingServer: false,
    timeout: 60000,
  },
});
