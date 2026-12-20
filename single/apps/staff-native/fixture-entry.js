/* Emulator-only entry point. Production uses index.js and never imports this file. */
import { registerRootComponent } from 'expo';
import { orderTotals } from './src/policy';
import App from './App';
const propertyId = '13131313-1234-4234-8234-123456789012';
const outletId = '33333333-1234-4234-8234-123456789012';
const actor = '55555555-1234-4234-8234-123456789012';
import { Client } from './src/client';
Client.prototype.realtime = () => () => {};
const roleNames = [
  'waiter',
  'kitchen',
  'bar',
  'manager',
  'cashier',
  'front_desk',
  'accountant',
  'runner',
  'property_admin',
  'group_admin',
];
const kitchen = {
  id: actor,
  number: 'TEST-102',
  status: 'placed',
  revision: 1,
  placedAt: new Date().toISOString(),
  items: [
    {
      id: actor,
      quantity: 1,
      status: 'placed',
      menuItemSnapshot: { name: 'Chicken wrap', notes: 'No onions', allergenTags: ['milk'] },
      outletMenuItem: { kitchenStation: 'bar' },
    },
  ],
};
const records = new Map();
const menu = {
  currency: 'NGN',
  paused: false,
  pricing: { vatRate: '0.075', serviceChargeRate: '0.1' },
  roomPricing: { vatRate: '0.075', serviceChargeRate: '0.1', fixedChargeMinor: 100000 },
  checkoutMethods: ['cash_on_delivery', 'manual_pos', 'manual_transfer'],
  tables: [{ id: actor, label: '04' }],
  rooms: [],
  items: [
    'Jollof rice',
    'Chicken wrap',
    'Chicken salad',
    'Seafood pasta',
    'Chilled zobo',
    'Chicken sandwich',
  ].map((name, i) => ({
    name,
    id: propertyId.slice(0, -1) + i,
    imageUrl: 'asset:/meal' + i + '.webp',
    priceMinor: String([150000, 400000, 350000, 650000, 100000, 107500][i]),
    modifierGroups: [],
    category: { name: ['Mains', 'Sandwiches', 'Salads', 'Mains', 'Drinks', 'Sandwiches'][i] },
  })),
};
const ticket = { id: actor, number: 'TEST-101', items: [], status: 'ready' };
let polls = 0;
const reads = new Set();
function reply(path, body) {
  if (path === '/auth/sso/status') return { badgeEnabled: true };
  if (path === '/auth/login') {
    const role = roleNames.includes(body.email) ? body.email : 'waiter';
    return {
      accessToken: 'fixture',
      user: {
        name: 'Guest Services',
        email: 'qa@example.invalid',
        id: actor,
        roles: [
          {
            role,
            propertyId,
            outletId: role === 'group_admin' || role === 'property_admin' ? null : outletId,
          },
        ],
      },
    };
  }
  if (path === '/staff/mobile/inbox/' + outletId) {
    for (const id of body.read) reads.add(body.kind + id);
    return { read: body.ids.filter((id) => reads.has(body.kind + id)) };
  }
  if (path.endsWith('/equipment')) return { counter: true, terminal: false };
  if (path.includes('/manual-payments?view=mobile')) {
    const offset = path.includes('&after=') ? 100 : 0;
    return {
      orders: Array.from({ length: offset ? 8 : 100 }, (_, i) => ({
        id: actor.slice(0, -3) + String(offset + i).padStart(3, '0'),
        currency: 'NGN',
        dueMinor: 150000,
        method: 'manual_transfer',
        number: 'TEST-' + (offset + i + 1),
        placedAt: new Date().toISOString(),
      })),
      nextCursor: offset ? null : actor,
    };
  }
  if (path.endsWith('/kds')) return [kitchen];
  if (path.endsWith('/accept')) {
    kitchen.status = 'accepted';
    kitchen.revision++;
    return { ok: true };
  }
  if (path.includes('/finance/workspace'))
    return { properties: [{ id: propertyId, baseCurrency: 'NGN', timeZone: 'Africa/Lagos' }] };
  if (path.includes('/finance/business-days') || path.includes('manual-payments')) return [];
  if (path.endsWith('/live')) return { propertyId, activeOrders: [], completedToday: 0 };
  if (path.endsWith('/auth/sessions')) return [];
  if (path.includes('/shift-report')) return { totalOrders: 0, peakHours: [] };
  if (path.startsWith('/auth/session'))
    return { idleUntil: Date.now() + 1800000, expiresAt: Date.now() + 3600000 };
  if (path === '/staff/outlets')
    return [
      { id: outletId, propertyId, nameI18n: { en: 'Palm Court' }, isAcceptingOrders: true },
      { id: actor, propertyId, nameI18n: { en: 'Forbidden outlet' }, isAcceptingOrders: true },
    ];
  if (path === '/staff/assisted-orders/outlets/' + outletId) return menu;
  if (path.endsWith('/ready-queue')) return ++polls >= 3 ? [ticket] : [];
  if (path.endsWith('/waiter-board')) return { orders: [kitchen] };
  if (path === '/staff/mobile/destination') {
    if (body.qrToken !== 'v1.' + 'a'.repeat(24) + '.' + 'b'.repeat(43)) throw Error('Invalid card');
    return { outletId, destination: 'table/' + actor };
  }
  const totals = () =>
    orderTotals(
      body.items.map((l) => ({ linePriceMinor: l.quantity * l.unitPriceMinor })),
      menu.pricing,
    );
  if (path.endsWith('/review')) return totals();
  if (path === '/staff/assisted-orders') {
    if (
      body.outletId !== outletId ||
      body.expectedTotalMinor !== Number(totals().total) ||
      !body.requestId
    )
      throw Error('Incorrect placement');
    if (!records.has(body.requestId))
      records.set(body.requestId, {
        number: 'TEST-' + (records.size + 1),
        status: 'placed',
        outletId,
        currency: 'NGN',
        paymentMethod: body.payment.method,
        totalMinor: body.expectedTotalMinor,
      });
    return records.get(body.requestId);
  }
  return {};
}
function ticketPdf() {
  const content =
    'BT /F1 14 Tf 10 126 Td (HotelQR test) Tj 0 -30 Td (1 x Club sandwich) Tj 0 -26 Td (NGN 1175.00) Tj ET';
  const parts = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 165 165] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
  ];
  let output = '%PDF-1.4\n',
    table = 'xref\n0 6\n0000000000 65535 f \n';
  parts.forEach((v, i) => {
    table += String(output.length).padStart(10, '0') + ' 00000 n \n';
    output += i + 1 + ' 0 obj\n' + v + '\nendobj\n';
  });
  return (
    output + table + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + output.length + '\n%%EOF\n'
  );
}
global.fetch = async (url, options = {}) => {
  const path = String(url).split('/api/v1')[1];
  if (path?.includes('/print/'))
    return { ok: true, blob: async () => new Blob([ticketPdf()], { type: 'application/pdf' }) };
  if (!path) throw Error('Unexpected request');
  return new Response(JSON.stringify(reply(path, JSON.parse(options.body || '{}'))), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
registerRootComponent(App);
