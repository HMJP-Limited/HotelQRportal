import { it, expect } from 'vitest';
import { checkTerminal } from './terminal.js';
const outletId = '55555555-5555-4555-8555-555555555555';
const device = {
  platform: 'windows',
  status: 'approved',
  propertyId: 'hotel',
  terminal: { outletId, name: 'Bar', cash: false, printer: '', start: '/kds' },
};
const assigned = { propertyId: 'hotel', outletId };
it('permits the assigned account and enforces approval, outlet and property', () => {
  expect(checkTerminal(device, [assigned])).toEqual(device.terminal);
  for (const roles of [
    [],
    [{ propertyId: 'hotel' }],
    [{ ...assigned, propertyId: 'other' }],
    [assigned, { ...assigned, outletId: 'other' }],
  ]) {
    expect(() => checkTerminal(device, roles)).toThrow();
  }
  for (const change of [
    { status: 'blocked' },
    { status: 'pending' },
    { terminal: null },
    { terminal: { ...device.terminal, start: 'https://example.org' } },
  ]) {
    expect(() => checkTerminal({ ...device, ...change }, [assigned])).toThrow();
  }
});

import { androidPolicy, androidProfile } from './terminal.js';
const route = {
  outletId,
  route: 'kitchen',
  address: '192.168.1.50:9100',
  backup: '',
  model: 'xp80',
  silent: true,
};
const profile = {
  outletId,
  name: 'Tablet',
  start: '/kds',
  cash: false,
  kiosk: true,
  routes: [route],
};
const tablet = { ...device, platform: 'android', terminal: profile };
it('limits managed Android access and printer discovery by outlet and version', () => {
  expect(androidProfile(tablet, [assigned], '1.2.0')).toEqual(profile);
  expect(() => androidProfile(tablet, [assigned], '1.1.1')).toThrow();
  expect(() => androidProfile(tablet, [{ propertyId: 'hotel' }], '1.2.0')).toThrow();
  expect(
    androidProfile(
      { ...tablet, terminal: { ...profile, outletId: '' } },
      [{ ...assigned, outletId: 'other' }],
      '1.2.0',
    )?.routes,
  ).toEqual([]);
  expect(androidProfile({ ...tablet, terminal: null }, [assigned], '1.1.1')).toBeNull();
});
it('rejects duplicate, invalid and off-network printer routes', () => {
  for (const address of [
    '127.0.0.1:9100',
    '172.32.10.1:9100',
    '10.0.0.256:9100',
    '10.0.0.1:65536',
    'printer:9100',
  ])
    expect(androidPolicy.safeParse({ ...profile, routes: [{ ...route, address }] }).success).toBe(
      false,
    );
  expect(androidPolicy.safeParse({ ...profile, routes: [route, route] }).success).toBe(false);
});
import { releaseSchema } from './staff-release.js';
it('accepts versioned hotel APK links only in the download directory', () => {
  const release = { platform: 'android', minimum: '1.0.0', latest: '1.2.0' };
  const url = 'https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot13-1.2.0.apk';
  expect(releaseSchema.safeParse({ ...release, url }).success).toBe(true);
  for (const wrong of [
    url + '?file=elsewhere',
    url.replace('downloads', 'api'),
    url.replace('staff.', 'staff.test.'),
    url.replace('https', 'http'),
  ])
    expect(releaseSchema.safeParse({ ...release, url: wrong }).success).toBe(false);
});

it('requires Pilot 14 for managed local hardware and requires Pilot 15 for local backups', () => {
  for (const address of ['bt:01:23:45:67:89:AB', 'usb:123:456', 'sunmi']) {
    const terminal = { ...profile, routes: [{ ...route, address }] };
    expect(androidProfile({ ...tablet, terminal }, [assigned], '1.3.0')?.routes[0]?.address).toBe(
      address,
    );
    expect(() => androidProfile({ ...tablet, terminal }, [assigned], '1.2.0')).toThrow();
    const managed = {
      ...tablet,
      terminal: { ...profile, routes: [{ ...route, backup: address }] },
    };
    expect(() => androidProfile(managed, [assigned], '1.3.1')).toThrow();
    expect(androidProfile(managed, [assigned], '1.4.0')?.routes[0]?.backup).toBe(address);
    expect(
      androidPolicy.safeParse({ ...profile, routes: [{ ...route, address, backup: address }] })
        .success,
    ).toBe(false);
  }
  for (const address of ['usb:123:65536', 'usb:0:999', 'bt:printer', 'localhost:9100', 'sunmi|bad'])
    expect(androidPolicy.safeParse({ ...profile, routes: [{ ...route, address }] }).success).toBe(
      false,
    );
});
it('limits managed calibration to the assigned roll and capable builds', () => {
  const calibration = { dots: 384, density: 160, feed: 3, cut: true };
  const terminal = { ...profile, routes: [{ ...route, model: '58', calibration }] };
  expect(
    androidProfile({ ...tablet, terminal }, [assigned], '1.5.0')?.routes[0]?.calibration,
  ).toEqual(calibration);
  expect(() => androidProfile({ ...tablet, terminal }, [assigned], '1.4.0')).toThrow();
  for (const patch of [
    { dots: 392 },
    { dots: 323 },
    { feed: 0 },
    { density: 211 },
    { cut: 'yes' },
  ]) {
    expect(
      androidPolicy.safeParse({
        ...terminal,
        routes: [{ ...terminal.routes[0], calibration: { ...calibration, ...patch } }],
      }).success,
    ).toBe(false);
  }
});
it('protects operation limits and rejects incompatible clients', () => {
  const operations = {
    layout: 'pos',
    retrySeconds: 30,
    attempts: 3,
    orderHours: 4,
    printMinutes: 5,
    delayMinutes: 15,
  };
  const terminal = { ...profile, operations };
  expect(androidProfile({ ...tablet, terminal }, [assigned], '1.6.0')?.operations).toEqual(
    operations,
  );
  expect(() => androidProfile({ ...tablet, terminal }, [assigned], '1.5.0')).toThrow();
  for (const patch of [
    { retrySeconds: 0 },
    { attempts: 6 },
    { orderHours: 9 },
    { printMinutes: 0 },
    { delayMinutes: 1.5 },
    { layout: 'unknown' },
    { admin: true },
  ])
    expect(
      androidPolicy.safeParse({ ...terminal, operations: { ...operations, ...patch } }).success,
    ).toBe(false);
});
