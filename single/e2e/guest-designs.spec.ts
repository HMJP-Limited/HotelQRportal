import { signInOwner } from './support/owner-auth.js';
import { expect as baseExpect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir } from 'node:fs/promises';
import { PrismaClient } from '@prisma/client';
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
] as const;
import { approveFixtureAction, fixtureActionCode, signInStaff } from './support/staff-auth.js';

const expect = baseExpect.configure({ timeout: 20_000 });

const prisma = new PrismaClient({
  datasources: { db: { url: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL } },
});
const photoUrl = 'https://photos.fixture.invalid/jollof.jpg';

test.use({ actionTimeout: 15_000, navigationTimeout: 60_000 });

test.afterAll(async () => prisma.$disconnect());

test('all ten admin designs persist through a real guest order, photos, totals and receipt', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  if (!process.env.E2E_MENU_URL) throw new Error('Seeded E2E_MENU_URL is required');
  await page.route(photoUrl, (route) =>
    route.fulfill({ path: 'e2e/fixtures/guest-designs/jollof.jpg', contentType: 'image/jpeg' }),
  );
  await signInStaff(page);
  const owner = await page.context().newPage();
  await signInOwner(owner);
  await owner.goto(`${process.env.E2E_OWNER_BASE_URL}/settings/guest-ordering`);
  const editor = owner.locator('#guest-ordering-design');
  await owner.getByRole('button', { name: 'Edit photo for Smoky jollof rice' }).click();
  const photoDialog = owner.getByRole('dialog', { name: 'Edit dish photo' });
  const imageField = photoDialog.getByLabel('Photo URL for Smoky jollof rice');
  if ((await imageField.inputValue()) === photoUrl) {
    await photoDialog.getByRole('button', { name: 'Cancel' }).click();
  } else {
    await imageField.fill(photoUrl);
    await photoDialog.getByRole('button', { name: 'Save photo' }).click();
    await approveFixtureAction(owner);
  }
  await expect(photoDialog).toBeHidden();
  const guest = await browser.newContext({
    ignoreHTTPSErrors: process.env.E2E_ALLOW_INSECURE_TLS === 'true',
    viewport: { width: 390, height: 844 },
  });
  await guest.route(photoUrl, (route) =>
    route.fulfill({ path: 'e2e/fixtures/guest-designs/jollof.jpg', contentType: 'image/jpeg' }),
  );
  const customer = await guest.newPage();
  try {
    for (const design of designs) {
      await test.step(design, async () => {
        await editor.locator(`input[name="guest-design"][value="${design}"]`).check();
        await editor.getByLabel('Colours', { exact: true }).selectOption('preset');
        await editor.getByLabel('Welcome heading', { exact: true }).fill(`Welcome · ${design}`);
        const save = owner.waitForResponse(
          (response) =>
            response.url().endsWith('/guest-experience') &&
            response.request().method() === 'PUT' &&
            Boolean(response.request().headers()['x-step-up-token']),
        );
        await editor.getByRole('button', { name: 'Apply guest design' }).click();
        await approveFixtureAction(owner);
        expect((await save).status()).toBe(200);
        await expect(editor.getByRole('status')).toContainText('Guest design saved');
        await customer.goto(process.env.E2E_MENU_URL!);
        await expect(customer.locator('html')).toHaveAttribute('data-guest-design', design);
        await expect(customer.getByRole('heading', { level: 1 })).toContainText(
          `Welcome · ${design}`,
        );
        await expect(
          customer
            .getByRole('button', { name: /Show order summary/ })
            .or(customer.locator('.guest-basket-bar:visible')),
        ).toBeVisible();
        if (process.env.E2E_DESIGN_SCREENSHOTS) {
          await mkdir(process.env.E2E_DESIGN_SCREENSHOTS, { recursive: true });
          await customer.screenshot({
            path: `${process.env.E2E_DESIGN_SCREENSHOTS}/${design}.png`,
            fullPage: true,
            scale: 'css',
          });
        }
        const accessibility = await new AxeBuilder({ page: customer })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(
          accessibility.violations,
          JSON.stringify(
            accessibility.violations.map((entry) => ({
              id: entry.id,
              nodes: entry.nodes.map((node) => node.target),
            })),
          ),
        ).toEqual([]);

        await customer.getByLabel('Search menu', { exact: true }).fill('jollof');
        await expect(customer.locator('.menu-card')).toHaveCount(1);
        await expect(customer.locator('.menu-card img')).toHaveAttribute('src', photoUrl);
        await expect(customer.locator('.menu-card img')).toHaveJSProperty('naturalWidth', 640);
        expect(
          await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
        const photo = customer.locator('.menu-card__photo-link');
        const detail = new URL((await photo.getAttribute('href'))!, customer.url());
        await photo.click();
        await customer.waitForURL((url) => url.pathname === detail.pathname);
        await expect(customer.locator('.item-hero img')).toHaveAttribute('src', photoUrl);
        await customer.getByLabel('Notes for the kitchen').fill(`Design ${design} · no garnish`);
        await customer.getByRole('button', { name: /Add to cart/ }).click();
        await expect(customer.getByRole('heading', { name: 'Cart', exact: true })).toBeVisible();
        await expect(customer.locator('.cart-line img')).toHaveAttribute('src', photoUrl);
        await customer.getByRole('button', { name: 'Increase Smoky jollof rice' }).click();
        await expect(customer.locator('output')).toHaveText('2');
        const total = await customer.locator('.total-row dd').innerText();
        await customer.getByRole('button', { name: 'Continue to checkout' }).click();
        await expect(customer.locator('.checkout-total strong')).toHaveText(total);
        await expect(customer.locator('.checkout-summary img')).toHaveAttribute('src', photoUrl);
        await customer.getByRole('radio', { name: 'Cash on delivery', exact: true }).check();
        await customer.getByRole('button', { name: /^Place order · / }).click();
        await expect(customer).toHaveURL(/\/orders\/[0-9a-f-]+$/);
        await expect(customer.locator('.order-line--with-photo img')).toHaveAttribute(
          'src',
          photoUrl,
        );
        await expect(customer.locator('.order-line--with-photo')).toContainText(
          `Design ${design} · no garnish`,
        );
        await expect(customer.locator('.order-line--total strong')).toHaveText(total);
        await expect(customer.getByRole('list', { name: 'Order progress' })).toBeVisible();
        if (process.env.E2E_REALTIME_REQUIRED === 'true')
          await expect(customer.getByText('Live updates connected', { exact: true })).toBeVisible();
        console.log(`Verified guest order: ${design}`);
        await customer.getByRole('link', { name: 'View receipt', exact: true }).click();
        await expect(customer.getByRole('heading', { level: 1 })).toBeVisible();
      });
    }
    // Outlet overrides are independently persisted, then removed to restore inheritance.
    const property = await prisma.property.findFirstOrThrow({
      where: { groupId: 'performance-fixture' },
    });
    const outlet = await prisma.outlet.findFirstOrThrow({
      where: { propertyId: property.id, type: 'lobby_bar' },
    });
    await editor.getByLabel('Apply to', { exact: true }).selectOption(outlet.id);
    await expect(editor.getByLabel('Use the hotel default for this outlet')).toBeChecked();
    await editor.getByLabel('Use the hotel default for this outlet').uncheck();
    await editor.locator('input[value="garden"]').check();
    await editor.getByLabel('Photo fit', { exact: true }).selectOption('contain');
    await editor.getByLabel('Spacing', { exact: true }).selectOption('compact');
    await editor.getByLabel('Show hotel service requests', { exact: true }).uncheck();
    await editor.getByLabel('Show menu search', { exact: true }).uncheck();
    await editor
      .getByLabel('Keep the basket bar visible while browsing', { exact: true })
      .uncheck();
    await editor.getByRole('button', { name: 'Apply guest design' }).click();
    await approveFixtureAction(owner);
    await expect(editor.getByRole('status')).toContainText('Guest design saved');
    await customer.goto(process.env.E2E_MENU_URL!);
    await expect(customer.locator('html')).toHaveAttribute('data-guest-design', 'garden');
    await expect(customer.locator('html')).toHaveAttribute('data-guest-density', 'compact');
    await expect(customer.getByLabel('Search menu', { exact: true })).toHaveCount(0);
    await expect(customer.locator('.guest-basket-bar')).toHaveAttribute('data-sticky', 'false');
    await expect(customer.getByRole('button', { name: 'Call waiter', exact: true })).toHaveCount(0);
    await customer.setViewportSize({ width: 320, height: 740 });
    expect(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await editor.getByLabel('Use the hotel default for this outlet').check();
    await editor.getByRole('button', { name: 'Apply guest design' }).click();
    await approveFixtureAction(owner);
    await expect(editor.getByRole('status')).toContainText('inherits');
    await customer.reload();
    await expect(customer.locator('html')).toHaveAttribute('data-guest-design', 'resort');
    if (process.env.E2E_GUEST_ARABIC === 'true') {
      await customer.getByRole('button', { name: /Language ·/ }).click();
      await customer.getByRole('dialog').locator('button:has([lang=ar])').click();
      await expect(customer.locator('html')).toHaveAttribute('dir', 'rtl');
      expect(
        await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBe(true);
    }
    // Image failure affects the photo area, not the order flow.
    await guest.unroute(photoUrl);
    await guest.route(photoUrl, (route) => route.abort());
    await customer.reload();
    await expect(
      customer
        .locator('.menu-card__image')
        .filter({ hasText: /Photo unavailable|الصورة غير متوفرة/ })
        .first(),
    ).toBeVisible();
  } finally {
    await guest.close();
  }
});

test('guest design changes enforce property scope and validate approved requests', async ({
  page,
}) => {
  test.setTimeout(60000);
  await signInStaff(page);
  const property = await prisma.property.findFirstOrThrow({
    where: { groupId: 'performance-fixture' },
  });
  const foreign = await prisma.property.create({
    data: { name: 'Isolated design-permission fixture' },
  });
  try {
    // Each mutation gets its own MFA proof so the route must check scope and input.
    async function save(target: string, settings: Record<string, unknown>, query = '') {
      const code = await fixtureActionCode(page);
      return page.evaluate(
        async ({ target, settings, query, code }) => {
          const token = sessionStorage.getItem('hotelqr.staff.access');
          const headers = { 'content-type': 'application/json', authorization: `Bearer ${token}` };
          const auth = await fetch('/api/v1/auth/mfa/step-up', {
            method: 'POST',
            headers,
            body: JSON.stringify({ code }),
          });
          if (!auth.ok) throw new Error('Fixture approval failed');
          const { stepUpToken } = await auth.json();
          const result = await fetch(
            `/api/v1/admin/properties/${target}/guest-experience${query}`,
            {
              method: 'PUT',
              headers: { ...headers, 'x-step-up-token': stepUpToken },
              body: JSON.stringify({ settings }),
            },
          );
          const failure = await result.json();
          return { status: result.status, code: failure.error?.code };
        },
        { target, settings, query, code },
      );
    }
    const attempts = [
      await save(foreign.id, {}),
      await save(foreign.id, {}, `?propertyId=${property.id}`),
      await save(property.id, { showAllergens: false }),
    ];
    expect(attempts.map((r) => r.code)).not.toContain('STEP_UP_REQUIRED');
    expect(attempts.map((r) => r.status)).toEqual([403, 403, 400]);
  } finally {
    await prisma.property.delete({ where: { id: foreign.id } });
  }
});

test('Hotel Super Admin can use the shared design editor and manage dish photos', async ({
  page,
}) => {
  test.skip(
    !process.env.E2E_OWNER_BASE_URL,
    'Owner application origin is required for this journey',
  );
  test.setTimeout(120_000);
  await signInStaff(page);
  await signInOwner(page);
  await page.goto(`${process.env.E2E_OWNER_BASE_URL}/settings/guest-ordering`);
  const editor = page.locator('#guest-ordering-design');
  await expect(editor.locator('input[name="guest-design"]')).toHaveCount(10);
  await editor.locator('input[value="boutique"]').check();
  await editor.getByRole('button', { name: 'Apply guest design', exact: true }).click();
  await approveFixtureAction(page);
  await expect(editor.getByRole('status')).toContainText('Guest design saved');
  await page.reload();
  await expect(editor.locator('input[value="boutique"]')).toBeChecked();
  await page.getByRole('button', { name: 'Edit photo for Smoky jollof rice' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit dish photo' });
  const photo = dialog.getByLabel('Photo URL for Smoky jollof rice', { exact: true });
  await expect(photo).toHaveValue(photoUrl);
  await photo.fill('');
  await dialog.getByRole('button', { name: 'Save photo' }).click();
  await approveFixtureAction(page);
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/No photo configured/)).toHaveCount(3);
  if (process.env.E2E_DESIGN_SCREENSHOTS)
    await editor.screenshot({
      scale: 'css',
      path: `${process.env.E2E_DESIGN_SCREENSHOTS}/admin-settings.png`,
    });
});
