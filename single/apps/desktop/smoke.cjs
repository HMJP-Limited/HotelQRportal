const { _electron } = require('@playwright/test');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const dir = process.env.POS_TEST_DIR || '/tmp/hqrdesktop';
const userData = fs.mkdtempSync(path.join(dir, 'profile-'));
let app, page;
(async () => {
  app = await _electron.launch({
    env: { ...process.env, HQR_TEST_PROFILE: userData },
    executablePath: dir + '/linux/electron',
    args: [
      '--no-sandbox',
      '--disable-gpu',
      process.env.HQR_LEGACY === '1'
        ? '--password-store=gnome-libsecret'
        : '--password-store=basic',
      '--user-data-dir=' + userData,
      process.env.ASAR || dir + '/app',
    ],
    timeout: 18000,
  });
  app.process().stderr.on('data', (s) => {
    if (/Error|error|warn/i.test(s)) console.log(String(s).slice(0, 250));
  });
  page = await app.firstWindow({ timeout: 8000 });
  page.setDefaultTimeout(4500);
  page.on('pageerror', (e) => console.log(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 160));
  });
  await page.locator('input[name=email]').first().waitFor({ timeout: 15000 });
  assert.equal(await page.evaluate(() => window.hotelPOS.practice), false);
  assert.equal(new URL(page.url()).pathname, '/login');
  assert.equal(await page.locator('.pos-practice').count(), 0);
  const version =
    require('./package.json').version + (process.env.HQR_LEGACY === '1' ? '-legacy' : '');
  await page.setViewportSize({ width: 1024, height: 768 });
  assert.equal(await page.evaluate(() => window.hotelPOS.version), version);
  assert((await page.locator('.hq-kicker').first().textContent()).includes('v' + version));
  assert(
    (
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())
    ).endsWith('v' + version),
  );
  console.log('PASS default launch requires staff sign-in and shows the packaged version');
  console.log(
    page.url(),
    (await page.locator('body').innerText()).slice(0, 300),
    await page.evaluate(() => window.hotelPOS?.version),
  );
  await page.screenshot({ path: dir + '/login.png' });
  const guide = page.getByRole('dialog', { name: 'Staff guide' });
  const guideSearch = guide.getByLabel('Search instructions');
  await page.getByRole('button', { name: 'Guide', exact: true }).click();
  await guide.getByText('Use your own account').waitFor();
  assert.equal(await guide.locator('nav button').count(), 2);
  await guide.getByText('Next topic').click();
  await guide.getByText('Confirm the computer').waitFor();
  await guide.getByRole('button', { name: 'Done' }).click();
  await guide.waitFor({ state: 'hidden' });
  console.log('PASS sign-in help and terminal approval before login');
  const propertyId = '11111111-1111-4111-8111-111111111111',
    outletId = '22222222-2222-4222-8222-222222222222';
  const user = {
    id: 'fixture',
    name: 'Ada Okafor',
    roles: ['waiter', 'cashier'].map((role) => ({ role, propertyId, outletId })),
    email: 'tester@example.invalid',
  };
  const testOutlet = process.env.POS_TEST_BAR || 'Restaurant';
  const outlet = {
    id: outletId,
    propertyId,
    name: testOutlet,
    nameI18n: { en: testOutlet },
    open: true,
    isAcceptingOrders: true,
  };
  const menu = {
    pricingRevision: 7,
    roomPricing: { vatRate: '0.075', serviceChargeRate: 0, fixedChargeMinor: 50000 },
    pricing: { vatRate: '0.075', serviceChargeRate: '0.10' },
    tables: [{ id: '4', label: '04' }],
    rooms: [{ id: '6', number: '06', roomChargeAvailable: true }],
    checkoutMethods: ['cash_on_delivery', 'manual_transfer', 'manual_pos'],
    currency: 'NGN',
    paused: false,
    items: [],
  };
  for (const file of ['blue', 'red']) {
    const rows = fs
      .readFileSync('../../config/hotel/' + file + '-menu.csv', 'utf8')
      .trim()
      .split('\n')
      .slice(1);
    for (const row of rows) {
      const [sku, , name, category, , , price] = row.split(',');
      if (!/^TDH-(RED|BLUE)-\d+$/.test(sku) || !Number(price)) continue;
      menu.items.push({
        id: sku,
        sku,
        name,
        priceMinor: price,
        category: { id: category, name: category },
        imageUrl: 'https://order.ternopildew.com/api/v1/catalog/images/' + sku + '.webp',
        allergenTags: [],
        modifierGroups: [],
      });
    }
  }
  // Mix the till's tall bottles, cans and food photos on the first page.
  for (const [index, sku] of ['062', '046', '086', '035', '068'].entries()) {
    const row = menu.items.findIndex((i) => i.sku === 'TDH-RED-' + sku);
    assert(row >= 0);
    menu.items.splice(7 + index, 0, ...menu.items.splice(row, 1));
  }
  menu.items[1].modifierGroups = [
    {
      id: 'portion',
      name: 'Portion',
      type: 'single',
      min: 1,
      max: 1,
      options: [{ id: 'one', name: 'Regular', priceDeltaMinor: '0', allergenTags: [] }],
    },
  ];

  const photos = {};
  for (const product of menu.items) {
    const bytes = fs.readFileSync('../../config/hotel/product-images/' + product.sku + '.webp');
    const hash = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
    const route = '/api/v1/catalog/images/' + outletId + '/' + hash + '.webp';
    photos[route] = product.sku + '.webp';
    product.imageUrl = 'https://order.ternopildew.com' + route;
  }
  const ep = '/api/v1/staff/assisted-orders';
  let fail = true;
  await page.routeWebSocket('**/socket.io/**', (ws) => ws.close());
  await app.evaluate(
    ({ session }, { menu, ep, user, outlet, outletId, photos, images }) => {
      const ses = session.defaultSession;
      globalThis.orders = [];
      globalThis.frames = [];
      const now = new Date().toISOString();
      globalThis.arrivals = [
        {
          id: 'initial',
          number: 'QR-1001',
          outletId,
          placedAt: now,
          arrivedAt: now,
          table: null,
          room: '06',
          seen: false,
          items: [{ quantity: 1, name: 'Chicken in Sauce' }],
        },
      ];
      let fail = true;
      ses.fetch = async (req) => {
        const p = new URL(req.url ?? req).pathname;
        if (p === '/api/v1/auth/profiles') {
          if (!globalThis.retryProfile) return Response.json([]);
          if (globalThis.retryProfile++ === 1) return new Response(null, { status: 503 });
          return Response.json([{ id: 'test-profile', name: 'Test operator' }]);
        }
        if (p === '/api/v1/auth/logout') {
          globalThis.logoutRequests = (globalThis.logoutRequests ?? 0) + 1;
          await new Promise((resolve) => setTimeout(resolve, 700));
          return Response.json({ revoked: true });
        }
        if (p === '/socket.io/') {
          if (req.method === 'POST') {
            if ((await req.text()).startsWith('40/realtime,')) {
              globalThis.frames.push('40/realtime,{"sid":"test"}');
              globalThis.joined = true;
            }
            return new Response('ok');
          }
          if (!new URL(req.url).searchParams.has('sid'))
            return new Response(
              '0' +
                JSON.stringify({
                  sid: 'test',
                  upgrades: [],
                  pingInterval: 60000,
                  pingTimeout: 60000,
                }),
            );
          if (!globalThis.frames.length) await new Promise((r) => setTimeout(r, 150));
          return new Response(globalThis.frames.shift() ?? '6');
        }
        const ok = (json) => Response.json(json);
        if (photos[p] && globalThis.photosOffline) throw Error('Offline photo request');
        if (photos[p])
          return new Response(
            (
              process.getBuiltinModule?.('node:fs') ?? process.mainModule.require('fs')
            ).readFileSync(images + '/' + photos[p]),
            { headers: { 'content-type': 'image/webp' } },
          );
        if (p === ep + '/stats/' + outlet.propertyId) {
          const q = new URL(req.url).searchParams;
          const previous = q.get('anchor') === '2026-12-12';
          const ranges = {
            day: ['2026-12-17', '2026-12-17'],
            week: previous ? ['2026-12-06', '2026-12-12'] : ['2026-12-13', '2026-12-19'],
            month: ['2026-12-01', '2026-12-31'],
            year: ['2026-01-01', '2026-12-31'],
          };
          const [from, to] = ranges[q.get('period')];
          return ok({
            from,
            to,
            next: previous ? '2026-12-13' : null,
            previous: '2026-12-12',
            timeZone: 'Africa/Lagos',
            kind: 'orders',
            total: previous ? 10 : 17,
            paid: previous ? 9 : 14,
            pending: previous ? 0 : 2,
            partial: previous ? 0 : 1,
            noCharge: 0,
            fulfilled: previous ? 9 : 14,
            cancelled: 1,
            values: [
              {
                currency: 'NGN',
                minor: previous ? 11150000 : 18150000,
                sales: previous ? 11150000 : 20250000,
                outstanding: previous ? 0 : 1800000,
              },
            ],
          });
        }
        if (p === ep + '/history/' + outlet.propertyId) {
          const params = new URL(req.url).searchParams;
          const day = params.get('day');
          globalThis.historyFilter = Object.fromEntries(params);
          const older = day === 'all' || day === '2026-12-15';
          const rows = ['04', '12', '06', '02', '08', '16', '11'].map((table, i) => ({
            id: 'mine-' + i,
            number: 'RST-20261216-00' + (18 - i),
            outletId,
            table: i === 2 ? null : table,
            room: i === 2 ? table : null,
            status: i === 0 ? 'preparing' : i === 1 ? 'ready' : i === 4 ? 'cancelled' : 'completed',
            placedAt: new Date(Date.parse('2026-12-16T13:40:00Z') - i * 2160000).toISOString(),
            paymentMethod:
              i === 1 ? 'cash_on_delivery' : i === 2 ? 'manual_transfer' : 'manual_pos',
            dueMinor: i < 3 ? 1210000 + i * 55000 : 0,
            currency: 'NGN',
            subtotalMinor: 1100000 + i * 50000,
            serviceChargeMinor: 110000 + i * 5000,
            taxMinor: 76744,
            tipMinor: 0,
            totalMinor: 1210000 + i * 55000,
            items: [
              { quantity: 2, name: 'Jollof Rice', status: 'pending', linePriceMinor: 1000000 },
              {
                quantity: 1,
                name: 'Malta Guinness',
                status: 'pending',
                linePriceMinor: 100000 + i * 50000,
              },
            ],
          }));
          if (older)
            rows.push({
              ...rows[6],
              id: 'older',
              number: 'RST-20261215-0001',
              placedAt: '2026-12-15T10:20:00Z',
            });
          const orders = rows.filter(
            (o) =>
              (day !== '2026-12-15' || o.id === 'older') &&
              (!params.get('q') || o.number.includes(params.get('q'))) &&
              (!params.get('status') || o.status === params.get('status')),
          );
          globalThis.myOrders = orders;
          return ok({
            orders,
            total: orders.length,
            today: '2026-12-16',
            pageSize: 20,
            outlets: [outlet],
            timeZone: 'Africa/Lagos',
          });
        }
        if (p.startsWith(ep + '/outlets/' + outletId + '/print/')) {
          const id = p.split('/').pop();
          const ticket = [...globalThis.arrivals, ...(globalThis.myOrders ?? [])].find(
            (t) => t.id === id,
          );
          if (!ticket) return new Response(null, { status: 404 });
          globalThis.printRequests.push(id);
          return new Response(Buffer.from(globalThis.printPdf, 'base64'), {
            headers: {
              'content-type': 'application/pdf',
              'content-disposition': 'inline; filename="bill-' + ticket.number + '-80mm.pdf"',
            },
          });
        }
        if (p === '/api/v1/staff/mobile/activity/' + outletId) return ok({ zone: 'Africa/Lagos' });
        if (p.startsWith('/api/v1/staff/owner-orders/'))
          return ok({
            entries: [],
            people: [],
            methods: [],
            today: '2026-12-21',
            zone: 'Africa/Lagos',
          });
        const feed = '/api/v1/staff/mobile/inbox/incoming/' + outlet.propertyId;
        if (p === feed) return ok(globalThis.arrivals);
        if (p.startsWith(feed + '/') && p.endsWith('/seen') && req.method === 'POST') {
          globalThis.arrivals.find((t) => t.id === p.split('/').at(-2)).seen = true;
          return ok({ seen: true });
        }
        if (p === '/api/v1/auth/login') return ok({ user, accessToken: 'fake-test-token' });
        if (p.endsWith('/sso/status')) {
          if (globalThis.noLink) return new Response('Service unavailable', { status: 503 });
          return ok({
            hotelName: 'Ternopil Dew Hotel & Suite',
            theme: 'hospitality_sand',
            enabled: false,
            issuer: null,
            passkeyEnabled: true,
            badgeEnabled: true,
          });
        }
        if (p.endsWith('/my-shifts'))
          return ok({ today: '2026-12-21', zone: 'Africa/Lagos', outlets: [] });
        if (p.endsWith('/appearance')) return ok({ theme: 'heritage_desk' });
        if (p.endsWith('/outlets')) return ok([outlet]);
        if (p === ep + '/outlets/' + outletId) {
          if (globalThis.incomplete) return ok({ ...menu, pricing: undefined });
          return ok(menu);
        }
        if (p === ep + '/review')
          return ok({
            itemsSubtotal: '1700000',
            ofWhichVat: '118605',
            serviceCharge: '158140',
            total: '1858140',
            currency: 'NGN',
          });
        if (p === ep) {
          globalThis.orders.push(await req.json());
          if (fail) {
            fail = false;
            return Response.error();
          }
          return ok({
            number: 'DEMO-1',
            totalMinor: 1858140,
            currency: 'NGN',
            paymentMethod: 'manual_pos',
            id: 'test',
            status: 'placed',
          });
        }
        if (p.endsWith('/checks/check1/print.pdf'))
          return new Response(Buffer.from(globalThis.printPdf, 'base64'), {
            headers: {
              'content-type': 'application/pdf',
              'content-disposition': 'inline; filename="check-TEST-101-80mm.pdf"',
            },
          });
        if (p.endsWith('/pos-updates/request'))
          return ok({ ...globalThis.testRelease, requested: true });
        if (p.endsWith('/pos-updates/available'))
          return ok(globalThis.testRelease ?? { state: 'current' });
        if (p.endsWith('/checks'))
          return ok([
            {
              id: 'check1',
              tableId: '4',
              rounds: [
                {
                  id: 'one',
                  number: 'TEST-101',
                  status: 'placed',
                  paymentMethod: 'manual_pos',
                  totalMinor: 250000,
                  dueMinor: 250000,
                  lines: [],
                },
              ],
            },
          ]);
        const number = new URL(req.url).searchParams.get('number');
        const selected = globalThis.myOrders?.find((o) => o.number === number);
        const bill = selected
          ? {
              ...selected,
              method: selected.paymentMethod,
              destination: selected.room ? 'Room ' + selected.room : 'Table ' + selected.table,
            }
          : {
              id: 'demo',
              number,
              method: 'manual_pos',
              dueMinor: 150000,
              currency: 'NGN',
              destination: 'Table 04',
            };
        if (p.endsWith('/manual-payments/demo/confirm')) {
          (globalThis.manualConfirmations ??= []).push(await req.json());
          return ok({ paymentId: 'payment-demo' });
        }
        if (p.endsWith('/manual-payments/method'))
          return ok({
            ...bill,
            revision: 1,
            enabled: ['manual_pos', 'manual_transfer', 'cash_on_delivery'],
          });
        if (p.endsWith('/manual-payments') && number) return ok([bill]);
        if (p.endsWith('/till'))
          return ok({
            currency: 'NGN',
            day: { id: 'day', collectionMode: 'till' },
            shift: { id: 'shift', registerName: 'Main register' },
            orders: selected
              ? [bill]
              : [
                  {
                    id: 'one',
                    number: 'TEST-101',
                    status: 'placed',
                    dueMinor: 250000,
                    refundMinor: 0,
                  },
                ],
            nextCursor: null,
          });
        if (p.includes('/staff/mobile/inbox/')) {
          const body = await req.json();
          globalThis.ack = body;
          return ok({ read: body.read });
        }
        if (p.endsWith('/manual-payments'))
          return ok(
            Array.from({ length: 12 }, (_, i) => ({
              id: '11111111-1111-4111-8111-' + String(i).padStart(12, '0'),
              number: 'AF72-20261216-0' + (500 + i),
              currency: 'NGN',
              dueMinor: 150000,
              method: 'manual_pos',
            })),
          );
        if (p.endsWith('terminal'))
          return ok({
            name: 'Till 1',
            printer: '',
            cash: false,
            start: '/assisted-orders',
            outletId,
          });
        return ok([]);
      };
    },
    {
      menu,
      ep,
      user,
      outlet,
      outletId,
      photos,
      images: path.resolve('../../config/hotel/product-images'),
    },
  );
  await page.waitForFunction(() =>
    localStorage.getItem('hotelqr.pos.public-brand.v1')?.includes('data:image/png;base64,'),
  );
  await app.evaluate(() => {
    globalThis.noLink = true;
  });
  await page.reload();
  await page.getByText('Can’t reach the hotel server', { exact: true }).waitFor();
  assert.equal(await page.locator('input[name=email]').count(), 0);
  assert(
    await page
      .locator('.pos-link-page img')
      .evaluate((img) => img.src.startsWith('data:image/png') && img.naturalWidth > 0),
  );
  await page.screenshot({ path: dir + '/service-unavailable.png' });
  await page.evaluate(() => localStorage.removeItem('hotelqr.pos.public-brand.v1'));
  await page.reload();
  await page.getByText('Can’t reach the hotel server', { exact: true }).waitFor();
  const link = (on) =>
    page.evaluate((value) => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value });
      window.dispatchEvent(new Event(value ? 'online' : 'offline'));
    }, on);
  await link(false);
  await page.getByText('No internet connection', { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('.pos-link-page img')?.naturalWidth > 0);
  assert(!(await page.locator('.pos-link-page img').getAttribute('src')).startsWith('data:'));
  assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
  await page.screenshot({ path: dir + '/offline.png' });
  await link(true);
  await page.getByText('Can’t reach the hotel server', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'Try again' }).waitFor();
  await page.getByText(/Retries every 5 seconds/).waitFor();
  const automatic = Date.now();
  await app.evaluate(() => {
    globalThis.noLink = false;
  });
  await page.locator('input[name=email]').first().waitFor({ timeout: 7500 });
  assert(Date.now() - automatic >= 4000);
  console.log('PASS automatic sign-in after five-second retry', Date.now() - automatic);
  console.log('PASS offline startup, cached and bundled logos, server failure and retry');
  await page.evaluate(() => {
    const start = AudioBufferSourceNode.prototype.start;
    window.testNotes = 0;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (!this.buffer?.duration) throw Error('Empty sound');
      window.testNotes++;
      return start.apply(this, args);
    };
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.locator('input[name=email]').first().fill(user.email);
  await page.locator('input[name=password]').first().fill('dummy-value');
  await page.locator('form button[type=submit]').first().click();
  await page.locator('.pos-ticket').waitFor();
  assert.equal(await page.locator('.pos-mark .pos-version').textContent(), 'v' + version);
  await page.setViewportSize({ width: 1024, height: 768 });
  const destination = page.getByLabel('Destination', { exact: true });
  await destination.waitFor();
  assert.equal(await destination.inputValue(), process.env.POS_TEST_BAR ? 'pickup' : '');
  await destination.selectOption('table/4');
  if (process.env.POS_TEST_BAR) {
    await button('Add Jollof Rice').click();
    await button('Hold').click();
    assert.equal(await destination.inputValue(), 'pickup');
    await page.getByText('Saved (1)').click();
    await button('Resume').click();
    assert.equal(await destination.inputValue(), 'table/4');
    await destination.selectOption('room/6');
    assert.equal(await destination.inputValue(), 'room/6');
    await destination.selectOption('pickup');
    await page.screenshot({ path: dir + '/pickup-' + testOutlet + '.png' });
    console.log('PASS pickup, hold, table resume and room selection', testOutlet);
    return;
  }
  await button('Add Jollof Rice').click();
  await button('Add Chicken in Sauce').click();
  await button('Increase Jollof Rice').click();
  await button('Favourite Fried Rice').click();
  const paymentChoice = page.getByLabel('Payment method');
  assert.equal(await paymentChoice.inputValue(), 'manual_pos');
  await paymentChoice.selectOption('manual_transfer');
  assert.equal(await paymentChoice.inputValue(), 'manual_transfer');
  await paymentChoice.selectOption('manual_pos');
  console.log('PASS POS default with other methods first and manual override');
  await page.waitForTimeout(500);
  const verifyPhotos = async () => {
    await page.waitForFunction(() => {
      const cards = [...document.querySelectorAll('.pos-product')];
      return (
        cards.length === 12 &&
        cards.every((card) => {
          const img = card.querySelector('img');
          return (
            img?.complete &&
            img.naturalWidth > 0 &&
            getComputedStyle(img).objectFit === 'contain' &&
            img.getBoundingClientRect().height >= 90 &&
            img.getBoundingClientRect().bottom <=
              card.querySelector('.pos-name').getBoundingClientRect().top + 1 &&
            new URL(img.currentSrc).origin === location.origin
          );
        })
      );
    });
  };
  await verifyPhotos();
  await page.screenshot({ path: dir + '/till.png' });
  const sync = page.getByRole('dialog', { name: 'Synchronisation Centre' });
  await page.getByRole('button', { name: 'Synchronisation Centre' }).click();
  await sync.getByText('Your menus and prices are up to date.').waitFor({ timeout: 18000 });
  assert.equal(
    await sync.locator('.sync-stats strong').nth(1).textContent(),
    Object.keys(photos).length + ' / ' + Object.keys(photos).length,
  );
  await sync.getByText('Sync menu & prices').click();
  await sync.getByText('Your menus and prices are up to date.').waitFor({ timeout: 18000 });
  assert(
    await sync.evaluate(
      (d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().bottom <= innerHeight,
    ),
  );
  await page.screenshot({ path: dir + '/sync.png' });
  await sync.getByText('Done').click();
  await app.evaluate(() => {
    globalThis.photosOffline = true;
  });
  const pendingOrder = await page.locator('.pos-ticket').innerText();
  await link(false);
  await page.locator('.pos-link-alert').waitFor();
  await page.locator('.pos-link-alert').click();
  await sync.getByText('Offline', { exact: true }).waitFor();
  await page.screenshot({ path: dir + '/sync-offline.png' });
  await sync.getByText('Done').click();
  await page.getByPlaceholder('Find an item').fill('Fried Rice');
  await page.getByPlaceholder('Find an item').fill('');
  await verifyPhotos();
  await page.screenshot({ path: dir + '/till-offline.png' });
  const offlineTicket = await page.locator('.pos-ticket').innerText();
  assert(offlineTicket.includes('Offline · new orders stay unpaid'));
  assert.equal(
    offlineTicket.replace('Offline · new orders stay unpaid\n', ''),
    pendingOrder.replace('Cash on delivery\n', ''),
  );
  await link(true);
  await page.locator('.pos-link-alert').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.pos-ticket').innerText(), pendingOrder);
  console.log('PASS live offline indicator and in-place reconnection');
  await page.keyboard.press('F1');
  await guide.getByText('Check your station').waitFor();
  await page.screenshot({ path: dir + '/guide.png' });
  const isCashier = user.roles.some((r) => r.role === 'cashier');
  assert.equal(
    await guide.locator('nav button').filter({ hasText: 'Collect cash' }).count(),
    isCashier ? 1 : 0,
  );
  await guideSearch.fill('notfound9988');
  await guide.getByText('Show all topics').click();
  await guideSearch.fill(isCashier ? 'transaction reference' : 'My orders');
  await guide
    .locator('nav button')
    .filter({ hasText: isCashier ? 'Bank transfer' : 'My orders' })
    .click();
  await guide
    .getByText(isCashier ? 'Verify the bank credit' : 'Print or request payment')
    .waitFor();
  await page.screenshot({ path: dir + '/guide-search.png' });
  await guideSearch.fill('');
  for (const [width, height] of [
    [720, 510],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    for (const item of await guide.locator('nav button').all()) {
      await item.click();
      assert(
        await guide.evaluate((el) =>
          [el, ...el.querySelectorAll('article,nav,footer')].every(
            (part) =>
              part.scrollWidth <= part.clientWidth + 1 &&
              part.getBoundingClientRect().bottom <= innerHeight + 1,
          ),
        ),
        'guide layout at ' + width,
      );
    }
  }
  await guide.getByText('Previous').click();
  await page.keyboard.press('Escape');
  await guide.waitFor({ state: 'hidden' });
  await button('Guide').click();
  await button('Close guide').click();
  await page.keyboard.press('F10');
  await page.getByLabel('Find a workspace').fill('instructions');
  await button('Staff guide').click();
  await guide.getByText('Check your station').waitFor();
  await page.keyboard.press('F8');
  await page.keyboard.press('Escape');
  await guide.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.pos-ticket').innerText(), pendingOrder);
  console.log(
    'PASS role-specific instructions, F1, More, search, topic navigation and basket preservation',
  );
  const badge = page.locator('.pos-incoming');
  const notes = () => page.evaluate(() => window.testNotes);
  await badge.filter({ hasText: 'Room 06' }).waitFor();
  assert.equal(await notes(), 0, 'no chime for the backlog');
  await app.evaluate(() => {
    const ticket = globalThis.arrivals[0];
    const now = new Date().toISOString();
    globalThis.arrivals.unshift(
      ...['04', '12'].map((table, i) => ({
        ...ticket,
        id: 'arrival-' + i,
        number: 'QR-' + (1003 - i),
        table,
        room: null,
        placedAt: now,
        arrivedAt: now,
        items: [
          { quantity: i + 1, name: i ? 'Fried Rice' : 'Jollof Rice' },
          { quantity: 1, name: 'Malta Guinness' },
        ],
      })),
    );
  });
  await badge.filter({ hasText: '3 new orders' }).waitFor({ timeout: 12500 });
  assert.match(await badge.innerText(), /Table 04 · Restaurant/);
  assert.equal(await notes(), 1, 'one packaged chime for a batch');
  await page.screenshot({ path: dir + '/notification.png' });
  await page.keyboard.press('F9');
  const inbox = page.getByRole('dialog', { name: 'Incoming guest orders' });
  await inbox.waitFor();
  await page.screenshot({ path: dir + '/incoming.png' });
  const { PDFDocument } = require(
    path.resolve('../../node_modules/.pnpm/pdf-lib@1.17.1/node_modules/pdf-lib'),
  );
  const bill = await PDFDocument.create();
  bill.addPage([226.77, 300]).drawText('Guest bill', { x: 10, y: 270, size: 12 });
  await app.evaluate(
    ({ app, BrowserWindow, dialog }, pdf) => {
      globalThis.printRequests = [];
      globalThis.printPdf = pdf;
      globalThis.printJobs = [];
      globalThis.reprints = 0;
      globalThis.printerAvailable = false;
      for (const win of BrowserWindow.getAllWindows())
        win.webContents.getPrintersAsync = async () =>
          globalThis.printerAvailable ? [{ name: 'Xprinter XP-80' }] : [];
      const mockPrinter = (_, win) => {
        win.webContents.print = (opts, cb) => {
          globalThis.printJobs.push(opts);
          cb(true);
        };
      };
      for (const win of BrowserWindow.getAllWindows()) if (!win.isVisible()) mockPrinter(null, win);
      app.on('browser-window-created', mockPrinter);
      const original = dialog.showMessageBox;
      dialog.showMessageBox = async () => {
        globalThis.reprints++;
        return { response: 0 };
      };
      globalThis.restorePrint = () => {
        app.removeListener('browser-window-created', mockPrinter);
        dialog.showMessageBox = original;
      };
    },
    await bill.saveAsBase64(),
  );
  const quickPrint = button('Print Table 04 order QR-1003');
  await quickPrint.click();
  await inbox.getByRole('alert').filter({ hasText: 'Receipt printer unavailable' }).waitFor();
  await app.evaluate(() => {
    globalThis.printerAvailable = true;
  });
  await quickPrint.click();
  await inbox
    .getByRole('status')
    .filter({ hasText: 'Submitted to Windows' })
    .waitFor({ timeout: 10000 });
  await quickPrint.waitFor({ state: 'hidden' });
  assert.equal(await inbox.locator('article[data-new=true]').count(), 2);
  await button('View seen').click();
  await quickPrint.waitFor();
  assert.deepEqual(await app.evaluate(() => globalThis.printRequests), ['arrival-0', 'arrival-0']);
  const [submitted] = await app.evaluate(() => globalThis.printJobs);
  assert.equal(submitted.deviceName, 'Xprinter XP-80');
  assert.equal(submitted.silent, true);
  assert(Math.abs(submitted.pageSize.width - 80000) < 100);
  await quickPrint.click();
  await inbox.getByText(/Reprint cancelled/).waitFor();
  assert.equal(await app.evaluate(() => globalThis.printJobs.length), 1);
  assert.equal(await app.evaluate(() => globalThis.reprints), 1);
  console.log(
    'PASS incoming order print, missing queue, 80 mm, silent Xprinter, dismissal after spooler success and duplicate protection',
  );
  await button('Refresh incoming orders').click();
  await button('New orders').click();
  const search = inbox.getByRole('searchbox');
  await search.fill('12');
  assert.equal(await inbox.locator('article').count(), 1);
  assert.equal(await notes(), 1, 'refresh must not ring twice');
  await button('Mark Table 12 order QR-1002 seen').click();
  await inbox.getByText('No matching orders').waitFor();
  await button('View seen').click();
  await inbox.getByText('Seen', { exact: true }).first().waitFor();
  await button('Print Table 12 order QR-1002').click();
  await inbox
    .getByRole('status')
    .filter({ hasText: '#QR-1002 · Submitted to Windows' })
    .waitFor({ timeout: 10000 });
  assert.equal(await app.evaluate(() => globalThis.printJobs.length), 2);

  await search.fill('');
  await button('Close incoming orders').click();
  await page.keyboard.press('F9');
  await button('View seen').waitFor();
  assert.equal(await inbox.locator('article').count(), 1);
  await button('Mark Room 06 order QR-1001 seen').click();
  await inbox.getByText('No new guest orders').waitFor();
  await button('Refresh incoming orders').click();
  await badge.filter({ hasText: 'All clear' }).waitFor();
  await page.screenshot({ path: dir + '/cleared.png' });
  await button('View seen').click();
  assert.equal(await inbox.locator('article').count(), 3);
  await page.screenshot({ path: dir + '/seen.png' });
  await button('New orders').click();
  await button('Mute alerts').click();
  await app.evaluate(() => {
    globalThis.arrivals.unshift({
      ...globalThis.arrivals[0],
      id: 'muted',
      seen: false,
      table: '08',
      number: 'QR-1004',
    });
  });
  await app.evaluate(() => {
    if (!globalThis.joined) throw Error('Missing Socket.IO connection');
    globalThis.frames.push('42/realtime,["orders.incoming"]');
  });
  await inbox.getByText('Table 08', { exact: true }).waitFor();
  assert.equal(await notes(), 1);
  await button('Enable sound').click();
  await page.waitForFunction(() => window.testNotes === 2);
  const tone = inbox.getByLabel('Order alert tone');
  assert.equal(await tone.locator('option').count(), 40);
  for (let n = 0; n < 40; n++) {
    await tone.selectOption(String(n));
    await inbox.getByRole('button', { name: 'Test sound', exact: true }).click();
    await page.waitForFunction((count) => window.testNotes === count, n + 3);
  }
  await tone.selectOption('7');
  await inbox.getByLabel('Order alert volume').press('ArrowRight');
  assert.equal(await inbox.getByLabel('Order alert volume').inputValue(), '70');
  await page.screenshot({ path: dir + '/sounds.png' });
  console.log('PASS 40 local alert tones, mute, preview and volume');

  await app.evaluate(() => {
    globalThis.arrivals = [];
  });
  await button('Refresh incoming orders').click();
  await inbox.getByText('No new guest orders').waitFor();
  await button('Close incoming orders').click();
  assert.match(await badge.innerText(), /All clear/);
  console.log(
    'PASS guest arrivals, polling, packaged chime, F9, destination search, seen, mute and clearing',
  );
  const ticketBefore = await page.locator('.pos-ticket').innerText();
  await page.keyboard.press('F7');
  const history = page.getByRole('region', { name: 'My orders' });
  await history.getByText('7 orders').waitFor();
  assert.equal(await app.evaluate(() => globalThis.historyFilter.day), 'today');
  await page.screenshot({ path: dir + '/history.png' });
  for (const [width, height] of [
    [720, 510],
    [800, 600],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(140);
    assert(
      await history.evaluate(
        (el) =>
          el.clientHeight >= el.scrollHeight - 1 &&
          el.clientWidth >= el.scrollWidth - 1 &&
          el.querySelector('.history-detail footer button').getBoundingClientRect().bottom <=
            innerHeight,
      ),
    );
  }
  await history.getByLabel('Order period').selectOption('all');
  await history.getByText('8 orders').waitFor();
  await history.getByLabel('Search my orders').fill('20261215');
  await history.getByText('1 order', { exact: true }).waitFor();
  await history.getByLabel('Filter by status').selectOption('completed');
  await history.getByLabel('Order period').selectOption('day');
  await history.getByLabel('Order date').fill('2026-12-15');
  await history.getByRole('button', { name: 'Print bill or receipt' }).click();
  await history.getByText(/Submitted to Windows/).waitFor({ timeout: 10000 });
  assert.equal(await app.evaluate(() => globalThis.printRequests.at(-1)), 'older');
  assert.equal(await app.evaluate(() => globalThis.printJobs.length), 3);
  await page.screenshot({ path: dir + '/history-print.png' });
  await history.getByLabel('Search my orders').fill('missing');
  await history.getByText('No matching orders').waitFor();
  await history.getByLabel('Close my orders').focus();
  await page.keyboard.press('Escape');
  await history.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.pos-ticket').innerText(), ticketBefore);
  await button('My orders').click();
  await history.getByText('7 orders').waitFor();
  if (user.roles.some((r) => r.role === 'cashier')) {
    assert.equal(await button('Record payment').count(), 1);
    await history.getByText('Table 08 · Restaurant').click();
    assert.equal(await button('Record payment').count(), 0);
  } else {
    assert.equal(await button('Record payment').count(), 0);
    await history.getByText(/Ask the outlet cashier/).waitFor();
  }
  await button('Close my orders').click();

  console.log(
    'PASS personal order history, F7, filters, default today, basket retention and silent printing',
  );
  await page.locator('.pos-shortcuts a[href="/"]').click();
  await button('Weekly').click();
  await page.getByText(/13 Dec 2026.*19 Dec 2026/).waitFor();
  for (const [title, expected] of [
    ['Paid orders', '14'],
    ['Pending payment', '2'],
    ['Total orders', '17'],
    ['Balance due', '₦18,000.00'],
  ]) {
    assert.equal(
      await page
        .locator('.pos-stat-cards article')
        .filter({ hasText: title })
        .locator('strong')
        .textContent(),
      expected,
    );
  }
  await page.screenshot({ path: dir + '/overview.png' });
  await button('Previous period').click();
  await page.getByText(/6 Dec 2026.*12 Dec 2026/).waitFor();
  await button('Next period').click();
  await page.getByText(/13 Dec 2026.*19 Dec 2026/).waitFor();
  await button('Monthly').click();
  await page.getByText(/1 Dec 2026.*31 Dec 2026/).waitFor();
  await button('Yearly').click();
  await page.getByText(/1 Jan 2026.*31 Dec 2026/).waitFor();
  await button('Daily').click();
  await page.locator('.pos-stats-period').filter({ hasText: '17 Dec 2026' }).waitFor();
  console.log('PASS personal dashboard and calendar navigation');
  await page.keyboard.press('F3');
  await page.locator('.pos-ticket').waitFor();
  const screens = [
    [1024, 768, 12],
    [1024, 697, 12],
    [800, 600, 4],
    [820, 615, 6],
    [720, 510, 4],
    [1280, 720, 12],
    [1280, 800, 12],
    [1280, 1024, 16],
    [1366, 768, 15],
    [1440, 900, 15],
    [1600, 900, 15],
    [1920, 1080, 24],
    [1920, 1009, 24],
    [2560, 1440, 30],
    [840, 610, 6],
    [900, 640, 6],
    [1024, 640, 8],
    [1092, 614, 8],
    [1450, 700, 15],
  ];
  for (const [width, height, expected] of screens) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(
      (count) => document.querySelectorAll('.pos-product').length === count,
      expected,
    );
    const result = await page.evaluate(() => {
      const dock = document.querySelector('.pos-shortcuts').getBoundingClientRect();
      const clipped = [
        ...document.querySelectorAll(
          '.category-float,.pos-product,.pos-pages button,.pos-ticket .pos-action,.pos-tools,.pos-filters,.pos-ticket,.pos-shortcuts a,.pos-shortcuts button,.staff-topbar,.pos-mark,.pos-version',
        ),
      ]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return (
            box.right > innerWidth + 1 ||
            box.left < -1 ||
            box.bottom > (el.closest('.pos-shortcuts') ? innerHeight : dock.top) + 1 ||
            el.scrollWidth > el.clientWidth + 1
          );
        })
        .map((el) => el.className || el.tagName);
      return {
        cards: document.querySelectorAll('.pos-product').length,
        clipped,
        scroll: document.documentElement.scrollHeight - innerHeight,
        horizontal: document.documentElement.scrollWidth - innerWidth,
      };
    });
    console.log('screen', width, height, JSON.stringify(result));
    assert.deepEqual(
      result,
      { cards: expected, clipped: [], scroll: 0, horizontal: 0 },
      'Order at ' + width + 'x' + height,
    );
    if ([800, 1024, 1366, 1920, 720].includes(width))
      await page.screenshot({ path: dir + '/order-' + width + 'x' + height + '.png' });
  }
  await page.setViewportSize({ width: 1024, height: 768 });
  await button('POS terminal').click();
  await page.getByText('1024 × 768', { exact: true }).waitFor();
  assert((await page.locator('.terminal-settings').innerText()).includes('LadyLynx POS v' + version));
  await button('Check for updates').click();
  await page.getByText('This terminal is up to date.').waitFor({ timeout: 5000 });
  await page.screenshot({ path: dir + '/updates-1024.png' });
  // The local action requests approval without starting an unassigned update.
  await app.evaluate(({ ipcMain }) => {
    globalThis.testRelease = { state: 'approval', candidate: '1.0.0-rc.30' };
    globalThis.updateCalls = [];
    ipcMain.removeHandler('pos:update');
    ipcMain.handle('pos:update', (_, mode) => {
      globalThis.updateCalls.push(mode);
      return mode === 'inspect' && globalThis.updateCalls.includes('request')
        ? 'staged'
        : 'Waiting for the Windows service';
    });
  });
  await button('Check for updates').click();
  await button('Request update').click();
  await page.getByText('Request sent.', { exact: false }).waitFor();
  assert.deepEqual(await app.evaluate(() => globalThis.updateCalls), []);
  await app.evaluate(() => {
    globalThis.testRelease = { state: 'ready', target: '1.0.0-rc.30' };
  });
  await button('Check for updates').click();
  await button('Start update').waitFor();
  await page.screenshot({ path: dir + '/start-1024.png' });
  await button('Start update').click();
  await page.getByText('Waiting for the Windows service', { exact: true }).waitFor();
  for (let i = 0; i < 10; i++) {
    await page.setViewportSize({ width: 1024, height: i % 2 ? 768 : 767 });
    await page.waitForTimeout(900);
  }
  await button('Close POS and install 1.0.0-rc.30').waitFor({ timeout: 3500 });
  assert.deepEqual(await app.evaluate(() => globalThis.updateCalls), [
    'inspect',
    'request',
    'inspect',
  ]);
  await page.screenshot({ path: dir + '/install-1024.png' });
  await app.evaluate(() => {
    globalThis.testRelease = { state: 'shift', target: '1.0.0-rc.30' };
  });
  await button('Close POS and install 1.0.0-rc.30').click();
  await page.getByText('Close open till shifts before installing.').waitFor();
  assert(!(await app.evaluate(() => globalThis.updateCalls)).includes('install'));
  await app.evaluate(() => {
    globalThis.testRelease = { state: 'ready', target: '1.0.0-rc.24', rollback: true };
  });
  await button('Check for updates').click();
  await button('Close POS and install 1.0.0-rc.24').click();
  await page.waitForTimeout(300);
  assert((await app.evaluate(() => globalThis.updateCalls)).includes('install'));
  await app.evaluate(() => {
    globalThis.testRelease = { state: 'failed', candidate: '1.0.0-rc.30' };
  });
  await button('Check for updates').click();
  await button('Request retry').waitFor();
  console.log('PASS request, download, re-check shift before close, rollback and retry');
  await app.evaluate(() => {
    delete globalThis.testRelease;
  });
  await button('Check for updates').click();
  await page.getByText('This terminal is up to date.').waitFor({ timeout: 5000 });
  console.log('PASS automatic update dialog refresh during repeated parent renders');

  await button('Toggle kiosk mode').click();
  assert(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((win) => win.isVisible())
        .isKiosk(),
    ),
  );
  await button('Toggle full screen · F11').click();
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((win) => win.isVisible())
        .isKiosk(),
    ),
    false,
  );
  await button('Toggle kiosk mode').click();
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((win) => win.isVisible());
    win.focus();
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F11' });
  });
  await page.waitForTimeout(150);
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((win) => win.isVisible())
        .isKiosk(),
    ),
    false,
    'F11 exits kiosk',
  );
  await page.keyboard.press('Escape');
  console.log('PASS terminal dimensions and kiosk entry and exit');
  await button('Text only').click();
  assert.equal(await page.locator('.pos-product img').count(), 0);
  await page.screenshot({ path: dir + '/text-grid.png' });
  await button('Text only').click();
  await button('Next products').click();
  await verifyPhotos();
  console.log('PASS guest catalogue images decode on the staff origin across pages');
  await button('Previous products').click();
  await page.keyboard.press('F2');
  assert.equal(await page.evaluate(() => document.activeElement?.type), 'search');
  await page.keyboard.type('Jollof');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F10');
  await page.getByRole('dialog', { name: 'POS workspaces' }).waitFor();
  await page.screenshot({ path: dir + '/workspaces.png' });
  await page.keyboard.press('Escape');
  console.log('PASS photo and text modes, paging, product search and role launcher');
  const { StaffPortalThemeSchema, staffPortalDesign } =
    await import('../../packages/contracts/dist/index.js');
  for (const id of StaffPortalThemeSchema.options) {
    const { family, navigation, layout } = staffPortalDesign(id);
    const fits = await page.evaluate(
      async (data) => {
        Object.assign(document.documentElement.dataset, data);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const r = document.querySelector('.pos-action').getBoundingClientRect();
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          r.right <= innerWidth &&
          r.bottom <= innerHeight &&
          r.height >= 44
        );
      },
      { staffTheme: id, staffFamily: family, staffNavigation: navigation, staffLayout: layout },
    );
    assert(fits, id + ' must fit the POS screen');
  }
  console.log('PASS till layout for ' + StaffPortalThemeSchema.options.length + ' themes');
  await button('Hold').click();
  await page.getByText('Saved (1)').click();
  await button('Resume').click();
  await button('Add Fried Rice').click();
  await page.getByRole('checkbox').first().check();
  await page.locator('.assisted-editor button').last().click();
  await button('Remove Fried Rice').click();
  await page.getByLabel('Payment method').selectOption('manual_pos');
  await page.keyboard.press('F8');
  await page.getByRole('dialog', { name: 'Review order' }).waitFor();
  await page.screenshot({ path: dir + '/review.png' });
  await button('Place order').click();
  await button('Retry same order').waitFor();
  await button('Retry same order').click();
  await page.getByText('Order DEMO-1 placed').waitFor();
  const orders = await app.evaluate(() => globalThis.orders);
  assert.equal(orders.length, 2);
  assert.deepEqual(orders[0], orders[1]);
  assert.equal(orders[1].destination.id, '4');
  assert.equal(orders[1].items[0].quantity, 2);
  assert.equal(orders[1].payment.method, 'manual_pos');
  console.log('PASS order recovery');
  await button('Record POS payment').click();
  await page.locator('.focused-payment .cashier-manual form').waitFor();
  assert.match(await page.locator('.bill-toolbar').innerText(), /DEMO-1/);
  for (const [location, n, mode] of [
    ['Table 04', 18, 'manual'],
    ['Room 06', 16, 'manual'],
    ['Table 12', 17, 'cash'],
  ]) {
    await button('My orders').click();
    await history.getByText(location + ' · Restaurant').click();
    await button('Record payment').click();
    await page.waitForURL(
      (u) =>
        u.searchParams.get('bill') === 'RST-20261216-00' + n &&
        u.searchParams.get('outletId') === outletId,
    );
    await page
      .locator('.focused-payment ' + (mode === 'cash' ? '.cashier-till' : '.cashier-manual form'))
      .waitFor();
    const title = await page.locator('.bill-toolbar').innerText();
    assert(title.includes(location) && title.includes('RST-20261216-00' + n));
    assert.equal(await page.locator('.cashier-manual li').count(), 0);
    if (mode === 'manual') {
      await page.screenshot({ path: dir + '/payment-' + n + '.png' });
    }
  }
  console.log('PASS POS and bank transfer review, cash lookup, order and outlet preselection');
  await page.setViewportSize({ width: 1024, height: 697 });
  const active = page.locator('.pos-shortcuts a[data-status="active"]');
  for (const name of ['Order', 'Tables', 'Till']) {
    await page.keyboard.press({ Order: 'F3', Tables: 'F4', Till: 'F6' }[name]);
    await page.waitForURL(
      '**/assisted-orders' + { Order: '', Tables: '/table-checks', Till: '/cashier' }[name],
    );
    assert.deepEqual(await active.allTextContents(), [name]);
    if (name === 'Tables') {
      await page.locator('.assisted-outlet-select select').selectOption(outletId);
      await page.locator('.pos-table-grid button').first().click();
      assert.equal(
        await page.getByRole('combobox', { name: 'Table', exact: true }).inputValue(),
        '4',
      );
      await page.screenshot({ path: dir + '/table.png' });
      await button('Print guest check').click();
      await page.getByText(/Submitted to Windows/).waitFor({ timeout: 10000 });
      await app.evaluate(() => globalThis.restorePrint());
      const options = await app.evaluate(() => globalThis.printJobs[3]);
      assert.equal(options.silent, true);
      assert.equal(options.deviceName, 'Xprinter XP-80');
      console.log('PASS combined table bill silent printing');
    }
  }
  await page.locator('.assisted-outlet-select select').selectOption(outletId);
  await page.locator('.cashier-till select').selectOption('one');
  await page.getByText('Record collection').waitFor();
  await page.waitForTimeout(300);
  await button('Exact cash').click();
  const paid = page.getByLabel('Cash received', { exact: false });
  assert.equal(await paid.inputValue(), '2500.00');
  await button('Keypad').click();
  const keypad = page.getByRole('dialog', { name: 'Cash received' });
  for (const digit of '3000')
    await keypad.getByRole('button', { name: digit, exact: true }).click();
  assert(
    await button('Use amount').evaluate(
      (el) => getComputedStyle(el).color !== getComputedStyle(el).backgroundColor,
    ),
    'Keypad confirmation label must be visible',
  );
  await page.screenshot({ path: dir + '/keypad.png' });
  await button('Use amount').click();
  assert.equal(await paid.inputValue(), '3000');
  console.log('PASS exact cash and touch keypad');
  for (const [width, height] of screens) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(100);
    const result = await page.evaluate(() => {
      const bar = document.querySelector('.pos-shortcuts').getBoundingClientRect();
      const clipped = [
        ...document.querySelectorAll(
          '.cashier-till,.cashier-manual,.cashier-reprint,.cashier-till button,.cashier-reprint button,.cashier-till summary,.pos-cash-tabs',
        ),
      ]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return (
            !!box.width &&
            !el.closest('details:not([open]) form') &&
            (box.right > innerWidth + 1 ||
              box.bottom > bar.top + 1 ||
              el.scrollWidth > el.clientWidth + 1 ||
              el.scrollHeight > el.clientHeight + 1)
          );
        })
        .map((el) => el.className || el.tagName);
      return {
        clipped,
        scroll: document.documentElement.scrollHeight - innerHeight,
        horizontal: document.documentElement.scrollWidth - innerWidth,
      };
    });
    console.log('cash', width, height, JSON.stringify(result));
    assert.deepEqual(
      result,
      { clipped: [], scroll: 0, horizontal: 0 },
      'Till at ' + width + 'x' + height,
    );
    if (width < 840 || height < 610) {
      await button('POS & transfer').click();
      assert(await page.locator('.cashier-manual').isVisible());
      await button('Print receipt').click();
      assert(await page.locator('.cashier-reprint').isVisible());
      await button('Cash till').click();
    }
    if ([840, 900, 1092, 720, 800, 820, 1024, 1366].includes(width))
      await page.screenshot({ path: dir + '/cash-' + width + 'x' + height + '.png' });
  }
  await page.setViewportSize({ width: 1024, height: 697 });
  await page.waitForTimeout(200);
  const capacity = await page.locator('.cashier-manual li').count();
  assert.ok(capacity > 3, 'More than three payments should fit');
  console.log('PASS adaptive payment rows at 1024 x 697', capacity);
  await page.locator('.cashier-pages').getByText('Next').click();
  await page.getByText(capacity + 1 + '–' + Math.min(capacity * 2, 12) + ' of 12').waitFor();
  await page.locator('.cashier-pages').getByText('Previous').click();
  await page.screenshot({ path: dir + '/cashier.png' });
  for (const id of StaffPortalThemeSchema.options) {
    const { family, navigation, layout } = staffPortalDesign(id);
    const problems = await page.evaluate(
      async (data) => {
        Object.assign(document.documentElement.dataset, data);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const issues = [];
        for (const node of document.querySelectorAll(
          'html,body,.staff-page,.cashier-till,.cashier-reprint,.cashier-manual,.cashier-manual ul,.cashier-till button,.cashier-reprint button,.cashier-till summary',
        )) {
          if (node.closest('details:not([open]) form')) continue;
          const box = node.getBoundingClientRect();
          if (
            box.bottom > innerHeight + 1 ||
            box.right > innerWidth + 1 ||
            box.top < -1 ||
            node.scrollWidth > node.clientWidth + 1 ||
            node.scrollHeight > node.clientHeight + 1
          )
            issues.push([
              node.outerHTML.slice(0, 115),
              node.className || node.tagName,
              box.top,
              box.bottom,
              node.clientHeight,
              node.scrollHeight,
            ]);
        }
        return issues;
      },
      { staffTheme: id, staffFamily: family, staffNavigation: navigation, staffLayout: layout },
    );
    assert.deepEqual(problems, [], id + JSON.stringify(problems));
  }
  await page.getByText('Review payment', { exact: true }).first().click();
  const fullBalance = page.getByRole('checkbox', { name: /Use full balance/ });
  const received = page.getByLabel('Amount received');
  await fullBalance.waitFor();
  assert(await button('Mark paid').isDisabled());
  await received.fill('100');
  assert(await fullBalance.isDisabled());
  assert(await button('Mark paid').isDisabled());
  await received.fill('');
  await fullBalance.check();
  assert.equal(await received.inputValue(), '1500.00');
  assert(!(await received.isEditable()));
  await fullBalance.uncheck();
  assert.equal(await received.inputValue(), '');
  assert(await button('Mark paid').isDisabled());
  await fullBalance.check();
  assert.equal(await app.evaluate(() => globalThis.manualConfirmations?.length ?? 0), 0);
  await page.screenshot({ path: path.join(dir, 'quick-pay.png') });
  await button('Mark paid').click();
  await button('Print payment receipt').waitFor();
  assert.deepEqual(await app.evaluate(() => globalThis.manualConfirmations), [
    { amountMinor: 150000, expectedMethod: 'manual_pos' },
  ]);
  console.log('PASS full balance requires confirmation, blocks mismatches and records POS once');
  await button('All payments').click();
  await page.locator('.cashier-till summary').click();
  assert(
    await page.evaluate(() =>
      [...document.querySelectorAll('html,.cashier-manual,.cashier-till')].every(
        (e) => e.scrollHeight <= e.clientHeight + 1,
      ),
    ),
  );
  await page.locator('[aria-label^="Notifications"]').first().click();
  await page.getByText('Mark all as read').click();
  await page.waitForTimeout(300);
  const ack = await app.evaluate(() => globalThis.ack);
  assert.equal(ack.kind, 'payment');
  assert.equal(ack.read.length, 12);
  console.log('PASS payment verification, close till layout and payment read sync');
  assert.equal(await page.evaluate(() => localStorage.getItem('hotelqr.staff.user')), null);
  assert.equal(
    await page.evaluate(async () => {
      const api = window.hotelPOS;
      try {
        await api.jobs('someone-else');
        return false;
      } catch {}
      try {
        api.read('hotelqr.mobile.draft.someone-else');
        return false;
      } catch {}
      try {
        api.write('settings.printer', 'another');
        return false;
      } catch {}
      return true;
    }),
    true,
  );
  await app.evaluate(({ powerMonitor }) => {
    powerMonitor.emit('suspend');
  });
  await page.waitForURL('**/login');
  await page.locator('input[name=email]').first().waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem('hotelqr.staff.access')), null);
  console.log('PASS operator isolation and suspend lock');

  // The previous renderer crashed while its sign-out request was still pending.
  await page.locator('input[name=email]').first().fill(user.email);
  await page.locator('input[name=password]').first().fill('dummy-value');
  await page.locator('form button[type=submit]').first().click();
  await page.locator('.pos-ticket').waitFor();
  const signOutErrors = [];
  page.on('pageerror', (e) => signOutErrors.push(e.message));
  page.on('console', (msg) => {
    if (/Minified React error|Cannot read properties of null/.test(msg.text()))
      signOutErrors.push(msg.text());
  });
  await app.evaluate(async ({ session }) => {
    globalThis.logoutRequests = 0;
    globalThis.retryProfile = 1;
    await session.defaultSession.cookies.set({
      url: 'https://staff.ternopildew.ltd.ng/api/v1/auth',
      path: '/api/v1/auth',
      secure: true,
      httpOnly: true,
      name: 'hqr_staff_refresh',
      value: 'test-refresh-cookie',
    });
  });
  await page.locator('.staff-profile-trigger').click();
  await button('Sign out').click();
  await page.waitForURL('**/login');
  await page.locator('input[name=email]').first().waitFor();
  await page.getByText('Could not load profiles.', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Test operator', exact: true }).waitFor({ timeout: 8500 });
  console.log('PASS automatic profile recovery');
  assert.deepEqual(signOutErrors, []);
  assert.equal(await app.evaluate(() => globalThis.logoutRequests), 1);
  assert.equal(
    await app.evaluate(
      async ({ session }) =>
        (await session.defaultSession.cookies.get({ name: 'hqr_staff_refresh' })).length,
    ),
    0,
  );
  assert.equal(await page.evaluate(() => sessionStorage.getItem('hotelqr.staff.access')), null);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('hotelqr.staff.user')), null);
  console.log(
    'PASS delayed sign-out clears the operator and returns to login without a render error',
  );
  console.log(
    'PASS exact shortcuts and windowed cashier for ' +
      StaffPortalThemeSchema.options.length +
      ' themes',
  );
})()
  .catch(async (e) => {
    console.error(e);
    await page?.screenshot({ path: dir + '/error.png' }).catch(() => {});
    process.exitCode = 1;
  })
  .finally(async () => {
    if (app) await app.close();
  });
