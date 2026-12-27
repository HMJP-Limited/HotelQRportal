import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { studioFixture } from './studio-fixture.js';
import { propertyId } from './administration-fixture.js';
import { mkdir } from 'node:fs/promises';

test.setTimeout(120000);
const route = '/settings/qr-designs';
const save = (page: Page) => page.getByRole('button', { name: 'Use selected design', exact: true });
const designTab = (page: Page) => page.getByRole('tab', { name: 'Design library', exact: true });
const printTab = (page: Page) => page.getByRole('tab', { name: 'Print & export', exact: true });

test('gallery shows real lazy-loaded artwork and distinguishes active design from a draft', async ({
  page,
}) => {
  const f = await studioFixture(page);
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/qr-design/preview')) requests.push(r.url());
  });
  await page.goto(route);
  await expect(page.getByRole('radio')).toHaveCount(25);
  await expect(
    page.getByRole('img', { name: 'Signature Evergreen room card preview', exact: true }),
  ).toBeVisible();
  await page.locator('.qr-printing__choice').first().scrollIntoViewIfNeeded();
  await expect(page.locator('.qr-printing__thumbnail img').first()).toHaveJSProperty(
    'naturalWidth',
    420,
  );
  expect(new Set(requests).size).toBeLessThan(15);
  await page.getByRole('radio', { name: /3\. Midnight Brass/ }).check();
  await expect(page.locator('.qr-printing__overview')).toContainText('Signature Evergreen');
  await expect(page.locator('.qr-printing__selection')).toContainText('Unsaved selection');
  await expect(page.locator('.qr-printing__selection')).toContainText('Midnight Brass');
  await expect(page.locator('.qr-printing__selection')).toContainText(
    'Currently active: Signature Evergreen',
  );
  expect(f.attempts).toHaveLength(0);
  await save(page).click();
  await expect(page.locator('.qr-printing__overview')).toContainText('Midnight Brass');
  await expect(page.locator('.qr-printing__selection')).toContainText('Saved design');
  expect(f.attempts[0].body).toEqual({ design: 'midnight_brass', expectedRevision: 0 });
});

test('printing tab organizes every paper and export format while preserving the design draft', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto(route);
  await page.getByRole('radio', { name: /10\. Asaba Mosaic/ }).check();
  await printTab(page).click();
  const panel = page.getByRole('tabpanel', { name: 'Print & export', exact: true });
  await expect(panel).toBeVisible();
  await expect(panel.locator('.qr-printing__papers article')).toHaveCount(3);
  await expect(panel.locator('.qr-printing__papers')).toContainText('210 × 297 mm');
  await expect(panel.locator('.qr-printing__papers')).toContainText('148 × 210 mm');
  await expect(panel.locator('.qr-printing__papers')).toContainText('105 × 148 mm');
  await expect(panel.locator('.qr-printing__formats dt')).toHaveText(['PDF', 'PNG', 'JPEG', 'SVG']);
  await expect(panel.locator('.qr-printing__handoff')).toContainText('Signature Evergreen');
  await expect(panel.locator('.qr-printing__handoff')).toContainText('has not been activated');
  await expect(panel.getByRole('link', { name: 'Open print workspace' })).toHaveAttribute(
    'href',
    `https://staff.example.test/management/qr-cards?propertyId=${propertyId}`,
  );
  expect(f.attempts).toHaveLength(0);
  await panel.getByRole('button', { name: 'Review card design' }).click();
  await expect(designTab(page)).toBeFocused();
  await expect(page.getByRole('radio', { name: /10\. Asaba Mosaic/ })).toBeChecked();
  await designTab(page).press('ArrowRight');
  await expect(printTab(page)).toBeFocused();
  await expect(printTab(page)).toHaveAttribute('aria-selected', 'true');
  await printTab(page).press('Home');
  await expect(designTab(page)).toBeFocused();
  await designTab(page).press('End');
  await expect(printTab(page)).toBeFocused();
});

test('search and quick filters find active and selected designs without changing settings', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto(route);
  await page.getByRole('radio', { name: /15\. Palm Pavilion/ }).check();
  const filters = page.getByRole('group', { name: 'Filter card designs' });
  await filters.getByRole('button', { name: 'Active design', exact: true }).click();
  await expect(page.getByRole('radio')).toHaveCount(1);
  await expect(page.getByRole('radio', { name: /1\. Signature Evergreen/ })).not.toBeChecked();
  await filters.getByRole('button', { name: 'My selection', exact: true }).click();
  await expect(page.getByRole('radio', { name: /15\. Palm Pavilion/ })).toBeChecked();
  await page.getByRole('searchbox', { name: 'Find a QR card design' }).fill('no matching card');
  await expect(page.getByRole('heading', { name: 'No matching designs' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear design search' }).click();
  await expect(page.getByRole('radio')).toHaveCount(25);
  await expect(page.getByRole('radio', { name: /15\. Palm Pavilion/ })).toBeChecked();
  expect(f.attempts).toHaveLength(0);
});

test('classic collection exposes all ten additions without changing the active original design', async ({
  page,
}) => {
  const f = await studioFixture(page);
  f.state.design = 'palm_pavilion';
  await page.goto(route);
  await expect(page.getByRole('radio', { name: /15\. Palm Pavilion/ })).toBeChecked();
  await expect(page.locator('.qr-printing__overview')).toContainText('25');
  const collection = page.getByRole('combobox', { name: 'Design collection' });
  await collection.selectOption('classic');
  await expect(page.getByRole('radio')).toHaveCount(10);
  for (const name of [
    '16. Imperial Crest',
    '17. Porcelain Court',
    '18. Regency Ribbon',
    '19. Royal Meridian',
    '20. Heritage Ledger',
    '21. Pearl Salon',
    '22. Botanical Conservatory',
    '23. Grand Colonnade',
    '24. Onyx Atelier',
    '25. Silk Residence',
  ]) {
    const choice = page.getByRole('radio', { name: new RegExp('^' + name.replace('.', '\\.')) });
    await expect(choice).toHaveCount(1);
  }
  await page.getByRole('radio', { name: /22\. Botanical Conservatory/ }).check();
  await expect(page.locator('.qr-printing__selection')).toContainText(
    'Currently active: Palm Pavilion',
  );
  await page.getByLabel('Preview destination', { exact: true }).selectOption('table');
  await expect(
    page.getByRole('img', { name: 'Botanical Conservatory table card preview', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Botanical Conservatory table card preview', exact: true }),
  ).toHaveAttribute('height', '594');
  await printTab(page).click();
  await expect(page.getByRole('tabpanel', { name: 'Print & export' })).toContainText('6,993 px');
  await designTab(page).click();
  expect(f.attempts).toHaveLength(0);
  await collection.selectOption('original');
  await expect(page.getByRole('radio')).toHaveCount(15);
  await expect(page.getByRole('radio', { name: /15\. Palm Pavilion/ })).not.toBeChecked();
  await expect(page.locator('.qr-printing__overview')).toContainText('Palm Pavilion');
  await collection.selectOption('classic');
  await expect(page.getByRole('radio', { name: /22\. Botanical Conservatory/ })).toBeChecked();
  await save(page).click();
  await expect(page.locator('.studio-success')).toContainText('Active QR design saved');
  expect(f.attempts[0].body).toEqual({ design: 'botanical_conservatory', expectedRevision: 0 });
  await printTab(page).click();
  await expect(page.getByRole('tabpanel', { name: 'Print & export' })).toContainText('7,016 px');
  await page.reload();
  await expect(page.getByRole('radio', { name: /22\. Botanical Conservatory/ })).toBeChecked();
});

test('saving disables duplicate requests and retains the selected design during activation', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto(route);
  await page.getByRole('radio', { name: /3\. Midnight Brass/ }).check();
  f.hold(true);
  await save(page).click();
  await expect.poll(() => f.attempts.length).toBe(1);
  await expect(page.getByRole('button', { name: 'Saving…', exact: true })).toBeDisabled();
  await expect(page.getByRole('radio', { name: /2\. Ivory Editorial/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Discard changes', exact: true })).toBeDisabled();
  f.release();
  await expect(page.locator('.studio-success')).toBeVisible();
  expect(f.attempts).toHaveLength(1);
  expect(f.state.design).toBe('midnight_brass');
});

test('offline state keeps a draft and requires reconnection before activation', async ({
  page,
}) => {
  const f = await studioFixture(page);
  await page.goto(route);
  await page.getByRole('radio', { name: /3\. Midnight Brass/ }).check();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    dispatchEvent(new Event('offline'));
  });
  await expect(page.getByText('You are offline.', { exact: false })).toBeVisible();
  await expect(save(page)).toBeDisabled();
  expect(f.attempts).toHaveLength(0);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    dispatchEvent(new Event('online'));
  });
  await expect(save(page)).toBeEnabled();
  await save(page).click();
  await expect(page.locator('.studio-success')).toBeVisible();
  expect(f.state.design).toBe('midnight_brass');
});

test('unavailable settings offer recovery and never show a fabricated active design', async ({
  page,
}) => {
  const f = await studioFixture(page);
  f.failRead(true);
  await page.goto(route);
  await expect(page.getByRole('button', { name: 'Retry design settings' })).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.locator('.qr-printing__overview')).toHaveCount(0);
  f.failRead(false);
  await page.getByRole('button', { name: 'Retry design settings' }).click();
  await expect(page.getByRole('radio')).toHaveCount(25);
  await expect(page.locator('.qr-printing__overview')).toContainText('Signature Evergreen');
  expect(f.attempts).toHaveLength(0);
});

test('brand navigation guards unsaved choices and the enlarged preview restores focus', async ({
  page,
}) => {
  await studioFixture(page);
  await page.goto(route);
  await page.getByRole('radio', { name: /3\. Midnight Brass/ }).check();
  const prompt = page.waitForEvent('dialog');
  const following = page.locator('main').getByRole('link', { name: 'Logos & Brand Kit' }).click();
  await (await prompt).dismiss();
  await following;
  await expect(page).toHaveURL(/\/settings\/qr-designs$/);
  await expect(page.getByRole('radio', { name: /3\. Midnight Brass/ })).toBeChecked();
  await page.getByLabel('Preview destination', { exact: true }).selectOption('table');
  const enlarge = page.getByRole('button', { name: 'Enlarge card preview', exact: true });
  await enlarge.click();
  const dialog = page.getByRole('dialog', { name: 'Midnight Brass card preview' });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('img', { name: 'Midnight Brass table card preview' }),
  ).toBeVisible();
  await expect(dialog.getByText('Unsaved selection', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(enlarge).toBeFocused();
});

test('both printing sections and preview fit desktop tablet phone and landscape screens', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await studioFixture(page);
  await page.goto(route);
  const output = process.env.QR_PRINT_SCREENSHOTS ?? '/tmp/hotelqr-qr-admin-screenshots';
  await mkdir(output, { recursive: true });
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
    await designTab(page).click();
    await page.getByRole('radio', { name: /22\. Botanical Conservatory/ }).check();
    for (const control of [
      page.getByLabel('Preview destination', { exact: true }),
      page.getByRole('combobox', { name: 'Design collection' }),
      page.getByRole('searchbox', { name: 'Find a QR card design' }),
    ]) {
      await control.focus();
      await expect(control).toBeInViewport();
      await expect
        .poll(() =>
          control.evaluate((el) => {
            const r = el.getBoundingClientRect(),
              hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return hit === el || el.contains(hit);
          }),
        )
        .toBe(true);
    }
    await expect(
      page.getByRole('img', { name: 'Botanical Conservatory room card preview', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.qr-printing__preview')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `Design tab ${width}px overflow`,
    ).toBe(true);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      scrollTo(0, 0);
    });
    if ([1440, 390, 320].includes(width))
      await page.screenshot({
        path: `${output}/design-${test.info().project.name}-${width}.png`,
        fullPage: width === 1440,
      });
    await page.getByRole('button', { name: 'Enlarge card preview', exact: true }).click();
    const dialog = page.getByRole('dialog');
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      `Preview ${width}px overflow`,
    ).toBe(true);
    await page.keyboard.press('Escape');
    await printTab(page).click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      `Print tab ${width}px overflow`,
    ).toBe(true);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement)?.blur();
      scrollTo(0, 0);
    });
    if ([1440, 390, 320].includes(width))
      await page.screenshot({
        path: `${output}/printing-${test.info().project.name}-${width}.png`,
        fullPage: width === 1440,
      });
  }
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const tab of [designTab(page), printTab(page)]) {
      await tab.click();
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
          .violations,
      ).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});
