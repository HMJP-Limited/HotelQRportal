const { _electron } = require('@playwright/test');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const dir = process.env.POS_TEST_DIR || '/tmp/hqrdesktop';
const userData = fs.mkdtempSync(path.join(dir, 'practice-'));
let app, page;
(async () => {
  app = await _electron.launch({
    executablePath: dir + '/linux/electron',
    env: {
      ...process.env,
      HQR_TEST_PROFILE: path.join(userData, 'HotelQR Practice'),
      XDG_CONFIG_HOME: userData,
    },
    args: [
      '--practice',
      '--no-sandbox',
      '--disable-gpu',
      process.env.HQR_LEGACY === '1' ? '--password-store=gnome-libsecret' : '--password-store=basic',
      process.env.ASAR || dir + '/app',
    ],
    timeout: 18000,
  });
  page = await app.firstWindow({ timeout: 8000 });
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => console.log(e.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.locator('.pos-ticket').waitFor();
  assert.equal(
    await page.locator('.pos-practice .pos-version').textContent(),
    'v' + require('./package.json').version + (process.env.HQR_LEGACY === '1' ? '-legacy' : ''),
  );
  await page.getByLabel('Destination', { exact: true }).selectOption('table/4');
  await button('Add Jollof Rice').click();
  await button('Add Chicken in Sauce').click();
  await button('Increase Jollof Rice').click();
  await button('Favourite Fried Rice').click();
  for (const [width, height, theme] of [
    [1024, 768, 'heritage_desk'],
    [1024, 660, 'slate_operations'],
    [820, 615, 'graphite_night'],
    [800, 550, 'heritage_desk'],
    [1366, 768, 'slate_operations'],
  ]) {
    await page.setViewportSize({ width, height });
    await page.getByLabel('Theme').selectOption(theme);
    await page.waitForTimeout(300);
    const data = await page.evaluate(() => {
      const box = document.querySelector('.pos-action').getBoundingClientRect();
      return {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
        buttonBottom: box.bottom,
        img: document.querySelector('.pos-product img')?.naturalWidth,
      };
    });
    console.log(data);
    assert(
      data.width <= width && data.height <= height && data.buttonBottom <= height && data.img > 0,
    );
    await page.screenshot({ path: dir + '/Practice-' + width + 'x' + height + '.png' });
  }
  await button('Kitchen note for Jollof Rice').click();
  await page.getByLabel('Kitchen notes (optional)').fill('Extra pepper');
  await button('Save note').click();
  await page.keyboard.press('F8');
  await page.getByRole('dialog').getByText('Extra pepper').waitFor();
  await button('Place order').click();
  await page.getByText('Practice complete').waitFor();
  assert.equal(
    await page.evaluate(async () => (await fetch('/api/v1/auth/setup/status')).status),
    403,
  );
  console.log('PASS practice isolation');
  await button('Start another order').click();
  await app.evaluate(({ app, dialog }) => {
    globalThis.relaunches = [];
    dialog.showMessageBox = async () => ({ response: 0 });
    app.relaunch = (options) => globalThis.relaunches.push(options);
    const quit = app.quit.bind(app);
    app.quit = () => {
      globalThis.didQuit = true;
      app.quit = quit;
    };
  });
  await page.evaluate(() => window.hotelPOS.staffSignIn());
  assert.deepEqual(await app.evaluate(() => globalThis.relaunches), []);
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1 });
  });
  await button('Staff sign-in').click();
  await page.waitForTimeout(300);
  assert.deepEqual(await app.evaluate(() => [globalThis.relaunches, globalThis.didQuit]), [
    [{ args: [] }],
    true,
  ]);
  console.log('PASS confirmed staff relaunch without training arguments');
})()
  .catch(async (e) => {
    console.error(e);
    await page?.screenshot({ path: dir + '/error-practice.png' }).catch(() => {});
    process.exitCode = 1;
  })
  .finally(async () => {
    if (app) await app.close();
  });
