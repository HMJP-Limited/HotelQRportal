import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  policyFixture,
  annexId,
  EU14_ALLERGENS,
  US9_ALLERGENS,
  DEFAULT_RETENTION_POLICY,
} from './policy-fixture.js';
const save = (page: Page, kind = 'allergen') =>
  page.getByRole('button', { name: `Save ${kind} policy`, exact: true });
const status = (page: Page) => page.locator('.policy-save-status');
const field = (page: Page, name = 'Guest SMS contact') =>
  page.getByRole('textbox', { name, exact: true });
const choose = (page: Page, name: string) =>
  page.getByRole('radio', { name: new RegExp(name) }).check();
const archiveButton = (page: Page) =>
  page.getByRole('button', { name: 'Create financial archive', exact: true });
async function navigate(page: Page) {
  if (await page.evaluate(() => matchMedia('(max-width:1000px)').matches))
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.locator('.owner-sidebar a[href="/configuration"]').click();
  const dialog = page.getByRole('dialog', { name: 'QR Admin menu' });
  if (await dialog.isVisible())
    await dialog.getByRole('button', { name: 'Close menu', exact: true }).click();
}

test('allergen presets remain complete and locked, and saved summaries update only after saving', async ({
  page,
}) => {
  const f = await policyFixture(page);
  await page.goto('/settings/allergens');
  await expect(page.locator('.allergen-grid').getByRole('checkbox')).toHaveCount(15);
  await expect(page.locator('.policy-saved-card')).toContainText('Other / custom');
  await choose(page, 'EU-14');
  await expect(page.locator('.allergen-grid input:checked')).toHaveCount(14);
  await expect(page.locator('.allergen-grid input:disabled')).toHaveCount(15);
  await expect(page.locator('.policy-saved-card')).toContainText('Other / custom');
  await save(page).click();
  await expect(status(page)).toHaveText('Policy saved.');
  expect(f.attempts[0].body).toEqual({ enabled: true, standard: 'eu14', tags: EU14_ALLERGENS });
  await choose(page, 'US-9');
  await expect(page.locator('.allergen-grid input:checked')).toHaveCount(9);
  await save(page).click();
  await expect(status(page)).toHaveText('Policy saved.');
  expect(f.attempts[1].body).toEqual({ enabled: true, standard: 'us9', tags: US9_ALLERGENS });
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Include Wheat', exact: true })).toBeChecked();
  await expect(
    page.getByRole('checkbox', { name: 'Include Gluten', exact: true }),
  ).not.toBeChecked();
});

test('custom allergen search, included filter, bulk controls and validation preserve the actual selection', async ({
  page,
}) => {
  const f = await policyFixture(page);
  await page.goto('/settings/allergens');
  await page.getByRole('searchbox', { name: 'Find an allergen' }).fill('tree');
  await expect(page.locator('.allergen-grid').getByRole('checkbox')).toHaveCount(1);
  await page.getByRole('checkbox', { name: 'Include Tree nuts', exact: true }).check();
  await page.getByRole('searchbox', { name: 'Find an allergen' }).fill('missing');
  await expect(page.getByRole('heading', { name: 'No allergens match' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('button', { name: /Included only/ }).click();
  await expect(page.locator('.allergen-grid').getByRole('checkbox')).toHaveCount(2);
  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  await expect(page.locator('.allergen-grid').getByRole('checkbox')).toHaveCount(15);
  await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
  await save(page).click();
  await expect(page.locator('.policy-error')).toBeFocused();
  expect(f.attempts).toHaveLength(0);
  await page.getByRole('button', { name: 'Review allergen selection' }).click();
  await expect(page.locator('#allergen-selection')).toBeFocused();
  await page.getByRole('button', { name: /Included only/ }).click();
  await page.getByRole('checkbox', { name: 'Include Milk', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Include Fish', exact: true }).check();
  await save(page).click();
  await expect(status(page)).toHaveText('Policy saved.');
  expect(f.attempts[0].body).toEqual({ enabled: true, standard: 'custom', tags: ['milk', 'fish'] });
});

test('menu item policy conflicts keep the draft and explain which SKUs require attention', async ({
  page,
}) => {
  const f = await policyFixture(page);
  f.setInUse(true);
  await page.goto('/settings/allergens');
  await page.getByRole('checkbox', { name: 'Include Milk', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'Include Fish', exact: true }).check();
  await page.getByText('Review allergen changes', { exact: true }).click();
  await expect(page.locator('.policy-change-review')).toContainText('Remove from policy: Milk');
  await save(page).click();
  await expect(page.locator('.policy-save-error')).toContainText('DISH-001, MOD-002');
  await expect(page.getByRole('checkbox', { name: 'Include Fish', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Include Milk', exact: true })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 'Include Milk', exact: true }).check();
  await save(page).click();
  await expect(status(page)).toHaveText('Policy saved.');
});

test('retention organizes all six periods and preserves numeric values across saves and reloads', async ({
  page,
}) => {
  const f = await policyFixture(page);
  await page.goto('/settings/retention');
  await expect(
    page.getByRole('heading', { name: 'Guest & service data', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Financial records & audit', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.retention-field input')).toHaveCount(6);
  await field(page).fill('14');
  await field(page, 'Financial records').fill('3650');
  await expect(page.locator('.policy-saved-values')).toContainText('30 days');
  await expect(archiveButton(page)).toBeDisabled();
  await page.getByText('Review retention changes', { exact: true }).click();
  await expect(page.locator('.policy-change-review')).toContainText('30 → 14 days');
  await save(page, 'retention').click();
  await expect(status(page)).toHaveText('Policy saved.');
  expect(f.attempts[0].body).toEqual({
    ...DEFAULT_RETENTION_POLICY,
    guestContactDays: 14,
    financialRecordDays: 3650,
  });
  expect(f.first.allergenTags).toEqual(['milk']);
  await page.reload();
  await expect(field(page)).toHaveValue('14');
  await expect(field(page, 'Financial records')).toHaveValue('3650');
});

test('retention bounds and whole days validate locally, and defaults are an unsaved draft', async ({
  page,
}) => {
  const f = await policyFixture(page);
  await page.goto('/settings/retention');
  for (const [label, value] of [
    ['Guest SMS contact', '0'],
    ['Delivery proof photos', '366'],
    ['Abandoned carts', '1.5'],
    ['Push subscriptions', '731'],
    ['Financial records', '364'],
    ['Audit logs', '7301'],
  ])
    await field(page, label).fill(value);
  await save(page, 'retention').click();
  await expect(page.locator('.policy-error')).toBeFocused();
  await expect(page.locator('.retention-field input[aria-invalid=true]')).toHaveCount(6);
  expect(f.attempts).toHaveLength(0);
  await page.locator('.policy-error button').first().click();
  await expect(field(page)).toBeFocused();
  await page.getByRole('button', { name: 'Use platform defaults', exact: true }).click();
  await expect(save(page, 'retention')).toBeDisabled();
  await field(page).fill('5');
  await expect(page.getByText('1 shorter retention period', { exact: true })).toBeVisible();
  await expect(page.getByRole('note')).toContainText('longer periods do not extend');
  await page.getByRole('button', { name: 'Use platform defaults', exact: true }).click();
  await expect(field(page)).toHaveValue('30');
  await expect(save(page, 'retention')).toBeDisabled();
  expect(f.attempts).toHaveLength(0);
});

test('archive loading errors never hide the retention editor and can be retried separately', async ({
  page,
}) => {
  const f = await policyFixture(page);
  f.setArchiveReadFailure(true);
  await page.goto('/settings/retention');
  await expect(field(page)).toHaveValue('30');
  await expect(page.getByRole('button', { name: 'Retry archives' })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator('.policy-stat')).toContainText('Unavailable');
  await expect(archiveButton(page)).toBeDisabled();
  await field(page).fill('20');
  await save(page, 'retention').click();
  await expect(status(page)).toHaveText('Policy saved.');
  f.setArchiveReadFailure(false);
  await page.getByRole('button', { name: 'Retry archives' }).click();
  await expect(page.getByRole('heading', { name: 'No financial archives yet' })).toBeVisible();
  await expect(archiveButton(page)).toBeEnabled();
});

test('archives show paginated metadata, full checksums and long storage keys in a usable drawer', async ({
  page,
}) => {
  const f = await policyFixture(page, 8);
  await page.goto('/settings/retention');
  await expect(page.locator('.archive-row')).toHaveCount(6);
  await expect(page.locator('.archive-pagination')).toContainText('8 archives · page 1 of 2');
  await page.getByRole('button', { name: 'Next archives', exact: true }).click();
  await expect(page.locator('.archive-row')).toHaveCount(2);
  await page.getByRole('button', { name: 'Previous archives', exact: true }).click();
  const year = f.previousYear - 1;
  await page.getByRole('button', { name: `View ${year} archive details`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `${year} archive details` });
  await expect(dialog).toContainText('a'.repeat(64));
  await expect(dialog).toContainText('very-long-folder-');
  await expect(dialog).toContainText('UTC');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: `View ${year} archive details`, exact: true }),
  ).toBeFocused();
  expect(f.attempts).toHaveLength(0);
});

test('archive confirmation retains its year after failures and blocks duplicate creation while pending', async ({
  page,
}) => {
  const f = await policyFixture(page);
  f.hold(true);
  f.setArchiveFailure(true);
  await page.goto('/settings/retention');
  await archiveButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Create financial archive' });
  await expect(dialog).toContainText(`1 January ${f.previousYear}`);
  await dialog
    .getByLabel('Completed calendar year (UTC)', { exact: true })
    .selectOption(String(f.previousYear - 2));
  await dialog.getByRole('button', { name: 'Create archive', exact: true }).click();
  await expect.poll(() => f.attempts.length).toBe(1);
  await expect(dialog.getByLabel('Completed calendar year (UTC)', { exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  f.release();
  await expect(dialog.getByRole('alert')).toContainText('Archive storage unavailable');
  await expect(dialog.getByLabel('Completed calendar year (UTC)', { exact: true })).toHaveValue(
    String(f.previousYear - 2),
  );
  f.hold(false);
  f.setArchiveFailure(false);
  await dialog.getByRole('button', { name: 'Create archive', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.retention-archives [role=status]')).toContainText(
    String(f.previousYear - 2),
  );
  expect(f.attempts).toHaveLength(2);
  expect(f.attempts[1].path).toContain(`/financial-archives/${f.previousYear - 2}`);
  await expect(save(page, 'retention')).toBeDisabled();
});

test('existing archive years open saved details instead of creating duplicate objects', async ({
  page,
}) => {
  const f = await policyFixture(page, 1);
  await page.goto('/settings/retention');
  await archiveButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Create financial archive' });
  await dialog
    .getByLabel('Completed calendar year (UTC)', { exact: true })
    .selectOption(String(f.previousYear - 1));
  await expect(dialog).toContainText('already exists');
  await dialog.getByRole('button', { name: 'View saved archive', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: `${f.previousYear - 1} archive details` }),
  ).toBeVisible();
  expect(f.attempts).toHaveLength(0);
});

for (const kind of ['allergens', 'retention'] as const) {
  const alter = async (page: Page) =>
    kind === 'allergens'
      ? page.getByRole('checkbox', { name: 'Include Fish', exact: true }).check()
      : field(page).fill('17');
  const verify = async (page: Page) =>
    kind === 'allergens'
      ? expect(page.getByRole('checkbox', { name: 'Include Fish', exact: true })).toBeChecked()
      : expect(field(page)).toHaveValue('17');
  const submit = (page: Page) => save(page, kind === 'allergens' ? 'allergen' : 'retention');
  test(`${kind}: failed and pending saves retain drafts and block navigation`, async ({ page }) => {
    const f = await policyFixture(page);
    f.hold(true);
    f.setSaveFailure(true);
    await page.goto(`/settings/${kind}`);
    await alter(page);
    await submit(page).click();
    await expect.poll(() => f.attempts.length).toBe(1);
    await expect(page.getByRole('button', { name: 'Saving…', exact: true })).toBeDisabled();
    await navigate(page);
    await expect(page).toHaveURL(new RegExp(`/settings/${kind}$`));
    f.release();
    await expect(page.locator('.policy-save-error')).toContainText('Unable to save policy');
    await verify(page);
    f.hold(false);
    f.setSaveFailure(false);
    await submit(page).click();
    await expect(status(page)).toHaveText('Policy saved.');
    expect(f.attempts).toHaveLength(2);
  });
  test(`${kind}: pre-save reads detect stale policies and preserve edits until explicit reload`, async ({
    page,
  }) => {
    const f = await policyFixture(page);
    await page.goto(`/settings/${kind}`);
    await alter(page);
    if (kind === 'allergens') f.first.allergenTags = ['milk', 'eggs'];
    else f.first.retentionPolicy.guestContactDays = 21;
    await submit(page).click();
    await expect(page.getByText('The saved policy has changed', { exact: true })).toBeVisible();
    await verify(page);
    expect(f.attempts).toHaveLength(0);
    await page.getByRole('button', { name: 'Load latest policy', exact: true }).click();
    if (kind === 'allergens') {
      await expect(page.getByRole('checkbox', { name: 'Include Eggs', exact: true })).toBeChecked();
      await expect(
        page.getByRole('checkbox', { name: 'Include Fish', exact: true }),
      ).not.toBeChecked();
    } else await expect(field(page)).toHaveValue('21');
    await expect(submit(page)).toBeDisabled();
  });
  test(`${kind}: discard protection and property switching use the correct hotel`, async ({
    page,
  }) => {
    const f = await policyFixture(page);
    await page.goto(`/settings/${kind}`);
    await alter(page);
    const dialog = page.waitForEvent('dialog');
    const change = navigate(page);
    await (await dialog).dismiss();
    await change;
    await verify(page);
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await expect(submit(page)).toBeDisabled();
    await page
      .getByRole('combobox', { name: 'Selected property', exact: true })
      .selectOption(annexId);
    await expect(page.locator('.policy-scope')).toContainText('Annex Hotel');
    if (kind === 'allergens') await expect(page.getByRole('radio', { name: /US-9/ })).toBeChecked();
    else await expect(field(page)).toHaveValue('14');
    expect(f.attempts).toHaveLength(0);
  });
  test(`${kind}: discarding releases navigation before the clean form is exposed`, async ({
    page,
  }) => {
    await policyFixture(page);
    await page.goto(`/settings/${kind}`);
    await alter(page);
    const navigation = await page.evaluate(
      (policyKind) =>
        new Promise<{ allowed: boolean; prompted: boolean }>((resolve, reject) => {
          const label = `Save ${policyKind === 'allergens' ? 'allergen' : 'retention'} policy`;
          const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')];
          const originalConfirm = window.confirm;
          let prompted = false;
          window.confirm = () => {
            prompted = true;
            return false;
          };
          const timeout = setTimeout(() => {
            observer.disconnect();
            window.confirm = originalConfirm;
            reject(new Error('Discard did not expose a clean policy form'));
          }, 5000);
          const observer = new MutationObserver(() => {
            if (!buttons().find((button) => button.textContent?.trim() === label)?.disabled) return;
            observer.disconnect();
            clearTimeout(timeout);
            const allowed = window.dispatchEvent(
              new Event('hotelqr:before-admin-navigation', { cancelable: true }),
            );
            window.confirm = originalConfirm;
            resolve({ allowed, prompted });
          });
          observer.observe(document.body, { attributes: true, childList: true, subtree: true });
          buttons()
            .find((button) => button.textContent?.trim() === 'Discard changes')!
            .click();
        }),
      kind,
    );
    expect(navigation).toEqual({ allowed: true, prompted: false });
  });
  test(`${kind}: policy loading failures provide retry without a blank editable form`, async ({
    page,
  }) => {
    const f = await policyFixture(page);
    f.setReadFailure(true);
    await page.goto(`/settings/${kind}`);
    await expect(page.getByRole('button', { name: 'Retry loading', exact: true })).toBeVisible({
      timeout: 20000,
    });
    await expect(page.locator('.policy-form')).toHaveCount(0);
    f.setReadFailure(false);
    await page.getByRole('button', { name: 'Retry loading', exact: true }).click();
    await expect(page.locator('.policy-form')).toBeVisible();
  });
  test(`${kind}: responsive layouts, keyboard focus and dialogs fit all supported sizes accessibly`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await policyFixture(page, 8);
    await page.goto(`/settings/${kind}`);
    const sizes = [
      [1920, 1080],
      [1440, 1000],
      [1366, 900],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [320, 568],
      [844, 390],
    ];
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => scrollTo(0, 0));
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `${kind} ${width}px overflow`,
      ).toBe(true);
      await alter(page);
      const controls =
        kind === 'allergens'
          ? page.locator(
              '.policy-standard-options input,.allergen-grid input:not(:disabled),.policy-search input',
            )
          : page.locator('.retention-field input');
      for (const control of await controls.all()) {
        await control.focus();
        await expect(control).toBeInViewport();
        await expect
          .poll(
            () =>
              control.evaluate((el) => {
                const r = el.getBoundingClientRect();
                const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return {
                  uncovered: hit === el || el.contains(hit),
                  id: el.id,
                  top: r.top,
                  bottom: r.bottom,
                  hit: hit?.tagName + ' ' + hit?.getAttribute('class'),
                };
              }),
            { message: `${kind} ${width}px focused control is uncovered` },
          )
          .toMatchObject({ uncovered: true });
      }
      await submit(page).scrollIntoViewIfNeeded();
      await expect(submit(page)).toBeInViewport();
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({
        path: test.info().outputPath(`${kind}-${test.info().project.name}-${width}.png`),
        fullPage: width === 1440,
      });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const result = await new AxeBuilder({ page })
      .include('.policy-settings-page')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      result.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({ target: n.target, reason: n.failureSummary })),
      })),
    ).toEqual([]);
    if (kind === 'allergens')
      await page.getByRole('button', { name: 'About allergen policies', exact: true }).click();
    else
      await page
        .getByRole('button', { name: /View .* archive details/ })
        .first()
        .click();
    const audit = await new AxeBuilder({ page })
      .include('.admin-dialog')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      audit.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
    ).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    const dialog = page.getByRole('dialog');
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const close = dialog.getByRole('button', {
      name: kind === 'allergens' ? 'Close guide' : 'Close details',
      exact: true,
    });
    await close.focus();
    await expect(close).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
  });
}
