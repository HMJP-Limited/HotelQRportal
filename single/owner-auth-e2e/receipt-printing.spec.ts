import { test, expect, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { studioFixture } from './studio-fixture.js';
import { propertyId } from './administration-fixture.js';

// A real PDF exercises the canvas viewer and its worker under the portal's CSP.
// Receipt artwork and financial calculations have separate renderer tests.
const requireApi = createRequire(`${process.cwd()}/apps/api/package.json`);
const { PDFDocument } = requireApi('pdf-lib');
const fontkit = requireApi('@pdf-lib/fontkit');
async function samplePdf(width: number, height: number) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([width, height]);
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(
    await readFile(`${process.cwd()}/apps/api/assets/receipt/inter-400.ttf`),
  );
  page.drawText('SAMPLE RECEIPT', { x: 14, y: height - 24, size: 9, font });
  page.drawText('Not valid for payment', { x: 14, y: height - 40, size: 7, font });
  return Buffer.from(await pdf.save());
}
const sizes: Record<string, [number, number]> = {
  '58mm': [164.41, 500],
  '76mm': [215.43, 500],
  '80mm': [226.77, 500],
  a5: [419.53, 595.28],
  a4: [595.28, 841.89],
  letter: [612, 792],
};
async function fixture(page: Page) {
  await studioFixture(page);
  const state = {
    propertyId,
    registration: '',
    design: 'classic',
    paper: 'a4',
    thermalMarginMm: 3,
    revision: 0,
  };
  const writes: any[] = [];
  const proofs: string[] = [];
  let failPreview = false;
  await page.route(
    /\/api\/v1\/admin\/properties\/[^/]+\/receipt-printing(?:[/?]|$)/,
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith('/preview.pdf')) {
        proofs.push(url.search);
        if (failPreview)
          return route.fulfill({
            status: 503,
            json: { message: 'Printer proof service unavailable' },
          });
        const [width, height] = sizes[url.searchParams.get('paper') ?? 'a4'];
        return route.fulfill({
          contentType: 'application/pdf',
          body: await samplePdf(width, height),
        });
      }
      if (request.method() === 'PUT') {
        const body = request.postDataJSON();
        writes.push(body);
        if (body.expectedRevision !== state.revision)
          return route.fulfill({
            status: 409,
            json: { message: 'Receipt settings changed. Review the current selection.' },
          });
        Object.assign(state, {
          registration: body.registration,
          design: body.design,
          paper: body.paper,
          thermalMarginMm: body.thermalMarginMm,
          revision: state.revision + 1,
        });
      }
      return route.fulfill({ json: state });
    },
  );
  return {
    state,
    writes,
    proofs,
    failPreview: (value: boolean) => {
      failPreview = value;
    },
  };
}
const save = (page: Page) =>
  page.getByRole('button', { name: 'Save receipt settings', exact: true });
test.setTimeout(120000);

test('design and paper changes preview before explicit activation and persist together', async ({
  page,
}) => {
  const f = await fixture(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) errors.push(message.text());
  });
  const response = await page.goto('/settings/receipts');
  expect(response?.headers()['content-security-policy']).toContain("object-src 'none'");
  expect(response?.headers()['content-security-policy']).not.toContain('unsafe-eval');
  await expect(page.getByRole('heading', { name: 'Receipt Printing', exact: true })).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(6);
  await expect(page.locator('.receipt-pdf-preview canvas').first()).toBeVisible();
  await expect(page.locator('.receipt-pdf-preview__status')).toContainText('exact PDF preview');
  for (const design of [
    'Signature Hotel',
    'Pure Minimal',
    'Business Ledger',
    'Compact POS',
    'Heritage Frame',
  ]) {
    await page.getByRole('radio', { name: new RegExp(design) }).check();
  }
  await expect(page.getByRole('region', { name: 'Active receipt settings' })).toContainText(
    'Grand Classic',
  );
  await page
    .getByRole('combobox', { name: 'Default paper size', exact: true })
    .selectOption('58mm');
  await page.getByLabel('Business registration number').fill('RC 123456');
  await page.getByRole('combobox', { name: 'Roll edge margins', exact: true }).selectOption('6');
  await expect(page.locator('#receipt-margin-help')).toContainText('46 mm of content width');
  await expect
    .poll(() =>
      f.proofs.some(
        (query) =>
          query.includes('design=heritage') &&
          query.includes('paper=58mm') &&
          query.includes('thermalMarginMm=6'),
      ),
    )
    .toBe(true);
  await expect(page.getByRole('link', { name: 'Download sample PDF' })).toHaveAttribute(
    'download',
    'receipt-heritage-58mm-SAMPLE.pdf',
  );
  expect(f.writes).toEqual([]);
  await save(page).click();
  await expect(page.getByRole('region', { name: 'Active receipt settings' })).toContainText(
    'Heritage Frame',
  );
  expect(f.writes).toEqual([
    {
      registration: 'RC 123456',
      design: 'heritage',
      paper: '58mm',
      thermalMarginMm: 6,
      expectedRevision: 0,
    },
  ]);
  await page.reload();
  await expect(page.getByLabel('Business registration number')).toHaveValue('RC 123456');
  await expect(page.getByRole('radio', { name: /Heritage Frame/ })).toBeChecked();
  await expect(page.getByRole('combobox', { name: 'Default paper size', exact: true })).toHaveValue(
    '58mm',
  );
  expect(errors).toEqual([]);
});

test('all POS and sheet sizes produce PDF proofs without silently changing the active paper', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/receipts');
  const paper = page.getByRole('combobox', { name: 'Default paper size', exact: true });
  await expect(paper.locator('option')).toHaveCount(6);
  for (const size of Object.keys(sizes)) {
    await paper.selectOption(size);
    await expect
      .poll(() => f.proofs.some((query) => new URLSearchParams(query).get('paper') === size))
      .toBe(true);
    await expect(page.locator('.receipt-pdf-preview canvas').first()).toBeVisible();
  }
  await expect(page.getByRole('region', { name: 'Active receipt settings' })).toContainText('A4');
  expect(f.writes).toEqual([]);
});

test('revision conflict keeps the draft until the owner reviews the latest settings', async ({
  page,
}) => {
  const f = await fixture(page);
  await page.goto('/settings/receipts');
  await page.getByRole('radio', { name: /Signature Hotel/ }).check();
  Object.assign(f.state, { design: 'minimal', paper: '80mm', revision: 1 });
  await save(page).click();
  await expect(
    page.getByRole('heading', { name: 'Receipt settings changed elsewhere' }),
  ).toBeVisible();
  await expect(page.getByRole('radio', { name: /Signature Hotel/ })).toBeChecked();
  await expect(save(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Keep my selection for review' }).click();
  await expect(save(page)).toBeEnabled();
  expect(f.writes).toHaveLength(1);
  await save(page).click();
  expect(f.writes[1]).toEqual({
    registration: '',
    design: 'signature',
    paper: 'a4',
    thermalMarginMm: 3,
    expectedRevision: 1,
  });
  await expect(page.getByRole('region', { name: 'Active receipt settings' })).toContainText(
    'Signature Hotel',
  );
});

test('offline and failed previews retain drafts and recover without saving', async ({ page }) => {
  const f = await fixture(page);
  f.failPreview(true);
  await page.goto('/settings/receipts');
  await expect(page.getByRole('heading', { name: 'Preview unavailable' })).toBeVisible();
  f.failPreview(false);
  await page.getByRole('button', { name: 'Retry preview' }).click();
  await expect(page.locator('.receipt-pdf-preview canvas').first()).toBeVisible();
  await page.getByRole('radio', { name: /Business Ledger/ }).check();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    window.dispatchEvent(new Event('offline'));
  });
  await expect(save(page)).toBeDisabled();
  await expect(page.getByRole('radio', { name: /Business Ledger/ })).toBeChecked();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    window.dispatchEvent(new Event('online'));
  });
  await expect(save(page)).toBeEnabled();
  expect(f.writes).toEqual([]);
});

test('settings and exact proof stay within phone, tablet and desktop viewports', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/settings/receipts');
  await expect(page.locator('.receipt-pdf-preview canvas').first()).toBeVisible();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await page.locator('.receipt-studio__preview').scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        page
          .locator('.receipt-studio__preview')
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
      )
      .toBe(true);
    await expect(page.getByRole('link', { name: 'Download sample PDF' })).toBeVisible();
  }
  await page.locator('.receipt-studio').evaluate((element) => {
    (element as HTMLElement).style.cssText =
      '--paper:#18231f;--wash:#112019;--ink:#f4f8f5;--muted:#b7c8bd;--line:#354d3f;--green:#31674a';
  });
  await expect(page.locator('.receipt-studio__panel').first()).toHaveCSS(
    'background-color',
    'rgb(24, 35, 31)',
  );
  await expect(page.locator('.receipt-studio__choice-title').first()).toHaveCSS(
    'color',
    'rgb(244, 248, 245)',
  );
  await expect(page.locator('.receipt-pdf-preview canvas').first()).toBeVisible();
});
