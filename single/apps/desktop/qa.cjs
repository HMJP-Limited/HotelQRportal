// Execute against a disposable, loopback-only API seeded with the desktop QA account.
const { _electron } = require('@playwright/test');
const fs = require('node:fs'),
  path = require('node:path'),
  https = require('node:https'),
  http = require('node:http');
const assert = require('node:assert/strict');
const { PrismaClient } = require('../api/node_modules/@prisma/client');
const dir = process.env.POS_TEST_DIR || '/tmp/hqrdesktop';
const userData = fs.mkdtempSync(path.join(dir, 'profile-'));
assert.match(
  process.env.DATABASE_URL,
  /^postgresql:\/\/postgres:[a-z0-9]+@127\.0\.0\.1:55637\/hqrpos$/,
);
const db = new PrismaClient();
let secondApp,
  app,
  page,
  proxy,
  interruptCash = false;
(async () => {
  const dest = dir + '/qa';
  fs.cpSync(dir + '/app', dest, { recursive: true });
  for (const f of ['main.cjs', 'preload.cjs']) {
    const filename = dest + '/' + f;
    fs.writeFileSync(
      filename,
      fs.readFileSync(filename, 'utf8').replaceAll('staff.ternopildew.ltd.ng', '127.0.0.1:55640'),
    );
  }
  // Use one random test machine registration for both profiles. Only replace
  // the Windows DPAPI read in the disposable loopback copy.
  const entry = dest + '/main.cjs';
  const registration = require('node:crypto').randomBytes(32).toString('hex');
  fs.writeFileSync(
    entry,
    fs
      .readFileSync(entry, 'utf8')
      .replace(
        'if (shared) await bindComputer(ses.cookies, origin);',
        `await bindComputer(ses.cookies, origin, () => Buffer.from('${registration}', 'hex'));`,
      ),
  );
  proxy = https.createServer(
    { key: fs.readFileSync(dir + '/qa.key'), cert: fs.readFileSync(dir + '/qa.pem') },
    (req, res) => {
      const target = http.request(
        {
          hostname: '127.0.0.1',
          port: 55639,
          path: req.url,
          headers: req.headers,
          method: req.method,
        },
        (up) => {
          if (req.method !== 'GET' || up.statusCode >= 400)
            console.log(req.method, req.url.split('?')[0], up.statusCode);
          if (interruptCash && req.url.endsWith('/till/collect') && up.statusCode === 201) {
            interruptCash = false;
            up.resume();
            res.writeHead(503, { 'content-type': 'application/json' });
            res.end('{}');
            return;
          }
          res.writeHead(up.statusCode, up.headers);
          up.pipe(res);
        },
      );
      target.on('error', () => res.end());
      req.pipe(target);
    },
  );
  await new Promise((r) => proxy.listen(55640, '127.0.0.1', r));
  // The staff sign-in page requires an existing owner before the first navigation.
  const role = await db.roleAssignment.findFirstOrThrow({
    where: { user: { email: 'desktop@hotel.invalid' } },
  });
  const width = Number(process.env.POS_ROLL || 80);
  assert([58, 76, 80].includes(width));
  await db.property.update({
    where: { id: role.propertyId },
    data: { receiptPrintPaper: width + 'mm' },
  });
  // The fake property and owner exist only in the disposable loopback database.
  const owner = await qaOwner(role.propertyId);
  const launch = (userData) =>
    _electron.launch({
      env: { ...process.env, HQR_TEST_PROFILE: userData },
      executablePath: dir + '/linux/electron',
      args: [
        '--no-sandbox',
        '--disable-gpu',
        '--password-store=basic',
        '--user-data-dir=' + userData,
        '--ignore-certificate-errors-spki-list=' + fs.readFileSync(dir + '/spki', 'utf8').trim(),
        dest,
      ],
      timeout: 18000,
    });
  app = await launch(userData);
  page = await app.firstWindow({ timeout: 8000 });
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => console.log(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 160));
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  async function login() {
    await page.waitForURL('https://127.0.0.1:55640/login');
    assert.equal(page.url(), 'https://127.0.0.1:55640/login');
    await page.locator('input[name=email]').first().fill('desktop@hotel.invalid');
    await page.locator('input[name=password]').first().fill('Fixture-Only-27!');
    await page.locator('form button[type=submit]').first().click();
  }
  await login();
  await page.getByText(/requires approval in QR Admin/).waitFor();
  const device = await db.staffDevice.findFirstOrThrow({
    where: { platform: 'windows' },
    orderBy: { seenAt: 'desc' },
  });
  const target = '/superadmin/mobile/' + role.propertyId;
  const policy = {
    outletId: role.outletId,
    name: 'QA till',
    start: '/assisted-orders',
    cash: true,
    printer: width === 80 ? '' : 'Test roll',
  };
  await owner(target + '/terminals/' + device.id, policy, false, 403);
  await owner(target + '/terminals/' + device.id, policy, true, 201);
  console.log('PASS QR Admin API approval and step-up requirement');
  if (width === 80) {
    // Exercise both halves against the fixture API, substituting only Windows URL dispatch.
    await app.evaluate(({ shell }) => {
      shell.openExternal = async (url) => {
        globalThis.testUrl = url;
      };
    });
    await page.locator('a.staff-auth-sso').first().click();
    await page.getByText('Finish sign-in in your browser').waitFor();
    const browser = new URL(await app.evaluate(() => globalThis.testUrl));
    assert.equal(browser.origin, 'https://127.0.0.1:55640');
    const fragment = new URLSearchParams(browser.hash.slice(1));
    const base = 'http://127.0.0.1:55639/api/v1/auth/';
    const headers = { 'content-type': 'application/json' };
    const response = await fetch(base + 'login', {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'desktop@hotel.invalid', password: 'Fixture-Only-27!' }),
    });
    assert.equal(response.status, 200);
    const cookie = response.headers
      .getSetCookie()
      .find((c) => c.startsWith('hqr_staff_refresh='))
      .split(';')[0];
    const { accessToken } = await response.json();
    const transfer = await fetch(base + 'native/transfer', {
      method: 'POST',
      headers: { ...headers, cookie, authorization: 'Bearer ' + accessToken },
      body: JSON.stringify({ challenge: fragment.get('native_challenge') }),
    });
    assert.equal(transfer.status, 201);
    const { code } = await transfer.json();
    const callback =
      'hotelqr-native://signin?state=' + fragment.get('native_state') + '&code=' + code;
    await app.evaluate(({ app }, url) => {
      app.emit('second-instance', {}, ['--', url]);
    }, callback);
    await page.locator('.pos-ticket').waitFor();
    console.log('PASS browser sign-in transfer and Windows terminal approval');
  } else {
    await login();
    await page.locator('.pos-ticket').waitFor();
  }
  await page.setViewportSize({ width: 1024, height: 697 });
  await page.getByLabel('Destination', { exact: true }).selectOption({ label: 'Table 04' });
  await button('Add Smoky jollof rice').click();
  await page.keyboard.press('F8');
  await button('Place order').click();
  await button('Start another order').waitFor();
  console.log('PASS approved terminal order');
  const orders = await db.order.findMany({ where: { outletId: role.outletId } });
  assert(orders.length);
  await page.screenshot({ path: dir + '/confirmed.png' });
  const xp80 = width === 80;
  await app.evaluate(({ app, dialog, BrowserWindow }, queue) => {
    globalThis.calls = [];
    globalThis.dialogs = [];
    BrowserWindow.getAllWindows()[0].webContents.getPrintersAsync = async () => [
      { name: 'Microsoft Print to PDF', isDefault: true },
      { name: globalThis.missing ? queue + ' (Copy 1)' : queue },
    ];
    dialog.showMessageBox = async (_win, opts) => {
      globalThis.dialogs.push(opts.message);
      return { response: opts.buttons[0] === 'Cancel' ? 1 : 0 };
    };
    app.on('web-contents-created', (_e, w) => {
      w.print = async (options, done) => {
        globalThis.calls.push(options);
        globalThis.receiptPaper = options.pageSize;
        const sheet = await w.printToPDF({
          pageSize:
            queue === 'Test roll'
              ? 'Letter'
              : { width: options.pageSize.width / 25400, height: options.pageSize.height / 25400 },
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
          printBackground: true,
        });
        globalThis.testSheet = sheet.toString('base64');
        done(true);
      };
    });
  }, policy.printer || 'Xprinter XP-80');
  if (xp80) {
    await app.evaluate(() => {
      globalThis.missing = true;
    });
    await button('Print bill or receipt').click();
    await page.getByText(/Receipt printer unavailable/).waitFor();
    assert.equal(await app.evaluate(() => globalThis.calls.length + globalThis.dialogs.length), 0);
    await app.evaluate(() => {
      globalThis.missing = false;
    });
    console.log('PASS missing printer, no dialog or fallback');
  }
  await button('Print bill or receipt').click();
  await page.getByText('Submitted to Windows.', { exact: false }).waitFor();
  const dimensions = await app.evaluate(() => globalThis.receiptPaper);
  assert(Math.abs(dimensions.width - width * 1000) < 500);
  const { PDFDocument } = require('../api/node_modules/pdf-lib');
  const simulatedSheet = Buffer.from(await app.evaluate(() => globalThis.testSheet), 'base64');
  assert.equal((await PDFDocument.load(simulatedSheet)).getPageCount(), 1);
  fs.writeFileSync(dir + '/letter-' + width + '.pdf', simulatedSheet);
  console.log('PASS one sheet on simulated spooler');
  await button('Print bill or receipt').click();
  await page.getByText('Submitted to Windows as a reprint.', { exact: false }).waitFor();
  assert(
    await page.evaluate(
      async (operator) =>
        (await window.hotelPOS.jobs(operator)).some(
          (job) => job.reason === 'Paper or printer fault' && job.state === 'submitted',
        ),
      role.userId,
    ),
  );
  console.log('PASS reprint with reason');
  console.log('PASS print to simulated spooler', dimensions);
  await button('Collect cash').click();
  const till = page.locator('[aria-label="Cashier till"]');
  await till.waitFor();
  await page.waitForTimeout(500);
  if (await till.getByLabel('Till name').count()) {
    await till.getByLabel('Till name').fill('Test register');
    await till.getByLabel('Opening float', { exact: false }).fill('0');
    await button('Open till').click();
  }
  const bill = await db.order.findFirstOrThrow({
    where: { outletId: role.outletId },
    orderBy: { placedAt: 'desc' },
  });
  await till.locator('select').first().selectOption(bill.id);
  await till.getByLabel('Cash received', { exact: false }).fill('15000');
  await page.waitForTimeout(100);
  assert(
    await page.evaluate(
      () =>
        document.documentElement.scrollHeight <= innerHeight &&
        document.querySelector('.cashier-reprint button').getBoundingClientRect().bottom <=
          innerHeight,
    ),
  );
  await page.screenshot({ path: dir + '/cashier-' + width + '.png' });
  interruptCash = true;
  const partial = Math.floor(bill.totalMinor / 2);
  await till.getByLabel('Apply to bill', { exact: false }).fill((partial / 100).toFixed(2));
  await button('Record collection').click();
  await button('Check collection').click();
  await page.getByText(/Collected .*Change due/).waitFor();
  assert.equal(await db.cashCollection.count({ where: { orderId: bill.id } }), 1);
  console.log('PASS lost collection response recovered once');
  await till.locator('select').first().selectOption(bill.id);
  await page.getByLabel('Apply to bill', { exact: false }).waitFor();
  assert.equal(
    await till.getByLabel('Apply to bill', { exact: false }).inputValue(),
    ((bill.totalMinor - partial) / 100).toFixed(2),
  );
  await till.getByLabel('Cash received', { exact: false }).fill('15000');
  await button('Record collection').click();
  await page.getByText(/Collected .*Change due/).waitFor();
  console.log('PASS collection');
  const captured = await app.evaluate(() => ({
    calls: globalThis.calls,
    dialogs: globalThis.dialogs,
    sheet: globalThis.testSheet,
  }));
  assert.equal(captured.calls.length, xp80 ? 4 : 2);
  assert.equal(captured.dialogs.length, 1);
  assert(
    captured.calls.every(
      (opts) => opts.silent && opts.deviceName === (policy.printer || 'Xprinter XP-80'),
    ),
  );
  if (xp80) {
    const bytes = Buffer.from(captured.sheet, 'base64');
    fs.writeFileSync(dir + '/paid-xp80.pdf', bytes);
    const saved = await PDFDocument.load(bytes);
    assert.equal(saved.getPageCount(), 1);
    assert(Math.abs((saved.getPage(0).getWidth() * 25.4) / 72 - width) < 0.4);
    console.log('PASS two automatic cash receipts, only explicit reprint prompted');
  }
  await till.locator('summary').click();
  await till
    .getByLabel('Counted drawer cash', { exact: false })
    .fill((bill.totalMinor / 100).toFixed(2));
  await button('Submit count and close').click();
  await page.getByText(/Till closed. Variance .*0.00/).waitFor();
  const shift = await db.tillShift.findFirstOrThrow({
    where: { collections: { some: { orderId: bill.id } } },
    include: { collections: true },
  });
  assert.equal(shift.collections.length, 2);
  assert(shift.closedAt);
  assert.equal(shift.expectedMinor, bill.totalMinor);
  assert.equal(shift.countedMinor, bill.totalMinor);
  console.log('PASS cashier shift reconciled after partial payments');
  if (width === 80) {
    for (const method of ['manual_pos', 'manual_transfer']) {
      await page.locator('.pos-shortcuts a').filter({ hasText: 'Order' }).first().click();
      if (await button('Start another order').count()) await button('Start another order').click();
      await page.getByLabel('Destination', { exact: true }).selectOption({ label: 'Table 04' });
      await button('Add Smoky jollof rice').click();
      await page.getByLabel('Payment method', { exact: false }).first().selectOption(method);
      await page.keyboard.press('F8');
      await button('Place order').click();
      await button(method === 'manual_pos' ? 'Record POS payment' : 'Record bank transfer').click();
      const sale = await db.order.findFirstOrThrow({
        where: { outletId: role.outletId, paymentMethod: method },
        orderBy: { placedAt: 'desc' },
      });
      const manual = page.locator('.cashier-manual');
      assert.equal(await manual.getByLabel('Find an order by number').inputValue(), sale.number);
      const row = manual.locator('li').filter({ hasText: sale.number });
      await row.getByRole('button', { name: 'Print bill', exact: true }).click();
      await row.getByText(/Submitted to Windows/).waitFor();
      assert(await row.evaluate((li) => {
        const amount = li.querySelector('.cashier-balance');
        const text = document.createRange();
        text.selectNodeContents(amount);
        return new Set([...text.getClientRects()].map((rect) => rect.y)).size === 1 &&
          amount.getBoundingClientRect().right <= li.querySelector('button').getBoundingClientRect().left &&
          li.querySelector('[role=status]').getBoundingClientRect().top >= amount.getBoundingClientRect().bottom;
      }), 'Print feedback must leave the entire amount visible on one line');
      await row.getByRole('button', { name: 'Review payment' }).click();
      const amount = manual.getByLabel('Amount received', { exact: false });
      await amount.fill('0.01');
      await manual
        .getByLabel(/transaction reference/)
        .fill('QA' + sale.id.replaceAll('-', '').slice(0, 12));
      await button('Confirm verified payment').click();
      await manual.getByText(/must match/).waitFor();
      await amount.fill((sale.totalMinor / 100).toFixed(2));
      await button('Confirm verified payment').click();
      await manual.getByText(/Payment confirmed for .*Submitted to Windows/).waitFor();
      assert.equal(
        await app.evaluate(() => globalThis.calls.length),
        method === 'manual_pos' ? 6 : 8,
      );
      assert.equal(await app.evaluate(() => globalThis.dialogs.length), 1);
      console.log('PASS automatic receipt', method);
      assert.equal(
        await db.payment.count({
          where: { orderId: sale.id, method, status: 'captured', amountMinor: sale.totalMinor },
        }),
        1,
      );
      console.log('PASS manual confirmation and mismatch guard', method);
    }
  }
  if (width === 80) {
    const { hashPassword } = await import('../api/dist/auth/password.js');
    const email = 'waiter-' + randomUUID() + '@example.invalid';
    const password = 'Test-' + randomUUID() + '!';
    const { propertyId, outletId } = role;
    await db.user.create({
      data: {
        email,
        name: 'Second operator',
        propertyId,
        passwordHash: await hashPassword(password),
        roleAssignments: { create: { propertyId, outletId, role: 'waiter', scope: 'outlet' } },
      },
    });
    secondApp = await launch(fs.mkdtempSync(path.join(dir, 'profile-')));
    const other = await secondApp.firstWindow();
    other.setDefaultTimeout(12000);
    await other.locator('input[name=email]').first().fill(email);
    assert.equal(await other.evaluate(() => sessionStorage.getItem('hotelqr.staff.access')), null);
    await other.locator('input[name=password]').first().fill(password);
    await other.locator('form button[type=submit]').first().click();
    await other.locator('.pos-ticket').waitFor();
    assert.equal(await other.locator('.pos-shortcuts [href*=cashier]').count(), 0);
    assert.equal(await other.evaluate(() => window.hotelPOS.read('settings.outlet')), outletId);
    await assert.rejects(other.evaluate((id) => window.hotelPOS.jobs(id), role.userId));
    const sameDevice = await db.staffDevice.findUniqueOrThrow({ where: { id: device.id } });
    assert.equal(sameDevice.status, 'approved');
    assert.equal(sameDevice.lastUser, 'Second operator');
    console.log('PASS second profile, separate waiter login and history, same approved device');
  }
  // The UI can redirect both profiles immediately after a block. Check the original
  // sessions against the disposable API independently of page navigation.
  const profiles = secondApp ? [page, await secondApp.firstWindow()] : [page];
  const sessions = await Promise.all(
    profiles.map(async (profile) => {
      const token = await profile.evaluate(() => sessionStorage.getItem('hotelqr.staff.access'));
      const device = (await profile.context().cookies('https://127.0.0.1:55640')).find(
        (c) => c.name === '__Host-hqr_staff_device',
      );
      assert(token && device);
      return { authorization: 'Bearer ' + token, cookie: device.name + '=' + device.value };
    }),
  );
  const checkSession = async (headers) =>
    (await fetch('http://127.0.0.1:55639/api/v1/staff/outlets', { headers, redirect: 'error' }))
      .status;
  for (const headers of sessions) assert.equal(await checkSession(headers), 200);
  await owner(target + '/devices', { id: device.id, status: 'blocked' }, true, 201);
  for (const headers of sessions) assert.equal(await checkSession(headers), 401);
  if (secondApp) console.log('PASS shared terminal block ends both sessions');
  console.log('PASS revoked terminal');
})()
  .catch(async (e) => {
    console.error(e);
    if (page) {
      console.log((await page.locator('body').innerText()).slice(-450));
      await page.screenshot({ path: dir + '/qa-error.png' }).catch(() => {});
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await secondApp?.close().catch(() => {});
    if (app) {
      await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
      await app.close().catch(() => {});
    }
    proxy?.close();
    await db.$disconnect();
  });

const { createHmac, randomUUID } = require('node:crypto');
async function qaOwner(propertyId) {
  const property = await db.property.findFirstOrThrow({
    where: { id: propertyId, groupId: 'performance-fixture' },
  });
  const { hashPassword } = await import('../api/dist/auth/password.js');
  const login = {
    email: 'pos-owner-' + randomUUID() + '@example.invalid',
    password: 'Test-' + randomUUID() + '!',
  };
  await db.user.create({
    data: {
      email: login.email,
      name: 'QA owner',
      propertyId: property.id,
      passwordHash: await hashPassword(login.password),
      roleAssignments: { create: { propertyId, role: 'group_admin', scope: 'hotel' } },
    },
  });
  const headers = { 'content-type': 'application/json' };
  async function post(route, body, expected, extra = {}) {
    const res = await fetch('http://127.0.0.1:55639/api/v1' + route, {
      method: 'POST',
      redirect: 'error',
      headers: { ...headers, ...extra },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, expected, route + ' returned ' + res.status);
    return res.json();
  }
  const { secret } = await post('/auth/mfa/enroll', login, 200);
  const { accessToken } = await post(
    '/auth/mfa/confirm',
    { ...login, code: currentTotp(secret) },
    200,
  );
  headers.authorization = 'Bearer ' + accessToken;
  return async (route, body, withMfa, expected) => {
    const extra = {};
    if (withMfa)
      extra['x-step-up-token'] = (
        await post('/auth/mfa/step-up', { code: currentTotp(secret) }, 200)
      ).stepUpToken;
    return post(route, body, expected, extra);
  };
}
function currentTotp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of secret) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const bytes = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) {
    bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  }
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
