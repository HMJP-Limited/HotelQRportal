import { expect, it } from 'vitest';
import { installerName, windowsInstallers } from './windows-installers.js';

const standard = {
  version: '1.0.0-rc.26',
  sha256: 'a'.repeat(64),
  size: 177787576,
  expires: 4102444800,
};
const legacy = {
  ...standard,
  version: '1.0.0-rc.26-legacy',
  sha256: '997a54b5d18a2c4371c63b00e6962bf67c1c145143447838a1522ee5b9e28901',
  size: 117323200,
};

it('only advertises Standard for new installations and keeps the recovery filename', () => {
  expect(windowsInstallers([Object.freeze(legacy), standard])).toEqual([
    expect.objectContaining({ ...standard, title: 'Standard' }),
  ]);
  expect(windowsInstallers([legacy])).toEqual([]);
  expect(installerName(legacy)).toBe('HotelQR-POS-RC26-Legacy-Update-Windows7-SP1-x64.exe');
  expect(installerName(standard)).toBe('HotelQR-POS-RC26-Standard-Windows10-11-x64.exe');
});
it('does not advertise a missing, invalid or expired release', () => {
  expect(windowsInstallers([])).toEqual([]);
  expect(
    windowsInstallers([
      { ...legacy, expires: 1 },
      { ...standard, sha256: 'bad' },
    ]),
  ).toEqual([]);
  expect(windowsInstallers([standard])).toHaveLength(1);
});
