import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { studioFixture, outletId } from './studio-fixture.js';
async function navigate(page: Page) {
  if (await page.evaluate(() => matchMedia('(max-width:1000px)').matches))
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.locator('.owner-sidebar a[href="/configuration"]').click();
  const menu = page.getByRole('dialog', { name: 'QR Admin menu' });
  if (await menu.isVisible())
    await menu.getByRole('button', { name: 'Close menu', exact: true }).click();
}
const printerSave = (page: Page) =>
  page.getByRole('button', { name: 'Save kitchen printer', exact: true });
const qrSave = (page: Page) =>
  page.getByRole('button', { name: 'Use selected design', exact: true });

test('kitchen printer fields validate, save independently and persist with other integrations intact', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto('/settings/printers');
  await expect(page.locator('.studio-summary')).toContainText('Disabled');
  await page.getByLabel('Printer provider', { exact: true }).selectOption('epson_escpos');
  await page
    .getByLabel('Printer HTTPS endpoint', { exact: true })
    .fill('http://printer.example.test/print');
  await printerSave(page).click();
  await expect(page.locator('.policy-error')).toBeFocused();
  expect(f.attempts).toHaveLength(0);
  await page
    .getByLabel('Printer HTTPS endpoint', { exact: true })
    .fill('https://printer.example.test/print');
  await page
    .getByLabel('Printer credential reference', { exact: true })
    .fill('vault://hotel/printer');
  f.integration.pmsProvider = 'opera';
  f.integration.pmsCredentialsRef = 'vault://updated/pms';
  await printerSave(page).click();
  await expect(page.locator('.policy-save-status')).toHaveText('Changes saved.');
  expect(f.attempts[0].body).toMatchObject({
    printerProvider: 'epson_escpos',
    printerEndpoint: 'https://printer.example.test/print',
    printerCredentialsRef: 'vault://hotel/printer',
    pmsProvider: 'opera',
    pmsCredentialsRef: 'vault://updated/pms',
    pspProvider: 'paystack',
  });
  expect(f.attempts[0].body).not.toHaveProperty('id');
  expect(f.attempts[0].body).not.toHaveProperty('updatedAt');
  await page.reload();
  await expect(page.getByLabel('Printer provider', { exact: true })).toHaveValue('epson_escpos');
  await page.getByLabel('Printer provider', { exact: true }).selectOption('none');
  await printerSave(page).click();
  await expect(page.locator('.policy-save-status')).toHaveText('Changes saved.');
  expect(f.integration.printerEndpoint).toBeNull();
  expect(f.integration.printerCredentialsRef).toBeNull();
});

test('printer failures and concurrent saved changes retain the draft and offer explicit reload', async ({
  page,
}) => {
  const f = await studioFixture(page);
  f.failSave(true);
  await page.goto('/settings/printers');
  await page.getByLabel('Printer provider', { exact: true }).selectOption('star_escpos');
  await page
    .getByLabel('Printer HTTPS endpoint', { exact: true })
    .fill('https://printer.example.test/print');
  await printerSave(page).click();
  await expect(page.locator('.studio-error')).toContainText('Your draft has been kept');
  await expect(page.getByLabel('Printer HTTPS endpoint', { exact: true })).toHaveValue(
    'https://printer.example.test/print',
  );
  f.failSave(false);
  f.integration.printerProvider = 'epson_escpos';
  f.integration.printerEndpoint = 'https://another.example.test/print';
  await printerSave(page).click();
  await expect(page.getByText('Printer settings have changed', { exact: true })).toBeVisible();
  expect(f.attempts).toHaveLength(1);
  await page.getByRole('button', { name: 'Load latest printer settings', exact: true }).click();
  await expect(page.getByLabel('Printer provider', { exact: true })).toHaveValue('epson_escpos');
});

test('appearance sections preserve independent selections and all theme choices', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto('/settings/appearance');
  await expect(page.locator('.owner-appearance input[type=radio]')).toHaveCount(11);
  await page.getByRole('radio', { name: /Graphite Night/ }).check();
  await page.getByRole('button', { name: 'Staff authentication', exact: true }).click();
  await expect(page.locator('.auth-theme-grid input[type=radio]')).toHaveCount(12);
  await page.getByRole('radio', { name: /10. Access Hub/ }).check();
  await page.getByRole('button', { name: 'Staff dashboard', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Graphite Night/ })).toBeChecked();
  await page.getByRole('button', { name: 'Save staff portal theme', exact: true }).click();
  await expect(page.locator('.owner-appearance .owner-message[role=status]')).toContainText(
    'Staff portal theme saved',
  );
  expect(f.state.dashboard).toBe('graphite_night');
  expect(f.state.auth).toBe('aura');
  await page.getByRole('button', { name: 'Staff authentication', exact: true }).click();
  await page.getByRole('button', { name: 'Save authentication theme', exact: true }).click();
  await expect(page.locator('.auth-theme-settings form > [role=status]')).toContainText(
    'Authentication theme saved',
  );
  expect(f.state.auth).toBe('access_hub');
  await page.reload();
  await expect(page.locator('.studio-summary-grid')).toContainText('Graphite Night');
  await expect(page.locator('.studio-summary-grid')).toContainText('Access Hub');
});

test('appearance failure, cancellation and navigation guard keep uncommitted selections', async ({
  page,
}) => {
  const f = await studioFixture(page);
  f.failSave(true);
  await page.goto('/settings/appearance');
  await page.getByRole('radio', { name: /Graphite Night/ }).check();
  await page.getByRole('button', { name: 'Save staff portal theme', exact: true }).click();
  await expect(page.locator('.owner-appearance [role=alert]')).toContainText(
    'selection has been kept',
  );
  const dialog = page.waitForEvent('dialog');
  const leaving = navigate(page);
  await (await dialog).dismiss();
  await leaving;
  await expect(page).toHaveURL(/settings\/appearance$/);
  await page.getByRole('button', { name: 'Cancel dashboard selection', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Slate Operations/ })).toBeChecked();
  await page.getByRole('button', { name: 'Staff authentication', exact: true }).click();
  await page.getByRole('radio', { name: /10. Access Hub/ }).check();
  await page.getByRole('button', { name: 'Save authentication theme', exact: true }).click();
  await expect(page.locator('.auth-theme-settings [role=alert]')).toContainText(
    'selection has been kept',
  );
  await page.getByRole('button', { name: 'Cancel selection', exact: true }).click();
  await expect(page.getByRole('radio', { name: /Aura/ })).toBeChecked();
});

test('QR gallery preserves all designs, filters, real preview modes and activation revision', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto('/settings/qr-designs');
  await expect(page.locator('.qr-design-choice')).toHaveCount(25);
  await page.getByRole('searchbox', { name: 'Find a QR card design' }).fill('Midnight Brass');
  await expect(page.locator('.qr-design-choice')).toHaveCount(1);
  await page.getByRole('radio', { name: /3. Midnight Brass/ }).check();
  await page.getByLabel('Preview destination', { exact: true }).selectOption('table');
  await expect(page.getByRole('img', { name: 'Midnight Brass table card preview' })).toBeVisible();
  await page.getByRole('button', { name: 'Enlarge card preview', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Midnight Brass card preview' })).toBeVisible();
  await page.keyboard.press('Escape');
  await qrSave(page).click();
  await expect(page.locator('.studio-success')).toContainText('Active QR design saved');
  expect(f.attempts[0].body).toEqual({ design: 'midnight_brass', expectedRevision: 0 });
  await page.reload();
  await expect(page.getByRole('radio', { name: /3. Midnight Brass/ })).toBeChecked();
});

test('QR preview and activation errors recover without replacing a changed active design', async ({
  page,
}) => {
  const f = await studioFixture(page);
  f.failPreview(true);
  await page.goto('/settings/qr-designs');
  const retry = page.getByRole('button', { name: 'Retry preview' });
  await expect(retry).toBeVisible({ timeout: 20000 });
  // Scrolling can mount a thumbnail that shares the preview query. Keep failures
  // enabled until those requests settle, so recovery is triggered by this click.
  await retry.scrollIntoViewIfNeeded();
  await expect(retry).toBeInViewport();
  await expect(retry).toBeEnabled();
  f.failPreview(false);
  await retry.click();
  await expect(
    page.getByRole('img', { name: 'Signature Evergreen room card preview' }),
  ).toBeVisible();
  await page.getByRole('radio', { name: /3. Midnight Brass/ }).check();
  f.state.revision = 1;
  f.state.design = 'ivory_editorial';
  await qrSave(page).click();
  await expect(page.getByText('The active design has changed', { exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: /3. Midnight Brass/ })).toBeChecked();
  expect(f.state.design).toBe('ivory_editorial');
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(page.getByRole('radio', { name: /2. Ivory Editorial/ })).toBeChecked();
});

test('guest controls preserve all designs, outlet inheritance, features and multilingual welcome text', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto('/settings/guest-ordering');
  await expect(page.locator('.guest-design-choice')).toHaveCount(10);
  await page.getByRole('radio', { name: /Boutique/ }).check();
  await page.getByLabel('Colours', { exact: true }).selectOption('preset');
  await page.getByLabel('Spacing', { exact: true }).selectOption('compact');
  const picker = page.getByRole('combobox', { name: 'Language switcher', exact: true });
  for (const design of ['native', 'inline', 'tabs', 'dropdown', 'sheet', 'search']) {
    await picker.selectOption(design);
    await expect(page.locator('.hq-language')).toHaveAttribute('data-picker', design);
  }
  await page.getByLabel('Photo ratio', { exact: true }).selectOption('landscape');
  await page.getByLabel('Photo fit', { exact: true }).selectOption('contain');
  await page.getByLabel('Featured dish', { exact: true }).selectOption(f.items[1].id);
  await page.getByLabel('Show menu search', { exact: true }).uncheck();
  await page.getByLabel('Welcome text language', { exact: true }).selectOption('fr');
  await page.getByLabel('Welcome heading', { exact: true }).fill('Bienvenue');
  await page.getByLabel('Welcome description', { exact: true }).fill('Un bon repas.');
  await page.getByRole('button', { name: 'Apply guest design', exact: true }).click();
  await expect(page.locator('.form-notice')).toContainText('Guest design saved');
  expect(f.attempts[0].body.settings).toMatchObject({
    design: 'boutique',
    density: 'compact',
    colourMode: 'preset',
    languageSwitcher: 'search',
    imageAspect: 'landscape',
    imageFit: 'contain',
    showSearch: false,
    featuredMenuItemId: f.items[1].id,
    copy: { fr: { heading: 'Bienvenue', subheading: 'Un bon repas.' } },
  });
  await page.getByLabel('Apply to', { exact: true }).selectOption(outletId);
  await expect(
    page.getByLabel('Use the hotel default for this outlet', { exact: true }),
  ).toBeChecked();
  await page.getByLabel('Use the hotel default for this outlet', { exact: true }).uncheck();
  await page.getByRole('radio', { name: /Bistro/ }).check();
  await page.getByRole('button', { name: 'Apply guest design', exact: true }).click();
  await expect(page.locator('.form-notice')).toContainText('Guest design saved');
  expect(f.attempts[1].body.outletId).toBe(outletId);
  await page.getByLabel('Use the hotel default for this outlet', { exact: true }).check();
  await page.getByRole('button', { name: 'Apply guest design', exact: true }).click();
  await expect(page.locator('.form-notice')).toContainText('inherits the hotel design');
  expect(f.attempts[2].body.settings).toBeNull();
});

test('guest scope switching and failed saves preserve drafts; catalog failures keep the editor available', async ({
  page,
}) => {
  const f = await studioFixture(page);
  f.failMenu(true);
  await page.goto('/settings/guest-ordering');
  await expect(page.getByRole('radio', { name: /Boutique/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry dish catalog' })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('radio', { name: /Boutique/ }).check();
  const confirm = page.waitForEvent('dialog');
  const selecting = page.getByLabel('Apply to', { exact: true }).selectOption(outletId);
  await (await confirm).dismiss();
  await selecting;
  await expect(page.getByLabel('Apply to', { exact: true })).toHaveValue('');
  await expect(page.getByRole('radio', { name: /Boutique/ })).toBeChecked();
  f.failSave(true);
  await page.getByRole('button', { name: 'Apply guest design', exact: true }).click();
  await expect(page.locator('.guest-experience-editor .form-error')).toContainText(
    'could not be saved',
  );
  await expect(page.getByRole('radio', { name: /Boutique/ })).toBeChecked();
  f.failSave(false);
  await page.getByRole('button', { name: 'Apply guest design', exact: true }).click();
  await expect(page.locator('.form-notice')).toContainText('Guest design saved');
});

test('dish photo library searches and paginates; drawer validates, retries and removes photos', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto('/settings/guest-ordering');
  await expect(page.locator('.studio-photo-card')).toHaveCount(9);
  await page.getByRole('button', { name: 'Next photos', exact: true }).click();
  await expect(page.locator('.studio-photo-card')).toHaveCount(3);
  await page.getByRole('searchbox', { name: 'Find a dish photo' }).fill('DISH-2');
  await expect(page.locator('.studio-photo-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Edit photo for Dish 2', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit dish photo' });
  await drawer.getByLabel('Photo URL for Dish 2', { exact: true }).fill('javascript:alert(1)');
  await drawer.getByRole('button', { name: 'Save photo', exact: true }).click();
  await expect(drawer.getByRole('alert')).toContainText('HTTP or HTTPS');
  expect(f.attempts).toHaveLength(0);
  f.failSave(true);
  await drawer
    .getByLabel('Photo URL for Dish 2', { exact: true })
    .fill('https://photos.example.test/new.png');
  await drawer.getByRole('button', { name: 'Save photo', exact: true }).click();
  await expect(drawer.getByRole('alert')).toContainText('kept for retry');
  f.failSave(false);
  await drawer.getByRole('button', { name: 'Save photo', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  expect(f.items[1].imageUrl).toBe('https://photos.example.test/new.png');
  await page.getByRole('button', { name: 'Edit photo for Dish 2', exact: true }).click();
  await drawer.getByLabel('Photo URL for Dish 2', { exact: true }).fill('');
  await drawer.getByRole('button', { name: 'Save photo', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  expect(f.items[1].imageUrl).toBeNull();
});

for (const [path, title] of [
  ['printers', 'Kitchen Printing'],
  ['appearance', 'Portal Appearance'],
  ['guest-ordering', 'Guest Ordering'],
  ['qr-designs', 'QR Code Printing'],
]) {
  test(`${title}: responsive layout and keyboard controls remain accessible at every supported size`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await studioFixture(page);
    await page.goto(`/settings/${path}`);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    for (const [width, height] of [
      [1920, 1080],
      [1440, 1000],
      [1366, 900],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => scrollTo(0, 0));
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${path} ${width}px overflow`,
      ).toBe(true);
      if (path === 'appearance') {
        await page.getByRole('button', { name: 'Staff authentication', exact: true }).click();
        await expect(page.getByRole('radio', { name: /Aura/ })).toBeVisible();
        await page.getByRole('button', { name: 'Staff dashboard', exact: true }).click();
      }
      if (path === 'printers') {
        await page.getByLabel('Printer provider', { exact: true }).selectOption('epson_escpos');
        await page
          .getByLabel('Printer HTTPS endpoint', { exact: true })
          .fill('https://printer.example.test/print');
      }
      const controls =
        path === 'printers'
          ? page.locator('.printer-settings input,.printer-settings select')
          : path === 'guest-ordering'
            ? page.locator(
                '.guest-design-fields input,.guest-design-fields select,.guest-design-fields textarea',
              )
            : path === 'qr-designs'
              ? page.locator('.studio-qr-preview select,.studio-library-search input')
              : page.locator('.owner-theme-choice input').first();
      for (const control of await controls.all()) {
        await control.focus();
        await expect(control).toBeInViewport();
        await expect
          .poll(
            () =>
              control.evaluate((el) => {
                const r = el.getBoundingClientRect(),
                  hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return {
                  uncovered: hit === el || el.contains(hit),
                  name: el.getAttribute('name'),
                  hit: hit?.tagName + ' ' + hit?.getAttribute('class'),
                };
              }),
            { message: `${path} ${width}px focus must remain uncovered` },
          )
          .toMatchObject({ uncovered: true });
      }
      if (path === 'printers')
        await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({
        path: test.info().outputPath(`${path}-${test.info().project.name}-${width}.png`),
        fullPage: width === 1440,
      });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const audit = await new AxeBuilder({ page })
      .include('.policy-settings-page')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      audit.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({ target: n.target, reason: n.failureSummary })),
      })),
    ).toEqual([]);
    if (path === 'appearance') {
      await page.getByRole('button', { name: 'Staff authentication', exact: true }).click();
      const auth = await new AxeBuilder({ page })
        .include('.auth-theme-settings')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(
        auth.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
      ).toEqual([]);
    }
  });
}

for (const section of ['printers', 'appearance', 'guest-ordering', 'qr-designs']) {
  test(`${section}: pending writes block duplicate requests and page navigation`, async ({
    page,
  }) => {
    const f = await studioFixture(page);
    await page.goto(`/settings/${section}`);
    let button;
    if (section === 'printers') {
      await page.getByLabel('Printer provider', { exact: true }).selectOption('epson_escpos');
      await page
        .getByLabel('Printer HTTPS endpoint', { exact: true })
        .fill('https://printer.example.test/print');
      button = printerSave(page);
    } else if (section === 'appearance') {
      await page.getByRole('radio', { name: /Graphite Night/ }).check();
      button = page.getByRole('button', { name: 'Save staff portal theme', exact: true });
    } else if (section === 'guest-ordering') {
      await page.getByRole('radio', { name: /Boutique/ }).check();
      button = page.getByRole('button', { name: 'Apply guest design', exact: true });
    } else {
      await page.getByRole('radio', { name: /3. Midnight Brass/ }).check();
      button = qrSave(page);
    }
    f.hold(true);
    await button.click();
    await expect.poll(() => f.attempts.length).toBe(1);
    await expect(page.getByRole('button', { name: 'Saving…', exact: true })).toBeDisabled();
    if (section !== 'qr-designs')
      await page
        .locator('.policy-settings-page form')
        .first()
        .evaluate((form) =>
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
        );
    expect(f.attempts).toHaveLength(1);
    await navigate(page);
    await expect(page).toHaveURL(new RegExp(`settings/${section}$`));
    f.release();
    await expect(page.getByRole('button', { name: 'Saving…', exact: true })).toHaveCount(0);
    expect(f.attempts).toHaveLength(1);
  });
}
for (const section of ['guest-ordering', 'qr-designs']) {
  test(`${section}: drawers fit phones and tablets with accessible controls`, async ({ page }) => {
    test.setTimeout(45000);
    await studioFixture(page);
    await page.goto(`/settings/${section}`);
    for (const [width, height] of [
      [1440, 1000],
      [768, 1024],
      [390, 844],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height });
      if (section === 'guest-ordering')
        await page.getByRole('button', { name: 'Edit photo for Dish 1', exact: true }).click();
      else await page.getByRole('button', { name: 'Enlarge card preview', exact: true }).click();
      const dialog = page.getByRole('dialog');
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const close = dialog.getByRole('button', { name: 'Close panel', exact: true });
      await close.focus();
      await expect(close).toBeInViewport();
      const audit = await new AxeBuilder({ page })
        .include('.admin-dialog')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(
        audit.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
      ).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });
}
