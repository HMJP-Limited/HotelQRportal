import { test, expect } from '@playwright/test';

test('super admin configuration saves the hotel staff theme and retains failed selections', async ({
  page,
}) => {
  // This batch saves and reloads the complete authentication theme gallery.
  test.setTimeout(120_000);
  let documentLoad = 0;
  let authSection = false;
  const reloadSettings = async () => {
    // Verify persistence in a fresh document rather than relying on cached reload events.
    const url = new URL(page.url());
    url.searchParams.set('documentLoad', String(++documentLoad));
    await page.goto(url.toString(), { waitUntil: 'domcontentloaded' });
    if (authSection && url.pathname.endsWith('/appearance'))
      await page.getByRole('button', { name: 'Staff authentication', exact: true }).click();
  };
  let theme = 'slate_operations';
  let authTheme = 'aura';
  let authFail = true;
  let fail = true;
  let qrDesign = 'signature_evergreen',
    qrRevision = 0;
  await page.addInitScript(() => {
    sessionStorage.setItem('hotelqr.owner.access', 'fixture-token');
    localStorage.setItem(
      'hotelqr.owner.user',
      JSON.stringify({
        id: 'owner',
        email: 'owner@example.test',
        name: 'Owner',
        roles: [{ role: 'group_admin', propertyId: '11111111-1111-4111-8111-111111111111' }],
      }),
    );
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/qr-design')) {
      if (route.request().method() === 'POST') {
        qrDesign = route.request().postDataJSON().design;
        qrRevision++;
      }
      return route.fulfill({
        json: {
          propertyId: '11111111-1111-4111-8111-111111111111',
          activeDesign: qrDesign,
          revision: qrRevision,
        },
      });
    }
    if (path.endsWith('/qr-design/preview'))
      return route.fulfill({
        json: {
          design: new URL(route.request().url()).searchParams.get('design'),
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="592"/>',
        },
      });
    if (path.endsWith('/auth-appearance')) {
      if (route.request().method() === 'PUT') {
        if (authFail) {
          authFail = false;
          return route.fulfill({ status: 503, json: { error: { message: 'Please retry.' } } });
        }
        authTheme = route.request().postDataJSON().theme;
      }
      return route.fulfill({ json: { theme: authTheme } });
    }
    if (path.endsWith('/appearance')) {
      if (route.request().method() === 'PUT') {
        if (fail) {
          fail = false;
          return route.fulfill({ status: 503, json: { error: { message: 'Please retry.' } } });
        }
        theme = route.request().postDataJSON().theme;
      }
      return route.fulfill({ json: { theme } });
    }
    if (path.endsWith('/overview'))
      return route.fulfill({
        json: {
          scope: { mode: 'single_hotel', properties: 1 },
          navigation: { staffPortalOrigin: 'https://staff.example.test' },
          metrics: {},
          recentOrders: [],
          recentAudit: [],
          properties: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              name: 'Theme Test Hotel',
              locale: 'en-NG',
              timeZone: 'Africa/Lagos',
              baseCurrency: 'NGN',
              status: 'active',
              outlets: [],
              _count: { rooms: 0, menuItems: 0, users: 1 },
            },
          ],
        },
      });
    return route.fulfill({ json: {} });
  });
  await page.goto('/settings/appearance');
  await expect(page.getByRole('heading', { name: 'Staff portal appearance' })).toBeVisible();
  await page.getByRole('radio', { name: /Graphite Night/ }).check();
  await page.getByRole('button', { name: 'Save staff portal theme' }).click();
  await expect(page.getByRole('alert')).toContainText('Your selection has been kept');
  expect(theme).toBe('slate_operations');
  await page.getByRole('button', { name: 'Save staff portal theme' }).click();
  await expect(page.locator('.owner-appearance .owner-message[role=status]')).toContainText(
    'Staff portal theme saved',
  );
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(page.getByRole('radio', { name: /Graphite Night/ })).toBeChecked();
  await page.goto('/settings/qr-designs');
  await expect(page.getByRole('radio', { name: /1. Signature Evergreen/ })).toBeChecked();
  await page.getByRole('radio', { name: /3. Midnight Brass/ }).check();
  await page.getByRole('button', { name: 'Use selected design' }).click();
  await expect(page.locator('.qr-printing-page .studio-success[role="status"]')).toContainText(
    'Active QR design saved',
  );
  expect(qrDesign).toBe('midnight_brass');
  await reloadSettings();
  await expect(page.getByRole('radio', { name: /3. Midnight Brass/ })).toBeChecked();
  await page.goto('/settings/appearance');
  authSection = true;
  await page.getByRole('button', { name: 'Staff authentication', exact: true }).click();
  const auth = page.locator('.auth-theme-settings');
  await expect(auth.locator('.auth-theme-grid input[type=radio]')).toHaveCount(12);
  await expect(auth.getByRole('status')).toContainText('Active: Aura');
  await auth.getByRole('radio', { name: /10. Access Hub/ }).check();
  expect(authTheme).toBe('aura');
  await expect(auth.getByRole('link', { name: /Preview Access Hub/ })).toHaveAttribute(
    'href',
    'https://staff.example.test/login?theme=access_hub',
  );
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByRole('alert')).toContainText('selection has been kept');
  await expect(auth.getByRole('radio', { name: /10. Access Hub/ })).toBeChecked();
  expect(authTheme).toBe('aura');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('access_hub');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /10. Access Hub/ })).toBeChecked();
  await expect(auth.getByRole('link', { name: 'Preview Prompt in a new tab' })).toHaveAttribute(
    'href',
    'https://staff.example.test/login?theme=prompt',
  );
  await auth.getByRole('radio', { name: /^Prompt/ }).check();
  expect(authTheme).toBe('access_hub');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('prompt');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /Prompt/ })).toBeChecked();
  await expect(auth.getByRole('link', { name: 'Preview Workspace in a new tab' })).toHaveAttribute(
    'href',
    'https://staff.example.test/login?theme=workspace',
  );
  await auth.getByRole('radio', { name: /^Workspace/ }).check();
  expect(authTheme).toBe('prompt');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('workspace');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /^Workspace/ })).toBeChecked();
  await expect(
    auth.getByRole('link', { name: 'Preview Slate Access in a new tab' }),
  ).toHaveAttribute('href', 'https://staff.example.test/login?theme=slate_access');
  await auth.getByRole('radio', { name: /^1\. Slate Access/ }).check();
  expect(authTheme).toBe('workspace');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('slate_access');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /^1\. Slate Access/ })).toBeChecked();
  await expect(
    auth.getByRole('link', { name: 'Preview Hospitality Sand in a new tab' }),
  ).toHaveAttribute('href', 'https://staff.example.test/login?theme=hospitality_sand');
  await auth.getByRole('radio', { name: /^2\. Hospitality Sand/ }).check();
  expect(authTheme).toBe('slate_access');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('hospitality_sand');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /^2\. Hospitality Sand/ })).toBeChecked();
  await expect(
    auth.getByRole('link', { name: 'Preview Graphite Security in a new tab' }),
  ).toHaveAttribute('href', 'https://staff.example.test/login?theme=graphite_security');
  await auth.getByRole('radio', { name: /^3\. Graphite Security/ }).check();
  expect(authTheme).toBe('hospitality_sand');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('graphite_security');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /^3\. Graphite Security/ })).toBeChecked();
  await expect(
    auth.getByRole('link', { name: 'Preview Quiet Focus in a new tab' }),
  ).toHaveAttribute('href', 'https://staff.example.test/login?theme=quiet_focus');
  await auth.getByRole('radio', { name: /^4\. Quiet Focus/ }).check();
  expect(authTheme).toBe('graphite_security');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('quiet_focus');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /^4\. Quiet Focus/ })).toBeChecked();
  await expect(auth.getByRole('link', { name: 'Preview Shift Desk in a new tab' })).toHaveAttribute(
    'href',
    'https://staff.example.test/login?theme=shift_desk',
  );
  await auth.getByRole('radio', { name: /^5\. Shift Desk/ }).check();
  expect(authTheme).toBe('quiet_focus');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('shift_desk');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /^5\. Shift Desk/ })).toBeChecked();
  await expect(
    auth.getByRole('link', { name: 'Preview Sage Courtyard in a new tab' }),
  ).toHaveAttribute('href', 'https://staff.example.test/login?theme=sage_courtyard');
  await auth.getByRole('radio', { name: /^7\. Sage Courtyard/ }).check();
  expect(authTheme).toBe('shift_desk');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('sage_courtyard');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /^7\. Sage Courtyard/ })).toBeChecked();
  await expect(
    auth.getByRole('link', { name: 'Preview Ivory Identity in a new tab' }),
  ).toHaveAttribute('href', 'https://staff.example.test/login?theme=ivory_identity');
  await auth.getByRole('radio', { name: /^8\. Ivory Identity/ }).check();
  expect(authTheme).toBe('sage_courtyard');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('ivory_identity');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /^8\. Ivory Identity/ })).toBeChecked();
  await auth.getByRole('radio', { name: /^10\. Access Hub/ }).check();
  expect(authTheme).toBe('ivory_identity');
  await auth.getByRole('button', { name: 'Save authentication theme' }).click();
  await expect(auth.getByText('Authentication theme saved.', { exact: false })).toBeVisible();
  expect(authTheme).toBe('access_hub');
  expect(theme).toBe('graphite_night');
  await reloadSettings();
  await expect(auth.getByRole('radio', { name: /^10\. Access Hub/ })).toBeChecked();
  await page.goto('/settings/qr-designs');
  await expect(page.locator('.qr-design-choice input[type="radio"]')).toHaveCount(25);
  await page.getByRole('radio', { name: /15. Palm Pavilion/ }).check();
  await page.getByRole('button', { name: 'Use selected design' }).click();
  await expect(page.locator('.qr-printing-page .studio-success[role="status"]')).toContainText(
    'Active QR design saved',
  );
  await reloadSettings();
  await expect(page.getByRole('radio', { name: /15. Palm Pavilion/ })).toBeChecked();
});
