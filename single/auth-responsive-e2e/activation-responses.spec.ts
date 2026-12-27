import { expect, test } from '@playwright/test';
import { staffFixture } from './helpers.js';

test('a blocked activation can be retried and only confirmed completion shows success', async ({
  page,
}) => {
  await staffFixture(page);
  const responses = [
    { status: 403, body: '' },
    { status: 502, body: '<html>Bad gateway</html>' },
    { status: 200, body: '' },
    { status: 200, json: {} },
    { status: 400, json: { error: { message: 'Choose a less common password' } } },
    { status: 200, json: { completed: true, awaitingAssignment: true } },
  ];
  await page.route('**/api/v1/auth/credentials/complete', (route) =>
    route.fulfill(responses.shift()!),
  );
  await page.goto('/activate#token=fixture');
  await page.getByLabel('New password', { exact: true }).fill('Fixture-password-123!');
  await page.getByLabel('Confirm password').fill('Fixture-password-123!');
  const submit = page.getByRole('button', { name: 'Set password' });
  for (const message of [
    'blocked',
    'couldn’t confirm',
    'couldn’t confirm',
    'couldn’t confirm',
    'less common',
  ]) {
    const response = page.waitForResponse('**/api/v1/auth/credentials/complete');
    await submit.click();
    await response;
    await expect(page.getByRole('alert')).toContainText(message);
    await expect(submit).toBeEnabled();
  }
  await submit.click();
  await expect(page.getByText(/needs to assign your outlet/)).toBeVisible();
  await expect(page.getByText('Continue to sign in')).toHaveCount(0);
});

test('an empty link check does not claim the invitation expired', async ({ page }) => {
  await staffFixture(page);
  await page.route('**/api/v1/auth/credentials/inspect', (route) =>
    route.fulfill({ status: 503, body: '' }),
  );
  await page.goto('/activate#token=fixture');
  await expect(page.getByText(/reopen it and try again/)).toBeVisible();
  await expect(page.getByText(/JSON|expired|ask for a new secure link/i)).toHaveCount(0);
});
