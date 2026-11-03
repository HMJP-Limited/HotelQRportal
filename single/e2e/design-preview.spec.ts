import { test, expect as baseExpect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { fixtureStaffMfaCode, signInStaff } from './support/staff-auth.js';

const expect = baseExpect.configure({ timeout: 20_000 });
const designs = [
  'express',
  'boutique',
  'bistro',
  'gallery',
  'garden',
  'spotlight',
  'concierge',
  'market',
  'mosaic',
  'resort',
];
const prisma = new PrismaClient({
  datasources: { db: { url: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL } },
});
test.use({ actionTimeout: 20_000, navigationTimeout: 60_000 });
test.afterAll(async () => prisma.$disconnect());

test('live design gallery preserves hotel settings through ten complete ordering flows', async ({
  page,
  browser,
}) => {
  test.setTimeout(900_000);
  if (!process.env.E2E_MENU_URL || !process.env.E2E_OWNER_BASE_URL)
    throw new Error('Fixture guest QR and owner origins are required');
  await signInStaff(page);
  await page.goto(`${process.env.E2E_OWNER_BASE_URL}/login`);
  await page.locator('input[name="email"]').fill(process.env.BOOTSTRAP_ADMIN_EMAIL!);
  await page.locator('input[name="password"]').fill(process.env.BOOTSTRAP_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Continue securely', exact: true }).click();
  await expect(page.locator('input[name="mfaCode"]')).toBeVisible();
  await page
    .locator('input[name="mfaCode"]')
    .fill(
      await fixtureStaffMfaCode(
        process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!,
        process.env.BOOTSTRAP_ADMIN_EMAIL!,
      ),
    );
  await page.getByRole('button', { name: /^(Continue securely|Verify and sign in)$/ }).click();
  await page.waitForURL((url) => !url.pathname.includes('login'));
  await page.goto(
    `${process.env.E2E_OWNER_BASE_URL}${process.env.E2E_OWNER_DESIGN_ROUTE ?? '/configuration'}`,
  );
  const editor = page.locator('#guest-ordering-design');
  await expect(editor.locator('input[name="guest-design"]')).toHaveCount(10);
  for (const design of designs) {
    await editor.locator(`input[value="${design}"]`).check();
    const apply = editor.getByRole('button', { name: 'Apply guest design', exact: true });
    if (await apply.isEnabled()) {
      await apply.click();
      await expect(editor.getByRole('status')).toContainText('Guest design saved');
    }
    await page.reload();
    await expect(editor.locator(`input[value="${design}"]`)).toBeChecked();
  }
  await editor.locator('input[value="garden"]').check();
  await editor.getByLabel('Welcome heading', { exact: true }).fill('Welcome to the test kitchen');
  await editor.getByRole('button', { name: 'Apply guest design', exact: true }).click();
  await expect(editor.getByRole('status')).toContainText('Guest design saved');
  await page.reload();
  await expect(editor.locator('input[value="garden"]')).toBeChecked();
  const property = await prisma.property.findFirstOrThrow({
    where: { groupId: 'performance-fixture' },
  });
  const item = await prisma.menuItem.findFirstOrThrow({
    where: { propertyId: property.id, sku: 'PERF-JOLLOF' },
  });
  const photoUrl = 'https://photos.fixture.invalid/jollof.jpg';
  await page.route(photoUrl, (route) =>
    route.fulfill({ path: 'e2e/fixtures/guest-designs/jollof.jpg', contentType: 'image/jpeg' }),
  );
  await page.getByText('Manage dish photos', { exact: true }).click();
  const photoInput = page.getByLabel('Photo URL for Smoky jollof rice', { exact: true });
  await photoInput.fill(photoUrl);
  await photoInput
    .locator('..')
    .locator('..')
    .getByRole('button', { name: 'Save photo', exact: true })
    .click();
  await expect(photoInput).toHaveValue(photoUrl);
  const saved = await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } });
  expect(saved.dietaryTags).toEqual(item.dietaryTags);
  expect(saved.baseDescI18n).toEqual(item.baseDescI18n);
  const customer = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await customer.route(photoUrl, (route) =>
    route.fulfill({ path: 'e2e/fixtures/guest-designs/jollof.jpg', contentType: 'image/jpeg' }),
  );
  const guest = await customer.newPage();
  try {
    for (const design of designs)
      await test.step(design, async () => {
        const entry = new URL(process.env.E2E_MENU_URL!);
        entry.searchParams.set('next', 'designs');
        await guest.goto(entry.toString());
        await expect(
          guest.getByRole('heading', { name: 'Try all ten ordering designs' }),
        ).toBeVisible();
        await expect(guest.locator('.guest-design-gallery__card')).toHaveCount(10);
        await guest.locator(`a[href="/designs/${design}"]`).click();
        await expect(guest.locator('html')).toHaveAttribute('data-guest-design', design);
        await expect(guest.locator('.guest-preview-banner')).toContainText(
          design[0].toUpperCase() + design.slice(1),
        );
        await guest.getByLabel('Search menu', { exact: true }).fill('jollof');
        await expect(guest.locator('.menu-card img')).toHaveAttribute('src', photoUrl);
        await guest.getByRole('link', { name: /View details/ }).click();
        await guest.getByLabel('Notes for the kitchen').fill(`${design} preview test`);
        await guest.getByRole('button', { name: /Add to cart/ }).click();
        await expect(guest.locator('.cart-line img')).toHaveAttribute('src', photoUrl);
        await guest
          .getByRole('button', { name: 'Increase Smoky jollof rice', exact: true })
          .click();
        await expect(guest.locator('output')).toHaveText('2');
        const total = await guest.locator('.total-row dd').innerText();
        await guest.getByRole('link', { name: 'Continue to checkout', exact: true }).click();
        await expect(guest.locator('.total-row dd')).toHaveText(total);
        await guest.getByRole('radio', { name: 'Cash on delivery', exact: true }).check();
        await guest.getByRole('button', { name: 'Place order', exact: true }).click();
        await expect(guest).toHaveURL(/\/orders\/[0-9a-f-]+$/);
        await expect(guest.locator('.order-line--with-photo')).toContainText(
          `${design} preview test`,
        );
        await expect(guest.getByText('Live updates connected', { exact: true })).toBeVisible();
        await expect(guest.locator('html')).toHaveAttribute('data-guest-design', design);
        await guest.reload();
        await expect(guest.locator('html')).toHaveAttribute('data-guest-design', design);
        const orderId = new URL(guest.url()).pathname.split('/').pop()!;
        const receipt = await customer.request.get(
          `${process.env.E2E_GUEST_BASE_URL}/guest-api/orders/${orderId}/receipt`,
        );
        expect([200, 409]).toContain(receipt.status());
        await guest.getByRole('link', { name: 'View receipt', exact: true }).click();
        if (receipt.status() === 409) {
          await expect(
            guest.getByRole('heading', { name: 'Receipt pending', exact: true }),
          ).toBeVisible();
        } else {
          await expect(guest.locator('.receipt-card')).toBeVisible();
          await expect(guest.locator('.receipt-card .total-row dd')).toHaveText(total);
        }
        console.log(`Verified real preview ordering flow: ${design}`);
      });
    await guest.goto(`${process.env.E2E_GUEST_BASE_URL}/designs/hotel`);
    await expect(guest.locator('html')).toHaveAttribute('data-guest-design', 'garden');
    await expect(guest.locator('.guest-preview-banner')).toHaveCount(0);
    const after = await prisma.property.findUniqueOrThrow({ where: { id: property.id } });
    expect(
      (after.branding as { guestExperience: { default: { design: string } } }).guestExperience
        .default.design,
    ).toBe('garden');
  } finally {
    await customer.close();
  }
});
