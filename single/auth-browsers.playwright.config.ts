import { defineConfig } from '@playwright/test';

const browserName = process.env.AUTH_BROWSER ?? 'webkit';
if (browserName !== 'webkit' && browserName !== 'firefox')
  throw new Error('AUTH_BROWSER must be webkit or firefox');

const staffOrigin = process.env.STAFF_AUTH_BASE_URL ?? 'http://127.0.0.1:3372';
const ownerOrigin = process.env.OWNER_AUTH_BASE_URL ?? 'http://127.0.0.1:3373';
process.env.AUTH_OWNER_ORIGIN = ownerOrigin;
const mobile = {
  hasTouch: true,
  deviceScaleFactor: 3,
  // Firefox does not implement Playwright's isMobile context option.
  ...(browserName === 'webkit' ? { isMobile: true } : {}),
};
const core = 'selected-themes.spec.ts';

export default defineConfig({
  testDir: './auth-responsive-e2e',
  outputDir: `./rollout-evidence/auth-browsers/${browserName}`,
  workers: 3,
  timeout: 60_000,
  retries: 0,
  reporter: 'list',
  use: {
    browserName,
    baseURL: staffOrigin,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'small-phone',
      testMatch: core,
      use: { ...mobile, viewport: { width: 320, height: 568 } },
    },
    // Detailed method, camera, reset, language and accessibility checks run on phones.
    { name: 'phone', use: { ...mobile, viewport: { width: 390, height: 844 } } },
    { name: 'tablet', testMatch: core, use: { ...mobile, viewport: { width: 768, height: 1024 } } },
    { name: 'laptop', testMatch: core, use: { viewport: { width: 1024, height: 768 } } },
    {
      name: 'desktop',
      testMatch: [
        core,
        'availability.spec.ts',
        'corporate-sso.spec.ts',
        'production-audit.spec.ts',
        'readiness.spec.ts',
        'layout.spec.ts',
      ],
      use: { viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'landscape',
      testMatch: core,
      use: { ...mobile, viewport: { width: 844, height: 390 } },
    },
    {
      name: 'owner-desktop',
      testDir: './owner-auth-e2e',
      testMatch: ['login.spec.ts', 'appearance.spec.ts'],
      use: { baseURL: ownerOrigin, viewport: { width: 1440, height: 1000 } },
    },
    {
      name: 'owner-phone',
      testDir: './owner-auth-e2e',
      testMatch: ['login.spec.ts', 'appearance.spec.ts'],
      use: { ...mobile, baseURL: ownerOrigin, viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    ...(!process.env.STAFF_AUTH_BASE_URL
      ? [
          {
            command: 'pnpm --filter @hotelqr/staff exec vite preview --host 127.0.0.1 --port 3372',
            url: staffOrigin,
            reuseExistingServer: false,
          },
        ]
      : []),
    ...(!process.env.OWNER_AUTH_BASE_URL
      ? [
          {
            command:
              'pnpm --filter @hotelqr/superadmin exec vite preview --host 127.0.0.1 --port 3373',
            url: ownerOrigin,
            reuseExistingServer: false,
          },
        ]
      : []),
  ],
});
