import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { propertyId } from './administration-fixture.js';
import { brandFixture, image } from './brand-fixture.js';
const edit = 'Edit brand identity & colours';

test('the library, saved identity, real font preview and usage guide organize every existing feature', async ({
  page,
}) => {
  await brandFixture(page);
  await page.goto('/settings/brand');
  await expect(page.locator('.brand-asset-card')).toHaveCount(5);
  await page.getByRole('button', { name: 'Logos', exact: true }).click();
  await expect(page.locator('.brand-asset-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Icons', exact: true }).click();
  await expect(page.locator('.brand-asset-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Cover image', exact: true }).click();
  await expect(page.locator('.brand-asset-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'All assets', exact: true }).click();
  await expect(page.locator('.brand-asset-card')).toHaveCount(5);
  await expect(page.locator('.brand-contact-grid')).toContainText('team@example.invalid');
  await expect(page.locator('.brand-snapshot')).toContainText('Cormorant Garamond');
  const font = await page.evaluate(async () => {
    const faces = await document.fonts.load('500 24px "Brand Kit Cormorant"');
    return faces.map((face) => face.status);
  });
  expect(font).toEqual(['loaded']);
  await page.getByRole('button', { name: 'Usage guide', exact: true }).click();
  const guide = page.getByRole('dialog', { name: 'Brand & print guide' });
  await expect(guide.locator('li')).toHaveCount(8);
  await expect(guide).toContainText('5 MiB');
  await expect(guide).toContainText('100%');
  await page.keyboard.press('Escape');
  await expect(guide).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Usage guide', exact: true })).toBeFocused();
});

test('colour and typography shortcuts open the right editor section and hex values validate before saving', async ({
  page,
}) => {
  const f = await brandFixture(page);
  await page.goto('/settings/brand');
  await page.getByRole('button', { name: 'Edit colours', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('#brand-editor-palette')).toBeFocused();
  await dialog.getByLabel('Primary text colour hex', { exact: true }).fill('#155e45');
  await dialog.getByRole('button', { name: 'Save brand settings', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('contrast');
  expect(f.writes).toHaveLength(0);
  await dialog.getByLabel('Primary text colour hex', { exact: true }).fill('#ffffff');
  await dialog.getByLabel('Accent colour hex', { exact: true }).fill('#bb9922');
  await dialog.getByRole('button', { name: 'Save brand settings', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(f.state.palette.accentColor).toBe('#bb9922');
  await page.getByRole('button', { name: 'Edit typography', exact: true }).click();
  await expect(dialog.locator('#brand-editor-typography')).toBeFocused();
  await dialog.getByLabel('Body font').selectOption('cormorant_garamond');
  await dialog.getByRole('button', { name: 'Save brand settings', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(f.state.identity.bodyFont).toBe('cormorant_garamond');
});

test('image preparation protects the panel and only a completed read submits an upload', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (blob) {
      (window as unknown as { releaseBrandRead: () => void }).releaseBrandRead = () =>
        original.call(this, blob);
    };
  });
  const f = await brandFixture(page);
  await page.goto('/settings/brand');
  await page.getByRole('button', { name: 'Upload primary logo', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Choose primary logo')
    .setInputFiles({ name: 'hotel.png', mimeType: 'image/png', buffer: image });
  await dialog.getByRole('button', { name: 'Save image', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Reading image…' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Close panel' })).toBeDisabled();
  expect(
    await page.evaluate(() =>
      window.dispatchEvent(new Event('hotelqr:before-admin-navigation', { cancelable: true })),
    ),
  ).toBe(false);
  expect(f.attempts).toHaveLength(0);
  await page.evaluate(() =>
    (window as unknown as { releaseBrandRead: () => void }).releaseBrandRead(),
  );
  await expect(dialog).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
});

test('background changes preserve the open draft and conflict reload failures never discard it', async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.clock.install();
  const f = await brandFixture(page);
  await page.goto('/settings/brand');
  await page.getByRole('button', { name: edit, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Brand display name').fill('Draft hotel name');
  const before = f.reads();
  f.state.identity.displayName = 'New saved hotel';
  f.state.revision++;
  await page.clock.fastForward(16000);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
  await expect.poll(() => f.reads()).toBeGreaterThan(before);
  await expect(dialog.getByLabel('Brand display name')).toHaveValue('Draft hotel name');
  await dialog.getByRole('button', { name: 'Save brand settings', exact: true }).click();
  await expect(dialog.locator('.brand-panel-error')).toContainText('changed');
  expect(f.writes).toHaveLength(0);
  expect(f.attempts[0].body.expectedRevision).toBe(0);
  f.failRead(true);
  await dialog.getByRole('button', { name: 'Reload latest brand kit' }).click();
  await expect(dialog.locator('.brand-panel-error')).toContainText('could not load', {
    timeout: 20000,
  });
  await expect(dialog.getByLabel('Brand display name')).toHaveValue('Draft hotel name');
  f.failRead(false);
  await dialog.getByRole('button', { name: 'Reload latest brand kit' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: edit, exact: true }).click();
  await expect(dialog.getByLabel('Brand display name')).toHaveValue('New saved hotel');
});

test('pending mutations disable the editor and failed saves preserve values for a retry', async ({
  page,
}) => {
  const f = await brandFixture(page);
  f.hold(true);
  f.failSave(true);
  await page.goto('/settings/brand');
  await page.getByRole('button', { name: edit, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Brand display name').fill('Retry Hotel');
  await dialog.getByRole('button', { name: 'Save brand settings', exact: true }).click();
  await expect(dialog.getByLabel('Brand display name')).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Close panel' })).toBeDisabled();
  await expect.poll(() => f.attempts.length).toBe(1);
  f.release();
  await expect(dialog.locator('.brand-panel-error')).toContainText('Unable to save');
  await expect(dialog.getByLabel('Brand display name')).toHaveValue('Retry Hotel');
  f.hold(false);
  f.failSave(false);
  await dialog.getByRole('button', { name: 'Save brand settings', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(f.writes).toHaveLength(1);
  expect(f.attempts).toHaveLength(2);
});

test('all five image types support upload and confirmed removal with current revisions', async ({
  page,
}) => {
  const f = await brandFixture(page);
  await page.goto('/settings/brand');
  for (const title of ['primary logo', 'light logo', 'brand icon', 'favicon', 'cover image']) {
    await page.getByRole('button', { name: `Upload ${title}`, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(`Choose ${title}`).setInputFiles({
      name: `${title.replaceAll(' ', '-')}.png`,
      mimeType: 'image/png',
      buffer: image,
    });
    await dialog.getByRole('button', { name: 'Save image', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: `Replace ${title}`, exact: true }).click();
    page.once('dialog', (d) => d.accept());
    await dialog.getByRole('button', { name: 'Remove image', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  expect(f.writes).toHaveLength(10);
  expect(f.state.assets).toHaveLength(0);
  expect(f.state.revision).toBe(10);
});

test('read, download and QR preview failures offer recoverable feedback', async ({ page }) => {
  test.setTimeout(60000);
  const f = await brandFixture(page);
  f.failRead(true);
  f.failPreview(true);
  await page.goto('/settings/brand');
  await expect(page.getByRole('button', { name: 'Retry loading brand settings' })).toBeVisible({
    timeout: 20000,
  });
  f.failRead(false);
  await page.getByRole('button', { name: 'Retry loading brand settings' }).click();
  await expect(page.locator('.brand-hero-name')).toContainText('Ternopil Test Hotel');
  f.failDownload(true);
  await page.getByRole('button', { name: 'Download brand kit (ZIP)', exact: true }).click();
  await expect(page.locator('.brand-feedback.is-error')).toContainText('unavailable');
  await expect(page.getByRole('button', { name: 'Retry preview' }).first()).toBeVisible({
    timeout: 20000,
  });
  f.failPreview(false);
  await page.getByRole('button', { name: 'Retry preview' }).first().click();
  await expect(page.getByRole('img', { name: 'Dark QR card with saved branding' })).toBeVisible();
  f.failDownload(false);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download brand kit (ZIP)', exact: true }).click();
  expect((await downloaded).suggestedFilename()).toBe('hotelqr-brand-kit.zip');
});

test('brand workspace and scrolling editors fit all supported screen sizes without covering focused fields', async ({
  page,
}) => {
  test.setTimeout(90000);
  const fixture = await brandFixture(page);
  for (const kind of ['logo', 'logo_dark', 'icon', 'favicon', 'hero'])
    fixture.state.assets.push({
      kind,
      url: `/api/v1/brand-assets/${propertyId}/${kind}/${'b'.repeat(64)}.png`,
      width: kind === 'hero' ? 2400 : 1024,
      height: kind === 'hero' ? 1600 : 1024,
      sizeBytes: 2048,
      fileName: `${'hotel-brand-'.repeat(12)}${kind}.png`,
    });
  await page.goto('/settings/brand');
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
      `${width}px overflow`,
    ).toBe(true);
    await page.screenshot({
      path: `/srv/hotelqr-provisioning/20261109-brand-studio/brand-${test.info().project.name}-${width}.png`,
      fullPage: width === 1440,
    });
    await page.getByRole('button', { name: edit, exact: true }).click();
    const dialog = page.getByRole('dialog');
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      `${width}px editor overflow`,
    ).toBe(true);
    for (const label of [
      'Brand display name',
      'Authentication logo width (px)',
      'Body font',
      'Primary text colour hex',
    ]) {
      const field =
        label === 'Body font'
          ? dialog.getByRole('combobox', { name: label, exact: true })
          : dialog.getByLabel(label, { exact: label !== 'Authentication logo width (px)' });
      await field.focus();
      await expect
        .poll(
          () =>
            field.evaluate((el) => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return hit === el || (hit !== null && el.contains(hit));
            }),
          { message: `${width}px ${label} keyboard visibility` },
        )
        .toBe(true);
      await expect(dialog.getByRole('button', { name: 'Close panel' })).toBeInViewport();
    }
    if ([1440, 390, 320].includes(width))
      await page.screenshot({
        path: `/srv/hotelqr-provisioning/20261109-brand-studio/editor-${test.info().project.name}-${width}.png`,
      });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const main = await new AxeBuilder({ page })
    .include('.brand-workspace')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(main.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual(
    [],
  );
  await page.getByRole('button', { name: edit, exact: true }).click();
  const modal = await new AxeBuilder({ page })
    .include('.admin-dialog')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(modal.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual(
    [],
  );
});
