import { menuFixture } from './guest-menu-fixture.mjs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
const propertyId = '11111111-1111-4111-8111-111111111111',
  outletId = '22222222-2222-4222-8222-222222222222';
const url = (kind) => `/api/v1/brand-assets/${propertyId}/${kind}/${'a'.repeat(64)}.png`;
const brand = {
  hotelName: 'Fixture Hotel & Suites',
  revision: 3,
  authLogoWidth: 300,
  logoUrl: url('logo'),
  logoDarkUrl: url('logo_dark'),
  iconUrl: url('icon'),
  faviconUrl: null,
};
const context = {
  propertyId,
  propertyName: brand.hotelName,
  locale: 'en',
  baseCurrency: 'NGN',
  displayCurrency: 'NGN',
  displayRate: '1',
  displayRateUpdatedAt: null,
  displayCurrencies: ['NGN'],
  reservationHandoffAvailable: false,
  branding: {
    logoUrl: 'http://127.0.0.1:3311' + url('logo'),
    logoDarkUrl: 'http://127.0.0.1:3311' + url('logo_dark'),
    iconUrl: 'http://127.0.0.1:3311' + url('icon'),
    heroImageUrl: null,
    primaryColor: '#155e45',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#f3f1e9',
  },
};
const defaults = {
  brand,
  design: 'express',
  colourMode: 'hotel',
  density: 'comfortable',
  locale: 'en',
  tagline: 'A more considered stay.',
  headingFont: 'inter',
  bodyFont: 'inter',
  palette: {
    primaryColor: '#155e45',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#f3f1e9',
  },
};
let appearance = { ...defaults };
const handleMenu = menuFixture(context);
const server = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (handleMenu(req, res)) return;
  if (req.url === '/fixture/appearance' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      appearance = { ...defaults, ...JSON.parse(body) };
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }

  let body;
  if (req.url === '/api/v1/auth/guest-appearance') body = appearance;
  else if (req.url === '/api/v1/auth/branding') body = brand;
  else if (req.url === '/api/v1/session/context')
    body =
      req.headers['x-guest-session'] === 'foreign'
        ? {
            ...context,
            propertyId: '44444444-4444-4444-8444-444444444444',
            propertyName: 'Other Hotel',
            branding: {
              ...context.branding,
              logoUrl:
                'http://127.0.0.1:3311/api/v1/brand-assets/44444444-4444-4444-8444-444444444444/logo/' +
                'b'.repeat(64) +
                '.png',
            },
          }
        : context;
  else if (req.url?.startsWith('/api/v1/menu'))
    body = {
      propertyId,
      outletId,
      outletName: 'Restaurant',
      outletType: 'restaurant',
      language: 'en',
      languages: ['en'],
      timeZone: 'Africa/Lagos',
      daypart: 'all_day',
      availableDayparts: ['all_day'],
      paused: false,
      pausedReason: null,
      allergenPolicy: { standard: 'custom', tags: ['milk'] },
      categories: [],
      items: [],
      context,
    };
  else if (req.url === '/api/v1/orders/99999999-9999-4999-8999-999999999999') {
    body = {
      order: {
        id: '99999999-9999-4999-8999-999999999999',
        number: 'TEST-1',
        revision: 1,
        status: 'placed',
        currency: 'NGN',
        scheduledFor: null,
        items: [],
        totalsMinor: {
          itemsSubtotal: '100',
          ofWhichVat: '0',
          serviceCharge: '0',
          gratuity: null,
          total: '100',
        },
      },
      firs: null,
      status: 'placed',
      etaSeconds: 0,
    };
  } else if (req.url === '/api/v1/cart')
    body = {
      cartId: outletId,
      currency: 'NGN',
      items: [],
      totals: { itemsSubtotal: 0, ofWhichVat: 0, serviceCharge: 0, gratuity: null, total: 0 },
    };
  else {
    res.statusCode = 404;
    body = { message: 'Fixture endpoint not found' };
  }
  res.end(JSON.stringify(body));
});
server.listen(3311, '127.0.0.1', () => {
  const child = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', '3310', '-H', '127.0.0.1'],
    {
      cwd: 'apps/guest',
      stdio: 'inherit',
      env: { ...process.env, API_URL: 'http://127.0.0.1:3311', NEXT_TELEMETRY_DISABLED: '1' },
    },
  );
  child.on('exit', (code) => {
    server.close();
    process.exit(code ?? 1);
  });
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.on(signal, () => {
      child.kill(signal);
      server.close();
    });
});
