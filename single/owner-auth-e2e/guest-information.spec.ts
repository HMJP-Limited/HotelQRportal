import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { studioFixture } from './studio-fixture.js';
import { blankGuestCard } from '../packages/contracts/src/schemas/guest-information.js';
test('owner can edit, reorder, publish, and download the room card', async ({ page, isMobile }) => {
  await studioFixture(page);
  let card = { ...blankGuestCard(), contacts: [{ label: 'Reception', number: '101' }] },
    revision = 0;
  let exported = '';
  let draftNotice: typeof card.whatsappNotice;
  let draftTypography: typeof card.typography;
  await page.route(/\/api\/.*\/guest-information(?:[/?]|$)/, async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.includes('/api/')) return route.fallback();
    if (url.pathname.endsWith('/preview') || url.pathname.endsWith('/print')) {
      if (url.pathname.endsWith('/preview')) {
        draftTypography = route.request().postDataJSON().typography;
        draftNotice = route.request().postDataJSON().whatsappNotice;
      }
      if (url.searchParams.get('format') === 'pdf') {
        exported = url.searchParams.get('paper') ?? '';
        return route.fulfill({ body: '%PDF-1.7', contentType: 'application/pdf' });
      }
      return route.fulfill({
        json: {
          page: 1,
          pages: 1,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="594"/>',
        },
      });
    }
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      expect(body.expectedRevision).toBe(revision);
      card = body.card;
      return route.fulfill({ json: { revision: ++revision } });
    }
    return route.fulfill({ json: { card, revision, propertyName: 'Test Hotel', currency: 'NGN' } });
  });
  await page.goto('/');
  if (isMobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Hotel Super Admin navigation' });
  const cards = nav
    .getByRole('region', { name: 'Quick Access' })
    .getByRole('link', { name: 'Guest Information Cards', exact: true });
  await expect(cards.locator('xpath=preceding-sibling::*[1]')).toHaveText('QR Code Printing');
  await cards.click();
  await expect(page).toHaveURL(/\/settings\/guest-information$/);
  await expect(
    page.getByRole('heading', { name: 'Guest information cards', level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel('Unit or contact').first()).toHaveValue('Reception');
  await expect(page.getByRole('button', { name: 'Edit directory', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const contrast = await new AxeBuilder({ page })
    .include('.guest-card-tabs')
    .include('.guest-card-editor-nav')
    .withRules(['color-contrast'])
    .analyze();
  expect(contrast.violations).toEqual([]);
  await page.getByRole('button', { name: 'Card design', exact: true }).click();
  await expect(page.getByLabel('Heading font')).toHaveValue('barlow-semi-condensed');
  await expect(page.getByLabel('Heading weight')).toHaveValue('700');
  await expect(page.getByLabel('Heading size (A5 points)')).toHaveValue('30');
  await page.getByLabel('Heading to edit').selectOption('directory');
  await page.getByLabel('Heading font').selectOption('spectral');
  await page.getByRole('button', { name: 'Restore heading default' }).click();
  await expect(page.getByLabel('Heading font')).toHaveValue('barlow-semi-condensed');
  await page.getByLabel('Heading to edit').selectOption('notices');
  await page.getByLabel('Heading font').selectOption('spectral');
  await page.getByLabel('Heading weight').selectOption('500');
  await page.getByLabel('Heading size (A5 points)').selectOption('19');
  await expect
    .poll(() => draftTypography?.notices)
    .toEqual({ family: 'spectral', weight: 500, size: 19 });
  expect(card.typography).toBeUndefined();
  await expect(page.getByRole('radio')).toHaveCount(25);
  await page.getByRole('radio', { name: 'Grand Colonnade' }).check();
  await page.getByRole('button', { name: 'Enlarge', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close panel' }).click();
  await page.getByRole('button', { name: 'Edit directory', exact: true }).click();
  await page.getByRole('button', { name: 'Add directory entry' }).click();
  await page.getByLabel('Unit or contact').last().fill('Pool Bar');
  await page.getByLabel('Extension or phone number').last().fill('+2349050313992');
  await page.getByLabel('Contact type').last().selectOption('whatsapp');
  await page.getByLabel('Print emphasis').last().selectOption('strong');
  await page.getByRole('button', { name: 'Move Pool Bar up' }).click();
  const noticeTab = page.getByRole('button', { name: 'WhatsApp notice', exact: true });
  await noticeTab.click();
  const toggle = page.getByLabel('Show a scan-to-chat QR code');
  await expect(toggle).not.toBeChecked();
  const designs = page.getByLabel('Notice design');
  await expect(designs.locator('option')).toHaveCount(7);
  await designs.selectOption('ticket');
  await toggle.check();
  await expect.poll(() => draftNotice).toEqual({ design: 'ticket', showQr: true });
  await toggle.uncheck();
  await expect.poll(() => draftNotice).toEqual({ design: 'ticket', showQr: false });
  await toggle.check();
  expect(card.whatsappNotice).toBeUndefined();
  await page.getByRole('button', { name: 'Edit notices & fees' }).click();
  await page.getByRole('button', { name: 'Add notice', exact: true }).click();
  await page.getByLabel('Notice 1', { exact: true }).fill('Fee for smoking in a guest room');
  await page.getByRole('button', { name: 'Add fee', exact: true }).click();
  await page.getByLabel('Fee amount').fill('100000');
  await page.getByRole('button', { name: 'Publish card' }).click();
  await expect(page.getByText('Published. The staff print page now uses this card.')).toBeVisible();
  expect(card.contacts[0]?.number).toBe('+2349050313992');
  await page.reload();
  await noticeTab.click();
  await expect(toggle).toBeChecked();
  await expect(designs).toHaveValue('ticket');
  await page.getByRole('button', { name: 'Card design', exact: true }).click();
  await page.getByLabel('Heading to edit').selectOption('notices');
  await expect(page.getByLabel('Heading size (A5 points)')).toHaveValue('19');
  await expect(page.getByLabel('Heading font')).toHaveValue('spectral');
  await page.getByRole('button', { name: 'Edit notices & fees' }).click();
  await expect(page.getByLabel('Fee amount')).toHaveValue('100000');
  await page.getByRole('button', { name: 'Edit directory', exact: true }).click();
  await expect(page.getByLabel('Contact type').first()).toHaveValue('whatsapp');
  await expect(page.getByLabel('Print emphasis').first()).toHaveValue('strong');
  await page.getByRole('button', { name: 'Print published card' }).click();
  await page.getByLabel('Paper size').selectOption('letter');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect.poll(() => exported).toBe('letter');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
    true,
  );
});
